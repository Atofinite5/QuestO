import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { store } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import {
  ALL_PERMISSIONS,
  computeEffectivePermissions,
  generateTempPassword,
  signAuthToken,
  signScopedToken,
  verifyScopedToken,
} from './userAuthService.js';
import { sendEmail, isMailConfigured, getMailSenderAddress, renderQuestOEmailTemplate } from './mailService.js';
import { PermissionKey } from '../store/memoryStore.js';

export const HIERARCHY_ROLES = new Set(['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR']);
export const FUNCTIONAL_ROLES = new Set(['DEVELOPER', 'MARKETER', 'OTHER']);

export type HierarchyRole = 'SUPER_ADMIN' | 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
export type FunctionalRole = 'DEVELOPER' | 'MARKETER' | 'OTHER';

export interface WorkspaceMemberEntry {
  email: string;
  name: string;
  role: string;
  department: string;
  joinedAt: string;
  invitedBy?: string;
}

export interface WorkspaceInviteEntry {
  inviteId: string;
  email: string;
  name: string;
  role: string;
  code: string;
  createdBy: string;
  createdAt: string;
  status: 'Pending' | 'Accepted';
}

export interface WorkspaceTeamGroup {
  teamId: string;
  name: string;
  department: string;
  domain?: string;
  leadEmail?: string;
  memberEmails: string[];
  kind: 'track' | 'custom';
  createdAt?: string;
}

export interface WorkspaceRecord {
  workspaceId: string;
  name: string;
  slug: string;
  domain?: string;
  inviteCode: string;
  ownerEmail: string;
  ownerName: string;
  ownerRole: HierarchyRole;
  createdAt: string;
  members: WorkspaceMemberEntry[];
  invites: WorkspaceInviteEntry[];
  teams?: WorkspaceTeamGroup[];
}

interface StoredUserAccount {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  workspaceIds: string[];
  defaultWorkspaceId: string;
  createdAt: string;
}

interface PersistedWorkspaceDb {
  users: StoredUserAccount[];
  workspaces: WorkspaceRecord[];
}

const PERSIST_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.questo-workspaces.json'
);

let db: PersistedWorkspaceDb = { users: [], workspaces: [] };

function loadDb(): void {
  try {
    if (fs.existsSync(PERSIST_FILE)) {
      const raw = JSON.parse(fs.readFileSync(PERSIST_FILE, 'utf8'));
      if (raw && Array.isArray(raw.users) && Array.isArray(raw.workspaces)) {
        db = raw;
      }
    }
  } catch {
    db = { users: [], workspaces: [] };
  }
}

