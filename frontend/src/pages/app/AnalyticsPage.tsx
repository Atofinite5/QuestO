import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ShieldCheck, Sparkles, Flame, Users, RefreshCw,
  Video, Award, Activity, Zap, Download, TrendingUp, Layers, CheckCircle2, GitPullRequest
} from 'lucide-react';
import { ApiService, GitHubMetricsResponse, IntegrationsOverviewResponse, InternEodItem } from '../../services/api';
import { TaskItem, TeamMember } from '../../types';

interface MemberDeepDive {
  id: string;
  name: string;
  email: string;
  role: string;
  avatarColor: string;
  initials: string;
  xpTotal: number;
  streakDays: number;
  reliabilityScore: number;
  burnoutRisk: 'Low' | 'Medium' | 'High';
  workloadTasks: number;
  completedTasks: number;
  blockedTasks: number;
  inReviewTasks: number;
  inProgressTasks: number;
  standupCount: number;
  aiFeedback: string[];
  recentBlocker?: string;
}

const burnoutBadge = (risk: 'Low' | 'Medium' | 'High') => {
  if (risk === 'High') return 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 ring-rose-200 dark:ring-rose-500/30';
  if (risk === 'Medium') return 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 ring-amber-200 dark:ring-amber-500/30';
  return 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-emerald-200 dark:ring-emerald-500/30';
};

const STAGE_CONFIG: Array<{
  key: TaskItem['status'];
  label: string;
  barClass: string;
  dotClass: string;
}> = [
  { key: 'Backlog', label: 'Backlog', barClass: 'bg-zinc-400 dark:bg-zinc-500', dotClass: 'bg-zinc-400' },
  { key: 'Ready', label: 'Ready', barClass: 'bg-amber-500', dotClass: 'bg-amber-500' },
  { key: 'In Progress', label: 'In Progress', barClass: 'bg-indigo-500', dotClass: 'bg-indigo-500' },
  { key: 'In Review', label: 'In Review', barClass: 'bg-purple-500', dotClass: 'bg-purple-500' },
  { key: 'Done', label: 'Done', barClass: 'bg-emerald-500', dotClass: 'bg-emerald-500' },
];

const PRIORITY_CONFIG: Array<{
  key: TaskItem['priority'];
  label: string;
  stroke: string;
  dotClass: string;
}> = [
  { key: 'P0 - Blocker', label: 'P0 Blocker', stroke: '#f43f5e', dotClass: 'bg-rose-500' },
  { key: 'P1 - High', label: 'P1 High', stroke: '#f59e0b', dotClass: 'bg-amber-500' },
  { key: 'P2 - Medium', label: 'P2 Medium', stroke: '#6366f1', dotClass: 'bg-indigo-500' },
  { key: 'P3 - Low', label: 'P3 Low', stroke: '#94a3b8', dotClass: 'bg-zinc-400' },
];

