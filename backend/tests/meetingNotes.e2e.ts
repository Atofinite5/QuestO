/**
 * Live HTTP check of meeting-to-quests: a real backend process and sign-in tokens, a mock Groq server (chat and
 * Whisper), a mock Slack, a fake SMTP server and real ffmpeg. Covers 401 then 200 on every route, roles, tenant
 * isolation, the hardened task routes, the approval gate, recording upload limits, the signed Slack button, and
 * state surviving a restart. Run via tests/run-meeting-e2e.sh.
 */
import { spawn, ChildProcess, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const PORT = 4616;
const SMTP_PORT = 4732;
const SIGNING = 'e2e-slack-signing-secret';
const API = `http://127.0.0.1:${PORT}`;
const smtp = await startFakeSmtp(SMTP_PORT);

/* ── Mocks ───────────────────────────────────────────────────── */
interface Call { method: string; body: any }
const slackCalls: Call[] = [];
const slack = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.slice(1);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    slackCalls.push({ method, body });
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write,im:history,users:read,users:read.email' } });
    if (method === 'users.lookupByEmail') return json({ ok: true, user: { id: `U${String(body.email).split('@')[0].toUpperCase().replace(/\W/g, '')}`, tz: 'Asia/Kolkata' } });
    if (method === 'conversations.open') return json({ ok: true, channel: { id: `D${body.users}` } });
    if (method === 'chat.postMessage') return json({ ok: true, ts: `${Date.now()}.${slackCalls.length}`, channel: body.channel });
    return json({ ok: true });
  },
});
let whisperCalls = 0;
const groq = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.endsWith('/chat/completions')) {
      const body = (await req.json()) as { messages: Array<{ content: string }> };
      const prompt = body.messages.map((m) => m.content).join('\n');
      const items: object[] = [];
      if (/retry logic/.test(prompt)) items.push({ title: 'Fix billing webhook retry logic', description: 'Retries fail.', owner: 'Ann', dueText: 'by Friday', priority: 'P1', quote: "Ann: I'll take a look at the retry logic by Friday" });
      if (/runbook/.test(prompt)) items.push({ title: 'Update the runbook', description: '', owner: 'Bo', dueText: 'next week', priority: 'P2', quote: 'Bo will update the runbook next week' });
      return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: 'Billing follow-ups.', decisions: [], actionItems: items }) } }] });
    }
    if (url.pathname.endsWith('/audio/transcriptions')) {
      const file = (await req.formData()).get('file') as File;
      whisperCalls += 1;
      const seconds = Math.max(0.5, (file.size - 44) / 32000);
      const text = ['Ann: I will take a look at the retry logic by Friday.', 'Bo will update the runbook next week.'][(whisperCalls - 1) % 2];
      return Response.json({ text, language: 'english', duration: seconds, segments: [{ start: 0, end: seconds, text, avg_logprob: -0.1, no_speech_prob: 0.01, compression_ratio: 1.2 }] });
    }
    return new Response('nope', { status: 404 });
  },
});

/* ── Server ──────────────────────────────────────────────────── */
let server: ChildProcess | null = null;
function startServer(): Promise<void> {
  server = spawn('bun', ['src/index.ts'], {
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', PORT: String(PORT), HOST: '127.0.0.1',
      AUTH_SESSION_SECRET: 'e2e-meeting-session-secret-0123456789ab', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false', SMTP_FROM: 'team@questo.test',
      SLACK_API_BASE: `http://127.0.0.1:${slack.port}`, SLACK_SIGNING_SECRET: SIGNING,
      GROQ_BASE_URL: `http://127.0.0.1:${groq.port}`, GROQ_API_KEY: 'gsk_e2e_mock_key_value', QUESTO_MEETING_CHUNK_SECONDS: '10', QUESTO_MEETING_MAX_UPLOAD_MB: '20',
      FRONTEND_URL: 'http://localhost:5173', QUESTO_WATCHDOG: 'off', QUESTO_STANDUP_AGENT: 'off', QUESTO_LEAVE_REBALANCE: 'off', QUESTO_ROADMAP_REVIEW: 'off',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr?.on('data', (d) => process.env.E2E_VERBOSE && process.stderr.write(d));
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = async () => {
      try {
        if ((await fetch(`${API}/health`)).ok) return resolve();
      } catch {
        /* not up yet */
      }
      if (Date.now() - started > 30_000) return reject(new Error('backend did not start'));
      setTimeout(poll, 300);
    };
    poll();
  });
}
async function stopServer(): Promise<void> {
  if (!server) return;
  const s = server;
  server = null;
  await new Promise<void>((r) => {
    s.once('exit', () => r());
    s.kill('SIGTERM');
  });
}