function saveDb(): void {
  try {
    fs.writeFileSync(PERSIST_FILE, JSON.stringify(db, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* ignore in read-only environments */
  }
}

loadDb();

export function isHierarchyRole(role?: string): boolean {
  return HIERARCHY_ROLES.has(String(role || '').toUpperCase());
}

export function isFunctionalRole(role?: string): boolean {
  return FUNCTIONAL_ROLES.has(String(role || '').toUpperCase());
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, keyHex] = String(stored || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function makeInviteCode(): string {
  const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
  const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `QST-${partA}-${partB}`;
}

function makeSlug(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || `workspace-${crypto.randomBytes(2).toString('hex')}`;
}

const PUBLIC_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
]);

function deriveDomainFromEmail(email: string, fallbackSlug?: string): string {
  const part = String(email || '').split('@')[1]?.trim().toLowerCase() || '';
  if (part && !PUBLIC_WEBMAIL_DOMAINS.has(part)) return part;
  return fallbackSlug ? `${fallbackSlug}.questo.sbs` : 'workspace.local';
}

function departmentForRole(role: string): string {
  switch (role.toUpperCase()) {
    case 'CTO':
    case 'DEVELOPER':
    case 'ENGINEER':
      return 'Engineering';
    case 'CMO':
    case 'MARKETER':
      return 'Marketing';
    case 'CBO':
      return 'Business & Growth';
    case 'HR':
      return 'People & HR';
    case 'CEO':
      return 'Executive';
    default:
      return 'Operations';
  }
}

function titleForRole(role: string): string {
  switch (role.toUpperCase()) {
    case 'CEO':
      return 'Founder / CEO';
    case 'CTO':
      return 'Chief Technology Officer';
    case 'CMO':
      return 'Chief Marketing Officer';
    case 'CBO':
      return 'Chief Business Officer';
    case 'HR':
      return 'HR & People Lead';
    case 'DEVELOPER':
      return 'Developer';
    case 'MARKETER':
      return 'Marketer';
    case 'OTHER':
      return 'Team Member';
    default:
      return role;
  }
}

function buildPublicUser(
  acc: StoredUserAccount,
  ws: WorkspaceRecord,
  member: WorkspaceMemberEntry,
  permissions: PermissionKey[],
  mustChangePassword = false
) {
  const isCreator = ws.ownerEmail.toLowerCase() === acc.email.toLowerCase();
  return {
    id: acc.id,
    email: acc.email,
    name: member.name || acc.name,
    role: member.role,
    companyId: ws.workspaceId,
    companyName: ws.name,
    isCreator,
    permissions,
    mustChangePassword,
    avatarColor: isHierarchyRole(member.role) ? 'from-indigo-500 to-violet-600' : 'from-emerald-500 to-teal-600',
    initials:
      (member.name || acc.name)
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'QU',
  };
}

export function isWorkspaceCreator(workspaceId?: string, email?: string): boolean {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  if (workspaceId) {
    const ws = db.workspaces.find((w) => w.workspaceId === workspaceId);
    return Boolean(ws && ws.ownerEmail.toLowerCase() === cleanEmail);
  }
  return db.workspaces.some((w) => w.ownerEmail.toLowerCase() === cleanEmail);
}

async function resolveMemberPermissions(ws: WorkspaceRecord, member: WorkspaceMemberEntry): Promise<{
  permissions: PermissionKey[];
  mustChangePassword: boolean;
  isCreator: boolean;
}> {
  const emailLow = member.email.toLowerCase();
  const isCreator = ws.ownerEmail.toLowerCase() === emailLow;
  const iam = await DataService.getWorkspaceUserByEmail(emailLow);
  const perms = computeEffectivePermissions(
    iam?.role || member.role,
    iam?.permissionGrants || [],
    iam?.permissionRevokes || [],
    isCreator || Boolean(iam?.isCreator)
  );
  return {
    permissions: perms,
    mustChangePassword: Boolean(iam?.mustChangePassword),
    isCreator,
  };
}

async function canMemberManageWorkspace(ws: WorkspaceRecord, actorEmail: string): Promise<boolean> {
  const emailLow = actorEmail.trim().toLowerCase();
  if (ws.ownerEmail.toLowerCase() === emailLow) return true;
  const iam = await DataService.getWorkspaceUserByEmail(emailLow);
  if (iam && (iam.isCreator || iam.role === 'SUPER_ADMIN')) return true;
  const member = ws.members.find((m) => m.email.toLowerCase() === emailLow);
  if (!member && !iam) return false;
  const perms = computeEffectivePermissions(
    iam?.role || member?.role || '',
    iam?.permissionGrants || [],
    iam?.permissionRevokes || [],
    Boolean(iam?.isCreator)
  );
  return perms.includes('manage_users');
}

function sanitizeWorkspaceView(
  ws: WorkspaceRecord,
  requesterRole: string,
  frontendOrigin: string,
  canSeeInvites?: boolean
) {
  const exec = typeof canSeeInvites === 'boolean' ? canSeeInvites : isHierarchyRole(requesterRole);
  return {
    workspaceId: ws.workspaceId,
    name: ws.name,
    slug: ws.slug,
    ownerEmail: ws.ownerEmail,
    ownerName: ws.ownerName,
    ownerRole: ws.ownerRole,
    createdAt: ws.createdAt,
    memberCount: ws.members.length,
    members: ws.members,
    // Invite code, join link, and pending invites are ONLY exposed to Workspace Creator / manage_users holders
    inviteCode: exec ? ws.inviteCode : undefined,
    inviteLink: exec ? `${frontendOrigin.replace(/\/$/, '')}/login?invite=${encodeURIComponent(ws.inviteCode)}` : undefined,
    invites: exec ? ws.invites : undefined,
  };
}

async function syncMemberToTeam(member: WorkspaceMemberEntry, managerEmail?: string): Promise<void> {
  const initials =
    member.name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'QM';
  await DataService.upsertTeamMember({
    email: member.email,
    name: member.name,
    role: member.role,
    title: titleForRole(member.role),
    department: member.department,
    reportsTo: managerEmail || '',
    totalXp: 0,
    level: 1,
    streakDays: 0,
    tasksCompleted: 0,
    deliveryReliability: 100,
    avatarColor: isHierarchyRole(member.role) ? 'from-indigo-500 to-violet-600' : 'from-cyan-500 to-blue-600',
    initials,
    joinedAt: member.joinedAt.slice(0, 10),
    status: 'Active',
  });
}

export async function createWorkspaceWithOwner(params: {
  name: string;
  email: string;
  password: string;
  workspaceName: string;
  role: string;
  frontendOrigin: string;
}) {
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim() || email.split('@')[0];
  const workspaceName = params.workspaceName.trim();
  const role = params.role.trim().toUpperCase();

  if (!isHierarchyRole(role) || role === 'SUPER_ADMIN') {
    const err = new Error('Only Executive / Hierarchy roles (CEO, CTO, CMO, CBO, HR) can create a company workspace.');
    (err as any).statusCode = 403;
    throw err;
  }

  let acc = db.users.find((u) => u.email.toLowerCase() === email);
  if (acc) {
    if (!verifyPassword(params.password, acc.passwordHash)) {
      const err = new Error('An account with this email already exists. Enter its valid password to create another workspace.');
      (err as any).statusCode = 401;
      throw err;
    }
  } else {
    acc = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email,
      name,
      passwordHash: hashPassword(params.password),
      workspaceIds: [],
      defaultWorkspaceId: '',
      createdAt: new Date().toISOString(),
    };
    db.users.push(acc);
  }

  const nowIso = new Date().toISOString();
  const workspaceId = `WS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const inviteCode = makeInviteCode();

  const ownerMember: WorkspaceMemberEntry = {
    email,
    name,
    role,
    department: departmentForRole(role),
    joinedAt: nowIso.slice(0, 10),
  };

  const ws: WorkspaceRecord = {
    workspaceId,
    name: workspaceName,
    slug: `${makeSlug(workspaceName)}-${crypto.randomBytes(2).toString('hex')}`,
    domain: deriveDomainFromEmail(email, makeSlug(workspaceName)),
    inviteCode,
    ownerEmail: email,
    ownerName: name,
    ownerRole: role as HierarchyRole,
    createdAt: nowIso,
    members: [ownerMember],
    invites: [],
    teams: [],
  };

  db.workspaces.unshift(ws);
  acc.workspaceIds.push(workspaceId);
  acc.defaultWorkspaceId = workspaceId;
  saveDb();

  await DataService.createOrg({
    id: workspaceId,
    name: workspaceName,
    slug: ws.slug,
    status: 'ACTIVE',
    plan: 'Enterprise 2.0',
    currency: 'USD',
    memberCount: 1,
    aiTokensUsed: '0',
    createdAt: nowIso.slice(0, 10),
    region: 'ap-south-1',
  });
  await syncMemberToTeam(ownerMember);

  const creatorPerms = [...ALL_PERMISSIONS];
  const nowStr = nowIso.replace('T', ' ').substring(0, 19);
  await DataService.upsertWorkspaceUser({
    email,
    orgId: workspaceId,
    name,
    position: titleForRole(role),
    department: ownerMember.department,
    role,
    permissionGrants: creatorPerms,
    permissionRevokes: [],
    passwordHash: acc.passwordHash,
    mustChangePassword: false,
    isCreator: true,
    status: 'Active',
    invitedBy: email,
    invitedAt: nowStr,
    lastLoginAt: nowStr,
  });

  const token = signAuthToken({ email, role, orgId: workspaceId });
  return {
    token,
    user: buildPublicUser(acc, ws, ownerMember, creatorPerms, false),
    workspace: sanitizeWorkspaceView(ws, role, params.frontendOrigin, true),
  };
}

export async function joinWorkspaceByInviteCode(params: {
  inviteCode: string;
  name: string;
  email: string;
  password: string;
  role: string;
  frontendOrigin: string;
}) {
  const code = params.inviteCode.trim().toUpperCase();
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim() || email.split('@')[0];
  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();

  if (isHierarchyRole(requestedRole)) {
    const err = new Error('Hierarchy roles (CEO, CTO, CMO, CBO, HR) cannot be self-assigned when joining via invite.');
    (err as any).statusCode = 403;
    throw err;
  }
  if (!isFunctionalRole(requestedRole)) {
    const err = new Error('Role must be DEVELOPER, MARKETER, or OTHER when joining a workspace.');
    (err as any).statusCode = 400;
    throw err;
  }

  const ws = db.workspaces.find(
    (w) =>
      w.inviteCode.toUpperCase() === code ||
      w.invites.some((inv) => inv.code.toUpperCase() === code && (!inv.email || inv.email.toLowerCase() === email))
  );
  if (!ws) {
    const err = new Error('Invalid or expired workspace invite code.');
    (err as any).statusCode = 404;
    throw err;
  }

  let acc = db.users.find((u) => u.email.toLowerCase() === email);
  if (acc) {
    if (!verifyPassword(params.password, acc.passwordHash)) {
      const err = new Error('Account already exists. Please provide your valid account password.');
      (err as any).statusCode = 401;
      throw err;
    }
  } else {
    acc = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email,
      name,
      passwordHash: hashPassword(params.password),
      workspaceIds: [],
      defaultWorkspaceId: ws.workspaceId,
      createdAt: new Date().toISOString(),
    };
    db.users.push(acc);
  }

  const matchingInvite = ws.invites.find((inv) => inv.email.toLowerCase() === email || inv.code.toUpperCase() === code);
  const existingMember = ws.members.find((m) => m.email.toLowerCase() === email);
  let member: WorkspaceMemberEntry;

  if (existingMember) {
    if (!isHierarchyRole(existingMember.role)) {
      existingMember.role = requestedRole;
      existingMember.department = departmentForRole(requestedRole);
    }
    member = existingMember;
  } else {
    member = {
      email,
      name,
      role: requestedRole,
      department: departmentForRole(requestedRole),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: matchingInvite?.createdBy || ws.ownerEmail,
    };
    ws.members.push(member);
  }

  if (matchingInvite && matchingInvite.email.toLowerCase() === email) {
    matchingInvite.status = 'Accepted';
  }

  if (!acc.workspaceIds.includes(ws.workspaceId)) {
    acc.workspaceIds.push(ws.workspaceId);
  }
  acc.defaultWorkspaceId = ws.workspaceId;
  saveDb();

  await DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
  await syncMemberToTeam(member, ws.ownerEmail);

  const existingIam = await DataService.getWorkspaceUserByEmail(email);
  const resolved = await resolveMemberPermissions(ws, member);
  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  await DataService.upsertWorkspaceUser({
    email,
    orgId: ws.workspaceId,
    name: member.name,
    position: existingIam?.position || titleForRole(member.role),
    department: member.department,
    role: member.role,
    permissionGrants: existingIam?.permissionGrants || [],
    permissionRevokes: existingIam?.permissionRevokes || [],
    passwordHash: acc.passwordHash,
    mustChangePassword: false,
    isCreator: resolved.isCreator,
    status: 'Active',
    invitedBy: existingIam?.invitedBy || member.invitedBy || ws.ownerEmail,
    invitedAt: existingIam?.invitedAt || nowStr,
    lastLoginAt: nowStr,
  });

  const token = signAuthToken({ email, role: member.role, orgId: ws.workspaceId });
  return {
    token,
    user: buildPublicUser(acc, ws, member, resolved.permissions, false),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin, resolved.permissions.includes('manage_users')),
  };
}

export async function loginWorkspaceAccount(params: {
  email: string;
  password: string;
  workspaceId?: string;
  frontendOrigin: string;
}) {
  const email = params.email.trim().toLowerCase();
  const acc = db.users.find((u) => u.email.toLowerCase() === email);
  const iam = await DataService.getWorkspaceUserByEmail(email);

  const validLocalPw = acc ? verifyPassword(params.password, acc.passwordHash) : false;
  const validIamPw = iam?.passwordHash ? verifyPassword(params.password, iam.passwordHash) : false;

  if (!validLocalPw && !validIamPw) {
    const err = new Error('Invalid email or password.');
    (err as any).statusCode = 401;
    throw err;
  }

  if (iam?.status === 'Suspended') {
    const err = new Error('Your account has been suspended by your Organizational Head.');
    (err as any).statusCode = 403;
    throw err;
  }

  const targetWsId = params.workspaceId || acc?.defaultWorkspaceId || acc?.workspaceIds[0] || iam?.orgId;
  const ws =
    db.workspaces.find((w) => w.workspaceId === targetWsId) ||
    db.workspaces.find((w) => w.members.some((m) => m.email.toLowerCase() === email));
  if (!ws) {
    const err = new Error('No workspace membership found for this user. Create a workspace or join with an invite code.');
    (err as any).statusCode = 403;
    throw err;
  }

  let member = ws.members.find((m) => m.email.toLowerCase() === email);
  if (!member && iam) {
    member = {
      email,
      name: iam.name,
      role: iam.role,
      department: iam.department,
      joinedAt: (iam.invitedAt || new Date().toISOString()).slice(0, 10),
      invitedBy: iam.invitedBy || ws.ownerEmail,
    };
    ws.members.push(member);
    saveDb();
  }
  if (!member) {
    const err = new Error('User is not an active member of the requested workspace.');
    (err as any).statusCode = 403;
    throw err;
  }

  if (iam && iam.role) {
    member.role = iam.role;
    member.department = iam.department || departmentForRole(iam.role);
  }

  const safeAcc: StoredUserAccount =
    acc || {
      id: `usr-${email}`,
      email,
      name: member.name,
      passwordHash: iam?.passwordHash || '',
      workspaceIds: [ws.workspaceId],
      defaultWorkspaceId: ws.workspaceId,
      createdAt: new Date().toISOString(),
    };

  if (iam && iam.status === 'Invited') {
    await DataService.upsertWorkspaceUser({
      ...iam,
      status: 'Active',
      lastLoginAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
    });
  }

  const resolved = await resolveMemberPermissions(ws, member);
  const token = signAuthToken({ email, role: member.role, orgId: ws.workspaceId });
  return {
    token,
    user: buildPublicUser(safeAcc, ws, member, resolved.permissions, resolved.mustChangePassword),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin, resolved.permissions.includes('manage_users')),
  };
}

export async function getWorkspaceStateForMember(workspaceId: string, requesterEmail: string, frontendOrigin: string) {
  const ws = db.workspaces.find((w) => w.workspaceId === workspaceId);
  if (!ws) return null;
  const email = requesterEmail.trim().toLowerCase();
  const member = ws.members.find((m) => m.email.toLowerCase() === email);
  if (!member) return null;
  const canManage = await canMemberManageWorkspace(ws, email);
  return {
    workspace: sanitizeWorkspaceView(ws, member.role, frontendOrigin, canManage),
    role: member.role,
  };
}

export async function rotateWorkspaceInvite(workspaceId: string, actorEmail: string, frontendOrigin: string) {
  const ws = db.workspaces.find((w) => w.workspaceId === workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }
  const allowed = await canMemberManageWorkspace(ws, actorEmail);
  if (!allowed) {
    const err = new Error('Only the Workspace Creator or a user delegated User Administration rights can generate or rotate invite codes.');
    (err as any).statusCode = 403;
    throw err;
  }
  const actor = ws.members.find((m) => m.email.toLowerCase() === actorEmail.trim().toLowerCase());
  ws.inviteCode = makeInviteCode();
  saveDb();
  return sanitizeWorkspaceView(ws, actor?.role || 'CTO', frontendOrigin, true);
}

export async function ensureWorkspaceInviteForIamUser(params: {
  orgId: string;
  actorEmail: string;
  targetEmail: string;
  targetName: string;
  role: string;
  frontendOrigin: string;
}): Promise<{ inviteCode: string; inviteLink: string }> {
  const orgId = params.orgId.trim();
  const targetEmail = params.targetEmail.trim().toLowerCase();
  let ws = db.workspaces.find((w) => w.workspaceId === orgId) || db.workspaces[0];

  if (!ws && orgId) {
    const orgs = await DataService.getOrgs();
    const org = orgs.find((o) => o.id === orgId);
    const nowIso = new Date().toISOString();
    ws = {
      workspaceId: orgId,
      name: org?.name || 'QuestO Workspace',
      slug: org?.slug || makeSlug(org?.name || 'questo'),
      domain: deriveDomainFromEmail(params.actorEmail, 'questo'),
      inviteCode: makeInviteCode(),
      ownerEmail: params.actorEmail.trim().toLowerCase(),
      ownerName: params.actorEmail.split('@')[0],
      ownerRole: 'CTO',
      createdAt: org?.createdAt || nowIso,
      members: [],
      invites: [],
      teams: [],
    };
    db.workspaces.unshift(ws);
  }

  if (!ws) {
    return {
      inviteCode: '',
      inviteLink: `${params.frontendOrigin.replace(/\/$/, '')}/login`,
    };
  }

  const inv: WorkspaceInviteEntry = {
    inviteId: `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    email: targetEmail,
    name: params.targetName,
    role: params.role.toUpperCase(),
    code: ws.inviteCode,
    createdBy: params.actorEmail.trim().toLowerCase(),
    createdAt: new Date().toISOString(),
    status: 'Pending',
  };
  ws.invites.unshift(inv);
  if (ws.invites.length > 100) ws.invites.length = 100;

  if (!ws.members.some((m) => m.email.toLowerCase() === targetEmail)) {
    ws.members.push({
      email: targetEmail,
      name: params.targetName,
      role: params.role.toUpperCase(),
      department: departmentForRole(params.role),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: params.actorEmail.trim().toLowerCase(),
    });
  }
  saveDb();

  return {
    inviteCode: ws.inviteCode,
    inviteLink: `${params.frontendOrigin.replace(/\/$/, '')}/login?invite=${encodeURIComponent(ws.inviteCode)}&email=${encodeURIComponent(targetEmail)}`,
  };
}

