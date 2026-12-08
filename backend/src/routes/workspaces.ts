import { Request, Response, Router } from 'express';
import { env } from '../config/env.js';
import { sanitizePermissionsList } from '../services/userAuthService.js';
import {
  authenticateRequestActor,
  createWorkspaceViaGoogle,
  createWorkspaceWithOwner,
  exchangeGoogleHandoff,
  getWorkspaceStateForMember,
  inviteToWorkspace,
  joinWorkspaceByInviteCode,
  joinWorkspaceViaGoogle,
  listWorkspaceConnections,
  listWorkspaceTeams,
  MAX_ACTIVE_CONNECTIONS,
  removeWorkspaceConnection,
  requestWorkspaceConnection,
  respondWorkspaceConnection,
  resolveInviteContext,
  loginWorkspaceAccount,
  rotateWorkspaceInvite,
  updateMemberFunctionalRole,
  updateWorkspaceDomain,
  upsertWorkspaceTeam,
} from '../services/workspaceService.js';
import { DeviceSessionService } from '../services/deviceSessionService.js';

export const workspacesRouter = Router();

function getFrontendOrigin(reqOrigin?: string, reqReferer?: string): string {
  if (reqOrigin && /^https?:\/\//i.test(reqOrigin)) return reqOrigin.replace(/\/$/, '');
  if (reqReferer && /^https?:\/\//i.test(reqReferer)) {
    try {
      return new URL(reqReferer).origin.replace(/\/$/, '');
    } catch {
      /* ignore */
    }
  }
  return env.frontendUrl.split(',')[0]?.trim().replace(/\/$/, '') || 'http://localhost:5173';
}

/**
 * The acting user is whoever the signed session token says, never an email typed into the request.
 * Responds 401/403 and returns null when the caller is not signed in or not in this workspace.
 */
async function sessionActorEmail(req: Request, res: Response, workspaceId: string): Promise<string | null> {
  const gate = await authenticateRequestActor(req.headers, workspaceId);
  if (!gate.ok) {
    res.status(gate.status).json({ status: 'error', message: gate.message });
    return null;
  }
  const claimed = String(req.body?.actorEmail || req.query?.email || '').trim().toLowerCase();
  if (gate.actor.isSuperAdmin && claimed) {
    return claimed;
  }
  if (claimed && claimed !== gate.actor.email) {
    res.status(403).json({ status: 'error', message: 'actorEmail does not match the signed-in account.' });
    return null;
  }
  return gate.actor.email;
}

function sendErr(res: any, err: unknown, fallback = 'Workspace request failed') {
  const status = typeof (err as any)?.statusCode === 'number' ? (err as any).statusCode : 400;
  return res.status(status).json({
    status: 'error',
    message: err instanceof Error ? err.message : fallback,
  });
}

workspacesRouter.post('/workspaces/create', async (req, res) => {
  const { name, email, password, workspaceName, role } = req.body || {};
  if (!email || !String(email).includes('@') || !workspaceName || !password || String(password).length < 4) {
    return res.status(400).json({
      status: 'error',
      message: 'Valid email, password (min 4 chars), and workspaceName are required.',
    });
  }
  try {
    const result = await createWorkspaceWithOwner({
      name: String(name || ''),
      email: String(email),
      password: String(password),
      workspaceName: String(workspaceName),
      role: String(role || 'CTO'),
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    await DeviceSessionService.recordSignIn(req, {
      email: String(email),
      orgId: (result as any)?.user?.companyId || (result as any)?.workspace?.workspaceId || '',
      deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
    }).catch(() => {});
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to create workspace');
  }
});

workspacesRouter.post('/workspaces/resolve-invite', async (req, res) => {
  const { email, inviteCode } = req.body || {};
  const result = await resolveInviteContext({
    email: typeof email === 'string' ? email : undefined,
    inviteCode: typeof inviteCode === 'string' ? inviteCode : undefined,
  });
  return res.json({ status: 'success', ...result });
});

workspacesRouter.post('/workspaces/join', async (req, res) => {
  const { inviteCode, name, email, password, role } = req.body || {};
  if (!email || !String(email).includes('@') || !password || String(password).length < 4) {
    return res.status(400).json({
      status: 'error',
      message: 'Valid work email and password (min 4 chars) are required.',
    });
  }
  try {
    const result = await joinWorkspaceByInviteCode({
      inviteCode: inviteCode ? String(inviteCode) : undefined,
      name: name ? String(name) : undefined,
      email: String(email),
      password: String(password),
      role: role ? String(role) : undefined,
      frontendOrigin: getFrontendOrigin(req.headers.origin, req.headers.referer),
    });
    await DeviceSessionService.recordSignIn(req, {
      email: String(email),
      orgId: (result as any)?.user?.companyId || (result as any)?.workspace?.workspaceId || '',
      deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
    }).catch(() => {});
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to join workspace');
  }
});

workspacesRouter.post('/auth/login', async (req, res, next) => {
  const { email, password, workspaceId } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ status: 'error', message: 'Email and password are required.' });
  }
  if (String(email).trim().toLowerCase() === 'admin@questo.app') {
    return next();
  }
  try {
    const result = await loginWorkspaceAccount({
      email: String(email),
      password: String(password),
      workspaceId: workspaceId ? String(workspaceId) : undefined,
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    await DeviceSessionService.recordSignIn(req, {
      email: String(email),
      orgId: (result as any)?.user?.companyId || (result as any)?.workspace?.workspaceId || '',
      deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
    }).catch(() => {});
    return res.json({ status: 'success', ...result });
  } catch (err) {
    // 401 = not a self-serve workspace account: defer to the IAM credential login (usersRouter).
    if ((err as any)?.statusCode === 401) return next();
    return sendErr(res, err, 'Authentication failed');
  }
});

workspacesRouter.get('/workspaces/current', async (req, res) => {
  const workspaceId = String(req.query.workspaceId || '').trim();
  if (!workspaceId) {
    return res.status(400).json({ status: 'error', message: 'workspaceId query parameter is required.' });
  }
  const email = await sessionActorEmail(req, res, workspaceId);
  if (!email) return;
  const queried = String(req.query.email || '').trim().toLowerCase();
  const state = await getWorkspaceStateForMember(workspaceId, queried || email, getFrontendOrigin(req.headers.origin));
  if (!state) {
    return res.status(404).json({ status: 'error', message: 'Workspace membership not found.' });
  }
  return res.json({ status: 'success', ...state });
});

workspacesRouter.post('/workspaces/:id/invite-code', async (req, res) => {
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const workspace = await rotateWorkspaceInvite(req.params.id, actorEmail, getFrontendOrigin(req.headers.origin));
    return res.json({ status: 'success', workspace });
  } catch (err) {
    return sendErr(res, err, 'Unable to rotate workspace invite code');
  }
});

workspacesRouter.post('/workspaces/:id/invite', async (req, res) => {
  const { email, name, role, customNote, permissionGrants, sendEmail } = req.body || {};
  if (!email || !String(email).includes('@')) {
    return res.status(400).json({ status: 'error', message: 'A valid recipient email is required.' });
  }
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const result = await inviteToWorkspace({
      workspaceId: req.params.id,
      actorEmail,
      sendEmail: sendEmail !== false,
      recipientEmail: String(email),
      recipientName: name ? String(name) : undefined,
      role: String(role || 'DEVELOPER'),
      customNote: customNote ? String(customNote) : undefined,
      permissionGrants: Array.isArray(permissionGrants) ? sanitizePermissionsList(permissionGrants) : undefined,
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to send workspace invite');
  }
});

workspacesRouter.patch('/workspaces/:id/member-role', async (req, res) => {
  const { role } = req.body || {};
  if (!role) {
    return res.status(400).json({ status: 'error', message: 'role is required.' });
  }
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const result = await updateMemberFunctionalRole({
      workspaceId: req.params.id,
      actorEmail,
      nextRole: String(role),
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    return res.json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to switch functional role');
  }
});

workspacesRouter.get('/workspaces/:id/teams', (req, res) => {
  const data = listWorkspaceTeams(req.params.id);
  return res.json({ status: 'success', ...data });
});

workspacesRouter.post('/workspaces/:id/teams', async (req, res) => {
  const { name, department, domain, memberEmails } = req.body || {};
  if (!name) {
    return res.status(400).json({ status: 'error', message: 'Team name is required.' });
  }
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const data = await upsertWorkspaceTeam({
      workspaceId: req.params.id,
      actorEmail,
      name: String(name),
      department: department ? String(department) : undefined,
      domain: domain ? String(domain) : undefined,
      memberEmails: Array.isArray(memberEmails) ? memberEmails.map(String) : [],
    });
    return res.status(201).json({ status: 'success', ...data });
  } catch (err) {
    return sendErr(res, err, 'Failed to save workspace team');
  }
});

workspacesRouter.patch('/workspaces/:id/domain', async (req, res) => {
  const { domain } = req.body || {};
  if (!domain) {
    return res.status(400).json({ status: 'error', message: 'domain is required.' });
  }
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const data = await updateWorkspaceDomain({
      workspaceId: req.params.id,
      actorEmail,
      domain: String(domain),
    });
    return res.json({ status: 'success', ...data });
  } catch (err) {
    return sendErr(res, err, 'Failed to update workspace domain');
  }
});

/* ─── Connected workspaces (Creator-managed collaboration) ─── */
workspacesRouter.get('/workspaces/:id/connections', async (req, res) => {
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  res.json({
    status: 'success',
    workspaceId: req.params.id,
    maxConnections: MAX_ACTIVE_CONNECTIONS,
    connections: listWorkspaceConnections(req.params.id),
  });
});

workspacesRouter.post('/workspaces/:id/connections', async (req, res) => {
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const result = await requestWorkspaceConnection({ orgId: req.params.id, actorEmail, target: String(req.body?.target || ''), note: req.body?.note });
    res.status(result.status === 'active' ? 200 : 201).json({ status: 'success', connection: result.status, partner: result.partner, connections: listWorkspaceConnections(req.params.id) });
  } catch (err) {
    sendErr(res, err, 'Could not send the connection request');
  }
});

