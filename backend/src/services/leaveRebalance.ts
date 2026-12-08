import { LeaveRecord, store } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { buildLeaveIcs } from './leaveCalendar.js';
import { Assignments, applyPlan, computePlan, revertPlan } from './leaveHandoverOps.js';
import {
  channelAnnouncement,
  coverNotice,
  deliverToPerson,
  DeliveryResult,
  planHeadline,
  postToChannel,
  sendLeaveIcs,
  teamNotice,
  appLink,
} from './leaveNotify.js';
import {
  getLeaveConfig,
  getPlan,
  takeIcsSequence,
  HandoverPlan,
  lrState,
  saveLeaveRebalanceState,
  StepResult,
} from './leaveRebalanceStore.js';
import { RedisService } from './redisService.js';
import { slackTokenFor } from './standupAgentCore.js';
import { forwardToN8n, n8nOrgContext } from './slackService.js';
import { getConfig as getStandupConfig } from './standupAgentStore.js';
import { localParts } from './standupAgentUtils.js';
import { refreshMemberStreak, sweepStreaks } from './streakService.js';
import { addDays } from './handoverPlanner.js';
import { getWorkspaceTeamDirectory } from './workspaceService.js';

/**
 * Leave rebalancing: the chain that runs when a leave is approved.
 *   1. streak      the person's streak freezes (derived from approved leave days)
 *   2. calendar    an out-of-office block is emailed to them; organizers of colliding meetings are told
 *   3. handover    a plan says who takes each open quest; applied on confirmation (or automatically if the workspace chose that)
 *   4. notifyTeam  the channel, the manager and, while the plan is pending, the approver are told
 *   5. notifyCovers each cover gets the list of quests they now own
 * Every step records its own result and a step that is `done` is never repeated, so a retry, a double click or a
 * crash half way through is safe: the next call resumes with whatever is left.
 */

export interface Actor {
  email: string;
  /** May reassign quests (assign_tasks, hierarchy or team lead). Without it a plan is proposed but not applied. */
  canAssign: boolean;
}

export interface DecideResult {
  leave: LeaveRecord;
  plan?: HandoverPlan;
  /** False when the leave was already in the requested state (idempotent repeat). */
  changed: boolean;
}

type StepName = keyof HandoverPlan['steps'];

const lockKey = (orgId: string, leaveId: string) => `leave-rebalance:${orgId.toLowerCase()}|${leaveId}`;
const persist = (plan: HandoverPlan) => {
  lrState.plans[plan.key] = plan;
  saveLeaveRebalanceState();
};

async function runStep(plan: HandoverPlan, name: StepName, fn: () => Promise<Omit<StepResult, 'at'>>): Promise<void> {
  try {
    plan.steps[name] = { ...(await fn()), at: new Date().toISOString() };
  } catch (err) {
    plan.steps[name] = { status: 'failed', error: err instanceof Error ? err.message : String(err), at: new Date().toISOString() };
  }
  persist(plan);
}

interface Target {
  /** Stable id of the recipient, e.g. "channel" or "person:ann@x.io". */
  key: string;
  send: () => Promise<DeliveryResult>;
}

/**
 * Sends to each target that has not been reached yet and remembers who was. A step is done only when every
 * target has been reached; otherwise it is "failed" and the next run retries just the ones that failed.
 */
async function deliverAll(plan: HandoverPlan, step: StepName, targets: Target[], whenNone: string): Promise<Omit<StepResult, 'at'>> {
  const reached = new Set(plan.delivered?.[step] || []);
  const failures: string[] = [];
  const unreachable: string[] = [];
  for (const t of targets) {
    if (reached.has(t.key)) continue;
    const r = await t.send();
    if (r.ok) {
      reached.add(t.key);
      plan.delivered = { ...(plan.delivered || {}), [step]: Array.from(reached) };
      persist(plan);
    } else if (r.error === 'no_delivery_channel') {
      // The person has no Slack and the workspace has no email: retrying cannot help, so this is not a failure.
      unreachable.push(t.key.replace(/^person:/, ''));
    } else {
      failures.push(`${t.key.replace(/^person:/, '')}: ${r.error || 'failed'}`);
    }
  }
  if (targets.length === 0) return { status: 'skipped', detail: whenNone };
  if (failures.length) return { status: 'failed', error: failures.join('; '), detail: `${reached.size} of ${targets.length} delivered.` };
  if (reached.size === 0) return { status: 'skipped', detail: `No Slack or email available to reach ${unreachable.join(', ')}.` };
  return { status: 'done', detail: `${reached.size} of ${targets.length} delivered${unreachable.length ? `; no way to reach ${unreachable.join(', ')}` : ''}.` };
}

