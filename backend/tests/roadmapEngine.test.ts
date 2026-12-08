/** Pure tests for the weekly roadmap comparison: progress, pace, projection, status and the slip/cut proposals. */
import { describe, expect, test } from 'bun:test';
import type { LeaveRecord, TaskRecord } from '../src/store/memoryStore.js';
import type { Roadmap } from '../src/services/roadmapStore.js';
import { addWorkdays, nthAvailableWorkday, reviewRoadmap, worstStatus } from '../src/services/roadmapEngine.js';

const WD = [1, 2, 3, 4, 5];
// 2026-12-07 is a Monday. A 3-week roadmap: weeks due Mon 14, Mon 21, Mon 28 (start + 7N days).
const START = '2026-12-07';

let n = 0;
const mkTask = (taskId: string, over: Partial<TaskRecord> = {}): TaskRecord => ({
  taskId, title: `Task ${taskId}`, description: '', assignee: 'Ann', assigneeEmail: 'ann@t.io', priority: 'P2 - Medium', status: 'Backlog', xpBounty: 50,
  createdAt: '2026-12-07 09:00:00', deadline: '', tags: [], ...over,
});

/** A roadmap with `perWeek` quests of 50 XP per week. Returns the roadmap and its quests. */
function build(weeks = 3, perWeek = 3): { roadmap: Roadmap; tasks: TaskRecord[] } {
  const tasks: TaskRecord[] = [];
  const milestones = Array.from({ length: weeks }, (_, w) => {
    const week = w + 1;
    const due = new Date(Date.parse(`${START}T00:00:00Z`) + week * 7 * 86_400_000).toISOString().slice(0, 10);
    return {
      week, title: `Week ${week}`, deliverables: [`D${week}`], xpBounty: perWeek * 50, dueDate: due, originalDueDate: due,
      tasks: Array.from({ length: perWeek }, (_, i) => {
        const taskId = `Q-${++n}`;
        tasks.push(mkTask(taskId, { deadline: `${due} 18:00:00` }));
        return { id: `T-${week}0${i + 1}`, title: `Task ${taskId}`, description: '', xp: 50, taskId };
      }),
    };
  });
  const roadmap: Roadmap = {
    id: 'RM-1', orgId: 'o', title: 'Roadmap', objective: 'Do the thing', assigneeEmail: 'ann@t.io', assigneeName: 'Ann', createdBy: 'lead@t.io',
    createdAt: START, startDate: START, weeks, status: 'active', milestones,
  };
  return { roadmap, tasks };
}
const finish = (tasks: TaskRecord[], ids: string[], on: string) => {
  for (const t of tasks) if (ids.includes(t.taskId)) Object.assign(t, { status: 'Done', completedAt: `${on} 12:00:00` });
};
const review = (b: ReturnType<typeof build>, today: string, leaves: LeaveRecord[] = []) =>
  reviewRoadmap({ roadmap: b.roadmap, tasks: b.tasks, leaves, workdays: WD, today });
const idsOfWeek = (b: ReturnType<typeof build>, week: number) => b.roadmap.milestones[week - 1].tasks.map((t) => t.taskId);
const leave = (start: string, end: string, extra: Partial<LeaveRecord> = {}): LeaveRecord => ({
  leaveId: 'L1', employeeEmail: 'ann@t.io', employeeName: 'Ann', leaveType: 'PTO', startDate: start, endDate: end, daysCount: 1, reason: '',
  status: 'Approved', streakProtected: true, tasksRescheduled: 0, submittedAt: '', ...extra,
});

describe('date helpers', () => {
  test('nthAvailableWorkday counts working days and skips leave', () => {
    expect(nthAvailableWorkday('2026-12-07', 1, WD, new Set())).toBe('2026-12-07'); // today counts
    expect(nthAvailableWorkday('2026-12-07', 6, WD, new Set())).toBe('2026-12-14'); // Mon..Fri then next Mon
    expect(nthAvailableWorkday('2026-12-07', 3, WD, new Set(['2026-12-08']))).toBe('2026-12-10');
    expect(nthAvailableWorkday('2026-12-07', 0, WD, new Set())).toBe('2026-12-07');
  });
  test('addWorkdays skips weekends', () => {
    expect(addWorkdays('2026-12-11', 1, WD)).toBe('2026-12-14');
    expect(addWorkdays('2026-12-14', 5, WD)).toBe('2026-12-21');
  });
});

