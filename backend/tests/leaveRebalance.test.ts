/**
 * Leave rebalancing, end to end through the orchestrator: plan, streak freeze, calendar block, handover, notices,
 * idempotency, partial failure, revoke and revert. Slack is a local HTTP mock and SMTP is a local fake server, so
 * the invite file and every message are inspected rather than assumed. Run via tests/run-leave-tests.sh.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const SMTP_PORT = Number(process.env.SMTP_PORT || 4725);

/* ─── Fake SMTP ─────────────────────────────────────────────── */
const fakeSmtp = await startFakeSmtp(SMTP_PORT);
const mails = fakeSmtp.mails;

/* ─── Slack mock ────────────────────────────────────────────── */
interface Post { channel: string; text: string; ok: boolean }
const posts: Post[] = [];
const slackUsers: Record<string, string> = {
  'lead@t.io': 'UL', 'mgr@t.io': 'UM', 'ann@t.io': 'UA', 'bo@t.io': 'UB', 'cy@t.io': 'UC', 'di@t.io': 'UD', 'eve@t.io': 'UE', 'zoe@t.io': 'UZ',
};
let channelPostsFail = false;
const slack = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.slice(1);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write' } });
    if (method === 'users.lookupByEmail') {
      const id = slackUsers[String(body.email).toLowerCase()];
      return json(id ? { ok: true, user: { id, tz: 'Asia/Kolkata', real_name: id } } : { ok: false, error: 'users_not_found' });
    }
    if (method === 'conversations.open') return json({ ok: true, channel: { id: `D${body.users}` } });
    if (method === 'chat.postMessage') {
      const fail = channelPostsFail && String(body.channel).startsWith('C');
      posts.push({ channel: body.channel, text: String(body.text), ok: !fail });
      return json(fail ? { ok: false, error: 'ratelimited' } : { ok: true, ts: `${Date.now()}.1`, channel: body.channel });
    }
    return json({ ok: true });
  },
});
process.env.SLACK_API_BASE = `http://127.0.0.1:${slack.port}`;

const { store } = await import('../src/store/memoryStore.js');
const { DataService } = await import('../src/services/dataService.js');
const { decideLeave, applyHandover, revertHandover, getPlanView, summaryFor, leaveRebalanceTick } = await import('../src/services/leaveRebalance.js');
const lr = await import('../src/services/leaveRebalanceStore.js');
const { computePlan } = await import('../src/services/leaveHandoverOps.js');
const { onStandupSubmitted, refreshMemberStreak } = await import('../src/services/streakService.js');

const ORG = 'ws-test-leave';
const MAIL_ORG = 'ws-test-mailonly';
const LEAD = { email: 'lead@t.io', canAssign: true };
const LEAD_NO_ASSIGN = { email: 'lead@t.io', canAssign: false };

const dms = (userId: string) => posts.filter((p) => p.channel === `D${userId}` && p.ok);
const channelPosts = () => posts.filter((p) => p.channel === 'C0LEAVE001' && p.ok);
const mailsTo = (email: string, subject?: RegExp) => mails.filter((m) => m.to.includes(email) && (!subject || subject.test(m.subject)));
const taskOf = async (id: string) => (await DataService.getTasks(ORG)).find((t) => t.taskId === id)!;

