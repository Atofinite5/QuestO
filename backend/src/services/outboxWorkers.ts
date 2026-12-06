import { env } from '../config/env.js';
import { AiService } from './aiService.js';
import { DataService } from './dataService.js';
import { syncWorkspaceGoogleSheet } from './googleSheetsService.js';
import { sendEmailDirect } from './mailService.js';
import { OutboxService } from './outboxService.js';
import { postN8nDirect, n8nOrgContext, SlackService } from './slackService.js';
import { WorkVerificationService } from './workVerificationService.js';

let registered = false;

function withOrgContext<T>(jobOrgId: string | undefined, fn: () => Promise<T>): Promise<T> {
  const orgId = String(jobOrgId || '').trim() || undefined;
  return n8nOrgContext.run({ orgId }, fn);
}

export function registerOutboxWorkers(): void {
  if (registered) return;
  registered = true;

  OutboxService.registerHandler('verify_task', (job) =>
    withOrgContext(job.orgId, async () => {
    const taskId = String(job.payload.taskId || '').trim();
    const orgId = String(job.payload.orgId || job.orgId || '').trim() || undefined;
    const prUrl = typeof job.payload.prUrl === 'string' ? job.payload.prUrl : undefined;
    const repo = typeof job.payload.repo === 'string' ? job.payload.repo : undefined;

    if (!taskId) throw new Error('verify_task requires payload.taskId');
    const tasks = await DataService.getTasks(orgId);
    const task = tasks.find((t) => t.taskId.toUpperCase() === taskId.toUpperCase());
    if (!task) {
      return { skipped: true, reason: `Task ${taskId} not found` };
    }
    const result = await WorkVerificationService.verifyTask(task, { prUrl, repo });
    return {
      taskId: task.taskId,
      verdict: result.verification.verdict,
      score: result.verification.score,
      prState: result.pullRequest?.state || null,
    };
    })
  );

  OutboxService.registerHandler('verify_standup', (job) =>
    withOrgContext(job.orgId, async () => {
    const updateId = String(job.payload.updateId || '').trim();
    const orgId = String(job.payload.orgId || job.orgId || '').trim() || undefined;
    if (!updateId) throw new Error('verify_standup requires payload.updateId');

    const eods = await DataService.getEods(orgId);
    const standup = eods.find((e) => e.updateId.toUpperCase() === updateId.toUpperCase());
    if (!standup) {
      return { skipped: true, reason: `Standup ${updateId} not found` };
    }
    const verification = await WorkVerificationService.verifyStandup(standup);
    return {
      updateId: standup.updateId,
      verdict: verification.verdict,
      score: verification.score,
    };
    })
  );

  OutboxService.registerHandler('dispatch_email', (job) =>
    withOrgContext(job.orgId, async () => {
    const p = job.payload as {
      to?: string[];
      cc?: string[];
      bcc?: string[];
      replyTo?: string;
      fromEmail?: string;
      subject?: string;
      text?: string;
      html?: string;
      displayName?: string;
      overrideToken?: string;
      attachments?: Array<{ filename: string; content: string; contentType: string; encoding?: 'base64' }>;
    };
    if (!Array.isArray(p.to) || p.to.length === 0 || !p.subject) {
      throw new Error('dispatch_email requires payload.to[] and payload.subject');
    }
    const res = await sendEmailDirect({
      to: p.to,
      cc: p.cc,
      bcc: p.bcc,
      replyTo: p.replyTo,
      fromEmail: p.fromEmail,
      subject: p.subject,
      text: p.text || '',
      html: p.html || '',
      displayName: p.displayName,
      overrideToken: p.overrideToken,
      attachments: Array.isArray(p.attachments) ? p.attachments : undefined,
    });
    if (!res.sent) {
      throw new Error(res.error || 'Email delivery failed');
    }
    return {
      sent: true,
      provider: res.provider || 'smtp',
      messageId: res.messageId || '',
      to: res.to,
    };
    })
  );

  OutboxService.registerHandler('dispatch_slack', (job) =>
    withOrgContext(job.orgId, async () => {
    const kind = String(job.payload.kind || 'operational');
    if (!SlackService.isConfigured()) {
      return { skipped: true, reason: 'Slack is not configured' };
    }
    if (kind === 'github' && job.payload.info) {
      const res = await SlackService.notifyGitHubEventDirect(job.payload.info as any);
      if (!res.sent) throw new Error(res.reason || 'Slack GitHub notification failed');
      return { sent: true, via: res.via || 'webhook' };
    }
    if (kind === 'section') {
      const res = await SlackService.notifySectionDirect(
        String(job.payload.headline || ''),
        typeof job.payload.detail === 'string' ? job.payload.detail : undefined
      );
      if (!res.sent) throw new Error(res.reason || 'Slack section notification failed');
      return { sent: true, via: res.via || 'webhook' };
    }
    if (job.payload.event) {
      const res = await SlackService.notifyOperationalEventDirect(job.payload.event as any);
      if (!res.sent) throw new Error(res.reason || 'Slack operational notification failed');
      return { sent: true, via: res.via || 'webhook' };
    }
    throw new Error('Unknown dispatch_slack payload');
    })
  );

  OutboxService.registerHandler('dispatch_n8n', (job) =>
    withOrgContext(job.orgId, async () => {
    const source = String(job.payload.source || 'questo-outbox');
    const data = (job.payload.payload as Record<string, unknown>) || {};
    const orgId = String(job.payload.orgId || job.orgId || '').trim() || undefined;
    const outcome = await postN8nDirect(source, data, orgId);
    if (!outcome.ok && outcome.configured) {
      throw new Error(outcome.error || 'n8n webhook dispatch failed');
    }
    return { dispatched: outcome.ok, configured: outcome.configured };
    })
  );

  OutboxService.registerHandler('sync_sheets', (job) =>
    withOrgContext(job.orgId, async () => {
    const orgId = String(job.payload.orgId || job.orgId || '').trim() || undefined;
    const reason = String(job.payload.reason || 'outbox_sync');
    const res = await syncWorkspaceGoogleSheet(orgId, reason);
    return {
      synced: res.synced,
      spreadsheetId: res.spreadsheetId,
      rowsSynced: res.rowsSynced,
      account: res.account,
    };
    })
  );

  OutboxService.registerHandler('ai_async', (job) =>
    withOrgContext(job.orgId, async () => {
    const operation = String(job.payload.operation || 'json_prompt');
    const promptText = String(job.payload.promptText || job.payload.prompt || '').trim();
    const systemInstruction = String(
      job.payload.systemInstruction ||
        'You are QuestO AI Operations Copilot. Respond with concise, actionable JSON.'
    );
    const orgId = String(job.payload.orgId || job.orgId || '').trim() || undefined;

    if (!promptText) {
      throw new Error('ai_async requires payload.prompt or payload.promptText');
    }

    if (operation === 'workspace_brief') {
      const [tasks, eods, leaves] = await Promise.all([
        DataService.getTasks(orgId),
        DataService.getEods(orgId),
        DataService.getLeaves(orgId),
      ]);
      const contextSummary = `Org: ${orgId || 'global'}, Tasks: ${tasks.length} (${tasks.filter((t) => t.status === 'Done').length} done), Standups: ${eods.length}, Pending Leaves: ${leaves.filter((l) => l.status === 'Pending').length}.`;
      const ai = await AiService.generateJson<Record<string, unknown>>(
        `${contextSummary}\nRequest: ${promptText}`,
        `${systemInstruction}\nReturn JSON with { "title": string, "summary": string, "recommendations": string[] }.`
      );
      if (ai) return { provider: ai.provider, ...ai.data };
      return {
        provider: 'local-fallback',
        title: 'Async Workspace Brief',
        summary: contextSummary,
        recommendations: ['Review open blockers and pending leave requests.'],
      };
    }

    const ai = await AiService.generateJson<Record<string, unknown>>(promptText, systemInstruction);
    if (ai) {
      return { provider: ai.provider, result: ai.data };
    }
    if (env.nodeEnv === 'production' && !AiService.getStatus().isLive) {
      throw new Error('No AI provider key configured');
    }
    return {
      provider: 'local-fallback',
      result: { summary: `Processed async prompt (${promptText.slice(0, 120)})`, ok: true },
    };
    })
  );
}