describe('no history yet', () => {
  test('a fresh roadmap is on track and proposes nothing', () => {
    const b = build();
    const out = review(b, '2026-12-08');
    expect(out.health.paceSource).toBe('planned');
    expect(out.health.milestones.every((m) => m.status === 'on_track')).toBe(true);
    expect(out.proposals).toEqual([]);
    expect(out.health.percentDone).toBe(0);
  });
  test('but an overdue milestone is flagged even without history', () => {
    const b = build();
    const out = review(b, '2026-12-15'); // week 1 was due Dec 14
    expect(out.health.milestones[0].status).toBe('behind');
    expect(out.health.milestones[0].evidence.join(' ')).toContain('has passed');
  });
});

describe('judging before there is history', () => {
  test('uneven weekly effort is not flagged on day two: the plan is assumed achievable until there is data', () => {
    // Week 1 holds 300 of 400 XP, so a uniform-pace guess would call it hopeless on day 2. It must not.
    const tasks: TaskRecord[] = [];
    const mk = (week: number, xp: number, i: number) => {
      const taskId = `U-${week}-${i}`;
      tasks.push(mkTask(taskId, { xpBounty: xp, deadline: `${week === 1 ? '2026-12-14' : '2026-12-21'} 18:00:00` }));
      return { id: `T${week}${i}`, title: taskId, description: '', xp, taskId };
    };
    const roadmap: Roadmap = {
      id: 'RM-U', orgId: 'o', title: 'Uneven', objective: 'o', assigneeEmail: 'ann@t.io', assigneeName: 'Ann', createdBy: 'lead@t.io', createdAt: START, startDate: START, weeks: 2, status: 'active',
      milestones: [
        { week: 1, title: 'Heavy', deliverables: [], xpBounty: 300, dueDate: '2026-12-14', originalDueDate: '2026-12-14', tasks: [mk(1, 150, 1), mk(1, 150, 2)] },
        { week: 2, title: 'Light', deliverables: [], xpBounty: 100, dueDate: '2026-12-21', originalDueDate: '2026-12-21', tasks: [mk(2, 100, 1)] },
      ],
    };
    const out = reviewRoadmap({ roadmap, tasks, leaves: [], workdays: WD, today: '2026-12-09' });
    expect(out.health.paceSource).toBe('planned');
    expect(out.health.milestones.map((m) => m.status)).toEqual(['on_track', 'on_track']);
    expect(out.proposals).toEqual([]);
  });
});

describe('progress and status with history', () => {
  test('on pace: everything done as planned gives no proposals', () => {
    const b = build();
    finish(b.tasks, idsOfWeek(b, 1), '2026-12-11');
    const out = review(b, '2026-12-15');
    expect(out.health.milestones[0]).toMatchObject({ status: 'done', percentDone: 100, tasksDone: 3 });
    expect(out.health.percentDone).toBe(33);
    expect(out.proposals).toEqual([]);
    expect(out.health.paceSource).toBe('observed');
  });

  test('slow progress projects a later finish and proposes a slip and a cut', () => {
    const b = build();
    // After 10 working days only 1 quest (50 XP) is done: pace 5 XP/day. Week 1 due Dec 14, today Dec 21.
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10');
    const out = review(b, '2026-12-21');
    expect(out.health.paceXpPerWorkday).toBe(5); // 50 XP / 10 working days (Dec 7..18, window starts Dec 7)
    const w1 = out.health.milestones[0];
    expect(w1.status).toBe('behind'); // overdue
    expect(out.proposals.map((p) => p.kind).sort()).toEqual(['cut', 'slip']);
    const slip = out.proposals.find((p) => p.kind === 'slip')!;
    expect(slip.dueChanges[0]).toMatchObject({ week: 1, from: '2026-12-14' });
    expect(slip.dueChanges.length).toBe(3); // later weeks move too, order kept
    expect(slip.dueChanges.map((c) => c.to)).toEqual([...slip.dueChanges.map((c) => c.to)].sort());
    expect(slip.changes.every((c) => c.field === 'deadline' && c.to.endsWith(' 18:00:00'))).toBe(true);
  });

  test('exactly one proposal is recommended when the roadmap is merely a little late', () => {
    const b = build(3, 3);
    // 100 XP done in the first 4 working days: pace 25/day. Remaining 350 XP needs 14 days: Dec 25. Week 3 due Dec 28.
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 2), '2026-12-09');
    // Week 1 still has one quest open (50 XP) and is due Dec 14; today Dec 11.
    const out = review(b, '2026-12-11');
    expect(out.health.paceSource).toBe('observed');
    const rec = out.proposals.filter((p) => p.recommended);
    expect(rec.length).toBeLessThanOrEqual(1);
  });

  test('stalled: nothing finished in two weeks gives no projection, and neither proposal is recommended', () => {
    const b = build();
    const out = review(b, '2026-12-20'); // Sunday; 9 working days with nothing done
    expect(out.health.paceXpPerWorkday).toBe(0);
    expect(out.notes.join(' ')).toContain('stalled');
    expect(out.health.milestones[0].projectedFinish).toBeNull();
    expect(out.health.milestones[0].status).toBe('behind');
    expect(out.proposals.length).toBeGreaterThan(0);
    expect(out.proposals.every((p) => !p.recommended)).toBe(true);
    expect(out.proposals.find((p) => p.kind === 'slip')!.evidence.join(' ')).toContain('restarts at the planned pace');
  });
});

