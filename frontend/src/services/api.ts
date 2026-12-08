/**
 * Questo Enterprise 2.0 — Microservice API Client
 * File: src/services/api.ts
 *
 * Connects to the standalone Backend Microservice (`VITE_API_BASE_URL`)
 * with automatic localStorage cache synchronization when offline.
 */

import type { PermissionKey, TaskItem, User, UserRole, WorkspaceSummary } from '../types';

export interface HandoverCandidate {
  email: string;
  name: string;
  score: number;
}

export interface HandoverItem {
  taskId: string;
  title: string;
  priority: string;
  status: string;
  deadline: string;
  decision: 'reassign' | 'keep' | 'extend';
  reason: string;
  escalate?: boolean;
  proposed?: HandoverCandidate & { reasons: string[] };
  alternatives: HandoverCandidate[];
  newDeadline?: string;
  originalAssignee: string;
  resolution?: 'reassigned' | 'extended' | 'kept' | 'skipped' | 'reverted';
  resolvedNote?: string;
  appliedTo?: { email: string; name: string };
}

export interface HandoverPlan {
  leaveId: string;
  employeeEmail: string;
  employeeName: string;
  windowStart: string;
  windowEnd: string;
  workdaysOff: number;
  status: 'none' | 'proposed' | 'applied' | 'revoked' | 'reverted';
  items: HandoverItem[];
  conflicts: Array<{ meetingId: string; title: string; scheduledAt: string; organizer: string }>;
  steps: Record<'streak' | 'calendar' | 'handover' | 'notifyTeam' | 'notifyCovers', { status: 'pending' | 'done' | 'skipped' | 'failed'; detail?: string; error?: string }>;
  tasksLeftWithCovers?: number;
}

export interface LeaveRebalanceView {
  plan: HandoverPlan;
  stored: boolean;
  leaveStatus: 'Pending' | 'Approved' | 'Rejected';
  canAssign: boolean;
  config: { handover: 'propose' | 'auto'; notifyChannel: boolean; notifyChannelId: string };
  candidates: Array<{ email: string; name: string; role: string }>;
}

/** taskId -> teammate email to hand it to, "keep" to leave it with the owner, "extend" to move its deadline. */
export type HandoverAssignments = Record<string, string>;

export interface RoadmapMilestoneHealth {
  week: number;
  title: string;
  dueDate: string;
  originalDueDate: string;
  status: 'done' | 'on_track' | 'at_risk' | 'behind';
  tasksTotal: number;
  tasksDone: number;
  tasksOpen: number;
  percentDone: number;
  expectedPercent: number;
  projectedFinish: string | null;
  slipDays: number;
  blockers: string[];
  evidence: string[];
}

export interface RoadmapHealthView {
  asOf: string;
  paceXpPerWorkday: number;
  paceSource: 'observed' | 'planned';
  percentDone: number;
  plannedEnd: string;
  projectedEnd: string | null;
  slipDays: number;
  milestones: RoadmapMilestoneHealth[];
}

export interface RoadmapProposalChange {
  taskId: string;
  title: string;
  field: 'deadline' | 'defer';
  from: string;
  to: string;
  applied?: boolean;
  note?: string;
}

export interface RoadmapProposalView {
  id: string;
  group: string;
  kind: 'slip' | 'cut';
  week: number;
  title: string;
  summary: string;
  evidence: string[];
  recommended?: boolean;
  partial?: boolean;
  dueChanges: Array<{ week: number; from: string; to: string }>;
  changes: RoadmapProposalChange[];
  status: 'open' | 'accepted' | 'rejected' | 'superseded' | 'stale' | 'undone';
  decidedBy?: string;
  decidedAt?: string;
  resultNote?: string;
}

export interface RoadmapReviewView {
  id: string;
  weekOf: string;
  createdAt: string;
  trigger: 'weekly' | 'manual';
  health: RoadmapHealthView;
  proposals: RoadmapProposalView[];
  notes: string[];
  notifyError?: string;
}

export interface TrackedRoadmap {
  id: string;
  title: string;
  objective: string;
  assigneeEmail: string;
  assigneeName: string;
  startDate: string;
  weeks: number;
  status: 'active' | 'completed' | 'archived';
  milestones: Array<{
    week: number;
    title: string;
    deliverables: string[];
    xpBounty: number;
    dueDate: string;
    originalDueDate: string;
    tasks: Array<{ id: string; title: string; description: string; xp: number; taskId: string; deferred?: boolean }>;
  }>;
}

export interface RoadmapSummaryView {
  id: string;
  title: string;
  assigneeName: string;
  status: 'active' | 'completed' | 'archived';
  percentDone: number;
  health: string;
  plannedEnd: string;
  projectedEnd: string | null;
  slipDays: number;
  openProposals: number;
  lastReviewedAt: string | null;
}

export interface RoadmapDetailView {
  roadmap: TrackedRoadmap;
  live: { health: RoadmapHealthView; notes: string[]; noData?: boolean };
  latestReview: RoadmapReviewView | null;
  history: Array<{ id: string; weekOf: string; createdAt: string; trigger: string; worst: string; percentDone: number }>;
  canManage: boolean;
}

export interface RoadmapReviewConfigView {
  enabled: boolean;
  weekday: number;
  time: string;
  notifyChannel: boolean;
}

export type MeetingPriority = 'P0 - Blocker' | 'P1 - High' | 'P2 - Medium' | 'P3 - Low';

export interface MeetingActionItemView {
  id: string;
  title: string;
  description: string;
  ownerHint: string;
  assigneeEmail: string;
  assigneeName: string;
  ownerMatch: 'exact' | 'first-name' | 'speaker' | 'ambiguous' | 'none';
  ownerCandidates: Array<{ email: string; name: string }>;
  priority: MeetingPriority;
  dueDate: string;
  dueHint: string;
  quote: string;
  confidence: 'high' | 'medium' | 'low';
  duplicateOf?: { taskId: string; title: string };
  decision: 'pending' | 'created' | 'skipped';
  taskId?: string;
}

export interface MeetingNoteView {
  id: string;
  title: string;
  meetingId?: string;
  meetingDate: string;
  createdBy: string;
  createdAt: string;
  source: 'audio' | 'transcript' | 'text';
  status: 'transcribing' | 'extracting' | 'review' | 'approved' | 'dismissed' | 'failed';
  stage?: string;
  error?: string;
  transcriptChars: number;
  transcriptPurged?: boolean;
  transcriptMeta?: { durationSeconds?: number; language?: string; confidence?: number; chunks?: number; uncertain?: number; hasSpeakers?: boolean };
  summary: string;
  decisions: string[];
  items: MeetingActionItemView[];
  extractedBy?: string;
  warnings: string[];
  cardSent?: 'slack' | 'email';
  cardError?: string;
  createdTaskIds: string[];
  notifyError?: string;
  approvedBy?: string;
  approvedAt?: string;
  slackCard: boolean;
}

export interface MeetingNotesCapabilities {
  canManage: boolean;
  extraction: 'ai' | 'rules';
  audio: boolean;
  audioReason?: string;
  maxUploadMb: number;
  maxRecordingHours: number;
  maxTranscriptChars: number;
}

export interface MeetingItemEdit {
  id: string;
  include?: boolean;
  title?: string;
  assigneeEmail?: string;
  priority?: MeetingPriority;
  dueDate?: string;
}

export interface MeetingAgendaView {
  date: string;
  durationMinutes: number;
  items: Array<{ kind: string; text: string; minutes: number; refId?: string }>;
  lines: string[];
  leftOut: number;
}

export interface StandupMemberOverride {
  timezone?: string;
  askAt?: string;
  nudgeAt?: string;
}

export interface StandupAgentPerson {
  email: string;
  name: string;
  role: string;
  participant: boolean;
  excluded: boolean;
  inSlack: boolean;
  slackTimezone: string | null;
  timezone: string;
  timezoneSource: 'override' | 'slack' | 'workspace';
  askAt: string;
  nudgeAt: string;
  customTimes: boolean;
  override: StandupMemberOverride;
  localDate: string;
  localTime: string;
  askTimePassedToday: boolean;
  nextAskAt: string | null;
}

export interface StandupAgentConfig {
  orgId: string;
  enabled: boolean;
  askAt: string;
  nudgeAt: string;
  summaryAt: string;
  workdays: number[];
  defaultTimezone: string;
  participants: 'non_leads' | 'all';
  summaryChannelId: string;
  leadEmails: string[];
  excludedEmails: string[];
  memberOverrides: Record<string, StandupMemberOverride>;
  updatedBy: string;
  updatedAt: string;
}

export interface StandupAgentRun {
  key: string;
  email: string;
  name: string;
  localDate: string;
  timezone: string;
  status: 'asked' | 'nudged' | 'submitted' | 'skipped' | 'failed';
  askedAt?: string;
  nudgedAt?: string;
  submittedAt?: string;
  submittedVia?: 'slack' | 'web';
  updateId?: string;
  hasBlocker?: boolean;
  verdict?: string;
  escalatedTo?: string[];
  draftLines: number;
  error?: string;
}

export interface StandupAgentReport {
  asked: string[];
  nudged: string[];
  closedFromWeb: string[];
  failed: Array<{ email: string; error: string }>;
  summary?: { posted: boolean; reason?: string; channel?: boolean; leads?: string[] };
  skippedReason?: string;
}

export interface StandupAgentStatus {
  config: StandupAgentConfig;
  slack: {
    connected: boolean;
    teamName: string;
    defaultChannelId: string;
    defaultChannelName: string;
    channels: Array<{ id: string; name: string; isPrivate?: boolean }>;
    requiredScopes: string[];
    missingScopes?: string[];
  };
  today: string;
  people: StandupAgentPerson[];
  runs: StandupAgentRun[];
  lastSummary: { localDate: string; postedAt: string; submitted: number; expected: number; blockers: number; channelId?: string; dmLeads: string[]; error?: string } | null;
}

export interface WorkspaceUserItem {
  email: string;
  orgId: string;
  name: string;
  position: string;
  department: string;
  role: UserRole;
  isCreator?: boolean;
  permissionGrants: PermissionKey[];
  permissionRevokes: PermissionKey[];
  effectivePermissions: PermissionKey[];
  mustChangePassword: boolean;
  status: 'Invited' | 'Active' | 'Suspended';
  invitedBy: string;
  invitedAt: string;
  lastLoginAt: string;
}

export interface WorkspaceInvitePayload {
  name: string;
  email: string;
  role: UserRole;
  position: string;
  department: string;
  permissionGrants?: PermissionKey[];
  permissionRevokes?: PermissionKey[];
  customNote?: string;
}

export interface WorkspaceInviteResult {
  ok: boolean;
  status: string;
  message?: string;
  user?: WorkspaceUserItem;
  temporaryPassword?: string;
  inviteCode?: string;
  inviteLink?: string;
  emailSent: boolean;
  from?: string;
  emailError?: string;
}

export interface InternEodPayload {
  internName: string;
  internEmail: string;
  tasksCompleted: string;
  challengesOvercome: string;
  blockers: string;
  tomorrowPlan: string;
  sentiment?: string;
  isHardBlocker?: boolean;
}

export interface InternEodItem {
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
  xpAwarded: number | string;
  reviewStatus: string;
  ctoFeedback: string;
}

export type ApplicantStage =
  | 'Application Received'
  | 'Application Reviewed'
  | 'Under Review'
  | 'Offer Extended'
  | 'Rejected'
  | 'Archived';

export type ApplicantDecision = ApplicantStage | 'Pending' | 'Selected';

export interface CandidateLink {
  url: string;
  label: string;
  description: string;
}

export interface ApplicantItem {
  appId: string;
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

export interface RoadmapMilestone {
  week: number;
  title: string;
  deliverables: string[];
  deliverableDetails?: Array<{ title: string; detail: string }>;
  xpBounty: number;
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    xp: number;
  }>;
}

