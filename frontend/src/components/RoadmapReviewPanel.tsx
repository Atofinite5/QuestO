/**
 * Weekly review of one tracked roadmap: real progress against the plan, where each milestone is projected to land,
 * and the slip / cut proposals waiting for a decision.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, Check, ChevronDown, ChevronUp, RefreshCw, Scissors, Settings2, Undo2 } from 'lucide-react';
import { ApiService, RoadmapDetailView, RoadmapMilestoneHealth, RoadmapProposalView, RoadmapReviewConfigView } from '../services/api';
import { QuestoLoader } from './ui/Loading';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const fmt = (iso: string | null | undefined) => {
  if (!iso) return 'no date';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};

const STATUS: Record<RoadmapMilestoneHealth['status'], { label: string; tone: string; bar: string }> = {
  done: { label: 'Done', tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', bar: 'bg-emerald-500' },
  on_track: { label: 'On track', tone: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300', bar: 'bg-sky-500' },
  at_risk: { label: 'At risk', tone: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', bar: 'bg-amber-500' },
  behind: { label: 'Behind', tone: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300', bar: 'bg-rose-500' },
};

const inputCls =
  'px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 dark:focus:ring-white/10';

interface Props {
  roadmapId: string;
  /** Whether the viewer may review, accept and undo (create_roadmaps). */
  canManage: boolean;
  /** Whether the viewer may change the weekly schedule. */
  canSchedule: boolean;
  /** Called after a decision so the page can refresh its list. */
  onChanged?: () => void;
}