export async function inviteToWorkspace(params: {
  workspaceId: string;
  actorEmail: string;
  recipientEmail: string;
  recipientName?: string;
  role: string;
  permissionGrants?: PermissionKey[];
  customNote?: string;
  frontendOrigin: string;
}) {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }

  const actorLow = params.actorEmail.trim().toLowerCase();
  const actor = ws.members.find((m) => m.email.toLowerCase() === actorLow);
  const allowed = await canMemberManageWorkspace(ws, actorLow);
  if (!actor || !allowed) {
    const err = new Error('Only the Workspace Creator or an executive delegated User Administration permission can send workspace invites.');
    (err as any).statusCode = 403;
    throw err;
  }

  const targetEmail = params.recipientEmail.trim().toLowerCase();
  const targetName = String(params.recipientName || '').trim() || targetEmail.split('@')[0];
  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();

  if (requestedRole === 'SUPER_ADMIN') {
    const err = new Error('SUPER_ADMIN cannot be assigned via tenant workspace invite.');
    (err as any).statusCode = 403;
    throw err;
  }

  const tempPassword = generateTempPassword(16);
  const pwHash = hashPassword(tempPassword);
  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const grants = params.permissionGrants || [];

  let acc = db.users.find((u) => u.email.toLowerCase() === targetEmail);
  if (!acc) {
    acc = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email: targetEmail,
      name: targetName,
      passwordHash: pwHash,
      workspaceIds: [ws.workspaceId],
      defaultWorkspaceId: ws.workspaceId,
      createdAt: new Date().toISOString(),
    };
    db.users.push(acc);
  } else if (!acc.workspaceIds.includes(ws.workspaceId)) {
    acc.workspaceIds.push(ws.workspaceId);
  }

  if (!ws.members.some((m) => m.email.toLowerCase() === targetEmail)) {
    ws.members.push({
      email: targetEmail,
      name: targetName,
      role: requestedRole,
      department: departmentForRole(requestedRole),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: actor.email,
    });
  }

  const invite: WorkspaceInviteEntry = {
    inviteId: `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    email: targetEmail,
    name: targetName,
    role: requestedRole,
    code: ws.inviteCode,
    createdBy: actor.email,
    createdAt: new Date().toISOString(),
    status: 'Pending',
  };
  ws.invites.unshift(invite);
  if (ws.invites.length > 100) ws.invites.length = 100;
  saveDb();

  await DataService.upsertWorkspaceUser({
    email: targetEmail,
    orgId: ws.workspaceId,
    name: targetName,
    position: titleForRole(requestedRole),
    department: departmentForRole(requestedRole),
    role: requestedRole,
    permissionGrants: grants,
    permissionRevokes: [],
    passwordHash: pwHash,
    mustChangePassword: true,
    isCreator: false,
    status: 'Invited',
    invitedBy: actor.email,
    invitedAt: nowStr,
    lastLoginAt: '',
  });
  await DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
  await syncMemberToTeam(
    ws.members.find((m) => m.email.toLowerCase() === targetEmail)!,
    ws.ownerEmail
  );

  const joinLink = `${params.frontendOrigin.replace(/\/$/, '')}/login?invite=${encodeURIComponent(ws.inviteCode)}&email=${encodeURIComponent(targetEmail)}`;
  let emailSent = false;
  let emailFrom = getMailSenderAddress();
  let emailError: string | undefined;

  if (isMailConfigured()) {
    const rendered = renderQuestOEmailTemplate('user_credentials_invite', {
      name: targetName,
      email: targetEmail,
      role: requestedRole,
      position: titleForRole(requestedRole),
      department: departmentForRole(requestedRole),
      companyName: ws.name,
      tempPassword,
      inviteCode: ws.inviteCode,
      inviteLink: joinLink,
      customNote: params.customNote || '',
    });
    const sent = await sendEmail({
      to: [targetEmail],
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    emailSent = sent.sent;
    emailFrom = sent.from;
    emailError = sent.error;
  } else {
    emailError = 'Mail provider is not configured; share the invite code, temporary password, or join link manually.';
  }

  return {
    invite,
    inviteCode: ws.inviteCode,
    inviteLink: joinLink,
    temporaryPassword: tempPassword,
    emailSent,
    from: emailFrom,
    emailError,
    workspace: sanitizeWorkspaceView(ws, actor.role, params.frontendOrigin, true),
  };
}

export async function updateMemberFunctionalRole(params: {
  workspaceId: string;
  actorEmail: string;
  nextRole: string;
  frontendOrigin: string;
}) {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }

  const email = params.actorEmail.trim().toLowerCase();
  const member = ws.members.find((m) => m.email.toLowerCase() === email);
  const acc = db.users.find((u) => u.email.toLowerCase() === email);
  if (!member || !acc) {
    const err = new Error('User is not a member of this workspace.');
    (err as any).statusCode = 404;
    throw err;
  }

  const nextRole = params.nextRole.trim().toUpperCase();
  if (isHierarchyRole(nextRole)) {
    const err = new Error('Members cannot self-elevate to Hierarchy Leadership roles (CEO, CTO, CMO, CBO, HR, SUPER_ADMIN).');
    (err as any).statusCode = 403;
    throw err;
  }
  if (!isFunctionalRole(nextRole)) {
    const err = new Error('Role can only be switched between DEVELOPER, MARKETER, or OTHER.');
    (err as any).statusCode = 400;
    throw err;
  }
  if (isHierarchyRole(member.role)) {
    const err = new Error('Executive hierarchy accounts keep their leadership role.');
    (err as any).statusCode = 403;
    throw err;
  }

  member.role = nextRole;
  member.department = departmentForRole(nextRole);
  saveDb();

  await syncMemberToTeam(member, ws.ownerEmail);
  const resolved = await resolveMemberPermissions(ws, member);
  const token = signAuthToken({ email, role: member.role, orgId: ws.workspaceId });

  return {
    token,
    user: buildPublicUser(acc, ws, member, resolved.permissions, resolved.mustChangePassword),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin, resolved.permissions.includes('manage_users')),
  };
}

export function getAllWorkspaceDirectoryEntries(workspaceId?: string): Array<{ name: string; email: string; role: string }> {
  const list = workspaceId
    ? db.workspaces.filter((w) => w.workspaceId === workspaceId)
    : db.workspaces;
  const byEmail = new Map<string, { name: string; email: string; role: string }>();
  for (const ws of list) {
    for (const m of ws.members) {
      byEmail.set(m.email.toLowerCase(), {
        name: m.name,
        email: m.email,
        role: m.role,
      });
    }
  }
  return Array.from(byEmail.values());
}

export function listWorkspaceTeams(workspaceId?: string): {
  domain: string;
  teams: WorkspaceTeamGroup[];
} {
  const ws = workspaceId
    ? db.workspaces.find((w) => w.workspaceId === workspaceId)
    : db.workspaces[0];

  if (!ws) {
    return { domain: 'questo.sbs', teams: [] };
  }

  const resolvedDomain = ws.domain || deriveDomainFromEmail(ws.ownerEmail, ws.slug);
  const byDept = new Map<string, string[]>();

  for (const m of ws.members) {
    const dept = m.department || departmentForRole(m.role) || 'Operations';
    const arr = byDept.get(dept) || [];
    if (!arr.includes(m.email)) arr.push(m.email);
    byDept.set(dept, arr);
  }

  for (const iamUser of store.workspaceUsers) {
    if (iamUser.orgId !== ws.workspaceId || iamUser.status === 'Suspended') continue;
    const dept = iamUser.department || departmentForRole(iamUser.role) || 'Operations';
    const arr = byDept.get(dept) || [];
    if (!arr.includes(iamUser.email)) arr.push(iamUser.email);
    byDept.set(dept, arr);
  }

  // Group additional external domain teams if members share a distinct company domain
  const trackTeams: WorkspaceTeamGroup[] = Array.from(byDept.entries()).map(([dept, memberEmails]) => ({
    teamId: `dept-${dept.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name: dept,
    department: dept,
    domain: resolvedDomain,
    memberEmails,
    kind: 'track',
  }));

  const customTeams = (ws.teams || []).map((t) => ({
    ...t,
    domain: t.domain || resolvedDomain,
    kind: 'custom' as const,
  }));

  return {
    domain: resolvedDomain,
    teams: [...customTeams, ...trackTeams],
  };
}

