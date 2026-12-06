import { Request, Response, Router } from 'express';
import { env } from '../config/env.js';
import { DataService, getSupabaseClient, GOVERNING_ORG_ID, resolveRequestOrgId } from '../services/dataService.js';
import { renderQuestOEmailTemplate, sendEmail } from '../services/mailService.js';
import {
  ALL_PERMISSIONS,
  computeEffectivePermissions,
  DEFAULT_ROLE_PERMISSIONS,
  generateTempPassword,
  hashPassword,
  PERMISSION_LABELS,
  sanitizePermissionsList,
  sanitizeWorkspaceUser,
  signAuthToken,
  validatePasswordStrength,
  verifyAuthToken,
  verifyPassword,
} from '../services/userAuthService.js';
import {
  ensureWorkspaceInviteForIamUser,
  getWorkspaceTeamDirectory,
  isWorkspaceCreator,
  mayChangePermissions,
  PERMISSION_GRANT_DENIED,
  permissionsChanged,
  removeWorkspaceMember,
  syncWorkspaceMembership,
} from '../services/workspaceService.js';
import { PermissionKey, store, WorkspaceUserRecord } from '../store/memoryStore.js';
import { isValidEmail } from '../utils/security.js';
import { DeviceSessionService, resolveDeviceIdFromRequest } from '../services/deviceSessionService.js';

export const usersRouter = Router();

const ALLOWED_TENANT_ROLES = new Set([
  'CEO', 'CTO', 'CMO', 'CBO', 'HR',
  'TEAM_LEAD', 'DEVELOPER', 'MARKETER', 'OTHER', 'ENGINEER', 'INTERN', 'TRIAL_CANDIDATE',
]);
const HIERARCHY_ROLES = new Set(['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR']);
const ALLOWED_ALL_ROLES = new Set(['SUPER_ADMIN', ...ALLOWED_TENANT_ROLES]);

function isRecordCreator(record: Pick<WorkspaceUserRecord, 'email' | 'orgId' | 'isCreator'>, fallbackOrgId?: string): boolean {
  return Boolean(record.isCreator) || isWorkspaceCreator(record.orgId || fallbackOrgId, record.email);
}

function sanitizeWithCreator(record: WorkspaceUserRecord, fallbackOrgId?: string) {
  return sanitizeWorkspaceUser({
    ...record,
    isCreator: isRecordCreator(record, fallbackOrgId),
  });
}