export interface TenantOrgItem {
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

export interface PlatformAuditEvent {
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

export interface SecurityEventInput {
  category: 'AUTH' | 'SECURITY';
  action: string;
  severity?: 'INFO' | 'WARN' | 'CRITICAL';
  actorEmail?: string;
  actorName?: string;
  actorRole?: string;
  companyId?: string;
  route?: string;
  method?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentMetric {
  label: string;
  value: string;
  tone: 'neutral' | 'emerald' | 'amber' | 'rose' | 'indigo';
}

export interface AgentInsight {
  tag: 'BLOCKER' | 'VELOCITY' | 'CAPACITY' | 'HIRING' | 'MEETING' | 'STREAK';
  text: string;
}

export interface AgentProposedAction {
  id: string;
  type: 'acknowledge_blocker' | 'approve_leave' | 'reassign_task' | 'move_task';
  label: string;
  description: string;
  impactNote: string;
  payload: Record<string, string>;
}

export interface AgentResponse {
  provider?: string;
  severity?: 'critical' | 'attention' | 'healthy';
  title: string;
  summary: string;
  metrics?: AgentMetric[];
  insights?: AgentInsight[];
  highlights: string[];
  proposedActions?: AgentProposedAction[];
  followUps?: string[];
  recommendedRoute: string;
  recommendedLabel: string;
}

export interface AiStatus {
  provider: string;
  fallbackProvider?: string;
  model: string;
  isLive: boolean;
  audioProvider?: string;
  audioModel?: string;
  isAudioLive?: boolean;
  capabilities: {
    agentCopilot: boolean;
    standupTriage: boolean;
    roadmapDeconstructor: boolean;
    candidateScreening: boolean;
    leaveImpact: boolean;
    audioTranscription?: boolean;
  };
}

export interface AudioTranscriptionResult {
  text: string;
  provider: string;
  model: string;
  language?: string;
  durationSeconds?: number;
  /** 0–1, duration-weighted Whisper confidence of the kept speech. */
  confidence?: number;
  segmentsTranscribed?: number;
  dropped?: Array<{ start: number; end: number; text: string; reason: string }>;
  uncertain?: Array<{ start: number; end: number; text: string }>;
  corrected?: Array<{ from: string; to: string }>;
}

export interface ParsedResumeResult {
  provider: string;
  name: string;
  email: string;
  phone: string;
  location: string;
  resumeUrl: string;
  githubUrl?: string;
  otherLinks?: CandidateLink[];
  role: string;
  experienceYears: string;
  skills: string[];
  summary: string;
  extractedLength: number;
}

export interface StandupTriageResult {
  provider?: string;
  draftedDirective: string;
  severity: 'P0' | 'P1' | 'Low';
  suggestedAction: string;
}

export interface StandupSynthesisResult {
  provider?: string;
  tasksCompleted: string;
  tomorrowPlan: string;
  blockers: string;
  isHardBlocker: boolean;
  sentiment: 'High Velocity' | 'On Track' | 'Blocked' | 'Overloaded';
  sources: string[];
}

export interface CompetencyScore {
  dimension: string;
  score: number;
  rationale: string;
}

export interface StructuredInterviewQuestion {
  focusArea: string;
  question: string;
  signalToVerify: string;
}

export interface CandidateScreeningResult {
  provider?: string;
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
  interviewQuestions: string[];
  structuredQuestions?: StructuredInterviewQuestion[];
}

export interface LeaveImpactResult {
  provider?: string;
  riskLevel: 'High' | 'Medium' | 'Low';
  recommendation: string;
  impactedTasks: Array<{ taskId: string; title: string; priority: string; status: string }>;
}

export interface BackendHealth {
  status: string;
  service: string;
  environment: string;
  port: number;
  uptimeSeconds: number;
  integrations: {
    supabaseConfigured: boolean;
    supabaseConnected?: boolean;
    supabaseNote?: string;
    gasConfigured: boolean;
    aiConfigured: boolean;
    aiProvider?: string;
    aiFallbackProvider?: string;
    audioConfigured?: boolean;
    audioProvider?: string;
    audioModel?: string;
    githubWebhookConfigured?: boolean;
    slackConfigured?: boolean;
    mailConfigured?: boolean;
    smtpConfigured?: boolean;
    mailProvider?: string;
    mailFrom?: string;
  };
}

export interface BackendSettings {
  webAppUrl: string;
  aiModel?: string;
  useLiveBackend: boolean;
}

export interface GitHubPrItem {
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
  mergedAt?: string;
  timeToFirstReviewHours?: number;
  cycleTimeHours?: number;
  reviewers: string[];
  checksConclusion?: 'success' | 'failure' | 'pending';
}

export interface GitHubMetricsResponse {
  status: string;
  summary: {
    totalPrs: number;
    openPrs: number;
    mergedPrs: number;
    stalePrsCount: number;
    avgCycleTimeHours: number;
    avgTimeToFirstReviewHours: number;
    smallBatchRate: number;
  };
  stalePrs: GitHubPrItem[];
  pullRequests: GitHubPrItem[];
}

export interface GitHubStandupAutofillResponse {
  status: string;
  count: number;
  tasksCompletedDraft: string;
  pullRequests: GitHubPrItem[];
}

export interface TrialScorecardResponse {
  status: string;
  scorecard: {
    trialActive: boolean;
    trialTasksTotal: number;
    trialTasksDone: number;
    prsTracked: number;
    prsMerged: number;
    avgCycleTimeHours: number;
    standupsCount: number;
    readinessScore: number;
    recommendation: string;
  };
}

export interface GitHubDeveloperStatus {
  status: string;
  oauthReady: boolean;
  connected: boolean;
  developerConnected: boolean;
  githubLogin: string;
  avatarUrl?: string;
  defaultRepo: string;
  repos: string[];
}

export interface WorkVerificationReport {
  key: string;
  targetType: 'task' | 'standup';
  targetId: string;
  verdict: 'VERIFIED_DONE' | 'PARTIAL_NEEDS_REVIEW' | 'FAILED_QUALITY' | 'UNVERIFIED';
  score: number;
  codeQualityScore: number;
  requirementMatchPct?: number;
  linkedPrId?: string;
  prUrl?: string;
  prState?: string;
  repo?: string;
  checks: {
    prLinked: boolean;
    prMerged: boolean;
    ciPassed: 'pass' | 'fail' | 'pending' | 'unknown';
    peerApproved: boolean;
    testsIncluded: boolean;
    smallBatch: boolean;
    cleanDiff: boolean;
  };
  findings: string[];
  aiSummary?: string;
  provider?: string;
  verifiedAt: string;
}

export type IntegrationProviderId = 'github' | 'slack' | 'teams' | 'mail' | 'calendar' | 'sheets';

export interface IntegrationConnectorItem {
  id: IntegrationProviderId;
  name: string;
  category: string;
  mode: string;
  acpTool: string;
  webhookPath: string;
  enabled: boolean;
  target: string;
  connectedAccount?: string;
  oauthReady?: boolean;
  hasToken?: boolean;
  publicUrl?: string;
  frontendUrl?: string;
  eventsIngested: number;
  lastSyncAt: string;
  description: string;
}

export interface IntegrationSignalItem {
  id: string;
  provider: IntegrationProviderId;
  kind: 'webhook' | 'acp_pull' | 'blocker_alert';
  title: string;
  summary: string;
  author: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface WorkspaceTeamGroup {
  teamId: string;
  name: string;
  department: string;
  domain?: string;
  leadEmail?: string;
  memberEmails: string[];
  kind: 'track' | 'custom';
  createdAt?: string;
}

export interface IntegrationsOverviewResponse {
  status: string;
  connectors: IntegrationConnectorItem[];
  signals: IntegrationSignalItem[];
  authProviders?: {
    googleAuthReady?: boolean;
    githubReady?: boolean;
    slackReady?: boolean;
    teamsReady?: boolean;
  };
  summary: {
    connectedCount: number;
    totalConnectors: number;
    totalSignalsIngested: number;
    criticalSignals: number;
  };
}

export interface SlackWorkspaceStatus {
  status: string;
  oauthReady: boolean;
  connected: boolean;
  teamId: string;
  teamName: string;
  workspaceUrl?: string;
  defaultChannelName: string;
  channels: Array<{ id: string; name: string; isPrivate?: boolean }>;
  memberCount: number;
  connectedByEmail?: string;
  connectedAt?: string;
  publicUrl?: string;
}

const SETTINGS_KEY = 'questo_backend_settings';
const DEVICE_ID_KEY = 'questo_device_id';
const STORAGE_EOD_KEY = 'questo_eods';
const STORAGE_APPS_KEY = 'questo_applicants';
const STORAGE_TASKS_KEY = 'questo_tasks';
const STORAGE_LEAVES_KEY = 'questo_leaves';
const STORAGE_MEETINGS_KEY = 'questo_meetings';
const STORAGE_TEAM_KEY = 'questo_team';
const STORAGE_ORGS_KEY = 'questo_orgs';

const DEFAULT_EODS: InternEodItem[] = [];
const DEFAULT_APPLICANTS: ApplicantItem[] = [];
const DEFAULT_ORGS: TenantOrgItem[] = [];

export interface UserDeviceSummary {
  id: string;
  deviceId: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  os: string;
  browser: string;
  ipAddress: string;
  location: string;
  signedInAt: string;
  lastActiveAt: string;
  activeHours: number;
  activeMinutesToday: number;
  totalActiveSeconds: number;
  status: 'active' | 'offline' | 'revoked';
  isCurrent?: boolean;
}

export class ApiService {
  public static readonly API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000').replace(/\/$/, '');
  public static readonly DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbzfKfERN-CkVpQkVjJ6lTi8tsZPFULo9MnCz4b2N4gebAgbxsoostzHZ1ahlpkzGcPaQg/exec';
  private static activeOrgId = '';
  private static authToken = '';
  private static actorRole = '';
  private static actorEmail = '';

  public static getOrCreateDeviceId(): string {
    if (typeof window === 'undefined') return 'ssr-device';
    try {
      const existing = localStorage.getItem(DEVICE_ID_KEY);
      if (existing && existing.trim()) return existing.trim();
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `dev-${crypto.randomUUID()}`
          : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(DEVICE_ID_KEY, generated);
      return generated;
    } catch {
      return `dev-ephemeral-${Date.now()}`;
    }
  }

  public static getAuthToken(): string {
    return this.authToken;
  }

  public static setActiveOrgId(orgId?: string | null): void {
    const clean = String(orgId || '').trim();
    this.activeOrgId = !clean || clean === 'questo-global-platform' ? '' : clean;
  }

  public static getActiveOrgId(): string {
    return this.activeOrgId;
  }

  public static setAuthContext(ctx: { token?: string | null; role?: string | null; email?: string | null }): void {
    if (ctx.token !== undefined) this.authToken = String(ctx.token || '').trim();
    if (ctx.role !== undefined) this.actorRole = String(ctx.role || '').trim().toUpperCase();
    if (ctx.email !== undefined) this.actorEmail = String(ctx.email || '').trim().toLowerCase();
  }

  private static scopedKey(key: string): string {
    if (!this.activeOrgId || key === STORAGE_ORGS_KEY || key === SETTINGS_KEY) return key;
    return `${key}::${this.activeOrgId}`;
  }

  private static buildHeaders(extra?: HeadersInit): Record<string, string> {
    const base: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Questo-Device-Id': this.getOrCreateDeviceId(),
    };
    if (this.activeOrgId) {
      base['X-Questo-Org-Id'] = this.activeOrgId;
    }
    if (this.authToken) {
      base.Authorization = `Bearer ${this.authToken}`;
    }
    if (this.actorRole) {
      base['X-Questo-Role'] = this.actorRole;
    }
    if (this.actorEmail) {
      base['X-Questo-Actor'] = this.actorEmail;
    }
    if (extra && !Array.isArray(extra) && !(extra instanceof Headers)) {
      Object.assign(base, extra);
    }
    return base;
  }

  private static notifyIfSessionExpired(status: number, message?: string): void {
    if (status !== 401 || typeof window === 'undefined') return;
    const msg = String(message || '');
    if (this.authToken || /token|session|authenticated/i.test(msg)) {
      window.dispatchEvent(new CustomEvent('questo:session-expired', { detail: { message: msg } }));
    }
  }

