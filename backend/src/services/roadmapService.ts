import { LeaveRecord, TaskRecord } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { addDays, asIsoDate, dayNumber, weekdayOf } from './handoverPlanner.js';
import { appLink, deliverToPerson, DeliveryResult, fmtDay, postToChannel } from './leaveNotify.js';
import { getLeaveConfig } from './leaveRebalanceStore.js';
import { RedisService } from './redisService.js';
import { reviewRoadmap, worstStatus } from './roadmapEngine.js';
import {
  getRoadmapConfig,
  Proposal,
  Roadmap,
  RoadmapMilestoneDef,
  RoadmapReview,
  reviewsOf,
  roadmapById,
  rmState,
  saveRoadmapState,
} from './roadmapStore.js';
import { n8nOrgContext } from './slackService.js';
import { slackTokenFor } from './standupAgentCore.js';
import { getConfig as getStandupConfig } from './standupAgentStore.js';
import { localParts, parseHm, slackEscape, zonedTimeToUtc } from './standupAgentUtils.js';
import { getWorkspaceTeamDirectory } from './workspaceService.js';

/** Roadmaps, their weekly reviews and the decisions made on proposals. */

export type ServiceError = { error: string; message: string };
const fail = (error: string, message: string): ServiceError => ({ error, message });
export const isServiceError = (x: unknown): x is ServiceError => Boolean(x && typeof x === 'object' && 'error' in (x as object) && 'message' in (x as object));

const lockFor = (id: string) => `roadmap:${id}`;
const rand = (n: number) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
/** Text from untrusted input: strings and numbers only, never an object that could throw when converted. */
const clip = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, max);

export function todayFor(orgId: string, now: Date = new Date()): string {
  return localParts(now, getStandupConfig(orgId).defaultTimezone).date;
}

async function tasksFor(roadmap: Roadmap): Promise<TaskRecord[]> {
  const ids = roadmap.milestones.flatMap((m) => m.tasks.map((t) => t.taskId));
  return DataService.getTasksByIds(ids, roadmap.orgId);
}

/* ─── Provisioning ──────────────────────────────────────────── */

export interface ProvisionInput {
  title: string;
  objective: string;
  assigneeEmail: string;
  /** YYYY-MM-DD the plan starts. Defaults to today; may be up to 60 days back or ahead. */
  startDate?: string;
  milestones: Array<{ week?: number; title?: string; deliverables?: string[]; xpBounty?: number; tasks?: Array<{ id?: string; title?: string; description?: string; xp?: number }> }>;
}

/** Creates the quests and the roadmap together, so the weekly review always has something to compare against. */
export async function provisionRoadmap(orgId: string, createdBy: string, input: ProvisionInput, now: Date = new Date()): Promise<Roadmap | ServiceError> {
  return RedisService.withDistributedLock('roadmap-provision', 30_000, () => provisionLocked(orgId, createdBy, input, now), 20_000);
}