function getFrontendOrigin(req: Request): string {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (origin && /^https?:\/\//i.test(origin)) return origin.replace(/\/$/, '');
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
  if (referer && /^https?:\/\//i.test(referer)) {
    try {
      return new URL(referer).origin.replace(/\/$/, '');
    } catch {
      /* ignore malformed referer */
    }
  }
  return env.frontendUrl.split(',')[0]?.trim().replace(/\/$/, '') || 'http://localhost:5173';
}

interface IamCaller {
  authorized: boolean;
  statusCode: number;
  email: string;
  role: string;
  orgId: string;
  isCreator: boolean;
  reason?: string;
}

async function resolveIamCaller(req: Request, targetOrgId?: string): Promise<IamCaller> {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  if (bearer) {
    const payload = verifyAuthToken(bearer);
    if (!payload) {
      return { authorized: false, statusCode: 401, email: '', role: '', orgId: '', isCreator: false, reason: 'Invalid or expired session token.' };
    }
    const dbUser = await DataService.getWorkspaceUserByEmail(payload.email, targetOrgId || payload.orgId);
    if (dbUser) {
      const creator = isRecordCreator(dbUser, targetOrgId || dbUser.orgId);
      if (dbUser.status === 'Suspended') {
        return { authorized: false, statusCode: 403, email: dbUser.email, role: dbUser.role, orgId: dbUser.orgId, isCreator: creator, reason: 'Your account is suspended.' };
      }
      const perms = computeEffectivePermissions(dbUser.role, dbUser.permissionGrants, dbUser.permissionRevokes, creator);
      const isHierarchy = HIERARCHY_ROLES.has(dbUser.role) || creator;
      const canManage = isHierarchy && (dbUser.role === 'SUPER_ADMIN' || creator || perms.includes('manage_users'));
      const scopedOrg = targetOrgId || dbUser.orgId || '';
      const orgMatch =
        dbUser.role === 'SUPER_ADMIN' ||
        (Boolean(scopedOrg) && (!dbUser.orgId || dbUser.orgId.toLowerCase() === scopedOrg.toLowerCase()));
      return {
        authorized: canManage && orgMatch,
        statusCode: canManage && orgMatch ? 200 : 403,
        email: dbUser.email,
        role: dbUser.role,
        orgId: scopedOrg,
        isCreator: creator,
        reason: !isHierarchy
          ? 'Administration is restricted to Hierarchy leadership.'
          : !canManage
          ? 'User management permission required.'
          : !orgMatch
          ? 'Cross-organization access denied.'
          : undefined,
      };
    }
    const effectiveFallbackOrg = targetOrgId || payload.orgId || '';
    const creator = isWorkspaceCreator(effectiveFallbackOrg, payload.email);
    const perms = computeEffectivePermissions(payload.role, [], [], creator);
    const isAdmin = payload.role === 'SUPER_ADMIN' || creator || perms.includes('manage_users');
    const orgMatch =
      payload.role === 'SUPER_ADMIN' ||
      (Boolean(effectiveFallbackOrg) && (!payload.orgId || payload.orgId.toLowerCase() === effectiveFallbackOrg.toLowerCase()));
    return {
      authorized: isAdmin && orgMatch,
      statusCode: isAdmin && orgMatch ? 200 : 403,
      email: payload.email,
      role: payload.role,
      orgId: effectiveFallbackOrg,
      isCreator: creator,
      reason: !isAdmin ? 'Workspace Creator or delegated User Management permission required.' : !orgMatch ? 'Cross-organization access denied.' : undefined,
    };
  }

  // Require signed Bearer JWT — never accept unauthenticated header spoofing.
  return {
    authorized: false,
    statusCode: 401,
    email: '',
    role: '',
    orgId: targetOrgId || '',
    isCreator: false,
    reason: 'Sign-in required.',
  };
}

/** Granting/revoking permissions and acting on Hierarchy members belongs to the Workspace Creator alone. */
function callerCanDelegate(caller: IamCaller): boolean {
  return caller.isCreator || caller.role === 'SUPER_ADMIN';
}

const ONLY_CREATOR_FOR_HIERARCHY =
  'Only the Workspace Creator can add, change, suspend, reset or remove Hierarchy members (CEO, CTO, CMO, CBO, HR).';

async function resolveCompanyName(orgId: string): Promise<string> {
  if (!orgId || orgId === GOVERNING_ORG_ID) return 'Questo Global HQ';
  const orgs = await DataService.getOrgs();
  const match = orgs.find((o) => o.id === orgId);
  return match?.name || 'QuestO Organization';
}

async function syncTeamDirectoryUser(user: WorkspaceUserRecord): Promise<void> {
  const initials =
    user.name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'QU';

  await DataService.upsertTeamProfile({
    email: user.email,
    orgId: user.orgId,
    name: user.name,
    role: user.role,
    title: user.position || user.role.replace('_', ' '),
    department: user.department || 'Engineering',
    reportsTo: '',
    totalXp: 0,
    level: 1,
    streakDays: 0,
    tasksCompleted: 0,
    deliveryReliability: 100,
    avatarColor:
      user.role === 'CEO'
        ? 'from-amber-500 to-orange-600'
        : user.role === 'CTO'
        ? 'from-indigo-500 to-violet-600'
        : user.role === 'TRIAL_CANDIDATE'
        ? 'from-amber-500 to-orange-600'
        : 'from-indigo-500 to-purple-600',
    initials,
    joinedAt: (user.invitedAt || new Date().toISOString()).split('T')[0].split(' ')[0],
    status: user.status === 'Suspended' ? 'Inactive' : 'Active',
  });
}

async function recordIamAudit(
  action: string,
  severity: 'INFO' | 'WARN' | 'CRITICAL',
  caller: IamCaller,
  targetEmail: string,
  orgId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  await DataService.recordSecurityEvent({
    id: `iam-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    createdAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
    category: severity === 'WARN' || action === 'USER_REMOVED' ? 'SECURITY' : 'AUTH',
    action,
    severity,
    actorEmail: caller.email || 'org-admin@questo.app',
    actorName: caller.email || 'Organizational Head',
    actorRole: caller.role || 'CEO',
    companyId: orgId || GOVERNING_ORG_ID,
    route: '/app/users',
    method: 'iam-control-plane',
    ipAddress: 'server',
    userAgent: 'QuestO IAM',
    metadata: {
      targetEmail,
      orgId: orgId || GOVERNING_ORG_ID,
      ...(metadata || {}),
    },
  });
}

async function countActiveAdmins(orgId: string): Promise<WorkspaceUserRecord[]> {
  const users = await DataService.getWorkspaceUsers(orgId || undefined);
  return users.filter((u) => {
    const creator = isRecordCreator(u, orgId);
    return (
      u.status !== 'Suspended' &&
      computeEffectivePermissions(u.role, u.permissionGrants, u.permissionRevokes, creator).includes('manage_users')
    );
  });
}

/* ─── 1. Enterprise Credential Login & Password Rotation ────── */
usersRouter.get('/auth/session', async (req: Request, res: Response) => {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return res.status(401).json({ status: 'error', message: 'Missing session token.' });
  }
  const payload = verifyAuthToken(bearer);
  if (!payload) {
    return res.status(401).json({ status: 'error', message: 'Invalid or expired session token.' });
  }
  const explicitDeviceId = typeof req.headers['x-questo-device-id'] === 'string' ? req.headers['x-questo-device-id'].trim() : '';
  if (explicitDeviceId) {
    const devices = await DeviceSessionService.getUserDevices(payload.email, payload.orgId !== GOVERNING_ORG_ID ? payload.orgId : undefined);
    const match = devices.find((d) => d.deviceId === explicitDeviceId);
    if (match?.status === 'revoked') {
      return res.status(401).json({ status: 'error', code: 'DEVICE_REVOKED', message: 'This device session has been signed out.' });
    }
  }
  return res.json({
    status: 'success',
    valid: true,
    email: payload.email,
    role: payload.role,
    orgId: payload.orgId,
  });
});

usersRouter.post('/auth/login', async (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ status: 'error', message: 'Valid email and password are required.' });
  }

  const rootAdminPw = process.env.SUPER_ADMIN_PASSWORD || 'demo';
  if (email === 'admin@questo.app' && password === rootAdminPw) {
    const token = signAuthToken({ email: 'admin@questo.app', role: 'SUPER_ADMIN', orgId: GOVERNING_ORG_ID });
    await DeviceSessionService.recordSignIn(req, {
      email: 'admin@questo.app',
      orgId: GOVERNING_ORG_ID,
      deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : resolveDeviceIdFromRequest(req),
    }).catch(() => {});
    return res.json({
      status: 'success',
      token,
      user: {
        id: 'dev-superadmin',
        email: 'admin@questo.app',
        name: 'Vikram Singhania',
        role: 'SUPER_ADMIN',
        position: 'Governing Organization Root Admin',
        department: 'Platform Governance',
        companyId: GOVERNING_ORG_ID,
        companyName: 'Questo Global HQ',
        isCreator: false,
        permissions: [...ALL_PERMISSIONS],
        mustChangePassword: false,
        avatarColor: 'from-rose-500 to-amber-600',
        initials: 'VS',
      },
    });
  }

  let record = await DataService.getWorkspaceUserByEmail(email);
  let authenticatedViaSupabase = false;
  if (!record || !record.passwordHash || !verifyPassword(password, record.passwordHash)) {
    const sbAuth = await DataService.verifySupabasePassword(email, password);
    if (sbAuth.verified && sbAuth.user) {
      authenticatedViaSupabase = true;
      const team = await DataService.getTeam();
      const tm = team.find((m) => m.email.toLowerCase() === email);
      const meta = (sbAuth.user.user_metadata || {}) as Record<string, any>;
      const resolvedOrg = String(tm?.orgId || record?.orgId || meta.orgId || '').trim();
      const resolvedRole = String(tm?.role || record?.role || meta.role || 'ENGINEER').trim().toUpperCase();
      const resolvedName = String(tm?.name || record?.name || meta.name || email.split('@')[0]).trim();
      record = {
        email,
        orgId: resolvedOrg,
        name: resolvedName,
        position: String(tm?.title || record?.position || meta.position || resolvedRole.replace('_', ' ')),
        department: String(tm?.department || record?.department || meta.department || 'Engineering'),
        role: resolvedRole,
        permissionGrants: record?.permissionGrants || [],
        permissionRevokes: record?.permissionRevokes || [],
        passwordHash: hashPassword(password),
        mustChangePassword: record ? record.mustChangePassword : false,
        isCreator: record?.isCreator,
        status: record?.status === 'Suspended' ? 'Suspended' : 'Active',
        invitedBy: record?.invitedBy || 'supabase-auth',
        invitedAt: record?.invitedAt || tm?.joinedAt || new Date().toISOString().replace('T', ' ').substring(0, 19),
        lastLoginAt: record?.lastLoginAt || '',
      };
    } else {
      return res.status(401).json({ status: 'error', message: 'Invalid workspace email or password.' });
    }
  }

  if (record.status === 'Suspended') {
    return res.status(403).json({
      status: 'error',
      message: 'Your account has been suspended by your Organizational Head. Contact your administrator.',
    });
  }

  if (record.orgId) {
    const orgs = await DataService.getOrgs();
    const org = orgs.find((o) => o.id === record.orgId);
    if (org && org.status === 'SUSPENDED') {
      return res.status(403).json({
        status: 'error',
        message: 'Your organization workspace is currently suspended.',
      });
    }
  }

  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const updatedRecord: WorkspaceUserRecord = {
    ...record,
    status: record.status === 'Invited' ? 'Active' : record.status,
    lastLoginAt: nowStr,
  };
  await DataService.upsertWorkspaceUser(updatedRecord, authenticatedViaSupabase ? password : undefined);

  const companyName = await resolveCompanyName(updatedRecord.orgId);
  const creator = isRecordCreator(updatedRecord);
  const permissions = computeEffectivePermissions(
    updatedRecord.role,
    updatedRecord.permissionGrants,
    updatedRecord.permissionRevokes,
    creator
  );
  const token = signAuthToken({
    email: updatedRecord.email,
    role: updatedRecord.role,
    orgId: updatedRecord.orgId || GOVERNING_ORG_ID,
  });

  await DeviceSessionService.recordSignIn(req, {
    email: updatedRecord.email,
    orgId: updatedRecord.orgId || GOVERNING_ORG_ID,
    deviceId: typeof req.body?.deviceId === 'string' ? req.body.deviceId : undefined,
  }).catch(() => {});

  await DataService.recordSecurityEvent({
    id: `auth-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    createdAt: nowStr,
    category: 'AUTH',
    action: 'USER_LOGIN',
    severity: 'INFO',
    actorEmail: updatedRecord.email,
    actorName: updatedRecord.name,
    actorRole: updatedRecord.role,
    companyId: updatedRecord.orgId || GOVERNING_ORG_ID,
    route: '/login',
    method: 'iam-scrypt-password',
    ipAddress: String(req.socket.remoteAddress || '').replace('::ffff:', ''),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
    metadata: { companyName, mustChangePassword: updatedRecord.mustChangePassword },
  });

  const initials =
    updatedRecord.name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'QU';

  return res.json({
    status: 'success',
    token,
    user: {
      id: `usr-${updatedRecord.email}`,
      email: updatedRecord.email,
      name: updatedRecord.name,
      role: updatedRecord.role,
      position: updatedRecord.position || updatedRecord.role.replace('_', ' '),
      department: updatedRecord.department,
      companyId: updatedRecord.orgId || GOVERNING_ORG_ID,
      companyName,
      isCreator: creator,
      permissions,
      mustChangePassword: updatedRecord.mustChangePassword,
      avatarColor:
        updatedRecord.role === 'CEO'
          ? 'from-amber-500 to-orange-600'
          : updatedRecord.role === 'CTO'
          ? 'from-indigo-500 to-violet-600'
          : 'from-indigo-500 to-purple-600',
      initials,
    },
  });
});

