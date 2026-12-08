import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { MeetingRecord, store, TaskRecord } from './store/memoryStore.js';
import { callGasGateway } from './services/gasGateway.js';
import { AiService } from './services/aiService.js';
import { DataService, GOVERNING_ORG_ID, resolveRequestOrgId } from './services/dataService.js';
import { aiRouter } from './routes/ai.js';
import { githubWebhookRouter, githubApiRouter } from './routes/github.js';
import { integrationsRouter } from './routes/integrations.js';
import { usersRouter } from './routes/users.js';
import { workspacesRouter } from './routes/workspaces.js';
import { companyRouter } from './routes/company.js';
import { devicesRouter } from './routes/devices.js';
import { adminJobsRouter } from './routes/jobs.js';
import { startPipelineWatchdog } from './services/pipelineWatchdog.js';
import { ensureMigrationSchema, closePgPool, getPgStatus } from './services/pgPool.js';
import { RedisService } from './services/redisService.js';
import { RabbitService } from './services/rabbitService.js';
import { OutboxService } from './services/outboxService.js';
import { registerOutboxWorkers } from './services/outboxWorkers.js';
import { submitStandup } from './services/standupSubmission.js';
import { StandupAgent, startStandupAgent } from './services/standupAgent.js';
import { standupAgentRouter } from './routes/standupAgent.js';
import { roadmapsRouter } from './routes/roadmaps.js';
import { startRoadmapReviews } from './services/roadmapService.js';
import { meetingNotesRouter } from './routes/meetingNotes.js';
import { startMeetingNotes } from './services/meetingNotesService.js';
import { leaveRebalanceRouter, loadLeaveContext, mayDecideLeave, parseAssignments, requireActor } from './routes/leaveRebalance.js';
import { decideLeave, startLeaveRebalance, summaryFor as summarizeRebalance } from './services/leaveRebalance.js';
import { asIsoDate, dayNumber } from './services/handoverPlanner.js';
import {
  DeviceSessionService,
  IDLE_CUTOFF_MINUTES,
  IDLE_CUTOFF_MS,
  sanitizeDeviceSummary,
} from './services/deviceSessionService.js';
import {
  authenticateRequestActor,
  backfillTeamDirectory,
  canDelegateAccess,
  canInviteMembers,
  canManageMembers,
  getAllWorkspaceDirectoryEntries,
  getConnectedWorkspaceIds,
  getNetworkTeamDirectory,
  getWorkspaceAdminSnapshot,
  getWorkspaceMemberRole,
  getWorkspaceTeamDirectory,
  HIERARCHY_ROLES,
  isHierarchyRole,
  isWorkspaceCreator,
  removeWorkspaceMember,
  resolveTeamMemberEmails,
  syncWorkspaceMembership,
  WorkspaceActor,
} from './services/workspaceService.js';
import { verifyAuthToken, computeEffectivePermissions } from './services/userAuthService.js';
import { n8nOrgContext, SlackService } from './services/slackService.js';
import { WorkVerificationService } from './services/workVerificationService.js';
import { buildMeetingIcs, provisionRealMeetingRoom } from './services/meetingProvider.js';
import {
  getMailProviderName,
  getMailSenderAddress,
  isHostingerMailConfigured,
  isMailConfigured,
  isSmtpConfigured,
  renderQuestOEmailTemplate,
  resolveHostingerMailbox,
  sendEmail,
  verifySmtpConnection,
} from './services/mailService.js';
import { isValidEmail, randomIdSuffix } from './utils/security.js';

const app = express();

const allowedOrigins = Array.from(
  new Set(
    [
      ...env.frontendUrl.split(',').map((u) => u.trim().replace(/\/$/, '')),
      env.frontendUrl.includes('://questo.sbs') ? 'https://www.questo.sbs' : '',
      ...(env.nodeEnv !== 'production' ? ['http://localhost:5173', 'http://localhost:4173'] : []),
    ].filter(Boolean)
  )
);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use('/api/webhooks/github', githubWebhookRouter);
app.use('/webhook/github', githubWebhookRouter);
app.use('/api/ai/transcribe', express.json({ limit: '25mb' }));
app.use('/api/ai/talent/parse-resume', express.json({ limit: '15mb' }));
app.use('/api/hr-mail/send', express.json({ limit: '20mb' }));
app.use('/api/auth/activity', express.text({ type: 'text/plain', limit: '32kb' }));
// Slack signs the exact request bytes, so keep them for /slack/webhook verification.
const keepSlackRawBody = (req: express.Request, _res: express.Response, buf: Buffer) => {
  if (req.originalUrl.startsWith('/api/integrations/slack/')) (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
};
app.use(express.json({ limit: '4mb', verify: keepSlackRawBody }));
app.use('/api/integrations/slack', express.urlencoded({ extended: false, limit: '1mb', verify: keepSlackRawBody }));
// Every n8n dispatch made while serving this request carries its tenant org.
app.use((req, _res, next) => n8nOrgContext.run({ orgId: resolveRequestOrgId(req) }, next));

/* ─── Root & Health Service Discovery ──────────────────────── */
app.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'questo-backend',
    environment: env.nodeEnv,
    health: '/health',
  });
});

app.get('/health', async (_req, res) => {
  const dbHealth = await DataService.checkHealth();
  const aiStatus = AiService.getStatus();
  res.json({
    status: 'ok',
    service: 'questo-backend',
    environment: env.nodeEnv,
    port: env.port,
    uptimeSeconds: Math.round(process.uptime()),
    integrations: {
      supabaseConfigured: dbHealth.configured,
      supabaseConnected: dbHealth.connected,
      supabaseNote: env.nodeEnv === 'production' && !dbHealth.connected ? 'Database check failed' : dbHealth.message,
      gasConfigured: Boolean(env.gasWebAppUrl),
      aiConfigured: aiStatus.isLive,
      aiProvider: aiStatus.provider,
      aiFallbackProvider: aiStatus.fallbackProvider,
      audioConfigured: aiStatus.isAudioLive,
      audioProvider: aiStatus.audioProvider,
      audioModel: aiStatus.audioModel,
      githubWebhookConfigured: Boolean(env.githubWebhookSecret),
      slackConfigured: SlackService.isConfigured(),
      mailConfigured: isMailConfigured(),
      smtpConfigured: isSmtpConfigured(),
      mailProvider: getMailProviderName(),
      mailFrom: getMailSenderAddress(),
      postgresDirect: getPgStatus(),
      redis: RedisService.getStatus(),
      rabbitmq: RabbitService.getStatus(),
      outboxWorkerId: OutboxService.getWorkerId(),
    },
    timestamp: new Date().toISOString(),
  });
});

/* ─── Daily Standups / EODs ────────────────────────────────── */
/**
 * `?scope=network` widens a read to the workspace plus its connected workspaces. Signed-in members only.
 * Returns undefined for a normal read, null after answering 401/403, or the org ids to read.
 */
async function networkScope(req: express.Request, res: express.Response): Promise<string[] | null | undefined> {
  if (req.query.scope !== 'network') return undefined;
  const orgId = resolveRequestOrgId(req);
  const gate = await authenticateRequestActor(req.headers, orgId);
  if (!gate.ok) {
    res.status(gate.status).json({ status: 'error', message: gate.message });
    return null;
  }
  const own = gate.actor.isSuperAdmin ? orgId : gate.actor.orgId;
  return own ? [own, ...getConnectedWorkspaceIds(own)] : [];
}

app.get('/api/eods', async (req, res) => {
  const network = await networkScope(req, res);
  if (network === null) return;
  if (network) {
    const lists = await Promise.all(network.map((id) => DataService.getEods(id)));
    return res.json({ status: 'success', scope: 'network', eods: lists.flat() });
  }
  const orgId = resolveRequestOrgId(req);
  if (env.gasWebAppUrl && !orgId) {
    try {
      const json = await callGasGateway('GET_INTERN_EODS', { limit: 30 });
      if (json?.status === 'success' && Array.isArray(json.eods)) {
        return res.json({ status: 'success', source: 'gas', eods: json.eods });
      }
    } catch (err) {
      console.warn('[backend] GAS GET_INTERN_EODS fallback:', err);
    }
  }
  const eods = await DataService.getEods(orgId);
  res.json({ status: 'success', eods });
});

app.post('/api/eods', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const {
    internName,
    internEmail,
    tasksCompleted,
    challengesOvercome,
    blockers,
    tomorrowPlan,
    replaceExisting,
    sentiment,
    isHardBlocker,
  } = req.body || {};
  if (!isValidEmail(internEmail) || typeof tasksCompleted !== 'string' || !tasksCompleted.trim()) {
    return res.status(400).json({ status: 'error', message: 'Valid internEmail and tasksCompleted are required' });
  }

  const { item: newItem, hasBlocker, verification } = await submitStandup({
    orgId,
    internName,
    internEmail,
    tasksCompleted,
    challengesOvercome,
    blockers,
    tomorrowPlan,
    replaceExisting,
    sentiment,
    isHardBlocker,
  });
  StandupAgent.markSubmittedElsewhere(newItem);

  res.status(201).json({
    status: 'success',
    result: {
      ...newItem,
      verification,
      suggestedAdvice: hasBlocker
        ? 'CTO intervention recommended: Unblock dependency or allocate infra quota.'
        : 'Maintain current velocity and milestone pacing.',
      riskLevel: hasBlocker ? '🔴 High Risk' : '🟢 Low',
    },
  });
});

app.patch('/api/eods/:id/acknowledge', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const { id } = req.params;
  const { feedback } = req.body || {};
  const item = await DataService.acknowledgeEod(id, feedback, orgId);
  if (!item) {
    return res.status(404).json({ status: 'error', message: 'Standup update not found' });
  }
  void SlackService.notifyOperationalEvent({
    type: 'STANDUP_ACKNOWLEDGED',
    internName: item.internName,
    updateId: item.updateId,
    feedback: typeof feedback === 'string' ? feedback : undefined,
  });
  res.json({ status: 'success', item });
});

/* ─── Tasks & Quests ───────────────────────────────────────── */
app.get('/api/tasks', async (req, res) => {
  const network = await networkScope(req, res);
  if (network === null) return;
  if (network) {
    const lists = await Promise.all(network.map((id) => DataService.getTasks(id)));
    return res.json({ status: 'success', scope: 'network', tasks: lists.flat() });
  }
  const base = await requireActor(req, res);
  if (!base) return;
  const tasks = await DataService.getTasks(base.orgId || undefined);
  res.json({ status: 'success', tasks });
});

/** Quest ids are global: a request may not overwrite a quest that belongs to another workspace. */
async function foreignTaskIds(ids: string[], orgId: string): Promise<string[]> {
  const existing = await DataService.getTasksByIds(ids);
  return existing.filter((t) => t.orgId && t.orgId.toLowerCase() !== orgId.toLowerCase()).map((t) => t.taskId);
}

app.post('/api/tasks', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const orgId = base.orgId;
  const raw = req.body || {};
  if (!raw?.taskId || !raw?.title) {
    return res.status(400).json({ status: 'error', message: 'taskId and title are required' });
  }
  const task: TaskRecord = {
    taskId: String(raw.taskId).trim(),
    orgId: orgId || '',
    title: String(raw.title).trim(),
    description: String(raw.description || ''),
    assignee: String(raw.assignee || 'Unassigned').trim(),
    assigneeEmail: String(raw.assigneeEmail || '').trim(),
    priority: raw.priority || 'P2 - Medium',
    status: VALID_TASK_STATUSES.includes(raw.status) ? raw.status : 'Backlog',
    xpBounty: Number.isFinite(Number(raw.xpBounty)) ? Math.max(0, Number(raw.xpBounty)) : 30,
    createdAt: String(raw.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19)),
    deadline: String(raw.deadline || ''),
    completedAt: raw.completedAt ? String(raw.completedAt) : undefined,
    blockerDetails: raw.blockerDetails ? String(raw.blockerDetails) : undefined,
    repo: raw.repo ? String(raw.repo).trim() : undefined,
    tags: Array.isArray(raw.tags) ? raw.tags.map((t: unknown) => String(t)).slice(0, 12) : [],
  };
  if (orgId && (await foreignTaskIds([task.taskId], orgId)).length) {
    return res.status(409).json({ status: 'error', message: 'That quest id belongs to another workspace.' });
  }
  await DataService.upsertTask(task);
  if (task.priority === 'P0 - Blocker') {
    void SlackService.notifyOperationalEvent({
      type: 'TASK_BLOCKED',
      taskId: task.taskId,
      title: task.title,
      assignee: task.assignee || task.assigneeEmail || 'Unassigned',
      priority: task.priority,
    });
  }
  res.status(201).json({ status: 'success', task });
});

