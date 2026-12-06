import { AsyncLocalStorage } from 'node:async_hooks';
import { env } from '../config/env.js';
import { store } from '../store/memoryStore.js';
import { OutboxService } from './outboxService.js';
/**
 * n8n is QuestO's own backend automation, not a user integration. Its webhook comes only from N8N_WEBHOOK_URL in the
 * server environment: no API lists it, returns it or lets anyone change it, and users never see or connect n8n.
 */
export function resolveN8nWebhookUrl(): string {
  return /^https:\/\//i.test(env.n8nWebhookUrl) ? env.n8nWebhookUrl : '';
}

/** Providers that are internal plumbing and must never appear in, or be changed through, the user-facing API. */
export function isInternalIntegration(id: string): boolean {
  return id === 'n8n';
}

/** Tenant org of the request being served, so every n8n dispatch carries `orgId` without threading it through each call. */
export const n8nOrgContext = new AsyncLocalStorage<{ orgId?: string }>();

export interface SlackSendResult {
  sent: boolean;
  via?: 'webhook' | 'bot';
  reason?: string;
}

export interface GitHubSlackNotification {
  event: string;
  repo: string;
  action?: string;
  prNumber?: number;
  prTitle?: string;
  prUrl?: string;
  author?: string;
  branch?: string;
  linkedTaskId?: string;
  taskSynced?: boolean;
  xpAwarded?: number;
  reviewState?: string;
  reviewer?: string;
  commentPath?: string;
  commentBody?: string;
  conclusion?: string;
  issueState?: string;
}

export type OperationalSlackEvent =
  | { type: 'STANDUP_NUDGE'; name: string; email: string; channelHint?: string }
  | { type: 'BLOCKER_ESCALATED'; internName: string; internEmail: string; blockers: string; updateId: string }
  | { type: 'STANDUP_ACKNOWLEDGED'; internName: string; updateId: string; feedback?: string }
  | { type: 'TASK_BLOCKED'; taskId: string; title: string; assignee: string; priority: string }
  | { type: 'TASK_COMPLETED'; taskId: string; title: string; assignee: string; xpAwarded?: number }
  | { type: 'LEAVE_REQUESTED'; leaveId: string; employeeName: string; leaveType: string; startDate: string; endDate: string; daysCount: number }
  | { type: 'LEAVE_DECIDED'; leaveId: string; employeeName: string; status: string; approverEmail?: string }
  | { type: 'MEETING_SCHEDULED'; meetingId: string; title: string; date: string; time?: string; attendees?: string[] }
  | { type: 'APPLICANT_RECEIVED'; appId: string; name: string; role: string }
  | { type: 'APPLICANT_DECIDED'; appId: string; name: string; decision: string }
  | { type: 'TRIAL_STARTED'; appId: string; name: string; role: string; githubHandle?: string };

function truncate(value: string, max = 180): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export async function postN8nDirect(
  source: string,
  payload: Record<string, unknown>,
  explicitOrgId?: string
): Promise<{ ok: boolean; configured: boolean; error?: string }> {
  const n8nUrl = resolveN8nWebhookUrl();
  if (!n8nUrl) return { ok: false, configured: false };
  const resolvedOrgId = explicitOrgId || n8nOrgContext.getStore()?.orgId;
  try {
    const res = await fetch(n8nUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source,
        timestamp: new Date().toISOString(),
        ...(resolvedOrgId ? { orgId: resolvedOrgId } : {}),
        ...payload,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, configured: true, error: `n8n webhook HTTP ${res.status}` };
    }
    return { ok: true, configured: true };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err instanceof Error ? err.message : 'n8n webhook request failed',
    };
  }
}

export function forwardToN8n(source: string, payload: Record<string, unknown>): void {
  const n8nUrl = resolveN8nWebhookUrl();
  if (!n8nUrl) return;
  const orgId = n8nOrgContext.getStore()?.orgId || (typeof payload.orgId === 'string' ? payload.orgId : '');
  void OutboxService.enqueueJob({
    orgId,
    jobType: 'dispatch_n8n',
    routingKey: 'sync.n8n',
    payload: { source, payload, orgId },
  }).catch(() => {
    void postN8nDirect(source, payload, orgId);
  });
}

