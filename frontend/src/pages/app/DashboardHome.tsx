/**
 * Questo Enterprise 2.0 — Executive Operations Command Center
 * Real-time sprint telemetry, priority-sorted work queue, blocker triage & pending approvals.
 */
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Users, CheckSquare, Flame, ArrowUpRight,
  ChevronRight, Shield, Clock, BarChart3, Circle, Activity,
  Target, FileText, AlertOctagon, CalendarCheck, Layers,
  RefreshCw, Sparkles, Video, UserCheck, Calendar
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { ApiService, InternEodItem, ApplicantItem } from '../../services/api';
import { TaskItem, TeamMember, LeaveRequest, MeetingItem } from '../../types';
import { DashboardSkeleton, QuestoLoader } from '../../components/ui/Loading';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';
import { PERMISSIONS } from '../../lib/permissions';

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

const AVATAR_TONES = [
  'bg-indigo-50 text-indigo-700 ring-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/25',
  'bg-rose-50 text-rose-700 ring-rose-200/70 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/25',
  'bg-amber-50 text-amber-800 ring-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25',
  'bg-emerald-50 text-emerald-700 ring-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25',
  'bg-sky-50 text-sky-700 ring-sky-200/70 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/25',
];

const getAvatarTone = (seed: string) => {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
};

