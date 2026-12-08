import { env } from '../config/env.js';
import { store } from '../store/memoryStore.js';
import { isMailConfigured, sendEmail } from './mailService.js';
import { SlackApi } from './slackApi.js';
import { dmUser, slackTokenFor, slackUserFor } from './standupAgentCore.js';
import { slackEscape } from './standupAgentUtils.js';
import { HandoverItem, HandoverPlan, LeaveRebalanceConfig } from './leaveRebalanceStore.js';
import { addDays, weekdayOf } from './handoverPlanner.js';

/**
 * Delivery and wording for leave notices. Wording is neutral: channel posts and team notices say that someone is
 * out of office on which dates, never the leave type or reason.
 */

export interface DeliveryResult {
  ok: boolean;
  via?: 'slack' | 'email';
  error?: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function fmtDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function nextWorkday(after: string, workdays: number[]): string {
  for (let i = 1; i <= 14; i += 1) {
    const d = addDays(after, i);
    if (workdays.includes(weekdayOf(d))) return d;
  }
  return addDays(after, 1);
}

export function appLink(path: string): string {
  return `${env.frontendUrl.split(',')[0].trim().replace(/\/$/, '')}${path}`;
}

function emailHtml(title: string, paragraphs: string[], link?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 12px;line-height:1.5;">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const button = link
    ? `<p style="margin:18px 0 0;"><a href="${esc(link.url)}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#09090b;color:#fff;text-decoration:none;font-weight:600;font-size:13px;">${esc(link.label)}</a></p>`
    : '';
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#18181b;"><h2 style="margin:0 0 16px;font-size:18px;">${esc(title)}</h2>${body}${button}</div>`;
}

/** Slack DM when the person is in Slack, email otherwise. Never throws. */
export async function deliverToPerson(
  orgId: string,
  email: string,
  msg: { subject: string; text: string; slackText?: string; link?: { label: string; url: string } }
): Promise<DeliveryResult> {
  const token = slackTokenFor(orgId);
  if (token) {
    const user = await slackUserFor(orgId, email, token);
    if (user.id) {
      const sent = await dmUser(token, user.id, msg.slackText || msg.text);
      if (sent.ok) return { ok: true, via: 'slack' };
    }
  }
  if (!isMailConfigured()) return { ok: false, error: 'no_delivery_channel' };
  try {
    const res = await sendEmail({
      to: [email],
      subject: msg.subject,
      text: msg.link ? `${msg.text}\n\n${msg.link.label}: ${msg.link.url}` : msg.text,
      html: emailHtml(msg.subject, msg.text.split('\n\n'), msg.link),
      displayName: 'QuestO',
    });
    return res.sent ? { ok: true, via: 'email' } : { ok: false, error: res.error || 'email_failed' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'email_failed' };
  }
}

/** Post to the workspace's own Slack channel only: never to the platform-wide channel. */
export async function postToChannel(orgId: string, cfg: Pick<LeaveRebalanceConfig, 'notifyChannelId'>, text: string): Promise<DeliveryResult> {
  const token = slackTokenFor(orgId);
  if (!token) return { ok: false, error: 'slack_not_connected' };
  const channelId = cfg.notifyChannelId || store.workspaceSlackAuth[orgId.toLowerCase()]?.defaultChannelId || '';
  if (!channelId) return { ok: false, error: 'no_channel' };
  const r = await SlackApi.postMessage(token, channelId, text);
  return r.ok ? { ok: true, via: 'slack' } : { ok: false, error: r.error || 'post_failed' };
}

export function sendLeaveIcs(opts: { to: string; subject: string; text: string; ics: string; method: 'REQUEST' | 'CANCEL' }): Promise<DeliveryResult> {
  if (!isMailConfigured()) return Promise.resolve({ ok: false, error: 'email_not_configured' });
  return sendEmail({
    to: [opts.to],
    subject: opts.subject,
    text: opts.text,
    html: emailHtml(opts.subject, opts.text.split('\n\n')),
    displayName: 'QuestO',
    attachments: [{ filename: 'out-of-office.ics', content: opts.ics, contentType: `text/calendar; charset=utf-8; method=${opts.method}` }],
  })
    .then((r) => (r.sent ? { ok: true, via: 'email' as const } : { ok: false, error: r.error || 'email_failed' }))
    .catch((err) => ({ ok: false, error: err instanceof Error ? err.message : 'email_failed' }));
}

/* ─── Wording ───────────────────────────────────────────────── */

export function handoverLines(items: HandoverItem[], mdLinks = false): string[] {
  return items.map((i) => {
    const due = i.deadline ? `, due ${i.deadline.slice(0, 10)}` : '';
    const id = mdLinks ? `\`${i.taskId}\`` : i.taskId;
    return `${id} ${i.title} (${i.priority.split(' ')[0]}${due})`;
  });
}

export function planHeadline(plan: HandoverPlan): string {
  const moved = plan.items.filter((i) => i.resolution === 'reassigned').length;
  const extended = plan.items.filter((i) => i.resolution === 'extended').length;
  const waiting = plan.items.filter((i) => i.decision !== 'keep' && !i.resolution).length;
  if (plan.status === 'none') return 'No open quests need cover.';
  const parts: string[] = [];
  if (moved) parts.push(`${moved} quest${moved === 1 ? '' : 's'} handed over`);
  if (extended) parts.push(`${extended} deadline${extended === 1 ? '' : 's'} extended`);
  if (waiting) parts.push(`${waiting} waiting for the approver to confirm`);
  return parts.length ? `${parts.join(', ')}.` : 'Nothing needs to move.';
}

export function channelAnnouncement(plan: HandoverPlan, workdays: number[]): string {
  const back = nextWorkday(plan.windowEnd, workdays);
  const range = plan.windowStart === plan.windowEnd ? fmtDay(plan.windowStart) : `${fmtDay(plan.windowStart)} to ${fmtDay(plan.windowEnd)}`;
  return `:palm_tree: *${slackEscape(plan.employeeName)}* is out of office ${range} (back ${fmtDay(back)}). ${planHeadline(plan)}`;
}

export function teamNotice(plan: HandoverPlan, workdays: number[]): { subject: string; text: string; slackText: string } {
  const back = nextWorkday(plan.windowEnd, workdays);
  const range = plan.windowStart === plan.windowEnd ? fmtDay(plan.windowStart) : `${fmtDay(plan.windowStart)} to ${fmtDay(plan.windowEnd)}`;
  const escalations = plan.items.filter((i) => i.escalate);
  const lines = [
    `${plan.employeeName} is out of office ${range} (back ${fmtDay(back)}).`,
    planHeadline(plan),
    escalations.length
      ? `Needs a lead: no eligible teammate for ${escalations.map((i) => i.taskId).join(', ')}. Assign these by hand.`
      : '',
    plan.conflicts.length ? `${plan.conflicts.length} scheduled meeting${plan.conflicts.length === 1 ? '' : 's'} fall${plan.conflicts.length === 1 ? 's' : ''} in this window; their organizers were told.` : '',
  ].filter(Boolean);
  return {
    subject: `${plan.employeeName} is out of office ${range}`,
    text: lines.join('\n\n'),
    slackText: lines.map((l) => slackEscape(l)).join('\n'),
  };
}

export function coverNotice(plan: HandoverPlan, items: HandoverItem[]): { subject: string; text: string; slackText: string } {
  const range = plan.windowStart === plan.windowEnd ? fmtDay(plan.windowStart) : `${fmtDay(plan.windowStart)} to ${fmtDay(plan.windowEnd)}`;
  const list = handoverLines(items);
  const text = `You are covering for ${plan.employeeName} (out of office ${range}). These quests are now yours:\n\n${list.map((l) => `- ${l}`).join('\n')}`;
  return {
    subject: `You are covering ${items.length} quest${items.length === 1 ? '' : 's'} for ${plan.employeeName}`,
    text,
    slackText: `:handshake: You are covering for *${slackEscape(plan.employeeName)}* (out of office ${range}). These quests are now yours:\n${handoverLines(items, true).map((l) => `• ${slackEscape(l)}`).join('\n')}`,
  };
}