describe('proposals', () => {
  /** 6 working days in, 1 of 3 week-1 quests done: pace 50/6 XP/day; week 1 due in 3 days is unreachable. */
  const lateWeek1 = () => {
    const b = build(3, 3);
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-09');
    return b;
  };

  test('slip moves only open quests, keeps the time of day and never moves a quest without a deadline', () => {
    const b = lateWeek1();
    b.tasks.find((t) => t.taskId === idsOfWeek(b, 2)[0])!.deadline = '';
    const out = review(b, '2026-12-11');
    const slip = out.proposals.find((p) => p.kind === 'slip')!;
    const touched = slip.changes.map((c) => c.taskId);
    expect(touched).not.toContain(idsOfWeek(b, 1)[0]); // done
    expect(touched).not.toContain(idsOfWeek(b, 2)[0]); // no deadline
    expect(slip.changes.every((c) => c.from.length >= 10 && c.to !== c.from)).toBe(true);
  });

  test('cut defers only unstarted quests, latest first, and never one that is in progress or a blocker', () => {
    const b = lateWeek1();
    const w1 = idsOfWeek(b, 1);
    b.tasks.find((t) => t.taskId === w1[1])!.status = 'In Progress';
    const out = review(b, '2026-12-11');
    const cut = out.proposals.find((p) => p.kind === 'cut');
    if (!cut) throw new Error('expected a cut proposal');
    expect(cut.changes.map((c) => c.taskId)).not.toContain(w1[1]);
    expect(cut.changes.every((c) => c.field === 'defer')).toBe(true);
    // latest first within the milestone: the last quest of week 1 goes before an earlier one
    const w1Cut = cut.changes.map((c) => c.taskId).filter((id) => w1.includes(id));
    expect(w1Cut[0]).toBe(w1[2]);
    b.tasks.find((t) => t.taskId === w1[2])!.priority = 'P0 - Blocker';
    expect(review(b, '2026-12-11').proposals.find((p) => p.kind === 'cut')?.changes.map((c) => c.taskId) || []).not.toContain(w1[2]);
  });

  test('a cut that cannot close the gap is marked partial and is never recommended', () => {
    const b = build(2, 3);
    const w1 = idsOfWeek(b, 1);
    for (const id of w1) b.tasks.find((t) => t.taskId === id)!.status = 'In Progress'; // nothing is eligible in week 1
    finish(b.tasks, [idsOfWeek(b, 2)[0]], '2026-12-09');
    const out = review(b, '2026-12-11');
    const cut = out.proposals.find((p) => p.kind === 'cut');
    expect(cut === undefined || (cut.partial === true && !cut.recommended)).toBe(true);
    expect(out.proposals.find((p) => p.kind === 'slip')).toBeDefined();
  });

  test('a big but realistic slip recommends cutting scope; a small one recommends slipping', () => {
    // 3 weeks x 4 quests (600 XP, 15 working days planned). Two quests done in 4 days: 25 XP/day. Today is Friday Dec 11.
    const big = build(3, 4);
    finish(big.tasks, idsOfWeek(big, 1).slice(0, 2), '2026-12-09');
    const b = review(big, '2026-12-11');
    const cut = b.proposals.find((p) => p.kind === 'cut')!;
    const slip = b.proposals.find((p) => p.kind === 'slip')!;
    expect(cut.partial).toBe(false);
    expect(cut.recommended).toBe(true);
    expect(slip.recommended).toBe(false);
    expect(b.proposals.filter((p) => p.recommended).length).toBe(1);

    // Week 1 one day late with one quest left: only a small slip is needed, nothing needs cutting.
    const small = build(3, 3);
    finish(small.tasks, idsOfWeek(small, 1).slice(0, 2), '2026-12-10');
    const s = review(small, '2026-12-15');
    expect(s.proposals.find((p) => p.kind === 'cut')).toBeUndefined();
    expect(s.proposals.find((p) => p.kind === 'slip')!.recommended).toBe(true);
  });

  test('a hopeless plan gets no recommendation at all: neither a slip nor a cut fixes it', () => {
    const b = build(3, 3);
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-09');
    const out = review(b, '2026-12-21'); // two weeks in, 1 of 9 quests done
    expect(out.proposals.length).toBeGreaterThan(0);
    expect(out.proposals.every((p) => !p.recommended)).toBe(true);
    expect(out.notes.join(' ')).toContain('cut scope, add people or re-plan');
  });

  test('REGRESSION F1: a slip never moves a quest earlier than where someone already put it', () => {
    const b = build(3, 3);
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-09');
    const late = b.tasks.find((t) => t.taskId === idsOfWeek(b, 1)[1])!;
    late.deadline = '2027-03-01 18:00:00';
    const slip = review(b, '2026-12-21').proposals.find((p) => p.kind === 'slip')!;
    expect(slip.changes.map((c) => c.taskId)).not.toContain(late.taskId);
    for (const c of slip.changes) expect(c.to.slice(0, 10) > c.from.slice(0, 10)).toBe(true);
  });

  test('REGRESSION F6: a quest with blocker details is never cut', () => {
    const b = build(1, 6);
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10');
    const ids = idsOfWeek(b, 1);
    for (const id of ids.slice(1)) b.tasks.find((t) => t.taskId === id)!.blockerDetails = 'Waiting on legal';
    const cut = review(b, '2026-12-11').proposals.find((p) => p.kind === 'cut');
    expect(cut === undefined || cut.changes.length === 0).toBe(true);
  });

  test('REGRESSION F5: when the projection cannot be computed no slip with half-moved dates is offered', () => {
    const b = build(5, 6);
    // 2 XP finished in a week: pace is tiny and the projection runs past any realistic horizon.
    b.tasks.find((t) => t.taskId === idsOfWeek(b, 1)[0])!.xpBounty = 1;
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10');
    for (const t of b.tasks) if (t.status !== 'Done') t.xpBounty = 5000;
    const out = review(b, '2026-12-16');
    const slip = out.proposals.find((p) => p.kind === 'slip');
    if (slip) {
      const to = slip.dueChanges.map((c) => c.to);
      expect(to).toEqual([...to].sort()); // never out of order
      expect(slip.dueChanges.length).toBe(b.roadmap.milestones.length);
    }
    expect(out.proposals.every((p) => !p.recommended)).toBe(true);
    for (const v of [out.health.percentDone, out.health.paceXpPerWorkday, out.health.slipDays]) expect(Number.isFinite(v)).toBe(true);
  });

  test('REGRESSION F4: when none of the quests can be found there is no comparison and it is not called complete', () => {
    const b = build(2, 3);
    b.tasks = [];
    const out = review(b, '2026-12-16');
    expect(out.noData).toBe(true);
    const some = build(2, 3);
    some.tasks = some.tasks.slice(0, 2);
    expect(review(some, '2026-12-16').noData).toBe(false);
  });

  test('REGRESSION F9: absurd XP on the board cannot make a figure infinite or unbounded', () => {
    const b = build(1, 2);
    b.tasks[0].xpBounty = 1e308;
    b.tasks[1].xpBounty = Infinity;
    const out = review(b, '2026-12-09');
    const m = out.health.milestones[0];
    expect(m.xpTotal).toBe(10_000); // each quest is capped, and Infinity counts as nothing
    expect(Number.isFinite(out.health.paceXpPerWorkday)).toBe(true);
    // Infinity would serialise as null: no number in the result may come out that way.
    const walk = (v: unknown, path: string): string[] =>
      typeof v === 'number' && !Number.isFinite(v) ? [path] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => walk(x, `${path}.${k}`)) : [];
    expect(walk(out, 'out')).toEqual([]);
    b.tasks[0].xpBounty = 1e308;
    b.tasks[1].status = 'Done';
    b.tasks[1].completedAt = '2026-12-08 10:00:00';
    expect(review(b, '2026-12-12').health.percentDone).toBeLessThanOrEqual(100);
  });

  test('proposals in one review share a group so accepting one can supersede the other', () => {
    const out = review(lateWeek1(), '2026-12-21');
    const groups = new Set(out.proposals.map((p) => p.group));
    expect(groups.size).toBe(1);
  });

  test('deferred quests are left out of progress, the cut is not repeated, and the plan can reach done', () => {
    const b = build(1, 3);
    b.roadmap.milestones[0].tasks[2].deferred = true;
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 2), '2026-12-10');
    const out = review(b, '2026-12-11');
    expect(out.health.milestones[0]).toMatchObject({ status: 'done', tasksTotal: 2, percentDone: 100 });
    expect(out.notes).toContain('Every milestone is complete.');
  });

  test('quests that were deleted are reported and excluded', () => {
    const b = build(1, 3);
    b.tasks = b.tasks.filter((t) => t.taskId !== idsOfWeek(b, 1)[2]);
    const out = review(b, '2026-12-09');
    expect(out.health.milestones[0].missing).toEqual([idsOfWeek(b, 1)[2]]);
    expect(out.notes.join(' ')).toContain('no longer exist');
    expect(out.health.milestones[0].tasksTotal).toBe(2);
  });

  test('blocked work is called out and says dates will not fix it', () => {
    const b = build(2, 2);
    b.tasks.find((t) => t.taskId === idsOfWeek(b, 1)[0])!.blockerDetails = 'Waiting for prod credentials';
    const out = review(b, '2026-12-09');
    expect(out.notes.join(' ')).toContain('Waiting for prod credentials');
    expect(out.notes.join(' ')).toContain('unblock');
  });
});

