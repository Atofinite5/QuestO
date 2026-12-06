import { store } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { ActivityLedger } from './activityLedger.js';
import { getWorkspaceName, getWorkspaceTeamDirectory } from './workspaceService.js';
import { HrMailStore } from './hrMailStore.js';
import { SlackService } from './slackService.js';

/**
 * Company Pulse: whole-company progress (every department, every role) from data QuestO already records:
 * quests, standups, blockers, leaves, hiring, and GitHub/Slack activity. The forecast is a least-squares
 * trend with a 95% band and a walk-forward backtest, so the page can say how often it was right.
 */

const DAY = 86_400_000;
const WEEKS = 12;
const HORIZON = 4;

export type Department = 'Leadership & People' | 'Engineering' | 'Marketing' | 'Operations & Other';

export function departmentOf(role?: string): Department {
  const r = String(role || '').toUpperCase();
  if (['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR'].includes(r)) return 'Leadership & People';
  if (['DEVELOPER', 'ENGINEER', 'INTERN', 'TEAM_LEAD', 'TRIAL_CANDIDATE'].includes(r)) return 'Engineering';
  if (r === 'MARKETER') return 'Marketing';
  return 'Operations & Other';
}

/** Timestamps without a zone are stored in UTC ("2026-12-06 10:00:00"). */
function stamp(value?: string): number {
  const raw = String(value || '').trim();
  if (!raw) return NaN;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : Date.parse(raw);
}

interface WeekBucket {
  start: string;
  end: string;
  completed: number;
  created: number;
  standups: number;
  blockers: number;
  onTime: number;
  dated: number;
  commits: number;
  prsMerged: number;
  slackItems: number;
  activeMembers: number;
  healthScore: number | null;
}

export interface ForecastPoint {
  weekStart: string;
  value: number;
  low: number;
  high: number;
}

export interface SeriesForecast {
  metric: string;
  label: string;
  unit: string;
  history: Array<{ weekStart: string; value: number | null }>;
  direction: 'up' | 'down' | 'steady' | 'insufficient';
  confidence: 'high' | 'medium' | 'low' | 'none';
  changeOverHorizon: number;
  slopePerWeek: number;
  r2: number;
  points: ForecastPoint[];
  backtest: { weeksTested: number; meanAbsError: number | null; withinBand: number | null };
  explanation: string;
}

/** Two-sided 95% Student-t critical values by degrees of freedom. */
function tCrit(df: number): number {
  const table: Record<number, number> = { 1: 12.71, 2: 4.3, 3: 3.18, 4: 2.78, 5: 2.57, 6: 2.45, 7: 2.36, 8: 2.31, 9: 2.26, 10: 2.23 };
  return table[df] ?? 2.0;
}

interface Fit {
  n: number;
  a: number;
  b: number;
  s: number;
  sxx: number;
  xbar: number;
  r2: number;
  seB: number;
}

function fitLine(points: Array<{ x: number; y: number }>): Fit | null {
  const n = points.length;
  if (n < 3) return null;
  const xbar = points.reduce((acc, p) => acc + p.x, 0) / n;
  const ybar = points.reduce((acc, p) => acc + p.y, 0) / n;
  const sxx = points.reduce((acc, p) => acc + (p.x - xbar) ** 2, 0);
  if (sxx === 0) return null;
  const sxy = points.reduce((acc, p) => acc + (p.x - xbar) * (p.y - ybar), 0);
  const b = sxy / sxx;
  const a = ybar - b * xbar;
  const ssr = points.reduce((acc, p) => acc + (p.y - (a + b * p.x)) ** 2, 0);
  const sst = points.reduce((acc, p) => acc + (p.y - ybar) ** 2, 0);
  const s = n > 2 ? Math.sqrt(ssr / (n - 2)) : 0;
  return { n, a, b, s, sxx, xbar, r2: sst > 0 ? 1 - ssr / sst : 0, seB: s / Math.sqrt(sxx) };
}

