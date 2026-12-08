import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { n8nOrgContext } from './slackService.js';
import {
  store,
  PermissionKey,
  StandupRecord,
  TaskRecord,
  TeamMemberRecord,
  WorkspaceUserRecord,
  LeaveRecord,
  MeetingRecord,
  ApplicantRecord,
  CandidateLink,
  OrganizationRecord,
  SecurityAuditRecord,
} from '../store/memoryStore.js';
import { sanitizePermissionsList } from './userAuthService.js';
import { RedisService } from './redisService.js';

let cachedClient: SupabaseClient | null = null;

const RUNTIME_STORE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.questo-runtime-store.json'
);
const LEGACY_WORKSPACE_USERS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.questo-workspace-users.json'
);

const supabaseAuthIdCache = new Map<string, string>();
let authUsersHydrated = false;

function mapAuthUserToWorkspaceUser(authUser: any): WorkspaceUserRecord | null {
  const iam = authUser?.app_metadata?.questo_iam;
  const email = String(authUser?.email || '').trim().toLowerCase();
  if (!iam || typeof iam !== 'object' || !email) return null;
  return {
    email,
    orgId: String(iam.orgId || '').trim(),
    name: String(iam.name || authUser?.user_metadata?.name || email.split('@')[0]),
    position: String(iam.position || ''),
    department: String(iam.department || 'Engineering'),
    role: String(iam.role || 'ENGINEER').toUpperCase(),
    permissionGrants: sanitizePermissionsList(iam.permissionGrants),
    permissionRevokes: sanitizePermissionsList(iam.permissionRevokes),
    passwordHash: String(iam.passwordHash || ''),
    mustChangePassword: Boolean(iam.mustChangePassword),
    isCreator: Boolean(iam.isCreator),
    status: iam.status === 'Suspended' || iam.status === 'Invited' ? iam.status : 'Active',
    invitedBy: String(iam.invitedBy || ''),
    invitedAt: String(iam.invitedAt || ''),
    lastLoginAt: String(iam.lastLoginAt || ''),
  };
}

async function findSupabaseAuthUserByEmail(sb: SupabaseClient, email: string): Promise<any | null> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  const cachedId = supabaseAuthIdCache.get(cleanEmail);
  if (cachedId) {
    try {
      const { data, error } = await sb.auth.admin.getUserById(cachedId);
      if (!error && data?.user) return data.user;
    } catch {
      /* cache miss or deleted user */
    }
    supabaseAuthIdCache.delete(cleanEmail);
  }
  try {
    for (let page = 1; page <= 10; page += 1) {
      const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data?.users?.length) break;
      let matched: any = null;
      for (const u of data.users) {
        const em = String(u.email || '').trim().toLowerCase();
        if (em) supabaseAuthIdCache.set(em, u.id);
        if (em === cleanEmail) matched = u;
      }
      if (matched) return matched;
      if (data.users.length < 200) break;
    }
  } catch {
    /* ignore auth admin read failures */
  }
  return null;
}

async function syncIamToSupabaseAuth(user: WorkspaceUserRecord, rawPassword?: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const cleanEmail = user.email.trim().toLowerCase();
  const iamPayload = {
    orgId: user.orgId || '',
    name: user.name,
    position: user.position,
    department: user.department,
    role: user.role,
    permissionGrants: user.permissionGrants,
    permissionRevokes: user.permissionRevokes,
    passwordHash: user.passwordHash,
    mustChangePassword: Boolean(user.mustChangePassword),
    isCreator: Boolean(user.isCreator),
    status: user.status,
    invitedBy: user.invitedBy,
    invitedAt: user.invitedAt,
    lastLoginAt: user.lastLoginAt,
  };
  const userMeta = {
    name: user.name,
    role: user.role,
    position: user.position,
    department: user.department,
    orgId: user.orgId || '',
  };

  try {
    const existing = await findSupabaseAuthUserByEmail(sb, cleanEmail);
    if (existing?.id) {
      supabaseAuthIdCache.set(cleanEmail, existing.id);
      await sb.auth.admin.updateUserById(existing.id, {
        ...(rawPassword ? { password: rawPassword } : {}),
        email_confirm: true,
        user_metadata: { ...(existing.user_metadata || {}), ...userMeta },
        app_metadata: { ...(existing.app_metadata || {}), questo_iam: iamPayload },
      });
      return;
    }
    if (rawPassword) {
      const { data } = await sb.auth.admin.createUser({
        email: cleanEmail,
        password: rawPassword,
        email_confirm: true,
        user_metadata: userMeta,
        app_metadata: { questo_iam: iamPayload },
      });
      if (data?.user?.id) supabaseAuthIdCache.set(cleanEmail, data.user.id);
    }
  } catch {
    /* non-fatal fallback: runtime store and workspace_users still persist */
  }
}

function loadRuntimeStore(): void {
  try {
    if (fs.existsSync(LEGACY_WORKSPACE_USERS_PATH)) {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_WORKSPACE_USERS_PATH, 'utf8'));
      if (Array.isArray(legacy)) {
        const byEmail = new Map(store.workspaceUsers.map((u) => [u.email.toLowerCase(), u]));
        for (const u of legacy) {
          if (u?.email) byEmail.set(String(u.email).toLowerCase(), u);
        }
        store.workspaceUsers = Array.from(byEmail.values());
      }
    }
  } catch {
    /* ignore legacy file errors */
  }
  try {
    if (!fs.existsSync(RUNTIME_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(RUNTIME_STORE_PATH, 'utf8'));
    if (!raw || typeof raw !== 'object') return;
    if (Array.isArray(raw.workspaceUsers)) {
      const keyOf = (u: WorkspaceUserRecord) => `${(u.email || '').toLowerCase()}::${u.orgId || ''}`;
      const byKey = new Map(store.workspaceUsers.map((u) => [keyOf(u), u]));
      for (const u of raw.workspaceUsers) {
        if (u?.email) byKey.set(keyOf(u), u);
      }
      store.workspaceUsers = Array.from(byKey.values());
    }
    if (raw.removedOrgMembers && typeof raw.removedOrgMembers === 'object') {
      for (const [org, list] of Object.entries(raw.removedOrgMembers)) {
        if (Array.isArray(list)) {
          store.removedOrgMembers[org] = Array.from(new Set(list.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)));
        }
      }
    }
    if (Array.isArray(raw.meetings)) {
      const byId = new Map(store.meetings.map((m) => [m.meetingId, m]));
      for (const m of raw.meetings) {
        if (m?.meetingId) byId.set(m.meetingId, m);
      }
      store.meetings = Array.from(byId.values());
    }
    if (Array.isArray(raw.team)) {
      const keyOf = (m: TeamMemberRecord) => `${(m.email || '').toLowerCase()}::${m.orgId || ''}`;
      const byKey = new Map(store.team.map((m) => [keyOf(m), m]));
      for (const m of raw.team) {
        if (m?.email) byKey.set(keyOf(m), m);
      }
      store.team = Array.from(byKey.values());
    }
    if (Array.isArray(raw.orgs)) {
      const byOrg = new Map(store.orgs.map((o) => [o.id, o]));
      for (const o of raw.orgs) {
        if (o?.id) byOrg.set(o.id, o);
      }
      store.orgs = Array.from(byOrg.values());
    }
    if (raw.userDevices && typeof raw.userDevices === 'object') {
      for (const [k, d] of Object.entries(raw.userDevices)) {
        if (d && typeof d === 'object' && (d as any).deviceId) {
          store.userDevices[k] = d as any;
        }
      }
    }
    if (Array.isArray(raw.jobOutbox)) {
      const byId = new Map(store.jobOutbox.map((j) => [j.id, j]));
      for (const j of raw.jobOutbox) {
        if (j?.id) byId.set(j.id, j);
      }
      store.jobOutbox = Array.from(byId.values()).slice(0, 500);
    }
  } catch {
    /* ignore malformed runtime snapshot */
  }
}

