import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DataService } from './dataService.js';
import { computeEffectivePermissions, signAuthToken } from './userAuthService.js';
import { sendEmail, isMailConfigured, getMailSenderAddress } from './mailService.js';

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

const PERSIST_FILE = path.resolve(process.cwd(), '.questo-workspaces.json');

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

function buildPublicUser(acc: StoredUserAccount, ws: WorkspaceRecord, member: WorkspaceMemberEntry) {
  return {
    id: acc.id,
    email: acc.email,
    name: member.name || acc.name,
    role: member.role,
    companyId: ws.workspaceId,
    companyName: ws.name,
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

function sanitizeWorkspaceView(ws: WorkspaceRecord, requesterRole: string, frontendOrigin: string) {
  const exec = isHierarchyRole(requesterRole);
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
    // Invite code, join link, and pending invites are ONLY exposed to hierarchy users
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

  return {
    user: buildPublicUser(acc, ws, ownerMember),
    workspace: sanitizeWorkspaceView(ws, role, params.frontendOrigin),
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

  return {
    user: buildPublicUser(acc, ws, member),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin),
  };
}

export function loginWorkspaceAccount(params: {
  email: string;
  password: string;
  workspaceId?: string;
  frontendOrigin: string;
}) {
  const email = params.email.trim().toLowerCase();
  const acc = db.users.find((u) => u.email.toLowerCase() === email);
  if (!acc || !verifyPassword(params.password, acc.passwordHash)) {
    const err = new Error('Invalid email or password.');
    (err as any).statusCode = 401;
    throw err;
  }

  const targetWsId = params.workspaceId || acc.defaultWorkspaceId || acc.workspaceIds[0];
  const ws = db.workspaces.find((w) => w.workspaceId === targetWsId) || db.workspaces.find((w) => w.members.some((m) => m.email.toLowerCase() === email));
  if (!ws) {
    const err = new Error('No workspace membership found for this user. Create a workspace or join with an invite code.');
    (err as any).statusCode = 403;
    throw err;
  }

  const member = ws.members.find((m) => m.email.toLowerCase() === email);
  if (!member) {
    const err = new Error('User is not an active member of the requested workspace.');
    (err as any).statusCode = 403;
    throw err;
  }

  return {
    user: buildPublicUser(acc, ws, member),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin),
  };
}

export function getWorkspaceStateForMember(workspaceId: string, requesterEmail: string, frontendOrigin: string) {
  const ws = db.workspaces.find((w) => w.workspaceId === workspaceId);
  if (!ws) return null;
  const email = requesterEmail.trim().toLowerCase();
  const member = ws.members.find((m) => m.email.toLowerCase() === email);
  if (!member) return null;
  return {
    workspace: sanitizeWorkspaceView(ws, member.role, frontendOrigin),
    role: member.role,
  };
}

export function rotateWorkspaceInvite(workspaceId: string, actorEmail: string, frontendOrigin: string) {
  const ws = db.workspaces.find((w) => w.workspaceId === workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }
  const actor = ws.members.find((m) => m.email.toLowerCase() === actorEmail.trim().toLowerCase());
  if (!actor || !isHierarchyRole(actor.role)) {
    const err = new Error('Only hierarchy leadership (CEO, CTO, CMO, CBO, HR) can generate or rotate workspace invite codes.');
    (err as any).statusCode = 403;
    throw err;
  }
  ws.inviteCode = makeInviteCode();
  saveDb();
  return sanitizeWorkspaceView(ws, actor.role, frontendOrigin);
}

export async function inviteToWorkspace(params: {
  workspaceId: string;
  actorEmail: string;
  recipientEmail: string;
  recipientName?: string;
  role: string;
  customNote?: string;
  frontendOrigin: string;
}) {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }

  const actor = ws.members.find((m) => m.email.toLowerCase() === params.actorEmail.trim().toLowerCase());
  if (!actor || !isHierarchyRole(actor.role)) {
    const err = new Error('Only hierarchy leadership (CEO, CTO, CMO, CBO, HR) can send workspace invites.');
    (err as any).statusCode = 403;
    throw err;
  }

  const targetEmail = params.recipientEmail.trim().toLowerCase();
  const targetName = String(params.recipientName || '').trim() || targetEmail.split('@')[0];
  const requestedRole = String(params.role || 'DEVELOPER').trim().toUpperCase();

  if (!isFunctionalRole(requestedRole)) {
    const err = new Error('Invited members must be assigned DEVELOPER, MARKETER, or OTHER.');
    (err as any).statusCode = 400;
    throw err;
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

  const joinLink = `${params.frontendOrigin.replace(/\/$/, '')}/login?invite=${encodeURIComponent(ws.inviteCode)}`;
  let emailSent = false;
  let emailFrom = getMailSenderAddress();
  let emailError: string | undefined;

  if (isMailConfigured()) {
    const sent = await sendEmail({
      to: [targetEmail],
      subject: `You're invited to join ${ws.name} on QuestO (${requestedRole})`,
      text: `Hi ${targetName},\n\n${actor.name} (${actor.role}) invited you to join the "${ws.name}" workspace as ${requestedRole}.\n\nWorkspace Invite Code: ${ws.inviteCode}\nDirect Join Link: ${joinLink}\n\n${params.customNote || ''}`,
      html: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:16px;background:#ffffff;">
          <h2 style="margin:0 0 8px;color:#09090b;">Join ${ws.name} on QuestO</h2>
          <p style="font-size:14px;color:#3f3f46;line-height:1.5;">
            Hi ${targetName},<br/><br/>
            <strong>${actor.name}</strong> (${actor.role}) invited you to join <strong>${ws.name}</strong> as <strong>${requestedRole}</strong>.
          </p>
          <div style="margin:18px 0;padding:14px;border-radius:12px;background:#f4f4f5;text-align:center;">
            <span style="display:block;font-size:11px;color:#71717a;text-transform:uppercase;">Workspace Invite Code</span>
            <strong style="font-size:22px;letter-spacing:0.08em;color:#4f46e5;">${ws.inviteCode}</strong>
          </div>
          ${params.customNote ? `<p style="padding:10px 14px;border-radius:10px;background:#eef2ff;color:#312e81;font-size:13px;">${params.customNote}</p>` : ''}
          <a href="${joinLink}" style="display:inline-block;margin-top:12px;padding:12px 22px;border-radius:999px;background:#09090b;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;">Accept &amp; Join Workspace &rarr;</a>
        </div>
      `,
    });
    emailSent = sent.sent;
    emailFrom = sent.from;
    emailError = sent.error;
  } else {
    emailError = 'Mail provider is not configured; share the invite code or join link manually.';
  }

  return {
    invite,
    inviteCode: ws.inviteCode,
    inviteLink: joinLink,
    emailSent,
    from: emailFrom,
    emailError,
    workspace: sanitizeWorkspaceView(ws, actor.role, params.frontendOrigin),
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

  return {
    user: buildPublicUser(acc, ws, member),
    workspace: sanitizeWorkspaceView(ws, member.role, params.frontendOrigin),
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

export function upsertWorkspaceTeam(params: {
  workspaceId: string;
  actorEmail: string;
  name: string;
  department?: string;
  domain?: string;
  memberEmails: string[];
}): { domain: string; team: WorkspaceTeamGroup; teams: WorkspaceTeamGroup[] } {
  const ws = db.workspaces.find((w) => w.workspaceId === params.workspaceId);
  if (!ws) {
    const err = new Error('Workspace not found.');
    (err as any).statusCode = 404;
    throw err;
  }
  const actor = ws.members.find((m) => m.email.toLowerCase() === params.actorEmail.trim().toLowerCase());
  if (!actor || !isHierarchyRole(actor.role)) {
    const err = new Error('Only Hierarchy Leadership (CEO, CTO, CMO, CBO, HR) can manage teams.');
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

export function updateWorkspaceDomain(params: {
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
  if (!actor || !isHierarchyRole(actor.role)) {
    const err = new Error('Only Hierarchy Leadership can update the workspace domain.');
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

    publicUser = buildPublicUser(acc, ws, member);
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
    ? { ...publicUser, permissions, mustChangePassword: false }
    : {
        id: `usr-${email}`,
        email: iamRecord.email,
        name: iamRecord.name,
        role: iamRecord.role,
        companyId: resolvedOrgId,
        companyName: resolvedOrgName,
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
