import { UserRole } from '../types';

export const PERMISSIONS = {
  // Navigation & Page Clearances
  canAccessPlatformControlPlane: (role?: UserRole): boolean => 
    role === 'SUPER_ADMIN',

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