let workspaceMutationHook: ((orgId: string | undefined, label: string) => void) | null = null;
export function registerWorkspaceMutationHook(fn: (orgId: string | undefined, label: string) => void): void {
  workspaceMutationHook = fn;
}

function notifyWorkspaceMutation(orgId: string | undefined, label: string): void {
  if (!workspaceMutationHook || label === 'security_audit_logs' || label === 'insert-security-event') return;
  workspaceMutationHook(orgId || n8nOrgContext.getStore()?.orgId, label);
}

function saveRuntimeStore(): void {
  try {
    fs.writeFileSync(
      RUNTIME_STORE_PATH,
      JSON.stringify(
        {
          workspaceUsers: store.workspaceUsers,
          meetings: store.meetings,
          team: store.team,
          orgs: store.orgs,
          removedOrgMembers: store.removedOrgMembers,
          userDevices: store.userDevices,
          jobOutbox: store.jobOutbox.slice(0, 150),
        },
        null,
        2
      ),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    /* ignore read-only environments */
  }
  notifyWorkspaceMutation(undefined, 'runtime_store');
}

loadRuntimeStore();

function isValidConfig(val: string): boolean {
  return Boolean(val && val.trim().length > 10 && !val.includes('your-') && !val.includes('INSERT_'));
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isValidConfig(env.supabaseUrl) || !isValidConfig(env.supabaseServiceRoleKey)) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedClient;
}

/* ─── Tenant Org Scoping Helpers ─────────────────────────────── */
export const GOVERNING_ORG_ID = 'questo-global-platform';

export function normalizeOrgId(orgId?: string | null): string | undefined {
  const clean = String(orgId || '').trim();
  if (!clean || clean === GOVERNING_ORG_ID) return undefined;
  return clean;
}

export function resolveRequestOrgId(req: {
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
}): string | undefined {
  const hdr = req.headers?.['x-questo-org-id'] ?? req.headers?.['x-questo-org'];
  const hdrVal = Array.isArray(hdr) ? hdr[0] : hdr;
  const qVal = typeof req.query?.orgId === 'string' ? req.query.orgId : undefined;
  const bVal = typeof req.body?.orgId === 'string' ? req.body.orgId : undefined;
  return normalizeOrgId(hdrVal || qVal || bVal);
}

const recordOrgCache = new Map<string, string>();
function rememberRecordOrg(table: string, pk: string, orgId?: string): void {
  const clean = normalizeOrgId(orgId);
  notifyWorkspaceMutation(clean, table);
  if (!clean || !pk) return;
  const key = `${table}:${pk.toLowerCase()}`;
  if (recordOrgCache.size >= 2000 && !recordOrgCache.has(key)) {
    const oldest = recordOrgCache.keys().next().value;
    if (oldest) recordOrgCache.delete(oldest);
  }
  recordOrgCache.set(key, clean);
}

function resolveRecordOrg(table: string, pk: string, dbOrgId?: unknown): string {
  const fromDb = normalizeOrgId(typeof dbOrgId === 'string' ? dbOrgId : '');
  if (fromDb) return fromDb;
  return recordOrgCache.get(`${table}:${String(pk || '').toLowerCase()}`) || '';
}

function filterByOrg<T extends { orgId?: string }>(items: T[], orgId?: string): T[] {
  const clean = normalizeOrgId(orgId);
  if (!clean) return items;
  const low = clean.toLowerCase();
  return items.filter((item) => String(item.orgId || '').toLowerCase() === low);
}

function omitOrgFields<T extends Record<string, unknown>>(payload: T): Record<string, unknown> {
  const { org_id: _o, parent_org_id: _p, root_admin_email: _r, ...rest } = payload;
  return rest;
}

/* ─── Snake_case <-> CamelCase Row Mappers ─────────────────── */
const mapStandupFromDb = (r: any): StandupRecord => ({
  updateId: r.update_id,
  orgId: resolveRecordOrg('standups', r.update_id, r.org_id),
  timestamp: r.timestamp,
  internEmail: r.intern_email,
  internName: r.intern_name,
  doneYesterday: r.done_yesterday,
  plannedToday: r.planned_today,
  blockers: r.blockers,
  hasBlocker: Boolean(r.has_blocker),
  sentimentHealth: r.sentiment_health,
  extractedRisks: r.extracted_risks,
  xpAwarded: r.xp_awarded,
  reviewStatus: r.review_status,
  ctoFeedback: r.cto_feedback,
});

const mapStandupToDb = (s: StandupRecord) => ({
  update_id: s.updateId,
  org_id: normalizeOrgId(s.orgId) || '',
  timestamp: s.timestamp,
  intern_email: s.internEmail,
  intern_name: s.internName,
  done_yesterday: s.doneYesterday,
  planned_today: s.plannedToday,
  blockers: s.blockers,
  has_blocker: s.hasBlocker,
  sentiment_health: s.sentimentHealth,
  extracted_risks: s.extractedRisks,
  xp_awarded: s.xpAwarded,
  review_status: s.reviewStatus,
  cto_feedback: s.ctoFeedback,
});

const normalizeTaskStatus = (status: unknown): TaskRecord['status'] => {
  if (status === 'In Progress' || status === 'Ready' || status === 'In Review' || status === 'Done' || status === 'Backlog') {
    return status;
  }
  if (status === 'Blocked') return 'Ready';
  return 'Backlog';
};

const taskRepoCache = new Map<string, string>();
function cacheTaskRepo(taskId: string, repo?: string): void {
  if (!repo) return;
  const key = taskId.toUpperCase();
  if (taskRepoCache.size >= 500 && !taskRepoCache.has(key)) {
    const oldest = taskRepoCache.keys().next().value;
    if (oldest) taskRepoCache.delete(oldest);
  }
  taskRepoCache.set(key, repo);
}

const mapTaskFromDb = (r: any): TaskRecord => ({
  taskId: r.task_id,
  orgId: resolveRecordOrg('tasks', r.task_id, r.org_id),
  title: r.title,
  description: r.description,
  assignee: r.assignee,
  assigneeEmail: r.assignee_email,
  priority: r.priority,
  status: normalizeTaskStatus(r.status),
  xpBounty: r.xp_bounty,
  createdAt: r.created_at,
  deadline: r.deadline,
  completedAt: r.completed_at ?? undefined,
  blockerDetails: r.blocker_details ?? undefined,
  repo: r.repo ?? taskRepoCache.get(String(r.task_id || '').toUpperCase()) ?? undefined,
  tags: Array.isArray(r.tags) ? r.tags : [],
});

const mapTaskToDb = (t: TaskRecord, includeRepo = true) => ({
  task_id: t.taskId,
  org_id: normalizeOrgId(t.orgId) || '',
  title: t.title,
  description: t.description,
  assignee: t.assignee,
  assignee_email: t.assigneeEmail,
  priority: t.priority,
  status: t.status,
  xp_bounty: t.xpBounty,
  created_at: t.createdAt,
  deadline: t.deadline,
  completed_at: t.completedAt ?? null,
  blocker_details: t.blockerDetails ?? null,
  ...(includeRepo ? { repo: t.repo ?? null } : {}),
  tags: t.tags || [],
});

