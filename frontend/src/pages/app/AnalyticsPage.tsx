import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3, TrendingUp, TrendingDown, AlertTriangle, ShieldCheck,
  Sparkles, Flame, Users, CheckCircle2, RefreshCw, Calendar,
  Video, Award, Activity, Filter, Zap, Download, ChevronDown
} from 'lucide-react';

interface VelocityDataPoint {
  day: string;
  date: string;
  completed: number;
  blocked: number;
  xp: number;
  sentiment: number;
}

interface MemberDeepDive {
  id: string;
  name: string;
  email: string;
  role: string;
  level: string;
  levelNum: number;
  avatarColor: string;
  initials: string;
  xpTotal: number;
  streakDays: number;
  reliabilityScore: number;
  standupConsistency: number;
  architectureScore: number;
  blockerResolutionTime: string;
  burnoutRisk: 'Low' | 'Medium' | 'High';
  burnoutReason?: string;
  workloadTasks: number;
  completedTasks: number;
  aiFeedback: string[];
  recentBlocker?: string;
}

const TIMEFRAME_DATA: Record<string, VelocityDataPoint[]> = {
  '14d': [
    { day: 'Mon', date: 'Sep 08', completed: 3, blocked: 0, xp: 120, sentiment: 8.8 },
    { day: 'Tue', date: 'Sep 09', completed: 5, blocked: 1, xp: 190, sentiment: 8.5 },
    { day: 'Wed', date: 'Sep 10', completed: 4, blocked: 0, xp: 150, sentiment: 9.0 },
    { day: 'Thu', date: 'Sep 11', completed: 7, blocked: 1, xp: 260, sentiment: 8.2 },
    { day: 'Fri', date: 'Sep 12', completed: 6, blocked: 0, xp: 210, sentiment: 9.2 },
    { day: 'Sat', date: 'Sep 13', completed: 2, blocked: 0, xp: 60, sentiment: 8.0 },
    { day: 'Sun', date: 'Sep 14', completed: 1, blocked: 0, xp: 30, sentiment: 8.0 },
    { day: 'Mon', date: 'Sep 15', completed: 6, blocked: 0, xp: 240, sentiment: 8.9 },
    { day: 'Tue', date: 'Sep 16', completed: 8, blocked: 1, xp: 320, sentiment: 8.4 },
    { day: 'Wed', date: 'Sep 17', completed: 4, blocked: 2, xp: 160, sentiment: 6.8 },
    { day: 'Thu', date: 'Sep 18', completed: 9, blocked: 0, xp: 380, sentiment: 9.1 },
    { day: 'Fri', date: 'Sep 19', completed: 8, blocked: 0, xp: 340, sentiment: 9.4 },
    { day: 'Sat', date: 'Sep 20', completed: 3, blocked: 0, xp: 90, sentiment: 8.5 },
    { day: 'Sun', date: 'Sep 21', completed: 2, blocked: 0, xp: 60, sentiment: 8.2 },
  ],
  '7d': [
    { day: 'Mon', date: 'Sep 15', completed: 6, blocked: 0, xp: 240, sentiment: 8.9 },
    { day: 'Tue', date: 'Sep 16', completed: 8, blocked: 1, xp: 320, sentiment: 8.4 },
    { day: 'Wed', date: 'Sep 17', completed: 4, blocked: 2, xp: 160, sentiment: 6.8 },
    { day: 'Thu', date: 'Sep 18', completed: 9, blocked: 0, xp: 380, sentiment: 9.1 },
    { day: 'Fri', date: 'Sep 19', completed: 8, blocked: 0, xp: 340, sentiment: 9.4 },
    { day: 'Sat', date: 'Sep 20', completed: 3, blocked: 0, xp: 90, sentiment: 8.5 },
    { day: 'Sun', date: 'Sep 21', completed: 2, blocked: 0, xp: 60, sentiment: 8.2 },
  ],
  '30d': [
    { day: 'W1', date: 'Week 1', completed: 26, blocked: 3, xp: 980, sentiment: 8.6 },
    { day: 'W2', date: 'Week 2', completed: 32, blocked: 2, xp: 1240, sentiment: 8.8 },
    { day: 'W3', date: 'Week 3', completed: 29, blocked: 4, xp: 1120, sentiment: 7.9 },
    { day: 'W4', date: 'Week 4', completed: 38, blocked: 1, xp: 1490, sentiment: 9.2 },
  ],
};

