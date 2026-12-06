import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { store, TeamMemberRecord } from '../store/memoryStore.js';
import { DataService, normalizeOrgId } from './dataService.js';
import {
  ALL_PERMISSIONS,
  computeEffectivePermissions,
  generateTempPassword,
  signAuthToken,
  signScopedToken,
  verifyAuthToken,
  verifyScopedToken,
} from './userAuthService.js';
import { sendEmail, isMailConfigured, getMailSenderAddress, renderQuestOEmailTemplate } from './mailService.js';
import { PermissionKey } from '../store/memoryStore.js';

export const HIERARCHY_ROLES = new Set(['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR']);
export const FUNCTIONAL_ROLES = new Set(['DEVELOPER', 'MARKETER', 'OTHER']);
const TENANT_INVITE_ROLES = new Set([
  'CEO', 'CTO', 'CMO', 'CBO', 'HR',
  'TEAM_LEAD', 'DEVELOPER', 'MARKETER', 'OTHER', 'ENGINEER', 'INTERN', 'TRIAL_CANDIDATE',
]);

/** A person may own (create) at most this many workspaces. */
export const MAX_OWNED_WORKSPACES = 5;

function fail(statusCode: number, message: string): never {
  const err = new Error(message);
  (err as any).statusCode = statusCode;
  throw err;
}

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
  /** Collaboration links to other workspaces; each side keeps its own record. */
  connections?: WorkspaceConnection[];
}

export interface WorkspaceConnection {
  workspaceId: string;
  status: 'active' | 'incoming' | 'outgoing';
  requestedBy: string;
  requestedAt: string;
  acceptedAt?: string;
  note?: string;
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
    const lowId = workspaceId.trim().toLowerCase();
    const ws = db.workspaces.find((w) => w.workspaceId.toLowerCase() === lowId);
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
  const iam = await DataService.getWorkspaceUserByEmail(emailLow, ws.workspaceId);
  const effectiveIam = iam && (!iam.orgId || iam.orgId.toLowerCase() === ws.workspaceId.toLowerCase()) ? iam : undefined;
  const perms = computeEffectivePermissions(
    effectiveIam?.role || member.role,
    effectiveIam?.permissionGrants || [],
    effectiveIam?.permissionRevokes || [],
    isCreator || Boolean(effectiveIam?.isCreator)
  );
  return {
    permissions: perms,
    mustChangePassword: Boolean(effectiveIam?.mustChangePassword),
    isCreator,
  };
}

/* ─── Access model ───────────────────────────────────────────────
 * Creator (workspace owner) .......... every permission; the only one who grants/revokes permissions,
 *                                      adds or changes Hierarchy roles, or acts on Hierarchy members.
 * Hierarchy (CEO/CTO/CMO/CBO/HR) ..... sees the team; invites/manages functional members only once the
 *                                      Creator has delegated `manage_users` to them.
 * Functional (Developer, Marketer…) .. sees the team; starts with 0 permissions so cannot invite. Once given
 *                                      `manage_users` (by the Creator, or a CEO/CTO who holds it), may invite
 *                                      functional members only (never re-role, remove, rotate the code or
 *                                      touch leadership).
 */
export interface WorkspaceActor {
  email: string;
  orgId: string;
  role: string;
  isCreator: boolean;
  isSuperAdmin: boolean;
  isHierarchy: boolean;
  suspended: boolean;
  permissions: PermissionKey[];
}

/** The caller's standing in one workspace, read from the live roster and the IAM grants the Creator delegated. */
export async function resolveWorkspaceActor(orgId: string | undefined, email: string): Promise<WorkspaceActor | null> {
  const emailLow = String(email || '').trim().toLowerCase();
  if (!emailLow) return null;
  const cleanOrg = normalizeOrgId(orgId) || '';
  const iam = await DataService.getWorkspaceUserByEmail(emailLow, cleanOrg || undefined);
  if (iam?.role === 'SUPER_ADMIN') {
    return {
      email: emailLow,
      orgId: cleanOrg,
      role: 'SUPER_ADMIN',
      isCreator: false,
      isSuperAdmin: true,
      isHierarchy: true,
      suspended: iam.status === 'Suspended',
      permissions: [...ALL_PERMISSIONS],
    };
  }
  if (!cleanOrg) return null;
  const ws = db.workspaces.find((w) => w.workspaceId === cleanOrg);
  const iamHere = iam && normalizeOrgId(iam.orgId) === cleanOrg ? iam : undefined;
  const member = ws?.members.find((m) => m.email.toLowerCase() === emailLow);
  const isCreator = ws ? ws.ownerEmail.toLowerCase() === emailLow : Boolean(iamHere?.isCreator);
  if (!member && !isCreator && !iamHere) return null;
  const role = String((isCreator && ws ? ws.ownerRole : iamHere?.role || member?.role) || '').toUpperCase();
  return {
    email: emailLow,
    orgId: cleanOrg,
    role,
    isCreator,
    isSuperAdmin: false,
    isHierarchy: isCreator || isHierarchyRole(role),
    suspended: iamHere?.status === 'Suspended',
    permissions: computeEffectivePermissions(
      role,
      iamHere?.permissionGrants || [],
      iamHere?.permissionRevokes || [],
      isCreator
    ),
  };
}

/** Invite/add members (and see the invite code): anyone holding `manage_users`; only the Creator has it by default. */
export function canInviteMembers(actor: WorkspaceActor | null): boolean {
  return Boolean(actor && !actor.suspended && actor.permissions.includes('manage_users'));
}

/** Re-role, remove members, rotate the invite code, edit teams/domain: Hierarchy with `manage_users`. */
export function canManageMembers(actor: WorkspaceActor | null): boolean {
  return Boolean(canInviteMembers(actor) && actor!.isHierarchy);
}

/** Grant/revoke permissions and touch Hierarchy roles: the Creator (or platform Super Admin) only. */
export function canDelegateAccess(actor: WorkspaceActor | null): boolean {
  return Boolean(actor && !actor.suspended && (actor.isCreator || actor.isSuperAdmin));
}

/** CEO/CTO holding User Management may also give or take back the invite permission (`manage_users`). */
const INVITE_GRANTOR_ROLES = new Set(['CEO', 'CTO']);

export const PERMISSION_GRANT_DENIED =
  'Only the Workspace Creator can grant or revoke permissions. A CEO or CTO with User Management can only give or remove invite permission for Developers, Marketers and Other members.';

