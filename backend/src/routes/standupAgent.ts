import { Request, Response, Router } from 'express';
import { resolveRequestOrgId } from '../services/dataService.js';
import { authenticateRequestActor, WorkspaceActor } from '../services/workspaceService.js';
import { ForceAction, StandupAgent } from '../services/standupAgent.js';

/**
 * Slack standup agent settings and manual runs, mounted at /api/standup-agent.
 * Managing the schedule needs a Hierarchy role or the manage_settings permission; any member may ask for their own prompt.
 */
export const standupAgentRouter = Router();

async function actorFor(req: Request, res: Response, needsManager: boolean): Promise<{ actor: WorkspaceActor; orgId: string } | null> {
  const auth = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!auth.ok) {
    res.status(auth.status).json({ status: 'error', message: auth.message });
    return null;
  }
  const orgId = (auth.actor.isSuperAdmin ? resolveRequestOrgId(req) : auth.actor.orgId) || '';
  if (!orgId) {
    res.status(400).json({ status: 'error', message: 'Select a workspace first (X-Questo-Org-Id).' });
    return null;
  }
  const isManager = auth.actor.isSuperAdmin || auth.actor.isHierarchy || auth.actor.permissions.includes('manage_settings');
  if (needsManager && !isManager) {
    res.status(403).json({ status: 'error', message: 'A Hierarchy role or the manage_settings permission is required.' });
    return null;
  }
  return { actor: auth.actor, orgId };
}

standupAgentRouter.get('/status', async (req, res) => {
  const ctx = await actorFor(req, res, true);
  if (!ctx) return;
  res.json({ status: 'success', ...(await StandupAgent.status(ctx.orgId, true)) });
});

standupAgentRouter.put('/config', async (req, res) => {
  const ctx = await actorFor(req, res, true);
  if (!ctx) return;
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const result = StandupAgent.updateConfig(ctx.orgId, body, ctx.actor.email);
  if (!result.ok) return res.status(400).json({ status: 'error', message: result.errors.join(' '), errors: result.errors });
  res.json({ status: 'success', config: result.config });
});

const FORCE_ACTIONS: ForceAction[] = ['ask', 'nudge', 'summary'];

standupAgentRouter.post('/run', async (req, res) => {
  const ctx = await actorFor(req, res, true);
  if (!ctx) return;
  const action = String(req.body?.action || '') as ForceAction;
  if (!FORCE_ACTIONS.includes(action)) {
    return res.status(400).json({ status: 'error', message: 'action must be one of ask, nudge, summary.' });
  }
  const email = typeof req.body?.email === 'string' && req.body.email.includes('@') ? req.body.email.trim().toLowerCase() : undefined;
  const report = await StandupAgent.tickOrg(ctx.orgId, { force: action, onlyEmail: email });
  if (report.skippedReason) return res.status(409).json({ status: 'error', message: `Not run: ${report.skippedReason}`, report });
  res.json({ status: 'success', report });
});

/** Any member: send me my standup prompt in Slack now. */
standupAgentRouter.post('/me/ask', async (req, res) => {
  const ctx = await actorFor(req, res, false);
  if (!ctx) return;
  const result = await StandupAgent.nudgeMember(ctx.orgId, ctx.actor.email);
  if (!result) return res.status(409).json({ status: 'error', message: 'Slack is not connected or your email is not in the Slack workspace.' });
  res.status(result.sent ? 200 : 409).json({ status: result.sent ? 'success' : 'error', ...result });
});
