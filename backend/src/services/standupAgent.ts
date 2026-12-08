import { env } from '../config/env.js';
import { store, StandupRecord } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { RedisService } from './redisService.js';
import { SlackApi } from './slackApi.js';
import { n8nOrgContext } from './slackService.js';
import { submitStandup } from './standupSubmission.js';
import { getWorkspaceName } from './workspaceService.js';
import { closedPromptBlocks, collectStandupDraft, promptBlocks } from './standupAgentContent.js';
import {
  AgentMember,
  agentDeps,
  canonicalOrg,
  dmUser,
  eodForLocalDate,
  isParticipant,
  leadsFor,
  membersFor,
  onLeave,
  REQUIRED_SCOPES,
  slackTokenFor,
  slackUserFor,
  scheduleFor,
  timezoneFor,
} from './standupAgentCore.js';
import {
  flushAgentState,
  getConfig,
  runKey,
  saveAgentState,
  StandupAgentConfig,
  StandupRun,
  state,
  validateConfigPatch,
} from './standupAgentStore.js';
import { bulletize, extractBlockerSentences, formatHmInZone, localParts, parseHm, parseStandupReply, slackEscape, zonedTimeToUtc } from './standupAgentUtils.js';

const ASK_WINDOW_MIN = 8 * 60;
const NUDGE_MIN_GAP_MS = 30 * 60_000;
const MAX_LOOKBACK_MS = 4 * 86_400_000;
const DAY_MS = 86_400_000;

export type ForceAction = 'ask' | 'nudge' | 'summary';

function appLink(path: string): string {
  const base = env.frontendUrl.split(',')[0].trim().replace(/\/$/, '');
  return `${base}${path}`;
}

function firstName(name: string, email: string): string {
  return (name || email.split('@')[0]).trim().split(/\s+/)[0] || 'there';
}

function lastAskedAt(orgId: string, email: string, beforeKey: string): number {
  const prefix = `${orgId.toLowerCase()}|${email.toLowerCase()}|`;
  let best = 0;
  for (const r of Object.values(state.runs)) {
    if (r.key !== beforeKey && r.key.startsWith(prefix) && r.askedAt) best = Math.max(best, Date.parse(r.askedAt));
  }
  return best;
}

async function withRunLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return RedisService.withDistributedLock(`standup-run:${key}`, 60_000, fn, 15_000);
}

/* ─── Asking and nudging ───────────────────────────────────── */

async function ask(orgId: string, member: AgentMember, cfg: StandupAgentConfig, token: string, localDate: string, tz: string, slackUserId: string): Promise<StandupRun> {
  const key = runKey(orgId, member.email, localDate);
  const now = agentDeps.now().getTime();
  const prev = lastAskedAt(orgId, member.email, key);
  const since = Math.max(prev || now - DAY_MS, now - MAX_LOOKBACK_MS);
  const draft = await collectStandupDraft(orgId, member.email, since);
  const run: StandupRun = {
    key,
    orgId,
    email: member.email.toLowerCase(),
    name: member.name || member.email,
    localDate,
    timezone: tz,
    status: 'asked',
    slackUserId,
    draft,
  };
  const msg = promptBlocks(run, firstName(member.name, member.email));
  const sent = await dmUser(token, slackUserId, msg.text, msg.blocks);
  if (!sent.ok) {
    run.status = 'failed';
    run.error = sent.error === 'missing_scope' ? 'missing_scope (reinstall Slack with im:write)' : sent.error || 'dm_failed';
  } else {
    run.dmChannelId = sent.channelId;
    run.promptTs = sent.ts;
    run.askedAt = new Date(now).toISOString();
  }
  state.runs[key] = run;
  saveAgentState();
  return run;
}

async function nudge(run: StandupRun, token: string): Promise<boolean> {
  if (!run.dmChannelId) return false;
  const r = await SlackApi.postMessage(
    token,
    run.dmChannelId,
    `:bell: Reminder: your standup for ${run.localDate} is still open. Reply in this thread, or \`ok\` to submit the draft above.`,
    undefined,
    run.promptTs
  );
  if (!r.ok) {
    run.error = `nudge_failed: ${r.error}`;
    saveAgentState();
    return false;
  }
  run.status = 'nudged';
  run.nudgedAt = agentDeps.now().toISOString();
  saveAgentState();
  return true;
}