usersRouter.post('/auth/change-password', async (req: Request, res: Response) => {
  const { currentPassword, newPassword } = req.body || {};
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const tokenPayload = bearer ? verifyAuthToken(bearer) : null;

  const email = String(tokenPayload?.email || req.body?.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    return res.status(401).json({ status: 'error', message: 'Valid authenticated session is required.' });
  }

  const record = await DataService.getWorkspaceUserByEmail(email);
  if (!record) {
    return res.status(404).json({ status: 'error', message: 'User account not found.' });
  }

  // Require either a valid bearer session token OR matching currentPassword
  const hasValidToken = Boolean(tokenPayload && tokenPayload.email === record.email);
  const hasValidCurrentPw = typeof currentPassword === 'string' && verifyPassword(currentPassword, record.passwordHash);
  if (!hasValidToken && !hasValidCurrentPw) {
    return res.status(401).json({ status: 'error', message: 'Current password is incorrect.' });
  }
  if (typeof currentPassword === 'string' && currentPassword && !hasValidCurrentPw) {
    return res.status(401).json({ status: 'error', message: 'Current password is incorrect.' });
  }

  const strengthError = validatePasswordStrength(String(newPassword || ''));
  if (strengthError) {
    return res.status(400).json({ status: 'error', message: strengthError });
  }

  const nextHash = hashPassword(String(newPassword));
  const updated: WorkspaceUserRecord = {
    ...record,
    passwordHash: nextHash,
    mustChangePassword: false,
    status: record.status === 'Invited' ? 'Active' : record.status,
  };
  await DataService.upsertWorkspaceUser(updated, String(newPassword));

  await recordIamAudit(
    'PASSWORD_ROTATED',
    'INFO',
    { authorized: true, statusCode: 200, email: updated.email, role: updated.role, orgId: updated.orgId, isCreator: isRecordCreator(updated) },
    updated.email,
    updated.orgId
  );

  return res.json({ status: 'success', user: sanitizeWithCreator(updated) });
});

