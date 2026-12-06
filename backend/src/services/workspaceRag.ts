import { ActivityLedger } from './activityLedger.js';
import { DataService } from './dataService.js';
import { getAllWorkspaceDirectoryEntries, getWorkspaceName } from './workspaceService.js';

/**
 * Retrieval over one workspace's own records, so a mail can only state what QuestO actually holds.
 *
 * Corpus: tasks, standups, meetings, leaves (type, dates and status; never the reason), GitHub/Slack activity,
 * plus computed snapshots (workspace totals, one per person named in the request). Every text carries absolute
 * dates (YYYY-MM-DD) so the grounding check can match them.
 *
 * Chunking: one record = one chunk; long free text (task descriptions, standup notes) is split on sentence
 * boundaries into ~700-character windows with ~120 characters of overlap, each window repeating the record's
 * header line so it still says whose and which record it is.
 *
 * Ranking: BM25 (k1 1.2, b 0.75) over stemmed terms, ×1.8 for records about a person named in the request,
 * a mild recency lift, and a hard date filter when the request names a period ("this week", "last 10 days").
 * Lexical on purpose: deterministic, explainable, and needs no embedding provider (Groq has none).
 */

export type RagKind = 'task' | 'standup' | 'meeting' | 'leave' | 'activity' | 'snapshot' | 'person';

export interface RagDoc {
  id: string;
  kind: RagKind;
  title: string;
  text: string;
  /** Dates the record is about, YYYY-MM-DD. */
  dates: string[];
  /** Still current whatever the period asked for (open tasks, snapshots). */
  current: boolean;
  people: string[];
  url?: string;
}

export interface RagHit extends RagDoc {
  ref: string;
  score: number;
}

export interface RagWindow {
  from: string;
  to: string;
  label: string;
}

export interface RagResult {
  hits: RagHit[];
  window?: RagWindow;
  mentioned: Array<{ name: string; email: string; role: string }>;
  corpusSize: number;
}

const DAY = 86_400_000;
const ymd = (d: Date | string | number) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 10);
};
const hm = (d: string) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : `${t.toISOString().slice(11, 16)} UTC`;
};

/* ─── Chunking ───────────────────────────────────────────────── */

export function chunkRecord(header: string, body: string, maxChars = 700, overlapChars = 120): string[] {
  const clean = body.replace(/\s+/g, ' ').trim();
  if (!clean) return [header];
  if (header.length + clean.length + 1 <= maxChars) return [`${header}\n${clean}`];
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) || [clean];
  const room = Math.max(200, maxChars - header.length - 1);
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && cur.length + s.length > room) {
      chunks.push(cur.trim());
      const tail = cur.slice(-overlapChars);
      cur = tail.slice(tail.indexOf(' ') + 1);
    }
    if (s.length > room) {
      for (let i = 0; i < s.length; i += room - overlapChars) chunks.push(s.slice(i, i + room).trim());
      cur = '';
      continue;
    }
    cur += s;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.map((c) => `${header}\n${c}`);
}

/* ─── Tokens ─────────────────────────────────────────────────── */

const STOP = new Set(
  'a an and are as at be been but by can could did do does for from had has have he her him his how i if in into is it its me my of on or our please she so that the their them then there these they this to us was we were what when which who will with would you your about also any just mail email send write tell let know update team regarding dear hi hello thanks thank regards kind'.split(' ')
);

export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .map((w) => w.replace(/'s$/, ''))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 5 && w.endsWith('ing') ? w.slice(0, -3) : w.length > 4 && w.endsWith('ed') ? w.slice(0, -2) : w.length > 3 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
}

/* ─── Period in the request ──────────────────────────────────── */

export function parseWindow(query: string, now: Date): RagWindow | undefined {
  const q = query.toLowerCase();
  const day = (offset: number) => ymd(now.getTime() + offset * DAY);
  const dow = (now.getUTCDay() + 6) % 7; // Monday = 0
  const n = q.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/);
  if (n) return { from: day(-Number(n[1])), to: day(0), label: `the last ${n[1]} days` };
  if (/\btoday\b/.test(q)) return { from: day(0), to: day(0), label: 'today' };
  if (/\byesterday\b/.test(q)) return { from: day(-1), to: day(-1), label: 'yesterday' };
  if (/\blast\s+week\b/.test(q)) return { from: day(-dow - 7), to: day(-dow - 1), label: 'last week' };
  if (/\b(this|current)\s+week\b|\bweekly\b/.test(q)) return { from: day(-dow), to: day(0), label: 'this week' };
  if (/\b(this|current)\s+month\b|\bmonthly\b/.test(q)) return { from: `${ymd(now).slice(0, 8)}01`, to: day(0), label: 'this month' };
  if (/\blast\s+month\b/.test(q)) {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { from: ymd(first), to: ymd(last), label: 'last month' };
  }
  if (/\bsprint\b/.test(q)) return { from: day(-14), to: day(0), label: 'the last 14 days' };
  return undefined;
}

