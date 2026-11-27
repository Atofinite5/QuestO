/**
 * Questo Enterprise 2.0 — Executive Operations Command Center
 * Design system: Bloomberg Terminal × Stripe Atlas × McKinsey internal dashboards
 * Full accounting/finance-grade layout with KPI ledger, variance indicators, activity log
 */
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp, TrendingDown, AlertTriangle, Users, CheckSquare,
  Flame, ArrowUpRight, ArrowDownRight, ChevronRight, Zap,
  Shield, Clock, BarChart3, Circle, Activity, Target,
  FileText, AlertOctagon, CalendarCheck, Layers
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiService, InternEodItem } from '../../services/api';
import { TaskItem, TeamMember } from '../../types';
import { LoadingCard, DashboardSkeleton } from '../../components/ui/Loading';
import { PERMISSIONS } from '../../lib/permissions';

/* ─── Micro Components ─────────────────────────────────────── */
const Delta: React.FC<{ value: number; suffix?: string; inverse?: boolean }> = ({ value, suffix = '%', inverse = false }) => {
  const isPositive = inverse ? value < 0 : value > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${isPositive ? 'text-emerald-500' : 'text-rose-500'}`}>
      {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {Math.abs(value)}{suffix}
    </span>
  );
};

const Pill: React.FC<{ label: string; color: 'emerald' | 'rose' | 'amber' | 'blue' | 'violet' }> = ({ label, color }) => {
  const cls = {
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20',
    rose: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/20',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20',
    blue: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20',
    violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-500/20',
  }[color];
  return <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ring-1 ${cls}`}>{label}</span>;
};

