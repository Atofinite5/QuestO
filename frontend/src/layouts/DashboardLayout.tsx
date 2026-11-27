/**
 * Questo Enterprise 2.0 — Dashboard Shell Layout
 * 
 * Professional sidebar navigation + top bar + content area.
 * Dynamic Role-Based Access Control (RBAC) navigation.
 */

import React, { useState } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, ClipboardList, ListChecks, Map as MapIcon,
  Users, UserPlus, CalendarOff, Video, BarChart3, Settings,
  LogOut, Search, Bell, ExternalLink, Sparkles, PanelLeftClose,
  PanelLeft, Sun, Moon, Zap, Building2, Check, X, ShieldAlert,
  Server, CheckCircle2, BellRing, ChevronsUpDown
} from 'lucide-react';
import { useAuth, DevAccount } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useNotifications } from '../contexts/NotificationContext';
import { ApiService, AgentResponse } from '../services/api';
import { Logo } from '../components/ui/Logo';
import { PERMISSIONS } from '../lib/permissions';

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
  const { user, logout, devAccounts, loginAsDevUser } = useAuth();
  const { darkMode, toggleTheme } = useTheme();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearNotification } = useNotifications();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [devSwitcherOpen, setDevSwitcherOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentResult, setAgentResult] = useState<AgentResponse | null>(null);

  const handleRunAgent = async (promptText: string) => {
    if (!promptText.trim()) return;
    setAgentPrompt(promptText);
    setAgentLoading(true);
    const res = await ApiService.runAgentPrompt(promptText, user?.role);
    setAgentResult(res);
    setAgentLoading(false);
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleSwitchAccount = async (account: DevAccount) => {
    await loginAsDevUser(account);
    setDevSwitcherOpen(false);
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    setAgentResult(null);

    const p = location.pathname;
    if (
      (p.startsWith('/app/platform') && !PERMISSIONS.canAccessPlatformControlPlane(account.role)) ||
      (p.startsWith('/app/talent') && !PERMISSIONS.canAccessTalent(account.role)) ||
      (p.startsWith('/app/settings') && !PERMISSIONS.canAccessSettings(account.role))
    ) {
      navigate('/app', { replace: true });
    }
  };

  const role = user?.role;

  // Build role-tailored sidebar navigation ordered by workflow & frequency
  const sections: SidebarSection[] = [];

  // Super Admin Platform section
  if (PERMISSIONS.canAccessPlatformControlPlane(role)) {
    sections.push({
      title: 'PLATFORM',
      links: [
        { label: 'Organizations & Limits', path: '/app/platform', icon: <Server className="w-4 h-4 text-rose-500" /> },
      ],
    });
  }

  // Command & Insights (Telemetry together)
  sections.push({
    title: 'COMMAND',
    links: [
      { label: 'Dashboard', path: '/app', icon: <LayoutDashboard className="w-4 h-4" /> },
      { label: 'Analytics', path: '/app/analytics', icon: <BarChart3 className="w-4 h-4" /> },
    ],
  });

  // Execution & Cadence (Daily -> Sprint -> Strategic -> Syncs)
  sections.push({
    title: 'EXECUTION',
    links: [
      { label: 'Daily Standups', path: '/app/standups', icon: <ClipboardList className="w-4 h-4" /> },
      { label: 'Tasks & Quests', path: '/app/tasks', icon: <ListChecks className="w-4 h-4" /> },
      { label: 'Roadmaps', path: '/app/roadmaps', icon: <MapIcon className="w-4 h-4" /> },
      { label: 'Meetings', path: '/app/meetings', icon: <Video className="w-4 h-4" /> },
    ],
  });

  // People & Growth (Directory -> Availability -> Hiring)
  const peopleLinks: SidebarLink[] = [
    { label: 'Team', path: '/app/team', icon: <Users className="w-4 h-4" /> },
    { label: 'Leaves & PTO', path: '/app/leaves', icon: <CalendarOff className="w-4 h-4" /> },
  ];

  if (PERMISSIONS.canAccessTalent(role)) {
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

  const isActivePath = (path: string) => {
    if (path === '/app') return location.pathname === '/app';
    return location.pathname.startsWith(path);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full select-none">
      {/* Brand Header (macOS / Airbnb Vibrancy Style) */}
      <div className={`flex items-center justify-between pt-4 pb-3 px-3.5 shrink-0 ${sidebarCollapsed ? 'flex-col gap-2 px-2' : ''}`}>
        <div className={`flex items-center gap-2.5 min-w-0 ${sidebarCollapsed ? 'justify-center' : ''}`}>
          <div className="relative flex items-center justify-center rounded-xl p-0.5 bg-white dark:bg-zinc-900 shadow-xs ring-1 ring-zinc-200/80 dark:ring-zinc-800 shrink-0">
            <Logo size={26} className="w-6.5 h-6.5" />
          </div>
          {!sidebarCollapsed && (
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[14px] tracking-[-0.015em] text-zinc-950 dark:text-white truncate">
                  Questo
                </span>
                <span className="px-1.5 py-0.2 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 text-[9px] font-semibold tracking-wide">
                  2.0
                </span>
              </div>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-normal truncate">
                Enterprise OS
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

      {/* Bottom Dock: Settings, Dev Switcher & Profile Card */}
      <div className="px-3 pb-3 pt-2 space-y-2 shrink-0">
        {/* Settings link — only shown if user has settings clearance */}
        {PERMISSIONS.canAccessSettings(role) && (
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

        {/* Subtle Dev Switcher Pill */}
        <button
          type="button"
          onClick={() => setDevSwitcherOpen(true)}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/[0.08] hover:bg-amber-500/[0.14] text-amber-700 dark:text-amber-400 ring-1 ring-amber-500/20 text-[11px] font-medium transition-all active:scale-[0.98] cursor-pointer ${
            sidebarCollapsed ? 'justify-center px-2' : ''
          }`}
          title="Switch role in development"
        >
          <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          {!sidebarCollapsed && (
            <span className="truncate">
              Role: <span className="font-semibold">{user?.role?.replace('_', ' ') || 'User'}</span>
            </span>
          )}
        </button>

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
                  <button
                    type="button"
                    onClick={() => { setDevSwitcherOpen(true); setUserMenuOpen(false); }}
                    className="flex items-center gap-2 w-full px-2.5 py-2 rounded-xl text-xs text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10 transition-colors font-medium cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Dev Role Switcher
                  </button>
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

            {/* Tenant badge */}
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Building2 className="w-3.5 h-3.5 text-indigo-500" />
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">{user?.companyName || 'Questo'}</span>
              <span className="text-zinc-300 dark:text-zinc-700">•</span>
              <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full ${
                user?.role === 'SUPER_ADMIN' 
                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                  : user?.role === 'CEO'
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                  : user?.role === 'CTO'
                  ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
              }`}>
                {user?.role?.replace('_', ' ')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Dev Switcher Pill (Top Bar) */}
            <button
              type="button"
              onClick={() => setDevSwitcherOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>Switch Role</span>
            </button>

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

            {/* Quick Agent Action */}
            <button
              type="button"
              onClick={() => {
                setAgentOpen(true);
                if (!agentResult) handleRunAgent('Summarize blockers and sprint velocity');
              }}
              className="hidden sm:flex items-center gap-1.5 px-3 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Agent Action
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto">
          <Outlet key={user?.id || 'anon'} />
        </main>
      </div>

      {/* Dev Role Switcher Modal */}
      {devSwitcherOpen && (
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
                <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                    Fast Role & Tenant Switcher
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Switch personas instantly to verify dynamic navigation and role-based clearance permissions.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDevSwitcherOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[60vh] overflow-y-auto pr-1">
              {devAccounts.map((acc) => {
                const isActive = user?.email === acc.email;

                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => handleSwitchAccount(acc)}
                    className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between gap-2.5 ${
                      isActive
                        ? 'bg-indigo-50/50 dark:bg-indigo-500/10 border-indigo-500/40 ring-1 ring-indigo-500/20'
                        : 'bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-100/60 dark:hover:bg-zinc-800/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${acc.avatarColor} flex items-center justify-center text-white text-[11px] font-bold shrink-0`}>
                          {acc.name.split(' ').map(p => p[0]).join('').slice(0, 2)}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">{acc.name}</p>
                          <p className="text-[10px] text-zinc-400 font-mono truncate">{acc.email}</p>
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
                        {acc.role.replace('_', ' ')}
                      </span>
                      <span className="text-zinc-400 truncate max-w-[140px]">
                        {acc.companyName}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
              <span>Notice how the sidebar navigation adapts automatically when you change personas.</span>
              <button
                type="button"
                onClick={() => setDevSwitcherOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-medium"
              >
                Close
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Sentinel Agent Copilot Modal */}
      {agentOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs" onClick={() => setAgentOpen(false)}>
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl max-w-xl w-full p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Questo Sentinel Agent</h3>
                  <p className="text-[11px] text-zinc-400">Live workspace telemetry & executive brief</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAgentOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Who is blocked right now?',
                'Show XP & team velocity',
                'Check pending leaves & PTO',
                'Executive workspace brief',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleRunAgent(preset)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-indigo-50 dark:bg-zinc-800 dark:hover:bg-indigo-500/15 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:text-indigo-600 transition-colors cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunAgent(agentPrompt);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={agentPrompt}
                onChange={(e) => setAgentPrompt(e.target.value)}
                placeholder="Ask Sentinel about blockers, XP, leaves, or tasks..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={agentLoading}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {agentLoading ? 'Thinking...' : 'Run'}
              </button>
            </form>

            {agentResult && (
              <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200/80 dark:border-zinc-800 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-zinc-950 dark:text-white">{agentResult.title}</div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                    agentResult.provider && agentResult.provider !== 'local-fallback'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500'
                  }`}>
                    {agentResult.provider && agentResult.provider !== 'local-fallback' ? `Live: ${agentResult.provider}` : 'Telemetry Engine'}
                  </span>
                </div>
                <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed">{agentResult.summary}</p>
                {agentResult.highlights.length > 0 && (
                  <ul className="space-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 list-disc list-inside">
                    {agentResult.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}
                <div className="pt-2 border-t border-zinc-200/60 dark:border-zinc-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      navigate(agentResult.recommendedRoute);
                      setAgentOpen(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-[11px] font-semibold cursor-pointer"
                  >
                    {agentResult.recommendedLabel} →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