const mapTeamFromDb = (r: any) => ({
  email: r.email,
  orgId: resolveRecordOrg('team_members', r.email, r.org_id),
  name: r.name,
  role: r.role,
  title: r.title,
  department: r.department,
  reportsTo: r.reports_to,
  totalXp: r.total_xp,
  level: r.level,
  streakDays: r.streak_days,
  tasksCompleted: r.tasks_completed,
  deliveryReliability: r.delivery_reliability,
  avatarColor: r.avatar_color,
  initials: r.initials,
  joinedAt: r.joined_at,
  status: r.status,
});

const mapTeamToDb = (m: (typeof store.team)[number]) => ({
  email: m.email,
  org_id: normalizeOrgId(m.orgId) || '',
  name: m.name,
  role: m.role,
  title: m.title,
  department: m.department,
  reports_to: m.reportsTo,
  total_xp: m.totalXp,
  level: m.level,
  streak_days: m.streakDays,
  tasks_completed: m.tasksCompleted,
  delivery_reliability: m.deliveryReliability,
  avatar_color: m.avatarColor,
  initials: m.initials,
  joined_at: m.joinedAt,
  status: m.status,
});

const mapLeaveFromDb = (r: any): LeaveRecord => ({
  leaveId: r.leave_id,
  orgId: resolveRecordOrg('leaves', r.leave_id, r.org_id),
  employeeEmail: r.employee_email,
  employeeName: r.employee_name,
  leaveType: r.leave_type,
  startDate: r.start_date,
  endDate: r.end_date,
  daysCount: r.days_count,
  reason: r.reason,
  documentName: r.document_name ?? undefined,
  documentUrl: r.document_url ?? undefined,
  status: r.status,
  approverEmail: r.approver_email ?? undefined,
  streakProtected: Boolean(r.streak_protected),
  tasksRescheduled: r.tasks_rescheduled,
  submittedAt: r.submitted_at,
});

const mapLeaveToDb = (l: LeaveRecord, includeDocumentCols = true) => ({
  leave_id: l.leaveId,
  org_id: normalizeOrgId(l.orgId) || '',
  employee_email: l.employeeEmail,
  employee_name: l.employeeName,
  leave_type: l.leaveType,
  start_date: l.startDate,
  end_date: l.endDate,
  days_count: l.daysCount,
  reason: l.reason,
  ...(includeDocumentCols
    ? {
        document_name: l.documentName ?? null,
        document_url: l.documentUrl ?? null,
      }
    : {}),
  status: l.status,
  approver_email: l.approverEmail ?? null,
  streak_protected: l.streakProtected,
  tasks_rescheduled: l.tasksRescheduled,
  submitted_at: l.submittedAt,
});

const mapMeetingFromDb = (r: any): MeetingRecord => ({
  meetingId: r.meeting_id,
  orgId: resolveRecordOrg('meetings', r.meeting_id, r.org_id),
  title: r.title,
  attendees: Array.isArray(r.attendees) ? r.attendees : [],
  meetLink: r.meet_link,
  scheduledAt: r.scheduled_at,
  duration: r.duration,
  type: r.type,
  agenda: Array.isArray(r.agenda) ? r.agenda : [],
  createdBy: r.created_by,
  status: r.status,
});

const mapMeetingToDb = (m: MeetingRecord) => ({
  meeting_id: m.meetingId,
  org_id: normalizeOrgId(m.orgId) || '',
  title: m.title,
  attendees: m.attendees || [],
  meet_link: m.meetLink,
  scheduled_at: m.scheduledAt,
  duration: m.duration,
  type: m.type,
  agenda: m.agenda || [],
  created_by: m.createdBy,
  status: m.status,
});

const applicantExtraMap = new Map<string, { githubUrl: string; otherLinks: CandidateLink[] }>();

function rememberApplicantExtras(app: ApplicantRecord): void {
  if (!app.appId) return;
  const githubUrl = String(app.githubUrl || '').trim();
  const otherLinks = Array.isArray(app.otherLinks) ? app.otherLinks : [];
  if (githubUrl || otherLinks.length > 0) {
    applicantExtraMap.set(app.appId, { githubUrl, otherLinks });
  }
}

const mapApplicantFromDb = (r: any): ApplicantRecord => {
  const cached = applicantExtraMap.get(r.app_id);
  const rawLinks = Array.isArray(r.other_links)
    ? r.other_links
    : typeof r.other_links === 'string'
    ? (() => {
        try {
          return JSON.parse(r.other_links);
        } catch {
          return [];
        }
      })()
    : [];
  return {
    appId: r.app_id,
    orgId: resolveRecordOrg('applicants', r.app_id, r.org_id),
    name: r.name,
    email: r.email,
    role: r.role,
    skills: r.skills,
    resumeUrl: r.resume_url,
    githubUrl: String(r.github_url ?? cached?.githubUrl ?? '').trim(),
    otherLinks: rawLinks.length > 0 ? rawLinks : cached?.otherLinks || [],
    decision: r.decision,
    feedback: r.feedback,
    timestamp: r.timestamp,
  };
};

const mapApplicantToDb = (a: ApplicantRecord, includeExtras = true) => ({
  app_id: a.appId,
  org_id: normalizeOrgId(a.orgId) || '',
  name: a.name,
  email: a.email,
  role: a.role,
  skills: a.skills,
  resume_url: a.resumeUrl,
  ...(includeExtras
    ? {
        github_url: String(a.githubUrl || '').trim(),
        other_links: Array.isArray(a.otherLinks) ? a.otherLinks : [],
      }
    : {}),
  decision: a.decision,
  feedback: a.feedback || '',
  timestamp: a.timestamp,
});

const mapOrgFromDb = (r: any): OrganizationRecord => ({
  id: r.id,
  parentOrgId: r.parent_org_id || GOVERNING_ORG_ID,
  rootAdminEmail: r.root_admin_email || '',
  name: r.name,
  slug: r.slug,
  status: r.status,
  plan: r.plan,
  currency: r.currency,
  memberCount: r.member_count,
  aiTokensUsed: r.ai_tokens_used,
  createdAt: r.created_at,
  region: r.region,
});

const mapOrgToDb = (o: OrganizationRecord) => ({
  id: o.id,
  parent_org_id: o.parentOrgId || GOVERNING_ORG_ID,
  root_admin_email: o.rootAdminEmail || '',
  name: o.name,
  slug: o.slug,
  status: o.status,
  plan: o.plan,
  currency: o.currency,
  member_count: o.memberCount,
  ai_tokens_used: o.aiTokensUsed,
  created_at: o.createdAt,
  region: o.region,
});

const mapWorkspaceUserFromDb = (r: any): WorkspaceUserRecord => ({
  email: String(r.email || '').toLowerCase(),
  orgId: resolveRecordOrg('workspace_users', r.email, r.org_id),
  name: String(r.name || ''),
  position: String(r.position || ''),
  department: String(r.department || 'Engineering'),
  role: String(r.role || 'ENGINEER').toUpperCase(),
  permissionGrants: sanitizePermissionsList(r.permission_grants) as PermissionKey[],
  permissionRevokes: sanitizePermissionsList(r.permission_revokes) as PermissionKey[],
  passwordHash: String(r.password_hash || ''),
  mustChangePassword: Boolean(r.must_change_password),
  status: r.status === 'Suspended' ? 'Suspended' : r.status === 'Active' ? 'Active' : 'Invited',
  invitedBy: String(r.invited_by || ''),
  invitedAt: String(r.invited_at || ''),
  lastLoginAt: String(r.last_login_at || ''),
});

