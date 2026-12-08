import { LeaveRecord, TaskRecord } from '../store/memoryStore.js';
import { addDays, approvedLeaveDays, asIsoDate, countWorkdays, dayNumber, weekdayOf } from './handoverPlanner.js';
import { MilestoneHealth, Proposal, ProposalChange, Roadmap, RoadmapHealth, RoadmapMilestoneDef } from './roadmapStore.js';

/**
 * Weekly roadmap comparison. Pure and deterministic: given the roadmap, the real quests, approved leave and today's
 * date it measures progress against the plan, projects when each milestone will really finish, and proposes either a
 * slip (move the dates) or a scope cut (defer unstarted quests). It never changes anything itself.
 *
 * Progress is the XP of quests that are Done. The projection is deliberately simple and explainable: work is done
 * in milestone order at the pace the team actually achieved over the last two weeks (or the planned pace before there
 * is enough history), skipping the working days the quest owner is on approved leave.
 */

export interface EngineInput {
  roadmap: Roadmap;
  tasks: TaskRecord[];
  leaves: LeaveRecord[];
  workdays: number[];
  /** Today's date in the workspace time zone. */
  today: string;
}

export interface EngineOutput {
  health: RoadmapHealth;
  proposals: Proposal[];
  notes: string[];
  /** None of the roadmap's quests could be found at all. The comparison means nothing then, so callers must not act on it. */
  noData: boolean;
}

const PACE_WINDOW_DAYS = 14;
const MIN_PACE_WORKDAYS = 3;
/** Working days of delay up to which a milestone is "at risk" rather than "behind". */
const AT_RISK_MAX_SLIP_WD = 2;
/** A slip of this many working days or more makes cutting scope the recommended option. */
const CUT_RECOMMENDED_SLIP_WD = 5;
/** Never propose cutting more than this share of the roadmap's XP in one go. */
const MAX_CUT_SHARE = 0.4;
/** For an overdue milestone, cuts aim to finish what is left within this many working days. */
const OVERDUE_HORIZON_WD = 5;

const URGENT = 'P0 - Blocker';

/** Quest weight in XP, bounded so a typo on the board (1e308) cannot turn every figure into Infinity. */
function xpOf(task: TaskRecord | undefined, fallback: number): number {
  const v = Number(task?.xpBounty) || Number(fallback) || 0;
  return Number.isFinite(v) ? Math.min(10_000, Math.max(0, v)) : 0;
}

/** The date of the n-th working day on or after `from` that the owner is not on leave. */
export function nthAvailableWorkday(from: string, n: number, workdays: number[], away: Set<string>): string | null {
  if (n <= 0) return from;
  let count = 0;
  for (let i = 0; i < 900; i += 1) {
    const d = addDays(from, i);
    if (!workdays.includes(weekdayOf(d)) || away.has(d)) continue;
    count += 1;
    if (count === n) return d;
  }
  return null;
}

/** `date` moved forward by n working days. */
export function addWorkdays(date: string, n: number, workdays: number[]): string {
  let d = date;
  let left = n;
  for (let i = 0; i < 900 && left > 0; i += 1) {
    d = addDays(d, 1);
    if (workdays.includes(weekdayOf(d))) left -= 1;
  }
  return d;
}

function availableWorkdays(from: string, to: string, workdays: number[], away: Set<string>): number {
  if (dayNumber(to) < dayNumber(from)) return 0;
  let n = 0;
  for (let d = dayNumber(from); d <= dayNumber(to); d += 1) {
    const iso = addDays('1970-01-01', d);
    if (workdays.includes(weekdayOf(iso)) && !away.has(iso)) n += 1;
  }
  return n;
}

const withTime = (newDate: string, previous: string) => `${newDate}${(previous || '').length > 10 ? previous.slice(10) : ' 18:00:00'}`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface Resolved {
  def: RoadmapMilestoneDef['tasks'][number];
  task?: TaskRecord;
  index: number;
}