async function provisionLocked(orgId: string, createdBy: string, input: ProvisionInput, now: Date): Promise<Roadmap | ServiceError> {
  const isObj = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const raw: Array<Record<string, any>> = (Array.isArray(input.milestones) ? input.milestones : []).filter(isObj).slice(0, 12).map((m) => ({ ...m, tasks: (Array.isArray(m.tasks) ? m.tasks : []).filter(isObj) }));
  if (raw.length === 0) return fail('no_milestones', 'The roadmap has no milestones.');
  const members = await getWorkspaceTeamDirectory(orgId);
  const assignee = members.find((m) => m.email.toLowerCase() === String(input.assigneeEmail || '').toLowerCase() && m.status === 'Active');
  if (!assignee) return fail('assignee_not_found', 'The assignee is not an active member of this workspace.');
  const totalTasks = raw.reduce((s, m) => s + (Array.isArray(m.tasks) ? Math.min(20, m.tasks.length) : 0), 0);
  if (totalTasks === 0) return fail('no_tasks', 'The roadmap has no quests.');
  if (totalTasks > 100) return fail('too_many_tasks', 'A roadmap can have at most 100 quests.');

  const today = todayFor(orgId, now);
  let startDate = today;
  if (input.startDate !== undefined && input.startDate !== null && !(typeof input.startDate === 'string' && input.startDate.trim() === '')) {
    const given = typeof input.startDate === 'string' ? asIsoDate(input.startDate) : null;
    if (!given || Math.abs(dayNumber(given) - dayNumber(today)) > 60) return fail('bad_start_date', 'startDate must be a date (YYYY-MM-DD) within 60 days of today.');
    startDate = given;
  }
  let id = `RM-${rand(4)}`;
  while (roadmapById(id)) id = `RM-${rand(4)}`;
  let suffix = rand(4);
  const probe = raw.flatMap((m, mi) => (Array.isArray(m.tasks) ? m.tasks.slice(0, 20) : []).map((_, ti) => `QST-${suffix}-W${mi + 1}-${ti + 1}`));
  for (let tries = 0; tries < 5 && (await DataService.getTasksByIds(probe)).length > 0; tries += 1) suffix = rand(4);

  const createdAt = now.toISOString().replace('T', ' ').substring(0, 19);
  const quests: TaskRecord[] = [];
  const milestones: RoadmapMilestoneDef[] = raw.map((m, mi) => {
    const week = mi + 1;
    const dueDate = addDays(startDate, 7 * week);
    const tasks = (Array.isArray(m.tasks) ? m.tasks.slice(0, 20) : []).map((t, ti) => {
      const taskId = `QST-${suffix}-W${week}-${ti + 1}`;
      const xp = Math.min(500, Math.max(10, Number(t?.xp) || 50));
      const def = { id: clip(t?.id, 40) || `T-${week}0${ti + 1}`, title: clip(t?.title, 160) || `Week ${week} quest ${ti + 1}`, description: clip(t?.description, 2000), xp, taskId };
      quests.push({
        taskId,
        orgId,
        title: def.title,
        description: def.description,
        assignee: assignee.name,
        assigneeEmail: assignee.email,
        priority: week === 1 ? 'P1 - High' : week === 2 ? 'P2 - Medium' : 'P3 - Low',
        status: 'Backlog',
        xpBounty: xp,
        createdAt,
        deadline: `${dueDate} 18:00:00`,
        tags: ['roadmap', `week-${week}`, `roadmap:${id}`],
      });
      return def;
    });
    const xpSum = tasks.reduce((s, t) => s + t.xp, 0);
    return {
      week,
      title: clip(m.title, 160) || `Week ${week}`,
      deliverables: (Array.isArray(m.deliverables) ? m.deliverables : []).slice(0, 12).map((d: unknown) => clip(d, 300)).filter(Boolean),
      xpBounty: Math.max(0, Number(m.xpBounty) || xpSum),
      dueDate,
      originalDueDate: dueDate,
      tasks,
    };
  });
  if (milestones.some((m) => m.tasks.length === 0)) return fail('empty_milestone', 'Every milestone needs at least one quest.');

  await DataService.upsertTasksBatch(quests);
  const roadmap: Roadmap = {
    id,
    orgId,
    title: clip(input.title, 120) || clip(input.objective, 72) || 'Roadmap',
    objective: clip(input.objective, 4000),
    assigneeEmail: assignee.email,
    assigneeName: assignee.name,
    createdBy: createdBy.toLowerCase(),
    createdAt: now.toISOString(),
    startDate,
    weeks: milestones.length,
    status: 'active',
    milestones,
  };
  rmState.roadmaps[id] = roadmap;
  saveRoadmapState();
  return roadmap;
}

/* ─── Reading ───────────────────────────────────────────────── */