/* ─── Steps ─────────────────────────────────────────────────── */

async function streakStep(leave: LeaveRecord, plan: HandoverPlan): Promise<Omit<StepResult, 'at'>> {
  const r = await refreshMemberStreak(plan.orgId, leave.employeeEmail);
  return { status: 'done', detail: `Streak frozen across ${plan.workdaysOff} working day${plan.workdaysOff === 1 ? '' : 's'} (now ${r.streakDays}d).` };
}

async function calendarStep(leave: LeaveRecord, plan: HandoverPlan): Promise<Omit<StepResult, 'at'>> {
  const ics = buildLeaveIcs(leave, { method: 'REQUEST', sequence: takeIcsSequence(plan.orgId, plan.leaveId) });
  if (!ics) return { status: 'skipped', detail: 'The leave dates are not valid, so no calendar block was made.' };
  const organizers = Array.from(new Set(plan.conflicts.map((c) => c.organizer).filter((e) => e && e !== plan.employeeEmail)));
  const told: DeliveryResult[] = [];
  for (const organizer of organizers) {
    const mine = plan.conflicts.filter((c) => c.organizer === organizer);
    told.push(
      await deliverToPerson(plan.orgId, organizer, {
        subject: `${plan.employeeName} is out on a day you have a meeting`,
        text: `${plan.employeeName} is out of office ${plan.windowStart} to ${plan.windowEnd}.\n\nMeetings affected:\n${mine.map((c) => `- ${c.title} (${c.scheduledAt})`).join('\n')}\n\nReschedule or remove them from the invite.`,
        link: { label: 'Open meetings', url: appLink('/app/meetings') },
      })
    );
  }
  const conflictNote = plan.conflicts.length
    ? ` ${plan.conflicts.length} meeting conflict${plan.conflicts.length === 1 ? '' : 's'}, ${told.filter((t) => t.ok).length}/${organizers.length} organizer${organizers.length === 1 ? '' : 's'} told.`
    : '';

  const sent = await sendLeaveIcs({
    to: leave.employeeEmail,
    subject: `Out of office ${plan.windowStart} to ${plan.windowEnd} is on your calendar`,
    text: `Your leave was approved. The attached invite marks ${plan.windowStart} to ${plan.windowEnd} as out of office on your calendar.\n\n${planHeadline(plan)}`,
    ics,
    method: 'REQUEST',
  });
  if (sent.ok) return { status: 'done', detail: `Out-of-office invite emailed.${conflictNote}` };
  if (sent.error === 'email_not_configured') {
    return { status: 'skipped', detail: `Email is not configured. Download the invite from the leave card.${conflictNote}` };
  }
  return { status: 'failed', error: sent.error, detail: conflictNote.trim() || undefined };
}

async function handoverStep(plan: HandoverPlan, actor: Actor, assignments: Assignments | undefined): Promise<Omit<StepResult, 'at'>> {
  if (plan.status === 'reverted') return { status: 'skipped', detail: 'Quests were returned to their owner.' };
  const waiting = plan.items.filter((i) => i.decision !== 'keep' && !i.resolution);
  if (plan.status === 'none' || plan.items.every((i) => i.decision === 'keep')) {
    plan.status = 'none';
    const escalations = plan.items.filter((i) => i.escalate).length;
    return { status: 'skipped', detail: escalations ? `${escalations} urgent quest(s) have no eligible cover and need a lead.` : 'No open quests need cover.' };
  }
  const auto = getLeaveConfig(plan.orgId).handover === 'auto';
  if (!actor.canAssign || (assignments === undefined && !auto)) {
    return {
      status: 'pending',
      detail: actor.canAssign
        ? `${waiting.length} quest${waiting.length === 1 ? '' : 's'} waiting for the approver to confirm.`
        : 'Waiting for someone with permission to assign quests.',
    };
  }
  const out = await applyPlan(plan, assignments);
  plan.approverEmail = plan.approverEmail || actor.email;
  const moved = plan.items.filter((i) => i.resolution === 'reassigned' || i.resolution === 'extended').length;
  await DataService.setLeaveRescheduledCount(plan.leaveId, moved, plan.orgId);
  if (out.rejected > 0) {
    // Some choices were refused (for example a cover who is away). The rest is applied; the refused ones stay open for a corrected choice.
    plan.status = 'proposed';
    const notes = plan.items.filter((i) => !i.resolution && i.resolvedNote).map((i) => `${i.taskId}: ${i.resolvedNote}`);
    return { status: 'pending', detail: `${out.reassigned + out.extended} applied; ${out.rejected} need another choice. ${notes.join(' ')}`.trim() };
  }
  plan.status = 'applied';
  return { status: 'done', detail: `${out.reassigned} reassigned, ${out.extended} deadline${out.extended === 1 ? '' : 's'} extended, ${out.kept} kept, ${out.skipped} skipped.` };
}