  private static async requestJsonStrict<T = any>(
    path: string,
    init?: RequestInit
  ): Promise<{ ok: boolean; status: number; data: T | null; message?: string }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}${path}`, {
        ...init,
        headers: this.buildHeaders(init?.headers),
        signal: init?.signal || AbortSignal.timeout(20000),
      });
      const data = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
      this.notifyIfSessionExpired(res.status, data?.message);
      return {
        ok: res.ok,
        status: res.status,
        data,
        message: data?.message || (!res.ok ? `HTTP ${res.status}` : undefined),
      };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const isTimeout =
        (err instanceof DOMException && err.name === 'TimeoutError') ||
        rawMsg.toLowerCase().includes('timed out');
      return {
        ok: false,
        status: 0,
        data: null,
        message: isTimeout
          ? 'Request timed out — please retry in a moment.'
          : rawMsg || 'Backend service unreachable',
      };
    }
  }

  private static async requestBackend<T = any>(path: string, init?: RequestInit): Promise<T | null> {
    try {
      const res = await fetch(`${this.API_BASE_URL}${path}`, {
        ...init,
        headers: this.buildHeaders(init?.headers),
        signal: init?.signal || AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }

  private static writeLocal(key: string, value: unknown): void {
    try {
      localStorage.setItem(this.scopedKey(key), JSON.stringify(value));
    } catch {
      /* ignore QuotaExceededError / private mode restrictions */
    }
  }

  private static readLocal<T>(key: string, fallback: T[]): T[] {
    const targetKey = this.scopedKey(key);
    try {
      const saved = localStorage.getItem(targetKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { /* ignore */ }
    this.writeLocal(key, fallback);
    return fallback;
  }

  public static getSettings(): BackendSettings {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.geminiKey) {
          delete parsed.geminiKey;
          this.writeLocal(SETTINGS_KEY, parsed);
        }
        if (!parsed.webAppUrl) parsed.webAppUrl = this.DEFAULT_GAS_URL;
        parsed.useLiveBackend = true;
        return parsed;
      } catch { /* ignore */ }
    }
    return {
      webAppUrl: this.DEFAULT_GAS_URL,
      aiModel: 'openai/gpt-oss-120b',
      useLiveBackend: true,
    };
  }

  public static isLiveEnabled(): boolean {
    const s = this.getSettings();
    return Boolean(s.webAppUrl && s.webAppUrl.trim().length > 0);
  }

  public static saveSettings(settings: BackendSettings) {
    const { geminiKey: _legacySecret, ...safeSettings } = settings as BackendSettings & { geminiKey?: string };
    this.writeLocal(SETTINGS_KEY, safeSettings);
  }

  public static async getBackendHealth(): Promise<BackendHealth | null> {
    return this.requestBackend<BackendHealth>('/health');
  }

  public static async testBackendConnection(_url?: string): Promise<{ success: boolean; message: string; version?: string }> {
    const health = await this.getBackendHealth();
    if (health && health.status === 'ok') {
      return {
        success: true,
        message: `Connected to ${health.service} on port ${health.port} ✓`,
        version: '2.0.0',
      };
    }
    return {
      success: false,
      message: `Cannot reach backend microservice at ${this.API_BASE_URL}. Start it with: cd backend && bun run dev`,
    };
  }

  // --- Intern Daily EOD Operations ---
  public static async getRecentEods(scope: 'workspace' | 'network' = 'workspace'): Promise<InternEodItem[]> {
    if (scope === 'network') {
      const net = await this.requestBackend<{ status: string; eods?: InternEodItem[] }>('/api/eods?scope=network');
      return Array.isArray(net?.eods) ? net.eods : [];
    }
    const remote = await this.requestBackend<{ status: string; eods?: InternEodItem[] }>('/api/eods');
    if (remote?.status === 'success' && Array.isArray(remote.eods)) {
      this.writeLocal(STORAGE_EOD_KEY, remote.eods);
      return remote.eods;
    }
    return this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
  }

  public static submitEod = ApiService.submitInternEod;
  public static async submitInternEod(payload: InternEodPayload): Promise<{
    updateId: string;
    sentimentHealth: string;
    extractedRisks: string;
    hasBlocker: boolean;
    suggestedAdvice: string;
    riskLevel: string;
    verification?: WorkVerificationReport;
  }> {
    const remote = await this.requestBackend<{ status: string; result?: any }>('/api/eods', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (remote?.status === 'success' && remote.result) {
      const current = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
      this.writeLocal(STORAGE_EOD_KEY, [remote.result, ...current.filter(x => x.updateId !== remote.result.updateId)]);
      return remote.result;
    }

    const updateId = 'EOD-' + Math.floor(3000 + Math.random() * 7000);
    const nowFormatted = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const blockerText = (payload.blockers || '').trim();
    const hasBlocker =
      Boolean(payload.isHardBlocker) ||
      (blockerText.length > 0 && !['none', 'no', 'nil'].includes(blockerText.toLowerCase()));
    const resolvedBlockers = blockerText || (hasBlocker ? 'P0 Blocker flagged via check-in' : 'None');

    const riskLevel = hasBlocker ? '🔴 High Risk' : '🟢 Low';
    const sentimentMap: Record<string, string> = {
      'High Velocity': '9/10 - High velocity momentum and strong sprint delivery',
      'On Track': '8/10 - Solid sprint progress on active deliverables',
      'Steady Pace': '7/10 - Steady sprint progress on active deliverables',
      Overloaded: '5/10 - High friction / overloaded, needs async technical guidance',
      Struggling: '5/10 - Experiencing friction, needs async technical guidance',
      Blocked: '4/10 - Blocked on external dependency, requires CTO triage',
    };
    const sentimentHealth =
      (payload.sentiment && sentimentMap[payload.sentiment]) ||
      (hasBlocker
        ? '6/10 - Intern made solid progress on tasks but hit critical blocker'
        : '9/10 - Excellent momentum and high velocity completion');
    const extractedRisks = hasBlocker ? `Blocker Detected: ${resolvedBlockers}` : 'None detected';
    const suggestedAdvice = hasBlocker
      ? 'CTO intervention recommended: Unblock dependency or allocate infra quota.'
      : 'Maintain current velocity and milestone pacing.';

    let formattedDone = `📋 TASKS COMPLETED:\n${payload.tasksCompleted}`;
    if (payload.challengesOvercome && payload.challengesOvercome.toLowerCase() !== 'none') {
      formattedDone += `\n\n⚡ CHALLENGES OVERCOME:\n${payload.challengesOvercome}`;
    }

    const newItem: InternEodItem = {
      updateId,
      timestamp: nowFormatted,
      internEmail: payload.internEmail,
      internName: payload.internName || payload.internEmail.split('@')[0],
      doneYesterday: formattedDone,
      plannedToday: payload.tomorrowPlan,
      blockers: payload.blockers || 'None',
      hasBlocker,
      sentimentHealth,
      extractedRisks,
      xpAwarded: 20,
      reviewStatus: hasBlocker ? '🚨 Blocker Escalated' : 'Pending CTO Review',
      ctoFeedback: '',
    };

    const current = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
    this.writeLocal(STORAGE_EOD_KEY, [newItem, ...current]);

    return { updateId, sentimentHealth, extractedRisks, hasBlocker, suggestedAdvice, riskLevel };
  }

  public static async acknowledgeEod(updateId: string, feedback: string): Promise<boolean> {
    await this.requestBackend(`/api/eods/${encodeURIComponent(updateId)}/acknowledge`, {
      method: 'PATCH',
      body: JSON.stringify({ feedback }),
    });

    const list = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
    const item = list.find(x => x.updateId === updateId);
    if (item) {
      item.reviewStatus = '✅ Acknowledged & Unblocked by CTO';
      item.ctoFeedback = feedback || 'Reviewed and unblocked by CTO.';
      this.writeLocal(STORAGE_EOD_KEY, list);
      return true;
    }
    return false;
  }

  public static async simulateStandup(email: string, name: string): Promise<InternEodItem> {
    const remote = await this.requestBackend<{ status: string; result?: InternEodItem }>('/api/eods', {
      method: 'POST',
      body: JSON.stringify({
        internEmail: email,
        internName: name,
        tasksCompleted: '• Shipped containerized microservice harness.\n• Benchmarked ScaNN vector search latency (<45ms).',
        challengesOvercome: '',
        blockers: 'None',
        tomorrowPlan: '• Integrate the bidirectional event pipeline.\n• Sync milestone verification with leadership.',
        replaceExisting: true,
      }),
    });

    const newItem: InternEodItem = remote?.result || {
      updateId: 'EOD-' + Math.floor(3100 + Math.random() * 899),
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
      internEmail: email,
      internName: name,
      doneYesterday: '📋 TASKS COMPLETED:\n• Shipped containerized microservice harness.\n• Benchmarked ScaNN vector search latency (<45ms).',
      plannedToday: '• Integrate the bidirectional event pipeline.\n• Sync milestone verification with leadership.',
      blockers: 'None',
      hasBlocker: false,
      sentimentHealth: '9/10 - High velocity and strong sprint cadence',
      extractedRisks: 'None',
      xpAwarded: 20,
      reviewStatus: '✅ Checked In Today',
      ctoFeedback: '',
    };

    const list = this.readLocal(STORAGE_EOD_KEY, DEFAULT_EODS);
    const updated = [newItem, ...list.filter(x => x.internEmail.toLowerCase() !== email.toLowerCase())];
    this.writeLocal(STORAGE_EOD_KEY, updated);
    return newItem;
  }

  // --- Applicant Pipeline Operations ---
  public static async getApplicants(): Promise<ApplicantItem[]> {
    const remote = await this.requestBackend<{ status: string; applicants?: ApplicantItem[] }>('/api/applicants');
    if (remote?.status === 'success' && Array.isArray(remote.applicants)) {
      this.writeLocal(STORAGE_APPS_KEY, remote.applicants);
      return remote.applicants;
    }
    return this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
  }

  public static async decideApplicant(appId: string, decision: ApplicantDecision, feedback: string): Promise<boolean> {
    await this.requestBackend(`/api/applicants/${encodeURIComponent(appId)}/decision`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, feedback }),
    });
    const list = this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
    const target = list.find(a => a.appId === appId);
    if (target) {
      target.decision = decision;
      target.feedback = feedback;
      this.writeLocal(STORAGE_APPS_KEY, list);
      return true;
    }
    return false;
  }

  public static async submitApplication(app: Partial<ApplicantItem>): Promise<ApplicantItem> {
    const remote = await this.requestBackend<{ status: string; applicant?: ApplicantItem }>('/api/applicants', {
      method: 'POST',
      body: JSON.stringify(app),
    });
    const list = this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
    const newApp: ApplicantItem = remote?.applicant || {
      appId: 'APP-' + Math.floor(1004 + Math.random() * 8000),
      name: app.name || 'Candidate',
      email: app.email || '',
      role: app.role || 'Software Engineering Intern',
      skills: app.skills || '',
      resumeUrl: app.resumeUrl || '',
      githubUrl: app.githubUrl || '',
      otherLinks: Array.isArray(app.otherLinks) ? app.otherLinks : [],
      decision: app.decision || 'Application Received',
      feedback: app.feedback || '',
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
    };
    this.writeLocal(STORAGE_APPS_KEY, [newApp, ...list]);
    return newApp;
  }

  // --- Roadmap Generator ---
  public static async generateRoadmap(workDetails: string, internName: string, weeksCount = 4): Promise<RoadmapMilestone[]> {
    const remote = await this.requestBackend<{ status: string; milestones?: RoadmapMilestone[] }>('/api/ai/roadmap/deconstruct', {
      method: 'POST',
      body: JSON.stringify({ visionText: workDetails, internName, weeksCount }),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.status === 'success' && Array.isArray(remote.milestones)) {
      return remote.milestones;
    }
    return [];
  }

  public static async deconstructRoadmapVision(
    workDetails: string,
    internName: string,
    weeksCount = 4,
    clarifications?: Array<{ question: string; answer: string }>
  ): Promise<{
    ok: boolean;
    needsClarification?: boolean;
    followUpQuestions?: string[];
    milestones: RoadmapMilestone[];
    message?: string;
  }> {
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      const activeOrgId = this.getActiveOrgId();
      if (activeOrgId) headers.set('x-questo-org', activeOrgId);
      if (this.authToken) headers.set('Authorization', `Bearer ${this.authToken}`);
      if (this.actorRole) headers.set('x-questo-role', this.actorRole);
      if (this.actorEmail) headers.set('x-questo-actor', this.actorEmail);
      const res = await fetch(`${this.API_BASE_URL}/api/ai/roadmap/deconstruct`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ visionText: workDetails, internName, weeksCount, clarifications }),
        signal: AbortSignal.timeout(35000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        followUpQuestions?: string[];
        milestones?: RoadmapMilestone[];
        message?: string;
      };
      if (res.ok && json.status === 'needs_clarification' && Array.isArray(json.followUpQuestions)) {
        return {
          ok: false,
          needsClarification: true,
          followUpQuestions: json.followUpQuestions,
          milestones: [],
          message: json.message || 'Please answer a few follow-up questions so tasks are unambiguous.',
        };
      }
      if (!res.ok || json.status !== 'success' || !Array.isArray(json.milestones)) {
        return {
          ok: false,
          milestones: [],
          message: json.message || 'Unable to deconstruct goal. Please provide a clear strategic objective.',
        };
      }
      return { ok: true, milestones: json.milestones };
    } catch {
      return { ok: false, milestones: [], message: 'Could not reach backend to deconstruct vision.' };
    }
  }

  // ── Tasks ─────────────────────────────────────────────────────────────────

  private static normalizeTask(task: import('../types').TaskItem): import('../types').TaskItem {
    const s = task.status as string;
    const mapped: import('../types').TaskItem['status'] =
      s === 'In Progress' || s === 'Ready' || s === 'In Review' || s === 'Done' || s === 'Backlog'
        ? (s as import('../types').TaskItem['status'])
        : s === 'Blocked'
        ? 'Ready'
        : 'Backlog';
    return mapped === task.status ? task : { ...task, status: mapped };
  }

  private static readonly DEFAULT_TASKS: import('../types').TaskItem[] = [];

  public static async getTasks(scope: 'workspace' | 'network' = 'workspace'): Promise<import('../types').TaskItem[]> {
    if (scope === 'network') {
      const net = await this.requestBackend<{ status: string; tasks?: import('../types').TaskItem[] }>('/api/tasks?scope=network');
      return Array.isArray(net?.tasks) ? net.tasks.map((t) => this.normalizeTask(t)) : [];
    }
    const remote = await this.requestBackend<{ status: string; tasks?: import('../types').TaskItem[] }>('/api/tasks');
    if (remote?.status === 'success' && Array.isArray(remote.tasks)) {
      const normalized = remote.tasks.map(t => this.normalizeTask(t));
      this.writeLocal(STORAGE_TASKS_KEY, normalized);
      return normalized;
    }
    return this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS).map(t => this.normalizeTask(t));
  }

  public static async saveTask(task: import('../types').TaskItem): Promise<void> {
    await this.requestBackend('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(task),
    });
    const list = this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
    const idx = list.findIndex(t => t.taskId === task.taskId);
    if (idx >= 0) list[idx] = task;
    else list.unshift(task);
    this.writeLocal(STORAGE_TASKS_KEY, list);
  }

  public static async saveTasksBatch(newTasks: import('../types').TaskItem[]): Promise<void> {
    await this.requestBackend('/api/tasks/batch', {
      method: 'POST',
      body: JSON.stringify({ tasks: newTasks }),
    });
    const list = this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
    for (const task of newTasks) {
      const idx = list.findIndex(t => t.taskId === task.taskId);
      if (idx >= 0) list[idx] = task;
      else list.unshift(task);
    }
    this.writeLocal(STORAGE_TASKS_KEY, list);
  }

  public static async updateTaskStatus(taskId: string, status: import('../types').TaskItem['status']): Promise<{
    task?: import('../types').TaskItem;
    xpAwarded?: number;
    assigneeName?: string;
    verification?: WorkVerificationReport;
  }> {
    const remote = await this.requestBackend<{
      status: string;
      task?: import('../types').TaskItem;
      xpAwarded?: number;
      assigneeName?: string;
      verification?: WorkVerificationReport;
    }>(`/api/tasks/${encodeURIComponent(taskId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });

    const list = this.readLocal(STORAGE_TASKS_KEY, this.DEFAULT_TASKS);
    const task = list.find(t => t.taskId === taskId);
    if (!task) return remote || {};

    const prevStatus = task.status;
    task.status = status;
    if (status === 'Done' && prevStatus !== 'Done') {
      task.completedAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
    } else if (status !== 'Done') {
      task.completedAt = undefined;
    }
    this.writeLocal(STORAGE_TASKS_KEY, list);

    let xpDiff = 0;
    if (status === 'Done' && prevStatus !== 'Done') xpDiff = task.xpBounty;
    else if (prevStatus === 'Done' && status !== 'Done') xpDiff = -task.xpBounty;