async function closePrompt(run: StandupRun, token: string, headline: string): Promise<void> {
  if (!run.dmChannelId || !run.promptTs) return;
  const msg = closedPromptBlocks(headline);
  await SlackApi.updateMessage(token, run.dmChannelId, run.promptTs, msg.text, msg.blocks);
}

/* ─── Submitting a reply ───────────────────────────────────── */

interface ReplyOutcome {
  status: StandupRun['status'];
  message: string;
}

async function submitRun(run: StandupRun, token: string, fields: { done: string; plan: string; blockers: string; hard?: boolean }): Promise<ReplyOutcome> {
  const { item, hasBlocker, verification } = await n8nOrgContext.run({ orgId: run.orgId }, () =>
    submitStandup({
      orgId: run.orgId,
      internName: run.name,
      internEmail: run.email,
      tasksCompleted: bulletize(fields.done),
      tomorrowPlan: bulletize(fields.plan),
      blockers: fields.blockers.trim() || 'None',
      isHardBlocker: Boolean(fields.hard),
      at: agentDeps.now(),
      sentiment: fields.hard || fields.blockers.trim() ? 'Blocked' : 'On Track',
    })
  );
  run.status = 'submitted';
  run.submittedVia = 'slack';
  run.submittedAt = agentDeps.now().toISOString();
  run.updateId = item.updateId;
  run.hasBlocker = hasBlocker;
  run.verdict = verification?.verdict;
  run.error = undefined;

  let escalation = '';
  if (hasBlocker) {
    const notified = await escalateBlocker(run, item, token);
    run.escalatedTo = notified;
    escalation = notified.length
      ? `\n:rotating_light: Your blocker was sent to ${notified.length} lead${notified.length === 1 ? '' : 's'}.`
      : '\n:rotating_light: Blocker recorded. No lead could be reached on Slack, so it is flagged in QuestO.';
  }
  saveAgentState();
  await closePrompt(run, token, `:white_check_mark: Standup for ${run.localDate} submitted as \`${item.updateId}\`.`);
  const verdict = verification?.verdict ? ` Verification: ${verification.verdict.replace(/_/g, ' ').toLowerCase()} (score ${verification.score}).` : '';
  return { status: 'submitted', message: `:white_check_mark: Logged as \`${item.updateId}\` (+${item.xpAwarded} XP).${verdict}${escalation}` };
}

async function escalateBlocker(run: StandupRun, item: StandupRecord, token: string): Promise<string[]> {
  const cfg = getConfig(run.orgId);
  const members = await membersFor(run.orgId);
  const member = members.find((m) => m.email.toLowerCase() === run.email) || null;
  const leads = leadsFor(member, members, cfg);
  if (!leads.length) return [];
  const triage = await agentDeps.triage(item);
  const text =
    `:rotating_light: *Blocker from ${slackEscape(run.name)}* (\`${item.updateId}\`)\n` +
    `> ${slackEscape(item.blockers).slice(0, 600).replace(/\n/g, '\n> ')}\n` +
    `*Suggested next step:* ${slackEscape(triage.draftedDirective)}\n<${appLink('/app/standups')}|Open standups in QuestO>`;
  const notified: string[] = [];
  for (const email of leads.slice(0, 5)) {
    const user = await slackUserFor(run.orgId, email, token);
    if (!user.id) continue;
    const sent = await dmUser(token, user.id, text);
    if (sent.ok) notified.push(email);
  }
  return notified;
}

