import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { PermissionKey, WorkspaceUserRecord } from '../store/memoryStore.js';

export const ALL_PERMISSIONS: PermissionKey[] = [
  'manage_users',
  'manage_settings',
  'view_analytics',
  'access_talent',
  'make_hiring_decisions',
  'create_roadmaps',
  'assign_tasks',
  'resolve_blockers',
  'approve_leaves',
  'manage_meeting_policy',
];

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  manage_users: 'User & Permission Administration',
  manage_settings: 'Infrastructure & Integration Settings',
  view_analytics: 'Organization Velocity & DORA Analytics',
  access_talent: 'Talent Pipeline Access',
  make_hiring_decisions: 'Hiring Decisions & Trial Extensions',
  create_roadmaps: 'Strategic Roadmap Provisioning',
  assign_tasks: 'Assign Quests & Award Bonus XP',
  resolve_blockers: 'Acknowledge & Resolve P0 Blockers',
  approve_leaves: 'Approve Employee Leave & PTO',
  manage_meeting_policy: 'Meeting Policy & Executive Syncs',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<string, PermissionKey[]> = {
  SUPER_ADMIN: [...ALL_PERMISSIONS],
  CEO: [
    'manage_users',
    'manage_settings',
    'view_analytics',
    'access_talent',
    'make_hiring_decisions',
    'create_roadmaps',
    'assign_tasks',
    'resolve_blockers',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  CTO: [
    'manage_users',
    'manage_settings',
    'view_analytics',
    'access_talent',
    'make_hiring_decisions',
    'create_roadmaps',
    'assign_tasks',
    'resolve_blockers',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  CMO: [
    'view_analytics',
    'access_talent',
    'make_hiring_decisions',
    'create_roadmaps',
    'assign_tasks',
    'approve_leaves',
    'manage_meeting_policy',
    'manage_settings',
  ],
  CBO: [
    'view_analytics',
    'access_talent',
    'make_hiring_decisions',
    'create_roadmaps',
    'assign_tasks',
    'approve_leaves',
    'manage_meeting_policy',
    'manage_settings',
  ],
  HR: [
    'view_analytics',
    'access_talent',
    'make_hiring_decisions',
    'create_roadmaps',
    'assign_tasks',
    'approve_leaves',
    'manage_meeting_policy',
    'manage_settings',
    'resolve_blockers',
  ],
  TEAM_LEAD: ['view_analytics', 'access_talent', 'assign_tasks', 'approve_leaves'],
  DEVELOPER: [],
  MARKETER: [],
  OTHER: [],
  ENGINEER: [],
  INTERN: [],
  TRIAL_CANDIDATE: [],
};

export function sanitizePermissionsList(input: unknown): PermissionKey[] {
  if (!Array.isArray(input)) return [];
  const valid = new Set<PermissionKey>(ALL_PERMISSIONS);
  const out = new Set<PermissionKey>();
  for (const item of input) {
    if (typeof item === 'string' && valid.has(item as PermissionKey)) {
      out.add(item as PermissionKey);
    }
  }
  return Array.from(out);
}

export function computeEffectivePermissions(
  role: string,
  grants: PermissionKey[] = [],
  revokes: PermissionKey[] = []
): PermissionKey[] {
  const normalizedRole = String(role || 'ENGINEER').toUpperCase();
  if (normalizedRole === 'SUPER_ADMIN') {
    return [...ALL_PERMISSIONS];
  }
  const base = new Set<PermissionKey>(DEFAULT_ROLE_PERMISSIONS[normalizedRole] || []);
  for (const g of sanitizePermissionsList(grants)) base.add(g);
  for (const r of sanitizePermissionsList(revokes)) base.delete(r);
  return ALL_PERMISSIONS.filter((p) => base.has(p));
}

export function generateTempPassword(length = 16): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (chars.length < Math.max(12, length)) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 10) {
    return 'Password must be at least 10 characters long.';
  }
  if (!/[A-Z]/.test(password)) return 'Password must include at least one uppercase letter.';
  if (!/[a-z]/.test(password)) return 'Password must include at least one lowercase letter.';
  if (!/[0-9]/.test(password)) return 'Password must include at least one number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include at least one special character.';
  return null;
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  try {
    const derived = crypto.scryptSync(plain, parts[0], 64);
    const expected = Buffer.from(parts[1], 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  return env.supabaseServiceRoleKey || env.githubClientSecret || EPHEMERAL_SESSION_SECRET;
}

export interface SignedSessionPayload {
  email: string;
  role: string;
  orgId: string;
  exp: number;
}

export function signAuthToken(payload: Omit<SignedSessionPayload, 'exp'>, ttlHours = 24): string {
  const body: SignedSessionPayload = {
    email: payload.email.toLowerCase(),
    role: payload.role.toUpperCase(),
    orgId: payload.orgId,
    exp: Date.now() + ttlHours * 3_600_000,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): SignedSessionPayload | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest();
    const incomingSig = Buffer.from(sig, 'base64url');
    if (incomingSig.length !== expectedSig.length || !crypto.timingSafeEqual(incomingSig, expectedSig)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedSessionPayload;
    if (!parsed?.email || !parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface WorkspaceUserPublic {
  email: string;
  orgId: string;
  name: string;
  position: string;
  department: string;
  role: string;
  permissionGrants: PermissionKey[];
  permissionRevokes: PermissionKey[];
  effectivePermissions: PermissionKey[];
  mustChangePassword: boolean;
  status: 'Invited' | 'Active' | 'Suspended';
  invitedBy: string;
  invitedAt: string;
  lastLoginAt: string;
}

export function sanitizeWorkspaceUser(u: WorkspaceUserRecord): WorkspaceUserPublic {
  return {
    email: u.email,
    orgId: u.orgId || '',
    name: u.name,
    position: u.position || u.role.replace('_', ' '),
    department: u.department || 'Engineering',
    role: u.role,
    permissionGrants: sanitizePermissionsList(u.permissionGrants),
    permissionRevokes: sanitizePermissionsList(u.permissionRevokes),
    effectivePermissions: computeEffectivePermissions(u.role, u.permissionGrants, u.permissionRevokes),
    mustChangePassword: Boolean(u.mustChangePassword),
    status: u.status,
    invitedBy: u.invitedBy || '',
    invitedAt: u.invitedAt || '',
    lastLoginAt: u.lastLoginAt || '',
  };
}