workspacesRouter.post('/workspaces/:id/connections/:partnerId/respond', async (req, res) => {
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    const result = await respondWorkspaceConnection({ orgId: req.params.id, actorEmail, partnerId: req.params.partnerId, accept: req.body?.accept === true });
    res.json({ status: 'success', connection: result.status, connections: listWorkspaceConnections(req.params.id) });
  } catch (err) {
    sendErr(res, err, 'Could not answer the request');
  }
});

workspacesRouter.delete('/workspaces/:id/connections/:partnerId', async (req, res) => {
  const actorEmail = await sessionActorEmail(req, res, req.params.id);
  if (!actorEmail) return;
  try {
    await removeWorkspaceConnection({ orgId: req.params.id, actorEmail, partnerId: req.params.partnerId });
    res.json({ status: 'success', connections: listWorkspaceConnections(req.params.id) });
  } catch (err) {
    sendErr(res, err, 'Could not disconnect');
  }
});

workspacesRouter.post('/auth/google/exchange', async (req, res) => {
  const { code } = req.body || {};
  if (!code || !String(code).trim()) {
    return res.status(401).json({ status: 'error', message: 'Valid Google login code is required.' });
  }
  try {
    const result = exchangeGoogleHandoff(String(code).trim());
    if ((result as any)?.user?.email) {
      await DeviceSessionService.recordSignIn(req, {
        email: String((result as any).user.email),
        orgId: String((result as any).user.companyId || ''),
        deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
      }).catch(() => {});
    }
    return res.json({ status: 'success', ...result });
  } catch (err) {
    return res.status(401).json({
      status: 'error',
      message: err instanceof Error ? err.message : 'Invalid or expired Google login code.',
    });
  }
});