const mapWorkspaceUserToDb = (u: WorkspaceUserRecord) => ({
  email: u.email.toLowerCase(),
  org_id: normalizeOrgId(u.orgId) || '',
  name: u.name,
  position: u.position || '',
  department: u.department || 'Engineering',
  role: u.role.toUpperCase(),
  permission_grants: u.permissionGrants || [],
  permission_revokes: u.permissionRevokes || [],
  password_hash: u.passwordHash || '',
  must_change_password: Boolean(u.mustChangePassword),
  status: u.status,
  invited_by: u.invitedBy || '',
  invited_at: u.invitedAt || '',
  last_login_at: u.lastLoginAt || '',
});

const mapSecurityFromDb = (r: any): SecurityAuditRecord => ({
  id: r.id,
  createdAt: r.created_at,
  category: r.category === 'AUTH' ? 'AUTH' : 'SECURITY',
  action: r.action,
  severity: r.severity === 'CRITICAL' || r.severity === 'WARN' ? r.severity : 'INFO',
  actorEmail: r.actor_email || '',
  actorName: r.actor_name || '',
  actorRole: r.actor_role || '',
  companyId: r.company_id || '',
  route: r.route || '',
  method: r.method || '',
  ipAddress: r.ip_address || '',
  userAgent: r.user_agent || '',
  metadata: r.metadata && typeof r.metadata === 'object' ? r.metadata : undefined,
});

const mapSecurityToDb = (s: SecurityAuditRecord) => ({
  id: s.id,
  created_at: s.createdAt,
  category: s.category,
  action: s.action,
  severity: s.severity,
  actor_email: s.actorEmail,
  actor_name: s.actorName,
  actor_role: s.actorRole,
  company_id: s.companyId,
  route: s.route,
  method: s.method,
  ip_address: s.ipAddress,
  user_agent: s.userAgent,
  metadata: s.metadata || {},
});

function withTaskXpLock<T>(lockScope: string, fn: () => Promise<T>): Promise<T> {
  return RedisService.withDistributedLock(`task-xp:${lockScope}`, 10_000, fn);
}

async function execDbWrite(label: string, op: PromiseLike<{ error: { message: string } | null }>): Promise<boolean> {
  const { error } = await op;
  if (error) {
    console.warn(`[supabase:${label}] write warning:`, error.message);
    return false;
  }
  notifyWorkspaceMutation(undefined, label);
  return true;
}

async function fetchTableScoped<T extends { orgId?: string }>(
  sb: SupabaseClient,
  table: string,
  orderCol: string,
  limit: number,
  mapper: (r: any) => T,
  orgId?: string
): Promise<T[] | null> {
  const cleanOrg = normalizeOrgId(orgId);
  if (cleanOrg) {
    const { data, error } = await sb
      .from(table)
      .select('*')
      .ilike('org_id', cleanOrg)
      .order(orderCol, { ascending: false })
      .limit(limit);
    if (!error && data) return data.map(mapper);
    // Fallback if org_id migration hasn't been applied in Postgres yet
    const fallback = await sb.from(table).select('*').order(orderCol, { ascending: false }).limit(limit);
    if (!fallback.error && fallback.data) return filterByOrg(fallback.data.map(mapper), cleanOrg);
    return null;
  }
  const { data, error } = await sb.from(table).select('*').order(orderCol, { ascending: false }).limit(limit);
  if (!error && data) return data.map(mapper);
  return null;
}

async function upsertRowCompat(
  sb: SupabaseClient,
  table: string,
  label: string,
  row: Record<string, unknown>,
  altRow?: Record<string, unknown>
): Promise<void> {
  const ok = await execDbWrite(label, sb.from(table).upsert(row));
  if (ok) return;
  const fallback = altRow ?? omitOrgFields(row);
  const okAlt = await execDbWrite(`${label}-compat`, sb.from(table).upsert(fallback));
  if (!okAlt && altRow) {
    await execDbWrite(`${label}-legacy`, sb.from(table).upsert(omitOrgFields(altRow)));
  }
}

function matchesOrgScope(recordOrgId: string | undefined, scopedOrgId?: string): boolean {
  const cleanScope = normalizeOrgId(scopedOrgId);
  if (!cleanScope) return true;
  const cleanRec = normalizeOrgId(recordOrgId);
  return !cleanRec || cleanRec.toLowerCase() === cleanScope.toLowerCase();
}

/* ─── Unified DataService (Supabase Postgres -> Memory Fallback) ─ */
export class DataService {
  public static async checkHealth(): Promise<{
    configured: boolean;
    connected: boolean;
    message?: string;
  }> {
    const sb = getSupabaseClient();
    if (!sb) {
      return {
        configured: false,
        connected: false,
        message: env.supabaseUrl
          ? 'SUPABASE_SERVICE_ROLE_KEY not set in backend/.env'
          : 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY not set in backend/.env',
      };
    }
    const [coreCheck, opsCheck] = await Promise.all([
      sb.from('companies').select('id').limit(1),
      sb.from('tasks').select('task_id').limit(1),
    ]);
    if (coreCheck.error) {
      return { configured: true, connected: false, message: coreCheck.error.message };
    }
    if (opsCheck.error) {
      return {
        configured: true,
        connected: false,
        message: `Operational tables missing (${opsCheck.error.message}) — run supabase/migrations/202611260001_operations_tables.sql`,
      };
    }
    return { configured: true, connected: true };
  }

