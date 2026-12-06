import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { PERMISSIONS } from './lib/permissions';
import { User, UserRole } from './types';
import { LoadingScreen } from './components/ui/Loading';
import { SecurityWatcher } from './components/SecurityWatcher';

// Public & layout routes (lazy-loaded for fast initial bundle)
const App = lazy(() => import('./App').then((m) => ({ default: m.App })));
const LoginPage = lazy(() => import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
const LegalPage = lazy(() => import('./pages/LegalPage').then((m) => ({ default: m.LegalPage })));
const DashboardLayout = lazy(() => import('./layouts/DashboardLayout').then((m) => ({ default: m.DashboardLayout })));

// Internal app pages
const DashboardHome = lazy(() => import('./pages/app/DashboardHome').then((m) => ({ default: m.DashboardHome })));
const StandupsPage = lazy(() => import('./pages/app/StandupsPage').then((m) => ({ default: m.StandupsPage })));
const TasksPage = lazy(() => import('./pages/app/TasksPage').then((m) => ({ default: m.TasksPage })));
const RoadmapsPage = lazy(() => import('./pages/app/RoadmapsPage').then((m) => ({ default: m.RoadmapsPage })));
const TeamPage = lazy(() => import('./pages/app/TeamPage').then((m) => ({ default: m.TeamPage })));
const TalentPage = lazy(() => import('./pages/app/TalentPage').then((m) => ({ default: m.TalentPage })));
const LeavesPage = lazy(() => import('./pages/app/LeavesPage').then((m) => ({ default: m.LeavesPage })));
const MeetingsPage = lazy(() => import('./pages/app/MeetingsPage').then((m) => ({ default: m.MeetingsPage })));
const CompanyPulsePage = lazy(() => import('./pages/app/CompanyPulsePage').then((m) => ({ default: m.CompanyPulsePage })));
const HrMailPage = lazy(() => import('./pages/app/HrMailPage').then((m) => ({ default: m.HrMailPage })));
const AnalyticsPage = lazy(() => import('./pages/app/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const AppSettingsPage = lazy(() => import('./pages/app/AppSettingsPage').then((m) => ({ default: m.AppSettingsPage })));
const UserManagementPage = lazy(() => import('./pages/app/UserManagementPage').then((m) => ({ default: m.UserManagementPage })));
const PlatformAdminPage = lazy(() => import('./pages/app/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage })));
const PlatformOrgOverviewPage = lazy(() => import('./pages/app/PlatformOrgOverviewPage').then((m) => ({ default: m.PlatformOrgOverviewPage })));
const AccessDenied = lazy(() => import('./pages/app/AccessDenied').then((m) => ({ default: m.AccessDenied })));

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingScreen message="Authenticating workspace credentials..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function RedirectIfAuthed({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const params = new URLSearchParams(useLocation().search);
  const isCallback = ['invite', 'slack_code', 'google_code', 'google_onboarding', 'session_expired', 'switch', 'oauth_error', 'oauth_setup'].some((k) =>
    params.has(k)
  );
  if (isLoading) return <LoadingScreen message="Checking your session..." />;
  if (isAuthenticated && !isCallback) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

function RequireTenantWorkspace({ children }: { children: React.ReactNode }) {
  const { isGoverningMode } = useAuth();
  if (isGoverningMode) {
    return <Navigate to="/app/platform" replace />;
  }
  return <>{children}</>;
}

function RequireRole({ 
  allowedRoles, 
  permissionCheck,
  featureTitle, 
  children 
}: { 
  allowedRoles: UserRole[]; 
  permissionCheck?: (u: User | null) => boolean;
  featureTitle: string; 
  children: React.ReactNode; 
}) {
  const { user, baseUser, impersonateVisitAll } = useAuth();
  const superAdminFullAccess = Boolean(baseUser?.role === 'SUPER_ADMIN' && impersonateVisitAll);
  const roleOrPermAllowed = Boolean(
    user &&
      (superAdminFullAccess ||
        user.role === 'SUPER_ADMIN' ||
        user.isCreator ||
        (permissionCheck ? permissionCheck(user) : allowedRoles.includes(user.role)))
  );

  if (!roleOrPermAllowed) {
    return (
      <AccessDenied 
        featureTitle={featureTitle} 
        requiredRoles={allowedRoles} 
      />
    );
  }

  return <>{children}</>;
}

export const RootRouter: React.FC = () => {
  return (
    <>
      <SecurityWatcher />
      <Suspense fallback={<LoadingScreen message="Loading QuestO workspace..." />}>
      <Routes>
      {/* Public Pages */}
      <Route path="/" element={<App />} />
      <Route path="/login" element={<RedirectIfAuthed><LoginPage /></RedirectIfAuthed>} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />

      {/* Protected Internal Dashboard */}
      <Route
        path="/app"
        element={
          <RequireAuth>
            <DashboardLayout />
          </RequireAuth>
        }
      >
        <Route index element={<RequireTenantWorkspace><DashboardHome /></RequireTenantWorkspace>} />
        <Route path="standups" element={<RequireTenantWorkspace><StandupsPage /></RequireTenantWorkspace>} />
        <Route path="tasks" element={<RequireTenantWorkspace><TasksPage /></RequireTenantWorkspace>} />
        <Route path="roadmaps" element={<RequireTenantWorkspace><RoadmapsPage /></RequireTenantWorkspace>} />
        <Route path="team" element={<RequireTenantWorkspace><TeamPage /></RequireTenantWorkspace>} />
        
        {/* Talent Pipeline — restricted to Leadership, Team Leads & custom access_talent grants */}
        <Route 
          path="talent" 
          element={
            <RequireTenantWorkspace>
              <RequireRole 
                allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD']} 
                permissionCheck={(u) => PERMISSIONS.canAccessTalent(u)}
                featureTitle="Talent & Candidate Evaluation Pipeline"
              >
                <TalentPage />
              </RequireRole>
            </RequireTenantWorkspace>
          } 
        />
        
        <Route path="leaves" element={<RequireTenantWorkspace><LeavesPage /></RequireTenantWorkspace>} />
        <Route path="meetings" element={<RequireTenantWorkspace><MeetingsPage /></RequireTenantWorkspace>} />
        <Route
          path="company"
          element={
            <RequireTenantWorkspace>
              <RequireRole
                allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD', 'DEVELOPER', 'MARKETER', 'OTHER', 'ENGINEER', 'INTERN']}
                permissionCheck={(u) => PERMISSIONS.canViewCompanyPulse(u)}
                featureTitle="Company Pulse"
              >
                <CompanyPulsePage />
              </RequireRole>
            </RequireTenantWorkspace>
          }
        />
        <Route
          path="mail"
          element={
            <RequireTenantWorkspace>
              <RequireRole
                allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR']}
                permissionCheck={(u) => PERMISSIONS.canUseHrMail(u)}
                featureTitle="Mail"
              >
                <HrMailPage />
              </RequireRole>
            </RequireTenantWorkspace>
          }
        />
        <Route
          path="analytics"
          element={
            <RequireTenantWorkspace>
              <RequireRole
                allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR', 'TEAM_LEAD']}
                permissionCheck={(u) => PERMISSIONS.canViewTeamAnalytics(u)}
                featureTitle="Organization Velocity & Analytics"
              >
                <AnalyticsPage />
              </RequireRole>
            </RequireTenantWorkspace>
          }
        />

        {/* User Management & Fine-Grained RBAC — restricted strictly to Hierarchy Leadership */}
        <Route
          path="users"
          element={
            <RequireRole
              allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR']}
              permissionCheck={(u) => PERMISSIONS.canManageUsers(u)}
              featureTitle="Enterprise User Management & RBAC Access Control"
            >
              <UserManagementPage />
            </RequireRole>
          }
        />
        
        {/* Settings — workspace-wide connectors restricted to leadership; personal GitHub & Account available to all workspace members */}
        <Route 
          path="settings" 
          element={
            <RequireTenantWorkspace>
              <AppSettingsPage />
            </RequireTenantWorkspace>
          } 
        />

        {/* Governing Organization Control Plane — restricted exclusively to SUPER_ADMIN */}
        <Route 
          path="platform" 
          element={
            <RequireRole 
              allowedRoles={['SUPER_ADMIN']} 
              featureTitle="Governing Organization Control Plane & Tenant Limits"
            >
              <PlatformAdminPage />
            </RequireRole>
          } 
        />
        <Route
          path="platform/orgs/:orgId"
          element={
            <RequireRole
              allowedRoles={['SUPER_ADMIN']}
              featureTitle="Organization Deep Overview & Member Impersonation"
            >
              <PlatformOrgOverviewPage />
            </RequireRole>
          }
        />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
    </>
  );
};