const inWindow = (doc: RagDoc, w?: RagWindow) => !w || doc.current || doc.dates.some((d) => d >= w.from && d <= w.to);

/* ─── Corpus ─────────────────────────────────────────────────── */

type Records = {
  tasks: Awaited<ReturnType<typeof DataService.getTasks>>;
  eods: Awaited<ReturnType<typeof DataService.getEods>>;
  meetings: Awaited<ReturnType<typeof DataService.getMeetings>>;
  leaves: Awaited<ReturnType<typeof DataService.getLeaves>>;
};

export async function buildCorpus(
  orgId: string,
  now: Date
): Promise<{ docs: RagDoc[]; directory: Array<{ name: string; email: string; role: string }>; records: Records }> {
  const [tasks, eods, meetings, leaves] = await Promise.all([
    DataService.getTasks(orgId),
    DataService.getEods(orgId),
    DataService.getMeetings(orgId),
    DataService.getLeaves(orgId),
  ]);
  const directory = getAllWorkspaceDirectoryEntries(orgId);
  const nameOf = (email?: string) => directory.find((d) => d.email.toLowerCase() === String(email || '').toLowerCase())?.name;
  const docs: RagDoc[] = [];
  const push = (base: Omit<RagDoc, 'id' | 'text'>, idBase: string, header: string, body = '') => {
    chunkRecord(header, body).forEach((text, i) => docs.push({ ...base, id: `${idBase}#${i}`, text }));
  };

  for (const t of tasks) {
    const parts = [
      `status ${t.status}`,
      `priority ${t.priority}`,
      `assigned to ${t.assignee || nameOf(t.assigneeEmail) || 'nobody'}${t.assigneeEmail ? ` (${t.assigneeEmail})` : ''}`,
      t.createdAt && `created ${ymd(t.createdAt)}`,
      t.deadline && `deadline ${ymd(t.deadline)}`,
      t.completedAt && `completed ${ymd(t.completedAt)}`,
      t.repo && `repository ${t.repo}`,
      t.tags?.length && `tags ${t.tags.join(', ')}`,
    ].filter(Boolean);
    const header = `Task "${t.title}": ${parts.join('; ')}.${t.blockerDetails ? ` Blocker: ${t.blockerDetails}.` : ''}`;
    push(
      { kind: 'task', title: t.title, dates: [t.createdAt, t.deadline, t.completedAt].map((d) => ymd(d || '')).filter(Boolean), current: t.status !== 'Done', people: [t.assigneeEmail].filter(Boolean).map((e) => e.toLowerCase()) },
      `task:${t.taskId}`,
      header,
      t.description || ''
    );
  }

  for (const e of eods) {
    const date = ymd(e.timestamp);
    const header = `Standup from ${e.internName || nameOf(e.internEmail) || e.internEmail} on ${date}${e.hasBlocker ? ' (reported a blocker)' : ''}; review status ${e.reviewStatus || 'Pending'}.`;
    const body = [
      e.doneYesterday && `Done: ${e.doneYesterday}`,
      e.plannedToday && `Planned: ${e.plannedToday}`,
      e.blockers && e.hasBlocker && `Blockers: ${e.blockers}`,
      e.ctoFeedback && `Feedback from reviewer: ${e.ctoFeedback}`,
    ].filter(Boolean).map((s) => (/[.!?]$/.test(String(s)) ? s : `${s}.`)).join(' ');
    push({ kind: 'standup', title: `Standup ${e.internName || e.internEmail} ${date}`, dates: [date], current: false, people: [e.internEmail.toLowerCase()] }, `standup:${e.updateId}`, header, body);
  }

  for (const m of meetings) {
    const date = ymd(m.scheduledAt);
    const who = m.attendees.map((a) => nameOf(a) || a).join(', ');
    const header = `Meeting "${m.title}" (${m.type}) on ${date} at ${hm(m.scheduledAt)}, ${m.duration} minutes, status ${m.status}. Organised by ${nameOf(m.createdBy) || m.createdBy}. Attendees: ${who || 'none listed'}.`;
    push(
      { kind: 'meeting', title: m.title, dates: [date], current: m.status === 'Scheduled' && date >= ymd(now), people: [m.createdBy, ...m.attendees].map((a) => String(a).toLowerCase()) },
      `meeting:${m.meetingId}`,
      header,
      m.agenda?.length ? `Agenda: ${m.agenda.join('; ')}.` : ''
    );
  }

  for (const l of leaves) {
    const dates: string[] = [];
    for (let t = new Date(l.startDate).getTime(); t <= new Date(l.endDate).getTime() && dates.length < 60; t += DAY) dates.push(ymd(t));
    push(
      { kind: 'leave', title: `${l.employeeName} leave`, dates, current: l.status === 'Pending', people: [l.employeeEmail.toLowerCase()] },
      `leave:${l.leaveId}`,
      `${l.employeeName} — ${l.leaveType} leave from ${ymd(l.startDate)} to ${ymd(l.endDate)} (${l.daysCount} day${l.daysCount === 1 ? '' : 's'}), status ${l.status}.`
    );
  }

  const verbs: Record<string, string> = {
    push: 'pushed commits', pr_opened: 'opened pull request', pr_merged: 'merged pull request', pr_review: 'reviewed pull request',
    issue_opened: 'opened issue', issue_closed: 'closed issue', slack_backlog: 'raised in Slack', slack_blocker: 'reported a blocker in Slack', slack_message: 'posted in Slack',
  };
  for (const a of ActivityLedger.list(orgId, now.getTime() - 90 * DAY)) {
    const who = nameOf(a.actorEmail) || a.actorLogin || a.actorEmail || 'someone';
    const date = ymd(a.at);
    const count = a.kind === 'push' && a.count ? ` (${a.count} commit${a.count === 1 ? '' : 's'})` : '';
    push(
      { kind: 'activity', title: a.title, dates: [date], current: false, people: [a.actorEmail].filter(Boolean).map((e) => String(e).toLowerCase()), url: a.url },
      `activity:${a.id}`,
      `${a.source === 'github' ? 'GitHub' : 'Slack'} on ${date}: ${who} ${verbs[a.kind] || a.kind}${count}: "${a.title}".`
    );
  }

  return { docs, directory, records: { tasks, eods, meetings, leaves } };
}

