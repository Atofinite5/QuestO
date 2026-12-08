import { Router } from 'express';
import { DataService, resolveRequestOrgId } from '../services/dataService.js';
import { AiService } from '../services/aiService.js';
import { store, PermissionKey } from '../store/memoryStore.js';
import { authenticateRequestActor, getAllWorkspaceDirectoryEntries, getWorkspaceName } from '../services/workspaceService.js';
import { isInternalIntegration } from '../services/slackService.js';
import { computeEffectivePermissions, DEFAULT_ROLE_PERMISSIONS, verifyAuthToken } from '../services/userAuthService.js';
import { aiJobsRouter } from './jobs.js';
import { OutboxService } from '../services/outboxService.js';
import { triageStandup } from '../services/standupTriage.js';
import { decideLeave } from '../services/leaveRebalance.js';
import { planHeadline } from '../services/leaveNotify.js';

export const aiRouter = Router();
aiRouter.use('/jobs', aiJobsRouter);

/* ─── 1. AI Capability Status ──────────────────────────────── */
aiRouter.get('/status', (_req, res) => {
  res.json({ status: 'ok', ...AiService.getStatus() });
});

/* ─── 2. Global Sentinel Agent Copilot & Action Executor ─────── */
interface AgentMetric {
  label: string;
  value: string;
  tone: 'neutral' | 'emerald' | 'amber' | 'rose' | 'indigo';
}

interface AgentInsight {
  tag: 'BLOCKER' | 'VELOCITY' | 'CAPACITY' | 'HIRING' | 'MEETING' | 'STREAK';
  text: string;
}

interface AgentProposedAction {
  id: string;
  type: 'acknowledge_blocker' | 'approve_leave' | 'reassign_task' | 'move_task';
  label: string;
  description: string;
  impactNote: string;
  payload: Record<string, string>;
}

