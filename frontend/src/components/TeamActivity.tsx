import React from 'react';
import { Activity } from 'lucide-react';
import type { InternEodItem } from '../services/api';
import type { TaskItem, TeamMember } from '../types';

/* Activity = standups submitted + quests completed, bucketed by the viewer's local day. */

export const ACTIVITY_WINDOW_DAYS = 14;

export interface ActivityDay {
  key: string;
  label: string;
  standups: number;
  quests: number;
  total: number;
  isToday: boolean;
}

export interface MemberActivity {
  days: ActivityDay[];
  activeDays: number;
  lastActiveAt: Date | null;
}

export interface TeamActivityIndex {
  byEmail: Map<string, MemberActivity>;
  teamDays: Array<ActivityDay & { people: number }>;
  /** Largest single-person day, so every member's sparkline shares one scale and rows compare. */
  memberPeak: number;
}

// Backend stamps are UTC, often without a zone ("2026-12-06 05:18:35").
function parseStamp(raw?: string): Date | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const d = new Date(/([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const dayLabel = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

function emptyWindow(now: Date): ActivityDay[] {
  const out: ActivityDay[] = [];
  for (let i = ACTIVITY_WINDOW_DAYS - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    out.push({ key: dayKey(d), label: dayLabel(d), standups: 0, quests: 0, total: 0, isToday: i === 0 });
  }
  return out;
}

export function buildTeamActivity(
  team: TeamMember[],
  eods: InternEodItem[],
  tasks: TaskItem[],
  now = new Date()
): TeamActivityIndex {
  const byEmail = new Map<string, MemberActivity>();
  for (const m of team) {
    byEmail.set(m.email.toLowerCase(), { days: emptyWindow(now), activeDays: 0, lastActiveAt: null });
  }

  const record = (email: string, at: Date | null, kind: 'standups' | 'quests') => {
    const entry = byEmail.get(String(email || '').trim().toLowerCase());
    if (!entry || !at) return;
    if (!entry.lastActiveAt || at > entry.lastActiveAt) entry.lastActiveAt = at;
    const day = entry.days.find((d) => d.key === dayKey(at));
    if (day) {
      day[kind] += 1;
      day.total += 1;
    }
  };
  for (const e of eods) record(e.internEmail, parseStamp(e.timestamp), 'standups');
  for (const t of tasks) {
    if (t.status === 'Done') record(t.assigneeEmail, parseStamp(t.completedAt), 'quests');
  }

  const teamDays = emptyWindow(now).map((d) => ({ ...d, people: 0 }));
  let memberPeak = 1;
  for (const entry of byEmail.values()) {
    entry.activeDays = entry.days.filter((d) => d.total > 0).length;
    entry.days.forEach((d, i) => {
      memberPeak = Math.max(memberPeak, d.total);
      teamDays[i].standups += d.standups;
      teamDays[i].quests += d.quests;
      teamDays[i].total += d.total;
      if (d.total > 0) teamDays[i].people += 1;
    });
  }
  return { byEmail, teamDays, memberPeak };
}

export function daysSince(at: Date | null, now = new Date()): number | null {
  if (!at) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOf(now) - startOf(at)) / 86_400_000);
}

export function lastActiveLabel(at: Date | null): string {
  const n = daysSince(at);
  if (n === null) return 'No activity yet';
  if (n <= 0) return 'Active today';
  if (n === 1) return 'Active yesterday';
  return `Last active ${n}d ago`;
}

const plural = (n: number, word: string) =>
  `${n} ${n === 1 ? word : word === 'person' ? 'people' : `${word}s`}`;

function dayTooltip(d: ActivityDay, people?: number): string {
  const parts = [plural(d.standups, 'standup'), `${plural(d.quests, 'quest')} done`];
  if (typeof people === 'number') parts.push(`${plural(people, 'person')} active`);
  return `${d.label}${d.isToday ? ' (today)' : ''} — ${parts.join(' · ')}`;
}

/** One member's last 14 days: one column per day, gray history, today in the accent. */
export const ActivitySparkline: React.FC<{ activity: MemberActivity; peak: number }> = ({ activity, peak }) => {
  const HEIGHT = 22;
  return (
    <div
      role="img"
      aria-label={`Active ${activity.activeDays} of ${ACTIVITY_WINDOW_DAYS} days. ${lastActiveLabel(activity.lastActiveAt)}.`}
      className="flex items-end gap-[2px]"
      style={{ height: HEIGHT }}
    >
      {activity.days.map((d) => {
        const h = d.total > 0 ? Math.max(4, Math.round((d.total / Math.max(1, peak)) * HEIGHT)) : 2;
        return (
          <span key={d.key} title={dayTooltip(d)} className="flex h-full w-[6px] items-end cursor-default">
            <span
              className={`block w-full ${
                d.total === 0
                  ? 'bg-zinc-200 dark:bg-zinc-700/70 rounded-[1px]'
                  : d.isToday
                  ? 'bg-indigo-500 dark:bg-indigo-400 rounded-t-[2px]'
                  : 'bg-zinc-400 dark:bg-zinc-500 rounded-t-[2px]'
              }`}
              style={{ height: h }}
            />
          </span>
        );
      })}
    </div>
  );
};

/** Last-active pill: status color always paired with its text label. */
export const LastActiveBadge: React.FC<{ at: Date | null }> = ({ at }) => {
  const n = daysSince(at);
  const tone =
    n === null
      ? 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
      : n <= 1
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
      : n <= 6
      ? 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
      : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300';
  const dot = n === null ? 'bg-zinc-400' : n <= 1 ? 'bg-emerald-500' : n <= 6 ? 'bg-zinc-400' : 'bg-amber-500';
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${tone}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {lastActiveLabel(at)}
    </span>
  );
};

