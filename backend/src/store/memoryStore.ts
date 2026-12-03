export interface StandupRecord {
  updateId: string;
  timestamp: string;
  internEmail: string;
  internName: string;
  doneYesterday: string;
  plannedToday: string;
  blockers: string;
  hasBlocker: boolean;
  sentimentHealth: string;
  extractedRisks: string;
  xpAwarded: number;
  reviewStatus: string;
  ctoFeedback: string;
}

export interface TaskRecord {
  taskId: string;
  title: string;
  description: string;
  assignee: string;
  assigneeEmail: string;
  priority: 'P0 - Blocker' | 'P1 - High' | 'P2 - Medium' | 'P3 - Low';
  status: 'Backlog' | 'In Progress' | 'Ready' | 'In Review' | 'Done';
  xpBounty: number;
  createdAt: string;
  deadline: string;
  completedAt?: string;
  blockerDetails?: string;
  repo?: string;
  tags: string[];
}

export interface LeaveRecord {
  leaveId: string;
  employeeEmail: string;
  employeeName: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  reason: string;
  documentName?: string;
  documentUrl?: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  approverEmail?: string;
  streakProtected: boolean;
  tasksRescheduled: number;
  submittedAt: string;
}

export interface MeetingRecord {
  meetingId: string;
  title: string;
  attendees: string[];
  meetLink: string;
  scheduledAt: string;
  duration: number;
  type: '1-on-1 Mentorship' | 'Sprint Planning' | 'Blocker Triage' | 'Executive Review';
  agenda: string[];
  createdBy: string;
  status: 'Scheduled' | 'Completed';
}

export type ApplicantDecision =
  | 'Application Received'
  | 'Application Reviewed'
  | 'Under Review'
  | 'Offer Extended'
  | 'Archived'
  | 'Pending'
  | 'Selected'
  | 'Rejected';

export interface ApplicantRecord {
  appId: string;
  name: string;
  email: string;
  role: string;
  skills: string;
  resumeUrl: string;
  decision: ApplicantDecision;
  feedback?: string;
  timestamp: string;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'PROVISIONING' | 'SUSPENDED';
  plan: 'Enterprise 2.0' | 'Growth Scale' | 'Starter';
  currency: 'USD' | 'INR' | 'EUR';
  memberCount: number;
  aiTokensUsed: string;
  createdAt: string;
  region: string;
}

export interface SecurityAuditRecord {
  id: string;
  createdAt: string;
  category: 'AUTH' | 'SECURITY';
  action: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  actorEmail: string;
  actorName: string;
  actorRole: string;
  companyId: string;
  route: string;
  method: string;
  ipAddress: string;
  userAgent: string;
  metadata?: Record<string, unknown>;
}

export interface PullRequestRecord {
  id: string;
  repo: string;
  prNumber: number;
  title: string;
  branch: string;
  url: string;
  authorLogin: string;
  linkedTaskId?: string;
  state: 'draft' | 'open' | 'in_review' | 'changes_requested' | 'approved' | 'merged' | 'closed';
  additions: number;
  deletions: number;
  changedFiles: number;
  createdAt: string;
  firstReviewedAt?: string;
  approvedAt?: string;
  mergedAt?: string;
  closedAt?: string;
  timeToFirstReviewHours?: number;
  cycleTimeHours?: number;
  reviewers: string[];
  checksConclusion?: 'success' | 'failure' | 'pending';
}

export type VerificationVerdict = 'VERIFIED_DONE' | 'PARTIAL_NEEDS_REVIEW' | 'FAILED_QUALITY' | 'UNVERIFIED';

export interface WorkVerificationChecks {
  prLinked: boolean;
  prMerged: boolean;
  ciPassed: 'pass' | 'fail' | 'pending' | 'unknown';
  peerApproved: boolean;
  testsIncluded: boolean;
  smallBatch: boolean;
  cleanDiff: boolean;
}

export interface DeveloperGithubAuthRecord {
  email: string;
  githubLogin: string;
  accessToken: string;
  avatarUrl?: string;
  repos?: string[];
  connectedAt: string;
}

export interface WorkVerificationRecord {
  key: string;
  targetType: 'task' | 'standup';
  targetId: string;
  verdict: VerificationVerdict;
  score: number;
  codeQualityScore: number;
  requirementMatchPct?: number;
  linkedPrId?: string;
  prUrl?: string;
  prState?: string;
  repo?: string;
  checks: WorkVerificationChecks;
  findings: string[];
  aiSummary?: string;
  provider?: string;
  verifiedAt: string;
}