aiRouter.post('/agent', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const auth = await authenticateRequestActor(req.headers, orgId);
  if (!auth.ok) {
    return res.status(auth.status).json({ status: 'error', message: auth.message });
  }
  const authedActor = auth.actor;
  const userPrompt = String(req.body?.prompt || 'Executive workspace brief').trim();
  if (req.body?.async === true || req.query.async === 'true') {
    const { job } = await OutboxService.enqueueJob({
      orgId: orgId || authedActor.orgId,
      jobType: 'ai_async',
      routingKey: 'ai.async',
      payload: {
        operation: 'workspace_brief',
        promptText: userPrompt,
        actorEmail: authedActor.email,
        orgId: orgId || authedActor.orgId,
      },
    });
    return res.status(202).json({ status: 'queued', jobId: job.id, jobStatus: job.status, pollUrl: `/api/ai/jobs/${job.id}` });
  }
  const role =
    authedActor.role === 'SUPER_ADMIN'
      ? String(req.body?.role || authedActor.role).toUpperCase()
      : String(authedActor.role).toUpperCase();
  const userName = String(req.body?.userName || '').trim();
  const userEmail =
    authedActor.role === 'SUPER_ADMIN'
      ? String(req.body?.userEmail || authedActor.email).trim().toLowerCase()
      : authedActor.email.toLowerCase();
  const currentRoute = String(req.body?.currentRoute || '/app');
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-4) : [];

  const [eods, tasks, leaves, team, applicants, meetings] = await Promise.all([
    DataService.getEods(orgId),
    DataService.getTasks(orgId),
    DataService.getLeaves(orgId),
    DataService.getTeam(orgId),
    DataService.getApplicants(orgId),
    DataService.getMeetings(orgId),
  ]);

  const activeBlockers = eods.filter((e) => e.hasBlocker && !e.reviewStatus.includes('Acknowledged'));
  const blockedTasks = tasks.filter(
    (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
  );
  const openTasks = tasks.filter((t) => t.status !== 'Done');
  const doneTasks = tasks.filter((t) => t.status === 'Done');
  const stageCounts = {
    Backlog: tasks.filter((t) => t.status === 'Backlog').length,
    Ready: tasks.filter((t) => t.status === 'Ready').length,
    'In Progress': tasks.filter((t) => t.status === 'In Progress').length,
    'In Review': tasks.filter((t) => t.status === 'In Review').length,
    Done: doneTasks.length,
  };
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending');
  const pendingCandidates = applicants.filter((a) =>
    ['Application Received', 'Application Reviewed', 'Under Review', 'Pending'].includes(a.decision)
  );
  const upcomingMeetings = meetings.filter((m) => m.status === 'Scheduled');
  const topLeader = [...team].sort((a, b) => b.totalXp - a.totalXp)[0];
  const completionPct = tasks.length > 0 ? Math.round((doneTasks.length / tasks.length) * 100) : 0;

  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const tokenPayload = bearer ? verifyAuthToken(bearer) : null;
  const iamUser = userEmail ? await DataService.getWorkspaceUserByEmail(userEmail, orgId) : null;
  const effectivePerms = new Set<PermissionKey>(
    authedActor.role === 'SUPER_ADMIN' && tokenPayload?.role === 'SUPER_ADMIN'
      ? computeEffectivePermissions('SUPER_ADMIN')
      : iamUser
      ? computeEffectivePermissions(iamUser.role, iamUser.permissionGrants, iamUser.permissionRevokes, Boolean(iamUser.isCreator))
      : DEFAULT_ROLE_PERMISSIONS[role] || []
  );

  const isRestrictedRole = ['DEVELOPER', 'MARKETER', 'OTHER', 'INTERN', 'ENGINEER', 'TRIAL_CANDIDATE'].includes(role.toUpperCase()) && effectivePerms.size === 0;
  const canResolveBlockers = effectivePerms.has('resolve_blockers') || ['SUPER_ADMIN', 'CTO', 'CEO', 'HR'].includes(role);
  const canApproveLeaves = effectivePerms.has('approve_leaves') || ['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD'].includes(role);
  const canManageTasks = effectivePerms.has('assign_tasks') || ['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD'].includes(role);
  const validRoutes = isRestrictedRole
    ? ['/app', '/app/standups', '/app/tasks', '/app/roadmaps', '/app/team', '/app/leaves', '/app/meetings']
    : ['/app', '/app/standups', '/app/tasks', '/app/roadmaps', '/app/team', '/app/leaves', '/app/meetings', '/app/talent', '/app/analytics', '/app/company', '/app/users', '/app/settings'];

  const myOpenTasks = userEmail
    ? openTasks.filter(
        (t) =>
          (t.assigneeEmail || '').toLowerCase() === userEmail ||
          (userName && (t.assignee || '').toLowerCase().includes(userName.toLowerCase()))
      )
    : [];

  // Ground-truth metrics computed strictly server-side from live DB
  const metrics: AgentMetric[] = isRestrictedRole
    ? [
        { label: 'My Open Quests', value: String(myOpenTasks.length), tone: myOpenTasks.length > 4 ? 'amber' : 'indigo' },
        { label: 'Sprint Done', value: `${doneTasks.length}/${tasks.length}`, tone: 'emerald' },
        { label: 'Blockers', value: String(activeBlockers.length + blockedTasks.length), tone: activeBlockers.length + blockedTasks.length > 0 ? 'rose' : 'emerald' },
        { label: 'Scheduled Syncs', value: String(upcomingMeetings.length), tone: 'neutral' },
      ]
    : [
        { label: 'Active Blockers', value: String(activeBlockers.length + blockedTasks.length), tone: activeBlockers.length + blockedTasks.length > 0 ? 'rose' : 'emerald' },
        { label: 'Sprint Completion', value: `${completionPct}%`, tone: completionPct >= 50 ? 'emerald' : 'indigo' },
        { label: 'Pending Leaves', value: String(pendingLeaves.length), tone: pendingLeaves.length > 0 ? 'amber' : 'neutral' },
        { label: 'Talent Queue', value: String(pendingCandidates.length), tone: pendingCandidates.length > 0 ? 'indigo' : 'neutral' },
      ];

  const severity: 'critical' | 'attention' | 'healthy' =
    activeBlockers.length > 0 || blockedTasks.some((t) => t.priority === 'P0 - Blocker')
      ? 'critical'
      : pendingLeaves.length > 0 || openTasks.length > 0
      ? 'attention'
      : 'healthy';

  // Build authoritative executable actions filtered strictly by caller RBAC & query relevance
  const proposedActions: AgentProposedAction[] = [];

  if (canResolveBlockers && activeBlockers.length > 0) {
    const b = activeBlockers[0];
    proposedActions.push({
      id: `act-unblock-${b.updateId}`,
      type: 'acknowledge_blocker',
      label: `Unblock ${b.internName} (${b.updateId})`,
      description: `Post CTO resolution directive & mark standup escalation acknowledged.`,
      impactNote: `Clears active P0 blocker "${b.blockers.slice(0, 65)}"`,
      payload: {
        updateId: b.updateId,
        internName: b.internName,
        feedback: `Unblocked by CTO via Sentinel Command Center: provisioned temporary API quota & approved local fallback harness so ${b.internName} can ship unblocked.`,
      },
    });
  }

  if (canApproveLeaves && pendingLeaves.length > 0) {
    const lv = pendingLeaves[0];
    proposedActions.push({
      id: `act-leave-${lv.leaveId}`,
      type: 'approve_leave',
      label: `Approve Leave for ${lv.employeeName} (${lv.leaveId})`,
      description: `Freeze the standup streak, block their calendar, propose who covers their open quests and notify the team (${lv.daysCount} day${lv.daysCount === 1 ? '' : 's'}).`,
      impactNote: `${lv.leaveType} · ${lv.startDate} to ${lv.endDate}`,
      payload: {
        leaveId: lv.leaveId,
        employeeName: lv.employeeName,
      },
    });
  }

  let addedReassignAction = false;
  if (canManageTasks && blockedTasks.length > 0) {
    const targetTask = blockedTasks[0];
    const backupMember = [...team]
      .filter((m) => m.email.toLowerCase() !== (targetTask.assigneeEmail || '').toLowerCase() && (m.role === 'DEVELOPER' || m.role === 'ENGINEER' || m.role === 'TEAM_LEAD'))
      .sort((a, b) => b.deliveryReliability - a.deliveryReliability)[0];
    if (backupMember) {
      addedReassignAction = true;
      proposedActions.push({
        id: `act-reassign-${targetTask.taskId}`,
        type: 'reassign_task',
        label: `Reassign ${targetTask.taskId} to ${backupMember.name.split(' ')[0]}`,
        description: `Transfer stalled "${targetTask.title.slice(0, 48)}" (${targetTask.priority}) for faster unblock.`,
        impactNote: `Owner ${targetTask.assignee} → ${backupMember.name} (${backupMember.deliveryReliability}% reliability)`,
        payload: {
          taskId: targetTask.taskId,
          assignee: backupMember.name,
          assigneeEmail: backupMember.email,
        },
      });
    }
  }
  if (!addedReassignAction && tasks.some((t) => t.status === 'In Review') && canManageTasks) {
    const reviewTask = tasks.find((t) => t.status === 'In Review')!;
    proposedActions.push({
      id: `act-done-${reviewTask.taskId}`,
      type: 'move_task',
      label: `Approve & Complete ${reviewTask.taskId}`,
      description: `Move "${reviewTask.title.slice(0, 48)}" from In Review to Done & award +${reviewTask.xpBounty} XP.`,
      impactNote: `Rewards ${reviewTask.assignee} (+${reviewTask.xpBounty} XP)`,
      payload: {
        taskId: reviewTask.taskId,
        status: 'Done',
      },
    });
  }

  const workspaceSnapshot = {
    caller: { role, name: userName || role, currentRoute },
    stageCounts,
    completionPct,
    activeBlockers: activeBlockers.map((b) => ({ id: b.updateId, name: b.internName, blockers: b.blockers })),
    blockedTasks: blockedTasks.map((t) => ({ id: t.taskId, title: t.title, priority: t.priority, assignee: t.assignee, status: t.status, details: t.blockerDetails })),
    inReviewTasks: tasks.filter((t) => t.status === 'In Review').map((t) => ({ id: t.taskId, title: t.title, assignee: t.assignee })),
    myOpenTasks: myOpenTasks.slice(0, 6).map((t) => ({ id: t.taskId, title: t.title, priority: t.priority, status: t.status, deadline: t.deadline })),
    pendingLeaves: pendingLeaves.map((l) => ({ id: l.leaveId, name: l.employeeName, type: l.leaveType, days: l.daysCount, dates: `${l.startDate} to ${l.endDate}` })),
    pendingCandidates: pendingCandidates.map((c) => ({ id: c.appId, name: c.name, role: c.role })),
    upcomingMeetings: upcomingMeetings.slice(0, 4).map((m) => ({ id: m.meetingId, title: m.title, scheduledAt: m.scheduledAt })),
    teamLeaderboard: [...team]
      .sort((a, b) => b.totalXp - a.totalXp)
      .slice(0, 5)
      .map((m) => ({ name: m.name, role: m.role, xp: m.totalXp, reliability: m.deliveryReliability, streak: m.streakDays })),
    acpConnectors: store.integrations.filter((c) => !isInternalIntegration(c.id)).map((c) => ({ id: c.id, enabled: c.enabled, tool: c.acpTool, events: c.eventsIngested })),
    externalSignals: store.integrationSignals.filter((s) => !isInternalIntegration(s.provider)).slice(0, 8).map((s) => ({ provider: s.provider, title: s.title, summary: s.summary, severity: s.severity, at: s.timestamp })),
    githubPullRequests: store.pullRequests.slice(0, 6).map((p) => ({ pr: p.prNumber, title: p.title, state: p.state, taskId: p.linkedTaskId, author: p.authorLogin })),
  };

  const live = await AiService.generateJson<{
    title: string;
    summary: string;
    insights?: AgentInsight[];
    highlights?: string[];
    followUps?: string[];
    recommendedRoute: string;
    recommendedLabel: string;
  }>(
    `Role: ${role}\nPrevious Turns: ${JSON.stringify(history)}\nQuery: ${userPrompt}\nLive Workspace Telemetry:\n${JSON.stringify(workspaceSnapshot)}`,
    [
      'You are Questo Sentinel Agent — an executive operational command copilot for a modern engineering organization.',
      'Be crisp, quantitative, and cite exact entity IDs (QST-..., LVE-..., EOD-..., APP-...) and names from the Live Workspace Telemetry.',
      'Never invent tasks, users, or numbers not present in the snapshot.',
      'Return valid JSON with exact keys:',
      '- title: sharp 4-7 word executive heading',
      '- summary: concise 2-3 sentence operational diagnosis referencing exact numbers and bottlenecks',
      '- insights: array of 3-4 objects { tag: "BLOCKER" | "VELOCITY" | "CAPACITY" | "HIRING" | "MEETING" | "STREAK", text: string }',
      '- followUps: array of 3 natural 4-7 word follow-up prompts tailored to this response',
      `- recommendedRoute: exact path from [${validRoutes.map((r) => `"${r}"`).join(', ')}]`,
      '- recommendedLabel: 2-4 word navigation CTA label',
    ].join('\n'),
    (d) => Boolean(d?.title && d?.summary && (Array.isArray(d?.insights) || Array.isArray(d?.highlights)))
  );

  if (live) {
    const safeRoute = validRoutes.includes(live.data.recommendedRoute) ? live.data.recommendedRoute : '/app/standups';
    const insights: AgentInsight[] = Array.isArray(live.data.insights)
      ? live.data.insights.filter((i) => i?.text)
      : (live.data.highlights || []).map((text) => ({ tag: 'VELOCITY' as const, text }));
    const highlights = insights.map((i) => i.text);
    const followUps =
      Array.isArray(live.data.followUps) && live.data.followUps.length > 0
        ? live.data.followUps.slice(0, 3)
        : ['Who should pick up blocked quests?', 'Summarize pending PTO coverage impact', 'Review top sprint deliverables'];

    return res.json({
      status: 'success',
      provider: live.provider,
      severity,
      title: live.data.title,
      summary: live.data.summary,
      metrics,
      insights,
      highlights,
      proposedActions,
      followUps,
      recommendedRoute: safeRoute,
      recommendedLabel: live.data.recommendedLabel || 'Open Workspace',
    });
  }

  const p = userPrompt.toLowerCase();
  if (p.includes('block') || p.includes('risk') || p.includes('stuck') || p.includes('triage')) {
    const insights: AgentInsight[] = [
      ...activeBlockers.map((b) => ({ tag: 'BLOCKER' as const, text: `Standup ${b.updateId} (${b.internName}): ${b.blockers}` })),
      ...blockedTasks.map((t) => ({ tag: 'BLOCKER' as const, text: `Quest ${t.taskId} (${t.assignee}, ${t.priority}): ${t.blockerDetails || t.title}` })),
    ];
    if (insights.length === 0) {
      insights.push({ tag: 'VELOCITY', text: `Zero active standup or P0 blockers across ${openTasks.length} open quests.` });
    }
    return res.json({
      status: 'success',
      provider: 'local-fallback',
      severity,
      title: 'P0 Blocker & Risk Diagnosis',
      summary:
        activeBlockers.length > 0 || blockedTasks.length > 0
          ? `Detected ${activeBlockers.length} unacknowledged standup blocker(s) and ${blockedTasks.length} P0/blocked quest(s). Primary bottleneck: ${
              activeBlockers[0]?.internName || blockedTasks[0]?.assignee || 'Engineering'
            } — "${activeBlockers[0]?.blockers || blockedTasks[0]?.blockerDetails}".`
          : 'All systems clear — zero unacknowledged blockers across standups and tasks.',
      metrics,
      insights,
      highlights: insights.map((i) => i.text),
      proposedActions,
      followUps: ['Which tasks are in review right now?', 'Check pending leaves & PTO', 'Who leads XP & reliability?'],
      recommendedRoute: '/app/standups',
      recommendedLabel: 'Open Blocker Desk',
    });
  }

  if (p.includes('slack') || p.includes('github') || p.includes('mail') || p.includes('calendar') || p.includes('acp') || p.includes('integration') || p.includes('webhook')) {
    const activeConnectors = store.integrations.filter((c) => !isInternalIntegration(c.id) && (c.enabled || c.id === 'github' || c.id === 'calendar'));
    const recentSignals = store.integrationSignals.filter((s) => !isInternalIntegration(s.provider)).slice(0, 4);
    const insights: AgentInsight[] = [
      ...recentSignals.map((s) => ({
        tag: (s.severity === 'critical' ? 'BLOCKER' : 'VELOCITY') as AgentInsight['tag'],
        text: `[${s.provider.toUpperCase()} · ${s.kind}] ${s.title} — ${s.summary}`,
      })),
      ...store.pullRequests.slice(0, 2).map((pr) => ({
        tag: 'VELOCITY' as const,
        text: `GitHub PR #${pr.prNumber} (@${pr.authorLogin}, ${pr.state})${pr.linkedTaskId ? ` → ${pr.linkedTaskId}` : ''}`,
      })),
    ].slice(0, 4);

    return res.json({
      status: 'success',
      provider: 'local-fallback',
      severity,
      title: 'ACP Cross-Platform Signal Brief',
      summary: `Pulled live telemetry across ${activeConnectors.length} active ACP connectors and ${store.pullRequests.length} GitHub PR(s). Latest activity: ${recentSignals[0]?.title || 'Ready to ingest webhooks from GitHub, Slack, Mail & Calendar'}.`,
      metrics,
      insights: insights.length > 0 ? insights : [{ tag: 'VELOCITY', text: 'Configure Slack, GitHub, Mail, and Calendar in Settings to stream live signals.' }],
      highlights: insights.map((i) => i.text),
      proposedActions,
      followUps: ['Which PRs need review right now?', 'Check active Slack & standup blockers', 'Summarize team delivery velocity'],
      recommendedRoute: '/app/analytics',
      recommendedLabel: 'Open Telemetry',
    });
  }

  if (p.includes('xp') || p.includes('velocity') || p.includes('stage') || p.includes('leader')) {
    const insights: AgentInsight[] = [
      { tag: 'VELOCITY', text: `Stage distribution: ${stageCounts.Backlog} Backlog, ${stageCounts.Ready} Ready, ${stageCounts['In Progress']} In Progress, ${stageCounts['In Review']} In Review, ${stageCounts.Done} Done.` },
      ...team.slice(0, 3).map((m) => ({ tag: 'STREAK' as const, text: `${m.name} (${m.role}): ${m.totalXp.toLocaleString()} XP · ${m.deliveryReliability}% reliability · ${m.streakDays}d streak` })),
    ];
    return res.json({
      status: 'success',
      provider: 'local-fallback',
      severity,
      title: 'Team Velocity & Stage Bottlenecks',
      summary: `${topLeader?.name || 'Top contributor'} leads with ${(topLeader?.totalXp ?? 0).toLocaleString()} XP (Level ${topLeader?.level ?? 1}). Sprint completion is ${doneTasks.length}/${tasks.length} quests (${completionPct}%), with ${stageCounts['In Review']} awaiting PR review.`,
      metrics,
      insights,
      highlights: insights.map((i) => i.text),
      proposedActions,
      followUps: ['Who is blocked right now?', 'Approve & rebalance pending leaves', 'Check hiring pipeline status'],
      recommendedRoute: '/app/tasks',
      recommendedLabel: 'Inspect Sprint Board',
    });
  }

  if (p.includes('leave') || p.includes('pto') || p.includes('capacity')) {
    const insights: AgentInsight[] = leaves.slice(0, 4).map((l) => ({
      tag: 'CAPACITY' as const,
      text: `${l.leaveId} · ${l.employeeName} — ${l.leaveType} (${l.daysCount}d: ${l.startDate} to ${l.endDate}) [${l.status}]`,
    }));
    return res.json({
      status: 'success',
      provider: 'local-fallback',
      severity,
      title: 'Capacity & Leave Impact Summary',
      summary: `${pendingLeaves.length} pending leave request(s) awaiting review. ${
        pendingLeaves[0]
          ? `${pendingLeaves[0].employeeName} requested ${pendingLeaves[0].daysCount} days (${pendingLeaves[0].startDate} to ${pendingLeaves[0].endDate}).`
          : 'No pending leave requests in queue.'
      }`,
      metrics,
      insights,
      highlights: insights.map((i) => i.text),
      proposedActions,
      followUps: ['Who can cover open quests?', 'Summarize blockers and sprint velocity', 'Show upcoming scheduled meetings'],
      recommendedRoute: '/app/leaves',
      recommendedLabel: 'Review Leaves & PTO',
    });
  }

  const defaultInsights: AgentInsight[] = [
    { tag: 'BLOCKER', text: `${activeBlockers.length} standup escalation(s) and ${blockedTasks.length} P0/blocked quest(s) need attention.` },
    { tag: 'VELOCITY', text: `${doneTasks.length} of ${tasks.length} quests completed (${completionPct}%), with ${stageCounts['In Review']} in PR review.` },
    { tag: 'CAPACITY', text: `${pendingLeaves.length} pending leave request(s) · ${upcomingMeetings.length} upcoming scheduled meeting(s).` },
    ...(!isRestrictedRole
      ? [{ tag: 'HIRING' as const, text: `${pendingCandidates.length} candidate(s) in active Talent Pipeline review.` }]
      : []),
  ];

  return res.json({
    status: 'success',
    provider: 'local-fallback',
    severity,
    title: 'Questo Sentinel Executive Brief',
    summary: `Live workspace pulse across ${eods.length} standup(s), ${tasks.length} quest(s) (${completionPct}% done), ${pendingLeaves.length} pending leave(s), and ${pendingCandidates.length} active candidate(s).`,
    metrics,
    insights: defaultInsights,
    highlights: defaultInsights.map((i) => i.text),
    proposedActions,
    followUps: ['Who is blocked right now?', 'Approve & rebalance pending leaves', 'Check hiring pipeline status'],
    recommendedRoute: '/app/tasks',
    recommendedLabel: 'Open Tasks & Quests',
  });
});

