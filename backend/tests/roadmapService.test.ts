/**
 * Roadmap service: provisioning, the weekly review job, notices and decisions on proposals. Slack is a local HTTP mock
 * and SMTP a fake server, so messages are inspected rather than assumed. Run via tests/run-roadmap-tests.sh.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const fakeSmtp = await startFakeSmtp(Number(process.env.SMTP_PORT || 4728));
const mails = fakeSmtp.mails;

interface Post { channel: string; text: string; ok: boolean }
const posts: Post[] = [];
let channelDown = false;
const slack = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.slice(1);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write' } });
    if (method === 'users.lookupByEmail') return json({ ok: true, user: { id: `U${String(body.email).split('@')[0].toUpperCase()}`, tz: 'Asia/Kolkata' } });
    if (method === 'conversations.open') return json({ ok: true, channel: { id: `D${body.users}` } });
    if (method === 'chat.postMessage') {
      const fail = channelDown && String(body.channel).startsWith('C');
      posts.push({ channel: body.channel, text: String(body.text), ok: !fail });
      return json(fail ? { ok: false, error: 'ratelimited' } : { ok: true, ts: `${Date.now()}.1`, channel: body.channel });
    }
    return json({ ok: true });
  },
});
process.env.SLACK_API_BASE = `http://127.0.0.1:${slack.port}`;

const { store } = await import('../src/store/memoryStore.js');
const { DataService } = await import('../src/services/dataService.js');
const svc = await import('../src/services/roadmapService.js');
const rs = await import('../src/services/roadmapStore.js');

const ORG = 'ws-test-roadmap';
const MON = new Date('2026-12-07T04:00:00Z'); // Monday 09:30 IST
const person = (email: string, role: string) => ({
  email, orgId: ORG, name: email.split('@')[0][0].toUpperCase() + email.split('@')[0].slice(1), role, title: role, department: 'Eng', reportsTo: '', totalXp: 0, level: 1,
  streakDays: 0, tasksCompleted: 0, deliveryReliability: 90, avatarColor: '', initials: 'XX', joinedAt: '2026-01-01', status: 'Active' as const,
});
const milestones = (weeks = 3, perWeek = 3) =>
  Array.from({ length: weeks }, (_, w) => ({
    week: w + 1, title: `Week ${w + 1}`, deliverables: [`Deliver ${w + 1}`], xpBounty: perWeek * 50,
    tasks: Array.from({ length: perWeek }, (_, i) => ({ id: `T-${w + 1}0${i + 1}`, title: `Quest ${w + 1}.${i + 1}`, description: 'Do it', xp: 50 })),
  }));
const provision = async (title = 'Launch billing', weeks = 3, now = MON) => {
  const r = await svc.provisionRoadmap(ORG, 'lead@t.io', { title, objective: 'Ship billing', assigneeEmail: 'ann@t.io', milestones: milestones(weeks) }, now);
  if (svc.isServiceError(r)) throw new Error(r.message);
  return r;
};
const taskOf = async (id: string) => (await DataService.getTasksByIds([id], ORG))[0];
const finish = async (id: string, on: string) => DataService.upsertTask({ ...(await taskOf(id)), status: 'Done', completedAt: `${on} 12:00:00` });
const review = async (id: string, now: Date) => {
  const r = await svc.runReview(ORG, id, 'manual', { now });
  if (!r || svc.isServiceError(r)) throw new Error(r ? r.message : 'no review');
  return r;
};
const dms = (userId: string) => posts.filter((p) => p.channel === `D${userId}` && p.ok);
const channelPosts = () => posts.filter((p) => p.channel === 'C0ROADMAP1' && p.ok);

beforeAll(async () => {
  for (const m of [person('lead@t.io', 'CTO'), person('ann@t.io', 'DEVELOPER'), person('bo@t.io', 'DEVELOPER')]) await DataService.upsertTeamMember(m);
  store.workspaceSlackAuth[ORG] = { companyId: ORG, teamId: 'T1', teamName: 'T', accessToken: 'xoxb-rm', defaultChannelId: 'C0ROADMAP1', defaultChannelName: 'general', channels: [], memberCount: 3, connectedAt: '' };
});
afterAll(() => {
  slack.stop(true);
  fakeSmtp.close();
});

describe('provisioning', () => {
  test('creates the quests and the roadmap together, with the dates, tags and priorities the plan implies', async () => {
    const r = await provision();
    expect(r).toMatchObject({ orgId: ORG, status: 'active', startDate: '2026-12-07', weeks: 3, assigneeEmail: 'ann@t.io', createdBy: 'lead@t.io' });
    expect(r.milestones.map((m) => m.dueDate)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
    expect(r.milestones.map((m) => m.originalDueDate)).toEqual(r.milestones.map((m) => m.dueDate));
    const ids = r.milestones.flatMap((m) => m.tasks.map((t) => t.taskId));
    expect(new Set(ids).size).toBe(9);
    const quests = await DataService.getTasksByIds(ids, ORG);
    expect(quests.length).toBe(9);
    const w1 = quests.find((q) => q.taskId === r.milestones[0].tasks[0].taskId)!;
    expect(w1).toMatchObject({ assigneeEmail: 'ann@t.io', status: 'Backlog', priority: 'P1 - High', deadline: '2026-12-14 18:00:00', xpBounty: 50 });
    expect(w1.tags).toEqual(['roadmap', 'week-1', `roadmap:${r.id}`]);
    expect(quests.find((q) => q.taskId === r.milestones[1].tasks[0].taskId)!.priority).toBe('P2 - Medium');
    expect(svc.roadmapsOf(ORG).some((x) => x.id === r.id)).toBe(true);
  });

  test('refuses bad input without creating anything', async () => {
    const before = store.tasks.length;
    const bad = async (over: Record<string, unknown>) => svc.provisionRoadmap(ORG, 'lead@t.io', { title: 'x', objective: 'y', assigneeEmail: 'ann@t.io', milestones: milestones(2), ...over } as never, MON);
    expect(await bad({ milestones: [] })).toMatchObject({ error: 'no_milestones' });
    expect(await bad({ assigneeEmail: 'ghost@t.io' })).toMatchObject({ error: 'assignee_not_found' });
    expect(await bad({ milestones: [{ title: 'Empty', tasks: [] }] })).toMatchObject({ error: 'no_tasks' });
    expect(await bad({ milestones: [{ title: 'Empty', tasks: [] }, ...milestones(1)] })).toMatchObject({ error: 'empty_milestone' });
    expect(await bad({ milestones: milestones(12, 20) })).toMatchObject({ error: 'too_many_tasks' });
    expect(store.tasks.length).toBe(before);
  });

  test('a start date in the past or future moves every deadline; a silly one is refused', async () => {
    const past = await svc.provisionRoadmap(ORG, 'lead@t.io', { title: 'Past', objective: 'o', assigneeEmail: 'ann@t.io', startDate: '2026-11-16', milestones: milestones(2) }, MON);
    if (svc.isServiceError(past)) throw new Error(past.message);
    expect(past.startDate).toBe('2026-11-16');
    expect(past.milestones.map((m) => m.dueDate)).toEqual(['2026-11-23', '2026-11-30']);
    expect((await taskOf(past.milestones[0].tasks[0].taskId)).deadline).toBe('2026-11-23 18:00:00');
    svc.archiveRoadmap(ORG, past.id);
    for (const startDate of ['2025-01-01', '2028-01-01', 'next monday', '2026-02-30']) {
      expect(await svc.provisionRoadmap(ORG, 'lead@t.io', { title: 'x', objective: 'y', assigneeEmail: 'ann@t.io', startDate, milestones: milestones(1) }, MON)).toMatchObject({ error: 'bad_start_date' });
    }
  });

  test('hostile text is trimmed, xp is clamped and weeks are renumbered', async () => {
    const r = await svc.provisionRoadmap(ORG, 'lead@t.io', {
      title: `  ${'T'.repeat(500)}  `, objective: 'o', assigneeEmail: 'ann@t.io',
      milestones: [{ week: 9, title: 'First', tasks: [{ title: 'q', description: 'd', xp: 99999 }, { title: 'r', xp: -5 }] }],
    }, MON);
    if (svc.isServiceError(r)) throw new Error(r.message);
    expect(r.title.length).toBe(120);
    expect(r.milestones[0].week).toBe(1);
    expect(r.milestones[0].tasks.map((t) => t.xp)).toEqual([500, 10]); // clamped to 10..500
    svc.archiveRoadmap(ORG, r.id);
  });
});

describe('weekly review and notices', () => {
  test('a roadmap that is on track is reviewed quietly: nothing is sent', async () => {
    const r = await provision('Quiet plan');
    const before = { posts: posts.length, mails: mails.length };
    const rev = await review(r.id, new Date('2026-12-08T05:00:00Z'));
    expect(rev.health.milestones.every((m) => m.status === 'on_track')).toBe(true);
    expect(rev.proposals).toEqual([]);
    expect({ posts: posts.length, mails: mails.length }).toEqual(before);
    svc.archiveRoadmap(ORG, r.id);
  });

  let rm: Awaited<ReturnType<typeof provision>>;
  test('a roadmap that is behind gets proposals, and the owner and channel are told once', async () => {
    rm = await provision('Billing launch');
    await finish(rm.milestones[0].tasks[0].taskId, '2026-12-10');
    const rev = await review(rm.id, new Date('2026-12-21T05:00:00Z'));
    expect(rev.health.milestones[0].status).toBe('behind');
    expect(rev.proposals.map((p) => p.kind).sort()).toEqual(['cut', 'slip']);
    expect(new Set(rev.proposals.map((p) => p.id)).size).toBe(2);
    expect(rev.proposals.every((p) => p.id.startsWith(rev.id))).toBe(true);
    expect(rev.proposals.every((p) => !p.recommended)).toBe(true); // a hopeless plan is not recommended anything
    expect(rev.notes.join(' ')).toContain('re-plan');
    expect(rev.notifyError).toBeUndefined();
    const dm = dms('ULEAD').map((p) => p.text).join('\n');
    expect(dm).toContain('Billing launch');
    expect(dm).toContain('behind');
    expect(dm).toContain('Decide on the Roadmaps page');
    expect(channelPosts().some((p) => p.text.includes('Billing launch'))).toBe(true);
  });

  test('a newer review replaces the proposals of the older one', async () => {
    const first = svc.roadmapsOf(ORG).find((r) => r.id === rm.id)!;
    const older = rs.reviewsOf(first.id)[0];
    const newer = await review(rm.id, new Date('2026-12-21T06:00:00Z'));
    expect(older.proposals.every((p) => p.status === 'superseded')).toBe(true);
    expect(newer.proposals.every((p) => p.status === 'open')).toBe(true);
    const accept = await svc.decideProposal(ORG, rm.id, older.proposals[0].id, 'accept', 'lead@t.io');
    expect(accept).toMatchObject({ error: 'not_open' });
  });

  test('notice delivery is retried alone and nobody is told twice', async () => {
    const r = await provision('Retry plan');
    await finish(r.milestones[0].tasks[0].taskId, '2026-12-10');
    channelDown = true;
    const rev = await review(r.id, new Date('2026-12-21T05:00:00Z'));
    expect(rev.notifyError).toContain('channel: ratelimited');
    expect(rev.notified).toEqual(['person:lead@t.io']);
    const dmCount = () => dms('ULEAD').filter((p) => p.text.includes('Retry plan')).length;
    expect(dmCount()).toBe(1);
    channelDown = false;
    const out = await svc.roadmapReviewTick(new Date('2026-12-21T06:00:00Z'));
    expect(out.retried).toBeGreaterThanOrEqual(1);
    expect(rs.reviewsOf(r.id)[0].notifyError).toBeUndefined();
    expect(rs.reviewsOf(r.id)[0].notified.sort()).toEqual(['channel', 'person:lead@t.io']);
    expect(dmCount()).toBe(1);
    expect(channelPosts().filter((p) => p.text.includes('Retry plan')).length).toBe(1);
    svc.archiveRoadmap(ORG, r.id);
  });
});

describe('deciding on proposals', () => {
  const latestFor = async (title: string) => {
    const r = await provision(title);
    await finish(r.milestones[0].tasks[0].taskId, '2026-12-10');
    const rev = await review(r.id, new Date('2026-12-21T05:00:00Z'));
    return { r, rev, slip: rev.proposals.find((p) => p.kind === 'slip')!, cut: rev.proposals.find((p) => p.kind === 'cut')! };
  };

  test('accepting a slip moves the milestone and quest dates, supersedes the alternative, and the next review is calmer', async () => {
    const { r, slip, cut } = await latestFor('Slip me');
    const res = await svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io');
    if (svc.isServiceError(res)) throw new Error(res.message);
    expect(res.proposal).toMatchObject({ status: 'accepted', decidedBy: 'lead@t.io' });
    expect(res.review.proposals.find((p) => p.id === cut.id)!.status).toBe('superseded');
    const now = svc.findRoadmap(ORG, r.id)!;
    expect(now.milestones.map((m) => m.dueDate)).toEqual(slip.dueChanges.map((c) => c.to));
    expect(now.milestones.map((m) => m.originalDueDate)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']); // the baseline never moves
    const moved = await taskOf(slip.changes[0].taskId);
    expect(moved.deadline).toBe(slip.changes[0].to);
    expect(moved.deadline.endsWith(' 18:00:00')).toBe(true);
    const next = await review(r.id, new Date('2026-12-21T07:00:00Z'));
    expect(next.health.milestones[0].status).not.toBe('behind');
    svc.archiveRoadmap(ORG, r.id);
  });

  test('accepting twice, or at the same moment, applies it once', async () => {
    const { r, slip } = await latestFor('Twice');
    const [a, b] = await Promise.all([svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io'), svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io')]);
    if (svc.isServiceError(a) || svc.isServiceError(b)) throw new Error('unexpected error');
    expect([Boolean(a.already), Boolean(b.already)].sort()).toEqual([false, true]);
    expect((await taskOf(slip.changes[0].taskId)).deadline).toBe(slip.changes[0].to); // moved once, not twice
    svc.archiveRoadmap(ORG, r.id);
  });

  test('accepting a cut defers the quests; undo puts everything back', async () => {
    const { r, cut } = await latestFor('Cut me');
    const original = await Promise.all(cut.changes.map((c) => taskOf(c.taskId)));
    const res = await svc.decideProposal(ORG, r.id, cut.id, 'accept', 'lead@t.io');
    if (svc.isServiceError(res)) throw new Error(res.message);
    for (const c of cut.changes) {
      const t = await taskOf(c.taskId);
      expect(t.deadline).toBe('');
      expect(t.tags).toContain('deferred');
      expect(t.status).toBe('Backlog'); // still on the board, never deleted
    }
    const view = await svc.roadmapView(svc.findRoadmap(ORG, r.id)!);
    expect(view.live.health.milestones[0].tasksTotal).toBe(3 - cut.changes.filter((c) => svc.findRoadmap(ORG, r.id)!.milestones[0].tasks.some((t) => t.taskId === c.taskId)).length);
    const undone = await svc.decideProposal(ORG, r.id, cut.id, 'undo', 'lead@t.io');
    if (svc.isServiceError(undone)) throw new Error(undone.message);
    expect(undone.proposal.status).toBe('undone');
    for (const [i, c] of cut.changes.entries()) {
      const t = await taskOf(c.taskId);
      expect(t.deadline).toBe(original[i].deadline);
      expect(t.tags).not.toContain('deferred');
    }
    expect(svc.findRoadmap(ORG, r.id)!.milestones.flatMap((m) => m.tasks).some((t) => t.deferred)).toBe(false);
    expect(await svc.decideProposal(ORG, r.id, cut.id, 'undo', 'lead@t.io')).toMatchObject({ already: true });
    svc.archiveRoadmap(ORG, r.id);
  });

  test('a slip can be undone and the dates return', async () => {
    const { r, slip } = await latestFor('Undo slip');
    await svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io');
    await svc.decideProposal(ORG, r.id, slip.id, 'undo', 'lead@t.io');
    expect(svc.findRoadmap(ORG, r.id)!.milestones.map((m) => m.dueDate)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
    expect((await taskOf(slip.changes[0].taskId)).deadline).toBe(slip.changes[0].from);
    svc.archiveRoadmap(ORG, r.id);
  });

  test('quests that changed since the review are skipped, never overwritten', async () => {
    const { r, slip, cut } = await latestFor('Moved board');
    const changed = slip.changes[0].taskId;
    await DataService.upsertTask({ ...(await taskOf(changed)), deadline: '2027-02-01 09:00:00' }); // someone edited it
    const done = slip.changes[1].taskId;
    await finish(done, '2026-12-21');
    const res = await svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io');
    if (svc.isServiceError(res)) throw new Error(res.message);
    expect((await taskOf(changed)).deadline).toBe('2027-02-01 09:00:00');
    expect(res.proposal.changes.find((c) => c.taskId === changed)!.note).toContain('changed since');
    expect(res.proposal.changes.find((c) => c.taskId === done)!.note).toBe('Already done.');
    expect(res.proposal.resultNote).toContain('skipped');
    void cut;
    svc.archiveRoadmap(ORG, r.id);
  });

  test('a cut skips a quest someone started since the review', async () => {
    const { r, cut } = await latestFor('Started since');
    const started = cut.changes[0].taskId;
    await DataService.upsertTask({ ...(await taskOf(started)), status: 'In Progress' });
    const res = await svc.decideProposal(ORG, r.id, cut.id, 'accept', 'lead@t.io');
    if (svc.isServiceError(res)) throw new Error(res.message);
    expect(res.proposal.changes.find((c) => c.taskId === started)!.note).toContain('Work started');
    expect((await taskOf(started)).tags).not.toContain('deferred');
    svc.archiveRoadmap(ORG, r.id);
  });

  test('a proposal made for dates that have since moved is refused as stale', async () => {
    const { r, slip } = await latestFor('Stale');
    svc.findRoadmap(ORG, r.id)!.milestones[0].dueDate = '2027-01-04';
    const res = await svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io');
    expect(res).toMatchObject({ error: 'stale' });
    expect(rs.reviewsOf(r.id)[0].proposals.find((p) => p.id === slip.id)!.status).toBe('stale');
    svc.archiveRoadmap(ORG, r.id);
  });

  test('a proposal that is not open cannot be rejected, and undo respects a deadline changed by hand', async () => {
    const { r, slip, cut } = await latestFor('Not open');
    await svc.decideProposal(ORG, r.id, slip.id, 'accept', 'lead@t.io');
    expect(await svc.decideProposal(ORG, r.id, cut.id, 'reject', 'lead@t.io')).toMatchObject({ error: 'not_open' }); // superseded
    expect(await svc.decideProposal(ORG, r.id, slip.id, 'reject', 'lead@t.io')).toMatchObject({ error: 'not_open' }); // accepted
    expect(await svc.decideProposal(ORG, r.id, cut.id, 'undo', 'lead@t.io')).toMatchObject({ error: 'not_accepted' });
    const edited = slip.changes[0].taskId;
    await DataService.upsertTask({ ...(await taskOf(edited)), deadline: '2027-03-01 09:00:00' });
    const undone = await svc.decideProposal(ORG, r.id, slip.id, 'undo', 'lead@t.io');
    if (svc.isServiceError(undone)) throw new Error(undone.message);
    expect((await taskOf(edited)).deadline).toBe('2027-03-01 09:00:00'); // not clobbered
    expect(undone.proposal.changes.find((c) => c.taskId === edited)!.note).toContain('changed again');
    const other = slip.changes.find((c) => c.taskId !== edited)!;
    expect((await taskOf(other.taskId)).deadline).toBe(other.from); // the untouched ones are restored
    svc.archiveRoadmap(ORG, r.id);
  });

  test('rejecting leaves the alternative available; an unknown proposal is not found', async () => {
    const { r, slip, cut } = await latestFor('Reject');
    const res = await svc.decideProposal(ORG, r.id, slip.id, 'reject', 'lead@t.io');
    if (svc.isServiceError(res)) throw new Error(res.message);
    expect(res.proposal.status).toBe('rejected');
    expect(rs.reviewsOf(r.id)[0].proposals.find((p) => p.id === cut.id)!.status).toBe('open');
    expect(await svc.decideProposal(ORG, r.id, 'nope', 'accept', 'lead@t.io')).toMatchObject({ error: 'not_found' });
    expect(await svc.decideProposal(ORG, 'RM-NONE', slip.id, 'accept', 'lead@t.io')).toMatchObject({ error: 'not_found' });
    svc.archiveRoadmap(ORG, r.id);
  });

  test('other workspaces cannot see or decide this roadmap', async () => {
    const { r, slip } = await latestFor('Isolated');
    expect(svc.findRoadmap('ws-other', r.id)).toBeUndefined();
    expect(await svc.decideProposal('ws-other', r.id, slip.id, 'accept', 'x@y.z')).toMatchObject({ error: 'not_found' });
    expect(svc.roadmapsOf('ws-other')).toEqual([]);
    svc.archiveRoadmap(ORG, r.id);
  });
});

describe('REGRESSIONS from the independent review', () => {
  test('F2: ids named like object properties are simply not found, never an error', async () => {
    for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
      expect(svc.findRoadmap(ORG, id)).toBeUndefined();
      expect(rs.reviewsOf(id)).toEqual([]);
      expect(await svc.runReview(ORG, id, 'manual')).toMatchObject({ error: 'not_found' });
      expect(await svc.decideProposal(ORG, id, 'x', 'accept', 'a@b.c')).toMatchObject({ error: 'not_found' });
      expect(svc.archiveRoadmap(ORG, id)).toMatchObject({ error: 'not_found' });
    }
  });

  test('F3: malformed input is refused or ignored, never thrown', async () => {
    const attempt = (over: Record<string, unknown>) => svc.provisionRoadmap(ORG, 'lead@t.io', { title: 'x', objective: 'y', assigneeEmail: 'ann@t.io', milestones: milestones(1), ...over } as never, MON);
    expect(await attempt({ milestones: [null] })).toMatchObject({ error: 'no_milestones' });
    expect(await attempt({ milestones: [undefined, 5, 'x', []] })).toMatchObject({ error: 'no_milestones' });
    expect(await attempt({ startDate: 5 })).toMatchObject({ error: 'bad_start_date' });
    expect(await attempt({ startDate: {} })).toMatchObject({ error: 'bad_start_date' });
    const weird = await attempt({ title: { toString: 1 }, milestones: [{ title: { toString: 1 }, tasks: [null, { title: { toString: 1 }, xp: 'abc' }, { title: 'ok', xp: '77' }] }] });
    if (svc.isServiceError(weird)) throw new Error(weird.message);
    expect(weird.milestones[0].tasks.length).toBe(2);
    expect(weird.milestones[0].tasks.map((t) => t.xp)).toEqual([50, 77]);
    svc.archiveRoadmap(ORG, weird.id);
  });

  test('F4: if the quests cannot be found the review does not run, the roadmap is not completed and the job tries again later', async () => {
    const WS = 'ws-test-rm-nodata';
    for (const e of ['lead@n.io', 'ann@n.io']) await DataService.upsertTeamMember({ ...person(e, e.startsWith('lead') ? 'CTO' : 'DEVELOPER'), orgId: WS });
    const r = await svc.provisionRoadmap(WS, 'lead@n.io', { title: 'Vanishing', objective: 'o', assigneeEmail: 'ann@n.io', milestones: milestones(2) }, MON);
    if (svc.isServiceError(r)) throw new Error(r.message);
    const kept = store.tasks.filter((t) => !t.tags?.includes(`roadmap:${r.id}`));
    const hidden = store.tasks.filter((t) => t.tags?.includes(`roadmap:${r.id}`));
    store.tasks.length = 0;
    store.tasks.push(...kept);
    const manual = await svc.runReview(WS, r.id, 'manual');
    expect(manual).toMatchObject({ error: 'no_data' });
    expect(svc.findRoadmap(WS, r.id)!.status).toBe('active'); // not "completed"
    expect(rs.reviewsOf(r.id)).toEqual([]);
    expect((await svc.roadmapSummary(r)).health).toBe('no data');
    expect((await svc.roadmapReviewTick(new Date('2026-12-14T04:00:00Z'))).reviewed).not.toContain(r.id);
    expect(svc.findRoadmap(WS, r.id)!.lastReviewKey).toBeUndefined(); // so it is retried, not skipped for the week
    store.tasks.push(...hidden); // the lookup works again
    expect((await svc.roadmapReviewTick(new Date('2026-12-14T05:00:00Z'))).reviewed).toContain(r.id);
    svc.archiveRoadmap(WS, r.id);
  });

  test('F8: accepting a cut whose quests have all been started since is refused as stale and keeps the alternative open', async () => {
    const r = await provision('All started');
    await finish(r.milestones[0].tasks[0].taskId, '2026-12-10');
    const rev = await review(r.id, new Date('2026-12-11T05:00:00Z'));
    const cut = rev.proposals.find((p) => p.kind === 'cut');
    if (!cut) throw new Error('expected a cut proposal');
    for (const c of cut.changes) await DataService.upsertTask({ ...(await taskOf(c.taskId)), status: 'In Progress' });
    const res = await svc.decideProposal(ORG, r.id, cut.id, 'accept', 'lead@t.io');
    expect(res).toMatchObject({ error: 'stale' });
    const slip = rs.reviewsOf(r.id)[0].proposals.find((p) => p.kind === 'slip');
    if (slip) expect(slip.status).toBe('open');
    svc.archiveRoadmap(ORG, r.id);
  });

  test('F8: undoing a cut leaves a quest that was finished while deferred as done, and counts it again', async () => {
    const r = await provision('Finished while deferred');
    await finish(r.milestones[0].tasks[0].taskId, '2026-12-10');
    const rev = await review(r.id, new Date('2026-12-21T05:00:00Z'));
    const cut = rev.proposals.find((p) => p.kind === 'cut')!;
    await svc.decideProposal(ORG, r.id, cut.id, 'accept', 'lead@t.io');
    const victim = cut.changes[0].taskId;
    await finish(victim, '2026-12-22');
    const out = await svc.decideProposal(ORG, r.id, cut.id, 'undo', 'lead@t.io');
    if (svc.isServiceError(out)) throw new Error(out.message);
    const t = await taskOf(victim);
    expect(t.status).toBe('Done');
    expect(t.tags).toContain('deferred'); // untouched
    expect(out.proposal.changes.find((c) => c.taskId === victim)!.note).toContain('finished while deferred');
    expect(svc.findRoadmap(ORG, r.id)!.milestones.flatMap((m) => m.tasks).find((x) => x.taskId === victim)!.deferred).toBe(false);
    svc.archiveRoadmap(ORG, r.id);
  });

  test('F10: twenty roadmaps created at once all get their own id and quests', async () => {
    const made = await Promise.all(Array.from({ length: 20 }, (_, i) => svc.provisionRoadmap(ORG, 'lead@t.io', { title: `Parallel ${i}`, objective: 'o', assigneeEmail: 'ann@t.io', milestones: milestones(2) }, MON)));
    const ok = made.filter((m): m is Exclude<typeof m, { error: string }> => !svc.isServiceError(m));
    expect(ok.length).toBe(20);
    expect(new Set(ok.map((r) => r.id)).size).toBe(20);
    const questIds = ok.flatMap((r) => r.milestones.flatMap((m) => m.tasks.map((t) => t.taskId)));
    expect(new Set(questIds).size).toBe(questIds.length);
    for (const r of ok) svc.archiveRoadmap(ORG, r.id);
  });
});

describe('the weekly schedule', () => {
  // Fresh workspace so earlier roadmaps do not interfere.
  const WS = 'ws-test-rm-weekly';
  const make = async (title: string, now: Date) => {
    const r = await svc.provisionRoadmap(WS, 'lead@w.io', { title, objective: 'o', assigneeEmail: 'ann@w.io', milestones: milestones(3) }, now);
    if (svc.isServiceError(r)) throw new Error(r.message);
    return r;
  };
  beforeAll(async () => {
    for (const e of ['lead@w.io', 'ann@w.io']) await DataService.upsertTeamMember({ ...person(e, e.startsWith('lead') ? 'CTO' : 'DEVELOPER'), orgId: WS });
  });
  const tick = (iso: string) => svc.roadmapReviewTick(new Date(iso));

  test('the first review is the first scheduled Monday after the start, then one per week', async () => {
    const r = await make('Weekly', MON); // starts Mon Dec 7
    expect((await tick('2026-12-07T05:00:00Z')).reviewed).toEqual([]); // the start day itself
    expect((await tick('2026-12-11T05:00:00Z')).reviewed).toEqual([]); // Friday of week 1
    expect((await tick('2026-12-14T02:00:00Z')).reviewed).toEqual([]); // Monday 07:30 IST: before 09:00
    expect((await tick('2026-12-14T04:00:00Z')).reviewed).toEqual([r.id]); // Monday 09:30 IST
    expect((await tick('2026-12-14T09:00:00Z')).reviewed).toEqual([]); // same Monday: once
    expect((await tick('2026-12-16T05:00:00Z')).reviewed).toEqual([]); // Wednesday
    expect((await tick('2026-12-21T04:00:00Z')).reviewed).toEqual([r.id]); // next Monday
    expect(rs.reviewsOf(r.id).map((x) => x.weekOf)).toEqual(['2026-12-21', '2026-12-14']);
    expect(rs.reviewsOf(r.id).every((x) => x.trigger === 'weekly')).toBe(true);
    svc.archiveRoadmap(WS, r.id);
  });

  test('catches up once after the server was down on the scheduled day', async () => {
    const r = await make('Catch up', MON);
    expect((await tick('2026-12-16T05:00:00Z')).reviewed).toEqual([r.id]); // Wednesday: Monday was missed
    expect((await tick('2026-12-17T05:00:00Z')).reviewed).toEqual([]); // and not again
    svc.archiveRoadmap(WS, r.id);
  });

  test('respects the workspace setting: another weekday and time', async () => {
    const r = await make('Configured', MON);
    expect(rs.validateRoadmapConfigPatch(WS, { weekday: 5, time: '16:00' }, 'lead@w.io').ok).toBe(true);
    expect((await tick('2026-12-11T09:00:00Z')).reviewed).toEqual([]); // Friday 14:30 IST: before 16:00
    expect((await tick('2026-12-11T11:00:00Z')).reviewed).toEqual([r.id]); // Friday 16:30 IST
    expect((await tick('2026-12-14T04:00:00Z')).reviewed).toEqual([]); // Monday is no longer a review day
    svc.archiveRoadmap(WS, r.id);
  });

  test('archived and completed roadmaps are not reviewed; a roadmap whose work is all done becomes completed', async () => {
    rs.validateRoadmapConfigPatch(WS, { weekday: 1, time: '09:00', enabled: true }, 'lead@w.io');
    const done = await make('All done', MON);
    for (const m of done.milestones) for (const t of m.tasks) await DataService.upsertTask({ ...(await DataService.getTasksByIds([t.taskId], WS))[0], status: 'Done', completedAt: '2026-12-10 10:00:00' });
    expect((await tick('2026-12-14T04:00:00Z')).reviewed).toEqual([done.id]);
    expect(svc.findRoadmap(WS, done.id)!.status).toBe('completed');
    expect((await tick('2026-12-21T04:00:00Z')).reviewed).toEqual([]);
    const archived = await make('Archived', MON);
    svc.archiveRoadmap(WS, archived.id);
    expect((await tick('2026-12-28T04:00:00Z')).reviewed).not.toContain(archived.id);
    expect(await svc.runReview(WS, archived.id, 'manual')).toMatchObject({ error: 'archived' });
  });

  test('switched off means no weekly review at all', async () => {
    rs.validateRoadmapConfigPatch(WS, { enabled: false }, 'lead@w.io');
    const r = await make('Off', MON);
    expect((await tick('2027-01-04T04:00:00Z')).reviewed).not.toContain(r.id);
    rs.validateRoadmapConfigPatch(WS, { enabled: true }, 'lead@w.io');
    expect((await tick('2027-01-04T04:00:00Z')).reviewed).toContain(r.id);
    svc.archiveRoadmap(WS, r.id);
  });

  test('config validation', () => {
    expect(rs.validateRoadmapConfigPatch(WS, { weekday: 9 }, 'x').ok).toBe(false);
    expect(rs.validateRoadmapConfigPatch(WS, { time: '25:00' }, 'x').ok).toBe(false);
    expect(rs.validateRoadmapConfigPatch(WS, { time: '9am' }, 'x').ok).toBe(false);
    const ok = rs.validateRoadmapConfigPatch(WS, { weekday: 0, time: '08:15' }, 'x');
    expect(ok.ok && ok.config).toMatchObject({ weekday: 0, time: '08:15' });
  });
});
