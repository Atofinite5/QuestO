import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, CheckCircle2, Eye, GitBranch, Loader2, MessageSquare, Minus,
  RefreshCw, TrendingDown, TrendingUp,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { ApiService } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import type { CompanyPulse, Direction, PulseForecast, PulsePerson } from '../../types/company';

const REFRESH_MS = 5 * 60_000;

const weekLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function ago(iso: string | null): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

const DIRECTION: Record<Direction, { label: string; icon: React.ReactNode; tone: string }> = {
  up: { label: 'Improving', icon: <TrendingUp className="w-3.5 h-3.5" />, tone: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  down: { label: 'Declining', icon: <TrendingDown className="w-3.5 h-3.5" />, tone: 'bg-rose-50 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' },
  steady: { label: 'Steady', icon: <Minus className="w-3.5 h-3.5" />, tone: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  insufficient: { label: 'Collecting data', icon: <Loader2 className="w-3.5 h-3.5" />, tone: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400' },
};

function DirectionBadge({ direction }: { direction: Direction }) {
  const d = DIRECTION[direction];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${d.tone}`}>
      {d.icon}
      {d.label}
    </span>
  );
}

function niceMax(v: number): number {
  if (v <= 5) return 5;
  const mag = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / mag) * mag;
}

/** History (solid) + 4-week forecast (dashed) with its 95% band. One series, so the title names it and no legend is needed. */
function ForecastChart({ f, fixedMax, height = 200 }: { f: PulseForecast; fixedMax?: number; height?: number }) {
  const W = 640;
  const H = height;
  const pad = { l: 34, r: 44, t: 22, b: 26 };
  const slots = f.history.length + f.points.length;
  const values = [...f.history.map((h) => h.value ?? 0), ...f.points.map((p) => p.high)];
  const yMax = fixedMax ?? niceMax(Math.max(1, ...values));
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, slots - 1);
  const y = (v: number) => pad.t + (1 - Math.min(v, yMax) / yMax) * (H - pad.t - pad.b);
  const lastIdx = f.history.length - 1;

  const segments: string[] = [];
  let current = '';
  f.history.forEach((h, i) => {
    if (h.value === null) {
      if (current) segments.push(current);
      current = '';
      return;
    }
    current += `${current ? 'L' : 'M'}${x(i).toFixed(1)},${y(h.value).toFixed(1)}`;
  });
  if (current) segments.push(current);

  const lastActual = [...f.history].reverse().find((h) => h.value !== null);
  const lastActualIdx = lastActual ? f.history.lastIndexOf(lastActual) : -1;
  const fc = f.points.map((p, k) => ({ ...p, i: lastIdx + 1 + k }));
  const dashed = lastActual && fc.length
    ? `M${x(lastActualIdx)},${y(lastActual.value as number)}` + fc.map((p) => `L${x(p.i)},${y(p.value)}`).join('')
    : '';
  const bandPath = lastActual && fc.length
    ? `M${x(lastActualIdx)},${y(lastActual.value as number)}` +
      fc.map((p) => `L${x(p.i)},${y(p.high)}`).join('') +
      [...fc].reverse().map((p) => `L${x(p.i)},${y(p.low)}`).join('') +
      'Z'
    : '';
  const unit = f.unit === 'pts' ? '' : ` ${f.unit}`;
  const lastFc = fc[fc.length - 1];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${f.label}: ${f.explanation}`}>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(yMax * t)} y2={y(yMax * t)} className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth={1} />
          <text x={pad.l - 6} y={y(yMax * t) + 3} textAnchor="end" className="fill-zinc-400 text-[10px] tabular-nums">
            {Math.round(yMax * t)}
          </text>
        </g>
      ))}
      {bandPath && <path d={bandPath} className="fill-indigo-100 dark:fill-indigo-500/15" />}
      {fc.length > 0 && (
        <>
          <line x1={x(lastIdx + 0.5)} x2={x(lastIdx + 0.5)} y1={pad.t} y2={H - pad.b} className="stroke-zinc-300 dark:stroke-zinc-700" strokeDasharray="3 3" />
          <text x={x(lastIdx + 0.5) + 4} y={H - pad.b - 5} className="fill-zinc-400 text-[10px]">Forecast →</text>
        </>
      )}
      {segments.map((d) => (
        <path key={d} d={d} fill="none" className="stroke-indigo-600 dark:stroke-indigo-400" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      ))}
      {dashed && <path d={dashed} fill="none" className="stroke-indigo-400" strokeWidth={2} strokeDasharray="5 4" />}
      {f.history.map((h, i) =>
        h.value === null ? null : (
          <circle key={h.weekStart} cx={x(i)} cy={y(h.value)} r={i === lastActualIdx ? 4 : 2.5} className={i === lastActualIdx ? 'fill-indigo-600 dark:fill-indigo-400 stroke-white dark:stroke-zinc-900' : 'fill-indigo-600 dark:fill-indigo-400'} strokeWidth={2} />
        )
      )}
      {lastActual && (
        <text x={x(lastActualIdx)} y={y(lastActual.value as number) - 9} textAnchor="middle" className="fill-zinc-800 dark:fill-zinc-100 text-[11px] font-semibold tabular-nums">
          {lastActual.value}
        </text>
      )}
      {lastFc && (
        <text x={x(lastFc.i) + 6} y={y(lastFc.value) + 4} className="fill-zinc-600 dark:fill-zinc-300 text-[11px] tabular-nums">
          {lastFc.value}
        </text>
      )}
      {[0, Math.floor(f.history.length / 2), lastIdx].map((i) => (
        <text key={i} x={x(i)} y={H - 8} textAnchor="middle" className="fill-zinc-400 text-[10px]">
          {weekLabel(f.history[i].weekStart)}
        </text>
      ))}
      {lastFc && (
        <text x={x(lastFc.i)} y={H - 8} textAnchor="middle" className="fill-zinc-400 text-[10px]">
          {weekLabel(lastFc.weekStart)}
        </text>
      )}
      {/* Hover targets wider than the marks */}
      {f.history.map((h, i) => (
        <rect key={`hit-${h.weekStart}`} x={x(i) - 16} y={pad.t} width={32} height={H - pad.t - pad.b} fill="transparent">
          <title>{`Week of ${weekLabel(h.weekStart)}: ${h.value === null ? 'no activity' : `${h.value}${unit}`}`}</title>
        </rect>
      ))}
      {fc.map((p) => (
        <rect key={`hit-${p.weekStart}`} x={x(p.i) - 16} y={pad.t} width={32} height={H - pad.t - pad.b} fill="transparent">
          <title>{`Forecast, week of ${weekLabel(p.weekStart)}: ${p.value}${unit} (likely ${p.low}–${p.high})`}</title>
        </rect>
      ))}
    </svg>
  );
}