app.post('/api/tasks/batch', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const orgId = base.orgId;
  const incoming = Array.isArray(req.body?.tasks) ? (req.body.tasks as TaskRecord[]) : [];
  if (incoming.length === 0) {
    return res.status(400).json({ status: 'error', message: 'tasks array is required' });
  }
  if (incoming.length > 100) {
    return res.status(400).json({ status: 'error', message: 'Batch limit exceeded (max 100 tasks per request)' });
  }
  const normalized: TaskRecord[] = incoming
    .filter((t) => t?.taskId && t?.title)
    .map((raw) => ({
      taskId: String(raw.taskId).trim(),
      orgId: orgId || (typeof raw.orgId === 'string' ? raw.orgId : '') || '',
      title: String(raw.title).trim(),
      description: String(raw.description || ''),
      assignee: String(raw.assignee || 'Unassigned').trim(),
      assigneeEmail: String(raw.assigneeEmail || '').trim(),
      priority: raw.priority || 'P2 - Medium',
      status: VALID_TASK_STATUSES.includes(raw.status) ? raw.status : 'Backlog',
      xpBounty: Number.isFinite(Number(raw.xpBounty)) ? Math.max(0, Number(raw.xpBounty)) : 30,
      createdAt: String(raw.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19)),
      deadline: String(raw.deadline || ''),
      tags: Array.isArray(raw.tags) ? raw.tags.map((t) => String(t)).slice(0, 12) : [],
      ...(raw.repo ? { repo: String(raw.repo).trim() } : {}),
    }));
  if (normalized.length === 0) {
    return res.status(400).json({ status: 'error', message: 'Each task requires taskId and title' });
  }
  if (orgId && (await foreignTaskIds(normalized.map((t) => t.taskId), orgId)).length) {
    return res.status(409).json({ status: 'error', message: 'One of those quest ids belongs to another workspace.' });
  }
  if (!(await DataService.upsertTasksBatch(normalized))) {
    return res.status(502).json({ status: 'error', message: 'The database did not accept the quests. Try again.' });
  }
  const tasks = await DataService.getTasks(orgId);
  res.status(201).json({ status: 'success', count: normalized.length, tasks });
});

const VALID_TASK_STATUSES: TaskRecord['status'][] = ['Backlog', 'In Progress', 'Ready', 'In Review', 'Done'];
const VALID_LEAVE_STATUSES = ['Pending', 'Approved', 'Rejected'] as const;
const VALID_APPLICANT_DECISIONS = [
  'Application Received',
  'Application Reviewed',
  'Under Review',
  'Offer Extended',
  'Archived',
  'Pending',
  'Selected',
  'Rejected',
] as const;

app.patch('/api/tasks/:id/status', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const orgId = base.orgId;
  const { id } = req.params;
  const { status } = req.body || {};
  if (!VALID_TASK_STATUSES.includes(status)) {
    return res.status(400).json({
      status: 'error',
      message: `Invalid status. Must be one of: ${VALID_TASK_STATUSES.join(', ')}`,
    });
  }
  const result = await DataService.updateTaskStatus(id, status, orgId);
  if (!result.task) {
    return res.status(404).json({ status: 'error', message: 'Task not found' });
  }
  const verification =
    status === 'In Review' || status === 'Done'
      ? (
          await OutboxService.executeAndTrack(
            {
              orgId: result.task.orgId || orgId,
              jobType: 'verify_task',
              routingKey: 'verify.task',
              payload: { taskId: result.task.taskId, orgId: result.task.orgId || orgId, source: 'task-status' },
            },
            () => WorkVerificationService.verifyTask(result.task!)
          )
        ).value.verification
      : undefined;
  if (status === 'Done') {
    SlackService.enqueueOperationalEvent({
      type: 'TASK_COMPLETED',
      taskId: result.task.taskId,
      title: result.task.title,
      assignee: result.task.assignee || result.task.assigneeEmail || 'Unassigned',
      xpAwarded: result.xpAwarded,
    });
  }
  res.json({ status: 'success', ...result, ...(verification ? { verification } : {}) });
});

/* ─── Team ─────────────────────────────────────────────────── */
app.get('/api/team', async (req, res) => {
  const network = await networkScope(req, res);
  if (network === null) return;
  if (network) {
    return res.json({ status: 'success', scope: 'network', team: network.length ? await getNetworkTeamDirectory(network[0]) : [] });
  }
  const orgId = resolveRequestOrgId(req);
  const team = await getWorkspaceTeamDirectory(orgId);
  res.json({ status: 'success', team });
});

/* ─── Leaves & PTO ─────────────────────────────────────────── */
app.get('/api/leaves', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const leaves = await DataService.getLeaves(base.orgId || undefined);
  const seesAll = mayDecideLeave(base.actor);
  const me = base.actor.email.toLowerCase();
  res.json({
    status: 'success',
    leaves: leaves.map((l) => {
      // Uploaded supporting documents (medical notes and the like) are only for the owner and approvers.
      const visible = seesAll || l.employeeEmail.toLowerCase() === me;
      const { documentUrl: _doc, documentName: _name, ...rest } = l;
      const summary = l.orgId ? summarizeRebalance(l.orgId, l) : undefined; // approved, or declined with quests still left with covers
      return { ...(visible ? l : rest), ...(summary ? { rebalance: summary } : {}) };
    }),
  });
});

app.post('/api/leaves', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const orgId = base.orgId;
  const raw = req.body || {};
  if (!isValidEmail(raw?.employeeEmail)) {
    return res.status(400).json({ status: 'error', message: 'A valid employeeEmail is required' });
  }
  const employeeEmail = String(raw.employeeEmail).trim();
  // Leave is filed for yourself; only approvers may log it for someone else.
  if (employeeEmail.toLowerCase() !== base.actor.email.toLowerCase() && !mayDecideLeave(base.actor)) {
    return res.status(403).json({ status: 'error', message: 'You can only file leave for yourself.' });
  }
  if (typeof raw.documentUrl === 'string' && raw.documentUrl.length > 3_000_000) {
    return res.status(413).json({ status: 'error', message: 'The attached document is too large (about 2 MB at most). Attach a link instead.' });
  }
  const startDate = asIsoDate(raw.startDate);
  const endDate = asIsoDate(raw.endDate);
  if (!startDate || !endDate || dayNumber(endDate) < dayNumber(startDate) || dayNumber(endDate) - dayNumber(startDate) > 365) {
    return res.status(400).json({ status: 'error', message: 'startDate and endDate must be YYYY-MM-DD, with the end on or after the start (at most a year).' });
  }
  // The client proposes an id; a taken or malformed one is replaced so a request can never overwrite another leave.
  const taken = new Set((await DataService.getLeaves()).map((l) => l.leaveId));
  let leaveId = String(raw.leaveId || '').trim();
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(leaveId) || taken.has(leaveId)) leaveId = `LVE-${randomIdSuffix(3)}`;
  // Status, streak protection and reschedule count are results of approval, never inputs.
  const leave = {
    leaveId,
    orgId: orgId || '',
    employeeEmail,
    employeeName: String(raw.employeeName || employeeEmail.split('@')[0]).trim().slice(0, 120),
    leaveType: String(raw.leaveType || 'PTO').trim().slice(0, 80),
    startDate,
    endDate,
    daysCount: dayNumber(endDate) - dayNumber(startDate) + 1,
    reason: String(raw.reason || '').trim().slice(0, 4000),
    status: 'Pending' as const,
    streakProtected: false,
    tasksRescheduled: 0,
    submittedAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
    ...(typeof raw.documentName === 'string' ? { documentName: raw.documentName.slice(0, 160) } : {}),
    ...(typeof raw.documentUrl === 'string' && raw.documentUrl.length <= 3_000_000 ? { documentUrl: raw.documentUrl } : {}),
  };
  await DataService.createLeave(leave);
  void SlackService.notifyOperationalEvent({
    type: 'LEAVE_REQUESTED',
    leaveId: leave.leaveId,
    employeeName: leave.employeeName,
    leaveType: leave.leaveType,
    startDate: leave.startDate,
    endDate: leave.endDate,
    daysCount: leave.daysCount,
  });
  res.status(201).json({ status: 'success', leave });
});

app.patch('/api/leaves/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status, approverEmail } = req.body || {};
  if (!VALID_LEAVE_STATUSES.includes(status)) {
    return res.status(400).json({
      status: 'error',
      message: `Invalid leave status. Must be one of: ${VALID_LEAVE_STATUSES.join(', ')}`,
    });
  }
  const ctx = await loadLeaveContext(req, res, id);
  if (!ctx) return;
  if (!ctx.canDecide) {
    return res.status(403).json({ status: 'error', message: 'You need leave-approval clearance (leadership, Team Lead or approve_leaves).' });
  }
  // Nobody signs off their own leave, except the workspace Creator (who has no one above them).
  if (ctx.leave.employeeEmail.toLowerCase() === ctx.actor.email.toLowerCase() && !ctx.actor.isCreator && !ctx.actor.isSuperAdmin) {
    return res.status(403).json({ status: 'error', message: 'You cannot approve or decline your own leave. Ask another approver.' });
  }
  const result = await decideLeave({
    orgId: ctx.orgId,
    leaveId: id,
    status,
    actor: { email: ctx.actor.email, canAssign: ctx.canAssign },
    assignments: parseAssignments(req.body?.handover?.assignments),
  });
  if (!result) return res.status(404).json({ status: 'error', message: 'Leave request not found' });
  if (result.changed) {
    void SlackService.notifyOperationalEvent({
      type: 'LEAVE_DECIDED',
      leaveId: result.leave.leaveId,
      employeeName: result.leave.employeeName,
      status: result.leave.status,
      approverEmail: ctx.actor.email || (typeof approverEmail === 'string' ? approverEmail : undefined),
    });
  }
  res.json({
    status: 'success',
    leave: result.leave,
    changed: result.changed,
    ...(result.plan ? { rebalance: { summary: summarizeRebalance(ctx.orgId, result.leave), plan: result.plan } } : {}),
  });
});

const EXECUTIVE_HIERARCHY_ROLES = HIERARCHY_ROLES;

const DEV_WORKSPACE_DIRECTORY: Array<{ name: string; email: string; role: string }> = [
  { name: 'Vikram Singhania', email: 'admin@questo.app', role: 'SUPER_ADMIN' },
];

async function getWorkspaceDirectory(orgId?: string): Promise<Array<{ name: string; email: string; role: string }>> {
  const [team, workspaceUsers] = await Promise.all([
    DataService.getTeam(orgId),
    DataService.getWorkspaceUsers(orgId),
  ]);
  const byEmail = new Map<string, { name: string; email: string; role: string }>();

  for (const dev of DEV_WORKSPACE_DIRECTORY) {
    byEmail.set(dev.email.toLowerCase(), { ...dev });
  }
  for (const wsMember of getAllWorkspaceDirectoryEntries(orgId)) {
    byEmail.set(wsMember.email.toLowerCase(), {
      name: wsMember.name,
      email: wsMember.email,
      role: String(wsMember.role || 'DEVELOPER').toUpperCase(),
    });
  }
  for (const member of team) {
    const email = String(member.email || '').trim();
    if (!email) continue;
    if (!byEmail.has(email.toLowerCase())) {
      byEmail.set(email.toLowerCase(), {
        name: member.name || email.split('@')[0],
        email,
        role: String(member.role || 'DEVELOPER').toUpperCase(),
      });
    }
  }
  for (const u of workspaceUsers) {
    if (u.status === 'Suspended') continue;
    const email = String(u.email || '').trim();
    if (!email) continue;
    byEmail.set(email.toLowerCase(), {
      name: u.name || email.split('@')[0],
      email,
      role: String(u.role || 'ENGINEER').toUpperCase(),
    });
  }
  return Array.from(byEmail.values());
}

/* ─── Meetings & Hierarchy Controls ────────────────────────── */
app.get('/api/meetings', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const meetings = await DataService.getMeetings(orgId);
  res.json({ status: 'success', meetings });
});

app.get('/api/meetings/policy', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const queryWorkspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : undefined;
  const directory = await getWorkspaceDirectory(queryWorkspaceId || orgId);
  res.json({ status: 'success', policy: store.meetingPolicy, directory });
});

app.patch('/api/meetings/policy', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const { allowMemberMeetings, actorEmail, workspaceId } = req.body || {};
  const cleanActor = String(actorEmail || '').trim().toLowerCase();
  const directory = await getWorkspaceDirectory(workspaceId ? String(workspaceId) : orgId);
  const actor = directory.find((u) => u.email.toLowerCase() === cleanActor);

  if (!actor || !EXECUTIVE_HIERARCHY_ROLES.has(actor.role)) {
    return res.status(403).json({
      status: 'error',
      message: 'Only Executive Hierarchy Leadership (CEO, CTO, CMO, CBO, HR) can change meeting policy.',
    });
  }

  store.meetingPolicy = {
    allowMemberMeetings: Boolean(allowMemberMeetings),
    updatedBy: actor.email,
    updatedAt: new Date().toISOString(),
  };

  return res.json({ status: 'success', policy: store.meetingPolicy });
});