const STAGE_STYLE: Array<{
  status: TaskItem['status'];
  label: string;
  barColor: string;
  dotColor: string;
  pillCls: string;
}> = [
  {
    status: 'Backlog',
    label: 'Backlog',
    barColor: 'bg-zinc-300 dark:bg-zinc-600',
    dotColor: 'bg-zinc-400',
    pillCls: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  },
  {
    status: 'Ready',
    label: 'Ready',
    barColor: 'bg-amber-400',
    dotColor: 'bg-amber-400',
    pillCls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
  {
    status: 'In Progress',
    label: 'In Progress',
    barColor: 'bg-indigo-500',
    dotColor: 'bg-indigo-500',
    pillCls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  {
    status: 'In Review',
    label: 'In Review',
    barColor: 'bg-violet-500',
    dotColor: 'bg-violet-500',
    pillCls: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  },
  {
    status: 'Done',
    label: 'Done',
    barColor: 'bg-emerald-500',
    dotColor: 'bg-emerald-500',
    pillCls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  },
];

const NEXT_STAGE_MAP: Partial<Record<TaskItem['status'], { next: TaskItem['status']; label: string }>> = {
  Backlog: { next: 'Ready', label: 'Ready' },
  Ready: { next: 'In Progress', label: 'Start' },
  'In Progress': { next: 'In Review', label: 'Review' },
  'In Review': { next: 'Done', label: 'Complete' },
};

const formatShortTime = (raw: string): string => {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

/* ─── Apple Bento KPI Card ────────────────────────────────── */
const KpiCard: React.FC<{
  label: string;
  value: string | number;
  sub: string;
  dotColor: string;
  icon: React.ReactNode;
  onClick?: () => void;
}> = ({ label, value, sub, dotColor, icon, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="group relative flex flex-col justify-between p-4 sm:p-5 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-[0_10px_24px_-12px_rgba(0,0,0,0.1)] transition-all duration-200 text-left w-full cursor-pointer"
  >
    <div className="flex items-center justify-between gap-2 mb-3">
      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
        {label}
      </span>
      <span className="p-1.5 rounded-lg bg-zinc-100/80 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
        {icon}
      </span>
    </div>
    <div className="flex items-baseline justify-between gap-2">
      <div>
        <div className="text-2xl sm:text-[28px] font-semibold tabular-nums tracking-tight text-zinc-950 dark:text-white leading-none">
          {value}
        </div>
        <div className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-1.5">{sub}</div>
      </div>
      <ChevronRight className="w-4 h-4 text-zinc-300 dark:text-zinc-700 group-hover:text-zinc-600 dark:group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all shrink-0" />
    </div>
  </button>
);

export const DashboardHome: React.FC = () => {
  const { user } = useAuth();
  const { addNotification } = useNotifications();
  const navigate = useNavigate();

  const [eods, setEods] = useState<InternEodItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [applicants, setApplicants] = useState<ApplicantItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [stageFilter, setStageFilter] = useState<'ALL_OPEN' | TaskItem['status']>('ALL_OPEN');
  const [advancingTaskId, setAdvancingTaskId] = useState<string | null>(null);

  const [ctoReply, setCtoReply] = useState('');
  const [selectedEod, setSelectedEod] = useState<InternEodItem | null>(null);
  const [isAcknowledging, setIsAcknowledging] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);

  const load = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [e, t, tm, lv, mtg, app] = await Promise.all([
        ApiService.getRecentEods(),
        ApiService.getTasks(),
        ApiService.getTeam(),
        ApiService.getLeaves(),
        ApiService.getMeetings(),
        PERMISSIONS.canAccessTalent(user) ? ApiService.getApplicants() : Promise.resolve([]),
      ]);
      setEods(e);
      setTasks(t);
      setTeam(tm);
      setLeaves(lv);
      setMeetings(mtg);
      setApplicants(app);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, [user?.role]);

  const isIntern = PERMISSIONS.isFunctionalMember(user?.role);
  const isStrictIntern = PERMISSIONS.isFunctionalMember(user?.role);
  const canResolve = PERMISSIONS.canResolveBlockers(user);
  const canApproveLeaves = PERMISSIONS.canApproveLeaves(user);

  const handleAcknowledge = async (eodId: string) => {
    setIsAcknowledging(true);
    const reply = ctoReply.trim() || 'Reviewed and cleared by leadership.';
    await ApiService.acknowledgeEod(eodId, reply);
    if (selectedEod) {
      addNotification({
        title: `Blocker Unblocked (${selectedEod.internName})`,
        message: reply,
        type: 'blocker',
        actionUrl: '/app/standups',
        targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
        targetEmails: [selectedEod.internEmail],
        targetNames: [selectedEod.internName],
      });
    }
    setCtoReply('');
    setSelectedEod(null);
    await load(true);
    setIsAcknowledging(false);
  };

  const handleDraftDirective = async () => {
    if (!selectedEod) return;
    setDraftingAi(true);
    try {
      const draft = await ApiService.draftStandupDirective({
        internName: selectedEod.internName,
        blockers: selectedEod.blockers,
        doneYesterday: selectedEod.doneYesterday,
        plannedToday: selectedEod.plannedToday,
      });
      setCtoReply(draft.draftedDirective);
    } finally {
      setDraftingAi(false);
    }
  };

  const handleAdvanceTask = async (e: React.MouseEvent, task: TaskItem) => {
    e.stopPropagation();
    const transition = NEXT_STAGE_MAP[task.status];
    if (!transition) return;
    setAdvancingTaskId(task.taskId);
    try {
      await ApiService.updateTaskStatus(task.taskId, transition.next);
      setTasks((prev) =>
        prev.map((item) =>
          item.taskId === task.taskId
            ? {
                ...item,
                status: transition.next,
                completedAt:
                  transition.next === 'Done'
                    ? new Date().toISOString().replace('T', ' ').substring(0, 19)
                    : item.completedAt,
              }
            : item
        )
      );
      if (transition.next === 'Done') {
        addNotification({
          title: `Quest Completed: ${task.taskId}`,
          message: `${task.title} moved to Done (+${task.xpBounty} XP).`,
          type: 'quest',
          actionUrl: '/app/tasks',
          targetRoles: ['SUPER_ADMIN', 'CEO', 'CTO', 'TEAM_LEAD'],
          targetEmails: [task.assigneeEmail],
          targetNames: [task.assignee],
        });
      }
    } finally {
      setAdvancingTaskId(null);
    }
  };

  // ── Derived Metrics ───────────────────────────────────────
  const doneTasks = tasks.filter((t) => t.status === 'Done');
  const blockedTasks = tasks.filter(
    (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
  );
  const completionRate = tasks.length ? Math.round((doneTasks.length / tasks.length) * 100) : 0;
  const totalXp = team.reduce((a, m) => a + (m.totalXp || 0), 0);
  const standupRate = team.length
    ? Math.min(100, Math.round((new Set(eods.map((e) => e.internEmail.toLowerCase())).size / team.length) * 100))
    : 0;
  const activeBlockers = eods.filter((e) => e.hasBlocker && !e.reviewStatus.includes('Acknowledged'));
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending');
  const pendingCandidates = applicants.filter((a) => a.decision === 'Pending');
  const scheduledMeetings = meetings.filter((m) => m.status === 'Scheduled');
  const remainingBountyXp = tasks
    .filter((t) => t.status !== 'Done')
    .reduce((sum, t) => sum + (t.xpBounty || 0), 0);

  const myTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (user?.email && t.assigneeEmail.toLowerCase() === user.email.toLowerCase()) ||
          (user?.name && t.assignee.toLowerCase().includes(user.name.toLowerCase()))
      ),
    [tasks, user?.email, user?.name]
  );

  // Priority-sorted work queue so P0/P1 & In-Progress surface first
  const visibleWorkItems = useMemo(() => {
    const source = isStrictIntern ? myTasks : tasks;
    const filtered =
      stageFilter === 'ALL_OPEN'
        ? source.filter((t) => t.status !== 'Done')
        : source.filter((t) => t.status === stageFilter);

    return [...filtered]
      .sort((a, b) => {
        const pDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
        if (pDiff !== 0) return pDiff;
        const sDiff = (STAGE_RANK[a.status] ?? 9) - (STAGE_RANK[b.status] ?? 9);
        if (sDiff !== 0) return sDiff;
        return (a.deadline || '9999').localeCompare(b.deadline || '9999');
      })
      .slice(0, 7);
  }, [tasks, myTasks, isStrictIntern, stageFilter]);

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="flex-1 bg-[#F7F7F8] dark:bg-zinc-950 min-h-0 overflow-auto">
      {/* ── Header & Top KPI Bento ── */}
      <div className="bg-white dark:bg-zinc-900/95 border-b border-zinc-200/75 dark:border-zinc-800/80 px-6 sm:px-8 pt-7 pb-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Circle className="w-2 h-2 text-emerald-500 fill-emerald-500" />
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  {user?.companyName || 'Questo Workspace'}
                </span>
                <span className="text-zinc-300 dark:text-zinc-700 text-xs">·</span>
                <span className="text-[11px] font-medium text-zinc-400">
                  {new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-white">
                {isStrictIntern ? 'My Execution Workspace' : 'Operations Command Center'}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void load(true)}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200/80 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>

              {!isStrictIntern && activeBlockers.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/app/standups')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <AlertOctagon className="w-3.5 h-3.5" />
                  <span>
                    {activeBlockers.length} Blocker{activeBlockers.length > 1 ? 's' : ''} Escalated
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate(isIntern ? '/app/standups' : '/app/analytics')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold  transition-all cursor-pointer"
              >
                {isIntern ? <FileText className="w-3.5 h-3.5" /> : <BarChart3 className="w-3.5 h-3.5" />}
                <span>{isIntern ? 'Submit EOD Standup' : 'Delivery Intelligence'}</span>
              </button>
            </div>
          </div>

          {/* 4-Card Bento Metrics */}
          {!isStrictIntern ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <KpiCard
                label="Sprint Completion"
                value={`${completionRate}%`}
                sub={`${doneTasks.length} of ${tasks.length} quests closed`}
                dotColor="bg-indigo-500"
                icon={<Target className="w-4 h-4" />}
                onClick={() => navigate('/app/tasks')}
              />
              <KpiCard
                label="Active Blockers"
                value={activeBlockers.length}
                sub={`${blockedTasks.length} priority quest${blockedTasks.length === 1 ? '' : 's'} stalled`}
                dotColor={activeBlockers.length > 0 ? 'bg-rose-500' : 'bg-emerald-500'}
                icon={<AlertTriangle className="w-4 h-4" />}
                onClick={() => navigate('/app/standups')}
              />
              <KpiCard
                label="Standup Check-Ins"
                value={`${standupRate}%`}
                sub={`${eods.length} report${eods.length === 1 ? '' : 's'} in feed`}
                dotColor="bg-emerald-500"
                icon={<CalendarCheck className="w-4 h-4" />}
                onClick={() => navigate('/app/standups')}
              />
              <KpiCard
                label="Pending Approvals"
                value={pendingLeaves.length + pendingCandidates.length}
                sub={`${pendingLeaves.length} PTO · ${pendingCandidates.length} candidate${pendingCandidates.length === 1 ? '' : 's'}`}
                dotColor={pendingLeaves.length + pendingCandidates.length > 0 ? 'bg-amber-400' : 'bg-zinc-400'}
                icon={<UserCheck className="w-4 h-4" />}
                onClick={() => navigate(pendingLeaves.length >= pendingCandidates.length ? '/app/leaves' : '/app/talent')}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <KpiCard
                label="My Open Quests"
                value={myTasks.filter((t) => t.status !== 'Done').length}
                sub="assigned to you"
                dotColor="bg-indigo-500"
                icon={<CheckSquare className="w-4 h-4" />}
                onClick={() => navigate('/app/tasks')}
              />
              <KpiCard
                label="Completed"
                value={myTasks.filter((t) => t.status === 'Done').length}
                sub="quests shipped"
                dotColor="bg-emerald-500"
                icon={<Target className="w-4 h-4" />}
                onClick={() => navigate('/app/tasks')}
              />
              <KpiCard
                label="Team Streak"
                value={`${team.find((m) => m.email.toLowerCase() === (user?.email || '').toLowerCase())?.streakDays || eods.length}d`}
                sub="active check-in streak"
                dotColor="bg-amber-400"
                icon={<Flame className="w-4 h-4" />}
                onClick={() => navigate('/app/standups')}
              />
              <KpiCard
                label="My Blockers"
                value={eods.filter((e) => e.hasBlocker && !e.reviewStatus.includes('Acknowledged') && e.internEmail === user?.email).length}
                sub="awaiting unblock"
                dotColor="bg-rose-500"
                icon={<AlertOctagon className="w-4 h-4" />}
                onClick={() => navigate('/app/standups')}
              />
            </div>
          )}
        </div>
      </div>

      {/* ── Main Two-Column Command Canvas ── */}
      <div className="max-w-7xl mx-auto p-6 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Main Workspace (8 cols) */}
        <div className="lg:col-span-8 space-y-5">
          {/* Live Pipeline Stage Bar (Replaces fake 5-sprint sparkline) */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Live Delivery Pipeline
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Click any stage to filter the priority work queue below
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold tabular-nums">
                {remainingBountyXp.toLocaleString()} XP open bounty
              </span>
            </div>

            {/* Unified Proportional Composition Bar */}
            <div className="h-2.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex gap-0.5">
              {STAGE_STYLE.map((s) => {
                const count = tasks.filter((t) => t.status === s.status).length;
                if (count === 0 || tasks.length === 0) return null;
                return (
                  <button
                    key={s.status}
                    type="button"
                    onClick={() => setStageFilter((prev) => (prev === s.status ? 'ALL_OPEN' : s.status))}
                    style={{ width: `${(count / tasks.length) * 100}%` }}
                    className={`h-full ${s.barColor} hover:opacity-85 transition-opacity cursor-pointer`}
                    title={`${s.label}: ${count} quests`}
                  />
                );
              })}
            </div>

            {/* Interactive Stage Chips */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {STAGE_STYLE.map((s) => {
                const count = tasks.filter((t) => t.status === s.status).length;
                const active = stageFilter === s.status;
                return (
                  <button
                    key={s.status}
                    type="button"
                    onClick={() => setStageFilter(active ? 'ALL_OPEN' : s.status)}
                    className={`px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white'
                        : 'bg-zinc-50/80 dark:bg-zinc-950/50 border-zinc-200/70 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-[11px] font-medium ${active ? 'opacity-85' : 'text-zinc-500 dark:text-zinc-400'}`}>
                        {s.label}
                      </span>
                      <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-current' : s.dotColor}`} />
                    </div>
                    <p className="text-lg font-semibold tabular-nums mt-0.5">{count}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Priority-Sorted Work Queue */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  {isStrictIntern ? 'My Priority Quests' : 'Priority Work Queue'}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                  {stageFilter === 'ALL_OPEN' ? 'All Open · P0 first' : stageFilter}
                </span>
              </div>
              <div className="flex items-center gap-3">
                {stageFilter !== 'ALL_OPEN' && (
                  <button
                    type="button"
                    onClick={() => setStageFilter('ALL_OPEN')}
                    className="text-[11px] font-medium text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    Show All Open
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('/app/tasks')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Full Board</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900 text-zinc-400 font-semibold">
                    <th className="text-left px-5 py-3">Quest</th>
                    <th className="text-left px-3 py-3">Owner</th>
                    <th className="text-left px-3 py-3">Priority</th>
                    <th className="text-left px-3 py-3">Stage</th>
                    <th className="text-left px-3 py-3">Due</th>
                    <th className="text-right px-5 py-3">Quick Move</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                  {visibleWorkItems.map((task) => {
                    const transition = NEXT_STAGE_MAP[task.status];
                    const stageMeta = STAGE_STYLE.find((s) => s.status === task.status);
                    const avatarTone = getAvatarTone(task.assigneeEmail || task.assignee);
                    return (
                      <tr
                        key={task.taskId}
                        onClick={() => navigate('/app/tasks')}
                        className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 cursor-pointer transition-colors group"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-start gap-2">
                            {Boolean(task.blockerDetails) && (
                              <AlertOctagon className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1">
                                {task.title}
                              </p>
                              <p className="text-[10px] text-zinc-400 font-mono mt-0.5">
                                {task.taskId} · +{task.xpBounty} XP
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className={`w-6 h-6 rounded-full ring-1 flex items-center justify-center text-[10px] font-semibold shrink-0 ${avatarTone}`}>
                              {(task.assignee || 'Unassigned').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
                            </span>
                            <span className="text-xs text-zinc-600 dark:text-zinc-300 hidden sm:inline">
                              {(task.assignee || 'Unassigned').split(' ')[0]}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              task.priority === 'P0 - Blocker'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                : task.priority === 'P1 - High'
                                ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                : task.priority === 'P2 - Medium'
                                ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                                : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                            }`}
                          >
                            {task.priority.split(' - ')[0]}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <span className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] font-medium ${stageMeta?.pillCls || ''}`}>
                            {task.status}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-[11px] text-zinc-400 tabular-nums whitespace-nowrap">
                          {task.deadline ? task.deadline.split(' ')[0] : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {transition ? (
                            <button
                              type="button"
                              disabled={advancingTaskId === task.taskId}
                              onClick={(e) => void handleAdvanceTask(e, task)}
                              className="inline-flex items-center whitespace-nowrap px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-indigo-600 hover:text-white dark:bg-zinc-800 dark:hover:bg-indigo-500 text-zinc-700 dark:text-zinc-200 text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {advancingTaskId === task.taskId ? '...' : `→ ${transition.label}`}
                            </button>
                          ) : (
                            <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">Shipped</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {visibleWorkItems.length === 0 && (
                <div className="py-10 text-center text-xs text-zinc-400">
                  <Layers className="w-6 h-6 mx-auto mb-2 opacity-30" />
                  No quests match this stage filter.
                </div>
              )}
            </div>
          </div>

          {/* Blocker Escalation Queue */}
          {!isStrictIntern && activeBlockers.length > 0 && (
            <div className="bg-[#FFFFFF] dark:bg-[#18181B] rounded-xl border border-[#E4E4E7] dark:border-[#27272A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#DC2626]" strokeWidth={1.5} />
                  <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#52525B] dark:text-[#A1A1AA]">
                    Blocker Escalation Queue
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#DC2626]/10 text-[#DC2626] dark:text-[#F87171] text-xs font-mono font-medium tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]" />
                  {activeBlockers.length} blocked
                </span>
              </div>
              <div className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
                {activeBlockers.map((e) => (
                  <div key={e.updateId} className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#F4F4F5]/60 dark:hover:bg-[#27272A]/40 transition-ui">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center shrink-0 mt-0.5">
                        <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-0.5">
                          <span className="text-sm font-bold text-[#18181B] dark:text-[#FAFAFA] truncate">
                            {e.extractedRisks || e.blockers || 'Blocked standup escalation'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                          <span className="font-medium text-[#18181B] dark:text-[#FAFAFA]">{e.internName}</span>
                          <span className="text-[#71717A] font-mono">{e.updateId}</span>
                          {e.sentimentHealth && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4F4F5] dark:bg-[#27272A] text-[#52525B] dark:text-[#A1A1AA] text-[11px] font-mono">
                              Sentinel: {e.sentimentHealth}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    {canResolve && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEod(e);
                          setCtoReply('');
                        }}
                        className="shrink-0 h-9 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#818CF8] dark:hover:bg-[#6366F1] text-white dark:text-[#09090B] text-xs font-semibold transition-ui cursor-pointer"
                      >
                        Triage
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Command Rail (4 cols) */}
        <div className="lg:col-span-4 space-y-5">
          {/* Action Queue: Leaves, Meetings & Quick Shortcuts */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Up Next & Approvals
              </h2>
              <span className="text-[11px] font-medium text-zinc-400">
                {pendingLeaves.length + scheduledMeetings.length} items
              </span>
            </div>

            <div className="space-y-2.5">
              {canApproveLeaves &&
                pendingLeaves.slice(0, 2).map((l) => (
                  <button
                    key={l.leaveId}
                    type="button"
                    onClick={() => navigate('/app/leaves')}
                    className="w-full p-3 rounded-xl bg-amber-50/70 hover:bg-amber-50 dark:bg-amber-500/10 dark:hover:bg-amber-500/15 border border-amber-200/70 dark:border-amber-500/20 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                        PTO Request · {l.employeeName}
                      </p>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 truncate">
                        {l.leaveType} · {l.daysCount}d ({l.startDate})
                      </p>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  </button>
                ))}

              {scheduledMeetings.slice(0, 2).map((m) => (
                <button
                  key={m.meetingId}
                  type="button"
                  onClick={() => navigate('/app/meetings')}
                  className="w-full p-3 rounded-xl bg-zinc-50 hover:bg-zinc-100/80 dark:bg-zinc-950/60 dark:hover:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <Video className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-900 dark:text-white truncate">
                        {m.title}
                      </p>
                      <p className="text-[10px] text-zinc-400 truncate">
                        {m.scheduledAt} · {m.duration}m
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                </button>
              ))}

              {pendingLeaves.length === 0 && scheduledMeetings.length === 0 && (
                <p className="text-xs text-zinc-400 py-2 text-center">
                  No pending approvals or scheduled meetings.
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 grid grid-cols-2 gap-2">
              {[
                { label: 'Standups', icon: <FileText className="w-3.5 h-3.5" />, path: '/app/standups' },
                { label: 'Roadmaps', icon: <Layers className="w-3.5 h-3.5" />, path: '/app/roadmaps' },
                { label: 'Calendar', icon: <Calendar className="w-3.5 h-3.5" />, path: '/app/meetings' },
                PERMISSIONS.canAccessTalent(user)
                  ? { label: 'Talent', icon: <Users className="w-3.5 h-3.5" />, path: '/app/talent' }
                  : { label: 'Time Off', icon: <CalendarCheck className="w-3.5 h-3.5" />, path: '/app/leaves' },
              ].map((q) => (
                <button
                  key={q.path}
                  type="button"
                  onClick={() => navigate(q.path)}
                  className="px-3 py-2 rounded-xl bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-950/60 dark:hover:bg-zinc-800 border border-zinc-200/60 dark:border-zinc-800 flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                >
                  <span className="text-indigo-500">{q.icon}</span>
                  <span>{q.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Organisation Roster */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-zinc-400" />
                Organisation Roster
              </span>
              <button
                type="button"
                onClick={() => navigate('/app/team')}
                className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                View all
              </button>
            </div>
            <div className="max-h-[250px] overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {team.map((m) => {
                const avatarTone = getAvatarTone(m.email || m.name);
                return (
                  <div key={m.email} className="px-5 py-3 flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full ring-1 flex items-center justify-center text-xs font-semibold shrink-0 ${avatarTone}`}>
                      {m.initials}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">{m.name}</p>
                      <p className="text-[11px] text-zinc-400 truncate">{m.title}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                        {m.deliveryReliability || 88}%
                      </p>
                      <p className="text-[10px] text-zinc-400 tabular-nums">{m.streakDays}d streak</p>
                    </div>
                  </div>
                );
              })}
              {team.length === 0 && (
                <div className="px-5 py-6 text-center text-xs text-zinc-400">No team members loaded.</div>
              )}
            </div>
            <div className="px-5 py-2.5 bg-zinc-50/70 dark:bg-zinc-950/40 border-t border-zinc-100 dark:border-zinc-800 flex justify-between text-[11px] text-zinc-500">
              <span>{team.length} members</span>
              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                {totalXp.toLocaleString()} XP total
              </span>
            </div>
          </div>

          {/* Live Activity Feed */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-zinc-400" />
                Recent Activity
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live · {eods.length + doneTasks.length}
              </span>
            </div>
            <div className="max-h-[280px] overflow-y-auto px-5 py-2 divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {eods.map((e) => (
                <div key={e.updateId} className="py-2.5 flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {e.internName} checked in
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {e.plannedToday?.slice(0, 55) || 'Daily standup submitted'}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-semibold uppercase ${
                        e.hasBlocker
                          ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      }`}
                    >
                      {e.hasBlocker ? 'Blocker' : 'Clear'}
                    </span>
                    <p className="text-[10px] text-zinc-400 tabular-nums">{formatShortTime(e.timestamp)}</p>
                  </div>
                </div>
              ))}
              {doneTasks.map((t) => (
                <div key={t.taskId} className="py-2.5 flex items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      Shipped: {t.title}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                      {t.assignee} · {t.taskId}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 text-[9px] font-semibold">
                      +{t.xpBounty} XP
                    </span>
                    <p className="text-[10px] text-zinc-400 tabular-nums">
                      <Clock className="w-2.5 h-2.5 inline mr-0.5" />
                      {formatShortTime(t.completedAt || '')}
                    </p>
                  </div>
                </div>
              ))}
              {eods.length === 0 && doneTasks.length === 0 && (
                <p className="py-6 text-center text-xs text-zinc-400">No recent activity yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Blocker Resolution Modal (with Sentinel AI Draft) ── */}
      {selectedEod && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedEod(null)}
        >
          <div
            className="bg-[#FFFFFF] dark:bg-[#18181B] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] shadow-[0_8px_24px_rgba(0,0,0,0.08)] w-full max-w-lg max-h-[90dvh] overflow-y-auto my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">Resolve Escalation</h3>
                  <p className="text-[11px] text-zinc-400">
                    {selectedEod.internName} · {selectedEod.updateId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDraftDirective}
                disabled={draftingAi}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {draftingAi ? <QuestoLoader size="xs" /> : <Sparkles className="w-3 h-3" />}
                <span>{draftingAi ? 'Drafting...' : 'Draft with Sentinel'}</span>
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3.5 bg-rose-50/70 dark:bg-rose-500/10 rounded-2xl border border-rose-200/80 dark:border-rose-500/20">
                <p className="text-[10px] font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider mb-1">
                  Reported Blocker
                </p>
                <p className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                  {selectedEod.extractedRisks || selectedEod.blockers || 'See standup log'}
                </p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Leadership Unblocking Directive
                  </label>
                  <VoiceMicButton
                    label="Dictate"
                    promptHint="CTO or executive unblocking directive for an engineering blocker."
                    onTranscript={(t) =>
                      setCtoReply((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t))
                    }
                  />
                </div>
                <textarea
                  value={ctoReply}
                  onChange={(e) => setCtoReply(e.target.value)}
                  placeholder="Provide resolution steps, quota grant, or escalation owner..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 resize-y"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedEod(null)}
                  className="px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleAcknowledge(selectedEod.updateId)}
                  disabled={isAcknowledging}
                  className="px-5 py-2 bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white text-xs font-semibold rounded-full transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isAcknowledging ? 'Resolving…' : 'Mark Resolved & Notify'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