/* ─── Snapshots (computed, so their numbers are exact) ──────── */

function snapshotDocs(orgId: string, now: Date, window: RagWindow | undefined, mentioned: RagResult['mentioned'], records: Records): RagDoc[] {
  const { tasks, eods, meetings, leaves } = records;
  const w = window || { from: ymd(now.getTime() - 6 * DAY), to: ymd(now), label: 'the last 7 days' };
  const within = (d?: string) => Boolean(d) && ymd(d!) >= w.from && ymd(d!) <= w.to;
  const today = ymd(now);
  const count = (status: string) => tasks.filter((t) => t.status === status).length;
  const open = tasks.filter((t) => t.status !== 'Done');
  const overdue = open.filter((t) => t.deadline && ymd(t.deadline) < today);
  const blocked = open.filter((t) => t.blockerDetails || t.priority === 'P0 - Blocker');
  const doneIn = tasks.filter((t) => t.status === 'Done' && within(t.completedAt));
  const standupsIn = eods.filter((e) => within(e.timestamp));
  const blockersIn = standupsIn.filter((e) => e.hasBlocker);
  const people = new Set(standupsIn.map((e) => e.internEmail.toLowerCase()));
  const upcoming = meetings.filter((m) => m.status === 'Scheduled' && ymd(m.scheduledAt) >= today);
  const pending = leaves.filter((l) => l.status === 'Pending');

  const docs: RagDoc[] = [
    {
      id: 'snapshot:workspace',
      kind: 'snapshot',
      title: `${getWorkspaceName(orgId)} snapshot`,
      current: true,
      dates: [today, w.from, w.to],
      people: [],
      text:
        `Workspace ${getWorkspaceName(orgId)} as of ${today}: ${open.length} open tasks (${count('Backlog')} Backlog, ${count('Ready')} Ready, ${count('In Progress')} In Progress, ${count('In Review')} In Review), ` +
        `${count('Done')} Done in total, ${overdue.length} open tasks past their deadline, ${blocked.length} open tasks marked as blocked or P0. ` +
        `From ${w.from} to ${w.to} (${w.label}): ${doneIn.length} tasks completed, ${standupsIn.length} standups from ${people.size} people, ${blockersIn.length} standups reported a blocker. ` +
        `${upcoming.length} meetings scheduled from today on. ${pending.length} leave requests pending.`,
    },
  ];

  for (const p of mentioned) {
    const email = p.email.toLowerCase();
    const mine = tasks.filter((t) => t.assigneeEmail?.toLowerCase() === email);
    const mineOpen = mine.filter((t) => t.status !== 'Done');
    const mineDone = mine.filter((t) => t.status === 'Done' && within(t.completedAt));
    const ups = eods.filter((e) => e.internEmail.toLowerCase() === email).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const upsIn = ups.filter((e) => within(e.timestamp));
    const onLeave = leaves.find((l) => l.employeeEmail.toLowerCase() === email && l.status === 'Approved' && ymd(l.startDate) <= today && ymd(l.endDate) >= today);
    const list = (ts: typeof tasks) => ts.slice(0, 8).map((t) => `"${t.title}" (${t.status}${t.deadline ? `, deadline ${ymd(t.deadline)}` : ''})`).join(', ');
    docs.push({
      id: `person:${email}`,
      kind: 'person',
      title: p.name,
      current: true,
      dates: [today, w.from, w.to],
      people: [email],
      text:
        `${p.name} (${p.role}, ${p.email}) as of ${today}: ${mineOpen.length} open tasks${mineOpen.length ? `: ${list(mineOpen)}` : ''}. ` +
        `From ${w.from} to ${w.to}: ${mineDone.length} tasks completed${mineDone.length ? `: ${list(mineDone)}` : ''}; ${upsIn.length} standups submitted${upsIn.some((e) => e.hasBlocker) ? ', at least one reporting a blocker' : ''}. ` +
        `Last standup: ${ups[0] ? ymd(ups[0].timestamp) : 'none on record'}.${onLeave ? ` On approved ${onLeave.leaveType} leave until ${ymd(onLeave.endDate)}.` : ''}`,
    });
  }
  return docs;
}