export function roadmapsOf(orgId: string): Roadmap[] {
  const low = orgId.toLowerCase();
  return Object.values(rmState.roadmaps)
    .filter((r) => r.orgId.toLowerCase() === low)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function findRoadmap(orgId: string, id: string): Roadmap | undefined {
  const r = roadmapById(id);
  return r && r.orgId.toLowerCase() === orgId.toLowerCase() ? r : undefined;
}

async function liveReview(roadmap: Roadmap, now: Date = new Date()) {
  const [tasks, leaves] = await Promise.all([tasksFor(roadmap), DataService.getLeaves(roadmap.orgId).catch(() => [] as LeaveRecord[])]);
  return reviewRoadmap({ roadmap, tasks, leaves, workdays: getStandupConfig(roadmap.orgId).workdays, today: todayFor(roadmap.orgId, now) });
}

const STATUS_WORD = ['complete', 'on track', 'at risk', 'behind'];

export async function roadmapSummary(roadmap: Roadmap) {
  const live = await liveReview(roadmap);
  const latest = reviewsOf(roadmap.id)[0];
  return {
    id: roadmap.id,
    title: roadmap.title,
    assigneeName: roadmap.assigneeName,
    status: roadmap.status,
    startDate: roadmap.startDate,
    weeks: roadmap.weeks,
    percentDone: live.health.percentDone,
    health: live.noData ? 'no data' : STATUS_WORD[worstStatus(live.health)],
    plannedEnd: live.health.plannedEnd,
    projectedEnd: live.health.projectedEnd,
    slipDays: live.health.slipDays,
    openProposals: (latest?.proposals || []).filter((p) => p.status === 'open').length,
    lastReviewedAt: latest?.createdAt || null,
  };
}

/** The roadmap with a fresh comparison (so it is right even after a decision) plus the stored review history. */
export async function roadmapView(roadmap: Roadmap) {
  const live = await liveReview(roadmap);
  const reviews = reviewsOf(roadmap.id);
  return {
    roadmap,
    live: { health: live.health, notes: live.notes, noData: live.noData },
    latestReview: reviews[0] || null,
    history: reviews.map((r) => ({ id: r.id, weekOf: r.weekOf, createdAt: r.createdAt, trigger: r.trigger, worst: STATUS_WORD[worstStatus(r.health)], percentDone: r.health.percentDone, proposals: r.proposals.map((p) => ({ id: p.id, kind: p.kind, status: p.status })) })),
  };
}

/* ─── Reviews ───────────────────────────────────────────────── */

/** The most recent scheduled review date (workspace time) that has already passed. */
export function scheduledKey(orgId: string, now: Date): string {
  const cfg = getRoadmapConfig(orgId);
  const lp = localParts(now, getStandupConfig(orgId).defaultTimezone);
  let key = lp.date;
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(lp.date, -i);
    if (weekdayOf(d) === cfg.weekday) {
      key = d;
      break;
    }
  }
  if (key === lp.date && lp.minutes < (parseHm(cfg.time) ?? 540)) key = addDays(key, -7);
  return key;
}

function worth(review: RoadmapReview, previous: RoadmapReview | undefined): boolean {
  if (review.proposals.some((p) => p.status === 'open')) return true;
  const now = worstStatus(review.health);
  return now >= 2 && (!previous || now > worstStatus(previous.health));
}

function reviewText(roadmap: Roadmap, review: RoadmapReview): { subject: string; text: string; slack: string } {
  const h = review.health;
  const word = STATUS_WORD[worstStatus(h)];
  const head = `${roadmap.title}: ${word}, ${h.percentDone}% done.${h.projectedEnd ? ` Projected end ${fmtDay(h.projectedEnd)} against ${fmtDay(h.plannedEnd)} planned.` : ''}`;
  const open = review.proposals.filter((p) => p.status === 'open');
  const lines = open.slice(0, 3).map((p) => `${p.recommended ? 'Recommended: ' : 'Option: '}${p.title}`);
  const behind = h.milestones.filter((m) => m.status === 'behind' || m.status === 'at_risk').map((m) => `Week ${m.week} ${m.status === 'behind' ? 'is behind' : 'is at risk'}`);
  const text = [head, behind.join('. '), ...lines, ...review.notes.slice(0, 2), open.length ? 'Decide on the Roadmaps page.' : ''].filter(Boolean).join('\n\n');
  return {
    subject: `Weekly roadmap review: ${roadmap.title} is ${word}`,
    text,
    slack: `:world_map: ${slackEscape(head)}${behind.length ? `\n${slackEscape(behind.join('. '))}` : ''}${lines.length ? `\n${lines.map((l) => `• ${slackEscape(l)}`).join('\n')}` : ''}${open.length ? '\nDecide on the Roadmaps page.' : ''}`,
  };
}

