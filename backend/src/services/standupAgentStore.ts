import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidTimezone, parseHm } from './standupAgentUtils.js';

/** A person's own schedule. Any field left out uses the workspace default. */
export interface MemberOverride {
  timezone?: string;
  askAt?: string;
  nudgeAt?: string;
}

/**
 * Per-workspace schedule for the Slack standup agent.
 * askAt / nudgeAt / summaryAt are wall-clock times read in each person's own time zone; memberOverrides change them per person.
 * The channel summary uses defaultTimezone; each lead's DM summary uses that lead's time zone.
 */
export interface StandupAgentConfig {
  orgId: string;
  enabled: boolean;
  askAt: string;
  nudgeAt: string;
  summaryAt: string;
  workdays: number[];
  defaultTimezone: string;
  participants: 'non_leads' | 'all';
  summaryChannelId: string;
  leadEmails: string[];
  excludedEmails: string[];
  memberOverrides: Record<string, MemberOverride>;
  updatedBy: string;
  updatedAt: string;
}

export type StandupRunStatus = 'asked' | 'nudged' | 'submitted' | 'skipped' | 'failed';

export interface StandupDraft {
  done: string[];
  plan: string[];
  openBlockers: string[];
  sources: string[];
  sinceIso: string;
}

/** One member's standup for one local day. Key: `${orgId}|${email}|${localDate}`. */
export interface StandupRun {
  key: string;
  orgId: string;
  email: string;
  name: string;
  localDate: string;
  timezone: string;
  status: StandupRunStatus;
  slackUserId?: string;
  dmChannelId?: string;
  promptTs?: string;
  askedAt?: string;
  nudgedAt?: string;
  submittedAt?: string;
  submittedVia?: 'slack' | 'web';
  updateId?: string;
  hasBlocker?: boolean;
  verdict?: string;
  escalatedTo?: string[];
  draft?: StandupDraft;
  error?: string;
}

export interface StandupSummaryRecord {
  key: string;
  orgId: string;
  localDate: string;
  postedAt: string;
  channelId?: string;
  dmLeads: string[];
  submitted: number;
  expected: number;
  blockers: number;
  error?: string;
}

interface SlackUserCacheEntry {
  id: string;
  tz?: string;
  checkedAt: string;
}

interface PersistedState {
  configs: Record<string, StandupAgentConfig>;
  runs: Record<string, StandupRun>;
  summaries: Record<string, StandupSummaryRecord>;
  slackUsers: Record<string, SlackUserCacheEntry>;
}

const DEFAULT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.questo-standup-agent.json');
const RUN_RETENTION_MS = 21 * 86_400_000;

function storePath(): string {
  return process.env.QUESTO_STANDUP_AGENT_STORE || DEFAULT_PATH;
}

export const state: PersistedState = { configs: {}, runs: {}, summaries: {}, slackUsers: {} };

export function loadAgentState(): void {
  state.configs = {};
  state.runs = {};
  state.summaries = {};
  state.slackUsers = {};
  try {
    const file = storePath();
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw?.configs && typeof raw.configs === 'object') state.configs = raw.configs;
    if (raw?.runs && typeof raw.runs === 'object') state.runs = raw.runs;
    if (raw?.summaries && typeof raw.summaries === 'object') state.summaries = raw.summaries;
    if (raw?.slackUsers && typeof raw.slackUsers === 'object') state.slackUsers = raw.slackUsers;
  } catch {
    /* malformed file: start clean rather than crash the server */
  }
}

export function flushAgentState(): void {
  const cutoff = Date.now() - RUN_RETENTION_MS;
  for (const [k, r] of Object.entries(state.runs)) {
    if (Date.parse(`${r.localDate}T00:00:00Z`) < cutoff) delete state.runs[k];
  }
  for (const [k, s] of Object.entries(state.summaries)) {
    if (Date.parse(`${s.localDate}T00:00:00Z`) < cutoff) delete state.summaries[k];
  }
  try {
    fs.writeFileSync(storePath(), JSON.stringify(state, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* read-only environment */
  }
}

/**
 * Writes synchronously. The file is small and changes only a few times per member per day, and a sync write means
 * a prompt that was sent is on disk before anything else happens, so a crash or restart cannot cause a duplicate DM.
 */
export function saveAgentState(): void {
  flushAgentState();
}

loadAgentState();

export function defaultConfig(orgId: string): StandupAgentConfig {
  return {
    orgId,
    enabled: false,
    askAt: '09:30',
    nudgeAt: '11:00',
    summaryAt: '12:00',
    workdays: [1, 2, 3, 4, 5],
    defaultTimezone: 'Asia/Kolkata',
    participants: 'non_leads',
    summaryChannelId: '',
    leadEmails: [],
    excludedEmails: [],
    memberOverrides: {},
    updatedBy: '',
    updatedAt: '',
  };
}

export function getConfig(orgId: string): StandupAgentConfig {
  const stored = state.configs[orgId.toLowerCase()] as (StandupAgentConfig & { memberTimezones?: Record<string, string> }) | undefined;
  const { memberTimezones: legacy, ...rest } = stored || ({} as Partial<StandupAgentConfig> & { memberTimezones?: Record<string, string> });
  const cfg: StandupAgentConfig = { ...defaultConfig(orgId), ...rest, orgId: stored?.orgId || orgId };
  // Earlier builds stored time zone overrides only; carry them over.
  for (const [email, tz] of Object.entries(legacy || {})) {
    if (!cfg.memberOverrides[email]?.timezone) cfg.memberOverrides = { ...cfg.memberOverrides, [email]: { ...cfg.memberOverrides[email], timezone: tz } };
  }
  return cfg;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanEmails(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.map((e) => String(e || '').trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)))).slice(0, 200);
}