async function processReply(run: StandupRun, token: string, text: string): Promise<ReplyOutcome> {
  const parsed = parseStandupReply(text);
  const draft = run.draft;
  if (parsed.kind === 'skip') {
    run.status = 'skipped';
    run.submittedAt = agentDeps.now().toISOString();
    saveAgentState();
    await closePrompt(run, token, `:palm_tree: Skipped standup for ${run.localDate}.`);
    return { status: 'skipped', message: ':palm_tree: Got it, no standup today.' };
  }
  if (parsed.kind === 'accept') {
    if (!draft?.done.length) {
      return { status: run.status, message: 'There is no recorded activity to submit. Reply with what you worked on.' };
    }
    return submitRun(run, token, { done: draft.done.join('\n'), plan: draft.plan.join('\n'), blockers: '' });
  }
  if (parsed.kind === 'structured') {
    return submitRun(run, token, {
      done: parsed.done || (draft?.done.join('\n') ?? ''),
      plan: parsed.plan || (draft?.plan.join('\n') ?? ''),
      blockers: /^(none|no|nil|n\/a|-)$/i.test(parsed.blockers.trim()) ? '' : parsed.blockers,
    });
  }
  if (!parsed.text) return { status: run.status, message: 'Reply with your update, `ok` to submit the draft, or `skip`.' };
  const ai = await agentDeps.synthesize(parsed.text, draft, run.name).catch(() => null);
  if (ai) {
    return submitRun(run, token, {
      done: ai.tasksCompleted,
      plan: ai.tomorrowPlan || (draft?.plan.join('\n') ?? ''),
      blockers: ai.blockers || '',
      hard: ai.isHardBlocker,
    });
  }
  return submitRun(run, token, {
    done: parsed.text,
    plan: draft?.plan.join('\n') ?? '',
    blockers: extractBlockerSentences(parsed.text),
  });
}

function pendingRunFor(orgId: string, slackUserId: string): StandupRun | undefined {
  const now = agentDeps.now().getTime();
  return Object.values(state.runs)
    .filter(
      (r) =>
        r.orgId.toLowerCase() === orgId.toLowerCase() &&
        r.slackUserId === slackUserId &&
        r.askedAt &&
        now - Date.parse(r.askedAt) < 20 * 3_600_000
    )
    .sort((a, b) => Date.parse(b.askedAt || '') - Date.parse(a.askedAt || ''))[0];
}

/* ─── Lead summary ─────────────────────────────────────────── */

interface SummaryContent {
  text: string;
  submitted: number;
  expected: number;
  blockers: number;
}

/**
 * The standup picture right now, written for a reader in `viewerTz`. Everyone is judged by their own local day:
 * people whose ask time has not come yet are listed as "later today" (with the time in the reader's zone), not as missing.
 */