app.post('/api/meetings', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  let tokenEmail = '';
  if (bearer) {
    const payload = verifyAuthToken(bearer);
    if (!payload) {
      console.warn('[meetings] POST 401: invalid-or-expired bearer token');
      return res.status(401).json({ status: 'error', message: 'Invalid or expired session token.' });
    }
    tokenEmail = payload.email.toLowerCase();
  }

  const meeting = req.body;
  if (!meeting?.meetingId || !meeting?.title) {
    return res.status(400).json({ status: 'error', message: 'meetingId and title are required' });
  }

  const scopedWsId = meeting.workspaceId ? String(meeting.workspaceId) : orgId;
  const directory = await getWorkspaceDirectory(scopedWsId);
  const dirMap = new Map(directory.map((u) => [u.email.toLowerCase(), u]));
  const organizerEmail = (tokenEmail || String(meeting.createdBy || req.headers['x-questo-actor'] || '')).trim().toLowerCase();
  if (!organizerEmail) {
    console.warn('[meetings] POST 401: missing organizer identity');
    return res.status(401).json({ status: 'error', message: 'Authenticated organizer identity is required.' });
  }
  let organizer = dirMap.get(organizerEmail);

  if (!organizer) {
    console.warn(`[meetings] POST 401: unknown organizer ${organizerEmail} in scope ${scopedWsId || 'global'}`);
    return res.status(401).json({
      status: 'error',
      message: 'Organizer account is not authenticated or registered in this QuestO workspace.',
    });
  }

  const isOrganizerCreator = isWorkspaceCreator(scopedWsId, organizer.email);
  const isExecutive = isOrganizerCreator || HIERARCHY_ROLES.has(organizer.role) || EXECUTIVE_HIERARCHY_ROLES.has(organizer.role);
  if (!isExecutive && !store.meetingPolicy.allowMemberMeetings) {
    return res.status(403).json({
      status: 'error',
      message: 'Meetings are restricted to CTO / Leadership. Ask your CTO to enable Member-to-Member meetings.',
    });
  }

  const rawAttendees: string[] = Array.isArray(meeting.attendees) ? meeting.attendees : [];
  const rawGuests: string[] = Array.isArray(meeting.guestEmails) ? meeting.guestEmails : [];
  const requestedTeams: string[] = Array.isArray(meeting.targetTeams) ? meeting.targetTeams.map(String) : [];
  const teamResolution = requestedTeams.length > 0
    ? resolveTeamMemberEmails(scopedWsId, requestedTeams)
    : { emails: [], teamLabels: [] };

  const combinedMemberCandidates = Array.from(
    new Set(
      [...rawAttendees, ...teamResolution.emails]
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => Boolean(e) && e !== organizerEmail)
    )
  );

  const canonicalInternalAttendees: string[] = [];
  const cleanGuestEmails: string[] = Array.from(
    new Set(
      rawGuests
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => isValidEmail(e) && e !== organizerEmail)
    )
  );

  const unknownEmails: string[] = [];
  for (const e of combinedMemberCandidates) {
    const found = dirMap.get(e);
    if (found) {
      canonicalInternalAttendees.push(found.email);
    } else if (isExecutive && isValidEmail(e)) {
      if (!cleanGuestEmails.includes(e)) cleanGuestEmails.push(e);
    } else {
      unknownEmails.push(e);
    }
  }

  if (unknownEmails.length > 0) {
    return res.status(400).json({
      status: 'error',
      message: isExecutive
        ? `Invalid email address(es): ${unknownEmails.join(', ')}`
        : `Only existing QuestO workspace members can be invited. Not found in platform: ${unknownEmails.join(', ')}`,
    });
  }

  if (!isExecutive && cleanGuestEmails.length > 0) {
    return res.status(403).json({
      status: 'error',
      message: 'Only Hierarchy leadership can invite external guests to calls.',
    });
  }

  const allRecipients = Array.from(new Set([...canonicalInternalAttendees, ...cleanGuestEmails]));
  if (allRecipients.length === 0) {
    return res.status(400).json({
      status: 'error',
      message: 'Please select at least one team, member, or guest email to invite.',
    });
  }

  if (!isExecutive) {
    const restrictedTargets = canonicalInternalAttendees.filter((e) => {
      const target = dirMap.get(e.toLowerCase());
      return target && EXECUTIVE_HIERARCHY_ROLES.has(target.role);
    });
    if (restrictedTargets.length > 0) {
      return res.status(403).json({
        status: 'error',
        message: `Members/interns cannot send meeting invites to CTO or executive hierarchy: ${restrictedTargets.join(', ')}`,
      });
    }
  }

  const safeAgenda = Array.isArray(meeting.agenda) ? meeting.agenda.map((a: unknown) => String(a)) : [];
  const safeDuration = Math.max(5, Number(meeting.duration || 30) || 30);
  const safeMeetingId = String(meeting.meetingId).replace(/[^A-Za-z0-9_.-]/g, '') || `MTG-${randomIdSuffix(2)}`;
  let provisioned;
  try {
    provisioned = await provisionRealMeetingRoom({
      meetingId: safeMeetingId,
      orgId: scopedWsId || orgId,
      title: String(meeting.title).trim(),
      attendees: allRecipients,
      scheduledAt: String(meeting.scheduledAt || new Date().toISOString()),
      duration: safeDuration,
      agenda: safeAgenda,
      preferredProvider: meeting.preferredProvider,
      customMeetLink: meeting.customMeetLink,
      addToOrganizerCalendar: Boolean(meeting.addToOrganizerCalendar),
    });
  } catch (err) {
    const code = typeof (err as any)?.statusCode === 'number' ? (err as any).statusCode : 502;
    return res.status(code).json({
      status: 'error',
      message: err instanceof Error ? err.message : 'Failed to provision meeting room.',
    });
  }

  const validMeetingTypes: MeetingRecord['type'][] = [
    '1-on-1 Mentorship',
    'Sprint Planning',
    'Blocker Triage',
    'Executive Review',
  ];
  const resolvedType: MeetingRecord['type'] = validMeetingTypes.includes(meeting.type)
    ? meeting.type
    : '1-on-1 Mentorship';
  const resolvedMeetingStatus: MeetingRecord['status'] =
    meeting.status === 'Completed' ? 'Completed' : 'Scheduled';

  const savedMeeting: MeetingRecord = {
    meetingId: safeMeetingId,
    orgId: orgId || '',
    title: String(meeting.title).trim(),
    scheduledAt: String(meeting.scheduledAt || new Date().toISOString()),
    duration: safeDuration,
    type: resolvedType,
    agenda: safeAgenda,
    status: resolvedMeetingStatus,
    attendees: allRecipients,
    guests: cleanGuestEmails,
    createdBy: organizer.email,
    meetLink: provisioned.meetLink,
    provider: provisioned.provider,
    calendarEventUrl: provisioned.calendarEventUrl,
  };

  await DataService.createMeeting(savedMeeting);

  void SlackService.notifyOperationalEvent({
    type: 'MEETING_SCHEDULED',
    meetingId: String(savedMeeting.meetingId),
    title: String(savedMeeting.title),
    date: String(savedMeeting.scheduledAt || ''),
    attendees: allRecipients,
  });

  const icsContent = buildMeetingIcs(savedMeeting, {
    organizerEmail: 'team@questo.sbs',
    organizerName: organizer.name || 'QuestO',
    attendees: allRecipients,
    method: 'REQUEST',
  });

  let emailResult: { sent: boolean; from?: string; to?: string[]; error?: string } | undefined;
  if (req.body?.sendEmailInvites !== false && isMailConfigured()) {
    const teamLabel = teamResolution.teamLabels.length > 0 ? teamResolution.teamLabels.join(', ') : undefined;
    const providerLabel =
      provisioned.provider === 'msteams'
        ? 'Microsoft Teams'
        : provisioned.provider === 'google-meet'
        ? 'Google Meet'
        : provisioned.provider === 'custom'
        ? 'Custom Meeting Room'
        : 'QuestO Open Video Call';
    const remoteIcsUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(env.publicUrl)
      ? undefined
      : `${env.publicUrl}/api/meetings/${encodeURIComponent(savedMeeting.meetingId)}/ics`;
    const calAttachments = [
      {
        filename: 'invite.ics',
        content: icsContent,
        contentType: 'text/calendar; charset=utf-8; method=REQUEST',
      },
    ];

    const dispatchedTo: string[] = [];
    let lastError: string | undefined;
    let finalFrom = 'team@questo.sbs';

    const sendBatch = async (targets: string[], isGuestBatch: boolean) => {
      if (targets.length === 0) return;
      const rendered = renderQuestOEmailTemplate('meeting_invite', {
        meetingTitle: savedMeeting.title,
        scheduledAt: savedMeeting.scheduledAt,
        duration: savedMeeting.duration,
        meetLink: savedMeeting.meetLink,
        calendarEventUrl: provisioned.calendarEventUrl,
        icsUrl: remoteIcsUrl,
        agenda: savedMeeting.agenda,
        organizerName: organizer.name,
        organizerEmail: organizer.email,
        isExecutiveOrganizer: isExecutive,
        teamLabel: isGuestBatch ? undefined : teamLabel,
        providerLabel,
        isGuest: isGuestBatch,
        hasIcsAttachment: true,
      });
      const sent = await sendEmail({
        to: targets,
        fromEmail: 'team@questo.sbs',
        replyTo: organizer.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        displayName: isExecutive ? 'QuestO Team' : `${organizer.name} via QuestO`,
        attachments: calAttachments,
      });
      finalFrom = sent.from || 'team@questo.sbs';
      if (sent.sent) dispatchedTo.push(...sent.to);
      else if (sent.error) lastError = sent.error;
    };

    const internalOnly = canonicalInternalAttendees.filter((e) => !cleanGuestEmails.includes(e.toLowerCase()));
    await sendBatch(internalOnly, false);
    await sendBatch(cleanGuestEmails, true);

    emailResult = {
      sent: dispatchedTo.length > 0,
      from: finalFrom,
      to: dispatchedTo,
      error: dispatchedTo.length === 0 ? lastError : undefined,
    };
  }

  return res.status(201).json({
    status: 'success',
    meeting: savedMeeting,
    provider: provisioned.provider,
    teamsInvited: teamResolution.teamLabels,
    guestEmails: cleanGuestEmails,
    calendarEventUrl: provisioned.calendarEventUrl,
    emailInvites: emailResult,
  });
});

app.patch('/api/meetings/:id', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  let tokenEmail = '';
  if (bearer) {
    const payload = verifyAuthToken(bearer);
    if (!payload) {
      console.warn('[meetings] PATCH 401: invalid-or-expired bearer token');
      return res.status(401).json({ status: 'error', message: 'Invalid or expired session token.' });
    }
    tokenEmail = payload.email.toLowerCase();
  }

  const actorEmail = (
    tokenEmail ||
    String(req.body?.actorEmail || req.headers['x-questo-actor'] || '')
  )
    .trim()
    .toLowerCase();
  if (!actorEmail) {
    console.warn('[meetings] PATCH 401: missing actor identity');
    return res.status(401).json({ status: 'error', message: 'Authentication is required to update meetings.' });
  }

  const scopedWsId = req.body?.workspaceId ? String(req.body.workspaceId) : orgId;
  const directory = await getWorkspaceDirectory(scopedWsId);
  const actor = directory.find((u) => u.email.toLowerCase() === actorEmail);
  if (!actor) {
    console.warn(`[meetings] PATCH 401: unknown actor ${actorEmail}`);
    return res.status(401).json({ status: 'error', message: 'Actor account is not authenticated in this QuestO workspace.' });
  }

  const meetings = await DataService.getMeetings(orgId);
  const target = meetings.find((m) => m.meetingId === req.params.id);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Meeting not found' });
  }

  const isExecutive =
    isWorkspaceCreator(scopedWsId, actor.email) ||
    HIERARCHY_ROLES.has(actor.role) ||
    EXECUTIVE_HIERARCHY_ROLES.has(actor.role);
  if (!isExecutive && target.createdBy.toLowerCase() !== actor.email.toLowerCase()) {
    return res.status(403).json({ status: 'error', message: 'Only Hierarchy leadership or the meeting host can rename or edit this call.' });
  }

  const nextTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (req.body?.title !== undefined && !nextTitle) {
    return res.status(400).json({ status: 'error', message: 'Meeting topic cannot be empty.' });
  }

  const updated: MeetingRecord = {
    ...target,
    title: nextTitle || target.title,
    scheduledAt: typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim() ? req.body.scheduledAt.trim() : target.scheduledAt,
    duration: typeof req.body?.duration === 'number' && req.body.duration >= 5 ? req.body.duration : target.duration,
    agenda: Array.isArray(req.body?.agenda) ? req.body.agenda.map(String) : target.agenda,
  };
  await DataService.updateMeeting(updated);

  return res.json({ status: 'success', meeting: updated });
});