async function notifyTeamStep(plan: HandoverPlan): Promise<Omit<StepResult, 'at'>> {
  const cfg = getLeaveConfig(plan.orgId);
  const workdays = getStandupConfig(plan.orgId).workdays;
  const members = await getWorkspaceTeamDirectory(plan.orgId);
  const pending = plan.items.some((i) => i.decision !== 'keep' && !i.resolution);
  if (plan.announcedWhilePending === undefined) plan.announcedWhilePending = pending;
  const targets: Target[] = [];

  if (cfg.notifyChannel) {
    // A workspace without a Slack channel is normal (email-only teams); that is not a failed delivery.
    const hasChannel = Boolean(slackTokenFor(plan.orgId)) && Boolean(cfg.notifyChannelId || store.workspaceSlackAuth[plan.orgId.toLowerCase()]?.defaultChannelId);
    if (hasChannel) targets.push({ key: 'channel', send: () => postToChannel(plan.orgId, cfg, channelAnnouncement(plan, workdays)) });
  }
  const employee = members.find((m) => m.email.toLowerCase() === plan.employeeEmail);
  const manager = String(employee?.reportsTo || '').toLowerCase();
  const people = new Set<string>();
  if (manager.includes('@') && manager !== plan.employeeEmail) people.add(manager);
  if (pending && plan.approverEmail) people.add(plan.approverEmail.toLowerCase());
  people.delete(plan.employeeEmail);
  const notice = teamNotice(plan, workdays);
  for (const email of people) {
    const pendingNote = pending && email === plan.approverEmail?.toLowerCase() ? '\n\nReview and confirm the handover plan.' : '';
    targets.push({
      key: `person:${email}`,
      send: () =>
        deliverToPerson(plan.orgId, email, {
          subject: notice.subject,
          text: `${notice.text}${pendingNote}`,
          slackText: `${notice.slackText}${pendingNote}`,
          link: { label: 'Open leaves', url: appLink('/app/leaves') },
        }),
    });
  }
  return deliverAll(plan, 'notifyTeam', targets, 'No Slack channel or recipients to notify.');
}

async function notifyCoversStep(plan: HandoverPlan): Promise<Omit<StepResult, 'at'>> {
  if (plan.steps.handover.status === 'skipped') return { status: 'skipped', detail: 'No quests were reassigned.' };
  const byCover = new Map<string, typeof plan.items>();
  for (const i of plan.items) {
    if (i.resolution !== 'reassigned' || !i.appliedTo) continue;
    const key = i.appliedTo.email.toLowerCase();
    byCover.set(key, [...(byCover.get(key) || []), i]);
  }
  if (byCover.size === 0) {
    return plan.steps.handover.status === 'done' ? { status: 'skipped', detail: 'No quests were reassigned.' } : { status: 'pending', detail: 'Waiting for the handover to be applied.' };
  }
  const targets: Target[] = [];
  for (const [email, items] of byCover) {
    // The key includes the quest list, so a cover who later receives more quests is told about the full list again.
    targets.push({
      key: `person:${email}:${items.map((i) => i.taskId).sort().join(',')}`,
      send: () => deliverToPerson(plan.orgId, email, { ...coverNotice(plan, items), link: { label: 'Open quests', url: appLink('/app/tasks') } }),
    });
  }
  const cfg = getLeaveConfig(plan.orgId);
  if (plan.steps.handover.status === 'done' && plan.announcedWhilePending && cfg.notifyChannel && slackTokenFor(plan.orgId)) {
    targets.push({ key: 'channel', send: () => postToChannel(plan.orgId, cfg, `:white_check_mark: Handover for *${plan.employeeName}* is done. ${planHeadline(plan)}`) });
  }
  const result = await deliverAll(plan, 'notifyCovers', targets, 'No quests were reassigned.');
  // Until every quest has a confirmed owner there is more to tell covers later, so this step is not finished yet.
  return result.status === 'done' && plan.steps.handover.status !== 'done' ? { ...result, status: 'pending' } : result;
}