async function buildSummary(orgId: string, cfg: StandupAgentConfig, viewerTz: string): Promise<SummaryContent> {
  const members = await membersFor(orgId);
  const [eods, leaves] = await Promise.all([DataService.getEods(orgId), DataService.getLeaves(orgId)]);
  const now = agentDeps.now();
  const expected: Array<{ m: AgentMember; eod?: StandupRecord }> = [];
  const away: string[] = [];
  const later: string[] = [];
  for (const m of members.filter((x) => isParticipant(x, cfg))) {
    const sched = scheduleFor(cfg, m.email, state.slackUsers[`${orgId.toLowerCase()}|${m.email.toLowerCase()}`]?.tz);
    const lp = localParts(now, sched.timezone);
    if (onLeave(m.email, lp.date, leaves) || state.runs[runKey(orgId, m.email, lp.date)]?.status === 'skipped') {
      away.push(m.name || m.email);
      continue;
    }
    if (!cfg.workdays.includes(lp.weekday)) continue;
    const eod = eodForLocalDate(eods, m.email, lp.date, sched.timezone);
    if (!eod && lp.minutes < (parseHm(sched.askAt) ?? 570)) {
      const at = zonedTimeToUtc(lp.date, sched.askAt, sched.timezone);
      const sameZone = sched.timezone === viewerTz;
      later.push(`${m.name || m.email} at ${sched.askAt} ${sched.timezone}${sameZone ? '' : ` (${formatHmInZone(at, viewerTz)} ${viewerTz})`}`);
      continue;
    }
    expected.push({ m, eod });
  }
  const submitted = expected.filter((x) => x.eod);
  const missing = expected.filter((x) => !x.eod).map((x) => x.m.name || x.m.email);
  const blockers = submitted.filter((x) => x.eod?.hasBlocker);
  const flagged = submitted.filter((x) => {
    const v = store.workVerifications[`standup:${x.eod?.updateId}`]?.verdict;
    return v === 'FAILED_QUALITY' || v === 'PARTIAL_NEEDS_REVIEW';
  });

  const parts = [
    `*Daily standup summary: ${slackEscape(getWorkspaceName(orgId))}, ${localParts(now, viewerTz).date} ${formatHmInZone(now, viewerTz)} ${viewerTz}*`,
    `:white_check_mark: ${submitted.length}/${expected.length} checked in   :rotating_light: ${blockers.length} blocker${blockers.length === 1 ? '' : 's'}   :hourglass: ${missing.length} missing`,
  ];
  if (blockers.length) {
    parts.push(`*Blockers*\n${blockers.map((x) => `• ${slackEscape(x.m.name || x.m.email)}: ${slackEscape(String(x.eod?.blockers || '')).slice(0, 200)} (\`${x.eod?.updateId}\`)`).join('\n')}`);
  }
  if (flagged.length) {
    parts.push(
      `*Needs review (work verification)*\n${flagged
        .map((x) => `• ${slackEscape(x.m.name || x.m.email)}: ${String(store.workVerifications[`standup:${x.eod?.updateId}`]?.verdict).replace(/_/g, ' ').toLowerCase()}`)
        .join('\n')}`
    );
  }
  if (missing.length) parts.push(`*Not checked in:* ${missing.map(slackEscape).join(', ')}`);
  if (later.length) parts.push(`*Later today (their time zone):* ${later.map(slackEscape).join(', ')}`);
  if (away.length) parts.push(`*Off today:* ${away.map(slackEscape).join(', ')}`);
  parts.push(`<${appLink('/app/standups')}|Open standups in QuestO>`);
  return { text: parts.join('\n\n'), submitted: submitted.length, expected: expected.length, blockers: blockers.length };
}

function recordSummary(key: string, orgId: string, localDate: string, content: SummaryContent, delivery: { channelId?: string; dmLeads: string[]; error?: string }): void {
  state.summaries[key] = {
    key,
    orgId,
    localDate,
    postedAt: agentDeps.now().toISOString(),
    channelId: delivery.channelId,
    dmLeads: delivery.dmLeads,
    submitted: content.submitted,
    expected: content.expected,
    blockers: content.blockers,
    error: delivery.error,
  };
  saveAgentState();
}

/** Channel post, in the workspace time zone. */
async function postChannelSummary(orgId: string, cfg: StandupAgentConfig, token: string, key: string, localDate: string): Promise<{ posted: boolean; reason?: string }> {
  const channelId = cfg.summaryChannelId || store.workspaceSlackAuth[orgId.toLowerCase()]?.defaultChannelId || '';
  if (!channelId) {
    recordSummary(key, orgId, localDate, { text: '', submitted: 0, expected: 0, blockers: 0 }, { dmLeads: [], error: 'no_channel' });
    return { posted: false, reason: 'no_channel' };
  }
  const content = await buildSummary(orgId, cfg, cfg.defaultTimezone);
  const r = await SlackApi.postMessage(token, channelId, content.text);
  recordSummary(key, orgId, localDate, content, { channelId: r.ok ? channelId : undefined, dmLeads: [], error: r.ok ? undefined : `channel: ${r.error}` });
  return r.ok ? { posted: true } : { posted: false, reason: r.error };
}

/** One lead's DM, written in that lead's time zone. */
async function dmLeadSummary(orgId: string, cfg: StandupAgentConfig, token: string, leadEmail: string, slackUserId: string, tz: string, key: string, localDate: string): Promise<boolean> {
  const content = await buildSummary(orgId, cfg, tz);
  const sent = await dmUser(token, slackUserId, content.text);
  recordSummary(key, orgId, localDate, content, { dmLeads: sent.ok ? [leadEmail] : [], error: sent.ok ? undefined : sent.error });
  return sent.ok;
}

/**
 * Due summaries: the channel at summaryAt in the workspace zone, and each lead at summaryAt in their own zone.
 * `force` sends all of them now. Each is keyed per local day so it goes out once.
 */
async function runSummaries(orgId: string, cfg: StandupAgentConfig, token: string, force: boolean): Promise<{ posted: boolean; reason?: string; channel?: boolean; leads: string[] }> {
  const now = agentDeps.now();
  const summaryMin = parseHm(cfg.summaryAt) ?? 720;
  const result = { posted: false, reason: undefined as string | undefined, channel: undefined as boolean | undefined, leads: [] as string[] };

  const orgLp = localParts(now, cfg.defaultTimezone);
  const channelKey = `${orgId.toLowerCase()}|${orgLp.date}`;
  if (force || (cfg.workdays.includes(orgLp.weekday) && orgLp.minutes >= summaryMin && !state.summaries[channelKey])) {
    const r = await RedisService.withDistributedLock(`standup-summary:${channelKey}`, 60_000, async () =>
      !force && state.summaries[channelKey] ? null : postChannelSummary(orgId, cfg, token, channelKey, orgLp.date)
    , 15_000);
    if (r) {
      result.channel = r.posted;
      if (!r.posted) result.reason = r.reason;
    }
  }

  const members = await membersFor(orgId);
  for (const email of leadsFor(null, members, cfg).slice(0, 25)) {
    const user = await slackUserFor(orgId, email, token);
    if (!user.id) continue;
    const sched = scheduleFor(cfg, email, user.tz);
    const lp = localParts(now, sched.timezone);
    const key = `${orgId.toLowerCase()}|lead:${email}|${lp.date}`;
    const due = cfg.workdays.includes(lp.weekday) && lp.minutes >= summaryMin && !state.summaries[key];
    if (!force && !due) continue;
    const ok = await RedisService.withDistributedLock(`standup-summary:${key}`, 60_000, async () =>
      !force && state.summaries[key] ? false : dmLeadSummary(orgId, cfg, token, email, user.id!, sched.timezone, key, lp.date)
    , 15_000);
    if (ok) result.leads.push(email);
  }
  result.posted = Boolean(result.channel) || result.leads.length > 0;
  if (!result.posted && !result.reason && (force || result.channel === false)) result.reason = 'no_channel_or_leads';
  return result;
}

/* ─── Scheduler ────────────────────────────────────────────── */

export interface TickReport {
  orgId: string;
  asked: string[];
  nudged: string[];
  closedFromWeb: string[];
  failed: Array<{ email: string; error: string }>;
  summary?: { posted: boolean; reason?: string; channel?: boolean; leads?: string[] };
  skippedReason?: string;
}

async function tickOrg(rawOrgId: string, opts: { force?: ForceAction; onlyEmail?: string } = {}): Promise<TickReport> {
  const orgId = canonicalOrg(rawOrgId);
  const report: TickReport = { orgId, asked: [], nudged: [], closedFromWeb: [], failed: [] };
  const cfg = getConfig(orgId);
  if (!cfg.enabled && !opts.force) return { ...report, skippedReason: 'disabled' };
  const token = slackTokenFor(orgId);
  if (!token) return { ...report, skippedReason: 'slack_not_connected' };

  const now = agentDeps.now();
  const members = (await membersFor(orgId)).filter(
    (m) => isParticipant(m, cfg) && (!opts.onlyEmail || m.email.toLowerCase() === opts.onlyEmail.toLowerCase())
  );
  const memberAction = opts.force === 'ask' || opts.force === 'nudge' || !opts.force;
  if (memberAction && members.length) {
    const [eods, leaves] = await Promise.all([DataService.getEods(orgId), DataService.getLeaves(orgId)]);
    for (const m of members) {
      const email = m.email.toLowerCase();
      const user = await slackUserFor(orgId, email, token);
      const sched = scheduleFor(cfg, email, user.tz);
      const tz = sched.timezone;
      const askAt = parseHm(sched.askAt) ?? 570;
      const nudgeAt = parseHm(sched.nudgeAt) ?? 660;
      const lp = localParts(now, tz);
      if (!opts.force && !cfg.workdays.includes(lp.weekday)) continue;
      if (onLeave(email, lp.date, leaves)) continue;
      const key = runKey(orgId, email, lp.date);
      const run = state.runs[key];
      const eod = eodForLocalDate(eods, email, lp.date, tz);

      if (eod) {
        if (run && (run.status === 'asked' || run.status === 'nudged')) {
          await withRunLock(key, async () => {
            run.status = 'submitted';
            run.submittedVia = 'web';
            run.updateId = eod.updateId;
            run.submittedAt = now.toISOString();
            saveAgentState();
            await closePrompt(run, token, `:white_check_mark: Standup for ${run.localDate} submitted in QuestO as \`${eod.updateId}\`.`);
          });
          report.closedFromWeb.push(email);
        }
        continue;
      }
      if (!run) {
        const due = lp.minutes >= askAt && lp.minutes < askAt + ASK_WINDOW_MIN;
        if (opts.force !== 'ask' && (opts.force || !due)) continue;
        if (!user.id) {
          state.runs[key] = { key, orgId, email, name: m.name || email, localDate: lp.date, timezone: tz, status: 'failed', error: user.error || 'slack_user_not_found' };
          saveAgentState();
          report.failed.push({ email, error: user.error || 'slack_user_not_found' });
          continue;
        }
        let createdHere = false;
        const created = await withRunLock(key, async () => {
          if (state.runs[key]) return state.runs[key];
          createdHere = true;
          return ask(orgId, m, cfg, token, lp.date, tz, user.id!);
        });
        if (!createdHere) continue; // another tick sent this prompt while we waited for the lock
        if (created.status === 'failed') report.failed.push({ email, error: created.error || 'dm_failed' });
        else report.asked.push(email);
        continue;
      }
      if (run.status === 'asked') {
        const gapOk = run.askedAt ? now.getTime() - Date.parse(run.askedAt) >= NUDGE_MIN_GAP_MS : false;
        if (opts.force === 'nudge' || (!opts.force && lp.minutes >= nudgeAt && gapOk)) {
          if (await nudge(run, token)) report.nudged.push(email);
        }
      }
    }
  }

  if (opts.force === 'summary' || (!opts.force && !opts.onlyEmail)) {
    const summary = await runSummaries(orgId, cfg, token, opts.force === 'summary');
    if (opts.force === 'summary' || summary.channel !== undefined || summary.leads.length) report.summary = summary;
  }
  return report;
}