/* ─── 2. User Management & RBAC Directory (Org Head) ───────── */
usersRouter.get('/users', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req) || '';
  const caller = await resolveIamCaller(req, orgId);
  if (!caller.authorized) {
    return res.status(caller.statusCode || 403).json({ status: 'error', message: caller.reason || 'Forbidden' });
  }

  const [users, teamMembers, securityEvents] = await Promise.all([
    DataService.getWorkspaceUsers(orgId || undefined),
    getWorkspaceTeamDirectory(orgId || undefined),
    DataService.getSecurityEvents(250),
  ]);

  // Include legacy team_members who don't yet have a workspace_users row
  const knownEmails = new Set(users.map((u) => u.email.toLowerCase()));
  const merged = [...users];
  for (const m of teamMembers) {
    const cleanEmail = String(m.email || '').trim().toLowerCase();
    if (!cleanEmail || knownEmails.has(cleanEmail)) continue;
    merged.push({
      email: cleanEmail,
      orgId: m.orgId || orgId,
      name: m.name,
      position: m.title || m.role.replace('_', ' '),
      department: m.department || 'Engineering',
      role: String(m.role || 'ENGINEER').toUpperCase(),
      permissionGrants: [],
      permissionRevokes: [],
      passwordHash: '',
      mustChangePassword: false,
      status: m.status === 'Inactive' ? 'Suspended' : 'Active',
      invitedBy: 'directory-sync',
      invitedAt: m.joinedAt || '',
      lastLoginAt: '',
    });
  }

  const IAM_AUDIT_ACTIONS = new Set([
    'USER_INVITED',
    'CREDENTIALS_RESET',
    'PERMISSIONS_UPDATED',
    'USER_SUSPENDED',
    'USER_REACTIVATED',
    'USER_REMOVED',
    'PASSWORD_ROTATED',
    'USER_LOGIN',
  ]);

  const scopedAudit = securityEvents
    .filter(
      (ev) =>
        (IAM_AUDIT_ACTIONS.has(ev.action) || ev.route === '/app/users') &&
        (!orgId || ev.companyId === orgId || !ev.companyId)
    )
    .slice(0, 200)
    .map((ev) => ({
      id: ev.id,
      timestamp: ev.createdAt,
      actor: ev.actorEmail || ev.actorName || 'system@questo.app',
      category: ev.category,
      severity: ev.severity,
      action: ev.action,
      target: String(ev.metadata?.targetEmail || ev.actorEmail || ev.route || orgId || 'workspace'),
      region: ev.ipAddress || ev.companyId || 'server',
      outcome: ev.severity === 'CRITICAL' ? 'BLOCKED' : ev.severity === 'WARN' ? 'FLAGGED' : 'SUCCESS',
      metadata: {
        actorRole: ev.actorRole,
        actorName: ev.actorName,
        companyId: ev.companyId,
        route: ev.route,
        method: ev.method,
        ipAddress: ev.ipAddress,
        ...(ev.metadata || {}),
      },
    }));

  return res.json({
    status: 'success',
    users: merged.map((u) => sanitizeWithCreator(u, orgId)),
    auditEvents: scopedAudit,
    availablePermissions: ALL_PERMISSIONS,
  });
});