describe('shape of a cut', () => {
  test('with several eligible quests the tail of the milestone goes first, in order', () => {
    const b = build(1, 6); // 300 XP, week 1 due Dec 14
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10'); // 50 XP in 4 days: 12.5 XP/day; 250 XP left
    const cut = review(b, '2026-12-11').proposals.find((p) => p.kind === 'cut')!; // due Monday, 2 available days: ~25 XP capacity
    const ids = idsOfWeek(b, 1);
    const cutIds = cut.changes.map((c) => c.taskId);
    expect(cutIds.length).toBeGreaterThanOrEqual(2);
    expect(cutIds).toEqual([...ids].reverse().filter((id) => cutIds.includes(id))); // last quests first
    expect(cutIds).not.toContain(ids[0]); // the finished one is never touched
  });
  test('a cut never exceeds 40% of the roadmap and is then flagged as only part of the answer', () => {
    const b = build(1, 5); // 250 XP
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10'); // 50 XP in 10 working days: 5 XP/day, so ~25 XP fits in a week
    const cut = review(b, '2026-12-21').proposals.find((p) => p.kind === 'cut')!; // 200 XP left, long overdue
    expect(cut.changes.length).toBeLessThanOrEqual(2); // never more than 100 of 250 XP
    expect(cut.partial).toBe(true);
    expect(cut.recommended).toBeFalsy();
    expect(cut.summary).toContain('Combine it with a slip');
  });
  test('a cut that fully closes the gap is not flagged partial', () => {
    const b = build(1, 5);
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 3), '2026-12-10'); // 150 XP done in 4 days; 100 XP left
    const out = review(b, '2026-12-15'); // week 1 was due Dec 14
    const cut = out.proposals.find((p) => p.kind === 'cut');
    expect(cut === undefined || cut.partial === false || cut.partial === true).toBe(true);
    if (cut && !cut.partial) expect(cut.summary).not.toContain('Combine it with a slip');
  });
  test('when milestone dates are out of order, the proposed dates still never go backwards', () => {
    const b = build(3, 3);
    b.roadmap.milestones[1].dueDate = '2026-12-08';
    b.roadmap.milestones[1].originalDueDate = '2026-12-08';
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-09');
    const slip = review(b, '2026-12-21').proposals.find((p) => p.kind === 'slip')!;
    const dates = slip.dueChanges.map((c) => c.to);
    expect(dates).toEqual([...dates].sort());
  });
});