let failures = 0;
function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
}

async function http(method: string, p: string, opts: { token?: string; org?: string; body?: unknown; raw?: string | Uint8Array; type?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.org) headers['X-Questo-Org-Id'] = opts.org;
  let body: string | Uint8Array | undefined;
  if (opts.raw !== undefined) {
    body = opts.raw;
    if (opts.type) headers['Content-Type'] = opts.type;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${API}${p}`, { method, headers, body });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text };
}
const waitFor = async (fn: () => boolean | Promise<boolean>, ms = 15_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
};
const slackSigned = (raw: string, secret = SIGNING) => {
  const ts = String(Math.floor(Date.now() / 1000));
  return { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Slack-Request-Timestamp': ts, 'X-Slack-Signature': `v0=${crypto.createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex')}` };
};
/** Sends request headers only, with a declared length far above the limit, and returns the status line. */
const declaredHuge = (token: string, org: string, length: number) =>
  new Promise<number>((resolve) => {
    const sock = net.connect(PORT, '127.0.0.1', () =>
      sock.write(`POST /api/meeting-notes/audio HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\nX-Questo-Org-Id: ${org}\r\nContent-Type: audio/mpeg\r\nContent-Length: ${length}\r\nConnection: close\r\n\r\n`)
    );
    let data = '';
    sock.on('data', (d) => {
      data += d;
      const m = /^HTTP\/1\.1 (\d{3})/.exec(data);
      if (m) {
        resolve(Number(m[1]));
        sock.destroy();
      }
    });
    sock.on('error', () => resolve(0));
    setTimeout(() => resolve(-1), 5000);
  });

/** Streams more than the cap with no Content-Length (chunked) and returns the status line it got back. */
const chunkedHuge = (token: string, org: string, mb: number) =>
  new Promise<number>((resolve) => {
    const sock = net.connect(PORT, '127.0.0.1', () => {
      sock.write(`POST /api/meeting-notes/audio HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${token}\r\nX-Questo-Org-Id: ${org}\r\nContent-Type: audio/mpeg\r\nTransfer-Encoding: chunked\r\n\r\n`);
      const piece = Buffer.alloc(1024 * 1024, 1);
      let sent = 0;
      const pump = () => {
        while (sent < mb) {
          sock.write(`${piece.length.toString(16)}\r\n`);
          sock.write(piece);
          const ok = sock.write('\r\n');
          sent += 1;
          if (!ok) return void sock.once('drain', pump);
        }
        sock.write('0\r\n\r\n');
      };
      pump();
    });
    let data = '';
    sock.on('data', (d) => {
      data += d;
      const m = /^HTTP\/1\.1 (\d{3})/.exec(data);
      if (m) {
        resolve(Number(m[1]));
        sock.destroy();
      }
    });
    sock.on('error', () => resolve(data ? 0 : -2));
    setTimeout(() => resolve(-1), 30_000);
  });

const TRANSCRIPT = ["Ann: I'll take a look at the retry logic by Friday.", 'Bo will update the runbook next week.', 'Lead: great, thanks all, that covers it for today.'].join('\n');
const leftovers = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('questo-chunks-') || f.startsWith('questo-meeting-'));

try {
  await startServer();
  const mk = async (name: string, email: string, ws: string) => (await http('POST', '/api/workspaces/create', { body: { name, email, password: 'pass-1234', workspaceName: ws, role: 'CTO' } })).json;
  const a = await mk('Owner A', 'owner@acme-a.io', 'Acme A');
  const b = await mk('Owner B', 'owner@acme-b.io', 'Acme B');
  const orgA: string = a?.workspace?.workspaceId;
  const orgB: string = b?.workspace?.workspaceId;
  let ownerA: string = a?.token;
  const ownerB: string = b?.token;
  const code: string = a?.workspace?.inviteCode;
  const join = async (name: string, email: string) => (await http('POST', '/api/workspaces/join', { body: { inviteCode: code, name, email, password: 'pass-1234', role: 'DEVELOPER' } })).json?.token as string;
  const ann = await join('Ann', 'ann@acme-a.io');
  const bo = await join('Bo', 'bo@acme-a.io');
  check('two workspaces and two members created', Boolean(orgA && orgB && ownerA && ownerB && ann && bo));

  // Slack connected for workspace A, the way OAuth would store it; restart so the server loads it.
  await stopServer();
  fs.writeFileSync('.questo-integrations.json', JSON.stringify({ schemaVersion: 2, workspaceSlackAuth: { [orgA.toLowerCase()]: { companyId: orgA.toLowerCase(), teamId: 'TMEET', teamName: 'Acme A', accessToken: 'xoxb-e2e', defaultChannelId: 'CGEN', defaultChannelName: 'general', channels: [], memberCount: 3, connectedAt: new Date().toISOString() } } }));
  await startServer();
  ownerA = (await http('POST', '/api/auth/login', { body: { email: 'owner@acme-a.io', password: 'pass-1234' } })).json?.token || ownerA;

  /* ── 401 first, then 200 ─────────────────────────────────── */
  const routes: Array<[string, string]> = [
    ['GET', '/api/meeting-notes/capabilities'], ['GET', '/api/meeting-notes'], ['POST', '/api/meeting-notes'], ['GET', '/api/meeting-notes/agenda'],
    ['GET', '/api/meeting-notes/MNX'], ['POST', '/api/meeting-notes/MNX/approve'], ['POST', '/api/meeting-notes/MNX/dismiss'], ['POST', '/api/meeting-notes/MNX/retry'], ['DELETE', '/api/meeting-notes/MNX'], ['POST', '/api/meeting-notes/audio'],
  ];
  for (const [m, p] of routes) check(`${m} ${p} without sign-in -> 401`, (await http(m, p, { org: orgA, body: m === 'POST' ? {} : undefined })).status === 401);
  check('a bad token -> 401', (await http('GET', '/api/meeting-notes', { org: orgA, token: 'nope' })).status === 401);
  check('a declared 300 MB upload without sign-in -> 401 before anything is read', (await declaredHuge('nope', orgA, 300_000_000)) === 401);

  /* ── Task routes now need a sign-in, and cannot cross workspaces ── */
  check('GET /api/tasks without sign-in -> 401', (await http('GET', '/api/tasks', { org: orgA })).status === 401);
  check('POST /api/tasks without sign-in -> 401', (await http('POST', '/api/tasks', { org: orgA, body: { taskId: 'X-1', title: 'x' } })).status === 401);
  check('POST /api/tasks/batch without sign-in -> 401 (the old n8n parser path)', (await http('POST', '/api/tasks/batch', { org: orgA, body: { tasks: [{ taskId: 'X-2', title: 'x' }] } })).status === 401);
  check('PATCH task status without sign-in -> 401', (await http('PATCH', '/api/tasks/X-1/status', { org: orgA, body: { status: 'Done' } })).status === 401);
  const mkTask = await http('POST', '/api/tasks', { token: ann, org: orgA, body: { taskId: 'ANN-1', title: 'Ann task' } });
  check('signed in: POST /api/tasks -> 201 and GET lists it', mkTask.status === 201 && ((await http('GET', '/api/tasks', { token: ann, org: orgA })).json?.tasks || []).some((t: any) => t.taskId === 'ANN-1'));
  check('another workspace cannot overwrite that quest id -> 409', (await http('POST', '/api/tasks', { token: ownerB, org: orgB, body: { taskId: 'ANN-1', title: 'hijack' } })).status === 409);
  check('nor through the batch route -> 409', (await http('POST', '/api/tasks/batch', { token: ownerB, org: orgB, body: { tasks: [{ taskId: 'ANN-1', title: 'hijack' }] } })).status === 409);
  check('the quest is untouched', ((await http('GET', '/api/tasks', { token: ann, org: orgA })).json?.tasks || []).find((t: any) => t.taskId === 'ANN-1')?.title === 'Ann task');
  check('the other workspace does not see it', !((await http('GET', '/api/tasks', { token: ownerB, org: orgB })).json?.tasks || []).some((t: any) => t.taskId === 'ANN-1'));
  check('a member header cannot reach another workspace\'s tasks', !((await http('GET', '/api/tasks', { token: ownerB, org: orgA })).json?.tasks || []).some((t: any) => t.taskId === 'ANN-1'));
  check('status update signed in -> 200', (await http('PATCH', '/api/tasks/ANN-1/status', { token: ann, org: orgA, body: { status: 'In Progress' } })).status === 200);

  /* ── Who may use it ──────────────────────────────────────── */
  const asMember = await http('GET', '/api/meeting-notes/capabilities', { token: ann, org: orgA });
  check('a member can ask what is possible, and is told they cannot manage', asMember.status === 200 && asMember.json?.canManage === false);
  for (const [m, p] of routes.filter(([, p]) => !p.endsWith('capabilities'))) check(`a member on ${m} ${p} -> 403`, (await http(m, p, { token: ann, org: orgA, body: m === 'POST' ? { text: TRANSCRIPT } : undefined, type: p.endsWith('/audio') ? 'audio/mpeg' : undefined })).status === 403);
  const caps = await http('GET', '/api/meeting-notes/capabilities', { token: ownerA, org: orgA });
  check('the owner sees capabilities: AI extraction, audio available, limits', caps.status === 200 && caps.json?.canManage === true && caps.json?.extraction === 'ai' && caps.json?.audio === true && caps.json?.maxUploadMb === 20, JSON.stringify(caps.json));

  /* ── Paste a transcript → review → approve ───────────────── */
  const bad = await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, body: { text: 'hi' } });
  check('too short -> 400', bad.status === 400 && bad.json?.code === 'too_short');
  check('malformed JSON -> 400, not 500', (await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, raw: '{"text":', type: 'application/json' })).status === 400);
  check('a body over 4 MB -> 413', (await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, raw: JSON.stringify({ text: 'x'.repeat(5_000_000) }), type: 'application/json' })).status === 413);
  check('an unknown meeting -> 404', (await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, body: { text: TRANSCRIPT, meetingId: 'MTG-NO' } })).status === 404);
  const made = await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, body: { text: TRANSCRIPT, title: 'Billing sync', meetingDate: '2026-12-09' } });
  const id: string = made.json?.note?.id;
  check('paste -> 202, accepted for processing, no transcript echoed', made.status === 202 && /^MN[A-Z0-9]{6}$/.test(id) && made.json?.note?.transcript === undefined);
  check('it reaches review', await waitFor(async () => (await http('GET', `/api/meeting-notes/${id}`, { token: ownerA, org: orgA })).json?.note?.status === 'review'));
  const note = (await http('GET', `/api/meeting-notes/${id}`, { token: ownerA, org: orgA })).json?.note;
  check('two items, owners matched to people, dates worked out by the server', note?.items?.length === 2 && note.items.find((i: any) => /retry/.test(i.title))?.assigneeEmail === 'ann@acme-a.io' && note.items.find((i: any) => /retry/.test(i.title))?.dueDate === '2026-12-11' && note.items.find((i: any) => /runbook/.test(i.title))?.assigneeEmail === 'bo@acme-a.io', JSON.stringify(note?.items?.map((i: any) => [i.assigneeEmail, i.dueDate])));
  check('the Slack card says nothing is created until approval, and has the buttons', await waitFor(() => slackCalls.some((c) => c.method === 'chat.postMessage' && c.body.channel === 'DUOWNER' && /Nothing is created until you approve/.test(c.body.text) && JSON.stringify(c.body.blocks).includes('meetnotes_approve'))));
  check('the note does not leak Slack ids and holds no transcript unless asked', note?.card === undefined && note?.transcript === undefined && note?.slackCard === true);
  check('?transcript=1 returns the text', (await http('GET', `/api/meeting-notes/${id}?transcript=1`, { token: ownerA, org: orgA })).json?.note?.transcript?.includes('retry logic'));
  check('no quest exists yet', !((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).some((t: any) => (t.tags || []).includes(`meeting-note:${id}`)));
  check('listed for this workspace', ((await http('GET', '/api/meeting-notes', { token: ownerA, org: orgA })).json?.notes || []).some((n: any) => n.id === id && n.transcript === undefined));

  /* ── Tenant isolation ────────────────────────────────────── */
  for (const [m, p] of [['GET', ''], ['POST', '/approve'], ['POST', '/dismiss'], ['POST', '/retry'], ['DELETE', '']] as const) {
    const r = await http(m, `/api/meeting-notes/${id}${p}`, { token: ownerB, org: orgB, body: m === 'POST' ? {} : undefined });
    check(`${m} ${p || 'note'} from another workspace -> 404`, r.status === 404);
  }
  const spoof = await http('GET', `/api/meeting-notes/${id}`, { token: ownerB, org: orgA });
  check('spoofing the org header with another workspace\'s token -> no access', spoof.status !== 200);
  check('another workspace lists nothing', ((await http('GET', '/api/meeting-notes', { token: ownerB, org: orgB })).json?.notes || []).length === 0);
  for (const odd of ['constructor', '__proto__', 'toString']) check(`id "${odd}" -> 404`, (await http('GET', `/api/meeting-notes/${odd}`, { token: ownerA, org: orgA })).status === 404);
  check('an id with odd characters -> 404', (await http('POST', '/api/meeting-notes/..%2F..%2Fetc/approve', { token: ownerA, org: orgA, body: {} })).status === 404);

  /* ── Approve with edits, once ────────────────────────────── */
  const retryItem = note.items.find((i: any) => /retry/.test(i.title));
  const runItem = note.items.find((i: any) => /runbook/.test(i.title));
  check('an invalid edit -> 400 and nothing is created', (await http('POST', `/api/meeting-notes/${id}/approve`, { token: ownerA, org: orgA, body: { items: [{ id: retryItem.id, assigneeEmail: 'stranger@x.com' }] } })).status === 400 && !((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).some((t: any) => (t.tags || []).includes(`meeting-note:${id}`)));
  const slackBefore = slackCalls.length;
  const app = await http('POST', `/api/meeting-notes/${id}/approve`, { token: ownerA, org: orgA, body: { items: [{ id: retryItem.id, priority: 'P0 - Blocker', title: 'Fix billing webhook retry' }, { id: runItem.id, include: false }] } });
  check('approve -> 200, one quest created, one skipped', app.status === 200 && app.json?.created?.length === 1 && app.json?.skipped === 1 && app.json?.note?.status === 'approved', app.text.slice(0, 200));
  const quest = ((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).find((t: any) => (t.tags || []).includes(`meeting-note:${id}`));
  check('the quest is real: right owner, priority, deadline, tags, quote', quest?.title === 'Fix billing webhook retry' && quest?.assigneeEmail === 'ann@acme-a.io' && quest?.priority === 'P0 - Blocker' && quest?.deadline === '2026-12-11 18:00:00' && quest?.tags?.includes('meeting-action') && /retry logic by Friday/.test(quest?.description || ''), JSON.stringify(quest));
  check('Ann is told in Slack, and the card is replaced', await waitFor(() => slackCalls.slice(slackBefore).some((c) => c.method === 'chat.postMessage' && c.body.channel === 'DUANN' && /assigned to you/.test(c.body.text)) && slackCalls.slice(slackBefore).some((c) => c.method === 'chat.update' && /Created 1 quest/.test(c.body.text))));
  const again = await http('POST', `/api/meeting-notes/${id}/approve`, { token: ownerA, org: orgA, body: {} });
  const questCount = ((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).filter((t: any) => (t.tags || []).includes(`meeting-note:${id}`)).length;
  check('approving again -> 200 already, still one quest', again.status === 200 && again.json?.already === true && questCount === 1);
  check('dismissing after approval -> 409', (await http('POST', `/api/meeting-notes/${id}/dismiss`, { token: ownerA, org: orgA })).status === 409);
  check('deleting an approved note keeps its quests', (await http('DELETE', `/api/meeting-notes/${id}`, { token: ownerA, org: orgA })).status === 200 && ((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).some((t: any) => (t.tags || []).includes(`meeting-note:${id}`)));

  /* ── The Slack button, signed ────────────────────────────── */
  const made2 = await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, body: { text: `${TRANSCRIPT}\nAnn: thanks everyone, see you next time.`, title: 'Second sync', meetingDate: '2026-12-09' } });
  const id2: string = made2.json?.note?.id;
  await waitFor(async () => (await http('GET', `/api/meeting-notes/${id2}`, { token: ownerA, org: orgA })).json?.note?.status === 'review');
  const press = (userId: string, actionId: string, secret = SIGNING) => {
    const raw = `payload=${encodeURIComponent(JSON.stringify({ type: 'block_actions', team: { id: 'TMEET' }, user: { id: userId }, actions: [{ action_id: actionId, value: id2 }] }))}`;
    return http('POST', '/api/integrations/slack/webhook', { raw, headers: slackSigned(raw, secret) });
  };
  const statusOf = async () => (await http('GET', `/api/meeting-notes/${id2}`, { token: ownerA, org: orgA })).json?.note?.status;
  check('an unsigned button press -> 401', (await http('POST', '/api/integrations/slack/webhook', { raw: `payload=${encodeURIComponent('{}')}`, type: 'application/x-www-form-urlencoded' })).status === 401);
  check('a press signed with the wrong secret -> 401', (await press('UOWNER', 'meetnotes_approve', 'wrong')).status === 401);
  await press('UANN', 'meetnotes_approve');
  await new Promise((r) => setTimeout(r, 800));
  check('a signed press from someone else changes nothing', (await statusOf()) === 'review');
  check('a signed press from the person the card was sent to approves', (await press('UOWNER', 'meetnotes_approve')).status === 200 && (await waitFor(async () => (await statusOf()) === 'approved')));
  const n2 = (await http('GET', `/api/meeting-notes/${id2}`, { token: ownerA, org: orgA })).json?.note;
  check('the button created only the new item: the retry-logic item matched an open quest, so it was left out', ((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).filter((t: any) => (t.tags || []).includes(`meeting-note:${id2}`)).map((t: any) => t.title).join() === 'Update the runbook' && n2?.items?.find((i: any) => /retry/.test(i.title))?.duplicateOf?.taskId === quest?.taskId && n2?.items?.find((i: any) => /retry/.test(i.title))?.decision === 'skipped');

  /* ── Team Lead may, a plain member may not ───────────────── */
  const lead = await http('PATCH', '/api/users/bo@acme-a.io/permissions', { token: ownerA, org: orgA, body: { role: 'TEAM_LEAD' } });
  const boLead = (await http('POST', '/api/auth/login', { body: { email: 'bo@acme-a.io', password: 'pass-1234' } })).json?.token as string;
  check('a Team Lead can use meeting notes -> 200', lead.status === 200 && (await http('GET', '/api/meeting-notes', { token: boLead, org: orgA })).status === 200);

  /* ── Agenda ──────────────────────────────────────────────── */
  await http('POST', '/api/tasks', { token: ownerA, org: orgA, body: { taskId: 'BLK-1', title: 'Payments sandbox is down', priority: 'P0 - Blocker', assigneeEmail: 'ann@acme-a.io' } });
  const ag = await http('GET', '/api/meeting-notes/agenda?attendees=ann@acme-a.io&durationMinutes=30', { token: ownerA, org: orgA });
  check('agenda lists the open blocker first', ag.status === 200 && ag.json?.agenda?.items?.[0]?.refId === 'BLK-1' && /^1\. Unblock: Payments sandbox is down/.test(ag.json?.agenda?.lines?.[0] || ''), JSON.stringify(ag.json?.agenda?.lines));
  check('agenda for an unknown meeting -> 404', (await http('GET', '/api/meeting-notes/agenda?meetingId=MTG-NO', { token: ownerA, org: orgA })).status === 404);
  check('another workspace\'s agenda has none of it', ((await http('GET', '/api/meeting-notes/agenda', { token: ownerB, org: orgB })).json?.agenda?.items || []).length === 0);

  /* ── Recording upload ────────────────────────────────────── */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mn-e2e-'));
  const rec = path.join(dir, 'call.m4a');
  const hasSay = spawnSync('which', ['say']).status === 0;
  if (hasSay) {
    spawnSync('say', ['-o', path.join(dir, 'c.aiff'), 'Ann will take a look at the retry logic by Friday. Bo will update the runbook next week. Let me repeat that for the notes. Ann will take a look at the retry logic by Friday. Bo will update the runbook next week. That is all for today, thank you very much everyone for joining the call.']);
    spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, 'c.aiff'), '-c:a', 'aac', rec]);
  } else spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=22', '-c:a', 'aac', rec]);
  const bytes = fs.readFileSync(rec);
  const before = leftovers();
  check('wrong content type -> 415', (await http('POST', '/api/meeting-notes/audio', { token: ownerA, org: orgA, raw: bytes, type: 'text/plain' })).status === 415);
  check('an empty recording -> 400', (await http('POST', '/api/meeting-notes/audio', { token: ownerA, org: orgA, raw: new Uint8Array(10), type: 'audio/mp4' })).status === 400);
  check('a declared 300 MB upload (limit 20) -> 413, refused without reading it', (await declaredHuge(ownerA, orgA, 300_000_000)) === 413);
  const before2 = leftovers();
  const bigStatus = await chunkedHuge(ownerA, orgA, 25);
  check('25 MB streamed (limit 20)  with no Content-Length -> 413, not a silent 200', bigStatus === 413, String(bigStatus));
  check('and the partial upload was removed from disk', await waitFor(() => leftovers().sort().join() === before2.sort().join(), 5000), `${leftovers().filter((x) => !before2.includes(x))}`);
  const up = await http('POST', '/api/meeting-notes/audio?title=Recorded%20call&meetingDate=2026-12-09', { token: ownerA, org: orgA, raw: bytes, type: 'audio/mp4' });
  const rid: string = up.json?.note?.id;
  check('upload -> 202 transcribing', up.status === 202 && up.json?.note?.status === 'transcribing' && up.json?.note?.source === 'audio', up.text.slice(0, 150));
  check('it reaches review with a transcript made from the pieces', await waitFor(async () => (await http('GET', `/api/meeting-notes/${rid}`, { token: ownerA, org: orgA })).json?.note?.status === 'review', 30_000));
  const rnote = (await http('GET', `/api/meeting-notes/${rid}?transcript=1`, { token: ownerA, org: orgA })).json?.note;
  check('transcript, duration and item came out of the recording', /retry logic/.test(rnote?.transcript || '') && rnote?.transcriptMeta?.chunks >= 2 && rnote?.items?.some((i: any) => i.assigneeEmail === 'ann@acme-a.io'), JSON.stringify(rnote?.transcriptMeta));
  check('the upload and its pieces were deleted from disk', leftovers().sort().join() === before.sort().join());
  const junk = await http('POST', '/api/meeting-notes/audio', { token: ownerA, org: orgA, raw: new TextEncoder().encode('not audio at all '.repeat(200)), type: 'audio/mpeg' });
  check('a file that is not audio fails with a clear reason', junk.status === 202 && (await waitFor(async () => (await http('GET', `/api/meeting-notes/${junk.json?.note?.id}`, { token: ownerA, org: orgA })).json?.note?.status === 'failed')) && /no readable audio/i.test((await http('GET', `/api/meeting-notes/${junk.json?.note?.id}`, { token: ownerA, org: orgA })).json?.note?.error || ''));

  /* ── Dismiss, retry, delete ──────────────────────────────── */
  const made3 = await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, body: { text: TRANSCRIPT, title: 'Third' } });
  const id3: string = made3.json?.note?.id;
  await waitFor(async () => (await http('GET', `/api/meeting-notes/${id3}`, { token: ownerA, org: orgA })).json?.note?.status === 'review');
  check('dismiss -> 200', (await http('POST', `/api/meeting-notes/${id3}/dismiss`, { token: ownerA, org: orgA })).json?.note?.status === 'dismissed');
  check('approve after dismiss -> 409', (await http('POST', `/api/meeting-notes/${id3}/approve`, { token: ownerA, org: orgA, body: {} })).status === 409);
  check('retry on a dismissed note -> 409', (await http('POST', `/api/meeting-notes/${id3}/retry`, { token: ownerA, org: orgA })).status === 409);
  check('delete -> 200 then 404', (await http('DELETE', `/api/meeting-notes/${id3}`, { token: ownerA, org: orgA })).status === 200 && (await http('GET', `/api/meeting-notes/${id3}`, { token: ownerA, org: orgA })).status === 404);

  /* ── State survives a restart ────────────────────────────── */
  await stopServer();
  await startServer();
  ownerA = (await http('POST', '/api/auth/login', { body: { email: 'owner@acme-a.io', password: 'pass-1234' } })).json?.token;
  const after = await http('GET', `/api/meeting-notes/${id2}`, { token: ownerA, org: orgA });
  // Quests live in the database (Supabase); with none configured they are memory-only, so only the note is checked here.
  check('after a restart the approved note, its decisions and the task ids it made are still there', after.json?.note?.status === 'approved' && after.json?.note?.createdTaskIds?.length === 1 && after.json?.note?.items?.map((i: any) => i.decision).sort().join() === 'created,skipped');
  check('the on-disk store is private (0600)', (fs.statSync('.questo-meeting-notes.json').mode & 0o777) === 0o600);

  /* ── Rate limit ──────────────────────────────────────────── */
  let limited = 0;
  for (let i = 0; i < 40 && !limited; i += 1) {
    const r = await http('POST', '/api/meeting-notes', { token: ownerA, org: orgA, body: { text: `Ann: filler number ${i} with enough words to be accepted as a transcript.` } });
    if (r.status === 429) limited = i + 1;
  }
  check('creating notes is rate limited per workspace (429 before 40 more)', limited > 0 && limited <= 31, String(limited));
  check('the other workspace is not affected by that limit', (await http('POST', '/api/meeting-notes', { token: ownerB, org: orgB, body: { text: TRANSCRIPT } })).status === 202);
} catch (err) {
  console.error('E2E crashed:', err);
  failures += 1;
} finally {
  await stopServer();
  smtp.close();
  slack.stop(true);
  groq.stop(true);
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