aiRouter.post('/agent/execute', async (req, res) => {
  const orgId = resolveRequestOrgId(req);
  const auth = await authenticateRequestActor(req.headers, orgId);
  if (!auth.ok) {
    return res.status(auth.status).json({ status: 'error', message: auth.message });
  }
  const authedActor = auth.actor;
  const { actionType, role, payload } = req.body || {};
  const isSuperAdmin = authedActor.role.toUpperCase() === 'SUPER_ADMIN';
  const actorEmail = (isSuperAdmin && req.body?.actorEmail ? String(req.body.actorEmail) : authedActor.email)
    .trim()
    .toLowerCase();
  const iamActor = await DataService.getWorkspaceUserByEmail(actorEmail, orgId);
  const actorRole = String(
    isSuperAdmin ? (req.body?.role || 'SUPER_ADMIN') : (iamActor?.role || authedActor.role || '')
  ).toUpperCase();
  const perms = new Set<PermissionKey>(
    isSuperAdmin && !req.body?.role
      ? computeEffectivePermissions('SUPER_ADMIN')
      : iamActor
      ? computeEffectivePermissions(iamActor.role, iamActor.permissionGrants, iamActor.permissionRevokes, Boolean(iamActor.isCreator))
      : DEFAULT_ROLE_PERMISSIONS[actorRole] || []
  );

  if (actionType === 'acknowledge_blocker') {
    if (!perms.has('resolve_blockers') && !['SUPER_ADMIN', 'CTO', 'CEO', 'HR'].includes(actorRole)) {
      return res.status(403).json({ status: 'error', message: 'CTO or Super Admin clearance required to post blocker directives.' });
    }
    const updateId = String(payload?.updateId || '');
    const feedback = String(payload?.feedback || 'Acknowledged and unblocked via Sentinel Copilot.');
    const updated = await DataService.acknowledgeEod(updateId, feedback, orgId);
    if (!updated) return res.status(404).json({ status: 'error', message: `Standup ${updateId} not found.` });
    return res.json({
      status: 'success',
      actionType,
      message: `Unblocked ${updated.internName} (${updateId}) and logged CTO directive.`,
      executedAt: new Date().toISOString(),
    });
  }

  if (actionType === 'approve_leave') {
    if (!perms.has('approve_leaves') && !['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD'].includes(actorRole)) {
      return res.status(403).json({ status: 'error', message: 'Leadership clearance required to approve leave requests.' });
    }
    const leaveId = String(payload?.leaveId || '');
    const target = (await DataService.getLeaves(orgId)).find((l) => l.leaveId === leaveId);
    if (!target) return res.status(404).json({ status: 'error', message: `Leave ${leaveId} not found.` });
    if (target.employeeEmail.toLowerCase() === actorEmail && !authedActor.isCreator && !isSuperAdmin) {
      return res.status(403).json({ status: 'error', message: 'You cannot approve your own leave. Ask another approver.' });
    }
    const canAssign = perms.has('assign_tasks') || ['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD'].includes(actorRole);
    const decided = await decideLeave({
      orgId: String(target.orgId || orgId || ''),
      leaveId,
      status: 'Approved',
      actor: { email: actorEmail, canAssign },
    });
    if (!decided) return res.status(404).json({ status: 'error', message: `Leave ${leaveId} not found.` });
    const plan = decided.plan;
    return res.json({
      status: 'success',
      actionType,
      message: `Approved ${decided.leave.employeeName}'s leave (${leaveId}). Streak frozen, calendar blocked. ${plan ? planHeadline(plan) : ''}${plan?.status === 'proposed' ? ' Review the handover on the Leaves page.' : ''}`.trim(),
      executedAt: new Date().toISOString(),
    });
  }

  if (actionType === 'reassign_task') {
    if (!perms.has('assign_tasks') && !['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD'].includes(actorRole)) {
      return res.status(403).json({ status: 'error', message: 'Leadership or Team Lead clearance required to reassign quests.' });
    }
    const taskId = String(payload?.taskId || '');
    const assignee = String(payload?.assignee || '');
    const assigneeEmail = String(payload?.assigneeEmail || '');
    const tasks = await DataService.getTasks(orgId);
    const task = tasks.find((t) => t.taskId === taskId);
    if (!task) return res.status(404).json({ status: 'error', message: `Quest ${taskId} not found.` });
    await DataService.upsertTask({ ...task, assignee, assigneeEmail });
    return res.json({
      status: 'success',
      actionType,
      message: `Reassigned ${taskId} to ${assignee}.`,
      executedAt: new Date().toISOString(),
    });
  }

  if (actionType === 'move_task') {
    const VALID_TASK_STATUSES = ['Backlog', 'Ready', 'In Progress', 'In Review', 'Done'] as const;
    const taskId = String(payload?.taskId || '');
    const status = String(payload?.status || 'Done') as (typeof VALID_TASK_STATUSES)[number];
    if (!VALID_TASK_STATUSES.includes(status)) {
      return res.status(400).json({
        status: 'error',
        message: `Invalid task status. Must be one of: ${VALID_TASK_STATUSES.join(', ')}`,
      });
    }
    if (status === 'Done' && !perms.has('assign_tasks') && !['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD'].includes(actorRole)) {
      return res.status(403).json({
        status: 'error',
        message: 'Leadership or Team Lead clearance required to approve quests as Done.',
      });
    }
    const result = await DataService.updateTaskStatus(taskId, status, orgId);
    if (!result.task) return res.status(404).json({ status: 'error', message: `Quest ${taskId} not found.` });
    return res.json({
      status: 'success',
      actionType,
      message: `Moved ${taskId} to ${status}${result.xpAwarded ? ` (+${result.xpAwarded} XP awarded)` : ''}.`,
      executedAt: new Date().toISOString(),
    });
  }

  return res.status(400).json({ status: 'error', message: 'Unsupported Sentinel actionType.' });
});

/* ─── 3. Standup Triage & Drafted CTO Directive ────────────── */
aiRouter.post('/standup/triage', async (req, res) => {
  const auth = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!auth.ok) return res.status(auth.status).json({ status: 'error', message: auth.message });
  const { internName, blockers, doneYesterday, plannedToday } = req.body || {};
  const result = await triageStandup({ internName, blockers, doneYesterday, plannedToday });
  res.json({ status: 'success', ...result });
});