usersRouter.post('/users/invite', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req) || '';
  const caller = await resolveIamCaller(req, orgId);
  if (!caller.authorized) {
    return res.status(caller.statusCode || 403).json({ status: 'error', message: caller.reason || 'Forbidden' });
  }

  const { name, email, role, position, department, permissionGrants, permissionRevokes, customNote } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim() || cleanEmail.split('@')[0];

  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ status: 'error', message: 'A valid corporate email address is required.' });
  }

  const requestedRole = String(role || 'ENGINEER').trim().toUpperCase();
  if (!ALLOWED_ALL_ROLES.has(requestedRole)) {
    return res.status(400).json({ status: 'error', message: `Unsupported role: ${requestedRole}` });
  }
  if (requestedRole === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
    return res.status(403).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can assign SUPER_ADMIN clearance.',
    });
  }

  const existing = await DataService.getWorkspaceUserByEmail(cleanEmail);
  if (existing && (!orgId || existing.orgId === orgId)) {
    return res.status(409).json({
      status: 'error',
      message: `A user with email ${cleanEmail} already exists in this organization. Edit their permissions or reset credentials instead.`,
    });
  }

  const grants = sanitizePermissionsList(permissionGrants);
  const revokes = sanitizePermissionsList(permissionRevokes);
  const effectivePermissions = computeEffectivePermissions(requestedRole, grants, revokes);
  if (!callerCanDelegate(caller)) {
    if (HIERARCHY_ROLES.has(requestedRole)) {
      return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
    }
  }
  if (
    !mayChangePermissions({
      callerRole: caller.role,
      callerIsCreator: caller.isCreator,
      callerCanManage: caller.authorized,
      targetRole: requestedRole,
      changed: permissionsChanged(DEFAULT_ROLE_PERMISSIONS[requestedRole] || [], effectivePermissions),
    })
  ) {
    return res.status(403).json({ status: 'error', message: PERMISSION_GRANT_DENIED });
  }
  const tempPassword = generateTempPassword(16);
  const passwordHash = hashPassword(tempPassword);
  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const cleanPosition = String(position || '').trim() || requestedRole.replace('_', ' ');
  const cleanDept = String(department || 'Engineering').trim();

  const newUser: WorkspaceUserRecord = {
    email: cleanEmail,
    orgId,
    name: cleanName,
    position: cleanPosition,
    department: cleanDept,
    role: requestedRole,
    permissionGrants: grants,
    permissionRevokes: revokes,
    passwordHash,
    mustChangePassword: true,
    status: 'Invited',
    invitedBy: caller.email,
    invitedAt: nowStr,
    lastLoginAt: '',
  };

  await DataService.upsertWorkspaceUser(newUser, tempPassword);
  await syncTeamDirectoryUser(newUser);

  const companyName = await resolveCompanyName(orgId);
  const readablePerms = effectivePermissions.map((p) => PERMISSION_LABELS[p] || p);
  let workspaceInvite: { inviteCode: string; inviteLink: string } | undefined;
  try {
    workspaceInvite = await ensureWorkspaceInviteForIamUser({
      orgId,
      actorEmail: caller.email,
      targetEmail: cleanEmail,
      targetName: cleanName,
      role: requestedRole,
      frontendOrigin: getFrontendOrigin(req),
    });
  } catch {
    workspaceInvite = undefined;
  }

  const rendered = renderQuestOEmailTemplate('user_credentials_invite', {
    name: cleanName,
    email: cleanEmail,
    role: requestedRole,
    position: cleanPosition,
    department: cleanDept,
    companyName,
    tempPassword,
    inviteCode: workspaceInvite?.inviteCode,
    inviteLink: workspaceInvite?.inviteLink,
    permissions: readablePerms,
    customNote: String(customNote || '').trim(),
  });

  const mailResult = await sendEmail({
    to: [cleanEmail],
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  });

  if (mailResult.sent) {
    store.integrationSignals.unshift({
      id: `sig-iam-${Date.now()}`,
      provider: 'mail',
      kind: 'webhook',
      title: `Provisioned & Emailed ${cleanName}`,
      summary: `Sent onboarding credentials (${requestedRole} · ${cleanPosition}) to ${cleanEmail}.`,
      author: mailResult.from,
      timestamp: nowStr,
      severity: 'info',
    });
    if (store.integrationSignals.length > 50) store.integrationSignals.length = 50;
  }

  await recordIamAudit('USER_INVITED', 'INFO', caller, cleanEmail, orgId, {
    role: requestedRole,
    position: cleanPosition,
    department: cleanDept,
    effectivePermissions,
    emailSent: mailResult.sent,
  });

  return res.status(201).json({
    status: mailResult.sent ? 'success' : 'partial',
    user: sanitizeWithCreator(newUser, orgId),
    temporaryPassword: tempPassword,
    inviteCode: workspaceInvite?.inviteCode,
    inviteLink: workspaceInvite?.inviteLink,
    emailSent: mailResult.sent,
    from: mailResult.from,
    emailError: mailResult.error,
  });
});