export async function upsertWorkspaceTeam(params: {
  workspaceId: string;
  actorEmail: string;
  name: string;
  department?: string;
  domain?: string;
  memberEmails: string[];
}): Promise<{ domain: string; team: WorkspaceTeamGroup; teams: WorkspaceTeamGroup[] }> {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }
  const allowed = await canMemberManageWorkspace(ws, params.actorEmail);
  const actor = ws.members.find((m) => m.email.toLowerCase() === params.actorEmail.trim().toLowerCase());
  if (!actor || !allowed) {
    const err = new Error('Only Hierarchy Leadership with user/team permissions can manage teams.');
    (err as any).statusCode = 403;
    throw err;
  }

  const validEmails = new Set(ws.members.map((m) => m.email.toLowerCase()));
  const cleanMembers = Array.from(
    new Set(
      (params.memberEmails || [])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => validEmails.has(e))
    )
  );
  const cleanName = params.name.trim();
  if (!cleanName) {
    const err = new Error('Team name is required.');
    (err as any).statusCode = 400;
    throw err;
  }

  ws.teams = ws.teams || [];
  const existingIdx = ws.teams.findIndex((t) => t.name.toLowerCase() === cleanName.toLowerCase());
  const team: WorkspaceTeamGroup = {
    teamId: existingIdx >= 0 ? ws.teams[existingIdx].teamId : `team-${crypto.randomBytes(3).toString('hex')}`,
    name: cleanName,
    department: (params.department || cleanName).trim(),
    domain: (params.domain || ws.domain || deriveDomainFromEmail(ws.ownerEmail, ws.slug)).trim().toLowerCase(),
    leadEmail: actor.email,
    memberEmails: cleanMembers,
    kind: 'custom',
    createdAt: new Date().toISOString().slice(0, 10),
  };

  if (existingIdx >= 0) ws.teams[existingIdx] = team;
  else ws.teams.unshift(team);
  saveDb();

  const summary = listWorkspaceTeams(ws.workspaceId);
  return { domain: summary.domain, team, teams: summary.teams };
}