let ticking = false;
export async function standupAgentTick(): Promise<TickReport[]> {
  if (ticking) return [];
  ticking = true;
  try {
    const enabled = Object.values(state.configs).filter((c) => c.enabled).map((c) => c.orgId);
    const reports: TickReport[] = [];
    for (const orgId of enabled) {
      reports.push(await tickOrg(orgId).catch((err) => ({ orgId, asked: [], nudged: [], closedFromWeb: [], failed: [], skippedReason: `error: ${err instanceof Error ? err.message : err}` })));
    }
    return reports;
  } finally {
    ticking = false;
  }
}

export function startStandupAgent(): void {
  if (process.env.QUESTO_STANDUP_AGENT === 'off') return;
  const run = () =>
    void RedisService.withDistributedLock('standup-agent-tick', 55_000, standupAgentTick, 200)
      .then((reports) => {
        for (const r of reports) {
          if (r.asked.length || r.nudged.length || r.failed.length || r.summary) {
            console.log(`[standup-agent] ${r.orgId}: asked ${r.asked.length}, nudged ${r.nudged.length}, failed ${r.failed.length}${r.summary ? `, summary ${r.summary.posted ? 'posted' : r.summary.reason}` : ''}`);
          }
        }
      })
      .catch(() => undefined /* another instance holds the tick lock */);
  setTimeout(run, 15_000).unref();
  setInterval(run, 60_000).unref();
}

