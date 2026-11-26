import { Router } from 'express';
import { DataService } from '../services/dataService.js';
import { AiService } from '../services/aiService.js';

export const aiRouter = Router();

/* ─── 1. AI Capability Status ──────────────────────────────── */
aiRouter.get('/status', (_req, res) => {
  res.json({ status: 'ok', ...AiService.getStatus() });
});

/* ─── 2. Global Sentinel Agent Copilot ──────────────────────── */
aiRouter.post('/agent', async (req, res) => {
  const userPrompt = String(req.body?.prompt || 'Executive workspace brief');
  const role = String(req.body?.role || 'CTO');

  const [eods, tasks, leaves, team, applicants] = await Promise.all([
    DataService.getEods(),
    DataService.getTasks(),
    DataService.getLeaves(),
    DataService.getTeam(),
    DataService.getApplicants(),
  ]);

  const activeBlockers = eods.filter((e) => e.hasBlocker && !e.reviewStatus.includes('Acknowledged'));
  const blockedTasks = tasks.filter((t) => t.status === 'Blocked');
  const openTasks = tasks.filter((t) => t.status !== 'Done');
  const doneTasks = tasks.filter((t) => t.status === 'Done');
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending');
  const topLeader = [...team].sort((a, b) => b.totalXp - a.totalXp)[0];
  const isRestrictedRole = ['INTERN', 'ENGINEER'].includes(role.toUpperCase());
  const validRoutes = isRestrictedRole
    ? ['/app', '/app/standups', '/app/tasks', '/app/roadmaps', '/app/team', '/app/leaves']
    : ['/app', '/app/standups', '/app/tasks', '/app/roadmaps', '/app/team', '/app/leaves', '/app/talent'];

  const live = await AiService.generateJson<{
    title: string;
    summary: string;
    highlights: string[];
    recommendedRoute: string;
    recommendedLabel: string;
  }>(
    `Role: ${role}\nQuery: ${userPrompt}\nLive Workspace Snapshot:\n${JSON.stringify({
      activeBlockers: activeBlockers.map((b) => ({ id: b.updateId, name: b.internName, blockers: b.blockers })),
      blockedTasks: blockedTasks.map((t) => ({ id: t.taskId, title: t.title, assignee: t.assignee, details: t.blockerDetails })),
      openCount: openTasks.length,
      doneCount: doneTasks.length,
      pendingLeaves: pendingLeaves.map((l) => ({ id: l.leaveId, name: l.employeeName, days: l.daysCount })),
      topLeader: topLeader
        ? { name: topLeader.name, xp: topLeader.totalXp, level: topLeader.level }
        : { name: 'Team Member', xp: 0, level: 1 },
    })}`,
    `You are the Questo Sentinel Agent. Return JSON with keys: title, summary, highlights (array of 3 concise bullets), recommendedRoute (MUST be an exact path from: ${validRoutes.map((r) => `"${r}"`).join(', ')}), recommendedLabel (2-4 word button text).`,
    (d) => Boolean(d?.title && d?.summary && Array.isArray(d?.highlights))
  );

  if (live) {
    const safeRoute = validRoutes.includes(live.data.recommendedRoute) ? live.data.recommendedRoute : '/app/standups';
    return res.json({
      status: 'success',
      provider: live.provider,
      ...live.data,
      recommendedRoute: safeRoute,
      recommendedLabel: live.data.recommendedLabel || 'Open Workspace',
    });
  }

  const p = userPrompt.toLowerCase();
  if (p.includes('block') || p.includes('risk') || p.includes('stuck')) {
    return res.json({
      status: 'success',
      provider: 'local-fallback',
      title: 'P0 Blocker & Risk Diagnosis',
      summary:
        activeBlockers.length > 0 || blockedTasks.length > 0
          ? `Detected ${activeBlockers.length} unacknowledged standup blocker(s) and ${blockedTasks.length} blocked quest(s). Primary bottleneck: ${
              activeBlockers[0]?.internName || blockedTasks[0]?.assignee || 'Engineering'
            } — "${activeBlockers[0]?.blockers || blockedTasks[0]?.blockerDetails}".`
          : 'All systems clear — zero unacknowledged blockers across standups and tasks.',
      highlights: [
        ...activeBlockers.map((b) => `Standup ${b.updateId} (${b.internName}): ${b.blockers}`),
        ...blockedTasks.map((t) => `Task ${t.taskId} (${t.assignee}): ${t.blockerDetails || t.title}`),
      ],
      recommendedRoute: '/app/standups',
      recommendedLabel: 'Open Blocker Desk',
    });
  }

  if (p.includes('xp') || p.includes('team') || p.includes('leader')) {
    return res.json({
      status: 'success',
      provider: 'local-fallback',
      title: 'Team Velocity & XP Leaderboard',
      summary: `${topLeader?.name || 'Top contributor'} leads the organization with ${(topLeader?.totalXp ?? 0).toLocaleString()} XP (Level ${topLeader?.level ?? 1}, ${topLeader?.streakDays ?? 0}-day streak). Sprint completion stands at ${doneTasks.length}/${tasks.length} quests.`,
      highlights: team.slice(0, 4).map((m) => `${m.name} (${m.role}): ${m.totalXp.toLocaleString()} XP · ${m.deliveryReliability}% reliability`),
      recommendedRoute: '/app/team',
      recommendedLabel: 'Inspect Team Directory',
    });
  }

  if (p.includes('leave') || p.includes('pto') || p.includes('capacity')) {
    return res.json({
      status: 'success',
      provider: 'local-fallback',
      title: 'Capacity & Leave Impact Summary',
      summary: `${pendingLeaves.length} pending leave request(s) awaiting review. ${
        pendingLeaves[0]
          ? `${pendingLeaves[0].employeeName} requested ${pendingLeaves[0].daysCount} days (${pendingLeaves[0].startDate} to ${pendingLeaves[0].endDate}).`
          : 'No pending requests.'
      }`,
      highlights: leaves.map((l) => `${l.employeeName} · ${l.leaveType} (${l.daysCount}d) — ${l.status}`),
      recommendedRoute: '/app/leaves',
      recommendedLabel: 'Review Leaves & PTO',
    });
  }

  return res.json({
    status: 'success',
    provider: 'local-fallback',
    title: 'Questo Sentinel Executive Brief',
    summary: `Workspace snapshot: ${eods.length} standups logged, ${openTasks.length} active quests (${blockedTasks.length} blocked), ${doneTasks.length} completed, and ${pendingLeaves.length} pending leave request(s).`,
    highlights: [
      `Active Blockers: ${activeBlockers.length} standup escalation(s)`,
      `Top Reliability: ${topLeader?.name || 'Team Member'} (${topLeader?.deliveryReliability ?? 100}%)`,
      `Pending Reviews: ${applicants.filter((a) => a.decision === 'Pending').length} candidate(s) in Talent Pipeline`,
    ],
    recommendedRoute: '/app/tasks',
    recommendedLabel: 'Open Tasks & Quests',
  });
});

