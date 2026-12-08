/**
 * Approve a leave and decide who takes over the person's open quests.
 * Shows the planner's proposal per quest (with reasons), lets the approver change each owner, and lists what else
 * approval does: freeze the streak, block the calendar, notify the team.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarOff, Check, Flame, RotateCcw, Users, X } from 'lucide-react';
import { LeaveRequest } from '../types';
import { ApiService, HandoverAssignments, HandoverItem, LeaveRebalanceView } from '../services/api';
import { QuestoLoader } from './ui/Loading';

const fmt = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
};

const PRIORITY_TONE: Record<string, string> = {
  'P0': 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  'P1': 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  'P2': 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  'P3': 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
};

const selectCls =
  'w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 dark:focus:ring-white/10';

interface Props {
  leave: LeaveRequest;
  onClose: () => void;
  /** Called after the server accepted a change, with a short message for the page. */
  onDone: (message: string) => void;
}

export const LeaveHandoverModal: React.FC<Props> = ({ leave, onClose, onDone }) => {
  const [view, setView] = useState<LeaveRebalanceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'approve' | 'later' | 'apply' | 'revert' | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    const res = await ApiService.getLeaveRebalance(leave.leaveId);
    if (!res.ok || !res.data) {
      setError(res.message || 'Could not load the handover plan.');
      return;
    }
    setView(res.data);
    const initial: Record<string, string> = {};
    for (const item of res.data.plan.items) {
      if (item.decision === 'keep' || item.resolution) continue;
      initial[item.taskId] = item.decision === 'extend' ? 'extend' : item.proposed?.email || 'keep';
    }
    setChoice(initial);
  }, [leave.leaveId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Move focus into the dialog, keep Tab inside it, and give focus back to the button that opened it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) return onClose();
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const plan = view?.plan;
  const pendingLeave = view?.leaveStatus === 'Pending';
  const editable = Boolean(plan && (pendingLeave || (view?.leaveStatus === 'Approved' && plan.status === 'proposed')));
  const actionable = useMemo(() => (plan?.items || []).filter((i) => i.decision !== 'keep' && !i.resolution), [plan]);
  const staying = useMemo(() => (plan?.items || []).filter((i) => i.decision === 'keep'), [plan]);
  const done = useMemo(() => (plan?.items || []).filter((i) => i.resolution), [plan]);
  const canAssign = Boolean(view?.canAssign);
  const first = leave.employeeName.split(/\s+/)[0];
  const autoMode = view?.config.handover === 'auto';
  const loadFailed = !view && Boolean(error);

  const options = (item: HandoverItem): Array<{ value: string; label: string }> => {
    const seen = new Set<string>();
    const out: Array<{ value: string; label: string }> = [];
    const add = (value: string, label: string) => {
      if (!seen.has(value)) {
        seen.add(value);
        out.push({ value, label });
      }
    };
    if (item.proposed) add(item.proposed.email, `${item.proposed.name} (recommended)`);
    for (const a of item.alternatives) add(a.email, a.name);
    for (const c of [...(view?.candidates || [])].sort((a, b) => a.name.localeCompare(b.name))) add(c.email, `${c.name} (${c.role.replace('_', ' ').toLowerCase()})`);
    add('keep', `Keep with ${first}`);
    if (item.deadline) add('extend', `Keep with ${first}, extend the deadline`);
    return out;
  };

  const assignments = (): HandoverAssignments => {
    const out: HandoverAssignments = {};
    for (const [taskId, value] of Object.entries(choice)) out[taskId] = value;
    return out;
  };

  const run = async (kind: 'approve' | 'later' | 'apply' | 'revert') => {
    setBusy(kind);
    setError(null);
    if (kind === 'revert') {
      const res = await ApiService.revertLeaveHandover(leave.leaveId);
      setBusy(null);
      if (!res.ok) return setError(res.message || 'Could not return the quests.');
      return onDone(`Returned ${res.data?.restored ?? 0} quest(s) to ${leave.employeeName}${res.data?.skipped ? `; ${res.data.skipped} left where they are because they changed` : ''}.`);
    }
    if (kind === 'apply') {
      const res = await ApiService.applyLeaveHandover(leave.leaveId, assignments());
      setBusy(null);
      if (!res.ok) return setError(res.message || 'Could not apply the handover.');
      return onDone(`Handover applied for ${leave.employeeName}.`);
    }
    const res = await ApiService.decideLeave(leave.leaveId, 'Approved', kind === 'approve' && canAssign && actionable.length ? { assignments: assignments() } : undefined);
    setBusy(null);
    if (!res.ok) return setError(res.message || 'Could not approve the leave.');
    const summary = res.data?.rebalance?.summary;
    const failed = summary ? Object.values(summary.steps).filter((s) => s === 'failed').length : 0;
    onDone(
      `Approved ${leave.employeeName}'s leave. ${summary?.reassigned ? `${summary.reassigned} quest(s) handed over. ` : ''}${summary?.waiting ? `${summary.waiting} still need a new owner. ` : ''}${failed ? `${failed} notice(s) failed and will be retried.` : ''}`.trim()
    );
  };

  const stepFailed = plan ? Object.entries(plan.steps).filter(([, s]) => s.status === 'failed') : [];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="handover-title" className="w-full sm:max-w-3xl max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xl">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 px-5 py-4 bg-white/95 dark:bg-zinc-900/95 backdrop-blur border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <h2 id="handover-title" className="text-sm font-semibold text-zinc-950 dark:text-white">
              {pendingLeave ? 'Approve leave and hand over work' : 'Handover for ' + leave.employeeName}
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {leave.employeeName} · {fmt(leave.startDate)}
              {leave.endDate !== leave.startDate ? ` to ${fmt(leave.endDate)}` : ''}
              {plan ? ` · ${plan.workdaysOff} working day${plan.workdaysOff === 1 ? '' : 's'}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(busy)} aria-label="Close" className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5 text-xs">
          {!view && !error && (
            <div className="py-10 flex justify-center">
              <QuestoLoader />
            </div>
          )}
          {error && (
            <p role="alert" className="px-3 py-2 rounded-xl bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </p>
          )}

          {plan && (
            <>
              {plan.status === 'none' || (actionable.length === 0 && done.length === 0) ? (
                <p className="px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300">
                  {staying.length ? `${first} has ${staying.length} open quest${staying.length === 1 ? '' : 's'}, and none need cover during this leave.` : `${first} has no open quests.`}
                </p>
              ) : null}

              {editable && pendingLeave && autoMode && actionable.length > 0 && (
                <p className="px-3 py-2 rounded-xl bg-sky-50 text-sky-900 dark:bg-sky-500/10 dark:text-sky-200">
                  This workspace hands work over automatically on approval. The choices below are what will be applied.
                </p>
              )}
              {editable && actionable.length > 0 && (
                <section aria-label="Quests that need a new owner" className="space-y-2">
                  <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Who takes over ({actionable.length})
                  </h3>
                  {!canAssign && (
                    <p className="px-3 py-2 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 flex gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      You can approve the leave, but assigning quests needs leadership, Team Lead or the assign_tasks permission. The plan will wait for someone who can.
                    </p>
                  )}
                  <ul className="space-y-2">
                    {actionable.map((item) => {
                      const tone = PRIORITY_TONE[item.priority.slice(0, 2)] || PRIORITY_TONE.P3;
                      const selected = choice[item.taskId];
                      const recommended = item.proposed && selected === item.proposed.email;
                      return (
                        <li key={item.taskId} className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-[1fr_15rem] gap-2.5">
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">{item.taskId}</span>
                              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${tone}`}>{item.priority.split(' ')[0]}</span>
                              {item.deadline && <span className="text-zinc-400">due {item.deadline.slice(0, 10)}</span>}
                            </p>
                            <p className="mt-0.5 text-zinc-900 dark:text-zinc-100 break-words">{item.title}</p>
                            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{item.reason}</p>
                            {item.resolvedNote && !item.resolution && <p role="alert" className="mt-1 text-[11px] text-rose-700 dark:text-rose-300">{item.resolvedNote}</p>}
                            {recommended && item.proposed && <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-300">{item.proposed.reasons.slice(0, 3).join(' · ')}</p>}
                          </div>
                          <label className="block">
                            <span className="sr-only">New owner for {item.taskId}</span>
                            <select value={selected} disabled={!canAssign || Boolean(busy)} onChange={(e) => setChoice((c) => ({ ...c, [item.taskId]: e.target.value }))} className={selectCls}>
                              {options(item).map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {staying.length > 0 && (
                <section aria-label="Quests staying with the owner" className="space-y-1.5">
                  <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">Staying with {first} ({staying.length})</h3>
                  <ul className="space-y-1">
                    {staying.map((item) => (
                      <li key={item.taskId} className={`px-3 py-1.5 rounded-lg ${item.escalate ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-zinc-50 dark:bg-zinc-800/50 text-zinc-600 dark:text-zinc-300'}`}>
                        <span className="font-mono text-[11px]">{item.taskId}</span> {item.title}
                        <span className="block text-[11px] opacity-80">{item.escalate ? `Needs a lead: ${item.reason} Assign it from Quests.` : item.reason}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {done.length > 0 && (
                <section aria-label="What happened to each quest" className="space-y-1.5">
                  <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">Result</h3>
                  <ul className="space-y-1">
                    {done.map((item) => (
                      <li key={item.taskId} className="px-3 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 text-zinc-700 dark:text-zinc-200">
                        <span className="font-mono text-[11px]">{item.taskId}</span> {item.title}
                        <span className="block text-[11px] text-zinc-500">
                          {item.resolution === 'reassigned' && `Handed to ${item.appliedTo?.name || item.appliedTo?.email}`}
                          {item.resolution === 'extended' && `Deadline moved to ${item.newDeadline}`}
                          {item.resolution === 'kept' && 'Kept with the owner'}
                          {item.resolution === 'reverted' && 'Returned to the owner'}
                          {item.resolution === 'skipped' && `Skipped: ${item.resolvedNote}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section aria-label="What approval does" className="space-y-1.5">
                <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">{pendingLeave ? 'Approving also will' : 'Also done'}</h3>
                <ul className="space-y-1 text-zinc-600 dark:text-zinc-300">
                  <li className="flex items-start gap-2"><Flame className="w-3.5 h-3.5 mt-0.5 text-amber-500 shrink-0" /> Freeze {first}&apos;s standup streak across {plan.workdaysOff} working day{plan.workdaysOff === 1 ? '' : 's'}.</li>
                  <li className="flex items-start gap-2"><CalendarOff className="w-3.5 h-3.5 mt-0.5 text-sky-500 shrink-0" /> Email {first} an out-of-office invite so the dates are blocked on their calendar.</li>
                  {plan.conflicts.length > 0 && (
                    <li className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      {plan.conflicts.length} scheduled meeting{plan.conflicts.length === 1 ? '' : 's'} fall{plan.conflicts.length === 1 ? 's' : ''} in this window ({plan.conflicts.slice(0, 3).map((c) => c.title).join(', ')}). Their organizers will be told.
                    </li>
                  )}
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 mt-0.5 text-emerald-500 shrink-0" /> Tell the team channel and {first}&apos;s manager, and anyone who takes over a quest. Notices never mention the leave type or reason.</li>
                </ul>
                {stepFailed.length > 0 && (
                  <p role="status" className="px-3 py-2 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                    Not delivered yet: {stepFailed.map(([k, s]) => `${k} (${s.error})`).join('; ')}. QuestO retries these automatically.
                  </p>
                )}
              </section>
            </>
          )}
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 px-5 py-3 bg-white/95 dark:bg-zinc-900/95 backdrop-blur border-t border-zinc-100 dark:border-zinc-800">
          {plan && plan.status === 'revoked' && (plan.tasksLeftWithCovers || 0) > 0 && (
            <button type="button" onClick={() => run('revert')} disabled={!canAssign || Boolean(busy)} className="px-4 py-2 rounded-full bg-white border border-zinc-200 dark:bg-zinc-900 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {busy === 'revert' ? <QuestoLoader size="sm" /> : <RotateCcw className="w-3.5 h-3.5" />} Return quests to {first}
            </button>
          )}
          {plan && view?.leaveStatus === 'Approved' && plan.status === 'applied' && done.some((i) => i.resolution === 'reassigned') && (
            <button type="button" onClick={() => run('revert')} disabled={!canAssign || Boolean(busy)} className="px-4 py-2 rounded-full bg-white border border-zinc-200 dark:bg-zinc-900 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {busy === 'revert' ? <QuestoLoader size="sm" /> : <RotateCcw className="w-3.5 h-3.5" />} Return quests to {first}
            </button>
          )}
          <button type="button" onClick={onClose} disabled={Boolean(busy)} className="px-4 py-2 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium cursor-pointer disabled:opacity-50">
            {editable ? 'Cancel' : 'Close'}
          </button>
          {loadFailed && leave.status === 'Pending' && (
            <button type="button" onClick={() => run('later')} disabled={Boolean(busy)} className="px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {busy === 'later' ? <QuestoLoader size="sm" /> : <Check className="w-3.5 h-3.5" />} Approve without a plan
            </button>
          )}
          {editable && pendingLeave && actionable.length > 0 && canAssign && !autoMode && (
            <button type="button" onClick={() => run('later')} disabled={Boolean(busy)} className="px-4 py-2 rounded-full bg-white border border-zinc-200 dark:bg-zinc-900 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {busy === 'later' ? <QuestoLoader size="sm" /> : null} Approve, decide handover later
            </button>
          )}
          {editable && pendingLeave && (
            <button type="button" onClick={() => run('approve')} disabled={Boolean(busy) || !plan} className="px-5 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {busy === 'approve' ? <QuestoLoader size="sm" /> : <Check className="w-3.5 h-3.5" />}
              {actionable.length > 0 && canAssign ? 'Approve and hand over' : 'Approve'}
            </button>
          )}
          {editable && !pendingLeave && actionable.length > 0 && (
            <button type="button" onClick={() => run('apply')} disabled={Boolean(busy) || !canAssign} className="px-5 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {busy === 'apply' ? <QuestoLoader size="sm" /> : <Check className="w-3.5 h-3.5" />} Apply handover
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