/* ─── 3b. Autonomous Standup Copilot Synthesis ─────────────── */
aiRouter.post('/standup/synthesize', async (req, res) => {
  const auth = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!auth.ok) return res.status(auth.status).json({ status: 'error', message: auth.message });
  const orgId = auth.actor.orgId || resolveRequestOrgId(req);
  const { noteText, githubSummary, authorName, authorEmail } = req.body || {};
  const rawNote = String(noteText || '').trim();
  const cleanEmail = String(authorEmail || '').trim().toLowerCase();
  const cleanName = String(authorName || '').trim().toLowerCase();

  const orgTasks = await DataService.getTasks(orgId);
  const myTasks = orgTasks.filter(
    (t) =>
      (cleanEmail && String(t.assigneeEmail || '').toLowerCase() === cleanEmail) ||
      (cleanName && String(t.assignee || '').toLowerCase().includes(cleanName))
  );
  // Only the author's own quests: borrowing teammates' tasks would put their work in this person's standup.
  const relevantTasks = myTasks;

  const completedTasks = relevantTasks.filter((t) => t.status === 'Done').slice(0, 5);
  const activeTasks = relevantTasks
    .filter((t) => t.status === 'In Progress' || t.status === 'In Review' || t.status === 'Ready')
    .slice(0, 5);
  const blockedTasks = relevantTasks.filter(
    (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
  );

  const lowOrg = String(orgId || '').toLowerCase();
  const ghPrs = store.pullRequests
    .filter(
      (p) =>
        // Never read another tenant's PRs, and never match every PR when the author is unknown.
        (!lowOrg || String(p.orgId || '').toLowerCase() === lowOrg) &&
        Boolean(cleanName) &&
        String(p.authorLogin || '')
          .toLowerCase()
          .includes(cleanName.split(' ')[0])
    )
    .slice(0, 6);

  const ghText = [
    String(githubSummary || '').trim(),
    ...ghPrs.map((p) => `- PR #${p.prNumber} [${p.state}] ${p.title} (${p.repo})`),
  ]
    .filter(Boolean)
    .join('\n');

  const taskContext = [
    completedTasks.length
      ? `Completed Quests:\n${completedTasks.map((t) => `- ${t.taskId}: ${t.title}`).join('\n')}`
      : '',
    activeTasks.length
      ? `In-Progress / Planned Quests:\n${activeTasks.map((t) => `- ${t.taskId} [${t.status}]: ${t.title}`).join('\n')}`
      : '',
    blockedTasks.length
      ? `Flagged Blockers:\n${blockedTasks.map((t) => `- ${t.taskId}: ${t.title} (${t.blockerDetails || 'P0 Blocker'})`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const sources: string[] = [];
  if (ghText) sources.push('GitHub PRs');
  if (relevantTasks.length > 0) sources.push('Sprint Quests');
  if (rawNote) sources.push('Engineer Prompt / Voice');

  if (!rawNote && !ghText && relevantTasks.length === 0) {
    return res.status(400).json({
      status: 'error',
      message: 'No GitHub activity, assigned quests, or prompt note found yet. Enter a short note or voice memo for the agent.',
    });
  }

  const live = await AiService.generateJson<{
    tasksCompleted?: string;
    tomorrowPlan?: string;
    blockers?: string;
    isHardBlocker?: boolean;
    sentiment?: 'High Velocity' | 'On Track' | 'Blocked' | 'Overloaded';
  }>(
    [
      rawNote ? `Engineer Raw Update / Voice Note:\n"""\n${rawNote}\n"""` : '',
      ghText ? `GitHub Activity:\n${ghText}` : '',
      taskContext ? `Quest Board Telemetry:\n${taskContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    'You are an autonomous Engineering Standup Copilot. Synthesize an accurate, crisp, executive-ready daily EOD standup grounded strictly in the provided Engineer Note, GitHub Activity, and Quest Board Telemetry (never invent work or PRs). Return JSON with keys: tasksCompleted (bullet-formatted concise lines with "• "), tomorrowPlan (bullet-formatted concrete next priorities with "• "), blockers (concise blocker string or empty string if none), isHardBlocker (boolean), sentiment (exactly one of "High Velocity", "On Track", "Blocked", "Overloaded").',
    (d) => Boolean(d && (d.tasksCompleted || d.tomorrowPlan))
  );

  const formatBullets = (val: unknown) =>
    String(val || '')
      .replace(/,\s*•\s*/g, '\n• ')
      .replace(/\s+•\s+/g, '\n• ')
      .trim();

  if (live) {
    return res.json({
      status: 'success',
      provider: live.provider,
      tasksCompleted: formatBullets(live.data.tasksCompleted),
      tomorrowPlan: formatBullets(live.data.tomorrowPlan),
      blockers: formatBullets(live.data.blockers),
      isHardBlocker: Boolean(live.data.isHardBlocker),
      sentiment: live.data.sentiment || (live.data.isHardBlocker ? 'Blocked' : 'High Velocity'),
      sources,
    });
  }

  const fallbackDone = [
    rawNote ? `• ${rawNote}` : '',
    ghText,
    ...completedTasks.map((t) => `• ${t.title} (${t.taskId})`),
  ]
    .filter(Boolean)
    .join('\n');
  const fallbackTomorrow = activeTasks.map((t) => `• ${t.title} (${t.taskId})`).join('\n') || '• Continue sprint execution & PR verification';
  const fallbackBlockers = blockedTasks.map((t) => `• ${t.title}: ${t.blockerDetails || 'Needs CTO review'}`).join('\n');
  const hasBlocker = blockedTasks.length > 0 || /\b(block|blocked|stuck|waiting)\b/i.test(rawNote);

  return res.json({
    status: 'success',
    provider: 'telemetry-sync',
    tasksCompleted: fallbackDone || '• Synced active sprint deliverables',
    tomorrowPlan: fallbackTomorrow,
    blockers: fallbackBlockers,
    isHardBlocker: hasBlocker,
    sentiment: hasBlocker ? 'Blocked' : 'High Velocity',
    sources,
  });
});

function validateStrategicGoal(rawText: string): string | null {
  const cleaned = rawText.trim();
  if (cleaned.length < 12) {
    return 'Please enter a clearer strategic goal (at least 12 characters and 3 meaningful words).';
  }
  const words = cleaned.match(/[a-zA-Z]{2,}/g) || [];
  if (words.length < 3) {
    return 'Please describe your goal in at least 3 meaningful words so we can understand or ask follow-up questions.';
  }
  const hasKeyboardMash = words.some((w) => {
    if (/[bcdfghjklmnpqrstvwxyz]{6,}/i.test(w)) return true;
    if (w.length >= 10) {
      const vowels = (w.match(/[aeiouy]/gi) || []).length;
      if (vowels / w.length < 0.2) return true;
    }
    return false;
  });
  if (hasKeyboardMash) {
    return 'Your goal appears to contain gibberish or random characters. Please enter a real engineering or business objective.';
  }
  return null;
}

function buildFallbackFollowUpQuestions(visionText: string): string[] {
  const lower = visionText.toLowerCase();
  if (/\b(aws|cloud|infra|replica|deploy|vpc|ec2|s3|rds|kubernetes|docker)\b/.test(lower)) {
    return [
      'Which specific services or data stores are in scope (e.g. RDS Postgres, S3 buckets, EC2/ECS)?',
      'What are the target regions, failover/RPO requirements, and IaC tooling (Terraform, CDK, CloudFormation)?',
      'What security, IAM least-privilege, or budget guardrails must be enforced?',
    ];
  }
  if (/\b(auth|login|oauth|sso|rbac|security|permission|user)\b/.test(lower)) {
    return [
      'Which authentication providers or protocols are required (e.g. OAuth2, OIDC, SAML, scrypt password)?',
      'What roles, tenant isolation boundaries, and session/token expiry rules apply?',
      'Are audit logs, MFA, or first-login password rotation required?',
    ];
  }
  return [
    'What specific system, API, or user-facing workflow should this deliver?',
    'What technical stack, integrations, or constraints must the engineer follow?',
    'How will completion be verified (benchmarks, tests, or acceptance criteria)?',
  ];
}

/* ─── 4. Capacity-Aware Roadmap Vision Deconstructor ───────── */
aiRouter.post('/roadmap/deconstruct', async (req, res) => {
  // Each call spends AI credits and reads the workspace's leave calendar, so it needs a sign-in and the right to create roadmaps.
  const gate = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!gate.ok) return res.status(gate.status).json({ status: 'error', message: gate.message });
  if (!gate.actor.isSuperAdmin && !gate.actor.permissions.includes('create_roadmaps')) {
    return res.status(403).json({ status: 'error', message: 'Creating roadmaps needs the create_roadmaps permission.' });
  }
  const orgId = gate.actor.isSuperAdmin ? resolveRequestOrgId(req) : gate.actor.orgId;
  const visionText = String(req.body?.visionText || '').trim();
  const validationError = validateStrategicGoal(visionText);
  if (validationError) {
    return res.status(400).json({ status: 'error', message: validationError });
  }
  const internName = String(req.body?.internName || 'Team Member');
  const weeksCount = Math.min(6, Math.max(2, Number(req.body?.weeksCount || 4)));
  const rawClarifications = Array.isArray(req.body?.clarifications) ? req.body.clarifications : [];
  const clarifications: Array<{ question: string; answer: string }> = rawClarifications
    .filter((c: any) => c && String(c.answer || '').trim().length > 0)
    .map((c: any) => ({
      question: String(c.question || '').trim(),
      answer: String(c.answer || '').trim(),
    }));

  const wordCount = (visionText.match(/[a-zA-Z0-9_-]{2,}/g) || []).length;
  const needsClarificationCheck = clarifications.length === 0 && wordCount < 14;

  const leavesList = await DataService.getLeaves(orgId);
  const leaveNote = leavesList
    .filter((l) => l.status !== 'Rejected')
    .map((l) => `${l.employeeName}: ${l.daysCount}d (${l.startDate})`)
    .join('; ');

  const clarificationBlock =
    clarifications.length > 0
      ? `\nFollow-up Clarifications:\n${clarifications.map((c, i) => `${i + 1}. Q: ${c.question}\n   A: ${c.answer}`).join('\n')}`
      : '';

  const live = await AiService.generateJson<{
    invalid?: boolean;
    needsClarification?: boolean;
    reason?: string;
    followUpQuestions?: string[];
    milestones?: Array<{
      week: number;
      title: string;
      deliverables: string[];
      deliverableDetails?: Array<{ title: string; detail: string }>;
      xpBounty: number;
      tasks: Array<{ id: string; title: string; description: string; xp: number }>;
    }>;
  }>(
    `Goal: ${visionText}${clarificationBlock}\nAssignee: ${internName}\nHorizon: ${weeksCount} weeks\nUpcoming Leaves: ${leaveNote || 'None'}`,
    `Evaluate the Goal${clarifications.length > 0 ? ' and Follow-up Clarifications' : ''}:
1) If the Goal is gibberish or not an actionable objective, return { "invalid": true, "reason": "Please enter a clear, actionable strategic goal." }.
2) ${needsClarificationCheck ? 'If the Goal is brief or underspecified (missing target services, stack, constraints, or acceptance criteria) and no Follow-up Clarifications were provided yet, return { "needsClarification": true, "reason": "A few details are needed to create concrete, unambiguous tasks.", "followUpQuestions": ["question 1", "question 2", "question 3"] } with 3 crisp technical follow-up questions.' : 'You have enough detail — do NOT ask for clarification.'}
3) Otherwise decompose into exactly ${weeksCount} sequential weekly milestones where EVERY deliverable and EVERY task has concrete, unambiguous implementation details (specific files/components/configs, measurable acceptance criteria). Return JSON { "milestones": [{ "week": number, "title": string, "deliverables": string[], "deliverableDetails": [{ "title": string, "detail": string }], "xpBounty": number, "tasks": [{ "id": string, "title": string, "description": string, "xp": number }] }] }.`
  );

  if (live?.data?.invalid) {
    return res.status(400).json({
      status: 'error',
      message: live.data.reason || 'Please enter a clear, actionable strategic goal.',
    });
  }

  if (needsClarificationCheck && (live?.data?.needsClarification || !live)) {
    const questions =
      Array.isArray(live?.data?.followUpQuestions) && live.data.followUpQuestions.length > 0
        ? live.data.followUpQuestions.slice(0, 4).map((q) => String(q))
        : buildFallbackFollowUpQuestions(visionText);
    return res.json({
      status: 'needs_clarification',
      message:
        live?.data?.reason ||
        'Your goal is brief. Answer these quick follow-up questions so every deliverable and task is concrete and unambiguous.',
      followUpQuestions: questions,
    });
  }

  if (live && Array.isArray(live.data?.milestones) && live.data.milestones.length > 0) {
    const normalizedMilestones = live.data.milestones.slice(0, weeksCount).map((m, idx) => {
      const normalizedTasks = (Array.isArray(m?.tasks) ? m.tasks : []).map((t, tIdx) => ({
        id: String(t?.id || `T-${idx + 1}0${tIdx + 1}`),
        title: String(t?.title || `Week ${idx + 1} Deliverable ${tIdx + 1}`),
        description: String(t?.description || 'Execute engineering milestone deliverable with tests and acceptance verification'),
        xp: Math.max(10, Number(t?.xp) || 50),
      }));
      const rawDeliverables = Array.isArray(m?.deliverables)
        ? m.deliverables.map((d) => String(d))
        : normalizedTasks.map((t) => t.title);
      const deliverableDetails = rawDeliverables.map((title, dIdx) => {
        const llmDetail = Array.isArray(m?.deliverableDetails) ? m.deliverableDetails[dIdx] : undefined;
        const fallbackTask = normalizedTasks[dIdx];
        return {
          title: String(llmDetail?.title || title),
          detail: String(
            llmDetail?.detail ||
              fallbackTask?.description ||
              `Implement ${title} with automated validation and documented acceptance criteria.`
          ),
        };
      });
      const computedXp = normalizedTasks.reduce((sum, t) => sum + t.xp, 0);
      return {
        week: Number(m?.week) || idx + 1,
        title: String(m?.title || `Week ${idx + 1} Execution`),
        deliverables: rawDeliverables,
        deliverableDetails,
        xpBounty: Number(m?.xpBounty) || computedXp || 150,
        tasks: normalizedTasks,
      };
    });
    return res.json({ status: 'success', provider: live.provider, milestones: normalizedMilestones });
  }

  const topic = visionText.split(/[.!?]/)[0].slice(0, 64) || 'Platform Milestone';
  const baseTemplates = [
    {
      title: 'Architecture Spec, Schema & Local Harness',
      deliverables: [
        `Draft data contracts and test harness for: ${topic}`,
        'Configure server-side .env boundaries and CWE-1236 input sanitization',
        'Verify unit test baseline with mock fixtures',
      ],
      xpBounty: 150,
      tasks: [
        { id: 'T-101', title: `Schema & contracts for ${topic.slice(0, 32)}`, description: 'Define strict TypeScript interfaces and payload validation', xp: 45 },
        { id: 'T-102', title: 'Local test harness & mock fixtures', description: 'Ensure offline reproducible test suite', xp: 50 },
        { id: 'T-103', title: 'Sanitization & security guardrails', description: 'Validate CWE-1236 and boundary checks', xp: 55 },
      ],
    },
    {
      title: 'Core Service Engine & Integration Gateway',
      deliverables: [
        'Implement core backend handler and idempotency checks',
        'Wire frontend API client with graceful cache fallback',
        'Benchmark p95 endpoint latency under concurrent load',
      ],
      xpBounty: 200,
      tasks: [
        { id: 'T-201', title: 'Backend microservice route handler', description: 'Build and validate core REST endpoint', xp: 70 },
        { id: 'T-202', title: 'Frontend state sync & optimistic UI', description: 'Connect UI controls with error recovery', xp: 65 },
        { id: 'T-203', title: 'Latency & quota fallback benchmark', description: 'Measure p95 latency and retry paths', xp: 65 },
      ],
    },
    {
      title: 'Autonomous Sentinel Alerts & Telemetry',
      deliverables: [
        'Connect blocker escalation notifications and CTO directives',
        'Emit structured XP and delivery reliability metrics',
        'Review capacity impact against active Leave/PTO calendar',
      ],
      xpBounty: 250,
      tasks: [
        { id: 'T-301', title: 'Automated alert & notification wiring', description: 'Dispatch real-time notifications on P0 events', xp: 85 },
        { id: 'T-302', title: 'Velocity & reliability telemetry feed', description: 'Update executive dashboard KPIs', xp: 85 },
        { id: 'T-303', title: 'Sprint capacity & leave buffer check', description: 'Adjust deadlines around approved PTO windows', xp: 80 },
      ],
    },
    {
      title: 'Production Hardening & Executive Signoff',
      deliverables: [
        'Execute end-to-end verification across all personas',
        'Confirm zero TypeScript/build warnings and clean CORS headers',
        `Final demo & milestone handoff led by ${internName}`,
      ],
      xpBounty: 300,
      tasks: [
        { id: 'T-401', title: 'End-to-end RBAC & route verification', description: 'Verify role clearances and API persistence', xp: 100 },
        { id: 'T-402', title: 'Production build & microservice smoke test', description: 'Verify health checks on frontend and backend', xp: 100 },
        { id: 'T-403', title: 'Leadership review & XP bounty release', description: 'Present achieved KPIs to CTO & CEO', xp: 100 },
      ],
    },
    {
      title: 'Observability, Audit Logs & Scale Tuning',
      deliverables: [
        'Add immutable audit log entries for critical mutations',
        'Optimize bundle chunking and response caching',
        'Document deployment runbook for Cloud Run & Vercel',
      ],
      xpBounty: 250,
      tasks: [
        { id: 'T-501', title: 'Audit log instrumentation', description: 'Record actor, role, and timestamp per mutation', xp: 90 },
        { id: 'T-502', title: 'Response caching & compression', description: 'Trim payload sizes and add cache headers', xp: 80 },
        { id: 'T-503', title: 'Microservice deployment runbook', description: 'Document env setup for staging and prod', xp: 80 },
      ],
    },
    {
      title: 'Post-Launch Retrospective & Iteration',
      deliverables: [
        'Collect team adoption metrics and blocker turnaround times',
        'Close fast-follow tickets from initial sprint feedback',
        'Publish Q+1 strategic backlog recommendations',
      ],
      xpBounty: 250,
      tasks: [
        { id: 'T-601', title: 'Adoption & turnaround telemetry audit', description: 'Compare pre/post blocker resolution speed', xp: 90 },
        { id: 'T-602', title: 'Sprint feedback triage & polish', description: 'Resolve top usability findings', xp: 80 },
        { id: 'T-603', title: 'Next-quarter roadmap draft', description: 'Propose follow-on initiatives', xp: 80 },
      ],
    },
  ];

  const milestones = baseTemplates.slice(0, weeksCount).map((tpl, idx) => ({
    week: idx + 1,
    ...tpl,
    deliverableDetails: tpl.deliverables.map((title, dIdx) => ({
      title,
      detail: tpl.tasks[dIdx]?.description || `Implement and verify ${title}`,
    })),
  }));

  res.json({ status: 'success', provider: 'local-fallback', milestones });
});

