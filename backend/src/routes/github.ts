import crypto from 'node:crypto';
import express, { Request, Response, Router } from 'express';
import { env } from '../config/env.js';
import { DataService, resolveRequestOrgId } from '../services/dataService.js';
import { GitHubSlackNotification, resolveN8nWebhookUrl, SlackService } from '../services/slackService.js';
import { WorkVerificationService } from '../services/workVerificationService.js';
import { PullRequestRecord, store } from '../store/memoryStore.js';

export const githubWebhookRouter = Router();
export const githubApiRouter = Router();

const TASK_ID_REGEX = /\b(QST-(?:[A-Z]+-)?\d+)\b/i;

function verifyGitHubSignature(rawBody: Buffer, signatureHeader: string | undefined, secret: string): boolean {
  if (!signatureHeader) return false;
  const parts = signatureHeader.split('=');
  if (parts.length !== 2 || parts[0] !== 'sha256' || !/^[0-9a-f]{64}$/i.test(parts[1])) return false;

  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const incomingBuf = Buffer.from(parts[1], 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (incomingBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(incomingBuf, expectedBuf);
}

function extractTaskId(...sources: Array<string | undefined>): string | undefined {
  for (const src of sources) {
    if (!src) continue;
    const match = src.match(TASK_ID_REGEX);
    if (match) return match[1].toUpperCase();
  }
  return undefined;
}

function hoursBetween(startIso?: string, endIso?: string): number | undefined {
  if (!startIso || !endIso) return undefined;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  return Math.round((ms / 3_600_000) * 100) / 100;
}

function upsertPullRequest(pr: PullRequestRecord): PullRequestRecord {
  const idx = store.pullRequests.findIndex((item) => item.id === pr.id);
  if (idx >= 0) store.pullRequests[idx] = pr;
  else {
    store.pullRequests.unshift(pr);
    if (store.pullRequests.length > 250) store.pullRequests.length = 250;
  }
  return pr;
}

async function syncTaskFromPullRequest(
  linkedTaskId: string | undefined,
  targetStatus: 'In Progress' | 'In Review' | 'Done'
): Promise<{ taskSynced: boolean; xpAwarded?: number }> {
  if (!linkedTaskId) return { taskSynced: false };
  const result = await DataService.updateTaskStatus(linkedTaskId, targetStatus);
  return { taskSynced: Boolean(result.task), xpAwarded: result.xpAwarded };
}

async function verifyLinkedTaskAsync(linkedTaskId?: string): Promise<void> {
  if (!linkedTaskId) return;
  const tasks = await DataService.getTasks();
  const match = tasks.find((t) => t.taskId.toUpperCase() === linkedTaskId.toUpperCase());
  if (match) {
    await WorkVerificationService.verifyTask(match);
  }
}

/* ─── GitHub Webhook Receiver (Raw Body for HMAC-SHA256) ────── */
githubWebhookRouter.post(
  '/',
  express.raw({ type: 'application/json', limit: '5mb' }),
  async (req: Request, res: Response) => {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(415).json({ status: 'error', message: 'Expected application/json payload' });
    }
    const rawBody = req.body;
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    const deliveryId = String(req.headers['x-github-delivery'] || '');
    const event = String(req.headers['x-github-event'] || '');
    const webhookSecret = env.githubWebhookSecret || store.oauthApps.github?.webhookSecret || '';

    if (webhookSecret) {
      if (!verifyGitHubSignature(rawBody, signature, webhookSecret)) {
        return res.status(401).json({ status: 'error', message: 'Invalid GitHub webhook signature' });
      }
    } else if (env.nodeEnv === 'production') {
      return res.status(503).json({ status: 'error', message: 'GITHUB_WEBHOOK_SECRET is not configured.' });
    }

    if (deliveryId && store.processedDeliveries.has(deliveryId)) {
      return res.json({ status: 'ok', duplicate: true, deliveryId });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({ status: 'error', message: 'Invalid JSON payload' });
    }

    if (deliveryId) {
      if (store.processedDeliveries.size >= 2000) {
        const oldest = store.processedDeliveries.values().next().value;
        if (oldest) store.processedDeliveries.delete(oldest);
      }
      store.processedDeliveries.add(deliveryId);
    }

    const repo = String(payload?.repository?.full_name || 'unknown/repo');

    if (event === 'ping') {
      const slack = await SlackService.notifyGitHubEvent({ event: 'ping', repo });
      return res.json({ status: 'ok', event: 'ping', zen: payload?.zen || 'pong', slack });
    }

    let automationResult: Record<string, unknown> = { event, repo };
    let slackPayload: GitHubSlackNotification = { event, repo };

    if (event === 'pull_request' && payload?.pull_request) {
      const pr = payload.pull_request;
      const action = String(payload.action || '');
      const prId = `${repo}#${pr.number}`;
      const existing = store.pullRequests.find((item) => item.id === prId);
      const linkedTaskId =
        existing?.linkedTaskId || extractTaskId(pr.head?.ref, pr.title, pr.body);

      let nextState: PullRequestRecord['state'] = existing?.state || 'open';
      let targetTaskStatus: 'In Progress' | 'In Review' | 'Done' | null = null;

      if (action === 'opened' || action === 'reopened' || action === 'converted_to_draft') {
        nextState = pr.draft ? 'draft' : 'in_review';
        targetTaskStatus = pr.draft ? 'In Progress' : 'In Review';
      } else if (action === 'ready_for_review' || action === 'review_requested') {
        nextState = 'in_review';
        targetTaskStatus = 'In Review';
      } else if (action === 'closed') {
        nextState = pr.merged ? 'merged' : 'closed';
        if (pr.merged) targetTaskStatus = 'Done';
      }

      const mergedAt = pr.merged_at || existing?.mergedAt;
      const createdAt = pr.created_at || existing?.createdAt || new Date().toISOString();
      const record: PullRequestRecord = {
        id: prId,
        repo,
        prNumber: Number(pr.number),
        title: String(pr.title || ''),
        branch: String(pr.head?.ref || ''),
        url: String(pr.html_url || ''),
        authorLogin: String(pr.user?.login || 'unknown'),
        linkedTaskId,
        state: nextState,
        additions: Number(pr.additions ?? existing?.additions ?? 0),
        deletions: Number(pr.deletions ?? existing?.deletions ?? 0),
        changedFiles: Number(pr.changed_files ?? existing?.changedFiles ?? 0),
        createdAt,
        firstReviewedAt: existing?.firstReviewedAt,
        approvedAt: existing?.approvedAt,
        mergedAt,
        closedAt: pr.closed_at || existing?.closedAt,
        timeToFirstReviewHours: existing?.timeToFirstReviewHours,
        cycleTimeHours: hoursBetween(createdAt, mergedAt),
        reviewers: existing?.reviewers || [],
        checksConclusion: existing?.checksConclusion || 'pending',
      };
      upsertPullRequest(record);

      const sync = targetTaskStatus
        ? await syncTaskFromPullRequest(linkedTaskId, targetTaskStatus)
        : { taskSynced: false };
      void verifyLinkedTaskAsync(linkedTaskId);
      automationResult = { ...automationResult, action, prId, linkedTaskId, state: nextState, ...sync };
      slackPayload = {
        event,
        repo,
        action,
        prNumber: record.prNumber,
        prTitle: record.title,
        prUrl: record.url,
        author: record.authorLogin,
        branch: record.branch,
        linkedTaskId,
        ...sync,
      };
    } else if (event === 'pull_request_review' && payload?.pull_request && payload?.review) {
      const pr = payload.pull_request;
      const review = payload.review;
      const prId = `${repo}#${pr.number}`;
      const existing = store.pullRequests.find((item) => item.id === prId);
      const reviewer = String(review.user?.login || '');
      const reviewState = String(review.state || '').toLowerCase();
      const submittedAt = String(review.submitted_at || new Date().toISOString());
      const createdAt = existing?.createdAt || pr.created_at || submittedAt;

      const reviewers = Array.from(
        new Set([...(existing?.reviewers || []), ...(reviewer ? [reviewer] : [])])
      );
      const firstReviewedAt = existing?.firstReviewedAt || submittedAt;
      const approvedAt = reviewState === 'approved' ? existing?.approvedAt || submittedAt : existing?.approvedAt;
      const state: PullRequestRecord['state'] =
        reviewState === 'approved'
          ? 'approved'
          : reviewState === 'changes_requested'
          ? 'changes_requested'
          : existing?.state || 'in_review';

      const record: PullRequestRecord = {
        id: prId,
        repo,
        prNumber: Number(pr.number),
        title: String(pr.title || existing?.title || ''),
        branch: String(pr.head?.ref || existing?.branch || ''),
        url: String(pr.html_url || existing?.url || ''),
        authorLogin: String(pr.user?.login || existing?.authorLogin || 'unknown'),
        linkedTaskId: existing?.linkedTaskId || extractTaskId(pr.head?.ref, pr.title, pr.body),
        state,
        additions: existing?.additions ?? Number(pr.additions ?? 0),
        deletions: existing?.deletions ?? Number(pr.deletions ?? 0),
        changedFiles: existing?.changedFiles ?? Number(pr.changed_files ?? 0),
        createdAt,
        firstReviewedAt,
        approvedAt,
        mergedAt: existing?.mergedAt,
        closedAt: existing?.closedAt,
        timeToFirstReviewHours: hoursBetween(createdAt, firstReviewedAt),
        cycleTimeHours: existing?.cycleTimeHours,
        reviewers,
        checksConclusion: existing?.checksConclusion || 'pending',
      };
      upsertPullRequest(record);
      void verifyLinkedTaskAsync(record.linkedTaskId);
      automationResult = { ...automationResult, prId, reviewState, reviewer, timeToFirstReviewHours: record.timeToFirstReviewHours };
      slackPayload = {
        event,
        repo,
        prNumber: record.prNumber,
        prTitle: record.title,
        prUrl: record.url,
        reviewer,
        reviewState,
        linkedTaskId: record.linkedTaskId,
      };
    } else if (event === 'pull_request_review_comment' && payload?.comment) {
      const pr = payload.pull_request;
      const comment = payload.comment;
      const action = String(payload.action || 'created');
      const prNumber = pr?.number ? Number(pr.number) : undefined;
      const prId = prNumber ? `${repo}#${prNumber}` : undefined;
      const author = String(comment.user?.login || 'unknown');
      const commentPath = String(comment.path || '');
      const commentBody = String(comment.body || '');

      automationResult = { ...automationResult, action, prId, author, commentPath };
      slackPayload = {
        event,
        repo,
        action,
        prNumber,
        prTitle: String(pr?.title || ''),
        prUrl: String(comment.html_url || pr?.html_url || ''),
        author,
        commentPath,
        commentBody,
      };
    } else if (event === 'check_suite' && payload?.check_suite) {
      const suite = payload.check_suite;
      const prs = Array.isArray(suite.pull_requests) ? suite.pull_requests : [];
      const conclusion: PullRequestRecord['checksConclusion'] =
        suite.conclusion === 'success' ? 'success' : suite.conclusion === 'failure' ? 'failure' : 'pending';
      for (const p of prs) {
        const prId = `${repo}#${p.number}`;
        const existing = store.pullRequests.find((item) => item.id === prId);
        if (existing) {
          existing.checksConclusion = conclusion;
          void verifyLinkedTaskAsync(existing.linkedTaskId);
        }
      }
      automationResult = { ...automationResult, conclusion, updatedPrs: prs.length };
      slackPayload = { event, repo, conclusion };
    }

    const slack = await SlackService.notifyGitHubEvent(slackPayload);

    const n8nUrl = resolveN8nWebhookUrl();
    if (n8nUrl) {
      fetch(n8nUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'questo-github-webhook', ...automationResult }),
        signal: AbortSignal.timeout(8000),
      }).catch(() => {});
    }

    return res.json({ status: 'ok', ...automationResult, slack });
  }
);

