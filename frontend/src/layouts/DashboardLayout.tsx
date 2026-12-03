/**
 * Questo Enterprise 2.0 — Dashboard Shell Layout
 * 
 * Professional sidebar navigation + top bar + content area.
 * Dynamic Role-Based Access Control (RBAC) navigation.
 */

import React, { useState, useEffect, useRef } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, ClipboardList, ListChecks, Map as MapIcon,
  Users, UserPlus, CalendarOff, Video, BarChart3, Settings,
  LogOut, Search, Bell, ExternalLink, Sparkles, PanelLeftClose,
  PanelLeft, Sun, Moon, Zap, Building2, Check, X, ShieldAlert,
  Server, CheckCircle2, BellRing, ChevronsUpDown,
  Loader2, Copy, RotateCcw, Play, ArrowRight, ShieldCheck, Lock, KeyRound
} from 'lucide-react';
import { useAuth, DevAccount } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useNotifications } from '../contexts/NotificationContext';
import { ApiService, AgentResponse, AgentProposedAction, TenantOrgItem } from '../services/api';
import { PERMISSIONS, ROLE_CATALOG } from '../lib/permissions';
import { UserRole } from '../types';
import { isSupabaseConfigured } from '../lib/supabase';

interface SidebarLink {
  label: string;
  path: string;
  icon: React.ReactNode;
  badge?: number;
  allowed?: boolean;
}

interface SidebarSection {
  title: string;
  links: SidebarLink[];
}