export type IntegrationProviderId = 'github' | 'slack' | 'mail' | 'calendar' | 'sheets' | 'n8n';

export interface IntegrationConnectorRecord {
  id: IntegrationProviderId;
  name: string;
  category: 'Code & CI' | 'Messaging' | 'Email' | 'Scheduling' | 'Spreadsheets' | 'Automation';
  mode: 'Webhook + ACP Tool' | 'ACP Pull + Webhook' | 'Webhook Dispatcher';
  acpTool: string;
  webhookPath: string;
  enabled: boolean;
  target: string;
  connectedAccount?: string;
  eventsIngested: number;
  lastSyncAt: string;
  description: string;
}

export interface IntegrationSignalRecord {
  id: string;
  provider: IntegrationProviderId;
  kind: 'webhook' | 'acp_pull' | 'blocker_alert';
  title: string;
  summary: string;
  author: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
}

export const store = {
  eods: [
    {
      updateId: 'EOD-3042',
      timestamp: '2026-09-15 17:45:00',
      internEmail: 'rohan.intern@company.com',
      internName: 'Rohan Sharma',
      doneYesterday: '📋 TASKS COMPLETED:\n• Built Cloudflare tunnel caching fallback for image retrieval.\n• Integrated client preloader memory cache.\n\n⚡ CHALLENGES OVERCOME:\nEncountered SSL handshake latency; resolved via TCP keep-alive tuning.',
      plannedToday: '• Execute precision-recall benchmarks on image crawler.\n• Prepare milestone demo for CTO sync.',
      blockers: 'Dependencies on external quota limit for API gateway.',
      hasBlocker: true,
      sentimentHealth: '7/10 - Focused velocity, but external infrastructure bottleneck detected',
      extractedRisks: 'P0 Dependency: API gateway quota limit may stall week 2 eval milestone if not unblocked today.',
      xpAwarded: 20,
      reviewStatus: '🚨 Blocker Escalated',
      ctoFeedback: '',
    },
    {
      updateId: 'EOD-2991',
      timestamp: '2026-09-15 16:30:00',
      internEmail: 'ananya.dev@company.com',
      internName: 'Ananya Verma',
      doneYesterday: '📋 TASKS COMPLETED:\n• Implemented zero-formula-injection sanitization for CSV imports.\n• Authored 14 unit test assertions.',
      plannedToday: '• Integrate webhook dispatcher with n8n workflow engine.',
      blockers: 'None',
      hasBlocker: false,
      sentimentHealth: '9/10 - Exceptional momentum and robust code coverage',
      extractedRisks: 'None',
      xpAwarded: 20,
      reviewStatus: '✅ Acknowledged & Unblocked by CTO',
      ctoFeedback: 'Great work on the sanitization layer! Approved for staging merge.',
    },
    {
      updateId: 'EOD-2884',
      timestamp: '2026-09-14 18:00:00',
      internEmail: 'dev.intern@company.com',
      internName: 'Devansh Kulkarni',
      doneYesterday: '📋 TASKS COMPLETED:\n• Set up local Docker eval harness.\n• Benchmarked ScaNN vector search latency.',
      plannedToday: '• Add hybrid sparse/dense reranking.',
      blockers: 'None',
      hasBlocker: false,
      sentimentHealth: '8/10 - Solid progress on architecture foundation',
      extractedRisks: 'None',
      xpAwarded: 20,
      reviewStatus: '✅ Acknowledged & Unblocked by CTO',
      ctoFeedback: 'Well done. ScaNN benchmarks look very promising.',
    },
  ] as StandupRecord[],

  tasks: [
    { taskId: 'QST-1001', title: 'Build Cloudflare tunnel caching fallback', description: 'Implement resilient caching for image retrieval pipeline to handle latency spikes.', assignee: 'Rohan Sharma', assigneeEmail: 'rohan.intern@company.com', priority: 'P1 - High', status: 'In Progress', xpBounty: 60, createdAt: '2026-09-10 10:00:00', deadline: '2026-09-20 18:00:00', tags: ['infra', 'caching'] },
    { taskId: 'QST-1002', title: 'Zero-formula-injection sanitization for CSV imports', description: 'CWE-1236 mitigation on all data ingestion paths in Google Apps Script.', assignee: 'Ananya Verma', assigneeEmail: 'ananya.dev@company.com', priority: 'P0 - Blocker', status: 'Done', xpBounty: 100, createdAt: '2026-09-11 09:00:00', deadline: '2026-09-13 18:00:00', completedAt: '2026-09-12 16:30:00', tags: ['security', 'backend'] },
    { taskId: 'QST-1003', title: 'Integrate webhook dispatcher with n8n engine', description: 'Wire bidirectional event pipeline between GAS doPost(e) and n8n webhook nodes.', assignee: 'Ananya Verma', assigneeEmail: 'ananya.dev@company.com', priority: 'P1 - High', status: 'In Review', xpBounty: 60, createdAt: '2026-09-12 08:00:00', deadline: '2026-09-18 18:00:00', tags: ['n8n', 'integration'] },
    { taskId: 'QST-1004', title: 'Precision-recall benchmarks on image crawler', description: 'Evaluate vector retrieval accuracy across 500 test benchmark items.', assignee: 'Rohan Sharma', assigneeEmail: 'rohan.intern@company.com', priority: 'P0 - Blocker', status: 'Ready', xpBounty: 100, createdAt: '2026-09-12 11:00:00', deadline: '2026-09-16 18:00:00', blockerDetails: 'External quota limit on API gateway — waiting for infra team quota grant.', tags: ['agent', 'evaluation'] },
    { taskId: 'QST-1005', title: 'Set up local Docker eval harness', description: 'Reproducible containerized test environment for regression runs.', assignee: 'Devansh Kulkarni', assigneeEmail: 'dev.intern@company.com', priority: 'P2 - Medium', status: 'Done', xpBounty: 30, createdAt: '2026-09-11 14:00:00', deadline: '2026-09-15 18:00:00', completedAt: '2026-09-14 18:00:00', tags: ['devops', 'docker'] },
    { taskId: 'QST-1006', title: 'Hybrid sparse/dense reranking module', description: 'Implement ScaNN vector search + BM25 reciprocal rank fusion.', assignee: 'Devansh Kulkarni', assigneeEmail: 'dev.intern@company.com', priority: 'P2 - Medium', status: 'Backlog', xpBounty: 30, createdAt: '2026-09-15 09:00:00', deadline: '2026-09-22 18:00:00', tags: ['search', 'AI'] },
    { taskId: 'QST-1007', title: 'Write 14 unit test assertions for sanitization layer', description: 'Full branch coverage ensuring malicious characters are escaped.', assignee: 'Ananya Verma', assigneeEmail: 'ananya.dev@company.com', priority: 'P2 - Medium', status: 'Done', xpBounty: 30, createdAt: '2026-09-11 10:00:00', deadline: '2026-09-13 18:00:00', completedAt: '2026-09-12 15:00:00', tags: ['testing'] },
  ] as TaskRecord[],

  team: [
    { email: 'cto@questo.app', name: 'Aditya Kumar', role: 'CTO', title: 'Chief Technology Officer', department: 'Engineering', reportsTo: 'founder@questo.app', totalXp: 15200, level: 17, streakDays: 42, tasksCompleted: 183, deliveryReliability: 97, avatarColor: 'from-indigo-500 to-violet-600', initials: 'AK', joinedAt: '2026-01-01', status: 'Active' },
    { email: 'lead@questo.app', name: 'Priya Patel', role: 'TEAM_LEAD', title: 'Engineering Lead', department: 'Engineering', reportsTo: 'cto@questo.app', totalXp: 8600, level: 13, streakDays: 28, tasksCompleted: 94, deliveryReliability: 94, avatarColor: 'from-cyan-500 to-blue-600', initials: 'PP', joinedAt: '2026-02-15', status: 'Active' },
    { email: 'ananya.dev@company.com', name: 'Ananya Verma', role: 'ENGINEER', title: 'Software Engineer', department: 'Engineering', reportsTo: 'lead@questo.app', totalXp: 4200, level: 9, streakDays: 21, tasksCompleted: 47, deliveryReliability: 92, avatarColor: 'from-purple-500 to-pink-600', initials: 'AV', joinedAt: '2026-03-01', status: 'Active' },
    { email: 'rohan.intern@company.com', name: 'Rohan Sharma', role: 'INTERN', title: 'AI Systems Engineering Intern', department: 'AI Research', reportsTo: 'lead@questo.app', totalXp: 1420, level: 4, streakDays: 14, tasksCompleted: 12, deliveryReliability: 86, avatarColor: 'from-blue-500 to-indigo-600', initials: 'RS', joinedAt: '2026-09-01', status: 'Active' },
    { email: 'dev.intern@company.com', name: 'Devansh Kulkarni', role: 'INTERN', title: 'Infrastructure & Data Intern', department: 'Platform', reportsTo: 'lead@questo.app', totalXp: 980, level: 3, streakDays: 11, tasksCompleted: 8, deliveryReliability: 90, avatarColor: 'from-emerald-500 to-teal-600', initials: 'DK', joinedAt: '2026-09-01', status: 'Active' },
  ],

  leaves: [
    { leaveId: 'LVE-1001', employeeEmail: 'rohan.intern@company.com', employeeName: 'Rohan Sharma', leaveType: 'Exam / Study', startDate: '2026-09-20', endDate: '2026-09-23', daysCount: 4, reason: 'University semester exams — Computer Networks & Distributed Systems', status: 'Pending', streakProtected: false, tasksRescheduled: 0, submittedAt: '2026-09-15 10:00:00' },
    { leaveId: 'LVE-1002', employeeEmail: 'ananya.dev@company.com', employeeName: 'Ananya Verma', leaveType: 'Personal', startDate: '2026-09-25', endDate: '2026-09-25', daysCount: 1, reason: 'Family engagement event', status: 'Approved', approverEmail: 'lead@questo.app', streakProtected: true, tasksRescheduled: 1, submittedAt: '2026-09-14 14:00:00' },
    { leaveId: 'LVE-1003', employeeEmail: 'dev.intern@company.com', employeeName: 'Devansh Kulkarni', leaveType: 'Sick', startDate: '2026-09-16', endDate: '2026-09-16', daysCount: 1, reason: 'Viral fever recovery', status: 'Approved', approverEmail: 'lead@questo.app', streakProtected: true, tasksRescheduled: 0, submittedAt: '2026-09-16 09:00:00' },
  ] as LeaveRecord[],

  meetings: [
    { meetingId: 'MTG-001', title: '1-on-1 CTO Blocker Resolution & Mentorship', attendees: ['cto@questo.app', 'rohan.intern@company.com'], meetLink: 'https://meet.google.com/kvr-nxpw-qtm', scheduledAt: '2026-09-16 15:00:00', duration: 30, type: '1-on-1 Mentorship', agenda: ['1. API gateway quota limit triage & local caching fallback review', '2. Cloudflare tunnel SSL handshake latency mitigation discussion', '3. Week 2 milestone re-scoping and mentor guidance'], createdBy: 'cto@questo.app', status: 'Scheduled' },
    { meetingId: 'MTG-002', title: 'Weekly Engineering Sprint & Retrospective', attendees: ['lead@questo.app', 'ananya.dev@company.com', 'dev.intern@company.com'], meetLink: 'https://meet.google.com/zbw-hfya-vbc', scheduledAt: '2026-09-15 10:00:00', duration: 45, type: 'Sprint Planning', agenda: ['1. Sprint 3 backlog review and quest allocations', '2. Exam leave window capacity adjustments', '3. Code hygiene and CWE-1236 sanitization signoff'], createdBy: 'lead@questo.app', status: 'Completed' },
  ] as MeetingRecord[],

  applicants: [
    { appId: 'APP-1001', name: 'Aarav Patel', email: 'aarav.patel@stanford.edu', role: 'AI Systems Engineering Intern', skills: 'PyTorch, Rust, LangChain, Distributed Eval, CUDA', resumeUrl: 'https://drive.google.com/sample_resume_aarav', decision: 'Selected', feedback: 'Outstanding open-source contribution to vector search benchmarks. Top candidate.', timestamp: '2026-09-12 14:20:00' },
    { appId: 'APP-1002', name: 'Maya Sen', email: 'maya.sen@cmu.edu', role: 'Full-Stack Operations Intern', skills: 'React 19, TypeScript, Tailwind, Google Apps Script, Node.js', resumeUrl: 'https://drive.google.com/sample_resume_maya', decision: 'Pending', feedback: '', timestamp: '2026-09-14 10:15:00' },
    { appId: 'APP-1003', name: 'Vikram Joshi', email: 'vikram.j@berkeley.edu', role: 'Infra & Reliability Engineering', skills: 'Go, Docker, Kubernetes, Terraform, Prometheus, Cloudflare', resumeUrl: 'https://drive.google.com/sample_resume_vikram', decision: 'Pending', feedback: '', timestamp: '2026-09-15 09:40:00' },
  ] as ApplicantRecord[],

  orgs: [
    { id: 'org-questo-primary', name: 'Questo Technologies', slug: 'questo-tech', status: 'ACTIVE', plan: 'Enterprise 2.0', currency: 'USD', memberCount: 24, aiTokensUsed: '1,420,500', createdAt: '2026-08-14', region: 'ap-south-1' },
    { id: 'org-acme-corp', name: 'Acme Systems Corp', slug: 'acme-systems', status: 'ACTIVE', plan: 'Growth Scale', currency: 'USD', memberCount: 8, aiTokensUsed: '342,100', createdAt: '2026-10-02', region: 'us-east-1' },
    { id: 'org-vertex-labs', name: 'Vertex Robotics Labs', slug: 'vertex-robotics', status: 'PROVISIONING', plan: 'Enterprise 2.0', currency: 'USD', memberCount: 15, aiTokensUsed: '84,000', createdAt: '2026-11-20', region: 'eu-central-1' },
  ] as OrganizationRecord[],

  securityLogs: [] as SecurityAuditRecord[],
  pullRequests: [] as PullRequestRecord[],
  processedDeliveries: new Set<string>(),
  integrations: [
    {
      id: 'github',
      name: 'GitHub',
      category: 'Code & CI',
      mode: 'Webhook + ACP Tool',
      acpTool: 'github.fetch_pr_flow',
      webhookPath: '/api/webhooks/github',
      enabled: false,
      target: 'Atofinite5/QuestO',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Auto-updates quests, XP & PR velocity from your real GitHub repositories.',
    },
    {
      id: 'slack',
      name: 'Slack',
      category: 'Messaging',
      mode: 'Webhook + ACP Tool',
      acpTool: 'slack.fetch_channel_signals',
      webhookPath: '/api/integrations/slack/webhook',
      enabled: false,
      target: '',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Pulls real standup messages & blocker alerts from your Slack workspace channels.',
    },
    {
      id: 'mail',
      name: 'Email (SMTP / Gmail)',
      category: 'Email',
      mode: 'ACP Pull + Webhook',
      acpTool: 'mail.fetch_digest_threads',
      webhookPath: '/api/integrations/mail/webhook',
      enabled: false,
      target: '',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Dispatches workspace invites & meeting alerts via SMTP and reads Gmail threads.',
    },
    {
      id: 'calendar',
      name: 'Google Calendar',
      category: 'Scheduling',
      mode: 'ACP Pull + Webhook',
      acpTool: 'calendar.fetch_today_meetings',
      webhookPath: '/api/meetings',
      enabled: false,
      target: 'primary',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Syncs upcoming Google Calendar meetings into QuestO schedule & focus load.',
    },
    {
      id: 'sheets',
      name: 'Google Sheets (GAS)',
      category: 'Spreadsheets',
      mode: 'ACP Pull + Webhook',
      acpTool: 'sheets.sync_status',
      webhookPath: '/api/gas/proxy',
      enabled: false,
      target: '',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Two-way sync with your live Google Apps Script spreadsheet ledger.',
    },
    {
      id: 'n8n',
      name: 'n8n Automation',
      category: 'Automation',
      mode: 'Webhook Dispatcher',
      acpTool: 'n8n.dispatch_automation',
      webhookPath: '/api/integrations/n8n/test',
      enabled: false,
      target: '',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Triggers live n8n workflows when P0 blockers or stale PRs occur.',
    },
  ] as IntegrationConnectorRecord[],
  integrationSignals: [] as IntegrationSignalRecord[],
  workVerifications: {} as Record<string, WorkVerificationRecord>,
  developerGithubAuth: {} as Record<string, DeveloperGithubAuthRecord>,
  integrationSecrets: {} as Partial<
    Record<
      IntegrationProviderId,
      {
        accessToken?: string;
        account?: string;
        smtp?: {
          host: string;
          port: number;
          secure: boolean;
          user: string;
          pass: string;
          from: string;
          fromName?: string;
        };
      }
    >
  >,
  oauthApps: {} as Partial<Record<IntegrationProviderId, { clientId: string; clientSecret: string; appSlug?: string; webhookSecret?: string }>>,
  meetingPolicy: {
    allowMemberMeetings: false,
    updatedBy: 'cto@questo.app',
    updatedAt: '',
  },
};
