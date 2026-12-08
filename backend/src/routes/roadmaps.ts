import { Response, Router } from 'express';
import {
  archiveRoadmap,
  decideProposal,
  findRoadmap,
  isServiceError,
  provisionRoadmap,
  roadmapsOf,
  roadmapSummary,
  roadmapView,
  runReview,
  ServiceError,
} from '../services/roadmapService.js';
import { getRoadmapConfig, validateRoadmapConfigPatch } from '../services/roadmapStore.js';
import { WorkspaceActor } from '../services/workspaceService.js';
import { requireActor } from './leaveRebalance.js';

/**
 * Roadmaps and their weekly reviews, mounted at /api/roadmaps.
 *   GET  /                          roadmaps with live health          POST /          provision a roadmap and its quests
 *   GET  /:id                       roadmap, live comparison, history  POST /:id/review          review now
 *   POST /:id/proposals/:pid/accept | reject | undo                    POST /:id/archive
 *   GET/PUT /review-config          when the weekly review runs
 */
export const roadmapsRouter = Router();

/** Creating roadmaps, reviewing them and deciding on proposals all need create_roadmaps. */
export const mayManageRoadmaps = (a: WorkspaceActor) => a.isSuperAdmin || a.permissions.includes('create_roadmaps');

const STATUS: Record<string, number> = { not_found: 404, archived: 409, stale: 409, not_open: 409, not_accepted: 409, no_data: 409 };
const sendError = (res: Response, e: ServiceError) => res.status(STATUS[e.error] || 400).json({ status: 'error', message: e.message, code: e.error });
const denied = (res: Response) => res.status(403).json({ status: 'error', message: 'Managing roadmaps needs the create_roadmaps permission.' });
const noOrg = (res: Response) => res.status(400).json({ status: 'error', message: 'Select a workspace first (X-Questo-Org-Id).' });

roadmapsRouter.get('/review-config', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!base.orgId) return noOrg(res);
  res.json({ status: 'success', config: getRoadmapConfig(base.orgId) });
});

roadmapsRouter.put('/review-config', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!base.actor.isHierarchy && !base.actor.permissions.includes('manage_settings')) {
    return res.status(403).json({ status: 'error', message: 'A Hierarchy role or the manage_settings permission is required.' });
  }
  if (!base.orgId) return noOrg(res);
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const result = validateRoadmapConfigPatch(base.orgId, body, base.actor.email);
  if (!result.ok) return res.status(400).json({ status: 'error', message: result.errors.join(' '), errors: result.errors });
  res.json({ status: 'success', config: result.config });
});

roadmapsRouter.get('/', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!base.orgId) return noOrg(res);
  const roadmaps = await Promise.all(roadmapsOf(base.orgId).filter((r) => r.status !== 'archived').map(roadmapSummary));
  res.json({ status: 'success', roadmaps, canManage: mayManageRoadmaps(base.actor) });
});

roadmapsRouter.post('/', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!mayManageRoadmaps(base.actor)) return denied(res);
  if (!base.orgId) return noOrg(res);
  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const result = await provisionRoadmap(base.orgId, base.actor.email, {
    title: text(body.title),
    objective: text(body.objective),
    assigneeEmail: text(body.assigneeEmail),
    startDate: body.startDate === undefined || body.startDate === null ? undefined : (body.startDate as string),
    milestones: Array.isArray(body.milestones) ? (body.milestones as never[]) : [],
  });
  if (isServiceError(result)) return sendError(res, result);
  res.status(201).json({ status: 'success', roadmap: result, questsCreated: result.milestones.reduce((s, m) => s + m.tasks.length, 0) });
});

roadmapsRouter.get('/:id', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const roadmap = findRoadmap(base.orgId, req.params.id);
  if (!roadmap) return res.status(404).json({ status: 'error', message: 'Roadmap not found.' });
  res.json({ status: 'success', ...(await roadmapView(roadmap)), canManage: mayManageRoadmaps(base.actor) });
});

roadmapsRouter.post('/:id/review', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!mayManageRoadmaps(base.actor)) return denied(res);
  const result = await runReview(base.orgId, req.params.id, 'manual');
  if (!result) return res.status(409).json({ status: 'error', message: 'Nothing to review.' });
  if (isServiceError(result)) return sendError(res, result);
  const roadmap = findRoadmap(base.orgId, req.params.id)!;
  res.json({ status: 'success', review: result, ...(await roadmapView(roadmap)) });
});

for (const action of ['accept', 'reject', 'undo'] as const) {
  roadmapsRouter.post(`/:id/proposals/:pid/${action}`, async (req, res) => {
    const base = await requireActor(req, res);
    if (!base) return;
    if (!mayManageRoadmaps(base.actor)) return denied(res);
    const result = await decideProposal(base.orgId, req.params.id, req.params.pid, action, base.actor.email);
    if (isServiceError(result)) return sendError(res, result);
    const roadmap = findRoadmap(base.orgId, req.params.id)!;
    res.json({ status: 'success', proposal: result.proposal, already: Boolean(result.already), ...(await roadmapView(roadmap)) });
  });
}

roadmapsRouter.post('/:id/archive', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!mayManageRoadmaps(base.actor)) return denied(res);
  const result = archiveRoadmap(base.orgId, req.params.id);
  if (isServiceError(result)) return sendError(res, result);
  res.json({ status: 'success', roadmap: result });
});