/* ─── 5. Blind Rubric Candidate Screening ──────────────────── */
interface CompetencyScore {
  dimension: string;
  score: number;
  rationale: string;
}

interface StructuredInterviewQuestion {
  focusArea: string;
  question: string;
  signalToVerify: string;
}

aiRouter.post('/talent/screen', async (req, res) => {
  const { name, role, skills, feedback } = req.body || {};
  const skillsList = String(skills || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const candidateSummary = String(feedback || '').trim();

  const live = await AiService.generateJson<{
    fitScore: number;
    hireBar?: 'Strong Hire' | 'Hire' | 'Lean Hire' | 'Hold / Probe Deeper';
    recommendation: string;
    summary: string;
    keyPoints?: string[];
    critique?: string[];
    conclusion?: string;
    competencies?: CompetencyScore[];
    strengths: string[];
    risks?: string[];
    structuredQuestions?: StructuredInterviewQuestion[];
    interviewQuestions?: string[];
  }>(
    `Candidate: ${name || 'Applicant'}\nTarget Role: ${role || 'Engineering'}\nStated Skills: ${skills || 'Not listed'}\nRecruiter / Resume Highlights: ${candidateSummary || 'None provided'}`,
    [
      'You are a candid Fortune 500 Principal Engineer and Bar-Raiser interviewer on a Hiring Committee conducting a pre-interview profile/resume screen.',
      'Be thorough, specific, and constructively critical based on what IS and IS NOT proven in the profile — do NOT claim an interview already took place, and do NOT inflate praise.',
      'Return valid JSON with exact keys:',
      '- fitScore: integer 0-100',
      '- hireBar: one of "Strong Hire", "Hire", "Lean Hire", "Hold / Probe Deeper"',
      '- recommendation: concise executive decision headline (max 7 words)',
      '- summary: detailed 3-sentence technical calibration overview evaluating real alignment, scale maturity, and role expectations',
      '- keyPoints: array of 3-4 sharp bullet takeaways covering stack fit, delivery signal, onboarding speed, and estimated level',
      '- critique: array of 3 honest, critical bullets exposing missing production proof, shallow buzzword risk, architectural blind spots, or seniority gaps',
      '- conclusion: decisive 2-sentence final Hiring Committee conclusion stating advance/hold/leveling guidance and the exact bar that must be cleared next',
      '- competencies: array of exactly 4 objects { dimension, score (0-100), rationale (short 1-line) } covering "Technical Depth", "Systems & Scale", "Role Alignment", "Ownership Signal"',
      '- strengths: array of 3 concise evidence-backed strings',
      '- risks: array of 2 concise probe/gap strings interviewers should verify',
      '- structuredQuestions: array of 3 objects { focusArea (2-3 words), question (deep practical prompt), signalToVerify (what a senior strong answer covers) }',
    ].join('\n'),
    (d) =>
      Boolean(
        d?.summary &&
          (Array.isArray(d?.structuredQuestions) || Array.isArray(d?.interviewQuestions))
      )
  );

  if (live) {
    const rawStructured = Array.isArray(live.data.structuredQuestions)
      ? live.data.structuredQuestions.filter((q) => q?.question)
      : [];
    const fallbackQuestions = Array.isArray(live.data.interviewQuestions)
      ? live.data.interviewQuestions
      : [];
    const structuredQuestions: StructuredInterviewQuestion[] =
      rawStructured.length > 0
        ? rawStructured
        : fallbackQuestions.map((q, idx) => ({
            focusArea: skillsList[idx] || 'Core Engineering',
            question: q,
            signalToVerify: 'Explains trade-offs, failure modes, and measurable production impact.',
          }));
    const score = Number.isFinite(Number(live.data.fitScore))
      ? Math.max(0, Math.min(100, Math.round(Number(live.data.fitScore))))
      : 78;
    const hireBar =
      live.data.hireBar ||
      (score >= 88
        ? 'Strong Hire'
        : score >= 76
        ? 'Hire'
        : score >= 65
        ? 'Lean Hire'
        : 'Hold / Probe Deeper');

    const keyPoints =
      Array.isArray(live.data.keyPoints) && live.data.keyPoints.length > 0
        ? live.data.keyPoints
        : Array.isArray(live.data.strengths)
        ? live.data.strengths
        : [];
    const critique =
      Array.isArray(live.data.critique) && live.data.critique.length > 0
        ? live.data.critique
        : Array.isArray(live.data.risks)
        ? live.data.risks
        : [];
    const conclusion =
      live.data.conclusion ||
      `${hireBar}: ${live.data.recommendation}. Require concrete production architecture walkthroughs and failure-mode debugging evidence before advancing.`;

    return res.json({
      status: 'success',
      provider: live.provider,
      fitScore: score,
      hireBar,
      recommendation: live.data.recommendation,
      summary: live.data.summary,
      keyPoints,
      critique,
      conclusion,
      competencies: Array.isArray(live.data.competencies) ? live.data.competencies : [],
      strengths: Array.isArray(live.data.strengths) ? live.data.strengths : [],
      risks: Array.isArray(live.data.risks) ? live.data.risks : [],
      structuredQuestions,
      interviewQuestions: structuredQuestions.map((q) => q.question),
    });
  }

  const stackKeywords = ['react', 'typescript', 'docker', 'kubernetes', 'rust', 'pytorch', 'node', 'python', 'terraform', 'langchain', 'postgres', 'aws', 'cuda'];
  const matches = skillsList.filter((s) => stackKeywords.some((k) => s.toLowerCase().includes(k)));
  const fitScore = Math.min(96, 72 + matches.length * 5 + (candidateSummary.length > 40 ? 4 : 0));
  const topSkills = skillsList.slice(0, 3);
  const hireBar =
    fitScore >= 88
      ? 'Strong Hire'
      : fitScore >= 76
      ? 'Hire'
      : fitScore >= 65
      ? 'Lean Hire'
      : 'Hold / Probe Deeper';

  const structuredQuestions: StructuredInterviewQuestion[] = [
    {
      focusArea: topSkills[0] || 'Production Reliability',
      question: `Walk through a production bottleneck or failure mode you diagnosed involving ${topSkills[0] || 'distributed state'}, and how you verified the fix under load.`,
      signalToVerify: 'Articulates observability metrics (p95 latency, error rate), root-cause isolation, and regression safeguards.',
    },
    {
      focusArea: topSkills[1] || 'System Design',
      question: `How would you architect idempotency, backpressure, and graceful degradation around ${topSkills[1] || 'core API workflows'} at 10x traffic?`,
      signalToVerify: 'Covers bounded queues, deduplication keys, timeout budgets, and clear blast-radius containment.',
    },
    {
      focusArea: topSkills[2] || 'Architecture Trade-offs',
      question: `Describe a technical trade-off you drove when adopting or migrating ${topSkills[2] || 'infrastructure tooling'} — what did you give up and how did it age?`,
      signalToVerify: 'Demonstrates pragmatic cost/complexity awareness and willingness to measure outcomes objectively.',
    },
  ];

  res.json({
    status: 'success',
    provider: 'local-fallback',
    fitScore,
    hireBar,
    recommendation: fitScore >= 85 ? 'Fast-Track to Onsite Loop' : 'Proceed to Technical Screen',
    summary: `Candidate demonstrates ${skillsList.length} relevant competencies for ${role || 'core engineering'}, anchored by ${topSkills.join(', ') || 'full-stack fundamentals'}. However, listed tools alone do not confirm large-scale production ownership or operational debugging maturity. Interviewers must test depth beyond tutorial-level usage before extending an offer.`,
    keyPoints: [
      `Core stack overlap across ${topSkills.join(', ') || 'application engineering'} supports fast initial onboarding.`,
      `Profile signals ${skillsList.length || 1} stated tooling areas suited to cross-functional execution.`,
      candidateSummary ? 'Sourcing notes highlight positive delivery momentum worth validating in live code.' : 'Minimal sourcing context attached; live technical screen carries full calibration weight.',
    ],
    critique: [
      `No quantified scale metrics (QPS, p95 latency, error budgets) are visible yet for ${topSkills[0] || 'primary stack'}.`,
      `Observability, incident post-mortems, and rollback discipline remain unverified on paper.`,
      'Broad skill tags risk surface-level familiarity unless tested via concrete failure scenarios.',
    ],
    conclusion: `${hireBar}: Advance to a focused 45-minute technical deep dive rather than fast-tracking. Candidate should only clear committee if they demonstrate hands-on bottleneck diagnosis and clear architectural trade-offs.`,
    competencies: [
      {
        dimension: 'Technical Depth',
        score: Math.min(95, fitScore + 2),
        rationale: `Strong overlap across ${topSkills.join(', ') || 'core stack'}.`,
      },
      {
        dimension: 'Systems & Scale',
        score: Math.max(62, fitScore - 4),
        rationale: 'Verify fault tolerance and observability in live loop.',
      },
      {
        dimension: 'Role Alignment',
        score: Math.min(96, fitScore + 3),
        rationale: `Capabilities map cleanly to ${role || 'target role'}.`,
      },
      {
        dimension: 'Ownership Signal',
        score: candidateSummary ? Math.min(94, fitScore + 1) : 72,
        rationale: candidateSummary ? 'Backed by sourcing highlights.' : 'Probe end-to-end delivery scope.',
      },
    ],
    strengths: [
      `Direct stack alignment: ${matches.join(', ') || topSkills.join(', ') || 'Modern engineering stack'}`,
      `Versatile coverage across ${skillsList.length || 1} technical domains`,
      candidateSummary ? 'Positive initial sourcing & technical signal noted' : 'Transferable fundamentals suited to fast iteration',
    ],
    risks: [
      `Validate hands-on production depth vs coursework/prototype scope in ${topSkills[0] || 'primary stack'}`,
      'Confirm cross-team design review and incident response maturity',
    ],
    structuredQuestions,
    interviewQuestions: structuredQuestions.map((q) => q.question),
  });
});

/* ─── 6. Capacity-Aware Leave Impact Advisor ───────────────── */
const PRIORITY_RANK: Record<string, number> = {
  'P0 - Blocker': 0,
  'P1 - High': 1,
  'P2 - Medium': 2,
  'P3 - Low': 3,
};

interface LeaveImpactCacheEntry {
  provider: string;
  riskLevel: 'High' | 'Medium' | 'Low';
  recommendation: string;
  impactedTasks: Array<{ taskId: string; title: string; priority: string; status: string }>;
  cachedAt: number;
}

const leaveImpactCache = new Map<string, LeaveImpactCacheEntry>();
const LEAVE_IMPACT_TTL_MS = 5 * 60_000;

function getLeaveImpactCached(key: string): Omit<LeaveImpactCacheEntry, 'cachedAt'> | null {
  const entry = leaveImpactCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > LEAVE_IMPACT_TTL_MS) {
    leaveImpactCache.delete(key);
    return null;
  }
  const { cachedAt: _ignored, ...rest } = entry;
  return rest;
}