/* ─── Engineering Flow & DORA Telemetry API ──────────────────── */
githubApiRouter.get('/metrics', (_req: Request, res: Response) => {
  const prs = store.pullRequests;
  const merged = prs.filter((p) => p.state === 'merged' && typeof p.cycleTimeHours === 'number');
  const reviewed = prs.filter((p) => typeof p.timeToFirstReviewHours === 'number');
  const now = Date.now();
  const stalePrs = prs.filter(
    (p) =>
      (p.state === 'open' || p.state === 'in_review') &&
      !p.firstReviewedAt &&
      now - new Date(p.createdAt).getTime() > 24 * 3_600_000
  );
  const smallBatchPrs = prs.filter((p) => p.additions + p.deletions > 0 && p.additions + p.deletions <= 300);

  const avgCycleTimeHours = merged.length
    ? Math.round((merged.reduce((acc, p) => acc + (p.cycleTimeHours || 0), 0) / merged.length) * 100) / 100
    : 0;
  const avgTimeToFirstReviewHours = reviewed.length
    ? Math.round((reviewed.reduce((acc, p) => acc + (p.timeToFirstReviewHours || 0), 0) / reviewed.length) * 100) / 100
    : 0;

  res.json({
    status: 'success',
    summary: {
      totalPrs: prs.length,
      openPrs: prs.filter((p) => ['draft', 'open', 'in_review', 'changes_requested', 'approved'].includes(p.state)).length,
      mergedPrs: merged.length,
      stalePrsCount: stalePrs.length,
      avgCycleTimeHours,
      avgTimeToFirstReviewHours,
      smallBatchRate: prs.length ? Math.round((smallBatchPrs.length / prs.length) * 100) : 0,
    },
    stalePrs,
    pullRequests: prs,
  });
});