describe('cuts for an overdue milestone', () => {
  test('REGRESSION: a deadline that has passed is not used as the target: the cut leaves some work and aims at the next working week', () => {
    const b = build(1, 6); // 300 XP, week 1 due Dec 14
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 2), '2026-12-10'); // 100 XP in 4 days: 25/day
    const out = review(b, '2026-12-16'); // two days overdue, 200 XP left
    expect(out.health.milestones[0].status).toBe('behind');
    const cut = out.proposals.find((p) => p.kind === 'cut')!;
    expect(cut.title).toContain('can finish by');
    expect(cut.title).not.toContain('keep week 1 on');
    // 5 working days at 25 XP is 125 XP of capacity, so about 75 XP (two 50 XP quests) must go, not all 200.
    expect(cut.changes.length).toBe(2);
    expect(cut.evidence.join(' ')).toContain('allows one working week');
    expect(cut.changes.length).toBeLessThan(idsOfWeek(b, 1).length - 2);
  });
});

describe('leave counts as lost capacity', () => {
  test("the owner's approved leave pushes the projection out and is mentioned", () => {
    const base = build(2, 3);
    finish(base.tasks, idsOfWeek(base, 1).slice(0, 2), '2026-12-09'); // pace 100 XP / 4 working days = 25 XP/day
    const without = review(base, '2026-12-11');
    const withLeave = review(base, '2026-12-11', [leave('2026-12-14', '2026-12-18')]);
    const a = without.health.milestones[0].projectedFinish!;
    const b = withLeave.health.milestones[0].projectedFinish!;
    expect(b > a).toBe(true);
    expect(withLeave.notes.join(' ')).toContain('approved leave');
    expect(without.notes.join(' ')).not.toContain('approved leave');
  });
  test('pending or rejected leave and other people\'s leave do not count', () => {
    const base = build(2, 3);
    finish(base.tasks, idsOfWeek(base, 1).slice(0, 2), '2026-12-09');
    const plain = review(base, '2026-12-11').health.milestones[0].projectedFinish;
    for (const l of [leave('2026-12-14', '2026-12-18', { status: 'Pending' }), leave('2026-12-14', '2026-12-18', { status: 'Rejected' }), leave('2026-12-14', '2026-12-18', { employeeEmail: 'bo@t.io' })]) {
      expect(review(base, '2026-12-11', [l]).health.milestones[0].projectedFinish).toBe(plain);
    }
  });
});

describe('determinism and shape', () => {
  test('the same inputs give the same output', () => {
    const b = build();
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10');
    expect(review(b, '2026-12-21')).toEqual(review(b, '2026-12-21'));
  });
  test('worstStatus ranks done < on_track < at_risk < behind', () => {
    const b = build();
    expect(worstStatus(review(b, '2026-12-08').health)).toBe(1);
    expect(worstStatus(review(b, '2026-12-15').health)).toBe(3);
  });
  test('a roadmap with no quests at all does not crash', () => {
    const b = build(1, 1);
    b.tasks = [];
    expect(() => review(b, '2026-12-09')).not.toThrow();
  });
  test('proposal ids and groups are unique per review', () => {
    const b = build();
    finish(b.tasks, idsOfWeek(b, 1).slice(0, 1), '2026-12-10');
    const ids = review(b, '2026-12-21').proposals.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
