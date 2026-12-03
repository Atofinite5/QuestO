import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { MeetingRecord, store, TaskRecord } from './store/memoryStore.js';
import { callGasGateway } from './services/gasGateway.js';
import { AiService } from './services/aiService.js';
import { DataService } from './services/dataService.js';
import { aiRouter } from './routes/ai.js';
import { githubWebhookRouter, githubApiRouter } from './routes/github.js';
import { integrationsRouter } from './routes/integrations.js';
import { workspacesRouter } from './routes/workspaces.js';
import { getAllWorkspaceDirectoryEntries, HIERARCHY_ROLES, resolveTeamMemberEmails } from './services/workspaceService.js';
import { resolveN8nWebhookUrl, SlackService } from './services/slackService.js';
import { WorkVerificationService } from './services/workVerificationService.js';
import { buildMeetingIcs, provisionRealMeetingRoom } from './services/meetingProvider.js';
import {
  getMailProviderName,
  getMailSenderAddress,
  isMailConfigured,
  isSmtpConfigured,
  renderQuestOEmailTemplate,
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
app.use('/api/ai/transcribe', express.json({ limit: '15mb' }));
app.use('/api/ai/talent/parse-resume', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '4mb' }));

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
      n8nConfigured: Boolean(resolveN8nWebhookUrl()),
      githubWebhookConfigured: Boolean(env.githubWebhookSecret),
      slackConfigured: SlackService.isConfigured(),
      mailConfigured: isMailConfigured(),
      smtpConfigured: isSmtpConfigured(),
      mailProvider: getMailProviderName(),
      mailFrom: getMailSenderAddress(),
    },
    timestamp: new Date().toISOString(),
  });
});

/* ─── Daily Standups / EODs ────────────────────────────────── */
app.get('/api/eods', async (_req, res) => {
  if (env.gasWebAppUrl) {
    try {
      const json = await callGasGateway('GET_INTERN_EODS', { limit: 30 });
      if (json?.status === 'success' && Array.isArray(json.eods)) {
        return res.json({ status: 'success', source: 'gas', eods: json.eods });
      }
    } catch (err) {
      console.warn('[backend] GAS GET_INTERN_EODS fallback:', err);
    }
  }
  const eods = await DataService.getEods();
  res.json({ status: 'success', eods });
});