export function reviewRoadmap(input: EngineInput): EngineOutput {
  const { roadmap, tasks, leaves, workdays, today } = input;
  const byId = new Map(tasks.map((t) => [t.taskId.toUpperCase(), t]));
  const notes: string[] = [];

  /* ── Resolve every milestone's quests against the real board ── */
  const resolved = roadmap.milestones.map((m) => {
    const rows: Resolved[] = m.tasks.map((def, index) => ({ def, task: byId.get(def.taskId.toUpperCase()), index }));
    const active = rows.filter((r) => !r.def.deferred);
    const missing = active.filter((r) => !r.task);
    const present = active.filter((r) => r.task);
    return {
      m,
      active,
      missing,
      done: present.filter((r) => r.task!.status === 'Done'),
      open: present.filter((r) => r.task!.status !== 'Done'),
      deferred: rows.filter((r) => r.def.deferred),
    };
  });

  // If not one quest can be found (a failed lookup, or everything was deleted) there is nothing to compare: say so
  // instead of calling every milestone "done".
  const noData = resolved.length > 0 && resolved.some((r) => r.active.length > 0) && resolved.every((r) => r.active.length === r.missing.length);

  /* ── Who holds the open work decides whose leave costs capacity ── */
  const openXpByOwner = new Map<string, number>();
  for (const r of resolved) {
    for (const o of r.open) {
      const email = String(o.task!.assigneeEmail || '').toLowerCase();
      if (email) openXpByOwner.set(email, (openXpByOwner.get(email) || 0) + xpOf(o.task, o.def.xp));
    }
  }
  const holder = [...openXpByOwner.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || roadmap.assigneeEmail.toLowerCase();
  const away = approvedLeaveDays(leaves, holder);

  /* ── Pace: what was really achieved, else the plan ── */
  const lastPlanned = roadmap.milestones.reduce((mx, m) => (m.originalDueDate > mx ? m.originalDueDate : mx), roadmap.startDate);
  const xpAll = resolved.reduce((s, r) => s + [...r.done, ...r.open].reduce((a, x) => a + xpOf(x.task, x.def.xp), 0), 0);
  const xpLeft = resolved.reduce((s, r) => s + r.open.reduce((a, x) => a + xpOf(x.task, x.def.xp), 0), 0);
  /** The plan's own average speed, from the start. Used when work is assumed to restart after a stall. */
  const originalPace = xpAll / Math.max(1, countWorkdays(roadmap.startDate, lastPlanned, workdays));
  /** Before there is history, assume the plan is achievable: the speed it needs from today to its last planned date. */
  const requiredWd = availableWorkdays(today, lastPlanned, workdays, away);
  const requiredPace = requiredWd > 0 ? xpLeft / requiredWd : originalPace;
  const windowStart = dayNumber(addDays(today, -PACE_WINDOW_DAYS)) > dayNumber(roadmap.startDate) ? addDays(today, -PACE_WINDOW_DAYS) : roadmap.startDate;
  const yesterday = addDays(today, -1);
  const windowWorkdays = dayNumber(windowStart) <= dayNumber(yesterday) ? countWorkdays(windowStart, yesterday, workdays) : 0;
  let xpInWindow = 0;
  for (const r of resolved) {
    for (const d of r.done) {
      const doneOn = asIsoDate(d.task!.completedAt);
      if (doneOn && doneOn >= windowStart && doneOn <= today) xpInWindow += xpOf(d.task, d.def.xp);
    }
  }
  const observed = windowWorkdays >= MIN_PACE_WORKDAYS;
  const pace = observed ? xpInWindow / windowWorkdays : requiredPace;
  const stalled = observed && pace <= 0 && resolved.some((r) => r.open.length > 0);

  /* ── Per milestone: progress, projection, status ── */
  const projectionPace = pace > 0 ? pace : originalPace; // for the "if work restarted" proposals
  const project = (cumRemaining: number, p: number): string | null => (p > 0 ? nthAvailableWorkday(today, Math.max(1, Math.ceil(cumRemaining / p)), workdays, away) : null);

  const milestones: MilestoneHealth[] = [];
  const cumulative: number[] = [];
  let cum = 0;
  let prevOriginal = roadmap.startDate;
  for (const r of resolved) {
    const xpTotal = [...r.done, ...r.open].reduce((s, x) => s + xpOf(x.task, x.def.xp), 0);
    const xpDone = r.done.reduce((s, x) => s + xpOf(x.task, x.def.xp), 0);
    const remaining = xpTotal - xpDone;
    cum += remaining;
    cumulative.push(cum);
    const finished = r.open.length === 0;
    const due = r.m.dueDate;
    const projected = finished ? null : project(cum, pace);
    let slipWd = 0;
    let status: MilestoneHealth['status'];
    const evidence: string[] = [];
    const blockers = r.open.filter((o) => o.task!.priority === URGENT || o.task!.blockerDetails).map((o) => `${o.task!.taskId}${o.task!.blockerDetails ? `: ${o.task!.blockerDetails.slice(0, 80)}` : ' is flagged as a blocker'}`);

    if (finished) {
      status = 'done';
    } else if (dayNumber(today) > dayNumber(due)) {
      status = 'behind';
      evidence.push(`The deadline (${day(due)}) has passed with ${plural(r.open.length, 'quest')} still open.`);
    } else if (!observed) {
      // Under three working days of history a projection is only the plan's own assumption, so do not second-guess it yet.
      status = 'on_track';
    } else if (projected === null) {
      status = stalled && dayNumber(due) - dayNumber(today) <= 7 ? 'behind' : 'at_risk';
      evidence.push(stalled ? `No quest was finished in the last ${plural(windowWorkdays, 'working day')}, so no finish date can be projected.` : 'No finish date can be projected.');
    } else if (dayNumber(projected) > dayNumber(due)) {
      slipWd = countWorkdays(addDays(due, 1), projected, workdays);
      status = slipWd > AT_RISK_MAX_SLIP_WD ? 'behind' : 'at_risk';
      evidence.push(`At the current pace the remaining ${remaining} XP${cum > remaining ? ` (${cum} XP including earlier weeks)` : ''} finishes ${day(projected)}, ${plural(slipWd, 'working day')} after the deadline (${day(due)}).`);
    } else {
      status = 'on_track';
    }
    if (!finished && r.open.some((o) => asIsoDate(o.task!.deadline) && (asIsoDate(o.task!.deadline) as string) < today)) {
      const late = r.open.filter((o) => asIsoDate(o.task!.deadline) && (asIsoDate(o.task!.deadline) as string) < today).length;
      evidence.push(`${plural(late, 'open quest')} past ${late === 1 ? 'its' : 'their'} own deadline.`);
    }
    const inReview = r.open.filter((o) => o.task!.status === 'In Review').length;
    if (inReview) evidence.push(`${plural(inReview, 'quest')} waiting in review.`);
    if (r.deferred.length) evidence.push(`${plural(r.deferred.length, 'quest')} cut from scope earlier.`);

    const prevDue = prevOriginal;
    const span = Math.max(1, dayNumber(r.m.originalDueDate) - dayNumber(prevDue));
    const expectedPercent = Math.round(Math.max(0, Math.min(1, (dayNumber(today) - dayNumber(prevDue)) / span)) * 100);
    prevOriginal = r.m.originalDueDate;

    milestones.push({
      week: r.m.week,
      title: r.m.title,
      dueDate: due,
      originalDueDate: r.m.originalDueDate,
      status,
      tasksTotal: r.done.length + r.open.length,
      tasksDone: r.done.length,
      tasksOpen: r.open.length,
      xpTotal,
      xpDone,
      percentDone: xpTotal > 0 ? Math.round((xpDone / xpTotal) * 100) : 100,
      expectedPercent,
      projectedFinish: projected,
      slipDays: projected && dayNumber(projected) > dayNumber(due) ? dayNumber(projected) - dayNumber(due) : 0,
      blockers,
      missing: r.missing.map((x) => x.def.taskId),
      evidence,
    });
  }

  const xpDoneAll = milestones.reduce((s, m) => s + m.xpDone, 0);
  const xpTotalAll = milestones.reduce((s, m) => s + m.xpTotal, 0);
  const lastOpen = [...milestones].reverse().find((m) => m.status !== 'done');
  const plannedEnd = roadmap.milestones.reduce((mx, m) => (m.dueDate > mx ? m.dueDate : mx), roadmap.startDate);
  const projectedEnd = lastOpen ? lastOpen.projectedFinish : null;
  const health: RoadmapHealth = {
    asOf: today,
    paceXpPerWorkday: Math.round(pace * 10) / 10,
    paceSource: observed ? 'observed' : 'planned',
    percentDone: xpTotalAll > 0 ? Math.round((xpDoneAll / xpTotalAll) * 100) : 100,
    plannedEnd,
    projectedEnd,
    slipDays: projectedEnd && dayNumber(projectedEnd) > dayNumber(plannedEnd) ? dayNumber(projectedEnd) - dayNumber(plannedEnd) : 0,
    capacityHolder: holder,
    milestones,
  };

  /* ── Findings that need no decision ── */
  if (milestones.every((m) => m.status === 'done')) notes.push('Every milestone is complete.');
  const allBlockers = milestones.flatMap((m) => m.blockers);
  if (allBlockers.length) notes.push(`Blocked work: ${allBlockers.slice(0, 4).join('; ')}. Moving dates will not fix a blocker, so unblock it first.`);
  const gone = milestones.flatMap((m) => m.missing);
  if (gone.length) notes.push(`${plural(gone.length, 'quest')} from this roadmap no longer exist (${gone.slice(0, 4).join(', ')}) and are left out of the numbers.`);
  if (stalled) notes.push(`Progress has stalled: no quest was finished in the last ${plural(windowWorkdays, 'working day')}.`);
  const lostDays = [...away].filter((d) => dayNumber(d) >= dayNumber(today) && dayNumber(d) <= dayNumber(projectedEnd || plannedEnd) && workdays.includes(weekdayOf(d))).length;
  if (lostDays > 0) notes.push(`${holder} holds most of the open work and has ${plural(lostDays, 'working day')} of approved leave before the end; the projection already skips them.`);
  const expectedAll = milestones.length ? Math.round(milestones.reduce((s, m) => s + (m.expectedPercent / 100) * m.xpTotal, 0) / Math.max(1, xpTotalAll) * 100) : 0;
  if (health.percentDone >= expectedAll + 15 && milestones.some((m) => m.status !== 'done')) notes.push(`Ahead of plan: ${health.percentDone}% done against ${expectedAll}% expected by now.`);

  for (const m of milestones) {
    if (m.status === 'at_risk' && m.projectedFinish) {
      notes.push(`Week ${m.week} is at risk: projected ${day(m.projectedFinish)}, ${plural(m.slipDays, 'day')} after its deadline. No change is proposed unless it slips further.`);
    }
  }

  /* ── Proposals for the first milestone that is in trouble ── */
  const proposals: Proposal[] = [];
  // Proposals are for real trouble. A milestone that is only a day or two late is shown as "at risk" with a note,
  // because a "move your deadline" message over a one-day wobble teaches people to ignore the weekly review.
  const firstIdx = milestones.findIndex((m) => m.status === 'behind');
  if (firstIdx >= 0) {
    const first = milestones[firstIdx];
    const group = `w${first.week}`;
    const restart = pace <= 0 || stalled;
    const usedPace = restart ? projectionPace : pace;
    const baseEvidence = [...first.evidence];
    if (restart) baseEvidence.push(`Assuming work restarts at the planned pace of ${Math.round(originalPace * 10) / 10} XP per working day.`);

    // Slip: move this milestone and every later open one just far enough, keeping the order.
    const dueChanges: Proposal['dueChanges'] = [];
    const taskChanges: ProposalChange[] = [];
    let shiftWd = 0;
    let unprojectable = false;
    for (let j = firstIdx; j < milestones.length; j += 1) {
      const mj = milestones[j];
      if (mj.status === 'done') continue;
      const rawProjection = project(cumulative[j], usedPace);
      if (!rawProjection) unprojectable = true;
      const projected = rawProjection || mj.dueDate;
      let target = dayNumber(projected) > dayNumber(mj.dueDate) ? projected : mj.dueDate;
      if (j === firstIdx) shiftWd = countWorkdays(addDays(mj.dueDate, 1), target, workdays);
      else target = dayNumber(addWorkdays(mj.dueDate, shiftWd, workdays)) > dayNumber(target) ? addWorkdays(mj.dueDate, shiftWd, workdays) : target;
      if (target !== mj.dueDate) dueChanges.push({ week: mj.week, from: mj.dueDate, to: target });
      for (const o of resolved[j].open) {
        const current = o.task!.deadline || '';
        // Only ever later: a quest someone already scheduled past the new date is left where it is.
        const own = asIsoDate(current);
        if (own && dayNumber(own) < dayNumber(target)) taskChanges.push({ taskId: o.task!.taskId, title: o.task!.title, field: 'deadline', from: current, to: withTime(target, current) });
      }
    }
    // How far the plan's end moves, in working days: this is what decides between slipping and cutting.
    const lastChange = dueChanges[dueChanges.length - 1];
    const totalSlipWd = lastChange && dayNumber(lastChange.to) > dayNumber(lastChange.from) ? countWorkdays(addDays(lastChange.from, 1), lastChange.to, workdays) : 0;

    // Cut: defer unstarted quests from this milestone and earlier until what is left fits before the deadline.
    // For a deadline that has already passed, aim to finish within the next working week rather than by a past date.
    const overdue = dayNumber(first.dueDate) < dayNumber(today);
    const horizon = overdue ? addWorkdays(today, OVERDUE_HORIZON_WD - 1, workdays) : first.dueDate;
    const availWd = availableWorkdays(today, horizon, workdays, away);
    const capacityXp = usedPace * availWd;
    const needXp = Math.max(0, Math.ceil(cumulative[firstIdx] - capacityXp));
    const cutCap = Math.floor(xpTotalAll * MAX_CUT_SHARE);
    const candidates: Resolved[] = [];
    for (let j = firstIdx; j >= 0; j -= 1) {
      const rows = resolved[j].open.filter((o) => o.task!.status === 'Backlog' && o.task!.priority !== URGENT && !o.task!.blockerDetails).sort((a, b) => b.index - a.index);
      candidates.push(...rows);
    }
    const picked: Resolved[] = [];
    let cutXp = 0;
    for (const c of candidates) {
      if (cutXp >= needXp || cutXp + xpOf(c.task, c.def.xp) > cutCap) continue;
      picked.push(c);
      cutXp += xpOf(c.task, c.def.xp);
    }
    // A slip longer than the whole original plan is not a schedule problem any more: the plan itself needs rescoping.
    const originalSpanWd = Math.max(1, countWorkdays(roadmap.startDate, lastPlanned, workdays));
    const unrealistic = totalSlipWd > originalSpanWd || unprojectable;
    if (unprojectable) {
      notes.push('At this pace the roadmap would not finish within any realistic horizon, so no new dates can be proposed. Cut scope, add people or re-plan.');
    } else if (unrealistic) {
      const times = Math.round(((originalSpanWd + totalSlipWd) / originalSpanWd) * 10) / 10;
      notes.push(`At this pace the roadmap would take about ${times} times as long as planned (${plural(originalSpanWd, 'working day')} planned, ${plural(originalSpanWd + totalSlipWd, 'working day')} projected). Moving dates alone is not recommended: cut scope, add people or re-plan.`);
    }
    const slipId = `${group}-slip`;
    const cutId = `${group}-cut`;
    const cutPossible = picked.length > 0 && needXp > 0;
    const cutFull = cutPossible && cutXp >= needXp;
    const preferCut = !restart && !unrealistic && cutFull && totalSlipWd >= CUT_RECOMMENDED_SLIP_WD;

    if (dueChanges.length > 0 && !unprojectable) {
      const last = dueChanges[dueChanges.length - 1];
      proposals.push({
        id: slipId,
        group,
        kind: 'slip',
        week: first.week,
        title: `Slip week ${first.week} to ${day(dueChanges[0].to)}${dueChanges.length > 1 ? ` and move later weeks (the plan now ends ${day(last.to)})` : ''}`,
        summary: `Keeps all scope. Moves ${plural(dueChanges.length, 'milestone deadline')} and ${plural(taskChanges.length, 'quest deadline')} later by up to ${plural(totalSlipWd, 'working day')}.${unrealistic ? ' That is longer than the whole original plan, so moving dates is unlikely to be the right fix on its own.' : ''}`,
        evidence: [...baseEvidence, ...(cutFull ? [`Alternative: cutting ${plural(picked.length, 'quest')} (${cutXp} XP) keeps the current date.`] : [])],
        recommended: !restart && !preferCut && !unrealistic,
        dueChanges,
        changes: taskChanges,
        status: 'open',
      });
    }
    if (cutPossible) {
      proposals.push({
        id: cutId,
        group,
        kind: 'cut',
        week: first.week,
        title: overdue ? `Cut ${plural(picked.length, 'quest')} (${cutXp} XP) so week ${first.week} can finish by ${day(horizon)}` : `Cut ${plural(picked.length, 'quest')} (${cutXp} XP) to keep week ${first.week} on ${day(first.dueDate)}`,
        summary: cutFull
          ? `${overdue ? 'Gets the late milestone finished within a working week.' : 'Keeps the dates.'} Defers quests nobody has started, from the end of the milestone backwards. They stay on the board in the Backlog, tagged "deferred", with no deadline.`
          : `Only part of the gap: cutting every eligible unstarted quest still leaves about ${needXp - cutXp} XP too much. Combine it with a slip.`,
        evidence: [...baseEvidence, `Needs about ${needXp} XP less work to fit ${plural(availWd, 'available working day')} at ${Math.round(usedPace * 10) / 10} XP per day${overdue ? ' (the deadline has passed, so this allows one working week)' : ''}.`, `Quests already started are never cut.`],
        recommended: preferCut,
        partial: !cutFull,
        dueChanges: [],
        changes: picked.map((p) => ({ taskId: p.task!.taskId, title: p.task!.title, field: 'defer' as const, from: p.task!.deadline || '', to: '' })),
        status: 'open',
      });
    }
    if (proposals.length === 0) notes.push('This roadmap is behind, but no date change or cut would help on its own. Talk to the owner.');
  }

  return { health, proposals, notes, noData };
}

export const worstStatus = (h: RoadmapHealth): number => {
  const rank: Record<MilestoneHealth['status'], number> = { done: 0, on_track: 1, at_risk: 2, behind: 3 };
  return h.milestones.reduce((m, x) => Math.max(m, rank[x.status]), 0);
};