async function runChain(leave: LeaveRecord, plan: HandoverPlan, actor: Actor, assignments: Assignments | undefined): Promise<void> {
  if (plan.steps.streak.status !== 'done') await runStep(plan, 'streak', () => streakStep(leave, plan));
  if (plan.steps.calendar.status !== 'done') await runStep(plan, 'calendar', () => calendarStep(leave, plan));
  if (plan.steps.handover.status !== 'done') await runStep(plan, 'handover', () => handoverStep(plan, actor, assignments));
  if (plan.steps.notifyTeam.status !== 'done') await runStep(plan, 'notifyTeam', () => notifyTeamStep(plan));
  if (plan.steps.notifyCovers.status !== 'done') await runStep(plan, 'notifyCovers', () => notifyCoversStep(plan));
}

/* ─── Entry points ──────────────────────────────────────────── */

async function approveLocked(orgId: string, leaveId: string, actor: Actor, assignments: Assignments | undefined): Promise<DecideResult | null> {
  const current = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId);
  if (!current) return null;
  const changed = current.status !== 'Approved';
  let leave = current;
  if (changed) {
    const updated = await DataService.updateLeaveStatus(leaveId, 'Approved', actor.email, orgId);
    if (!updated) return null;
    leave = updated;
  }
  let plan = getPlan(orgId, leaveId);
  if (!plan || plan.status === 'revoked') {
    plan = await computePlan(orgId, leave);
    plan.approverEmail = actor.email;
    persist(plan);
  }
  await runChain(leave, plan, actor, assignments);
  const fresh = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId) || leave;
  if (changed) {
    forwardToN8n('questo-leave-approved', { leaveId, orgId, employeeEmail: leave.employeeEmail, startDate: leave.startDate, endDate: leave.endDate, handover: plan.status });
  }
  return { leave: fresh, plan, changed };
}

async function revokeLocked(orgId: string, leave: LeaveRecord, plan: HandoverPlan | undefined, actor: Actor): Promise<HandoverPlan | undefined> {
  await refreshMemberStreak(orgId, leave.employeeEmail).catch(() => undefined); // approved days no longer freeze it
  if (!plan) return undefined;
  plan.status = 'revoked';
  plan.revokedAt = new Date().toISOString();
  plan.tasksLeftWithCovers = plan.items.filter((i) => i.resolution === 'reassigned' || i.resolution === 'extended').length;
  persist(plan);

  const ics = plan.steps.calendar.status === 'done' ? buildLeaveIcs(leave, { method: 'CANCEL', sequence: takeIcsSequence(orgId, plan.leaveId) }) : null;
  if (ics) {
    await sendLeaveIcs({
      to: leave.employeeEmail,
      subject: `Out of office ${plan.windowStart} to ${plan.windowEnd} was cancelled`,
      text: 'This leave is no longer approved, so the out-of-office block was removed from your calendar.',
      ics,
      method: 'CANCEL',
    });
  }
  const cfg = getLeaveConfig(orgId);
  const left = plan.tasksLeftWithCovers;
  const text = `${plan.employeeName}'s out-of-office ${plan.windowStart} to ${plan.windowEnd} is no longer approved.${left ? ` ${left} quest${left === 1 ? ' is' : 's are'} still with the teammates who covered them; use "Return quests" on the leave if they should go back.` : ''}`;
  if (cfg.notifyChannel) await postToChannel(orgId, cfg, `:no_entry: ${text}`);
  const members = await getWorkspaceTeamDirectory(orgId).catch(() => []);
  const manager = String(members.find((m) => m.email.toLowerCase() === plan.employeeEmail)?.reportsTo || '').toLowerCase();
  for (const email of new Set([manager, plan.approverEmail?.toLowerCase() || ''])) {
    if (email.includes('@') && email !== actor.email.toLowerCase() && email !== plan.employeeEmail) {
      await deliverToPerson(orgId, email, { subject: `${plan.employeeName}'s leave is no longer approved`, text, link: { label: 'Open leaves', url: appLink('/app/leaves') } });
    }
  }
  return plan;
}

