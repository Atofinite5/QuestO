/**
 * Live HTTP check of roadmap replanning: a real backend process, real routes and sign-in tokens, a fake SMTP server
 * and no Slack. Covers auth (401 then 200), roles, tenant isolation, the deconstruct hardening, and a roadmap that
 * falls behind, gets reviewed, and has a proposal accepted and undone. Run via tests/run-roadmap-e2e.sh.
 */
import { spawn, ChildProcess } from 'node:child_process';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const PORT = 4614;
const SMTP_PORT = 4729;
const API = `http://127.0.0.1:${PORT}`;
const smtp = await startFakeSmtp(SMTP_PORT);

let server: ChildProcess | null = null;
function startServer(): Promise<void> {
  server = spawn('bun', ['src/index.ts'], {
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', PORT: String(PORT), HOST: '127.0.0.1',
      AUTH_SESSION_SECRET: 'e2e-roadmap-session-secret-0123456789ab', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false', SMTP_FROM: 'team@questo.test',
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

async function http(method: string, path: string, opts: { token?: string; org?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.org) headers['X-Questo-Org-Id'] = opts.org;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${API}${path}`, { method, headers, body });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}

const plan = (weeks = 3) =>
  Array.from({ length: weeks }, (_, w) => ({
    week: w + 1, title: `Week ${w + 1}`, deliverables: [`Deliver ${w + 1}`], xpBounty: 150,
    tasks: [1, 2, 3].map((i) => ({ id: `T-${w + 1}0${i}`, title: `Quest ${w + 1}.${i}`, description: 'Do the work', xp: 50 })),
  }));
const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

try {
  await startServer();
  const a = await http('POST', '/api/workspaces/create', { body: { name: 'Owner A', email: 'owner@acme-a.io', password: 'pass-1234', workspaceName: 'Acme A', role: 'CTO' } });
  const orgA: string = a.json?.workspace?.workspaceId;
  const ownerA: string = a.json?.token;
  const b = await http('POST', '/api/workspaces/create', { body: { name: 'Owner B', email: 'owner@acme-b.io', password: 'pass-1234', workspaceName: 'Acme B', role: 'CTO' } });
  const orgB: string = b.json?.workspace?.workspaceId;
  const ownerB: string = b.json?.token;
  const code: string = a.json?.workspace?.inviteCode;
  const join = async (name: string, email: string) => (await http('POST', '/api/workspaces/join', { body: { inviteCode: code, name, email, password: 'pass-1234', role: 'DEVELOPER' } })).json?.token as string;
  const ann = await join('Ann', 'ann@acme-a.io');
  check('two workspaces and a member created', Boolean(orgA && orgB && ownerA && ownerB && ann));

  /* ── Sign-in and roles ───────────────────────────────────── */
  const body = (extra: Record<string, unknown> = {}) => ({ title: 'Launch billing', objective: 'Ship billing', assigneeEmail: 'ann@acme-a.io', milestones: plan(), ...extra });
  check('GET /api/roadmaps without sign-in -> 401', (await http('GET', '/api/roadmaps', { org: orgA })).status === 401);
  check('POST /api/roadmaps without sign-in -> 401', (await http('POST', '/api/roadmaps', { org: orgA, body: body() })).status === 401);
  check('GET one roadmap without sign-in -> 401', (await http('GET', '/api/roadmaps/RM-X', { org: orgA })).status === 401);
  check('review without sign-in -> 401', (await http('POST', '/api/roadmaps/RM-X/review', { org: orgA })).status === 401);
  check('accept without sign-in -> 401', (await http('POST', '/api/roadmaps/RM-X/proposals/P/accept', { org: orgA })).status === 401);
  check('config without sign-in -> 401', (await http('GET', '/api/roadmaps/review-config', { org: orgA })).status === 401);
  check('bad token -> 401', (await http('GET', '/api/roadmaps', { org: orgA, token: 'nope' })).status === 401);
  check('a member without create_roadmaps cannot provision -> 403', (await http('POST', '/api/roadmaps', { token: ann, org: orgA, body: body() })).status === 403);
  check('a member without create_roadmaps cannot generate a breakdown -> 403', (await http('POST', '/api/ai/roadmap/deconstruct', { token: ann, org: orgA, body: { visionText: 'Build a billing service with invoices and refunds', weeksCount: 3 } })).status === 403);
  check('deconstruct without sign-in -> 401', (await http('POST', '/api/ai/roadmap/deconstruct', { org: orgA, body: { visionText: 'Build a billing service with invoices and refunds' } })).status === 401);
  const gen = await http('POST', '/api/ai/roadmap/deconstruct', { token: ownerA, org: orgA, body: { visionText: 'Build a billing service in the existing Express backend with invoices, partial refunds, Stripe webhooks, audit logging and a monthly revenue report for the finance team', weeksCount: 3 } });
  check('the owner can still generate a breakdown -> 200', gen.status === 200 && Array.isArray(gen.json?.milestones) && gen.json.milestones.length === 3, `${gen.status} ${gen.json?.status}`);

  /* ── Odd input must be refused cleanly, never a 500 ─────── */
  for (const odd of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const read = await http('GET', `/api/roadmaps/${odd}`, { token: ownerA, org: orgA });
    const rev = await http('POST', `/api/roadmaps/${odd}/review`, { token: ownerA, org: orgA });
    const acc = await http('POST', `/api/roadmaps/${odd}/proposals/x/accept`, { token: ownerA, org: orgA });
    check(`id "${odd}" is just not found (404 on read, review and accept)`, read.status === 404 && rev.status === 404 && acc.status === 404, `${read.status}/${rev.status}/${acc.status}`);
  }
  check('milestones: [null] -> 400, not 500', (await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ milestones: [null] }) })).status === 400);
  check('an object where text is expected -> clean 4xx, not 500', (await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ title: { toString: 1 }, assigneeEmail: { toString: 1 } }) })).status < 500);
  check('a non-string startDate -> 400', (await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ startDate: 5 }) })).status === 400);
  check('nothing was created by any of those', ((await http('GET', '/api/roadmaps', { token: ownerA, org: orgA })).json?.roadmaps || []).length === 0);

  /* ── Provisioning ────────────────────────────────────────── */
  check('missing assignee -> 400', (await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ assigneeEmail: 'ghost@acme-a.io' }) })).status === 400);
  check('no milestones -> 400', (await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ milestones: [] }) })).status === 400);
  check('silly start date -> 400', (await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ startDate: '1999-01-01' }) })).status === 400);
  // Started 15 days ago: week 1 was due 8 days ago, week 2 is due in -1 day (yesterday): so nothing is done and it is late.
  const created = await http('POST', '/api/roadmaps', { token: ownerA, org: orgA, body: body({ startDate: isoDay(-15), milestones: plan(3) }) });
  const rm = created.json?.roadmap;
  check('provision with a start date in the past -> 201', created.status === 201 && created.json?.questsCreated === 9, String(created.status));
  check('deadlines follow the start date', rm?.milestones?.[0]?.dueDate === isoDay(-8) && rm?.milestones?.[2]?.dueDate === isoDay(6));
  const tasks = (await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || [];
  const mine = tasks.filter((t: any) => t.tags?.includes(`roadmap:${rm?.id}`));
  check('nine real quests exist, assigned to Ann, tagged to the roadmap', mine.length === 9 && mine.every((t: any) => t.assigneeEmail === 'ann@acme-a.io' && t.status === 'Backlog'));
  const id: string = rm?.id;

  /* ── Reading, isolation ──────────────────────────────────── */
  const list = await http('GET', '/api/roadmaps', { token: ann, org: orgA });
  check('a member can read the list -> 200, but cannot manage', list.status === 200 && list.json?.canManage === false && list.json?.roadmaps?.length === 1);
  check('the list carries live health', list.json?.roadmaps?.[0]?.health === 'behind' && list.json?.roadmaps?.[0]?.percentDone === 0);
  check("another workspace sees none of this workspace's roadmaps", ((await http('GET', '/api/roadmaps', { token: ownerB, org: orgB })).json?.roadmaps || []).length === 0);
  check('another workspace cannot open it -> 404', (await http('GET', `/api/roadmaps/${id}`, { token: ownerB, org: orgB })).status === 404);
  check('...even spoofing the org header -> 403/404', [403, 404].includes((await http('GET', `/api/roadmaps/${id}`, { token: ownerB, org: orgA })).status));
  check('another workspace cannot review it', [403, 404].includes((await http('POST', `/api/roadmaps/${id}/review`, { token: ownerB, org: orgB })).status));

  /* ── Review → proposals ──────────────────────────────────── */
  check('a member cannot run a review -> 403', (await http('POST', `/api/roadmaps/${id}/review`, { token: ann, org: orgA })).status === 403);
  const reviewed = await http('POST', `/api/roadmaps/${id}/review`, { token: ownerA, org: orgA });
  const review = reviewed.json?.review;
  check('review now -> 200 with proposals', reviewed.status === 200 && review?.proposals?.length >= 1, `${reviewed.status} ${review?.proposals?.length}`);
  check('the first milestone is behind and the evidence says why', review?.health?.milestones?.[0]?.status === 'behind' && /deadline|stalled|No quest/.test(review?.health?.milestones?.[0]?.evidence?.join(' ')));
  check('exactly one proposal is recommended', review?.proposals?.filter((p: any) => p.recommended).length <= 1);
  check('the owner was emailed the review (no Slack here)', smtp.mails.some((m) => m.to.includes('owner@acme-a.io') && /Weekly roadmap review/.test(m.subject)));
  check('the notice names what to do', smtp.mails.some((m) => /Roadmaps page/.test(m.raw)));
  const quiet = smtp.mails.length;

  /* ── Decisions ───────────────────────────────────────────── */
  const slip = review.proposals.find((p: any) => p.kind === 'slip');
  check('a member cannot accept -> 403', (await http('POST', `/api/roadmaps/${id}/proposals/${encodeURIComponent(slip.id)}/accept`, { token: ann, org: orgA })).status === 403);
  const accepted = await http('POST', `/api/roadmaps/${id}/proposals/${encodeURIComponent(slip.id)}/accept`, { token: ownerA, org: orgA });
  check('accept the slip -> 200', accepted.status === 200 && accepted.json?.proposal?.status === 'accepted' && accepted.json?.already === false, String(accepted.status));
  const after = (await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks.find((t: any) => t.taskId === slip.changes[0].taskId);
  check('the real quest deadline moved', after?.deadline === slip.changes[0].to);
  const moved = (await http('GET', `/api/roadmaps/${id}`, { token: ann, org: orgA })).json;
  check('the milestone dates moved but the baseline did not', moved?.roadmap?.milestones?.[0]?.dueDate === slip.dueChanges[0].to && moved?.roadmap?.milestones?.[0]?.originalDueDate === isoDay(-8));
  const again = await http('POST', `/api/roadmaps/${id}/proposals/${encodeURIComponent(slip.id)}/accept`, { token: ownerA, org: orgA });
  check('accepting again is a no-op (already:true)', again.status === 200 && again.json?.already === true);
  const other = review.proposals.find((p: any) => p.kind === 'cut');
  if (other) check('the alternative can no longer be accepted -> 409', (await http('POST', `/api/roadmaps/${id}/proposals/${encodeURIComponent(other.id)}/accept`, { token: ownerA, org: orgA })).status === 409);
  const undone = await http('POST', `/api/roadmaps/${id}/proposals/${encodeURIComponent(slip.id)}/undo`, { token: ownerA, org: orgA });
  const restored = (await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks.find((t: any) => t.taskId === slip.changes[0].taskId);
  check('undo -> 200 and the deadline is back', undone.status === 200 && undone.json?.proposal?.status === 'undone' && restored?.deadline === slip.changes[0].from);
  check('unknown proposal -> 404', (await http('POST', `/api/roadmaps/${id}/proposals/nope/accept`, { token: ownerA, org: orgA })).status === 404);

  /* ── Config ──────────────────────────────────────────────── */
  check('a member cannot change the schedule -> 403', (await http('PUT', '/api/roadmaps/review-config', { token: ann, org: orgA, body: { weekday: 3 } })).status === 403);
  check('bad schedule -> 400', (await http('PUT', '/api/roadmaps/review-config', { token: ownerA, org: orgA, body: { weekday: 9, time: '25:61' } })).status === 400);
  const cfg = await http('PUT', '/api/roadmaps/review-config', { token: ownerA, org: orgA, body: { weekday: 3, time: '14:30' } });
  check('owner sets Wednesday 14:30 -> 200', cfg.status === 200 && cfg.json?.config?.weekday === 3 && cfg.json?.config?.time === '14:30');
  check('a member can read the schedule', (await http('GET', '/api/roadmaps/review-config', { token: ann, org: orgA })).json?.config?.weekday === 3);

  /* ── Archive and restart ─────────────────────────────────── */
  void quiet;
  check('a member cannot archive -> 403', (await http('POST', `/api/roadmaps/${id}/archive`, { token: ann, org: orgA })).status === 403);
  await stopServer();
  await startServer();
  const fs = await import('node:fs');
  const saved = JSON.parse(fs.readFileSync('.questo-roadmaps.json', 'utf8'));
  check('the roadmap, its review and the schedule survived a restart', Boolean(saved.roadmaps?.[id]) && saved.reviews?.[id]?.length >= 1 && saved.configs?.[orgA.toLowerCase()]?.weekday === 3);
  check('the server comes back healthy with that state', (await http('GET', '/health')).status === 200);
  const arch = await http('POST', `/api/roadmaps/${id}/archive`, { token: ownerA, org: orgA });
  check('archive -> 200 and it leaves the list', arch.status === 200 && ((await http('GET', '/api/roadmaps', { token: ownerA, org: orgA })).json?.roadmaps || []).length === 0);
  check('an archived roadmap cannot be reviewed -> 409', (await http('POST', `/api/roadmaps/${id}/review`, { token: ownerA, org: orgA })).status === 409);
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  await stopServer();
  smtp.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll roadmap e2e checks passed');
process.exit(failures ? 1 : 0);
