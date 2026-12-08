import { DataService } from './dataService.js';
import { approvedLeaveDays, asIsoDate } from './handoverPlanner.js';
import { fmtDay } from './leaveNotify.js';
import { getWorkspaceTeamDirectory } from './workspaceService.js';

/**
 * The agenda for the next meeting, built from what is actually open: blockers, quests left over from earlier
 * meetings, overdue work, quests waiting for review and attendees who are out. No AI is involved, so every line can
 * be traced to a quest or standup.
 */

export type AgendaKind = 'blocker' | 'standup-blocker' | 'carried-over' | 'overdue' | 'review' | 'out-of-office';

export interface AgendaItem {
  kind: AgendaKind;
  text: string;
  minutes: number;
  refId?: string;
  owner?: string;
}

export interface Agenda {
  date: string;
  durationMinutes: number;
  items: AgendaItem[];
  lines: string[];
  /** Candidates that did not fit in the time available. */
  leftOut: number;
}

const MS_DAY = 86_400_000;
const first = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const taskDay = (deadline: string) => asIsoDate(String(deadline || '').replace(' ', 'T'));
const stamp = (iso: string) => {
  const t = Date.parse(String(iso || '').replace(' ', 'T'));
  return Number.isFinite(t) ? t : Infinity; // a date nobody can read sorts last instead of breaking the order
};
const ageDays = (iso: string, now: Date) => (Number.isFinite(stamp(iso)) ? Math.max(0, Math.floor((now.getTime() - stamp(iso)) / MS_DAY)) : 0);
const byAge = (a: string, b: string) => (stamp(a) === stamp(b) ? 0 : stamp(a) < stamp(b) ? -1 : 1);

export interface AgendaInput {
  orgId: string;
  /** Emails of the people in the meeting; used for who is out and for owner names. */
  attendees?: string[];
  durationMinutes?: number;
  /** YYYY-MM-DD of the meeting. Defaults to today. */
  date?: string;
  now?: Date;
}

export async function buildAgenda(input: AgendaInput): Promise<Agenda> {
  const now = input.now || new Date();
  const date = asIsoDate(input.date) || now.toISOString().slice(0, 10);
  const duration = Math.min(240, Math.max(15, Math.round(input.durationMinutes || 30)));
  const attendees = new Set((input.attendees || []).map((a) => a.toLowerCase()));
  const [tasks, eods, leaves, team] = await Promise.all([
    DataService.getTasks(input.orgId).catch(() => []),
    DataService.getEods(input.orgId).catch(() => []),
    DataService.getLeaves(input.orgId).catch(() => []),
    getWorkspaceTeamDirectory(input.orgId).catch(() => []),
  ]);
  const nameOf = (email: string) => team.find((m) => m.email.toLowerCase() === email.toLowerCase())?.name || '';
  const open = tasks.filter((t) => t.status !== 'Done');
  const used = new Set<string>();
  const items: AgendaItem[] = [];
  const add = (item: AgendaItem, key: string) => {
    if (used.has(key)) return;
    used.add(key);
    items.push(item);
  };

  // Blockers first: anything marked P0 or carrying blocker details, oldest first.
  const blockers = open
    .filter((t) => t.priority === 'P0 - Blocker' || Boolean(t.blockerDetails?.trim()))
    .sort((a, b) => byAge(a.createdAt, b.createdAt));
  for (const t of blockers) {
    const age = ageDays(t.createdAt, now);
    add({ kind: 'blocker', text: `Unblock: ${first(t.title)}${t.blockerDetails ? ` (${first(t.blockerDetails, 70)})` : ''}${age >= 2 ? `, open ${age} days` : ''}`, minutes: 5, refId: t.taskId, owner: t.assigneeEmail || undefined }, t.taskId);
  }

  // Blockers people reported in standups in the last week that nobody has acknowledged.
  for (const e of eods) {
    if (!e.hasBlocker || /acknowledged/i.test(e.reviewStatus || '')) continue;
    const t = Date.parse(e.timestamp);
    if (!Number.isFinite(t) || now.getTime() - t > 7 * MS_DAY || t > now.getTime() + MS_DAY) continue;
    const who = e.internName || nameOf(e.internEmail) || e.internEmail;
    add({ kind: 'standup-blocker', text: `${who}'s standup blocker: ${first(e.blockers || 'not described', 100)}`, minutes: 3, refId: e.updateId, owner: e.internEmail }, `eod:${e.internEmail}:${e.blockers}`);
  }

  // Quests that earlier meetings created and nobody has finished.
  for (const t of open.filter((x) => (x.tags || []).some((g) => g.startsWith('meeting-note:'))).sort((a, b) => byAge(a.createdAt, b.createdAt))) {
    const who = t.assigneeEmail ? nameOf(t.assigneeEmail) || t.assigneeEmail : 'nobody yet';
    add({ kind: 'carried-over', text: `Follow up from the last meeting: ${first(t.title)} (${who})`, minutes: 2, refId: t.taskId, owner: t.assigneeEmail || undefined }, t.taskId);
  }

  // Overdue work.
  for (const t of open.filter((x) => { const d = taskDay(x.deadline); return d && d < date; }).sort((a, b) => (taskDay(a.deadline) || '').localeCompare(taskDay(b.deadline) || ''))) {
    add({ kind: 'overdue', text: `Overdue since ${fmtDay(taskDay(t.deadline) || date)}: ${first(t.title)}`, minutes: 2, refId: t.taskId, owner: t.assigneeEmail || undefined }, t.taskId);
  }

  // Work waiting for someone to review it.
  for (const t of open.filter((x) => x.status === 'In Review')) {
    add({ kind: 'review', text: `Waiting for review: ${first(t.title)}`, minutes: 2, refId: t.taskId, owner: t.assigneeEmail || undefined }, t.taskId);
  }

  // Who is away that day, so nobody plans around them.
  for (const email of attendees) {
    if (approvedLeaveDays(leaves, email).has(date)) add({ kind: 'out-of-office', text: `${nameOf(email) || email} is out of office on ${fmtDay(date)}: plan around them`, minutes: 1, owner: email }, `ooo:${email}`);
  }

  // Fit into the meeting, leaving a fifth for discussion and new items. Blockers always come first.
  let budget = Math.floor(duration * 0.8);
  const fitted: AgendaItem[] = [];
  let leftOut = 0;
  for (const item of items) {
    // In priority order and no skipping ahead: a small item never takes the place of a blocker that did not fit.
    if (leftOut === 0 && item.minutes <= budget) {
      fitted.push(item);
      budget -= item.minutes;
    } else leftOut += 1;
  }
  const lines = fitted.map((i, n) => `${n + 1}. ${i.text} (${i.minutes} min)`);
  if (leftOut) lines.push(`Not on the list for lack of time: ${leftOut} more open item${leftOut === 1 ? '' : 's'}.`);
  return { date, durationMinutes: duration, items: fitted, lines, leftOut };
}
