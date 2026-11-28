/**
 * Questo Enterprise — Operations & Leadership Intelligence Dashboard
 * Swiss Editorial Hybrid design integrated with live workspace APIs,
 * priority-sorted queues, 1-click stage transitions, pending approvals,
 * and Sentinel AI telemetry.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CalendarOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderKanban,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import {
  AgentResponse,
  AiStatus,
  ApiService,
  ApplicantItem,
  InternEodItem,
  RoadmapMilestone,
} from '../../services/api';
import { LeaveRequest, MeetingItem, TaskItem, TeamMember } from '../../types';
import { PERMISSIONS } from '../../lib/permissions';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DashboardSkeleton,
  EmptyState,
  Input,
  Modal,
  ProgressBar,
  SegmentedBar,
  Select,
  StatCard,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableWrapper,
  Textarea,
} from '../../components/ui';
import { cn } from '../../lib/cn';

interface StoredInitiative {
  id: string;
  title: string;
  objective: string;
  status: 'In Progress' | 'Completed' | 'Planning';
  totalXp: number;
  lead: string;
  targetQuarter: string;
  milestones: RoadmapMilestone[];
}

interface DerivedProject {
  id: string;
  title: string;
  lead: string;
  deadline: string;
  totalTasks: number;
  completedTasks: number;
  progress: number;
  status: 'On Track' | 'At Risk' | 'Delayed' | 'Completed';
}

type TaskFilter = 'all' | 'mine' | TaskItem['status'];

const PRIORITY_RANK: Record<string, number> = {
  'P0 - Blocker': 0,
  'P1 - High': 1,
  'P2 - Medium': 2,
  'P3 - Low': 3,
};

const STAGE_RANK: Record<TaskItem['status'], number> = {
  'In Progress': 0,
  'In Review': 1,
  Ready: 2,
  Backlog: 3,
  Done: 4,
};

const NEXT_STAGE_MAP: Partial<Record<TaskItem['status'], { next: TaskItem['status']; label: string }>> = {
  Backlog: { next: 'Ready', label: 'Ready' },
  Ready: { next: 'In Progress', label: 'Start' },
  'In Progress': { next: 'In Review', label: 'Review' },
  'In Review': { next: 'Done', label: 'Complete' },
};

const PRIORITY_BADGE_COLOR: Record<
  TaskItem['priority'],
  'error' | 'orange' | 'cobalt' | 'neutral'
> = {
  'P0 - Blocker': 'error',
  'P1 - High': 'orange',
  'P2 - Medium': 'cobalt',
  'P3 - Low': 'neutral',
};

const STATUS_BADGE_COLOR: Record<
  TaskItem['status'],
  'neutral' | 'warning' | 'cobalt' | 'purple' | 'success'
> = {
  Backlog: 'neutral',
  Ready: 'warning',
  'In Progress': 'cobalt',
  'In Review': 'purple',
  Done: 'success',
};

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function parseDateSafe(raw?: string): Date | null {
  if (!raw) return null;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatShortDate(raw?: string): string {
  const d = parseDateSafe(raw);
  if (!d) return raw || '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatTimeShort(raw?: string): string {
  const d = parseDateSafe(raw);
  if (!d) return '—';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export const DashboardHome: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const navigate = useNavigate();

  const [eods, setEods] = useState<InternEodItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [applicants, setApplicants] = useState<ApplicantItem[]>([]);
  const [initiatives, setInitiatives] = useState<StoredInitiative[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // AI Insights state
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [aiBrief, setAiBrief] = useState<AgentResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Task table controls
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [taskSearch, setTaskSearch] = useState('');
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  // Quick Create Task modal state
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskItem['priority']>('P1 - High');
  const [newTaskDeadline, setNewTaskDeadline] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [taskSubmitting, setTaskSubmitting] = useState(false);
  const [taskFormError, setTaskFormError] = useState('');

  // Blocker resolution modal state
  const [selectedBlocker, setSelectedBlocker] = useState<InternEodItem | null>(null);
  const [ctoReply, setCtoReply] = useState('');
  const [isDraftingDirective, setIsDraftingDirective] = useState(false);
  const [isAcknowledging, setIsAcknowledging] = useState(false);

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setLoadError(null);

      try {
        const [eodData, taskData, teamData, meetingData, leaveData, applicantData, statusData] =
          await Promise.all([
            ApiService.getRecentEods(),
            ApiService.getTasks(),
            ApiService.getTeam(),
            ApiService.getMeetings(),
            ApiService.getLeaves(),
            PERMISSIONS.canAccessTalent(user?.role) ? ApiService.getApplicants() : Promise.resolve([]),
            ApiService.getAiStatus(),
          ]);

        setEods(eodData);
        setTasks(taskData);
        setTeam(teamData);
        setMeetings(meetingData);
        setLeaves(leaveData);
        setApplicants(applicantData);
        setAiStatus(statusData);

        try {
          const saved = localStorage.getItem('questo_initiatives');
          setInitiatives(saved ? JSON.parse(saved) : []);
        } catch {
          setInitiatives([]);
        }
      } catch {
        setLoadError('Unable to load workspace telemetry. Check your connection and retry.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.role]
  );

  const fetchAiInsights = useCallback(async () => {
    setAiLoading(true);
    try {
      const res = await ApiService.runAgentPrompt(
        'Summarize current sprint productivity, active blockers, and priority next actions.',
        {
          role: user?.role,
          userName: user?.name,
          userEmail: user?.email,
          currentRoute: '/app',
        }
      );
      setAiBrief(res);
    } catch {
      setAiBrief(null);
    } finally {
      setAiLoading(false);
    }
  }, [user?.role, user?.name, user?.email]);

  useEffect(() => {
    void loadDashboard(false);
    void fetchAiInsights();
  }, [loadDashboard, fetchAiInsights]);

  const isStrictIntern = user?.role === 'INTERN' || user?.role === 'TRIAL_CANDIDATE';
  const isIntern = isStrictIntern;
  const canResolveBlockers = PERMISSIONS.canResolveBlockers(user?.role) || user?.role === 'CEO';
  const canApproveLeaves = PERMISSIONS.canApproveLeaves(user?.role);
  const canAccessTalent = PERMISSIONS.canAccessTalent(user?.role);

  // Derived Task Metrics
  const pendingTasks = useMemo(() => tasks.filter((t) => t.status !== 'Done'), [tasks]);
  const completedTasks = useMemo(() => tasks.filter((t) => t.status === 'Done'), [tasks]);
  const inProgressTasks = useMemo(() => tasks.filter((t) => t.status === 'In Progress'), [tasks]);
  const inReviewTasks = useMemo(() => tasks.filter((t) => t.status === 'In Review'), [tasks]);
  const completionRate = tasks.length
    ? Math.round((completedTasks.length / tasks.length) * 100)
    : 0;

  // User-scoped tasks
  const myTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        (user?.email && t.assigneeEmail.toLowerCase() === user.email.toLowerCase()) ||
        (user?.name && t.assignee.toLowerCase().includes(user.name.toLowerCase()))
    );
  }, [tasks, user]);

  // Derived Projects (aligned with /app/projects)
  const derivedProjects = useMemo<DerivedProject[]>(() => {
    const now = Date.now();
    if (initiatives.length > 0) {
      return initiatives.map((init) => {
        const related = tasks.filter(
          (t) => t.tags?.some((tag) => tag.includes('roadmap')) || t.assignee === init.lead
        );
        const done = related.filter((t) => t.status === 'Done').length;
        const hasBlocker = related.some(
          (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
        );
        const hasOverdue = related.some((t) => {
          if (t.status === 'Done') return false;
          const d = parseDateSafe(t.deadline);
          return d ? d.getTime() < now : false;
        });
        const pct = related.length > 0 ? Math.round((done / related.length) * 100) : 0;
        const status: DerivedProject['status'] =
          init.status === 'Completed' || (related.length > 0 && done === related.length)
            ? 'Completed'
            : hasOverdue
            ? 'Delayed'
            : hasBlocker
            ? 'At Risk'
            : 'On Track';

        return {
          id: init.id,
          title: init.title,
          lead: init.lead,
          deadline: init.targetQuarter,
          totalTasks: related.length,
          completedTasks: done,
          progress: pct,
          status,
        };
      });
    }

    const groups = new Map<string, TaskItem[]>();
    tasks.forEach((task) => {
      const key = task.tags?.[0] || 'Core Operations';
      const arr = groups.get(key) || [];
      arr.push(task);
      groups.set(key, arr);
    });

    return Array.from(groups.entries()).map(([tag, list]) => {
      const done = list.filter((t) => t.status === 'Done').length;
      const hasBlocker = list.some(
        (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
      );
      const hasOverdue = list.some((t) => {
        if (t.status === 'Done') return false;
        const d = parseDateSafe(t.deadline);
        return d ? d.getTime() < now : false;
      });
      const status: DerivedProject['status'] =
        done === list.length
          ? 'Completed'
          : hasOverdue
          ? 'Delayed'
          : hasBlocker
          ? 'At Risk'
          : 'On Track';

      return {
        id: tag,
        title: `${tag.charAt(0).toUpperCase() + tag.slice(1)} Stream`,
        lead: list[0]?.assignee || 'Engineering',
        deadline: formatShortDate(list[0]?.deadline),
        totalTasks: list.length,
        completedTasks: done,
        progress: list.length > 0 ? Math.round((done / list.length) * 100) : 0,
        status,
      };
    });
  }, [initiatives, tasks]);

  const projectHealthCounts = useMemo(() => {
    return {
      onTrack: derivedProjects.filter((p) => p.status === 'On Track').length,
      completed: derivedProjects.filter((p) => p.status === 'Completed').length,
      atRisk: derivedProjects.filter((p) => p.status === 'At Risk').length,
      delayed: derivedProjects.filter((p) => p.status === 'Delayed').length,
      active: derivedProjects.filter((p) => p.status !== 'Completed').length,
    };
  }, [derivedProjects]);

  // Active Standup Blockers
  const activeBlockers = useMemo(
    () => eods.filter((e) => e.hasBlocker && !e.reviewStatus?.includes('Acknowledged')),
    [eods]
  );

  const pendingLeaves = useMemo(() => leaves.filter((l) => l.status === 'Pending'), [leaves]);
  const pendingApplicants = useMemo(
    () =>
      applicants.filter(
        (a) =>
          a.decision === 'Pending' ||
          a.decision === 'Application Received' ||
          a.decision === 'Under Review'
      ),
    [applicants]
  );

  // Team Productivity (derived solely from team & standup records)
  const avgReliability = useMemo(() => {
    if (team.length === 0) return null;
    return Math.round(team.reduce((acc, m) => acc + (m.deliveryReliability || 0), 0) / team.length);
  }, [team]);

  const standupRate = useMemo(() => {
    if (team.length === 0) return null;
    const submitters = new Set(eods.map((e) => e.internEmail.toLowerCase())).size;
    return Math.min(100, Math.round((submitters / team.length) * 100));
  }, [eods, team]);

  // Priority-sorted Tasks Queue
  const filteredTaskRows = useMemo(() => {
    const base = isIntern ? myTasks : tasks;
    const q = taskSearch.trim().toLowerCase();
    return [...base]
      .sort((a, b) => {
        const pDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
        if (pDiff !== 0) return pDiff;
        return (STAGE_RANK[a.status] ?? 9) - (STAGE_RANK[b.status] ?? 9);
      })
      .filter((t) => {
        if (taskFilter === 'mine') {
          return (
            (user?.email && t.assigneeEmail.toLowerCase() === user.email.toLowerCase()) ||
            (user?.name && t.assignee.toLowerCase().includes(user.name.toLowerCase()))
          );
        }
        if (taskFilter !== 'all') {
          return t.status === taskFilter;
        }
        return true;
      })
      .filter(
        (t) =>
          !q ||
          t.title.toLowerCase().includes(q) ||
          t.taskId.toLowerCase().includes(q) ||
          t.assignee.toLowerCase().includes(q)
      )
      .slice(0, 7);
  }, [isIntern, myTasks, tasks, taskFilter, taskSearch, user]);

  // Upcoming Meetings + Upcoming Deadlines
  const upcomingMeetings = useMemo(() => {
    return meetings
      .filter((m) => m.status === 'Scheduled' || m.status === 'In Progress')
      .slice(0, 3);
  }, [meetings]);

  const upcomingDeadlines = useMemo(() => {
    return (isIntern ? myTasks : pendingTasks)
      .filter((t) => t.status !== 'Done' && Boolean(t.deadline))
      .sort((a, b) => {
        const da = parseDateSafe(a.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const db = parseDateSafe(b.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return da - db;
      })
      .slice(0, 3);
  }, [isIntern, myTasks, pendingTasks]);

  // Team Activity Timeline (synthesized strictly from real records)
  const activityFeed = useMemo(() => {
    const events: Array<{
      id: string;
      title: string;
      detail: string;
      time: string;
      sortMs: number;
      tone: 'cobalt' | 'success' | 'error' | 'warning';
    }> = [];

    eods.slice(0, 5).forEach((e) => {
      const dt = parseDateSafe(e.timestamp);
      events.push({
        id: `eod-${e.updateId}`,
        title: `${e.internName} submitted daily standup`,
        detail: e.hasBlocker
          ? `Blocker flagged: ${e.blockers}`
          : e.plannedToday || 'Progress logged',
        time: formatTimeShort(e.timestamp),
        sortMs: dt?.getTime() || 0,
        tone: e.hasBlocker && !e.reviewStatus?.includes('Acknowledged') ? 'error' : 'cobalt',
      });
    });

    completedTasks.slice(0, 4).forEach((t) => {
      const ts = t.completedAt || t.createdAt;
      const dt = parseDateSafe(ts);
      events.push({
        id: `task-${t.taskId}`,
        title: `${t.assignee} completed ${t.taskId}`,
        detail: t.title,
        time: formatShortDate(ts),
        sortMs: dt?.getTime() || 0,
        tone: 'success',
      });
    });

    leaves.slice(0, 3).forEach((l) => {
      const dt = parseDateSafe(l.submittedAt);
      events.push({
        id: `leave-${l.leaveId}`,
        title: `${l.employeeName} · ${l.leaveType} leave`,
        detail: `${l.startDate} to ${l.endDate} (${l.status})`,
        time: formatShortDate(l.submittedAt),
        sortMs: dt?.getTime() || 0,
        tone: l.status === 'Pending' ? 'warning' : 'success',
      });
    });

    return events.sort((a, b) => b.sortMs - a.sortMs).slice(0, 8);
  }, [eods, completedTasks, leaves]);

  // Handlers
  const handleStatusChange = async (taskId: string, nextStatus: TaskItem['status']) => {
    setUpdatingTaskId(taskId);
    setTasks((prev) => prev.map((t) => (t.taskId === taskId ? { ...t, status: nextStatus } : t)));
    const target = tasks.find((t) => t.taskId === taskId);
    try {
      const res = await ApiService.updateTaskStatus(taskId, nextStatus);
      if (res.xpAwarded) {
        addNotification({
          title: `Task Completed: ${target?.title || taskId}`,
          message: `+${res.xpAwarded} XP awarded to ${res.assigneeName || target?.assignee || 'contributor'}.`,
          type: 'quest',
          actionUrl: '/app/tasks',
          targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
          targetEmails: target?.assigneeEmail ? [target.assigneeEmail] : undefined,
        });
      }
      await loadDashboard(true);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleQuickCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) {
      setTaskFormError('Task title is required.');
      return;
    }
    setTaskFormError('');
    setTaskSubmitting(true);

    const assigneeName = newTaskAssignee || user?.name || 'Unassigned';
    const matched = team.find((m) => m.name === assigneeName);
    const created: TaskItem = {
      taskId: 'QST-' + Math.floor(1008 + Math.random() * 8000),
      title: newTaskTitle.trim(),
      description: newTaskDesc.trim() || 'Created from Executive Dashboard.',
      assignee: assigneeName,
      assigneeEmail: matched?.email || user?.email || '',
      priority: newTaskPriority,
      status: 'Backlog',
      xpBounty:
        newTaskPriority === 'P0 - Blocker'
          ? 100
          : newTaskPriority === 'P1 - High'
          ? 60
          : newTaskPriority === 'P2 - Medium'
          ? 30
          : 15,
      createdAt: new Date().toISOString().substring(0, 19).replace('T', ' '),
      deadline: `${newTaskDeadline} 18:00:00`,
      tags: ['sprint'],
    };

    try {
      await ApiService.saveTask(created);
      addNotification({
        title: `New Task Assigned: ${created.title}`,
        message: `Assigned to ${created.assignee} (${created.priority}).`,
        type: 'quest',
        actionUrl: '/app/tasks',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: created.assigneeEmail ? [created.assigneeEmail] : undefined,
      });
      setCreateTaskOpen(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      await loadDashboard(true);
    } finally {
      setTaskSubmitting(false);
    }
  };

  const handleDraftDirective = async () => {
    if (!selectedBlocker) return;
    setIsDraftingDirective(true);
    try {
      const res = await ApiService.draftStandupDirective({
        internName: selectedBlocker.internName,
        blockers: selectedBlocker.blockers,
        doneYesterday: selectedBlocker.doneYesterday,
        plannedToday: selectedBlocker.plannedToday,
      });
      setCtoReply(res.draftedDirective);
    } finally {
      setIsDraftingDirective(false);
    }
  };

  const handleResolveBlocker = async () => {
    if (!selectedBlocker) return;
    setIsAcknowledging(true);
    try {
      await ApiService.acknowledgeEod(
        selectedBlocker.updateId,
        ctoReply.trim() || 'Reviewed and cleared by leadership.'
      );
      setCtoReply('');
      setSelectedBlocker(null);
      await loadDashboard(true);
    } finally {
      setIsAcknowledging(false);
    }
  };

  if (loading) {
    return <DashboardSkeleton />;
  }

  const firstName = user?.name?.split(' ')[0] || 'Leader';
  const fullDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const stageSegments: Array<{
    key: TaskItem['status'];
    label: string;
    value: number;
    color: string;
  }> = [
    { key: 'Backlog', label: 'Backlog', value: tasks.filter((t) => t.status === 'Backlog').length, color: '#9B9890' },
    { key: 'Ready', label: 'Ready', value: tasks.filter((t) => t.status === 'Ready').length, color: '#E5A13D' },
    { key: 'In Progress', label: 'In Progress', value: inProgressTasks.length, color: '#4355DB' },
    { key: 'In Review', label: 'In Review', value: inReviewTasks.length, color: '#7C5CDB' },
    { key: 'Done', label: 'Completed', value: completedTasks.length, color: '#269B68' },
  ];

  const myPendingCount = myTasks.filter((t) => t.status !== 'Done').length;
  const myCompletedCount = myTasks.filter((t) => t.status === 'Done').length;
  const myTeamRecord = team.find(
    (m) =>
      (user?.email && m.email.toLowerCase() === user.email.toLowerCase()) ||
      (user?.name && m.name.toLowerCase().includes(user.name.toLowerCase()))
  );

  return (
    <div className="p-5 sm:p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      {/* ── Welcome Header ── */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-line">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-secondary flex-wrap">
            <span>{user?.companyName || 'Questo Workspace'}</span>
            <span className="text-line-strong">/</span>
            <span>{user?.role?.replace('_', ' ') || 'Member'}</span>
            <span className="text-line-strong">/</span>
            <span className="tabular-nums">{fullDate}</span>
          </div>
          <h1 className="text-2xl sm:text-[26px] font-semibold tracking-[-0.025em] text-ink-primary">
            {getGreeting()}, {firstName}
          </h1>
          <p className="text-[13px] text-ink-secondary max-w-2xl leading-relaxed">
            {isIntern
              ? 'Your assigned deliverables, daily standup check-ins, and upcoming team syncs in one view.'
              : 'Real-time operational summary across active projects, sprint delivery, blockers, and team velocity.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />}
            onClick={() => void loadDashboard(true)}
            disabled={refreshing}
          >
            Refresh
          </Button>
          <Button variant="secondary" size="sm" onClick={() => navigate('/app/standups')}>
            {isIntern ? 'Submit EOD' : 'Review Standups'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => {
              setNewTaskAssignee(user?.name || team[0]?.name || '');
              setCreateTaskOpen(true);
            }}
          >
            Create Task
          </Button>
        </div>
      </div>

      {/* ── Error Banner ── */}
      {loadError && (
        <div className="p-4 rounded-xl bg-[#DC6262]/10 border border-[#DC6262]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-[#B84343] dark:text-[#EC8787] font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button variant="secondary" size="xs" onClick={() => void loadDashboard(false)}>
            Retry
          </Button>
        </div>
      )}

      {/* ── 4 Key Statistics Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {isIntern ? (
          <>
            <StatCard
              label="Active Projects"
              value={projectHealthCounts.active}
              subtitle={`${projectHealthCounts.onTrack} on track · ${projectHealthCounts.atRisk} at risk · ${projectHealthCounts.delayed} delayed`}
              icon={<FolderKanban className="w-4 h-4" />}
              accent="cobalt"
              onClick={() => navigate('/app/projects')}
            />
            <StatCard
              label="My Pending Tasks"
              value={myPendingCount}
              subtitle={`${myTasks.filter((t) => t.status === 'In Progress').length} in progress · ${myTasks.filter((t) => t.status === 'In Review').length} in review`}
              icon={<ListChecks className="w-4 h-4" />}
              accent="orange"
              onClick={() => navigate('/app/tasks')}
            />
            <StatCard
              label="Completed Tasks"
              value={myCompletedCount}
              subtitle={
                myTasks.length > 0
                  ? `${Math.round((myCompletedCount / myTasks.length) * 100)}% of assigned tasks`
                  : 'No assigned tasks yet'
              }
              icon={<CheckCircle2 className="w-4 h-4" />}
              accent="success"
              onClick={() => navigate('/app/tasks')}
            />
            <StatCard
              label="Delivery Reliability"
              value={myTeamRecord ? `${myTeamRecord.deliveryReliability}%` : '—'}
              subtitle={
                myTeamRecord
                  ? `${myTeamRecord.streakDays}d streak · ${myTeamRecord.totalXp.toLocaleString()} XP`
                  : `${eods.length} standup(s) recorded`
              }
              icon={<TrendingUp className="w-4 h-4" />}
              accent="neutral"
              onClick={() => navigate('/app/team')}
            />
          </>
        ) : (
          <>
            <StatCard
              label="Active Projects"
              value={projectHealthCounts.active}
              subtitle={`${projectHealthCounts.onTrack} on track · ${projectHealthCounts.atRisk} at risk · ${projectHealthCounts.delayed} delayed`}
              icon={<FolderKanban className="w-4 h-4" />}
              accent="cobalt"
              onClick={() => navigate('/app/projects')}
            />
            <StatCard
              label="Pending Tasks"
              value={pendingTasks.length}
              subtitle={`${inProgressTasks.length} in progress · ${inReviewTasks.length} in review`}
              icon={<ListChecks className="w-4 h-4" />}
              accent="orange"
              onClick={() => navigate('/app/tasks')}
            />
            <StatCard
              label="Completed Tasks"
              value={completedTasks.length}
              subtitle={
                tasks.length > 0
                  ? `${completionRate}% of ${tasks.length} tracked tasks`
                  : 'No tasks logged yet'
              }
              icon={<CheckCircle2 className="w-4 h-4" />}
              accent="success"
              onClick={() => navigate('/app/tasks')}
            />
            <StatCard
              label="Team Productivity"
              value={avgReliability !== null ? `${avgReliability}%` : '—'}
              subtitle={
                standupRate !== null
                  ? `${standupRate}% standup coverage · ${activeBlockers.length} blocker(s)`
                  : 'Connect team roster to measure'
              }
              icon={<Users className="w-4 h-4" />}
              accent={activeBlockers.length > 0 ? 'error' : 'neutral'}
              onClick={() => navigate('/app/analytics')}
            />
          </>
        )}
      </div>

      {/* ── Row 2: Project Overview (7 cols) + AI Insights & Blockers (5 cols) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card padding="none" className="lg:col-span-7">
          <CardHeader>
            <div>
              <CardTitle>Project Overview</CardTitle>
              <CardDescription>
                Live progress across initiatives and operational task streams
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => navigate('/app/projects')}
              className="text-xs font-medium text-[#4355DB] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>All Projects</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* Overall Progress + Health Pills */}
            <div className="p-4 rounded-xl bg-canvas border border-line space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-secondary">
                    Overall Task Completion
                  </span>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <span className="text-xl font-semibold text-ink-primary tabular-nums">
                      {completionRate}%
                    </span>
                    <span className="text-xs text-ink-secondary tabular-nums">
                      ({completedTasks.length} of {tasks.length} tasks done)
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge dot color="cobalt">
                    {projectHealthCounts.onTrack} On Track
                  </Badge>
                  <Badge dot color="warning">
                    {projectHealthCounts.atRisk} At Risk
                  </Badge>
                  <Badge dot color="error">
                    {projectHealthCounts.delayed} Delayed
                  </Badge>
                  {projectHealthCounts.completed > 0 && (
                    <Badge dot color="success">
                      {projectHealthCounts.completed} Completed
                    </Badge>
                  )}
                </div>
              </div>

              <SegmentedBar segments={stageSegments} heightClass="h-2.5" />

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {stageSegments.map((seg) => {
                  const active = taskFilter === seg.key;
                  return (
                    <button
                      key={seg.key}
                      type="button"
                      onClick={() => setTaskFilter(active ? 'all' : seg.key)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] transition-colors cursor-pointer',
                        active
                          ? 'bg-card border border-line text-ink-primary font-semibold shadow-swiss-xs'
                          : 'text-ink-secondary hover:text-ink-primary hover:bg-muted/60'
                      )}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span>{seg.label}</span>
                      <span className="font-semibold text-ink-primary tabular-nums">{seg.value}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Project Streams List */}
            {derivedProjects.length === 0 ? (
              <EmptyState
                icon={<FolderKanban className="w-5 h-5" />}
                title="No active projects yet"
                description="Create a roadmap initiative or add sprint tasks to track live delivery status here."
                action={
                  <Button variant="secondary" size="sm" onClick={() => navigate('/app/roadmaps')}>
                    Open Roadmaps
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-line border border-line rounded-xl overflow-hidden">
                {derivedProjects.slice(0, 4).map((proj) => (
                  <div
                    key={proj.id}
                    onClick={() => navigate('/app/projects')}
                    className="p-3.5 bg-card hover:bg-muted/35 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-ink-primary truncate">
                          {proj.title}
                        </span>
                        <Badge
                          dot
                          color={
                            proj.status === 'Completed'
                              ? 'success'
                              : proj.status === 'Delayed'
                              ? 'error'
                              : proj.status === 'At Risk'
                              ? 'warning'
                              : 'cobalt'
                          }
                        >
                          {proj.status}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
                        Lead: {proj.lead} · Target: {proj.deadline}
                      </p>
                    </div>

                    <div className="w-full sm:w-44 shrink-0 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-ink-secondary tabular-nums">
                        <span>
                          {proj.completedTasks}/{proj.totalTasks} tasks
                        </span>
                        <span className="font-semibold text-ink-primary">{proj.progress}%</span>
                      </div>
                      <ProgressBar
                        value={proj.progress}
                        color={
                          proj.status === 'Delayed'
                            ? 'error'
                            : proj.status === 'At Risk'
                            ? 'warning'
                            : proj.status === 'Completed'
                            ? 'success'
                            : 'cobalt'
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Column: AI Insights Panel + Blocker Escalation Desk */}
        <div className="lg:col-span-5 space-y-6">
          <Card padding="none" className="border-t-2 border-t-[#4355DB]">
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cobalt-soft text-[#4355DB] flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <CardTitle>AI Insights · Sentinel</CardTitle>
                  <CardDescription>
                    {aiStatus?.isLive
                      ? `Connected via ${aiStatus.provider} (${aiStatus.model})`
                      : 'Workspace telemetry analysis'}
                  </CardDescription>
                </div>
              </div>
              <Button
                variant="ghost"
                size="xs"
                leftIcon={<RefreshCw className={cn('w-3 h-3', aiLoading && 'animate-spin')} />}
                onClick={() => void fetchAiInsights()}
                disabled={aiLoading}
              >
                Refresh
              </Button>
            </CardHeader>

            <CardContent className="space-y-4">
              {aiLoading && !aiBrief ? (
                <div className="py-6 text-center text-xs text-ink-secondary">
                  Synthesizing workspace telemetry...
                </div>
              ) : aiBrief ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-[13px] font-semibold text-ink-primary">{aiBrief.title}</h4>
                    <Badge
                      color={
                        aiBrief.provider && aiBrief.provider !== 'local-fallback'
                          ? 'success'
                          : 'neutral'
                      }
                    >
                      {aiBrief.provider && aiBrief.provider !== 'local-fallback'
                        ? aiBrief.provider
                        : 'Telemetry'}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-secondary leading-relaxed">{aiBrief.summary}</p>
                  {((aiBrief.insights && aiBrief.insights.length > 0) ||
                    aiBrief.highlights.length > 0) && (
                    <ul className="space-y-2 pt-1">
                      {(aiBrief.insights && aiBrief.insights.length > 0
                        ? aiBrief.insights.slice(0, 3).map((i) => i.text)
                        : aiBrief.highlights.slice(0, 3)
                      ).map((item, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2 text-xs text-ink-primary leading-relaxed p-2.5 rounded-lg bg-canvas border border-line"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-[#4355DB] mt-1.5 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-ink-tertiary">
                      Based on current workspace state
                    </span>
                    <Button
                      variant="soft"
                      size="xs"
                      rightIcon={<ArrowRight className="w-3 h-3" />}
                      onClick={() => navigate(aiBrief.recommendedRoute || '/app/standups')}
                    >
                      {aiBrief.recommendedLabel || 'Inspect'}
                    </Button>
                  </div>
                </>
              ) : (
                <EmptyState
                  icon={<Sparkles className="w-5 h-5" />}
                  title="AI brief unavailable"
                  description="Start the backend microservice to generate live workspace insights."
                  action={
                    <Button variant="secondary" size="xs" onClick={() => void fetchAiInsights()}>
                      Try Again
                    </Button>
                  }
                />
              )}
            </CardContent>
          </Card>

          {/* Active Blocker Escalation Desk */}
          {!isIntern && activeBlockers.length > 0 && (
            <Card padding="none" className="border-[#DC6262]/35">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#DC6262]" />
                  <CardTitle>Active Blockers</CardTitle>
                </div>
                <Badge color="error">{activeBlockers.length} Open</Badge>
              </CardHeader>
              <CardContent className="divide-y divide-line p-0">
                {activeBlockers.slice(0, 3).map((blk) => (
                  <div key={blk.updateId} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-ink-primary">
                          {blk.internName}
                        </span>
                        <span className="text-[10px] font-mono text-ink-tertiary">
                          {blk.updateId}
                        </span>
                      </div>
                      <p className="text-xs text-ink-secondary mt-1 line-clamp-2 leading-relaxed">
                        {blk.extractedRisks || blk.blockers}
                      </p>
                    </div>
                    {canResolveBlockers && (
                      <Button variant="danger" size="xs" onClick={() => setSelectedBlocker(blk)}>
                        Resolve
                      </Button>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* ── Row 3: Tasks Queue (8 cols) + Upcoming, Approvals & Activity (4 cols) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card padding="none" className="lg:col-span-8">
          <CardHeader className="flex-col sm:flex-row sm:items-center">
            <div>
              <CardTitle>{isIntern ? 'My Priority Tasks' : 'Priority Tasks Queue'}</CardTitle>
              <CardDescription>
                Sorted by P0 urgency and active delivery stage · advance or update inline
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => navigate('/app/tasks')}
              className="text-xs font-medium text-[#4355DB] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>Open Board</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </CardHeader>

          {/* Filter Bar */}
          <div className="px-5 py-3 border-b border-line bg-canvas/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'all', label: 'All' },
                  ...(!isIntern ? [{ id: 'mine' as const, label: 'Assigned to Me' }] : []),
                  { id: 'In Progress', label: 'In Progress' },
                  { id: 'In Review', label: 'Review' },
                  { id: 'Done', label: 'Completed' },
                ] as Array<{ id: TaskFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTaskFilter(tab.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    taskFilter === tab.id
                      ? 'bg-card text-ink-primary border border-line shadow-swiss-xs'
                      : 'text-ink-secondary hover:text-ink-primary hover:bg-muted/70'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-56">
              <Input
                value={taskSearch}
                onChange={(e) => setTaskSearch(e.target.value)}
                placeholder="Filter tasks..."
                leftIcon={<Search className="w-3.5 h-3.5" />}
                className="h-8 text-xs"
              />
            </div>
          </div>

          {filteredTaskRows.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ListChecks className="w-5 h-5" />}
                title={tasks.length === 0 ? 'No tasks created yet' : 'No matching tasks'}
                description={
                  tasks.length === 0
                    ? 'Create your first task to populate sprint execution and progress tracking.'
                    : 'Adjust your status filter or search query to see other tasks.'
                }
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                    onClick={() => setCreateTaskOpen(true)}
                  >
                    Create Task
                  </Button>
                }
              />
            </div>
          ) : (
            <TableWrapper>
              <TableHead>
                <tr>
                  <TableHeaderCell>Task</TableHeaderCell>
                  <TableHeaderCell>Assignee</TableHeaderCell>
                  <TableHeaderCell>Priority</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell className="text-right">Due / Action</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {filteredTaskRows.map((task) => {
                  const dueObj = parseDateSafe(task.deadline);
                  const isOverdue =
                    task.status !== 'Done' && dueObj ? dueObj.getTime() < Date.now() : false;
                  const nextStep = NEXT_STAGE_MAP[task.status];

                  return (
                    <TableRow key={task.taskId} className="hover:bg-muted/35">
                      <TableCell className="max-w-[240px]">
                        <button
                          type="button"
                          onClick={() => navigate('/app/tasks')}
                          className="text-left group cursor-pointer"
                        >
                          <p className="text-[13px] font-medium text-ink-primary group-hover:text-[#4355DB] transition-colors line-clamp-1">
                            {task.title}
                          </p>
                          <span className="text-[11px] font-mono text-ink-tertiary">
                            {task.taskId} · +{task.xpBounty} XP
                          </span>
                        </button>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-muted border border-line text-[10px] font-semibold text-ink-primary flex items-center justify-center shrink-0">
                            {task.assignee
                              .split(' ')
                              .map((p) => p[0])
                              .join('')
                              .slice(0, 2)
                              .toUpperCase()}
                          </span>
                          <span className="text-xs text-ink-secondary truncate max-w-[100px]">
                            {task.assignee}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge color={PRIORITY_BADGE_COLOR[task.priority]}>
                          {task.priority.split(' - ')[1] || task.priority}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <select
                          aria-label={`Status for ${task.title}`}
                          value={task.status}
                          disabled={updatingTaskId === task.taskId}
                          onChange={(e) =>
                            void handleStatusChange(
                              task.taskId,
                              e.target.value as TaskItem['status']
                            )
                          }
                          className={cn(
                            'h-7 px-2 rounded-lg border border-line bg-card text-xs font-medium text-ink-primary cursor-pointer outline-none focus:border-[#4355DB]',
                            updatingTaskId === task.taskId && 'opacity-50'
                          )}
                        >
                          <option value="Backlog">To Do (Backlog)</option>
                          <option value="Ready">Ready</option>
                          <option value="In Progress">In Progress</option>
                          <option value="In Review">Review</option>
                          <option value="Done">Completed</option>
                        </select>
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <span
                            className={cn(
                              'text-xs font-medium',
                              isOverdue ? 'text-[#DC6262]' : 'text-ink-secondary'
                            )}
                          >
                            {formatShortDate(task.deadline)}
                          </span>
                          {nextStep && (
                            <Button
                              variant="soft"
                              size="xs"
                              disabled={updatingTaskId === task.taskId}
                              onClick={() => void handleStatusChange(task.taskId, nextStep.next)}
                            >
                              {nextStep.label}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </TableWrapper>
          )}
        </Card>

        {/* Right Column: Upcoming Schedule & Approvals + Team Activity Timeline */}
        <div className="lg:col-span-4 space-y-6">
          <Card padding="none">
            <CardHeader>
              <div>
                <CardTitle>Upcoming & Approvals</CardTitle>
                <CardDescription>Meetings, deadlines, and pending queue</CardDescription>
              </div>
              <button
                type="button"
                onClick={() => navigate('/app/meetings')}
                className="text-xs font-medium text-[#4355DB] hover:underline cursor-pointer"
              >
                Calendar
              </button>
            </CardHeader>

            <CardContent className="space-y-4">
              {canApproveLeaves &&
                pendingLeaves.slice(0, 2).map((l) => (
                  <button
                    key={l.leaveId}
                    type="button"
                    onClick={() => navigate('/app/leaves')}
                    className="w-full p-3 rounded-xl bg-apricot-soft/75 hover:bg-apricot-soft border border-[#E99A58]/30 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CalendarOff className="w-3.5 h-3.5 text-[#D47D36] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink-primary truncate">
                          Leave Request · {l.employeeName}
                        </p>
                        <p className="text-[11px] text-ink-secondary truncate">
                          {l.leaveType} · {l.daysCount}d ({l.startDate})
                        </p>
                      </div>
                    </div>
                    <Badge color="warning">Review</Badge>
                  </button>
                ))}

              {canAccessTalent && pendingApplicants.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/app/talent')}
                  className="w-full p-3 rounded-xl bg-cobalt-soft/55 hover:bg-cobalt-soft border border-[#4355DB]/25 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserPlus className="w-3.5 h-3.5 text-[#4355DB] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink-primary truncate">
                        {pendingApplicants.length} Candidate{pendingApplicants.length === 1 ? '' : 's'} in Pipeline
                      </p>
                      <p className="text-[11px] text-ink-secondary truncate">
                        Awaiting evaluation in Recruitment
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[#4355DB] shrink-0" />
                </button>
              )}

              {upcomingMeetings.length === 0 &&
              upcomingDeadlines.length === 0 &&
              pendingLeaves.length === 0 &&
              pendingApplicants.length === 0 ? (
                <EmptyState
                  icon={<Calendar className="w-5 h-5" />}
                  title="Nothing scheduled"
                  description="Upcoming meetings and approaching task deadlines will appear here."
                  action={
                    <Button variant="secondary" size="xs" onClick={() => navigate('/app/meetings')}>
                      Schedule Meeting
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {upcomingMeetings.map((mtg) => (
                    <div
                      key={mtg.meetingId}
                      className="p-3.5 rounded-xl bg-canvas border border-line space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Video className="w-3.5 h-3.5 text-[#4355DB] shrink-0" />
                          <span className="text-xs font-semibold text-ink-primary truncate">
                            {mtg.title}
                          </span>
                        </div>
                        <Badge color={mtg.status === 'In Progress' ? 'success' : 'cobalt'}>
                          {mtg.status}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-secondary">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {formatShortDate(mtg.scheduledAt)} · {formatTimeShort(mtg.scheduledAt)}
                        </span>
                        {mtg.meetLink && (
                          <a
                            href={mtg.meetLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#4355DB] hover:underline"
                          >
                            <span>Join</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}

                  {upcomingDeadlines.length > 0 && (
                    <div className="pt-1 space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-tertiary">
                        Approaching Deadlines
                      </p>
                      {upcomingDeadlines.map((t) => (
                        <button
                          key={t.taskId}
                          type="button"
                          onClick={() => navigate('/app/tasks')}
                          className="w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border border-line hover:bg-muted/40 transition-colors text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-ink-primary truncate">
                              {t.title}
                            </p>
                            <p className="text-[11px] text-ink-secondary truncate">{t.assignee}</p>
                          </div>
                          <Badge color={STATUS_BADGE_COLOR[t.status]}>
                            {formatShortDate(t.deadline)}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Team Activity Timeline */}
          <Card padding="none">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-ink-secondary" />
                <CardTitle>Team Activity</CardTitle>
              </div>
              <span className="text-[11px] font-medium text-ink-tertiary">
                {activityFeed.length} recent
              </span>
            </CardHeader>

            <CardContent className="max-h-[300px] overflow-y-auto">
              {activityFeed.length === 0 ? (
                <EmptyState
                  icon={<Activity className="w-5 h-5" />}
                  title="No recent activity"
                  description="Standup updates, completed tasks, and leave events appear here."
                />
              ) : (
                <ol className="relative border-l border-line ml-2 space-y-4 pl-4">
                  {activityFeed.map((ev) => {
                    const dotColor =
                      ev.tone === 'success'
                        ? 'bg-[#269B68]'
                        : ev.tone === 'error'
                        ? 'bg-[#DC6262]'
                        : ev.tone === 'warning'
                        ? 'bg-[#E5A13D]'
                        : 'bg-[#4355DB]';

                    return (
                      <li key={ev.id} className="relative">
                        <span
                          className={cn(
                            'absolute -left-[21px] top-1.5 w-2.5 h-2.5 rounded-full ring-4 ring-card',
                            dotColor
                          )}
                        />
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-xs font-semibold text-ink-primary leading-snug">
                            {ev.title}
                          </p>
                          <span className="text-[10px] text-ink-tertiary tabular-nums shrink-0">
                            {ev.time}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-secondary mt-0.5 line-clamp-2 leading-relaxed">
                          {ev.detail}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ── Quick Create Task Modal ── */}
      <Modal
        open={createTaskOpen}
        onClose={() => setCreateTaskOpen(false)}
        title="Create Task"
        subtitle="Add a new deliverable to the workspace task board."
        icon={<ListChecks className="w-4 h-4" />}
      >
        <form onSubmit={handleQuickCreateTask} className="space-y-4">
          <Input
            label="Task Title"
            required
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="e.g. Finalize Q4 API latency benchmarks"
            error={taskFormError}
          />

          <Textarea
            label="Description"
            rows={3}
            value={newTaskDesc}
            onChange={(e) => setNewTaskDesc(e.target.value)}
            placeholder="Acceptance criteria or technical context..."
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {team.length > 0 ? (
              <Select
                label="Assignee"
                value={newTaskAssignee}
                onChange={(e) => setNewTaskAssignee(e.target.value)}
              >
                {user?.name &&
                  !team.some((m) => m.name.toLowerCase() === user.name.toLowerCase()) && (
                    <option value={user.name}>
                      {user.name} ({user.role.replace('_', ' ')})
                    </option>
                  )}
                {team.map((m) => (
                  <option key={m.email} value={m.name}>
                    {m.name} ({m.role.replace('_', ' ')})
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                label="Assignee"
                value={newTaskAssignee}
                onChange={(e) => setNewTaskAssignee(e.target.value)}
                placeholder={user?.name || 'Assignee name'}
              />
            )}

            <Select
              label="Priority"
              value={newTaskPriority}
              onChange={(e) => setNewTaskPriority(e.target.value as TaskItem['priority'])}
            >
              <option value="P0 - Blocker">P0 - Blocker</option>
              <option value="P1 - High">P1 - High</option>
              <option value="P2 - Medium">P2 - Medium</option>
              <option value="P3 - Low">P3 - Low</option>
            </Select>
          </div>

          <Input
            label="Deadline"
            type="date"
            value={newTaskDeadline}
            onChange={(e) => setNewTaskDeadline(e.target.value)}
          />

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <Button variant="secondary" size="sm" onClick={() => setCreateTaskOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={taskSubmitting}>
              Create Task
            </Button>
          </div>
        </form>
      </Modal>

      {/* ── Blocker Resolution Modal ── */}
      <Modal
        open={Boolean(selectedBlocker)}
        onClose={() => setSelectedBlocker(null)}
        title="Resolve Blocker Escalation"
        subtitle={
          selectedBlocker
            ? `${selectedBlocker.internName} · ${selectedBlocker.updateId}`
            : undefined
        }
        icon={<Shield className="w-4 h-4" />}
      >
        {selectedBlocker && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#DC6262]/10 border border-[#DC6262]/25 space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[#B84343] dark:text-[#EC8787]">
                Reported Blocker
              </p>
              <p className="text-xs text-ink-primary leading-relaxed">
                {selectedBlocker.extractedRisks || selectedBlocker.blockers}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-secondary">
                  Leadership Directive
                </span>
                <Button
                  variant="soft"
                  size="xs"
                  leftIcon={<Sparkles className="w-3 h-3" />}
                  loading={isDraftingDirective}
                  onClick={() => void handleDraftDirective()}
                >
                  AI Draft Directive
                </Button>
              </div>
              <Textarea
                rows={3}
                value={ctoReply}
                onChange={(e) => setCtoReply(e.target.value)}
                placeholder="Provide resolution steps, resource allocation, or unblocking guidance..."
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <Button variant="secondary" size="sm" onClick={() => setSelectedBlocker(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={isAcknowledging}
                onClick={() => void handleResolveBlocker()}
              >
                Mark Resolved & Notify
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