/** Every active member with their effective schedule, for the settings UI. */
async function peopleSchedules(orgId: string, cfg: StandupAgentConfig, token: string, now: Date) {
  const members = (await membersFor(orgId)).filter((m) => m.status === 'Active' && String(m.role || '').toUpperCase() !== 'SUPER_ADMIN');
  const out = [];
  for (const m of members.slice(0, 300)) {
    const email = m.email.toLowerCase();
    const user = token ? await slackUserFor(orgId, email, token) : { error: 'slack_not_connected' as string, id: undefined, tz: undefined };
    const sched = scheduleFor(cfg, email, user.tz);
    const lp = localParts(now, sched.timezone);
    const askToday = zonedTimeToUtc(lp.date, sched.askAt, sched.timezone);
    let nextAsk: Date | null = null;
    for (let i = 0; i < 8 && !nextAsk; i += 1) {
      const day = localParts(new Date(now.getTime() + i * DAY_MS), sched.timezone);
      const at = zonedTimeToUtc(day.date, sched.askAt, sched.timezone);
      if (cfg.workdays.includes(day.weekday) && at.getTime() > now.getTime() - 60_000) nextAsk = at;
    }
    out.push({
      email,
      name: m.name || email,
      role: m.role,
      participant: isParticipant(m, cfg),
      excluded: cfg.excludedEmails.includes(email),
      inSlack: Boolean(user.id),
      slackTimezone: user.tz || null,
      ...sched,
      override: cfg.memberOverrides[email] || {},
      localDate: lp.date,
      localTime: formatHmInZone(now, sched.timezone),
      askTimePassedToday: askToday.getTime() <= now.getTime(),
      nextAskAt: nextAsk ? nextAsk.toISOString() : null,
    });
  }
  return out.sort((a, b) => Number(b.participant) - Number(a.participant) || a.name.localeCompare(b.name));
}

