import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Persisted roadmaps, their weekly reviews and per-workspace review settings. */

export interface RoadmapTaskDef {
  /** Template id from the deconstructor (T-101…). */
  id: string;
  title: string;
  description: string;
  xp: number;
  /** The real quest created for it. */
  taskId: string;
  /** Cut from scope by an accepted proposal. */
  deferred?: boolean;
}

export interface RoadmapMilestoneDef {
  week: number;
  title: string;
  deliverables: string[];
  xpBounty: number;
  /** Current deadline (YYYY-MM-DD). Moves when a slip is accepted. */
  dueDate: string;
  /** The deadline when the roadmap was provisioned: the baseline progress is measured against. */
  originalDueDate: string;
  tasks: RoadmapTaskDef[];
}

export interface Roadmap {
  id: string;
  orgId: string;
  title: string;
  objective: string;
  assigneeEmail: string;
  assigneeName: string;
  createdBy: string;
  createdAt: string;
  /** Local date (YYYY-MM-DD) the plan started; week N is due start + 7N days. */
  startDate: string;
  weeks: number;
  status: 'active' | 'completed' | 'archived';
  milestones: RoadmapMilestoneDef[];
  /** The scheduled review date this roadmap was last reviewed for, so each week runs once. */
  lastReviewKey?: string;
}

export type ProposalKind = 'slip' | 'cut';
export type ProposalStatus = 'open' | 'accepted' | 'rejected' | 'superseded' | 'stale' | 'undone';

export interface ProposalChange {
  taskId: string;
  title: string;
  field: 'deadline' | 'defer';
  from: string;
  to: string;
  /** Filled in when applied. */
  applied?: boolean;
  note?: string;
}

export interface Proposal {
  id: string;
  /** Proposals with the same group are alternatives for the same milestone; accepting one supersedes the rest. */
  group: string;
  kind: ProposalKind;
  week: number;
  title: string;
  summary: string;
  evidence: string[];
  recommended?: boolean;
  /** Milestone deadlines this proposal moves. */
  dueChanges: Array<{ week: number; from: string; to: string }>;
  changes: ProposalChange[];
  /** A cut that is not enough on its own to fit the plan: shown, never recommended. */
  partial?: boolean;
  status: ProposalStatus;
  decidedBy?: string;
  decidedAt?: string;
  resultNote?: string;
}

export interface MilestoneHealth {
  week: number;
  title: string;
  dueDate: string;
  originalDueDate: string;
  status: 'done' | 'on_track' | 'at_risk' | 'behind';
  tasksTotal: number;
  tasksDone: number;
  tasksOpen: number;
  xpTotal: number;
  xpDone: number;
  percentDone: number;
  expectedPercent: number;
  projectedFinish: string | null;
  slipDays: number;
  blockers: string[];
  missing: string[];
  evidence: string[];
}

export interface RoadmapHealth {
  asOf: string;
  paceXpPerWorkday: number;
  paceSource: 'observed' | 'planned';
  percentDone: number;
  plannedEnd: string;
  projectedEnd: string | null;
  slipDays: number;
  /** Whose approved leave is counted as lost capacity (the person holding most open work). */
  capacityHolder: string;
  milestones: MilestoneHealth[];
}

export interface RoadmapReview {
  id: string;
  roadmapId: string;
  orgId: string;
  /** Local date the review was made for. */
  weekOf: string;
  createdAt: string;
  trigger: 'weekly' | 'manual';
  health: RoadmapHealth;
  proposals: Proposal[];
  /** Findings that need no decision: blockers, stalled progress, leave that costs capacity. */
  notes: string[];
  /** Recipients already told, so a retry never repeats a message. */
  notified: string[];
  notifyAttempts: number;
  notifyError?: string;
}

export interface RoadmapReviewConfig {
  orgId: string;
  enabled: boolean;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** HH:MM in the workspace time zone. */
  time: string;
  notifyChannel: boolean;
  updatedBy: string;
  updatedAt: string;
}

interface PersistedState {
  roadmaps: Record<string, Roadmap>;
  reviews: Record<string, RoadmapReview[]>;
  configs: Record<string, RoadmapReviewConfig>;
}

const DEFAULT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.questo-roadmaps.json');
const MAX_REVIEWS_PER_ROADMAP = 30;

function storePath(): string {
  return process.env.QUESTO_ROADMAP_STORE || DEFAULT_PATH;
}

export const rmState: PersistedState = { roadmaps: {}, reviews: {}, configs: {} };

export function loadRoadmapState(): void {
  rmState.roadmaps = {};
  rmState.reviews = {};
  rmState.configs = {};
  try {
    const file = storePath();
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw?.roadmaps && typeof raw.roadmaps === 'object') rmState.roadmaps = raw.roadmaps;
    if (raw?.reviews && typeof raw.reviews === 'object') rmState.reviews = raw.reviews;
    if (raw?.configs && typeof raw.configs === 'object') rmState.configs = raw.configs;
  } catch {
    /* malformed file: start clean rather than crash the server */
  }
}

/** Synchronous, so a decision or a review that was reported is on disk before anything else happens. */
export function saveRoadmapState(): void {
  for (const [id, list] of Object.entries(rmState.reviews)) {
    if (list.length > MAX_REVIEWS_PER_ROADMAP) rmState.reviews[id] = list.slice(0, MAX_REVIEWS_PER_ROADMAP);
  }
  try {
    fs.writeFileSync(storePath(), JSON.stringify(rmState, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* read-only environment */
  }
}

loadRoadmapState();

const own = <T>(map: Record<string, T>, key: string): T | undefined => (Object.hasOwn(map, key) ? map[key] : undefined);

/** Ids come from URLs: only real entries count, never inherited names like "constructor". */
export function reviewsOf(roadmapId: string): RoadmapReview[] {
  return own(rmState.reviews, roadmapId) || [];
}

export function roadmapById(id: string): Roadmap | undefined {
  return own(rmState.roadmaps, id);
}

export function defaultRoadmapConfig(orgId: string): RoadmapReviewConfig {
  return { orgId, enabled: true, weekday: 1, time: '09:00', notifyChannel: true, updatedBy: '', updatedAt: '' };
}

export function getRoadmapConfig(orgId: string): RoadmapReviewConfig {
  const stored = own(rmState.configs, orgId.toLowerCase());
  return { ...defaultRoadmapConfig(orgId), ...(stored || {}), orgId: stored?.orgId || orgId };
}

export function validateRoadmapConfigPatch(
  orgId: string,
  patch: Record<string, unknown>,
  actorEmail: string
): { ok: true; config: RoadmapReviewConfig } | { ok: false; errors: string[] } {
  const next = { ...getRoadmapConfig(orgId) };
  const errors: string[] = [];
  if ('enabled' in patch) next.enabled = Boolean(patch.enabled);
  if ('notifyChannel' in patch) next.notifyChannel = Boolean(patch.notifyChannel);
  if ('weekday' in patch) {
    const d = Number(patch.weekday);
    if (!Number.isInteger(d) || d < 0 || d > 6) errors.push('weekday must be 0 (Sunday) to 6 (Saturday).');
    else next.weekday = d;
  }
  if ('time' in patch) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(patch.time || '').trim())) errors.push('time must be HH:MM (24h).');
    else next.time = String(patch.time).trim();
  }
  if (errors.length) return { ok: false, errors };
  next.orgId = orgId;
  next.updatedBy = actorEmail;
  next.updatedAt = new Date().toISOString();
  rmState.configs[orgId.toLowerCase()] = next;
  saveRoadmapState();
  return { ok: true, config: next };
}