app.post('/api/meetings/:id/invite', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const { recipientEmail, actorEmail, workspaceId } = req.body || {};
  const meetings = await DataService.getMeetings(orgId);
  const targetMeeting = meetings.find((m) => m.meetingId === req.params.id);
  if (!targetMeeting) {
    return res.status(404).json({ status: 'error', message: 'Meeting not found' });
  }

  const scopedWsId = workspaceId ? String(workspaceId) : orgId;
  const directory = await getWorkspaceDirectory(scopedWsId);
  const dirMap = new Map(directory.map((u) => [u.email.toLowerCase(), u]));
  const actor = dirMap.get(String(actorEmail || '').trim().toLowerCase());

  if (!actor) {
    return res.status(403).json({
      status: 'error',
      message: 'Sender account is not registered in this QuestO workspace.',
    });
  }

  const isExecutive =
    isWorkspaceCreator(scopedWsId, actor.email) ||
    HIERARCHY_ROLES.has(actor.role) ||
    EXECUTIVE_HIERARCHY_ROLES.has(actor.role);
  if (!isExecutive && !store.meetingPolicy.allowMemberMeetings) {
    return res.status(403).json({
      status: 'error',
      message: 'Member meeting invites are currently disabled by CTO policy.',
    });
  }

  const recipientKey = String(recipientEmail || '').trim().toLowerCase();
  if (!isValidEmail(recipientKey)) {
    return res.status(400).json({ status: 'error', message: 'A valid recipient email address is required.' });
  }
  const internalRecipient = dirMap.get(recipientKey);
  if (!internalRecipient && !isExecutive) {
    return res.status(400).json({
      status: 'error',
      message: `Recipient ${recipientEmail || ''} does not exist in this QuestO platform workspace.`,
    });
  }

  if (!isExecutive && internalRecipient && EXECUTIVE_HIERARCHY_ROLES.has(internalRecipient.role)) {
    return res.status(403).json({
      status: 'error',
      message: `Members/interns cannot send meeting links to CTO or Executive hierarchy (${internalRecipient.email}).`,
    });
  }

  const canonicalEmail = internalRecipient?.email || recipientKey;
  const isGuestInvite = !internalRecipient;

  if (!targetMeeting.attendees.some((e) => e.toLowerCase() === canonicalEmail.toLowerCase())) {
    targetMeeting.attendees.push(canonicalEmail);
  }
  if (isGuestInvite) {
    targetMeeting.guests = targetMeeting.guests || [];
    if (!targetMeeting.guests.some((e) => e.toLowerCase() === canonicalEmail.toLowerCase())) {
      targetMeeting.guests.push(canonicalEmail);
    }
  }
  await DataService.updateMeeting(targetMeeting);

  let emailResult: { sent: boolean; from?: string; to?: string[]; error?: string } = {
    sent: false,
    to: [canonicalEmail],
    error: 'Email provider is not configured.',
  };

  if (isMailConfigured()) {
    const icsContent = buildMeetingIcs(targetMeeting, {
      organizerEmail: 'team@questo.sbs',
      organizerName: actor.name || 'QuestO',
      attendees: targetMeeting.attendees,
      method: 'REQUEST',
    });
    const remoteIcsUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(env.publicUrl)
      ? undefined
      : `${env.publicUrl}/api/meetings/${encodeURIComponent(targetMeeting.meetingId)}/ics`;
    const rendered = renderQuestOEmailTemplate('meeting_invite', {
      meetingTitle: targetMeeting.title,
      scheduledAt: targetMeeting.scheduledAt,
      duration: targetMeeting.duration,
      meetLink: targetMeeting.meetLink,
      calendarEventUrl: targetMeeting.calendarEventUrl,
      icsUrl: remoteIcsUrl,
      agenda: targetMeeting.agenda,
      organizerName: actor.name,
      organizerEmail: actor.email,
      isExecutiveOrganizer: isExecutive,
      isGuest: isGuestInvite,
      hasIcsAttachment: true,
    });
    const sent = await sendEmail({
      to: [canonicalEmail],
      fromEmail: 'team@questo.sbs',
      replyTo: actor.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      displayName: isExecutive ? 'QuestO Team' : `${actor.name} via QuestO`,
      attachments: [
        {
          filename: 'invite.ics',
          content: icsContent,
          contentType: 'text/calendar; charset=utf-8; method=REQUEST',
        },
      ],
    });
    emailResult = {
      sent: sent.sent,
      from: sent.from,
      to: sent.to,
      error: sent.error,
    };
  }

  return res.json({
    status: emailResult.sent ? 'success' : 'partial',
    meeting: targetMeeting,
    isGuest: isGuestInvite,
    emailInvites: emailResult,
  });
});

const TENANT_MEMBER_ROLES = new Set([
  'CEO', 'CTO', 'CMO', 'CBO', 'HR',
  'TEAM_LEAD', 'DEVELOPER', 'MARKETER', 'OTHER', 'ENGINEER', 'INTERN', 'TRIAL_CANDIDATE',
]);

/**
 * Gate for adding, inviting, re-roling and removing members. The caller comes from the signed session
 * token (never X-Questo-Role / actorRole): 401 when not signed in, 403 unless Hierarchy with manage_users.
 */
async function requireMemberManager(
  req: express.Request,
  res: express.Response,
  level: 'invite' | 'manage' = 'manage'
): Promise<{ actor: WorkspaceActor; orgId?: string } | null> {
  const gate = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!gate.ok) {
    res.status(gate.status).json({ status: 'error', message: gate.message });
    return null;
  }
  const allowed = level === 'invite' ? canInviteMembers(gate.actor) : canManageMembers(gate.actor);
  if (!allowed) {
    res.status(403).json({
      status: 'error',
      message:
        level === 'invite'
          ? 'You do not have permission to add or invite members. The Workspace Creator can grant it.'
          : 'Only the Workspace Creator, or Hierarchy leadership the Creator has delegated User Management to, can change or remove members.',
    });
    return null;
  }
  return { actor: gate.actor, orgId: gate.actor.isSuperAdmin ? resolveRequestOrgId(req) : gate.actor.orgId };
}

const ONLY_CREATOR_FOR_HIERARCHY = 'Only the Workspace Creator can add, change or remove Hierarchy members (CEO, CTO, CMO, CBO, HR).';

/* ─── Direct Member Add / Role Management / Invite Pipeline ── */
async function enrollMemberHandler(req: express.Request, res: express.Response, defaultSendEmail: boolean) {
  const gate = await requireMemberManager(req, res, 'invite');
  if (!gate) return;
  const { orgId } = gate;
  const actorEmail = gate.actor.email;
  const { name, email, role, department, title, customNote, enrollInTeam, sendEmail: sendEmailFlag } = req.body || {};
  const cleanEmail = String(email || '').trim();
  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ status: 'error', message: 'A valid recipient email address is required.' });
  }
  const cleanName = String(name || '').trim() || cleanEmail.split('@')[0];

  const requestedRole = String(role || 'DEVELOPER').trim().toUpperCase();
  const normalizedRole = TENANT_MEMBER_ROLES.has(requestedRole) ? requestedRole : 'DEVELOPER';
  if (isHierarchyRole(normalizedRole) && !canDelegateAccess(gate.actor)) {
    return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
  }

  const initials =
    cleanName
      .split(/\s+/)
      .map((p: string) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'QM';

  let enrolledMember: any = null;
  if (enrollInTeam !== false) {
    enrolledMember = {
      email: cleanEmail,
      orgId: orgId || '',
      name: cleanName,
      role: normalizedRole,
      title:
        String(title || '').trim() ||
        (normalizedRole === 'CEO'
          ? 'Tenant Organization Admin'
          : normalizedRole === 'CTO'
          ? 'Chief Technology Officer'
          : normalizedRole === 'INTERN'
          ? 'Engineering Intern'
          : normalizedRole.replace('_', ' ')),
      department: String(department || 'Engineering').trim(),
      reportsTo: String(actorEmail || ''),
      totalXp: 0,
      level: 1,
      streakDays: 0,
      tasksCompleted: 0,
      deliveryReliability: 100,
      avatarColor:
        normalizedRole === 'CEO'
          ? 'from-amber-500 to-orange-600'
          : normalizedRole === 'TRIAL_CANDIDATE'
          ? 'from-amber-500 to-orange-600'
          : 'from-indigo-500 to-violet-600',
      initials,
      joinedAt: new Date().toISOString().split('T')[0],
      status: 'Active' as const,
    };
    await DataService.upsertTeamMember(enrolledMember);
  }

  const shouldSendEmail = typeof sendEmailFlag === 'boolean' ? sendEmailFlag : defaultSendEmail;
  let mailResult: { sent: boolean; from?: string; messageId?: string; error?: string } = { sent: false };
  if (shouldSendEmail) {
    const templateKind = normalizedRole === 'TRIAL_CANDIDATE' ? 'trial_invite' : 'member_invite';
    const rendered = renderQuestOEmailTemplate(templateKind, {
      name: cleanName,
      email: cleanEmail,
      role: normalizedRole,
      department: String(department || 'Engineering'),
      customNote: String(customNote || '').trim(),
    });

    mailResult = await sendEmail({
      to: [cleanEmail],
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    if (mailResult.sent) {
      store.integrationSignals.unshift({
        id: `sig-mail-${Date.now()}`,
        provider: 'mail',
        kind: 'webhook',
        title: `Invite Sent to ${cleanName}`,
        summary: `Dispatched ${normalizedRole} workspace invite from ${mailResult.from} to ${cleanEmail}.`,
        author: mailResult.from || 'QuestO',
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
        severity: 'info',
      });
      if (store.integrationSignals.length > 50) store.integrationSignals.length = 50;
    }
  }

  pushRuntimeAudit({
    actor: actorEmail,
    category: 'TENANT',
    severity: 'INFO',
    action: 'TEAM_MEMBER_ADDED',
    target: `${cleanName} <${cleanEmail}> · ${normalizedRole}`,
    region: orgId || 'global',
    outcome: '201 CREATED',
    metadata: { orgId: orgId || undefined, role: normalizedRole, emailSent: mailResult.sent },
  });

  return res.status(201).json({
    status: !shouldSendEmail || mailResult.sent ? 'success' : 'partial',
    member: enrolledMember,
    emailSent: mailResult.sent,
    from: mailResult.from,
    messageId: mailResult.messageId,
    emailError: mailResult.error,
  });
}

app.post('/api/team', async (req, res) => enrollMemberHandler(req, res, false));
app.post('/api/mail/invite', async (req, res) => enrollMemberHandler(req, res, true));

app.patch('/api/team/:email/role', async (req, res) => {
  const gate = await requireMemberManager(req, res);
  if (!gate) return;
  const { orgId } = gate;
  const email = decodeURIComponent(req.params.email || '').trim();
  const requestedRole = String(req.body?.role || '').trim().toUpperCase();
  if (!TENANT_MEMBER_ROLES.has(requestedRole)) {
    return res.status(400).json({
      status: 'error',
      message: `Invalid role. Must be one of: ${Array.from(TENANT_MEMBER_ROLES).join(', ')}`,
    });
  }
  if (isWorkspaceCreator(orgId, email)) {
    return res.status(403).json({ status: 'error', message: "The Workspace Creator's role cannot be changed here." });
  }
  const fallbackDirRole =
    getWorkspaceMemberRole(orgId, email) ||
    (await DataService.getWorkspaceUserByEmail(email.toLowerCase(), orgId))?.role ||
    (await getWorkspaceTeamDirectory(orgId)).find((m) => m.email.toLowerCase() === email.toLowerCase())?.role ||
    '';
  if ((isHierarchyRole(requestedRole) || isHierarchyRole(fallbackDirRole)) && !canDelegateAccess(gate.actor)) {
    return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
  }
  let updated = await DataService.updateTeamMemberRole(
    email,
    requestedRole,
    orgId,
    req.body?.title,
    req.body?.department
  );
  if (!updated && orgId) {
    const dir = await getWorkspaceTeamDirectory(orgId);
    const existing = dir.find((m) => m.email.toLowerCase() === email.toLowerCase());
    if (existing) {
      updated = {
        ...existing,
        orgId,
        role: requestedRole,
        title:
          typeof req.body?.title === 'string' && req.body.title.trim()
            ? req.body.title.trim()
            : requestedRole.replace('_', ' '),
        department:
          typeof req.body?.department === 'string' && req.body.department.trim()
            ? req.body.department.trim()
            : existing.department,
      };
      await DataService.upsertTeamMember(updated);
    }
  }
  if (!updated) {
    return res.status(404).json({ status: 'error', message: 'Team member not found in this organization' });
  }
  const existingWsUser = await DataService.getWorkspaceUserByEmail(email.toLowerCase(), orgId);
  if (existingWsUser && (!orgId || !existingWsUser.orgId || existingWsUser.orgId === orgId)) {
    await DataService.upsertWorkspaceUser({
      ...existingWsUser,
      role: updated.role,
      position: updated.title || existingWsUser.position,
      department: updated.department || existingWsUser.department,
    });
  }
  await syncWorkspaceMembership(orgId, email, 'role', updated.role);
  pushRuntimeAudit({
    actor: gate.actor.email,
    category: 'TENANT',
    severity: 'INFO',
    action: 'TEAM_MEMBER_ROLE_UPDATED',
    target: `${updated.name} <${updated.email}> -> ${updated.role}`,
    region: orgId || 'global',
    outcome: '200 OK',
    metadata: { orgId: orgId || undefined, role: updated.role },
  });
  return res.json({ status: 'success', member: updated });
});

app.delete('/api/team/:email', async (req, res) => {
  const gate = await requireMemberManager(req, res);
  if (!gate) return;
  const { orgId } = gate;
  const email = decodeURIComponent(req.params.email || '').trim();
  if (email.toLowerCase() === gate.actor.email) {
    return res.status(400).json({ status: 'error', message: 'You cannot remove your own account.' });
  }
  if (isWorkspaceCreator(orgId, email)) {
    return res.status(403).json({ status: 'error', message: 'The Workspace Creator cannot be removed.' });
  }
  const targetDirList = orgId ? await getWorkspaceTeamDirectory(orgId) : [];
  const delRole =
    getWorkspaceMemberRole(orgId, email) ||
    (await DataService.getWorkspaceUserByEmail(email.toLowerCase(), orgId))?.role ||
    targetDirList.find((m) => m.email.toLowerCase() === email.toLowerCase())?.role ||
    '';
  if (isHierarchyRole(delRole) && !canDelegateAccess(gate.actor)) {
    return res.status(403).json({ status: 'error', message: ONLY_CREATOR_FOR_HIERARCHY });
  }
  const inDir = orgId ? targetDirList.some((m) => m.email.toLowerCase() === email.toLowerCase()) : false;
  const leftRoster = removeWorkspaceMember(orgId, email);
  await syncWorkspaceMembership(orgId, email, 'remove');
  const removedLogin = await DataService.removeWorkspaceUser(email, orgId);
  const removedStats = await DataService.removeTeamMember(email, orgId);
  if (inDir && orgId) DataService.markMemberRemovedFromOrg(orgId, email);
  const removed = leftRoster || removedLogin || removedStats || inDir;
  if (!removed) {
    return res.status(404).json({ status: 'error', message: 'Team member not found in this organization' });
  }
  pushRuntimeAudit({
    actor: gate.actor.email,
    category: 'SECURITY',
    severity: 'WARN',
    action: 'TEAM_MEMBER_REMOVED',
    target: email,
    region: orgId || 'global',
    outcome: '200 OK',
    metadata: { orgId: orgId || undefined },
  });
  return res.json({ status: 'success', email });
});

app.get('/api/meetings/:id/ics', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const meetings = await DataService.getMeetings(orgId);
  const target = meetings.find((m) => m.meetingId === req.params.id);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Meeting not found' });
  }
  const ics = buildMeetingIcs(target, {
    organizerEmail: 'team@questo.sbs',
    organizerName: 'QuestO',
    attendees: target.attendees,
    method: 'REQUEST',
  });
  const safeFilename = String(target.meetingId || 'meeting').replace(/[^A-Za-z0-9_.-]/g, '') || 'meeting';
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.ics"`);
  return res.send(ics);
});