usersRouter.patch('/users/:email/permissions', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req) || '';
  const caller = await resolveIamCaller(req, orgId);
  if (!caller.authorized) {
    return res.status(caller.statusCode || 403).json({ status: 'error', message: caller.reason || 'Forbidden' });
  }

  const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
  let existing = await DataService.getWorkspaceUserByEmail(targetEmail, orgId || undefined);

  // Hydrate from unified org directory if user is in org via team/tasks/events without a workspace_users row
  if (!existing || (orgId && existing.orgId && existing.orgId !== orgId)) {
    const team = await getWorkspaceTeamDirectory(orgId || undefined);
    const m = team.find((t) => t.email.toLowerCase() === targetEmail);
    if (m) {
      existing = {
        email: targetEmail,
        orgId: m.orgId || orgId,
        name: m.name,
        position: m.title || m.role.replace('_', ' '),
        department: m.department || 'Engineering',
        role: String(m.role || 'ENGINEER').toUpperCase(),
        permissionGrants: existing?.orgId === orgId ? existing.permissionGrants : [],
        permissionRevokes: existing?.orgId === orgId ? existing.permissionRevokes : [],
        passwordHash: existing?.passwordHash || '',
        mustChangePassword: existing ? Boolean(existing.mustChangePassword) : false,
        status: m.status === 'Inactive' ? 'Suspended' : 'Active',
        invitedBy: caller.email,
        invitedAt: m.joinedAt || '',
        lastLoginAt: existing?.lastLoginAt || '',
      };
    }
  }

  if (!existing || (orgId && existing.orgId && existing.orgId !== orgId)) {
    return res.status(404).json({ status: 'error', message: 'User not found in this organization.' });
  }

  const targetIsCreator = isRecordCreator(existing, orgId);
  if (targetIsCreator && !caller.isCreator && caller.role !== 'SUPER_ADMIN') {
    return res.status(403).json({
      status: 'error',
      message: 'Only the Workspace Creator can modify Creator role or permissions.',
    });
  }

  const nextRole = req.body?.role ? String(req.body.role).trim().toUpperCase() : existing.role;
  if (!ALLOWED_ALL_ROLES.has(nextRole)) {
    return res.status(400).json({ status: 'error', message: `Unsupported role: ${nextRole}` });
  }
  if (nextRole === 'SUPER_ADMIN' && caller.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ status: 'error', message: 'Cannot escalate to SUPER_ADMIN.' });
  }

  const nextGrants: PermissionKey[] =
    req.body?.permissionGrants !== undefined
      ? sanitizePermissionsList(req.body.permissionGrants)
      : existing.permissionGrants;
  const nextRevokes: PermissionKey[] =
    req.body?.permissionRevokes !== undefined
      ? sanitizePermissionsList(req.body.permissionRevokes)
      : existing.permissionRevokes;

  const nextEffective = computeEffectivePermissions(nextRole, nextGrants, nextRevokes, targetIsCreator);
  const prevEffective = computeEffectivePermissions(
    existing.role,
    existing.permissionGrants,
    existing.permissionRevokes,
    targetIsCreator
  );
  if (!callerCanDelegate(caller)) {
    if (HIERARCHY_ROLES.has(existing.role) || (HIERARCHY_ROLES.has(nextRole) && nextRole !== existing.role)) {
      return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
    }
  }
  if (
    !mayChangePermissions({
      callerRole: caller.role,
      callerIsCreator: caller.isCreator,
      callerCanManage: caller.authorized,
      targetRole: nextRole,
      changed: permissionsChanged(prevEffective, nextEffective),
    })
  ) {
    return res.status(403).json({ status: 'error', message: PERMISSION_GRANT_DENIED });
  }
  const hadManage = prevEffective.includes('manage_users');
  const keepsManage = nextEffective.includes('manage_users');

  if (hadManage && !keepsManage) {
    if (caller.email && caller.email === targetEmail) {
      return res.status(400).json({
        status: 'error',
        message: 'Self-lockout protection: You cannot revoke User Management rights from yourself.',
      });
    }
    const admins = await countActiveAdmins(existing.orgId);
    if (admins.length <= 1) {
      return res.status(400).json({
        status: 'error',
        message: 'Last-admin protection: At least one active Organizational Head must retain User Management permissions.',
      });
    }
  }

  const updated: WorkspaceUserRecord = {
    ...existing,
    role: nextRole,
    position: typeof req.body?.position === 'string' && req.body.position.trim() ? req.body.position.trim() : existing.position,
    department:
      typeof req.body?.department === 'string' && req.body.department.trim()
        ? req.body.department.trim()
        : existing.department,
    permissionGrants: nextGrants,
    permissionRevokes: nextRevokes,
  };

  await DataService.upsertWorkspaceUser(updated);
  await syncTeamDirectoryUser(updated);
  await syncWorkspaceMembership(existing.orgId || orgId, targetEmail, 'role', updated.role);

  await recordIamAudit('PERMISSIONS_UPDATED', 'INFO', caller, targetEmail, existing.orgId, {
    prevRole: existing.role,
    nextRole: updated.role,
    position: updated.position,
    effectivePermissions: nextEffective,
  });

  return res.json({ status: 'success', user: sanitizeWithCreator(updated, orgId) });
});

