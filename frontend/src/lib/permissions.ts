import { UserRole } from '../types';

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

export const PERMISSIONS = {
  // Navigation & Page Clearances
  canAccessPlatformControlPlane: (role?: UserRole): boolean =>
    role === 'SUPER_ADMIN',

  isExecutiveHierarchy: (role?: UserRole): boolean =>
    Boolean(role && EXECUTIVE_HIERARCHY_ROLES.has(role)),

  isFunctionalMember: (role?: UserRole): boolean =>
    Boolean(role && FUNCTIONAL_MEMBER_ROLES.has(role)),

  canManageWorkspaceInvites: (role?: UserRole): boolean =>
    Boolean(role && EXECUTIVE_HIERARCHY_ROLES.has(role)),

  canAccessTalent: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'TEAM_LEAD')),

  canAccessSettings: (role?: UserRole): boolean =>
    Boolean(role && EXECUTIVE_HIERARCHY_ROLES.has(role)),

  canViewTeamAnalytics: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'TEAM_LEAD')),

  canAccessMarketingView: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'MARKETER' || role === 'OTHER')),

  canAccessDeveloperView: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'DEVELOPER' || role === 'ENGINEER' || role === 'INTERN' || role === 'TEAM_LEAD')),

  // Action Clearances
  canMakeHiringDecisions: (role?: UserRole): boolean =>
    Boolean(role && EXECUTIVE_HIERARCHY_ROLES.has(role)),

  canApproveLeaves: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'TEAM_LEAD')),

  canResolveBlockers: (role?: UserRole): boolean =>
    Boolean(role && (role === 'SUPER_ADMIN' || role === 'CTO' || role === 'CEO' || role === 'HR')),

  canCreateRoadmaps: (role?: UserRole): boolean =>
    Boolean(role && EXECUTIVE_HIERARCHY_ROLES.has(role)),

  canManageSettings: (role?: UserRole): boolean =>
    Boolean(role && (role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO' || role === 'HR')),

  canAssignTasks: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'TEAM_LEAD')),

  canAwardBonusXP: (role?: UserRole): boolean =>
    Boolean(role && (EXECUTIVE_HIERARCHY_ROLES.has(role) || role === 'TEAM_LEAD')),

  canManageMeetingPolicy: (role?: UserRole): boolean =>
    Boolean(role && EXECUTIVE_HIERARCHY_ROLES.has(role)),
};
