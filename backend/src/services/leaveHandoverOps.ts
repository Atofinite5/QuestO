import { LeaveRecord, TaskRecord } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { addDays, approvedLeaveDays, buildHandoverItems, dayNumber, weekdayOf } from './handoverPlanner.js';
import { findMeetingConflicts } from './leaveCalendar.js';
import { HandoverItem, HandoverPlan, planKey } from './leaveRebalanceStore.js';
import { getConfig as getStandupConfig } from './standupAgentStore.js';
import { getWorkspaceTeamDirectory } from './workspaceService.js';

/** Plan operations: build a plan from live data, apply approved reassignments, and put tasks back. */

export type Assignments = Record<string, string | null>;

const emptySteps = (): HandoverPlan['steps'] => ({
  streak: { status: 'pending' },
  calendar: { status: 'pending' },
  handover: { status: 'pending' },
  notifyTeam: { status: 'pending' },
  notifyCovers: { status: 'pending' },
});

const handoverTag = (leaveId: string) => `handover:${leaveId}`;

export async function computePlan(orgId: string, leave: LeaveRecord): Promise<HandoverPlan> {
  const [tasks, members, leaves, meetings] = await Promise.all([
    DataService.getTasks(orgId),
    getWorkspaceTeamDirectory(orgId),
    DataService.getLeaves(orgId),
    DataService.getMeetings(orgId).catch(() => []),
  ]);
  const employee = members.find((m) => m.email.toLowerCase() === leave.employeeEmail.toLowerCase());
  const out = buildHandoverItems({
    leave,
    employeeRole: employee?.role || 'DEVELOPER',
    tasks,
    members: members.map((m) => ({ email: m.email, name: m.name, role: m.role, status: m.status, deliveryReliability: m.deliveryReliability })),
    leaves,
    workdays: getStandupConfig(orgId).workdays,
  });
  const actionable = out.items.some((i) => i.decision !== 'keep');
  return {
    key: planKey(orgId, leave.leaveId),
    leaveId: leave.leaveId,
    orgId,
    employeeEmail: leave.employeeEmail.toLowerCase(),
    employeeName: leave.employeeName,
    windowStart: out.windowStart,
    windowEnd: out.windowEnd,
    workdaysOff: out.workdaysOff,
    generatedAt: new Date().toISOString(),
    status: actionable ? 'proposed' : 'none',
    items: out.items,
    conflicts: out.windowStart ? findMeetingConflicts(meetings, leave.employeeEmail, out.windowStart, out.windowEnd) : [],
    steps: emptySteps(),
  };
}

function sameOwner(task: TaskRecord, item: HandoverItem): boolean {
  if (item.originalAssigneeEmail) return (task.assigneeEmail || '').toLowerCase() === item.originalAssigneeEmail.toLowerCase();
  return (task.assignee || '').trim().toLowerCase() === item.originalAssignee.trim().toLowerCase();
}

export interface ApplyOutcome {
  reassigned: number;
  extended: number;
  kept: number;
  /** Quests that can no longer be handed over (finished, gone or re-owned). */
  skipped: number;
  /** Choices that were refused but can be corrected and applied again. */
  rejected: number;
}

/**
 * Applies the plan's reassignments and extensions. Each task is re-read first, so a quest that was finished or
 * handed to someone else since the plan was made is skipped instead of overwritten.
 * `assignments`: taskId -> teammate email to reassign, null or "keep" to leave it, "extend" to move the deadline.
 * Tasks missing from `assignments` follow the planner's proposal.
 */
