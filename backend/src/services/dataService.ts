import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import {
  store,
  StandupRecord,
  TaskRecord,
  LeaveRecord,
  MeetingRecord,
  ApplicantRecord,
  OrganizationRecord,
  SecurityAuditRecord,
} from '../store/memoryStore.js';

let cachedClient: SupabaseClient | null = null;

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

/* ─── Snake_case <-> CamelCase Row Mappers ─────────────────── */
const mapStandupFromDb = (r: any): StandupRecord => ({
  updateId: r.update_id,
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

const mapApplicantFromDb = (r: any): ApplicantRecord => ({
  appId: r.app_id,
  name: r.name,
  email: r.email,
  role: r.role,
  skills: r.skills,
  resumeUrl: r.resume_url,
  decision: r.decision,
  feedback: r.feedback,
  timestamp: r.timestamp,
});

const mapApplicantToDb = (a: ApplicantRecord) => ({
  app_id: a.appId,
  name: a.name,
  email: a.email,
  role: a.role,
  skills: a.skills,
  resume_url: a.resumeUrl,
  decision: a.decision,
  feedback: a.feedback || '',
  timestamp: a.timestamp,
});

const mapOrgFromDb = (r: any): OrganizationRecord => ({
  id: r.id,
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

const seededTables = new Set<string>();
const seedingInFlight = new Map<string, Promise<boolean>>();
let taskXpMutex: Promise<unknown> = Promise.resolve();

function withTaskXpLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = taskXpMutex.then(fn, fn);
  taskXpMutex = next.catch(() => {});
  return next;
}

async function seedTableOnce(
  table: string,
  op: () => PromiseLike<{ error: { message: string } | null }>
): Promise<boolean> {
  if (seededTables.has(table)) return true;
  const existing = seedingInFlight.get(table);
  if (existing) return existing;

  const p = (async () => {
    const ok = await execDbWrite(`seed-${table}`, op());
    if (ok) seededTables.add(table);
    return ok;
  })().finally(() => {
    seedingInFlight.delete(table);
  });

  seedingInFlight.set(table, p);
  return p;
}

async function execDbWrite(label: string, op: PromiseLike<{ error: { message: string } | null }>): Promise<boolean> {
  const { error } = await op;
  if (error) {
    console.warn(`[supabase:${label}] write warning:`, error.message);
    return false;
  }
  return true;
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
  public static async getEods(): Promise<StandupRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('standups').select('*').order('timestamp', { ascending: false }).limit(100);
      if (!error && data) {
        if (data.length > 0) return data.map(mapStandupFromDb);
        if (store.eods.length > 0) {
          await seedTableOnce('standups', () => sb.from('standups').upsert(store.eods.map(mapStandupToDb)));
        }
      }
    }
    return store.eods;
  }

  public static async createEod(item: StandupRecord, replaceExisting = false): Promise<void> {
    if (replaceExisting) {
      store.eods = [item, ...store.eods.filter((e) => e.internEmail.toLowerCase() !== item.internEmail.toLowerCase())];
    } else {
      store.eods.unshift(item);
      if (store.eods.length > 300) store.eods.length = 300;
    }
    const sb = getSupabaseClient();
    if (sb) {
      if (replaceExisting) {
        await execDbWrite('delete-eod', sb.from('standups').delete().ilike('intern_email', item.internEmail));
      }
      await execDbWrite('upsert-eod', sb.from('standups').upsert(mapStandupToDb(item)));
    }
  }

  public static async acknowledgeEod(updateId: string, feedback: string): Promise<StandupRecord | null> {
    const reviewStatus = '✅ Acknowledged & Unblocked by CTO';
    const ctoFeedback = feedback || 'Reviewed and unblocked by CTO.';

    const memItem = store.eods.find((e) => e.updateId === updateId);
    if (memItem) {
      memItem.reviewStatus = reviewStatus;
      memItem.ctoFeedback = ctoFeedback;
    }

    const sb = getSupabaseClient();
    if (sb) {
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
  public static async getTasks(): Promise<TaskRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('tasks').select('*').order('created_at', { ascending: false }).limit(250);
      if (!error && data) {
        if (data.length > 0) return data.map(mapTaskFromDb);
        if (store.tasks.length > 0) {
          await seedTableOnce('tasks', () => sb.from('tasks').upsert(store.tasks.map((t) => mapTaskToDb(t, false))));
        }
      }
    }
    return store.tasks;
  }

  public static async upsertTask(task: TaskRecord): Promise<void> {
    cacheTaskRepo(task.taskId, task.repo);
    const idx = store.tasks.findIndex((t) => t.taskId === task.taskId);
    if (idx >= 0) store.tasks[idx] = task;
    else {
      store.tasks.unshift(task);
      if (store.tasks.length > 500) store.tasks.length = 500;
    }

    const sb = getSupabaseClient();
    if (sb) {
      const ok = await execDbWrite('upsert-task', sb.from('tasks').upsert(mapTaskToDb(task, true)));
      if (!ok) {
        await execDbWrite('upsert-task-legacy', sb.from('tasks').upsert(mapTaskToDb(task, false)));
      }
    }
  }

  public static async upsertTasksBatch(tasks: TaskRecord[]): Promise<void> {
    for (const task of tasks) {
      cacheTaskRepo(task.taskId, task.repo);
      const idx = store.tasks.findIndex((t) => t.taskId === task.taskId);
      if (idx >= 0) store.tasks[idx] = task;
      else store.tasks.unshift(task);
    }
    if (store.tasks.length > 500) store.tasks.length = 500;
    const sb = getSupabaseClient();
    if (sb) {
      const ok = await execDbWrite('upsert-tasks-batch', sb.from('tasks').upsert(tasks.map((t) => mapTaskToDb(t, true))));
      if (!ok) {
        await execDbWrite('upsert-tasks-batch-legacy', sb.from('tasks').upsert(tasks.map((t) => mapTaskToDb(t, false))));
      }
    }
  }

  public static async updateTaskStatus(
    taskId: string,
    status: TaskRecord['status']
  ): Promise<{ task?: TaskRecord; xpAwarded?: number; assigneeName?: string }> {
    return withTaskXpLock(async () => {
      const sb = getSupabaseClient();
      let task: TaskRecord | undefined;
      if (sb) {
        const { data, error } = await sb.from('tasks').select('*').eq('task_id', taskId).maybeSingle();
        if (!error && data) task = mapTaskFromDb(data);
      }
      if (!task) {
        task = store.tasks.find((t) => t.taskId === taskId);
      }
      if (!task) return {};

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
        const team = await this.getTeam();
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

          const memIdx = store.team.findIndex((m) => m.email.toLowerCase() === member.email.toLowerCase());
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
  public static async getTeam() {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('team_members').select('*').order('total_xp', { ascending: false }).limit(250);
      if (!error && data) {
        if (data.length > 0) return data.map(mapTeamFromDb);
        if (store.team.length > 0) {
          await seedTableOnce('team_members', () => sb.from('team_members').upsert(store.team.map(mapTeamToDb)));
        }
      }
    }
    return store.team;
  }

  public static async upsertTeamMember(member: (typeof store.team)[number]): Promise<void> {
    const idx = store.team.findIndex((m) => m.email.toLowerCase() === member.email.toLowerCase());
    if (idx >= 0) store.team[idx] = { ...store.team[idx], ...member };
    else store.team.push(member);

    const sb = getSupabaseClient();
    if (sb) await execDbWrite('upsert-team-member', sb.from('team_members').upsert(mapTeamToDb(member)));
  }

  // ── Leaves ──
  public static async getLeaves(): Promise<LeaveRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('leaves').select('*').order('submitted_at', { ascending: false }).limit(250);
      if (!error && data) {
        if (data.length > 0) return data.map(mapLeaveFromDb);
        if (store.leaves.length > 0) {
          await seedTableOnce('leaves', () => sb.from('leaves').upsert(store.leaves.map((l) => mapLeaveToDb(l))));
        }
      }
    }
    return store.leaves;
  }

  public static async createLeave(leave: LeaveRecord): Promise<void> {
    store.leaves.unshift(leave);
    if (store.leaves.length > 300) store.leaves.length = 300;
    const sb = getSupabaseClient();
    if (sb) {
      const { error } = await sb.from('leaves').upsert(mapLeaveToDb(leave, true));
      if (error) {
        await execDbWrite('upsert-leave-compat', sb.from('leaves').upsert(mapLeaveToDb(leave, false)));
      }
    }
  }

  public static async updateLeaveStatus(
    leaveId: string,
    status: LeaveRecord['status'],
    approverEmail?: string
  ): Promise<LeaveRecord | null> {
    const sb = getSupabaseClient();
    let item: LeaveRecord | undefined;
    if (sb) {
      const { data, error } = await sb.from('leaves').select('*').eq('leave_id', leaveId).maybeSingle();
      if (!error && data) item = mapLeaveFromDb(data);
    }
    if (!item) item = store.leaves.find((l) => l.leaveId === leaveId);
    if (!item) return null;

    item.status = status;
    if (status === 'Approved') {
      item.streakProtected = true;
      item.tasksRescheduled = 2;
      item.approverEmail = approverEmail;
    }

    const memIdx = store.leaves.findIndex((l) => l.leaveId === leaveId);
    if (memIdx >= 0) store.leaves[memIdx] = item;

    if (sb) await execDbWrite('update-leave-status', sb.from('leaves').upsert(mapLeaveToDb(item)));
    return item;
  }

  // ── Meetings ──
  public static async getMeetings(): Promise<MeetingRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('meetings').select('*').order('scheduled_at', { ascending: false }).limit(250);
      if (!error && data) {
        if (data.length > 0) return data.map(mapMeetingFromDb);
        if (store.meetings.length > 0) {
          await seedTableOnce('meetings', () => sb.from('meetings').upsert(store.meetings.map(mapMeetingToDb)));
        }
      }
    }
    return store.meetings;
  }

  public static async createMeeting(meeting: MeetingRecord): Promise<void> {
    const idx = store.meetings.findIndex((m) => m.meetingId === meeting.meetingId);
    if (idx >= 0) store.meetings[idx] = meeting;
    else {
      store.meetings.unshift(meeting);
      if (store.meetings.length > 300) store.meetings.length = 300;
    }
    const sb = getSupabaseClient();
    if (sb) await execDbWrite('upsert-meeting', sb.from('meetings').upsert(mapMeetingToDb(meeting)));
  }

  public static async updateMeeting(meeting: MeetingRecord): Promise<void> {
    return this.createMeeting(meeting);
  }

  // ── Applicants ──
  public static async getApplicants(): Promise<ApplicantRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('applicants').select('*').order('timestamp', { ascending: false }).limit(250);
      if (!error && data) {
        if (data.length > 0) return data.map(mapApplicantFromDb);
        if (store.applicants.length > 0) {
          await seedTableOnce('applicants', () => sb.from('applicants').upsert(store.applicants.map(mapApplicantToDb)));
        }
      }
    }
    return store.applicants;
  }

  public static async createApplicant(appItem: ApplicantRecord): Promise<void> {
    store.applicants.unshift(appItem);
    if (store.applicants.length > 300) store.applicants.length = 300;
    const sb = getSupabaseClient();
    if (sb) await execDbWrite('upsert-applicant', sb.from('applicants').upsert(mapApplicantToDb(appItem)));
  }

  public static async decideApplicant(
    appId: string,
    decision: ApplicantRecord['decision'],
    feedback: string
  ): Promise<ApplicantRecord | null> {
    const sb = getSupabaseClient();
    let target: ApplicantRecord | undefined;
    if (sb) {
      const { data, error } = await sb.from('applicants').select('*').eq('app_id', appId).maybeSingle();
      if (!error && data) target = mapApplicantFromDb(data);
    }
    if (!target) target = store.applicants.find((a) => a.appId === appId);
    if (!target) return null;

    target.decision = decision;
    target.feedback = feedback || '';

    const memIdx = store.applicants.findIndex((a) => a.appId === appId);
    if (memIdx >= 0) store.applicants[memIdx] = target;

    if (sb) await execDbWrite('decide-applicant', sb.from('applicants').upsert(mapApplicantToDb(target)));
    return target;
  }

  // ── Organizations ──
  public static async getOrgs(): Promise<OrganizationRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const { data, error } = await sb.from('organizations').select('*').order('created_at', { ascending: false }).limit(200);
      if (!error && data) {
        if (data.length > 0) return data.map(mapOrgFromDb);
        if (store.orgs.length > 0) {
          await seedTableOnce('organizations', () => sb.from('organizations').upsert(store.orgs.map(mapOrgToDb)));
        }
      }
    }
    return store.orgs;
  }

  public static async createOrg(org: OrganizationRecord): Promise<void> {
    store.orgs.unshift(org);
    const sb = getSupabaseClient();
    if (sb) await execDbWrite('upsert-org', sb.from('organizations').upsert(mapOrgToDb(org)));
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

    if (sb) await execDbWrite('update-org', sb.from('organizations').upsert(mapOrgToDb(target)));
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