/* ─── Talent Pipeline / Applicants ─────────────────────────── */
app.get('/api/applicants', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const applicants = await DataService.getApplicants(orgId);
  res.json({ status: 'success', applicants });
});

app.post('/api/applicants', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const appItem = req.body;
  if (!appItem?.name) {
    return res.status(400).json({ status: 'error', message: 'name is required' });
  }
  const initialDecision = VALID_APPLICANT_DECISIONS.includes(appItem.decision)
    ? appItem.decision
    : ('Application Received' as const);
  const rawLinks = Array.isArray(appItem.otherLinks)
    ? appItem.otherLinks
        .filter((l: any) => l && typeof l.url === 'string' && l.url.trim())
        .slice(0, 12)
        .map((l: any) => ({
          url: String(l.url).trim().slice(0, 500),
          label: String(l.label || 'Link').trim().slice(0, 60),
          description: String(l.description || 'External candidate resource').trim().slice(0, 220),
        }))
    : [];

  const newApp = {
    appId: appItem.appId ? String(appItem.appId).trim() : `APP-${randomIdSuffix(3)}`,
    orgId: orgId || '',
    name: String(appItem.name).trim(),
    email: String(appItem.email || '').trim(),
    role: String(appItem.role || 'Software Engineering Intern').trim(),
    skills: String(appItem.skills || '').trim(),
    resumeUrl: String(appItem.resumeUrl || '').trim(),
    githubUrl: String(appItem.githubUrl || '').trim(),
    otherLinks: rawLinks,
    decision: initialDecision,
    feedback: String(appItem.feedback || '').trim(),
    timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
  };
  await DataService.createApplicant(newApp);
  void SlackService.notifyOperationalEvent({
    type: 'APPLICANT_RECEIVED',
    appId: newApp.appId,
    name: newApp.name,
    role: newApp.role,
  });
  res.status(201).json({ status: 'success', applicant: newApp });
});

app.patch('/api/applicants/:id/decision', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const { id } = req.params;
  const { decision, feedback } = req.body || {};
  if (!VALID_APPLICANT_DECISIONS.includes(decision)) {
    return res.status(400).json({
      status: 'error',
      message: `Invalid decision. Must be one of: ${VALID_APPLICANT_DECISIONS.join(', ')}`,
    });
  }
  const target = await DataService.decideApplicant(id, decision, feedback, orgId);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Applicant not found' });
  }
  if ((decision === 'Selected' || decision === 'Offer Extended') && target.email) {
    const team = await DataService.getTeam(target.orgId || orgId);
    const existingMember = team.find((m) => m.email.toLowerCase() === target.email.toLowerCase());
    if (existingMember && existingMember.role === 'TRIAL_CANDIDATE') {
      await DataService.upsertTeamMember({
        ...existingMember,
        orgId: target.orgId || orgId || existingMember.orgId || '',
        role: target.role.toLowerCase().includes('intern') ? 'INTERN' : 'ENGINEER',
        title: target.role || existingMember.title,
      });
    }
    if (isMailConfigured()) {
      const offerTpl = renderQuestOEmailTemplate('offer_invite', {
        name: target.name,
        email: target.email,
        role: target.role,
        customNote: feedback,
      });
      sendEmail({
        to: [target.email],
        subject: offerTpl.subject,
        text: offerTpl.text,
        html: offerTpl.html,
      }).catch(() => {});
    }
  }
  void SlackService.notifyOperationalEvent({
    type: 'APPLICANT_DECIDED',
    appId: target.appId,
    name: target.name,
    decision: target.decision,
  });
  res.json({ status: 'success', applicant: target });
});

app.post('/api/applicants/:id/start-trial', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const { id } = req.params;
  const githubHandle = String(req.body?.githubHandle || '')
    .trim()
    .replace(/^@/, '');

  const applicants = await DataService.getApplicants(orgId);
  const target = applicants.find((a) => a.appId === id);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Applicant not found' });
  }

  const scopedOrgId = target.orgId || orgId || '';
  const now = new Date();
  const createdAt = now.toISOString().replace('T', ' ').substring(0, 19);
  const deadline = new Date(now.getTime() + 3 * 86_400_000).toISOString().replace('T', ' ').substring(0, 19);
  const suffix = `${target.appId.replace(/[^A-Z0-9]/gi, '').slice(-4)}${randomIdSuffix(1)}`;

  const trialTasks: TaskRecord[] = [
    {
      taskId: `QST-TRL-${suffix}1`,
      orgId: scopedOrgId,
      title: `[Trial] Debug & ship fix + test for ${target.name}`,
      description: `3-Day Work-Sample Quest for ${target.role}. Fix edge-case failure, add regression test, and open a PR referencing QST-TRL-${suffix}1.`,
      assignee: target.name,
      assigneeEmail: target.email,
      priority: 'P1 - High',
      status: 'Ready',
      xpBounty: 60,
      createdAt,
      deadline,
      tags: ['trial-quest', 'work-sample'],
    },
    {
      taskId: `QST-TRL-${suffix}2`,
      orgId: scopedOrgId,
      title: `[Trial] Audit AI-generated PR & review checklist`,
      description: `Identify security/logic defects in sample PR, document findings in standup, and verify fixes with clean diff referencing QST-TRL-${suffix}2.`,
      assignee: target.name,
      assigneeEmail: target.email,
      priority: 'P1 - High',
      status: 'Backlog',
      xpBounty: 60,
      createdAt,
      deadline,
      tags: ['trial-quest', 'code-review'],
    },
  ];

  await DataService.upsertTasksBatch(trialTasks);

  const initials = target.name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  await DataService.upsertTeamMember({
    email: target.email,
    orgId: scopedOrgId,
    name: target.name,
    role: 'TRIAL_CANDIDATE',
    title: `${target.role} (3-Day Trial)`,
    department: 'Talent Trial',
    reportsTo: '',
    totalXp: 0,
    level: 1,
    streakDays: 0,
    tasksCompleted: 0,
    deliveryReliability: 100,
    avatarColor: 'from-amber-500 to-orange-600',
    initials: initials || 'TC',
    joinedAt: createdAt.split(' ')[0],
    status: 'Active',
  });

  const handleTag = githubHandle ? ` · GitHub: @${githubHandle}` : '';
  const cleanedFeedback = (target.feedback || '').replace(/\[Trial Active[^\]]*\]\s*/g, '').trim();
  const updatedFeedback = `[Trial Active: 3-Day Work Sample${handleTag}] ${cleanedFeedback}`.trim();
  await DataService.decideApplicant(target.appId, target.decision || 'Under Review', updatedFeedback, orgId);

  let emailStatus: { sent: boolean; from?: string; error?: string } | undefined;
  if (target.email && isMailConfigured()) {
    const trialTpl = renderQuestOEmailTemplate('trial_invite', {
      name: target.name,
      email: target.email,
      role: target.role,
      tasks: trialTasks.map((t) => ({
        taskId: t.taskId,
        title: t.title,
        xpBounty: t.xpBounty,
        deadline: t.deadline,
      })),
    });
    const sent = await sendEmail({
      to: [target.email],
      subject: trialTpl.subject,
      text: trialTpl.text,
      html: trialTpl.html,
    });
    emailStatus = { sent: sent.sent, from: sent.from, error: sent.error };
  }

  void SlackService.notifyOperationalEvent({
    type: 'TRIAL_STARTED',
    appId: target.appId,
    name: target.name,
    role: target.role,
    githubHandle: githubHandle || undefined,
  });

  res.status(201).json({
    status: 'success',
    applicant: { ...target, feedback: updatedFeedback },
    trialTasks,
    emailStatus,
  });
});

/* ─── Platform Organizations & Audit (Super Admin) ─────────── */
interface PlatformAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  category: 'AUTH' | 'TENANT' | 'SECURITY' | 'STANDUP' | 'LEAVE' | 'HIRING' | 'TASK';
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  action: string;
  target: string;
  region: string;
  outcome: string;
  metadata?: Record<string, unknown>;
}

const runtimeAuditEvents: PlatformAuditEntry[] = [];