const MEMBERS_DATA: MemberDeepDive[] = [
  {
    id: 'rohan',
    name: 'Rohan Sharma',
    email: 'rohan.intern@company.com',
    role: 'AI Systems Engineering Intern',
    level: 'Level 4 — Senior Apprentice',
    levelNum: 4,
    avatarColor: 'from-blue-500 to-indigo-600',
    initials: 'RS',
    xpTotal: 1420,
    streakDays: 14,
    reliabilityScore: 86,
    standupConsistency: 93,
    architectureScore: 88,
    blockerResolutionTime: '< 4.1 hrs',
    burnoutRisk: 'Medium',
    burnoutReason: 'External API gateway quota limit stall; active high-priority blocker waiting on infrastructure team.',
    workloadTasks: 5,
    completedTasks: 12,
    recentBlocker: 'External quota limit on API gateway — dependency awaiting CTO grant.',
    aiFeedback: [
      'Velocity on API integration milestones is above average with strong conceptual fundamentals in vector search.',
      'Proactive blocker escalation is good — dependency on external API gateway quota requires immediate CTO unblocking.',
      'Recommendation: Author mock fallback harnesses to unblock benchmarks independently while quota is being approved.',
    ],
  },
  {
    id: 'ananya',
    name: 'Ananya Verma',
    email: 'ananya.dev@company.com',
    role: 'Full-Stack Software Engineer',
    level: 'Level 6 — Mid Engineer',
    levelNum: 6,
    avatarColor: 'from-purple-500 to-pink-600',
    initials: 'AV',
    xpTotal: 2890,
    streakDays: 21,
    reliabilityScore: 97,
    standupConsistency: 100,
    architectureScore: 94,
    blockerResolutionTime: '< 1.8 hrs',
    burnoutRisk: 'Low',
    workloadTasks: 8,
    completedTasks: 23,
    aiFeedback: [
      'Delivery consistency is best-in-team — 97% reliability with zero missed standup days in 21-day streak.',
      'Architecture decisions on the auth flow refactor show senior-level design thinking for a mid-level tenure.',
      'Recommendation: Assign as tech lead anchor for the Q4 payments integration milestone to accelerate ramp-up of junior members.',
    ],
  },
  {
    id: 'devansh',
    name: 'Devansh Kulkarni',
    email: 'devansh.eng@company.com',
    role: 'Backend Infrastructure Engineer',
    level: 'Level 5 — Mid Apprentice',
    levelNum: 5,
    avatarColor: 'from-emerald-500 to-teal-600',
    initials: 'DK',
    xpTotal: 1870,
    streakDays: 9,
    reliabilityScore: 79,
    standupConsistency: 86,
    architectureScore: 91,
    blockerResolutionTime: '< 6.3 hrs',
    burnoutRisk: 'Low',
    workloadTasks: 6,
    completedTasks: 17,
    aiFeedback: [
      'Infrastructure work on the Supabase row-level security layer is well-scoped and ahead of sprint target.',
      'Standup adherence dipped slightly in Week 3 — correlates with the deployment pipeline outage window.',
      'Recommendation: Pair with Ananya on the payments refactor for cross-domain knowledge transfer.',
    ],
  },
  {
    id: 'priya',
    name: 'Priya Patel',
    email: 'priya.design@company.com',
    role: 'Product Design & Frontend',
    level: 'Level 3 — Junior Designer',
    levelNum: 3,
    avatarColor: 'from-amber-500 to-orange-600',
    initials: 'PP',
    xpTotal: 980,
    streakDays: 6,
    reliabilityScore: 72,
    standupConsistency: 78,
    architectureScore: 68,
    blockerResolutionTime: '< 9.0 hrs',
    burnoutRisk: 'High',
    burnoutReason: 'High-volume UI revision cycles on marketing pages; 3 consecutive sprint overflows; zero buffer in current WIP queue.',
    workloadTasks: 10,
    completedTasks: 7,
    aiFeedback: [
      'WIP queue overflow is the primary risk signal — 10 open tasks against a team average of 6 for this seniority band.',
      'Sprint overflow for 3 consecutive weeks indicates scope estimation gap, not execution failure.',
      'Recommendation: Immediate backlog grooming session with PM to defer non-critical UI revisions to Q4 backlog.',
    ],
  },
];

