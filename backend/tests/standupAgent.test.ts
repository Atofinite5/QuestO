/**
 * Standup agent tests. Run in an isolated copy (tests/run-standup-tests.sh) so no real data files or Supabase are touched.
 * Slack is a real HTTP mock server; the agent talks to it through SLACK_API_BASE.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpStore = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'standup-agent-')), 'agent.json');
process.env.QUESTO_STANDUP_AGENT_STORE = tmpStore;

interface SlackCall {
  method: string;
  body: Record<string, any>;
}
const calls: SlackCall[] = [];
const slackUsers: Record<string, { id: string; tz: string }> = {};
let dmFailure: string | null = null;
let tsCounter = 1000;

const mock = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.replace(/^\//, '');
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    calls.push({ method, body });
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write,users:read,users:read.email' } });
    if (method === 'users.lookupByEmail') {
      const u = slackUsers[String(body.email).toLowerCase()];
      return json(u ? { ok: true, user: { id: u.id, tz: u.tz, real_name: u.id } } : { ok: false, error: 'users_not_found' });
    }
    if (method === 'conversations.open') {
      if (dmFailure) return json({ ok: false, error: dmFailure });
      return json({ ok: true, channel: { id: `D${body.users}` } });
    }
    if (method === 'chat.postMessage') return json({ ok: true, ts: String(tsCounter++), channel: body.channel });
    if (method === 'chat.update') return json({ ok: true });
    if (method === 'auth.test') return json({ ok: true, team_id: 'T1' });
    return json({ ok: false, error: 'unknown_method' });
  },
});
process.env.SLACK_API_BASE = `http://127.0.0.1:${mock.port}`;

const { store } = await import('../src/store/memoryStore.js');
const { ActivityLedger } = await import('../src/services/activityLedger.js');
const { agentDeps, clearMemberCache, clearLookupBackoff } = await import('../src/services/standupAgentCore.js');
const { StandupAgent, standupAgentTick } = await import('../src/services/standupAgent.js');
const storeMod = await import('../src/services/standupAgentStore.js');
const { submitStandup } = await import('../src/services/standupSubmission.js');
const utils = await import('../src/services/standupAgentUtils.js');

const ORG = 'ws-test-standup';
// Monday 2026-12-07 in Asia/Kolkata (UTC+5:30).
const at = (hhmm: string, day = '2026-12-07') => new Date(`${day}T${hhmm}:00+05:30`);
let clock = at('08:00');

const members = [
  { email: 'dev1@acme.io', name: 'Dev One', role: 'DEVELOPER', reportsTo: 'lead@acme.io', status: 'Active' as const },
  { email: 'dev2@acme.io', name: 'Dev Two NY', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'dev3@acme.io', name: 'Dev <!channel> Three', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'dev4@acme.io', name: 'Dev Four', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'dev5@acme.io', name: 'Dev Five', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'dev6@acme.io', name: 'Dev Six', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'ghost@acme.io', name: 'Not In Slack', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'gone@acme.io', name: 'Inactive', role: 'DEVELOPER', reportsTo: '', status: 'Inactive' as const },
  { email: 'lead@acme.io', name: 'Lea Lead', role: 'CTO', reportsTo: '', status: 'Active' as const },
];

const TZ_ORG = 'ws-test-tz';
const tzMembers = [
  { email: 'in@tz.io', name: 'India Dev', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'ny@tz.io', name: 'NewYork Dev', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'la@tz.io', name: 'LA Dev', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'early@tz.io', name: 'Early Bird', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'notz@tz.io', name: 'No Tz', role: 'DEVELOPER', reportsTo: '', status: 'Active' as const },
  { email: 'leadin@tz.io', name: 'Lead India', role: 'CTO', reportsTo: '', status: 'Active' as const },
  { email: 'leadny@tz.io', name: 'Lead NY', role: 'CEO', reportsTo: '', status: 'Active' as const },
];
const callsOf = (method: string) => calls.filter((c) => c.method === method);
const postsTo = (channel: string) => callsOf('chat.postMessage').filter((c) => c.body.channel === channel);
const run = (email: string, day = '2026-12-07') => storeMod.state.runs[storeMod.runKey(ORG, email, day)];

beforeAll(() => {
  agentDeps.now = () => clock;
  agentDeps.listMembers = async (org: string) => (org.toLowerCase() === TZ_ORG ? tzMembers : members);
  agentDeps.synthesize = async () => null; // deterministic fallback path; AI path covered separately
  Object.assign(slackUsers, {
    'dev1@acme.io': { id: 'U1', tz: 'Asia/Kolkata' },
    'dev2@acme.io': { id: 'U2', tz: 'America/New_York' },
    'dev3@acme.io': { id: 'U3', tz: 'Asia/Kolkata' },
    'dev4@acme.io': { id: 'U4', tz: 'Asia/Kolkata' },
    'dev5@acme.io': { id: 'U5', tz: 'Asia/Kolkata' },
    'dev6@acme.io': { id: 'U6', tz: 'Asia/Kolkata' },
    'lead@acme.io': { id: 'UL', tz: 'Asia/Kolkata' },
  });
  store.workspaceSlackAuth[ORG] = {
    companyId: ORG,
    teamId: 'T1',
    teamName: 'Acme',
    accessToken: 'xoxb-test',
    defaultChannelId: 'C0SUMMARY',
    defaultChannelName: 'standups',
    channels: [],
    memberCount: 9,
    connectedAt: new Date().toISOString(),
  };
  store.developerGithubAuth['dev1@acme.io'] = { email: 'dev1@acme.io', orgId: ORG, githubLogin: 'dev1gh', accessToken: '', connectedAt: '' };
  store.pullRequests.push({
    id: 'pr-1', orgId: ORG, repo: 'acme/api', prNumber: 42, title: 'Add rate limiter', branch: 'feat/rl', url: 'https://github.com/acme/api/pull/42',
    authorLogin: 'dev1gh', state: 'merged', additions: 10, deletions: 2, changedFiles: 2, createdAt: at('07:00', '2026-12-06').toISOString(),
    mergedAt: at('18:00', '2026-12-06').toISOString(), reviewers: [],
  });
  store.pullRequests.push({
    id: 'pr-x', orgId: 'other-org', repo: 'evil/repo', prNumber: 7, title: 'OTHER TENANT PR', branch: 'x', url: 'https://github.com/evil/repo/pull/7',
    authorLogin: 'dev1gh', state: 'merged', additions: 1, deletions: 1, changedFiles: 1, createdAt: at('07:00', '2026-12-06').toISOString(),
    mergedAt: at('18:00', '2026-12-06').toISOString(), reviewers: [],
  });
  ActivityLedger.record({ id: 'gh-commit-test-1', orgId: ORG, source: 'github', kind: 'push', actorEmail: 'dev1@acme.io', actorLogin: 'dev1gh', title: 'fix flaky retry test', at: at('20:00', '2026-12-06').toISOString() });
  store.tasks.push({
    taskId: 'QST-101', orgId: ORG, title: 'Ship billing webhooks', description: '', assignee: 'Dev One', assigneeEmail: 'dev1@acme.io',
    priority: 'P1 - High', status: 'In Progress', xpBounty: 50, createdAt: '2026-12-01 10:00:00', deadline: '', tags: [],
  });
  store.leaves.push({
    leaveId: 'LV-1', orgId: ORG, employeeEmail: 'dev6@acme.io', employeeName: 'Dev Six', leaveType: 'PTO', startDate: '2026-12-07', endDate: '2026-12-08',
    daysCount: 2, reason: '', status: 'Approved', streakProtected: true, tasksRescheduled: 0, submittedAt: '',
  });
  const cfg = StandupAgent.updateConfig(ORG, { enabled: true, askAt: '09:30', nudgeAt: '11:00', summaryAt: '12:00', defaultTimezone: 'Asia/Kolkata' }, 'lead@acme.io');
  expect(cfg.ok).toBe(true);
});

afterAll(() => mock.stop(true));
beforeEach(() => clearMemberCache());

describe('utils', () => {
  test('localParts handles time zones and weekdays', () => {
    expect(utils.localParts(at('09:31'), 'Asia/Kolkata')).toEqual({ date: '2026-12-07', minutes: 571, weekday: 1 });
    const ny = utils.localParts(at('09:31'), 'America/New_York');
    expect(ny.date).toBe('2026-12-06');
    expect(ny.weekday).toBe(0);
    expect(ny.minutes).toBe(23 * 60 + 1);
  });
  test('parseHm validates 24h times', () => {
    expect(utils.parseHm('09:30')).toBe(570);
    expect(utils.parseHm('24:00')).toBeNull();
    expect(utils.parseHm('9:30')).toBeNull();
  });
  test('parseStandupReply intents', () => {
    expect(utils.parseStandupReply('ok')).toEqual({ kind: 'accept' });
    expect(utils.parseStandupReply('LGTM!')).toEqual({ kind: 'accept' });
    expect(utils.parseStandupReply('skip')).toEqual({ kind: 'skip' });
    expect(utils.parseStandupReply('done: shipped auth\nfixed tests\ntoday: billing\nblockers: none')).toEqual({
      kind: 'structured', done: 'shipped auth\nfixed tests', plan: 'billing', blockers: 'none',
    });
    expect(utils.parseStandupReply('*Done:* x\n*Today:* y').kind).toBe('structured');
    expect(utils.parseStandupReply('worked on the API all day').kind).toBe('freeform');
    expect(utils.parseStandupReply('ok but I also fixed the build').kind).toBe('freeform');
  });
  test('extractBlockerSentences ignores negations', () => {
    expect(utils.extractBlockerSentences('Shipped auth. I am blocked on staging DB access.')).toBe('I am blocked on staging DB access.');
    expect(utils.extractBlockerSentences('No blockers today. All good.')).toBe('');
    expect(utils.extractBlockerSentences('Got unblocked yesterday.')).toBe('');
    expect(utils.extractBlockerSentences("I'm not blocked anymore.")).toBe('');
    expect(utils.extractBlockerSentences('There is no blocker. Stuck on flaky CI though.')).toBe('Stuck on flaky CI though.');
  });
  test('slackEscape neutralises mentions', () => {
    expect(utils.slackEscape('<!channel> & <@U1>')).toBe('&lt;!channel&gt; &amp; &lt;@U1&gt;');
  });
  test('config validation rejects bad input', () => {
    const bad = StandupAgent.updateConfig('other', { askAt: '25:00', defaultTimezone: 'Mars/Base', workdays: [], summaryChannelId: '#general' }, 'x@y.z');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.length).toBe(4);
    const order = StandupAgent.updateConfig('other', { askAt: '11:00', nudgeAt: '10:00' }, 'x@y.z');
    expect(order.ok).toBe(false);
  });
});

describe('daily flow', () => {
  test('nothing is sent before askAt', async () => {
    clock = at('09:00');
    await standupAgentTick();
    expect(callsOf('conversations.open').length).toBe(0);
  });

  test('09:31 asks IST participants only, with a grounded draft', async () => {
    clock = at('09:31');
    const [report] = await standupAgentTick();
    expect(report.asked.sort()).toEqual(['dev1@acme.io', 'dev3@acme.io', 'dev4@acme.io', 'dev5@acme.io']);
    // dev2 is in New York (Sunday 23:01), lead is not a participant, dev6 is on leave, gone is inactive.
    expect(report.failed).toEqual([{ email: 'ghost@acme.io', error: 'users_not_found' }]);
    const dm = postsTo('DU1')[0];
    const body = JSON.stringify(dm.body.blocks);
    expect(body).toContain('Merged PR #42: Add rate limiter');
    expect(body).toContain('Commit: fix flaky retry test');
    expect(body).toContain('QST-101 [In Progress]: Ship billing webhooks');
    expect(body).not.toContain('OTHER TENANT PR');
    expect(body).toContain('standup_submit_draft');
    // dev3 has no activity: no "Submit draft" button, and their name is escaped.
    const dm3 = JSON.stringify(postsTo('DU3')[0].body.blocks);
    expect(dm3).not.toContain('standup_submit_draft');
    expect(dm3).toContain('I found no GitHub or quest activity');
  });

  test('a second tick in the same window does not re-ask', async () => {
    const before = callsOf('conversations.open').length;
    clock = at('09:32');
    const [report] = await standupAgentTick();
    expect(report.asked).toEqual([]);
    expect(report.failed).toEqual([]);
    expect(callsOf('conversations.open').length).toBe(before);
  });

  test('a free-text reply with a blocker is submitted, verified and escalated to the manager', async () => {
    clock = at('10:00');
    const handled = await StandupAgent.handleDirectMessage({
      orgId: ORG, slackUserId: 'U1', text: 'Finished the rate limiter rollout. I am blocked on prod DB credentials for the migration.',
    });
    expect(handled).toBe(true);
    const r = run('dev1@acme.io');
    expect(r.status).toBe('submitted');
    expect(r.hasBlocker).toBe(true);
    expect(r.escalatedTo).toEqual(['lead@acme.io']);
    const eod = store.eods.find((e) => e.updateId === r.updateId)!;
    expect(eod.orgId).toBe(ORG);
    expect(eod.blockers).toBe('I am blocked on prod DB credentials for the migration.');
    expect(eod.doneYesterday).toContain('Finished the rate limiter rollout');
    expect(eod.plannedToday).toContain('QST-101');
    const leadDm = JSON.stringify(postsTo('DUL').at(-1)!.body);
    expect(leadDm).toContain('Blocker from Dev One');
    expect(leadDm).toContain('Suggested next step');
    const confirm = postsTo('DU1').at(-1)!.body;
    expect(confirm.thread_ts).toBe(r.promptTs);
    expect(confirm.text).toContain(r.updateId!);
    expect(callsOf('chat.update').some((c) => c.body.ts === r.promptTs)).toBe(true);
  });

  test('replying again after submission does not create a second standup', async () => {
    const count = store.eods.filter((e) => e.internEmail === 'dev1@acme.io').length;
    expect(await StandupAgent.handleDirectMessage({ orgId: ORG, slackUserId: 'U1', text: 'one more thing' })).toBe(true);
    expect(store.eods.filter((e) => e.internEmail === 'dev1@acme.io').length).toBe(count);
    expect(postsTo('DU1').at(-1)!.body.text).toContain('already logged');
  });

  test('a DM with no pending prompt falls through to normal Slack ingest', async () => {
    expect(await StandupAgent.handleDirectMessage({ orgId: ORG, slackUserId: 'U999', text: 'hello' })).toBe(false);
  });

  test('a standup submitted in the web app closes the Slack prompt', async () => {
    const res = await submitStandup({ orgId: ORG, internEmail: 'dev4@acme.io', internName: 'Dev Four', tasksCompleted: 'Docs', blockers: 'none', at: clock });
    StandupAgent.markSubmittedElsewhere(res.item);
    const r = run('dev4@acme.io');
    expect(r.status).toBe('submitted');
    expect(r.submittedVia).toBe('web');
    expect(r.updateId).toBe(res.item.updateId);
  });

  test('buttons: only the prompt owner can use them; skip marks the day off', async () => {
    const key = run('dev5@acme.io').key;
    expect((await StandupAgent.handleBlockAction({ orgId: ORG, slackUserId: 'U1', actionId: 'standup_skip', value: key })).handled).toBe(false);
    const ok = await StandupAgent.handleBlockAction({ orgId: ORG, slackUserId: 'U5', actionId: 'standup_skip', value: key });
    expect(ok.handled).toBe(true);
    expect(run('dev5@acme.io').status).toBe('skipped');
  });

  test('11:05 nudges only people still pending, once', async () => {
    clock = at('11:05');
    const [report] = await standupAgentTick();
    expect(report.nudged).toEqual(['dev3@acme.io']);
    const nudgeMsg = postsTo('DU3').at(-1)!.body;
    expect(nudgeMsg.thread_ts).toBe(run('dev3@acme.io').promptTs);
    clock = at('11:20');
    const [again] = await standupAgentTick();
    expect(again.nudged).toEqual([]);
  });

  test('restart keeps state: no duplicate asks or nudges after reload', async () => {
    StandupAgent.flush();
    storeMod.loadAgentState();
    expect(run('dev3@acme.io').status).toBe('nudged');
    clock = at('11:30');
    const [report] = await standupAgentTick();
    expect(report.asked).toEqual([]);
    expect(report.nudged).toEqual([]);
  });

  test('12:01 posts one lead summary to the channel and the leads', async () => {
    clock = at('12:01');
    const [report] = await standupAgentTick();
    expect(report.summary?.posted).toBe(true);
    const summary = postsTo('C0SUMMARY').at(-1)!.body.text as string;
    expect(summary).toContain('2/4 checked in');
    expect(summary).toContain('1 blocker');
    expect(summary).toContain('Dev One: I am blocked on prod DB credentials');
    expect(summary).toContain('Not checked in:* Dev &lt;!channel&gt; Three, Not In Slack');
    expect(summary).not.toContain('<!channel>');
    expect(summary).toContain('Dev Five');
    expect(summary).toContain('Dev Six');
    expect(postsTo('DUL').at(-1)!.body.text).toBe(summary);
    clock = at('12:30');
    const [again] = await standupAgentTick();
    expect(again.summary).toBeUndefined();
  });

  test('the New York member is asked at their own 09:30', async () => {
    clock = new Date('2026-12-07T09:31:00-05:00');
    const [report] = await standupAgentTick();
    expect(report.asked).toEqual(['dev2@acme.io']);
    expect(run('dev2@acme.io').timezone).toBe('America/New_York');
  });

  test('"ok" submits the draft as is', async () => {
    store.developerGithubAuth['dev2@acme.io'] = { email: 'dev2@acme.io', orgId: ORG, githubLogin: 'dev2gh', accessToken: '', connectedAt: '' };
    const r = run('dev2@acme.io');
    r.draft = { done: ['Merged PR #9: tidy logs'], plan: [], openBlockers: [], sources: ['Pull requests'], sinceIso: '' };
    expect(await StandupAgent.handleDirectMessage({ orgId: ORG, slackUserId: 'U2', text: 'ok' })).toBe(true);
    const eod = store.eods.find((e) => e.updateId === run('dev2@acme.io').updateId)!;
    expect(eod.doneYesterday).toContain('• Merged PR #9: tidy logs');
    expect(eod.hasBlocker).toBe(false);
  });

  test('weekends are skipped', async () => {
    clock = at('09:31', '2026-12-12');
    const [report] = await standupAgentTick();
    expect(report.asked).toEqual([]);
    expect(report.summary).toBeUndefined();
  });

  test('missing im:write scope is reported on the run', async () => {
    dmFailure = 'missing_scope';
    clock = at('09:31', '2026-12-08');
    const [report] = await standupAgentTick();
    dmFailure = null;
    expect(report.failed.find((f) => f.email === 'dev1@acme.io')?.error).toContain('missing_scope');
    expect(run('dev1@acme.io', '2026-12-08').status).toBe('failed');
  });

  test('manual nudge retries a failed prompt', async () => {
    clearLookupBackoff();
    const res = await StandupAgent.nudgeMember(ORG, 'dev1@acme.io');
    expect(res).toEqual({ sent: true, via: 'dm', action: 'asked' });
    expect(run('dev1@acme.io', '2026-12-08').status).toBe('asked');
  });

  test('AI synthesis is used when available and keeps blockers', async () => {
    agentDeps.synthesize = async () => ({ tasksCompleted: '• Wrote migration', tomorrowPlan: '• Run it', blockers: 'Waiting on DBA', isHardBlocker: true });
    clock = at('10:00', '2026-12-08');
    expect(await StandupAgent.handleDirectMessage({ orgId: ORG, slackUserId: 'U1', text: 'wrote the migration, waiting on the DBA' })).toBe(true);
    const r = run('dev1@acme.io', '2026-12-08');
    const eod = store.eods.find((e) => e.updateId === r.updateId)!;
    expect(eod.blockers).toBe('Waiting on DBA');
    expect(eod.plannedToday).toBe('• Run it');
    agentDeps.synthesize = async () => null;
  });

  test('status reports config, Slack scopes and runs', async () => {
    const s = await StandupAgent.status(ORG, true);
    expect(s.config.enabled).toBe(true);
    expect(s.slack.connected).toBe(true);
    expect(s.slack.missingScopes).toEqual(['im:history']);
    expect(s.runs.length).toBeGreaterThan(0);
    expect((s.runs[0] as any).draft).toBeUndefined();
  });

  test('concurrent ticks send exactly one prompt per member', async () => {
    clock = at('09:31', '2026-12-09');
    const before = postsTo('DU3').length;
    const [a, b] = await Promise.all([StandupAgent.tickOrg(ORG), StandupAgent.tickOrg(ORG)]);
    expect([...a.asked, ...b.asked].filter((e) => e === 'dev3@acme.io').length).toBe(1);
    expect(postsTo('DU3').length).toBe(before + 1);
  });
});

describe('time zones', () => {
  const tzRun = (email: string, day = '2026-12-07') => storeMod.state.runs[storeMod.runKey(TZ_ORG, email, day)];
  const utc = (iso: string) => new Date(iso);

  beforeAll(() => {
    Object.assign(slackUsers, {
      'in@tz.io': { id: 'TIN', tz: 'Asia/Kolkata' },
      'ny@tz.io': { id: 'TNY', tz: 'America/New_York' },
      'la@tz.io': { id: 'TLA', tz: 'Asia/Kolkata' }, // Slack says India; the admin override says LA
      'early@tz.io': { id: 'TEA', tz: 'Asia/Kolkata' },
      'notz@tz.io': { id: 'TNO', tz: '' },
      'leadin@tz.io': { id: 'TLI', tz: 'Asia/Kolkata' },
      'leadny@tz.io': { id: 'TLN', tz: 'America/New_York' },
    });
    store.workspaceSlackAuth[TZ_ORG] = {
      companyId: TZ_ORG, teamId: 'T2', teamName: 'TZ', accessToken: 'xoxb-tz', defaultChannelId: 'C0TZCHAN1', defaultChannelName: 'standups',
      channels: [], memberCount: 7, connectedAt: new Date().toISOString(),
    };
    const r = StandupAgent.updateConfig(TZ_ORG, {
      enabled: true, askAt: '09:30', nudgeAt: '11:00', summaryAt: '12:00', defaultTimezone: 'Europe/London',
      memberOverrides: { 'la@tz.io': { timezone: 'America/Los_Angeles' }, 'early@tz.io': { askAt: '08:00', nudgeAt: '08:45' } },
    }, 'leadin@tz.io');
    expect(r.ok).toBe(true);
  });
  beforeEach(() => clearMemberCache());

  const tickTz = async () => (await standupAgentTick()).find((r) => r.orgId.toLowerCase() === TZ_ORG)!;

  test('zonedTimeToUtc converts wall-clock times, including daylight saving', () => {
    expect(utils.zonedTimeToUtc('2026-12-07', '09:30', 'Asia/Kolkata').toISOString()).toBe('2026-12-07T04:00:00.000Z');
    expect(utils.zonedTimeToUtc('2026-12-07', '09:30', 'America/New_York').toISOString()).toBe('2026-12-07T14:30:00.000Z');
    expect(utils.zonedTimeToUtc('2026-07-01', '09:30', 'America/New_York').toISOString()).toBe('2026-07-01T13:30:00.000Z');
    expect(utils.zonedTimeToUtc('2026-07-01', '09:30', 'Europe/London').toISOString()).toBe('2026-07-01T08:30:00.000Z');
    expect(utils.zonedTimeToUtc('2026-12-07', '09:30', 'Asia/Kathmandu').toISOString()).toBe('2026-12-07T03:45:00.000Z');
    // 02:30 does not exist in New York on 2026-03-08 (clocks jump 02:00 -> 03:00): resolves to a real time just after.
    const gap = utils.zonedTimeToUtc('2026-03-08', '02:30', 'America/New_York');
    expect(utils.formatHmInZone(gap, 'America/New_York')).toBe('03:30');
    // Just after the jump: 03:30 EDT, not 04:30.
    expect(utils.zonedTimeToUtc('2026-03-08', '03:30', 'America/New_York').toISOString()).toBe('2026-03-08T07:30:00.000Z');
    // London clocks go back at 02:00 BST on 2026-10-25: 01:30 happens twice; the first is 00:30 UTC.
    expect(utils.zonedTimeToUtc('2026-10-25', '01:30', 'Europe/London').toISOString()).toBe('2026-10-25T00:30:00.000Z');
    // Southern hemisphere: Sydney is +11 (daylight time) in December, +10 in July.
    expect(utils.zonedTimeToUtc('2026-12-07', '09:30', 'Australia/Sydney').toISOString()).toBe('2026-12-06T22:30:00.000Z');
    expect(utils.zonedTimeToUtc('2026-07-01', '09:30', 'Australia/Sydney').toISOString()).toBe('2026-06-30T23:30:00.000Z');
    // 01:30 happens twice on 2026-11-01 (clocks go back): the first one, in EDT.
    expect(utils.zonedTimeToUtc('2026-11-01', '01:30', 'America/New_York').toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  test('per-person overrides validate and merge', () => {
    expect(StandupAgent.updateConfig(TZ_ORG, { memberOverrides: { 'x@tz.io': { timezone: 'Moon/Base' } } }, 'a@b.co').ok).toBe(false);
    expect(StandupAgent.updateConfig(TZ_ORG, { memberOverrides: { 'x@tz.io': { askAt: '12:00', nudgeAt: '11:00' } } }, 'a@b.co').ok).toBe(false);
    expect(StandupAgent.updateConfig(TZ_ORG, { memberOverrides: { 'not-an-email': { askAt: '10:00' } } }, 'a@b.co').ok).toBe(false);
    const set = StandupAgent.updateConfig(TZ_ORG, { memberOverrides: { 'tmp@tz.io': { timezone: 'Asia/Tokyo', askAt: '10:00' } } }, 'a@b.co');
    expect(set.ok && set.config.memberOverrides['tmp@tz.io']).toEqual({ timezone: 'Asia/Tokyo', askAt: '10:00' });
    // Earlier overrides for other people survive a patch that only names tmp@.
    expect(set.ok && set.config.memberOverrides['la@tz.io']).toEqual({ timezone: 'America/Los_Angeles' });
    const clear = StandupAgent.updateConfig(TZ_ORG, { memberOverrides: { 'tmp@tz.io': { askAt: '' } } }, 'a@b.co');
    expect(clear.ok && clear.config.memberOverrides['tmp@tz.io']).toEqual({ timezone: 'Asia/Tokyo' });
    const del = StandupAgent.updateConfig(TZ_ORG, { memberOverrides: { 'tmp@tz.io': null } }, 'a@b.co');
    expect(del.ok && 'tmp@tz.io' in del.config.memberOverrides).toBe(false);
  });

  test('a custom ask time fires early, and its own reminder time is used', async () => {
    clock = utc('2026-12-07T02:30:00Z'); // 08:00 IST
    let r = await tickTz();
    expect(r.asked).toEqual(['early@tz.io']);
    clock = utc('2026-12-07T03:16:00Z'); // 08:46 IST
    r = await tickTz();
    expect(r.nudged).toEqual(['early@tz.io']);
    expect(r.asked).toEqual([]);
  });

  test('India is asked at 09:30 IST; London, New York and LA wait for their own 09:30', async () => {
    clock = utc('2026-12-07T04:01:00Z'); // 09:31 IST, 04:01 London, 23:01 Sun NY, 20:01 Sun LA
    const r = await tickTz();
    expect(r.asked).toEqual(['in@tz.io']);
    expect(tzRun('in@tz.io').timezone).toBe('Asia/Kolkata');
  });

  test("the India lead's summary arrives at 12:00 IST and lists later zones in IST", async () => {
    clock = utc('2026-12-07T06:31:00Z'); // 12:01 IST, 06:31 London
    const r = await tickTz();
    expect(r.summary?.leads).toEqual(['leadin@tz.io']);
    expect(r.summary?.channel).toBeUndefined(); // channel waits for 12:00 London
    const text = postsTo('DTLI').at(-1)!.body.text as string;
    expect(text).toContain('Asia/Kolkata');
    expect(text).toContain('0/2 checked in');
    expect(text).toContain('No Tz at 09:30 Europe/London (15:00 Asia/Kolkata)');
    expect(text).toContain('NewYork Dev at 09:30 America/New_York (20:00 Asia/Kolkata)'); // already Monday 01:31 there
    expect(text).not.toContain('LA Dev at'); // still Sunday in LA, not a workday there
    expect(text).toContain('Not checked in:* India Dev, Early Bird');
  });

  test('no Slack time zone falls back to the workspace zone (London)', async () => {
    clock = utc('2026-12-07T09:31:00Z');
    const r = await tickTz();
    expect(r.asked).toEqual(['notz@tz.io']);
    expect(tzRun('notz@tz.io').timezone).toBe('Europe/London');
  });

  test('the channel summary goes out at 12:00 workspace time', async () => {
    clock = utc('2026-12-07T12:01:00Z');
    const r = await tickTz();
    expect(r.summary?.channel).toBe(true);
    expect(r.summary?.leads).toEqual([]);
    expect(postsTo('C0TZCHAN1').at(-1)!.body.text).toContain('Europe/London');
  });

  test('New York is asked at 09:30 New York time, then the NY lead gets their summary at 12:00 NY', async () => {
    clock = utc('2026-12-07T14:31:00Z');
    let r = await tickTz();
    expect(r.asked).toEqual(['ny@tz.io']);
    expect(tzRun('ny@tz.io').timezone).toBe('America/New_York');
    clock = utc('2026-12-07T17:01:00Z');
    r = await tickTz();
    expect(r.summary?.leads).toEqual(['leadny@tz.io']);
    const text = postsTo('DTLN').at(-1)!.body.text as string;
    expect(text).toContain('America/New_York');
    expect(text).toContain('LA Dev at 09:30 America/Los_Angeles (12:30 America/New_York)');
  });

  test('the LA override beats the Slack profile: asked at 09:30 LA', async () => {
    clock = utc('2026-12-07T17:31:00Z');
    const r = await tickTz();
    expect(r.asked).toEqual(['la@tz.io']);
    expect(tzRun('la@tz.io').timezone).toBe('America/Los_Angeles');
  });

  test('daylight saving: New York 09:30 is 14:30 UTC in winter and 13:30 UTC in summer', async () => {
    clock = utc('2026-03-06T14:29:00Z'); // Fri, EST: 09:29
    expect((await tickTz()).asked).not.toContain('ny@tz.io');
    clock = utc('2026-03-06T14:31:00Z');
    expect((await tickTz()).asked).toContain('ny@tz.io');
    clock = utc('2026-03-09T13:29:00Z'); // Mon, EDT: 09:29
    expect((await tickTz()).asked).not.toContain('ny@tz.io');
    clock = utc('2026-03-09T13:31:00Z');
    expect((await tickTz()).asked).toContain('ny@tz.io');
  });

  test('status lists each person with their resolved zone, its source and their next prompt', async () => {
    clock = utc('2026-12-08T03:00:00Z'); // Tue 08:30 IST
    const s = await StandupAgent.status(TZ_ORG, true);
    const p = (email: string) => (s as any).people.find((x: any) => x.email === email);
    expect(p('la@tz.io')).toMatchObject({ timezone: 'America/Los_Angeles', timezoneSource: 'override', askAt: '09:30', participant: true });
    expect(p('ny@tz.io')).toMatchObject({ timezone: 'America/New_York', timezoneSource: 'slack' });
    expect(p('notz@tz.io')).toMatchObject({ timezone: 'Europe/London', timezoneSource: 'workspace' });
    expect(p('early@tz.io')).toMatchObject({ askAt: '08:00', nudgeAt: '08:45', customTimes: true, localTime: '08:30' });
    expect(p('in@tz.io').nextAskAt).toBe('2026-12-08T04:00:00.000Z');
    expect(p('ny@tz.io').nextAskAt).toBe('2026-12-08T14:30:00.000Z');
    expect(p('leadin@tz.io').participant).toBe(false);
  });
});
