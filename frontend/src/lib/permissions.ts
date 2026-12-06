
import { PermissionKey, User, UserRole } from '../types';

export const EXECUTIVE_HIERARCHY_ROLES = new Set<UserRole>([
  'SUPER_ADMIN',
  'CEO',
  'CTO',
  'CMO',
  'CBO',
  'HR',
]);

export const FUNCTIONAL_MEMBER_ROLES = new Set<UserRole>([
  'DEVELOPER',
  'MARKETER',
  'OTHER',
  'ENGINEER',
  'INTERN',
  'TRIAL_CANDIDATE',
]);

export interface RoleDefinition {
  role: UserRole;
  label: string;
  scope: 'GOVERNING' | 'TENANT_ADMIN' | 'TENANT_MEMBER';
  summary: string;
}

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  category: 'Administration' | 'Leadership & People' | 'Execution';
  description: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  {
    key: 'manage_users',
    label: 'User & Permission Administration',
    category: 'Administration',
    description: 'Invite users with credentials, assign roles/positions, manage fine-grained permissions & remove users.',
  },
  {
    key: 'manage_settings',
    label: 'Workspace Integrations & Settings',
    category: 'Administration',
    description: 'Configure GitHub, Slack, SMTP mail, Google Calendar & security preferences.',
  },
  {
    key: 'manage_meeting_policy',
    label: 'Meeting Policy & Executive Syncs',
    category: 'Administration',
    description: 'Control organization-wide peer meeting rules and schedule executive triage meetings.',
  },
  {
    key: 'access_talent',
    label: 'Talent Pipeline Access',
    category: 'Leadership & People',
    description: 'View candidate submissions, AI resume analysis, and trial scorecards.',
  },
  {
    key: 'make_hiring_decisions',
    label: 'Hiring Decisions & Trial Extensions',
    category: 'Leadership & People',
    description: 'Approve/reject candidates, launch 3-day work trials, and trigger offer emails.',
  },
  {
    key: 'approve_leaves',
    label: 'Leave & PTO Approvals',
    category: 'Leadership & People',
    description: 'Approve or reject team PTO requests with automated streak protection.',
  },
  {
    key: 'view_analytics',
    label: 'Organization Velocity & DORA Analytics',
    category: 'Execution',
    description: 'Access engineering delivery telemetry, PR cycle times, and team velocity dashboards.',
  },
  {
    key: 'create_roadmaps',
    label: 'AI Roadmap Provisioning',
    category: 'Execution',
    description: 'Generate strategic milestones and batch-provision sprint quests.',
  },
  {
    key: 'assign_tasks',
    label: 'Quest Assignment & XP Sign-off',
    category: 'Execution',
    description: 'Assign tasks across team members, approve Done quests, and mint XP bounties.',
  },
  {
    key: 'resolve_blockers',
    label: 'P0 Blocker Resolution',
    category: 'Execution',
    description: 'Acknowledge standup escalations and issue CTO unblocking directives.',
  },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  SUPER_ADMIN: PERMISSION_CATALOG.map((p) => p.key),
  CEO: [
    'manage_users',
    'manage_settings',
    'view_analytics',
    'access_talent',
    'make_hiring_decisions',
    'create_roadmaps',
    'assign_tasks',
    'resolve_blockers',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  CTO: [
    'manage_settings',
    'view_analytics',
    'access_talent',
    'create_roadmaps',
    'assign_tasks',
    'resolve_blockers',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  CMO: [
    'view_analytics',
    'access_talent',
    'create_roadmaps',
    'assign_tasks',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  CBO: [
    'view_analytics',
    'access_talent',
    'create_roadmaps',
    'assign_tasks',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  HR: [
    'manage_settings',
    'access_talent',
    'make_hiring_decisions',
    'resolve_blockers',
    'approve_leaves',
    'manage_meeting_policy',
  ],
  TEAM_LEAD: ['view_analytics', 'access_talent', 'assign_tasks', 'approve_leaves'],
  DEVELOPER: [],
  MARKETER: [],
  OTHER: [],
  ENGINEER: [],
  INTERN: [],
  TRIAL_CANDIDATE: [],
};

export type RoleOrUser = UserRole | Pick<User, 'role' | 'permissions' | 'isCreator'> | null | undefined;

export function hasPermission(target: RoleOrUser, key: PermissionKey): boolean {
  if (!target) return false;
  if (typeof target === 'string') {
    if (target === 'SUPER_ADMIN') return true;
    return (DEFAULT_ROLE_PERMISSIONS[target] || []).includes(key);
  }
  if (target.role === 'SUPER_ADMIN' || target.isCreator) return true;
  if (Array.isArray(target.permissions)) {
    return target.permissions.includes(key);
  }
  return (DEFAULT_ROLE_PERMISSIONS[target.role] || []).includes(key);
}

export function extractRole(target: RoleOrUser): UserRole | undefined {
  if (!target) return undefined;
  return typeof target === 'string' ? target : target.role;
}

export const ROLE_CATALOG: RoleDefinition[] = [
  {
    role: 'SUPER_ADMIN',
    label: 'Super Admin (Parent Org)',
    scope: 'GOVERNING',
    summary: 'Full access to Governing Control Plane (Organizations & Limits) and all roles across every Tenant Org.',
  },
  {
    role: 'CEO',
    label: 'CEO (Organizational Head)',
    scope: 'TENANT_ADMIN',
    summary: 'Organizational Head: full authority to add/remove users, manage permissions, settings, roadmaps, analytics & hiring.',
  },
  {
    role: 'CTO',
    label: 'CTO (Technical Head)',
    scope: 'TENANT_ADMIN',
    summary: 'Technical Head: add/remove users, manage permissions, resolve P0 blockers, settings, meeting policies & roadmaps.',
  },
  {
    role: 'CMO',
    label: 'CMO (Marketing Head)',
    scope: 'TENANT_ADMIN',
    summary: 'Marketing Head: analytics, roadmaps, task assignment, talent pipeline, leave approvals & meeting policy.',
  },
  {
    role: 'CBO',
    label: 'CBO (Business Head)',
    scope: 'TENANT_ADMIN',
    summary: 'Business Head: analytics, roadmaps, task assignment, talent pipeline, leave approvals & meeting policy.',
  },
  {
    role: 'HR',
    label: 'HR (People Head)',
    scope: 'TENANT_ADMIN',
    summary: 'People Head: hiring, leave approvals, talent pipeline, blockers, settings & meeting policy.',
  },
  {
    role: 'TEAM_LEAD',
    label: 'Team Lead',
    scope: 'TENANT_MEMBER',
    summary: 'Assign tasks, award XP, approve leaves, review talent pipeline & view team analytics.',
  },
  {
    role: 'DEVELOPER',
    label: 'Developer',
    scope: 'TENANT_MEMBER',
    summary: 'Execute sprint quests, submit standups, request leaves & join team meetings.',
  },
  {
    role: 'MARKETER',
    label: 'Marketer',
    scope: 'TENANT_MEMBER',
    summary: 'Run marketing quests, submit standups, request leaves & join team meetings.',
  },
  {
    role: 'OTHER',
    label: 'Other',
    scope: 'TENANT_MEMBER',
    summary: 'Work on assigned quests, submit standups & request leaves.',
  },
  {
    role: 'ENGINEER',
    label: 'Engineer',
    scope: 'TENANT_MEMBER',
    summary: 'Execute sprint quests, submit daily standups, request leaves & join team meetings.',
  },
  {
    role: 'INTERN',
    label: 'Intern',
    scope: 'TENANT_MEMBER',
    summary: 'Work on assigned quests, submit EOD standups & track XP / streak progression.',
  },
  {
    role: 'TRIAL_CANDIDATE',
    label: 'Trial Candidate',
    scope: 'TENANT_MEMBER',
    summary: 'Scoped 3-day work-sample trial quests, standups & PR verification.',
  },
];

export function isHierarchyAccount(target?: RoleOrUser): boolean {
  if (!target) return false;
  const r = extractRole(target);
  return Boolean(
    r && (r === 'SUPER_ADMIN' || EXECUTIVE_HIERARCHY_ROLES.has(r) || (typeof target === 'object' && target !== null && Boolean(target.isCreator)))
  );
}

export const TENANT_ROLE_OPTIONS = ROLE_CATALOG.filter((r) => r.scope !== 'GOVERNING');

export const PERMISSIONS = {
  // Navigation & Page Clearances
  canAccessPlatformControlPlane: (target?: RoleOrUser): boolean =>
    extractRole(target) === 'SUPER_ADMIN',

  canManageUsers: (target?: RoleOrUser): boolean =>
    isHierarchyAccount(target) && hasPermission(target, 'manage_users'),

  isTenantAdmin: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return (
      isHierarchyAccount(target) &&
      (r === 'SUPER_ADMIN' ||
        (typeof target === 'object' && target !== null && Boolean(target.isCreator)) ||
        hasPermission(target, 'manage_users'))
    );
  },

  // Invite: the Creator, or anyone (Developer/Marketer/Other included) the Creator granted manage_users.
  // Every non-Creator role starts with 0 permissions, so nobody below leadership can invite by default.
  canManageWorkspaceInvites: (target?: RoleOrUser): boolean => hasPermission(target, 'manage_users'),

  // A CEO/CTO holding User Management may give or take back the invite permission (manage_users)
  // on Developer / Marketer / Other members. Every other permission change stays with the Creator.
  canGrantInvitePermission: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return (r === 'CEO' || r === 'CTO') && isHierarchyAccount(target) && hasPermission(target, 'manage_users');
  },

  // Granting/revoking permissions and adding or changing Hierarchy members: Workspace Creator only.
  canDelegateAccess: (target?: RoleOrUser): boolean =>
    typeof target === 'object' && target !== null && (Boolean(target.isCreator) || target.role === 'SUPER_ADMIN'),

  isFunctionalMember: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return Boolean(r && FUNCTIONAL_MEMBER_ROLES.has(r));
  },

  canAccessMarketingView: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return Boolean(r && (EXECUTIVE_HIERARCHY_ROLES.has(r) || r === 'MARKETER' || r === 'OTHER'));
  },

  canAccessDeveloperView: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return Boolean(
      r && (EXECUTIVE_HIERARCHY_ROLES.has(r) || r === 'DEVELOPER' || r === 'ENGINEER' || r === 'INTERN' || r === 'TEAM_LEAD'),
    );
  },

  canManageTeamMembers: (target?: RoleOrUser): boolean =>
    isHierarchyAccount(target) && hasPermission(target, 'manage_users'),

  canAccessTalent: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'access_talent'),

  canAccessSettings: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return (isHierarchyAccount(target) && r === 'SUPER_ADMIN') || hasPermission(target, 'manage_settings');
  },

  canViewTeamAnalytics: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'view_analytics'),

  // Company Pulse (whole-company progress & forecast): Hierarchy, or anyone granted view_analytics.
  canViewCompanyPulse: (target?: RoleOrUser): boolean =>
    isHierarchyAccount(target) || hasPermission(target, 'view_analytics'),

  // HR Mail composer: Hierarchy (CEO, CTO, CMO, CBO, HR) and the Workspace Creator.
  canUseHrMail: (target?: RoleOrUser): boolean => isHierarchyAccount(target),

  // Action Clearances
  canMakeHiringDecisions: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'make_hiring_decisions'),

  canApproveLeaves: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'approve_leaves'),

  canResolveBlockers: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'resolve_blockers'),

  canCreateRoadmaps: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'create_roadmaps'),

  canManageSettings: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'manage_settings'),

  canAssignTasks: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'assign_tasks'),

  canAwardBonusXP: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'assign_tasks'),

  isExecutiveHierarchy: (target?: RoleOrUser): boolean => {
    const r = extractRole(target);
    return (
      r === 'SUPER_ADMIN' ||
      Boolean(r && EXECUTIVE_HIERARCHY_ROLES.has(r)) ||
      (typeof target === 'object' && target !== null && Boolean(target.isCreator)) ||
      hasPermission(target, 'manage_meeting_policy') ||
      hasPermission(target, 'manage_users')
    );
  },

  canManageMeetingPolicy: (target?: RoleOrUser): boolean =>
    hasPermission(target, 'manage_meeting_policy'),
};
