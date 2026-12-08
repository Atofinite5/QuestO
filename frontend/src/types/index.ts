/**
 * Questo Enterprise 2.0 — Shared Type Definitions
 */

export type HierarchyRole = 'SUPER_ADMIN' | 'CEO' | 'CTO' | 'CMO' | 'CBO' | 'HR';
export type FunctionalRole = 'DEVELOPER' | 'MARKETER' | 'OTHER';
export type UserRole =
  | HierarchyRole
  | FunctionalRole
  | 'TEAM_LEAD'
  | 'ENGINEER'
  | 'INTERN'
  | 'TRIAL_CANDIDATE';

export interface WorkspaceMember {
  email: string;
  name: string;
  role: string;
  department: string;
  joinedAt: string;
  invitedBy?: string;
}

export interface WorkspaceInvite {
  inviteId: string;
  email: string;
  name: string;
  role: string;
  code: string;
  createdBy: string;
  createdAt: string;
  status: 'Pending' | 'Accepted';
}

export interface WorkspaceSummary {
  workspaceId: string;
  name: string;
  slug: string;
  ownerEmail: string;
  ownerName: string;
  ownerRole: HierarchyRole;
  createdAt: string;
  memberCount: number;
  members: WorkspaceMember[];
  inviteCode?: string;
  inviteLink?: string;
  invites?: WorkspaceInvite[];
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

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isCreator?: boolean;
  position?: string;
  department?: string;
  permissions?: PermissionKey[];
  mustChangePassword?: boolean;
  companyId: string;
  companyName: string;
  avatarColor: string;
  initials: string;
}

export interface NavItem {
  label: string;
  path: string;
  icon: string; // lucide icon name
  badge?: number;
  section: 'overview' | 'work' | 'people' | 'operations';
}

export interface TaskItem {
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

export interface StandupItem {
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

export interface TeamMember {
  email: string;
  name: string;
  role: UserRole;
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
  status: 'Active' | 'On Leave' | 'Offline';
  /** Set on network-scope reads: which workspace this person belongs to. */
  workspaceId?: string;
  workspaceName?: string;
  /** True for people from a connected workspace (read-only here). */
  external?: boolean;
}

export type ApplicantStage =
  | 'Application Received'
  | 'Application Reviewed'
  | 'Under Review'
  | 'Offer Extended'
  | 'Archived';

export type ApplicantDecision = ApplicantStage | 'Pending' | 'Selected' | 'Rejected';

export interface ApplicantItem {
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

export interface LeaveRequest {
  leaveId: string;
  employeeEmail: string;
  employeeName: string;
  leaveType: 'Vacation' | 'Sick' | 'Exam / Study' | 'Personal' | 'Conference' | 'Emergency' | 'Other' | string;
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
  /** Set by the server for approved leaves: what the approval chain did. */
  rebalance?: LeaveRebalanceSummary;
}

export interface LeaveRebalanceSummary {
  status: 'none' | 'proposed' | 'applied' | 'revoked' | 'reverted';
  /** Quests still without a confirmed new owner. */
  waiting: number;
  reassigned: number;
  extended: number;
  conflicts: number;
  escalations: number;
  tasksLeftWithCovers: number;
  steps: Record<string, 'pending' | 'done' | 'skipped' | 'failed'>;
}

export interface MeetingItem {
  meetingId: string;
  title: string;
  attendees: string[];
  guests?: string[];
  meetLink: string;
  provider?: 'msteams' | 'google-meet' | 'daily' | 'jitsi' | 'custom';
  calendarEventUrl?: string;
  scheduledAt: string;
  duration: number;
  type: 'Standup' | 'Sprint Planning' | 'Incident Triage' | '1-on-1 Mentorship' | 'Demo / Review';
  agenda: string[];
  createdBy: string;
  status: 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled';
}

export interface AnalyticsCard {
  employeeName: string;
  employeeEmail: string;
  reliabilityScore: number;
  blockerResolutionTime: string;
  standupConsistency: number;
  currentLevel: string;
  xpTotal: number;
  streakDays: number;
  burnoutRisk: 'Low' | 'Medium' | 'High';
  aiFeedback: string[];
}

export interface RoadmapMilestone {
  week: number;
  title: string;
  deliverables: string[];
  xpBounty: number;
  tasks: Array<{
    id: string;
    title: string;
    description: string;
    xp: number;
  }>;
}