export async function updateWorkspaceDomain(params: {
  workspaceId: string;
  actorEmail: string;
  domain: string;
}) {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }
  const actor = ws.members.find((m) => m.email.toLowerCase() === params.actorEmail.trim().toLowerCase());
  const allowed = await canMemberManageWorkspace(ws, params.actorEmail);
  if (!actor || !allowed) {
    const err = new Error('Only Workspace Creator or delegated leadership can update the workspace domain.');
    (err as any).statusCode = 403;
    throw err;
  }
  const cleanDomain = params.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!cleanDomain || !cleanDomain.includes('.')) {
    const err = new Error('A valid company domain is required (e.g. acme.com).');
    (err as any).statusCode = 400;
    throw err;
  }
  ws.domain = cleanDomain;
  saveDb();
  return { domain: cleanDomain, workspace: sanitizeWorkspaceView(ws, actor.role, '') };
}

export function resolveTeamMemberEmails(workspaceId: string | undefined, targetTeams: string[]): {
  emails: string[];
  teamLabels: string[];
} {
  const { teams } = listWorkspaceTeams(workspaceId);
  const wanted = new Set(targetTeams.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const emails = new Set<string>();
  const teamLabels: string[] = [];

  for (const t of teams) {
    if (wanted.has(t.teamId.toLowerCase()) || wanted.has(t.name.toLowerCase())) {
      teamLabels.push(t.name);
      for (const e of t.memberEmails) emails.add(e.toLowerCase());
    }
  }
  return {
    emails: Array.from(emails),
    teamLabels,
  };
}

export async function joinOrLoginViaSlackOAuth(params: {
  companyId: string;
  teamId: string;
  teamName: string;
  connectedByEmail?: string;
  email: string;
  name: string;
  requestedRole?: string;
  frontendOrigin: string;
}) {
  const email = params.email.trim().toLowerCase();
  const displayName = params.name.trim() || email.split('@')[0];
  const requestedUpper = String(params.requestedRole || 'DEVELOPER').trim().toUpperCase();
  const safeRole = isFunctionalRole(requestedUpper) ? requestedUpper : 'DEVELOPER';

  if (!email || !email.includes('@')) {
    const err = new Error('Slack account did not return a verified email address.');
    (err as any).statusCode = 400;
    throw err;
  }

  const cleanCompanyId = params.companyId.trim();
  let ws = db.workspaces.find((w) => w.workspaceId === cleanCompanyId);
  if (!ws && params.connectedByEmail) {
    const ownerLow = params.connectedByEmail.trim().toLowerCase();
    ws = db.workspaces.find((w) => w.ownerEmail.toLowerCase() === ownerLow);
  }
  if (!ws && cleanCompanyId === 'default' && db.workspaces.length === 1) {
    ws = db.workspaces[0];
  }

  const orgs = await DataService.getOrgs();
  const matchedOrg =
    orgs.find((o) => o.id === (ws?.workspaceId || cleanCompanyId)) ||
    (cleanCompanyId === 'default' ? orgs[0] : undefined);

  const resolvedOrgId = ws?.workspaceId || matchedOrg?.id || (cleanCompanyId !== 'default' ? cleanCompanyId : 'questo-default-org');
  const resolvedOrgName = ws?.name || matchedOrg?.name || params.teamName || 'QuestO Organization';

  const existingIam = await DataService.getWorkspaceUserByEmail(email);
  if (existingIam && existingIam.status === 'Suspended') {
    const err = new Error('Your account has been suspended by your Organizational Head.');
    (err as any).statusCode = 403;
    throw err;
  }

  let finalRole = existingIam?.role || safeRole;

  let publicUser: ReturnType<typeof buildPublicUser> | null = null;
  let workspaceView: ReturnType<typeof sanitizeWorkspaceView> | null = null;

  if (ws) {
    let acc = db.users.find((u) => u.email.toLowerCase() === email);
    if (!acc) {
      acc = {
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        email,
        name: displayName,
        passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
        workspaceIds: [ws.workspaceId],
        defaultWorkspaceId: ws.workspaceId,
        createdAt: new Date().toISOString(),
      };
      db.users.push(acc);
    } else if (!acc.workspaceIds.includes(ws.workspaceId)) {
      acc.workspaceIds.push(ws.workspaceId);
    }

    let member = ws.members.find((m) => m.email.toLowerCase() === email);
    if (!member) {
      member = {
        email,
        name: displayName,
        role: finalRole,
        department: departmentForRole(finalRole),
        joinedAt: new Date().toISOString().slice(0, 10),
        invitedBy: `slack:${params.teamName || params.teamId}`,
      };
      ws.members.push(member);
    } else {
      finalRole = member.role;
    }

    acc.defaultWorkspaceId = ws.workspaceId;
    saveDb();
    await DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
    await syncMemberToTeam(member, ws.ownerEmail);

    const resolved = await resolveMemberPermissions(ws, member);
    publicUser = buildPublicUser(acc, ws, member, resolved.permissions, resolved.isCreator);
    workspaceView = sanitizeWorkspaceView(ws, member.role, params.frontendOrigin);
  } else {
    await DataService.upsertTeamMember({
      email,
      orgId: resolvedOrgId,
      name: displayName,
      role: finalRole,
      title: titleForRole(finalRole),
      department: departmentForRole(finalRole),
      reportsTo: '',
      totalXp: 0,
      level: 1,
      streakDays: 0,
      tasksCompleted: 0,
      deliveryReliability: 100,
      avatarColor: isHierarchyRole(finalRole) ? 'from-indigo-500 to-violet-600' : 'from-emerald-500 to-teal-600',
      initials:
        displayName
          .split(/\s+/)
          .map((p) => p[0])
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'QU',
      joinedAt: new Date().toISOString().slice(0, 10),
      status: 'Active',
    });
  }

  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const iamRecord = {
    email,
    orgId: resolvedOrgId,
    name: existingIam?.name || displayName,
    position: existingIam?.position || titleForRole(finalRole),
    department: existingIam?.department || departmentForRole(finalRole),
    role: finalRole,
    permissionGrants: existingIam?.permissionGrants || [],
    permissionRevokes: existingIam?.permissionRevokes || [],
    passwordHash: existingIam?.passwordHash || hashPassword(crypto.randomBytes(24).toString('hex')),
    mustChangePassword: false,
    status: 'Active' as const,
    invitedBy: existingIam?.invitedBy || `slack:${params.teamName || params.teamId}`,
    invitedAt: existingIam?.invitedAt || nowStr,
    lastLoginAt: nowStr,
  };
  await DataService.upsertWorkspaceUser(iamRecord);

  const permissions = computeEffectivePermissions(
    iamRecord.role,
    iamRecord.permissionGrants,
    iamRecord.permissionRevokes
  );
  const token = signAuthToken({
    email: iamRecord.email,
    role: iamRecord.role,
    orgId: resolvedOrgId,
  });

  await DataService.recordSecurityEvent({
    id: `slack-join-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    createdAt: nowStr,
    category: 'AUTH',
    action: 'SLACK_OAUTH_JOIN',
    severity: 'INFO',
    actorEmail: iamRecord.email,
    actorName: iamRecord.name,
    actorRole: iamRecord.role,
    companyId: resolvedOrgId,
    route: '/login',
    method: 'slack-oauth',
    ipAddress: 'server',
    userAgent: 'Slack OAuth',
    metadata: { teamId: params.teamId, teamName: params.teamName, orgName: resolvedOrgName },
  });

  const userPayload = publicUser
    ? publicUser
    : {
        id: `usr-${email}`,
        email: iamRecord.email,
        name: iamRecord.name,
        role: iamRecord.role,
        companyId: resolvedOrgId,
        companyName: resolvedOrgName,
        isCreator: Boolean(ws && ws.ownerEmail.toLowerCase() === email),
        permissions,
        mustChangePassword: false,
        avatarColor: isHierarchyRole(iamRecord.role) ? 'from-indigo-500 to-violet-600' : 'from-emerald-500 to-teal-600',
        initials:
          iamRecord.name
            .split(/\s+/)
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase() || 'QU',
      };

  return {
    user: userPayload,
    workspace: workspaceView,
    token,
  };
}

/* ─── Google OAuth2 Login & Workspace Onboarding ─────────────── */
interface GoogleHandoffEntry {
  result: { user: any; workspace: any; token: string };
  expiresAt: number;
}
const googleHandoffs = new Map<string, GoogleHandoffEntry>();

type GoogleOnboardingClaims = {
  kind: 'google_onboarding';
  email: string;
  name: string;
  picture?: string;
} & Record<string, unknown>;

export async function handleGoogleAuthCallback(params: {
  email: string;
  name: string;
  picture?: string;
  inviteCode?: string;
  frontendOrigin: string;
}): Promise<
  | { kind: 'session'; handoffCode: string }
  | { kind: 'onboarding'; onboardingToken: string; email: string; name: string }
> {
  const email = params.email.trim().toLowerCase();
  const displayName = params.name.trim() || email.split('@')[0];

  if (!email || !email.includes('@')) {
    const err = new Error('Google account did not return a verified email address.');
    (err as any).statusCode = 400;
    throw err;
  }

  const iam = await DataService.getWorkspaceUserByEmail(email);
  if (iam && iam.status === 'Suspended') {
    const err = new Error('Your account has been suspended by your Organizational Head.');
    (err as any).statusCode = 403;
    throw err;
  }

  const cleanInvite = String(params.inviteCode || '').trim().toUpperCase();
  let ws =
    (iam?.orgId ? db.workspaces.find((w) => w.workspaceId === iam.orgId) : undefined) ||
    db.workspaces.find((w) => w.members.some((m) => m.email.toLowerCase() === email)) ||
    db.workspaces.find((w) => w.invites.some((inv) => inv.email.toLowerCase() === email && inv.status === 'Pending')) ||
    (cleanInvite ? db.workspaces.find((w) => w.inviteCode.toUpperCase() === cleanInvite) : undefined);

  if (iam || ws) {
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const resolvedOrgId = ws?.workspaceId || iam?.orgId || 'questo-default-org';
    const pendingInvite = ws?.invites.find((inv) => inv.email.toLowerCase() === email);
    let member = ws?.members.find((m) => m.email.toLowerCase() === email);

    const role = String(iam?.role || member?.role || pendingInvite?.role || 'DEVELOPER').toUpperCase();
    const isCreator = Boolean(ws && ws.ownerEmail.toLowerCase() === email) || Boolean(iam?.isCreator);

    let acc = db.users.find((u) => u.email.toLowerCase() === email);
    if (!acc) {
      acc = {
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        email,
        name: iam?.name || displayName,
        passwordHash: iam?.passwordHash || hashPassword(crypto.randomBytes(24).toString('hex')),
        workspaceIds: ws ? [ws.workspaceId] : [],
        defaultWorkspaceId: resolvedOrgId,
        createdAt: new Date().toISOString(),
      };
      db.users.push(acc);
    } else if (ws && !acc.workspaceIds.includes(ws.workspaceId)) {
      acc.workspaceIds.push(ws.workspaceId);
    }

    if (ws) {
      if (!member) {
        member = {
          email,
          name: iam?.name || displayName,
          role,
          department: iam?.department || departmentForRole(role),
          joinedAt: new Date().toISOString().slice(0, 10),
          invitedBy: iam?.invitedBy || pendingInvite?.createdBy || ws.ownerEmail,
        };
        ws.members.push(member);
      } else {
        member.role = role;
      }
      if (pendingInvite) pendingInvite.status = 'Accepted';
      saveDb();
      await DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
      await syncMemberToTeam(member, ws.ownerEmail);
    }

    const updatedIam = {
      email,
      orgId: resolvedOrgId,
      name: iam?.name || displayName,
      position: iam?.position || titleForRole(role),
      department: iam?.department || departmentForRole(role),
      role,
      permissionGrants: iam?.permissionGrants || (isCreator ? [...ALL_PERMISSIONS] : []),
      permissionRevokes: iam?.permissionRevokes || [],
      passwordHash: iam?.passwordHash || acc.passwordHash,
      mustChangePassword: false,
      isCreator,
      status: 'Active' as const,
      invitedBy: iam?.invitedBy || pendingInvite?.createdBy || 'google-oauth',
      invitedAt: iam?.invitedAt || nowStr,
      lastLoginAt: nowStr,
    };
    await DataService.upsertWorkspaceUser(updatedIam);

    const permissions = computeEffectivePermissions(
      updatedIam.role,
      updatedIam.permissionGrants,
      updatedIam.permissionRevokes,
      isCreator
    );
    const token = signAuthToken({ email, role: updatedIam.role, orgId: resolvedOrgId });

    const orgs = await DataService.getOrgs();
    const matchedOrg = orgs.find((o) => o.id === resolvedOrgId);
    const companyName = ws?.name || matchedOrg?.name || 'QuestO Workspace';

    const userPayload =
      ws && member
        ? buildPublicUser(acc, ws, member, permissions, false)
        : {
            id: acc.id,
            email,
            name: updatedIam.name,
            role: updatedIam.role,
            companyId: resolvedOrgId,
            companyName,
            isCreator,
            permissions,
            mustChangePassword: false,
            avatarColor: isHierarchyRole(updatedIam.role) ? 'from-indigo-500 to-violet-600' : 'from-emerald-500 to-teal-600',
            initials:
              updatedIam.name
                .split(/\s+/)
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase() || 'QU',
          };

    const handoffCode = crypto.randomBytes(20).toString('hex');
    googleHandoffs.set(handoffCode, {
      result: {
        token,
        user: userPayload,
        workspace: ws ? sanitizeWorkspaceView(ws, role, params.frontendOrigin, permissions.includes('manage_users')) : null,
      },
      expiresAt: Date.now() + 10 * 60_000,
    });
    return { kind: 'session', handoffCode };
  }

  const onboardingToken = signScopedToken(
    { kind: 'google_onboarding', email, name: displayName, picture: params.picture },
    20
  );
  return { kind: 'onboarding', onboardingToken, email, name: displayName };
}

export function exchangeGoogleHandoff(code: string) {
  const entry = googleHandoffs.get(code);
  if (!entry || Date.now() > entry.expiresAt) {
    googleHandoffs.delete(code);
    const err = new Error('Google sign-in code is invalid or expired. Please click Continue with Google again.');
    (err as any).statusCode = 401;
    throw err;
  }
  googleHandoffs.delete(code);
  return entry.result;
}

export function decodeGoogleOnboardingTicket(onboardingToken: string): GoogleOnboardingClaims {
  const decoded = verifyScopedToken<GoogleOnboardingClaims>(onboardingToken);
  if (!decoded || decoded.kind !== 'google_onboarding' || !decoded.email) {
    const err = new Error('Google verification session expired. Please sign in with Google again.');
    (err as any).statusCode = 401;
    throw err;
  }
  return decoded;
}

export async function createWorkspaceViaGoogle(params: {
  onboardingToken: string;
  workspaceName: string;
  role: string;
  frontendOrigin: string;
}) {
  const claims = decodeGoogleOnboardingTicket(params.onboardingToken);
  const randomPassword = crypto.randomBytes(24).toString('hex');
  return createWorkspaceWithOwner({
    name: claims.name,
    email: claims.email,
    password: randomPassword,
    workspaceName: params.workspaceName,
    role: params.role || 'CTO',
    frontendOrigin: params.frontendOrigin,
  });
}

export async function joinWorkspaceViaGoogle(params: {
  onboardingToken: string;
  inviteCode: string;
  role: string;
  frontendOrigin: string;
}) {
  const claims = decodeGoogleOnboardingTicket(params.onboardingToken);
  const email = claims.email.trim().toLowerCase();
  const code = params.inviteCode.trim().toUpperCase();
  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();

  if (isHierarchyRole(requestedRole)) {
    const err = new Error('Hierarchy roles (CEO, CTO, CMO, CBO, HR) cannot be self-assigned when joining with a code.');
    (err as any).statusCode = 403;
    throw err;
  }
  if (!isFunctionalRole(requestedRole)) {
    const err = new Error('Role must be DEVELOPER, MARKETER, or OTHER when joining via Workspace Code.');
    (err as any).statusCode = 400;
    throw err;
  }

  const ws = db.workspaces.find(
    (w) =>
      w.inviteCode.toUpperCase() === code ||
      w.invites.some((inv) => inv.code.toUpperCase() === code && (!inv.email || inv.email.toLowerCase() === email))
  );
  if (!ws) {
    const err = new Error('Invalid or expired workspace code.');
    (err as any).statusCode = 404;
    throw err;
  }

  const randomPassword = hashPassword(crypto.randomBytes(24).toString('hex'));
  let acc = db.users.find((u) => u.email.toLowerCase() === email);
  if (!acc) {
    acc = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email,
      name: claims.name,
      passwordHash: randomPassword,
      workspaceIds: [ws.workspaceId],
      defaultWorkspaceId: ws.workspaceId,
      createdAt: new Date().toISOString(),
    };
    db.users.push(acc);
  } else {
    if (!acc.workspaceIds.includes(ws.workspaceId)) acc.workspaceIds.push(ws.workspaceId);
    acc.defaultWorkspaceId = ws.workspaceId;
  }

  let member = ws.members.find((m) => m.email.toLowerCase() === email);
  if (!member) {
    member = {
      email,
      name: claims.name,
      role: requestedRole,
      department: departmentForRole(requestedRole),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: `google:${ws.ownerEmail}`,
    };
    ws.members.push(member);
  }
  saveDb();

  await DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
  await syncMemberToTeam(member, ws.ownerEmail);

  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const existingIam = await DataService.getWorkspaceUserByEmail(email);
  const isCreator = ws.ownerEmail.toLowerCase() === email;
  const grants = existingIam?.permissionGrants || [];
  const revokes = existingIam?.permissionRevokes || [];

  await DataService.upsertWorkspaceUser({
    email,
    orgId: ws.workspaceId,
    name: claims.name,
    position: existingIam?.position || titleForRole(member.role),
    department: member.department,
    role: member.role,
    permissionGrants: grants,
    permissionRevokes: revokes,
    passwordHash: existingIam?.passwordHash || acc.passwordHash,
    mustChangePassword: false,
    isCreator,
    status: 'Active',
    invitedBy: existingIam?.invitedBy || member.invitedBy || ws.ownerEmail,
    invitedAt: existingIam?.invitedAt || nowStr,
    lastLoginAt: nowStr,
  });

  const permissions = computeEffectivePermissions(member.role, grants, revokes, isCreator);
  const token = signAuthToken({ email, role: member.role, orgId: ws.workspaceId });

  return {
    token,
    user: buildPublicUser(acc, ws, member, permissions, false),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin, permissions.includes('manage_users')),
  };
}