/* ─── 3. Standup Triage & Drafted CTO Directive ────────────── */
aiRouter.post('/standup/triage', async (req, res) => {
  const { internName, blockers, doneYesterday, plannedToday } = req.body || {};
  const blockerText = String(blockers || '').trim();
  const hasBlocker = blockerText.length > 0 && !['none', 'no', 'nil'].includes(blockerText.toLowerCase());

  const live = await AiService.generateJson<{
    draftedDirective: string;
    severity: 'P0' | 'P1' | 'Low';
    suggestedAction: string;
  }>(
    `Engineer: ${internName || 'Engineer'}\nDone: ${doneYesterday || ''}\nPlanned: ${plannedToday || ''}\nBlockers: ${blockerText}`,
    'You are an engineering CTO assistant. Return JSON with keys: draftedDirective (concrete unblocking directive in 1-2 sentences), severity ("P0" | "P1" | "Low"), suggestedAction.',
    (d) => Boolean(d?.draftedDirective)
  );

  if (live) {
    return res.json({ status: 'success', provider: live.provider, ...live.data });
  }

  const lower = blockerText.toLowerCase();
  let draftedDirective = `Reviewed ${internName || 'team'} update — cleared to proceed with today's milestone deliverables.`;
  if (lower.includes('quota') || lower.includes('api') || lower.includes('key')) {
    draftedDirective = `Provisioned staging API quota override for ${internName || 'engineer'} and enabled local response caching fallback so benchmarks can run unblocked.`;
  } else if (lower.includes('ssl') || lower.includes('cors') || lower.includes('auth') || lower.includes('token')) {
    draftedDirective = `Route requests through the server-side backend gateway on port 4000 with credentials configured in backend/.env; scheduling 15-min pairing sync if needed.`;
  } else if (hasBlocker) {
    draftedDirective = `Escalation acknowledged for "${blockerText}". Prioritizing dependency unblock on main branch and assigning backup reviewer for today's PR.`;
  }

  res.json({
    status: 'success',
    provider: 'local-fallback',
    draftedDirective,
    severity: hasBlocker ? 'P0' : 'Low',
    suggestedAction: hasBlocker ? 'Post directive and notify engineer' : 'No intervention needed',
  });
});