function ForecastCard({ f, fixedMax, big }: { f: PulseForecast; fixedMax?: number; big?: boolean }) {
  const bt = f.backtest;
  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">{f.label}</h3>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">Last 12 weeks · next 4 weeks forecast</p>
        </div>
        <DirectionBadge direction={f.direction} />
      </div>
      <ForecastChart f={f} fixedMax={fixedMax} height={big ? 220 : 160} />
      <p className="text-[12px] text-zinc-600 dark:text-zinc-300">{f.explanation}</p>
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
        {f.direction === 'insufficient'
          ? 'Accuracy check runs once there are enough weeks.'
          : `Confidence: ${f.confidence}. ${
              bt.weeksTested > 0
                ? `Backtest: re-predicted the last ${bt.weeksTested} week${bt.weeksTested === 1 ? '' : 's'} from earlier data; average miss ±${bt.meanAbsError}${f.unit === 'pts' ? ' pts' : ''}, ${bt.withinBand}% landed inside the shaded range.`
                : 'Backtest needs more history.'
            }`}
      </p>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 px-4 py-3">
      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className="text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white mt-0.5">{value}</div>
      {sub && <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{sub}</div>}
    </div>
  );
}

function compareText(c: { current: number; previous: number }): string {
  if (c.previous === 0) return c.current === 0 ? 'none in either period' : `${c.current} vs 0 the 4 weeks before`;
  const pct = Math.round(((c.current - c.previous) / c.previous) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}% vs previous 4 weeks (${c.previous})`;
}

const TREND: Record<PulsePerson['trend'], { label: string; tone: string; icon: React.ReactNode }> = {
  rising: { label: 'Rising', tone: 'text-emerald-700 dark:text-emerald-300', icon: <TrendingUp className="w-3 h-3" /> },
  steady: { label: 'Steady', tone: 'text-zinc-600 dark:text-zinc-300', icon: <Minus className="w-3 h-3" /> },
  slipping: { label: 'Slipping', tone: 'text-amber-700 dark:text-amber-300', icon: <TrendingDown className="w-3 h-3" /> },
  quiet: { label: 'Quiet 14d+', tone: 'text-zinc-500 dark:text-zinc-400', icon: <Eye className="w-3 h-3" /> },
};

function PersonSpark({ weekly, peak, weeks }: { weekly: number[]; peak: number; weeks: string[] }) {
  return (
    <span className="flex items-end gap-[2px] h-6" aria-hidden="true">
      {weekly.map((v, i) => (
        <span key={weeks[i] || i} title={`Week of ${weekLabel(weeks[i])}: ${v}`} className="flex h-full w-[6px] items-end">
          <span
            className={`block w-full rounded-t-[2px] ${i === weekly.length - 1 ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-zinc-300 dark:bg-zinc-600'}`}
            style={{ height: v > 0 ? `${Math.max(12, (v / peak) * 100)}%` : '2px', opacity: v > 0 ? 1 : 0.5 }}
          />
        </span>
      ))}
    </span>
  );
}