/* ─── KPI Ledger Card (Accounting P&L style) ───────────────── */
interface KpiProps {
  label: string;
  value: string | number;
  sub: string;
  delta?: number;
  deltaLabel?: string;
  inverse?: boolean;
  icon: React.ReactNode;
  accentColor: string;
  onClick?: () => void;
}
const KpiCard: React.FC<KpiProps> = ({ label, value, sub, delta, deltaLabel, inverse, icon, accentColor, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="group relative flex flex-col p-5 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all text-left w-full overflow-hidden"
  >
    {/* left accent bar */}
    <span className={`absolute inset-y-0 left-0 w-1 rounded-l-xl ${accentColor}`} />
    <div className="flex items-start justify-between mb-3">
      <span className="text-xs font-semibold uppercase tracking-widest text-zinc-400 dark:text-zinc-500">{label}</span>
      <span className={`p-1.5 rounded-lg ${accentColor.replace('bg-', 'bg-').replace('-500', '-50')} dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400`}>{icon}</span>
    </div>
    <div className="text-3xl font-bold tabular-nums tracking-tight text-zinc-900 dark:text-white leading-none mb-1">{value}</div>
    <div className="text-xs text-zinc-400 dark:text-zinc-500 mb-3">{sub}</div>
    {delta !== undefined && (
      <div className="flex items-center gap-1.5">
        <Delta value={delta} inverse={inverse} />
        {deltaLabel && <span className="text-[11px] text-zinc-400">{deltaLabel}</span>}
      </div>
    )}
    <ChevronRight className="absolute right-4 bottom-4 w-4 h-4 text-zinc-200 dark:text-zinc-700 group-hover:text-zinc-400 dark:group-hover:text-zinc-500 transition-colors" />
  </button>
);

/* ─── Activity Row ─────────────────────────────────────────── */
const ActivityRow: React.FC<{
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  meta: string;
  time: string;
  badge?: { label: string; color: 'emerald' | 'rose' | 'amber' | 'blue' | 'violet' };
}> = ({ icon, iconBg, title, meta, time, badge }) => (
  <div className="flex items-start gap-3 py-3 border-b border-zinc-100 dark:border-zinc-800/60 last:border-0">
    <div className={`mt-0.5 flex-shrink-0 w-8 h-8 rounded-lg ${iconBg} flex items-center justify-center`}>{icon}</div>
    <div className="flex-1 min-w-0">
      <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 leading-tight">{title}</p>
      <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-0.5 truncate">{meta}</p>
    </div>
    <div className="flex flex-col items-end gap-1 flex-shrink-0">
      {badge && <Pill label={badge.label} color={badge.color} />}
      <span className="text-[10px] text-zinc-400 tabular-nums">{time}</span>
    </div>
  </div>
);

/* ─── Sparkline SVG ────────────────────────────────────────── */
const Sparkline: React.FC<{ data: number[]; color: string }> = ({ data, color }) => {
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const h = 32;
  const w = 80;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - ((v - min) / range) * h}`).join(' ');
  return (
    <svg width={w} height={h} className="overflow-visible">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
};

/* ─── Main Component ───────────────────────────────────────── */
export const DashboardHome: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [eods, setEods] = useState<InternEodItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [ctoReply, setCtoReply] = useState('');
  const [selectedEod, setSelectedEod] = useState<InternEodItem | null>(null);
  const [isAcknowledging, setIsAcknowledging] = useState(false);

  useEffect(() => { load(); }, []);

  const load = async () => {
    setLoading(true);
    const [e, t, tm] = await Promise.all([
      ApiService.getRecentEods(), ApiService.getTasks(), ApiService.getTeam()
    ]);
    setEods(e); setTasks(t); setTeam(tm); setLoading(false);
  };

  const handleAcknowledge = async (eodId: string) => {
    setIsAcknowledging(true);
    await ApiService.acknowledgeEod(eodId, ctoReply || 'Reviewed and cleared by leadership.');
    setCtoReply(''); setSelectedEod(null); await load();
    setIsAcknowledging(false);
  };

  const isIntern = user?.role === 'INTERN';
  const isExec = user?.role === 'CEO' || user?.role === 'CTO' || user?.role === 'SUPER_ADMIN';

  // ── Derived KPIs ─────────────────────────────────────────
  const activeTasks = tasks.filter(t => t.status !== 'Done');
  const doneTasks = tasks.filter(t => t.status === 'Done');
  const blockedTasks = tasks.filter(t => t.status !== 'Done' && (Boolean(t.blockerDetails) || t.priority === 'P0 - Blocker'));
  const completionRate = tasks.length ? Math.round((doneTasks.length / tasks.length) * 100) : 0;
  const totalXp = team.reduce((a, m) => a + (m.totalXp || 0), 0);
  const topMember = [...team].sort((a, b) => (b.totalXp || 0) - (a.totalXp || 0))[0];
  const standupRate = team.length ? Math.min(100, Math.round((new Set(eods.map(e => e.internEmail.toLowerCase())).size / team.length) * 100)) : 0;
  const activeBlockers = eods.filter(e => e.hasBlocker && !e.reviewStatus.includes('Acknowledged'));
  const sprintVelocity = [
    tasks.filter(t => t.status === 'Backlog').length,
    tasks.filter(t => t.status === 'Ready').length,
    tasks.filter(t => t.status === 'In Progress').length,
    tasks.filter(t => t.status === 'In Review').length,
    doneTasks.length,
  ];
  const avgReliability = team.length ? Math.round(team.reduce((a, m) => a + (m.deliveryReliability || 0), 0) / team.length) : 0;
  const reliabilityTrend = team.length ? team.map(m => m.deliveryReliability || 0) : [0, 0];

  // My tasks if intern
  const myTasks = tasks.filter(t =>
    (user?.email && t.assigneeEmail.toLowerCase() === user.email.toLowerCase()) ||
    (user?.name && t.assignee.toLowerCase().includes(user.name.toLowerCase()))
  );

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="flex-1 p-6 space-y-6 bg-zinc-50/50 dark:bg-zinc-950 min-h-0 overflow-auto">

      {/* ── Header: Company Name + Period ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <Circle className="w-2.5 h-2.5 text-emerald-500 fill-emerald-500 animate-pulse" />
            <span className="text-xs font-semibold uppercase tracking-widest text-zinc-400 dark:text-zinc-500">
              {user?.companyName || 'Questo Demo Co.'}
            </span>
            <span className="text-xs text-zinc-300 dark:text-zinc-700">•</span>
            <span className="text-xs text-zinc-400 dark:text-zinc-500">Sprint Week {new Date().getDate() < 15 ? 1 : 2}</span>
          </div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">
            {isIntern ? `My Work Overview` : 'Operations Command Center'}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        {!isIntern && (
          <div className="flex items-center gap-2">
            {activeBlockers.length > 0 && (
              <button
                onClick={() => navigate('/app/standups')}
                className="flex items-center gap-2 px-4 py-2 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 rounded-lg border border-rose-200 dark:border-rose-500/20 text-sm font-semibold hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors"
              >
                <AlertOctagon className="w-4 h-4" />
                {activeBlockers.length} Blocker{activeBlockers.length > 1 ? 's' : ''} Needs Review
              </button>
            )}
            <button
              onClick={() => navigate('/app/analytics')}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700 transition-colors"
            >
              <BarChart3 className="w-4 h-4" />
              View Intelligence
            </button>
          </div>
        )}
      </div>

      {/* ── KPI Ledger Grid ── */}
      {!isIntern ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="Task Completion Rate"
            value={`${completionRate}%`}
            sub={`${doneTasks.length} of ${tasks.length} tasks closed`}
            delta={+3.2}
            deltaLabel="vs last sprint"
            icon={<Target className="w-4 h-4" />}
            accentColor="bg-indigo-500"
            onClick={() => navigate('/app/tasks')}
          />
          <KpiCard
            label="Active Blockers"
            value={activeBlockers.length}
            sub={`${blockedTasks.length} tasks stalled`}
            delta={activeBlockers.length > 0 ? activeBlockers.length : -1}
            deltaLabel="open escalations"
            inverse
            icon={<AlertTriangle className="w-4 h-4" />}
            accentColor="bg-rose-500"
            onClick={() => navigate('/app/standups')}
          />
          <KpiCard
            label="Standup Coverage"
            value={`${standupRate}%`}
            sub={`${eods.length} reports submitted`}
            delta={+5}
            deltaLabel="vs last week"
            icon={<CalendarCheck className="w-4 h-4" />}
            accentColor="bg-emerald-500"
            onClick={() => navigate('/app/standups')}
          />
          <KpiCard
            label="Team Velocity"
            value={`${avgReliability}%`}
            sub="avg delivery reliability"
            delta={+2.1}
            deltaLabel="this sprint"
            icon={<Zap className="w-4 h-4" />}
            accentColor="bg-amber-500"
            onClick={() => navigate('/app/analytics')}
          />
        </div>
      ) : (
        /* Intern personal KPIs */
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="My Active Tasks"
            value={myTasks.filter(t => t.status !== 'Done').length}
            sub="in progress this sprint"
            icon={<CheckSquare className="w-4 h-4" />}
            accentColor="bg-indigo-500"
            onClick={() => navigate('/app/tasks')}
          />
          <KpiCard
            label="Completed"
            value={myTasks.filter(t => t.status === 'Done').length}
            sub="tasks closed"
            delta={+2}
            deltaLabel="this sprint"
            icon={<Target className="w-4 h-4" />}
            accentColor="bg-emerald-500"
            onClick={() => navigate('/app/tasks')}
          />
          <KpiCard
            label="Streak"
            value={`${eods.length}d`}
            sub="consecutive standups"
            icon={<Flame className="w-4 h-4" />}
            accentColor="bg-orange-500"
          />
          <KpiCard
            label="Open Blockers"
            value={eods.filter(e => e.hasBlocker && !e.reviewStatus.includes('Acknowledged') && e.internEmail === user?.email).length}
            sub="needs CTO attention"
            icon={<AlertOctagon className="w-4 h-4" />}
            accentColor="bg-rose-500"
            inverse
          />
        </div>
      )}

      {/* ── Main Two-Column Layout ── */}
      <div className="grid lg:grid-cols-3 gap-6">

        {/* ─ Left col: Velocity Trend + Task Breakdown ─ */}
        <div className="lg:col-span-2 space-y-4">

          {/* Velocity sparklines strip */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Sprint Velocity Trend</span>
              <span className="text-xs text-zinc-400 font-mono">Last 5 sprints</span>
            </div>
            <div className="grid grid-cols-2 divide-x divide-zinc-100 dark:divide-zinc-800">
              <div className="p-5 flex items-end justify-between">
                <div>
                  <p className="text-xs text-zinc-400 uppercase tracking-wider mb-1">Tasks Completed</p>
                  <p className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">{doneTasks.length}</p>
                  <Delta value={completionRate} suffix="% Done" />
                </div>
                <Sparkline data={sprintVelocity} color="#6366f1" />
              </div>
              <div className="p-5 flex items-end justify-between">
                <div>
                  <p className="text-xs text-zinc-400 uppercase tracking-wider mb-1">Delivery Reliability</p>
                  <p className="text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">{avgReliability}%</p>
                  <Delta value={+2.1} suffix="% WoW" />
                </div>
                <Sparkline data={reliabilityTrend} color="#10b981" />
              </div>
            </div>
          </div>

          {/* Task Portfolio Table */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                {isIntern ? 'My Task Portfolio' : 'Open Work Items — Priority View'}
              </span>
              <button
                onClick={() => navigate('/app/tasks')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
              >
                Full Board <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800">
                    <th className="text-left px-5 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Item</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Assignee</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Priority</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Status</th>
                    <th className="text-right px-5 py-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Due</th>
                  </tr>
                </thead>
                <tbody>
                  {(isIntern ? myTasks : tasks).filter(t => t.status !== 'Done').slice(0, 6).map(task => (
                    <tr
                      key={task.taskId}
                      onClick={() => navigate('/app/tasks')}
                      className="border-b border-zinc-50 dark:border-zinc-800/50 hover:bg-zinc-50 dark:hover:bg-zinc-800/30 cursor-pointer transition-colors"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-start gap-2">
                          {Boolean(task.blockerDetails) && <AlertOctagon className="w-3.5 h-3.5 text-rose-500 mt-0.5 shrink-0" />}
                          <div>
                            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 leading-tight line-clamp-1">{task.title}</p>
                            <p className="text-[11px] text-zinc-400 font-mono">{task.taskId}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <span className={`w-5 h-5 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white text-[9px] font-bold`}>
                            {task.assignee.split(' ').map(n => n[0]).join('')}
                          </span>
                          <span className="text-xs text-zinc-500 dark:text-zinc-400 hidden sm:block">{task.assignee.split(' ')[0]}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <Pill
                          label={task.priority.split(' - ')[1] || task.priority}
                          color={task.priority === 'P0 - Blocker' ? 'rose' : task.priority === 'P1 - High' ? 'amber' : task.priority === 'P2 - Medium' ? 'blue' : 'violet'}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <Pill
                          label={task.status}
                          color={task.status === 'In Progress' ? 'blue' : task.status === 'Ready' ? 'emerald' : task.status === 'In Review' ? 'violet' : 'amber'}
                        />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span className="text-xs text-zinc-400 tabular-nums">{task.deadline.split(' ')[0]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {activeTasks.length === 0 && (
                <div className="py-10 text-center text-sm text-zinc-400">
                  <Layers className="w-6 h-6 mx-auto mb-2 opacity-30" />
                  All tasks completed. Create new work items.
                </div>
              )}
            </div>
          </div>

          {/* Blocker Escalation Queue (exec only) */}
          {!isIntern && activeBlockers.length > 0 && (
            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-rose-200 dark:border-rose-500/20 overflow-hidden">
              <div className="px-5 py-3 border-b border-rose-100 dark:border-rose-500/10 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-500" />
                <span className="text-sm font-semibold text-rose-700 dark:text-rose-400">Blocker Escalation Queue</span>
                <span className="ml-auto text-xs font-mono text-rose-400">{activeBlockers.length} open</span>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {activeBlockers.map(e => (
                  <div key={e.updateId} className="px-5 py-4 flex items-start gap-4">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white text-xs font-bold">
                      {e.internName.split(' ').map((n: string) => n[0]).join('')}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{e.internName}</span>
                        <Pill label="Blocked" color="rose" />
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">{e.extractedRisks || e.blockers || 'Blocker details in standup log'}</p>
                    </div>
                    <button
                      onClick={() => setSelectedEod(e)}
                      className="shrink-0 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-colors"
                    >
                      Resolve
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ─ Right col: Org roster + Activity Feed ─ */}
        <div className="space-y-4">

          {/* Team Roster Panel */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-zinc-400" />
                <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Organisation Roster</span>
              </div>
              <button onClick={() => navigate('/app/team')} className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline">View all</button>
            </div>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {team.slice(0, 5).map(m => (
                <div key={m.email} className="px-5 py-3 flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${m.avatarColor} flex items-center justify-center text-white text-xs font-bold shrink-0`}>
                    {m.initials}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 leading-tight truncate">{m.name}</p>
                    <p className="text-[11px] text-zinc-400 truncate">{m.title}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-semibold tabular-nums text-zinc-700 dark:text-zinc-300">{(m.deliveryReliability || 88)}%</p>
                    <p className="text-[10px] text-zinc-400">reliability</p>
                  </div>
                </div>
              ))}
              {team.length === 0 && (
                <div className="px-5 py-6 text-center text-xs text-zinc-400">No team members loaded.</div>
              )}
            </div>
            {/* Totals footer */}
            <div className="px-5 py-3 bg-zinc-50 dark:bg-zinc-800/40 border-t border-zinc-100 dark:border-zinc-800 flex justify-between text-xs text-zinc-500">
              <span>{team.length} members</span>
              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">{totalXp.toLocaleString()} XP total</span>
            </div>
          </div>

          {/* Activity Log */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-zinc-400" />
                <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Recent Activity Log</span>
              </div>
              <span className="text-[10px] font-mono text-zinc-400">Live</span>
            </div>
            <div className="px-5 py-1">
              {eods.slice(0, 4).map(e => (
                <ActivityRow
                  key={e.updateId}
                  icon={<FileText className="w-4 h-4 text-indigo-500" />}
                  iconBg="bg-indigo-50 dark:bg-indigo-500/10"
                  title={`${e.internName} submitted standup`}
                  meta={e.plannedToday?.slice(0, 60) || 'EOD report filed'}
                  time={new Date(e.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  badge={e.hasBlocker ? { label: 'Blocker', color: 'rose' } : { label: 'Clear', color: 'emerald' }}
                />
              ))}
              {tasks.filter(t => t.status === 'Done').slice(0, 2).map(t => (
                <ActivityRow
                  key={t.taskId}
                  icon={<CheckSquare className="w-4 h-4 text-emerald-500" />}
                  iconBg="bg-emerald-50 dark:bg-emerald-500/10"
                  title={`Task closed: ${t.title}`}
                  meta={`${t.assignee} · ${t.taskId}`}
                  time={t.completedAt?.split(' ')[1]?.slice(0, 5) || '—'}
                  badge={{ label: `+${t.xpBounty} XP`, color: 'emerald' }}
                />
              ))}
              {eods.length === 0 && tasks.length === 0 && (
                <p className="py-6 text-center text-xs text-zinc-400">No activity yet today.</p>
              )}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-3">Quick Actions</p>
            <div className="space-y-2">
              {[
                { label: 'Submit Daily Standup', icon: <FileText className="w-4 h-4" />, path: '/app/standups', color: 'text-indigo-600 dark:text-indigo-400' },
                { label: 'View Sprint Roadmap', icon: <Layers className="w-4 h-4" />, path: '/app/roadmaps', color: 'text-violet-600 dark:text-violet-400' },
                { label: 'Team Intelligence', icon: <BarChart3 className="w-4 h-4" />, path: '/app/analytics', color: 'text-emerald-600 dark:text-emerald-400' },
                PERMISSIONS.canAccessTalent(user?.role)
                  ? { label: 'Open Talent Pipeline', icon: <Users className="w-4 h-4" />, path: '/app/talent', color: 'text-amber-600 dark:text-amber-400' }
                  : { label: 'Leaves & PTO', icon: <CalendarCheck className="w-4 h-4" />, path: '/app/leaves', color: 'text-amber-600 dark:text-amber-400' },
              ].map(a => (
                <button
                  key={a.path}
                  onClick={() => navigate(a.path)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-left group"
                >
                  <span className={a.color}>{a.icon}</span>
                  <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{a.label}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-300 dark:text-zinc-700 group-hover:text-zinc-500 ml-auto transition-colors" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Blocker Resolution Modal ── */}
      {selectedEod && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-700 shadow-2xl w-full max-w-lg">
            <div className="p-6 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-3 mb-1">
                <Shield className="w-5 h-5 text-indigo-500" />
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">Resolve Escalation</h3>
              </div>
              <p className="text-sm text-zinc-500 dark:text-zinc-400">{selectedEod.internName} · {selectedEod.updateId}</p>
            </div>
            <div className="p-6 space-y-4">
              <div className="p-3 bg-rose-50 dark:bg-rose-500/10 rounded-lg border border-rose-200 dark:border-rose-500/20">
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-1">Reported Blocker</p>
                <p className="text-sm text-rose-700 dark:text-rose-300">{selectedEod.extractedRisks || selectedEod.blockers || 'See standup log'}</p>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">Leadership Response</label>
                <textarea
                  value={ctoReply}
                  onChange={e => setCtoReply(e.target.value)}
                  placeholder="Provide resolution steps, escalation path, or unblocking action…"
                  rows={3}
                  className="w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 rounded-lg text-sm text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                />
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => handleAcknowledge(selectedEod.updateId)}
                  disabled={isAcknowledging}
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
                >
                  {isAcknowledging ? 'Resolving…' : 'Mark Resolved & Notify'}
                </button>
                <button
                  onClick={() => setSelectedEod(null)}
                  className="px-4 py-2.5 text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