app.post('/api/eods', async (req, res) => {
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

  const blockerText = String(blockers || '').trim();
  const textIndicatesBlocker =
    blockerText.length > 0 &&
    !['none', 'no', 'nil'].includes(blockerText.toLowerCase());
  const hasBlocker = Boolean(isHardBlocker) || textIndicatesBlocker;
  const resolvedBlockers = blockerText || (hasBlocker ? 'P0 Blocker flagged via check-in' : 'None');

  const sentimentMap: Record<string, string> = {
    'High Velocity': '9/10 - High velocity momentum and strong sprint delivery',
    'On Track': '8/10 - Solid sprint progress on active deliverables',
    'Steady Pace': '7/10 - Steady sprint progress on active deliverables',
    Overloaded: '5/10 - High friction / overloaded, needs async technical guidance',
    Struggling: '5/10 - Experiencing friction, needs async technical guidance',
    Blocked: '4/10 - Blocked on external dependency, requires CTO triage',
  };

  const resolvedSentiment =
    (sentiment && sentimentMap[String(sentiment)]) ||
    (hasBlocker
      ? '6/10 - High effort, blocker requires leadership attention'
      : '9/10 - Exceptional momentum and strong sprint delivery');

  const formattedDone = `📋 TASKS COMPLETED:\n${tasksCompleted}${
    challengesOvercome && String(challengesOvercome).toLowerCase() !== 'none'
      ? `\n\n⚡ CHALLENGES OVERCOME:\n${challengesOvercome}`
      : ''
  }`;

  const cleanInternEmail = internEmail.trim();
  const newItem = {
    updateId: `EOD-${randomIdSuffix(3)}`,
    timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
    internEmail: cleanInternEmail,
    internName: String(internName || cleanInternEmail.split('@')[0]).trim(),
    doneYesterday: formattedDone,
    plannedToday: String(tomorrowPlan || ''),
    blockers: resolvedBlockers,
    hasBlocker,
    sentimentHealth: resolvedSentiment,
    extractedRisks: hasBlocker ? `Blocker Detected: ${resolvedBlockers}` : 'None',
    xpAwarded: 20,
    reviewStatus: hasBlocker ? '🚨 Blocker Escalated' : replaceExisting ? '✅ Checked In Today' : 'Pending CTO Review',
    ctoFeedback: '',
  };

  await DataService.createEod(newItem, Boolean(replaceExisting));
  const verification = await WorkVerificationService.verifyStandup(newItem);

  if (hasBlocker) {
    void SlackService.notifyOperationalEvent({
      type: 'BLOCKER_ESCALATED',
      internName: newItem.internName,
      internEmail: newItem.internEmail,
      blockers: resolvedBlockers,
      updateId: newItem.updateId,
    });
  }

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
  const { id } = req.params;
  const { feedback } = req.body || {};
  const item = await DataService.acknowledgeEod(id, feedback);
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
app.get('/api/tasks', async (_req, res) => {
  const tasks = await DataService.getTasks();
  res.json({ status: 'success', tasks });
});

app.post('/api/tasks', async (req, res) => {
  const raw = req.body || {};
  if (!raw?.taskId || !raw?.title) {
    return res.status(400).json({ status: 'error', message: 'taskId and title are required' });
  }
  const task: TaskRecord = {
    taskId: String(raw.taskId).trim(),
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
  await DataService.upsertTasksBatch(normalized);
  const tasks = await DataService.getTasks();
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
  const { id } = req.params;
  const { status } = req.body || {};
  if (!VALID_TASK_STATUSES.includes(status)) {
    return res.status(400).json({
      status: 'error',
      message: `Invalid status. Must be one of: ${VALID_TASK_STATUSES.join(', ')}`,
    });
  }
  const result = await DataService.updateTaskStatus(id, status);
  if (!result.task) {
    return res.status(404).json({ status: 'error', message: 'Task not found' });
  }
  const verification =
    status === 'In Review' || status === 'Done'
      ? (await WorkVerificationService.verifyTask(result.task)).verification
      : undefined;
  if (status === 'Done') {
    void SlackService.notifyOperationalEvent({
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
app.get('/api/team', async (_req, res) => {
  const team = await DataService.getTeam();
  res.json({ status: 'success', team });
});

/* ─── Leaves & PTO ─────────────────────────────────────────── */
app.get('/api/leaves', async (_req, res) => {
  const leaves = await DataService.getLeaves();
  res.json({ status: 'success', leaves });
});

app.post('/api/leaves', async (req, res) => {
  const raw = req.body || {};
  if (!raw?.leaveId || !isValidEmail(raw?.employeeEmail)) {
    return res.status(400).json({ status: 'error', message: 'leaveId and valid employeeEmail are required' });
  }
  const leave = {
    leaveId: String(raw.leaveId).trim(),
    employeeEmail: String(raw.employeeEmail).trim(),
    employeeName: String(raw.employeeName || String(raw.employeeEmail).split('@')[0]).trim(),
    leaveType: String(raw.leaveType || 'PTO').trim(),
    startDate: String(raw.startDate || '').trim(),
    endDate: String(raw.endDate || '').trim(),
    daysCount: Math.max(1, Number(raw.daysCount || 1) || 1),
    reason: String(raw.reason || '').trim(),
    status: (VALID_LEAVE_STATUSES.includes(raw.status) ? raw.status : 'Pending') as 'Pending' | 'Approved' | 'Rejected',
    streakProtected: Boolean(raw.streakProtected),
    tasksRescheduled: Number(raw.tasksRescheduled || 0) || 0,
    submittedAt: String(raw.submittedAt || new Date().toISOString().replace('T', ' ').substring(0, 19)),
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
  const item = await DataService.updateLeaveStatus(id, status, approverEmail);
  if (!item) {
    return res.status(404).json({ status: 'error', message: 'Leave request not found' });
  }
  void SlackService.notifyOperationalEvent({
    type: 'LEAVE_DECIDED',
    leaveId: item.leaveId,
    employeeName: item.employeeName,
    status: item.status,
    approverEmail: typeof approverEmail === 'string' ? approverEmail : undefined,
  });
  res.json({ status: 'success', leave: item });
});

const EXECUTIVE_HIERARCHY_ROLES = HIERARCHY_ROLES;

async function getWorkspaceDirectory(workspaceId?: string): Promise<Array<{ name: string; email: string; role: string }>> {
  const byEmail = new Map<string, { name: string; email: string; role: string }>();

  for (const wsMember of getAllWorkspaceDirectoryEntries(workspaceId)) {
    byEmail.set(wsMember.email.toLowerCase(), {
      name: wsMember.name,
      email: wsMember.email,
      role: String(wsMember.role || 'DEVELOPER').toUpperCase(),
    });
  }

  if (!workspaceId) {
    const team = await DataService.getTeam();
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
  }

  return Array.from(byEmail.values());
}

/* ─── Meetings & Hierarchy Controls ────────────────────────── */
app.get('/api/meetings', async (_req, res) => {
  const meetings = await DataService.getMeetings();
  res.json({ status: 'success', meetings });
});

app.get('/api/meetings/policy', async (req, res) => {
  const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : undefined;
  const directory = await getWorkspaceDirectory(workspaceId || undefined);
  res.json({ status: 'success', policy: store.meetingPolicy, directory });
});

app.patch('/api/meetings/policy', async (req, res) => {
  const { allowMemberMeetings, actorEmail, workspaceId } = req.body || {};
  const cleanActor = String(actorEmail || '').trim().toLowerCase();
  const directory = await getWorkspaceDirectory(workspaceId ? String(workspaceId) : undefined);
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
  const meeting = req.body;
  if (!meeting?.meetingId || !meeting?.title) {
    return res.status(400).json({ status: 'error', message: 'meetingId and title are required' });
  }

  const directory = await getWorkspaceDirectory(meeting.workspaceId ? String(meeting.workspaceId) : undefined);
  const dirMap = new Map(directory.map((u) => [u.email.toLowerCase(), u]));
  const organizerEmail = String(meeting.createdBy || '').trim().toLowerCase();
  const organizer = dirMap.get(organizerEmail);

  if (!organizer) {
    return res.status(403).json({
      status: 'error',
      message: 'Organizer account is not a verified member of this QuestO workspace.',
    });
  }

  const isExecutive = EXECUTIVE_HIERARCHY_ROLES.has(organizer.role);
  if (!isExecutive && !store.meetingPolicy.allowMemberMeetings) {
    return res.status(403).json({
      status: 'error',
      message: 'Meetings are restricted to CTO / Leadership. Ask your CTO to enable Member-to-Member meetings.',
    });
  }

  const rawAttendees: string[] = Array.isArray(meeting.attendees) ? meeting.attendees : [];
  const requestedTeams: string[] = Array.isArray(meeting.targetTeams) ? meeting.targetTeams.map(String) : [];
  const teamResolution = requestedTeams.length > 0
    ? resolveTeamMemberEmails(meeting.workspaceId ? String(meeting.workspaceId) : undefined, requestedTeams)
    : { emails: [], teamLabels: [] };

  const cleanAttendees = Array.from(
    new Set(
      [...rawAttendees, ...teamResolution.emails]
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => Boolean(e) && e !== organizerEmail)
    )
  );

  if (cleanAttendees.length === 0) {
    return res.status(400).json({
      status: 'error',
      message: 'Please select at least one team or platform member to invite.',
    });
  }

  const unknownEmails = cleanAttendees.filter((e) => !dirMap.has(e));
  if (unknownEmails.length > 0) {
    return res.status(400).json({
      status: 'error',
      message: `Only existing QuestO workspace members can be invited. Not found in platform: ${unknownEmails.join(', ')}`,
    });
  }

  if (!isExecutive) {
    const restrictedTargets = cleanAttendees.filter((e) => {
      const target = dirMap.get(e);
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
  const canonicalAttendees = cleanAttendees.map((e) => dirMap.get(e)!.email);
  let provisioned;
  try {
    provisioned = await provisionRealMeetingRoom({
      meetingId: safeMeetingId,
      title: String(meeting.title).trim(),
      attendees: canonicalAttendees,
      scheduledAt: String(meeting.scheduledAt || new Date().toISOString()),
      duration: safeDuration,
      agenda: safeAgenda,
      preferredProvider: meeting.preferredProvider,
      customMeetLink: meeting.customMeetLink,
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
    title: String(meeting.title).trim(),
    scheduledAt: String(meeting.scheduledAt || new Date().toISOString()),
    duration: safeDuration,
    type: resolvedType,
    agenda: safeAgenda,
    status: resolvedMeetingStatus,
    attendees: canonicalAttendees,
    createdBy: organizer.email,
    meetLink: provisioned.meetLink,
  };

  await DataService.createMeeting(savedMeeting);

  void SlackService.notifyOperationalEvent({
    type: 'MEETING_SCHEDULED',
    meetingId: String(savedMeeting.meetingId),
    title: String(savedMeeting.title),
    date: String(savedMeeting.scheduledAt || ''),
    attendees: canonicalAttendees,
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
        : 'Questo Video';
    const rendered = renderQuestOEmailTemplate('meeting_invite', {
      meetingTitle: savedMeeting.title,
      scheduledAt: savedMeeting.scheduledAt,
      duration: savedMeeting.duration,
      meetLink: savedMeeting.meetLink,
      agenda: savedMeeting.agenda,
      organizerName: organizer.name,
      organizerEmail: organizer.email,
      isExecutiveOrganizer: isExecutive,
      teamLabel,
      providerLabel,
    });
    const sent = await sendEmail({
      to: canonicalAttendees,
      replyTo: isExecutive ? undefined : organizer.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      displayName: isExecutive ? undefined : `${organizer.name} (${organizer.email}) via Questo`,
    });
    emailResult = {
      sent: sent.sent,
      from: isExecutive ? sent.from : `${organizer.email} (via ${sent.from})`,
      to: sent.to,
      error: sent.error,
    };
  }

  return res.status(201).json({
    status: 'success',
    meeting: savedMeeting,
    provider: provisioned.provider,
    teamsInvited: teamResolution.teamLabels,
    calendarEventUrl: provisioned.calendarEventUrl,
    emailInvites: emailResult,
  });
});

app.post('/api/meetings/:id/invite', async (req, res) => {
  const { recipientEmail, actorEmail, workspaceId } = req.body || {};
  const meetings = await DataService.getMeetings();
  const targetMeeting = meetings.find((m) => m.meetingId === req.params.id);
  if (!targetMeeting) {
    return res.status(404).json({ status: 'error', message: 'Meeting not found' });
  }

  const directory = await getWorkspaceDirectory(workspaceId ? String(workspaceId) : undefined);
  const dirMap = new Map(directory.map((u) => [u.email.toLowerCase(), u]));
  const actor = dirMap.get(String(actorEmail || '').trim().toLowerCase());

  if (!actor) {
    return res.status(403).json({
      status: 'error',
      message: 'Sender account is not registered in this QuestO workspace.',
    });
  }

  const isExecutive = EXECUTIVE_HIERARCHY_ROLES.has(actor.role);
  if (!isExecutive && !store.meetingPolicy.allowMemberMeetings) {
    return res.status(403).json({
      status: 'error',
      message: 'Member meeting invites are currently disabled by CTO policy.',
    });
  }

  const recipientKey = String(recipientEmail || '').trim().toLowerCase();
  const recipient = dirMap.get(recipientKey);
  if (!recipient) {
    return res.status(400).json({
      status: 'error',
      message: `Recipient ${recipientEmail || ''} does not exist in this QuestO platform workspace.`,
    });
  }

  if (!isExecutive && EXECUTIVE_HIERARCHY_ROLES.has(recipient.role)) {
    return res.status(403).json({
      status: 'error',
      message: `Members/interns cannot send meeting links to CTO or Executive hierarchy (${recipient.email}).`,
    });
  }

  if (!targetMeeting.attendees.some((e) => e.toLowerCase() === recipient.email.toLowerCase())) {
    targetMeeting.attendees.push(recipient.email);
    await DataService.updateMeeting(targetMeeting);
  }

  let emailResult: { sent: boolean; from?: string; to?: string[]; error?: string } = {
    sent: false,
    to: [recipient.email],
    error: 'Email provider (SMTP) is not configured.',
  };

  if (isMailConfigured()) {
    const rendered = renderQuestOEmailTemplate('meeting_invite', {
      meetingTitle: targetMeeting.title,
      scheduledAt: targetMeeting.scheduledAt,
      duration: targetMeeting.duration,
      meetLink: targetMeeting.meetLink,
      agenda: targetMeeting.agenda,
      organizerName: actor.name,
      organizerEmail: actor.email,
      isExecutiveOrganizer: isExecutive,
    });
    const sent = await sendEmail({
      to: [recipient.email],
      replyTo: isExecutive ? undefined : actor.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      displayName: isExecutive ? undefined : `${actor.name} (${actor.email}) via QuestO`,
    });
    emailResult = {
      sent: sent.sent,
      from: isExecutive ? sent.from : `${actor.email} (via ${sent.from})`,
      to: sent.to,
      error: sent.error,
    };
  }

  return res.json({
    status: emailResult.sent ? 'success' : 'partial',
    meeting: targetMeeting,
    emailInvites: emailResult,
  });
});

/* ─── Direct Member / Intern Invite Pipeline (SMTP / Mail) ──── */
app.post('/api/mail/invite', async (req, res) => {
  const { name, email, role, department, title, customNote, enrollInTeam, actorEmail, workspaceId } = req.body || {};
  const cleanEmail = String(email || '').trim();
  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ status: 'error', message: 'A valid recipient email address is required.' });
  }
  const cleanName = String(name || '').trim() || cleanEmail.split('@')[0];

  if (actorEmail) {
    const dir = await getWorkspaceDirectory(workspaceId ? String(workspaceId) : undefined);
    const actor = dir.find((u) => u.email.toLowerCase() === String(actorEmail).trim().toLowerCase());
    if (!actor || !EXECUTIVE_HIERARCHY_ROLES.has(actor.role)) {
      return res.status(403).json({
        status: 'error',
        message: 'Only hierarchy leadership (CEO, CTO, CMO, CBO, HR) can send workspace invites.',
      });
    }
  }

  const requestedRole = String(role || 'DEVELOPER').toUpperCase();
  const ALLOWED_INVITE_ROLES = new Set(['DEVELOPER', 'MARKETER', 'OTHER', 'TEAM_LEAD', 'ENGINEER', 'INTERN', 'TRIAL_CANDIDATE']);
  const normalizedRole = ALLOWED_INVITE_ROLES.has(requestedRole) ? requestedRole : 'DEVELOPER';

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
      name: cleanName,
      role: normalizedRole,
      title: String(title || '').trim() || normalizedRole.replace('_', ' '),
      department: String(department || 'Engineering').trim(),
      reportsTo: String(actorEmail || ''),
      totalXp: 0,
      level: 1,
      streakDays: 0,
      tasksCompleted: 0,
      deliveryReliability: 100,
      avatarColor: normalizedRole === 'TRIAL_CANDIDATE' ? 'from-amber-500 to-orange-600' : 'from-indigo-500 to-violet-600',
      initials,
      joinedAt: new Date().toISOString().split('T')[0],
      status: 'Active' as const,
    };
    await DataService.upsertTeamMember(enrolledMember);
  }

  const templateKind = normalizedRole === 'TRIAL_CANDIDATE' ? 'trial_invite' : 'member_invite';
  const rendered = renderQuestOEmailTemplate(templateKind, {
    name: cleanName,
    email: cleanEmail,
    role: normalizedRole,
    department: String(department || 'Engineering'),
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
      id: `sig-mail-${Date.now()}`,
      provider: 'mail',
      kind: 'webhook',
      title: `Invite Sent to ${cleanName}`,
      summary: `Dispatched ${normalizedRole} workspace invite from ${mailResult.from} to ${cleanEmail}.`,
      author: mailResult.from,
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
      severity: 'info',
    });
    if (store.integrationSignals.length > 50) store.integrationSignals.length = 50;
  }

  return res.status(201).json({
    status: mailResult.sent ? 'success' : 'partial',
    member: enrolledMember,
    emailSent: mailResult.sent,
    from: mailResult.from,
    messageId: mailResult.messageId,
    emailError: mailResult.error,
  });
});

app.get('/api/meetings/:id/ics', async (req, res) => {
  const meetings = await DataService.getMeetings();
  const target = meetings.find((m) => m.meetingId === req.params.id);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Meeting not found' });
  }
  const ics = buildMeetingIcs(target);
  const safeFilename = String(target.meetingId || 'meeting').replace(/[^A-Za-z0-9_.-]/g, '') || 'meeting';
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.ics"`);
  return res.send(ics);
});

/* ─── Talent Pipeline / Applicants ─────────────────────────── */
app.get('/api/applicants', async (_req, res) => {
  const applicants = await DataService.getApplicants();
  res.json({ status: 'success', applicants });
});

app.post('/api/applicants', async (req, res) => {
  const appItem = req.body;
  if (!appItem?.name) {
    return res.status(400).json({ status: 'error', message: 'name is required' });
  }
  const initialDecision = VALID_APPLICANT_DECISIONS.includes(appItem.decision)
    ? appItem.decision
    : ('Application Received' as const);
  const newApp = {
    appId: appItem.appId ? String(appItem.appId).trim() : `APP-${randomIdSuffix(3)}`,
    name: String(appItem.name).trim(),
    email: String(appItem.email || '').trim(),
    role: String(appItem.role || 'Software Engineering Intern').trim(),
    skills: String(appItem.skills || '').trim(),
    resumeUrl: String(appItem.resumeUrl || '').trim(),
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
  const { id } = req.params;
  const { decision, feedback } = req.body || {};
  if (!VALID_APPLICANT_DECISIONS.includes(decision)) {
    return res.status(400).json({
      status: 'error',
      message: `Invalid decision. Must be one of: ${VALID_APPLICANT_DECISIONS.join(', ')}`,
    });
  }
  const target = await DataService.decideApplicant(id, decision, feedback);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Applicant not found' });
  }
  if ((decision === 'Selected' || decision === 'Offer Extended') && target.email) {
    const team = await DataService.getTeam();
    const existingMember = team.find((m) => m.email.toLowerCase() === target.email.toLowerCase());
    if (existingMember && existingMember.role === 'TRIAL_CANDIDATE') {
      await DataService.upsertTeamMember({
        ...existingMember,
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
  const { id } = req.params;
  const githubHandle = String(req.body?.githubHandle || '')
    .trim()
    .replace(/^@/, '');

  const applicants = await DataService.getApplicants();
  const target = applicants.find((a) => a.appId === id);
  if (!target) {
    return res.status(404).json({ status: 'error', message: 'Applicant not found' });
  }

  const now = new Date();
  const createdAt = now.toISOString().replace('T', ' ').substring(0, 19);
  const deadline = new Date(now.getTime() + 3 * 86_400_000).toISOString().replace('T', ' ').substring(0, 19);
  const suffix = `${target.appId.replace(/[^A-Z0-9]/gi, '').slice(-4)}${randomIdSuffix(1)}`;

  const trialTasks: TaskRecord[] = [
    {
      taskId: `QST-TRL-${suffix}1`,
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
  await DataService.decideApplicant(target.appId, target.decision || 'Under Review', updatedFeedback);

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
app.get('/api/orgs', async (_req, res) => {
  const orgs = await DataService.getOrgs();
  res.json({ status: 'success', orgs });
});

app.post('/api/orgs', async (req, res) => {
  const { name, plan, region } = req.body || {};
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

  const newOrg = {
    id: `org-${Date.now()}`,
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
  pushRuntimeAudit({
    actor: String(req.body?.actorEmail || 'system'),
    category: 'TENANT',
    severity: 'INFO',
    action: 'TENANT_PROVISIONED',
    target: `${newOrg.name} (${newOrg.slug})`,
    region: newOrg.region,
    outcome: '201 CREATED',
    metadata: { orgId: newOrg.id, plan: newOrg.plan, region: newOrg.region },
  });
  res.status(201).json({ status: 'success', org: newOrg });
});

app.patch('/api/orgs/:id', async (req, res) => {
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

app.get('/api/platform/audit', async (_req, res) => {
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
app.use('/api', workspacesRouter);

/* ─── Slack Operational Alerts & Standup Nudges ────────────── */
app.post('/api/slack/nudge', async (req, res) => {
  const { name, email, channelHint } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim();
  if (!cleanName && !cleanEmail) {
    return res.status(400).json({ status: 'error', message: 'name or email is required' });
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
  console.error('[backend] Unhandled route error:', err);
  if (res.headersSent) return;
  res.status(500).json({
    status: 'error',
    message: env.nodeEnv === 'production' ? 'Internal server error' : err instanceof Error ? err.message : 'Internal server error',
  });
});

app.listen(env.port, env.host, async () => {
  const dbHealth = await DataService.checkHealth();
  const aiStatus = AiService.getStatus();
  console.log(`\n🚀 Questo Backend Microservice running at ${env.publicUrl} (bound ${env.host}:${env.port})`);
  console.log(`   ├─ Allowed Origins:        ${allowedOrigins.join(', ')}`);
  console.log(`   ├─ Health Check:           ${env.publicUrl}/health`);
  console.log(`   ├─ Supabase Postgres:      ${dbHealth.connected ? 'Connected ✓' : `Fallback mode (${dbHealth.message})`}`);
  console.log(`   ├─ AI Primary LLM:         ${aiStatus.provider} (${aiStatus.model})`);
  console.log(`   ├─ AI Audio STT:           ${aiStatus.audioProvider} (${aiStatus.audioModel})`);
  console.log(`   └─ GAS Gateway:            ${env.gasWebAppUrl ? 'Configured' : 'Optional / unset'}\n`);
});