export const RoadmapReviewPanel: React.FC<Props> = ({ roadmapId, canManage, canSchedule, onChanged }) => {
  const [detail, setDetail] = useState<RoadmapDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [config, setConfig] = useState<RoadmapReviewConfigView | null>(null);
  const [showSchedule, setShowSchedule] = useState(false);

  const load = useCallback(async () => {
    const res = await ApiService.getRoadmapDetail(roadmapId);
    if (!res.ok || !res.data) {
      setError(res.message || 'Could not load the roadmap review.');
      return;
    }
    setError(null);
    setDetail(res.data);
  }, [roadmapId]);

  useEffect(() => {
    setDetail(null);
    setNotice(null);
    void load();
    void ApiService.getRoadmapReviewConfig().then((r) => r.ok && r.data && setConfig(r.data.config));
  }, [load]);

  const reviewNow = async () => {
    setBusy('review');
    setNotice(null);
    const res = await ApiService.runRoadmapReview(roadmapId);
    setBusy(null);
    if (!res.ok || !res.data) return setNotice({ tone: 'error', text: res.message || 'The review failed.' });
    setDetail(res.data);
    setNotice({ tone: 'ok', text: res.data.review.proposals.length ? 'Review done. There are proposals below.' : 'Review done. Nothing needs to change.' });
    onChanged?.();
  };

  const decide = async (p: RoadmapProposalView, action: 'accept' | 'reject' | 'undo') => {
    setBusy(`${action}:${p.id}`);
    setNotice(null);
    const res = await ApiService.decideRoadmapProposal(roadmapId, p.id, action);
    setBusy(null);
    if (!res.ok || !res.data) {
      setNotice({ tone: 'error', text: res.message || 'That did not work.' });
      return void load();
    }
    setDetail(res.data);
    const done = res.data.latestReview?.proposals.find((x) => x.id === p.id);
    setNotice({ tone: 'ok', text: action === 'accept' ? `Accepted. ${done?.resultNote || ''}` : action === 'undo' ? 'Undone. Dates and scope were put back where nothing had changed since.' : 'Not now. The other option stays open.' });
    onChanged?.();
  };

  const saveSchedule = async () => {
    if (!config) return;
    setBusy('schedule');
    const res = await ApiService.updateRoadmapReviewConfig(config);
    setBusy(null);
    if (!res.ok || !res.data) return setNotice({ tone: 'error', text: res.message || 'Could not save the schedule.' });
    setConfig(res.data.config);
    setNotice({ tone: 'ok', text: 'Schedule saved.' });
  };

  if (error) {
    return (
      <p role="alert" className="px-4 py-3 rounded-xl bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300 text-xs">
        {error}
      </p>
    );
  }
  if (!detail) {
    return (
      <div className="py-8 flex justify-center">
        <QuestoLoader />
      </div>
    );
  }

  const { live, latestReview, history, roadmap } = detail;
  const h = live.health;
  const proposals = (latestReview?.proposals || []).filter((p) => p.status !== 'superseded' || latestReview?.proposals.every((x) => x.status === 'superseded'));
  const actionable = proposals.filter((p) => p.status === 'open');
  const decided = proposals.filter((p) => p.status === 'accepted' || p.status === 'rejected' || p.status === 'undone' || p.status === 'stale');
  const worst = live.noData ? 'at_risk' : h.milestones.some((m) => m.status === 'behind') ? 'behind' : h.milestones.some((m) => m.status === 'at_risk') ? 'at_risk' : h.milestones.every((m) => m.status === 'done') ? 'done' : 'on_track';

  return (
    <section aria-label="Weekly roadmap review" className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-semibold text-sm text-zinc-950 dark:text-white">
            <CalendarClock className="w-4 h-4" /> Weekly review
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${STATUS[worst].tone}`}>{STATUS[worst].label}</span>
          </p>
          <p className="mt-1 text-zinc-500 dark:text-zinc-400">
            {h.percentDone}% of the work is done. {h.projectedEnd ? `At the current pace it ends ${fmt(h.projectedEnd)}` : 'No end date can be projected yet'}
            {h.projectedEnd ? `, ${h.slipDays > 0 ? `${h.slipDays} day${h.slipDays === 1 ? '' : 's'} after` : 'on or before'} the planned ${fmt(h.plannedEnd)}.` : ` (planned ${fmt(h.plannedEnd)}).`} Pace {h.paceXpPerWorkday} XP per working day ({h.paceSource === 'observed' ? 'measured over the last two weeks' : 'assumed from the plan until there is a week of history'}).
          </p>
          {latestReview && <p className="text-[11px] text-zinc-400 mt-0.5">Last reviewed {new Date(latestReview.createdAt).toLocaleString()} ({latestReview.trigger}).</p>}
        </div>
        <div className="flex items-center gap-2">
          {canSchedule && (
            <button type="button" onClick={() => setShowSchedule((v) => !v)} aria-expanded={showSchedule} className="px-3 py-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer">
              <Settings2 className="w-3.5 h-3.5" /> Schedule
            </button>
          )}
          {canManage && (
            <button type="button" onClick={reviewNow} disabled={Boolean(busy)} className="px-3.5 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
              {busy === 'review' ? <QuestoLoader size="sm" /> : <RefreshCw className="w-3.5 h-3.5" />} Review now
            </button>
          )}
        </div>
      </div>

      {showSchedule && config && (
        <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} className="w-4 h-4 accent-zinc-900" />
            <span>Run the weekly review</span>
          </label>
          <label className="space-y-1">
            <span className="block text-zinc-500">Day</span>
            <select value={config.weekday} onChange={(e) => setConfig({ ...config, weekday: Number(e.target.value) })} className={inputCls}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-zinc-500">Time (workspace time zone)</span>
            <input type="time" value={config.time} onChange={(e) => setConfig({ ...config, time: e.target.value })} className={inputCls} />
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={config.notifyChannel} onChange={(e) => setConfig({ ...config, notifyChannel: e.target.checked })} className="w-4 h-4 accent-zinc-900" />
            <span>Post to the Slack channel</span>
          </label>
          <button type="button" onClick={saveSchedule} disabled={busy === 'schedule'} className="px-3.5 py-1.5 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold disabled:opacity-60 cursor-pointer">Save</button>
        </div>
      )}

      {notice && (
        <p role="status" className={`px-3 py-2 rounded-xl ${notice.tone === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300'}`}>{notice.text}</p>
      )}

      {live.noData && (
        <p role="alert" className="px-3 py-2 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          None of this roadmap&apos;s quests could be found on the board, so there is nothing to compare yet. If they were deleted, archive the roadmap; otherwise try again in a moment.
        </p>
      )}

      {/* Milestones against the plan */}
      <ul className="space-y-2">
        {h.milestones.map((m) => {
          const st = STATUS[m.status];
          const moved = m.dueDate !== m.originalDueDate;
          return (
            <li key={m.week} className="p-3 rounded-xl border border-zinc-100 dark:border-zinc-800 space-y-1.5 break-words [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-zinc-900 dark:text-zinc-100">
                  <span className="font-semibold">Week {m.week}</span> · {m.title}
                </p>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${st.tone}`}>{st.label}</span>
              </div>
              <div className="relative h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800" role="img" aria-label={`${m.percentDone}% done, ${m.expectedPercent}% expected by now`}>
                <div className={`h-full rounded-full ${st.bar}`} style={{ width: `${Math.min(100, m.percentDone)}%` }} />
                <div className="absolute top-[-3px] h-3 w-0.5 bg-zinc-500" style={{ left: `${Math.min(100, m.expectedPercent)}%` }} title={`Expected by now: ${m.expectedPercent}%`} />
              </div>
              <p className="text-zinc-500 dark:text-zinc-400">
                {m.tasksDone} of {m.tasksTotal} quests done ({m.percentDone}%, plan expects {m.expectedPercent}%) · due {moved && <s className="opacity-60">{fmt(m.originalDueDate)}</s>} {fmt(m.dueDate)}
                {m.projectedFinish && m.status !== 'done' ? ` · projected ${fmt(m.projectedFinish)}` : ''}
              </p>
              {m.evidence.slice(0, 2).map((e) => (
                <p key={e} className="text-zinc-600 dark:text-zinc-300">{e}</p>
              ))}
            </li>
          );
        })}
      </ul>

      {live.notes.length > 0 && (
        <ul className="space-y-1">
          {live.notes.map((n) => (
            <li key={n} className="flex items-start gap-2 text-zinc-600 dark:text-zinc-300 break-words [overflow-wrap:anywhere] min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-500" /> {n}
            </li>
          ))}
        </ul>
      )}

      {/* Proposals */}
      {actionable.length > 0 && (
        <div className="space-y-2" aria-label="Proposals waiting for a decision">
          <p className="font-semibold text-zinc-900 dark:text-zinc-100">Proposals ({actionable.length}). Choose one, or neither.</p>
          {actionable.map((p) => (
            <article key={p.id} className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 space-y-2 break-words [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[10px] font-semibold uppercase tracking-wide">
                  {p.kind === 'cut' ? <Scissors className="w-3 h-3" /> : <CalendarClock className="w-3 h-3" />} {p.kind === 'cut' ? 'Cut scope' : 'Slip dates'}
                </span>
                {p.recommended && <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 text-[10px] font-semibold">Recommended</span>}
                {p.partial && <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 text-[10px] font-semibold">Only part of the gap</span>}
              </div>
              <p className="text-sm font-medium text-zinc-950 dark:text-white">{p.title}</p>
              <p className="text-zinc-600 dark:text-zinc-300">{p.summary}</p>
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} aria-expanded={Boolean(open[p.id])} className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
                {open[p.id] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} Why, and exactly what changes
              </button>
              {open[p.id] && (
                <div className="space-y-2 pl-1">
                  <ul className="list-disc pl-4 space-y-0.5 text-zinc-600 dark:text-zinc-300">{p.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
                  {p.dueChanges.length > 0 && <p className="text-zinc-500">Milestones: {p.dueChanges.map((c) => `Week ${c.week} ${fmt(c.from)} → ${fmt(c.to)}`).join(', ')}</p>}
                  <ul className="space-y-0.5 text-zinc-500">
                    {p.changes.slice(0, 12).map((c) => (
                      <li key={c.taskId}><span className="font-mono text-[11px]">{c.taskId}</span> {c.title}: {c.field === 'defer' ? 'deferred (stays in Backlog, no deadline)' : `${c.from.slice(0, 10)} → ${c.to.slice(0, 10)}`}</li>
                    ))}
                    {p.changes.length > 12 && <li>and {p.changes.length - 12} more</li>}
                  </ul>
                </div>
              )}
              {canManage ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" onClick={() => decide(p, 'accept')} disabled={Boolean(busy)} className="px-4 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
                    {busy === `accept:${p.id}` ? <QuestoLoader size="sm" /> : <Check className="w-3.5 h-3.5" />} Accept
                  </button>
                  <button type="button" onClick={() => decide(p, 'reject')} disabled={Boolean(busy)} className="px-4 py-1.5 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium disabled:opacity-60 cursor-pointer">Not now</button>
                </div>
              ) : (
                <p className="text-zinc-400">Waiting for someone with permission to manage roadmaps.</p>
              )}
            </article>
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-semibold text-zinc-900 dark:text-zinc-100">Decisions</p>
          {decided.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/50">
              <p className="text-zinc-600 dark:text-zinc-300 break-words [overflow-wrap:anywhere] min-w-0">
                <span className="font-semibold capitalize">{p.status === 'stale' ? 'Out of date' : p.status}</span>: {p.title}
                {p.resultNote && <span className="block text-[11px] text-zinc-400">{p.resultNote}</span>}
                {p.status === 'stale' && <span className="block text-[11px] text-zinc-400">The plan changed after this was proposed. Review again.</span>}
              </p>
              {canManage && p.status === 'accepted' && (
                <button type="button" onClick={() => decide(p, 'undo')} disabled={Boolean(busy)} className="px-3 py-1 rounded-full border border-zinc-200 dark:border-zinc-700 inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
                  {busy === `undo:${p.id}` ? <QuestoLoader size="sm" /> : <Undo2 className="w-3.5 h-3.5" />} Undo
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {actionable.length === 0 && decided.length === 0 && (
        <p className="text-zinc-500">{worst === 'behind' ? 'This roadmap is behind. Run a review to get proposals.' : 'Nothing needs to change right now.'}</p>
      )}

      {history.length > 1 && (
        <details className="text-zinc-500">
          <summary className="cursor-pointer">Review history ({history.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {history.slice(0, 8).map((r) => (
              <li key={r.id}>{r.weekOf} · {r.trigger} · {r.worst}, {r.percentDone}% done</li>
            ))}
          </ul>
        </details>
      )}
      <p className="sr-only">Roadmap {roadmap.title}</p>
    </section>
  );
};