const pushRuntimeAudit = (entry: Omit<PlatformAuditEntry, 'id' | 'timestamp'>) => {
  runtimeAuditEvents.unshift({
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
    ...entry,
  });
  if (runtimeAuditEvents.length > 50) runtimeAuditEvents.pop();
};
app.get('/api/orgs', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can list all tenant organizations.',
    });
  }
  const [orgs, team, workspaceUsers] = await Promise.all([
    DataService.getOrgs(),
    DataService.getTeam(),
    Promise.race([
      DataService.getWorkspaceUsers().catch(() => []),
      new Promise<Awaited<ReturnType<typeof DataService.getWorkspaceUsers>>>((resolve) =>
        setTimeout(() => resolve([]), 3000)
      ),
    ]),
  ]);

  // Include canonical per-org workspace roster (db.workspaces) because shared global Postgres
  // tables (team_members) store at most one row per email across all organizations.
  const directoryResults = await Promise.all(
    orgs.map(async (org) => ({
      orgIdLow: org.id.toLowerCase(),
      orgId: org.id,
      roster: await getWorkspaceTeamDirectory(org.id).catch(() => []),
    }))
  );

  const emailsByOrg = new Map<string, Set<string>>();
  const addMember = (orgIdRaw: string, emailRaw: string) => {
    const cleanOrig = String(orgIdRaw || '').trim();
    const keyLow = cleanOrig.toLowerCase();
    const email = String(emailRaw || '').trim().toLowerCase();
    if (!keyLow || !email || DataService.isMemberRemovedFromOrg(cleanOrig, email)) return;
    if (!emailsByOrg.has(keyLow)) emailsByOrg.set(keyLow, new Set());
    emailsByOrg.get(keyLow)!.add(email);
  };

  for (const entry of directoryResults) {
    for (const m of entry.roster) {
      addMember(entry.orgId, m.email);
    }
  }
  for (const m of team) {
    addMember(m.orgId || '', m.email);
  }
  for (const u of workspaceUsers) {
    addMember(u.orgId || '', u.email);
  }

  const enriched = orgs.map((org) => {
    const liveCount = emailsByOrg.get(org.id.toLowerCase())?.size || 0;
    const nextCount = liveCount > 0 ? liveCount : Math.max(org.memberCount || 1, liveCount);
    if (liveCount > 0 && liveCount !== Number(org.memberCount || 0)) {
      void DataService.updateOrg(org.id, { memberCount: liveCount });
    }
    return {
      ...org,
      parentOrgId: org.parentOrgId || GOVERNING_ORG_ID,
      memberCount: nextCount,
    };
  });
  res.json({
    status: 'success',
    governingOrg: {
      id: GOVERNING_ORG_ID,
      name: 'Questo Global HQ',
      role: 'GOVERNING_ORGANIZATION',
      rootEmail: 'admin@questo.app',
    },
    orgs: enriched,
  });
});

app.get('/api/orgs/:id/members', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers, req.params.id);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can list organization members for impersonation.',
    });
  }

  const orgId = String(req.params.id || '').trim();
  if (!orgId) return res.status(400).json({ status: 'error', message: 'Organization id is required.' });

  const [team, workspaceUsers, orgs] = await Promise.all([
    getWorkspaceTeamDirectory(orgId),
    DataService.getWorkspaceUsers(orgId),
    DataService.getOrgs(),
  ]);
  const org = orgs.find((o) => o.id.toLowerCase() === orgId.toLowerCase());
  const byEmail = new Map<
    string,
    {
      email: string;
      name: string;
      role: string;
      position: string;
      department: string;
      status: string;
      isCreator: boolean;
      permissions: string[];
    }
  >();

  for (const m of team) {
    const email = String(m.email || '').trim().toLowerCase();
    if (!email) continue;
    const role = String(m.role || 'DEVELOPER').toUpperCase();
    const isCreator =
      isWorkspaceCreator(orgId, email) ||
      Boolean(org?.rootAdminEmail && org.rootAdminEmail.toLowerCase() === email);
    byEmail.set(email, {
      email,
      name: m.name || email.split('@')[0],
      role,
      position: m.title || role.replace('_', ' '),
      department: m.department || 'Engineering',
      status: m.status || 'Active',
      isCreator,
      permissions: computeEffectivePermissions(role, [], [], isCreator),
    });
  }

  for (const u of workspaceUsers) {
    const email = String(u.email || '').trim().toLowerCase();
    if (!email) continue;
    const role = String(u.role || 'DEVELOPER').toUpperCase();
    const isCreator =
      Boolean(u.isCreator) ||
      isWorkspaceCreator(orgId, email) ||
      Boolean(org?.rootAdminEmail && org.rootAdminEmail.toLowerCase() === email);
    byEmail.set(email, {
      email,
      name: u.name || email.split('@')[0],
      role,
      position: u.position || role.replace('_', ' '),
      department: u.department || 'Engineering',
      status: u.status || 'Active',
      isCreator,
      permissions: computeEffectivePermissions(role, u.permissionGrants, u.permissionRevokes, isCreator),
    });
  }

  return res.json({
    status: 'success',
    orgId,
    orgName: org?.name || orgId,
    members: Array.from(byEmail.values()),
  });
});

app.get('/api/orgs/:id/overview', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers, req.params.id);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can inspect organization usage & governance telemetry.',
    });
  }

  const orgId = String(req.params.id || '').trim();
  if (!orgId) return res.status(400).json({ status: 'error', message: 'Organization id is required.' });

  const [orgs, team, workspaceUsers, tasks, eods, leaves, applicants, meetings, allSecurityEvents, orgDevices] = await Promise.all([
    DataService.getOrgs(),
    getWorkspaceTeamDirectory(orgId),
    Promise.race([
      DataService.getWorkspaceUsers(orgId).catch(() => []),
      new Promise<Awaited<ReturnType<typeof DataService.getWorkspaceUsers>>>((resolve) =>
        setTimeout(() => resolve([]), 3000)
      ),
    ]),
    DataService.getTasks(orgId),
    DataService.getEods(orgId),
    DataService.getLeaves(orgId),
    DataService.getApplicants(orgId),
    DataService.getMeetings(orgId),
    DataService.getSecurityEvents(250),
    DeviceSessionService.getOrgDevices(orgId).catch(() => []),
  ]);

  const org = orgs.find((o) => o.id.toLowerCase() === orgId.toLowerCase());
  const wsSnapshot = getWorkspaceAdminSnapshot(orgId);
  if (!org && !wsSnapshot && team.length === 0) {
    return res.status(404).json({ status: 'error', message: `Organization ${orgId} not found.` });
  }

  const orgSecurityEvents = allSecurityEvents.filter(
    (ev) =>
      String(ev.companyId || '').toLowerCase() === orgId.toLowerCase() ||
      String(ev.metadata?.exitedOrgId || '').toLowerCase() === orgId.toLowerCase()
  );
  const nonAdminEvents = orgSecurityEvents.filter(
    (ev) => ev.actorEmail && ev.actorEmail.toLowerCase() !== 'admin@questo.app' && !ev.actorEmail.includes('anonymous')
  );

  const workspaceByEmail = new Map(workspaceUsers.map((u) => [u.email.toLowerCase(), u]));
  const teamByEmail = new Map(team.map((m) => [m.email.toLowerCase(), m]));
  const eventIdentityByEmail = new Map<string, { name: string; role: string }>();
  for (const ev of nonAdminEvents) {
    const em = ev.actorEmail.toLowerCase();
    if (!eventIdentityByEmail.has(em)) {
      eventIdentityByEmail.set(em, {
        name: ev.actorName || em.split('@')[0],
        role: String(ev.actorRole || 'DEVELOPER').toUpperCase(),
      });
    }
  }
  const taskIdentityByEmail = new Map<string, string>();
  for (const t of tasks) {
    const em = String(t.assigneeEmail || '').trim().toLowerCase();
    if (em && !taskIdentityByEmail.has(em)) {
      taskIdentityByEmail.set(em, t.assignee || em.split('@')[0]);
    }
  }

  const allMemberEmails = new Set<string>(
    [
      ...team.map((m) => m.email.toLowerCase()),
      ...workspaceUsers.map((u) => u.email.toLowerCase()),
      ...Array.from(eventIdentityByEmail.keys()),
      ...Array.from(taskIdentityByEmail.keys()),
    ].filter((em) => !DataService.isMemberRemovedFromOrg(orgId, em))
  );
  if (org?.rootAdminEmail && !DataService.isMemberRemovedFromOrg(orgId, org.rootAdminEmail)) {
    allMemberEmails.add(org.rootAdminEmail.toLowerCase());
  }

  const parseTsMs = (ts?: string): number | null => {
    if (!ts) return null;
    const iso = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? null : ms;
  };

  const LOGIN_ACTIONS = new Set([
    'USER_LOGIN',
    'SESSION_ACTIVE',
    'GOOGLE_OAUTH_LOGIN',
    'SLACK_OAUTH_JOIN',
    'WORKSPACE_JOINED',
    'WORKSPACE_CREATED',
  ]);
  const sevenDaysAgoMs = Date.now() - 7 * 24 * 3_600_000;
  const nowMs = Date.now();
  const devicesByEmail = new Map<string, ReturnType<typeof sanitizeDeviceSummary>[]>();
  for (const rawDev of orgDevices) {
    if (rawDev.status === 'revoked') continue;
    const em = rawDev.email.toLowerCase();
    const list = devicesByEmail.get(em) || [];
    list.push(sanitizeDeviceSummary(rawDev));
    devicesByEmail.set(em, list);
  }

  const members = Array.from(allMemberEmails).map((email) => {
    const tm = teamByEmail.get(email);
    const wu = workspaceByEmail.get(email);
    const evMeta = eventIdentityByEmail.get(email);
    const role = String(wu?.role || tm?.role || evMeta?.role || 'DEVELOPER').toUpperCase();
    const isCreator =
      Boolean(wu?.isCreator) ||
      isWorkspaceCreator(orgId, email) ||
      Boolean(org?.rootAdminEmail && org.rootAdminEmail.toLowerCase() === email);
    const name = wu?.name || tm?.name || evMeta?.name || taskIdentityByEmail.get(email) || email.split('@')[0];

    const memberEvents = nonAdminEvents.filter((ev) => ev.actorEmail.toLowerCase() === email);
    const loginCount = memberEvents.filter((ev) => LOGIN_ACTIONS.has(ev.action)).length;
    const activeDaySet = new Set(memberEvents.map((ev) => ev.createdAt.slice(0, 10)).filter(Boolean));
    if (wu?.lastLoginAt) activeDaySet.add(wu.lastLoginAt.slice(0, 10));

    // Real input-verified active hours from device telemetry (auto-pauses after 15-20m zero input).
    // Replaces old login-span heuristic that inflated idle tabs.
    const memberDevices = devicesByEmail.get(email) || [];
    const totalActiveSeconds = memberDevices.reduce((sum, d) => sum + d.totalActiveSeconds, 0);
    const hoursLogged = Math.round((totalActiveSeconds / 3600) * 10) / 10;
    const activeDevices = memberDevices.filter((d) => d.status === 'active');
    const offlineDevices = memberDevices.filter((d) => d.status === 'offline');
    const isOnline = activeDevices.length > 0;
    const latestDeviceInputAt = memberDevices[0]?.lastActiveAt || '';

    const latestEventAt = memberEvents[0]?.createdAt || '';
    const lastActiveAt =
      [latestDeviceInputAt, latestEventAt, wu?.lastLoginAt || ''].filter(Boolean).sort().reverse()[0] || '';
    const lastActiveMs = parseTsMs(lastActiveAt);
    const activeLast7d = Boolean(lastActiveMs && lastActiveMs >= sevenDaysAgoMs) || isOnline;

    return {
      email,
      name,
      role,
      position: wu?.position || tm?.title || role.replace('_', ' '),
      department: wu?.department || tm?.department || 'Engineering',
      status: wu?.status || (tm?.status === 'Inactive' ? 'Suspended' : 'Active'),
      isCreator,
      permissions: computeEffectivePermissions(role, wu?.permissionGrants, wu?.permissionRevokes, isCreator),
      permissionsCount: computeEffectivePermissions(role, wu?.permissionGrants, wu?.permissionRevokes, isCreator).length,
      joinedAt: tm?.joinedAt || wu?.invitedAt || '',
      lastLoginAt: wu?.lastLoginAt || latestEventAt || '',
      lastActiveAt,
      lastInputAt: latestDeviceInputAt,
      activeLast7d,
      mustChangePassword: Boolean(wu?.mustChangePassword),
      loginCount: Math.max(loginCount, wu?.lastLoginAt ? 1 : 0, memberDevices.length),
      activeDays: activeDaySet.size,
      eventsCount: memberEvents.length,
      hoursLogged,
      isOnline,
      activeDeviceCount: activeDevices.length,
      offlineDeviceCount: offlineDevices.length,
      totalDeviceCount: memberDevices.length,
      devices: memberDevices,
      presenceCheckedAt: new Date(nowMs).toISOString(),
    };
  });

  const roleBreakdown: Record<string, number> = {};
  for (const m of members) {
    roleBreakdown[m.role] = (roleBreakdown[m.role] || 0) + 1;
  }

  const effectiveOrg = org || {
    id: orgId,
    parentOrgId: GOVERNING_ORG_ID,
    rootAdminEmail: wsSnapshot?.ownerEmail || '',
    name: wsSnapshot?.name || orgId,
    slug: wsSnapshot?.slug || orgId.toLowerCase(),
    status: 'ACTIVE' as const,
    plan: 'Enterprise 2.0' as const,
    currency: 'USD' as const,
    memberCount: members.length || 1,
    aiTokensUsed: '0',
    createdAt: wsSnapshot?.createdAt?.slice(0, 10) || new Date().toISOString().slice(0, 10),
    region: 'ap-south-1',
  };

  const planSeatLimits: Record<string, number> = {
    Starter: 15,
    'Growth Scale': 75,
    'Enterprise 2.0': 500,
  };
  const planMonthlyPrice: Record<string, number> = {
    Starter: 149,
    'Growth Scale': 499,
    'Enterprise 2.0': 999,
  };
  const totalSeatsCount = Math.max(members.length, effectiveOrg.memberCount || 0);
  const seatLimit = planSeatLimits[effectiveOrg.plan] || 500;
  const totalHoursLogged = Math.round(members.reduce((sum, m) => sum + m.hoursLogged, 0) * 10) / 10;
  const totalLogins = members.reduce((sum, m) => sum + m.loginCount, 0);
  const onlineMembersCount = members.filter((m) => m.isOnline).length;
  const totalActiveDevices = members.reduce((sum, m) => sum + m.activeDeviceCount, 0);
  const totalTrackedDevices = members.reduce((sum, m) => sum + m.totalDeviceCount, 0);
  const activeLast7dCount = members.filter((m) => m.activeLast7d).length;
  const pendingRotationCount = members.filter((m) => m.mustChangePassword).length;
  const invitedOnlyCount = members.filter((m) => m.status === 'Invited').length;
  const suspendedCount = members.filter((m) => m.status === 'Suspended').length;

  const recommendations: Array<{ severity: 'info' | 'warn'; title: string; detail: string }> = [];
  if (effectiveOrg.status === 'SUSPENDED') {
    recommendations.push({
      severity: 'warn',
      title: 'Organization is suspended',
      detail: 'Users cannot sign in until you reactivate this organization from governance controls.',
    });
  }
  if (pendingRotationCount > 0) {
    recommendations.push({
      severity: 'info',
      title: `${pendingRotationCount} account${pendingRotationCount > 1 ? 's' : ''} still using temporary password`,
      detail: 'Members have not completed first-login password setup yet.',
    });
  }
  if (invitedOnlyCount > 0) {
    recommendations.push({
      severity: 'info',
      title: `${invitedOnlyCount} invited seat${invitedOnlyCount > 1 ? 's' : ''} never activated`,
      detail: 'Send a reminder or reset onboarding credentials if members had login trouble.',
    });
  }
  if (totalSeatsCount > seatLimit * 0.8) {
    recommendations.push({
      severity: 'warn',
      title: 'Approaching plan seat limit',
      detail: `${totalSeatsCount}/${seatLimit} seats provisioned on ${effectiveOrg.plan}. Consider upgrading their plan tier.`,
    });
  }
  if (eods.length === 0 && tasks.length === 0 && meetings.length === 0) {
    recommendations.push({
      severity: 'info',
      title: 'Low product adoption detected',
      detail: 'Organization has created 0 standups, quests, and meetings so far — onboarding check-in recommended.',
    });
  }

  return res.json({
    status: 'success',
    organization: effectiveOrg,
    workspaceDetails: wsSnapshot
      ? {
          workspaceId: wsSnapshot.workspaceId,
          domain: wsSnapshot.domain,
          inviteCode: wsSnapshot.inviteCode,
          ownerEmail: wsSnapshot.ownerEmail,
          ownerRole: wsSnapshot.ownerRole,
          teamsCount: wsSnapshot.teams.length,
          pendingInvitesCount: wsSnapshot.pendingInvites.length,
          connectionsCount: wsSnapshot.connections.length,
        }
      : null,
    usage: {
      totalMembers: totalSeatsCount,
      identifiedMembers: members.length,
      activeMembers: members.filter((m) => m.status === 'Active').length,
      invitedMembers: invitedOnlyCount,
      suspendedMembers: suspendedCount,
      pendingPasswordRotations: pendingRotationCount,
      hierarchyCount: members.filter((m) => isHierarchyRole(m.role) || m.isCreator).length,
      contributorCount: members.filter((m) => !isHierarchyRole(m.role) && !m.isCreator).length,
      roleBreakdown,
      seatLimit,
      seatUtilizationPct: Math.min(100, Math.round((totalSeatsCount / seatLimit) * 100)),
      monthlyPriceUsd: effectiveOrg.status === 'SUSPENDED' ? 0 : planMonthlyPrice[effectiveOrg.plan] || 0,
      aiTokensUsed: effectiveOrg.aiTokensUsed || '0',
      totalLogins,
      totalHoursLogged,
      onlineMembersCount,
      totalActiveDevices,
      totalTrackedDevices,
      idleCutoffMinutes: IDLE_CUTOFF_MINUTES,
      activeMembersLast7d: activeLast7dCount,
      totalAppEvents: nonAdminEvents.length,
      moduleAdoption: {
        questsCreated: tasks.length,
        standupsSubmitted: eods.length,
        meetingsHosted: meetings.length,
        leavesRequested: leaves.length,
        candidatesTracked: applicants.length,
        auditEventsRecorded: orgSecurityEvents.length,
      },
    },
    recommendations,
    members,
    recentUsageEvents: orgSecurityEvents.slice(0, 20).map((ev) => ({
      id: ev.id,
      createdAt: ev.createdAt,
      category: ev.category,
      action: ev.action,
      severity: ev.severity,
      actorEmail: ev.actorEmail,
      actorRole: ev.actorRole,
      method: ev.method,
    })),
  });
});

