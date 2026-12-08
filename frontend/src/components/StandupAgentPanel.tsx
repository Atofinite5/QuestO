/**
 * Slack standup agent settings for leads: schedule, participants, summary channel, manual runs and today's status.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bot, ChevronDown, ChevronUp, RefreshCw, Send, BellRing, FileText, RotateCcw } from 'lucide-react';
import { ApiService, StandupAgentConfig, StandupAgentPerson, StandupAgentRun, StandupAgentStatus, StandupMemberOverride } from '../services/api';
import { QuestoLoader } from './ui/Loading';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FALLBACK_ZONES = ['Asia/Kolkata', 'UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Asia/Singapore', 'Asia/Dubai', 'Asia/Tokyo', 'Australia/Sydney'];
const ZONES: string[] = (() => {
  try {
    const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone');
    return all && all.length ? all : FALLBACK_ZONES;
  } catch {
    return FALLBACK_ZONES;
  }
})();
const VIEWER_TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();
const SOURCE_LABEL: Record<StandupAgentPerson['timezoneSource'], string> = {
  override: 'set here',
  slack: 'from Slack',
  workspace: 'workspace default',
};

function formatInViewerZone(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: VIEWER_TZ });
}

const STATUS_TONE: Record<StandupAgentRun['status'], string> = {
  asked: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  nudged: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  submitted: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  skipped: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
  failed: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
};

const inputCls =
  'w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 dark:focus:ring-white/10';

type Draft = Pick<StandupAgentConfig, 'enabled' | 'askAt' | 'nudgeAt' | 'summaryAt' | 'workdays' | 'defaultTimezone' | 'participants' | 'summaryChannelId'>;

export const StandupAgentPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<StandupAgentStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [overrides, setOverrides] = useState<Record<string, StandupMemberOverride>>({});
  const [excluded, setExcluded] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await ApiService.getStandupAgentStatus();
    setLoading(false);
    if (!res.ok || !res.data) {
      setNotice({ tone: 'error', text: res.message || 'Could not load the standup agent.' });
      return;
    }
    setStatus(res.data);
    const c = res.data.config;
    setDraft({
      enabled: c.enabled,
      askAt: c.askAt,
      nudgeAt: c.nudgeAt,
      summaryAt: c.summaryAt,
      workdays: c.workdays,
      defaultTimezone: c.defaultTimezone,
      participants: c.participants,
      summaryChannelId: c.summaryChannelId,
    });
    setOverrides(c.memberOverrides || {});
    setExcluded(c.excludedEmails || []);
  }, []);

  useEffect(() => {
    if (open && !status) void load();
  }, [open, status, load]);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    // Send every edited person; null removes people whose override was reset.
    const saved = status?.config.memberOverrides || {};
    const patchOverrides: Record<string, StandupMemberOverride | null> = {};
    for (const email of new Set([...Object.keys(saved), ...Object.keys(overrides)])) {
      const o = overrides[email] || {};
      const clean: StandupMemberOverride = {};
      if (o.timezone?.trim()) clean.timezone = o.timezone.trim();
      if (o.askAt) clean.askAt = o.askAt;
      if (o.nudgeAt) clean.nudgeAt = o.nudgeAt;
      patchOverrides[email] = Object.keys(clean).length ? { timezone: clean.timezone || '', askAt: clean.askAt || '', nudgeAt: clean.nudgeAt || '' } : null;
    }
    const res = await ApiService.updateStandupAgentConfig({ ...draft, memberOverrides: patchOverrides, excludedEmails: excluded });
    setSaving(false);
    if (!res.ok) {
      setNotice({ tone: 'error', text: res.data?.errors?.join(' ') || res.message || 'Save failed.' });
      return;
    }
    setNotice({ tone: 'ok', text: draft.enabled ? 'Saved. The agent will DM people at their local ask time.' : 'Saved. The agent is off.' });
    void load();
  };

  const run = async (action: 'ask' | 'nudge' | 'summary') => {
    setRunning(action);
    const res = await ApiService.runStandupAgent(action);
    setRunning(null);
    const r = res.data?.report;
    if (!res.ok || !r) {
      setNotice({ tone: 'error', text: res.message || 'Run failed.' });
      return;
    }
    const parts =
      action === 'summary'
        ? [
            r.summary?.posted
              ? `Summary posted${r.summary.channel ? ' to the channel' : ''}${r.summary.leads?.length ? `${r.summary.channel ? ' and' : ''} to ${r.summary.leads.length} lead${r.summary.leads.length === 1 ? '' : 's'}` : ''}.`
              : `Summary not posted: ${r.summary?.reason || 'unknown'}.`,
          ]
        : [
            action === 'ask' ? `Prompted ${r.asked.length}.` : `Reminded ${r.nudged.length}.`,
            r.closedFromWeb.length ? `${r.closedFromWeb.length} already submitted in QuestO.` : '',
            r.failed.length ? `Failed for ${r.failed.map((f) => `${f.email} (${f.error})`).join(', ')}.` : '',
          ];
    setNotice({ tone: r.failed.length ? 'error' : 'ok', text: parts.filter(Boolean).join(' ') });
    void load();
  };

  const toggleDay = (d: number) =>
    setDraft((cur) =>
      cur ? { ...cur, workdays: cur.workdays.includes(d) ? cur.workdays.filter((x) => x !== d) : [...cur.workdays, d].sort() } : cur
    );

  const setOverride = (email: string, field: keyof StandupMemberOverride, value: string) =>
    setOverrides((cur) => ({ ...cur, [email]: { ...(cur[email] || {}), [field]: value } }));
  const resetOverride = (email: string) =>
    setOverrides((cur) => {
      const next = { ...cur };
      delete next[email];
      return next;
    });
  const toggleExcluded = (email: string) =>
    setExcluded((cur) => (cur.includes(email) ? cur.filter((e) => e !== email) : [...cur, email]));

  const todayRuns = status ? status.runs.filter((r) => r.localDate >= status.today || r.status === 'asked' || r.status === 'nudged') : [];
  const missingScopes = status?.slack.missingScopes || [];

  return (
    <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
        aria-expanded={open}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-950 dark:text-white">Slack standup agent</p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              DMs each person at their local time with a draft from GitHub, collects the reply, escalates blockers and sends leads a summary.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {status && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${status.config.enabled ? STATUS_TONE.submitted : STATUS_TONE.skipped}`}>
              {status.config.enabled ? 'On' : 'Off'}
            </span>
          )}
          {open ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
        </div>
      </button>

      {open && (
        <div className="px-5 pb-5 space-y-4 text-xs">
          {loading && !status && (
            <div className="py-6 flex justify-center">
              <QuestoLoader />
            </div>
          )}

          {notice && (
            <p
              role="status"
              className={`px-3 py-2 rounded-xl ${notice.tone === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300'}`}
            >
              {notice.text}
            </p>
          )}

          {status && !status.slack.connected && (
            <p className="px-3 py-2 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Connect Slack for this workspace in Settings first. The agent sends DMs with the workspace&apos;s Slack bot.
            </p>
          )}
          {status?.slack.connected && missingScopes.length > 0 && (
            <p className="px-3 py-2 rounded-xl bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              The Slack app is missing {missingScopes.join(', ')}. Reconnect Slack in Settings so the bot can send and read DMs.
            </p>
          )}

          {draft && status && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="flex items-center gap-2 sm:col-span-2 lg:col-span-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                    className="w-4 h-4 accent-zinc-900"
                  />
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">Run the standup agent every workday</span>
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">Ask at (member&apos;s local time)</span>
                  <input type="time" value={draft.askAt} onChange={(e) => setDraft({ ...draft, askAt: e.target.value })} className={inputCls} />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">Remind at (local time)</span>
                  <input type="time" value={draft.nudgeAt} onChange={(e) => setDraft({ ...draft, nudgeAt: e.target.value })} className={inputCls} />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">Summary at (channel: workspace time; leads: their time)</span>
                  <input type="time" value={draft.summaryAt} onChange={(e) => setDraft({ ...draft, summaryAt: e.target.value })} className={inputCls} />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">Workspace time zone</span>
                  <input
                    list="standup-agent-zones"
                    value={draft.defaultTimezone}
                    onChange={(e) => setDraft({ ...draft, defaultTimezone: e.target.value })}
                    className={inputCls}
                  />
                  <datalist id="standup-agent-zones">
                    {ZONES.map((z) => (
                      <option key={z} value={z} />
                    ))}
                  </datalist>
                </label>
                <div className="space-y-1 sm:col-span-2">
                  <span className="text-zinc-500">Workdays</span>
                  <div className="flex flex-wrap gap-1.5">
                    {DAYS.map((d, i) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleDay(i)}
                        aria-pressed={draft.workdays.includes(i)}
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                          draft.workdays.includes(i)
                            ? 'bg-zinc-950 text-white border-zinc-950 dark:bg-white dark:text-zinc-950 dark:border-white'
                            : 'bg-white text-zinc-600 border-zinc-200 dark:bg-zinc-950 dark:text-zinc-300 dark:border-zinc-700'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="space-y-1">
                  <span className="text-zinc-500">Who gets asked</span>
                  <select
                    value={draft.participants}
                    onChange={(e) => setDraft({ ...draft, participants: e.target.value as Draft['participants'] })}
                    className={inputCls}
                  >
                    <option value="non_leads">Everyone except leads</option>
                    <option value="all">Everyone, including leads</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">Summary channel</span>
                  <select
                    value={draft.summaryChannelId}
                    onChange={(e) => setDraft({ ...draft, summaryChannelId: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">
                      {status.slack.defaultChannelName ? `Workspace default (#${status.slack.defaultChannelName})` : 'Lead DMs only'}
                    </option>
                    {status.slack.channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-[11px] text-zinc-400">
                Ask and remind times run in each person&apos;s own time zone (their Slack profile unless you set one below). The channel summary
                uses the workspace time zone; each lead also gets a DM at the summary time in their own zone. People on approved leave are not
                asked. Blockers go to the person&apos;s manager, or to every lead when no manager is set.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={save}
                  disabled={saving}
                  className="px-4 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:text-zinc-950 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? <QuestoLoader size="sm" /> : null}
                  Save schedule
                </button>
                <span className="w-px h-5 bg-zinc-200 dark:bg-zinc-700 mx-1" aria-hidden />
                {([
                  ['ask', 'Send prompts now', Send],
                  ['nudge', 'Send reminders now', BellRing],
                  ['summary', 'Post summary now', FileText],
                ] as const).map(([action, label, Icon]) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => run(action)}
                    disabled={Boolean(running) || !status.slack.connected}
                    className="px-3.5 py-2 rounded-full bg-white hover:bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {running === action ? <QuestoLoader size="sm" /> : <Icon className="w-3.5 h-3.5" />}
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void load()}
                  className="p-2 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                  aria-label="Refresh standup agent status"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="space-y-2">
                <div>
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">People and time zones</p>
                  <p className="text-[11px] text-zinc-400">
                    Times are each person&apos;s own wall-clock time. Leave a field blank to use the workspace setting above. Next prompt is shown in your
                    time zone ({VIEWER_TZ}). Changes apply when you press Save schedule.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left min-w-[760px]">
                    <thead className="text-[10px] uppercase tracking-wide text-zinc-400">
                      <tr>
                        <th className="py-1.5 pr-3 font-medium">Asked</th>
                        <th className="py-1.5 pr-3 font-medium">Member</th>
                        <th className="py-1.5 pr-3 font-medium">Time zone</th>
                        <th className="py-1.5 pr-3 font-medium">Ask at</th>
                        <th className="py-1.5 pr-3 font-medium">Remind at</th>
                        <th className="py-1.5 pr-3 font-medium">Their time now</th>
                        <th className="py-1.5 pr-3 font-medium">Next prompt (your time)</th>
                        <th className="py-1.5 font-medium" aria-label="Reset" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {status.people.map((p) => {
                        const o = overrides[p.email] || {};
                        const isLeadSkipped = !p.participant && !p.excluded;
                        const autoZone = p.timezoneSource === 'override' ? p.slackTimezone || draft.defaultTimezone : p.timezone;
                        return (
                          <tr key={p.email}>
                            <td className="py-2 pr-3">
                              <input
                                type="checkbox"
                                checked={!excluded.includes(p.email) && !isLeadSkipped}
                                disabled={isLeadSkipped && draft.participants === 'non_leads'}
                                onChange={() => toggleExcluded(p.email)}
                                title={isLeadSkipped && draft.participants === 'non_leads' ? 'Leads are not asked. Change "Who gets asked" to include them.' : 'Ask this person'}
                                aria-label={`Ask ${p.name}`}
                                className="w-4 h-4 accent-zinc-900"
                              />
                            </td>
                            <td className="py-2 pr-3">
                              <p className="text-zinc-900 dark:text-zinc-100">{p.name}</p>
                              <p className="text-[10px] text-zinc-400">
                                {p.email}
                                {!p.inSlack && <span className="ml-1 text-amber-600">· not found in Slack</span>}
                              </p>
                            </td>
                            <td className="py-2 pr-3 w-52">
                              <input
                                list="standup-agent-zones"
                                value={o.timezone || ''}
                                placeholder={`${autoZone} (${p.timezoneSource === 'override' ? (p.slackTimezone ? 'from Slack' : 'workspace default') : SOURCE_LABEL[p.timezoneSource]})`}
                                onChange={(e) => setOverride(p.email, 'timezone', e.target.value)}
                                aria-label={`Time zone for ${p.name}`}
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 pr-3 w-32">
                              <input
                                type="time"
                                value={o.askAt || ''}
                                onChange={(e) => setOverride(p.email, 'askAt', e.target.value)}
                                aria-label={`Ask time for ${p.name}`}
                                className={inputCls}
                              />
                              {!o.askAt && <p className="text-[10px] text-zinc-400 mt-0.5">default {draft.askAt}</p>}
                            </td>
                            <td className="py-2 pr-3 w-32">
                              <input
                                type="time"
                                value={o.nudgeAt || ''}
                                onChange={(e) => setOverride(p.email, 'nudgeAt', e.target.value)}
                                aria-label={`Reminder time for ${p.name}`}
                                className={inputCls}
                              />
                              {!o.nudgeAt && <p className="text-[10px] text-zinc-400 mt-0.5">default {draft.nudgeAt}</p>}
                            </td>
                            <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                              {p.localTime} <span className="text-zinc-400">{p.timezone}</span>
                            </td>
                            <td className="py-2 pr-3 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                              {p.participant ? formatInViewerZone(p.nextAskAt) : '—'}
                            </td>
                            <td className="py-2">
                              {overrides[p.email] && (
                                <button
                                  type="button"
                                  onClick={() => resetOverride(p.email)}
                                  className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                                  aria-label={`Reset ${p.name} to workspace defaults`}
                                  title="Use workspace defaults"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Today ({status.today})
                  {status.lastSummary && (
                    <span className="ml-2 font-normal text-zinc-500">
                      Last summary {status.lastSummary.localDate}: {status.lastSummary.submitted}/{status.lastSummary.expected} checked in,{' '}
                      {status.lastSummary.blockers} blocker{status.lastSummary.blockers === 1 ? '' : 's'}
                    </span>
                  )}
                </p>
                {todayRuns.length === 0 ? (
                  <p className="text-zinc-400">No prompts sent yet today.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="text-[10px] uppercase tracking-wide text-zinc-400">
                        <tr>
                          <th className="py-1.5 pr-3 font-medium">Member</th>
                          <th className="py-1.5 pr-3 font-medium">Status</th>
                          <th className="py-1.5 pr-3 font-medium">Local date</th>
                          <th className="py-1.5 pr-3 font-medium">Standup</th>
                          <th className="py-1.5 font-medium">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {todayRuns.map((r) => (
                          <tr key={r.key}>
                            <td className="py-2 pr-3 text-zinc-900 dark:text-zinc-100">{r.name}</td>
                            <td className="py-2 pr-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${STATUS_TONE[r.status]}`}>{r.status}</span>
                            </td>
                            <td className="py-2 pr-3 text-zinc-500">
                              {r.localDate} <span className="text-zinc-400">({r.timezone})</span>
                            </td>
                            <td className="py-2 pr-3 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">{r.updateId || '—'}</td>
                            <td className="py-2 text-zinc-500">
                              {r.error
                                ? r.error
                                : r.hasBlocker
                                ? `Blocker${r.escalatedTo?.length ? `, sent to ${r.escalatedTo.join(', ')}` : ''}`
                                : r.submittedVia === 'web'
                                ? 'Submitted in QuestO'
                                : r.status === 'asked' || r.status === 'nudged'
                                ? `${r.draftLines} draft line${r.draftLines === 1 ? '' : 's'} from activity`
                                : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
