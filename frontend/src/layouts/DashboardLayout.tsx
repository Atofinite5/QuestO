/**
 * Questo Enterprise — Swiss Editorial Application Shell
 *
 * Preserves Phase 2 Swiss Editorial sidebar/topbar/search/Create-New shell
 * alongside origin/main's Sentinel Agent Command & Execution Center.
 */

import React, { useEffect, useState } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardList,
  ListChecks,
  FolderKanban,
  Map as MapIcon,
  Users,
  UserPlus,
  CalendarOff,
  Video,
  BarChart3,
  Settings,
  LogOut,
  Search,
  Bell,
  ExternalLink,
  Sparkles,
  PanelLeftClose,
  PanelLeft,
  Sun,
  Moon,
  Zap,
  Check,
  X,
  ShieldAlert,
  Server,
  CheckCircle2,
  BellRing,
  ChevronsUpDown,
  Plus,
  ChevronDown,
  Loader2,
  Copy,
  RotateCcw,
  Play,
  ArrowRight,
} from 'lucide-react';
import { useAuth, DevAccount } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useNotifications } from '../contexts/NotificationContext';
import { ApiService, AgentResponse, AgentProposedAction } from '../services/api';
import { Logo } from '../components/ui/Logo';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Modal } from '../components/ui/Modal';
import { AppCommandPalette } from '../components/AppCommandPalette';
import { PERMISSIONS } from '../lib/permissions';
import { cn } from '../lib/cn';

interface SidebarLink {
  label: string;
  path: string;
  icon: React.ReactNode;
  badge?: number;
}

interface SidebarSection {
  title: string;
  links: SidebarLink[];
}