/** Tells the owner and the channel once per recipient; a retry only resends to those not yet reached. */
async function notifyReview(roadmap: Roadmap, review: RoadmapReview): Promise<void> {
  const cfg = getRoadmapConfig(roadmap.orgId);
  const text = reviewText(roadmap, review);
  const reached = new Set(review.notified);
  const errors: string[] = [];
  const attempt = async (key: string, send: () => Promise<DeliveryResult>) => {
    if (reached.has(key)) return;
    const r = await send();
    if (r.ok) reached.add(key);
    else if (r.error !== 'no_delivery_channel' && r.error !== 'slack_not_connected' && r.error !== 'no_channel') errors.push(`${key}: ${r.error}`);
  };
  await n8nOrgContext.run({ orgId: roadmap.orgId }, async () => {
    if (cfg.notifyChannel && slackTokenFor(roadmap.orgId)) await attempt('channel', () => postToChannel(roadmap.orgId, getLeaveConfig(roadmap.orgId), text.slack));
    if (roadmap.createdBy.includes('@')) {
      await attempt(`person:${roadmap.createdBy}`, () => deliverToPerson(roadmap.orgId, roadmap.createdBy, { subject: text.subject, text: text.text, slackText: text.slack, link: { label: 'Open roadmaps', url: appLink('/app/roadmaps') } }));
    }
  });
  review.notified = Array.from(reached);
  review.notifyAttempts += 1;
  review.notifyError = errors.length ? errors.join('; ') : undefined;
  saveRoadmapState();
}

export async function runReview(orgId: string, roadmapId: string, trigger: 'weekly' | 'manual', opts: { now?: Date; key?: string } = {}): Promise<RoadmapReview | ServiceError | null> {
  return RedisService.withDistributedLock(lockFor(roadmapId), 60_000, async () => {
    const roadmap = findRoadmap(orgId, roadmapId);
    if (!roadmap) return fail('not_found', 'Roadmap not found.');
    if (roadmap.status === 'archived') return fail('archived', 'This roadmap is archived.');
    const now = opts.now || new Date();
    if (trigger === 'weekly' && opts.key && roadmap.lastReviewKey && roadmap.lastReviewKey >= opts.key) return null; // already reviewed for this week
    const out = await liveReview(roadmap, now);
    if (out.noData) return fail('no_data', "None of this roadmap's quests could be found on the board, so there is nothing to compare. Check the quests, or archive the roadmap.");
    const previous = reviewsOf(roadmap.id)[0];
    for (const old of reviewsOf(roadmap.id)) for (const p of old.proposals) if (p.status === 'open') p.status = 'superseded';
    const reviewId = `REV-${rand(5)}`;
    const review: RoadmapReview = {
      id: reviewId,
      roadmapId: roadmap.id,
      orgId: roadmap.orgId,
      weekOf: out.health.asOf,
      createdAt: now.toISOString(),
      trigger,
      health: out.health,
      proposals: out.proposals.map((p) => ({ ...p, id: `${reviewId}:${p.id}` })),
      notes: out.notes,
      notified: [],
      notifyAttempts: 0,
    };
    rmState.reviews[roadmap.id] = [review, ...reviewsOf(roadmap.id)];
    if (trigger === 'weekly' && opts.key) roadmap.lastReviewKey = opts.key;
    if (out.health.milestones.every((m) => m.status === 'done')) roadmap.status = 'completed';
    saveRoadmapState();
    if (worth(review, previous)) await notifyReview(roadmap, review).catch(() => undefined);
    return review;
  }, 20_000);
}

/* ─── Decisions ─────────────────────────────────────────────── */

function locate(roadmapId: string, proposalId: string): { review: RoadmapReview; proposal: Proposal } | undefined {
  for (const review of reviewsOf(roadmapId)) {
    const proposal = review.proposals.find((p) => p.id === proposalId);
    if (proposal) return { review, proposal };
  }
  return undefined;
}

const defOf = (roadmap: Roadmap, taskId: string) => roadmap.milestones.flatMap((m) => m.tasks).find((t) => t.taskId === taskId);
const deferTag = (_roadmapId: string) => 'deferred';