/* ─── Zero-Lying Standup Autofill from GitHub PRs ───────────── */
githubApiRouter.get('/standup-autofill', (req: Request, res: Response) => {
  const authorQuery = String(req.query.author || '').trim().toLowerCase();
  const sinceMs = Date.now() - 24 * 3_600_000;

  const recentPrs = store.pullRequests.filter((p) => {
    const matchesAuthor = !authorQuery || p.authorLogin.toLowerCase().includes(authorQuery);
    const ts = new Date(p.mergedAt || p.createdAt).getTime();
    return matchesAuthor && ts >= sinceMs;
  });

  const mergedLines = recentPrs
    .filter((p) => p.state === 'merged')
    .map((p) => `• Merged PR #${p.prNumber}: ${p.title}${p.linkedTaskId ? ` (${p.linkedTaskId})` : ''}`);
  const activeLines = recentPrs
    .filter((p) => p.state !== 'merged' && p.state !== 'closed')
    .map((p) => `• [${p.state}] PR #${p.prNumber}: ${p.title}${p.linkedTaskId ? ` (${p.linkedTaskId})` : ''}`);

  res.json({
    status: 'success',
    count: recentPrs.length,
    tasksCompletedDraft: [...mergedLines, ...activeLines].join('\n'),
    pullRequests: recentPrs,
  });
});

