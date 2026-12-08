import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Persisted state for leave rebalancing: per-leave plans, per-workspace policy and streak counters. */

export type StepStatus = 'pending' | 'done' | 'skipped' | 'failed';

export interface StepResult {
  status: StepStatus;
  detail?: string;
  error?: string;
  at?: string;
}

export type HandoverDecision = 'reassign' | 'keep' | 'extend';
export type ItemResolution = 'reassigned' | 'extended' | 'kept' | 'skipped' | 'reverted';

export interface Candidate {
  email: string;
  name: string;
  score: number;
}

export interface HandoverItem {
  taskId: string;
  title: string;
  priority: string;
  status: string;
  deadline: string;
  repo?: string;
  decision: HandoverDecision;
  /** Why the planner chose this decision. */
  reason: string;
  /** Needs a lead: urgent work and nobody eligible to take it. */
  escalate?: boolean;
  proposed?: Candidate & { reasons: string[] };
  alternatives: Candidate[];
  newDeadline?: string;
  originalAssigneeEmail: string;
  originalAssignee: string;
  /** Filled in when the plan is applied. */
  resolution?: ItemResolution;
  resolvedNote?: string;
  appliedTo?: { email: string; name: string };
  overriddenByApprover?: boolean;
  appliedAt?: string;
}

export type PlanStatus = 'none' | 'proposed' | 'applied' | 'revoked' | 'reverted';

export interface ConflictingMeeting {
  meetingId: string;
  title: string;
  scheduledAt: string;
  organizer: string;
}

export interface HandoverPlan {
  key: string;
  leaveId: string;
  orgId: string;
  employeeEmail: string;
  employeeName: string;
  windowStart: string;
  windowEnd: string;
  workdaysOff: number;
  generatedAt: string;
  approverEmail?: string;
  status: PlanStatus;
  items: HandoverItem[];
  conflicts: ConflictingMeeting[];
  steps: {
    streak: StepResult;
    calendar: StepResult;
    handover: StepResult;
    notifyTeam: StepResult;
    notifyCovers: StepResult;
  };
  /** Local date (workspace zone) of the last "plan still needs applying" reminder. */
  reminderSentOn?: string;
  /** Revoked leave whose reassignments were left in place. */
  tasksLeftWithCovers?: number;
  /** The team notice said some quests were still waiting for confirmation, so a follow-up is due once applied. */
  announcedWhilePending?: boolean;
  revokedAt?: string;
  /** Recipients already notified per step, so a retry only resends what failed. */
  delivered?: Record<string, string[]>;
  /** Background retries of failed steps so far (capped). */
  retries?: number;
}

export interface LeaveRebalanceConfig {
  orgId: string;
  /** propose: approver confirms reassignments. auto: apply the planner's proposals on approval. */
  handover: 'propose' | 'auto';
  notifyChannel: boolean;
  /** Slack channel for team notices. Empty uses the workspace's default Slack channel. */
  notifyChannelId: string;
  updatedBy: string;
  updatedAt: string;
}

/** Local dates (YYYY-MM-DD, ascending) on which the person submitted a standup. The streak is derived from these. */
export interface StreakState {
  dates: string[];
}

interface PersistedState {
  plans: Record<string, HandoverPlan>;
  configs: Record<string, LeaveRebalanceConfig>;
  streaks: Record<string, StreakState>;
  /** Next calendar SEQUENCE per leave. It only ever goes up, so clients accept a REQUEST sent after a CANCEL. */
  sequences: Record<string, number>;
}

const DEFAULT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.questo-leave-rebalance.json');
const PLAN_RETENTION_MS = 400 * 86_400_000;

function storePath(): string {
  return process.env.QUESTO_LEAVE_REBALANCE_STORE || DEFAULT_PATH;
}

export const lrState: PersistedState = { plans: {}, configs: {}, streaks: {}, sequences: {} };

