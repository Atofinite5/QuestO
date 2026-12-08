/**
 * Live HTTP end-to-end check of the standup agent: real backend process, real routes, signed Slack webhooks,
 * Slack Web API mocked over HTTP. Run via tests/run-standup-e2e.sh (sandboxed copy, Supabase disabled).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn, ChildProcess } from 'node:child_process';

const PORT = 4610;
const API = `http://127.0.0.1:${PORT}`;
const SIGNING = 'e2e-signing-secret';
const OWNER = 'owner.e2e@acme-e2e.io';

const calls: Array<{ method: string; body: any }> = [];
const mock = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.slice(1);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    calls.push({ method, body });
    const json = (o: unknown) =>
      new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write,im:history,users:read,users:read.email' } });
    if (method === 'users.lookupByEmail') return body.email === OWNER ? json({ ok: true, user: { id: 'UOWNER', tz: 'Asia/Kolkata' } }) : json({ ok: false, error: 'users_not_found' });
    if (method === 'conversations.open') return json({ ok: true, channel: { id: `D${body.users}` } });
    if (method === 'chat.postMessage') return json({ ok: true, ts: `${Date.now()}.0001`, channel: body.channel });
    if (method === 'chat.update' || method === 'auth.test') return json({ ok: true });
    return json({ ok: false, error: 'unknown_method' });
  },
});

let server: ChildProcess | null = null;
function startServer(): Promise<void> {
  server = spawn('bun', ['src/index.ts'], {
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: 'development',
      PORT: String(PORT),
      HOST: '127.0.0.1',
      AUTH_SESSION_SECRET: 'e2e-session-secret-0123456789abcdef',
      SLACK_API_BASE: `http://127.0.0.1:${mock.port}`,
      SLACK_SIGNING_SECRET: SIGNING,
      FRONTEND_URL: 'http://localhost:5173',
      QUESTO_WATCHDOG: 'off',
      QUESTO_STANDUP_AGENT: 'off',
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

async function http(method: string, path: string, opts: { token?: string; org?: string; body?: unknown; raw?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.org) headers['X-Questo-Org-Id'] = opts.org;
  let body: string | undefined;
  if (opts.raw !== undefined) body = opts.raw;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${API}${path}`, { method, headers, body });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* empty body */
  }
  return { status: res.status, json, text };
}

function slackSigned(raw: string, contentType: string, secret = SIGNING) {
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = `v0=${crypto.createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex')}`;
  return { 'Content-Type': contentType, 'X-Slack-Request-Timestamp': ts, 'X-Slack-Signature': sig };
}