/* ─── 4. Capacity-Aware Roadmap Vision Deconstructor ───────── */
aiRouter.post('/roadmap/deconstruct', async (req, res) => {
  const visionText = String(req.body?.visionText || 'Build core platform milestone');
  const internName = String(req.body?.internName || 'Rohan Sharma');
  const weeksCount = Math.min(6, Math.max(2, Number(req.body?.weeksCount || 4)));

  const leavesList = await DataService.getLeaves();
  const leaveNote = leavesList
    .filter((l) => l.status !== 'Rejected')
    .map((l) => `${l.employeeName}: ${l.daysCount}d (${l.startDate})`)
    .join('; ');

  const live = await AiService.generateJson<{
    milestones: Array<{
      week: number;
      title: string;
      deliverables: string[];
      xpBounty: number;
      tasks: Array<{ id: string; title: string; description: string; xp: number }>;
    }>;
  }>(
    `Goal: ${visionText}\nAssignee: ${internName}\nHorizon: ${weeksCount} weeks\nUpcoming Leaves: ${leaveNote || 'None'}`,
    `Decompose this engineering goal into exactly ${weeksCount} sequential weekly milestones. Return JSON { "milestones": [{ "week": number, "title": string, "deliverables": string[], "xpBounty": number, "tasks": [{ "id": string, "title": string, "description": string, "xp": number }] }] }.`
  );

  if (live && Array.isArray(live.data?.milestones) && live.data.milestones.length > 0) {
    const normalizedMilestones = live.data.milestones.slice(0, weeksCount).map((m, idx) => {
      const normalizedTasks = (Array.isArray(m?.tasks) ? m.tasks : []).map((t, tIdx) => ({
        id: String(t?.id || `T-${idx + 1}0${tIdx + 1}`),
        title: String(t?.title || `Week ${idx + 1} Deliverable ${tIdx + 1}`),
        description: String(t?.description || 'Execute engineering milestone deliverable'),
        xp: Math.max(10, Number(t?.xp) || 50),
      }));
      const computedXp = normalizedTasks.reduce((sum, t) => sum + t.xp, 0);
      return {
        week: Number(m?.week) || idx + 1,
        title: String(m?.title || `Week ${idx + 1} Execution`),
        deliverables: Array.isArray(m?.deliverables)
          ? m.deliverables.map((d) => String(d))
          : normalizedTasks.map((t) => t.title),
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
  }));

  res.json({ status: 'success', provider: 'local-fallback', milestones });
});

/* ─── 5. Blind Rubric Candidate Screening ──────────────────── */
aiRouter.post('/talent/screen', async (req, res) => {
  const { name, role, skills } = req.body || {};
  const skillsList = String(skills || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const live = await AiService.generateJson<{
    fitScore: number;
    recommendation: string;
    summary: string;
    strengths: string[];
    interviewQuestions: string[];
  }>(
    `Candidate: ${name || 'Applicant'}\nTarget Role: ${role || 'Engineering'}\nSkills: ${skills || ''}`,
    'You are a staff technical interviewer. Return JSON with keys: fitScore (integer 0-100), recommendation, summary (2 sentences), strengths (array of 3 strings), interviewQuestions (array of 3 deep technical questions tailored to their skills).',
    (d) => Boolean(d?.summary && Array.isArray(d?.interviewQuestions))
  );

  if (live) {
    return res.json({ status: 'success', provider: live.provider, ...live.data });
  }

  const stackKeywords = ['react', 'typescript', 'docker', 'kubernetes', 'rust', 'pytorch', 'node', 'python', 'terraform', 'langchain'];
  const matches = skillsList.filter((s) => stackKeywords.some((k) => s.toLowerCase().includes(k)));
  const fitScore = Math.min(96, 72 + matches.length * 6);
  const topSkills = skillsList.slice(0, 3);

  res.json({
    status: 'success',
    provider: 'local-fallback',
    fitScore,
    recommendation: fitScore >= 85 ? 'Strong Technical Match — Fast-Track to Technical Round' : 'Promising Profile — Schedule Screening Call',
    summary: `Candidate demonstrates ${skillsList.length} verified technical competencies aligned with ${role || 'core engineering'}, with strongest alignment in ${topSkills.join(', ') || 'full-stack fundamentals'}.`,
    strengths: [
      `Direct stack overlap: ${matches.join(', ') || topSkills.join(', ') || 'Modern web & systems'}`,
      `Breadth across ${skillsList.length} stated tooling areas`,
      'Well-positioned for fast startup execution with minimal onboarding friction',
    ],
    interviewQuestions: [
      `Walk through a production bottleneck you debugged involving ${topSkills[0] || 'distributed state'} and how you measured the fix.`,
      `How would you design idempotency and rate-limit fallbacks when integrating ${topSkills[1] || 'external APIs'}?`,
      `What trade-offs do you evaluate before introducing ${topSkills[2] || 'new infrastructure'} into a small team's stack?`,
    ],
  });
});

/* ─── 6. Capacity-Aware Leave Impact Advisor ───────────────── */
aiRouter.post('/leaves/impact', async (req, res) => {
  const { employeeEmail, employeeName, daysCount } = req.body || {};
  const [allTasks, allTeam] = await Promise.all([DataService.getTasks(), DataService.getTeam()]);
  const openTasks = allTasks.filter(
    (t) =>
      t.status !== 'Done' &&
      ((employeeEmail && t.assigneeEmail.toLowerCase() === String(employeeEmail).toLowerCase()) ||
        (employeeName && t.assignee.toLowerCase().includes(String(employeeName).toLowerCase())))
  );

  const backupEngineer = allTeam.find(
    (m) =>
      m.email.toLowerCase() !== String(employeeEmail || '').toLowerCase() &&
      (m.role === 'ENGINEER' || m.role === 'INTERN')
  );

  const live = await AiService.generateJson<{
    riskLevel: 'High' | 'Medium' | 'Low';
    recommendation: string;
    impactedTasks: Array<{ taskId: string; title: string; priority: string; status: string }>;
  }>(
    `Employee: ${employeeName} (${employeeEmail}), Days: ${daysCount}\nOpen Tasks: ${JSON.stringify(openTasks)}\nBackup Candidate: ${backupEngineer?.name || 'Team Lead'}`,
    'You are an engineering operations advisor. Return JSON with keys: riskLevel ("High" | "Medium" | "Low"), recommendation (1-2 sentences naming specific tasks and reassignment or deadline shift), impactedTasks (array of {taskId, title, priority, status}).',
    (d) => Boolean(d?.recommendation)
  );

  if (live) {
    return res.json({ status: 'success', provider: live.provider, ...live.data });
  }

  const hasUrgent = openTasks.some((t) => t.priority.includes('P0') || t.priority.includes('P1'));
  const riskLevel = hasUrgent ? 'High' : openTasks.length > 0 ? 'Medium' : 'Low';
  const recommendation =
    openTasks.length > 0
      ? `${employeeName} owns ${openTasks.length} open task(s) (${openTasks.map((t) => t.taskId).join(', ')}). Recommend reassigning ${openTasks[0].taskId} to ${
          backupEngineer?.name || 'Priya Patel'
        } or shifting non-critical deadlines by +${Number(daysCount || 1)} day(s).`
      : `Zero open tasks impacted — safe to approve and freeze ${employeeName}'s streak immediately.`;

  res.json({
    status: 'success',
    provider: 'local-fallback',
    riskLevel,
    recommendation,
    impactedTasks: openTasks.map((t) => ({
      taskId: t.taskId,
      title: t.title,
      priority: t.priority,
      status: t.status,
    })),
  });
});