/* ─── Trial Candidate Proof-of-Work Scorecard ───────────────── */
githubApiRouter.get('/trial-scorecard', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req);
  const email = String(req.query.email || '').trim().toLowerCase();
  const name = String(req.query.name || '').trim().toLowerCase();
  const githubLogin = String(req.query.githubLogin || '').trim().replace(/^@/, '').toLowerCase();

  const [tasks, eods] = await Promise.all([DataService.getTasks(orgId), DataService.getEods(orgId)]);

  const trialTasks = tasks.filter(
    (t) =>
      (t.tags?.includes('trial-quest') || t.taskId.startsWith('QST-TRL-')) &&
      ((email && (t.assigneeEmail || '').toLowerCase() === email) || (name && (t.assignee || '').toLowerCase() === name))
  );
  const completedTrialTasks = trialTasks.filter((t) => t.status === 'Done');
  const linkedIds = new Set(trialTasks.map((t) => t.taskId.toUpperCase()));
  const firstName = name.split(/\s+/)[0] || '';

  const candidatePrs = store.pullRequests.filter((p) => {
    const matchTask = Boolean(p.linkedTaskId && linkedIds.has(p.linkedTaskId.toUpperCase()));
    const matchLogin = Boolean(githubLogin && p.authorLogin.toLowerCase() === githubLogin);
    const matchName = Boolean(firstName.length >= 4 && p.authorLogin.toLowerCase().includes(firstName));
    return matchTask || matchLogin || matchName;
  });

  const mergedPrs = candidatePrs.filter((p) => p.state === 'merged');
  const cycleTimes = mergedPrs.map((p) => p.cycleTimeHours).filter((v): v is number => typeof v === 'number');
  const avgCycleTimeHours = cycleTimes.length
    ? Math.round((cycleTimes.reduce((a, b) => a + b, 0) / cycleTimes.length) * 100) / 100
    : 0;
  const smallBatchPrs = candidatePrs.filter((p) => p.additions + p.deletions > 0 && p.additions + p.deletions <= 300);
  const standupsCount = eods.filter(
    (e) => (email && e.internEmail.toLowerCase() === email) || (name && e.internName.toLowerCase() === name)
  ).length;

  const questPoints = trialTasks.length > 0 ? Math.round((completedTrialTasks.length / trialTasks.length) * 50) : 0;
  const prPoints = Math.min(35, mergedPrs.length * 20 + (smallBatchPrs.length > 0 ? 15 : 0));
  const standupPoints = Math.min(15, standupsCount * 5);
  const readinessScore = Math.min(100, questPoints + prPoints + standupPoints);

  const recommendation =
    readinessScore >= 75 ? 'Strong Hire' : readinessScore >= 40 ? 'In Progress — Continue Trial' : trialTasks.length > 0 ? 'Awaiting Trial Delivery' : 'Not Started';

  res.json({
    status: 'success',
    scorecard: {
      trialActive: trialTasks.length > 0,
      trialTasksTotal: trialTasks.length,
      trialTasksDone: completedTrialTasks.length,
      prsTracked: candidatePrs.length,
      prsMerged: mergedPrs.length,
      avgCycleTimeHours,
      standupsCount,
      readinessScore,
      recommendation,
      tasks: trialTasks,
      pullRequests: candidatePrs,
    },
  });
});

