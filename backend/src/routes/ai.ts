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
  const blockedTasks = tasks.filter(
    (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
  );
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

const leaveImpactCache = new Map<
  string,
  {
    provider: string;
    riskLevel: 'High' | 'Medium' | 'Low';
    recommendation: string;
    impactedTasks: Array<{ taskId: string; title: string; priority: string; status: string }>;
  }
>();

aiRouter.post('/leaves/impact', async (req, res) => {
  const { employeeEmail, employeeName, daysCount } = req.body || {};
  const leaveDays = Math.max(1, Number(daysCount || 1));
  const [allTasks, allTeam] = await Promise.all([DataService.getTasks(), DataService.getTeam()]);

  const openTasks = allTasks
    .filter(
      (t) =>
        t.status !== 'Done' &&
        ((employeeEmail && t.assigneeEmail.toLowerCase() === String(employeeEmail).toLowerCase()) ||
          (employeeName && t.assignee.toLowerCase().includes(String(employeeName).toLowerCase())))
    )
    .sort((a, b) => {
      const rankDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
      return rankDiff !== 0 ? rankDiff : a.taskId.localeCompare(b.taskId);
    });

  const backupCandidates = allTeam
    .filter(
      (m) =>
        m.email.toLowerCase() !== String(employeeEmail || '').toLowerCase() &&
        (m.role === 'ENGINEER' || m.role === 'INTERN')
    )
    .sort((a, b) => a.email.localeCompare(b.email));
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

  const cached = leaveImpactCache.get(fingerprint);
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
    leaveImpactCache.set(fingerprint, emptyPayload);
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
    leaveImpactCache.set(fingerprint, payload);
    return res.json({ status: 'success', ...payload });
  }

  const recommendation = `${employeeName} owns ${openTasks.length} open task(s) (${openTasks
    .slice(0, 3)
    .map((t) => t.taskId)
    .join(', ')}${openTasks.length > 3 ? `, +${openTasks.length - 3} more` : ''}). Recommend reassigning ${openTasks[0].taskId} to ${
    backupEngineer?.name || 'Priya Patel'
  } and shifting non-critical deadlines by +${leaveDays} day(s).`;

  const fallbackPayload = {
    provider: 'local-fallback',
    riskLevel,
    recommendation,
    impactedTasks: authoritativeTasks,
  };
  leaveImpactCache.set(fingerprint, fallbackPayload);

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

  try {
    const result = await AiService.transcribeAudio({
      audioBase64,
      mimeType,
      fileName,
      language,
      prompt,
    });
    res.json({ status: 'success', ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Audio transcription failed';
    res.status(502).json({ status: 'error', message: msg });
  }
});

/* ─── 8. Industry ATS Resume Parser (PDF / DOCX / TXT + AI) ── */
async function extractResumeText(params: {
  fileBase64?: string;
  fileName?: string;
  mimeType?: string;
  rawText?: string;
}): Promise<string> {
  if (params.rawText && params.rawText.trim().length > 0) {
    return params.rawText.trim();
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
    const { extractText } = await import('unpdf');
    const out = await extractText(new Uint8Array(buf), { mergePages: true });
    return String(out?.text || '').trim();
  }

  if (lowerName.endsWith('.docx') || lowerMime.includes('wordprocessingml')) {
    const mammoth = await import('mammoth');
    const out = await mammoth.extractRawText({ buffer: buf });
    return String(out?.value || '').trim();
  }

  return buf.toString('utf8').trim();
}

const KNOWN_TECH_SKILLS = [
  'TypeScript', 'JavaScript', 'React', 'Next.js', 'Node.js', 'Python', 'PyTorch',
  'TensorFlow', 'LangChain', 'Docker', 'Kubernetes', 'Terraform', 'AWS', 'GCP',
  'PostgreSQL', 'Supabase', 'Redis', 'GraphQL', 'REST', 'Tailwind CSS', 'Rust',
  'Go', 'Java', 'C++', 'SQL', 'Git', 'FastAPI', 'Express', 'n8n', 'Figma',
];

function regexFallbackResumeParse(text: string) {
  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/);
  const urlMatch = text.match(/https?:\/\/(?:www\.)?(?:linkedin\.com|github\.com|drive\.google\.com|[\w.-]+)[^\s),>]+/i);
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
    resumeUrl: urlMatch?.[0] || '',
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
  try {
    extractedText = await extractResumeText({ fileBase64, fileName, mimeType, rawText });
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
  const live = await AiService.generateJson<{
    name?: string;
    email?: string;
    phone?: string;
    location?: string;
    resumeUrl?: string;
    role?: string;
    experienceYears?: string;
    skills?: string[];
    summary?: string;
  }>(
    `Resume Text:\n"""\n${snippet}\n"""`,
    'You are an industry ATS resume parser (like Greenhouse / Ashby). Extract structured fields strictly from the resume text and return JSON with keys: name (full name string), email (string), phone (string), location (city/country string), resumeUrl (LinkedIn, GitHub, or portfolio URL if present, else empty string), role (best-fit engineering or product role title inferred from resume), experienceYears (concise string like "Intern", "1-2 yrs", "3-5 yrs"), skills (array of up to 10 concise technical/domain skill strings), summary (1-2 sentence objective candidate highlight grounded strictly in the resume). Never invent facts not present in the resume.',
    (d) => Boolean(d && (d.name || d.email || Array.isArray(d.skills)))
  );

  const fallback = regexFallbackResumeParse(trimmed);
  if (live) {
    const parsedSkills = Array.isArray(live.data.skills)
      ? Array.from(new Set(live.data.skills.map((s) => String(s).trim()).filter(Boolean))).slice(0, 10)
      : fallback.skills;

    return res.json({
      status: 'success',
      provider: live.provider,
      name: String(live.data.name || fallback.name || '').trim(),
      email: String(live.data.email || fallback.email || '').trim(),
      phone: String(live.data.phone || fallback.phone || '').trim(),
      location: String(live.data.location || '').trim(),
      resumeUrl: String(live.data.resumeUrl || fallback.resumeUrl || '').trim(),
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
