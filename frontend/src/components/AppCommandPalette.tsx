import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, LayoutDashboard, ListChecks, ClipboardList, FolderKanban,
  Map as MapIcon, Users, UserPlus, Video, CalendarOff, BarChart3,
  Settings, Server, Sparkles, Sun, Moon, ArrowRight, X, Zap
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { PERMISSIONS } from '../lib/permissions';
import { ApiService } from '../services/api';
import { TaskItem, TeamMember } from '../types';

interface AppCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenSentinel: () => void;
  onOpenRoleSwitcher: () => void;
}

interface PaletteItem {
  id: string;
  category: 'Navigation' | 'Tasks' | 'Team' | 'Actions';
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export const AppCommandPalette: React.FC<AppCommandPaletteProps> = ({
  open,
  onClose,
  onOpenSentinel,
  onOpenRoleSwitcher,
}) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { darkMode, toggleTheme } = useTheme();
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 40);
    Promise.all([ApiService.getTasks(), ApiService.getTeam()])
      .then(([t, tm]) => {
        setTasks(t.slice(0, 20));
        setTeam(tm.slice(0, 15));
      })
      .catch(() => {});
  }, [open]);

  const role = user?.role;

  const items = useMemo<PaletteItem[]>(() => {
    const navItems: PaletteItem[] = [
      {
        id: 'nav-dashboard',
        category: 'Navigation',
        title: 'Dashboard',
        subtitle: 'Executive overview, tasks, meetings & AI insights',
        icon: <LayoutDashboard className="w-4 h-4" />,
        onSelect: () => navigate('/app'),
      },
      {
        id: 'nav-tasks',
        category: 'Navigation',
        title: 'Tasks',
        subtitle: 'Kanban board, priorities & deadlines',
        icon: <ListChecks className="w-4 h-4" />,
        onSelect: () => navigate('/app/tasks'),
      },
      {
        id: 'nav-standups',
        category: 'Navigation',
        title: 'Standups',
        subtitle: 'Daily EOD submissions & blocker triage',
        icon: <ClipboardList className="w-4 h-4" />,
        onSelect: () => navigate('/app/standups'),
      },
      {
        id: 'nav-projects',
        category: 'Navigation',
        title: 'Projects',
        subtitle: 'Active initiatives, delivery status & team allocation',
        icon: <FolderKanban className="w-4 h-4" />,
        onSelect: () => navigate('/app/projects'),
      },
      {
        id: 'nav-roadmaps',
        category: 'Navigation',
        title: 'Roadmaps',
        subtitle: 'Milestones, timelines & AI roadmap deconstructor',
        icon: <MapIcon className="w-4 h-4" />,
        onSelect: () => navigate('/app/roadmaps'),
      },
      {
        id: 'nav-team',
        category: 'Navigation',
        title: 'Team',
        subtitle: 'Roster, roles, XP & delivery reliability',
        icon: <Users className="w-4 h-4" />,
        onSelect: () => navigate('/app/team'),
      },
      ...(PERMISSIONS.canAccessTalent(role)
        ? [
            {
              id: 'nav-talent',
              category: 'Navigation' as const,
              title: 'Recruitment',
              subtitle: 'Candidate pipeline, AI resume parser & evaluation',
              icon: <UserPlus className="w-4 h-4" />,
              onSelect: () => navigate('/app/talent'),
            },
          ]
        : []),
      {
        id: 'nav-meetings',
        category: 'Navigation',
        title: 'Meetings',
        subtitle: 'Schedule, agendas & Google Meet links',
        icon: <Video className="w-4 h-4" />,
        onSelect: () => navigate('/app/meetings'),
      },
      {
        id: 'nav-leaves',
        category: 'Navigation',
        title: 'Leave Management',
        subtitle: 'PTO & exam leave requests, streak protection',
        icon: <CalendarOff className="w-4 h-4" />,
        onSelect: () => navigate('/app/leaves'),
      },
      {
        id: 'nav-analytics',
        category: 'Navigation',
        title: 'Analytics',
        subtitle: 'Performance trends, workload & CSV export',
        icon: <BarChart3 className="w-4 h-4" />,
        onSelect: () => navigate('/app/analytics'),
      },
      ...(PERMISSIONS.canAccessSettings(role)
        ? [
            {
              id: 'nav-settings',
              category: 'Navigation' as const,
              title: 'Settings',
              subtitle: 'Account, gateway health & webhook configuration',
              icon: <Settings className="w-4 h-4" />,
              onSelect: () => navigate('/app/settings'),
            },
          ]
        : []),
      ...(PERMISSIONS.canAccessPlatformControlPlane(role)
        ? [
            {
              id: 'nav-platform',
              category: 'Navigation' as const,
              title: 'Platform Control',
              subtitle: 'Multi-tenant organizations & quotas',
              icon: <Server className="w-4 h-4" />,
              onSelect: () => navigate('/app/platform'),
            },
          ]
        : []),
    ];

    const taskItems: PaletteItem[] = tasks.map((t) => ({
      id: `task-${t.taskId}`,
      category: 'Tasks',
      title: `${t.taskId} · ${t.title}`,
      subtitle: `${t.status} · Assigned to ${t.assignee || 'Unassigned'}`,
      icon: <ListChecks className="w-4 h-4 text-[#4355DB]" />,
      onSelect: () => navigate('/app/tasks'),
    }));

    const teamItems: PaletteItem[] = team.map((m) => ({
      id: `team-${m.email}`,
      category: 'Team',
      title: m.name,
      subtitle: `${m.title || m.role} · ${m.department}`,
      icon: <Users className="w-4 h-4 text-[#269B68]" />,
      onSelect: () => navigate('/app/team'),
    }));

    const actionItems: PaletteItem[] = [
      {
        id: 'act-sentinel',
        category: 'Actions',
        title: 'Open Sentinel AI Brief',
        subtitle: 'Analyze blockers, velocity & workspace risks',
        icon: <Sparkles className="w-4 h-4 text-[#4355DB]" />,
        onSelect: () => onOpenSentinel(),
      },
      {
        id: 'act-role',
        category: 'Actions',
        title: 'Switch Persona / Role',
        subtitle: 'Preview RBAC navigation across roles & tenants',
        icon: <Zap className="w-4 h-4 text-[#E99A58]" />,
        onSelect: () => onOpenRoleSwitcher(),
      },
      {
        id: 'act-theme',
        category: 'Actions',
        title: darkMode ? 'Switch to Light Editorial Theme' : 'Switch to Dark Theme',
        subtitle: 'Toggle workspace color appearance',
        icon: darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
        onSelect: () => toggleTheme(),
      },
    ];

    return [...navItems, ...actionItems, ...taskItems, ...teamItems];
  }, [role, tasks, team, darkMode, navigate, onOpenSentinel, onOpenRoleSwitcher, toggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.filter((i) => i.category === 'Navigation' || i.category === 'Actions');
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.subtitle.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length));
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        filtered[selectedIndex].onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, selectedIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-[#171717]/40 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-card border border-line rounded-2xl shadow-swiss-lg overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 h-12 border-b border-line">
          <Search className="w-4 h-4 text-ink-tertiary shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, tasks, team members, or actions..."
            className="flex-1 bg-transparent text-[13px] text-ink-primary placeholder:text-ink-tertiary outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-md flex items-center justify-center text-ink-tertiary hover:text-ink-primary hover:bg-muted cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-secondary">
              No results matching "{query}".
            </div>
          ) : (
            filtered.slice(0, 14).map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    active ? 'bg-cobalt-soft' : 'hover:bg-muted/60'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                      active
                        ? 'bg-card border-[#4355DB]/25 text-[#4355DB]'
                        : 'bg-muted/60 border-line text-ink-secondary'
                    }`}
                  >
                    {item.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-ink-primary truncate">
                        {item.title}
                      </span>
                      <span className="text-[10px] font-medium uppercase tracking-wider text-ink-tertiary shrink-0">
                        {item.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-secondary truncate">{item.subtitle}</p>
                  </div>
                  {active && <ArrowRight className="w-3.5 h-3.5 text-[#4355DB] shrink-0" />}
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-line bg-muted/40 flex items-center justify-between text-[11px] text-ink-secondary">
          <span>Use ↑ ↓ to navigate · Enter to open</span>
          <span className="font-mono">ESC to close</span>
        </div>
      </div>
    </div>
  );
};