/* ─── Independent Work, PR Check & Code Quality Verification ── */
githubApiRouter.get('/verifications', (_req: Request, res: Response) => {
  res.json({
    status: 'success',
    verifications: store.workVerifications,
    list: Object.values(store.workVerifications),
  });
});

githubApiRouter.post('/verify-task/:taskId', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req);
  const { taskId } = req.params;
  const { prUrl, repo } = (req.body || {}) as { prUrl?: string; repo?: string };
  const tasks = await DataService.getTasks(orgId);
  const task = tasks.find((t) => t.taskId.toUpperCase() === String(taskId).toUpperCase());
  if (!task) {
    return res.status(404).json({ status: 'error', message: `Task ${taskId} not found` });
  }
  const result = await WorkVerificationService.verifyTask(task, { prUrl, repo });
  res.json({ status: 'success', ...result });
});

githubApiRouter.post('/verify-standup/:updateId', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req);
  const { updateId } = req.params;
  const eods = await DataService.getEods(orgId);
  const standup = eods.find((e) => e.updateId.toUpperCase() === String(updateId).toUpperCase());
  if (!standup) {
    return res.status(404).json({ status: 'error', message: `Standup ${updateId} not found` });
  }
  const verification = await WorkVerificationService.verifyStandup(standup);
  res.json({ status: 'success', verification });
});