/** Approve, decline or reopen a leave. Approving runs the whole chain; leaving "Approved" undoes the calendar block and the freeze. */
export async function decideLeave(opts: {
  orgId: string;
  leaveId: string;
  status: LeaveRecord['status'];
  actor: Actor;
  assignments?: Assignments;
}): Promise<DecideResult | null> {
  const { orgId, leaveId, status, actor } = opts;
  return n8nOrgContext.run({ orgId }, () =>
    RedisService.withDistributedLock(
      lockKey(orgId, leaveId),
      120_000,
      async () => {
        if (status === 'Approved') return approveLocked(orgId, leaveId, actor, opts.assignments);
        const current = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId);
        if (!current) return null;
        if (current.status === status) return { leave: current, plan: getPlan(orgId, leaveId), changed: false };
        // DataService hands out the live record and then mutates it, so remember the old state before updating.
        const wasApproved = current.status === 'Approved';
        const updated = await DataService.updateLeaveStatus(leaveId, status, actor.email, orgId);
        if (!updated) return null;
        const plan = wasApproved ? await revokeLocked(orgId, updated, getPlan(orgId, leaveId), actor) : getPlan(orgId, leaveId);
        return { leave: updated, plan, changed: true };
      },
      30_000
    )
  );
}

/** Apply (or finish) the handover of an already approved leave, with the approver's chosen assignments. */
export async function applyHandover(opts: { orgId: string; leaveId: string; actor: Actor; assignments?: Assignments }): Promise<DecideResult | { error: string }> {
  const { orgId, leaveId, actor } = opts;
  return n8nOrgContext.run({ orgId }, () =>
    RedisService.withDistributedLock(
      lockKey(orgId, leaveId),
      120_000,
      async () => {
        const leave = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId);
        if (!leave) return { error: 'not_found' };
        if (leave.status !== 'Approved') return { error: 'not_approved' };
        const plan = getPlan(orgId, leaveId);
        if (!plan) return { error: 'no_plan' };
        if (plan.status === 'revoked' || plan.status === 'reverted') return { error: `plan_${plan.status}` };
        if (!actor.canAssign) return { error: 'cannot_assign' };
        if (plan.status === 'applied' && plan.steps.handover.status === 'done') {
          await runChain(leave, plan, actor, undefined); // resume any notification that failed earlier
          return { leave, plan, changed: false };
        }
        plan.steps.handover = { status: 'pending' };
        await runChain(leave, plan, actor, opts.assignments ?? {});
        const fresh = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId) || leave;
        return { leave: fresh, plan, changed: true };
      },
      30_000
    )
  );
}

/** Return handed-over quests to their original owner where nothing changed since. */
export async function revertHandover(opts: { orgId: string; leaveId: string; actor: Actor }): Promise<{ plan: HandoverPlan; restored: number; skipped: number } | { error: string }> {
  const { orgId, leaveId, actor } = opts;
  return n8nOrgContext.run({ orgId }, () =>
    RedisService.withDistributedLock(
      lockKey(orgId, leaveId),
      120_000,
      async () => {
        const plan = getPlan(orgId, leaveId);
        if (!plan || !plan.items.some((i) => i.resolution === 'reassigned' || i.resolution === 'extended')) return { error: 'nothing_to_revert' };
        if (!actor.canAssign) return { error: 'cannot_assign' };
        const coversBefore = new Map<string, typeof plan.items>();
        for (const i of plan.items) {
          if (i.resolution === 'reassigned' && i.appliedTo) coversBefore.set(i.appliedTo.email.toLowerCase(), [...(coversBefore.get(i.appliedTo.email.toLowerCase()) || []), i]);
        }
        const out = await revertPlan(plan);
        const leave = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId);
        const remaining = plan.items.filter((i) => i.resolution === 'reassigned' || i.resolution === 'extended').length;
        plan.status = leave?.status === 'Approved' ? 'reverted' : 'revoked';
        plan.tasksLeftWithCovers = remaining;
        persist(plan);
        await DataService.setLeaveRescheduledCount(leaveId, remaining, orgId);
        for (const [email, items] of coversBefore) {
          const back = items.filter((i) => i.resolution === 'reverted');
          if (!back.length) continue;
          await deliverToPerson(orgId, email, {
            subject: `${back.length} quest${back.length === 1 ? '' : 's'} returned to ${plan.employeeName}`,
            text: `These quests went back to ${plan.employeeName}:\n\n${back.map((i) => `- ${i.taskId} ${i.title}`).join('\n')}`,
          });
        }
        return { plan, restored: out.restored, skipped: out.skipped };
      },
      30_000
    )
  );
}

/** Stored plan, or a fresh preview (not saved) while the leave is still pending. */
export async function getPlanView(orgId: string, leave: LeaveRecord): Promise<{ plan: HandoverPlan; stored: boolean }> {
  const stored = getPlan(orgId, leave.leaveId);
  if (stored) return { plan: stored, stored: true };
  return { plan: await computePlan(orgId, leave), stored: false };
}

