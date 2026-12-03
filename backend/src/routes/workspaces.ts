import { Router } from 'express';
import { env } from '../config/env.js';
import {
  createWorkspaceWithOwner,
  getWorkspaceStateForMember,
  inviteToWorkspace,
  joinWorkspaceByInviteCode,
  listWorkspaceTeams,
  loginWorkspaceAccount,
  rotateWorkspaceInvite,
  updateMemberFunctionalRole,
  updateWorkspaceDomain,
  upsertWorkspaceTeam,
} from '../services/workspaceService.js';

export const workspacesRouter = Router();

function getFrontendOrigin(reqOrigin?: string): string {
  if (reqOrigin && /^https?:\/\//i.test(reqOrigin)) return reqOrigin.replace(/\/$/, '');
  return env.frontendUrl.split(',')[0]?.trim().replace(/\/$/, '') || 'http://localhost:5173';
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
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to create workspace');
  }
});

workspacesRouter.post('/workspaces/join', async (req, res) => {
  const { inviteCode, name, email, password, role } = req.body || {};
  if (!inviteCode || !email || !String(email).includes('@') || !password || String(password).length < 4) {
    return res.status(400).json({
      status: 'error',
      message: 'Invite code, valid email, and password (min 4 chars) are required.',
    });
  }
  try {
    const result = await joinWorkspaceByInviteCode({
      inviteCode: String(inviteCode),
      name: String(name || ''),
      email: String(email),
      password: String(password),
      role: String(role || 'DEVELOPER'),
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to join workspace');
  }
});

workspacesRouter.post('/auth/login', (req, res, next) => {
  const { email, password, workspaceId } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ status: 'error', message: 'Email and password are required.' });
  }
  try {
    const result = loginWorkspaceAccount({
      email: String(email),
      password: String(password),
      workspaceId: workspaceId ? String(workspaceId) : undefined,
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    return res.json({ status: 'success', ...result });
  } catch (err) {
    // 401 = not a self-serve workspace account: defer to the IAM credential login (usersRouter).
    if ((err as any)?.statusCode === 401) return next();
    return sendErr(res, err, 'Authentication failed');
  }
});

workspacesRouter.get('/workspaces/current', (req, res) => {
  const workspaceId = String(req.query.workspaceId || '').trim();
  const email = String(req.query.email || '').trim();
  if (!workspaceId || !email) {
    return res.status(400).json({ status: 'error', message: 'workspaceId and email query parameters are required.' });
  }
  const state = getWorkspaceStateForMember(workspaceId, email, getFrontendOrigin(req.headers.origin));
  if (!state) {
    return res.status(404).json({ status: 'error', message: 'Workspace membership not found.' });
  }
  return res.json({ status: 'success', ...state });
});

workspacesRouter.post('/workspaces/:id/invite-code', (req, res) => {
  const actorEmail = String(req.body?.actorEmail || '').trim();
  if (!actorEmail) {
    return res.status(400).json({ status: 'error', message: 'actorEmail is required.' });
  }
  try {
    const workspace = rotateWorkspaceInvite(req.params.id, actorEmail, getFrontendOrigin(req.headers.origin));
    return res.json({ status: 'success', workspace });
  } catch (err) {
    return sendErr(res, err, 'Unable to rotate workspace invite code');
  }
});

workspacesRouter.post('/workspaces/:id/invite', async (req, res) => {
  const { actorEmail, email, name, role, customNote } = req.body || {};
  if (!actorEmail || !email || !String(email).includes('@')) {
    return res.status(400).json({ status: 'error', message: 'actorEmail and a valid recipient email are required.' });
  }
  try {
    const result = await inviteToWorkspace({
      workspaceId: req.params.id,
      actorEmail: String(actorEmail),
      recipientEmail: String(email),
      recipientName: name ? String(name) : undefined,
      role: String(role || 'DEVELOPER'),
      customNote: customNote ? String(customNote) : undefined,
      frontendOrigin: getFrontendOrigin(req.headers.origin),
    });
    return res.status(201).json({ status: 'success', ...result });
  } catch (err) {
    return sendErr(res, err, 'Failed to send workspace invite');
  }
});

workspacesRouter.patch('/workspaces/:id/member-role', async (req, res) => {
  const { actorEmail, role } = req.body || {};
  if (!actorEmail || !role) {
    return res.status(400).json({ status: 'error', message: 'actorEmail and role are required.' });
  }
  try {
    const result = await updateMemberFunctionalRole({
      workspaceId: req.params.id,
      actorEmail: String(actorEmail),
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

workspacesRouter.post('/workspaces/:id/teams', (req, res) => {
  const { actorEmail, name, department, domain, memberEmails } = req.body || {};
  if (!actorEmail || !name) {
    return res.status(400).json({ status: 'error', message: 'actorEmail and team name are required.' });
  }
  try {
    const data = upsertWorkspaceTeam({
      workspaceId: req.params.id,
      actorEmail: String(actorEmail),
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

workspacesRouter.patch('/workspaces/:id/domain', (req, res) => {
  const { actorEmail, domain } = req.body || {};
  if (!actorEmail || !domain) {
    return res.status(400).json({ status: 'error', message: 'actorEmail and domain are required.' });
  }
  try {
    const data = updateWorkspaceDomain({
      workspaceId: req.params.id,
      actorEmail: String(actorEmail),
      domain: String(domain),
    });
    return res.json({ status: 'success', ...data });
  } catch (err) {
    return sendErr(res, err, 'Failed to update workspace domain');
  }
});
