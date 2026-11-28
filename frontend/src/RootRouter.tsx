import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { UserRole } from './types';

// Public pages
import { App } from './App';
import { LoginPage } from './pages/auth/LoginPage';

// Protected layout
import { DashboardLayout } from './layouts/DashboardLayout';

// Internal app pages
import { DashboardHome } from './pages/app/DashboardHome';
import { StandupsPage } from './pages/app/StandupsPage';
import { TasksPage } from './pages/app/TasksPage';
import { ProjectsPage } from './pages/app/ProjectsPage';
import { RoadmapsPage } from './pages/app/RoadmapsPage';
import { TeamPage } from './pages/app/TeamPage';
import { TalentPage } from './pages/app/TalentPage';
import { LeavesPage } from './pages/app/LeavesPage';
import { MeetingsPage } from './pages/app/MeetingsPage';
import { AnalyticsPage } from './pages/app/AnalyticsPage';
import { AppSettingsPage } from './pages/app/AppSettingsPage';
import { PlatformAdminPage } from './pages/app/PlatformAdminPage';
import { AccessDenied } from './pages/app/AccessDenied';
import { LoadingScreen } from './components/ui/Loading';
import { SecurityWatcher } from './components/SecurityWatcher';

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

function RequireRole({ 
  allowedRoles, 
  featureTitle, 
  children 
}: { 
  allowedRoles: UserRole[]; 
  featureTitle: string; 
  children: React.ReactNode; 
}) {
  const { user } = useAuth();

  if (!user || !allowedRoles.includes(user.role)) {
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
      <Routes>
      {/* Public Pages */}
      <Route path="/" element={<App />} />
      <Route path="/login" element={<LoginPage />} />

      {/* Protected Internal Dashboard */}
      <Route
        path="/app"
        element={
          <RequireAuth>
            <DashboardLayout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardHome />} />
        <Route path="standups" element={<StandupsPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="roadmaps" element={<RoadmapsPage />} />
        <Route path="team" element={<TeamPage />} />
        
        {/* Talent Pipeline — restricted to Leadership & Team Leads */}
        <Route 
          path="talent" 
          element={
            <RequireRole 
              allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD']} 
              featureTitle="Talent & Candidate Evaluation Pipeline"
            >
              <TalentPage />
            </RequireRole>
          } 
        />
        
        <Route path="leaves" element={<LeavesPage />} />
        <Route path="meetings" element={<MeetingsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        
        {/* Settings — restricted to Super Admin, CEO, and CTO */}
        <Route 
          path="settings" 
          element={
            <RequireRole 
              allowedRoles={['SUPER_ADMIN', 'CEO', 'CTO']} 
              featureTitle="System Infrastructure & Integration Settings"
            >
              <AppSettingsPage />
            </RequireRole>
          } 
        />

        {/* Platform Control Plane — restricted exclusively to SUPER_ADMIN */}
        <Route 
          path="platform" 
          element={
            <RequireRole 
              allowedRoles={['SUPER_ADMIN']} 
              featureTitle="Platform Control Plane & Multi-Tenant Management"
            >
              <PlatformAdminPage />
            </RequireRole>
          } 
        />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
};