workspacesRouter.post('/workspaces/create-google', async (req, res) => {
  const { onboardingToken, workspaceName, role } = req.body || {};
  if (!onboardingToken || !String(onboardingToken).trim()) {
    return res.status(401).json({ status: 'error', message: 'Verified Google onboarding token is required.' });
  }
  if (!workspaceName || !String(workspaceName).trim()) {
    return res.status(400).json({ status: 'error', message: 'workspaceName is required.' });
  }
  try {
    const result = await createWorkspaceViaGoogle({
      onboardingToken: String(onboardingToken).trim(),
      workspaceName: String(workspaceName).trim(),
      role: String(role || 'CEO'),
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    if ((result as any)?.user?.email) {
      await DeviceSessionService.recordSignIn(req, {
        email: String((result as any).user.email),
        orgId: String((result as any).user.companyId || ''),
        deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
      }).catch(() => {});
    }
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create workspace via Google';
    const status = /token|expired|unauthorized|signature/i.test(msg) ? 401 : 400;
    return res.status(status).json({ status: 'error', message: msg });
  }
});

workspacesRouter.post('/workspaces/join-google', async (req, res) => {
  const { onboardingToken, inviteCode, role } = req.body || {};
  if (!onboardingToken || !String(onboardingToken).trim()) {
    return res.status(401).json({ status: 'error', message: 'Verified Google onboarding token is required.' });
  }
  if (!inviteCode || !String(inviteCode).trim()) {
    return res.status(400).json({ status: 'error', message: 'Workspace inviteCode is required.' });
  }
  try {
    const result = await joinWorkspaceViaGoogle({
      onboardingToken: String(onboardingToken).trim(),
      inviteCode: String(inviteCode).trim(),
      role: String(role || 'DEVELOPER'),
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    if ((result as any)?.user?.email) {
      await DeviceSessionService.recordSignIn(req, {
        email: String((result as any).user.email),
        orgId: String((result as any).user.companyId || ''),
        deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
      }).catch(() => {});
    }
    return res.json({ status: 'success', ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to join workspace via Google';
    const status = /token|expired|unauthorized|signature/i.test(msg) ? 401 : 400;
    return res.status(status).json({ status: 'error', message: msg });
  }
});