export const DashboardLayout: React.FC = () => {
  const { user, baseUser, logout, activeTenantOrg, isGoverningMode, assumedRole, setAssumedRole, enterTenantOrg, exitToGoverningOrg, completePasswordRotation } = useAuth();
  const { darkMode, toggleTheme } = useTheme();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearNotification, addNotification } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [devSwitcherOpen, setDevSwitcherOpen] = useState(false);
  const [tenantOrgs, setTenantOrgs] = useState<TenantOrgItem[]>([]);
  const [tenantOrgsLoading, setTenantOrgsLoading] = useState(false);
  const [rotationCurrentPw, setRotationCurrentPw] = useState('');
  const [rotationNewPw, setRotationNewPw] = useState('');
  const [rotationConfirmPw, setRotationConfirmPw] = useState('');
  const [rotationError, setRotationError] = useState('');
  const [rotatingPw, setRotatingPw] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentResult, setAgentResult] = useState<AgentResponse | null>(null);
  const [agentHistory, setAgentHistory] = useState<Array<{ prompt: string; result: AgentResponse }>>([]);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [executedActions, setExecutedActions] = useState<Record<string, string>>({});
  const [agentCopied, setAgentCopied] = useState(false);

  const handleRunAgent = async (promptText: string, clearHistory = false) => {
    const clean = promptText.trim();
    if (!clean) return;
    setAgentPrompt(clean);
    setAgentLoading(true);
    try {
      const priorHistory = clearHistory
        ? []
        : agentHistory.slice(-3).map((h) => ({
            prompt: h.prompt,
            title: h.result.title,
            summary: h.result.summary,
          }));
      const res = await ApiService.runAgentPrompt(clean, {
        role: user?.role,
        userName: user?.name,
        userEmail: user?.email,
        currentRoute: location.pathname,
        history: priorHistory,
      });
      setAgentResult(res);
      setAgentHistory((prev) => (clearHistory ? [{ prompt: clean, result: res }] : [...prev, { prompt: clean, result: res }]));
    } finally {
      setAgentLoading(false);
    }
  };

  const handleExecuteAgentAction = async (action: AgentProposedAction) => {
    setExecutingActionId(action.id);
    try {
      const result = await ApiService.executeAgentAction({
        actionType: action.type,
        role: user?.role,
        actorEmail: user?.email,
        payload: action.payload,
      });
      setExecutedActions((prev) => ({ ...prev, [action.id]: result.message }));
      addNotification({
        title: `⚡ Sentinel Executed: ${action.label}`,
        message: result.message,
        type: action.type === 'approve_leave' ? 'leave' : action.type === 'acknowledge_blocker' ? 'blocker' : 'quest',
        actionUrl:
          action.type === 'approve_leave'
            ? '/app/leaves'
            : action.type === 'acknowledge_blocker'
            ? '/app/standups'
            : '/app/tasks',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: user?.email ? [user.email] : undefined,
      });
      // Refresh active brief so metrics reflect the mutation immediately
      if (agentPrompt.trim()) {
        const refreshed = await ApiService.runAgentPrompt(agentPrompt.trim(), {
          role: user?.role,
          userName: user?.name,
          userEmail: user?.email,
          currentRoute: location.pathname,
        });
        setAgentResult(refreshed);
      }
    } catch (err) {
      setExecutedActions((prev) => ({
        ...prev,
        [action.id]: `Error: ${err instanceof Error ? err.message : 'Action failed'}`,
      }));
    } finally {
      setExecutingActionId(null);
    }
  };

  const handleRunAgentRef = useRef(handleRunAgent);
  handleRunAgentRef.current = handleRunAgent;
  const canShowOrgSwitcher = baseUser?.role === 'SUPER_ADMIN';

  useEffect(() => {
    if (!devSwitcherOpen || !canShowOrgSwitcher) return;
    let active = true;
    setTenantOrgsLoading(true);
    ApiService.getOrganizations()
      .then((orgs) => {
        if (active) setTenantOrgs(orgs);
      })
      .finally(() => {
        if (active) setTenantOrgsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [devSwitcherOpen, canShowOrgSwitcher]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (isGoverningMode) return;
        e.preventDefault();
        setAgentOpen((prev) => {
          const next = !prev;
          if (next && !agentResult) {
            const defaultPrompt = ['INTERN', 'ENGINEER'].includes(user?.role || '')
              ? 'Prioritize my open quests today'
              : 'Triage blockers & draft unblocking actions';
            void handleRunAgentRef.current(defaultPrompt, true);
          }
          return next;
        });
      } else if (e.key === 'Escape' && agentOpen) {
        setAgentOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agentOpen, agentResult, user?.role, isGoverningMode]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const resetWorkspaceOverlays = () => {
    setDevSwitcherOpen(false);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    setAgentResult(null);
    setAgentHistory([]);
    setExecutedActions({});
  };

  const handleEnterTenantOrg = (org: TenantOrgItem) => {
    if (org.status === 'SUSPENDED') return;
    enterTenantOrg(org);
    resetWorkspaceOverlays();
    navigate('/app', { replace: true });
  };

  const handleReturnToGoverningOrg = () => {
    exitToGoverningOrg();
    resetWorkspaceOverlays();
    navigate('/app/platform', { replace: true });
  };

  const handleRotatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRotationError('');
    if (rotationNewPw !== rotationConfirmPw) {
      setRotationError('New password and confirmation do not match.');
      return;
    }
    setRotatingPw(true);
    try {
      const res = await completePasswordRotation(rotationCurrentPw, rotationNewPw);
      if (!res.ok) {
        setRotationError(res.message || 'Unable to rotate password.');
        return;
      }
      setRotationCurrentPw('');
      setRotationNewPw('');
      setRotationConfirmPw('');
    } finally {
      setRotatingPw(false);
    }
  };

  // Build AWS-style Governing Org vs Tenant Organization sidebar navigation
  const sections: SidebarSection[] = [];

  if (isGoverningMode && PERMISSIONS.canAccessPlatformControlPlane(user)) {
    // Governing Organization Control Plane (Root Org)
    sections.push({
      title: 'GOVERNING ORGANIZATION',
      links: [
        { label: 'Organizations & Limits', path: '/app/platform', icon: <Server className="w-4 h-4 text-rose-500" /> },
        { label: 'User Management', path: '/app/users', icon: <ShieldCheck className="w-4 h-4 text-indigo-500" /> },
      ],
    });
  } else {
    // Tenant Organization Workspace (standard QuestO interface)
    const commandLinks: SidebarLink[] = [
      { label: 'Dashboard', path: '/app', icon: <LayoutDashboard className="w-4 h-4" /> },
    ];
    if (PERMISSIONS.canViewTeamAnalytics(user)) {
      commandLinks.push({ label: 'Analytics', path: '/app/analytics', icon: <BarChart3 className="w-4 h-4" /> });
    }
    sections.push({
      title: 'COMMAND',
      links: commandLinks,
    });

    sections.push({
      title: 'EXECUTION',
      links: [
        { label: 'Daily Standups', path: '/app/standups', icon: <ClipboardList className="w-4 h-4" /> },
        { label: 'Tasks & Quests', path: '/app/tasks', icon: <ListChecks className="w-4 h-4" /> },
        { label: 'Roadmaps', path: '/app/roadmaps', icon: <MapIcon className="w-4 h-4" /> },
        { label: 'Meetings', path: '/app/meetings', icon: <Video className="w-4 h-4" /> },
      ],
    });

    const peopleLinks: SidebarLink[] = [
      { label: 'Team', path: '/app/team', icon: <Users className="w-4 h-4" /> },
      { label: 'Leaves & PTO', path: '/app/leaves', icon: <CalendarOff className="w-4 h-4" /> },
    ];

    if (PERMISSIONS.canAccessTalent(user)) {
      peopleLinks.push({
        label: 'Talent Pipeline',
        path: '/app/talent',
        icon: <UserPlus className="w-4 h-4" />
      });
    }

    sections.push({
      title: 'PEOPLE',
      links: peopleLinks,
    });

    if (PERMISSIONS.canManageUsers(user)) {
      sections.push({
        title: 'ADMINISTRATION',
        links: [
          { label: 'User Management', path: '/app/users', icon: <ShieldCheck className="w-4 h-4 text-indigo-500" /> },
        ],
      });
    }
  }

  const isActivePath = (path: string) => {
    if (path === '/app') return location.pathname === '/app';
    return location.pathname.startsWith(path);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full select-none">
      {/* Brand Header (macOS / Airbnb Vibrancy Style) */}
      <div className={`flex items-center justify-between pt-4 pb-3 px-3.5 shrink-0 ${sidebarCollapsed ? 'flex-col gap-2 px-2' : ''}`}>
        <div className={`flex items-center min-w-0 ${sidebarCollapsed ? 'justify-center' : ''}`}>
          {sidebarCollapsed ? (
            <div className="inline-flex items-center justify-center px-2 py-1 rounded-xl bg-gradient-to-r from-indigo-50 via-violet-50 to-cyan-50 dark:from-indigo-500/15 dark:via-violet-500/15 dark:to-cyan-500/15 ring-1 ring-indigo-200/80 dark:ring-indigo-500/30">
              <span className="font-sans font-black text-[14px] tracking-tight text-zinc-950 dark:text-white">
                Q<span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 bg-clip-text text-transparent">O</span>
              </span>
            </div>
          ) : (
            <div className="flex items-center min-w-0">
              <span className="font-sans font-black text-[18px] leading-none tracking-[-0.03em] px-2.5 py-1 rounded-xl bg-gradient-to-r from-indigo-50 via-violet-50 to-cyan-50 dark:from-indigo-500/15 dark:via-violet-500/15 dark:to-cyan-500/15 ring-1 ring-indigo-200/70 dark:ring-indigo-500/30 text-zinc-950 dark:text-white truncate">
                Quest<span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 bg-clip-text text-transparent">O</span>
              </span>
            </div>
          )}
        </div>

        {/* Collapse / Expand toggle docked cleanly in header */}
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="hidden lg:flex w-7 h-7 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70 transition-all cursor-pointer shrink-0"
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? <PanelLeft className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      {/* Nav Sections */}
      <nav className="flex-1 overflow-y-auto py-2 px-3 space-y-5 scrollbar-none">
        {sections.map((section) => (
          <div key={section.title}>
            {!sidebarCollapsed && (
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-zinc-400/90 dark:text-zinc-500">
                {section.title}
              </div>
            )}
            <div className="space-y-1">
              {section.links.map((link) => {
                const active = isActivePath(link.path);
                return (
                  <NavLink
                    key={link.path}
                    to={link.path}
                    end={link.path === '/app'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`group relative flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-all duration-200 active:scale-[0.98] ${
                      active
                        ? 'bg-white dark:bg-zinc-800/90 text-zinc-950 dark:text-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-zinc-200/80 dark:ring-white/10'
                        : 'text-zinc-600 dark:text-zinc-400 font-medium hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50 hover:text-zinc-950 dark:hover:text-zinc-100'
                    } ${sidebarCollapsed ? 'justify-center px-2' : ''}`}
                    title={sidebarCollapsed ? link.label : undefined}
                  >
                    <span
                      className={`shrink-0 flex items-center justify-center w-6 h-6 rounded-lg transition-colors ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                          : 'text-zinc-400 dark:text-zinc-500 group-hover:text-zinc-700 dark:group-hover:text-zinc-300'
                      }`}
                    >
                      {link.icon}
                    </span>

                    {!sidebarCollapsed && (
                      <span className="truncate tracking-[-0.01em]">{link.label}</span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Dock: Settings, Org Switcher & Profile Card */}
      <div className="px-3 pb-3 pt-2 space-y-2 shrink-0">
        {/* Settings link — only shown inside Tenant Organization when user has settings clearance */}
        {!isGoverningMode && PERMISSIONS.canAccessSettings(user) && (
          <NavLink
            to="/app/settings"
            onClick={() => setMobileMenuOpen(false)}
            className={() => {
              const active = isActivePath('/app/settings');
              return `group relative flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-all duration-200 active:scale-[0.98] ${
                active
                  ? 'bg-white dark:bg-zinc-800/90 text-zinc-950 dark:text-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-zinc-200/80 dark:ring-white/10'
                  : 'text-zinc-600 dark:text-zinc-400 font-medium hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50 hover:text-zinc-950 dark:hover:text-zinc-100'
              } ${sidebarCollapsed ? 'justify-center px-2' : ''}`;
            }}
            title={sidebarCollapsed ? 'Settings' : undefined}
          >
            <span
              className={`shrink-0 flex items-center justify-center w-6 h-6 rounded-lg transition-colors ${
                isActivePath('/app/settings')
                  ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                  : 'text-zinc-400 dark:text-zinc-500 group-hover:text-zinc-700 dark:group-hover:text-zinc-300'
              }`}
            >
              <Settings className="w-4 h-4" />
            </span>
            {!sidebarCollapsed && <span className="tracking-[-0.01em]">Settings</span>}
          </NavLink>
        )}

        {/* Back to Governing Org shortcut when Super Admin is inside a Tenant Workspace */}
        {canShowOrgSwitcher && activeTenantOrg && (
          <button
            type="button"
            onClick={handleReturnToGoverningOrg}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-rose-500/[0.08] hover:bg-rose-500/[0.15] text-rose-700 dark:text-rose-400 ring-1 ring-rose-500/20 text-[11px] font-medium transition-all active:scale-[0.98] cursor-pointer ${
              sidebarCollapsed ? 'justify-center px-2' : ''
            }`}
            title="Exit tenant workspace and return to Governing Organization"
          >
            <Server className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            {!sidebarCollapsed && <span className="truncate font-semibold">← Governing Org</span>}
          </button>
        )}

        {/* Organization Context Switcher Pill (Super Admin) */}
        {canShowOrgSwitcher && (
        <button
          type="button"
          onClick={() => setDevSwitcherOpen(true)}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/[0.08] hover:bg-amber-500/[0.14] text-amber-700 dark:text-amber-400 ring-1 ring-amber-500/20 text-[11px] font-medium transition-all active:scale-[0.98] cursor-pointer ${
            sidebarCollapsed ? 'justify-center px-2' : ''
          }`}
          title="Switch between Governing Organization and Tenant Workspaces"
        >
          <Building2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          {!sidebarCollapsed && (
            <span className="truncate">
              {activeTenantOrg ? (
                <>Tenant: <span className="font-semibold">{activeTenantOrg.name}</span></>
              ) : (
                <>Scope: <span className="font-semibold">Governing Org</span></>
              )}
            </span>
          )}
        </button>
        )}

        {/* Floating Apple/Airbnb Profile Card */}
        <div className="relative pt-1">
          <button
            type="button"
            onClick={() => setUserMenuOpen(!userMenuOpen)}
            className={`flex items-center gap-2.5 w-full p-2 rounded-2xl bg-white/90 dark:bg-zinc-900/90 ring-1 ring-zinc-200/80 dark:ring-zinc-800 shadow-xs hover:shadow-sm hover:ring-zinc-300 dark:hover:ring-zinc-700 transition-all cursor-pointer ${
              sidebarCollapsed ? 'justify-center p-1.5' : ''
            }`}
          >
            <div className="relative shrink-0">
              <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${user?.avatarColor || 'from-indigo-500 to-purple-600'} flex items-center justify-center text-white text-[11px] font-bold shadow-xs`}>
                {user?.initials || '?'}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900" />
            </div>

            {!sidebarCollapsed && (
              <>
                <div className="flex flex-col text-left min-w-0 flex-1">
                  <span className="text-[13px] font-semibold tracking-[-0.01em] text-zinc-900 dark:text-white truncate">
                    {user?.name}
                  </span>
                  <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-medium truncate">
                    {user?.role?.replace('_', ' ')}
                  </span>
                </div>
                <ChevronsUpDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              </>
            )}
          </button>

          {/* User Dropdown */}
          {userMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
              <div className={`absolute z-50 bottom-full mb-2 ${sidebarCollapsed ? 'left-0' : 'left-0 right-0'} min-w-[216px] bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xl ring-1 ring-zinc-200/80 dark:ring-zinc-800 rounded-2xl shadow-2xl py-1.5 overflow-hidden`}>
                <div className="px-3.5 py-2.5 border-b border-zinc-100 dark:border-zinc-800">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-white">{user?.name}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{user?.email}</p>
                  <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono mt-0.5 truncate">{user?.companyName}</p>
                </div>
                <div className="p-1 space-y-0.5">
                  {canShowOrgSwitcher && (
                    <button
                      type="button"
                      onClick={() => { setDevSwitcherOpen(true); setUserMenuOpen(false); }}
                      className="flex items-center gap-2 w-full px-2.5 py-2 rounded-xl text-xs text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10 transition-colors font-medium cursor-pointer"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      Switch Organization
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { navigate('/'); setUserMenuOpen(false); }}
                    className="flex items-center gap-2 w-full px-2.5 py-2 rounded-xl text-xs text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Back to Website
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleLogout(); setUserMenuOpen(false); }}
                    className="flex items-center gap-2 w-full px-2.5 py-2 rounded-xl text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">

      {/* Mobile Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar (Apple macOS Vibrancy × Airbnb Warm Surface) */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 bg-[#f7f8fa]/95 dark:bg-[#0d0e13]/95 backdrop-blur-2xl border-r border-zinc-200/70 dark:border-zinc-800/70 flex flex-col transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {sidebarContent}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* Top Bar */}
        <header className="h-14 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-between px-4 lg:px-6 shrink-0 z-20">
          <div className="flex items-center gap-3">
            {/* Mobile hamburger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            {/* Organization Hierarchy Breadcrumb */}
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400 min-w-0">
              {canShowOrgSwitcher && activeTenantOrg ? (
                <>
                  <button
                    type="button"
                    onClick={handleReturnToGoverningOrg}
                    className="inline-flex items-center gap-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
                    title="Return to Governing Organization Control Plane"
                  >
                    <Server className="w-3.5 h-3.5 text-rose-500" />
                    <span className="hidden sm:inline">Questo Global HQ</span>
                  </button>
                  <span className="text-zinc-300 dark:text-zinc-700">/</span>
                  <div className="inline-flex items-center gap-1.5 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="font-semibold text-zinc-900 dark:text-white truncate">{activeTenantOrg.name}</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 shrink-0">
                    TENANT ORG
                  </span>
                </>
              ) : (
                <>
                  {isGoverningMode ? (
                    <Server className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  ) : (
                    <Building2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  )}
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">{user?.companyName || 'Questo'}</span>
                  <span className="text-zinc-300 dark:text-zinc-700">•</span>
                  <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full shrink-0 ${
                    isGoverningMode
                      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                      : user?.role === 'CEO'
                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                      : user?.role === 'CTO'
                      ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                  }`}>
                    {isGoverningMode ? 'GOVERNING ORG' : user?.role?.replace('_', ' ')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Governing <-> Tenant Organization Switcher Controls */}
            {canShowOrgSwitcher && activeTenantOrg && (
              <button
                type="button"
                onClick={handleReturnToGoverningOrg}
                className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-500/25 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                <span>Exit to Governing Org</span>
              </button>
            )}

            {canShowOrgSwitcher && (
            <button
              type="button"
              onClick={() => setDevSwitcherOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5 text-amber-500" />
              <span>{activeTenantOrg ? 'Switch Tenant' : 'Switch Org'}</span>
            </button>
            )}

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              title="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications with Working Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationOpen(!notificationOpen)}
                className="relative w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white font-mono text-[9px] font-bold flex items-center justify-center animate-pulse">
                    {unreadCount}
                  </span>
                )}
              </button>

              {/* Notification Center Popover */}
              {notificationOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotificationOpen(false)} />
                  <div className="absolute right-0 top-10 w-80 sm:w-96 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl z-50 overflow-hidden text-xs animate-in fade-in zoom-in-95 duration-150">
                    {/* Header */}
                    <div className="p-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/50 dark:bg-zinc-800/30">
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-zinc-950 dark:text-white">Workspace Activity</h3>
                        {unreadCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono text-[10px] font-bold border border-rose-500/20">
                            {unreadCount} new
                          </span>
                        )}
                      </div>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllAsRead}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          Mark all as read
                        </button>
                      )}
                    </div>

                    {/* Notification list */}
                    <div className="max-h-80 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/60">
                      {notifications.length === 0 ? (
                        <div className="p-8 text-center text-zinc-400">
                          <CheckCircle2 className="w-8 h-8 mx-auto mb-2 opacity-30 text-emerald-500" />
                          <p className="font-semibold text-zinc-700 dark:text-zinc-300">You're all caught up!</p>
                          <p className="text-[11px] mt-0.5">No notifications in your queue.</p>
                        </div>
                      ) : (
                        notifications.map(notif => (
                          <div
                            key={notif.id}
                            onClick={() => {
                              markAsRead(notif.id);
                              if (notif.actionUrl) {
                                navigate(notif.actionUrl);
                                setNotificationOpen(false);
                              }
                            }}
                            className={`p-3.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 cursor-pointer transition-colors flex items-start gap-3 relative ${
                              !notif.read ? 'bg-indigo-50/25 dark:bg-indigo-950/15' : ''
                            }`}
                          >
                            {!notif.read && (
                              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 absolute left-2 top-5" />
                            )}
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                              notif.type === 'blocker' ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-600' :
                              notif.type === 'quest' ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600' :
                              notif.type === 'leave' ? 'bg-purple-50 dark:bg-purple-500/10 text-purple-600' :
                              notif.type === 'nudge' ? 'bg-cyan-50 dark:bg-cyan-500/10 text-cyan-600' :
                              'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600'
                            }`}>
                              {notif.type === 'blocker' && <ShieldAlert className="w-4 h-4" />}
                              {notif.type === 'quest' && <Zap className="w-4 h-4" />}
                              {notif.type === 'leave' && <CalendarOff className="w-4 h-4" />}
                              {notif.type === 'nudge' && <BellRing className="w-4 h-4" />}
                              {notif.type === 'standup' && <ClipboardList className="w-4 h-4" />}
                              {notif.type === 'directive' && <Sparkles className="w-4 h-4" />}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1">
                                <p className="font-semibold text-zinc-900 dark:text-white truncate text-xs">
                                  {notif.title}
                                </p>
                                <span className="text-[10px] text-zinc-400 whitespace-nowrap">{notif.timestamp}</span>
                              </div>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-2 leading-relaxed">
                                {notif.message}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                clearNotification(notif.id);
                              }}
                              className="text-zinc-400 hover:text-zinc-600 p-1"
                              title="Dismiss"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Quick Agent Action (Cmd+K) — available inside Tenant Workspaces */}
            {!isGoverningMode && (
            <button
              type="button"
              onClick={() => {
                setAgentOpen(true);
                if (!agentResult) {
                  const defaultPrompt = ['INTERN', 'ENGINEER'].includes(user?.role || '')
                    ? 'Prioritize my open quests today'
                    : 'Triage blockers & draft unblocking actions';
                  void handleRunAgent(defaultPrompt, true);
                }
              }}
              className="hidden sm:flex items-center gap-2 pl-3 pr-2.5 h-8 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold transition-all shadow-xs cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400 dark:text-indigo-600" />
              <span>Agent Action</span>
              <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-white/15 dark:bg-zinc-900/10 text-[10px] font-mono opacity-80">
                ⌘K
              </kbd>
            </button>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto">
          <Outlet key={`${user?.id || 'anon'}:${activeTenantOrg?.id || (isGoverningMode ? 'governing' : user?.companyId || 'tenant')}`} />
        </main>
      </div>

      {/* AWS-Style Organization & Workspace Switcher Modal (Super Admin) */}
      {canShowOrgSwitcher && devSwitcherOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setDevSwitcherOpen(false)}
        >
          <div
            className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl max-w-2xl w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Organization &amp; Workspace Switcher
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Govern all Tenant Organizations from Questo Global HQ or assume any Tenant Workspace.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDevSwitcherOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
              {/* Governing Root Organization */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Governing Organization (Root Control Plane)
                </span>
                <button
                  type="button"
                  onClick={handleReturnToGoverningOrg}
                  className={`w-full p-3.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                    isGoverningMode
                      ? 'bg-rose-50/50 dark:bg-rose-500/10 border-rose-500/40 ring-1 ring-rose-500/20'
                      : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-amber-600 flex items-center justify-center text-white shrink-0">
                      <Server className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">Questo Global HQ</p>
                      <p className="text-[11px] text-zinc-400 truncate">Organizations &amp; Limits · Billing Plans · Global Audit Log</p>
                    </div>
                  </div>
                  {isGoverningMode ? (
                    <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full shrink-0">
                      <Check className="w-3 h-3" />
                      <span>Active</span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                      Open Control Plane →
                    </span>
                  )}
                </button>
              </div>

              {/* Member Tenant Organizations */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Member Tenant Organizations ({tenantOrgs.length})
                  </span>
                  {tenantOrgsLoading && <Loader2 className="w-3 h-3 animate-spin text-zinc-400" />}
                </div>

                {tenantOrgs.length === 0 ? (
                  <div className="p-4 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center space-y-1.5">
                    <p className="text-xs font-medium text-zinc-600 dark:text-zinc-300">No tenant organizations provisioned yet.</p>
                    <p className="text-[11px] text-zinc-400">Use Organizations &amp; Limits to provision your first Tenant Organization.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {tenantOrgs.map((org) => {
                      const isActive = activeTenantOrg?.id === org.id;
                      const isSuspended = org.status === 'SUSPENDED';

                      return (
                        <button
                          key={org.id}
                          type="button"
                          disabled={isSuspended}
                          onClick={() => handleEnterTenantOrg(org)}
                          className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between gap-2.5 ${
                            isSuspended
                              ? 'opacity-50 cursor-not-allowed bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800'
                              : isActive
                              ? 'bg-indigo-50/50 dark:bg-indigo-500/10 border-indigo-500/40 ring-1 ring-indigo-500/20 cursor-pointer'
                              : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-100/60 dark:hover:bg-zinc-800/80 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xs font-bold shrink-0">
                                {org.name[0]?.toUpperCase() || 'T'}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">{org.name}</p>
                                <p className="text-[10px] text-zinc-400 font-mono truncate">{org.slug}</p>
                              </div>
                            </div>
                            {isActive && (
                              <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full shrink-0">
                                <Check className="w-3 h-3" />
                                <span>Active</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded-md">
                              {org.plan}
                            </span>
                            <span className="text-zinc-400 font-mono truncate">
                              {org.region} · {org.status}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Parent Org All-Roles RBAC Selector */}
              <div className="space-y-1.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Parent Org RBAC Clearance (All Roles Available)
                  </span>
                  <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                    Current: {(assumedRole || 'SUPER_ADMIN').replace('_', ' ')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_CATALOG.map((spec) => {
                    const selected = (assumedRole || 'SUPER_ADMIN') === spec.role;
                    const disabledInGov = isGoverningMode && spec.role !== 'SUPER_ADMIN';
                    return (
                      <button
                        key={spec.role}
                        type="button"
                        disabled={disabledInGov}
                        onClick={() => {
                          setAssumedRole(spec.role === 'SUPER_ADMIN' ? null : (spec.role as UserRole));
                          setDevSwitcherOpen(false);
                        }}
                        title={
                          disabledInGov
                            ? 'Open a Tenant Organization above to preview tenant-scoped roles'
                            : spec.summary
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors ${
                          disabledInGov
                            ? 'opacity-40 cursor-not-allowed bg-zinc-100 dark:bg-zinc-800 text-zinc-400'
                            : selected
                            ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 cursor-pointer'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer'
                        }`}
                      >
                        {spec.role.replace('_', ' ')}
                      </button>
                    );
                  })}
                </div>
                {isGoverningMode && (
                  <p className="text-[10px] text-zinc-400">
                    Governing Org holds all privileges (`SUPER ADMIN`). Enter any Tenant Organization above to test individual tenant roles.
                  </p>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
              <span>Each Tenant Organization runs an isolated QuestO workspace scoped by org ID.</span>
              <button
                type="button"
                onClick={() => setDevSwitcherOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-medium cursor-pointer"
              >
                Close
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Sentinel Agent Command & Execution Center */}
      {agentOpen && (() => {
        const isContributor = ['INTERN', 'ENGINEER'].includes(user?.role || '');
        const presets = isContributor
          ? [
              'Prioritize my open quests today',
              'Summarize blockers & sprint velocity',
              'Check my leave & PTO status',
              'Review upcoming scheduled meetings',
            ]
          : [
              'Triage blockers & draft unblocking actions',
              'Sprint velocity & stage bottlenecks',
              'Approve & rebalance pending leaves',
              'Executive workspace & hiring brief',
            ];

        const metricToneMap = {
          neutral: 'bg-zinc-100/80 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-800',
          indigo: 'bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-800 dark:text-indigo-200 border-indigo-200/70 dark:border-indigo-500/20',
          emerald: 'bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border-emerald-200/70 dark:border-emerald-500/20',
          amber: 'bg-amber-50/70 dark:bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-200/70 dark:border-amber-500/20',
          rose: 'bg-rose-50/70 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200 border-rose-200/70 dark:border-rose-500/20',
        };

        const insightTagStyles: Record<string, string> = {
          BLOCKER: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
          VELOCITY: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300',
          CAPACITY: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
          HIRING: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
          MEETING: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
          STREAK: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
        };

        const copyBrief = async () => {
          if (!agentResult) return;
          const lines = [
            `# ${agentResult.title}`,
            agentResult.summary,
            '',
            ...(agentResult.insights?.map((i) => `- [${i.tag}] ${i.text}`) || agentResult.highlights.map((h) => `- ${h}`)),
          ].join('\n');
          try {
            await navigator.clipboard.writeText(lines);
            setAgentCopied(true);
            setTimeout(() => setAgentCopied(false), 1800);
          } catch {
            // Clipboard unavailable
          }
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-sm overflow-y-auto"
            onClick={() => setAgentOpen(false)}
          >
            <div
              className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl max-w-3xl w-full flex flex-col max-h-[90vh] overflow-hidden shadow-[0_24px_64px_-12px_rgba(0,0,0,0.28)] animate-in fade-in zoom-in-95 duration-150 my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Command Bar Header */}
              <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-zinc-900">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-white truncate">
                        Questo Sentinel Command Center
                      </h3>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                        {user?.role} · {user?.name?.split(' ')[0]}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">
                      Real-time workspace diagnosis, RBAC-gated operations & multi-turn copilot · ⌘K
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {agentHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAgentHistory([]);
                        setAgentResult(null);
                        setAgentPrompt('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      title="Clear conversation session"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span className="hidden sm:inline">Reset</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAgentOpen(false)}
                    className="p-2 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    aria-label="Close Sentinel Agent"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Search / Command Input + Role Presets */}
              <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 space-y-3 bg-[#FAFAFB] dark:bg-zinc-950/50 shrink-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRunAgent(agentPrompt);
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-zinc-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={agentPrompt}
                      onChange={(e) => setAgentPrompt(e.target.value)}
                      placeholder="Ask Sentinel to diagnose blockers, check PTO impact, or propose actions..."
                      className="w-full h-10 pl-10 pr-4 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={agentLoading || !agentPrompt.trim()}
                    className="h-10 px-5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0 transition-all"
                  >
                    {agentLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Analyzing</span>
                      </>
                    ) : (
                      <span>Run Command</span>
                    )}
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void handleRunAgent(preset)}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                        agentPrompt === preset
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-400'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Intelligence Workspace */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-white dark:bg-zinc-900">
                {/* Session Breadcrumb History */}
                {agentHistory.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 shrink-0 mr-1">
                      History:
                    </span>
                    {agentHistory.map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setAgentPrompt(item.prompt);
                          setAgentResult(item.result);
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 transition-colors cursor-pointer ${
                          agentResult?.title === item.result.title && agentPrompt === item.prompt
                            ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        {item.prompt.slice(0, 28)}{item.prompt.length > 28 ? '…' : ''}
                      </button>
                    ))}
                  </div>
                )}

                {agentLoading && !agentResult ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
                    <Loader2 className="w-6 h-6 text-indigo-500 animate-spin" />
                    <p className="text-xs font-medium text-zinc-500">Aggregating live tasks, standups, PTO & talent telemetry...</p>
                  </div>
                ) : agentResult ? (
                  <div className="space-y-5">
                    {/* Live Metrics Pulse Strip */}
                    {agentResult.metrics && agentResult.metrics.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {agentResult.metrics.map((m) => (
                          <div
                            key={m.label}
                            className={`px-3.5 py-2.5 rounded-2xl border ${metricToneMap[m.tone] || metricToneMap.neutral}`}
                          >
                            <span className="block text-[10px] font-medium opacity-75">{m.label}</span>
                            <span className="text-lg font-semibold tracking-tight tabular-nums">{m.value}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Primary Executive Diagnosis Card */}
                    <div className="p-5 rounded-2xl bg-[#FAFAFB] dark:bg-zinc-950/70 border border-zinc-200/80 dark:border-zinc-800 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {agentResult.severity && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                                agentResult.severity === 'critical'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                  : agentResult.severity === 'attention'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  agentResult.severity === 'critical'
                                    ? 'bg-rose-500'
                                    : agentResult.severity === 'attention'
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                }`}
                              />
                              {agentResult.severity}
                            </span>
                          )}
                          <h4 className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-white">
                            {agentResult.title}
                          </h4>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                              agentResult.provider && agentResult.provider !== 'local-fallback'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500'
                            }`}
                          >
                            {agentResult.provider && agentResult.provider !== 'local-fallback'
                              ? `Live: ${agentResult.provider}`
                              : 'Telemetry Engine'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyBrief()}
                            className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            title="Copy brief as Markdown"
                          >
                            {agentCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {agentResult.summary}
                      </p>

                      {/* Tagged Structured Insights */}
                      <div className="space-y-2 pt-1">
                        {(agentResult.insights && agentResult.insights.length > 0
                          ? agentResult.insights
                          : agentResult.highlights.map((text) => ({ tag: 'VELOCITY' as const, text }))
                        ).map((insight, idx) => (
                          <div key={idx} className="flex items-start gap-2.5 text-xs">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider shrink-0 mt-0.5 ${
                                insightTagStyles[insight.tag] || insightTagStyles.VELOCITY
                              }`}
                            >
                              {insight.tag}
                            </span>
                            <span className="text-zinc-600 dark:text-zinc-300 leading-snug">{insight.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* One-Click Executable Operational Actions (Human-in-the-Loop) */}
                    {agentResult.proposedActions && agentResult.proposedActions.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                            <Zap className="w-3 h-3 text-indigo-500" />
                            Executable Operations (1-Click Apply)
                          </span>
                          <span className="text-[10px] text-zinc-400">Protected by {user?.role} RBAC</span>
                        </div>
                        <div className="space-y-2">
                          {agentResult.proposedActions.map((action) => {
                            const statusMsg = executedActions[action.id];
                            const isRunning = executingActionId === action.id;
                            const isDone = Boolean(statusMsg && !statusMsg.startsWith('Error:'));
                            return (
                              <div
                                key={action.id}
                                className="p-3.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                                    {action.label}
                                  </p>
                                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-snug">
                                    {action.description}
                                  </p>
                                  <p className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                                    {statusMsg || action.impactNote}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  disabled={isRunning || isDone}
                                  onClick={() => void handleExecuteAgentAction(action)}
                                  className={`px-3.5 py-2 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                                    isDone
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 cursor-default'
                                      : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs disabled:opacity-50'
                                  }`}
                                >
                                  {isRunning ? (
                                    <>
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      <span>Applying...</span>
                                    </>
                                  ) : isDone ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Executed</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3 h-3 fill-current" />
                                      <span>Execute</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Follow-Ups + Deep Link Footer */}
                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {agentResult.followUps?.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void handleRunAgent(q)}
                            className="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/15 text-[11px] font-medium text-zinc-600 hover:text-indigo-600 dark:text-zinc-300 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                          >
                            ↳ {q}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const targetRoute = agentResult.recommendedRoute || '/app';
                          const allowed =
                            (!targetRoute.startsWith('/app/platform') || PERMISSIONS.canAccessPlatformControlPlane(user)) &&
                            (!targetRoute.startsWith('/app/users') || PERMISSIONS.canManageUsers(user)) &&
                            (!targetRoute.startsWith('/app/settings') || PERMISSIONS.canManageSettings(user)) &&
                            (!targetRoute.startsWith('/app/talent') || PERMISSIONS.canAccessTalent(user)) &&
                            (!targetRoute.startsWith('/app/analytics') || PERMISSIONS.canViewTeamAnalytics(user));
                          navigate(allowed && targetRoute.startsWith('/app') ? targetRoute : '/app');
                          setAgentOpen(false);
                        }}
                        className="px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer self-end sm:self-auto"
                      >
                        <span>{agentResult.recommendedLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mandatory First-Login Password Rotation Modal */}
      {user?.mustChangePassword && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-2xl space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                  Activate Your Account
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                  For security, rotate your emailed temporary password before entering <strong className="text-zinc-800 dark:text-zinc-200">{user.companyName}</strong>.
                </p>
              </div>
            </div>

            <form onSubmit={handleRotatePassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Temporary Password (From Email)
                </label>
                <input
                  type="password"
                  required
                  value={rotationCurrentPw}
                  onChange={(e) => setRotationCurrentPw(e.target.value)}
                  placeholder="Enter emailed temporary password"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  New Personal Password
                </label>
                <input
                  type="password"
                  required
                  value={rotationNewPw}
                  onChange={(e) => setRotationNewPw(e.target.value)}
                  placeholder="10+ chars, upper, lower, number & symbol"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  value={rotationConfirmPw}
                  onChange={(e) => setRotationConfirmPw(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {rotationError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-xs text-rose-700 dark:text-rose-400">
                  {rotationError}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                >
                  Sign Out
                </button>
                <button
                  type="submit"
                  disabled={rotatingPw}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{rotatingPw ? 'Securing Account...' : 'Set Password & Enter'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
