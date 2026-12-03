import { UserRole } from '../types';

export interface RoleDefinition {
  role: UserRole;
  label: string;
  scope: 'GOVERNING' | 'TENANT_ADMIN' | 'TENANT_MEMBER';
  summary: string;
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
    label: 'CEO (Tenant Admin)',
    scope: 'TENANT_ADMIN',
    summary: 'Tenant Org Admin: add/remove members, assign any tenant role, manage settings, roadmaps, analytics & hiring.',
  },
  {
    role: 'CTO',
    label: 'CTO (Tenant Admin)',
    scope: 'TENANT_ADMIN',
    summary: 'Technical Org Admin: add/remove members, resolve P0 blockers, manage settings, meeting policies & roadmaps.',
  },
  {
    role: 'TEAM_LEAD',
    label: 'Team Lead',
    scope: 'TENANT_MEMBER',
    summary: 'Assign tasks, award XP, approve leaves, review talent pipeline & view team analytics.',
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

export const TENANT_ROLE_OPTIONS = ROLE_CATALOG.filter((r) => r.scope !== 'GOVERNING');

export const PERMISSIONS = {
  // Navigation & Page Clearances
  canAccessPlatformControlPlane: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN',

  isTenantAdmin: (role?: UserRole): boolean =>
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',

  canManageTeamMembers: (role?: UserRole): boolean =>
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',

  canAccessTalent: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO' || role === 'TEAM_LEAD',

  canAccessSettings: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',

  canViewTeamAnalytics: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO' || role === 'TEAM_LEAD',

  // Action Clearances
  canMakeHiringDecisions: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',

  canApproveLeaves: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO' || role === 'TEAM_LEAD',

  canResolveBlockers: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CTO',

  canCreateRoadmaps: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',

  canManageSettings: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO',

  canAssignTasks: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO' || role === 'TEAM_LEAD',

  canAwardBonusXP: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO' || role === 'TEAM_LEAD',

  isExecutiveHierarchy: (role?: UserRole): boolean =>
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',

  canManageMeetingPolicy: (role?: UserRole): boolean =>
    role === 'SUPER_ADMIN' || role === 'CEO' || role === 'CTO',
};