/* ─── Public API used by routes and the Slack webhook ──────── */

export const StandupAgent = {
  getConfig,
  updateConfig: validateConfigPatch,
  tickOrg,
  flush: flushAgentState,

  /** A DM to the bot. Returns false when no standup is pending so the normal Slack ingest can handle it. */
  async handleDirectMessage(opts: { orgId: string; slackUserId: string; text: string; threadTs?: string }): Promise<boolean> {
    const found = pendingRunFor(canonicalOrg(opts.orgId), opts.slackUserId);
    if (!found) return false;
    const token = slackTokenFor(opts.orgId);
    if (!token) return false;
    const outcome = await withRunLock(found.key, async () => {
      const run = state.runs[found.key];
      if (run.status === 'submitted') {
        return { status: run.status, message: `Your standup for ${run.localDate} is already logged as \`${run.updateId}\`. Edit it in QuestO: ${appLink('/app/standups')}` };
      }
      if (run.status === 'skipped' || run.status === 'failed') return null;
      return processReply(run, token, opts.text);
    });
    if (!outcome) return false;
    if (found.dmChannelId) await SlackApi.postMessage(token, found.dmChannelId, outcome.message, undefined, found.promptTs);
    return true;
  },

  /** "Submit draft" / "Not working today" buttons on the standup prompt. */
  async handleBlockAction(opts: { orgId?: string; slackUserId: string; actionId: string; value: string }): Promise<{ handled: boolean; message?: string }> {
    const run = state.runs[opts.value];
    if (!run || run.slackUserId !== opts.slackUserId) return { handled: false };
    if (opts.orgId && opts.orgId.toLowerCase() !== run.orgId.toLowerCase()) return { handled: false };
    const token = slackTokenFor(run.orgId);
    if (!token) return { handled: false };
    const outcome = await withRunLock(run.key, async () => {
      const current = state.runs[run.key];
      if (current.status === 'submitted') return { status: current.status, message: `Already logged as \`${current.updateId}\`.` };
      if (current.status === 'skipped') return { status: current.status, message: 'Already marked as off today.' };
      return processReply(current, token, opts.actionId === 'standup_skip' ? 'skip' : 'ok');
    });
    if (run.dmChannelId) await SlackApi.postMessage(token, run.dmChannelId, outcome.message, undefined, run.promptTs);
    return { handled: true, message: outcome.message };
  },

  /** A standup submitted in the web app closes any open Slack prompt for that day. */
  markSubmittedElsewhere(item: StandupRecord): void {
    const orgId = String(item.orgId || '').toLowerCase();
    if (!orgId) return;
    const email = item.internEmail.toLowerCase();
    const run = Object.values(state.runs).find(
      (r) => r.orgId.toLowerCase() === orgId && r.email === email && (r.status === 'asked' || r.status === 'nudged') && r.askedAt && agentDeps.now().getTime() - Date.parse(r.askedAt) < 20 * 3_600_000
    );
    if (!run) return;
    run.status = 'submitted';
    run.submittedVia = 'web';
    run.updateId = item.updateId;
    run.submittedAt = agentDeps.now().toISOString();
    saveAgentState();
    const token = slackTokenFor(orgId);
    if (token) void closePrompt(run, token, `:white_check_mark: Standup for ${run.localDate} submitted in QuestO as \`${item.updateId}\`.`).catch(() => undefined);
  },

  /** Manual nudge from the web app: reminds an open prompt, or sends the prompt now. Null when Slack DMs are unavailable. */
  async nudgeMember(rawOrgId: string, email: string): Promise<{ sent: boolean; via: 'dm'; action: 'nudged' | 'asked'; reason?: string } | null> {
    const orgId = canonicalOrg(rawOrgId);
    if (!slackTokenFor(orgId)) return null;
    const cfg = getConfig(orgId);
    const token = slackTokenFor(orgId);
    const user = await slackUserFor(orgId, email, token);
    if (!user.id) return null;
    const lp = localParts(agentDeps.now(), timezoneFor(cfg, email, user.tz));
    const run = state.runs[runKey(orgId, email, lp.date)];
    if (run && (run.status === 'asked' || run.status === 'nudged')) {
      run.status = 'asked';
      const ok = await nudge(run, token);
      return { sent: ok, via: 'dm', action: 'nudged', reason: ok ? undefined : run.error };
    }
    if (run?.status === 'submitted') return { sent: false, via: 'dm', action: 'nudged', reason: `already submitted (${run.updateId})` };
    if (run?.status === 'failed') delete state.runs[run.key];
    const report = await tickOrg(orgId, { force: 'ask', onlyEmail: email });
    if (report.asked.includes(email.toLowerCase())) return { sent: true, via: 'dm', action: 'asked' };
    const failure = report.failed.find((f) => f.email === email.toLowerCase());
    return failure ? { sent: false, via: 'dm', action: 'asked', reason: failure.error } : null;
  },

  async status(orgId: string, includeMembers: boolean) {
    const cfg = getConfig(orgId);
    const token = slackTokenFor(orgId);
    const ws = store.workspaceSlackAuth[orgId.toLowerCase()];
    let missingScopes: string[] | undefined;
    if (token) {
      const r = await SlackApi.grantedScopes(token);
      if (r.scopes && r.scopes.length) missingScopes = REQUIRED_SCOPES.filter((s) => !r.scopes!.includes(s));
    }
    const now = agentDeps.now();
    const orgDate = localParts(now, cfg.defaultTimezone).date;
    const people = includeMembers ? await peopleSchedules(orgId, cfg, token, now) : [];
    const runs = Object.values(state.runs)
      .filter((r) => r.orgId.toLowerCase() === orgId.toLowerCase() && Date.parse(`${r.localDate}T00:00:00Z`) >= Date.parse(`${orgDate}T00:00:00Z`) - DAY_MS)
      .sort((a, b) => b.localDate.localeCompare(a.localDate) || a.name.localeCompare(b.name))
      .map(({ draft, ...rest }) => ({ ...rest, draftLines: draft?.done.length || 0 }));
    return {
      config: cfg,
      slack: {
        connected: Boolean(token),
        teamName: ws?.teamName || '',
        defaultChannelId: ws?.defaultChannelId || '',
        defaultChannelName: ws?.defaultChannelName || '',
        channels: (ws?.channels || []).slice(0, 200),
        requiredScopes: REQUIRED_SCOPES,
        missingScopes,
      },
      today: orgDate,
      people,
      runs: includeMembers ? runs : [],
      lastSummary: Object.values(state.summaries)
        .filter((s) => s.orgId.toLowerCase() === orgId.toLowerCase() && !s.key.includes('|lead:'))
        .sort((a, b) => b.postedAt.localeCompare(a.postedAt))[0] || null,
    };
  },
};