function getSlackBotToken(): string {
  const ctxOrg = n8nOrgContext.getStore()?.orgId?.trim().toLowerCase();
  if (ctxOrg) {
    return (
      store.workspaceSlackAuth[ctxOrg]?.accessToken ||
      store.orgIntegrations[ctxOrg]?.slack?.accessToken ||
      env.slackBotToken ||
      ''
    );
  }
  return env.slackBotToken || '';
}

export const SlackService = {
  isConfigured(): boolean {
    return Boolean(env.slackWebhookUrl || (getSlackBotToken() && env.slackChannel));
  },

  async sendMessage(text: string, blocks?: unknown[]): Promise<SlackSendResult> {
    if (env.slackWebhookUrl) {
      try {
        const res = await fetch(env.slackWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(blocks ? { text, blocks } : { text }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          return { sent: false, via: 'webhook', reason: `HTTP ${res.status}: ${body || res.statusText}` };
        }
        return { sent: true, via: 'webhook' };
      } catch (err) {
        return { sent: false, via: 'webhook', reason: err instanceof Error ? err.message : 'Webhook request failed' };
      }
    }

    const botToken = getSlackBotToken();
    if (botToken && env.slackChannel) {
      try {
        const res = await fetch('https://slack.com/api/chat.postMessage', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            Authorization: `Bearer ${botToken}`,
          },
          body: JSON.stringify({
            channel: env.slackChannel,
            text,
            ...(blocks ? { blocks } : {}),
          }),
          signal: AbortSignal.timeout(8000),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          return { sent: false, via: 'bot', reason: data.error || `HTTP ${res.status}` };
        }
        return { sent: true, via: 'bot' };
      } catch (err) {
        return { sent: false, via: 'bot', reason: err instanceof Error ? err.message : 'Slack API request failed' };
      }
    }

    return { sent: false, reason: 'SLACK_WEBHOOK_URL (or SLACK_BOT_TOKEN + SLACK_CHANNEL) is not configured' };
  },

  async notifySectionDirect(headline: string, detail?: string): Promise<SlackSendResult> {
    if (!this.isConfigured()) {
      return { sent: false, reason: 'Slack is not configured' };
    }
    const fallbackText = detail ? `${headline} — ${detail.replace(/\n+/g, ' ')}` : headline;
    const blocks = [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: detail ? `${headline}\n${detail}` : headline,
        },
      },
    ];
    return this.sendMessage(fallbackText, blocks);
  },

  async notifySection(headline: string, detail?: string): Promise<SlackSendResult> {
    if (!this.isConfigured()) {
      return { sent: false, reason: 'Slack is not configured' };
    }
    const orgId = n8nOrgContext.getStore()?.orgId || '';
    const { value } = await OutboxService.executeAndTrack(
      {
        orgId,
        jobType: 'dispatch_slack',
        routingKey: 'sync.slack',
        payload: { kind: 'section', headline, detail },
      },
      async () => {
        const res = await this.notifySectionDirect(headline, detail);
        if (!res.sent) throw new Error(res.reason || 'Slack section send failed');
        return res as unknown as Record<string, unknown>;
      }
    ).catch((err) => ({
      value: { sent: false, reason: err instanceof Error ? err.message : 'Slack send failed' } as unknown as Record<string, unknown>,
    }));
    return value as unknown as SlackSendResult;
  },

  async notifyGitHubEventDirect(info: GitHubSlackNotification): Promise<SlackSendResult> {
    if (!this.isConfigured()) {
      return { sent: false, reason: 'Slack is not configured' };
    }

    const prRef = info.prNumber ? `#${info.prNumber}` : '';
    const prLink = info.prUrl ? `<${info.prUrl}|${info.repo}${prRef}>` : `*${info.repo}${prRef}*`;
    const taskTag = info.linkedTaskId
      ? ` • Task \`${info.linkedTaskId}\`${info.taskSynced ? ' (synced)' : ''}${
          info.xpAwarded ? ` (+${info.xpAwarded} XP)` : ''
        }`
      : '';

    let headline = `GitHub \`${info.event}\` on *${info.repo}*`;
    let detail = '';

    if (info.event === 'ping') {
      headline = `✅ GitHub webhook connected for *${info.repo}*`;
    } else if (info.event === 'pull_request') {
      headline = `🔀 PR ${info.action || 'updated'}: ${prLink}`;
      detail = `${info.prTitle ? `*${truncate(info.prTitle, 120)}*\n` : ''}Author: \`${
        info.author || 'unknown'
      }\` • Branch: \`${info.branch || '-'}\`${taskTag}`;
    } else if (info.event === 'pull_request_review') {
      headline = `👀 PR Review (${info.reviewState || 'submitted'}): ${prLink}`;
      detail = `Reviewer: \`${info.reviewer || 'unknown'}\`${
        info.prTitle ? ` • ${truncate(info.prTitle, 100)}` : ''
      }${taskTag}`;
    } else if (info.event === 'pull_request_review_comment') {
      headline = `💬 PR Review Comment (${info.action || 'created'}): ${prLink}`;
      const pathPart = info.commentPath ? ` on \`${info.commentPath}\`` : '';
      const bodyPart = info.commentBody ? `\n> ${truncate(info.commentBody, 180)}` : '';
      detail = `By: \`${info.author || 'unknown'}\`${pathPart}${bodyPart}`;
    } else if (info.event === 'issues') {
      headline = `📝 Issue ${info.action || 'updated'}: ${prLink}`;
      detail = `${info.prTitle ? `*${truncate(info.prTitle, 120)}*\n` : ''}By: \`${info.author || 'unknown'}\`${taskTag}`;
    } else if (info.event === 'check_suite') {
      headline = `🧪 Check suite \`${info.conclusion || 'completed'}\` on *${info.repo}*`;
    }

    return this.notifySectionDirect(headline, detail || undefined);
  },

  async notifyGitHubEvent(info: GitHubSlackNotification): Promise<SlackSendResult> {
    if (!this.isConfigured()) {
      return { sent: false, reason: 'Slack is not configured' };
    }
    const orgId = n8nOrgContext.getStore()?.orgId || '';
    const { value } = await OutboxService.executeAndTrack(
      {
        orgId,
        jobType: 'dispatch_slack',
        routingKey: 'sync.slack',
        payload: { kind: 'github', info },
      },
      async () => {
        const res = await this.notifyGitHubEventDirect(info);
        if (!res.sent) throw new Error(res.reason || 'Slack GitHub notification failed');
        return res as unknown as Record<string, unknown>;
      }
    ).catch((err) => ({
      value: { sent: false, reason: err instanceof Error ? err.message : 'Slack GitHub notification failed' } as unknown as Record<string, unknown>,
    }));
    return value as unknown as SlackSendResult;
  },

  async notifyOperationalEventDirect(ev: OperationalSlackEvent): Promise<SlackSendResult> {

    let headline = '';
    let detail: string | undefined;

    switch (ev.type) {
      case 'STANDUP_NUDGE':
        headline = `🔔 Standup Reminder for *${ev.name}*`;
        detail = `Please submit today's EOD standup in QuestO (${ev.email}${ev.channelHint ? ` • ${ev.channelHint}` : ''}).`;
        break;
      case 'BLOCKER_ESCALATED':
        headline = `🚨 *P0 Blocker Escalated* by ${ev.internName} (\`${ev.updateId}\`)`;
        detail = `> ${truncate(ev.blockers, 220)}\nReporter: \`${ev.internEmail}\``;
        break;
      case 'STANDUP_ACKNOWLEDGED':
        headline = `✅ Standup Acknowledged for *${ev.internName}* (\`${ev.updateId}\`)`;
        detail = ev.feedback ? `CTO Feedback: ${truncate(ev.feedback, 180)}` : undefined;
        break;
      case 'TASK_BLOCKED':
        headline = `🛑 *P0 Blocker Quest Flagged*: \`${ev.taskId}\` — ${truncate(ev.title, 100)}`;
        detail = `Assignee: *${ev.assignee}* • Priority: \`${ev.priority}\``;
        break;
      case 'TASK_COMPLETED':
        headline = `🏆 Quest Completed: \`${ev.taskId}\` — ${truncate(ev.title, 100)}`;
        detail = `Assignee: *${ev.assignee}*${ev.xpAwarded ? ` • +${ev.xpAwarded} XP minted` : ''}`;
        break;
      case 'LEAVE_REQUESTED':
        headline = `🗓️ Leave Requested by *${ev.employeeName}* (\`${ev.leaveId}\`)`;
        detail = `${ev.leaveType} • ${ev.startDate} → ${ev.endDate} (${ev.daysCount}d)`;
        break;
      case 'LEAVE_DECIDED':
        headline = `${ev.status === 'Approved' ? '✅' : '❌'} Leave ${ev.status}: *${ev.employeeName}* (\`${ev.leaveId}\`)`;
        detail = ev.approverEmail ? `Reviewed by \`${ev.approverEmail}\`` : undefined;
        break;
      case 'MEETING_SCHEDULED':
        headline = `📅 Meeting Scheduled: *${truncate(ev.title, 100)}* (\`${ev.meetingId}\`)`;
        detail = `When: \`${ev.date}${ev.time ? ` ${ev.time}` : ''}\`${ev.attendees?.length ? ` • Attendees: ${ev.attendees.join(', ')}` : ''}`;
        break;
      case 'APPLICANT_RECEIVED':
        headline = `👤 New Applicant: *${ev.name}* (\`${ev.appId}\`)`;
        detail = `Role: ${ev.role}`;
        break;
      case 'APPLICANT_DECIDED':
        headline = `📌 Talent Update: *${ev.name}* → *${ev.decision}* (\`${ev.appId}\`)`;
        break;
      case 'TRIAL_STARTED':
        headline = `⚡ 3-Day Work-Sample Trial Started: *${ev.name}* (\`${ev.appId}\`)`;
        detail = `Role: ${ev.role}${ev.githubHandle ? ` • GitHub: \`@${ev.githubHandle}\`` : ''}`;
        break;
    }

    return this.notifySectionDirect(headline, detail || undefined);
  },

  enqueueOperationalEvent(ev: OperationalSlackEvent): void {
    const orgId = n8nOrgContext.getStore()?.orgId || '';
    forwardToN8n('questo-ops-event', ev as unknown as Record<string, unknown>);
    if (!this.isConfigured()) return;
    void OutboxService.enqueueJob({
      orgId,
      jobType: 'dispatch_slack',
      routingKey: 'sync.slack',
      payload: { kind: 'operational', event: ev },
    }).catch(() => {});
  },

  async notifyOperationalEvent(ev: OperationalSlackEvent): Promise<SlackSendResult> {
    forwardToN8n('questo-ops-event', ev as unknown as Record<string, unknown>);
    if (!this.isConfigured()) {
      return { sent: false, reason: 'Slack is not configured' };
    }
    const orgId = n8nOrgContext.getStore()?.orgId || '';
    const { value } = await OutboxService.executeAndTrack(
      {
        orgId,
        jobType: 'dispatch_slack',
        routingKey: 'sync.slack',
        payload: { kind: 'operational', event: ev },
      },
      async () => {
        const res = await this.notifyOperationalEventDirect(ev);
        if (!res.sent) throw new Error(res.reason || 'Slack operational notification failed');
        return res as unknown as Record<string, unknown>;
      }
    ).catch((err) => ({
      value: { sent: false, reason: err instanceof Error ? err.message : 'Slack operational notification failed' } as unknown as Record<string, unknown>,
    }));
    return value as unknown as SlackSendResult;
  },
};
