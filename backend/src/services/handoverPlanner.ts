import { LeaveRecord, TaskRecord } from '../store/memoryStore.js';
import { Candidate, HandoverItem } from './leaveRebalanceStore.js';

/**
 * Deterministic handover planner. Given one person's leave, it decides per open quest whether it needs cover and,
 * if so, ranks eligible teammates. No AI and no I/O: the same inputs always give the same plan, and every choice
 * carries plain-language reasons the approver can read.
 */

export interface PlannerMember {
  email: string;
  name: string;
  role: string;
  status: string;
  deliveryReliability?: number;
}

export interface PlannerInput {
  leave: Pick<LeaveRecord, 'leaveId' | 'employeeEmail' | 'employeeName' | 'startDate' | 'endDate'>;
  employeeRole: string;
  tasks: TaskRecord[];
  members: PlannerMember[];
  /** Every leave in the workspace; only approved ones affect who is available. */
  leaves: LeaveRecord[];
  workdays: number[];
}

export interface PlannerOutput {
  windowStart: string;
  windowEnd: string;
  workdaysOff: number;
  calendarDays: number;
  items: HandoverItem[];
}

const PRIORITY_WEIGHT: Record<string, number> = { 'P0 - Blocker': 4, 'P1 - High': 3, 'P2 - Medium': 2, 'P3 - Low': 1 };
const PRIORITY_RANK: Record<string, number> = { 'P0 - Blocker': 0, 'P1 - High': 1, 'P2 - Medium': 2, 'P3 - Low': 3 };
const URGENT = new Set(['P0 - Blocker', 'P1 - High']);
const IN_FLIGHT = new Set(['In Progress', 'In Review', 'Ready']);
/** A task due this many days after the leave ends still needs cover: the person needs time to finish it. */
const RETURN_BUFFER_DAYS = 2;
/** From this many working days off, in-flight work is handed over even without deadline pressure. */
const LONG_LEAVE_WORKDAYS = 5;
/** Leaders are only proposed as cover for other leaders, never for a developer's or marketer's quests. */
const LEADER_ROLES = new Set(['CEO', 'CTO', 'CMO', 'CBO', 'HR']);
const GENERIC_TAGS = new Set(['slack', 'blocker', 'backlog', 'trial-quest']);