/* ─── Retrieval ──────────────────────────────────────────────── */

export function findMentioned(query: string, directory: Array<{ name: string; email: string; role: string }>): RagResult['mentioned'] {
  const found = new Map<string, { name: string; email: string; role: string }>();
  for (const person of directory) {
    if (!person.name) continue;
    const full = person.name.trim();
    const first = full.split(/\s+/)[0];
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b(${esc(full)}${first.length >= 3 && first !== full ? `|${esc(first)}` : ''}|${esc(person.email)})\\b`, 'i');
    if (re.test(query)) found.set(person.email.toLowerCase(), person);
  }
  return Array.from(found.values());
}

export function rank(docs: RagDoc[], query: string, opts: { now: Date; window?: RagWindow; people: string[]; k: number }): Array<RagDoc & { score: number }> {
  const q = Array.from(new Set(terms(query)));
  const pool = docs.filter((d) => inWindow(d, opts.window));
  if (pool.length === 0) return [];
  const toks = pool.map((d) => terms(d.text));
  const avg = toks.reduce((n, t) => n + t.length, 0) / pool.length;
  const df = new Map<string, number>();
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) || 0) + 1);
  const today = opts.now.getTime();
  return pool
    .map((doc, i) => {
      const tf = new Map<string, number>();
      for (const w of toks[i]) tf.set(w, (tf.get(w) || 0) + 1);
      let score = 0;
      for (const w of q) {
        const f = tf.get(w) || 0;
        if (!f) continue;
        const idf = Math.log(1 + (pool.length - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5));
        score += idf * ((f * 2.2) / (f + 1.2 * (1 - 0.75 + (0.75 * toks[i].length) / avg)));
      }
      const aboutPerson = doc.people.some((p) => opts.people.includes(p));
      if (aboutPerson) score = (score || 0.5) * 1.8;
      const newest = doc.dates.length ? Math.max(...doc.dates.map((d) => new Date(d).getTime())) : 0;
      if (newest) score *= 1 + 0.4 * Math.exp(-Math.max(0, today - newest) / (14 * DAY));
      return { ...doc, score: Math.round(score * 1000) / 1000 };
    })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.k);
}

/** Top sources for a mail request. Snapshots for the workspace and every named person always come first. */
export async function retrieveForMail(orgId: string, query: string, opts: { now?: Date; k?: number; extraPeople?: string[] } = {}): Promise<RagResult> {
  const now = opts.now || new Date();
  const k = opts.k || 12;
  const { docs, directory, records } = await buildCorpus(orgId, now);
  const window = parseWindow(query, now);
  const mentioned = findMentioned(query, directory);
  const people = Array.from(new Set([...mentioned.map((m) => m.email.toLowerCase()), ...(opts.extraPeople || [])]));
  const pinned = snapshotDocs(orgId, now, window, mentioned, records);
  const ranked = rank(docs, query, { now, window, people, k: Math.max(0, k - pinned.length) });
  const hits = [...pinned.map((d) => ({ ...d, score: 0 })), ...ranked].map((d, i) => ({ ...d, ref: `S${i + 1}` }));
  return { hits, window, mentioned, corpusSize: docs.length };
}