const burnoutBadge = (risk: 'Low' | 'Medium' | 'High') => {
  if (risk === 'High') return 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 ring-rose-200 dark:ring-rose-500/30';
  if (risk === 'Medium') return 'bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 ring-amber-200 dark:ring-amber-500/30';
  return 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-emerald-200 dark:ring-emerald-500/30';
};

export const AnalyticsPage: React.FC = () => {
  const navigate = useNavigate();
  const [timeframe, setTimeframe] = useState<'7d' | '14d' | '30d'>('14d');
  const [selectedMember, setSelectedMember] = useState<MemberDeepDive>(MEMBERS_DATA[0]);
  const [praiseSent, setPraiseSent] = useState<string | null>(null);
  const [exported, setExported] = useState(false);

  const data = TIMEFRAME_DATA[timeframe];
  const maxCompleted = Math.max(...data.map(d => d.completed));
  const totalCompleted = data.reduce((s, d) => s + d.completed, 0);
  const totalBlocked = data.reduce((s, d) => s + d.blocked, 0);
  const avgSentiment = (data.reduce((s, d) => s + d.sentiment, 0) / data.length).toFixed(1);
  const totalXp = data.reduce((s, d) => s + d.xp, 0);
  const standupRate = Math.round((MEMBERS_DATA.filter(m => m.standupConsistency >= 80).length / MEMBERS_DATA.length) * 100);
  const avgReliability = Math.round(MEMBERS_DATA.reduce((s, m) => s + m.reliabilityScore, 0) / MEMBERS_DATA.length);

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
    const header = ['Member', 'Role', 'Level', 'Total XP', 'Streak Days', 'Reliability %', 'Standup Consistency %', 'Burnout Risk'].map(sanitize).join(',');
    const rows = MEMBERS_DATA.map(m =>
      [m.name, m.role, m.level, m.xpTotal, m.streakDays, m.reliabilityScore, m.standupConsistency, m.burnoutRisk]
        .map(sanitize)
        .join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `questo-analytics-${timeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExported(true);
    setTimeout(() => setExported(false), 2500);
  };

  return (
    <div className="min-h-screen bg-zinc-50/50 dark:bg-zinc-950">
      {/* Page Header */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
              Performance Intelligence › Analytics
            </p>
            <h1 className="text-lg font-bold text-zinc-950 dark:text-white mt-0.5">
              Team Velocity & Delivery Intelligence
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {/* Timeframe selector */}
            <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 rounded-lg p-0.5 gap-0.5">
              {(['7d', '14d', '30d'] as const).map(tf => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    timeframe === tf
                      ? 'bg-white dark:bg-zinc-700 text-zinc-950 dark:text-white shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                  }`}
                >
                  {tf}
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
              onClick={() => window.location.reload()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recompute
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6 space-y-6">

        {/* KPI Metric Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            {
              label: 'Team Velocity Index',
              value: totalCompleted,
              unit: 'tasks',
              delta: '+14%',
              up: true,
              icon: <Zap className="w-4 h-4 text-indigo-500" />,
              accent: 'bg-indigo-500',
            },
            {
              label: 'Avg Delivery Reliability',
              value: `${avgReliability}%`,
              unit: '',
              delta: '+3pp',
              up: true,
              icon: <ShieldCheck className="w-4 h-4 text-emerald-500" />,
              accent: 'bg-emerald-500',
            },
            {
              label: 'Active Blockers',
              value: totalBlocked,
              unit: 'incidents',
              delta: '-2 vs prior',
              up: false,
              icon: <AlertTriangle className="w-4 h-4 text-rose-500" />,
              accent: 'bg-rose-500',
              invertDelta: true,
            },
            {
              label: 'Standup Adherence Rate',
              value: `${standupRate}%`,
              unit: '',
              delta: 'Stable',
              up: true,
              icon: <Activity className="w-4 h-4 text-amber-500" />,
              accent: 'bg-amber-500',
            },
          ].map((kpi) => (
            <div key={kpi.label} className="relative bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 overflow-hidden">
              <span className={`absolute inset-y-0 left-0 w-1 rounded-l-xl ${kpi.accent}`} />
              <div className="pl-2">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">{kpi.label}</p>
                  {kpi.icon}
                </div>
                <p className="text-3xl font-bold tabular-nums tracking-tight text-zinc-950 dark:text-white">
                  {kpi.value}
                  {kpi.unit && <span className="text-sm font-medium text-zinc-400 ml-1">{kpi.unit}</span>}
                </p>
                <div className="mt-1 flex items-center gap-1">
                  {(kpi.invertDelta ? !kpi.up : kpi.up) ? (
                    <TrendingUp className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <TrendingDown className="w-3 h-3 text-rose-500" />
                  )}
                  <span className={`text-xs font-semibold ${(kpi.invertDelta ? !kpi.up : kpi.up) ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {kpi.delta}
                  </span>
                  <span className="text-xs text-zinc-400">vs prior period</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Chart + Sentiment Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

          {/* Velocity Bar Chart */}
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Delivery Throughput</p>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white mt-0.5">Completed vs Blocked · {timeframe}</h3>
              </div>
              <div className="flex items-center gap-3 text-xs text-zinc-500">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-indigo-500 inline-block" />Completed</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-rose-400 inline-block" />Blocked</span>
              </div>
            </div>
            {/* SVG Bar Chart */}
            <div className="relative">
              <svg width="100%" viewBox={`0 0 ${data.length * 48} 120`} preserveAspectRatio="none" className="overflow-visible">
                {data.map((d, i) => {
                  const barH = maxCompleted > 0 ? (d.completed / maxCompleted) * 90 : 0;
                  const blockH = maxCompleted > 0 ? (d.blocked / maxCompleted) * 90 : 0;
                  const x = i * 48;
                  return (
                    <g key={i}>
                      {/* Completed bar */}
                      <rect
                        x={x + 4}
                        y={100 - barH}
                        width={18}
                        height={barH}
                        rx={3}
                        className="fill-indigo-500"
                        opacity={0.9}
                      />
                      {/* Blocked bar */}
                      <rect
                        x={x + 26}
                        y={100 - blockH}
                        width={18}
                        height={blockH}
                        rx={3}
                        className="fill-rose-400"
                        opacity={0.85}
                      />
                      {/* Day label */}
                      <text
                        x={x + 24}
                        y={115}
                        textAnchor="middle"
                        className="fill-zinc-400 dark:fill-zinc-500"
                        style={{ fontSize: 9, fontFamily: 'inherit' }}
                      >
                        {d.day}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Sentiment & XP Summary */}
          <div className="flex flex-col gap-4">
            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 flex-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-3">Sentiment Pulse</p>
              <div className="flex items-end gap-2">
                <span className="text-4xl font-bold tabular-nums text-zinc-950 dark:text-white">{avgSentiment}</span>
                <span className="text-sm text-zinc-400 mb-1">/ 10</span>
              </div>
              <div className="mt-3 h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-400 to-indigo-500 rounded-full"
                  style={{ width: `${(parseFloat(avgSentiment) / 10) * 100}%` }}
                />
              </div>
              <p className="text-xs text-zinc-500 mt-2">Avg daily morale score from standup sentiment analysis</p>
            </div>
            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 flex-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-3">XP Generated</p>
              <div className="flex items-end gap-2">
                <span className="text-4xl font-bold tabular-nums text-zinc-950 dark:text-white">{totalXp.toLocaleString()}</span>
                <span className="text-sm text-zinc-400 mb-1">pts</span>
              </div>
              <div className="flex items-center gap-1 mt-2">
                <Flame className="w-3.5 h-3.5 text-amber-500" />
                <span className="text-xs text-zinc-500">Across all engineers this period</span>
              </div>
            </div>
          </div>
        </div>

        {/* Member Performance Intelligence Table */}
        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Engineer Performance</p>
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white mt-0.5">Individual Delivery Intelligence</h3>
            </div>
            <span className="text-xs text-zinc-400 font-medium">Click row to drill down</span>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40">
                  <th className="text-left px-5 py-3 font-semibold uppercase tracking-wider text-zinc-400 w-48">Engineer</th>
                  <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Reliability</th>
                  <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Standup %</th>
                  <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Arch Score</th>
                  <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Blocker TTR</th>
                  <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">Burnout Risk</th>
                  <th className="text-left px-4 py-3 font-semibold uppercase tracking-wider text-zinc-400">XP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {MEMBERS_DATA.map((member) => (
                  <tr
                    key={member.id}
                    onClick={() => setSelectedMember(member)}
                    className={`cursor-pointer transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/50 ${
                      selectedMember.id === member.id ? 'bg-indigo-50/50 dark:bg-indigo-500/5' : ''
                    } ${member.burnoutRisk === 'High' ? 'border-l-2 border-l-rose-400' : ''}`}
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-7 h-7 rounded-full bg-gradient-to-br ${member.avatarColor} flex items-center justify-center text-white font-bold text-[10px] shrink-0`}>
                          {member.initials}
                        </div>
                        <div>
                          <p className="font-semibold text-zinc-900 dark:text-white">{member.name}</p>
                          <p className="text-zinc-400 text-[10px]">{member.role.split(' ').slice(0, 3).join(' ')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${member.reliabilityScore >= 90 ? 'bg-emerald-500' : member.reliabilityScore >= 75 ? 'bg-amber-500' : 'bg-rose-500'}`}
                            style={{ width: `${member.reliabilityScore}%` }}
                          />
                        </div>
                        <span className="font-mono text-zinc-700 dark:text-zinc-300">{member.reliabilityScore}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${member.standupConsistency >= 90 ? 'bg-emerald-500' : member.standupConsistency >= 75 ? 'bg-amber-500' : 'bg-rose-500'}`}
                            style={{ width: `${member.standupConsistency}%` }}
                          />
                        </div>
                        <span className="font-mono text-zinc-700 dark:text-zinc-300">{member.standupConsistency}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-700 dark:text-zinc-300">{member.architectureScore}/100</td>
                    <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400 font-mono">{member.blockerResolutionTime}</td>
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
        </div>

        {/* Selected Member Deep-Dive */}
        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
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
              Burnout Risk: {selectedMember.burnoutRisk}
            </span>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Score ledger */}
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">Performance Ledger</p>
              {[
                { label: 'Delivery Reliability', value: selectedMember.reliabilityScore, unit: '%' },
                { label: 'Standup Consistency', value: selectedMember.standupConsistency, unit: '%' },
                { label: 'Architecture Score', value: selectedMember.architectureScore, unit: '/100' },
              ].map(metric => (
                <div key={metric.label}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-zinc-500">{metric.label}</span>
                    <span className="text-xs font-mono font-bold text-zinc-900 dark:text-white">{metric.value}{metric.unit}</span>
                  </div>
                  <div className="h-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        metric.value >= 90 ? 'bg-emerald-500' : metric.value >= 75 ? 'bg-amber-500' : 'bg-rose-500'
                      }`}
                      style={{ width: `${metric.value}%` }}
                    />
                  </div>
                </div>
              ))}
              <div className="pt-2 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                  <p className="text-zinc-400 text-[10px] uppercase tracking-wider">XP Total</p>
                  <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.xpTotal.toLocaleString()}</p>
                </div>
                <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                  <p className="text-zinc-400 text-[10px] uppercase tracking-wider">Day Streak</p>
                  <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.streakDays}d 🔥</p>
                </div>
                <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                  <p className="text-zinc-400 text-[10px] uppercase tracking-wider">Tasks Done</p>
                  <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.completedTasks}</p>
                </div>
                <div className="bg-zinc-50 dark:bg-zinc-800/50 rounded-lg p-2.5">
                  <p className="text-zinc-400 text-[10px] uppercase tracking-wider">Blocker TTR</p>
                  <p className="font-mono font-bold text-zinc-900 dark:text-white mt-0.5">{selectedMember.blockerResolutionTime}</p>
                </div>
              </div>
            </div>

            {/* AI Coaching Card */}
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
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 flex items-center gap-1 transition-colors"
                  >
                    <Video className="w-3 h-3" />
                    Resolve
                  </button>
                </div>
              )}

              <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-500/20">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-500" />
                    <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">Questo Leadership Agent · Performance Intelligence</span>
                  </div>
                  <span className="text-[10px] font-mono text-indigo-500 dark:text-indigo-400">Synthesized Daily</span>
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
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Video className="w-3.5 h-3.5" />
                  Schedule 1-on-1 Meet
                </button>
                <button
                  type="button"
                  onClick={() => handleSendPraise(selectedMember.name)}
                  className="px-4 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-amber-400 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Award className="w-3.5 h-3.5 text-amber-500" />
                  Award +50 Bonus XP
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/app/leaves')}
                  className="px-4 py-2 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-emerald-400 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  Freeze Streak
                </button>
                {praiseSent && (
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 animate-pulse">
                    🎉 +50 XP awarded to {praiseSent}!
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