export async function decideProposal(orgId: string, roadmapId: string, proposalId: string, action: 'accept' | 'reject' | 'undo', actor: string): Promise<{ proposal: Proposal; review: RoadmapReview; already?: boolean } | ServiceError> {
  return RedisService.withDistributedLock(lockFor(roadmapId), 60_000, async () => {
    const roadmap = findRoadmap(orgId, roadmapId);
    if (!roadmap) return fail('not_found', 'Roadmap not found.');
    const found = locate(roadmapId, proposalId);
    if (!found) return fail('not_found', 'Proposal not found.');
    const { review, proposal } = found;
    const when = new Date().toISOString();

    if (action === 'reject') {
      if (proposal.status === 'rejected') return { proposal, review, already: true };
      if (proposal.status !== 'open') return fail('not_open', `This proposal is ${proposal.status}.`);
      proposal.status = 'rejected';
      proposal.decidedBy = actor;
      proposal.decidedAt = when;
      saveRoadmapState();
      return { proposal, review };
    }

    if (action === 'accept') {
      if (proposal.status === 'accepted') return { proposal, review, already: true };
      if (proposal.status !== 'open') return fail('not_open', proposal.status === 'superseded' ? 'A newer review replaced this proposal. Open the latest one.' : `This proposal is ${proposal.status}.`);
      if (roadmap.status === 'archived') return fail('archived', 'This roadmap is archived.');
      // The plan may have moved since the review: refuse rather than apply a proposal made for different dates.
      const stale = proposal.dueChanges.some((c) => roadmap.milestones.find((m) => m.week === c.week)?.dueDate !== c.from);
      if (stale) {
        proposal.status = 'stale';
        saveRoadmapState();
        return fail('stale', 'The plan changed since this proposal was made. Run a fresh review.');
      }
      const tasks = await tasksFor(roadmap);
      let applied = 0;
      let skipped = 0;
      for (const ch of proposal.changes) {
        const task = tasks.find((t) => t.taskId === ch.taskId);
        if (!task || task.status === 'Done') {
          ch.note = task ? 'Already done.' : 'The quest no longer exists.';
          skipped += 1;
          continue;
        }
        if (ch.field === 'deadline') {
          if ((task.deadline || '') !== ch.from) {
            ch.note = 'Its deadline was changed since the review, so it was left alone.';
            skipped += 1;
            continue;
          }
          await DataService.upsertTask({ ...task, deadline: ch.to });
        } else {
          if (task.status !== 'Backlog') {
            ch.note = 'Work started on it since the review, so it was not cut.';
            skipped += 1;
            continue;
          }
          await DataService.upsertTask({ ...task, deadline: '', tags: Array.from(new Set([...(task.tags || []), deferTag(roadmapId)])) });
          const def = defOf(roadmap, ch.taskId);
          if (def) def.deferred = true;
        }
        ch.applied = true;
        applied += 1;
      }
      if (applied === 0 && proposal.dueChanges.length === 0) {
        // Every quest changed since the review and no date moves: accepting would do nothing and hide the alternative.
        proposal.status = 'stale';
        saveRoadmapState();
        return fail('stale', 'Every quest in this proposal has changed since the review, so nothing could be applied. Run a fresh review.');
      }
      for (const c of proposal.dueChanges) {
        const m = roadmap.milestones.find((x) => x.week === c.week);
        if (m) m.dueDate = c.to;
      }
      for (const sibling of review.proposals) if (sibling.group === proposal.group && sibling.id !== proposal.id && sibling.status === 'open') sibling.status = 'superseded';
      proposal.status = 'accepted';
      proposal.decidedBy = actor;
      proposal.decidedAt = when;
      proposal.resultNote = `${applied} change${applied === 1 ? '' : 's'} applied${skipped ? `, ${skipped} skipped` : ''}${proposal.dueChanges.length ? `; ${proposal.dueChanges.length} milestone deadline${proposal.dueChanges.length === 1 ? '' : 's'} moved` : ''}.`;
      saveRoadmapState();
      return { proposal, review };
    }

    // undo
    if (proposal.status === 'undone') return { proposal, review, already: true };
    if (proposal.status !== 'accepted') return fail('not_accepted', 'Only an accepted proposal can be undone.');
    const tasks = await tasksFor(roadmap);
    for (const ch of proposal.changes) {
      if (!ch.applied) continue;
      const task = tasks.find((t) => t.taskId === ch.taskId);
      if (!task) continue;
      if (ch.field === 'deadline') {
        if ((task.deadline || '') === ch.to) await DataService.upsertTask({ ...task, deadline: ch.from });
        else ch.note = 'Its deadline changed again, so it was not restored.';
      } else {
        const def = defOf(roadmap, ch.taskId);
        if (def) def.deferred = false; // back in scope, and its progress counts again
        if (task.status === 'Done') {
          ch.note = 'It was finished while deferred, so it was left as it is.';
        } else {
          await DataService.upsertTask({ ...task, deadline: task.deadline || ch.from, tags: (task.tags || []).filter((t) => t !== deferTag(roadmapId)) });
        }
      }
      ch.applied = false;
    }
    for (const c of proposal.dueChanges) {
      const m = roadmap.milestones.find((x) => x.week === c.week);
      if (m && m.dueDate === c.to) m.dueDate = c.from;
    }
    proposal.status = 'undone';
    proposal.resultNote = 'Undone: dates and scope were put back where they could be.';
    saveRoadmapState();
    return { proposal, review };
  }, 20_000);
}