const SIGNAL_TONE = {
  good: { icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />, label: 'Good' },
  watch: { icon: <Eye className="w-4 h-4 text-amber-600" />, label: 'Watch' },
  risk: { icon: <AlertTriangle className="w-4 h-4 text-rose-600" />, label: 'Risk' },
};

export const CompanyPulsePage: React.FC = () => {
  const [pulse, setPulse] = useState<CompanyPulse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deptFilter, setDeptFilter] = useState<string>('All');
  const [scope, setScope] = useState<'workspace' | 'network'>('workspace');
  const { workspace } = useAuth();
  const [connected, setConnected] = useState(0);

  useEffect(() => {
    if (!workspace?.workspaceId) return;
    void ApiService.getWorkspaceConnections(workspace.workspaceId).then((list) => setConnected(list.filter((c) => c.status === 'active').length));
  }, [workspace?.workspaceId]);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await ApiService.getCompanyPulse(scope);
    if (r.pulse) {
      setPulse(r.pulse);
      setError(null);
    } else {
      setError(r.status === 401 ? 'Sign in again to load Company Pulse.' : r.message || 'Could not load Company Pulse.');
    }
    setLoading(false);
  }, [scope]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const people = useMemo(() => {
    const list = (pulse?.people || []).filter((p) => deptFilter === 'All' || p.department === deptFilter);
    const order = { slipping: 0, quiet: 1, rising: 2, steady: 3 } as const;
    return [...list].sort((a, b) => order[a.trend] - order[b.trend] || b.current - a.current);
  }, [pulse, deptFilter]);
  const peak = Math.max(1, ...(pulse?.people || []).flatMap((p) => p.weekly));
  const weekStarts = (pulse?.weeks || []).map((w) => w.start);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Company Pulse"
        subtitle="How the whole company is progressing across every team, and where it is heading. Updates every 5 minutes."
        action={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-[12px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {pulse ? `Updated ${new Date(pulse.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Refresh'}
          </button>
        }
      />

      {connected > 0 && (
        <div className="inline-flex p-1 rounded-full bg-zinc-200/65 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
          {([
            ['workspace', 'My workspace'],
            ['network', `+ Connected workspaces (${connected})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setScope(key)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${
                scope === key ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {error && !pulse && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-500/10 dark:border-rose-500/30 px-4 py-3 text-[13px] text-rose-800 dark:text-rose-200">{error}</div>
      )}
      {!pulse && !error && (
        <div className="flex items-center gap-2 text-[13px] text-zinc-500"><Loader2 className="w-4 h-4 animate-spin" /> Reading quests, standups, GitHub and Slack activity…</div>
      )}

      {pulse && (
        <>
          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 flex flex-col md:flex-row md:items-center gap-4">
            <div className="flex items-baseline gap-2 shrink-0">
              <span className="text-5xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">{pulse.kpis.healthScore ?? '—'}</span>
              <span className="text-sm text-zinc-400">/ 100 health</span>
            </div>
            <div className="space-y-1.5">
              <DirectionBadge direction={pulse.forecasts.health.direction} />
              <p className="text-[13px] text-zinc-700 dark:text-zinc-200">{pulse.summary}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Kpi label="Active this week" value={`${pulse.kpis.activeThisWeek}/${pulse.headcount}`} sub="people with recorded work" />
            <Kpi label="Quests done · 4 wks" value={pulse.kpis.completed4w.current} sub={compareText(pulse.kpis.completed4w)} />
            <Kpi label="On-time delivery" value={pulse.kpis.onTimeRate === null ? '—' : `${pulse.kpis.onTimeRate}%`} sub="dated quests, last 4 weeks" />
            <Kpi label="Open P0 blockers" value={pulse.kpis.openBlockers} sub={`${pulse.kpis.overdue} quests overdue`} />
            <Kpi label="Code · 4 wks" value={pulse.kpis.commits4w.current} sub={`commits · ${pulse.kpis.prsMerged4w.current} PRs merged`} />
            <Kpi label="Standups · 4 wks" value={pulse.kpis.standups4w.current} sub={compareText(pulse.kpis.standups4w)} />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4">
            <ForecastCard f={pulse.forecasts.health} fixedMax={100} big />
            <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
              <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">What is driving it</h3>
              {pulse.signals.length === 0 ? (
                <p className="text-[12px] text-zinc-500">No notable changes yet.</p>
              ) : (
                <ul className="space-y-2.5">
                  {pulse.signals.map((s) => (
                    <li key={s.text} className="flex items-start gap-2 text-[12px] text-zinc-700 dark:text-zinc-200">
                      <span className="mt-0.5 shrink-0" title={SIGNAL_TONE[s.tone].label}>{SIGNAL_TONE[s.tone].icon}</span>
                      <span><span className="sr-only">{SIGNAL_TONE[s.tone].label}: </span>{s.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ForecastCard f={pulse.forecasts.throughput} />
            <ForecastCard f={pulse.forecasts.participation} fixedMax={Math.max(1, pulse.headcount)} />
          </div>

          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">Teams</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[11px] text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
                    <th className="py-2 pr-3 font-medium">Team</th>
                    <th className="py-2 pr-3 font-medium text-right">People</th>
                    <th className="py-2 pr-3 font-medium text-right">Active (14d)</th>
                    <th className="py-2 pr-3 font-medium text-right">Work · last 4 wks</th>
                    <th className="py-2 pr-3 font-medium text-right">vs previous 4 wks</th>
                    <th className="py-2 font-medium text-right">Open blockers</th>
                  </tr>
                </thead>
                <tbody>
                  {pulse.departments.map((d) => (
                    <tr key={d.name} className="border-b border-zinc-100 dark:border-zinc-800/60 last:border-0">
                      <td className="py-2 pr-3 font-medium text-zinc-900 dark:text-zinc-100">{d.name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{d.headcount}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{d.active14}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{d.current}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {d.changePct === null ? (
                          <span className="text-zinc-400">—</span>
                        ) : (
                          <span className={`inline-flex items-center gap-1 ${d.changePct > 0 ? 'text-emerald-700 dark:text-emerald-300' : d.changePct < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-zinc-600'}`}>
                            {d.changePct > 0 ? <TrendingUp className="w-3 h-3" /> : d.changePct < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                            {d.changePct > 0 ? '+' : ''}{d.changePct}%
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums">{d.openBlockers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">People progress</h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Quests completed, standups, commits, PRs, Slack items, meetings and emails per week. Progress tracking, not a ranking.</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {['All', ...pulse.departments.map((d) => d.name)].map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setDeptFilter(name)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${deptFilter === name ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[11px] text-zinc-500 dark:text-zinc-400 border-b border-zinc-200 dark:border-zinc-800">
                    <th className="py-2 pr-3 font-medium">Person</th>
                    <th className="py-2 pr-3 font-medium">Team</th>
                    <th className="py-2 pr-3 font-medium">12 weeks</th>
                    <th className="py-2 pr-3 font-medium text-right">Last 4 wks</th>
                    <th className="py-2 pr-3 font-medium">Trend</th>
                    <th className="py-2 font-medium">Last active</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.email} className="border-b border-zinc-100 dark:border-zinc-800/60 last:border-0">
                      <td className="py-2 pr-3">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{p.name}</div>
                        <div className="text-[11px] text-zinc-500">
                          {p.role}
                          {p.onLeave ? ' · on leave' : ''}
                          {pulse.scope === 'network' && p.workspaceName ? ` · ${p.workspaceName}` : ''}
                        </div>
                      </td>
                      <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300">{p.department}</td>
                      <td className="py-2 pr-3"><PersonSpark weekly={p.weekly} peak={peak} weeks={weekStarts} /></td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {p.current} <span className="text-zinc-400">/ {p.previous} before</span>
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`inline-flex items-center gap-1 ${TREND[p.trend].tone}`}>{TREND[p.trend].icon}{TREND[p.trend].label}</span>
                      </td>
                      <td className="py-2 text-zinc-600 dark:text-zinc-300">{ago(p.lastActiveAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3">
            <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">Data pipelines</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
              <PipeRow icon={<GitBranch className="w-4 h-4" />} name="GitHub" ok={Boolean(pulse.pipelines.github.lastEventAt)} detail={`Last event ${ago(pulse.pipelines.github.lastEventAt)} · ${pulse.pipelines.github.events4w} in 4 wks · ${pulse.pipelines.githubLinkedMembers} people linked`} />
              <PipeRow icon={<MessageSquare className="w-4 h-4" />} name="Slack" ok={Boolean(pulse.pipelines.slack.lastEventAt)} detail={`Last event ${ago(pulse.pipelines.slack.lastEventAt)} · ${pulse.pipelines.slack.events4w} in 4 wks · alerts ${pulse.pipelines.slack.alertsConfigured ? 'on' : 'off'}`} />
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-start gap-1.5"><Activity className="w-3.5 h-3.5 mt-0.5 shrink-0" />{pulse.method}</p>
          </div>
        </>
      )}
    </div>
  );
};

function PipeRow({ icon, name, ok, detail }: { icon: React.ReactNode; name: string; ok: boolean; detail: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 px-3 py-2.5">
      <span className="mt-0.5 text-zinc-500">{icon}</span>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
          {name}
          <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full ${ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'}`}>
            {ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
            {ok ? 'Receiving' : 'No data yet'}
          </span>
        </div>
        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{detail}</div>
      </div>
    </div>
  );
}