usersRouter.patch('/users/:email/status', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req) || '';
  const caller = await resolveIamCaller(req, orgId);
  if (!caller.authorized) {
    return res.status(caller.statusCode || 403).json({ status: 'error', message: caller.reason || 'Forbidden' });
  }

  const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
  const nextStatus = String(req.body?.status || '').trim();
  if (nextStatus !== 'Active' && nextStatus !== 'Suspended') {
    return res.status(400).json({ status: 'error', message: 'Status must be Active or Suspended.' });
  }

  let existing = await DataService.getWorkspaceUserByEmail(targetEmail, orgId || undefined);
  if (!existing || (orgId && existing.orgId && existing.orgId !== orgId)) {
    const team = await getWorkspaceTeamDirectory(orgId || undefined);
    const m = team.find((t) => t.email.toLowerCase() === targetEmail);
    if (m) {
      existing = {
        email: targetEmail,
        orgId: m.orgId || orgId,
        name: m.name,
        position: m.title || m.role.replace('_', ' '),
        department: m.department || 'Engineering',
        role: String(m.role || 'ENGINEER').toUpperCase(),
        permissionGrants: [],
        permissionRevokes: [],
        passwordHash: existing?.passwordHash || '',
        mustChangePassword: existing ? Boolean(existing.mustChangePassword) : false,
        status: m.status === 'Inactive' ? 'Suspended' : 'Active',
        invitedBy: caller.email,
        invitedAt: m.joinedAt || '',
        lastLoginAt: existing?.lastLoginAt || '',
      };
    }
  }
  if (!existing || (orgId && existing.orgId && existing.orgId !== orgId)) {
    return res.status(404).json({ status: 'error', message: 'User not found in this organization.' });
  }

  if (HIERARCHY_ROLES.has(existing.role) && !callerCanDelegate(caller)) {
    return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
  }

  if (nextStatus === 'Suspended') {
    if (isRecordCreator(existing, orgId)) {
      return res.status(403).json({ status: 'error', message: 'Workspace Creator account cannot be suspended.' });
    }
    if (caller.email && caller.email === targetEmail) {
      return res.status(400).json({ status: 'error', message: 'You cannot suspend your own active account.' });
    }
    const admins = await countActiveAdmins(existing.orgId);
    const isAdmin = computeEffectivePermissions(
      existing.role,
      existing.permissionGrants,
      existing.permissionRevokes,
      isRecordCreator(existing, orgId)
    ).includes('manage_users');
    if (isAdmin && admins.length <= 1) {
      return res.status(400).json({ status: 'error', message: 'Cannot suspend the last active Organizational Head.' });
    }
  }

  const updated: WorkspaceUserRecord = { ...existing, status: nextStatus };
  await DataService.upsertWorkspaceUser(updated);
  await syncTeamDirectoryUser(updated);
  await syncWorkspaceMembership(existing.orgId || orgId, targetEmail, 'role', updated.role);

  await recordIamAudit(
    nextStatus === 'Suspended' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
    nextStatus === 'Suspended' ? 'WARN' : 'INFO',
    caller,
    targetEmail,
    existing.orgId
  );

  return res.json({ status: 'success', user: sanitizeWithCreator(updated, orgId) });
});