export async function applyPlan(plan: HandoverPlan, assignments: Assignments | undefined): Promise<ApplyOutcome> {
  const outcome: ApplyOutcome = { reassigned: 0, extended: 0, kept: 0, skipped: 0, rejected: 0 };
  const [tasks, members, leaves] = await Promise.all([DataService.getTasks(plan.orgId), getWorkspaceTeamDirectory(plan.orgId), DataService.getLeaves(plan.orgId)]);
  const workdays = getStandupConfig(plan.orgId).workdays;
  const windowWorkdays: string[] = [];
  if (plan.windowStart && plan.windowEnd) {
    for (let d = dayNumber(plan.windowStart); d <= dayNumber(plan.windowEnd); d += 1) {
      const iso = addDays('1970-01-01', d);
      if (workdays.includes(weekdayOf(iso))) windowWorkdays.push(iso);
    }
  }
  const calendarDays = plan.windowStart && plan.windowEnd ? dayNumber(plan.windowEnd) - dayNumber(plan.windowStart) + 1 : 0;
  const now = new Date().toISOString();

  for (const item of plan.items) {
    if (item.decision === 'keep' || item.resolution) continue;
    const chosen = assignments && item.taskId in assignments ? assignments[item.taskId] : undefined;
    const fallback = item.decision === 'extend' ? 'extend' : item.proposed?.email || null;
    const target = chosen === undefined ? fallback : chosen;

    // Terminal: the quest itself changed, so there is nothing left to hand over.
    const skip = (note: string) => {
      item.resolution = 'skipped';
      item.resolvedNote = note;
      outcome.skipped += 1;
    };
    // Recoverable: the approver's choice was refused. The quest stays open so a corrected choice can be applied later.
    const reject = (note: string) => {
      item.resolvedNote = note;
      outcome.rejected += 1;
    };
    if (target === null || target === 'keep') {
      item.resolution = 'kept';
      item.resolvedNote = 'Kept with the owner by the approver.';
      outcome.kept += 1;
      continue;
    }
    const task = tasks.find((t) => t.taskId === item.taskId);
    if (!task) {
      skip('The quest no longer exists.');
      continue;
    }
    if (task.status === 'Done') {
      skip('Already done.');
      continue;
    }
    if (!sameOwner(task, item)) {
      skip('The owner changed after the plan was made.');
      continue;
    }
    const tags = [...(task.tags || []).filter((t) => !t.startsWith('handover:')), handoverTag(plan.leaveId)];

    if (target === 'extend') {
      const due = (task.deadline || '').slice(0, 10);
      if (!due || !calendarDays) {
        reject('Has no deadline to extend. Choose another option.');
        continue;
      }
      const newDeadline = addDays(due, calendarDays);
      await DataService.upsertTask({ ...task, deadline: newDeadline, tags });
      item.newDeadline = newDeadline;
      item.resolution = 'extended';
      item.appliedAt = now;
      outcome.extended += 1;
      continue;
    }

    const cover = members.find((m) => m.email.toLowerCase() === target.toLowerCase());
    if (!cover || cover.status !== 'Active' || cover.email.toLowerCase() === plan.employeeEmail) {
      reject(`${target} is not an active teammate in this workspace. Choose someone else.`);
      continue;
    }
    const away = approvedLeaveDays(leaves, cover.email, plan.leaveId);
    if (windowWorkdays.length > 0 && windowWorkdays.every((d) => away.has(d))) {
      reject(`${cover.name} is also on leave for the whole period. Choose someone else.`);
      continue;
    }
    await DataService.upsertTask({ ...task, assignee: cover.name, assigneeEmail: cover.email, tags });
    item.resolution = 'reassigned';
    item.resolvedNote = undefined;
    item.appliedTo = { email: cover.email, name: cover.name };
    item.overriddenByApprover = Boolean(chosen && chosen.toLowerCase() !== (item.proposed?.email || '').toLowerCase());
    item.appliedAt = now;
    outcome.reassigned += 1;
  }
  return outcome;
}

export interface RevertOutcome {
  restored: number;
  skipped: number;
}

/** Puts handed-over quests back with their original owner, but only where nothing changed in the meantime. */
export async function revertPlan(plan: HandoverPlan): Promise<RevertOutcome> {
  const outcome: RevertOutcome = { restored: 0, skipped: 0 };
  const tasks = await DataService.getTasks(plan.orgId);
  for (const item of plan.items) {
    if (item.resolution !== 'reassigned' && item.resolution !== 'extended') continue;
    const task = tasks.find((t) => t.taskId === item.taskId);
    const note = (text: string) => {
      item.resolvedNote = text;
      outcome.skipped += 1;
    };
    if (!task) {
      note('The quest no longer exists.');
      continue;
    }
    if (task.status === 'Done') {
      note('Already done, so it stays where it is.');
      continue;
    }
    const tags = (task.tags || []).filter((t) => t !== handoverTag(plan.leaveId));
    if (item.resolution === 'reassigned') {
      if ((task.assigneeEmail || '').toLowerCase() !== (item.appliedTo?.email || '').toLowerCase()) {
        note('Reassigned again since the handover, so it was not moved back.');
        continue;
      }
      await DataService.upsertTask({ ...task, assignee: item.originalAssignee, assigneeEmail: item.originalAssigneeEmail, tags });
    } else {
      if ((task.deadline || '').slice(0, 10) !== (item.newDeadline || '')) {
        note('The deadline was changed again since the extension, so it was left alone.');
        continue;
      }
      await DataService.upsertTask({ ...task, deadline: item.deadline, tags });
    }
    item.resolution = 'reverted';
    item.resolvedNote = 'Returned to the original owner.';
    outcome.restored += 1;
  }
  return outcome;
}