app.post('/api/orgs', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can provision new tenant organizations.',
    });
  }
  const { name, plan, region, rootAdminEmail } = req.body || {};
  const trimmedName = String(name || '').trim();
  if (!trimmedName) {
    return res.status(400).json({ status: 'error', message: 'name is required' });
  }
  const existingOrgs = await DataService.getOrgs();
  const baseSlug =
    trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'org';
  const slugTaken = existingOrgs.some((o) => o.slug === baseSlug);
  const uniqueSlug = slugTaken ? `${baseSlug}-${String(Date.now()).slice(-4)}` : baseSlug;

  const allowedPlans = ['Enterprise 2.0', 'Growth Scale', 'Starter'] as const;
  const resolvedPlan = allowedPlans.includes(plan) ? plan : 'Enterprise 2.0';
  const allowedRegions = ['us-east-1', 'eu-central-1', 'ap-south-1', 'ap-southeast-1'];
  const resolvedRegion = allowedRegions.includes(String(region)) ? String(region) : 'us-east-1';
  const cleanAdminEmail = isValidEmail(rootAdminEmail) ? String(rootAdminEmail).trim().toLowerCase() : '';

  const newOrg = {
    id: `org-${Date.now()}`,
    parentOrgId: GOVERNING_ORG_ID,
    rootAdminEmail: cleanAdminEmail,
    name: trimmedName,
    slug: uniqueSlug,
    status: 'ACTIVE' as const,
    plan: resolvedPlan as 'Enterprise 2.0' | 'Growth Scale' | 'Starter',
    currency: 'USD' as const,
    memberCount: 1,
    aiTokensUsed: '0',
    createdAt: new Date().toISOString().split('T')[0],
    region: resolvedRegion,
  };
  await DataService.createOrg(newOrg);
  if (cleanAdminEmail) {
    const adminName = cleanAdminEmail.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const initials = adminName.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'TA';
    await DataService.upsertTeamMember({
      email: cleanAdminEmail,
      orgId: newOrg.id,
      name: adminName,
      role: 'CEO',
      title: 'Tenant Organization Admin',
      department: 'Executive',
      reportsTo: '',
      totalXp: 0,
      level: 1,
      streakDays: 0,
      tasksCompleted: 0,
      deliveryReliability: 100,
      avatarColor: 'from-amber-500 to-orange-600',
      initials,
      joinedAt: newOrg.createdAt,
      status: 'Active',
    });
  }
  pushRuntimeAudit({
    actor: String(req.body?.actorEmail || 'system'),
    category: 'TENANT',
    severity: 'INFO',
    action: 'TENANT_PROVISIONED',
    target: `${newOrg.name} (${newOrg.slug})`,
    region: newOrg.region,
    outcome: '201 CREATED',
    metadata: { orgId: newOrg.id, parentOrgId: newOrg.parentOrgId, plan: newOrg.plan, region: newOrg.region, rootAdminEmail: cleanAdminEmail || undefined },
  });
  res.status(201).json({ status: 'success', org: newOrg });
});

app.patch('/api/orgs/:id', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers, req.params.id);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can modify tenant plan or suspension status.',
    });
  }
  const { id } = req.params;
  const { plan, status, memberCount } = req.body || {};
  const allowedPlans = ['Enterprise 2.0', 'Growth Scale', 'Starter'];
  const allowedStatuses = ['ACTIVE', 'PROVISIONING', 'SUSPENDED'];

  if (plan !== undefined && !allowedPlans.includes(plan)) {
    return res.status(400).json({ status: 'error', message: 'Invalid tenant plan tier' });
  }
  if (status !== undefined && !allowedStatuses.includes(status)) {
    return res.status(400).json({ status: 'error', message: 'Invalid tenant status' });
  }
  if (memberCount !== undefined) {
    const parsedCount = Number(memberCount);
    if (!Number.isFinite(parsedCount) || parsedCount < 1) {
      return res.status(400).json({ status: 'error', message: 'memberCount must be a positive number' });
    }
  }

  const updated = await DataService.updateOrg(id, {
    ...(plan !== undefined ? { plan } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(memberCount !== undefined ? { memberCount: Number(memberCount) } : {}),
  });
  if (!updated) {
    return res.status(404).json({ status: 'error', message: 'Organization not found' });
  }

  pushRuntimeAudit({
    actor: String(req.body?.actorEmail || 'system'),
    category: status === 'SUSPENDED' ? 'SECURITY' : 'TENANT',
    severity: status === 'SUSPENDED' ? 'WARN' : 'INFO',
    action: plan ? 'TENANT_PLAN_UPDATED' : 'TENANT_STATUS_UPDATED',
    target: `${updated.name} (${updated.slug})`,
    region: updated.region,
    outcome: '200 OK',
    metadata: { orgId: updated.id, plan: updated.plan, status: updated.status },
  });

  res.json({ status: 'success', org: updated });
});