    if (xpDiff !== 0) {
      const team = this.readLocal(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
      const member = team.find(
        m => m.email.toLowerCase() === task.assigneeEmail.toLowerCase() || m.name.toLowerCase() === task.assignee.toLowerCase()
      );
      if (member) {
        member.totalXp = Math.max(0, (member.totalXp || 0) + xpDiff);
        if (xpDiff > 0) member.tasksCompleted = (member.tasksCompleted || 0) + 1;
        else member.tasksCompleted = Math.max(0, (member.tasksCompleted || 0) - 1);
        member.level = Math.floor(Math.sqrt(member.totalXp / 50)) + 1;
        this.writeLocal(STORAGE_TEAM_KEY, team);
      }
    }

    return remote?.task
      ? {
          task: remote.task,
          xpAwarded: remote.xpAwarded,
          assigneeName: remote.assigneeName,
          verification: remote.verification,
        }
      : { task, xpAwarded: xpDiff > 0 ? task.xpBounty : undefined, assigneeName: task.assignee };
  }

  // ── Leaves ────────────────────────────────────────────────────────────────

  private static readonly DEFAULT_LEAVES: import('../types').LeaveRequest[] = [];

  public static async getLeaves(): Promise<import('../types').LeaveRequest[]> {
    const remote = await this.requestBackend<{ status: string; leaves?: import('../types').LeaveRequest[] }>('/api/leaves');
    if (remote?.status === 'success' && Array.isArray(remote.leaves)) {
      this.writeLocal(STORAGE_LEAVES_KEY, remote.leaves);
      return remote.leaves;
    }
    return this.readLocal(STORAGE_LEAVES_KEY, this.DEFAULT_LEAVES);
  }

  public static async submitLeave(leave: import('../types').LeaveRequest): Promise<void> {
    await this.requestBackend('/api/leaves', {
      method: 'POST',
      body: JSON.stringify(leave),
    });
    const list = this.readLocal(STORAGE_LEAVES_KEY, this.DEFAULT_LEAVES);
    list.unshift(leave);
    this.writeLocal(STORAGE_LEAVES_KEY, list);
  }

  public static async updateLeaveStatus(leaveId: string, status: 'Approved' | 'Rejected', approverEmail: string): Promise<void> {
    await this.requestBackend(`/api/leaves/${encodeURIComponent(leaveId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, approverEmail }),
    });
    const list = this.readLocal(STORAGE_LEAVES_KEY, this.DEFAULT_LEAVES);
    const item = list.find(l => l.leaveId === leaveId);
    if (item) {
      item.status = status;
      if (status === 'Approved') {
        item.streakProtected = true;
        item.approverEmail = approverEmail;
      }
      this.writeLocal(STORAGE_LEAVES_KEY, list);
    }
  }

  /** Approve or decline. Approving runs the chain (streak, calendar, handover, notices). Errors are returned, never hidden. */
  public static async decideLeave(
    leaveId: string,
    status: 'Approved' | 'Rejected',
    handover?: { assignments: HandoverAssignments }
  ): Promise<{ ok: boolean; status: number; data: { leave?: import('../types').LeaveRequest; changed?: boolean; rebalance?: { summary?: import('../types').LeaveRebalanceSummary; plan?: HandoverPlan } } | null; message?: string }> {
    return this.requestJsonStrict(`/api/leaves/${encodeURIComponent(leaveId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, approverEmail: this.actorEmail || '', ...(handover ? { handover } : {}) }),
      signal: AbortSignal.timeout(60000),
    });
  }

  public static async getLeaveRebalance(leaveId: string) {
    return this.requestJsonStrict<LeaveRebalanceView>(`/api/leaves/${encodeURIComponent(leaveId)}/rebalance`);
  }

  public static async applyLeaveHandover(leaveId: string, assignments: HandoverAssignments) {
    return this.requestJsonStrict<{ plan?: HandoverPlan }>(`/api/leaves/${encodeURIComponent(leaveId)}/rebalance/apply`, {
      method: 'POST',
      body: JSON.stringify({ assignments }),
      signal: AbortSignal.timeout(60000),
    });
  }

  public static async revertLeaveHandover(leaveId: string) {
    return this.requestJsonStrict<{ plan?: HandoverPlan; restored?: number; skipped?: number }>(`/api/leaves/${encodeURIComponent(leaveId)}/rebalance/revert`, {
      method: 'POST',
      body: '{}',
    });
  }

  /** Saves the out-of-office calendar file for an approved leave (for people who do not get the email). */
  public static async downloadLeaveIcs(leaveId: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/leaves/${encodeURIComponent(leaveId)}/ics`, { headers: this.buildHeaders() });
      if (!res.ok) return false;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `out-of-office-${leaveId}.ics`;
      a.click();
      URL.revokeObjectURL(url);
      return true;
    } catch {
      return false;
    }
  }

  // ── Roadmap weekly reviews ────────────────────────────────────────────────
  public static async listRoadmaps() {
    return this.requestJsonStrict<{ roadmaps: RoadmapSummaryView[]; canManage: boolean }>('/api/roadmaps');
  }

  public static async getMeetingNotesCapabilities() {
    return this.requestJsonStrict<MeetingNotesCapabilities>('/api/meeting-notes/capabilities');
  }

  public static async listMeetingNotes() {
    return this.requestJsonStrict<{ notes: MeetingNoteView[] }>('/api/meeting-notes');
  }

  public static async getMeetingNote(id: string) {
    return this.requestJsonStrict<{ note: MeetingNoteView }>(`/api/meeting-notes/${encodeURIComponent(id)}`);
  }

  public static async createMeetingNoteFromText(input: { text: string; title?: string; fileName?: string; meetingId?: string; meetingDate?: string }) {
    return this.requestJsonStrict<{ note: MeetingNoteView }>('/api/meeting-notes', { method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(60000) });
  }

  /** Sends the recording as the request body so the server can stream it to disk instead of holding it in memory. */
  public static async createMeetingNoteFromRecording(file: File, input: { title?: string; meetingId?: string; meetingDate?: string }) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(input)) if (v) q.set(k, v);
    return this.requestJsonStrict<{ note: MeetingNoteView }>(`/api/meeting-notes/audio?${q.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
      signal: AbortSignal.timeout(15 * 60_000),
    });
  }

  public static async approveMeetingNote(id: string, items: MeetingItemEdit[]) {
    return this.requestJsonStrict<{ note: MeetingNoteView; created: Array<{ taskId: string; title: string; assigneeEmail: string }>; skipped: number; already: boolean }>(
      `/api/meeting-notes/${encodeURIComponent(id)}/approve`,
      { method: 'POST', body: JSON.stringify({ items }), signal: AbortSignal.timeout(60000) }
    );
  }

  public static async dismissMeetingNote(id: string) {
    return this.requestJsonStrict<{ note: MeetingNoteView }>(`/api/meeting-notes/${encodeURIComponent(id)}/dismiss`, { method: 'POST' });
  }

  public static async retryMeetingNote(id: string) {
    return this.requestJsonStrict<{ note: MeetingNoteView }>(`/api/meeting-notes/${encodeURIComponent(id)}/retry`, { method: 'POST' });
  }

  public static async deleteMeetingNote(id: string) {
    return this.requestJsonStrict<Record<string, never>>(`/api/meeting-notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  public static async getMeetingAgenda(opts: { meetingId?: string; attendees?: string[]; durationMinutes?: number; date?: string }) {
    const q = new URLSearchParams();
    if (opts.meetingId) q.set('meetingId', opts.meetingId);
    if (opts.attendees?.length) q.set('attendees', opts.attendees.join(','));
    if (opts.durationMinutes) q.set('durationMinutes', String(opts.durationMinutes));
    if (opts.date) q.set('date', opts.date);
    return this.requestJsonStrict<{ agenda: MeetingAgendaView }>(`/api/meeting-notes/agenda?${q.toString()}`);
  }

  public static async getRoadmapDetail(id: string) {
    return this.requestJsonStrict<RoadmapDetailView>(`/api/roadmaps/${encodeURIComponent(id)}`);
  }

  /** Creates the quests and the tracked roadmap together. Nothing is kept in the browser. */
  public static async provisionRoadmap(input: { title: string; objective: string; assigneeEmail: string; milestones: RoadmapMilestone[] }) {
    return this.requestJsonStrict<{ roadmap: TrackedRoadmap; questsCreated: number }>('/api/roadmaps', {
      method: 'POST',
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(60000),
    });
  }

  public static async runRoadmapReview(id: string) {
    return this.requestJsonStrict<RoadmapDetailView & { review: RoadmapReviewView }>(`/api/roadmaps/${encodeURIComponent(id)}/review`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(60000) });
  }

  public static async decideRoadmapProposal(id: string, proposalId: string, action: 'accept' | 'reject' | 'undo') {
    return this.requestJsonStrict<RoadmapDetailView & { already: boolean }>(`/api/roadmaps/${encodeURIComponent(id)}/proposals/${encodeURIComponent(proposalId)}/${action}`, { method: 'POST', body: '{}', signal: AbortSignal.timeout(60000) });
  }

  public static async getRoadmapReviewConfig() {
    return this.requestJsonStrict<{ config: RoadmapReviewConfigView }>('/api/roadmaps/review-config');
  }

  public static async updateRoadmapReviewConfig(patch: Partial<RoadmapReviewConfigView>) {
    return this.requestJsonStrict<{ config: RoadmapReviewConfigView }>('/api/roadmaps/review-config', { method: 'PUT', body: JSON.stringify(patch) });
  }

  // ── Meetings ──────────────────────────────────────────────────────────────

  private static readonly DEFAULT_MEETINGS: import('../types').MeetingItem[] = [];

  public static async getMeetings(): Promise<import('../types').MeetingItem[]> {
    const remote = await this.requestBackend<{ status: string; meetings?: import('../types').MeetingItem[] }>('/api/meetings');
    if (remote?.status === 'success' && Array.isArray(remote.meetings)) {
      this.writeLocal(STORAGE_MEETINGS_KEY, remote.meetings);
      return remote.meetings;
    }
    return this.readLocal(STORAGE_MEETINGS_KEY, this.DEFAULT_MEETINGS);
  }

  public static async getMeetingPolicy(workspaceId?: string): Promise<{
    policy: { allowMemberMeetings: boolean; updatedBy: string; updatedAt: string };
    directory: Array<{ name: string; email: string; role: string }>;
  }> {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
    const remote = await this.requestBackend<{
      status: string;
      policy?: { allowMemberMeetings: boolean; updatedBy: string; updatedAt: string };
      directory?: Array<{ name: string; email: string; role: string }>;
    }>(`/api/meetings/policy${query}`);

    return {
      policy: remote?.policy || { allowMemberMeetings: false, updatedBy: '', updatedAt: '' },
      directory: remote?.directory || [],
    };
  }

  public static async updateMeetingPolicy(
    allowMemberMeetings: boolean,
    actorEmail: string,
    workspaceId?: string
  ): Promise<{ allowMemberMeetings: boolean; updatedBy: string; updatedAt: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/meetings/policy`, {
      method: 'PATCH',
      headers: this.buildHeaders(),
      body: JSON.stringify({ allowMemberMeetings, actorEmail, workspaceId }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.message || `Unable to update meeting policy (HTTP ${res.status})`);
    }
    return data.policy;
  }

  public static async createWorkspace(payload: {
    name: string;
    email: string;
    password: string;
    workspaceName: string;
    role: string;
  }): Promise<{ user: import('../types').User; workspace: import('../types').WorkspaceSummary; token?: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Workspace creation failed (HTTP ${res.status})`);
    return { user: data.user, workspace: data.workspace, token: data.token };
  }

  public static async resolveWorkspaceInvite(
    email: string,
    inviteCode: string
  ): Promise<{
    invited: boolean;
    email?: string;
    name?: string;
    role?: string;
    position?: string;
    companyName?: string;
    workspaceId?: string;
  }> {
    const res = await this.requestJsonStrict<{
      status: string;
      invited?: boolean;
      email?: string;
      name?: string;
      role?: string;
      position?: string;
      companyName?: string;
      workspaceId?: string;
    }>('/api/workspaces/resolve-invite', {
      method: 'POST',
      body: JSON.stringify({ email, inviteCode }),
    });
    if (!res.ok || !res.data?.invited) return { invited: false };
    return {
      invited: true,
      email: res.data.email,
      name: res.data.name,
      role: res.data.role,
      position: res.data.position,
      companyName: res.data.companyName,
      workspaceId: res.data.workspaceId,
    };
  }

  public static async joinWorkspace(payload: {
    inviteCode?: string;
    name?: string;
    email: string;
    password: string;
    role?: string;
  }): Promise<{ user: import('../types').User; workspace: import('../types').WorkspaceSummary; token?: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Unable to join workspace (HTTP ${res.status})`);
    return { user: data.user, workspace: data.workspace, token: data.token };
  }

  public static async loginWorkspaceAccount(payload: {
    email: string;
    password: string;
  }): Promise<{ user: import('../types').User; workspace: import('../types').WorkspaceSummary }> {
    const res = await fetch(`${this.API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Invalid credentials (HTTP ${res.status})`);
    return { user: data.user, workspace: data.workspace };
  }

  public static async getCurrentWorkspace(
    workspaceId: string,
    email: string
  ): Promise<import('../types').WorkspaceSummary | null> {
    const remote = await this.requestBackend<{ status: string; workspace?: import('../types').WorkspaceSummary }>(
      `/api/workspaces/current?workspaceId=${encodeURIComponent(workspaceId)}&email=${encodeURIComponent(email)}`
    );
    return remote?.workspace || null;
  }

