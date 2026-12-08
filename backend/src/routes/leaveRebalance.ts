import { Request, Response, Router } from 'express';
import { LeaveRecord } from '../store/memoryStore.js';
import { DataService, normalizeOrgId, resolveRequestOrgId } from '../services/dataService.js';
import { buildLeaveIcs } from '../services/leaveCalendar.js';
import { Assignments } from '../services/leaveHandoverOps.js';
import { applyHandover, getPlanView, revertHandover } from '../services/leaveRebalance.js';
import { getLeaveConfig, lastIcsSequence, validateLeaveConfigPatch } from '../services/leaveRebalanceStore.js';
import { authenticateRequestActor, getWorkspaceTeamDirectory, WorkspaceActor } from '../services/workspaceService.js';

/**
 * Leave rebalancing endpoints, mounted at /api/leaves:
 *   GET  /rebalance-config        PUT /rebalance-config
 *   GET  /:id/rebalance           the plan (stored, or a preview while pending)
 *   POST /:id/rebalance/apply     confirm who takes each quest
 *   POST /:id/rebalance/revert    return handed-over quests to their owner
 *   GET  /:id/ics                 the out-of-office calendar invite
 */
export const leaveRebalanceRouter = Router();

export interface LeaveContext {
  actor: WorkspaceActor;
  orgId: string;
  leave: LeaveRecord;
  /** May approve or decline leave. */
  canDecide: boolean;
  /** May reassign quests. */
  canAssign: boolean;
}

export const mayDecideLeave = (a: WorkspaceActor) =>
  a.isSuperAdmin || a.isHierarchy || a.role === 'TEAM_LEAD' || a.permissions.includes('approve_leaves');
export const mayAssignTasks = (a: WorkspaceActor) =>
  a.isSuperAdmin || a.isHierarchy || a.role === 'TEAM_LEAD' || a.permissions.includes('assign_tasks');

/** Signed-in actor and their workspace. Answers 401/403/400 itself and returns null. */
export async function requireActor(req: Request, res: Response): Promise<{ actor: WorkspaceActor; orgId: string } | null> {
  const auth = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!auth.ok) {
    res.status(auth.status).json({ status: 'error', message: auth.message });
    return null;
  }
  return { actor: auth.actor, orgId: (auth.actor.isSuperAdmin ? resolveRequestOrgId(req) : auth.actor.orgId) || '' };
}

/** Actor plus the leave they are acting on, scoped to their workspace. A leave in another workspace is a 404. */
export async function loadLeaveContext(req: Request, res: Response, leaveId: string): Promise<LeaveContext | null> {
  const base = await requireActor(req, res);
  if (!base) return null;
  const leave = (await DataService.getLeaves(base.orgId || undefined)).find((l) => l.leaveId === leaveId);
  const leaveOrg = normalizeOrgId(leave?.orgId) || '';
  const orgId = base.orgId || leaveOrg;
  if (!leave || !orgId || leaveOrg.toLowerCase() !== orgId.toLowerCase()) {
    res.status(404).json({ status: 'error', message: 'Leave request not found.' });
    return null;
  }
  return { actor: base.actor, orgId: leaveOrg, leave, canDecide: mayDecideLeave(base.actor), canAssign: mayAssignTasks(base.actor) };
}

/** Body assignments: taskId -> teammate email, "keep" / null to leave it, "extend" to move the deadline. */
export function parseAssignments(raw: unknown): Assignments | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Assignments = {};
  for (const [taskId, value] of Object.entries(raw as Record<string, unknown>).slice(0, 300)) {
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(taskId)) continue;
    if (value === null || value === 'keep') out[taskId] = null;
    else if (typeof value === 'string' && value.length <= 200) out[taskId] = value.trim();
  }
  return out;
}

const decideDenied = (res: Response) =>
  res.status(403).json({ status: 'error', message: 'You need leave-approval clearance (leadership, Team Lead or approve_leaves).' });

leaveRebalanceRouter.get('/rebalance-config', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!mayDecideLeave(base.actor) && !base.actor.permissions.includes('manage_settings')) return decideDenied(res);
  if (!base.orgId) return res.status(400).json({ status: 'error', message: 'Select a workspace first (X-Questo-Org-Id).' });
  res.json({ status: 'success', config: getLeaveConfig(base.orgId) });
});