export const AnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const [scope, setScope] = useState<'all' | 'active' | 'priority'>('all');
  const [stageMetric, setStageMetric] = useState<'count' | 'xp'>('count');
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [eods, setEods] = useState<InternEodItem[]>([]);
  const [githubMetrics, setGithubMetrics] = useState<GitHubMetricsResponse | null>(null);
  const [integrationsOverview, setIntegrationsOverview] = useState<IntegrationsOverviewResponse | null>(null);
  const [selectedEmail, setSelectedEmail] = useState<string | null>(null);
  const [praiseSent, setPraiseSent] = useState<string | null>(null);
  const [exported, setExported] = useState(false);

  const loadAnalytics = async () => {
    const [tm, tk, ed, gh, intg] = await Promise.all([
      ApiService.getTeam(),
      ApiService.getTasks(),
      ApiService.getRecentEods(),
      ApiService.getGitHubMetrics(),
      ApiService.getIntegrations(),
    ]);
    setTeam(tm);
    setTasks(tk);
    setEods(ed);
    setGithubMetrics(gh);
    setIntegrationsOverview(intg);
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  const scopedTasks = tasks.filter((t) => {
    if (scope === 'active') return t.status !== 'Done';
    if (scope === 'priority') return t.priority === 'P0 - Blocker' || t.priority === 'P1 - High';
    return true;
  });

  const membersData: MemberDeepDive[] = team.map((m) => {
    const memberTasks = scopedTasks.filter(
      (t) =>
        t.assigneeEmail.toLowerCase() === m.email.toLowerCase() ||
        t.assignee.toLowerCase() === m.name.toLowerCase()
    );
    const doneTasks = memberTasks.filter((t) => t.status === 'Done').length;
    const openTasks = memberTasks.filter((t) => t.status !== 'Done').length;
    const blockedCount = memberTasks.filter(
      (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
    ).length;
    const inReviewTasks = memberTasks.filter((t) => t.status === 'In Review').length;
    const inProgressTasks = memberTasks.filter((t) => t.status === 'In Progress').length;

    const memberEods = eods.filter((e) => e.internEmail.toLowerCase() === m.email.toLowerCase());
    const openStandupBlocker = memberEods.find(
      (e) => e.hasBlocker && !e.reviewStatus?.includes('Acknowledged')
    );
    const openTaskBlocker = memberTasks.find(
      (t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')
    );
    const recentBlocker = openStandupBlocker?.blockers || openTaskBlocker?.blockerDetails;

    const burnoutRisk: 'Low' | 'Medium' | 'High' =
      openTasks >= 6 || Boolean(recentBlocker) ? 'High' : openTasks >= 3 ? 'Medium' : 'Low';

    const feedback: string[] = [
      `${m.deliveryReliability}% historical delivery reliability (${m.tasksCompleted || doneTasks} lifetime quests shipped).`,
      openTasks > 0
        ? `Currently carrying ${openTasks} open quest(s) (${inProgressTasks} in progress, ${inReviewTasks} in review).`
        : 'Queue is clear of active open quests right now.',
      recentBlocker
        ? `Active escalation: "${recentBlocker}" — unblock to protect sprint schedule.`
        : `Zero unresolved escalations; maintaining a ${m.streakDays}-day streak.`,
    ];

    return {
      id: m.email,
      name: m.name,
      email: m.email,
      role: m.title || m.role,
      avatarColor: m.avatarColor || 'from-indigo-500 to-purple-600',
      initials: m.initials || m.name.slice(0, 2).toUpperCase(),
      xpTotal: m.totalXp || 0,
      streakDays: m.streakDays || 0,
      reliabilityScore: m.deliveryReliability || 0,
      burnoutRisk,
      workloadTasks: openTasks,
      completedTasks: doneTasks || m.tasksCompleted || 0,
      blockedTasks: blockedCount,
      inReviewTasks,
      inProgressTasks,
      standupCount: memberEods.length,
      aiFeedback: feedback,
      recentBlocker,
    };
  });

  const selectedMember =
    membersData.find((m) => m.email === selectedEmail) || membersData[0] || null;

  // Stage metrics
  const stageStats = STAGE_CONFIG.map((cfg) => {
    const items = scopedTasks.filter((t) => t.status === cfg.key);
    const blockedInStage = items.filter((t) => Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker').length;
    const xpSum = items.reduce((s, t) => s + (t.xpBounty || 0), 0);
    return {
      ...cfg,
      count: items.length,
      blockedCount: blockedInStage,
      xp: xpSum,
    };
  });

  const totalScopedTasks = scopedTasks.length;
  const totalScopedXp = stageStats.reduce((s, st) => s + st.xp, 0);
  const maxStageVal = Math.max(
    1,
    ...stageStats.map((st) => (stageMetric === 'count' ? st.count : st.xp))
  );

  // Priority Donut metrics
  const priorityStats = PRIORITY_CONFIG.map((cfg) => {
    const count = scopedTasks.filter((t) => t.priority === cfg.key).length;
    return { ...cfg, count };
  });
  const donutRadius = 44;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let runningOffset = 0;

  // Workload bar scaling across engineers with tasks (or top team members)
  const workloadRows = [...membersData].sort(
    (a, b) => b.workloadTasks + b.completedTasks - (a.workloadTasks + a.completedTasks)
  );
  const maxWorkloadBar = Math.max(
    1,
    ...workloadRows.map((m) => m.workloadTasks + m.completedTasks)
  );

  const totalDone = scopedTasks.filter((t) => t.status === 'Done').length;
  const completionPct = totalScopedTasks > 0 ? Math.round((totalDone / totalScopedTasks) * 100) : 0;
  const totalBlockers =
    eods.filter((e) => e.hasBlocker && !e.reviewStatus?.includes('Acknowledged')).length +
    scopedTasks.filter((t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')).length;
  const totalOrgXp = membersData.reduce((s, m) => s + m.xpTotal, 0);
  const avgReliability =
    membersData.length > 0
      ? Math.round(membersData.reduce((s, m) => s + m.reliabilityScore, 0) / membersData.length)
      : 0;
  const avgSentiment =
    eods.length > 0
      ? (
          eods.reduce((sum, e) => {
            const match = (e.sentimentHealth || '').match(/(\d+(?:\.\d+)?)\s*\/\s*10/);
            return sum + (match ? Number(match[1]) : 8);
          }, 0) / eods.length
        ).toFixed(1)
      : '0.0';

  const handleSendPraise = (name: string) => {
    setPraiseSent(name);
    setTimeout(() => setPraiseSent(null), 3000);
  };

  const handleExportCsv = () => {
    const sanitize = (v: unknown) => {
      const s = String(v ?? '').replace(/"/g, '""');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe}"`;
    };
    const header = ['Member', 'Role', 'Total XP', 'Streak Days', 'Reliability %', 'Open WIP', 'Completed', 'Risk'].map(sanitize).join(',');
    const rows = membersData.map((m) =>
      [m.name, m.role, m.xpTotal, m.streakDays, m.reliabilityScore, m.workloadTasks, m.completedTasks, m.burnoutRisk]
        .map(sanitize)
        .join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `questo-analytics-${scope}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExported(true);
    setTimeout(() => setExported(false), 2500);
  };

  return (
    <div className="min-h-screen bg-zinc-50/50 dark:bg-zinc-950">
      {/* Page Header */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
              Performance Intelligence › Analytics
            </p>
            <h1 className="text-lg font-bold text-zinc-950 dark:text-white mt-0.5">
              Team Velocity & Delivery Intelligence
            </h1>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-lg p-0.5 gap-0.5">
              {[
                { id: 'all', label: 'All Quests' },
                { id: 'active', label: 'Active WIP' },
                { id: 'priority', label: 'P0–P1 Focus' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setScope(s.id as any)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                    scope === s.id
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exported ? 'Exported ✓' : 'Export'}
            </button>
            <button
              type="button"
              onClick={loadAnalytics}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        {/* Sculpted 4-Cell Apple Hairline Telemetry Strip */}
        <div className="rounded-2xl bg-zinc-50/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/75 dark:divide-zinc-800 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          {[
            {
              label: 'Completion Rate',
              value: `${completionPct}%`,
              sub: `${totalDone} of ${totalScopedTasks} quests shipped`,
              icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />,
              pill: null,
            },
            {
              label: 'Avg. Delivery Reliability',
              value: `${avgReliability}%`,
              sub: `across ${membersData.length} team member(s)`,
              icon: <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />,
              pill: null,
            },
            {
              label: 'Active Blockers',
              value: totalBlockers,
              sub: `${eods.filter((e) => e.hasBlocker && !e.reviewStatus?.includes('Acknowledged')).length} standup · ${scopedTasks.filter((t) => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker')).length} quest`,
              icon: <AlertTriangle className={`w-3.5 h-3.5 ${totalBlockers > 0 ? 'text-rose-500' : 'text-zinc-400'}`} />,
              pill: totalBlockers > 0 ? 'Attention' : 'Clear',
              pillTone:
                totalBlockers > 0
                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
              dotTone: totalBlockers > 0 ? 'bg-rose-500' : 'bg-emerald-500',
            },
            {
              label: 'Standup Morale',
              value: `${avgSentiment}/10`,
              sub: `${eods.length} check-in(s) · ${totalOrgXp.toLocaleString()} XP`,
              icon: <Activity className="w-3.5 h-3.5 text-amber-500" />,
              pill: null,
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="px-5 py-4 flex flex-col justify-between gap-2 bg-white/80 dark:bg-zinc-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
                  {kpi.label}
                </span>
                {kpi.pill ? (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${kpi.pillTone}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${kpi.dotTone}`} />
                    {kpi.pill}
                  </span>
                ) : (
                  <span className="shrink-0">{kpi.icon}</span>
                )}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[26px] leading-none font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
                  {kpi.value}
                </span>
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
                  {kpi.sub}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Live GitHub PR & DORA Flow Telemetry */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitPullRequest className="w-4 h-4 text-indigo-500" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
                  GitHub Engineering Flow (DORA & PR Telemetry)
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Synced automatically from <code className="font-mono">POST /api/webhooks/github</code>
                </p>
              </div>
            </div>
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
              {githubMetrics?.summary.totalPrs ?? 0} tracked PRs · {githubMetrics?.summary.mergedPrs ?? 0} merged
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Avg PR Cycle Time', value: `${githubMetrics?.summary.avgCycleTimeHours ?? 0}h` },
              { label: 'Time to 1st Review', value: `${githubMetrics?.summary.avgTimeToFirstReviewHours ?? 0}h` },
              { label: 'Small-Batch Rate (≤300 LOC)', value: `${githubMetrics?.summary.smallBatchRate ?? 0}%` },
              {
                label: 'Stale PRs (>24h unreviewed)',
                value: `${githubMetrics?.summary.stalePrsCount ?? 0}`,
                alert: (githubMetrics?.summary.stalePrsCount ?? 0) > 0,
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800 p-3"
              >
                <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{m.label}</p>
                <p
                  className={`text-xl font-bold tabular-nums mt-0.5 ${
                    m.alert ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-950 dark:text-white'
                  }`}
                >
                  {m.value}
                </p>
              </div>
            ))}
          </div>

          {githubMetrics && githubMetrics.pullRequests.length > 0 && (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800 pt-2">
              {githubMetrics.pullRequests.slice(0, 4).map((pr) => (
                <div key={pr.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-mono text-zinc-400">#{pr.prNumber}</span>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">{pr.title}</span>
                    {pr.linkedTaskId && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium shrink-0">
                        {pr.linkedTaskId}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-zinc-500 dark:text-zinc-400">
                    <span>@{pr.authorLogin}</span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 capitalize">
                      {pr.state.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cross-Platform ACP & Webhook Connectors Strip */}
        {integrationsOverview && (
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
                  Connected Apps & Team Signals
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {integrationsOverview.summary.connectedCount}/{integrationsOverview.summary.totalConnectors} apps connected · {integrationsOverview.summary.totalSignalsIngested} live update(s) synced
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/app/settings')}
                className="px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
              >
                Manage Connectors →
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {integrationsOverview.connectors.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800 p-2.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-white truncate">{c.name}</span>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        c.enabled ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700'
                      }`}
                    />
                  </div>
                  <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 truncate">
                    {c.eventsIngested} event(s)
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Visual Charts Row: 1) Pipeline Breakdown + 2) Priority Donut + 3) Team Workload Balance */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

          {/* Chart 1: Pipeline Flow & XP Allocation (5 Cols) */}
          <div className="lg:col-span-5 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-indigo-500" />
                  Pipeline Breakdown
                </p>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white mt-0.5">
                  {totalScopedTasks} Quests · {totalScopedXp.toLocaleString()} XP Pool
                </h3>
              </div>

              <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-lg p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setStageMetric('count')}
                  className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    stageMetric === 'count' ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-xs' : 'text-zinc-500'
                  }`}
                >
                  Quests
                </button>
                <button
                  type="button"
                  onClick={() => setStageMetric('xp')}
                  className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                    stageMetric === 'xp' ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-xs' : 'text-zinc-500'
                  }`}
                >
                  XP Value
                </button>
              </div>
            </div>

            {/* Unified Proportional Composition Strip */}
            <div className="h-3 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex gap-0.5 p-0.5">
              {stageStats.map((st) => {
                const val = stageMetric === 'count' ? st.count : st.xp;
                const total = stageMetric === 'count' ? totalScopedTasks : totalScopedXp;
                const pct = total > 0 ? (val / total) * 100 : 0;
                if (pct <= 0) return null;
                return (
                  <div
                    key={st.key}
                    style={{ width: `${pct}%` }}
                    title={`${st.label}: ${st.count} quest(s) · ${st.xp} XP`}
                    className={`h-full rounded-full ${st.barClass} transition-all duration-300`}
                  />
                );
              })}
            </div>

            {/* Crisp Per-Stage Rows */}
            <div className="space-y-3 pt-1">
              {stageStats.map((st) => {
                const val = stageMetric === 'count' ? st.count : st.xp;
                const barPct = Math.round((val / maxStageVal) * 100);
                const sharePct =
                  stageMetric === 'count'
                    ? totalScopedTasks > 0 ? Math.round((st.count / totalScopedTasks) * 100) : 0
                    : totalScopedXp > 0 ? Math.round((st.xp / totalScopedXp) * 100) : 0;

                return (
                  <div key={st.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${st.dotClass}`} />
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">{st.label}</span>
                        {st.blockedCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[10px] font-semibold">
                            {st.blockedCount} P0/Blocked
                          </span>
                        )}
                      </div>
                      <div className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 font-semibold">
                        {stageMetric === 'count' ? `${st.count} quests` : `${st.xp.toLocaleString()} XP`}{' '}
                        <span className="text-zinc-400 font-normal">({sharePct}%)</span>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${st.barClass} transition-all duration-300`}
                        style={{ width: `${val > 0 ? Math.max(4, barPct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chart 2: Assignee Workload & Delivery Balance (4 Cols) */}
          <div className="lg:col-span-4 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-500" />
                  Workload Allocation
                </p>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white mt-0.5">
                  Quests Assigned by Team Member
                </h3>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400 font-medium">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-indigo-500" />Open</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-emerald-500" />Done</span>
              </div>
            </div>

            {workloadRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-400">No team members synced yet.</div>
            ) : (
              <div className="space-y-3.5">
                {workloadRows.map((m) => {
                  const openPct = (m.workloadTasks / maxWorkloadBar) * 100;
                  const donePct = (m.completedTasks / maxWorkloadBar) * 100;

                  return (
                    <button
                      key={m.email}
                      type="button"
                      onClick={() => setSelectedEmail(m.email)}
                      className="w-full text-left space-y-1.5 group cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-5 h-5 rounded-full bg-gradient-to-br ${m.avatarColor} text-white text-[9px] font-bold flex items-center justify-center shrink-0`}>
                            {m.initials}
                          </span>
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate">
                            {m.name}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-500 shrink-0">
                          <strong className="text-zinc-900 dark:text-white">{m.workloadTasks}</strong> open ·{' '}
                          <strong className="text-emerald-600 dark:text-emerald-400">{m.completedTasks}</strong> done
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex gap-0.5">
                        {openPct > 0 && (
                          <div
                            className={`h-full rounded-l-full ${m.blockedTasks > 0 ? 'bg-rose-500' : 'bg-indigo-500'} transition-all duration-300`}
                            style={{ width: `${Math.max(4, openPct)}%` }}
                          />
                        )}
                        {donePct > 0 && (
                          <div
                            className="h-full rounded-r-full bg-emerald-500 transition-all duration-300"
                            style={{ width: `${Math.max(4, donePct)}%` }}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chart 3: Crisp 1:1 Priority Mix Donut Ring (3 Cols) */}
          <div className="lg:col-span-3 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-5 flex flex-col justify-between space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-amber-500" />
                Risk & Priority Mix
              </p>
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white mt-0.5">
                Urgency Breakdown
              </h3>
            </div>

            <div className="flex items-center justify-center py-1">
              <div className="relative w-32 h-32">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    className="stroke-zinc-100 dark:stroke-zinc-800"
                    strokeWidth="12"
                  />
                  {totalScopedTasks > 0 &&
                    priorityStats.map((seg) => {
                      if (seg.count === 0) return null;
                      const dash = (seg.count / totalScopedTasks) * donutCircumference;
                      const offset = -runningOffset;
                      runningOffset += dash;
                      return (
                        <circle
                          key={seg.key}
                          cx="60"
                          cy="60"
                          r={donutRadius}
                          fill="none"
                          stroke={seg.stroke}
                          strokeWidth="12"
                          strokeDasharray={`${dash} ${donutCircumference}`}
                          strokeDashoffset={offset}
                          strokeLinecap="butt"
                        />
                      );
                    })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-2xl font-bold tabular-nums text-zinc-950 dark:text-white leading-none">
                    {totalScopedTasks}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mt-1">
                    Quests
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              {priorityStats.map((seg) => {
                const pct = totalScopedTasks > 0 ? Math.round((seg.count / totalScopedTasks) * 100) : 0;
                return (
                  <div key={seg.key} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300 font-medium">
                      <span className={`w-2 h-2 rounded-full ${seg.dotClass}`} />
                      {seg.label}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-white">
                      {seg.count} <span className="text-zinc-400 font-normal">({pct}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

        </div>

        {/* Member Performance Intelligence Table */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Engineer Performance</p>
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white mt-0.5">Individual Delivery Intelligence</h3>
            </div>
            <span className="text-xs text-zinc-400 font-medium">Click row to drill down</span>
          </div>

          {membersData.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-400">
              <Users className="w-7 h-7 mx-auto mb-2 opacity-30" />
              No team analytics loaded yet. Connect your backend / Supabase database to view live engineer intelligence.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40">
                    <th className="text-left px-5 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-52">Engineer</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Reliability</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Open WIP</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Completed</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Streak</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Workload Risk</th>
                    <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">XP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {membersData.map((member) => (
                    <tr
                      key={member.id}
                      onClick={() => setSelectedEmail(member.email)}
                      className={`cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/50 ${
                        selectedMember?.id === member.id ? 'bg-indigo-50/50 dark:bg-indigo-500/5' : ''
                      } ${member.burnoutRisk === 'High' ? 'border-l-2 border-l-rose-400' : ''}`}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-7 h-7 rounded-full bg-gradient-to-br ${member.avatarColor} flex items-center justify-center text-white font-bold text-[10px] shrink-0`}>
                            {member.initials}
                          </div>
                          <div>
                            <p className="font-semibold text-zinc-900 dark:text-white">{member.name}</p>
                            <p className="text-zinc-400 text-[10px]">{member.role}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                member.reliabilityScore >= 90 ? 'bg-emerald-500' : member.reliabilityScore >= 75 ? 'bg-amber-500' : 'bg-rose-500'
                              }`}
                              style={{ width: `${member.reliabilityScore}%` }}
                            />
                          </div>
                          <span className="font-mono text-zinc-700 dark:text-zinc-300">{member.reliabilityScore}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-zinc-700 dark:text-zinc-300">{member.workloadTasks}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-emerald-600 dark:text-emerald-400">{member.completedTasks}</td>
                      <td className="px-4 py-3 font-mono text-zinc-600 dark:text-zinc-400">{member.streakDays}d</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 ${burnoutBadge(member.burnoutRisk)}`}>
                          {member.burnoutRisk}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <Flame className="w-3 h-3 text-amber-500" />
                          <span className="font-mono font-semibold text-zinc-900 dark:text-white">{member.xpTotal.toLocaleString()}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Selected Member Deep-Dive */}
        {selectedMember && (
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${selectedMember.avatarColor} flex items-center justify-center text-white font-bold text-sm`}>
                  {selectedMember.initials}
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Engineer Deep-Dive</p>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white">{selectedMember.name} · {selectedMember.role}</h3>
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold uppercase tracking-wider ring-1 ${burnoutBadge(selectedMember.burnoutRisk)}`}>
                Workload Risk: {selectedMember.burnoutRisk}
              </span>
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Live Telemetry</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                    <p className="text-zinc-400 text-[10px] uppercase tracking-wider">XP Total</p>
                    <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.xpTotal.toLocaleString()}</p>
                  </div>
                  <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                    <p className="text-zinc-400 text-[10px] uppercase tracking-wider">Day Streak</p>
                    <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.streakDays}d 🔥</p>
                  </div>
                  <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                    <p className="text-zinc-400 text-[10px] uppercase tracking-wider">Completed</p>
                    <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.completedTasks}</p>
                  </div>
                  <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                    <p className="text-zinc-400 text-[10px] uppercase tracking-wider">Open WIP</p>
                    <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.workloadTasks}</p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-2 space-y-4">
                {selectedMember.recentBlocker && (
                  <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 flex items-start gap-3">
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-rose-800 dark:text-rose-300">Active Blocker</p>
                      <p className="text-xs text-rose-700 dark:text-rose-400 mt-0.5">{selectedMember.recentBlocker}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/app/meetings')}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Video className="w-3 h-3" />
                      Resolve
                    </button>
                  </div>
                )}

                <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-500/20">
                  <div className="flex items-center gap-2 mb-3">
                    <Sparkles className="w-4 h-4 text-indigo-500" />
                    <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">Questo Leadership Agent · Live Summary</span>
                  </div>
                  <ul className="space-y-2">
                    {selectedMember.aiFeedback.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-1.5 shrink-0" />
                        <span className="leading-relaxed">{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => navigate('/app/meetings')}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" />
                    Schedule 1-on-1 Meet
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSendPraise(selectedMember.name)}
                    className="px-4 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-amber-400 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-500" />
                    Recognize Contribution
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/leaves')}
                    className="px-4 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-emerald-400 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    Manage Leaves
                  </button>
                  {praiseSent && (
                    <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                      🎉 Recognition logged for {praiseSent}!
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