function setLeaveImpactCached(key: string, val: Omit<LeaveImpactCacheEntry, 'cachedAt'>): void {
  if (leaveImpactCache.size >= 200 && !leaveImpactCache.has(key)) {
    const oldest = leaveImpactCache.keys().next().value;
    if (oldest) leaveImpactCache.delete(oldest);
  }
  leaveImpactCache.set(key, { ...val, cachedAt: Date.now() });
}

aiRouter.post('/leaves/impact', async (req, res) => {
  const gate = await authenticateRequestActor(req.headers, resolveRequestOrgId(req));
  if (!gate.ok) return res.status(gate.status).json({ status: 'error', message: gate.message });
  const orgId = gate.actor.isSuperAdmin ? resolveRequestOrgId(req) : gate.actor.orgId;
  const { employeeEmail, employeeName, daysCount } = req.body || {};
  // Open quests are workspace data: approvers can check anyone, everyone else only themselves.
  const isApprover = gate.actor.isSuperAdmin || gate.actor.isHierarchy || gate.actor.role === 'TEAM_LEAD' || gate.actor.permissions.includes('approve_leaves');
  if (!isApprover && String(employeeEmail || '').toLowerCase() !== gate.actor.email.toLowerCase()) {
    return res.status(403).json({ status: 'error', message: 'You can only check the impact of your own leave.' });
  }
  const leaveDays = Math.max(1, Number(daysCount || 1));
  const [allTasks, allTeam] = await Promise.all([DataService.getTasks(orgId), DataService.getTeam(orgId)]);

  const openTasks = allTasks
    .filter(
      (t) =>
        t.status !== 'Done' &&
        ((employeeEmail && (t.assigneeEmail || '').toLowerCase() === String(employeeEmail).toLowerCase()) ||
          (employeeName && (t.assignee || '').toLowerCase().includes(String(employeeName).toLowerCase())))
    )
    .sort((a, b) => {
      const rankDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
      return rankDiff !== 0 ? rankDiff : a.taskId.localeCompare(b.taskId);
    });

  const backupCandidates = allTeam
    .filter(
      (m) =>
        m.email.toLowerCase() !== String(employeeEmail || '').toLowerCase() &&
        (m.role === 'DEVELOPER' || m.role === 'ENGINEER' || m.role === 'INTERN')
    )
    .map((m) => ({
      m,
      load: allTasks
        .filter((t) => t.status !== 'Done' && (t.assigneeEmail || '').toLowerCase() === m.email.toLowerCase())
        .reduce((sum, t) => sum + (4 - Math.min(3, PRIORITY_RANK[t.priority] ?? 3)), 0),
    }))
    // Lightest load first (was: alphabetical by email, which always picked the same person).
    .sort((a, b) => a.load - b.load || a.m.email.localeCompare(b.m.email))
    .map((x) => x.m);
  const backupEngineer = backupCandidates[0];

  const authoritativeTasks = openTasks.map((t) => ({
    taskId: t.taskId,
    title: t.title,
    priority: t.priority,
    status: t.status,
  }));

  const hasP0 = openTasks.some((t) => t.priority.includes('P0'));
  const p1Count = openTasks.filter((t) => t.priority.includes('P1')).length;
  const riskLevel: 'High' | 'Medium' | 'Low' =
    hasP0 || p1Count >= 2 ? 'High' : openTasks.length > 0 ? 'Medium' : 'Low';

  const fingerprint = [
    String(employeeEmail || employeeName || '').toLowerCase(),
    String(leaveDays),
    backupEngineer?.email.toLowerCase() || 'team-lead',
    riskLevel,
    ...openTasks.map((t) => `${t.taskId}:${t.status}:${t.priority}:${t.deadline}`),
  ].join('|');

  const cached = getLeaveImpactCached(fingerprint);
  if (cached) {
    return res.json({ status: 'success', ...cached });
  }

  if (openTasks.length === 0) {
    const emptyPayload = {
      provider: 'deterministic-rules',
      riskLevel: 'Low' as const,
      recommendation: `Zero open tasks assigned to ${employeeName || 'this team member'} — safe to approve and freeze streak immediately.`,
      impactedTasks: [],
    };
    setLeaveImpactCached(fingerprint, emptyPayload);
    return res.json({ status: 'success', ...emptyPayload });
  }

  const live = await AiService.generateJson<{
    recommendation: string;
  }>(
    `Employee: ${employeeName} (${employeeEmail}), Approved Leave Window: ${leaveDays} day(s)\nOpen Tasks (sorted by priority): ${JSON.stringify(openTasks)}\nPrimary Backup Owner: ${backupEngineer?.name || 'Team Lead'}`,
    `You are a deterministic engineering operations advisor. Return JSON with key: recommendation (1-2 concise sentences referencing exact P0/P1 task IDs to reassign to ${backupEngineer?.name || 'Team Lead'} and extending remaining tasks cleanly by +${leaveDays} day(s) to match the leave duration). Do NOT invent arbitrary durations like 1 week or 3-5 days.`,
    (d) => Boolean(d?.recommendation)
  );

  if (live) {
    const payload = {
      provider: live.provider,
      riskLevel,
      recommendation: live.data.recommendation,
      impactedTasks: authoritativeTasks,
    };
    setLeaveImpactCached(fingerprint, payload);
    return res.json({ status: 'success', ...payload });
  }

  const recommendation = `${employeeName} owns ${openTasks.length} open task(s) (${openTasks
    .slice(0, 3)
    .map((t) => t.taskId)
    .join(', ')}${openTasks.length > 3 ? `, +${openTasks.length - 3} more` : ''}). Recommend reassigning ${openTasks[0].taskId} to ${
    backupEngineer?.name || 'Engineering Lead'
  } and shifting non-critical deadlines by +${leaveDays} day(s).`;

  const fallbackPayload = {
    provider: 'local-fallback',
    riskLevel,
    recommendation,
    impactedTasks: authoritativeTasks,
  };
  setLeaveImpactCached(fingerprint, fallbackPayload);

  res.json({
    status: 'success',
    ...fallbackPayload,
  });
});

