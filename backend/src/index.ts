import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { TaskRecord } from './store/memoryStore.js';
import { callGasGateway } from './services/gasGateway.js';
import { AiService } from './services/aiService.js';
import { DataService } from './services/dataService.js';
import { aiRouter } from './routes/ai.js';

const app = express();

const allowedOrigins = Array.from(
  new Set(
    [
      ...env.frontendUrl.split(',').map((u) => u.trim().replace(/\/$/, '')),
      env.frontendUrl.includes('://questo.sbs') ? 'https://www.questo.sbs' : '',
      'http://localhost:5173',
      'http://localhost:4173',
    ].filter(Boolean)
  )
);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));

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
      supabaseNote: dbHealth.message,
      gasConfigured: Boolean(env.gasWebAppUrl),
      aiConfigured: aiStatus.isLive,
      aiProvider: aiStatus.provider,
      aiFallbackProvider: aiStatus.fallbackProvider,
      audioConfigured: aiStatus.isAudioLive,
      audioProvider: aiStatus.audioProvider,
      audioModel: aiStatus.audioModel,
      n8nConfigured: Boolean(env.n8nWebhookUrl),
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
  if (!internEmail || !tasksCompleted) {
    return res.status(400).json({ status: 'error', message: 'internEmail and tasksCompleted are required' });
  }

  const blockerText = String(blockers || '').trim();
  const textIndicatesBlocker =
    blockerText.length > 0 &&
    !['none', 'no', 'nil'].includes(blockerText.toLowerCase());
  const hasBlocker = Boolean(isHardBlocker) || textIndicatesBlocker;
  const resolvedBlockers = blockerText || (hasBlocker ? 'P0 Blocker flagged via check-in' : 'None');

  const sentimentMap: Record<string, string> = {
    'High Velocity': '9/10 - High velocity momentum and strong sprint delivery',
    'Steady Pace': '7/10 - Steady sprint progress on active deliverables',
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

  const newItem = {
    updateId: 'EOD-' + Math.floor(3100 + Math.random() * 899),
    timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
    internEmail: String(internEmail),
    internName: String(internName || internEmail.split('@')[0]),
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

  res.status(201).json({
    status: 'success',
    result: {
      ...newItem,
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
  res.json({ status: 'success', item });
});

/* ─── Tasks & Quests ───────────────────────────────────────── */
app.get('/api/tasks', async (_req, res) => {
  const tasks = await DataService.getTasks();
  res.json({ status: 'success', tasks });
});

app.post('/api/tasks', async (req, res) => {
  const task = req.body as TaskRecord;
  if (!task?.taskId || !task?.title) {
    return res.status(400).json({ status: 'error', message: 'taskId and title are required' });
  }
  await DataService.upsertTask(task);
  res.status(201).json({ status: 'success', task });
});

app.post('/api/tasks/batch', async (req, res) => {
  const incoming = Array.isArray(req.body?.tasks) ? (req.body.tasks as TaskRecord[]) : [];
  if (incoming.length === 0) {
    return res.status(400).json({ status: 'error', message: 'tasks array is required' });
  }
  await DataService.upsertTasksBatch(incoming);
  const tasks = await DataService.getTasks();
  res.status(201).json({ status: 'success', count: incoming.length, tasks });
});

const VALID_TASK_STATUSES: TaskRecord['status'][] = ['Backlog', 'In Progress', 'Ready', 'In Review', 'Done'];
const VALID_LEAVE_STATUSES = ['Pending', 'Approved', 'Rejected'] as const;
const VALID_APPLICANT_DECISIONS = ['Pending', 'Selected', 'Rejected'] as const;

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
  res.json({ status: 'success', ...result });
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
  const leave = req.body;
  if (!leave?.leaveId || !leave?.employeeEmail) {
    return res.status(400).json({ status: 'error', message: 'leaveId and employeeEmail are required' });
  }
  await DataService.createLeave(leave);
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
  res.json({ status: 'success', leave: item });
});

/* ─── Meetings ─────────────────────────────────────────────── */
app.get('/api/meetings', async (_req, res) => {
  const meetings = await DataService.getMeetings();
  res.json({ status: 'success', meetings });
});

app.post('/api/meetings', async (req, res) => {
  const meeting = req.body;
  if (!meeting?.meetingId || !meeting?.title) {
    return res.status(400).json({ status: 'error', message: 'meetingId and title are required' });
  }
  await DataService.createMeeting(meeting);
  res.status(201).json({ status: 'success', meeting });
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
  const newApp = {
    appId: appItem.appId || 'APP-' + Math.floor(1004 + Math.random() * 8000),
    name: String(appItem.name).trim(),
    email: String(appItem.email || '').trim(),
    role: String(appItem.role || 'Software Engineering Intern').trim(),
    skills: String(appItem.skills || '').trim(),
    resumeUrl: String(appItem.resumeUrl || '').trim(),
    decision: 'Pending' as const,
    feedback: String(appItem.feedback || '').trim(),
    timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
  };
  await DataService.createApplicant(newApp);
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
  res.json({ status: 'success', applicant: target });
});

/* ─── Platform Organizations (Super Admin) ─────────────────── */
app.get('/api/orgs', async (_req, res) => {
  const orgs = await DataService.getOrgs();
  res.json({ status: 'success', orgs });
});

app.post('/api/orgs', async (req, res) => {
  const { name, plan } = req.body || {};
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

  const newOrg = {
    id: `org-${Date.now()}`,
    name: trimmedName,
    slug: uniqueSlug,
    status: 'ACTIVE' as const,
    plan: (plan || 'Enterprise 2.0') as 'Enterprise 2.0' | 'Growth Scale' | 'Starter',
    currency: 'USD' as const,
    memberCount: 1,
    aiTokensUsed: '0',
    createdAt: new Date().toISOString().split('T')[0],
    region: 'us-east-1',
  };
  await DataService.createOrg(newOrg);
  res.status(201).json({ status: 'success', org: newOrg });
});

/* ─── AI Agent & Intelligence Routes ───────────────────────── */
app.use('/api/ai', aiRouter);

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