/** Validates a partial update. Returns the merged config or a list of problems. */
export function validateConfigPatch(
  orgId: string,
  patch: Record<string, unknown>,
  actorEmail: string
): { ok: true; config: StandupAgentConfig } | { ok: false; errors: string[] } {
  const current = getConfig(orgId);
  const next: StandupAgentConfig = { ...current };
  const errors: string[] = [];

  if ('enabled' in patch) next.enabled = Boolean(patch.enabled);
  for (const field of ['askAt', 'nudgeAt', 'summaryAt'] as const) {
    if (field in patch) {
      if (parseHm(patch[field]) === null) errors.push(`${field} must be HH:MM (24h).`);
      else next[field] = String(patch[field]).trim();
    }
  }
  if ('workdays' in patch) {
    const days = Array.isArray(patch.workdays)
      ? Array.from(new Set(patch.workdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort()
      : [];
    if (days.length === 0) errors.push('workdays must list at least one day (0 = Sunday … 6 = Saturday).');
    else next.workdays = days;
  }
  if ('defaultTimezone' in patch) {
    const tz = String(patch.defaultTimezone || '').trim();
    if (!isValidTimezone(tz)) errors.push(`Unknown time zone "${tz.slice(0, 60)}".`);
    else next.defaultTimezone = tz;
  }
  if ('participants' in patch) {
    if (patch.participants !== 'all' && patch.participants !== 'non_leads') errors.push('participants must be "all" or "non_leads".');
    else next.participants = patch.participants;
  }
  if ('summaryChannelId' in patch) {
    const ch = String(patch.summaryChannelId || '').trim();
    if (ch && !/^[CGD][A-Z0-9]{6,}$/.test(ch)) errors.push('summaryChannelId must be a Slack channel ID such as C0123ABCD.');
    else next.summaryChannelId = ch;
  }
  if ('leadEmails' in patch) next.leadEmails = cleanEmails(patch.leadEmails);
  if ('excludedEmails' in patch) next.excludedEmails = cleanEmails(patch.excludedEmails);
  if ('memberOverrides' in patch) {
    // Merge per person: { "a@x.io": { timezone, askAt, nudgeAt } } sets fields, "" clears a field, null removes the person.
    const raw = patch.memberOverrides && typeof patch.memberOverrides === 'object' ? (patch.memberOverrides as Record<string, unknown>) : {};
    const merged: Record<string, MemberOverride> = { ...next.memberOverrides };
    for (const [emailRaw, value] of Object.entries(raw).slice(0, 500)) {
      const email = emailRaw.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        errors.push(`"${emailRaw.slice(0, 80)}" is not an email address.`);
        continue;
      }
      if (value === null) {
        delete merged[email];
        continue;
      }
      if (typeof value !== 'object') {
        errors.push(`Override for ${email} must be an object or null.`);
        continue;
      }
      const v = value as Record<string, unknown>;
      const cur: MemberOverride = { ...(merged[email] || {}) };
      if ('timezone' in v) {
        const tz = String(v.timezone || '').trim();
        if (!tz) delete cur.timezone;
        else if (!isValidTimezone(tz)) errors.push(`Unknown time zone "${tz.slice(0, 60)}" for ${email}.`);
        else cur.timezone = tz;
      }
      for (const f of ['askAt', 'nudgeAt'] as const) {
        if (!(f in v)) continue;
        const t = String(v[f] || '').trim();
        if (!t) delete cur[f];
        else if (parseHm(t) === null) errors.push(`${f} for ${email} must be HH:MM (24h).`);
        else cur[f] = t;
      }
      if (Object.keys(cur).length) merged[email] = cur;
      else delete merged[email];
    }
    next.memberOverrides = merged;
  }
  if ((parseHm(next.nudgeAt) ?? 0) <= (parseHm(next.askAt) ?? 0)) errors.push('nudgeAt must be later than askAt.');
  for (const [email, o] of Object.entries(next.memberOverrides)) {
    const ask = parseHm(o.askAt || next.askAt) ?? 0;
    const nudge = parseHm(o.nudgeAt || next.nudgeAt) ?? 0;
    if (nudge <= ask) errors.push(`Reminder time for ${email} must be later than their ask time.`);
  }

  if (errors.length) return { ok: false, errors };
  next.orgId = orgId;
  next.updatedBy = actorEmail;
  next.updatedAt = new Date().toISOString();
  state.configs[orgId.toLowerCase()] = next;
  saveAgentState();
  return { ok: true, config: next };
}

export function runKey(orgId: string, email: string, localDate: string): string {
  return `${orgId.toLowerCase()}|${email.toLowerCase()}|${localDate}`;
}

export function slackUserCacheKey(orgId: string, email: string): string {
  return `${orgId.toLowerCase()}|${email.toLowerCase()}`;
}
