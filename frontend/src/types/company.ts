// Company Pulse (GET /api/company/pulse) and HR Mail (/api/hr-mail/*) payloads.

export type Department = 'Leadership & People' | 'Engineering' | 'Marketing' | 'Operations & Other';
export type Direction = 'up' | 'down' | 'steady' | 'insufficient';

export interface PulseWeek {
  start: string;
  end: string;
  completed: number;
  created: number;
  standups: number;
  blockers: number;
  onTime: number;
  dated: number;
  commits: number;
  prsMerged: number;
  slackItems: number;
  activeMembers: number;
  healthScore: number | null;
}

export interface PulseForecast {
  metric: string;
  label: string;
  unit: string;
  history: Array<{ weekStart: string; value: number | null }>;
  direction: Direction;
  confidence: 'high' | 'medium' | 'low' | 'none';
  changeOverHorizon: number;
  slopePerWeek: number;
  r2: number;
  points: Array<{ weekStart: string; value: number; low: number; high: number }>;
  backtest: { weeksTested: number; meanAbsError: number | null; withinBand: number | null };
  explanation: string;
}

export interface PulseCompare {
  current: number;
  previous: number;
}

export interface PulsePerson {
  email: string;
  name: string;
  role: string;
  department: Department;
  weekly: number[];
  current: number;
  previous: number;
  lastActiveAt: string | null;
  trend: 'rising' | 'steady' | 'slipping' | 'quiet';
  onLeave: boolean;
  workspaceName?: string;
}

export interface CompanyPulse {
  generatedAt: string;
  orgId: string;
  scope?: 'workspace' | 'network';
  workspaces?: Array<{ id: string; name: string }>;
  headcount: number;
  summary: string;
  kpis: {
    healthScore: number | null;
    activeThisWeek: number;
    completed4w: PulseCompare;
    standups4w: PulseCompare;
    commits4w: PulseCompare;
    prsMerged4w: PulseCompare;
    onTimeRate: number | null;
    openBlockers: number;
    overdue: number;
    leaveDays28: number;
    applicants4w: PulseCompare;
  };
  forecasts: { health: PulseForecast; throughput: PulseForecast; participation: PulseForecast };
  weeks: PulseWeek[];
  departments: Array<{
    name: Department;
    headcount: number;
    active14: number;
    current: number;
    previous: number;
    changePct: number | null;
    openBlockers: number;
  }>;
  people: PulsePerson[];
  signals: Array<{ tone: 'good' | 'watch' | 'risk'; text: string }>;
  pipelines: {
    github: { lastEventAt: string | null; events4w: number };
    slack: { lastEventAt: string | null; events4w: number; alertsConfigured: boolean };
    githubLinkedMembers: number;
  };
  method: string;
}

export interface HrMailAttachment {
  filename: string;
  contentType: string;
  data: string;
  size: number;
}

export interface HrSentMail {
  id: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachments: Array<{ filename: string; size: number }>;
  sentAt: string;
  status: 'sent' | 'failed';
  error?: string;
}

export interface HrReceivedMail {
  uid: string;
  subject: string;
  from: string;
  fromName?: string;
  to: string[];
  date: string;
  unseen: boolean;
  attachmentsCount: number;
}

/** POST /api/hr-mail/compose: a mail drafted from the dictation and the workspace's own records. */
export interface GroundedMailSource {
  ref: string;
  kind: 'task' | 'standup' | 'meeting' | 'leave' | 'activity' | 'snapshot' | 'person';
  title: string;
  text: string;
  url?: string;
}

export interface GroundedMail {
  subject: string;
  body: string;
  notes: string[];
  /** What the dictation asked for that QuestO has no record of. */
  missing: string[];
  provider: string;
  grounded: boolean;
  period: { from: string; to: string; label: string } | null;
  retrieved: number;
  corpusSize: number;
  sources: GroundedMailSource[];
  citations: Array<{ sentence: string; refs: string[] }>;
  /** Sentences taken out because their details were in no record. */
  removed: Array<{ sentence: string; claims: string[] }>;
  /** Names or terms found in no record; not removed, but worth a look. */
  review: string[];
}

export interface WorkspaceConnectionItem {
  workspaceId: string;
  status: 'active' | 'incoming' | 'outgoing';
  name: string;
  ownerName: string;
  ownerEmail?: string;
  memberCount: number;
  requestedBy: string;
  requestedAt: string;
  acceptedAt?: string;
  note?: string;
}
