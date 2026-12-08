/**
 * Live HTTP check of leave rebalancing: a real backend process, real routes, real sign-in tokens, a Slack mock and a
 * fake SMTP server. Covers auth (401, then 200), tenant isolation, forged input, document privacy and the full chain.
 * Run via tests/run-leave-e2e.sh (sandboxed copy, Supabase disabled).
 */
import { spawn, ChildProcess } from 'node:child_process';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const PORT = 4612;
const SMTP_PORT = 4726;
const API = `http://127.0.0.1:${PORT}`;
const smtp = await startFakeSmtp(SMTP_PORT);

const slackPosts: Array<{ channel: string; text: string }> = [];
const slack = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.slice(1);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write' } });
    if (method === 'users.lookupByEmail') return json({ ok: true, user: { id: `U${String(body.email).split('@')[0].toUpperCase().slice(0, 8)}`, tz: 'Asia/Kolkata' } });
    if (method === 'conversations.open') return json({ ok: true, channel: { id: `D${body.users}` } });
    if (method === 'chat.postMessage') {
      slackPosts.push({ channel: body.channel, text: String(body.text) });
      return json({ ok: true, ts: `${Date.now()}.1`, channel: body.channel });
    }
    return json({ ok: true });
  },
});

let server: ChildProcess | null = null;
function startServer(): Promise<void> {
  server = spawn('bun', ['src/index.ts'], {
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'development', PORT: String(PORT), HOST: '127.0.0.1',
      AUTH_SESSION_SECRET: 'e2e-leave-session-secret-0123456789abcdef', SLACK_API_BASE: `http://127.0.0.1:${slack.port}`,
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false', SMTP_FROM: 'team@questo.test',
      FRONTEND_URL: 'http://localhost:5173', QUESTO_WATCHDOG: 'off', QUESTO_STANDUP_AGENT: 'off', QUESTO_LEAVE_REBALANCE: 'off',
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
  return { status: res.status, json, text, type: res.headers.get('content-type') || '' };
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

  /* ── Two workspaces, so isolation can be checked ───────────── */
  const a = await http('POST', '/api/workspaces/create', { body: { name: 'Owner A', email: 'owner@acme-a.io', password: 'pass-1234', workspaceName: 'Acme A', role: 'CTO' } });
  const orgA: string = a.json?.workspace?.workspaceId;
  const ownerA: string = a.json?.token;
  const b = await http('POST', '/api/workspaces/create', { body: { name: 'Owner B', email: 'owner@acme-b.io', password: 'pass-1234', workspaceName: 'Acme B', role: 'CTO' } });
  const orgB: string = b.json?.workspace?.workspaceId;
  const ownerB: string = b.json?.token;
  check('two workspaces created', Boolean(orgA && orgB && ownerA && ownerB), `${orgA} ${orgB}`);

  const code: string = a.json?.workspace?.inviteCode;
  const join = async (name: string, email: string) => (await http('POST', '/api/workspaces/join', { body: { inviteCode: code, name, email, password: 'pass-1234', role: 'DEVELOPER' } })).json?.token as string;
  const ann = await join('Ann', 'ann@acme-a.io');
  const bo = await join('Bo', 'bo@acme-a.io');
  const cy = await join('Cy', 'cy@acme-a.io');
  check('members joined', Boolean(ann && bo && cy));

  for (const t of [
    { taskId: 'QST-A1', title: 'Fix billing webhook', priority: 'P0 - Blocker', assignee: 'Ann', assigneeEmail: 'ann@acme-a.io', status: 'In Progress' },
    { taskId: 'QST-A2', title: 'Write release notes', priority: 'P2 - Medium', assignee: 'Ann', assigneeEmail: 'ann@acme-a.io', status: 'In Progress', deadline: '2026-12-16' },
    { taskId: 'QST-B1', title: 'Refactor auth', priority: 'P2 - Medium', assignee: 'Bo', assigneeEmail: 'bo@acme-a.io', status: 'In Progress' },
  ]) await http('POST', '/api/tasks', { token: ownerA, org: orgA, body: t });

  /* ── Sign-in is required everywhere ─────────────────────────── */
  const filing = { employeeEmail: 'ann@acme-a.io', employeeName: 'Ann', leaveType: 'Sick leave', startDate: '2026-12-15', endDate: '2026-12-17', reason: 'Surgery recovery', documentName: 'note.pdf', documentUrl: 'data:application/pdf;base64,AAAA' };
  check('POST /api/leaves without sign-in -> 401', (await http('POST', '/api/leaves', { org: orgA, body: filing })).status === 401);
  check('GET /api/leaves without sign-in -> 401', (await http('GET', '/api/leaves', { org: orgA })).status === 401);
  check('PATCH status without sign-in -> 401', (await http('PATCH', '/api/leaves/LVE-1/status', { org: orgA, body: { status: 'Approved' } })).status === 401);
  check('GET rebalance without sign-in -> 401', (await http('GET', '/api/leaves/LVE-1/rebalance', { org: orgA })).status === 401);
  check('bad token -> 401', (await http('GET', '/api/leaves', { org: orgA, token: 'nope' })).status === 401);

  /* ── Filing leave: forged input is ignored ──────────────────── */
  const forgedOther = await http('POST', '/api/leaves', { token: ann, org: orgA, body: { ...filing, employeeEmail: 'bo@acme-a.io' } });
  check('a member cannot file leave for someone else -> 403', forgedOther.status === 403);
  const badDates = await http('POST', '/api/leaves', { token: ann, org: orgA, body: { ...filing, startDate: '2026-12-17', endDate: '2026-12-15' } });
  check('end before start -> 400', badDates.status === 400, badDates.json?.message);
  check('non-date -> 400', (await http('POST', '/api/leaves', { token: ann, org: orgA, body: { ...filing, startDate: 'next week' } })).status === 400);
  const filed = await http('POST', '/api/leaves', {
    token: ann, org: orgA, body: { ...filing, leaveId: 'LVE-FORGED', status: 'Approved', streakProtected: true, tasksRescheduled: 9, approverEmail: 'owner@acme-a.io' },
  });
  const leave = filed.json?.leave;
  check('filing with forged status -> 201 but Pending, unprotected, 0 rescheduled', filed.status === 201 && leave?.status === 'Pending' && leave?.streakProtected === false && leave?.tasksRescheduled === 0, JSON.stringify({ s: leave?.status, p: leave?.streakProtected, r: leave?.tasksRescheduled }));
  check('days counted by the server', leave?.daysCount === 3);
  const id: string = leave?.leaveId;
  const second = await http('POST', '/api/leaves', { token: bo, org: orgA, body: { ...filing, employeeEmail: 'bo@acme-a.io', employeeName: 'Bo', leaveId: id } });
  check('a reused leave id cannot overwrite the first leave', second.status === 201 && second.json?.leave?.leaveId !== id && (await http('GET', '/api/leaves', { token: ownerA, org: orgA })).json?.leaves.find((l: any) => l.leaveId === id)?.employeeEmail === 'ann@acme-a.io');

  /* ── Who may decide ─────────────────────────────────────────── */
  check('member approving leave -> 403', (await http('PATCH', `/api/leaves/${id}/status`, { token: bo, org: orgA, body: { status: 'Approved' } })).status === 403);
  check('owner of the leave approving own -> 403', (await http('PATCH', `/api/leaves/${id}/status`, { token: ann, org: orgA, body: { status: 'Approved' } })).status === 403);
  check('another workspace\'s owner approving it -> 403/404', [403, 404].includes((await http('PATCH', `/api/leaves/${id}/status`, { token: ownerB, org: orgA, body: { status: 'Approved' } })).status));
  check('same, without spoofing the org header -> 404', (await http('PATCH', `/api/leaves/${id}/status`, { token: ownerB, org: orgB, body: { status: 'Approved' } })).status === 404);
  check('member reading the plan -> 403', (await http('GET', `/api/leaves/${id}/rebalance`, { token: bo, org: orgA })).status === 403);
  check('invalid status -> 400', (await http('PATCH', `/api/leaves/${id}/status`, { token: ownerA, org: orgA, body: { status: 'Maybe' } })).status === 400);
  check('unknown leave -> 404', (await http('PATCH', '/api/leaves/LVE-NOPE/status', { token: ownerA, org: orgA, body: { status: 'Approved' } })).status === 404);

  /* ── Document privacy ───────────────────────────────────────── */
  const list = (token: string) => http('GET', '/api/leaves', { token, org: orgA });
  const docOf = async (token: string) => (await list(token)).json?.leaves.find((l: any) => l.leaveId === id)?.documentUrl;
  check('owner sees their own document', Boolean(await docOf(ann)));
  check('an approver sees it', Boolean(await docOf(ownerA)));
  check('a teammate does not see it', (await docOf(bo)) === undefined);
  check('another workspace sees none of this workspace\'s leaves', ((await http('GET', '/api/leaves', { token: ownerB, org: orgB })).json?.leaves || []).length === 0);

  /* ── The plan, then approval with a confirmed handover ─────── */
  const preview = await http('GET', `/api/leaves/${id}/rebalance`, { token: ownerA, org: orgA });
  check('approver reads the plan preview -> 200', preview.status === 200 && preview.json?.stored === false);
  const items = preview.json?.plan?.items || [];
  const a1 = items.find((i: any) => i.taskId === 'QST-A1');
  check('P0 is proposed for cover; the dated P2 too', a1?.decision === 'reassign' && items.find((i: any) => i.taskId === 'QST-A2')?.decision === 'reassign');
  check('proposal is a teammate, never the person on leave', ['bo@acme-a.io', 'cy@acme-a.io'].includes(a1?.proposed?.email));
  check('approver gets the list of possible covers', (preview.json?.candidates || []).some((c: any) => c.email === 'cy@acme-a.io') && !(preview.json?.candidates || []).some((c: any) => c.email === 'ann@acme-a.io'));

  const approved = await http('PATCH', `/api/leaves/${id}/status`, { token: ownerA, org: orgA, body: { status: 'Approved', handover: { assignments: { 'QST-A1': 'cy@acme-a.io', 'QST-A2': null } } } });
  check('approve with confirmed handover -> 200', approved.status === 200 && approved.json?.leave?.status === 'Approved' && approved.json?.changed === true, String(approved.status));
  check('streak protected, real reschedule count (1, not the old fake 2)', approved.json?.leave?.streakProtected === true && approved.json?.leave?.tasksRescheduled === 1, JSON.stringify(approved.json?.leave));
  const steps = approved.json?.rebalance?.summary?.steps;
  check('every step done', steps && Object.values(steps).every((v) => v === 'done'), JSON.stringify(steps));
  const tasks = (await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || [];
  check('P0 moved to Cy and tagged; the other stayed with Ann', tasks.find((t: any) => t.taskId === 'QST-A1')?.assigneeEmail === 'cy@acme-a.io' && tasks.find((t: any) => t.taskId === 'QST-A1')?.tags?.includes(`handover:${id}`) && tasks.find((t: any) => t.taskId === 'QST-A2')?.assigneeEmail === 'ann@acme-a.io');

  const invite = smtp.mails.find((m) => m.to.includes('ann@acme-a.io') && /Out of office/.test(m.subject));
  check('Ann was emailed a real out-of-office invite', Boolean(invite) && invite!.ics.includes('DTSTART;VALUE=DATE:20261215') && invite!.ics.includes('X-MICROSOFT-CDO-BUSYSTATUS:OOF') && !/surgery|sick/i.test(invite!.ics), invite?.subject);
  check('Cy was told what they now own (by email: this workspace has no Slack)', await waitFor(() => smtp.mails.some((m) => m.to.includes('cy@acme-a.io') && /covering 1 quest for Ann/.test(m.subject) && m.raw.includes('QST-A1'))));
  check('no Slack call was made for a workspace without Slack', slackPosts.length === 0);
  check('nothing about the leave type or reason left the building', !slackPosts.some((p) => /surgery|sick/i.test(p.text)) && !smtp.mails.some((m) => /surgery|sick/i.test(m.raw)));

  /* ── Calendar file, repeat calls, listing ───────────────────── */
  const ics = await http('GET', `/api/leaves/${id}/ics`, { token: ann, org: orgA });
  check('owner downloads the .ics -> 200 text/calendar', ics.status === 200 && ics.type.includes('text/calendar') && ics.text.includes('METHOD:REQUEST'));
  check('a teammate cannot download it -> 403', (await http('GET', `/api/leaves/${id}/ics`, { token: bo, org: orgA })).status === 403);
  const mailsBefore = smtp.mails.length;
  const again = await http('PATCH', `/api/leaves/${id}/status`, { token: ownerA, org: orgA, body: { status: 'Approved' } });
  check('approving again is a no-op (changed:false, no extra email)', again.status === 200 && again.json?.changed === false && smtp.mails.length === mailsBefore);
  const listed = (await list(ownerA)).json?.leaves.find((l: any) => l.leaveId === id);
  check('leaves list carries the rebalance summary', listed?.rebalance?.reassigned === 1 && listed?.rebalance?.status === 'applied');
  check('pending leave has no .ics -> 409', (await http('GET', `/api/leaves/${second.json?.leave?.leaveId}/ics`, { token: bo, org: orgA })).status === 409);

  /* ── Revoke and return ──────────────────────────────────────── */
  const rejected = await http('PATCH', `/api/leaves/${id}/status`, { token: ownerA, org: orgA, body: { status: 'Rejected' } });
  check('rejecting an approved leave -> 200, unprotected, plan revoked', rejected.status === 200 && rejected.json?.leave?.streakProtected === false && rejected.json?.rebalance?.plan?.status === 'revoked');
  check('Ann was sent a calendar cancellation', smtp.mails.some((m) => m.to.includes('ann@acme-a.io') && m.ics.includes('METHOD:CANCEL')));
  check('member cannot return quests -> 403', (await http('POST', `/api/leaves/${id}/rebalance/revert`, { token: bo, org: orgA })).status === 403);
  const reverted = await http('POST', `/api/leaves/${id}/rebalance/revert`, { token: ownerA, org: orgA });
  check('return quests -> 200', reverted.status === 200 && reverted.json?.restored === 1);
  check('the quest is back with Ann', ((await http('GET', '/api/tasks', { token: ownerA, org: orgA })).json?.tasks || []).find((t: any) => t.taskId === 'QST-A1')?.assigneeEmail === 'ann@acme-a.io');
  check('returning twice -> 409', (await http('POST', `/api/leaves/${id}/rebalance/revert`, { token: ownerA, org: orgA })).status === 409);

  /* ── Bad input is the caller's error, not a 500 (review A-1, A-2) ── */
  const rawPost = async (body: string, token = ownerA) => (await fetch(`${API}/api/leaves`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-Questo-Org-Id': orgA, 'Content-Type': 'application/json' }, body })).status;
  check('malformed JSON -> 400, not 500', (await rawPost('{"employeeEmail":')) === 400);
  check('a body over the limit -> 413, not 500', (await rawPost(JSON.stringify({ x: 'a'.repeat(5_000_000) }))) === 413);
  const bigDoc = await http('POST', '/api/leaves', { token: ann, org: orgA, body: { ...filing, startDate: '2027-02-01', endDate: '2027-02-02', documentUrl: `data:application/pdf;base64,${'A'.repeat(3_200_000)}` } });
  check('a too-large document is refused loudly (413), not dropped silently', bigDoc.status === 413, String(bigDoc.status));

  /* ── Roles: Team Lead can decide and assign; approve_leaves alone cannot assign ── */
  const asLead = await http('PATCH', '/api/users/bo@acme-a.io/permissions', { token: ownerA, org: orgA, body: { role: 'TEAM_LEAD' } });
  const boLead = (await http('POST', '/api/auth/login', { body: { email: 'bo@acme-a.io', password: 'pass-1234' } })).json?.token as string;
  check('owner makes Bo a Team Lead', asLead.status === 200, `${asLead.status} ${asLead.json?.message || ''}`);
  const tl = await http('POST', '/api/leaves', { token: cy, org: orgA, body: { ...filing, employeeEmail: 'cy@acme-a.io', employeeName: 'Cy', startDate: '2027-03-01', endDate: '2027-03-02', documentUrl: undefined } });
  const tlId: string = tl.json?.leave?.leaveId;
  const tlView = await http('GET', `/api/leaves/${tlId}/rebalance`, { token: boLead || bo, org: orgA });
  check('a Team Lead can read the plan and may assign', tlView.status === 200 && tlView.json?.canAssign === true, `${tlView.status} canAssign=${tlView.json?.canAssign}`);
  const tlOwn = await http('POST', '/api/leaves', { token: boLead || bo, org: orgA, body: { ...filing, employeeEmail: 'bo@acme-a.io', employeeName: 'Bo', startDate: '2027-03-08', endDate: '2027-03-09', documentUrl: undefined } });
  check('a Team Lead cannot approve their own leave -> 403', (await http('PATCH', `/api/leaves/${tlOwn.json?.leave?.leaveId}/status`, { token: boLead || bo, org: orgA, body: { status: 'Approved' } })).status === 403);
  const tlApprove = await http('PATCH', `/api/leaves/${tlId}/status`, { token: boLead || bo, org: orgA, body: { status: 'Approved' } });
  check('a Team Lead can approve a teammate\'s leave -> 200', tlApprove.status === 200 && tlApprove.json?.leave?.status === 'Approved', String(tlApprove.status));
  const grant = await http('PATCH', '/api/users/cy@acme-a.io/permissions', { token: ownerA, org: orgA, body: { permissionGrants: ['approve_leaves'] } });
  const cyAfter = (await http('POST', '/api/auth/login', { body: { email: 'cy@acme-a.io', password: 'pass-1234' } })).json?.token as string;
  const annLeave2 = await http('POST', '/api/leaves', { token: ann, org: orgA, body: { ...filing, startDate: '2027-04-05', endDate: '2027-04-06', documentUrl: undefined } });
  const cyApprove = await http('PATCH', `/api/leaves/${annLeave2.json?.leave?.leaveId}/status`, { token: cyAfter || cy, org: orgA, body: { status: 'Approved', handover: { assignments: { 'QST-A1': 'bo@acme-a.io' } } } });
  check('approve_leaves alone can approve; the handover waits (no assign rights)', grant.status === 200 && cyApprove.status === 200 && cyApprove.json?.rebalance?.plan?.status === 'proposed', `${grant.status} ${cyApprove.status} ${cyApprove.json?.rebalance?.plan?.status}`);
  check('...and cannot apply it -> 403', (await http('POST', `/api/leaves/${annLeave2.json?.leave?.leaveId}/rebalance/apply`, { token: cyAfter || cy, org: orgA, body: { assignments: {} } })).status === 403);

  /* ── Config ─────────────────────────────────────────────────── */
  check('member cannot read config -> 403', (await http('GET', '/api/leaves/rebalance-config', { token: ann, org: orgA })).status === 403);
  check('member cannot change config -> 403', (await http('PUT', '/api/leaves/rebalance-config', { token: ann, org: orgA, body: { handover: 'auto' } })).status === 403);
  check('bad config -> 400', (await http('PUT', '/api/leaves/rebalance-config', { token: ownerA, org: orgA, body: { handover: 'sometimes' } })).status === 400);
  const cfg = await http('PUT', '/api/leaves/rebalance-config', { token: ownerA, org: orgA, body: { handover: 'auto' } });
  check('owner switches to auto -> 200', cfg.status === 200 && cfg.json?.config?.handover === 'auto');

  /* ── Auto mode applies on approval, survives a restart ──────── */
  const filed2 = await http('POST', '/api/leaves', { token: ann, org: orgA, body: { ...filing, startDate: '2026-12-21', endDate: '2026-12-22', documentUrl: undefined } });
  const id2: string = filed2.json?.leave?.leaveId;
  const auto = await http('PATCH', `/api/leaves/${id2}/status`, { token: ownerA, org: orgA, body: { status: 'Approved' } });
  check('auto mode: approval applies the proposed handover', auto.status === 200 && auto.json?.rebalance?.plan?.status === 'applied' && auto.json?.leave?.tasksRescheduled >= 1, JSON.stringify(auto.json?.rebalance?.summary));

  // Leaves live in memory when Supabase is off (as in this sandbox), so after a restart the plan is checked in its file.
  await stopServer();
  const saved = JSON.parse((await import('node:fs')).readFileSync('.questo-leave-rebalance.json', 'utf8'));
  const savedPlan = Object.values(saved.plans || {}).find((p: any) => p.leaveId === id2) as any;
  check('the plan and its results are on disk and survive a restart', savedPlan?.status === 'applied' && savedPlan?.items?.some((i: any) => i.resolution === 'reassigned') && savedPlan?.steps?.notifyCovers?.status === 'done');
  check('the saved config survived too', saved.configs?.[orgA.toLowerCase()]?.handover === 'auto');
  await startServer();
  check('server restarts cleanly with that state', (await http('GET', '/health')).status === 200);
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  await stopServer();
  slack.stop(true);
  smtp.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll leave e2e checks passed');
process.exit(failures ? 1 : 0);