usersRouter.post('/users/:email/reset-credentials', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req) || '';
  const caller = await resolveIamCaller(req, orgId);
  if (!caller.authorized) {
    return res.status(caller.statusCode || 403).json({ status: 'error', message: caller.reason || 'Forbidden' });
  }

  const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
  let existing = await DataService.getWorkspaceUserByEmail(targetEmail, orgId || undefined);
  if (!existing || (orgId && existing.orgId && existing.orgId !== orgId)) {
    const team = await getWorkspaceTeamDirectory(orgId || undefined);
    const m = team.find((t) => t.email.toLowerCase() === targetEmail);
    if (m) {
      existing = {
        email: targetEmail,
        orgId: m.orgId || orgId,
        name: m.name,
        position: m.title || m.role.replace('_', ' '),
        department: m.department || 'Engineering',
        role: String(m.role || 'ENGINEER').toUpperCase(),
        permissionGrants: [],
        permissionRevokes: [],
        passwordHash: '',
        mustChangePassword: true,
        status: m.status === 'Inactive' ? 'Suspended' : 'Active',
        invitedBy: caller.email,
        invitedAt: m.joinedAt || '',
        lastLoginAt: '',
      };
    }
  }
  if (!existing || (orgId && existing.orgId && existing.orgId !== orgId)) {
    return res.status(404).json({ status: 'error', message: 'User not found in this organization.' });
  }
  if (isRecordCreator(existing, orgId) && !caller.isCreator && caller.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ status: 'error', message: "Only the Workspace Creator can reset the Creator's credentials." });
  }
  if (HIERARCHY_ROLES.has(existing.role) && !callerCanDelegate(caller)) {
    return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
  }

  const tempPassword = generateTempPassword(16);
  const updated: WorkspaceUserRecord = {
    ...existing,
    passwordHash: hashPassword(tempPassword),
    mustChangePassword: true,
    status: existing.status === 'Suspended' ? 'Suspended' : 'Invited',
  };
  await DataService.upsertWorkspaceUser(updated, tempPassword);

  const companyName = await resolveCompanyName(updated.orgId);
  const creator = isRecordCreator(updated, orgId);
  const effectivePermissions = computeEffectivePermissions(
    updated.role,
    updated.permissionGrants,
    updated.permissionRevokes,
    creator
  );
  let workspaceInvite: { inviteCode: string; inviteLink: string } | undefined;
  try {
    workspaceInvite = await ensureWorkspaceInviteForIamUser({
      orgId: updated.orgId || orgId,
      actorEmail: caller.email,
      targetEmail: updated.email,
      targetName: updated.name,
      role: updated.role,
      frontendOrigin: getFrontendOrigin(req),
    });
  } catch {
    workspaceInvite = undefined;
  }

  const rendered = renderQuestOEmailTemplate('credentials_reset', {
    name: updated.name,
    email: updated.email,
    role: updated.role,
    position: updated.position,
    department: updated.department,
    companyName,
    tempPassword,
    inviteCode: workspaceInvite?.inviteCode,
    inviteLink: workspaceInvite?.inviteLink,
    permissions: effectivePermissions.map((p) => PERMISSION_LABELS[p] || p),
  });

  const mailResult = await sendEmail({
    to: [updated.email],
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  });

  await recordIamAudit('CREDENTIALS_RESET', 'WARN', caller, updated.email, updated.orgId, {
    emailSent: mailResult.sent,
  });

  return res.json({
    status: mailResult.sent ? 'success' : 'partial',
    user: sanitizeWithCreator(updated, orgId),
    temporaryPassword: tempPassword,
    inviteCode: workspaceInvite?.inviteCode,
    inviteLink: workspaceInvite?.inviteLink,
    emailSent: mailResult.sent,
    from: mailResult.from,
    emailError: mailResult.error,
  });
});

usersRouter.delete('/users/:email', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req) || '';
  const caller = await resolveIamCaller(req, orgId);
  if (!caller.authorized) {
    return res.status(caller.statusCode || 403).json({ status: 'error', message: caller.reason || 'Forbidden' });
  }

  const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
  if (caller.email && caller.email === targetEmail) {
    return res.status(400).json({ status: 'error', message: 'Self-lockout protection: You cannot remove your own account.' });
  }

  const existing = await DataService.getWorkspaceUserByEmail(targetEmail, orgId || undefined);
  if (existing && (!orgId || !existing.orgId || existing.orgId === orgId)) {
    if (isRecordCreator(existing, orgId)) {
      return res.status(403).json({ status: 'error', message: 'Workspace Creator account cannot be deleted.' });
    }
    if (HIERARCHY_ROLES.has(existing.role) && !callerCanDelegate(caller)) {
      return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
    }
    const admins = await countActiveAdmins(existing.orgId);
    const isAdmin = computeEffectivePermissions(
      existing.role,
      existing.permissionGrants,
      existing.permissionRevokes,
      isRecordCreator(existing, orgId)
    ).includes('manage_users');
    if (isAdmin && admins.length <= 1 && (await DataService.getWorkspaceUsers(existing.orgId || undefined)).length > 1) {
      return res.status(400).json({ status: 'error', message: 'Last-admin protection: Cannot remove the last active Organizational Head.' });
    }
  }

  const inDirectory = orgId
    ? (await getWorkspaceTeamDirectory(orgId)).some((m) => m.email.toLowerCase() === targetEmail)
    : false;
  const leftRoster = removeWorkspaceMember(orgId || existing?.orgId, targetEmail);
  await syncWorkspaceMembership(orgId || existing?.orgId, targetEmail, 'remove');
  const removedWorkspace = await DataService.removeWorkspaceUser(targetEmail, orgId || undefined);
  const removedTeam = await DataService.removeTeamMember(targetEmail, orgId || undefined);
  if (inDirectory && orgId) {
    DataService.markMemberRemovedFromOrg(orgId, targetEmail);
  }

  if (!removedWorkspace && !removedTeam && !leftRoster && !inDirectory) {
    return res.status(404).json({ status: 'error', message: 'User not found in this organization.' });
  }

  await recordIamAudit('USER_REMOVED', 'WARN', caller, targetEmail, orgId);
  return res.json({ status: 'success', email: targetEmail });
});
