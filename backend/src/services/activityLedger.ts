import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { store } from '../store/memoryStore.js';
import { normalizeOrgId } from './dataService.js';
import { findWorkspaceIdLoose, findWorkspaceIdsForMember } from './workspaceService.js';

/**
 * Work signals that arrive from GitHub and Slack (pushes, PRs, issues, Slack backlog items).
 * Persisted so the Company Pulse trend lines survive restarts; capped at 180 days / 6000 rows.
 */
export type ActivityKind =
  | 'push'
  | 'pr_opened'
  | 'pr_merged'
  | 'pr_review'
  | 'issue_opened'
  | 'issue_closed'
  | 'slack_backlog'
  | 'slack_blocker'
  | 'slack_message';

export interface ActivityEntry {
  id: string;
  orgId: string;
  source: 'github' | 'slack';
  kind: ActivityKind;
  actorEmail?: string;
  actorLogin?: string;
  title: string;
  url?: string;
  count?: number;
  at: string;
}

const LEDGER_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.questo-activity.json');
const MAX_ROWS = 6000;
const MAX_AGE_MS = 180 * 86_400_000;

let entries: ActivityEntry[] = [];
let saveTimer: NodeJS.Timeout | null = null;

function load(): void {
  try {
    if (!fs.existsSync(LEDGER_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));
    if (Array.isArray(raw?.entries)) entries = raw.entries.filter((e: ActivityEntry) => e && e.id && e.at);
  } catch {
    entries = [];
  }
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(LEDGER_PATH, JSON.stringify({ entries }, null, 1), { encoding: 'utf8', mode: 0o600 });
    } catch {
      /* read-only environment */
    }
  }, 500);
}

load();

export const ActivityLedger = {
  record(entry: Omit<ActivityEntry, 'id' | 'at'> & { at?: string; id?: string }): ActivityEntry | null {
    const orgId = normalizeOrgId(entry.orgId);
    if (!orgId) return null;
    const row: ActivityEntry = {
      ...entry,
      orgId,
      id: entry.id || `act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: entry.at || new Date().toISOString(),
    };
    if (entries.some((e) => e.id === row.id)) return null;
    entries.unshift(row);
    const cutoff = Date.now() - MAX_AGE_MS;
    entries = entries.filter((e) => new Date(e.at).getTime() >= cutoff).slice(0, MAX_ROWS);
    scheduleSave();
    return row;
  },

  list(orgId?: string, sinceMs = 0): ActivityEntry[] {
    const clean = normalizeOrgId(orgId);
    if (!clean) return [];
    return entries.filter((e) => e.orgId === clean && new Date(e.at).getTime() >= sinceMs);
  },

  lastAt(orgId: string | undefined, source: ActivityEntry['source']): string | undefined {
    const clean = normalizeOrgId(orgId);
    return entries.find((e) => e.orgId === clean && e.source === source)?.at;
  },
};

/** GitHub login → member email, from developers who linked GitHub in QuestO. */
export function emailForGithubLogin(login?: string): string | undefined {
  const key = String(login || '').trim().toLowerCase();
  if (!key) return undefined;
  return Object.values(store.developerGithubAuth).find((a) => a.githubLogin?.toLowerCase() === key)?.email;
}

/**
 * Which workspace a GitHub delivery belongs to:
 * 1. `?org=<workspace id>` on the webhook URL (set when the webhook is added),
 * 2. the sender's linked GitHub login,
 * 3. a member who linked the repository.
 */
export function resolveGithubOrg(opts: { queryOrg?: unknown; senderLogin?: string; repo?: string }): string | undefined {
  const fromQuery = typeof opts.queryOrg === 'string' ? findWorkspaceIdLoose(opts.queryOrg) : undefined;
  if (fromQuery) return fromQuery;
  const senderEmail = emailForGithubLogin(opts.senderLogin);
  const senderOrg = senderEmail ? findWorkspaceIdsForMember(senderEmail)[0] : undefined;
  if (senderOrg) return senderOrg;
  const repo = String(opts.repo || '').toLowerCase();
  if (!repo) return undefined;
  for (const auth of Object.values(store.developerGithubAuth)) {
    if ((auth.repos || []).some((r) => r.toLowerCase() === repo)) {
      const org = findWorkspaceIdsForMember(auth.email)[0];
      if (org) return org;
    }
  }
  return undefined;
}

/** Which workspace a Slack event belongs to: `?org=` on the Request URL, else the Slack team connected via OAuth. */
export function resolveSlackOrg(opts: { queryOrg?: unknown; teamId?: string }): string | undefined {
  const fromQuery = typeof opts.queryOrg === 'string' ? findWorkspaceIdLoose(opts.queryOrg) : undefined;
  if (fromQuery) return fromQuery;
  const teamId = String(opts.teamId || '').trim();
  if (!teamId) return undefined;
  const auth = Object.values(store.workspaceSlackAuth).find((a) => a.teamId === teamId);
  if (!auth) return undefined;
  return findWorkspaceIdLoose(auth.companyId) || (auth.connectedByEmail ? findWorkspaceIdsForMember(auth.connectedByEmail)[0] : undefined);
}