const waitFor = async (fn: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

try {
  await startServer();
  const created = await http('POST', '/api/workspaces/create', {
    body: { name: 'Owner E2E', email: OWNER, password: 'pass-e2e-1234', workspaceName: 'Acme E2E', role: 'CTO' },
  });
  check('create workspace -> 201', created.status === 201, String(created.status));
  const token: string = created.json?.token;
  const org: string = created.json?.workspace?.workspaceId || created.json?.user?.companyId;
  check('got token and org id', Boolean(token && org), org);

  // Connect Slack for the workspace the way OAuth would persist it, then restart (also proves state survives restarts).
  await stopServer();
  fs.writeFileSync(
    '.questo-integrations.json',
    JSON.stringify({
      schemaVersion: 2,
      workspaceSlackAuth: {
        [org.toLowerCase()]: {
          companyId: org.toLowerCase(), teamId: 'TE2E', teamName: 'Acme E2E', accessToken: 'xoxb-e2e',
          defaultChannelId: 'CSUMMARY', defaultChannelName: 'standups', channels: [], memberCount: 1, connectedAt: new Date().toISOString(),
        },
      },
    })
  );
  await startServer();

  // Auth on the new and the hardened routes.
  check('GET /api/standup-agent/status no auth -> 401', (await http('GET', '/api/standup-agent/status', { org })).status === 401);
  check('GET /api/standup-agent/status bad token -> 401', (await http('GET', '/api/standup-agent/status', { org, token: 'nope' })).status === 401);
  const status = await http('GET', '/api/standup-agent/status', { org, token });
  check('GET /api/standup-agent/status valid -> 200', status.status === 200, String(status.status));
  check('status shows Slack connected with all scopes', status.json?.slack?.connected === true && status.json?.slack?.missingScopes?.length === 0);
  check('POST /api/slack/nudge no auth -> 401', (await http('POST', '/api/slack/nudge', { body: { email: OWNER } })).status === 401);
  check('GET /api/github/standup-autofill no auth -> 401', (await http('GET', '/api/github/standup-autofill')).status === 401);
  check('GET /api/github/standup-autofill valid -> 200', (await http('GET', '/api/github/standup-autofill', { org, token })).status === 200);
  check('POST /api/ai/standup/triage no auth -> 401', (await http('POST', '/api/ai/standup/triage', { body: { blockers: 'x' } })).status === 401);
  const triage = await http('POST', '/api/ai/standup/triage', { org, token, body: { internName: 'Sam', blockers: 'waiting on API key' } });
  check('POST /api/ai/standup/triage valid -> 200', triage.status === 200 && Boolean(triage.json?.draftedDirective), triage.json?.provider);
  check('POST /api/ai/standup/synthesize no auth -> 401', (await http('POST', '/api/ai/standup/synthesize', { body: { noteText: 'x' } })).status === 401);

  // Config validation and update.
  const bad = await http('PUT', '/api/standup-agent/config', { org, token, body: { askAt: '9am', defaultTimezone: 'Nowhere/City' } });
  check('PUT config invalid -> 400', bad.status === 400 && bad.json?.errors?.length === 2, bad.json?.message);
  const put = await http('PUT', '/api/standup-agent/config', { org, token, body: { enabled: true, participants: 'all', defaultTimezone: 'Asia/Kolkata' } });
  check('PUT config valid -> 200', put.status === 200 && put.json?.config?.enabled === true);
  const ovr = await http('PUT', '/api/standup-agent/config', { org, token, body: { memberOverrides: { [OWNER]: { timezone: 'America/New_York', askAt: '08:15', nudgeAt: '10:00' } } } });
  check('PUT per-person override -> 200', ovr.status === 200 && ovr.json?.config?.memberOverrides?.[OWNER]?.timezone === 'America/New_York');
  const badOvr = await http('PUT', '/api/standup-agent/config', { org, token, body: { memberOverrides: { [OWNER]: { askAt: '11:00', nudgeAt: '10:00' } } } });
  check('PUT per-person reminder before ask -> 400', badOvr.status === 400, badOvr.json?.message);
  const ppl = await http('GET', '/api/standup-agent/status', { org, token });
  const me = (ppl.json?.people || []).find((p: any) => p.email === OWNER);
  check('status shows the override as the effective schedule', me?.timezone === 'America/New_York' && me?.timezoneSource === 'override' && me?.askAt === '08:15', JSON.stringify(me));
  check('PUT reset per-person override -> 200', (await http('PUT', '/api/standup-agent/config', { org, token, body: { memberOverrides: { [OWNER]: null } } })).json?.config?.memberOverrides?.[OWNER] === undefined);
  check('POST /run bad action -> 400', (await http('POST', '/api/standup-agent/run', { org, token, body: { action: 'explode' } })).status === 400);

  // Ask now -> DM with prompt.
  const ask = await http('POST', '/api/standup-agent/run', { org, token, body: { action: 'ask', email: OWNER } });
  check('POST /run ask -> 200 and owner asked', ask.status === 200 && ask.json?.report?.asked?.includes(OWNER), JSON.stringify(ask.json?.report));
  const prompt = calls.find((c) => c.method === 'chat.postMessage' && c.body.channel === 'DUOWNER');
  check('prompt DM delivered with buttons', Boolean(prompt) && JSON.stringify(prompt?.body.blocks).includes('standup_skip'));

  // Unsigned and wrongly-signed Slack events are rejected.
  const dmEvent = (text: string) =>
    JSON.stringify({ type: 'event_callback', team_id: 'TE2E', event_id: `Ev${Date.now()}${Math.random()}`, event: { type: 'message', channel_type: 'im', channel: 'DUOWNER', user: 'UOWNER', text, ts: `${Date.now() / 1000}` } });
  const raw1 = dmEvent('done: wired the billing webhook\ntoday: write tests\nblockers: waiting on prod API key from vendor');
  check('Slack event unsigned -> 401', (await http('POST', '/api/integrations/slack/webhook', { raw: raw1, headers: { 'Content-Type': 'application/json' } })).status === 401);
  check('Slack event wrong secret -> 401', (await http('POST', '/api/integrations/slack/webhook', { raw: raw1, headers: slackSigned(raw1, 'application/json', 'wrong') })).status === 401);
  const ev = await http('POST', '/api/integrations/slack/webhook', { raw: raw1, headers: slackSigned(raw1, 'application/json') });
  check('Slack DM reply signed -> 200', ev.status === 200, String(ev.status));

  const confirmed = await waitFor(() => calls.some((c) => c.method === 'chat.postMessage' && c.body.channel === 'DUOWNER' && /Logged as `EOD-/.test(c.body.text || '')));
  check('confirmation posted in DM thread', confirmed);
  const eods = await http('GET', '/api/eods', { org, token });
  const mine = (eods.json?.eods || []).filter((e: any) => e.internEmail === OWNER);
  check('EOD stored for the workspace with blocker', mine.length === 1 && mine[0].hasBlocker === true && /prod API key/.test(mine[0].blockers), JSON.stringify(mine[0]?.blockers));
  check('EOD stored under the exact workspace id (Postgres filters are case-sensitive)', mine[0]?.orgId === org, `${mine[0]?.orgId} vs ${org}`);
  check('EOD contents come from the reply', /wired the billing webhook/.test(mine[0]?.doneYesterday || '') && /write tests/.test(mine[0]?.plannedToday || ''));
  check('Slack reply was not also turned into a P0 backlog quest', !((await http('GET', '/api/tasks', { org, token })).json?.tasks || []).some((t: any) => String(t.taskId).startsWith('SLK-')));

  // Button click after submission: signed interactivity payload.
  const action = `payload=${encodeURIComponent(JSON.stringify({ type: 'block_actions', team: { id: 'TE2E' }, user: { id: 'UOWNER' }, actions: [{ action_id: 'standup_skip', value: `${org.toLowerCase()}|${OWNER}|${status.json?.today}` }] }))}`;
  const act = await http('POST', '/api/integrations/slack/webhook', { raw: action, headers: slackSigned(action, 'application/x-www-form-urlencoded') });
  check('Slack interactivity signed -> 200', act.status === 200, String(act.status));
  check('button after submission says already logged', await waitFor(() => calls.some((c) => c.method === 'chat.postMessage' && /Already logged/.test(c.body.text || ''))));

  // Summary.
  const sum = await http('POST', '/api/standup-agent/run', { org, token, body: { action: 'summary' } });
  check('POST /run summary -> 200 posted', sum.status === 200 && sum.json?.report?.summary?.posted === true, JSON.stringify(sum.json?.report?.summary));
  const summaryMsg = calls.filter((c) => c.method === 'chat.postMessage' && c.body.channel === 'CSUMMARY').at(-1);
  check('summary in channel shows 1/1 and the blocker', /1\/1 checked in/.test(summaryMsg?.body.text || '') && /prod API key/.test(summaryMsg?.body.text || ''));

  // Web submission still works without auth for existing callers (n8n), and the nudge route DMs.
  const web = await http('POST', '/api/eods', { org, body: { internEmail: 'web.e2e@acme-e2e.io', tasksCompleted: 'web form', blockers: 'none' } });
  check('POST /api/eods (web form) -> 201', web.status === 201 && web.json?.result?.updateId?.startsWith('EOD-'));
  const nudge = await http('POST', '/api/slack/nudge', { org, token, body: { name: 'Owner', email: OWNER } });
  check('POST /api/slack/nudge valid -> 200 via DM', nudge.status === 200 && nudge.json?.slack?.via === 'dm', JSON.stringify(nudge.json));

  // Restart: run state persisted.
  if (process.env.E2E_VERBOSE) {
    const pre = await http('GET', '/api/standup-agent/status', { org, token });
    console.log('pre-restart runs', JSON.stringify(pre.json?.runs), 'file exists', fs.existsSync('.questo-standup-agent.json'));
  }
  await stopServer();
  if (process.env.E2E_VERBOSE) console.log('file after stop', fs.existsSync('.questo-standup-agent.json') ? fs.readFileSync('.questo-standup-agent.json', 'utf8').slice(0, 400) : 'MISSING');
  await startServer();
  const after = await http('GET', '/api/standup-agent/status', { org, token });
  const run = (after.json?.runs || []).find((r: any) => r.email === OWNER);
  check('after restart the run is still submitted', run?.status === 'submitted' && /^EOD-/.test(run?.updateId || ''), run?.status);
  check('after restart the summary is remembered', after.json?.lastSummary?.submitted === 1);
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  await stopServer();
  mock.stop(true);
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll e2e checks passed');
process.exit(failures ? 1 : 0);
