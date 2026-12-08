import { store, LeaveRecord, StandupRecord, TeamMemberRecord } from '../store/memoryStore.js';
import { SlackApi } from './slackApi.js';
import { findWorkspaceIdLoose, getWorkspaceTeamDirectory, isHierarchyRole } from './workspaceService.js';
import { AiService } from './aiService.js';
import { triageStandup, StandupTriageResult } from './standupTriage.js';
import {
  saveAgentState,
  slackUserCacheKey,
  StandupAgentConfig,
  StandupDraft,
  state,
} from './standupAgentStore.js';
import { isValidTimezone, localParts, parseStoredTimestamp } from './standupAgentUtils.js';

export type AgentMember = Pick<TeamMemberRecord, 'email' | 'name' | 'role' | 'reportsTo' | 'status'>;

export interface SynthesizedStandup {
  tasksCompleted: string;
  tomorrowPlan: string;
  blockers: string;
  isHardBlocker: boolean;
}

/** Overridable in tests: the clock, the roster and the AI calls. Slack and storage stay real. */
export const agentDeps = {
  now: (): Date => new Date(),
  listMembers: async (orgId: string): Promise<AgentMember[]> => getWorkspaceTeamDirectory(orgId),
  synthesize: async (reply: string, draft: StandupDraft | undefined, name: string): Promise<SynthesizedStandup | null> => {
    const live = await AiService.generateJson<SynthesizedStandup>(
      [
        `Engineer: ${name}`,
        `Slack reply:\n"""\n${reply.slice(0, 4000)}\n"""`,
        draft?.done.length ? `Recorded activity since last standup:\n${draft.done.map((l) => `- ${l}`).join('\n')}` : '',
        draft?.plan.length ? `Open quests:\n${draft.plan.map((l) => `- ${l}`).join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      'Turn an engineer\'s Slack standup reply into JSON. Use only facts stated in the reply or listed as recorded activity or open quests; never add work. Keys: tasksCompleted (lines starting with "• "), tomorrowPlan (lines starting with "• ", may be empty), blockers (empty string when there are none), isHardBlocker (boolean, true only if the reply says they cannot proceed).',
      (d) => Boolean(d && typeof d.tasksCompleted === 'string' && d.tasksCompleted.trim())
    );
    return live ? live.data : null;
  },
  triage: async (item: StandupRecord): Promise<StandupTriageResult> =>
    triageStandup({ internName: item.internName, blockers: item.blockers, doneYesterday: item.doneYesterday, plannedToday: item.plannedToday }),
};

/** The workspace id in its stored case. Roster lookups and Postgres org_id filters are case-sensitive. */
export function canonicalOrg(orgId: string): string {
  return findWorkspaceIdLoose(orgId) || orgId;
}

export const REQUIRED_SCOPES = ['chat:write', 'im:write', 'im:history', 'users:read', 'users:read.email'];

export function slackTokenFor(orgId: string): string {
  const low = orgId.toLowerCase();
  return store.workspaceSlackAuth[low]?.accessToken || store.orgIntegrations[low]?.slack?.accessToken || '';
}

const memberCache = new Map<string, { at: number; members: AgentMember[] }>();
export async function membersFor(orgId: string): Promise<AgentMember[]> {
  const hit = memberCache.get(orgId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.members;
  const members = await agentDeps.listMembers(orgId);
  memberCache.set(orgId, { at: Date.now(), members });
  return members;
}
export function clearMemberCache(): void {
  memberCache.clear();
}

export function isLeadRole(role?: string): boolean {
  const r = String(role || '').toUpperCase();
  return (isHierarchyRole(r) && r !== 'SUPER_ADMIN') || r === 'TEAM_LEAD';
}

export function isParticipant(m: AgentMember, cfg: StandupAgentConfig): boolean {
  const email = String(m.email || '').toLowerCase();
  if (!email.includes('@') || m.status !== 'Active') return false;
  if (String(m.role || '').toUpperCase() === 'SUPER_ADMIN') return false;
  if (cfg.excludedEmails.includes(email)) return false;
  return cfg.participants === 'all' || !isLeadRole(m.role);
}

/** Who hears about a member's blocker: configured leads, else their manager, else every lead in the workspace. */
export function leadsFor(member: AgentMember | null, members: AgentMember[], cfg: StandupAgentConfig): string[] {
  const self = String(member?.email || '').toLowerCase();
  const roster = new Set(members.map((m) => m.email.toLowerCase()));
  if (cfg.leadEmails.length) return cfg.leadEmails.filter((e) => e !== self);
  const manager = String(member?.reportsTo || '').toLowerCase();
  if (manager && manager !== self && roster.has(manager)) return [manager];
  return members
    .filter((m) => m.status === 'Active' && isLeadRole(m.role) && m.email.toLowerCase() !== self)
    .map((m) => m.email.toLowerCase());
}

export function onLeave(email: string, localDate: string, leaves: LeaveRecord[]): boolean {
  const low = email.toLowerCase();
  return leaves.some(
    (l) =>
      l.status === 'Approved' &&
      l.employeeEmail.toLowerCase() === low &&
      l.startDate.slice(0, 10) <= localDate &&
      l.endDate.slice(0, 10) >= localDate
  );
}

/** The member's standup for their local date, whichever channel it came from. */
export function eodForLocalDate(eods: StandupRecord[], email: string, localDate: string, tz: string): StandupRecord | undefined {
  const low = email.toLowerCase();
  return eods.find((e) => {
    if (e.internEmail.toLowerCase() !== low) return false;
    const t = parseStoredTimestamp(e.timestamp);
    return Number.isFinite(t) && localParts(new Date(t), tz).date === localDate;
  });
}

const SLACK_USER_TTL_MS = 7 * 86_400_000;
const SLACK_MISS_TTL_MS = 6 * 3_600_000;
const lookupBackoff = new Map<string, { until: number; error: string }>();
export function clearLookupBackoff(): void {
  lookupBackoff.clear();
}

/** Slack user id and time zone for a member, looked up by email and cached for a week. */
export async function slackUserFor(
  orgId: string,
  email: string,
  token: string
): Promise<{ id?: string; tz?: string; error?: string }> {
  const key = slackUserCacheKey(orgId, email);
  const hit = state.slackUsers[key];
  const age = hit ? Date.now() - Date.parse(hit.checkedAt) : Infinity;
  if (hit && ((hit.id && age < SLACK_USER_TTL_MS) || (!hit.id && age < SLACK_MISS_TTL_MS))) {
    return hit.id ? { id: hit.id, tz: hit.tz } : { error: 'users_not_found' };
  }
  const backoff = lookupBackoff.get(key);
  if (backoff && backoff.until > Date.now()) return { error: backoff.error };
  const r = await SlackApi.lookupUserByEmail(token, email);
  if (!r.ok || !r.data) {
    if (r.error === 'users_not_found') {
      state.slackUsers[key] = { id: '', checkedAt: new Date().toISOString() };
      saveAgentState();
    } else {
      // Bad token, missing scope or rate limit: retry in 30 minutes instead of every tick.
      lookupBackoff.set(key, { until: Date.now() + 30 * 60_000, error: r.error || 'lookup_failed' });
    }
    return { error: r.error || 'users_not_found' };
  }
  lookupBackoff.delete(key);
  state.slackUsers[key] = { id: r.data.id, tz: r.data.tz, checkedAt: new Date().toISOString() };
  saveAgentState();
  return { id: r.data.id, tz: r.data.tz };
}

export interface MemberSchedule {
  timezone: string;
  /** Where the time zone came from: an admin override, the person's Slack profile, or the workspace default. */
  timezoneSource: 'override' | 'slack' | 'workspace';
  askAt: string;
  nudgeAt: string;
  /** True when the ask or remind time is the person's own rather than the workspace default. */
  customTimes: boolean;
}

/** A person's effective schedule: override > Slack profile > workspace default, field by field. */
export function scheduleFor(cfg: StandupAgentConfig, email: string, slackTz?: string): MemberSchedule {
  const o = cfg.memberOverrides[email.toLowerCase()] || {};
  let timezone = cfg.defaultTimezone;
  let timezoneSource: MemberSchedule['timezoneSource'] = 'workspace';
  if (o.timezone && isValidTimezone(o.timezone)) {
    timezone = o.timezone;
    timezoneSource = 'override';
  } else if (slackTz && isValidTimezone(slackTz)) {
    timezone = slackTz;
    timezoneSource = 'slack';
  }
  return {
    timezone,
    timezoneSource,
    askAt: o.askAt || cfg.askAt,
    nudgeAt: o.nudgeAt || cfg.nudgeAt,
    customTimes: Boolean(o.askAt || o.nudgeAt),
  };
}

/** Back-compat helper: just the time zone. */
export function timezoneFor(cfg: StandupAgentConfig, email: string, slackTz?: string): string {
  return scheduleFor(cfg, email, slackTz).timezone;
}

/** Opens (or reuses) a DM with a Slack user and posts there. */
export async function dmUser(
  token: string,
  slackUserId: string,
  text: string,
  blocks?: unknown[]
): Promise<{ ok: boolean; channelId?: string; ts?: string; error?: string }> {
  const dm = await SlackApi.openDm(token, slackUserId);
  if (!dm.ok || !dm.data) return { ok: false, error: dm.error };
  const post = await SlackApi.postMessage(token, dm.data.channelId, text, blocks);
  if (!post.ok || !post.data) return { ok: false, channelId: dm.data.channelId, error: post.error };
  return { ok: true, channelId: dm.data.channelId, ts: post.data.ts };
}