  public static async rotateWorkspaceInviteCode(
    workspaceId: string,
    actorEmail: string
  ): Promise<import('../types').WorkspaceSummary> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/${encodeURIComponent(workspaceId)}/invite-code`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify({ actorEmail }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Failed to rotate invite code (HTTP ${res.status})`);
    return data.workspace;
  }

  public static async inviteWorkspaceMember(
    workspaceId: string,
    payload: { actorEmail: string; email: string; name?: string; role: string; customNote?: string; sendEmail?: boolean }
  ): Promise<{
    inviteCode: string;
    inviteLink: string;
    emailSent: boolean;
    from?: string;
    emailError?: string;
    workspace: import('../types').WorkspaceSummary;
  }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/${encodeURIComponent(workspaceId)}/invite`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Failed to send workspace invite (HTTP ${res.status})`);
    return data;
  }

  public static async switchFunctionalRole(
    workspaceId: string,
    actorEmail: string,
    role: 'DEVELOPER' | 'MARKETER' | 'OTHER'
  ): Promise<{ user: import('../types').User; workspace: import('../types').WorkspaceSummary }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/${encodeURIComponent(workspaceId)}/member-role`, {
      method: 'PATCH',
      headers: this.buildHeaders(),
      body: JSON.stringify({ actorEmail, role }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Failed to switch role (HTTP ${res.status})`);
    return { user: data.user, workspace: data.workspace };
  }

  public static async getWorkspaceTeams(workspaceId?: string): Promise<{ domain: string; teams: WorkspaceTeamGroup[] }> {
    if (!workspaceId) return { domain: 'questo.sbs', teams: [] };
    const remote = await this.requestBackend<{ status: string; domain?: string; teams?: WorkspaceTeamGroup[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/teams`
    );
    return {
      domain: remote?.domain || 'questo.sbs',
      teams: Array.isArray(remote?.teams) ? remote.teams : [],
    };
  }

  public static async saveWorkspaceTeam(
    workspaceId: string,
    payload: { actorEmail: string; name: string; department?: string; domain?: string; memberEmails: string[] }
  ): Promise<{ domain: string; team: WorkspaceTeamGroup; teams: WorkspaceTeamGroup[] }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/${encodeURIComponent(workspaceId)}/teams`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Failed to save team (HTTP ${res.status})`);
    return { domain: data.domain, team: data.team, teams: data.teams || [] };
  }

  public static async updateWorkspaceDomain(
    workspaceId: string,
    actorEmail: string,
    domain: string
  ): Promise<{ domain: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/${encodeURIComponent(workspaceId)}/domain`, {
      method: 'PATCH',
      headers: this.buildHeaders(),
      body: JSON.stringify({ actorEmail, domain }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Failed to update domain (HTTP ${res.status})`);
    return { domain: data.domain };
  }

  public static async saveMeeting(
    meeting: import('../types').MeetingItem & {
      workspaceId?: string;
      targetTeams?: string[];
      guestEmails?: string[];
      addToOrganizerCalendar?: boolean;
      preferredProvider?: string;
      customMeetLink?: string;
    }
  ): Promise<
    import('../types').MeetingItem & {
      teamsInvited?: string[];
      guestEmails?: string[];
      emailInvites?: { sent: boolean; from?: string; to?: string[]; error?: string };
    }
  > {
    let remote: {
      status: string;
      meeting?: import('../types').MeetingItem;
      provider?: 'msteams' | 'google-meet' | 'daily' | 'jitsi' | 'custom';
      teamsInvited?: string[];
      guestEmails?: string[];
      calendarEventUrl?: string;
      emailInvites?: { sent: boolean; from?: string; to?: string[]; error?: string };
      message?: string;
    } | null = null;

    try {
      const res = await fetch(`${this.API_BASE_URL}/api/meetings`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(meeting),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        this.notifyIfSessionExpired(res.status, data?.message);
        throw new Error(data?.message || `Meeting request rejected (HTTP ${res.status})`);
      }
      remote = data;
    } catch (err) {
      if (err instanceof Error && !err.message.includes('Failed to fetch') && err.name !== 'TimeoutError') {
        throw err;
      }
    }

    const finalMeeting: import('../types').MeetingItem & {
      teamsInvited?: string[];
      guestEmails?: string[];
      emailInvites?: { sent: boolean; from?: string; to?: string[]; error?: string };
    } = remote?.meeting
      ? {
          ...remote.meeting,
          provider: remote.provider || meeting.provider,
          teamsInvited: remote.teamsInvited,
          guestEmails: remote.guestEmails,
          calendarEventUrl: remote.calendarEventUrl || meeting.calendarEventUrl,
          emailInvites: remote.emailInvites,
        }
      : {
          ...meeting,
          provider: meeting.provider || 'jitsi',
          meetLink:
            meeting.meetLink ||
            `https://meet.ffmuc.net/Questo${meeting.meetingId}${Math.random().toString(36).slice(2, 8)}#config.prejoinPageEnabled=true&config.disableDeepLinking=true`,
        };

    const list = this.readLocal(STORAGE_MEETINGS_KEY, this.DEFAULT_MEETINGS);
    list.unshift(finalMeeting);
    this.writeLocal(STORAGE_MEETINGS_KEY, list);
    return finalMeeting;
  }

  public static async updateMeeting(
    meetingId: string,
    payload: { title: string; actorEmail: string; workspaceId?: string }
  ): Promise<import('../types').MeetingItem> {
    const res = await fetch(`${this.API_BASE_URL}/api/meetings/${encodeURIComponent(meetingId)}`, {
      method: 'PATCH',
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      this.notifyIfSessionExpired(res.status, data?.message);
      throw new Error(data?.message || `Could not rename meeting (HTTP ${res.status})`);
    }
    const list = this.readLocal(STORAGE_MEETINGS_KEY, this.DEFAULT_MEETINGS).map((m) =>
      m.meetingId === meetingId ? { ...m, title: data.meeting?.title || payload.title } : m
    );
    this.writeLocal(STORAGE_MEETINGS_KEY, list);
    return data.meeting;
  }

  public static async sendMeetingInvite(
    meetingId: string,
    recipientEmail: string,
    actorEmail: string,
    workspaceId?: string
  ): Promise<{
    status: string;
    meeting?: import('../types').MeetingItem;
    isGuest?: boolean;
    emailInvites?: { sent: boolean; from?: string; to?: string[]; error?: string };
  }> {
    const res = await fetch(`${this.API_BASE_URL}/api/meetings/${encodeURIComponent(meetingId)}/invite`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify({ recipientEmail, actorEmail, workspaceId }),
      signal: AbortSignal.timeout(12000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      this.notifyIfSessionExpired(res.status, data?.message);
      throw new Error(data?.message || `Invite failed (HTTP ${res.status})`);
    }
    return data;
  }

  public static async sendInvite(payload: {
    name: string;
    email: string;
    role: string;
    department?: string;
    customNote?: string;
    sendEmail?: boolean;
    actorRole?: string;
    actorEmail?: string;
  }): Promise<{
    status: string;
    emailSent: boolean;
    from?: string;
    emailError?: string;
    member?: import('../types').TeamMember;
  }> {
    try {
      const endpoint = payload.sendEmail === false ? '/api/team' : '/api/mail/invite';
      const res = await fetch(`${this.API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { status: 'error', emailSent: false, emailError: data?.message || `HTTP ${res.status}` };
      }
      if (data?.member) {
        const list = this.readLocal<import('../types').TeamMember>(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
        const idx = list.findIndex((m) => m.email.toLowerCase() === data.member.email.toLowerCase());
        if (idx >= 0) list[idx] = data.member;
        else list.push(data.member);
        this.writeLocal(STORAGE_TEAM_KEY, list);
      }
      return data;
    } catch (err) {
      return {
        status: 'error',
        emailSent: false,
        emailError: err instanceof Error ? err.message : 'Backend unreachable',
      };
    }
  }

  public static async updateTeamMemberRole(
    email: string,
    role: string,
    actor?: { actorRole?: string; actorEmail?: string }
  ): Promise<{ success: boolean; member?: import('../types').TeamMember; message?: string }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/team/${encodeURIComponent(email)}/role`, {
        method: 'PATCH',
        headers: this.buildHeaders(),
        body: JSON.stringify({ role, ...(actor || {}) }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { success: false, message: data?.message || `HTTP ${res.status}` };
      }
      if (data?.member) {
        const list = this.readLocal<import('../types').TeamMember>(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
        this.writeLocal(
          STORAGE_TEAM_KEY,
          list.map((m) => (m.email.toLowerCase() === email.toLowerCase() ? data.member : m))
        );
      }
      return { success: true, member: data?.member };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Backend unreachable' };
    }
  }

  public static async removeTeamMember(
    email: string,
    actor?: { actorRole?: string; actorEmail?: string }
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/team/${encodeURIComponent(email)}`, {
        method: 'DELETE',
        headers: this.buildHeaders(),
        body: JSON.stringify(actor || {}),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return { success: false, message: data?.message || `HTTP ${res.status}` };
      }
      const list = this.readLocal<import('../types').TeamMember>(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
      this.writeLocal(
        STORAGE_TEAM_KEY,
        list.filter((m) => m.email.toLowerCase() !== email.toLowerCase())
      );
      return { success: true };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Backend unreachable' };
    }
  }

  // ── Team ──────────────────────────────────────────────────────────────────

  private static readonly DEFAULT_TEAM: import('../types').TeamMember[] = [];

  public static async getTeam(scope: 'workspace' | 'network' = 'workspace'): Promise<import('../types').TeamMember[]> {
    if (scope === 'network') {
      const net = await this.requestBackend<{ status: string; team?: import('../types').TeamMember[] }>('/api/team?scope=network');
      return Array.isArray(net?.team) ? net.team : [];
    }
    const remote = await this.requestBackend<{ status: string; team?: import('../types').TeamMember[] }>('/api/team');
    if (remote?.status === 'success' && Array.isArray(remote.team)) {
      this.writeLocal(STORAGE_TEAM_KEY, remote.team);
      return remote.team;
    }
    return this.readLocal(STORAGE_TEAM_KEY, this.DEFAULT_TEAM);
  }

  // ── Company Pulse & HR Mail (Hierarchy only; the backend checks the session) ──

  public static async getCompanyPulse(
    scope: 'workspace' | 'network' = 'workspace'
  ): Promise<{ pulse?: import('../types/company').CompanyPulse; message?: string; status: number }> {
    const r = await this.requestJsonStrict<{ pulse: import('../types/company').CompanyPulse }>(`/api/company/pulse${scope === 'network' ? '?scope=network' : ''}`, {
      signal: AbortSignal.timeout(20000),
    });
    return { pulse: r.ok ? r.data?.pulse : undefined, message: r.message, status: r.status };
  }

  // ── Connected workspaces (Creator-managed) ──

  public static async getWorkspaceConnections(workspaceId: string): Promise<import('../types/company').WorkspaceConnectionItem[]> {
    const r = await this.requestJsonStrict<{ connections: import('../types/company').WorkspaceConnectionItem[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/connections`
    );
    return r.ok ? r.data?.connections || [] : [];
  }

  private static async connectionCall(
    path: string,
    method: 'POST' | 'DELETE',
    body?: unknown
  ): Promise<{ connections: import('../types/company').WorkspaceConnectionItem[]; connection?: string; partner?: string }> {
    const r = await this.requestJsonStrict<{ connections: import('../types/company').WorkspaceConnectionItem[]; connection?: string; partner?: string }>(path, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!r.ok || !r.data) throw new Error(r.message || 'Request failed');
    return r.data;
  }

  public static requestWorkspaceConnection(workspaceId: string, target: string, note?: string) {
    return this.connectionCall(`/api/workspaces/${encodeURIComponent(workspaceId)}/connections`, 'POST', { target, note });
  }

  public static respondWorkspaceConnection(workspaceId: string, partnerId: string, accept: boolean) {
    return this.connectionCall(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/connections/${encodeURIComponent(partnerId)}/respond`,
      'POST',
      { accept }
    );
  }

  public static removeWorkspaceConnection(workspaceId: string, partnerId: string) {
    return this.connectionCall(`/api/workspaces/${encodeURIComponent(workspaceId)}/connections/${encodeURIComponent(partnerId)}`, 'DELETE');
  }

  public static async polishHrMail(payload: {
    draft: string;
    subject?: string;
    recipientName?: string;
  }): Promise<{ subject: string; body: string; notes: string[]; provider: string; removed?: Array<{ sentence: string; claims: string[] }> }> {
    const r = await this.requestJsonStrict<{ subject: string; body: string; notes: string[]; provider: string; removed?: Array<{ sentence: string; claims: string[] }> }>('/api/hr-mail/polish', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok || !r.data) throw new Error(r.message || 'Could not rewrite the email');
    return r.data;
  }

  /** Drafts a mail from the dictation plus this workspace's own records; every fact is checked against them. */
  public static async composeHrMail(payload: {
    draft: string;
    subject?: string;
    to: string[];
  }): Promise<import('../types/company').GroundedMail> {
    const r = await this.requestJsonStrict<import('../types/company').GroundedMail>('/api/hr-mail/compose', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok || !r.data) throw new Error(r.message || 'Could not draft the email');
    return r.data;
  }

  public static async sendHrMail(payload: {
    to: string[];
    cc: string[];
    bcc: string[];
    subject: string;
    body: string;
    attachments: Array<{ filename: string; contentType: string; data: string }>;
  }): Promise<{ mail: import('../types/company').HrSentMail; from: string }> {
    const r = await this.requestJsonStrict<{ mail: import('../types/company').HrSentMail; from: string }>('/api/hr-mail/send', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok || !r.data) throw new Error(r.message || 'The email was not sent');
    return r.data;
  }

  public static async getHrSentMail(): Promise<{
    items: import('../types/company').HrSentMail[];
    mailer?: { configured: boolean; provider: string; sender: string };
  }> {
    const r = await this.requestJsonStrict<{
      items: import('../types/company').HrSentMail[];
      mailer: { configured: boolean; provider: string; sender: string };
    }>('/api/hr-mail/sent');
    return { items: r.data?.items || [], mailer: r.data?.mailer };
  }

  public static async getHrInboxMail(limit = 30): Promise<{
    configured: boolean;
    address: string;
    unreadCount: number;
    items: import('../types/company').HrReceivedMail[];
    error?: string;
  }> {
    const r = await this.requestJsonStrict<{
      configured: boolean;
      address: string;
      unreadCount: number;
      items: import('../types/company').HrReceivedMail[];
    }>(`/api/hr-mail/inbox?limit=${encodeURIComponent(String(limit))}`, {
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok || !r.data) {
      return { configured: false, address: '', unreadCount: 0, items: [], error: r.message || 'Could not load inbox' };
    }
    return {
      configured: Boolean(r.data.configured),
      address: r.data.address || '',
      unreadCount: Number(r.data.unreadCount) || 0,
      items: r.data.items || [],
    };
  }

  public static async getHrInboxMessageBody(uid: string): Promise<{ text: string; html?: string }> {
    const r = await this.requestJsonStrict<{ uid: string; text: string; html?: string }>(
      `/api/hr-mail/inbox/${encodeURIComponent(uid)}`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (!r.ok || !r.data) throw new Error(r.message || 'Could not load email body');
    return {
      text: r.data.text || '',
      html: typeof r.data.html === 'string' && r.data.html.trim() ? r.data.html : undefined,
    };
  }

  // ── Enterprise User Management & Auth (IAM / RBAC) ────────────────────────

  public static async loginWithWorkspaceCredentials(
    email: string,
    password: string
  ): Promise<{ ok: boolean; status: number; token?: string; user?: User; workspace?: import('../types').WorkspaceSummary; message?: string }> {
    const res = await this.requestJsonStrict<{ status: string; token?: string; user?: User; workspace?: import('../types').WorkspaceSummary; message?: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }
    );
    return {
      ok: res.ok && Boolean(res.data?.user),
      status: res.status,
      token: res.data?.token,
      user: res.data?.user,
      workspace: res.data?.workspace,
      message: res.message,
    };
  }

  public static async changeWorkspacePassword(payload: {
    email: string;
    currentPassword?: string;
    newPassword: string;
  }): Promise<{ ok: boolean; message?: string; user?: WorkspaceUserItem }> {
    const res = await this.requestJsonStrict<{ status: string; user?: WorkspaceUserItem; message?: string }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return { ok: res.ok, message: res.message, user: res.data?.user };
  }

  public static async getWorkspaceUsers(): Promise<{
    ok: boolean;
    users: WorkspaceUserItem[];
    auditEvents: PlatformAuditEvent[];
    message?: string;
  }> {
    const res = await this.requestJsonStrict<{
      status: string;
      users?: WorkspaceUserItem[];
      auditEvents?: PlatformAuditEvent[];
      message?: string;
    }>('/api/users');
    return {
      ok: res.ok,
      users: Array.isArray(res.data?.users) ? res.data.users : [],
      auditEvents: Array.isArray(res.data?.auditEvents) ? res.data.auditEvents : [],
      message: res.message,
    };
  }

  public static async inviteWorkspaceUser(payload: WorkspaceInvitePayload): Promise<WorkspaceInviteResult> {
    const res = await this.requestJsonStrict<{
      status: string;
      user?: WorkspaceUserItem;
      temporaryPassword?: string;
      inviteCode?: string;
      inviteLink?: string;
      emailSent?: boolean;
      from?: string;
      emailError?: string;
      message?: string;
    }>('/api/users/invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      ok: res.ok,
      status: res.data?.status || (res.ok ? 'success' : 'error'),
      message: res.message,
      user: res.data?.user,
      temporaryPassword: res.data?.temporaryPassword,
      inviteCode: res.data?.inviteCode,
      inviteLink: res.data?.inviteLink,
      emailSent: Boolean(res.data?.emailSent),
      from: res.data?.from,
      emailError: res.data?.emailError,
    };
  }

  public static async updateWorkspaceUserPermissions(
    email: string,
    payload: {
      role?: UserRole;
      position?: string;
      department?: string;
      permissionGrants?: PermissionKey[];
      permissionRevokes?: PermissionKey[];
    }
  ): Promise<{ ok: boolean; user?: WorkspaceUserItem; message?: string }> {
    const res = await this.requestJsonStrict<{ status: string; user?: WorkspaceUserItem; message?: string }>(
      `/api/users/${encodeURIComponent(email)}/permissions`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return { ok: res.ok, user: res.data?.user, message: res.message };
  }

  public static async updateWorkspaceUserStatus(
    email: string,
    status: 'Active' | 'Suspended'
  ): Promise<{ ok: boolean; user?: WorkspaceUserItem; message?: string }> {
    const res = await this.requestJsonStrict<{ status: string; user?: WorkspaceUserItem; message?: string }>(
      `/api/users/${encodeURIComponent(email)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
    return { ok: res.ok, user: res.data?.user, message: res.message };
  }

  public static async resetWorkspaceUserCredentials(email: string): Promise<WorkspaceInviteResult> {
    const res = await this.requestJsonStrict<{
      status: string;
      user?: WorkspaceUserItem;
      temporaryPassword?: string;
      inviteCode?: string;
      inviteLink?: string;
      emailSent?: boolean;
      from?: string;
      emailError?: string;
      message?: string;
    }>(`/api/users/${encodeURIComponent(email)}/reset-credentials`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return {
      ok: res.ok,
      status: res.data?.status || (res.ok ? 'success' : 'error'),
      message: res.message,
      user: res.data?.user,
      temporaryPassword: res.data?.temporaryPassword,
      inviteCode: res.data?.inviteCode,
      inviteLink: res.data?.inviteLink,
      emailSent: Boolean(res.data?.emailSent),
      from: res.data?.from,
      emailError: res.data?.emailError,
    };
  }

  public static async removeWorkspaceUser(email: string): Promise<{ ok: boolean; message?: string }> {
    const res = await this.requestJsonStrict<{ status: string; message?: string }>(
      `/api/users/${encodeURIComponent(email)}`,
      { method: 'DELETE' }
    );
    return { ok: res.ok, message: res.message };
  }

  // ── Platform Organizations ────────────────────────────────────────────────

  public static async getOrganizations(): Promise<TenantOrgItem[]> {
    const delays = [0, 600, 1200];
    for (let i = 0; i < delays.length; i += 1) {
      if (delays[i] > 0) await new Promise((r) => setTimeout(r, delays[i]));
      const remote = await this.requestBackend<{ status: string; orgs?: TenantOrgItem[] }>('/api/orgs', {
        signal: AbortSignal.timeout(15000),
      });
      if (remote?.status === 'success' && Array.isArray(remote.orgs)) {
        if (remote.orgs.length > 0) {
          this.writeLocal(STORAGE_ORGS_KEY, remote.orgs);
        }
        return remote.orgs;
      }
    }
    return this.readLocal(STORAGE_ORGS_KEY, DEFAULT_ORGS);
  }

  public static async getOrganizationMembersForImpersonation(orgId: string): Promise<Array<{
    email: string;
    name: string;
    role: string;
    position: string;
    department: string;
    status: string;
    isCreator: boolean;
    permissions: PermissionKey[];
  }>> {
    if (!orgId) return [];
    const res = await this.requestJsonStrict<{
      status: string;
      members?: Array<{
        email: string;
        name: string;
        role: string;
        position: string;
        department: string;
        status: string;
        isCreator: boolean;
        permissions: PermissionKey[];
      }>;
    }>(`/api/orgs/${encodeURIComponent(orgId)}/members`);
    return res.ok && Array.isArray(res.data?.members) ? res.data.members : [];
  }

  public static async getOrganizationOverview(orgId: string): Promise<{
    ok: boolean;
    message?: string;
    organization?: TenantOrgItem;
    workspaceDetails?: {
      workspaceId: string;
      domain: string;
      inviteCode: string;
      ownerEmail: string;
      ownerRole: string;
      teamsCount: number;
      pendingInvitesCount: number;
      connectionsCount: number;
    } | null;
    usage?: {
      totalMembers: number;
      identifiedMembers: number;
      activeMembers: number;
      invitedMembers: number;
      suspendedMembers: number;
      pendingPasswordRotations: number;
      hierarchyCount: number;
      contributorCount: number;
      roleBreakdown: Record<string, number>;
      seatLimit: number;
      seatUtilizationPct: number;
      monthlyPriceUsd: number;
      aiTokensUsed: string;
      totalLogins: number;
      totalHoursLogged: number;
      onlineMembersCount?: number;
      totalActiveDevices?: number;
      totalTrackedDevices?: number;
      idleCutoffMinutes?: number;
      activeMembersLast7d: number;
      totalAppEvents: number;
      moduleAdoption: {
        questsCreated: number;
        standupsSubmitted: number;
        meetingsHosted: number;
        leavesRequested: number;
        candidatesTracked: number;
        auditEventsRecorded: number;
      };
    };
    recommendations?: Array<{ severity: 'info' | 'warn'; title: string; detail: string }>;
    members?: Array<{
      email: string;
      name: string;
      role: string;
      position: string;
      department: string;
      status: string;
      isCreator: boolean;
      permissions: PermissionKey[];
      permissionsCount: number;
      joinedAt: string;
      lastLoginAt: string;
      lastActiveAt: string;
      lastInputAt?: string;
      activeLast7d: boolean;
      mustChangePassword: boolean;
      loginCount: number;
      activeDays: number;
      eventsCount: number;
      hoursLogged: number;
      isOnline?: boolean;
      activeDeviceCount?: number;
      offlineDeviceCount?: number;
      totalDeviceCount?: number;
      devices?: UserDeviceSummary[];
    }>;
    recentUsageEvents?: Array<{
      id: string;
      createdAt: string;
      category: string;
      action: string;
      severity: string;
      actorEmail: string;
      actorRole: string;
      method: string;
    }>;
  }> {
    const res = await this.requestJsonStrict<any>(`/api/orgs/${encodeURIComponent(orgId)}/overview`);
    if (!res.ok || !res.data?.organization) {
      return { ok: false, message: res.message || 'Could not load organization overview.' };
    }
    return { ok: true, ...res.data };
  }

  public static async createOrganization(
    name: string,
    plan: TenantOrgItem['plan'],
    region = 'us-east-1',
    rootAdminEmail?: string
  ): Promise<TenantOrgItem> {
    const remote = await this.requestBackend<{ status: string; org?: TenantOrgItem }>('/api/orgs', {
      method: 'POST',
      body: JSON.stringify({ name, plan, region, rootAdminEmail: rootAdminEmail?.trim() || undefined }),
    });
    const newOrg: TenantOrgItem = remote?.org || {
      id: `org-${Date.now()}`,
      parentOrgId: 'questo-global-platform',
      rootAdminEmail: rootAdminEmail?.trim() || '',
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
      status: 'ACTIVE',
      plan,
      currency: 'USD',
      memberCount: 1,
      aiTokensUsed: '0',
      createdAt: new Date().toISOString().split('T')[0],
      region,
    };
    const list = this.readLocal(STORAGE_ORGS_KEY, DEFAULT_ORGS);
    this.writeLocal(STORAGE_ORGS_KEY, [newOrg, ...list]);
    return newOrg;
  }

  public static async updateOrganization(
    orgId: string,
    patch: Partial<Pick<TenantOrgItem, 'plan' | 'status' | 'memberCount'>>
  ): Promise<TenantOrgItem | null> {
    const remote = await this.requestBackend<{ status: string; org?: TenantOrgItem }>(
      `/api/orgs/${encodeURIComponent(orgId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
    if (!remote?.org) return null;
    const list = this.readLocal(STORAGE_ORGS_KEY, DEFAULT_ORGS);
    const updatedList = list.map((o) => (o.id === orgId ? { ...o, ...remote.org } : o));
    this.writeLocal(STORAGE_ORGS_KEY, updatedList);
    return remote.org;
  }

  public static async recordSecurityEvent(event: SecurityEventInput): Promise<void> {
    try {
      const payload = JSON.stringify({
        ...event,
        route: event.route || (typeof window !== 'undefined' ? window.location.pathname : '/'),
        metadata: {
          ...(event.metadata || {}),
          platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
          viewport:
            typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
        },
      });
      await fetch(`${this.API_BASE_URL}/api/security/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      // Security telemetry must never block UI flows if offline
    }
  }

  public static async getPlatformAuditLogs(): Promise<PlatformAuditEvent[]> {
    const first = await this.requestBackend<{ status: string; events?: PlatformAuditEvent[] }>(
      '/api/platform/audit'
    );
    if (first?.status === 'success' && Array.isArray(first.events)) {
      return first.events;
    }
    // Retry once cleanly in case backend hot-reload was briefly mid-restart
    await new Promise((r) => setTimeout(r, 600));
    const retry = await this.requestBackend<{ status: string; events?: PlatformAuditEvent[] }>(
      '/api/platform/audit'
    );
    if (retry?.status === 'success' && Array.isArray(retry.events)) {
      return retry.events;
    }
    return [];
  }

  // ── Sentinel Agent & AI Provisions ────────────────────────────────────────

  public static async getAiStatus(): Promise<AiStatus | null> {
    return this.requestBackend<AiStatus>('/api/ai/status');
  }

  public static async runAgentPrompt(
    prompt: string,
    context?:
      | string
      | {
          role?: string;
          userName?: string;
          userEmail?: string;
          currentRoute?: string;
          history?: Array<{ prompt: string; title: string; summary: string }>;
        }
  ): Promise<AgentResponse> {
    const bodyPayload =
      typeof context === 'string'
        ? { prompt, role: context }
        : { prompt, ...(context || {}) };

    const remote = await this.requestBackend<AgentResponse & { status: string }>('/api/ai/agent', {
      method: 'POST',
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(35000),
    });
    if (remote && remote.summary) {
      return remote;
    }
    return {
      provider: 'local-fallback',
      severity: 'attention',
      title: 'Questo Sentinel Local Brief',
      summary: 'Backend microservice is unreachable; verify backend health before running automated operations.',
      highlights: ['Ensure the backend microservice is running to inspect live telemetry & execute actions.'],
      recommendedRoute: '/app/standups',
      recommendedLabel: 'Open Daily Standups',
    };
  }

  public static async executeAgentAction(payload: {
    actionType: AgentProposedAction['type'];
    role?: string;
    actorEmail?: string;
    payload: Record<string, string>;
  }): Promise<{ status: string; message: string; executedAt?: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/ai/agent/execute`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      status?: string;
      message?: string;
      executedAt?: string;
    };
    if (!res.ok || json.status !== 'success') {
      throw new Error(json.message || `Action failed (HTTP ${res.status})`);
    }
    return {
      status: json.status,
      message: json.message || 'Action completed',
      executedAt: json.executedAt,
    };
  }

  public static async draftStandupDirective(eod: {
    internName: string;
    blockers: string;
    doneYesterday: string;
    plannedToday: string;
  }): Promise<StandupTriageResult> {
    const remote = await this.requestBackend<StandupTriageResult & { status: string }>('/api/ai/standup/triage', {
      method: 'POST',
      body: JSON.stringify(eod),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.draftedDirective) return remote;
    return {
      provider: 'local-fallback',
      draftedDirective: `Could not reach the triage service. Talk to ${eod.internName} about the blocker and assign an owner.`,
      severity: eod.blockers && eod.blockers.toLowerCase() !== 'none' ? 'P0' : 'Low',
      suggestedAction: 'Post directive and notify engineer',
    };
  }

  public static async screenCandidate(applicant: {
    name: string;
    role: string;
    skills: string;
    feedback?: string;
  }): Promise<CandidateScreeningResult> {
    const remote = await this.requestBackend<CandidateScreeningResult & { status: string }>('/api/ai/talent/screen', {
      method: 'POST',
      body: JSON.stringify(applicant),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.summary) return remote;
    const primarySkill = applicant.skills.split(',')[0]?.trim() || 'your core stack';
    return {
      provider: 'local-fallback',
      fitScore: 84,
      hireBar: 'Hire',
      recommendation: 'Proceed to Technical Screen',
      summary: `${applicant.name} aligns well with ${applicant.role} requirements based on ${applicant.skills}. While stated stack breadth is encouraging, production reliability ownership and scale trade-offs remain unproven on paper.`,
      keyPoints: [
        `Primary alignment anchored in ${primarySkill} and adjacent tooling.`,
        `Stack maps well to day-one velocity for ${applicant.role}.`,
        'Requires live verification of debugging rigor and operational ownership.',
      ],
      critique: [
        `No quantified scale metrics or production SLA evidence tied to ${primarySkill}.`,
        'Depth of independent architecture ownership vs guided team delivery is unclear.',
        'End-to-end observability, testing, and failure recovery discipline must be probed.',
      ],
      conclusion: `Lean Hire / Advance to Screen: Proceed with a targeted 45-minute systems & debugging loop. Clear for committee only if candidate shows concrete root-cause analysis and production trade-off clarity.`,
      competencies: [
        { dimension: 'Technical Depth', score: 86, rationale: `Strong foundation in ${primarySkill}.` },
        { dimension: 'Systems & Scale', score: 80, rationale: 'Verify latency & fault-tolerance patterns.' },
        { dimension: 'Role Alignment', score: 85, rationale: `Aligned with ${applicant.role}.` },
        { dimension: 'Ownership Signal', score: 82, rationale: 'Explore end-to-end project ownership.' },
      ],
      strengths: [applicant.skills, 'Strong technical foundation', 'Rapid onboarding readiness'],
      risks: [`Probe production scale experience beyond prototypes in ${primarySkill}`, 'Verify system observability habits'],
      structuredQuestions: [
        {
          focusArea: primarySkill,
          question: `Walk through a complex system you built using ${primarySkill} and how you handled failure modes.`,
          signalToVerify: 'Demonstrates measurable debugging, bottleneck isolation, and architectural ownership.',
        },
        {
          focusArea: 'Reliability & Scale',
          question: 'How do you debug latency bottlenecks and quota limits in production?',
          signalToVerify: 'Covers p95 tracing, backpressure, caching layers, and graceful degradation.',
        },
        {
          focusArea: 'Engineering Quality',
          question: 'Describe a time you improved code safety or test coverage on a tight deadline.',
          signalToVerify: 'Balances shipping velocity with targeted high-leverage test assertions.',
        },
      ],
      interviewQuestions: [
        `Walk through a complex system you built using ${primarySkill}.`,
        'How do you debug latency bottlenecks and quota limits in production?',
        'Describe a time you improved code safety or test coverage on a tight deadline.',
      ],
    };
  }

  public static async analyzeLeaveImpact(leave: {
    employeeEmail: string;
    employeeName: string;
    daysCount: number;
  }): Promise<LeaveImpactResult> {
    const remote = await this.requestBackend<LeaveImpactResult & { status: string }>('/api/ai/leaves/impact', {
      method: 'POST',
      body: JSON.stringify(leave),
      signal: AbortSignal.timeout(35000),
    });
    if (remote?.recommendation) return remote;
    return {
      provider: 'local-fallback',
      riskLevel: 'Low',
      recommendation: `Safe to approve and protect ${leave.employeeName}'s streak; check sprint queue for handoffs.`,
      impactedTasks: [],
    };
  }

  public static async transcribeAudio(payload: {
    audioBase64: string;
    mimeType?: string;
    fileName?: string;
    language?: string;
    prompt?: string;
  }): Promise<AudioTranscriptionResult> {
    // Signed-in requests let the server match names to the workspace roster.
    const res = await fetch(`${this.API_BASE_URL}/api/ai/transcribe`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.status !== 'success') {
      throw new Error(data?.message || `Audio transcription failed (HTTP ${res.status})`);
    }
    return data as AudioTranscriptionResult;
  }

  public static async parseResume(payload: {
    fileBase64?: string;
    fileName?: string;
    mimeType?: string;
    rawText?: string;
  }): Promise<ParsedResumeResult> {
    const res = await fetch(`${this.API_BASE_URL}/api/ai/talent/parse-resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.status !== 'success') {
      throw new Error(data?.message || `Resume parsing failed (HTTP ${res.status})`);
    }
    return data as ParsedResumeResult;
  }

  public static async getGitHubMetrics(): Promise<GitHubMetricsResponse> {
    const remote = await this.requestBackend<GitHubMetricsResponse>('/api/github/metrics', {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    });
    if (remote?.summary) return remote;
    return {
      status: 'offline',
      summary: {
        totalPrs: 0,
        openPrs: 0,
        mergedPrs: 0,
        stalePrsCount: 0,
        avgCycleTimeHours: 0,
        avgTimeToFirstReviewHours: 0,
        smallBatchRate: 0,
      },
      stalePrs: [],
      pullRequests: [],
    };
  }

  public static async getGitHubStandupAutofill(author?: string): Promise<GitHubStandupAutofillResponse> {
    const query = author ? `?author=${encodeURIComponent(author)}` : '';
    const remote = await this.requestBackend<GitHubStandupAutofillResponse>(
      `/api/github/standup-autofill${query}`,
      { method: 'GET', signal: AbortSignal.timeout(8000) }
    );
    if (remote?.status === 'success') return remote;
    return { status: 'offline', count: 0, tasksCompletedDraft: '', pullRequests: [] };
  }

  public static async synthesizeStandupDraft(payload: {
    noteText?: string;
    githubSummary?: string;
    authorName?: string;
    authorEmail?: string;
  }): Promise<StandupSynthesisResult> {
    const res = await fetch(`${this.API_BASE_URL}/api/ai/standup/synthesize`, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.status !== 'success') {
      throw new Error(data?.message || `Agent standup synthesis failed (HTTP ${res.status})`);
    }
    return data as StandupSynthesisResult;
  }

  public static async startCandidateTrial(
    appId: string,
    githubHandle?: string
  ): Promise<{ success: boolean; updatedFeedback?: string }> {
    const remote = await this.requestBackend<{ status: string; applicant?: ApplicantItem; trialTasks?: TaskItem[] }>(
      `/api/applicants/${encodeURIComponent(appId)}/start-trial`,
      {
        method: 'POST',
        body: JSON.stringify({ githubHandle: githubHandle || '' }),
      }
    );

    const apps = this.readLocal(STORAGE_APPS_KEY, DEFAULT_APPLICANTS);
    const target = apps.find((a) => a.appId === appId);
    const cleanHandle = (githubHandle || '').trim().replace(/^@/, '');
    const handleTag = cleanHandle ? ` · GitHub: @${cleanHandle}` : '';
    const updatedFeedback =
      remote?.applicant?.feedback ||
      (target
        ? `[Trial Active: 3-Day Work Sample${handleTag}] ${(target.feedback || '').replace(/\[Trial Active[^\]]*\]\s*/g, '').trim()}`.trim()
        : undefined);

    if (target && updatedFeedback) {
      target.feedback = updatedFeedback;
      this.writeLocal(STORAGE_APPS_KEY, apps);
    }

    if (remote?.trialTasks?.length) {
      const existingTasks = this.readLocal<TaskItem>(STORAGE_TASKS_KEY, []);
      const merged = [...remote.trialTasks, ...existingTasks.filter((t) => !remote.trialTasks!.some((rt) => rt.taskId === t.taskId))];
      this.writeLocal(STORAGE_TASKS_KEY, merged);
    } else if (target) {
      const now = new Date();
      const createdAt = now.toISOString().replace('T', ' ').substring(0, 19);
      const deadline = new Date(now.getTime() + 3 * 86_400_000).toISOString().replace('T', ' ').substring(0, 19);
      const suffix = target.appId.replace(/[^A-Z0-9]/gi, '').slice(-4) || '100';
      const localTrialTasks: TaskItem[] = [
        {
          taskId: `QST-TRL-${suffix}1`,
          title: `[Trial] Debug & ship fix + test for ${target.name}`,
          description: `3-Day Work-Sample Quest for ${target.role}. Fix edge-case failure and open a PR referencing QST-TRL-${suffix}1.`,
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
          description: `Identify security/logic defects in sample PR and verify fixes referencing QST-TRL-${suffix}2.`,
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
      await this.saveTasksBatch(localTrialTasks);
    }

    return { success: Boolean(remote?.status === 'success' || target), updatedFeedback };
  }

  public static async getTrialScorecard(params: {
    email?: string;
    name?: string;
    githubLogin?: string;
  }): Promise<TrialScorecardResponse> {
    const qs = new URLSearchParams();
    if (params.email) qs.set('email', params.email);
    if (params.name) qs.set('name', params.name);
    if (params.githubLogin) qs.set('githubLogin', params.githubLogin);

    const remote = await this.requestBackend<TrialScorecardResponse>(
      `/api/github/trial-scorecard?${qs.toString()}`,
      { method: 'GET', signal: AbortSignal.timeout(8000) }
    );
    if (remote?.scorecard) return remote;

    const tasks = this.readLocal<TaskItem>(STORAGE_TASKS_KEY, []);
    const eods = this.readLocal<InternEodItem>(STORAGE_EOD_KEY, []);
    const email = (params.email || '').toLowerCase();
    const name = (params.name || '').toLowerCase();
    const trialTasks = tasks.filter(
      (t) =>
        (t.tags?.includes('trial-quest') || t.taskId.startsWith('QST-TRL-')) &&
        ((email && t.assigneeEmail.toLowerCase() === email) || (name && t.assignee.toLowerCase() === name))
    );
    const done = trialTasks.filter((t) => t.status === 'Done').length;
    const standupsCount = eods.filter(
      (e) => (email && e.internEmail.toLowerCase() === email) || (name && e.internName.toLowerCase() === name)
    ).length;
    const score = Math.min(100, (trialTasks.length ? Math.round((done / trialTasks.length) * 50) : 0) + Math.min(15, standupsCount * 5));
    return {
      status: 'offline',
      scorecard: {
        trialActive: trialTasks.length > 0,
        trialTasksTotal: trialTasks.length,
        trialTasksDone: done,
        prsTracked: 0,
        prsMerged: 0,
        avgCycleTimeHours: 0,
        standupsCount,
        readinessScore: score,
        recommendation: trialTasks.length > 0 ? (score >= 75 ? 'Strong Hire' : 'Awaiting Trial Delivery') : 'Not Started',
      },
    };
  }

  public static async getIntegrations(): Promise<IntegrationsOverviewResponse> {
    const remote = await this.requestBackend<IntegrationsOverviewResponse>('/api/integrations', {
      method: 'GET',
      signal: AbortSignal.timeout(8000),
    });
    if (remote?.connectors) return remote;
    return {
      status: 'offline',
      connectors: [
        { id: 'github', name: 'GitHub', category: 'Code & CI', mode: 'Webhook + ACP Tool', acpTool: 'github.fetch_pr_flow', webhookPath: '/api/webhooks/github', enabled: false, target: '', eventsIngested: 0, lastSyncAt: '', description: 'Auto-updates quests, XP & PR velocity from your real GitHub repositories.' },
        { id: 'slack', name: 'Slack', category: 'Messaging', mode: 'Webhook + ACP Tool', acpTool: 'slack.fetch_channel_signals', webhookPath: '/api/integrations/slack/webhook', enabled: false, target: '', eventsIngested: 0, lastSyncAt: '', description: 'Pulls real standup messages & blocker alerts from your Slack workspace channels.' },
        { id: 'teams', name: 'Microsoft Teams', category: 'Messaging', mode: 'ACP Pull + Webhook', acpTool: 'teams.fetch_channels_and_meetings', webhookPath: '/api/integrations/teams/webhook', enabled: false, target: '', eventsIngested: 0, lastSyncAt: '', description: 'Creates live Microsoft Teams meetings & manages workspace team channels from Questo.' },
        { id: 'mail', name: 'Email (SMTP / Gmail)', category: 'Email', mode: 'ACP Pull + Webhook', acpTool: 'mail.fetch_digest_threads', webhookPath: '/api/integrations/mail/webhook', enabled: false, target: '', eventsIngested: 0, lastSyncAt: '', description: 'Dispatches workspace invites & meeting alerts via SMTP and reads Gmail threads.' },
        { id: 'calendar', name: 'Google Calendar', category: 'Scheduling', mode: 'ACP Pull + Webhook', acpTool: 'calendar.fetch_today_meetings', webhookPath: '/api/meetings', enabled: false, target: 'primary', eventsIngested: 0, lastSyncAt: '', description: 'Syncs upcoming Google Calendar meetings into QuestO schedule & focus load.' },
        { id: 'sheets', name: 'Google Sheets (GAS)', category: 'Spreadsheets', mode: 'ACP Pull + Webhook', acpTool: 'sheets.sync_status', webhookPath: '/api/gas/proxy', enabled: false, target: '', eventsIngested: 0, lastSyncAt: '', description: 'Two-way sync with your live Google Apps Script spreadsheet ledger.' },
      ],
      signals: [],
      summary: { connectedCount: 0, totalConnectors: 6, totalSignalsIngested: 0, criticalSignals: 0 },
    };
  }

  public static async connectIntegration(
    id: IntegrationProviderId,
    payload: {
      enabled?: boolean;
      token?: string;
      target?: string;
      smtp?: {
        host: string;
        port: number;
        secure: boolean;
        user: string;
        pass: string;
        from?: string;
        fromName?: string;
      };
    }
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/integrations/${encodeURIComponent(id)}/connect`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.status !== 'success') {
        this.notifyIfSessionExpired(res.status, data?.message);
        return { success: false, message: data?.message || `Connection failed (HTTP ${res.status})` };
      }
      return { success: true };
    } catch (err) {
      return {
        success: false,
        message: err instanceof Error ? err.message : 'Backend microservice unreachable on ' + this.API_BASE_URL,
      };
    }
  }

  public static async saveOAuthConfig(
    id: IntegrationProviderId,
    clientId: string,
    clientSecret: string
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/integrations/${encodeURIComponent(id)}/oauth/config`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({ clientId, clientSecret }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.status !== 'success') {
        this.notifyIfSessionExpired(res.status, data?.message);
        return { success: false, message: data?.message || `Failed to save OAuth config (HTTP ${res.status})` };
      }
      return { success: true };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : 'Backend unreachable' };
    }
  }

  public static async pullIntegrationTool(
    id: IntegrationProviderId
  ): Promise<{ success: boolean; message?: string; signal?: IntegrationSignalItem }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/integrations/${encodeURIComponent(id)}/pull`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.status !== 'success') {
        this.notifyIfSessionExpired(res.status, data?.message);
        return { success: false, message: data?.message || `Sync failed (HTTP ${res.status})` };
      }
      return { success: true, signal: data?.signal };
    } catch (err) {
      return {
        success: false,
        message: err instanceof Error ? err.message : 'Backend microservice unreachable',
      };
    }
  }

  // --- Slack Standup Agent ---
  public static async getStandupAgentStatus(): Promise<{ ok: boolean; status: number; data: StandupAgentStatus | null; message?: string }> {
    return this.requestJsonStrict<StandupAgentStatus>('/api/standup-agent/status');
  }

  public static async updateStandupAgentConfig(
    patch: Partial<Omit<StandupAgentConfig, 'memberOverrides'>> & { memberOverrides?: Record<string, StandupMemberOverride | null> }
  ): Promise<{ ok: boolean; status: number; data: { config?: StandupAgentConfig; errors?: string[] } | null; message?: string }> {
    return this.requestJsonStrict('/api/standup-agent/config', { method: 'PUT', body: JSON.stringify(patch) });
  }

  public static async runStandupAgent(
    action: 'ask' | 'nudge' | 'summary',
    email?: string
  ): Promise<{ ok: boolean; status: number; data: { report?: StandupAgentReport } | null; message?: string }> {
    return this.requestJsonStrict('/api/standup-agent/run', {
      method: 'POST',
      body: JSON.stringify({ action, ...(email ? { email } : {}) }),
      signal: AbortSignal.timeout(60000),
    });
  }

  public static async dispatchSlackNudge(member: {
    name: string;
    email: string;
  }): Promise<{ status: string; channelHint?: string; slack?: { sent: boolean; via?: string; reason?: string } } | null> {
    return this.requestBackend('/api/slack/nudge', {
      method: 'POST',
      body: JSON.stringify(member),
    });
  }

  public static async testSlackAlert(): Promise<{
    status: string;
    slack?: { sent: boolean; via?: string; reason?: string };
  } | null> {
    return this.requestBackend('/api/slack/test', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  public static async testSmtpMail(to?: string): Promise<{
    status: string;
    mail?: {
      verified?: boolean;
      sent?: boolean;
      provider?: string;
      host?: string;
      port?: number;
      from?: string;
      reason?: string;
    };
  } | null> {
    return this.requestBackend('/api/mail/test', {
      method: 'POST',
      body: JSON.stringify(to ? { to } : {}),
    });
  }

  public static async getWorkVerifications(): Promise<Record<string, WorkVerificationReport>> {
    const remote = await this.requestBackend<{
      status: string;
      verifications?: Record<string, WorkVerificationReport>;
    }>('/api/github/verifications');
    return remote?.verifications || {};
  }

  public static async verifyTaskWork(
    taskId: string,
    options?: { prUrl?: string; repo?: string }
  ): Promise<{ verification?: WorkVerificationReport; pullRequest?: GitHubPrItem | null } | null> {
    return this.requestBackend(`/api/github/verify-task/${encodeURIComponent(taskId)}`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
      signal: AbortSignal.timeout(20000),
    });
  }

  public static async verifyStandupWork(
    updateId: string
  ): Promise<{ verification?: WorkVerificationReport } | null> {
    return this.requestBackend(`/api/github/verify-standup/${encodeURIComponent(updateId)}`, {
      method: 'POST',
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(20000),
    });
  }

  public static async getGitHubDeveloperStatus(email?: string): Promise<GitHubDeveloperStatus> {
    const qs = email ? `?email=${encodeURIComponent(email)}` : '';
    const remote = await this.requestBackend<GitHubDeveloperStatus>(`/api/integrations/github/status${qs}`);
    return (
      remote || {
        status: 'offline',
        oauthReady: false,
        connected: false,
        developerConnected: false,
        githubLogin: '',
        defaultRepo: 'Atofinite5/QuestO',
        repos: ['Atofinite5/QuestO'],
      }
    );
  }

  public static getGitHubOAuthUrl(email?: string, returnTo = '/app/standups', companyId?: string): string {
    const qs = new URLSearchParams();
    if (email) qs.set('email', email);
    const orgId = companyId || this.getActiveOrgId();
    if (orgId) qs.set('companyId', orgId);
    if (returnTo) qs.set('returnTo', returnTo);
    return `${this.API_BASE_URL}/api/integrations/github/oauth/start?${qs.toString()}`;
  }

  public static getSlackOAuthUrl(companyId?: string, email?: string, returnTo = '/app/settings'): string {
    const qs = new URLSearchParams();
    if (companyId) qs.set('companyId', companyId);
    if (email) qs.set('email', email);
    if (returnTo) qs.set('returnTo', returnTo);
    return `${this.API_BASE_URL}/api/integrations/slack/oauth/start?${qs.toString()}`;
  }

  public static getSlackJoinOAuthUrl(role?: string): string {
    const qs = new URLSearchParams({ mode: 'user_join', returnTo: '/login' });
    if (role) qs.set('role', role);
    return `${this.API_BASE_URL}/api/integrations/slack/oauth/start?${qs.toString()}`;
  }

  public static getGoogleAuthUrl(inviteCode?: string): string {
    const qs = new URLSearchParams({ mode: 'auth_login', returnTo: '/login' });
    if (inviteCode && inviteCode.trim()) qs.set('invite', inviteCode.trim().toUpperCase());
    return `${this.API_BASE_URL}/api/integrations/google/oauth/start?${qs.toString()}`;
  }

  public static async exchangeGoogleLoginCode(code: string): Promise<{
    ok: boolean;
    message?: string;
    user?: User;
    workspace?: WorkspaceSummary | null;
    token?: string;
  }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/auth/google/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        user?: User;
        workspace?: WorkspaceSummary | null;
        token?: string;
      };
      if (!res.ok || json.status !== 'success' || !json.user) {
        return { ok: false, message: json.message || 'Google sign-in exchange failed.' };
      }
      return { ok: true, user: json.user, workspace: json.workspace ?? null, token: json.token || '' };
    } catch {
      return { ok: false, message: 'Could not reach backend to complete Google sign-in.' };
    }
  }

  public static async createWorkspaceViaGoogle(payload: {
    onboardingToken: string;
    workspaceName: string;
    role: string;
  }): Promise<{ user: User; workspace: WorkspaceSummary; token?: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/create-google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Unable to create workspace with Google (HTTP ${res.status})`);
    return { user: data.user, workspace: data.workspace, token: data.token };
  }

  public static async joinWorkspaceViaGoogle(payload: {
    onboardingToken: string;
    inviteCode: string;
    role?: string;
  }): Promise<{ user: User; workspace: WorkspaceSummary; token?: string }> {
    const res = await fetch(`${this.API_BASE_URL}/api/workspaces/join-google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Unable to join workspace with Google (HTTP ${res.status})`);
    return { user: data.user, workspace: data.workspace, token: data.token };
  }

  public static async exchangeSlackJoinCode(code: string): Promise<{
    ok: boolean;
    message?: string;
    user?: User;
    workspace?: WorkspaceSummary | null;
    token?: string;
  }> {
    try {
      const res = await fetch(`${this.API_BASE_URL}/api/integrations/slack/oauth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        user?: User;
        workspace?: WorkspaceSummary | null;
        token?: string;
      };
      if (!res.ok || json.status !== 'success' || !json.user) {
        return { ok: false, message: json.message || 'Slack sign-in exchange failed.' };
      }
      return {
        ok: true,
        user: json.user,
        workspace: json.workspace ?? null,
        token: json.token || '',
      };
    } catch {
      return { ok: false, message: 'Could not reach backend to complete Slack sign-in.' };
    }
  }

  public static async getSlackStatus(companyId?: string): Promise<SlackWorkspaceStatus> {
    const qs = companyId ? `?companyId=${encodeURIComponent(companyId)}` : '';
    const remote = await this.requestBackend<SlackWorkspaceStatus>(`/api/integrations/slack/status${qs}`);
    return (
      remote || {
        status: 'offline',
        oauthReady: false,
        connected: false,
        teamId: '',
        teamName: '',
        defaultChannelName: '#questo-alerts',
        channels: [],
        memberCount: 0,
      }
    );
  }

  public static async selectSlackChannel(
    channel: string,
    companyId?: string
  ): Promise<{ success: boolean; channel?: string; message?: string }> {
    const res = await this.requestBackend<{ status: string; channel?: string; message?: string }>(
      '/api/integrations/slack/channel',
      {
        method: 'POST',
        body: JSON.stringify({ channel, companyId }),
      }
    );
    if (!res || res.status !== 'success') {
      return { success: false, message: res?.message || 'Failed to update Slack channel' };
    }
    return { success: true, channel: res.channel };
  }

  public static async sendActivityHeartbeat(payload: {
    activeSecondsDelta: number;
    inputEventsCount: number;
    status: 'active' | 'offline';
    lastInputAt?: string;
    orgIdOverride?: string;
    clientHints?: { platform?: string; mobile?: boolean; model?: string; browser?: string };
  }): Promise<{ ok: boolean; idleCutoffMinutes?: number; device?: UserDeviceSummary }> {
    if (!this.authToken) return { ok: false };
    const { orgIdOverride, ...rest } = payload;
    const resolvedOrg = orgIdOverride !== undefined ? orgIdOverride : this.activeOrgId || undefined;
    const res = await this.requestJsonStrict<{
      status: string;
      idleCutoffMinutes?: number;
      device?: UserDeviceSummary;
    }>('/api/auth/activity', {
      method: 'POST',
      body: JSON.stringify({
        deviceId: this.getOrCreateDeviceId(),
        orgId: resolvedOrg || undefined,
        ...rest,
      }),
      keepalive: true,
    });
    return {
      ok: res.ok,
      idleCutoffMinutes: res.data?.idleCutoffMinutes,
      device: res.data?.device,
    };
  }

  public static sendActivityOfflineBeacon(orgIdOverride?: string): void {
    if (typeof navigator === 'undefined' || !this.authToken) return;
    const resolvedOrg = orgIdOverride !== undefined ? orgIdOverride : this.activeOrgId || undefined;
    const payload = JSON.stringify({
      token: this.authToken,
      deviceId: this.getOrCreateDeviceId(),
      orgId: resolvedOrg || undefined,
      activeSecondsDelta: 0,
      inputEventsCount: 0,
      status: 'offline',
    });
    try {
      if (typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'text/plain' });
        navigator.sendBeacon(`${this.API_BASE_URL}/api/auth/activity`, blob);
        return;
      }
      void fetch(`${this.API_BASE_URL}/api/auth/activity`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: payload,
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* ignore unload errors */
    }
  }

  public static async getUserDevices(): Promise<{
    ok: boolean;
    idleCutoffMinutes: number;
    summary: { total: number; active: number; offline: number; revoked: number; totalActiveHours: number };
    devices: UserDeviceSummary[];
  }> {
    const res = await this.requestJsonStrict<{
      status: string;
      idleCutoffMinutes?: number;
      summary?: { total: number; active: number; offline: number; revoked: number; totalActiveHours: number };
      devices?: UserDeviceSummary[];
    }>('/api/auth/devices');
    return {
      ok: res.ok,
      idleCutoffMinutes: res.data?.idleCutoffMinutes || 15,
      summary: res.data?.summary || { total: 0, active: 0, offline: 0, revoked: 0, totalActiveHours: 0 },
      devices: Array.isArray(res.data?.devices) ? res.data.devices : [],
    };
  }

  public static async revokeUserDevice(deviceId: string): Promise<boolean> {
    const res = await this.requestJsonStrict<{ status: string }>(
      `/api/auth/devices/${encodeURIComponent(deviceId)}/revoke`,
      { method: 'POST' }
    );
    return res.ok;
  }
}