leaveRebalanceRouter.put('/rebalance-config', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  if (!base.actor.isHierarchy && !base.actor.permissions.includes('manage_settings')) {
    return res.status(403).json({ status: 'error', message: 'A Hierarchy role or the manage_settings permission is required.' });
  }
  if (!base.orgId) return res.status(400).json({ status: 'error', message: 'Select a workspace first (X-Questo-Org-Id).' });
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const result = validateLeaveConfigPatch(base.orgId, body, base.actor.email);
  if (!result.ok) return res.status(400).json({ status: 'error', message: result.errors.join(' '), errors: result.errors });
  res.json({ status: 'success', config: result.config });
});

leaveRebalanceRouter.get('/:id/rebalance', async (req, res) => {
  const ctx = await loadLeaveContext(req, res, req.params.id);
  if (!ctx) return;
  if (!ctx.canDecide) return decideDenied(res);
  const { plan, stored } = await getPlanView(ctx.orgId, ctx.leave);
  const members = await getWorkspaceTeamDirectory(ctx.orgId).catch(() => []);
  res.json({
    status: 'success',
    plan,
    stored,
    leaveStatus: ctx.leave.status,
    canAssign: ctx.canAssign,
    config: getLeaveConfig(ctx.orgId),
    // Everyone an approver may hand work to, for overriding the proposal.
    candidates: members
      .filter((m) => m.status === 'Active' && m.email.toLowerCase() !== ctx.leave.employeeEmail.toLowerCase() && String(m.role).toUpperCase() !== 'SUPER_ADMIN')
      .map((m) => ({ email: m.email, name: m.name, role: m.role })),
  });
});

leaveRebalanceRouter.post('/:id/rebalance/apply', async (req, res) => {
  const ctx = await loadLeaveContext(req, res, req.params.id);
  if (!ctx) return;
  if (!ctx.canDecide) return decideDenied(res);
  if (!ctx.canAssign) return res.status(403).json({ status: 'error', message: 'Assigning quests needs leadership, Team Lead or the assign_tasks permission.' });
  const result = await applyHandover({
    orgId: ctx.orgId,
    leaveId: ctx.leave.leaveId,
    actor: { email: ctx.actor.email, canAssign: ctx.canAssign },
    assignments: parseAssignments(req.body?.assignments),
  });
  if ('error' in result) {
    const map: Record<string, [number, string]> = {
      not_found: [404, 'Leave request not found.'],
      not_approved: [409, 'Approve the leave before handing work over.'],
      no_plan: [409, 'There is no handover plan for this leave yet.'],
      plan_revoked: [409, 'This leave is no longer approved.'],
      plan_reverted: [409, 'The quests were already returned to their owner.'],
      cannot_assign: [403, 'You cannot assign quests.'],
    };
    const [code, message] = map[result.error] || [409, result.error];
    return res.status(code).json({ status: 'error', message });
  }
  res.json({ status: 'success', leave: result.leave, plan: result.plan });
});

leaveRebalanceRouter.post('/:id/rebalance/revert', async (req, res) => {
  const ctx = await loadLeaveContext(req, res, req.params.id);
  if (!ctx) return;
  if (!ctx.canDecide) return decideDenied(res);
  const result = await revertHandover({ orgId: ctx.orgId, leaveId: ctx.leave.leaveId, actor: { email: ctx.actor.email, canAssign: ctx.canAssign } });
  if ('error' in result) {
    return res
      .status(result.error === 'cannot_assign' ? 403 : 409)
      .json({ status: 'error', message: result.error === 'cannot_assign' ? 'You cannot assign quests.' : 'No handed-over quests to return.' });
  }
  res.json({ status: 'success', plan: result.plan, restored: result.restored, skipped: result.skipped });
});

leaveRebalanceRouter.get('/:id/ics', async (req, res) => {
  const ctx = await loadLeaveContext(req, res, req.params.id);
  if (!ctx) return;
  const isOwner = ctx.leave.employeeEmail.toLowerCase() === ctx.actor.email.toLowerCase();
  if (!isOwner && !ctx.canDecide) return decideDenied(res);
  if (ctx.leave.status !== 'Approved') return res.status(409).json({ status: 'error', message: 'Only approved leave has a calendar block.' });
  const ics = buildLeaveIcs(ctx.leave, { method: 'REQUEST', sequence: lastIcsSequence(ctx.orgId, ctx.leave.leaveId) });
  if (!ics) return res.status(409).json({ status: 'error', message: 'The leave dates are not valid.' });
  const safe = ctx.leave.leaveId.replace(/[^A-Za-z0-9_.-]/g, '') || 'leave';
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="out-of-office-${safe}.ics"`);
  res.send(ics);
});