app.post('/api/security/events', express.text({ type: 'text/plain', limit: '64kb' }), async (req, res) => {
  let body: Record<string, any> = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body);
    } catch {
      body = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }

  const action = String(body.action || '').trim();
  if (!action) {
    return res.status(400).json({ status: 'error', message: 'action is required' });
  }

  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
    ? forwarded.split(',')[0]
    : req.socket.remoteAddress || '';

  const category = body.category === 'AUTH' ? 'AUTH' : 'SECURITY';
  const severity =
    body.severity === 'CRITICAL' || body.severity === 'WARN' ? body.severity : 'INFO';

  const record = {
    id: `sec-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    createdAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
    category: category as 'AUTH' | 'SECURITY',
    action,
    severity: severity as 'INFO' | 'WARN' | 'CRITICAL',
    actorEmail: String(body.actorEmail || 'anonymous@visitor'),
    actorName: String(body.actorName || 'Visitor'),
    actorRole: String(body.actorRole || 'ANON'),
    companyId: String(body.companyId || ''),
    route: String(body.route || '/'),
    method: String(body.method || 'client-event'),
    ipAddress: String(rawIp).replace('::ffff:', '').trim(),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 220),
    metadata:
      body.metadata && typeof body.metadata === 'object'
        ? (body.metadata as Record<string, unknown>)
        : {},
  };

  await DataService.recordSecurityEvent(record);
  res.status(201).json({ status: 'success', event: record });
});

app.get('/api/security/events', async (_req, res) => {
  const events = await DataService.getSecurityEvents(150);
  res.json({ status: 'success', events });
});

app.get('/api/platform/audit', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can access the cross-tenant platform audit log.',
    });
  }
  const [orgs, eods, leaves, applicants, tasks, securityEvents] = await Promise.all([
    DataService.getOrgs(),
    DataService.getEods(),
    DataService.getLeaves(),
    DataService.getApplicants(),
    DataService.getTasks(),
    DataService.getSecurityEvents(150),
  ]);

  const mappedSecurity: PlatformAuditEntry[] = securityEvents.map((ev) => ({
    id: ev.id,
    timestamp: ev.createdAt,
    actor: ev.actorEmail || ev.actorName || 'anonymous@visitor',
    category: ev.category,
    severity: ev.severity,
    action: ev.action,
    target: `${ev.actorName || 'Visitor'} (${ev.actorRole || 'ANON'}) · ${ev.route}`,
    region: ev.ipAddress || 'client',
    outcome: ev.category === 'AUTH' ? 'RECORDED' : 'FLAGGED',
    metadata: {
      method: ev.method,
      companyId: ev.companyId,
      route: ev.route,
      ipAddress: ev.ipAddress,
      userAgent: ev.userAgent,
      ...(ev.metadata || {}),
    },
  }));

  const dbEvents: PlatformAuditEntry[] = [
    ...orgs.map((o) => ({
      id: `org-sync-${o.id}`,
      timestamp: `${o.createdAt} 09:00:00`,
      actor: 'control-plane@questo.app',
      category: 'TENANT' as const,
      severity: o.status === 'SUSPENDED' ? ('WARN' as const) : ('INFO' as const),
      action: o.status === 'PROVISIONING' ? 'TENANT_PROVISIONING' : 'TENANT_BOUNDARY_VERIFIED',
      target: `${o.name} (${o.plan})`,
      region: o.region,
      outcome: o.status,
      metadata: { orgId: o.id, seats: o.memberCount, aiTokensUsed: o.aiTokensUsed },
    })),
    ...eods
      .filter((e) => e.hasBlocker)
      .slice(0, 6)
      .map((e) => ({
        id: `eod-${e.updateId}`,
        timestamp: e.timestamp,
        actor: e.internEmail,
        category: 'STANDUP' as const,
        severity: e.reviewStatus.includes('Acknowledged') ? ('INFO' as const) : ('CRITICAL' as const),
        action: e.reviewStatus.includes('Acknowledged') ? 'BLOCKER_ACKNOWLEDGED' : 'P0_BLOCKER_ESCALATED',
        target: `${e.updateId} · ${e.internName}`,
        region: 'ap-south-1',
        outcome: e.reviewStatus.includes('Acknowledged') ? 'RESOLVED' : 'OPEN',
        metadata: { blocker: e.blockers, ctoFeedback: e.ctoFeedback || null },
      })),
    ...leaves.slice(0, 6).map((l) => ({
      id: `lve-${l.leaveId}`,
      timestamp: l.submittedAt,
      actor: l.employeeEmail,
      category: 'LEAVE' as const,
      severity: 'INFO' as const,
      action:
        l.status === 'Approved'
          ? 'LEAVE_APPROVED_STREAK_FROZEN'
          : l.status === 'Rejected'
          ? 'LEAVE_DECLINED'
          : 'LEAVE_SUBMITTED',
      target: `${l.leaveId} · ${l.employeeName} (${l.daysCount}d)`,
      region: 'ap-south-1',
      outcome: l.status.toUpperCase(),
      metadata: { leaveType: l.leaveType, startDate: l.startDate, endDate: l.endDate },
    })),
    ...applicants.slice(0, 5).map((a) => ({
      id: `app-${a.appId}`,
      timestamp: a.timestamp,
      actor: 'hiring-committee@questo.app',
      category: 'HIRING' as const,
      severity: 'INFO' as const,
      action:
        a.decision === 'Selected' || a.decision === 'Offer Extended'
          ? 'OFFER_EXTENDED'
          : a.decision === 'Rejected'
          ? 'CANDIDATE_ARCHIVED'
          : 'CANDIDATE_IN_REVIEW',
      target: `${a.appId} · ${a.name} (${a.role})`,
      region: 'us-east-1',
      outcome: a.decision.toUpperCase(),
      metadata: { skills: a.skills },
    })),
    ...tasks
      .filter((t) => t.priority === 'P0 - Blocker' || t.status === 'Done')
      .slice(0, 6)
      .map((t) => ({
        id: `tsk-${t.taskId}`,
        timestamp: t.completedAt || t.createdAt,
        actor: t.assigneeEmail,
        category: 'TASK' as const,
        severity: t.priority === 'P0 - Blocker' && t.status !== 'Done' ? ('CRITICAL' as const) : ('INFO' as const),
        action: t.status === 'Done' ? 'QUEST_COMPLETED_XP_MINTED' : 'P0_QUEST_FLAGGED',
        target: `${t.taskId} · ${t.title}`,
        region: 'ap-south-1',
        outcome: t.status.toUpperCase(),
        metadata: { priority: t.priority, xpBounty: t.xpBounty },
      })),
  ];

  const events = [...runtimeAuditEvents, ...mappedSecurity, ...dbEvents].sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp)
  );

  res.json({ status: 'success', events });
});

/* ─── AI Agent & Intelligence Routes ───────────────────────── */
app.use('/api/ai', aiRouter);

/* ─── GitHub Engineering Flow & Standup Autofill ───────────── */
app.use('/api/github', githubApiRouter);

/* ─── Unified Integration Hub & ACP Tool Connectors ────────── */
app.use('/api/integrations', integrationsRouter);

/* ─── Multi-Tenant Workspace & Invite Infrastructure ───────── */
// Mounted before the IAM router so workspace accounts (invite-code / self-serve) resolve first;
// workspacesRouter's /auth/login defers to the IAM credential store when no workspace account matches.
app.use('/api', companyRouter);
app.use('/api', workspacesRouter);

/* ─── Enterprise User Management, Auth, Devices & Fine-Grained RBAC ─ */
app.use('/api', devicesRouter);
app.use('/api', usersRouter);
app.use('/api/admin/jobs', adminJobsRouter);
app.use('/api/standup-agent', standupAgentRouter);
app.use('/api/leaves', leaveRebalanceRouter);
app.use('/api/roadmaps', roadmapsRouter);
app.use('/api/meeting-notes', meetingNotesRouter);

/* ─── Slack Operational Alerts & Standup Nudges ────────────── */
app.post('/api/slack/nudge', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const gate = await authenticateRequestActor(req.headers, orgId);
  if (!gate.ok) return res.status(gate.status).json({ status: 'error', message: gate.message });
  const { name, email, channelHint } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim();
  if (!cleanName && !cleanEmail) {
    return res.status(400).json({ status: 'error', message: 'name or email is required' });
  }
  const isSelf = cleanEmail.toLowerCase() === gate.actor.email.toLowerCase();
  if (!isSelf && !gate.actor.isSuperAdmin && !gate.actor.isHierarchy && !gate.actor.permissions.includes('resolve_blockers')) {
    return res.status(403).json({ status: 'error', message: 'Only leads can nudge other members.' });
  }
  // Prefer a direct Slack DM through the standup agent when the workspace has Slack connected.
  const agentOrg = (gate.actor.isSuperAdmin ? orgId : gate.actor.orgId) || '';
  if (agentOrg && isValidEmail(cleanEmail)) {
    const dm = await StandupAgent.nudgeMember(agentOrg, cleanEmail);
    if (dm) {
      return res.json({ status: 'success', channelHint: 'Slack DM', slack: { sent: dm.sent, via: 'dm', reason: dm.reason }, action: dm.action });
    }
  }
  const resolvedName = cleanName || cleanEmail.split('@')[0];
  const resolvedChannel =
    String(channelHint || '').trim() || `#${resolvedName.toLowerCase().split(/\s+/)[0]}-standup`;

  const slack = await SlackService.notifyOperationalEvent({
    type: 'STANDUP_NUDGE',
    name: resolvedName,
    email: cleanEmail,
    channelHint: resolvedChannel,
  });
  res.json({ status: 'success', channelHint: resolvedChannel, slack });
});

app.post('/api/slack/test', async (_req, res) => {
  const slack = await SlackService.notifySection(
    '✅ QuestO Slack Integration Active',
    'Test alert triggered from QuestO Settings & Cloud Gateway.'
  );
  res.status(slack.sent ? 200 : 503).json({ status: slack.sent ? 'success' : 'unconfigured', slack });
});

app.post('/api/mail/test', async (req, res) => {
  const to = String(req.body?.to || '').trim();
  if (to) {
    if (!isValidEmail(to)) {
      return res.status(400).json({ status: 'error', message: 'Invalid recipient email address.' });
    }
    const result = await sendEmail({
      to: [to],
      subject: 'QuestO SMTP Email Integration Active',
      text: 'This is a test email from your QuestO backend confirming that SMTP email delivery is working.',
      html: '<p>This is a test email from your <strong>QuestO</strong> backend confirming that SMTP email delivery is working.</p>',
    });
    return res.status(result.sent ? 200 : 502).json({
      status: result.sent ? 'success' : 'error',
      mail: {
        sent: result.sent,
        provider: result.provider || getMailProviderName(),
        from: result.from,
        to: result.to,
        messageId: result.messageId,
        reason: result.error,
      },
    });
  }

  if (!isSmtpConfigured() && isHostingerMailConfigured()) {
    const mb = await resolveHostingerMailbox();
    return res.status(mb ? 200 : 503).json({
      status: mb ? 'success' : 'unconfigured',
      mail: {
        verified: Boolean(mb),
        provider: 'hostinger',
        host: 'api.mail.hostinger.com',
        from: mb?.address || getMailSenderAddress(),
        reason: mb ? undefined : 'Could not verify Hostinger Mail mailbox.',
      },
    });
  }

  const check = await verifySmtpConnection();
  return res.status(check.ok ? 200 : 503).json({
    status: check.ok ? 'success' : 'unconfigured',
    mail: {
      verified: check.ok,
      provider: getMailProviderName(),
      host: check.host,
      port: check.port,
      from: check.from,
      reason: check.error,
    },
  });
});

/* ─── Secure GAS Proxy Endpoint ────────────────────────────── */
app.post('/api/gas/proxy', async (req, res) => {
  const { action, payload, webAppUrl } = req.body || {};
  if (!action) {
    return res.status(400).json({ status: 'error', message: 'action is required' });
  }
  try {
    const result = await callGasGateway(action, payload || {}, webAppUrl);
    if (!result) {
      return res.status(503).json({
        status: 'error',
        message: 'GAS_WEBAPP_URL is not configured in backend/.env',
      });
    }
    res.json(result);
  } catch (err) {
    res.status(502).json({
      status: 'error',
      message: err instanceof Error ? err.message : 'GAS gateway request failed',
    });
  }
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const clientStatus = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0;
  if (clientStatus >= 400 && clientStatus < 500) {
    // Malformed or oversized request bodies are the caller's mistake, not a server fault.
    if (!res.headersSent) res.status(clientStatus).json({ status: 'error', message: clientStatus === 413 ? 'The request is too large.' : 'The request body is not valid.' });
    return;
  }
  console.error('[backend] Unhandled route error:', err);
  if (res.headersSent) return;
  res.status(500).json({
    status: 'error',
    message: env.nodeEnv === 'production' ? 'Internal server error' : err instanceof Error ? err.message : 'Internal server error',
  });
});

async function bootstrapPipeline(): Promise<void> {
  registerOutboxWorkers();
  const [dbHealth, migrationStatus, redisConnected] = await Promise.all([
    DataService.checkHealth(),
    ensureMigrationSchema(),
    RedisService.init(),
    OutboxService.startPipeline(),
  ]).then(([db, mig, red]) => [db, mig, red] as const);

  const aiStatus = AiService.getStatus();
  const rabbitStatus = RabbitService.getStatus();
  console.log(`\n🚀 Questo Backend Microservice running at ${env.publicUrl} (bound ${env.host}:${env.port})`);
  console.log(`   ├─ Allowed Origins:        ${allowedOrigins.join(', ')}`);
  console.log(`   ├─ Health Check:           ${env.publicUrl}/health`);
  console.log(`   ├─ Supabase Postgres:      ${dbHealth.connected ? 'Connected ✓' : `Fallback mode (${dbHealth.message})`}`);
  console.log(`   ├─ Outbox/Device Schema:   ${migrationStatus.applied ? 'Synced ✓' : `Fallback (${migrationStatus.reason})`}`);
  console.log(`   ├─ Redis Lock/Dedup:       ${redisConnected ? 'Connected ✓' : 'Memory fallback (REDIS_URL unset/offline)'}`);
  console.log(`   ├─ RabbitMQ Broker:        ${rabbitStatus.connected ? 'Connected ✓ (prefetch=1, DLQ active)' : rabbitStatus.configured ? `Offline (${rabbitStatus.lastError})` : 'In-process Outbox fallback (RABBITMQ_URL unset)'}`);
  console.log(`   ├─ Session Idle Cutoff:    ${IDLE_CUTOFF_MINUTES} minutes`);
  console.log(`   ├─ AI Primary LLM:         ${aiStatus.provider} (${aiStatus.model})`);
  console.log(`   ├─ AI Audio STT:           ${aiStatus.audioProvider} (${aiStatus.audioModel})`);
  console.log(`   └─ GAS Gateway:            ${env.gasWebAppUrl ? 'Configured' : 'Optional / unset'}\n`);
  startPipelineWatchdog();
  startStandupAgent();
  startLeaveRebalance();
  startRoadmapReviews();
  startMeetingNotes();
  try {
    const repaired = await backfillTeamDirectory();
    console.log(
      `   Team directory backfill: ${repaired.stamped} org-stamped, ${repaired.created} created, ${repaired.creatorsRestored} creator roles restored`
    );
  } catch (err) {
    console.error('   Team directory backfill failed:', err instanceof Error ? err.message : err);
  }
}

void bootstrapPipeline().finally(() => {
  app.listen(env.port, env.host);
});

const shutdownPipeline = async () => {
  StandupAgent.flush();
  await OutboxService.stopPipeline();
  await RabbitService.close();
  await RedisService.close();
  await closePgPool();
};
process.once('SIGINT', () => void shutdownPipeline().finally(() => process.exit(0)));
process.once('SIGTERM', () => void shutdownPipeline().finally(() => process.exit(0)));