export const DashboardLayout: React.FC = () => {
  const { user, logout, devAccounts, loginAsDevUser } = useAuth();
  const { darkMode, toggleTheme } = useTheme();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearNotification, addNotification } =
    useNotifications();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [topProfileOpen, setTopProfileOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [devSwitcherOpen, setDevSwitcherOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Sentinel Agent Command & Execution Center state
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentResult, setAgentResult] = useState<AgentResponse | null>(null);
  const [agentHistory, setAgentHistory] = useState<Array<{ prompt: string; result: AgentResponse }>>([]);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [executedActions, setExecutedActions] = useState<Record<string, string>>({});
  const [agentCopied, setAgentCopied] = useState(false);

  const openSentinelCenter = () => {
    setAgentOpen(true);
    if (!agentResult) {
      const isContributor = ['INTERN', 'ENGINEER', 'TRIAL_CANDIDATE'].includes(user?.role || '');
      const defaultPrompt = isContributor
        ? 'Prioritize my open quests today'
        : 'Triage blockers & draft unblocking actions';
      void handleRunAgent(defaultPrompt, true);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (agentOpen) setAgentOpen(false);
        if (mobileMenuOpen) setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agentOpen, mobileMenuOpen]);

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
      setAgentHistory((prev) =>
        clearHistory ? [{ prompt: clean, result: res }] : [...prev, { prompt: clean, result: res }]
      );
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
        title: `Sentinel Executed: ${action.label}`,
        message: result.message,
        type:
          action.type === 'approve_leave'
            ? 'leave'
            : action.type === 'acknowledge_blocker'
            ? 'blocker'
            : 'quest',
        actionUrl:
          action.type === 'approve_leave'
            ? '/app/leaves'
            : action.type === 'acknowledge_blocker'
            ? '/app/standups'
            : '/app/tasks',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: user?.email ? [user.email] : undefined,
      });
      if (agentPrompt) {
        await handleRunAgent(agentPrompt);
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

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleSwitchAccount = async (account: DevAccount) => {
    await loginAsDevUser(account);
    setDevSwitcherOpen(false);
    setUserMenuOpen(false);
    setTopProfileOpen(false);
    setMobileMenuOpen(false);
    setAgentResult(null);
    setAgentHistory([]);
    setExecutedActions({});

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

  const sections: SidebarSection[] = [];

  if (PERMISSIONS.canAccessPlatformControlPlane(role)) {
    sections.push({
      title: 'Platform',
      links: [
        {
          label: 'Organizations',
          path: '/app/platform',
          icon: <Server className="w-[17px] h-[17px]" strokeWidth={1.75} />,
        },
      ],
    });
  }

  sections.push({
    title: 'Workspace',
    links: [
      {
        label: 'Dashboard',
        path: '/app',
        icon: <LayoutDashboard className="w-[17px] h-[17px]" strokeWidth={1.75} />,
      },
      {
        label: 'Tasks',
        path: '/app/tasks',
        icon: <ListChecks className="w-[17px] h-[17px]" strokeWidth={1.75} />,
      },
      {
        label: 'Standups',
        path: '/app/standups',
        icon: <ClipboardList className="w-[17px] h-[17px]" strokeWidth={1.75} />,
      },
      {
        label: 'Projects',
        path: '/app/projects',
        icon: <FolderKanban className="w-[17px] h-[17px]" strokeWidth={1.75} />,
      },
      {
        label: 'Roadmaps',
        path: '/app/roadmaps',
        icon: <MapIcon className="w-[17px] h-[17px]" strokeWidth={1.75} />,
      },
    ],
  });

  const peopleLinks: SidebarLink[] = [
    {
      label: 'Team',
      path: '/app/team',
      icon: <Users className="w-[17px] h-[17px]" strokeWidth={1.75} />,
    },
    ...(PERMISSIONS.canAccessTalent(role)
      ? [
          {
            label: 'Recruitment',
            path: '/app/talent',
            icon: <UserPlus className="w-[17px] h-[17px]" strokeWidth={1.75} />,
          },
        ]
      : []),
    {
      label: 'Meetings',
      path: '/app/meetings',
      icon: <Video className="w-[17px] h-[17px]" strokeWidth={1.75} />,
    },
    {
      label: 'Leave Management',
      path: '/app/leaves',
      icon: <CalendarOff className="w-[17px] h-[17px]" strokeWidth={1.75} />,
    },
  ];

  sections.push({
    title: 'Organization',
    links: peopleLinks,
  });

  sections.push({
    title: 'Intelligence',
    links: [
      {
        label: 'Analytics',
        path: '/app/analytics',
        icon: <BarChart3 className="w-[17px] h-[17px]" strokeWidth={1.75} />,
      },
      ...(PERMISSIONS.canAccessSettings(role)
        ? [
            {
              label: 'Settings',
              path: '/app/settings',
              icon: <Settings className="w-[17px] h-[17px]" strokeWidth={1.75} />,
            },
          ]
        : []),
    ],
  });

  const isActivePath = (path: string) => {
    if (path === '/app') return location.pathname === '/app';
    return location.pathname.startsWith(path);
  };

  const formattedDate = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const createNewItems = [
    {
      label: 'New Task',
      description: 'Add a work item to the sprint board',
      icon: <ListChecks className="w-4 h-4 text-[#4355DB]" />,
      onClick: () => navigate('/app/tasks'),
    },
    {
      label: 'Submit Daily Standup',
      description: 'Log today’s progress and blockers',
      icon: <ClipboardList className="w-4 h-4 text-[#269B68]" />,
      onClick: () => navigate('/app/standups'),
    },
    ...(PERMISSIONS.canCreateRoadmaps(role)
      ? [
          {
            label: 'New Project / Roadmap',
            description: 'Generate milestones from an initiative',
            icon: <MapIcon className="w-4 h-4 text-[#E99A58]" />,
            onClick: () => navigate('/app/roadmaps'),
          },
        ]
      : []),
    {
      label: 'Schedule Meeting',
      description: 'Coordinate 1-on-1 or sprint sync',
      icon: <Video className="w-4 h-4 text-[#7C5CDB]" />,
      onClick: () => navigate('/app/meetings'),
    },
    {
      label: 'Request Leave',
      description: 'Submit PTO or exam/study leave',
      icon: <CalendarOff className="w-4 h-4 text-[#E5A13D]" />,
      onClick: () => navigate('/app/leaves'),
    },
    {
      label: 'Sentinel Command Center',
      description: 'Diagnose blockers & execute AI actions',
      icon: <Sparkles className="w-4 h-4 text-[#4355DB]" />,
      onClick: openSentinelCenter,
    },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full select-none">
      {/* Brand Header */}
      <div
        className={cn(
          'flex items-center justify-between h-14 px-3.5 border-b border-line shrink-0',
          sidebarCollapsed && 'justify-center px-2'
        )}
      >
        <button
          type="button"
          onClick={() => navigate('/app')}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer focus:outline-none"
        >
          <Logo size={30} className="w-7.5 h-7.5 shrink-0" />
          {!sidebarCollapsed && (
            <div className="flex flex-col min-w-0">
              <span className="font-semibold text-[15px] tracking-[-0.02em] text-ink-primary leading-none">
                Questo
              </span>
              <span className="text-[10px] text-ink-secondary font-medium truncate mt-1">
                {user?.companyName || 'Enterprise OS'}
              </span>
            </div>
          )}
        </button>

        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            className="hidden lg:flex w-7 h-7 items-center justify-center rounded-lg text-ink-tertiary hover:text-ink-primary hover:bg-muted transition-colors cursor-pointer shrink-0"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {sidebarCollapsed && (
        <div className="hidden lg:flex justify-center pt-2.5 px-2">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            className="w-9 h-8 flex items-center justify-center rounded-lg text-ink-tertiary hover:text-ink-primary hover:bg-muted transition-colors cursor-pointer"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-5 scrollbar-none">
        {sections.map((section) => (
          <div key={section.title}>
            {!sidebarCollapsed && (
              <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-tertiary">
                {section.title}
              </div>
            )}
            <div className="space-y-0.5">
              {section.links.map((link) => {
                const active = isActivePath(link.path);
                return (
                  <NavLink
                    key={link.path}
                    to={link.path}
                    end={link.path === '/app'}
                    onClick={() => setMobileMenuOpen(false)}
                    title={sidebarCollapsed ? link.label : undefined}
                    className={cn(
                      'group relative flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-all duration-150',
                      active
                        ? 'bg-card text-ink-primary font-semibold border border-line shadow-swiss-xs'
                        : 'text-ink-secondary font-medium border border-transparent hover:bg-muted/70 hover:text-ink-primary',
                      sidebarCollapsed && 'justify-center px-2'
                    )}
                  >
                    <span
                      className={cn(
                        'shrink-0 flex items-center justify-center transition-colors',
                        active
                          ? 'text-[#4355DB]'
                          : 'text-ink-tertiary group-hover:text-ink-primary'
                      )}
                    >
                      {link.icon}
                    </span>

                    {!sidebarCollapsed && (
                      <span className="truncate tracking-[-0.01em]">{link.label}</span>
                    )}

                    {!sidebarCollapsed && link.badge !== undefined && link.badge > 0 && (
                      <span className="ml-auto px-1.5 py-0.5 text-[10px] font-semibold rounded-full bg-[#DC6262] text-white tabular-nums">
                        {link.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom User Profile & Role Controls */}
      <div className="border-t border-line p-2.5 space-y-2 shrink-0">
        {!sidebarCollapsed ? (
          <button
            type="button"
            onClick={() => setDevSwitcherOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-apricot-soft/70 hover:bg-apricot-soft border border-[#E99A58]/25 text-[11px] font-medium text-[#9A5318] dark:text-[#E99A58] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5 truncate">
              <Zap className="w-3.5 h-3.5 text-[#E99A58] shrink-0" />
              <span className="truncate">Role: {user?.role?.replace('_', ' ') || 'User'}</span>
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">
              Switch
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setDevSwitcherOpen(true)}
            title="Switch role"
            className="w-full h-8 flex items-center justify-center rounded-lg bg-apricot-soft/70 hover:bg-apricot-soft border border-[#E99A58]/25 text-[#E99A58] transition-colors cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            className={cn(
              'flex items-center gap-2.5 w-full p-2 rounded-xl bg-card border border-line hover:border-line-strong shadow-swiss-xs transition-all cursor-pointer',
              sidebarCollapsed && 'justify-center p-1.5'
            )}
          >
            <div className="relative shrink-0">
              <div className="w-8 h-8 rounded-full bg-[#171717] dark:bg-[#F4F3EF] text-white dark:text-[#171717] flex items-center justify-center text-[11px] font-semibold">
                {user?.initials || '?'}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#269B68] ring-2 ring-card" />
            </div>

            {!sidebarCollapsed && (
              <>
                <div className="flex flex-col text-left min-w-0 flex-1">
                  <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink-primary truncate">
                    {user?.name}
                  </span>
                  <span className="text-[11px] text-ink-secondary truncate">
                    {user?.role?.replace('_', ' ')}
                  </span>
                </div>
                <ChevronsUpDown className="w-3.5 h-3.5 text-ink-tertiary shrink-0" />
              </>
            )}
          </button>

          {userMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
              <div
                className={cn(
                  'absolute z-50 bottom-full mb-2 min-w-[224px] bg-card border border-line rounded-xl shadow-swiss-lg py-1.5 overflow-hidden',
                  sidebarCollapsed ? 'left-0' : 'left-0 right-0'
                )}
              >
                <div className="px-3.5 py-2.5 border-b border-line">
                  <p className="text-xs font-semibold text-ink-primary">{user?.name}</p>
                  <p className="text-[11px] text-ink-secondary truncate">{user?.email}</p>
                  <p className="text-[10px] text-[#4355DB] font-mono mt-1 truncate">
                    {user?.companyName}
                  </p>
                </div>
                <div className="p-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDevSwitcherOpen(true);
                      setUserMenuOpen(false);
                    }}
                    className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs text-ink-primary hover:bg-muted transition-colors font-medium cursor-pointer"
                  >
                    <Zap className="w-3.5 h-3.5 text-[#E99A58]" />
                    Switch Role / Tenant
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigate('/');
                      setUserMenuOpen(false);
                    }}
                    className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs text-ink-secondary hover:text-ink-primary hover:bg-muted transition-colors cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Public Website
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleLogout();
                      setUserMenuOpen(false);
                    }}
                    className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs text-[#DC6262] hover:bg-[#DC6262]/10 transition-colors cursor-pointer"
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
    <div className="flex h-screen bg-canvas text-ink-primary overflow-hidden">
      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-[#171717]/35 backdrop-blur-[1px] z-30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed lg:static inset-y-0 left-0 z-40 bg-sidebar border-r border-line flex flex-col transition-all duration-200 ease-out shrink-0',
          sidebarCollapsed ? 'w-[72px]' : 'w-[252px]',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        {sidebarContent}
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navigation Bar */}
        <header className="h-14 border-b border-line bg-card flex items-center justify-between gap-3 px-4 lg:px-6 shrink-0 z-20">
          {/* Left: Mobile Trigger + Global Search */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden w-8 h-8 flex items-center justify-center rounded-lg border border-line text-ink-secondary hover:text-ink-primary hover:bg-muted transition-colors cursor-pointer shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2.5 h-9 px-3 rounded-xl bg-canvas border border-line hover:border-line-strong text-xs text-ink-secondary transition-colors w-full max-w-xs sm:max-w-sm cursor-pointer text-left"
            >
              <Search className="w-3.5 h-3.5 text-ink-tertiary shrink-0" />
              <span className="truncate flex-1">Search workspace, tasks, team...</span>
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-card border border-line text-[10px] font-mono text-ink-tertiary">
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Right: Date, Theme, Notifications, Agent Action, Create New, User Avatar */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <span className="hidden xl:inline-flex items-center px-2.5 py-1 rounded-lg bg-canvas border border-line text-[11px] font-medium text-ink-secondary tabular-nums">
              {formattedDate}
            </span>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={darkMode ? 'Switch to light editorial theme' : 'Switch to dark theme'}
              aria-label="Toggle theme"
              className="w-8 h-8 flex items-center justify-center rounded-lg border border-transparent hover:border-line hover:bg-muted text-ink-secondary hover:text-ink-primary transition-colors cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-[#E99A58]" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationOpen((v) => !v)}
                aria-label="Notifications"
                title="Notifications"
                className="relative w-8 h-8 flex items-center justify-center rounded-lg border border-transparent hover:border-line hover:bg-muted text-ink-secondary hover:text-ink-primary transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#DC6262] text-white font-mono text-[9px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setNotificationOpen(false)} />
                  <div className="absolute right-0 top-10 w-80 sm:w-96 rounded-xl bg-card border border-line shadow-swiss-lg z-50 overflow-hidden text-xs">
                    <div className="px-4 py-3 border-b border-line flex items-center justify-between bg-muted/35">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-ink-primary">Notifications</h3>
                        {unreadCount > 0 && <Badge color="error">{unreadCount} new</Badge>}
                      </div>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllAsRead}
                          className="text-[11px] font-semibold text-[#4355DB] hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-line">
                      {notifications.length === 0 ? (
                        <div className="p-8 text-center text-ink-secondary">
                          <CheckCircle2 className="w-7 h-7 mx-auto mb-2 text-[#269B68] opacity-60" />
                          <p className="font-semibold text-ink-primary">All caught up</p>
                          <p className="text-[11px] mt-0.5">No pending workspace notifications.</p>
                        </div>
                      ) : (
                        notifications.map((notif) => (
                          <div
                            key={notif.id}
                            onClick={() => {
                              markAsRead(notif.id);
                              if (notif.actionUrl) {
                                navigate(notif.actionUrl);
                                setNotificationOpen(false);
                              }
                            }}
                            className={cn(
                              'p-3.5 hover:bg-muted/45 cursor-pointer transition-colors flex items-start gap-3 relative',
                              !notif.read && 'bg-cobalt-soft/45'
                            )}
                          >
                            {!notif.read && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#4355DB] absolute left-1.5 top-5" />
                            )}
                            <div
                              className={cn(
                                'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                                notif.type === 'blocker'
                                  ? 'bg-[#DC6262]/12 text-[#DC6262]'
                                  : notif.type === 'quest'
                                  ? 'bg-apricot-soft text-[#D47D36]'
                                  : notif.type === 'leave'
                                  ? 'bg-[#7C5CDB]/12 text-[#7C5CDB]'
                                  : notif.type === 'nudge'
                                  ? 'bg-cobalt-soft text-[#4355DB]'
                                  : 'bg-[#269B68]/12 text-[#269B68]'
                              )}
                            >
                              {notif.type === 'blocker' && <ShieldAlert className="w-4 h-4" />}
                              {notif.type === 'quest' && <Zap className="w-4 h-4" />}
                              {notif.type === 'leave' && <CalendarOff className="w-4 h-4" />}
                              {notif.type === 'nudge' && <BellRing className="w-4 h-4" />}
                              {notif.type === 'standup' && <ClipboardList className="w-4 h-4" />}
                              {notif.type === 'directive' && <Sparkles className="w-4 h-4" />}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <p className="font-semibold text-ink-primary truncate text-xs">
                                  {notif.title}
                                </p>
                                <span className="text-[10px] text-ink-tertiary whitespace-nowrap tabular-nums">
                                  {notif.timestamp}
                                </span>
                              </div>
                              <p className="text-[11px] text-ink-secondary mt-0.5 line-clamp-2 leading-relaxed">
                                {notif.message}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                clearNotification(notif.id);
                              }}
                              className="text-ink-tertiary hover:text-ink-primary p-1 cursor-pointer"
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

            {/* Sentinel Agent Action */}
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Sparkles className="w-3.5 h-3.5 text-[#4355DB]" />}
              onClick={openSentinelCenter}
              className="hidden md:inline-flex"
            >
              Agent Action
            </Button>

            {/* Create New Action Dropdown */}
            <div className="relative">
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                rightIcon={<ChevronDown className="w-3 h-3 opacity-80 hidden sm:inline" />}
                onClick={() => setCreateMenuOpen((v) => !v)}
              >
                <span className="hidden sm:inline">Create New</span>
                <span className="sm:hidden">New</span>
              </Button>

              {createMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setCreateMenuOpen(false)} />
                  <div className="absolute right-0 top-10 w-64 rounded-xl bg-card border border-line shadow-swiss-lg z-50 p-1.5 space-y-0.5">
                    <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-tertiary">
                      Quick Create
                    </div>
                    {createNewItems.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setCreateMenuOpen(false);
                          item.onClick();
                        }}
                        className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg hover:bg-muted text-left transition-colors cursor-pointer"
                      >
                        <span className="mt-0.5 shrink-0">{item.icon}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-ink-primary">{item.label}</div>
                          <div className="text-[11px] text-ink-secondary truncate">
                            {item.description}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* User Avatar (Top Nav) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setTopProfileOpen((v) => !v)}
                aria-label="Account menu"
                className="flex items-center gap-2 pl-1 pr-1.5 py-1 rounded-full border border-line bg-canvas hover:border-line-strong transition-colors cursor-pointer"
              >
                <div className="w-6.5 h-6.5 rounded-full bg-[#171717] dark:bg-[#F4F3EF] text-white dark:text-[#171717] flex items-center justify-center text-[10px] font-semibold">
                  {user?.initials || '?'}
                </div>
                <span className="hidden md:inline text-xs font-medium text-ink-primary max-w-[100px] truncate">
                  {user?.name?.split(' ')[0]}
                </span>
              </button>

              {topProfileOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setTopProfileOpen(false)} />
                  <div className="absolute right-0 top-10 w-60 rounded-xl bg-card border border-line shadow-swiss-lg z-50 overflow-hidden">
                    <div className="px-3.5 py-3 border-b border-line">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink-primary truncate">
                          {user?.name}
                        </span>
                        <Badge color="cobalt">{user?.role?.replace('_', ' ')}</Badge>
                      </div>
                      <p className="text-[11px] text-ink-secondary truncate mt-0.5">
                        {user?.email}
                      </p>
                      <p className="text-[10px] text-ink-tertiary truncate mt-0.5">
                        {user?.companyName}
                      </p>
                    </div>
                    <div className="p-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTopProfileOpen(false);
                          setDevSwitcherOpen(true);
                        }}
                        className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs text-ink-primary hover:bg-muted transition-colors cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5 text-[#E99A58]" />
                        Switch Role / Tenant
                      </button>
                      {PERMISSIONS.canAccessSettings(role) && (
                        <button
                          type="button"
                          onClick={() => {
                            setTopProfileOpen(false);
                            navigate('/app/settings');
                          }}
                          className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs text-ink-secondary hover:text-ink-primary hover:bg-muted transition-colors cursor-pointer"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          Workspace Settings
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setTopProfileOpen(false);
                          handleLogout();
                        }}
                        className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-xs text-[#DC6262] hover:bg-[#DC6262]/10 transition-colors cursor-pointer"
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
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto bg-canvas">
          <Outlet key={user?.id || 'anon'} />
        </main>
      </div>

      {/* Global Search / Command Palette */}
      <AppCommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenSentinel={openSentinelCenter}
        onOpenRoleSwitcher={() => setDevSwitcherOpen(true)}
      />

      {/* Role & Tenant Switcher Modal */}
      <Modal
        open={devSwitcherOpen}
        onClose={() => setDevSwitcherOpen(false)}
        title="Role & Tenant Switcher"
        subtitle="Switch personas to inspect role-based navigation and permissions."
        icon={<Zap className="w-4 h-4 text-[#E99A58]" />}
        size="lg"
        footer={
          <Button variant="secondary" size="sm" onClick={() => setDevSwitcherOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {devAccounts.map((acc) => {
            const isActive = user?.email === acc.email;
            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => handleSwitchAccount(acc)}
                className={cn(
                  'p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-2.5 cursor-pointer',
                  isActive
                    ? 'bg-cobalt-soft/55 border-[#4355DB]/40 ring-1 ring-[#4355DB]/20'
                    : 'bg-canvas border-line hover:border-line-strong hover:bg-muted/45'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#171717] dark:bg-[#F4F3EF] text-white dark:text-[#171717] flex items-center justify-center text-[11px] font-semibold shrink-0">
                      {acc.name
                        .split(' ')
                        .map((p) => p[0])
                        .join('')
                        .slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink-primary truncate">{acc.name}</p>
                      <p className="text-[10px] text-ink-secondary font-mono truncate">{acc.email}</p>
                    </div>
                  </div>
                  {isActive && (
                    <Badge color="success">
                      <Check className="w-3 h-3" />
                      Active
                    </Badge>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <Badge color="cobalt">{acc.role.replace('_', ' ')}</Badge>
                  <span className="text-ink-secondary truncate max-w-[150px]">
                    {acc.companyName}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Sentinel Agent Command & Execution Center */}
      {agentOpen && (() => {
        const isContributor = ['INTERN', 'ENGINEER', 'TRIAL_CANDIDATE'].includes(user?.role || '');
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
          neutral: 'bg-canvas text-ink-primary border-line',
          indigo: 'bg-cobalt-soft text-cobalt-ink border-[#4355DB]/25',
          emerald: 'bg-[#269B68]/10 text-[#1E7E54] dark:text-[#4BC48F] border-[#269B68]/25',
          amber: 'bg-apricot-soft text-[#9A5318] dark:text-[#E99A58] border-[#E99A58]/30',
          rose: 'bg-[#DC6262]/10 text-[#B84343] dark:text-[#EC8787] border-[#DC6262]/25',
        };

        const insightTagStyles: Record<string, string> = {
          BLOCKER: 'bg-[#DC6262]/12 text-[#B84343] dark:text-[#EC8787]',
          VELOCITY: 'bg-cobalt-soft text-cobalt-ink',
          CAPACITY: 'bg-apricot-soft text-[#9A5318] dark:text-[#E99A58]',
          HIRING: 'bg-[#269B68]/12 text-[#1E7E54] dark:text-[#4BC48F]',
          MEETING: 'bg-cobalt-soft text-[#4355DB]',
          STREAK: 'bg-[#7C5CDB]/12 text-[#6142BC] dark:text-[#A992EB]',
        };

        const copyBrief = async () => {
          if (!agentResult) return;
          const lines = [
            `# ${agentResult.title}`,
            agentResult.summary,
            '',
            ...(agentResult.insights?.map((i) => `- [${i.tag}] ${i.text}`) ||
              agentResult.highlights.map((h) => `- ${h}`)),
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
            className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-5 bg-[#171717]/45 backdrop-blur-[2px] overflow-y-auto"
            onClick={() => setAgentOpen(false)}
          >
            <div
              className="bg-card border border-line rounded-2xl max-w-3xl w-full flex flex-col max-h-[90vh] overflow-hidden shadow-swiss-lg my-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0 bg-card">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-cobalt-soft text-[#4355DB] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold tracking-tight text-ink-primary truncate">
                        Questo Sentinel Command Center
                      </h3>
                      <Badge color="neutral">
                        {user?.role} · {user?.name?.split(' ')[0]}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-ink-secondary truncate">
                      Real-time workspace diagnosis, RBAC-gated operations & multi-turn copilot
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {agentHistory.length > 0 && (
                    <Button
                      variant="ghost"
                      size="xs"
                      leftIcon={<RotateCcw className="w-3 h-3" />}
                      onClick={() => {
                        setAgentHistory([]);
                        setAgentResult(null);
                        setAgentPrompt('');
                      }}
                      title="Clear conversation session"
                    >
                      <span className="hidden sm:inline">Reset</span>
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAgentOpen(false)}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-tertiary hover:text-ink-primary hover:bg-muted transition-colors cursor-pointer"
                    aria-label="Close Sentinel Agent"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Command Input + Presets */}
              <div className="px-6 py-4 border-b border-line space-y-3 bg-canvas shrink-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRunAgent(agentPrompt);
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-ink-tertiary pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={agentPrompt}
                      onChange={(e) => setAgentPrompt(e.target.value)}
                      placeholder="Ask Sentinel to diagnose blockers, check PTO impact, or propose actions..."
                      className="w-full h-9 pl-9 pr-4 rounded-xl bg-card border border-line text-xs text-ink-primary placeholder:text-ink-tertiary outline-none focus:border-[#4355DB] focus:ring-2 focus:ring-[#4355DB]/15"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={agentLoading || !agentPrompt.trim()}
                    loading={agentLoading}
                  >
                    Run Command
                  </Button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void handleRunAgent(preset)}
                      className={cn(
                        'px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer border',
                        agentPrompt === preset
                          ? 'bg-[#4355DB] text-white border-[#4355DB]'
                          : 'bg-card border-line text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Intelligence Workspace */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-card">
                {agentHistory.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-tertiary shrink-0 mr-1">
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
                        className={cn(
                          'px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 transition-colors cursor-pointer',
                          agentResult?.title === item.result.title && agentPrompt === item.prompt
                            ? 'bg-[#171717] text-white dark:bg-[#F4F3EF] dark:text-[#171717]'
                            : 'bg-muted text-ink-secondary hover:text-ink-primary'
                        )}
                      >
                        {item.prompt.slice(0, 28)}
                        {item.prompt.length > 28 ? '…' : ''}
                      </button>
                    ))}
                  </div>
                )}

                {agentLoading && !agentResult ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
                    <Loader2 className="w-6 h-6 text-[#4355DB] animate-spin" />
                    <p className="text-xs font-medium text-ink-secondary">
                      Aggregating live tasks, standups, PTO & talent telemetry...
                    </p>
                  </div>
                ) : agentResult ? (
                  <div className="space-y-5">
                    {agentResult.metrics && agentResult.metrics.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {agentResult.metrics.map((m) => (
                          <div
                            key={m.label}
                            className={cn(
                              'px-3.5 py-2.5 rounded-xl border',
                              metricToneMap[m.tone] || metricToneMap.neutral
                            )}
                          >
                            <span className="block text-[10px] font-medium opacity-75">
                              {m.label}
                            </span>
                            <span className="text-lg font-semibold tracking-tight tabular-nums">
                              {m.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="p-5 rounded-xl bg-canvas border border-line space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {agentResult.severity && (
                            <Badge
                              dot
                              color={
                                agentResult.severity === 'critical'
                                  ? 'error'
                                  : agentResult.severity === 'attention'
                                  ? 'warning'
                                  : 'success'
                              }
                            >
                              {agentResult.severity}
                            </Badge>
                          )}
                          <h4 className="text-sm font-semibold tracking-tight text-ink-primary">
                            {agentResult.title}
                          </h4>
                        </div>

                        <div className="flex items-center gap-2">
                          <Badge
                            color={
                              agentResult.provider && agentResult.provider !== 'local-fallback'
                                ? 'success'
                                : 'neutral'
                            }
                          >
                            {agentResult.provider && agentResult.provider !== 'local-fallback'
                              ? `Live: ${agentResult.provider}`
                              : 'Telemetry Engine'}
                          </Badge>
                          <button
                            type="button"
                            onClick={() => void copyBrief()}
                            className="p-1.5 rounded-lg text-ink-tertiary hover:text-ink-primary hover:bg-card transition-colors cursor-pointer"
                            title="Copy brief as Markdown"
                          >
                            {agentCopied ? (
                              <Check className="w-3.5 h-3.5 text-[#269B68]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-ink-secondary leading-relaxed">
                        {agentResult.summary}
                      </p>

                      <div className="space-y-2 pt-1">
                        {(agentResult.insights && agentResult.insights.length > 0
                          ? agentResult.insights
                          : agentResult.highlights.map((text) => ({
                              tag: 'VELOCITY' as const,
                              text,
                            }))
                        ).map((insight, idx) => (
                          <div key={idx} className="flex items-start gap-2.5 text-xs">
                            <span
                              className={cn(
                                'px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider shrink-0 mt-0.5',
                                insightTagStyles[insight.tag] || insightTagStyles.VELOCITY
                              )}
                            >
                              {insight.tag}
                            </span>
                            <span className="text-ink-primary leading-snug">{insight.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* One-Click Executable Operational Actions */}
                    {agentResult.proposedActions && agentResult.proposedActions.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
                            <Zap className="w-3 h-3 text-[#4355DB]" />
                            Executable Operations (1-Click Apply)
                          </span>
                          <span className="text-[10px] text-ink-tertiary">
                            Protected by {user?.role} RBAC
                          </span>
                        </div>
                        <div className="space-y-2">
                          {agentResult.proposedActions.map((action) => {
                            const statusMsg = executedActions[action.id];
                            const isRunning = executingActionId === action.id;
                            const isDone = Boolean(statusMsg && !statusMsg.startsWith('Error:'));
                            return (
                              <div
                                key={action.id}
                                className="p-3.5 rounded-xl bg-canvas border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-xs font-semibold text-ink-primary truncate">
                                    {action.label}
                                  </p>
                                  <p className="text-[11px] text-ink-secondary leading-snug">
                                    {action.description}
                                  </p>
                                  <p className="text-[10px] font-medium text-[#4355DB]">
                                    {statusMsg || action.impactNote}
                                  </p>
                                </div>

                                <Button
                                  variant={isDone ? 'soft' : 'primary'}
                                  size="xs"
                                  disabled={isRunning || isDone}
                                  loading={isRunning}
                                  leftIcon={
                                    isDone ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#269B68]" />
                                    ) : (
                                      <Play className="w-3 h-3 fill-current" />
                                    )
                                  }
                                  onClick={() => void handleExecuteAgentAction(action)}
                                >
                                  {isDone ? 'Executed' : 'Execute'}
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Follow-Ups + Deep Link Footer */}
                    <div className="pt-3 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {agentResult.followUps?.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void handleRunAgent(q)}
                            className="px-2.5 py-1 rounded-full bg-muted/70 hover:bg-cobalt-soft text-[11px] font-medium text-ink-secondary hover:text-cobalt-ink transition-colors cursor-pointer"
                          >
                            ↳ {q}
                          </button>
                        ))}
                      </div>

                      <Button
                        variant="editorial"
                        size="sm"
                        rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                        onClick={() => {
                          navigate(agentResult.recommendedRoute);
                          setAgentOpen(false);
                        }}
                      >
                        {agentResult.recommendedLabel}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