/** Permissions that differ between two effective sets. */
export function permissionsChanged(before: PermissionKey[], after: PermissionKey[]): PermissionKey[] {
  return ALL_PERMISSIONS.filter((p) => before.includes(p) !== after.includes(p));
}

/**
 * May this caller make this change to a member's permissions?
 *  - Workspace Creator / Super Admin: any permission, anyone.
 *  - CEO or CTO holding manage_users: only the invite permission, only on non-leadership members.
 *  - Everyone else: nothing.
 */
export function mayChangePermissions(opts: {
  callerRole: string;
  callerIsCreator: boolean;
  callerCanManage: boolean;
  targetRole: string;
  changed: PermissionKey[];
}): boolean {
  if (opts.changed.length === 0) return true;
  if (opts.callerIsCreator || String(opts.callerRole).toUpperCase() === 'SUPER_ADMIN') return true;
  return (
    opts.callerCanManage &&
    INVITE_GRANTOR_ROLES.has(String(opts.callerRole).toUpperCase()) &&
    !isHierarchyRole(opts.targetRole) &&
    opts.changed.every((p) => p === 'manage_users')
  );
}

export type ActorCheck = { ok: true; actor: WorkspaceActor } | { ok: false; status: 401 | 403; message: string };

/** Identify the caller from the signed session token only; client-sent role/email headers are never trusted. */
export async function authenticateRequestActor(
  headers: Record<string, string | string[] | undefined>,
  orgId?: string
): Promise<ActorCheck> {
  const rawHeader = headers.authorization;
  const header = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || '').trim();
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!bearer) return { ok: false, status: 401, message: 'Sign-in required.' };
  const signed = verifyAuthToken(bearer);
  if (!signed) return { ok: false, status: 401, message: 'Invalid or expired session token.' };
  if (signed.role === 'SUPER_ADMIN' || signed.email === 'admin@questo.app') {
    const cleanOrg = normalizeOrgId(orgId) || '';
    return {
      ok: true,
      actor: {
        email: signed.email,
        orgId: cleanOrg,
        role: 'SUPER_ADMIN',
        isCreator: false,
        isSuperAdmin: true,
        isHierarchy: true,
        suspended: false,
        permissions: [...ALL_PERMISSIONS],
      },
    };
  }
  const actor = await resolveWorkspaceActor(normalizeOrgId(orgId) || signed.orgId, signed.email);
  if (!actor) return { ok: false, status: 403, message: 'You are not a member of this organization.' };
  if (actor.suspended) return { ok: false, status: 403, message: 'Your account is suspended.' };
  return { ok: true, actor };
}