  // ── Standups ──
  public static async getEods(orgId?: string): Promise<StandupRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const rows = await fetchTableScoped(sb, 'standups', 'timestamp', 100, mapStandupFromDb, orgId);
      if (rows) return rows;
    }
    return filterByOrg(store.eods, orgId);
  }

  public static async createEod(item: StandupRecord, replaceExisting = false): Promise<void> {
    const cleanOrg = normalizeOrgId(item.orgId) || '';
    const scopedItem: StandupRecord = { ...item, orgId: cleanOrg };
    rememberRecordOrg('standups', scopedItem.updateId, cleanOrg);

    if (replaceExisting) {
      store.eods = [
        scopedItem,
        ...store.eods.filter(
          (e) =>
            !(
              e.internEmail.toLowerCase() === scopedItem.internEmail.toLowerCase() &&
              (e.orgId || '') === cleanOrg
            )
        ),
      ];
    } else {
      store.eods.unshift(scopedItem);
      if (store.eods.length > 300) store.eods.length = 300;
    }
    const sb = getSupabaseClient();
    if (sb) {
      if (replaceExisting) {
        const delQuery = cleanOrg
          ? sb.from('standups').delete().ilike('intern_email', scopedItem.internEmail).eq('org_id', cleanOrg)
          : sb.from('standups').delete().ilike('intern_email', scopedItem.internEmail);
        const deleted = await execDbWrite('delete-eod', delQuery);
        if (!deleted && cleanOrg) {
          await execDbWrite('delete-eod-compat', sb.from('standups').delete().ilike('intern_email', scopedItem.internEmail));
        }
      }
      await upsertRowCompat(sb, 'standups', 'upsert-eod', mapStandupToDb(scopedItem));
    }
  }

  public static async acknowledgeEod(updateId: string, feedback: string, orgId?: string): Promise<StandupRecord | null> {
    const reviewStatus = '✅ Acknowledged & Unblocked by CTO';
    const ctoFeedback = feedback || 'Reviewed and unblocked by CTO.';

    const memItem = store.eods.find((e) => e.updateId === updateId);
    if (memItem && !matchesOrgScope(memItem.orgId, orgId)) return null;
    if (memItem) {
      memItem.reviewStatus = reviewStatus;
      memItem.ctoFeedback = ctoFeedback;
    }

    const sb = getSupabaseClient();
    if (sb) {
      const existing = await sb.from('standups').select('*').eq('update_id', updateId).maybeSingle();
      if (!existing.error && existing.data) {
        const mappedExisting = mapStandupFromDb(existing.data);
        if (!matchesOrgScope(mappedExisting.orgId, orgId)) return null;
      }
      const { data, error } = await sb
        .from('standups')
        .update({ review_status: reviewStatus, cto_feedback: ctoFeedback })
        .eq('update_id', updateId)
        .select()
        .maybeSingle();
      if (!error && data) return mapStandupFromDb(data);
    }

    return memItem || null;
  }

  // ── Tasks ──
  public static async getTasks(orgId?: string): Promise<TaskRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const rows = await fetchTableScoped(sb, 'tasks', 'created_at', 250, mapTaskFromDb, orgId);
      if (rows) return rows;
    }
    return filterByOrg(store.tasks, orgId);
  }

  /** Quests by id. Unlike getTasks this is not limited to the newest rows, so old roadmap quests are still found. */
  public static async getTasksByIds(ids: string[], orgId?: string): Promise<TaskRecord[]> {
    const want = new Set(ids.map((i) => String(i).toUpperCase()));
    if (want.size === 0) return [];
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('tasks').select('*').in('task_id', ids.slice(0, 500));
      if (!error && data) return filterByOrg(data.map(mapTaskFromDb), orgId);
    }
    return filterByOrg(store.tasks.filter((t) => want.has(t.taskId.toUpperCase())), orgId);
  }

  public static async upsertTask(task: TaskRecord): Promise<void> {
    const scopedTask: TaskRecord = { ...task, orgId: normalizeOrgId(task.orgId) || '' };
    rememberRecordOrg('tasks', scopedTask.taskId, scopedTask.orgId);
    cacheTaskRepo(scopedTask.taskId, scopedTask.repo);

    const idx = store.tasks.findIndex((t) => t.taskId === scopedTask.taskId);
    if (idx >= 0) store.tasks[idx] = scopedTask;
    else {
      store.tasks.unshift(scopedTask);
      if (store.tasks.length > 500) store.tasks.length = 500;
    }

    const sb = getSupabaseClient();
    if (sb) {
      await upsertRowCompat(sb, 'tasks', 'upsert-task', mapTaskToDb(scopedTask, true), mapTaskToDb(scopedTask, false));
    }
  }

  /** Returns false when a database is configured but refused every form of the write (the quests then exist in memory only). */
  public static async upsertTasksBatch(tasks: TaskRecord[]): Promise<boolean> {
    const scopedTasks = tasks.map((task) => {
      const cleanOrg = normalizeOrgId(task.orgId) || '';
      const scopedTask: TaskRecord = { ...task, orgId: cleanOrg };
      rememberRecordOrg('tasks', scopedTask.taskId, cleanOrg);
      cacheTaskRepo(scopedTask.taskId, scopedTask.repo);
      const idx = store.tasks.findIndex((t) => t.taskId === scopedTask.taskId);
      if (idx >= 0) store.tasks[idx] = scopedTask;
      else store.tasks.unshift(scopedTask);
      return scopedTask;
    });
    if (store.tasks.length > 500) store.tasks.length = 500;
    const sb = getSupabaseClient();
    if (sb) {
      const ok = await execDbWrite('upsert-tasks-batch', sb.from('tasks').upsert(scopedTasks.map((t) => mapTaskToDb(t, true))));
      if (ok) return true;
      const okLegacy = await execDbWrite(
        'upsert-tasks-batch-compat',
        sb.from('tasks').upsert(scopedTasks.map((t) => omitOrgFields(mapTaskToDb(t, true))))
      );
      if (okLegacy) return true;
      return Boolean(
        await execDbWrite(
          'upsert-tasks-batch-legacy',
          sb.from('tasks').upsert(scopedTasks.map((t) => omitOrgFields(mapTaskToDb(t, false))))
        )
      );
    }
    return true;
  }

  public static async updateTaskStatus(
    taskId: string,
    status: TaskRecord['status'],
    orgId?: string
  ): Promise<{ task?: TaskRecord; xpAwarded?: number; assigneeName?: string }> {
    const xpLockKey = `${normalizeOrgId(orgId) || 'global'}:${String(taskId).toUpperCase()}`;
    return withTaskXpLock(xpLockKey, async () => {
      const sb = getSupabaseClient();
      let task: TaskRecord | undefined;
      if (sb) {
        const { data, error } = await sb.from('tasks').select('*').eq('task_id', taskId).maybeSingle();
        if (!error && data) task = mapTaskFromDb(data);
      }
      if (!task) {
        task = store.tasks.find((t) => t.taskId === taskId);
      }
      if (!task || !matchesOrgScope(task.orgId, orgId)) return {};

      const prevStatus = task.status;
      task.status = status;
      task.completedAt =
        status === 'Done' && prevStatus !== 'Done'
          ? new Date().toISOString().replace('T', ' ').substring(0, 19)
          : status === 'Done'
          ? task.completedAt
          : undefined;

      await this.upsertTask(task);

      let xpDiff = 0;
      if (status === 'Done' && prevStatus !== 'Done') xpDiff = task.xpBounty;
      else if (status !== 'Done' && prevStatus === 'Done') xpDiff = -task.xpBounty;

      if (xpDiff !== 0) {
        const team = await this.getTeam(task.orgId || orgId);
        const assigneeEmail = (task.assigneeEmail || '').toLowerCase();
        const assigneeName = (task.assignee || '').toLowerCase();
        const member = team.find(
          (m) =>
            (assigneeEmail && m.email.toLowerCase() === assigneeEmail) ||
            (assigneeName && m.name.toLowerCase() === assigneeName)
        );
        if (member) {
          const nextXp = Math.max(0, (member.totalXp || 0) + xpDiff);
          const nextCompleted =
            xpDiff > 0 ? (member.tasksCompleted || 0) + 1 : Math.max(0, (member.tasksCompleted || 0) - 1);
          const nextLevel = Math.floor(Math.sqrt(nextXp / 50)) + 1;
          member.totalXp = nextXp;
          member.tasksCompleted = nextCompleted;
          member.level = nextLevel;

          const memIdx = store.team.findIndex(
            (m) => m.email.toLowerCase() === member.email.toLowerCase() && (m.orgId || '') === (member.orgId || '')
          );
          if (memIdx >= 0) {
            store.team[memIdx].totalXp = nextXp;
            store.team[memIdx].tasksCompleted = nextCompleted;
            store.team[memIdx].level = nextLevel;
          }

          if (sb) {
            await execDbWrite(
              'update-team-xp',
              sb
                .from('team_members')
                .update({
                  total_xp: nextXp,
                  tasks_completed: nextCompleted,
                  level: nextLevel,
                })
                .eq('email', member.email)
            );
          }
        }
      }

      return {
        task,
        xpAwarded: xpDiff > 0 ? task.xpBounty : undefined,
        assigneeName: task.assignee,
      };
    });
  }

  // ── Team ──
  public static isMemberRemovedFromOrg(orgId: string | undefined, email: string): boolean {
    const cleanOrg = normalizeOrgId(orgId);
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanOrg || !cleanEmail) return false;
    if ((store.removedOrgMembers[cleanOrg] || []).includes(cleanEmail)) return true;
    const targetLow = cleanOrg.toLowerCase();
    return Object.entries(store.removedOrgMembers).some(
      ([k, list]) => k.toLowerCase() === targetLow && (list || []).includes(cleanEmail)
    );
  }

  public static markMemberRemovedFromOrg(orgId: string | undefined, email: string): void {
    const cleanOrg = normalizeOrgId(orgId);
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanOrg || !cleanEmail) return;
    const prev = store.removedOrgMembers[cleanOrg] || [];
    if (!prev.includes(cleanEmail)) {
      store.removedOrgMembers[cleanOrg] = [...prev, cleanEmail];
      saveRuntimeStore();
    }
  }

  public static clearMemberRemovedFromOrg(orgId: string | undefined, email: string): void {
    const cleanOrg = normalizeOrgId(orgId);
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanOrg || !cleanEmail) return;
    const prev = store.removedOrgMembers[cleanOrg];
    if (prev && prev.includes(cleanEmail)) {
      store.removedOrgMembers[cleanOrg] = prev.filter((e) => e !== cleanEmail);
      saveRuntimeStore();
    }
  }

  public static async getTeam(orgId?: string) {
    const sb = getSupabaseClient();
    const localScoped = filterByOrg(store.team, orgId);
    if (sb) {
      const rows = await fetchTableScoped(sb, 'team_members', 'total_xp', 250, mapTeamFromDb, orgId);
      if (rows) {
        if (!orgId) return rows;
        const merged = new Map<string, TeamMemberRecord>(
          rows.map((m) => [m.email.toLowerCase(), { ...m, orgId: m.orgId || '' }])
        );
        for (const localRow of localScoped) {
          const em = localRow.email.toLowerCase();
          if (!merged.has(em)) merged.set(em, { ...localRow, orgId: localRow.orgId || '' });
        }
        return Array.from(merged.values()).filter((m) => !this.isMemberRemovedFromOrg(orgId, m.email));
      }
    }
    return orgId ? localScoped.filter((m) => !this.isMemberRemovedFromOrg(orgId, m.email)) : localScoped;
  }

  /** One person's stats row. team_members is keyed by email alone, so there is at most one row in Postgres. */
  public static async getTeamMemberByEmail(email: string, orgId?: string): Promise<TeamMemberRecord | null> {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return null;
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('team_members').select('*').ilike('email', cleanEmail).limit(1);
      if (!error && Array.isArray(data)) return data[0] ? mapTeamFromDb(data[0]) : null;
    }
    const cleanOrg = normalizeOrgId(orgId) || '';
    const matches = store.team.filter((m) => m.email.toLowerCase() === cleanEmail);
    return (
      matches.find((m) => (m.orgId || '') === cleanOrg) ||
      matches.find((m) => !normalizeOrgId(m.orgId)) ||
      matches[0] ||
      null
    );
  }

  /** Upsert a profile (name, role, org…) without resetting XP, streak, level or delivery stats already earned. */
  public static async upsertTeamProfile(member: TeamMemberRecord): Promise<void> {
    const prior = await this.getTeamMemberByEmail(member.email, member.orgId);
    if (!prior) return this.upsertTeamMember(member);
    await this.upsertTeamMember({
      ...member,
      totalXp: prior.totalXp,
      level: prior.level,
      streakDays: prior.streakDays,
      tasksCompleted: prior.tasksCompleted,
      deliveryReliability: prior.deliveryReliability,
      joinedAt: prior.joinedAt || member.joinedAt,
    });
  }

  public static async upsertTeamMember(member: (typeof store.team)[number]): Promise<void> {
    const cleanOrg = normalizeOrgId(member.orgId) || '';
    const scopedMember = { ...member, orgId: cleanOrg };
    this.clearMemberRemovedFromOrg(cleanOrg, scopedMember.email);
    rememberRecordOrg('team_members', scopedMember.email, cleanOrg);

    let idx = store.team.findIndex(
      (m) => m.email.toLowerCase() === scopedMember.email.toLowerCase() && (m.orgId || '') === cleanOrg
    );
    if (idx < 0 && cleanOrg) {
      // Upgrade legacy unscoped team record (orgId === '') instead of leaving a duplicate
      idx = store.team.findIndex(
        (m) => m.email.toLowerCase() === scopedMember.email.toLowerCase() && !(m.orgId || '')
      );
    }
    if (idx >= 0) store.team[idx] = { ...store.team[idx], ...scopedMember };
    else store.team.push(scopedMember);
    saveRuntimeStore();

    const sb = getSupabaseClient();
    if (sb) await upsertRowCompat(sb, 'team_members', 'upsert-team-member', mapTeamToDb(scopedMember));
  }

  public static async updateTeamMemberRole(
    email: string,
    role: string,
    orgId?: string,
    title?: string,
    department?: string
  ): Promise<TeamMemberRecord | null> {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOrg = normalizeOrgId(orgId) || '';
    const team = await this.getTeam(cleanOrg || undefined);
    const existing = team.find((m) => m.email.toLowerCase() === cleanEmail);
    if (!existing || !matchesOrgScope(existing.orgId, cleanOrg)) return null;

    const updated: TeamMemberRecord = {
      ...existing,
      orgId: existing.orgId || cleanOrg,
      role: String(role).toUpperCase(),
      title: typeof title === 'string' && title.trim() ? title.trim() : String(role).replace('_', ' '),
      department: typeof department === 'string' && department.trim() ? department.trim() : existing.department,
    };
    await this.upsertTeamMember(updated);
    return updated;
  }

  public static async removeTeamMember(email: string, orgId?: string): Promise<boolean> {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOrg = normalizeOrgId(orgId) || '';
    if (!cleanEmail) return false;

    const team = await this.getTeam(cleanOrg || undefined);
    const existing = team.find((m) => m.email.toLowerCase() === cleanEmail);
    if (!existing || !matchesOrgScope(existing.orgId, cleanOrg)) return false;

    store.team = store.team.filter(
      (m) => !(m.email.toLowerCase() === cleanEmail && (!cleanOrg || (m.orgId || '') === cleanOrg))
    );
    if (cleanOrg) this.markMemberRemovedFromOrg(cleanOrg, cleanEmail);
    recordOrgCache.delete(`team_members:${cleanEmail}`);
    saveRuntimeStore();

    const sb = getSupabaseClient();
    if (sb) {
      const delQuery = cleanOrg
        ? sb.from('team_members').delete().ilike('email', cleanEmail).eq('org_id', cleanOrg)
        : sb.from('team_members').delete().ilike('email', cleanEmail);
      const ok = await execDbWrite('delete-team-member', delQuery);
      if (!ok && cleanOrg) {
        await execDbWrite('delete-team-member-compat', sb.from('team_members').delete().ilike('email', cleanEmail));
      }
    }
    return true;
  }

  // ── Workspace Users (IAM / Enterprise RBAC) ──
  public static async getWorkspaceUsers(orgId?: string): Promise<WorkspaceUserRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const rows = await fetchTableScoped(sb, 'workspace_users', 'invited_at', 300, mapWorkspaceUserFromDb, orgId);
      if (rows) {
        const merged = new Map(rows.map((u) => [`${u.email.toLowerCase()}::${u.orgId || ''}`, u]));
        for (const u of filterByOrg(store.workspaceUsers, orgId)) {
          const k = `${u.email.toLowerCase()}::${u.orgId || ''}`;
          if (!merged.has(k)) merged.set(k, u);
        }
        return Array.from(merged.values()).filter((u) => !this.isMemberRemovedFromOrg(orgId, u.email));
      }
      if (!authUsersHydrated) {
        authUsersHydrated = true;
        try {
          const { data } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
          for (const authUser of data?.users || []) {
            const em = String(authUser.email || '').trim().toLowerCase();
            if (em) supabaseAuthIdCache.set(em, authUser.id);
            const mapped = mapAuthUserToWorkspaceUser(authUser);
            if (
              mapped &&
              !store.workspaceUsers.some(
                (u) => u.email.toLowerCase() === mapped.email && (u.orgId || '') === (mapped.orgId || '')
              )
            ) {
              store.workspaceUsers.push(mapped);
            }
          }
        } catch {
          /* ignore */
        }
      }
    }
    const local = filterByOrg(store.workspaceUsers, orgId);
    return orgId ? local.filter((u) => !this.isMemberRemovedFromOrg(orgId, u.email)) : local;
  }

  public static async getWorkspaceUserByEmail(email: string, orgId?: string): Promise<WorkspaceUserRecord | null> {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOrg = normalizeOrgId(orgId) || '';
    if (!cleanEmail) return null;
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('workspace_users').select('*').ilike('email', cleanEmail).limit(10);
      if (!error && Array.isArray(data) && data.length > 0) {
        const mapped = data.map(mapWorkspaceUserFromDb);
        const hit = cleanOrg ? mapped.find((u) => (u.orgId || '').toLowerCase() === cleanOrg.toLowerCase()) : mapped[0];
        if (hit) return hit;
        if (!cleanOrg && mapped[0]) return mapped[0];
      }
    }
    const localMatches = store.workspaceUsers.filter((u) => u.email.toLowerCase() === cleanEmail);
    const localHit = cleanOrg
      ? localMatches.find((u) => (u.orgId || '').toLowerCase() === cleanOrg.toLowerCase()) || localMatches.find((u) => !u.orgId)
      : localMatches[0];
    if (localHit) return localHit;
    if (sb) {
      const authUser = await findSupabaseAuthUserByEmail(sb, cleanEmail);
      const mapped = mapAuthUserToWorkspaceUser(authUser);
      if (mapped && (!cleanOrg || !mapped.orgId || mapped.orgId === cleanOrg)) {
        store.workspaceUsers.unshift(mapped);
        return mapped;
      }
    }
    return null;
  }

  public static async verifySupabasePassword(email: string, password: string): Promise<{ verified: boolean; user?: any }> {
    if (!env.supabaseUrl || !env.supabaseServiceRoleKey || !email || !password) return { verified: false };
    try {
      const stateless = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await stateless.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (!error && data?.user) return { verified: true, user: data.user };
    } catch {
      /* ignore */
    }
    return { verified: false };
  }

  public static async upsertWorkspaceUser(user: WorkspaceUserRecord, rawPassword?: string): Promise<void> {
    const cleanOrg = normalizeOrgId(user.orgId) || '';
    const cleanEmail = user.email.trim().toLowerCase();
    const scopedUser: WorkspaceUserRecord = { ...user, email: cleanEmail, orgId: cleanOrg };
    this.clearMemberRemovedFromOrg(cleanOrg, cleanEmail);
    rememberRecordOrg('workspace_users', cleanEmail, cleanOrg);

    const idx = store.workspaceUsers.findIndex(
      (u) => u.email.toLowerCase() === cleanEmail && ((u.orgId || '') === cleanOrg || !(u.orgId || ''))
    );
    if (idx >= 0) store.workspaceUsers[idx] = scopedUser;
    else store.workspaceUsers.unshift(scopedUser);
    saveRuntimeStore();

    const sb = getSupabaseClient();
    if (sb) {
      await execDbWrite('upsert-workspace-user', sb.from('workspace_users').upsert(mapWorkspaceUserToDb(scopedUser)));
      await syncIamToSupabaseAuth(scopedUser, rawPassword);
    }
  }

  public static async removeWorkspaceUser(email: string, orgId?: string): Promise<boolean> {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOrg = normalizeOrgId(orgId) || '';
    if (!cleanEmail) return false;

    const existing = await this.getWorkspaceUserByEmail(cleanEmail, cleanOrg);
    if (!existing || !matchesOrgScope(existing.orgId, cleanOrg)) return false;

    store.workspaceUsers = store.workspaceUsers.filter(
      (u) => !(u.email.toLowerCase() === cleanEmail && (!cleanOrg || (u.orgId || '') === cleanOrg))
    );
    if (cleanOrg) this.markMemberRemovedFromOrg(cleanOrg, cleanEmail);
    recordOrgCache.delete(`workspace_users:${cleanEmail}`);
    saveRuntimeStore();

    const sb = getSupabaseClient();
    if (sb) {
      const q = cleanOrg
        ? sb.from('workspace_users').delete().ilike('email', cleanEmail).eq('org_id', cleanOrg)
        : sb.from('workspace_users').delete().ilike('email', cleanEmail);
      await execDbWrite('delete-workspace-user', q);
      try {
        const authUser = await findSupabaseAuthUserByEmail(sb, cleanEmail);
        if (authUser?.id && authUser?.app_metadata?.questo_iam) {
          const nextAppMeta = { ...authUser.app_metadata };
          delete nextAppMeta.questo_iam;
          await sb.auth.admin.updateUserById(authUser.id, { app_metadata: nextAppMeta });
        }
      } catch {
        /* ignore */
      }
    }
    return true;
  }

  // ── Leaves ──
  public static async getLeaves(orgId?: string): Promise<LeaveRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const rows = await fetchTableScoped(sb, 'leaves', 'submitted_at', 250, mapLeaveFromDb, orgId);
      if (rows) return rows;
    }
    return filterByOrg(store.leaves, orgId);
  }

  public static async createLeave(leave: LeaveRecord): Promise<void> {
    const scopedLeave: LeaveRecord = { ...leave, orgId: normalizeOrgId(leave.orgId) || '' };
    rememberRecordOrg('leaves', scopedLeave.leaveId, scopedLeave.orgId);

    store.leaves.unshift(scopedLeave);
    if (store.leaves.length > 300) store.leaves.length = 300;
    const sb = getSupabaseClient();
    if (sb) {
      await upsertRowCompat(sb, 'leaves', 'upsert-leave', mapLeaveToDb(scopedLeave, true), mapLeaveToDb(scopedLeave, false));
    }
  }

  public static async updateLeaveStatus(
    leaveId: string,
    status: LeaveRecord['status'],
    approverEmail?: string,
    orgId?: string
  ): Promise<LeaveRecord | null> {
    const sb = getSupabaseClient();
    let item: LeaveRecord | undefined;
    if (sb) {
      const { data, error } = await sb.from('leaves').select('*').eq('leave_id', leaveId).maybeSingle();
      if (!error && data) item = mapLeaveFromDb(data);
    }
    if (!item) item = store.leaves.find((l) => l.leaveId === leaveId);
    if (!item || !matchesOrgScope(item.orgId, orgId)) return null;

    item.status = status;
    // The streak freeze is derived from approved leave days, so it is on exactly while the leave is approved.
    item.streakProtected = status === 'Approved';
    if (status === 'Approved') item.approverEmail = approverEmail;

    const memIdx = store.leaves.findIndex((l) => l.leaveId === leaveId);
    if (memIdx >= 0) store.leaves[memIdx] = item;

    if (sb) await upsertRowCompat(sb, 'leaves', 'update-leave-status', mapLeaveToDb(item, true), mapLeaveToDb(item, false));
    return item;
  }

  /** Records how many quests were really moved or extended for this leave (replaces the old hardcoded 2). */
  public static async setLeaveRescheduledCount(leaveId: string, count: number, orgId?: string): Promise<void> {
    const sb = getSupabaseClient();
    let item = store.leaves.find((l) => l.leaveId === leaveId);
    if (!item && sb) {
      const { data, error } = await sb.from('leaves').select('*').eq('leave_id', leaveId).maybeSingle();
      if (!error && data) item = mapLeaveFromDb(data);
    }
    if (!item || !matchesOrgScope(item.orgId, orgId)) return;
    item.tasksRescheduled = Math.max(0, Math.round(count));
    const memIdx = store.leaves.findIndex((l) => l.leaveId === leaveId);
    if (memIdx >= 0) store.leaves[memIdx] = item;
    if (sb) await upsertRowCompat(sb, 'leaves', 'update-leave-rescheduled', mapLeaveToDb(item, true), mapLeaveToDb(item, false));
  }

  // ── Meetings ──
  public static async getMeetings(orgId?: string): Promise<MeetingRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const rows = await fetchTableScoped(sb, 'meetings', 'scheduled_at', 250, mapMeetingFromDb, orgId);
      if (rows) return rows;
    }
    return filterByOrg(store.meetings, orgId);
  }

  public static async createMeeting(meeting: MeetingRecord): Promise<void> {
    const scopedMeeting: MeetingRecord = { ...meeting, orgId: normalizeOrgId(meeting.orgId) || '' };
    rememberRecordOrg('meetings', scopedMeeting.meetingId, scopedMeeting.orgId);

    const idx = store.meetings.findIndex((m) => m.meetingId === scopedMeeting.meetingId);
    if (idx >= 0) store.meetings[idx] = scopedMeeting;
    else {
      store.meetings.unshift(scopedMeeting);
      if (store.meetings.length > 300) store.meetings.length = 300;
    }
    saveRuntimeStore();
    const sb = getSupabaseClient();
    if (sb) await upsertRowCompat(sb, 'meetings', 'upsert-meeting', mapMeetingToDb(scopedMeeting));
  }

  public static async updateMeeting(meeting: MeetingRecord): Promise<void> {
    return this.createMeeting(meeting);
  }

  // ── Applicants ──
  public static async getApplicants(orgId?: string): Promise<ApplicantRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const rows = await fetchTableScoped(sb, 'applicants', 'timestamp', 250, mapApplicantFromDb, orgId);
      if (rows) return rows;
    }
    return filterByOrg(store.applicants, orgId);
  }

  public static async createApplicant(appItem: ApplicantRecord): Promise<void> {
    const scopedApp: ApplicantRecord = { ...appItem, orgId: normalizeOrgId(appItem.orgId) || '' };
    rememberRecordOrg('applicants', scopedApp.appId, scopedApp.orgId);
    rememberApplicantExtras(scopedApp);

    store.applicants.unshift(scopedApp);
    if (store.applicants.length > 300) store.applicants.length = 300;
    const sb = getSupabaseClient();
    if (sb) {
      await upsertRowCompat(
        sb,
        'applicants',
        'upsert-applicant',
        mapApplicantToDb(scopedApp, true),
        mapApplicantToDb(scopedApp, false)
      );
    }
  }

  public static async decideApplicant(
    appId: string,
    decision: ApplicantRecord['decision'],
    feedback: string,
    orgId?: string
  ): Promise<ApplicantRecord | null> {
    const sb = getSupabaseClient();
    let target: ApplicantRecord | undefined;
    if (sb) {
      const { data, error } = await sb.from('applicants').select('*').eq('app_id', appId).maybeSingle();
      if (!error && data) target = mapApplicantFromDb(data);
    }
    if (!target) target = store.applicants.find((a) => a.appId === appId);
    if (!target || !matchesOrgScope(target.orgId, orgId)) return null;

    target.decision = decision;
    target.feedback = feedback || '';

    const memIdx = store.applicants.findIndex((a) => a.appId === appId);
    if (memIdx >= 0) store.applicants[memIdx] = target;

    if (sb) {
      await upsertRowCompat(
        sb,
        'applicants',
        'decide-applicant',
        mapApplicantToDb(target, true),
        mapApplicantToDb(target, false)
      );
    }
    return target;
  }

  // ── Organizations ──
  public static async getOrgs(): Promise<OrganizationRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('organizations').select('*').order('created_at', { ascending: false }).limit(200);
      if (!error && data) return data.map(mapOrgFromDb);
    }
    return store.orgs;
  }

  public static async createOrg(org: OrganizationRecord): Promise<void> {
    const normalizedOrg: OrganizationRecord = {
      ...org,
      parentOrgId: org.parentOrgId || GOVERNING_ORG_ID,
      rootAdminEmail: org.rootAdminEmail || '',
    };
    store.orgs.unshift(normalizedOrg);
    saveRuntimeStore();
    const sb = getSupabaseClient();
    if (sb) await upsertRowCompat(sb, 'organizations', 'upsert-org', mapOrgToDb(normalizedOrg));
  }

  public static async updateOrg(
    orgId: string,
    patch: Partial<Pick<OrganizationRecord, 'plan' | 'status' | 'memberCount'>>
  ): Promise<OrganizationRecord | null> {
    const sb = getSupabaseClient();
    let target: OrganizationRecord | undefined;
    if (sb) {
      const { data, error } = await sb.from('organizations').select('*').eq('id', orgId).maybeSingle();
      if (!error && data) target = mapOrgFromDb(data);
    }
    if (!target) target = store.orgs.find((o) => o.id === orgId);
    if (!target) return null;

    if (patch.plan) target.plan = patch.plan;
    if (patch.status) target.status = patch.status;
    if (typeof patch.memberCount === 'number' && Number.isFinite(patch.memberCount)) {
      target.memberCount = Math.max(1, Math.round(patch.memberCount));
    }

    const memIdx = store.orgs.findIndex((o) => o.id === orgId);
    if (memIdx >= 0) store.orgs[memIdx] = target;
    saveRuntimeStore();

    if (sb) await upsertRowCompat(sb, 'organizations', 'update-org', mapOrgToDb(target));
    return target;
  }

  // ── Security & Login Audit Logs ──
  public static async recordSecurityEvent(record: SecurityAuditRecord): Promise<void> {
    store.securityLogs.unshift(record);
    if (store.securityLogs.length > 250) store.securityLogs.pop();

    const sb = getSupabaseClient();
    if (sb) {
      await execDbWrite(
        'insert-security-audit',
        sb.from('security_audit_logs').upsert(mapSecurityToDb(record))
      );
    }
  }

  public static async getSecurityEvents(limit = 150): Promise<SecurityAuditRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb
        .from('security_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && data) {
        return data.map(mapSecurityFromDb);
      }
    }
    return store.securityLogs.slice(0, limit);
  }
}
