export interface StandupRecord {
  updateId: string;
  orgId?: string;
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
  orgId?: string;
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
  orgId?: string;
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
  orgId?: string;
  title: string;
  attendees: string[];
  guests?: string[];
  meetLink: string;
  provider?: string;
  calendarEventUrl?: string;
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

export interface CandidateLink {
  url: string;
  label: string;
  description: string;
}

export interface ApplicantRecord {
  appId: string;
  orgId?: string;
  name: string;
  email: string;
  role: string;
  skills: string;
  resumeUrl: string;
  githubUrl?: string;
  otherLinks?: CandidateLink[];
  decision: ApplicantDecision;
  feedback?: string;
  timestamp: string;
}

export interface OrganizationRecord {
  id: string;
  parentOrgId?: string;
  rootAdminEmail?: string;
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

export type PermissionKey =
  | 'manage_users'
  | 'manage_settings'
  | 'view_analytics'
  | 'access_talent'
  | 'make_hiring_decisions'
  | 'create_roadmaps'
  | 'assign_tasks'
  | 'resolve_blockers'
  | 'approve_leaves'
  | 'manage_meeting_policy';

export interface WorkspaceUserRecord {
  email: string;
  orgId: string;
  name: string;
  position: string;
  department: string;
  role: string;
  permissionGrants: PermissionKey[];
  permissionRevokes: PermissionKey[];
  passwordHash: string;
  mustChangePassword: boolean;
  isCreator?: boolean;
  status: 'Invited' | 'Active' | 'Suspended';
  invitedBy: string;
  invitedAt: string;
  lastLoginAt: string;
}

export interface TeamMemberRecord {
  email: string;
  orgId?: string;
  name: string;
  role: string;
  title: string;
  department: string;
  reportsTo: string;
  totalXp: number;
  level: number;
  streakDays: number;
  tasksCompleted: number;
  deliveryReliability: number;
  avatarColor: string;
  initials: string;
  joinedAt: string;
  status: 'Active' | 'On Leave' | 'Inactive';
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
  orgId?: string;
  ownerEmail?: string;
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
  orgId?: string;
  githubLogin: string;
  accessToken: string;
  avatarUrl?: string;
  repos?: string[];
  defaultRepo?: string;
  eventsIngested?: number;
  connectedAt: string;
}

export interface SlackWorkspaceAuthRecord {
  companyId: string;
  teamId: string;
  teamName: string;
  workspaceUrl?: string;
  accessToken: string;
  authedUserId?: string;
  botUserId?: string;
  connectedByEmail?: string;
  defaultChannelId?: string;
  defaultChannelName?: string;
  channels: Array<{ id: string; name: string; isPrivate?: boolean }>;
  memberCount: number;
  connectedAt: string;
}

export interface WorkspaceSheetsAuthRecord {
  orgId: string;
  account: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  connectedAt: string;
  lastSyncAt: string;
  rowsSynced: number;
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

export type IntegrationProviderId = 'github' | 'slack' | 'teams' | 'mail' | 'calendar' | 'sheets' | 'n8n';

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
  orgId?: string;
  actorEmail?: string;
  provider: IntegrationProviderId;
  kind: 'webhook' | 'acp_pull' | 'blocker_alert';
  title: string;
  summary: string;
  author: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
}

export type OutboxJobStatus = 'pending' | 'queued' | 'processing' | 'retry_scheduled' | 'completed' | 'failed';

export type OutboxJobType =
  | 'verify_task'
  | 'verify_standup'
  | 'ai_async'
  | 'dispatch_email'
  | 'dispatch_slack'
  | 'dispatch_n8n'
  | 'sync_sheets';

export interface JobOutboxRecord {
  id: string;
  orgId: string;
  jobType: OutboxJobType;
  routingKey: string;
  payload: Record<string, unknown>;
  status: OutboxJobStatus;
  idempotencyKey?: string;
  attempts: number;
  maxAttempts: number;
  lastError: string;
  nextRetryAt?: string | null;
  workerId: string;
  result?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface UserDeviceRecord {
  id: string;
  deviceId: string;
  email: string;
  orgId: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  os: string;
  browser: string;
  ipAddress: string;
  location: string;
  signedInAt: string;
  lastActiveAt: string;
  activeSecondsToday: number;
  totalActiveSeconds: number;
  activeDate: string;
  status: 'active' | 'offline' | 'revoked';
  userAgent: string;
  metadata?: Record<string, unknown>;
  updatedAt: string;
}

export const store = {
  eods: [] as StandupRecord[],
  tasks: [] as TaskRecord[],
  team: [] as TeamMemberRecord[],
  workspaceUsers: [] as WorkspaceUserRecord[],
  leaves: [] as LeaveRecord[],
  meetings: [] as MeetingRecord[],
  applicants: [] as ApplicantRecord[],
  orgs: [] as OrganizationRecord[],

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
      id: 'teams',
      name: 'Microsoft Teams',
      category: 'Messaging',
      mode: 'ACP Pull + Webhook',
      acpTool: 'teams.fetch_channels_and_meetings',
      webhookPath: '/api/integrations/teams/webhook',
      enabled: false,
      target: '',
      eventsIngested: 0,
      lastSyncAt: '',
      description: 'Creates live Microsoft Teams meetings & manages workspace team channels from Questo.',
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
  workspaceSlackAuth: {} as Record<string, SlackWorkspaceAuthRecord>,
  workspaceSheetsAuth: {} as Record<string, WorkspaceSheetsAuthRecord>,
  orgIntegrations: {} as Record<
    string,
    Partial<
      Record<
        IntegrationProviderId,
        {
          enabled: boolean;
          target: string;
          connectedAccount?: string;
          eventsIngested: number;
          lastSyncAt: string;
          accessToken?: string;
        }
      >
    >
  >,
  orgManuallyDisconnected: {} as Record<string, Partial<Record<IntegrationProviderId, boolean>>>,
  removedOrgMembers: {} as Record<string, string[]>,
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
    updatedBy: '',
    updatedAt: '',
  },
  jobOutbox: [] as JobOutboxRecord[],
  userDevices: {} as Record<string, UserDeviceRecord>,
};