/* ─── 7. Audio Transcription (Groq Whisper Large v3) ───────── */
aiRouter.post('/transcribe', async (req, res) => {
  const { audioBase64, mimeType, fileName, language, prompt } = req.body || {};
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    return res.status(400).json({ status: 'error', message: 'audioBase64 is required' });
  }

  if (!AiService.getStatus().isAudioLive) {
    return res.status(503).json({
      status: 'error',
      message: 'GROQ_API_KEY is not configured in backend/.env',
    });
  }

  // Signed-in callers get their workspace's people and name as Whisper spelling cues.
  let vocabulary: string[] = [];
  const gate = await authenticateRequestActor(req.headers, resolveRequestOrgId(req)).catch(() => null);
  if (gate?.ok && gate.actor.orgId) {
    vocabulary = [getWorkspaceName(gate.actor.orgId), ...getAllWorkspaceDirectoryEntries(gate.actor.orgId).map((e) => e.name)]
      .filter((n): n is string => Boolean(n))
      .slice(0, 60);
  }

  try {
    const result = await AiService.transcribeAudio({
      audioBase64,
      mimeType,
      fileName,
      language,
      prompt,
      vocabulary,
    });
    res.json({ status: 'success', ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Audio transcription failed';
    res.status(502).json({ status: 'error', message: msg });
  }
});

/* ─── 8. Industry ATS Resume Parser (PDF / DOCX / TXT + AI) ── */
interface ParsedOtherLink {
  url: string;
  label: string;
  description: string;
}

function normalizeCandidateUrl(raw: string): string {
  let clean = String(raw || '')
    .trim()
    .replace(/[),.;]+$/g, '');
  if (!clean || /^mailto:|^tel:/i.test(clean)) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`;
  }
  try {
    const parsed = new URL(clean);
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

function comparableUrlKey(url: string): string {
  return String(url || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}

function extractUrlsFromText(text: string): string[] {
  const fullUrls =
    text.match(/https?:\/\/[^\s<>()[\]"',]+/gi) || [];
  const barePlatformUrls =
    text.match(
      /\b(?:www\.)?(?:linkedin\.com|github\.com|leetcode\.com|codeforces\.com|codechef\.com|hackerrank\.com|kaggle\.com|medium\.com|dev\.to|hashnode\.dev|behance\.net|dribbble\.com|figma\.com|coursera\.org|udemy\.com|credly\.com|edx\.org|x\.com|twitter\.com|youtube\.com)\/[^\s<>()[\]"',]+/gi
    ) || [];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...fullUrls, ...barePlatformUrls]) {
    const norm = normalizeCandidateUrl(raw);
    if (!norm) continue;
    const key = comparableUrlKey(norm);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(norm);
    }
  }
  return out;
}

function describeCandidateLink(url: string): ParsedOtherLink {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathParts = u.pathname.split('/').filter(Boolean);
    const handle = pathParts[pathParts.length - 1] || '';

    if (host === 'github.com' && pathParts.length >= 2) {
      return {
        url,
        label: 'Project Repo',
        description: `GitHub repository for ${pathParts[0]}/${pathParts[1]} project`,
      };
    }
    if (
      host.includes('coursera.org') ||
      host.includes('udemy.com') ||
      host.includes('credly.com') ||
      host.includes('edx.org') ||
      host.includes('badgr.') ||
      host.includes('cloudskillsboost.google') ||
      host.includes('learn.microsoft.com') ||
      host.startsWith('certificates.') ||
      host.startsWith('verify.') ||
      host.startsWith('credential.') ||
      /certif|credential|badge|verify/i.test(u.pathname)
    ) {
      return {
        url,
        label: 'Certification',
        description: `Verified certification or credential hosted on ${host}`,
      };
    }
    if (host.includes('figma.com')) {
      return {
        url,
        label: 'Figma Design',
        description: `UI/UX prototype or Figma design file`,
      };
    }
    if (host.includes('leetcode.com')) {
      return {
        url,
        label: 'LeetCode',
        description: `DSA & competitive coding profile${handle ? ` (${handle})` : ''}`,
      };
    }
    if (host.includes('codeforces.com') || host.includes('codechef.com') || host.includes('atcoder.jp')) {
      return {
        url,
        label: host.includes('codeforces') ? 'Codeforces' : host.includes('codechef') ? 'CodeChef' : 'AtCoder',
        description: `Competitive programming profile & contest ratings${handle ? ` (${handle})` : ''}`,
      };
    }
    if (host.includes('hackerrank.com') || host.includes('hackerearth.com')) {
      return {
        url,
        label: host.includes('hackerrank') ? 'HackerRank' : 'HackerEarth',
        description: `Coding challenge & skill assessment profile${handle ? ` (${handle})` : ''}`,
      };
    }
    if (host.includes('kaggle.com')) {
      return {
        url,
        label: 'Kaggle',
        description: `ML competitions, datasets & notebooks profile${handle ? ` (${handle})` : ''}`,
      };
    }
    if (host === 'x.com' || host.includes('twitter.com')) {
      return {
        url,
        label: 'X / Twitter',
        description: `Social & developer microblogging profile${handle ? ` (@${handle})` : ''}`,
      };
    }
    if (host.includes('medium.com') || host === 'dev.to' || host.includes('hashnode') || host.includes('substack.com')) {
      return {
        url,
        label: 'Tech Blog',
        description: `Technical writing & engineering articles on ${host}`,
      };
    }
    if (host.includes('behance.net') || host.includes('dribbble.com') || host.includes('figma.com')) {
      return {
        url,
        label: 'Design Showcase',
        description: `UI/UX design work & visual portfolio on ${host}`,
      };
    }
    if (host.includes('youtube.com') || host === 'youtu.be' || host.includes('loom.com')) {
      return {
        url,
        label: 'Video Demo',
        description: `Project walkthrough or technical video on ${host}`,
      };
    }
    if (host.includes('npmjs.com') || host.includes('pypi.org') || host.includes('crates.io')) {
      return {
        url,
        label: 'Package Registry',
        description: `Published open-source package on ${host}`,
      };
    }
    if (host.includes('scholar.google') || host.includes('arxiv.org') || host.includes('orcid.org')) {
      return {
        url,
        label: 'Research / Papers',
        description: `Academic publication or researcher profile on ${host}`,
      };
    }
    if (host.endsWith('.vercel.app') || host.endsWith('.netlify.app') || host.endsWith('.github.io') || host.endsWith('.pages.dev') || host.endsWith('.onrender.com')) {
      return {
        url,
        label: 'Live Deployment',
        description: `Live deployed project or personal site hosted on ${host}`,
      };
    }
    return {
      url,
      label: host,
      description: pathParts.length > 0 ? `External profile / project link at ${host}/${pathParts[0]}` : `Personal website or portfolio at ${host}`,
    };
  } catch {
    return { url, label: 'External Link', description: 'Additional link referenced in resume' };
  }
}

async function extractResumeContent(params: {
  fileBase64?: string;
  fileName?: string;
  mimeType?: string;
  rawText?: string;
}): Promise<{ text: string; extractedUrls: string[] }> {
  if (params.rawText && params.rawText.trim().length > 0) {
    const text = params.rawText.trim();
    return { text, extractedUrls: extractUrlsFromText(text) };
  }
  if (!params.fileBase64 || typeof params.fileBase64 !== 'string') {
    throw new Error('Provide either a resume file or pasted resume text.');
  }

  const raw = params.fileBase64.includes(',') ? params.fileBase64.split(',')[1] : params.fileBase64;
  const buf = Buffer.from(raw, 'base64');
  if (buf.length === 0) {
    throw new Error('Uploaded resume file is empty.');
  }

  const lowerName = (params.fileName || '').toLowerCase();
  const lowerMime = (params.mimeType || '').toLowerCase();

  if (lowerName.endsWith('.pdf') || lowerMime.includes('pdf')) {
    const { extractText, extractLinks } = await import('unpdf');
    const [out, linkRes] = await Promise.all([
      extractText(new Uint8Array(buf), { mergePages: true }),
      extractLinks(new Uint8Array(buf)).catch(() => ({ links: [] as string[] })),
    ]);
    const text = String(out?.text || '').trim();
    const rawAnnotationUrls = Array.isArray(linkRes?.links)
      ? (linkRes.links as unknown[]).flat().map((x) => String(x || ''))
      : [];
    const combinedUrls = Array.from(
      new Set([
        ...rawAnnotationUrls.map(normalizeCandidateUrl).filter(Boolean),
        ...extractUrlsFromText(text),
      ])
    );
    return { text, extractedUrls: combinedUrls };
  }

  if (lowerName.endsWith('.docx') || lowerMime.includes('wordprocessingml')) {
    const mammoth = await import('mammoth');
    const [out, htmlOut] = await Promise.all([
      mammoth.extractRawText({ buffer: buf }),
      mammoth.convertToHtml({ buffer: buf }).catch(() => ({ value: '' })),
    ]);
    const text = String(out?.value || '').trim();
    const hrefMatches = Array.from(String(htmlOut?.value || '').matchAll(/href="([^"]+)"/gi)).map((m) => m[1]);
    const combinedUrls = Array.from(
      new Set([
        ...hrefMatches.map(normalizeCandidateUrl).filter(Boolean),
        ...extractUrlsFromText(text),
      ])
    );
    return { text, extractedUrls: combinedUrls };
  }

  const text = buf.toString('utf8').trim();
  return { text, extractedUrls: extractUrlsFromText(text) };
}

const KNOWN_TECH_SKILLS = [
  'TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js', 'Python', 'PyTorch',
  'TensorFlow', 'LangChain', 'Docker', 'Kubernetes', 'Terraform', 'AWS', 'GCP',
  'PostgreSQL', 'Supabase', 'Redis', 'GraphQL', 'REST', 'Tailwind CSS', 'Rust',
  'Go', 'Java', 'C++', 'SQL', 'Git', 'FastAPI', 'Express', 'n8n', 'Figma',
];

function reconcileResumeLinks(
  discoveredUrls: string[],
  aiResumeUrl?: string,
  aiGithubUrl?: string,
  aiOtherLinks?: Array<{ url?: string; label?: string; description?: string }>
): { resumeUrl: string; githubUrl: string; otherLinks: ParsedOtherLink[] } {
  const pool: string[] = [];
  const seen = new Set<string>();
  const addUrl = (raw?: string) => {
    const norm = normalizeCandidateUrl(raw || '');
    if (!norm) return;
    const key = comparableUrlKey(norm);
    if (!seen.has(key)) {
      seen.add(key);
      pool.push(norm);
    }
  };

  addUrl(aiResumeUrl);
  addUrl(aiGithubUrl);
  if (Array.isArray(aiOtherLinks)) {
    for (const item of aiOtherLinks) addUrl(item?.url);
  }
  for (const u of discoveredUrls) addUrl(u);

  const isGithub = (u: string) => /^https?:\/\/(?:www\.)?github\.com\//i.test(u);
  const isGithubMainProfile = (u: string) => {
    if (!isGithub(u)) return false;
    try {
      const parts = new URL(u).pathname.split('/').filter(Boolean);
      return parts.length <= 1;
    } catch {
      return false;
    }
  };
  const isLinkedin = (u: string) => /^https?:\/\/(?:[\w-]+\.)?linkedin\.com\//i.test(u);
  const isDocResume = (u: string) => /drive\.google\.com|dropbox\.com|docs\.google\.com|\.pdf($|\?)/i.test(u);

  const githubCandidates = pool.filter(isGithub);
  const githubProfile = githubCandidates.find(isGithubMainProfile);
  const aiCleanGithub = normalizeCandidateUrl(aiGithubUrl || '');
  const githubUrl =
    githubProfile ||
    (aiCleanGithub && isGithub(aiCleanGithub) ? aiCleanGithub : '') ||
    githubCandidates[0] ||
    '';

  const aiCleanResume = normalizeCandidateUrl(aiResumeUrl || '');
  const resumeUrl =
    pool.find(isLinkedin) ||
    (aiCleanResume && !isGithub(aiCleanResume) ? aiCleanResume : '') ||
    pool.find(isDocResume) ||
    '';

  const usedKeys = new Set([githubUrl, resumeUrl].filter(Boolean).map(comparableUrlKey));

  const aiMetaByKey = new Map<string, { label: string; description: string }>();
  if (Array.isArray(aiOtherLinks)) {
    for (const item of aiOtherLinks) {
      const norm = normalizeCandidateUrl(item?.url || '');
      if (!norm) continue;
      aiMetaByKey.set(comparableUrlKey(norm), {
        label: String(item?.label || '').trim(),
        description: String(item?.description || '').trim(),
      });
    }
  }

  const otherLinks: ParsedOtherLink[] = [];
  for (const url of pool) {
    const key = comparableUrlKey(url);
    // Exclude main LinkedIn profile, main GitHub profile, and any URL already assigned above
    if (usedKeys.has(key) || isLinkedin(url) || isGithubMainProfile(url)) continue;
    const base = describeCandidateLink(url);
    const aiMeta = aiMetaByKey.get(key);
    otherLinks.push({
      url,
      label: aiMeta?.label || base.label,
      description: aiMeta?.description || base.description,
    });
    if (otherLinks.length >= 10) break;
  }

  return { resumeUrl, githubUrl, otherLinks };
}

function regexFallbackResumeParse(text: string, extractedUrls: string[] = []) {
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/);
  const { resumeUrl, githubUrl, otherLinks } = reconcileResumeLinks(extractedUrls);
  const firstLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 1 && l.length < 60 && !l.includes('@') && !/^https?:/i.test(l));
  const candidateName = firstLines[0]?.replace(/[^a-zA-Z\s.-]/g, '').trim() || '';
  const skills = KNOWN_TECH_SKILLS.filter((skill) =>
    new RegExp(`\\b${skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)
  ).slice(0, 10);

  return {
    name: candidateName,
    email: emailMatch?.[0] || '',
    phone: phoneMatch?.[0]?.trim() || '',
    location: '',
    resumeUrl,
    githubUrl,
    otherLinks,
    role: skills.some((s) => ['PyTorch', 'TensorFlow', 'LangChain'].includes(s))
      ? 'AI Systems Engineering Intern'
      : 'Full-Stack Engineering Intern',
    experienceYears: 'Entry / Intern',
    skills,
    summary: firstLines.slice(1, 3).join(' · ').slice(0, 180),
  };
}