export function archiveRoadmap(orgId: string, id: string): Roadmap | ServiceError {
  const roadmap = findRoadmap(orgId, id);
  if (!roadmap) return fail('not_found', 'Roadmap not found.');
  roadmap.status = 'archived';
  for (const r of reviewsOf(id)) for (const p of r.proposals) if (p.status === 'open') p.status = 'superseded';
  saveRoadmapState();
  return roadmap;
}

/* ─── The weekly job ────────────────────────────────────────── */

let ticking = false;
/** Runs each due weekly review once, and retries notices that could not be delivered. */
export async function roadmapReviewTick(now: Date = new Date()): Promise<{ reviewed: string[]; retried: number }> {
  if (ticking) return { reviewed: [], retried: 0 };
  ticking = true;
  const reviewed: string[] = [];
  let retried = 0;
  try {
    for (const roadmap of Object.values(rmState.roadmaps)) {
      if (roadmap.status !== 'active') continue;
      const cfg = getRoadmapConfig(roadmap.orgId);
      if (!cfg.enabled) continue;
      const key = scheduledKey(roadmap.orgId, now);
      // The first review comes after the first scheduled day that follows the start date.
      if (key <= roadmap.startDate || (roadmap.lastReviewKey && roadmap.lastReviewKey >= key)) continue;
      // Someone already reviewed it since the scheduled time (a manual review): that counts for this week.
      const latest = reviewsOf(roadmap.id)[0];
      const scheduledAt = zonedTimeToUtc(key, cfg.time, getStandupConfig(roadmap.orgId).defaultTimezone).getTime();
      if (latest && Date.parse(latest.createdAt) >= scheduledAt) {
        roadmap.lastReviewKey = key;
        saveRoadmapState();
        continue;
      }
      const out = await runReview(roadmap.orgId, roadmap.id, 'weekly', { now, key }).catch((err) => fail('error', err instanceof Error ? err.message : String(err)));
      if (out && isServiceError(out)) console.warn(`[roadmap-review] ${roadmap.id}: ${out.message}`); // retried on the next pass
      else if (out) reviewed.push(roadmap.id);
    }
    for (const roadmap of Object.values(rmState.roadmaps)) {
      const latest = reviewsOf(roadmap.id)[0];
      if (!latest || !latest.notifyError || latest.notifyAttempts >= 5 || now.getTime() - Date.parse(latest.createdAt) > 3 * 86_400_000) continue;
      await notifyReview(roadmap, latest).catch(() => undefined);
      retried += 1;
    }
  } finally {
    ticking = false;
  }
  return { reviewed, retried };
}

export function startRoadmapReviews(): void {
  if (process.env.QUESTO_ROADMAP_REVIEW === 'off') return;
  const run = () => void RedisService.withDistributedLock('roadmap-review-tick', 540_000, () => roadmapReviewTick(), 200).catch(() => undefined);
  setTimeout(run, 45_000).unref();
  setInterval(run, 10 * 60_000).unref();
}