export function loadLeaveRebalanceState(): void {
  lrState.plans = {};
  lrState.configs = {};
  lrState.streaks = {};
  lrState.sequences = {};
  try {
    const file = storePath();
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw?.plans && typeof raw.plans === 'object') lrState.plans = raw.plans;
    if (raw?.configs && typeof raw.configs === 'object') lrState.configs = raw.configs;
    if (raw?.sequences && typeof raw.sequences === 'object') lrState.sequences = raw.sequences;
    if (raw?.streaks && typeof raw.streaks === 'object') {
      for (const [k, v] of Object.entries(raw.streaks as Record<string, { dates?: string[]; lastDate?: string }>)) {
        const dates = Array.isArray(v?.dates) ? v.dates : v?.lastDate ? [v.lastDate] : [];
        lrState.streaks[k] = { dates: dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() };
      }
    }
  } catch {
    /* malformed file: start clean rather than crash the server */
  }
}

/**
 * Written synchronously so a step that was reported as done is on disk before anything else happens;
 * after a crash the orchestrator resumes from the recorded steps instead of repeating them.
 */
export function saveLeaveRebalanceState(): void {
  const cutoff = Date.now() - PLAN_RETENTION_MS;
  for (const [k, p] of Object.entries(lrState.plans)) {
    if (Date.parse(`${p.windowEnd}T00:00:00Z`) < cutoff) delete lrState.plans[k];
  }
  try {
    fs.writeFileSync(storePath(), JSON.stringify(lrState, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* read-only environment */
  }
}

loadLeaveRebalanceState();

export function planKey(orgId: string, leaveId: string): string {
  return `${orgId.toLowerCase()}|${leaveId}`;
}

export function getPlan(orgId: string, leaveId: string): HandoverPlan | undefined {
  return lrState.plans[planKey(orgId, leaveId)];
}

export function defaultLeaveConfig(orgId: string): LeaveRebalanceConfig {
  return { orgId, handover: 'propose', notifyChannel: true, notifyChannelId: '', updatedBy: '', updatedAt: '' };
}

export function getLeaveConfig(orgId: string): LeaveRebalanceConfig {
  const stored = lrState.configs[orgId.toLowerCase()];
  return { ...defaultLeaveConfig(orgId), ...(stored || {}), orgId: stored?.orgId || orgId };
}

export function validateLeaveConfigPatch(
  orgId: string,
  patch: Record<string, unknown>,
  actorEmail: string
): { ok: true; config: LeaveRebalanceConfig } | { ok: false; errors: string[] } {
  const next = { ...getLeaveConfig(orgId) };
  const errors: string[] = [];
  if ('handover' in patch) {
    if (patch.handover !== 'propose' && patch.handover !== 'auto') errors.push('handover must be "propose" or "auto".');
    else next.handover = patch.handover;
  }
  if ('notifyChannel' in patch) next.notifyChannel = Boolean(patch.notifyChannel);
  if ('notifyChannelId' in patch) {
    const ch = String(patch.notifyChannelId || '').trim();
    if (ch && !/^[CG][A-Z0-9]{6,}$/.test(ch)) errors.push('notifyChannelId must be a Slack channel ID such as C0123ABCD.');
    else next.notifyChannelId = ch;
  }
  if (errors.length) return { ok: false, errors };
  next.orgId = orgId;
  next.updatedBy = actorEmail;
  next.updatedAt = new Date().toISOString();
  lrState.configs[orgId.toLowerCase()] = next;
  saveLeaveRebalanceState();
  return { ok: true, config: next };
}

export function streakKey(orgId: string, email: string): string {
  return `${orgId.toLowerCase()}|${email.toLowerCase()}`;
}

/** The SEQUENCE for the next calendar message about this leave (then advances). */
export function takeIcsSequence(orgId: string, leaveId: string): number {
  const key = planKey(orgId, leaveId);
  const n = lrState.sequences[key] || 0;
  lrState.sequences[key] = n + 1;
  saveLeaveRebalanceState();
  return n;
}

/** The SEQUENCE of the last message sent (what a re-download of the invite should carry). */
export function lastIcsSequence(orgId: string, leaveId: string): number {
  return Math.max(0, (lrState.sequences[planKey(orgId, leaveId)] || 1) - 1);
}