/** Who is active: headline count for the week, today's names, and the team's 14-day trend. */
export const TeamActivityCard: React.FC<{ team: TeamMember[]; index: TeamActivityIndex }> = ({ team, index }) => {
  const now = new Date();
  const activeWeek = team.filter((m) => {
    const n = daysSince(index.byEmail.get(m.email.toLowerCase())?.lastActiveAt || null, now);
    return n !== null && n <= 6;
  });
  const activeToday = team.filter((m) => daysSince(index.byEmail.get(m.email.toLowerCase())?.lastActiveAt || null, now) === 0);
  const quiet = team.length - activeWeek.length;
  const teamPeak = Math.max(1, ...index.teamDays.map((d) => d.total));
  const CHART_H = 64;
  const first = index.teamDays[0];
  const last = index.teamDays[index.teamDays.length - 1];

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 grid grid-cols-1 lg:grid-cols-[minmax(0,280px)_1fr] gap-6">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-indigo-500" />
          <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">Who&apos;s active</h3>
        </div>
        <div>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Active in the last 7 days</span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-white">
              {activeWeek.length}
            </span>
            <span className="text-sm text-zinc-400 tabular-nums">of {team.length} members</span>
          </div>
          {quiet > 0 && (
            <span className="text-[11px] text-amber-700 dark:text-amber-300">
              {plural(quiet, 'member')} quiet for 7+ days
            </span>
          )}
        </div>
        <div className="space-y-1.5">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Active today</span>
          {activeToday.length === 0 ? (
            <p className="text-[11px] text-zinc-400">Nobody has submitted a standup or finished a quest yet today.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {activeToday.slice(0, 6).map((m) => (
                <span
                  key={m.email}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-[11px] font-medium text-emerald-800 dark:text-emerald-300"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {m.name.split(' ')[0]}
                </span>
              ))}
              {activeToday.length > 6 && (
                <span className="text-[11px] text-zinc-400 self-center">+{activeToday.length - 6} more</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Team activity per day · last {ACTIVITY_WINDOW_DAYS} days
          </span>
          <span className="text-[10px] text-zinc-400">standups + quests completed</span>
        </div>
        <div
          role="img"
          aria-label={`Team activity over the last ${ACTIVITY_WINDOW_DAYS} days: ${index.teamDays
            .map((d) => `${d.label} ${d.total}`)
            .join(', ')}`}
          className="flex items-end gap-[2px] border-b border-zinc-200 dark:border-zinc-700"
          style={{ height: CHART_H }}
        >
          {index.teamDays.map((d) => {
            const h = d.total > 0 ? Math.max(4, Math.round((d.total / teamPeak) * (CHART_H - 14))) : 0;
            return (
              <span
                key={d.key}
                title={dayTooltip(d, d.people)}
                className="group relative flex h-full flex-1 items-end justify-center cursor-default"
              >
                {d.total > 0 && (
                  <span className="absolute text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400 opacity-0 group-hover:opacity-100" style={{ bottom: h + 2 }}>
                    {d.total}
                  </span>
                )}
                <span
                  className={`block w-full max-w-[24px] rounded-t-[4px] ${
                    d.isToday ? 'bg-indigo-500 dark:bg-indigo-400' : 'bg-zinc-300 dark:bg-zinc-600 group-hover:bg-zinc-400 dark:group-hover:bg-zinc-500'
                  }`}
                  style={{ height: h }}
                />
              </span>
            );
          })}
        </div>
        <div className="flex justify-between text-[10px] text-zinc-400">
          <span>{first?.label}</span>
          <span>Today</span>
        </div>
        {last && (
          <p className="text-[10px] text-zinc-400">
            Today: {plural(last.standups, 'standup')} · {plural(last.quests, 'quest')} done · {plural(last.people, 'person')} active
          </p>
        )}
      </div>
    </div>
  );
};
