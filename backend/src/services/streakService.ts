import { StandupRecord } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { addDays, approvedLeaveDays, weekdayOf } from './handoverPlanner.js';
import { lrState, saveLeaveRebalanceState, streakKey, StreakState } from './leaveRebalanceStore.js';
import { canonicalOrg, scheduleFor } from './standupAgentCore.js';
import { getConfig as getStandupConfig, slackUserCacheKey, state as standupState } from './standupAgentStore.js';
import { localParts, parseStoredTimestamp } from './standupAgentUtils.js';
import { getWorkspaceTeamDirectory } from './workspaceService.js';

/**
 * Standup streaks. A day counts when the person submits a standup. Approved leave days and non-working days are
 * skipped, so they neither add to the streak nor break it. That is the "freeze": it is derived from approved
 * leaves, never stored, so it cannot drift and it reverses on its own if a leave is revoked.
 */

const LOOKBACK_DAYS = 800;
const MAX_DATES = 800;

/** Adds a standup date (idempotent, kept sorted and bounded). */
export function recordStandupDate(prev: StreakState | undefined, date: string): StreakState {
  const dates = prev?.dates || [];
  if (dates.includes(date)) return prev as StreakState;
  return { dates: [...dates, date].sort().slice(-MAX_DATES) };
}

/**
 * The streak shown on `today`, derived from the submitted dates and the approved leave days:
 * walk back from today. A submitted day counts. A non-working day or an approved leave day is skipped (frozen).
 * A required working day with no standup ends the streak, except today itself, which is not over yet.
 * Because nothing is stored but the dates, approving or revoking a leave later changes the answer correctly,
 * even if the person has submitted standups since.
 */
export function displayedStreak(state: StreakState | undefined, today: string, workdays: number[], leaveDays: Set<string>): number {
  if (!state || state.dates.length === 0) return 0;
  const submitted = new Set(state.dates);
  let count = 0;
  for (let i = 0; i <= LOOKBACK_DAYS; i += 1) {
    const d = addDays(today, -i);
    if (submitted.has(d)) count += 1;
    else if (!workdays.includes(weekdayOf(d)) || leaveDays.has(d)) continue; // frozen or not a working day
    else if (i === 0) continue; // today is still open
    else break; // a required day was missed
  }
  return count;
}

/** The most recent working day before `date` that was not an approved leave day. */
export function previousCountableDay(date: string, workdays: number[], leaveDays: Set<string>): string | null {
  for (let i = 1; i <= LOOKBACK_DAYS; i += 1) {
    const d = addDays(date, -i);
    if (!workdays.includes(weekdayOf(d)) || leaveDays.has(d)) continue;
    return d;
  }
  return null;
}

function memberZone(orgId: string, email: string): string {
  const slackTz = standupState.slackUsers[slackUserCacheKey(orgId, email)]?.tz;
  return scheduleFor(getStandupConfig(orgId), email, slackTz).timezone;
}

async function persistDisplay(orgId: string, email: string, value: number): Promise<boolean> {
  let member = await DataService.getTeamMemberByEmail(email, orgId);
  if (!member) {
    const directory = await getWorkspaceTeamDirectory(orgId).catch(() => []);
    member = directory.find((m) => m.email.toLowerCase() === email.toLowerCase()) || null;
  }
  if (!member || member.streakDays === value) return false;
  await DataService.upsertTeamMember({ ...member, orgId: member.orgId || orgId, streakDays: value });
  return true;
}

/** Called after every standup, from any channel. Never throws: a streak problem must not fail a check-in. */
export async function onStandupSubmitted(item: StandupRecord): Promise<void> {
  try {
    const orgId = String(item.orgId || '').trim();
    const email = String(item.internEmail || '').trim().toLowerCase();
    if (!orgId || !email) return;
    const at = parseStoredTimestamp(item.timestamp);
    const date = localParts(new Date(Number.isFinite(at) ? at : Date.now()), memberZone(orgId, email)).date;
    const workdays = getStandupConfig(orgId).workdays;
    const leaveDays = approvedLeaveDays(await DataService.getLeaves(orgId), email);
    const key = streakKey(orgId, email);
    const next = recordStandupDate(lrState.streaks[key], date);
    lrState.streaks[key] = next;
    saveLeaveRebalanceState();
    await persistDisplay(orgId, email, displayedStreak(next, date, workdays, leaveDays));
  } catch (err) {
    console.warn('[streak] update failed:', err instanceof Error ? err.message : err);
  }
}

/** Recompute and store one person's displayed streak (after a leave is approved, revoked or on the daily sweep). */
export async function refreshMemberStreak(orgId: string, email: string, now: Date = new Date(), leaves?: Awaited<ReturnType<typeof DataService.getLeaves>>): Promise<{ streakDays: number; frozenToday: boolean }> {
  const lowEmail = email.toLowerCase();
  const all = leaves || (await DataService.getLeaves(orgId));
  const leaveDays = approvedLeaveDays(all, lowEmail);
  const today = localParts(now, memberZone(orgId, lowEmail)).date;
  const value = displayedStreak(lrState.streaks[streakKey(orgId, lowEmail)], today, getStandupConfig(orgId).workdays, leaveDays);
  await persistDisplay(orgId, lowEmail, value);
  return { streakDays: value, frozenToday: leaveDays.has(today) };
}

let sweeping = false;
/** Daily-ish pass: a streak that missed a required working day drops to 0 even if nobody submits again. */
export async function sweepStreaks(now: Date = new Date()): Promise<number> {
  if (sweeping) return 0;
  sweeping = true;
  let changed = 0;
  try {
    const leavesByOrg = new Map<string, Awaited<ReturnType<typeof DataService.getLeaves>>>();
    for (const key of Object.keys(lrState.streaks)) {
      const [rawOrg, email] = key.split('|');
      if (!rawOrg || !email) continue;
      const orgId = canonicalOrg(rawOrg); // keys are lowercased; Postgres org_id filters are case-sensitive
      if (!leavesByOrg.has(orgId)) leavesByOrg.set(orgId, await DataService.getLeaves(orgId).catch(() => []));
      const before = (await DataService.getTeamMemberByEmail(email, orgId))?.streakDays;
      const { streakDays } = await refreshMemberStreak(orgId, email, now, leavesByOrg.get(orgId));
      if (before !== undefined && before !== streakDays) changed += 1;
    }
  } finally {
    sweeping = false;
  }
  return changed;
}