export function summaryFor(orgId: string, leave: LeaveRecord) {
  const plan = getPlan(orgId, leave.leaveId);
  if (!plan) return undefined;
  const count = (r: string) => plan.items.filter((i) => i.resolution === r).length;
  return {
    status: plan.status,
    waiting: plan.items.filter((i) => i.decision !== 'keep' && !i.resolution).length,
    reassigned: count('reassigned'),
    extended: count('extended'),
    conflicts: plan.conflicts.length,
    escalations: plan.items.filter((i) => i.escalate && !i.resolution).length,
    tasksLeftWithCovers: plan.tasksLeftWithCovers || 0,
    steps: Object.fromEntries(Object.entries(plan.steps).map(([k, v]) => [k, v.status])),
  };
}

/* ─── Background pass ───────────────────────────────────────── */

let ticking = false;
/** Nudges the approver while a handover plan is still unconfirmed as the leave begins, and refreshes streaks. */
export async function leaveRebalanceTick(now: Date = new Date()): Promise<{ reminded: number; streaksChanged: number }> {
  if (ticking) return { reminded: 0, streaksChanged: 0 };
  ticking = true;
  let reminded = 0;
  try {
    const leavesByOrg = new Map<string, LeaveRecord[]>();
    // Steps that failed (Slack down, no email) are retried here; delivered recipients are remembered, so nobody is told twice.
    for (const plan of Object.values(lrState.plans)) {
      if (plan.status === 'revoked' || !Object.values(plan.steps).some((st) => st.status === 'failed') || (plan.retries || 0) >= 6) continue;
      const leave = (await DataService.getLeaves(plan.orgId).catch(() => [])).find((l) => l.leaveId === plan.leaveId);
      if (!leave || leave.status !== 'Approved') continue;
      plan.retries = (plan.retries || 0) + 1;
      await n8nOrgContext.run({ orgId: plan.orgId }, () =>
        RedisService.withDistributedLock(lockKey(plan.orgId, plan.leaveId), 120_000, () => runChain(leave, plan, { email: plan.approverEmail || '', canAssign: false }, undefined), 5_000)
      ).catch(() => undefined);
    }
    for (const plan of Object.values(lrState.plans)) {
      if (plan.status !== 'proposed') continue;
      const today = localParts(now, getStandupConfig(plan.orgId).defaultTimezone).date;
      if (plan.reminderSentOn === today || today < addDays(plan.windowStart, -1) || today > plan.windowEnd) continue;
      if (!leavesByOrg.has(plan.orgId)) leavesByOrg.set(plan.orgId, await DataService.getLeaves(plan.orgId).catch(() => []));
      const leave = leavesByOrg.get(plan.orgId)!.find((l) => l.leaveId === plan.leaveId);
      if (!leave || leave.status !== 'Approved') continue;

      const waiting = plan.items.filter((i) => i.decision !== 'keep' && !i.resolution).length;
      const members = await getWorkspaceTeamDirectory(plan.orgId).catch(() => []);
      const manager = String(members.find((m) => m.email.toLowerCase() === plan.employeeEmail)?.reportsTo || '').toLowerCase();
      const to = new Set([plan.approverEmail?.toLowerCase() || '', manager].filter((e) => e.includes('@') && e !== plan.employeeEmail));
      await n8nOrgContext.run({ orgId: plan.orgId }, async () => {
        for (const email of to) {
          await deliverToPerson(plan.orgId, email, {
            subject: `Handover for ${plan.employeeName} still needs confirming`,
            text: `${plan.employeeName} is out ${plan.windowStart} to ${plan.windowEnd} and ${waiting} quest${waiting === 1 ? ' has' : 's have'} no new owner yet.`,
            link: { label: 'Review handover', url: appLink('/app/leaves') },
          });
        }
      });
      plan.reminderSentOn = today;
      persist(plan);
      reminded += 1;
    }
  } finally {
    ticking = false;
  }
  const streaksChanged = await sweepStreaks(now).catch(() => 0);
  return { reminded, streaksChanged };
}

export function startLeaveRebalance(): void {
  if (process.env.QUESTO_LEAVE_REBALANCE === 'off') return;
  const run = () =>
    void RedisService.withDistributedLock('leave-rebalance-tick', 240_000, () => leaveRebalanceTick(), 200).catch(() => undefined);
  setTimeout(run, 30_000).unref();
  setInterval(run, 5 * 60_000).unref();
}