const person = (email: string, role: string, reportsTo = '') => ({
  email, orgId: ORG, name: email.split('@')[0][0].toUpperCase() + email.split('@')[0].slice(1), role, title: role, department: 'Eng', reportsTo, totalXp: 0, level: 1,
  streakDays: 0, tasksCompleted: 0, deliveryReliability: 90, avatarColor: '', initials: 'XX', joinedAt: '2026-01-01', status: 'Active' as const,
});
const mkTask = (taskId: string, who: string, priority: any, extra: Record<string, unknown> = {}) => ({
  taskId, orgId: ORG, title: `Title ${taskId}`, description: '', assignee: who[0].toUpperCase() + who.slice(1), assigneeEmail: `${who}@t.io`, priority, status: 'In Progress' as const,
  xpBounty: 30, createdAt: '2026-12-01 10:00:00', deadline: '', tags: [] as string[], ...extra,
});
const mkLeave = (leaveId: string, who: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({
  leaveId, orgId: ORG, employeeEmail: `${who}@t.io`, employeeName: who[0].toUpperCase() + who.slice(1), leaveType: 'Sick leave', startDate: start, endDate: end,
  daysCount: 3, reason: 'Recovering from surgery', status: 'Pending' as const, streakProtected: false, tasksRescheduled: 0, submittedAt: '2026-12-07 09:00:00', ...extra,
});
const leaveOf = async (id: string, org = ORG) => (await DataService.getLeaves(org)).find((l) => l.leaveId === id)!;

beforeAll(async () => {
  for (const m of [person('lead@t.io', 'CTO'), person('mgr@t.io', 'TEAM_LEAD'), person('ann@t.io', 'DEVELOPER', 'mgr@t.io'), person('bo@t.io', 'DEVELOPER'),
    person('cy@t.io', 'DEVELOPER'), person('di@t.io', 'DEVELOPER'), person('eve@t.io', 'DEVELOPER'), person('zoe@t.io', 'DEVELOPER'), person('mk@t.io', 'MARKETER')]) {
    await DataService.upsertTeamMember(m);
  }
  store.workspaceSlackAuth[ORG] = {
    companyId: ORG, teamId: 'T1', teamName: 'T', accessToken: 'xoxb-leave', defaultChannelId: 'C0LEAVE001', defaultChannelName: 'general', channels: [], memberCount: 9, connectedAt: '',
  };
  for (const t of [
    mkTask('A1', 'ann', 'P0 - Blocker', { repo: 'acme/api' }), mkTask('A2', 'ann', 'P2 - Medium', { deadline: '2026-12-16' }), mkTask('A3', 'ann', 'P3 - Low'),
    mkTask('B1', 'bo', 'P2 - Medium'), mkTask('B2', 'bo', 'P2 - Medium'), mkTask('C1', 'cy', 'P3 - Low'),
    mkTask('D1', 'di', 'P1 - High'), mkTask('D2', 'di', 'P1 - High'), mkTask('D3', 'di', 'P1 - High'), mkTask('D4', 'di', 'P1 - High'),
    mkTask('E1', 'eve', 'P1 - High'), mkTask('B9', 'bo', 'P1 - High'),
  ]) await DataService.upsertTask(t);
  await DataService.createMeeting({
    meetingId: 'M1', orgId: ORG, title: 'Sprint sync', attendees: ['ann@t.io', 'mgr@t.io'], meetLink: '', scheduledAt: '2026-12-16T10:00', duration: 30,
    type: 'Sprint Planning', agenda: [], createdBy: 'mgr@t.io', status: 'Scheduled',
  });
  await DataService.createLeave(mkLeave('LVE-100', 'ann', '2026-12-15', '2026-12-17'));
  await DataService.createLeave(mkLeave('LVE-102', 'di', '2026-12-15', '2026-12-17'));
  await DataService.createLeave(mkLeave('LVE-104', 'mk', '2026-12-22', '2026-12-23'));
  await DataService.createLeave(mkLeave('LVE-106', 'eve', '2027-01-05', '2027-01-06'));
  await DataService.createLeave(mkLeave('LVE-107', 'zoe', '2026-12-15', '2026-12-17'));
  await DataService.createLeave(mkLeave('LVE-110', 'bo', '2026-12-22', '2026-12-23'));
});
afterAll(() => {
  slack.stop(true);
  fakeSmtp.close();
});

describe('approving a leave runs the whole chain', () => {
  test('a preview of a pending leave has no side effects', async () => {
    const before = { posts: posts.length, mails: mails.length };
    const { plan, stored } = await getPlanView(ORG, await leaveOf('LVE-100'));
    expect(stored).toBe(false);
    const byTask = Object.fromEntries(plan.items.map((i) => [i.taskId, i]));
    expect(byTask.A1).toMatchObject({ decision: 'reassign', proposed: { email: 'zoe@t.io' } }); // di carries four P1s; zoe is idle
    expect(byTask.A2).toMatchObject({ decision: 'reassign', proposed: { email: 'cy@t.io' } });
    expect(byTask.A3.decision).toBe('keep');
    expect(plan.conflicts.map((c) => c.meetingId)).toEqual(['M1']);
    expect({ posts: posts.length, mails: mails.length }).toEqual(before);
    expect(lr.getPlan(ORG, 'LVE-100')).toBeUndefined();
  });

  test('approval without assign rights: frozen, calendar blocked, team told, handover proposed but not applied', async () => {
    const result = (await decideLeave({ orgId: ORG, leaveId: 'LVE-100', status: 'Approved', actor: LEAD_NO_ASSIGN }))!;
    expect(result.changed).toBe(true);
    expect(result.leave).toMatchObject({ status: 'Approved', streakProtected: true, tasksRescheduled: 0 }); // not the old invented 2
    const plan = result.plan!;
    expect(plan.status).toBe('proposed');
    expect(Object.fromEntries(Object.entries(plan.steps).map(([k, v]) => [k, v.status]))).toEqual({
      streak: 'done', calendar: 'done', handover: 'pending', notifyTeam: 'done', notifyCovers: 'pending',
    });
    expect((await taskOf('A1')).assigneeEmail).toBe('ann@t.io'); // nothing moved

    // The calendar block that actually left the building.
    const invite = mailsTo('ann@t.io', /Out of office/)[0];
    expect(invite.ics).toContain('METHOD:REQUEST');
    expect(invite.ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(invite.ics).toContain('DTEND;VALUE=DATE:20261218');
    expect(invite.ics).toContain('X-MICROSOFT-CDO-BUSYSTATUS:OOF');
    expect(invite.ics).not.toMatch(/sick|surgery/i);

    // The colliding meeting's organizer is told; the manager and the approver are told; covers are not (nothing assigned yet).
    expect(dms('UM').map((p) => p.text).join('\n')).toContain('Sprint sync');
    expect(dms('UM').map((p) => p.text).join('\n')).toContain('out of office');
    expect(dms('UL').map((p) => p.text).join('\n')).toContain('Review and confirm');
    for (const cover of ['UB', 'UC', 'UD', 'UZ']) expect(dms(cover)).toEqual([]);

    // The channel post is neutral: names dates, never the leave type or reason.
    const channel = channelPosts().map((p) => p.text).join('\n');
    expect(channel).toContain('Ann');
    expect(channel).toContain('out of office');
    expect(channel).not.toMatch(/sick|surgery/i);
  });

  test('approving again changes and sends nothing', async () => {
    const before = { posts: posts.length, mails: mails.length };
    const again = (await decideLeave({ orgId: ORG, leaveId: 'LVE-100', status: 'Approved', actor: LEAD_NO_ASSIGN }))!;
    expect(again.changed).toBe(false);
    expect({ posts: posts.length, mails: mails.length }).toEqual(before);
  });

  test('two simultaneous approvals produce one calendar invite and one set of notices', async () => {
    const results = await Promise.all([
      decideLeave({ orgId: ORG, leaveId: 'LVE-110', status: 'Approved', actor: LEAD_NO_ASSIGN }),
      decideLeave({ orgId: ORG, leaveId: 'LVE-110', status: 'Approved', actor: LEAD_NO_ASSIGN }),
    ]);
    expect(results.filter((r) => r!.changed).length).toBe(1);
    expect(mailsTo('bo@t.io', /Out of office/).length).toBe(1);
    expect(channelPosts().filter((p) => p.text.includes('Bo')).length).toBe(1);
  });

  test('confirming with overrides: one quest to a chosen person, one kept; the count is real; covers hear once', async () => {
    const result = await applyHandover({ orgId: ORG, leaveId: 'LVE-100', actor: LEAD, assignments: { A1: 'cy@t.io', A2: null } });
    if ('error' in result) throw new Error(result.error);
    expect(result.plan.status).toBe('applied');
    const a1 = await taskOf('A1');
    expect(a1).toMatchObject({ assigneeEmail: 'cy@t.io', assignee: 'Cy' });
    expect(a1.tags).toContain('handover:LVE-100');
    expect((await taskOf('A2')).assigneeEmail).toBe('ann@t.io'); // kept by the approver
    expect(result.plan.items.find((i) => i.taskId === 'A1')).toMatchObject({ resolution: 'reassigned', overriddenByApprover: true });
    expect((await leaveOf('LVE-100')).tasksRescheduled).toBe(1);
    expect(dms('UC').map((p) => p.text).join('\n')).toMatch(/covering for.*Ann/s);
    expect(dms('UC').map((p) => p.text).join('\n')).toContain('A1');
    expect(dms('UZ')).toEqual([]); // the planner's own pick was overridden, so zoe is not told
    expect(channelPosts().some((p) => p.text.includes('Handover for') && p.text.includes('done'))).toBe(true);
    expect(Object.values(result.plan.steps).every((s) => s.status === 'done')).toBe(true);
  });

  test('applying again does not notify anyone twice', async () => {
    const before = posts.length;
    const again = await applyHandover({ orgId: ORG, leaveId: 'LVE-100', actor: LEAD, assignments: { A1: 'bo@t.io' } });
    expect('error' in again).toBe(false);
    expect(posts.length).toBe(before);
    expect((await taskOf('A1')).assigneeEmail).toBe('cy@t.io'); // the second call did not re-route it
  });

  test('summary for the leaves list', async () => {
    expect(summaryFor(ORG, await leaveOf('LVE-100'))).toMatchObject({ status: 'applied', reassigned: 1, waiting: 0, conflicts: 1 });
  });
});

describe('safety when the board moved on', () => {
  test('finished, re-owned, non-member and employee targets are skipped, never overwritten', async () => {
    await decideLeave({ orgId: ORG, leaveId: 'LVE-102', status: 'Approved', actor: LEAD_NO_ASSIGN });
    await DataService.updateTaskStatus('D1', 'Done', ORG);
    await DataService.upsertTask({ ...(await taskOf('D2')), assignee: 'Bo', assigneeEmail: 'bo@t.io' });
    const result = await applyHandover({ orgId: ORG, leaveId: 'LVE-102', actor: LEAD, assignments: { D3: 'ghost@t.io' } });
    if ('error' in result) throw new Error(result.error);
    const res = (id: string) => result.plan.items.find((i) => i.taskId === id);
    expect(res('D1')).toMatchObject({ resolution: 'skipped', resolvedNote: 'Already done.' });
    expect(res('D2')).toMatchObject({ resolution: 'skipped', resolvedNote: 'The owner changed after the plan was made.' });
    expect(res('D3')!.resolution).toBeUndefined(); // refused, but recoverable: a typo is not permanent
    expect(res('D3')!.resolvedNote).toContain('not an active teammate');
    expect(res('D4')!.resolution).toBe('reassigned');
    expect((await taskOf('D1')).status).toBe('Done');
    expect((await taskOf('D2')).assigneeEmail).toBe('bo@t.io');
    expect((await taskOf('D3')).assigneeEmail).toBe('di@t.io');
  });

  test('a quest finished or re-owned after the plan was made is skipped at apply time', async () => {
    const leave = await leaveOf('LVE-100');
    const plan = await computePlan(ORG, { ...leave, leaveId: 'LVE-TMP', employeeEmail: 'eve@t.io', employeeName: 'Eve' });
    expect(plan.items.map((i) => i.taskId)).toEqual(['E1']);
    await DataService.updateTaskStatus('E1', 'Done', ORG);
    const { applyPlan } = await import('../src/services/leaveHandoverOps.js');
    const out = await applyPlan(plan, undefined);
    expect(out).toMatchObject({ reassigned: 0, skipped: 1 });
    expect(plan.items[0].resolvedNote).toBe('Already done.');
    await DataService.upsertTask({ ...(await taskOf('E1')), status: 'In Progress' });
  });
});

describe('leaders never cover regular work; auto mode', () => {
  test('a CTO or team lead is not proposed for a developer when other developers exist', async () => {
    const plan = await computePlan(ORG, await leaveOf('LVE-106'));
    const owners = plan.items.flatMap((i) => [i.proposed?.email, ...i.alternatives.map((a) => a.email)]);
    expect(owners).not.toContain('lead@t.io');
  });

  test('auto mode applies on approval when the approver can assign; nothing to move means no plan to apply', async () => {
    expect(lr.validateLeaveConfigPatch(ORG, { handover: 'auto' }, 'lead@t.io').ok).toBe(true);
    const mailBefore = mails.length;
    const nothing = (await decideLeave({ orgId: ORG, leaveId: 'LVE-104', status: 'Approved', actor: LEAD }))!; // mk owns no quests
    expect(nothing.plan!.status).toBe('none');
    expect(nothing.plan!.steps.handover.status).toBe('skipped');
    const eve = (await decideLeave({ orgId: ORG, leaveId: 'LVE-106', status: 'Approved', actor: LEAD }))!; // eve owns a P1
    expect(eve.plan!.status).toBe('applied');
    expect((await taskOf('E1')).assigneeEmail).not.toBe('eve@t.io');
    expect(eve.leave.tasksRescheduled).toBe(1);
    expect(mails.length).toBeGreaterThan(mailBefore);
    lr.validateLeaveConfigPatch(ORG, { handover: 'propose' }, 'lead@t.io');
  });
});

describe('partial failure resumes, it does not repeat', () => {
  test('a failed channel post is retried alone; the invite and other notices are not resent', async () => {
    const zoeMails = () => mailsTo('zoe@t.io', /Out of office/).length;
    channelPostsFail = true;
    const first = (await decideLeave({ orgId: ORG, leaveId: 'LVE-107', status: 'Approved', actor: LEAD_NO_ASSIGN }))!;
    expect(first.plan!.steps.notifyTeam.status).toBe('failed');
    expect(first.plan!.steps.notifyTeam.error).toContain('channel: ratelimited');
    expect(first.plan!.steps.calendar.status).toBe('done');
    expect(zoeMails()).toBe(1);
    channelPostsFail = false;
    const before = channelPosts().length;
    const approverNotices = () => dms('UL').filter((p) => p.text.includes('Zoe')).length;
    expect(approverNotices()).toBe(1); // the approver was reached on the first run even though the channel failed
    const second = (await decideLeave({ orgId: ORG, leaveId: 'LVE-107', status: 'Approved', actor: LEAD_NO_ASSIGN }))!;
    expect(approverNotices()).toBe(1); // ...and is not told again by the retry
    expect(second.plan!.steps.notifyTeam.status).toBe('done');
    expect(channelPosts().length).toBe(before + 1);
    expect(zoeMails()).toBe(1);
  });

  test('the background pass retries a failed step on its own', async () => {
    const plan = lr.getPlan(ORG, 'LVE-107')!;
    plan.steps.notifyTeam = { status: 'failed', error: 'channel: ratelimited' };
    plan.delivered = { notifyTeam: [] };
    const before = channelPosts().length;
    await leaveRebalanceTick(new Date('2026-12-08T05:00:00Z'));
    expect(lr.getPlan(ORG, 'LVE-107')!.steps.notifyTeam.status).toBe('done');
    expect(channelPosts().length).toBe(before + 1);
  });
});

describe('streak freeze through a real leave', () => {
  const standup = (email: string, day: string) => ({
    updateId: `EOD-${email}-${day}`, orgId: ORG, timestamp: `${day} 05:00:00`, internEmail: email, internName: 'Zoe', doneYesterday: 'x', plannedToday: '', blockers: 'None',
    hasBlocker: false, sentimentHealth: '', extractedRisks: 'None', xpAwarded: 20, reviewStatus: '', ctoFeedback: '',
  });
  const streakOf = async () => (await DataService.getTeamMemberByEmail('zoe@t.io', ORG))!.streakDays;

  test('six working days in a row, frozen through the leave, continuing after it', async () => {
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']) await onStandupSubmitted(standup('zoe@t.io', d));
    expect(await streakOf()).toBe(6);
    // LVE-107 (Dec 15-17) is already approved by the previous tests.
    expect(await refreshMemberStreak(ORG, 'zoe@t.io', new Date('2026-12-16T06:00:00Z'))).toEqual({ streakDays: 6, frozenToday: true });
    await onStandupSubmitted(standup('zoe@t.io', '2026-12-18'));
    expect(await streakOf()).toBe(7); // six days, frozen Dec 15-17, then Friday
  });

  test('declining removes the freeze; approving again after later standups restores it (REGRESSION E-1)', async () => {
    const dec18 = new Date('2026-12-18T10:00:00Z'); // Friday: standups exist for Dec 7-14 and Dec 18
    await decideLeave({ orgId: ORG, leaveId: 'LVE-107', status: 'Rejected', actor: LEAD_NO_ASSIGN });
    expect((await refreshMemberStreak(ORG, 'zoe@t.io', dec18)).streakDays).toBe(1); // the gap breaks it
    expect(await streakOf()).toBe(1);
    await decideLeave({ orgId: ORG, leaveId: 'LVE-107', status: 'Approved', actor: LEAD_NO_ASSIGN });
    expect((await refreshMemberStreak(ORG, 'zoe@t.io', dec18)).streakDays).toBe(7); // six working days, frozen Dec 15-17, then Friday
    expect(await streakOf()).toBe(7);
  });
});

describe('revoking and returning work', () => {
  test('rejecting an approved leave cancels the calendar block, unfreezes and keeps quests where they are', async () => {
    const result = (await decideLeave({ orgId: ORG, leaveId: 'LVE-100', status: 'Rejected', actor: LEAD_NO_ASSIGN }))!;
    expect(result.leave).toMatchObject({ status: 'Rejected', streakProtected: false });
    expect(result.plan).toMatchObject({ status: 'revoked', tasksLeftWithCovers: 1 });
    const cancel = mailsTo('ann@t.io', /cancelled/)[0];
    expect(cancel.ics).toContain('METHOD:CANCEL');
    expect(cancel.ics).toContain('UID:leave-LVE-100@questo.sbs');
    expect(cancel.ics).toContain('SEQUENCE:1');
    expect(channelPosts().some((p) => p.text.includes('no longer approved') && p.text.includes('still with'))).toBe(true);
    expect((await taskOf('A1')).assigneeEmail).toBe('cy@t.io');
  });

  test('returning quests puts them back with the owner, clears the tag and tells the cover', async () => {
    const before = dms('UC').length;
    const out = await revertHandover({ orgId: ORG, leaveId: 'LVE-100', actor: LEAD });
    if ('error' in out) throw new Error(out.error);
    expect(out).toMatchObject({ restored: 1, skipped: 0 });
    const a1 = await taskOf('A1');
    expect(a1).toMatchObject({ assigneeEmail: 'ann@t.io', assignee: 'Ann' });
    expect(a1.tags).not.toContain('handover:LVE-100');
    expect((await leaveOf('LVE-100')).tasksRescheduled).toBe(0);
    expect(dms('UC').length).toBe(before + 1);
    expect(dms('UC').at(-1)!.text).toContain('went back to Ann');
    expect(await revertHandover({ orgId: ORG, leaveId: 'LVE-100', actor: LEAD })).toEqual({ error: 'nothing_to_revert' });
  });

  test('a quest re-assigned again after the handover is not dragged back', async () => {
    const plan = lr.getPlan(ORG, 'LVE-102')!;
    const moved = plan.items.find((i) => i.resolution === 'reassigned')!;
    await DataService.upsertTask({ ...(await taskOf(moved.taskId)), assignee: 'Mgr', assigneeEmail: 'mgr@t.io' });
    const out = await revertHandover({ orgId: ORG, leaveId: 'LVE-102', actor: LEAD });
    if ('error' in out) throw new Error(out.error);
    expect(out.skipped).toBe(1);
    expect((await taskOf(moved.taskId)).assigneeEmail).toBe('mgr@t.io');
    expect(plan.items.find((i) => i.taskId === moved.taskId)!.resolvedNote).toContain('Reassigned again');
  });
});

describe('reminders', () => {
  test('a plan still waiting as the leave starts nudges the approver once per day, not after the leave', async () => {
    const plan = lr.getPlan(ORG, 'LVE-110')!; // bo, Dec 22-23, approved without assign rights: still proposed
    expect(plan.status).toBe('proposed');
    const count = () => dms('UL').filter((p) => p.text.includes('no new owner yet')).length;
    const base = count();
    expect((await leaveRebalanceTick(new Date('2026-12-20T05:00:00Z'))).reminded).toBe(0); // two days before: too early
    expect((await leaveRebalanceTick(new Date('2026-12-21T05:00:00Z'))).reminded).toBe(1); // the day before
    expect((await leaveRebalanceTick(new Date('2026-12-21T09:00:00Z'))).reminded).toBe(0); // same day: once
    expect((await leaveRebalanceTick(new Date('2026-12-22T05:00:00Z'))).reminded).toBe(1); // first day of the leave
    expect((await leaveRebalanceTick(new Date('2026-12-25T05:00:00Z'))).reminded).toBe(0); // the leave is over
    expect(count()).toBe(base + 2);
  });
});

describe('workspace without Slack', () => {
  test('notices go by email and no Slack call is made', async () => {
    for (const m of [{ ...person('boss@m.io', 'CTO'), orgId: MAIL_ORG }, { ...person('dev@m.io', 'DEVELOPER', 'boss@m.io'), orgId: MAIL_ORG }, { ...person('dev2@m.io', 'DEVELOPER'), orgId: MAIL_ORG }]) {
      await DataService.upsertTeamMember(m);
    }
    await DataService.upsertTask({ ...mkTask('M1T', 'dev', 'P1 - High'), orgId: MAIL_ORG, assigneeEmail: 'dev@m.io', assignee: 'Dev' });
    await DataService.createLeave({ ...mkLeave('LVE-300', 'dev', '2026-12-15', '2026-12-16'), orgId: MAIL_ORG, employeeEmail: 'dev@m.io', employeeName: 'Dev' });
    const slackBefore = posts.length;
    const r = (await decideLeave({ orgId: MAIL_ORG, leaveId: 'LVE-300', status: 'Approved', actor: { email: 'boss@m.io', canAssign: true } }))!;
    expect(posts.length).toBe(slackBefore);
    expect(r.plan!.status).toBe('proposed');
    expect(mailsTo('dev@m.io', /Out of office/)[0].ics).toContain('DTSTART;VALUE=DATE:20261215');
    expect(mailsTo('boss@m.io', /out of office/i).length).toBeGreaterThan(0);
    expect(r.plan!.steps.notifyTeam.status).toBe('done');
  });
});

describe('REGRESSIONS from the independent review', () => {
  test('C-5: re-approving after a revoke sends a REQUEST whose SEQUENCE is higher than the CANCEL', async () => {
    const seqs = mails.filter((m) => m.to.includes('zoe@t.io') && m.ics.includes('UID:leave-LVE-107@questo.sbs')).map((m) => ({ method: /METHOD:(\w+)/.exec(m.ics)![1], seq: Number(/SEQUENCE:(\d+)/.exec(m.ics)![1]) }));
    expect(seqs.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < seqs.length; i += 1) expect(seqs[i].seq).toBeGreaterThan(seqs[i - 1].seq);
    expect(seqs.map((x) => x.method).slice(0, 3)).toEqual(['REQUEST', 'CANCEL', 'REQUEST']);
  });

  test('C-2/C-3: a refused choice stays open and can be corrected; an away cover is refused', async () => {
    await DataService.createLeave(mkLeave('LVE-400', 'bo', '2026-12-29', '2026-12-30'));
    await DataService.createLeave(mkLeave('LVE-401', 'cy', '2026-12-29', '2026-12-30'));
    await DataService.upsertTask({ ...mkTask('Z1', 'bo', 'P1 - High') });
    await decideLeave({ orgId: ORG, leaveId: 'LVE-401', status: 'Approved', actor: LEAD_NO_ASSIGN }); // cy is away the same days
    await decideLeave({ orgId: ORG, leaveId: 'LVE-400', status: 'Approved', actor: LEAD_NO_ASSIGN });
    const first = await applyHandover({ orgId: ORG, leaveId: 'LVE-400', actor: LEAD, assignments: { Z1: 'cy@t.io' } });
    if ('error' in first) throw new Error(first.error);
    const item = first.plan.items.find((i) => i.taskId === 'Z1')!;
    expect(item.resolution).toBeUndefined();
    expect(item.resolvedNote).toContain('also on leave');
    expect(first.plan.status).toBe('proposed');
    expect((await taskOf('Z1')).assigneeEmail).toBe('bo@t.io');
    const typo = await applyHandover({ orgId: ORG, leaveId: 'LVE-400', actor: LEAD, assignments: { Z1: 'ghost@t.io' } });
    if ('error' in typo) throw new Error(typo.error);
    expect(typo.plan.items.find((i) => i.taskId === 'Z1')!.resolution).toBeUndefined(); // a typo is not permanent
    const fixed = await applyHandover({ orgId: ORG, leaveId: 'LVE-400', actor: LEAD, assignments: { Z1: 'di@t.io' } });
    if ('error' in fixed) throw new Error(fixed.error);
    expect(fixed.plan).toMatchObject({ status: 'applied' });
    expect((await taskOf('Z1')).assigneeEmail).toBe('di@t.io');
  });

  test('C-4: a person nobody can reach is "skipped" and not retried as a failure', async () => {
    const plan = lr.getPlan(ORG, 'LVE-400')!;
    for (const step of ['notifyTeam', 'notifyCovers'] as const) expect(plan.steps[step].status).not.toBe('failed');
  });
});