async function canMemberManageWorkspace(ws: WorkspaceRecord, actorEmail: string): Promise<boolean> {
  return canManageMembers(await resolveWorkspaceActor(ws.workspaceId, actorEmail));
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

async function syncMemberToTeam(member: WorkspaceMemberEntry, managerEmail: string | undefined, orgId: string): Promise<void> {
  await DataService.upsertTeamProfile(buildTeamProfile(member, managerEmail, orgId));
}

function buildTeamProfile(member: WorkspaceMemberEntry, managerEmail: string | undefined, orgId: string): TeamMemberRecord {
  const initials =
    member.name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'QM';
  return {
    email: member.email,
    orgId,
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
  };
}

/**
 * Team directory for one workspace. The roster is the source of truth: every member shows up even when
 * their stats row is missing or was written before team_members carried an org_id.
 */
export async function getWorkspaceTeamDirectory(orgId?: string): Promise<TeamMemberRecord[]> {
  const cleanOrg = normalizeOrgId(orgId);
  if (!cleanOrg) {
    return DataService.getTeam();
  }

  const ws = db.workspaces.find((w) => w.workspaceId === cleanOrg);
  const [directRows, allRows, wsUsers, tasks, eods, leaves, secEvents, orgs] = await Promise.all([
    DataService.getTeam(cleanOrg),
    DataService.getTeam(),
    DataService.getWorkspaceUsers(cleanOrg).catch(() => []),
    DataService.getTasks(cleanOrg).catch(() => []),
    DataService.getEods(cleanOrg).catch(() => []),
    DataService.getLeaves(cleanOrg).catch(() => []),
    DataService.getSecurityEvents(500).catch(() => []),
    DataService.getOrgs().catch(() => []),
  ]);

  const org = orgs.find((o) => o.id === cleanOrg);
  const directByEmail = new Map(directRows.map((m) => [m.email.toLowerCase(), m]));
  const allByEmail = new Map(allRows.map((m) => [m.email.toLowerCase(), m]));
  const wsMemberByEmail = new Map((ws?.members || []).map((m) => [m.email.toLowerCase(), m]));
  const iamByEmail = new Map(wsUsers.map((u) => [u.email.toLowerCase(), u]));

  const orgEvents = secEvents.filter((ev) => ev.companyId === cleanOrg);
  const eventMeta = new Map<string, { name: string; role: string; at: string }>();
  const lastActivityAt = new Map<string, string>();
  const lastRemovedAt = new Map<string, string>();

  for (const ev of orgEvents) {
    const rawEmail = String(
      ev.action === 'USER_REMOVED' && ev.metadata?.targetEmail
        ? ev.metadata.targetEmail
        : ev.actorEmail || ''
    )
      .trim()
      .toLowerCase();
    if (!rawEmail || !rawEmail.includes('@') || rawEmail === 'admin@questo.app' || rawEmail.includes('anonymous')) {
      continue;
    }
    const ts = ev.createdAt || '';
    if (ev.action === 'USER_REMOVED') {
      const prev = lastRemovedAt.get(rawEmail) || '';
      if (!prev || ts > prev) lastRemovedAt.set(rawEmail, ts);
      continue;
    }
    const prevAct = lastActivityAt.get(rawEmail) || '';
    if (!prevAct || ts > prevAct) lastActivityAt.set(rawEmail, ts);
    if (!eventMeta.has(rawEmail)) {
      eventMeta.set(rawEmail, {
        name: ev.actorName || rawEmail.split('@')[0],
        role: String(ev.actorRole || 'DEVELOPER').toUpperCase(),
        at: ts.slice(0, 10),
      });
    }
  }

  const taskMeta = new Map<string, string>();
  for (const t of tasks) {
    const em = String(t.assigneeEmail || '').trim().toLowerCase();
    if (em && em.includes('@') && !taskMeta.has(em)) {
      taskMeta.set(em, t.assignee || em.split('@')[0]);
    }
  }

  const eodMeta = new Map<string, string>();
  for (const e of eods) {
    const em = String(e.internEmail || '').trim().toLowerCase();
    if (em && em.includes('@') && !eodMeta.has(em)) {
      eodMeta.set(em, e.internName || em.split('@')[0]);
    }
  }

  const leaveMeta = new Map<string, string>();
  for (const l of leaves) {
    const em = String(l.employeeEmail || '').trim().toLowerCase();
    if (em && em.includes('@') && !leaveMeta.has(em)) {
      leaveMeta.set(em, l.employeeName || em.split('@')[0]);
    }
  }

  const candidateEmails = new Set<string>([
    ...directByEmail.keys(),
    ...wsMemberByEmail.keys(),
    ...iamByEmail.keys(),
    ...eventMeta.keys(),
    ...taskMeta.keys(),
    ...eodMeta.keys(),
    ...leaveMeta.keys(),
  ]);
  if (org?.rootAdminEmail && org.rootAdminEmail.includes('@')) {
    candidateEmails.add(org.rootAdminEmail.toLowerCase());
  }

  const out: TeamMemberRecord[] = [];
  for (const email of candidateEmails) {
    if (!email || email === 'admin@questo.app' || email.includes('anonymous')) continue;
    if (DataService.isMemberRemovedFromOrg(cleanOrg, email)) continue;
    const remTs = lastRemovedAt.get(email);
    const actTs = lastActivityAt.get(email);
    if (
      remTs &&
      !directByEmail.has(email) &&
      !wsMemberByEmail.has(email) &&
      !iamByEmail.has(email) &&
      (!actTs || remTs >= actTs)
    ) {
      continue;
    }

    const direct = directByEmail.get(email);
    if (direct) {
      out.push(direct);
      continue;
    }

    const wsMem = wsMemberByEmail.get(email);
    const iam = iamByEmail.get(email);
    const anyTeam = allByEmail.get(email);
    const ev = eventMeta.get(email);

    const role = String(wsMem?.role || iam?.role || anyTeam?.role || ev?.role || 'DEVELOPER').toUpperCase();
    const name =
      wsMem?.name ||
      iam?.name ||
      anyTeam?.name ||
      ev?.name ||
      taskMeta.get(email) ||
      eodMeta.get(email) ||
      leaveMeta.get(email) ||
      email.split('@')[0];

    const completedTasksCount = tasks.filter(
      (t) => String(t.assigneeEmail || '').trim().toLowerCase() === email && t.status === 'Done'
    ).length;

    const base = buildTeamProfile(
      {
        email,
        name,
        role,
        department: wsMem?.department || iam?.department || anyTeam?.department || departmentForRole(role),
        joinedAt: wsMem?.joinedAt || iam?.invitedAt || anyTeam?.joinedAt || ev?.at || new Date().toISOString().slice(0, 10),
      },
      ws?.ownerEmail || org?.rootAdminEmail || '',
      cleanOrg
    );
    out.push({
      ...base,
      title: iam?.position || anyTeam?.title || base.title,
      totalXp: anyTeam?.totalXp ?? completedTasksCount * 40,
      level: anyTeam?.level ?? 1,
      streakDays: anyTeam?.streakDays ?? 0,
      tasksCompleted: anyTeam?.tasksCompleted ?? completedTasksCount,
      deliveryReliability: anyTeam?.deliveryReliability ?? 100,
      avatarColor: anyTeam?.avatarColor || base.avatarColor,
      initials: anyTeam?.initials || base.initials,
      status: iam?.status === 'Suspended' ? 'Inactive' : anyTeam?.status || 'Active',
    });
  }

  return out.sort((a, b) => (b.totalXp || 0) - (a.totalXp || 0));
}

/**
 * One-time repair at boot: stamp org_id on stats rows saved before rows were org-scoped (keeping their XP),
 * create rows for roster members that never got one, and restore any Creator whose role was overwritten.
 */
export async function backfillTeamDirectory(): Promise<{ stamped: number; created: number; creatorsRestored: number }> {
  const result = { stamped: 0, created: 0, creatorsRestored: 0 };
  for (const ws of db.workspaces) {
    for (const member of ws.members) {
      const emailLow = member.email.toLowerCase();
      if (emailLow === ws.ownerEmail.toLowerCase() && member.role !== ws.ownerRole) {
        member.role = ws.ownerRole;
        member.department = departmentForRole(ws.ownerRole);
        saveDb();
        const iam = await DataService.getWorkspaceUserByEmail(emailLow, ws.workspaceId);
        if (iam && normalizeOrgId(iam.orgId) === ws.workspaceId && iam.role !== ws.ownerRole) {
          await DataService.upsertWorkspaceUser({ ...iam, role: ws.ownerRole, isCreator: true });
        }
        result.creatorsRestored += 1;
      }
      const prior = await DataService.getTeamMemberByEmail(emailLow, ws.workspaceId);
      if (!prior) {
        await DataService.upsertTeamMember(buildTeamProfile(member, ws.ownerEmail, ws.workspaceId));
        result.created += 1;
      } else if (!normalizeOrgId(prior.orgId)) {
        await DataService.upsertTeamMember({ ...prior, orgId: ws.workspaceId, role: member.role });
        result.stamped += 1;
      }
    }
  }
  return result;
}

/** Take someone off the workspace roster (the Team page lists the roster, so removal must reach it). */
export function removeWorkspaceMember(orgId: string | undefined, email: string): boolean {
  const cleanOrg = normalizeOrgId(orgId);
  const emailLow = String(email || '').trim().toLowerCase();
  const ws = cleanOrg ? db.workspaces.find((w) => w.workspaceId === cleanOrg) : undefined;
  if (!ws || !emailLow || ws.ownerEmail.toLowerCase() === emailLow) return false;
  const before = ws.members.length;
  ws.members = ws.members.filter((m) => m.email.toLowerCase() !== emailLow);
  ws.invites = ws.invites.filter((inv) => inv.email.toLowerCase() !== emailLow || inv.status === 'Accepted');
  const acc = db.users.find((u) => u.email.toLowerCase() === emailLow);
  if (acc) {
    acc.workspaceIds = acc.workspaceIds.filter((id) => id !== ws.workspaceId);
    if (acc.defaultWorkspaceId === ws.workspaceId) acc.defaultWorkspaceId = acc.workspaceIds[0] || '';
  }
  saveDb();
  void DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
  return ws.members.length !== before;
}

/** Role of a person on a workspace roster ('' when not on it). */
export function getWorkspaceMemberRole(orgId: string | undefined, email: string): string {
  const cleanOrg = normalizeOrgId(orgId);
  const emailLow = String(email || '').trim().toLowerCase();
  const ws = cleanOrg ? db.workspaces.find((w) => w.workspaceId === cleanOrg) : undefined;
  if (!ws) return '';
  if (ws.ownerEmail.toLowerCase() === emailLow) return ws.ownerRole;
  return ws.members.find((m) => m.email.toLowerCase() === emailLow)?.role || '';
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

  if (db.workspaces.filter((w) => w.ownerEmail.toLowerCase() === email).length >= MAX_OWNED_WORKSPACES) {
    fail(409, `You already own ${MAX_OWNED_WORKSPACES} workspaces, the maximum per person. Connect with an existing workspace instead.`);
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
    rootAdminEmail: email,
  });
  await syncMemberToTeam(ownerMember, undefined, workspaceId);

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

async function hydrateWorkspaceForOrg(orgId?: string): Promise<WorkspaceRecord | null> {
  const cleanOrg = normalizeOrgId(orgId);
  if (!cleanOrg) return null;
  const existing = db.workspaces.find((w) => w.workspaceId === cleanOrg);
  if (existing) return existing;

  const [orgs, team] = await Promise.all([DataService.getOrgs(), DataService.getTeam(cleanOrg)]);
  const matchedOrg = orgs.find((o) => o.id === cleanOrg);
  if (!matchedOrg && team.length === 0) return null;

  const ownerRow =
    (matchedOrg?.rootAdminEmail
      ? team.find((m) => m.email.toLowerCase() === matchedOrg.rootAdminEmail!.toLowerCase())
      : undefined) ||
    team.find((m) => isHierarchyRole(m.role)) ||
    team[0];

  const ownerEmail = String(matchedOrg?.rootAdminEmail || ownerRow?.email || 'owner@questo.app')
    .trim()
    .toLowerCase();
  const ownerName = ownerRow?.name || ownerEmail.split('@')[0];
  const ownerRoleRaw = String(ownerRow?.role || 'CTO').toUpperCase();
  const ownerRole: HierarchyRole = isHierarchyRole(ownerRoleRaw) ? (ownerRoleRaw as HierarchyRole) : 'CTO';
  const name = matchedOrg?.name || 'QuestO Workspace';

  const hydrated: WorkspaceRecord = {
    workspaceId: cleanOrg,
    name,
    slug: matchedOrg?.slug || makeSlug(name),
    domain: deriveDomainFromEmail(ownerEmail, makeSlug(name)),
    inviteCode: makeInviteCode(),
    ownerEmail,
    ownerName,
    ownerRole,
    createdAt: matchedOrg?.createdAt || new Date().toISOString(),
    members: team.map((m) => ({
      email: m.email.toLowerCase(),
      name: m.name,
      role: String(m.role || 'DEVELOPER').toUpperCase(),
      department: m.department || departmentForRole(String(m.role || 'DEVELOPER')),
      joinedAt: m.joinedAt || new Date().toISOString().slice(0, 10),
      invitedBy: ownerEmail,
    })),
    invites: [],
    teams: [],
  };
  db.workspaces.unshift(hydrated);
  saveDb();
  return hydrated;
}

export async function resolveInviteContext(params: {
  email?: string;
  inviteCode?: string;
}): Promise<{
  invited: boolean;
  email?: string;
  name?: string;
  role?: string;
  position?: string;
  companyName?: string;
  workspaceId?: string;
}> {
  const email = String(params.email || '').trim().toLowerCase();
  const code = String(params.inviteCode || '').trim().toUpperCase();
  if (!email || !code) return { invited: false };

  const ws = db.workspaces.find(
    (w) =>
      w.inviteCode.toUpperCase() === code ||
      w.invites.some((inv) => inv.code.toUpperCase() === code && (!inv.email || inv.email.toLowerCase() === email))
  );
  if (!ws) return { invited: false };

  const inv = ws.invites.find((i) => i.email.toLowerCase() === email);
  const member = ws.members.find((m) => m.email.toLowerCase() === email);
  const iam = await DataService.getWorkspaceUserByEmail(email);
  const iamHere = iam && (!iam.orgId || normalizeOrgId(iam.orgId) === ws.workspaceId) ? iam : null;

  if (!inv && !member && !iamHere) {
    return { invited: false };
  }

  const role = String(iamHere?.role || member?.role || inv?.role || 'DEVELOPER').toUpperCase();
  return {
    invited: true,
    email,
    name: iamHere?.name || member?.name || inv?.name || email.split('@')[0],
    role,
    position: iamHere?.position || titleForRole(role),
    companyName: ws.name,
    workspaceId: ws.workspaceId,
  };
}

export async function joinWorkspaceByInviteCode(params: {
  inviteCode?: string;
  name?: string;
  email: string;
  password: string;
  role?: string;
  frontendOrigin: string;
}) {
  const code = String(params.inviteCode || '').trim().toUpperCase();
  const email = params.email.trim().toLowerCase();
  const iam = await DataService.getWorkspaceUserByEmail(email);
  if (iam?.status === 'Suspended') {
    fail(403, 'Your account has been suspended by your Organizational Head.');
  }

  let acc = db.users.find((u) => u.email.toLowerCase() === email);
  const validIamPw = iam?.passwordHash ? verifyPassword(params.password, iam.passwordHash) : false;
  const validAccPw = acc?.passwordHash ? verifyPassword(params.password, acc.passwordHash) : false;
  const validSbPw =
    !validIamPw && !validAccPw && (iam || !acc)
      ? (await DataService.verifySupabasePassword(email, params.password)).verified
      : false;

  let ws = code
    ? db.workspaces.find(
        (w) =>
          w.inviteCode.toUpperCase() === code ||
          w.invites.some((inv) => inv.code.toUpperCase() === code && (!inv.email || inv.email.toLowerCase() === email))
      )
    : undefined;

  if (!code && !ws && (validIamPw || validAccPw || validSbPw)) {
    const fallbackOrgId = iam?.orgId || acc?.defaultWorkspaceId || acc?.workspaceIds[0];
    if (fallbackOrgId) {
      ws = (await hydrateWorkspaceForOrg(fallbackOrgId)) || undefined;
    }
    if (!ws) {
      const team = await DataService.getTeam();
      const tm = team.find((m) => m.email.toLowerCase() === email && m.orgId);
      if (tm?.orgId) {
        ws = (await hydrateWorkspaceForOrg(tm.orgId)) || undefined;
      }
    }
    if (!ws) {
      ws = db.workspaces.find((w) => w.members.some((m) => m.email.toLowerCase() === email));
    }
  }

  if (!ws) {
    const err = new Error('Invalid or expired workspace invite code.');
    (err as any).statusCode = 404;
    throw err;
  }

  if (iam || acc) {
    if (!validIamPw && !validAccPw && !validSbPw) {
      const err = new Error('Incorrect password for this invited email. Use the temporary password from your invite email.');
      (err as any).statusCode = 401;
      throw err;
    }
    if (!acc) {
      acc = {
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        email,
        name: iam?.name || String(params.name || '').trim() || email.split('@')[0],
        passwordHash: iam?.passwordHash || hashPassword(params.password),
        workspaceIds: [],
        defaultWorkspaceId: ws.workspaceId,
        createdAt: new Date().toISOString(),
      };
      db.users.push(acc);
    } else if (validIamPw && iam?.passwordHash) {
      acc.passwordHash = iam.passwordHash;
    }
  } else {
    acc = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email,
      name: String(params.name || '').trim() || email.split('@')[0],
      passwordHash: hashPassword(params.password),
      workspaceIds: [],
      defaultWorkspaceId: ws.workspaceId,
      createdAt: new Date().toISOString(),
    };
    db.users.push(acc);
  }

  const matchingInvite =
    ws.invites.find((inv) => inv.email.toLowerCase() === email && inv.status === 'Pending') ||
    ws.invites.find((inv) => inv.email.toLowerCase() === email) ||
    (code ? ws.invites.find((inv) => inv.code.toUpperCase() === code && (!inv.email || inv.email.toLowerCase() === email)) : undefined);
  const existingMember = ws.members.find((m) => m.email.toLowerCase() === email);
  const preAssignedRole =
    (iam && (!iam.orgId || normalizeOrgId(iam.orgId) === ws.workspaceId) ? iam.role : undefined) ||
    existingMember?.role ||
    (matchingInvite && matchingInvite.email.toLowerCase() === email ? matchingInvite.role : undefined);

  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();
  if (!preAssignedRole) {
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
  }

  const resolvedRole = String(preAssignedRole || requestedRole).toUpperCase();
  const resolvedName =
    iam?.name ||
    (matchingInvite?.email.toLowerCase() === email ? matchingInvite.name : '') ||
    existingMember?.name ||
    String(params.name || '').trim() ||
    email.split('@')[0];

  let member: WorkspaceMemberEntry;
  if (existingMember) {
    existingMember.role = resolvedRole;
    existingMember.name = resolvedName;
    existingMember.department = iam?.department || existingMember.department || departmentForRole(resolvedRole);
    member = existingMember;
  } else {
    member = {
      email,
      name: resolvedName,
      role: resolvedRole,
      department: iam?.department || departmentForRole(resolvedRole),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: iam?.invitedBy || matchingInvite?.createdBy || ws.ownerEmail,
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
  await syncMemberToTeam(member, ws.ownerEmail, ws.workspaceId);

  const existingIam = iam || (await DataService.getWorkspaceUserByEmail(email));
  const resolved = await resolveMemberPermissions(ws, member);
  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const keepMustChange = Boolean(existingIam?.mustChangePassword && validIamPw);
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
    mustChangePassword: keepMustChange,
    isCreator: resolved.isCreator,
    status: 'Active',
    invitedBy: existingIam?.invitedBy || member.invitedBy || ws.ownerEmail,
    invitedAt: existingIam?.invitedAt || nowStr,
    lastLoginAt: nowStr,
  });

  const token = signAuthToken({ email, role: member.role, orgId: ws.workspaceId });
  return {
    token,
    user: buildPublicUser(acc, ws, member, resolved.permissions, keepMustChange),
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

  const targetWsId = params.workspaceId || iam?.orgId || acc?.defaultWorkspaceId || acc?.workspaceIds[0];
  let ws =
    (targetWsId ? db.workspaces.find((w) => w.workspaceId === targetWsId) : undefined) ||
    db.workspaces.find((w) => w.members.some((m) => m.email.toLowerCase() === email));
  if (!ws && targetWsId) {
    ws = (await hydrateWorkspaceForOrg(targetWsId)) || undefined;
  }
  if (!ws) {
    // Defer to IAM login route (/api/users / usersRouter) when user has no workspace shell
    const err = new Error('Workspace membership not hydrated.');
    (err as any).statusCode = 401;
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

  if (ws.ownerEmail.toLowerCase() === email) {
    member.role = ws.ownerRole;
  } else if (iam && iam.role && normalizeOrgId(iam.orgId) === ws.workspaceId) {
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
  const canInvite = canInviteMembers(await resolveWorkspaceActor(ws.workspaceId, email));
  return {
    workspace: sanitizeWorkspaceView(ws, member.role, frontendOrigin, canInvite),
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
  let ws = db.workspaces.find((w) => w.workspaceId === orgId);

  if (!ws && orgId) {
    const orgs = await DataService.getOrgs();
    const org = orgs.find((o) => o.id.toLowerCase() === orgId.toLowerCase());
    const nowIso = new Date().toISOString();
    const ownerEmail = (org?.rootAdminEmail || params.actorEmail).trim().toLowerCase();
    ws = {
      workspaceId: orgId,
      name: org?.name || 'QuestO Workspace',
      slug: org?.slug || makeSlug(org?.name || 'questo'),
      domain: deriveDomainFromEmail(ownerEmail, 'questo'),
      inviteCode: makeInviteCode(),
      ownerEmail,
      ownerName: ownerEmail.split('@')[0],
      ownerRole: org?.rootAdminEmail ? 'CEO' : 'CTO',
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
  sendEmail?: boolean;
  frontendOrigin: string;
}) {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }
  const actor = await resolveWorkspaceActor(ws.workspaceId, params.actorEmail);
  if (!actor || !canInviteMembers(actor)) {
    fail(403, 'You do not have permission to invite members. The Workspace Creator can grant it.');
  }

  const targetEmail = params.recipientEmail.trim().toLowerCase();
  const targetName = String(params.recipientName || '').trim() || targetEmail.split('@')[0];
  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();

  if (!TENANT_INVITE_ROLES.has(requestedRole)) {
    fail(requestedRole === 'SUPER_ADMIN' ? 403 : 400, `Role ${requestedRole} cannot be assigned through a workspace invite.`);
  }
  if (isHierarchyRole(requestedRole) && !canDelegateAccess(actor)) {
    fail(403, 'Only the Workspace Creator can invite Hierarchy members (CEO, CTO, CMO, CBO, HR).');
  }
  const grantedAtInvite = computeEffectivePermissions(requestedRole, params.permissionGrants || [], [], false);
  if (
    !mayChangePermissions({
      callerRole: actor.role,
      callerIsCreator: actor.isCreator,
      callerCanManage: canManageMembers(actor),
      targetRole: requestedRole,
      changed: grantedAtInvite,
    })
  ) {
    fail(403, PERMISSION_GRANT_DENIED);
  }
  if (targetEmail === actor.email) fail(400, 'You cannot invite yourself.');
  if (targetEmail === ws.ownerEmail.toLowerCase()) fail(409, `${targetEmail} is the Workspace Creator.`);
  // Never overwrite an existing account's credentials: only fresh invites, or re-sending a still-pending one.
  const targetIam = await DataService.getWorkspaceUserByEmail(targetEmail);
  if (targetIam && normalizeOrgId(targetIam.orgId) !== ws.workspaceId) {
    fail(409, `${targetEmail} already belongs to another QuestO organization.`);
  }
  if (ws.members.some((m) => m.email.toLowerCase() === targetEmail) && targetIam?.status !== 'Invited') {
    fail(409, `${targetEmail} is already a member of ${ws.name}. Change their role from the Team page instead.`);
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

  const existingMemberIdx = ws.members.findIndex((m) => m.email.toLowerCase() === targetEmail);
  if (existingMemberIdx < 0) {
    ws.members.push({
      email: targetEmail,
      name: targetName,
      role: requestedRole,
      department: departmentForRole(requestedRole),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: actor.email,
    });
  } else {
    ws.members[existingMemberIdx] = {
      ...ws.members[existingMemberIdx],
      name: targetName,
      role: requestedRole,
      department: departmentForRole(requestedRole),
    };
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
    ws.ownerEmail,
    ws.workspaceId
  );

  const joinLink = `${params.frontendOrigin.replace(/\/$/, '')}/login?invite=${encodeURIComponent(ws.inviteCode)}&email=${encodeURIComponent(targetEmail)}`;
  let emailSent = false;
  let emailFrom = getMailSenderAddress();
  let emailError: string | undefined;

  if (params.sendEmail === false) {
    emailError = 'Email skipped; share the join link. They can sign in with Google using this email.';
  } else if (isMailConfigured()) {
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

  await syncMemberToTeam(member, ws.ownerEmail, ws.workspaceId);
  const resolved = await resolveMemberPermissions(ws, member);
  const token = signAuthToken({ email, role: member.role, orgId: ws.workspaceId });

  return {
    token,
    user: buildPublicUser(acc, ws, member, resolved.permissions, resolved.mustChangePassword),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin, resolved.permissions.includes('manage_users')),
  };
}

/** Match a workspace by id or slug, ignoring case (Slack OAuth stores the company id lower-cased). */
export function findWorkspaceIdLoose(idOrSlug?: string): string | undefined {
  const key = String(idOrSlug || '').trim().toLowerCase();
  if (!key) return undefined;
  return db.workspaces.find((w) => w.workspaceId.toLowerCase() === key || w.slug.toLowerCase() === key)?.workspaceId;
}

/** Workspaces a person belongs to (owner or roster member), oldest first. */
export function findWorkspaceIdsForMember(email?: string): string[] {
  const emailLow = String(email || '').trim().toLowerCase();
  if (!emailLow) return [];
  return db.workspaces
    .filter((w) => w.ownerEmail.toLowerCase() === emailLow || w.members.some((m) => m.email.toLowerCase() === emailLow))
    .map((w) => w.workspaceId);
}

export function listWorkspaceIds(): string[] {
  return db.workspaces.map((w) => w.workspaceId);
}

export function getWorkspaceName(orgId?: string): string {
  const cleanOrg = normalizeOrgId(orgId);
  return (cleanOrg && db.workspaces.find((w) => w.workspaceId === cleanOrg)?.name) || 'QuestO';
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
  // Slack OAuth lowercases the id it carries (ws-51709a); workspace ids are uppercase (WS-51709A).
  let ws = db.workspaces.find((w) => w.workspaceId.toLowerCase() === cleanCompanyId.toLowerCase());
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
    await syncMemberToTeam(member, ws.ownerEmail, ws.workspaceId);

    const resolved = await resolveMemberPermissions(ws, member);
    publicUser = buildPublicUser(acc, ws, member, resolved.permissions, false);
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

  const cleanInvite = String(params.inviteCode || '').trim().toUpperCase();
  const iam = await DataService.getWorkspaceUserByEmail(email);
  if (iam && iam.status === 'Suspended') {
    const err = new Error('Your account has been suspended by your Organizational Head.');
    (err as any).statusCode = 403;
    throw err;
  }

  const teamFallback = !iam ? (await DataService.getTeam()).find((m) => m.email.toLowerCase() === email) : undefined;
  const inviteWs = cleanInvite
    ? db.workspaces.find(
        (w) =>
          w.inviteCode.toUpperCase() === cleanInvite ||
          w.invites.some((inv) => inv.code.toUpperCase() === cleanInvite && (!inv.email || inv.email.toLowerCase() === email))
      )
    : undefined;
  const lookupOrgId = inviteWs?.workspaceId || iam?.orgId || teamFallback?.orgId;
  let ws =
    inviteWs ||
    (lookupOrgId ? db.workspaces.find((w) => w.workspaceId.toLowerCase() === lookupOrgId.toLowerCase()) : undefined) ||
    db.workspaces.find((w) => w.members.some((m) => m.email.toLowerCase() === email)) ||
    db.workspaces.find((w) => w.invites.some((inv) => inv.email.toLowerCase() === email && inv.status === 'Pending'));

  if (!ws && lookupOrgId) {
    ws = (await hydrateWorkspaceForOrg(lookupOrgId)) || undefined;
  }

  if (iam || ws || teamFallback) {
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const resolvedOrgId = ws?.workspaceId || lookupOrgId || 'questo-default-org';
    const orgsList = await DataService.getOrgs().catch(() => []);
    const existingMatchedOrg = orgsList.find((o) => o.id.toLowerCase() === resolvedOrgId.toLowerCase());
    if (existingMatchedOrg?.status === 'SUSPENDED') {
      const err = new Error('This organization has been suspended by Platform Governance.');
      (err as any).statusCode = 403;
      throw err;
    }
    const pendingInvite = ws?.invites.find((inv) => inv.email.toLowerCase() === email);
    let member = ws?.members.find((m) => m.email.toLowerCase() === email);

    const role = String(iam?.role || member?.role || pendingInvite?.role || teamFallback?.role || 'DEVELOPER').toUpperCase();
    const isCreator = Boolean(ws && ws.ownerEmail.toLowerCase() === email);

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
      await syncMemberToTeam(member, ws.ownerEmail, ws.workspaceId);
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
  role?: string;
  frontendOrigin: string;
}) {
  const claims = decodeGoogleOnboardingTicket(params.onboardingToken);
  const email = claims.email.trim().toLowerCase();
  const code = params.inviteCode.trim().toUpperCase();
  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();

  const existingIam = await DataService.getWorkspaceUserByEmail(email);
  let ws = db.workspaces.find(
    (w) =>
      w.inviteCode.toUpperCase() === code ||
      w.invites.some((inv) => inv.code.toUpperCase() === code && (!inv.email || inv.email.toLowerCase() === email))
  );
  if (!ws && !code && existingIam?.orgId) {
    ws = (await hydrateWorkspaceForOrg(existingIam.orgId)) || undefined;
  }
  if (!ws) {
    const err = new Error('Invalid or expired workspace code.');
    (err as any).statusCode = 404;
    throw err;
  }

  const matchingInvite = ws.invites.find((inv) => inv.email.toLowerCase() === email);
  let member = ws.members.find((m) => m.email.toLowerCase() === email);
  const preAssignedRole =
    (existingIam && (!existingIam.orgId || normalizeOrgId(existingIam.orgId) === ws.workspaceId) ? existingIam.role : undefined) ||
    member?.role ||
    matchingInvite?.role;

  if (!preAssignedRole) {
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
  }

  const resolvedRole = String(preAssignedRole || requestedRole).toUpperCase();
  const resolvedName = existingIam?.name || matchingInvite?.name || member?.name || claims.name;

  const randomPassword = hashPassword(crypto.randomBytes(24).toString('hex'));
  let acc = db.users.find((u) => u.email.toLowerCase() === email);
  if (!acc) {
    acc = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email,
      name: resolvedName,
      passwordHash: existingIam?.passwordHash || randomPassword,
      workspaceIds: [ws.workspaceId],
      defaultWorkspaceId: ws.workspaceId,
      createdAt: new Date().toISOString(),
    };
    db.users.push(acc);
  } else {
    if (!acc.workspaceIds.includes(ws.workspaceId)) acc.workspaceIds.push(ws.workspaceId);
    acc.defaultWorkspaceId = ws.workspaceId;
  }

  if (!member) {
    member = {
      email,
      name: resolvedName,
      role: resolvedRole,
      department: existingIam?.department || departmentForRole(resolvedRole),
      joinedAt: new Date().toISOString().slice(0, 10),
      invitedBy: existingIam?.invitedBy || matchingInvite?.createdBy || `google:${ws.ownerEmail}`,
    };
    ws.members.push(member);
  } else {
    member.role = resolvedRole;
    member.name = resolvedName;
  }
  if (matchingInvite) matchingInvite.status = 'Accepted';
  saveDb();

  await DataService.updateOrg(ws.workspaceId, { memberCount: ws.members.length });
  await syncMemberToTeam(member, ws.ownerEmail, ws.workspaceId);

  const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const isCreator = ws.ownerEmail.toLowerCase() === email;
  const grants = existingIam?.permissionGrants || [];
  const revokes = existingIam?.permissionRevokes || [];

  await DataService.upsertWorkspaceUser({
    email,
    orgId: ws.workspaceId,
    name: resolvedName,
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


/* ─── Connected workspaces ──────────────────────────────────────
 * Two workspaces stay independent (own Creator, permissions, invite code) but, once both Creators
 * agree, share one combined Team directory and Company Pulse. Either Creator can disconnect.
 */
export const MAX_ACTIVE_CONNECTIONS = 10;

async function requireWorkspaceCreator(orgId: string, actorEmail: string): Promise<WorkspaceRecord> {
  const ws = db.workspaces.find((w) => w.workspaceId === orgId);
  if (!ws) fail(404, 'Workspace not found.');
  if (!canDelegateAccess(await resolveWorkspaceActor(orgId, actorEmail))) {
    fail(403, 'Only the Workspace Creator can connect or disconnect workspaces.');
  }
  return ws;
}

function setLink(ws: WorkspaceRecord, link: WorkspaceConnection): void {
  ws.connections = [...(ws.connections || []).filter((c) => c.workspaceId !== link.workspaceId), link];
}

function dropLink(ws: WorkspaceRecord | undefined, partnerId: string): void {
  if (ws) ws.connections = (ws.connections || []).filter((c) => c.workspaceId !== partnerId);
}

export function getConnectedWorkspaceIds(orgId?: string): string[] {
  const clean = normalizeOrgId(orgId);
  const ws = clean ? db.workspaces.find((w) => w.workspaceId === clean) : undefined;
  return (ws?.connections || [])
    .filter((c) => c.status === 'active' && db.workspaces.some((w) => w.workspaceId === c.workspaceId))
    .map((c) => c.workspaceId);
}

export function listWorkspaceConnections(orgId: string) {
  const ws = db.workspaces.find((w) => w.workspaceId === orgId);
  return (ws?.connections || []).flatMap((c) => {
    const partner = db.workspaces.find((w) => w.workspaceId === c.workspaceId);
    if (!partner) return [];
    return [{
      ...c,
      name: partner.name,
      ownerName: partner.ownerName,
      ownerEmail: c.status === 'active' ? partner.ownerEmail : undefined,
      memberCount: partner.members.length,
    }];
  });
}

/** Ask another workspace (by Workspace ID or invite code) to connect. If they already asked us, this accepts. */
export async function requestWorkspaceConnection(params: { orgId: string; actorEmail: string; target: string; note?: string }) {
  const ws = await requireWorkspaceCreator(params.orgId, params.actorEmail);
  const key = String(params.target || '').trim().toUpperCase();
  if (!key) fail(400, 'Enter the other workspace\'s ID (WS-…) or invite code.');
  const partner = db.workspaces.find((w) => w.workspaceId.toUpperCase() === key || w.inviteCode.toUpperCase() === key);
  if (!partner) fail(404, 'No workspace matches that ID or invite code.');
  if (partner.workspaceId === ws.workspaceId) fail(400, 'That is this workspace.');
  const mine = (ws.connections || []).find((c) => c.workspaceId === partner.workspaceId);
  if (mine?.status === 'active') fail(409, `Already connected with ${partner.name}.`);
  if (mine?.status === 'outgoing') fail(409, `A request to ${partner.name} is already waiting for their Creator.`);
  const active = (ws.connections || []).filter((c) => c.status === 'active').length;
  if (active >= MAX_ACTIVE_CONNECTIONS) fail(409, `A workspace can have at most ${MAX_ACTIVE_CONNECTIONS} connections.`);

  const now = new Date().toISOString();
  const note = String(params.note || '').trim().slice(0, 280) || undefined;
  if (mine?.status === 'incoming') {
    setLink(ws, { ...mine, status: 'active', acceptedAt: now });
    const theirs = (partner.connections || []).find((c) => c.workspaceId === ws.workspaceId);
    setLink(partner, { ...(theirs || { workspaceId: ws.workspaceId, requestedBy: params.actorEmail, requestedAt: now }), status: 'active', acceptedAt: now });
    saveDb();
    return { status: 'active' as const, partner: partner.name };
  }
  setLink(ws, { workspaceId: partner.workspaceId, status: 'outgoing', requestedBy: params.actorEmail, requestedAt: now, note });
  setLink(partner, { workspaceId: ws.workspaceId, status: 'incoming', requestedBy: params.actorEmail, requestedAt: now, note });
  saveDb();
  return { status: 'outgoing' as const, partner: partner.name };
}

export async function respondWorkspaceConnection(params: { orgId: string; actorEmail: string; partnerId: string; accept: boolean }) {
  const ws = await requireWorkspaceCreator(params.orgId, params.actorEmail);
  const link = (ws.connections || []).find((c) => c.workspaceId === params.partnerId);
  if (!link || link.status !== 'incoming') fail(404, 'No pending request from that workspace.');
  const partner = db.workspaces.find((w) => w.workspaceId === params.partnerId);
  if (!params.accept || !partner) {
    dropLink(ws, params.partnerId);
    dropLink(partner, ws.workspaceId);
    saveDb();
    return { status: 'declined' as const };
  }
  if ((ws.connections || []).filter((c) => c.status === 'active').length >= MAX_ACTIVE_CONNECTIONS) {
    fail(409, `A workspace can have at most ${MAX_ACTIVE_CONNECTIONS} connections.`);
  }
  const now = new Date().toISOString();
  setLink(ws, { ...link, status: 'active', acceptedAt: now });
  const theirs = (partner.connections || []).find((c) => c.workspaceId === ws.workspaceId);
  setLink(partner, { ...(theirs || { workspaceId: ws.workspaceId, requestedBy: link.requestedBy, requestedAt: link.requestedAt }), status: 'active', acceptedAt: now });
  saveDb();
  return { status: 'active' as const, partner: partner.name };
}

/** Disconnect, cancel an outgoing request, or decline an incoming one; both sides lose the link. */
export async function removeWorkspaceConnection(params: { orgId: string; actorEmail: string; partnerId: string }) {
  const ws = await requireWorkspaceCreator(params.orgId, params.actorEmail);
  if (!(ws.connections || []).some((c) => c.workspaceId === params.partnerId)) fail(404, 'Not connected with that workspace.');
  dropLink(ws, params.partnerId);
  dropLink(db.workspaces.find((w) => w.workspaceId === params.partnerId), ws.workspaceId);
  saveDb();
  return { status: 'removed' as const };
}

/** Team directory for a workspace plus its active connections; partner rows are tagged and read-only. */
export async function getNetworkTeamDirectory(orgId: string) {
  const own = (await getWorkspaceTeamDirectory(orgId)).map((m) => ({ ...m, workspaceId: orgId, workspaceName: getWorkspaceName(orgId), external: false }));
  const seen = new Set(own.map((m) => m.email.toLowerCase()));
  const rows = [...own];
  for (const partnerId of getConnectedWorkspaceIds(orgId)) {
    for (const m of await getWorkspaceTeamDirectory(partnerId)) {
      if (seen.has(m.email.toLowerCase())) continue;
      seen.add(m.email.toLowerCase());
      rows.push({ ...m, workspaceId: partnerId, workspaceName: getWorkspaceName(partnerId), external: true });
    }
  }
  return rows;
}

/** Keep `.questo-workspaces.json` member roles/removals in sync with `/api/team` and `/api/users` mutations. */
export async function syncWorkspaceMembership(
  orgId: string | undefined,
  email: string,
  action: 'role' | 'remove',
  role?: string
): Promise<void> {
  const emailLow = String(email || '').trim().toLowerCase();
  if (!emailLow) return;
  const cleanOrg = normalizeOrgId(orgId);
  const targets = cleanOrg
    ? db.workspaces.filter((w) => w.workspaceId === cleanOrg)
    : db.workspaces.filter((w) => w.members.some((m) => m.email.toLowerCase() === emailLow));
  let dirty = false;

  for (const ws of targets) {
    if (action === 'role' && role) {
      const member = ws.members.find((m) => m.email.toLowerCase() === emailLow);
      if (member) {
        member.role = role.toUpperCase();
        dirty = true;
      }
    } else if (action === 'remove') {
      const before = ws.members.length;
      ws.members = ws.members.filter((m) => m.email.toLowerCase() !== emailLow);
      if (ws.members.length !== before) dirty = true;
      for (const team of ws.teams || []) {
        const tBefore = team.memberEmails.length;
        team.memberEmails = team.memberEmails.filter((e) => e.toLowerCase() !== emailLow);
        if (team.memberEmails.length !== tBefore) dirty = true;
      }
    }
  }

  if (dirty) saveDb();
}

/** Read-only workspace snapshot for Super Admin organization overview inspection. */
export function getWorkspaceAdminSnapshot(orgId: string) {
  const clean = normalizeOrgId(orgId);
  const ws = clean ? db.workspaces.find((w) => w.workspaceId === clean) : undefined;
  if (!ws) return null;
  return {
    workspaceId: ws.workspaceId,
    name: ws.name,
    slug: ws.slug,
    domain: ws.domain || '',
    inviteCode: ws.inviteCode,
    ownerEmail: ws.ownerEmail,
    ownerName: ws.ownerName,
    ownerRole: ws.ownerRole,
    createdAt: ws.createdAt,
    membersCount: ws.members.length,
    pendingInvites: (ws.invites || []).filter((i) => i.status === 'Pending'),
    teams: ws.teams || [],
    connections: listWorkspaceConnections(ws.workspaceId),
  };
}