aiRouter.post('/talent/parse-resume', async (req, res) => {
  const { fileBase64, fileName, mimeType, rawText } = req.body || {};

  let extractedText = '';
  let extractedUrls: string[] = [];
  try {
    const content = await extractResumeContent({ fileBase64, fileName, mimeType, rawText });
    extractedText = content.text;
    extractedUrls = content.extractedUrls;
  } catch (err) {
    return res.status(400).json({
      status: 'error',
      message: err instanceof Error ? err.message : 'Unable to read resume file.',
    });
  }

  const trimmed = extractedText.replace(/\s+\n/g, '\n').trim();
  if (trimmed.length < 20) {
    return res.status(400).json({
      status: 'error',
      message: 'Could not extract readable text from the resume. Ensure it is text-based PDF/DOCX or paste text directly.',
    });
  }

  const snippet = trimmed.slice(0, 12000);
  const linksHint = extractedUrls.length
    ? `\n\nExtracted Hyperlinks / URLs from document:\n${extractedUrls.slice(0, 20).map((u) => `- ${u}`).join('\n')}`
    : '';

  const live = await AiService.generateJson<{
    name?: string;
    email?: string;
    phone?: string;
    location?: string;
    resumeUrl?: string;
    githubUrl?: string;
    otherLinks?: Array<{ url?: string; label?: string; description?: string }>;
    role?: string;
    experienceYears?: string;
    skills?: string[];
    summary?: string;
  }>(
    `Resume Text:\n"""\n${snippet}\n"""${linksHint}`,
    'You are an industry ATS resume parser (like Greenhouse / Ashby). Extract structured fields strictly from the resume text and extracted URLs, returning JSON with keys: name (full name string), email (string), phone (string), location (city/country string), resumeUrl (LinkedIn profile or resume PDF/Drive URL ONLY — do NOT put GitHub or portfolio here), githubUrl (main GitHub profile URL https://github.com/<username> if present, else empty string), otherLinks (array of objects { url, label, description } ONLY for links OTHER than LinkedIn and main GitHub profile — e.g. LeetCode, Figma, personal portfolio websites, certification links, live project demos, or specific GitHub project repository links github.com/<owner>/<repo>, where label is 1-3 words and description clearly states which project/certification/profile it belongs to), role (best-fit role title), experienceYears (concise string like "Intern", "0-1 yr", "3-5 yrs"), skills (array of up to 10 concise technical/domain skills), summary (1-2 sentence candidate highlight grounded strictly in the resume). Never invent URLs or facts.',
    (d) => Boolean(d && (d.name || d.email || Array.isArray(d.skills)))
  );

  const fallback = regexFallbackResumeParse(snippet, extractedUrls);
  if (live) {
    const parsedSkills = Array.isArray(live.data.skills)
      ? Array.from(new Set(live.data.skills.map((s) => String(s).trim()).filter(Boolean))).slice(0, 10)
      : fallback.skills;
    const links = reconcileResumeLinks(
      extractedUrls,
      live.data.resumeUrl,
      live.data.githubUrl,
      live.data.otherLinks
    );

    return res.json({
      status: 'success',
      provider: live.provider,
      name: String(live.data.name || fallback.name || '').trim(),
      email: String(live.data.email || fallback.email || '').trim(),
      phone: String(live.data.phone || fallback.phone || '').trim(),
      location: String(live.data.location || '').trim(),
      resumeUrl: links.resumeUrl,
      githubUrl: links.githubUrl,
      otherLinks: links.otherLinks,
      role: String(live.data.role || fallback.role || 'Full-Stack Engineering Intern').trim(),
      experienceYears: String(live.data.experienceYears || 'Entry / Intern').trim(),
      skills: parsedSkills,
      summary: String(live.data.summary || fallback.summary || '').trim(),
      extractedLength: trimmed.length,
    });
  }

  return res.json({
    status: 'success',
    provider: 'local-fallback',
    ...fallback,
    extractedLength: trimmed.length,
  });
});