/** Roles whose members can cover each other. Leaders are in a family only when they own work of that kind. */
const FAMILY: Record<string, string> = {
  DEVELOPER: 'eng',
  ENGINEER: 'eng',
  INTERN: 'eng',
  TEAM_LEAD: 'eng',
  CTO: 'eng',
  MARKETER: 'mkt',
  CMO: 'mkt',
  CEO: 'biz',
  CBO: 'biz',
  HR: 'biz',
  OTHER: 'other',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function asIsoDate(value: unknown): string | null {
  const s = String(value || '').trim().slice(0, 10);
  if (!DATE_RE.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? s : null;
}

export function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

export function addDays(date: string, n: number): string {
  return new Date((dayNumber(date) + n) * 86_400_000).toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function countWorkdays(start: string, end: string, workdays: number[]): number {
  let n = 0;
  for (let d = dayNumber(start); d <= dayNumber(end); d += 1) {
    if (workdays.includes(new Date(d * 86_400_000).getUTCDay())) n += 1;
  }
  return n;
}

/** Calendar days of an approved leave, for one person. */
export function approvedLeaveDays(leaves: LeaveRecord[], email: string, exceptLeaveId?: string): Set<string> {
  const out = new Set<string>();
  const low = email.toLowerCase();
  for (const l of leaves) {
    if (l.status !== 'Approved' || String(l.employeeEmail || '').toLowerCase() !== low || l.leaveId === exceptLeaveId) continue;
    const s = asIsoDate(l.startDate);
    const e = asIsoDate(l.endDate);
    if (!s || !e || dayNumber(e) < dayNumber(s) || dayNumber(e) - dayNumber(s) > 400) continue;
    for (let d = dayNumber(s); d <= dayNumber(e); d += 1) out.add(new Date(d * 86_400_000).toISOString().slice(0, 10));
  }
  return out;
}

function familyOf(role: string): string {
  return FAMILY[String(role || '').toUpperCase()] || 'other';
}

function isOpen(t: TaskRecord): boolean {
  return t.status !== 'Done';
}

function ownedBy(t: TaskRecord, email: string, name: string): boolean {
  const e = (t.assigneeEmail || '').toLowerCase();
  if (e) return e === email.toLowerCase();
  return Boolean(name) && (t.assignee || '').trim().toLowerCase() === name.trim().toLowerCase();
}

function meaningfulTags(t: TaskRecord): string[] {
  return (t.tags || []).map((x) => String(x).toLowerCase()).filter((x) => x && !GENERIC_TAGS.has(x) && !x.startsWith('handover:'));
}

export function buildHandoverItems(input: PlannerInput): PlannerOutput {
  const start = asIsoDate(input.leave.startDate);
  const end = asIsoDate(input.leave.endDate);
  if (!start || !end || dayNumber(end) < dayNumber(start)) {
    return { windowStart: start || '', windowEnd: end || '', workdaysOff: 0, calendarDays: 0, items: [] };
  }
  const calendarDays = dayNumber(end) - dayNumber(start) + 1;
  const workdaysOff = countWorkdays(start, end, input.workdays);
  const employee = String(input.leave.employeeEmail || '').toLowerCase();

  const mine = input.tasks
    .filter((t) => isOpen(t) && ownedBy(t, employee, input.leave.employeeName))
    .sort(
      (a, b) =>
        (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
        (asIsoDate(a.deadline) || '9999-12-31').localeCompare(asIsoDate(b.deadline) || '9999-12-31') ||
        a.taskId.localeCompare(b.taskId)
    );

  // Pool: active teammates of the same kind of work, not the employee, not away for the whole leave.
  const employeeFamily = familyOf(input.employeeRole);
  const windowDays: string[] = [];
  for (let d = dayNumber(start); d <= dayNumber(end); d += 1) windowDays.push(new Date(d * 86_400_000).toISOString().slice(0, 10));
  const windowWorkdays = windowDays.filter((d) => input.workdays.includes(weekdayOf(d)));

  interface PoolEntry {
    m: PlannerMember;
    availableWorkdays: number;
    load: number;
    repos: Map<string, number>;
    tags: Set<string>;
  }
  const pool: PoolEntry[] = [];
  for (const m of input.members) {
    const email = String(m.email || '').toLowerCase();
    if (!email) continue;
    const role = String(m.role || '').toUpperCase();
    if (email === employee || m.status !== 'Active') continue;
    if (role === 'SUPER_ADMIN' || role === 'TRIAL_CANDIDATE') continue;
    if (familyOf(role) !== employeeFamily) continue;
    if (LEADER_ROLES.has(role) && !LEADER_ROLES.has(String(input.employeeRole || '').toUpperCase())) continue;
    const away = approvedLeaveDays(input.leaves, email, input.leave.leaveId);
    const availableWorkdays = windowWorkdays.filter((d) => !away.has(d)).length;
    if (workdaysOff > 0 && availableWorkdays === 0) continue;
    const theirs = input.tasks.filter((t) => ownedBy(t, email, m.name));
    const repos = new Map<string, number>();
    const tags = new Set<string>();
    for (const t of theirs) {
      if (t.repo) repos.set(t.repo.toLowerCase(), (repos.get(t.repo.toLowerCase()) || 0) + 1);
      for (const tag of meaningfulTags(t)) tags.add(tag);
    }
    pool.push({
      m,
      availableWorkdays,
      load: theirs.filter(isOpen).reduce((s, t) => s + (PRIORITY_WEIGHT[t.priority] ?? 2), 0),
      repos,
      tags,
    });
  }

  const items: HandoverItem[] = [];
  for (const t of mine) {
    const base = {
      taskId: t.taskId,
      title: t.title,
      priority: t.priority,
      status: t.status,
      deadline: t.deadline || '',
      ...(t.repo ? { repo: t.repo } : {}),
      originalAssigneeEmail: t.assigneeEmail || '',
      originalAssignee: t.assignee || '',
    };
    const due = asIsoDate(t.deadline);
    let needs = false;
    let why = '';
    if (workdaysOff === 0) {
      why = 'The leave covers no working days, so nothing needs to move.';
    } else if (URGENT.has(t.priority)) {
      needs = true;
      why = `${t.priority.split(' ')[0]} work cannot wait for the leave to end.`;
    } else if (due && dayNumber(due) <= dayNumber(end) + RETURN_BUFFER_DAYS) {
      needs = true;
      why = due < start ? `Already overdue (due ${due}).` : `Due ${due}, during or right after the leave.`;
    } else if (workdaysOff >= LONG_LEAVE_WORKDAYS && IN_FLIGHT.has(t.status)) {
      needs = true;
      why = `In flight (${t.status}) and the leave is ${workdaysOff} working days.`;
    } else {
      why = due ? `Due ${due}, well after the leave; stays with the owner.` : 'No deadline pressure during the leave; stays with the owner.';
    }

    if (!needs) {
      items.push({ ...base, decision: 'keep', reason: why, alternatives: [] });
      continue;
    }

    const urgent = URGENT.has(t.priority);
    const ranked: Array<{ cand: PoolEntry; score: number; reasons: string[] }> = [];
    for (const cand of pool) {
      const role = String(cand.m.role || '').toUpperCase();
      if (role === 'INTERN' && urgent) continue; // interns do not take P0/P1 work
      const reasons: string[] = [];
      let score = 100 - 6 * cand.load;
      const repoHits = t.repo ? cand.repos.get(t.repo.toLowerCase()) || 0 : 0;
      if (repoHits) {
        score += 15;
        reasons.push(`Already works in ${t.repo} (${repoHits} quest${repoHits === 1 ? '' : 's'})`);
      }
      const shared = meaningfulTags(t).filter((tag) => cand.tags.has(tag));
      if (shared.length) {
        score += Math.min(10, 5 * shared.length);
        reasons.push(`Shares tags: ${shared.slice(0, 3).join(', ')}`);
      }
      if (role === String(input.employeeRole || '').toUpperCase()) score += 5;
      if (role === 'TEAM_LEAD' && !urgent) score -= 5;
      const rel = cand.m.deliveryReliability;
      if (typeof rel === 'number') {
        score += Math.max(-5, Math.min(5, (rel - 80) / 4));
        if (rel >= 90) reasons.push(`Delivery reliability ${Math.round(rel)}%`);
      }
      if (workdaysOff > 0 && cand.availableWorkdays < windowWorkdays.length) {
        score -= 30 * (1 - cand.availableWorkdays / windowWorkdays.length);
        reasons.push(`Away part of the leave (available ${cand.availableWorkdays} of ${windowWorkdays.length} working days)`);
      } else if (windowWorkdays.length > 0) {
        reasons.push(`Available all ${windowWorkdays.length} working day${windowWorkdays.length === 1 ? '' : 's'}`);
      }
      ranked.push({ cand, score: Math.round(score * 10) / 10, reasons });
    }
    ranked.sort(
      (a, b) =>
        b.score - a.score ||
        a.cand.load - b.cand.load ||
        a.cand.m.email.toLowerCase().localeCompare(b.cand.m.email.toLowerCase())
    );

    if (ranked.length === 0) {
      const deadlineBound = Boolean(due) && !urgent;
      items.push({
        ...base,
        decision: deadlineBound ? 'extend' : 'keep',
        reason: `${why} No eligible teammate is available${deadlineBound ? `, so the deadline moves by ${calendarDays} day${calendarDays === 1 ? '' : 's'}` : '; ask a lead to cover it'}.`,
        ...(urgent ? { escalate: true } : {}),
        ...(deadlineBound ? { newDeadline: addDays(due as string, calendarDays) } : {}),
        alternatives: [],
      });
      continue;
    }

    const top = ranked[0];
    const lowestLoad = Math.min(...ranked.map((r) => r.cand.load));
    const loadNote =
      top.cand.load === lowestLoad
        ? `Lightest load in the pool (weighted ${top.cand.load})`
        : `Carries weighted load ${top.cand.load}`;
    const toCandidate = (r: (typeof ranked)[number]): Candidate => ({ email: r.cand.m.email, name: r.cand.m.name || r.cand.m.email, score: r.score });
    items.push({
      ...base,
      decision: 'reassign',
      reason: why,
      proposed: { ...toCandidate(top), reasons: [loadNote, ...top.reasons] },
      alternatives: ranked.slice(1, 4).map(toCandidate),
    });
    // Count this task against the new owner so the next one goes to someone else when it is a close call.
    top.cand.load += PRIORITY_WEIGHT[t.priority] ?? 2;
  }

  return { windowStart: start, windowEnd: end, workdaysOff, calendarDays, items };
}