function band(fit: Fit, x: number): number {
  return tCrit(fit.n - 2) * fit.s * Math.sqrt(1 + 1 / fit.n + (x - fit.xbar) ** 2 / fit.sxx);
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function forecastSeries(opts: {
  metric: string;
  label: string;
  unit: string;
  weeks: WeekBucket[];
  pick: (w: WeekBucket) => number | null;
  min?: number;
  max?: number;
  /** Smallest change over the horizon worth calling a direction (absolute units). */
  minMove: number;
}): SeriesForecast {
  const { weeks } = opts;
  const clamp = (v: number) => Math.min(opts.max ?? Infinity, Math.max(opts.min ?? 0, v));
  const history = weeks.map((w) => ({ weekStart: w.start, value: opts.pick(w) }));
  const usable = history.map((h, x) => ({ x, y: h.value })).filter((p): p is { x: number; y: number } => p.y !== null);
  const recent = usable.slice(-8);
  const fit = recent.length >= 4 ? fitLine(recent) : null;

  // Walk-forward backtest: predict each of the last weeks from only the weeks before it.
  let tested = 0;
  let absErr = 0;
  let inside = 0;
  for (let i = Math.max(4, usable.length - 6); i < usable.length; i += 1) {
    const train = usable.slice(Math.max(0, i - 8), i);
    const f = train.length >= 4 ? fitLine(train) : null;
    if (!f) continue;
    const x = usable[i].x;
    const pred = clamp(f.a + f.b * x);
    tested += 1;
    absErr += Math.abs(pred - usable[i].y);
    if (Math.abs(pred - usable[i].y) <= band(f, x)) inside += 1;
  }
  const backtest = {
    weeksTested: tested,
    meanAbsError: tested ? round1(absErr / tested) : null,
    withinBand: tested ? Math.round((inside / tested) * 100) : null,
  };

  if (!fit) {
    return {
      metric: opts.metric,
      label: opts.label,
      unit: opts.unit,
      history,
      direction: 'insufficient',
      confidence: 'none',
      changeOverHorizon: 0,
      slopePerWeek: 0,
      r2: 0,
      points: [],
      backtest,
      explanation: `Needs at least 4 weeks with activity to forecast; ${usable.length} so far.`,
    };
  }

  const lastX = WEEKS - 1;
  const lastStart = stamp(weeks[weeks.length - 1].start);
  const points: ForecastPoint[] = [];
  for (let h = 1; h <= HORIZON; h += 1) {
    const x = lastX + h;
    const value = fit.a + fit.b * x;
    const half = band(fit, x);
    points.push({
      weekStart: new Date(lastStart + h * 7 * DAY).toISOString(),
      value: round1(clamp(value)),
      low: round1(clamp(value - half)),
      high: round1(clamp(value + half)),
    });
  }
  const change = fit.b * HORIZON;
  const significant = Math.abs(fit.b) > tCrit(fit.n - 2) * fit.seB;
  const direction: SeriesForecast['direction'] =
    !significant || Math.abs(change) < opts.minMove ? 'steady' : change > 0 ? 'up' : 'down';
  const confidence: SeriesForecast['confidence'] =
    significant && fit.r2 >= 0.6 && fit.n >= 6 ? 'high' : significant ? 'medium' : 'low';
  const changeText = `${change >= 0 ? '+' : ''}${round1(change)}${opts.unit === 'pts' ? ' pts' : ''}`;
  const explanation =
    direction === 'steady'
      ? `No clear trend: week-to-week swings are larger than the movement (fit on ${fit.n} weeks).`
      : `Trending ${direction}: about ${changeText} over the next ${HORIZON} weeks if the last ${fit.n} weeks continue.`;
  return {
    metric: opts.metric,
    label: opts.label,
    unit: opts.unit,
    history,
    direction,
    confidence,
    changeOverHorizon: round1(change),
    slopePerWeek: round1(fit.b),
    r2: Math.round(fit.r2 * 100) / 100,
    points,
    backtest,
    explanation,
  };
}

function healthOf(w: Omit<WeekBucket, 'healthScore'>, headcount: number): number | null {
  const parts: Array<[number, number]> = [];
  if (headcount > 0) parts.push([0.35, Math.min(1, w.activeMembers / headcount)]);
  if (w.created + w.completed > 0) parts.push([0.25, Math.min(1, w.completed / Math.max(1, w.created))]);
  if (w.dated > 0) parts.push([0.2, w.onTime / w.dated]);
  if (w.activeMembers > 0 || w.blockers > 0) parts.push([0.2, 1 - Math.min(1, w.blockers / Math.max(1, w.activeMembers))]);
  const hasActivity = w.activeMembers + w.completed + w.created + w.standups > 0;
  if (!hasActivity || parts.length === 0) return null;
  const weight = parts.reduce((acc, [wt]) => acc + wt, 0);
  return Math.round((parts.reduce((acc, [wt, v]) => acc + wt * v, 0) / weight) * 100);
}

/** Pulse for one workspace, or for it plus connected workspaces when `partnerIds` is given. */
export async function buildCompanyPulse(orgId: string, partnerIds: string[] = []) {
  const now = Date.now();
  const start = now - WEEKS * 7 * DAY;
  const orgIds = [orgId, ...partnerIds.filter((id) => id !== orgId)];
  const each = await Promise.all(
    orgIds.map(async (id) => {
      const [members, t, e, l, a, m] = await Promise.all([
        getWorkspaceTeamDirectory(id),
        DataService.getTasks(id),
        DataService.getEods(id),
        DataService.getLeaves(id),
        DataService.getApplicants(id),
        DataService.getMeetings(id),
      ]);
      return { id, members, t, e, l, a, m };
    })
  );
  const workspaceOf = new Map<string, string>();
  const team: Awaited<ReturnType<typeof getWorkspaceTeamDirectory>> = [];
  for (const part of each) {
    for (const member of part.members) {
      const key = member.email.toLowerCase();
      if (workspaceOf.has(key)) continue;
      workspaceOf.set(key, getWorkspaceName(part.id));
      team.push(member);
    }
  }
  const tasks = each.flatMap((p) => p.t);
  const eods = each.flatMap((p) => p.e);
  const leaves = each.flatMap((p) => p.l);
  const applicants = each.flatMap((p) => p.a);
  const meetings = each.flatMap((p) => p.m);
  const ledger = orgIds.flatMap((id) => ActivityLedger.list(id, start));
  const roster = new Map(team.map((m) => [m.email.toLowerCase(), m]));
  const headcount = roster.size;
  const weekIndex = (t: number) => (Number.isFinite(t) && t >= start && t < now ? Math.floor((t - start) / (7 * DAY)) : -1);

  const buckets = Array.from({ length: WEEKS }, (_, k) => ({
    start: new Date(start + k * 7 * DAY).toISOString(),
    end: new Date(start + (k + 1) * 7 * DAY).toISOString(),
    completed: 0,
    created: 0,
    standups: 0,
    blockers: 0,
    onTime: 0,
    dated: 0,
    commits: 0,
    prsMerged: 0,
    slackItems: 0,
    active: new Set<string>(),
  }));

  // Per-person weekly contributions, for the people table.
  const personWeeks = new Map<string, number[]>();
  const lastSeen = new Map<string, number>();
  const credit = (email: string | undefined, t: number, amount = 1) => {
    const key = String(email || '').toLowerCase();
    const k = weekIndex(t);
    if (!key || !roster.has(key)) return;
    if (!lastSeen.has(key) || (lastSeen.get(key) as number) < t) lastSeen.set(key, t);
    if (k < 0) return;
    buckets[k].active.add(key);
    const row = personWeeks.get(key) || Array(WEEKS).fill(0);
    row[k] += amount;
    personWeeks.set(key, row);
  };

  for (const t of tasks) {
    const created = stamp(t.createdAt);
    const kc = weekIndex(created);
    if (kc >= 0) {
      buckets[kc].created += 1;
      if (t.priority === 'P0 - Blocker') buckets[kc].blockers += 1;
    }
    if (t.status === 'Done') {
      const done = stamp(t.completedAt);
      const kd = weekIndex(done);
      if (kd >= 0) {
        buckets[kd].completed += 1;
        const due = stamp(t.deadline && t.deadline.length <= 10 ? `${t.deadline} 23:59:59` : t.deadline);
        if (Number.isFinite(due)) {
          buckets[kd].dated += 1;
          if (done <= due) buckets[kd].onTime += 1;
        }
      }
      credit(t.assigneeEmail, done);
    }
  }
  for (const e of eods) {
    const t = stamp(e.timestamp);
    const k = weekIndex(t);
    if (k >= 0) {
      buckets[k].standups += 1;
      if (e.hasBlocker) buckets[k].blockers += 1;
    }
    credit(e.internEmail, t);
  }
  for (const a of ledger) {
    const t = stamp(a.at);
    const k = weekIndex(t);
    if (k >= 0) {
      if (a.kind === 'push') buckets[k].commits += a.count || 1;
      if (a.kind === 'pr_merged') buckets[k].prsMerged += 1;
      if (a.source === 'slack' && a.kind !== 'slack_message') buckets[k].slackItems += 1;
    }
    credit(a.actorEmail, t, a.kind === 'push' ? Math.min(3, a.count || 1) : 1);
  }
  // Leadership work counts too: meetings they run and emails they send from HR Mail.
  for (const m of meetings) credit(m.createdBy, stamp(m.scheduledAt));
  for (const mail of orgIds.flatMap((id) => HrMailStore.list(id))) if (mail.status === 'sent') credit(mail.fromEmail, stamp(mail.sentAt));

  const weeks: WeekBucket[] = buckets.map(({ active, ...w }) => {
    const base = { ...w, activeMembers: active.size };
    return { ...base, healthScore: healthOf(base, headcount) };
  });

  const health = forecastSeries({ metric: 'health', label: 'Company health', unit: 'pts', weeks, pick: (w) => w.healthScore, min: 0, max: 100, minMove: 3 });
  const throughput = forecastSeries({
    metric: 'completed',
    label: 'Quests completed per week',
    unit: 'quests',
    weeks,
    pick: (w) => (w.completed + w.created + w.standups + w.activeMembers > 0 ? w.completed : null),
    minMove: 1,
  });
  const participation = forecastSeries({
    metric: 'active',
    label: 'Active people per week',
    unit: 'people',
    weeks,
    pick: (w) => (headcount > 0 ? w.activeMembers : null),
    max: headcount || undefined,
    minMove: 1,
  });

  // 4-week vs previous 4-week comparisons.
  const sum = (from: number, to: number, f: (w: WeekBucket) => number) => weeks.slice(from, to).reduce((acc, w) => acc + f(w), 0);
  const cmp = (f: (w: WeekBucket) => number) => ({ current: sum(WEEKS - 4, WEEKS, f), previous: sum(WEEKS - 8, WEEKS - 4, f) });

  // Departments and people.
  const d28 = now - 28 * DAY;
  const d56 = now - 56 * DAY;
  const d14 = now - 14 * DAY;
  const depts = new Map<Department, { headcount: number; active14: number; current: number; previous: number; openBlockers: number; people: string[] }>();
  const people = team.map((m) => {
    const key = m.email.toLowerCase();
    const row = personWeeks.get(key) || Array(WEEKS).fill(0);
    const current = row.slice(WEEKS - 4).reduce((a, b) => a + b, 0);
    const previous = row.slice(WEEKS - 8, WEEKS - 4).reduce((a, b) => a + b, 0);
    const seen = lastSeen.get(key);
    const quiet = !seen || seen < d14;
    const trend: 'rising' | 'steady' | 'slipping' | 'quiet' = quiet
      ? 'quiet'
      : current >= previous * 1.25 && current - previous >= 2
      ? 'rising'
      : current <= previous * 0.75 && previous - current >= 2
      ? 'slipping'
      : 'steady';
    const dept = departmentOf(m.role);
    const d = depts.get(dept) || { headcount: 0, active14: 0, current: 0, previous: 0, openBlockers: 0, people: [] };
    d.headcount += 1;
    if (!quiet) d.active14 += 1;
    d.current += current;
    d.previous += previous;
    d.people.push(key);
    depts.set(dept, d);
    return {
      email: m.email,
      name: m.name,
      role: m.role,
      department: dept,
      weekly: row,
      current,
      previous,
      lastActiveAt: seen ? new Date(seen).toISOString() : null,
      trend,
      onLeave: m.status === 'On Leave',
      workspaceName: workspaceOf.get(key) || '',
    };
  });

  const openTasks = tasks.filter((t) => t.status !== 'Done');
  const openBlockers = openTasks.filter((t) => t.priority === 'P0 - Blocker');
  for (const t of openBlockers) {
    const dept = departmentOf(roster.get(String(t.assigneeEmail || '').toLowerCase())?.role);
    const d = depts.get(dept);
    if (d) d.openBlockers += 1;
  }
  const overdue = openTasks.filter((t) => {
    const due = stamp(t.deadline && t.deadline.length <= 10 ? `${t.deadline} 23:59:59` : t.deadline);
    return Number.isFinite(due) && due < now;
  });
  const oldestBlockerDays = openBlockers.length
    ? Math.floor((now - Math.min(...openBlockers.map((t) => stamp(t.createdAt)).filter(Number.isFinite))) / DAY)
    : 0;

  const departments = (['Leadership & People', 'Engineering', 'Marketing', 'Operations & Other'] as Department[])
    .filter((name) => depts.has(name))
    .map((name) => {
      const d = depts.get(name)!;
      const changePct = d.previous > 0 ? Math.round(((d.current - d.previous) / d.previous) * 100) : null;
      return { name, headcount: d.headcount, active14: d.active14, current: d.current, previous: d.previous, changePct, openBlockers: d.openBlockers };
    });

  const completedCmp = cmp((w) => w.completed);
  const activeNow = weeks[WEEKS - 1].activeMembers;
  const quietPeople = people.filter((p) => p.trend === 'quiet' && !p.onLeave);
  const slipping = people.filter((p) => p.trend === 'slipping');
  const datedCmp = cmp((w) => w.dated);
  const onTimeCmp = cmp((w) => w.onTime);
  const onTimeRate = datedCmp.current > 0 ? Math.round((onTimeCmp.current / datedCmp.current) * 100) : null;
  const leaveDays28 = leaves
    .filter((l) => l.status === 'Approved' && stamp(l.startDate) >= d28 && stamp(l.startDate) <= now)
    .reduce((acc, l) => acc + (Number(l.daysCount) || 0), 0);
  const applicants28 = applicants.filter((a) => stamp(a.timestamp) >= d28).length;
  const applicantsPrev = applicants.filter((a) => stamp(a.timestamp) >= d56 && stamp(a.timestamp) < d28).length;

  const signals: Array<{ tone: 'good' | 'watch' | 'risk'; text: string }> = [];
  const pct = (c: number, p: number) => (p > 0 ? Math.round(((c - p) / p) * 100) : null);
  const completedPct = pct(completedCmp.current, completedCmp.previous);
  if (completedPct !== null && Math.abs(completedPct) >= 10) {
    signals.push({
      tone: completedPct > 0 ? 'good' : 'risk',
      text: `Quests completed ${completedPct > 0 ? 'up' : 'down'} ${Math.abs(completedPct)}% over the last 4 weeks (${completedCmp.current} vs ${completedCmp.previous}).`,
    });
  } else if (completedCmp.current > 0) {
    signals.push({ tone: 'good', text: `${completedCmp.current} quests completed in the last 4 weeks, in line with the 4 weeks before.` });
  }
  if (openBlockers.length > 0) {
    signals.push({
      tone: oldestBlockerDays >= 2 ? 'risk' : 'watch',
      text: `${openBlockers.length} open P0 blocker${openBlockers.length === 1 ? '' : 's'}; ${
        oldestBlockerDays === 0 ? 'all opened today' : `the oldest has been open ${oldestBlockerDays} day${oldestBlockerDays === 1 ? '' : 's'}`
      }.`,
    });
  }
  if (overdue.length > 0) signals.push({ tone: 'risk', text: `${overdue.length} open quest${overdue.length === 1 ? ' is' : 's are'} past the deadline.` });
  if (onTimeRate !== null) {
    signals.push({ tone: onTimeRate >= 80 ? 'good' : onTimeRate >= 60 ? 'watch' : 'risk', text: `${onTimeRate}% of dated quests finished on time in the last 4 weeks.` });
  }
  if (quietPeople.length > 0) {
    signals.push({
      tone: quietPeople.length / Math.max(1, headcount) > 0.3 ? 'risk' : 'watch',
      text: `${quietPeople.length} of ${headcount} people have no recorded activity in 14 days (not on leave).`,
    });
  }
  if (slipping.length > 0) signals.push({ tone: 'watch', text: `${slipping.length} ${slipping.length === 1 ? 'person is' : 'people are'} doing noticeably less than the previous 4 weeks.` });
  if (applicants28 > 0 || applicantsPrev > 0) {
    signals.push({ tone: 'good', text: `${applicants28} new applicant${applicants28 === 1 ? '' : 's'} in the last 4 weeks (${applicantsPrev} the 4 weeks before).` });
  }

  const latest = (source: 'github' | 'slack') =>
    orgIds.map((id) => ActivityLedger.lastAt(id, source)).filter((v): v is string => Boolean(v)).sort().pop();
  const githubLast = latest('github');
  const slackLast = latest('slack');
  const silent = (iso?: string) => !iso || stamp(iso) < now - 7 * DAY;
  if (silent(githubLast)) signals.push({ tone: 'watch', text: 'No GitHub activity received in 7 days. Check the GitHub webhook so code work is counted.' });

  const latestHealth = [...weeks].reverse().find((w) => w.healthScore !== null)?.healthScore ?? null;
  const directionWord = { up: 'improving', down: 'declining', steady: 'holding steady', insufficient: 'still collecting data' }[health.direction];
  const summary =
    latestHealth === null
      ? 'Not enough activity recorded yet to score the company. Health appears once people complete quests, post standups or push code.'
      : `Company health is ${latestHealth}/100 and ${directionWord}${
          health.direction === 'up' || health.direction === 'down'
            ? ` (${health.changeOverHorizon > 0 ? '+' : ''}${health.changeOverHorizon} pts expected over ${HORIZON} weeks, ${health.confidence} confidence)`
            : ''
        }. ${activeNow} of ${headcount} people were active this week.`;

  return {
    generatedAt: new Date(now).toISOString(),
    orgId,
    scope: orgIds.length > 1 ? ('network' as const) : ('workspace' as const),
    workspaces: orgIds.map((id) => ({ id, name: getWorkspaceName(id) })),
    headcount,
    summary,
    kpis: {
      healthScore: latestHealth,
      activeThisWeek: activeNow,
      completed4w: completedCmp,
      standups4w: cmp((w) => w.standups),
      commits4w: cmp((w) => w.commits),
      prsMerged4w: cmp((w) => w.prsMerged),
      onTimeRate,
      openBlockers: openBlockers.length,
      overdue: overdue.length,
      leaveDays28,
      applicants4w: { current: applicants28, previous: applicantsPrev },
    },
    forecasts: { health, throughput, participation },
    weeks,
    departments,
    people,
    signals,
    pipelines: {
      github: { lastEventAt: githubLast || null, events4w: ledger.filter((a) => a.source === 'github' && stamp(a.at) >= d28).length },
      slack: { lastEventAt: slackLast || null, events4w: ledger.filter((a) => a.source === 'slack' && stamp(a.at) >= d28).length, alertsConfigured: SlackService.isConfigured() },
      githubLinkedMembers: new Set(
        Object.values(store.developerGithubAuth)
          .filter((a) => roster.has(a.email.toLowerCase()) && (!a.orgId || orgIds.some((id) => id.toLowerCase() === a.orgId!.toLowerCase())))
          .map((a) => a.email.toLowerCase())
      ).size,
    },
    method:
      'Health blends participation (35%), finishing what is started (25%), on-time delivery (20%) and blocker load (20%) per 7-day week. Forecasts fit a straight line to the last 8 weeks; the band is the 95% prediction interval and the backtest re-predicts recent weeks from earlier ones.',
  };
}
