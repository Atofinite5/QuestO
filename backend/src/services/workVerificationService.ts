import { env } from '../config/env.js';
import { AiService } from './aiService.js';
import { DataService } from './dataService.js';
import { isValidGitHubRepoSlug } from '../utils/security.js';
import {
  PullRequestRecord,
  StandupRecord,
  TaskRecord,
  VerificationVerdict,
  WorkVerificationChecks,
  WorkVerificationRecord,
  store,
} from '../store/memoryStore.js';

const TASK_ID_REGEX = /\b(QST-(?:[A-Z]+-)?\d+)\b/gi;
const PR_REF_REGEX = /(?:github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/(\d+)|#(\d+))/gi;

interface GitHubPrFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

interface DeepGitHubPrInspection {
  pr: PullRequestRecord;
  files: GitHubPrFile[];
  liveFetched: boolean;
}

function resolveDeveloperGitHub(email?: string, preferredRepo?: string, orgId?: string): {
  token: string;
  githubLogin: string;
  repo: string;
  hasPersonalOAuth: boolean;
} {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanOrg = (orgId || '').trim().toLowerCase();
  const devAuth = cleanEmail
    ? (cleanOrg ? store.developerGithubAuth[`${cleanOrg}::${cleanEmail}`] : undefined) ||
      Object.values(store.developerGithubAuth).find(
        (d) => d.email.toLowerCase() === cleanEmail && (!cleanOrg || !d.orgId || d.orgId.toLowerCase() === cleanOrg)
      )
    : undefined;
  const token = devAuth?.accessToken || (!cleanEmail ? env.githubToken || '' : '');
  const githubLogin = devAuth?.githubLogin || '';
  const repo =
    preferredRepo?.trim() ||
    devAuth?.defaultRepo ||
    devAuth?.repos?.[0] ||
    getDefaultRepo();
  return {
    token,
    githubLogin,
    repo,
    hasPersonalOAuth: Boolean(devAuth?.accessToken),
  };
}

function getDefaultRepo(): string {
  const gh = store.integrations.find((c) => c.id === 'github');
  return gh?.target?.trim() || 'Atofinite5/QuestO';
}

function ghHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'QuestO-Work-Verifier',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function hoursBetween(startIso?: string, endIso?: string): number | undefined {
  if (!startIso || !endIso) return undefined;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  return Math.round((ms / 3_600_000) * 100) / 100;
}

function parsePrReference(prRef?: string, fallbackRepo?: string): { repo: string; prNumber?: number } {
  const raw = (prRef || '').trim();
  const safeFallback = isValidGitHubRepoSlug(fallbackRepo) ? fallbackRepo.trim() : getDefaultRepo();
  if (!raw) return { repo: safeFallback };

  const urlMatch = raw.match(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/(\d+)/i);
  if (urlMatch && isValidGitHubRepoSlug(urlMatch[1])) {
    return { repo: urlMatch[1], prNumber: Number(urlMatch[2]) };
  }
  const fullMatch = raw.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)$/);
  if (fullMatch && isValidGitHubRepoSlug(fullMatch[1])) {
    return { repo: fullMatch[1], prNumber: Number(fullMatch[2]) };
  }
  const numMatch = raw.match(/^#?(\d+)$/);
  if (numMatch) {
    return { repo: safeFallback, prNumber: Number(numMatch[1]) };
  }
  return { repo: safeFallback };
}

function upsertStorePr(pr: PullRequestRecord): PullRequestRecord {
  const idx = store.pullRequests.findIndex((p) => p.id === pr.id);
  if (idx >= 0) store.pullRequests[idx] = pr;
  else {
    store.pullRequests.unshift(pr);
    if (store.pullRequests.length > 250) store.pullRequests.length = 250;
  }
  return pr;
}

function saveVerificationRecord(key: string, record: WorkVerificationRecord): void {
  const keys = Object.keys(store.workVerifications);
  if (keys.length >= 250 && !(key in store.workVerifications)) {
    delete store.workVerifications[keys[0]];
  }
  store.workVerifications[key] = record;
}

async function fetchLivePullRequest(
  repo: string,
  prNumber: number,
  tokenOverride?: string
): Promise<DeepGitHubPrInspection | null> {
  if (!isValidGitHubRepoSlug(repo) || !Number.isInteger(prNumber) || prNumber <= 0) return null;
  const token = tokenOverride || resolveDeveloperGitHub().token;
  const headers = ghHeaders(token);

  try {
    const prRes = await fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!prRes.ok) return null;
    const prData = (await prRes.json()) as any;

    const [filesRes, reviewsRes, checksRes, statusRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}/files?per_page=50`, {
        headers,
        signal: AbortSignal.timeout(8000),
      }).catch(() => null),
      fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}/reviews?per_page=30`, {
        headers,
        signal: AbortSignal.timeout(8000),
      }).catch(() => null),
      prData?.head?.sha
        ? fetch(`https://api.github.com/repos/${repo}/commits/${prData.head.sha}/check-runs`, {
            headers,
            signal: AbortSignal.timeout(8000),
          }).catch(() => null)
        : Promise.resolve(null),
      prData?.head?.sha
        ? fetch(`https://api.github.com/repos/${repo}/commits/${prData.head.sha}/status`, {
            headers,
            signal: AbortSignal.timeout(8000),
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const files = filesRes?.ok ? ((await filesRes.json()) as GitHubPrFile[]) : [];
    const reviews = reviewsRes?.ok ? ((await reviewsRes.json()) as any[]) : [];
    const checkRunsJson = checksRes?.ok ? ((await checksRes.json()) as any) : null;
    const statusJson = statusRes?.ok ? ((await statusRes.json()) as any) : null;

    const reviewers = Array.from(
      new Set(reviews.map((r) => String(r?.user?.login || '')).filter(Boolean))
    );
    const firstReviewedAt = reviews[0]?.submitted_at ? String(reviews[0].submitted_at) : undefined;
    const latestReviewStates = new Map<string, string>();
    for (const r of reviews) {
      const login = String(r?.user?.login || '');
      if (login) latestReviewStates.set(login, String(r?.state || '').toUpperCase());
    }
    const hasChangesRequested = Array.from(latestReviewStates.values()).includes('CHANGES_REQUESTED');
    const approvedReview = reviews.find((r) => String(r?.state || '').toUpperCase() === 'APPROVED');

    let checksConclusion: PullRequestRecord['checksConclusion'] = 'pending';
    const runs = Array.isArray(checkRunsJson?.check_runs) ? checkRunsJson.check_runs : [];
    if (runs.length > 0) {
      const anyFailed = runs.some((r: any) => ['failure', 'timed_out', 'cancelled'].includes(String(r.conclusion)));
      const allSucceeded = runs.every((r: any) =>
        ['success', 'neutral', 'skipped'].includes(String(r.conclusion))
      );
      checksConclusion = anyFailed ? 'failure' : allSucceeded ? 'success' : 'pending';
    } else if (statusJson?.state === 'success') {
      checksConclusion = 'success';
    } else if (statusJson?.state === 'failure' || statusJson?.state === 'error') {
      checksConclusion = 'failure';
    }

    let state: PullRequestRecord['state'] = prData.merged_at
      ? 'merged'
      : prData.state === 'closed'
      ? 'closed'
      : prData.draft
      ? 'draft'
      : hasChangesRequested
      ? 'changes_requested'
      : approvedReview
      ? 'approved'
      : reviews.length > 0
      ? 'in_review'
      : 'open';

    const existing = store.pullRequests.find((p) => p.id === `${repo}#${prNumber}`);
    const match = `${prData.head?.ref || ''} ${prData.title || ''} ${prData.body || ''}`.match(
      /\b(QST-(?:[A-Z]+-)?\d+)\b/i
    );

    const record: PullRequestRecord = {
      id: `${repo}#${prNumber}`,
      repo,
      prNumber,
      title: String(prData.title || ''),
      branch: String(prData.head?.ref || ''),
      url: String(prData.html_url || ''),
      authorLogin: String(prData.user?.login || 'unknown'),
      linkedTaskId: existing?.linkedTaskId || (match ? match[1].toUpperCase() : undefined),
      state,
      additions: Number(prData.additions ?? 0),
      deletions: Number(prData.deletions ?? 0),
      changedFiles: Number(prData.changed_files ?? files.length ?? 0),
      createdAt: String(prData.created_at || new Date().toISOString()),
      firstReviewedAt: existing?.firstReviewedAt || firstReviewedAt,
      approvedAt: existing?.approvedAt || (approvedReview?.submitted_at ? String(approvedReview.submitted_at) : undefined),
      mergedAt: prData.merged_at ? String(prData.merged_at) : undefined,
      closedAt: prData.closed_at ? String(prData.closed_at) : undefined,
      timeToFirstReviewHours: hoursBetween(prData.created_at, firstReviewedAt),
      cycleTimeHours: hoursBetween(prData.created_at, prData.merged_at),
      reviewers: reviewers.length ? reviewers : existing?.reviewers || [],
      checksConclusion: checksConclusion !== 'pending' ? checksConclusion : existing?.checksConclusion || 'pending',
    };
    upsertStorePr(record);

    return { pr: record, files, liveFetched: true };
  } catch {
    return null;
  }
}

async function discoverPrForTask(task: TaskRecord, explicitPrRef?: string, explicitRepo?: string): Promise<DeepGitHubPrInspection | null> {
  const devGh = resolveDeveloperGitHub(task.assigneeEmail, explicitRepo || task.repo, task.orgId);
  const targetRepo = explicitRepo?.trim() || task.repo?.trim() || devGh.repo;
  const parsed = parsePrReference(explicitPrRef, targetRepo);
  if (parsed.prNumber) {
    const live = await fetchLivePullRequest(parsed.repo, parsed.prNumber, devGh.token);
    if (live) {
      live.pr.linkedTaskId = task.taskId.toUpperCase();
      upsertStorePr(live.pr);
      return live;
    }
    const local = store.pullRequests.find((p) => p.prNumber === parsed.prNumber && p.repo === parsed.repo)
      || store.pullRequests.find((p) => p.prNumber === parsed.prNumber);
    if (local) {
      local.linkedTaskId = task.taskId.toUpperCase();
      return { pr: local, files: [], liveFetched: false };
    }
  }

  const normalizedId = task.taskId.toUpperCase();
  const matchTaskInStore = (prs: PullRequestRecord[]) =>
    prs.find(
      (p) =>
        (!targetRepo || p.repo.toLowerCase() === targetRepo.toLowerCase()) &&
        (p.linkedTaskId?.toUpperCase() === normalizedId ||
          p.title.toUpperCase().includes(normalizedId) ||
          p.branch.toUpperCase().includes(normalizedId))
    ) ||
    prs.find(
      (p) =>
        p.linkedTaskId?.toUpperCase() === normalizedId ||
        p.title.toUpperCase().includes(normalizedId) ||
        p.branch.toUpperCase().includes(normalizedId)
    );

  const existing = matchTaskInStore(store.pullRequests);
  if (existing) {
    const live = await fetchLivePullRequest(existing.repo, existing.prNumber, devGh.token);
    return live || { pr: existing, files: [], liveFetched: false };
  }

  if (!devGh.token) return null;

  await syncRecentRepoPrs(parsed.repo, devGh.token);
  const afterSync = matchTaskInStore(store.pullRequests);
  if (afterSync) {
    return (await fetchLivePullRequest(afterSync.repo, afterSync.prNumber, devGh.token)) || {
      pr: afterSync,
      files: [],
      liveFetched: false,
    };
  }

  // Also match open/merged PRs in task.repo authored by the connected developer OAuth login
  if (devGh.githubLogin && task.repo) {
    const titleKeywords = task.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const authorRepoMatch = store.pullRequests.find(
      (p) =>
        p.repo.toLowerCase() === task.repo!.toLowerCase() &&
        p.authorLogin.toLowerCase() === devGh.githubLogin.toLowerCase() &&
        titleKeywords.some((kw) => `${p.title} ${p.branch}`.toLowerCase().includes(kw))
    );
    if (authorRepoMatch) {
      return (await fetchLivePullRequest(authorRepoMatch.repo, authorRepoMatch.prNumber, devGh.token)) || {
        pr: authorRepoMatch,
        files: [],
        liveFetched: false,
      };
    }
  }
  return null;
}

async function syncRecentRepoPrs(repo: string, token: string): Promise<void> {
  if (!token || !isValidGitHubRepoSlug(repo)) return;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/pulls?state=all&per_page=20`, {
      headers: ghHeaders(token),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return;
    const pulls = (await res.json()) as any[];
    for (const p of pulls) {
      const id = `${repo}#${p.number}`;
      const existing = store.pullRequests.find((item) => item.id === id);
      const match = `${p.head?.ref || ''} ${p.title || ''} ${p.body || ''}`.match(
        /\b(QST-(?:[A-Z]+-)?\d+)\b/i
      );
      const state: PullRequestRecord['state'] = p.merged_at
        ? 'merged'
        : p.state === 'closed'
        ? 'closed'
        : p.draft
        ? 'draft'
        : existing?.state || 'open';

      upsertStorePr({
        id,
        repo,
        prNumber: Number(p.number),
        title: String(p.title || ''),
        branch: String(p.head?.ref || ''),
        url: String(p.html_url || ''),
        authorLogin: String(p.user?.login || 'unknown'),
        linkedTaskId: existing?.linkedTaskId || (match ? match[1].toUpperCase() : undefined),
        state,
        additions: existing?.additions ?? 0,
        deletions: existing?.deletions ?? 0,
        changedFiles: existing?.changedFiles ?? 0,
        createdAt: String(p.created_at || new Date().toISOString()),
        firstReviewedAt: existing?.firstReviewedAt,
        approvedAt: existing?.approvedAt,
        mergedAt: p.merged_at ? String(p.merged_at) : undefined,
        closedAt: p.closed_at ? String(p.closed_at) : undefined,
        timeToFirstReviewHours: existing?.timeToFirstReviewHours,
        cycleTimeHours: hoursBetween(p.created_at, p.merged_at),
        reviewers: existing?.reviewers || [],
        checksConclusion: existing?.checksConclusion || 'pending',
      });
    }
  } catch {
    /* ignore network sync errors */
  }
}

function analyzeDiffQuality(
  files: GitHubPrFile[],
  pr: PullRequestRecord,
  contextText: string
): {
  testsIncluded: boolean;
  smallBatch: boolean;
  cleanDiff: boolean;
  codeQualityScore: number;
  findings: string[];
  criticalFail: boolean;
} {
  const findings: string[] = [];
  let qualityScore = 82;
  let criticalFail = false;

  const totalLoc = pr.additions + pr.deletions;
  const smallBatch = totalLoc > 0 && totalLoc <= 400;
  if (totalLoc === 0) {
    qualityScore -= 30;
    findings.push('PR has 0 changed lines — no code changes detected.');
  } else if (!smallBatch) {
    qualityScore -= 10;
    findings.push(`Large PR diff (+${pr.additions}/-${pr.deletions} lines across ${pr.changedFiles} files) — harder to review safely.`);
  }

  let testsIncluded = false;
  let cleanDiff = true;
  let debugLogs = 0;
  let todos = 0;
  let anyBypass = 0;
  let secretHit = false;

  if (files.length > 0) {
    testsIncluded = files.some((f) =>
      /(\.test\.|\.spec\.|__tests__|\/tests?\/|test_)/i.test(f.filename)
    );
    for (const file of files) {
      const patch = file.patch || '';
      const addedLines = patch
        .split('\n')
        .filter((l) => l.startsWith('+') && !l.startsWith('+++'));
      for (const line of addedLines) {
        if (/\bconsole\.(log|debug)\b|\bdebugger\b/.test(line)) debugLogs += 1;
        if (/\b(TODO|FIXME|HACK|XXX)\b/.test(line)) todos += 1;
        if (/:\s*any\b|@ts-ignore|@ts-nocheck|eslint-disable/.test(line)) anyBypass += 1;
        if (/(sk-live-|xoxb-|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z-_]{20,})/.test(line)) {
          secretHit = true;
        }
      }
    }

    if (secretHit) {
      cleanDiff = false;
      criticalFail = true;
      qualityScore -= 45;
      findings.push('Critical: potential hardcoded API key or token detected in PR diff.');
    }
    if (debugLogs > 0) {
      cleanDiff = false;
      qualityScore -= Math.min(15, debugLogs * 4);
      findings.push(`Found ${debugLogs} leftover debug log/debugger statement(s) in added lines.`);
    }
    if (todos > 0) {
      qualityScore -= Math.min(10, todos * 3);
      findings.push(`Found ${todos} unresolved TODO/FIXME marker(s) in diff.`);
    }
    if (anyBypass > 2) {
      cleanDiff = false;
      qualityScore -= 10;
      findings.push(`Type-safety/lint suppressions detected (${anyBypass} occurrences).`);
    }
    const requiresTests = /\b(test|spec|regression|coverage|unit|e2e)\b/i.test(contextText);
    if (!testsIncluded) {
      qualityScore -= requiresTests ? 22 : 8;
      findings.push(
        requiresTests
          ? 'Quest/standup asks for tests, but no test files were touched in this PR.'
          : 'No automated test files modified in this PR.'
      );
    } else {
      qualityScore += 8;
      findings.push('Automated test file changes included in PR.');
    }
  } else {
    testsIncluded = /\b(test|spec|coverage)\b/i.test(pr.title);
    findings.push('Diff patch unavailable (webhook-only metadata); verified PR size, checks, and review state.');
  }

  if (pr.checksConclusion === 'failure') {
    qualityScore -= 30;
    criticalFail = true;
    findings.push('CI checks failed on this PR.');
  } else if (pr.checksConclusion === 'success') {
    qualityScore += 8;
    findings.push('CI check suite passed.');
  } else {
    qualityScore -= 5;
    findings.push('CI check status is still pending or not reported.');
  }

  if (pr.state === 'changes_requested') {
    qualityScore -= 25;
    criticalFail = true;
    findings.push('Reviewer requested changes on this PR.');
  } else if (pr.approvedAt || pr.state === 'approved' || (pr.state === 'merged' && pr.reviewers.length > 0)) {
    qualityScore += 8;
    findings.push(`Peer reviewed by ${pr.reviewers.join(', ') || 'reviewer'}.`);
  } else {
    qualityScore -= 8;
    findings.push('No peer approval recorded yet.');
  }

  return {
    testsIncluded,
    smallBatch,
    cleanDiff,
    codeQualityScore: Math.max(0, Math.min(100, Math.round(qualityScore))),
    findings,
    criticalFail,
  };
}

async function runAiCodeReview(
  subjectTitle: string,
  subjectDetails: string,
  pr: PullRequestRecord,
  files: GitHubPrFile[]
): Promise<{
  summary: string;
  requirementMatchPct: number;
  codeQualityScore: number;
  findings: string[];
  provider: string;
} | null> {
  if (!AiService.getStatus().isLive) return null;

  const diffPreview = files
    .slice(0, 8)
    .map((f) => `File: ${f.filename} (+${f.additions}/-${f.deletions})\n${(f.patch || '').slice(0, 700)}`)
    .join('\n---\n')
    .slice(0, 4500);

  const prompt = [
    `Requirement / Claim:\nTitle: ${subjectTitle}\nDetails: ${subjectDetails || 'N/A'}`,
    `GitHub PR #${pr.prNumber} (${pr.repo}) — State: ${pr.state}, CI: ${pr.checksConclusion}, Reviewers: ${pr.reviewers.join(', ') || 'none'}`,
    `PR Title: ${pr.title} | Branch: ${pr.branch} | Diff size: +${pr.additions}/-${pr.deletions} across ${pr.changedFiles} files`,
    diffPreview ? `Changed Files & Diff Snippets:\n${diffPreview}` : 'No raw file patch available; evaluate scope/metadata carefully.',
  ].join('\n\n');

  const system = `You are QuestO's Principal Code Reviewer & Independent Work Verifier.
Evaluate whether the PR actually fulfills the claimed quest/standup work and assess code quality.
Return JSON:
{
  "summary": "1-2 sentence objective verdict",
  "requirementMatchPct": 0-100,
  "codeQualityScore": 0-100,
  "findings": ["concise bullet 1", "concise bullet 2"]
}`;

  const ai = await AiService.generateJson<{
    summary: string;
    requirementMatchPct: number;
    codeQualityScore: number;
    findings: string[];
  }>(prompt, system, (d) => typeof d?.summary === 'string' && typeof d?.codeQualityScore === 'number');

  if (!ai) return null;
  return {
    summary: ai.data.summary,
    requirementMatchPct: Math.max(0, Math.min(100, Math.round(ai.data.requirementMatchPct ?? 70))),
    codeQualityScore: Math.max(0, Math.min(100, Math.round(ai.data.codeQualityScore))),
    findings: Array.isArray(ai.data.findings) ? ai.data.findings.slice(0, 4).map(String) : [],
    provider: ai.provider,
  };
}

export const WorkVerificationService = {
  async verifyTask(
    task: TaskRecord,
    options?: { prUrl?: string; repo?: string }
  ): Promise<{ verification: WorkVerificationRecord; pullRequest: PullRequestRecord | null }> {
    const key = `task:${task.taskId.toUpperCase()}`;
    const inspection = await discoverPrForTask(task, options?.prUrl, options?.repo);
    const verifiedAt = new Date().toISOString();

    if (!inspection) {
      const isClaimedDone = task.status === 'Done' || task.status === 'In Review';
      const record: WorkVerificationRecord = {
        key,
        targetType: 'task',
        targetId: task.taskId,
        verdict: 'UNVERIFIED',
        score: isClaimedDone ? 15 : 0,
        codeQualityScore: 0,
        checks: {
          prLinked: false,
          prMerged: false,
          ciPassed: 'unknown',
          peerApproved: false,
          testsIncluded: false,
          smallBatch: false,
          cleanDiff: false,
        },
        findings: [
          isClaimedDone
            ? `Quest is marked "${task.status}", but no GitHub PR referencing ${task.taskId} was found.`
            : `No PR linked yet. Open a PR mentioning ${task.taskId} (or paste a PR link to verify).`,
        ],
        verifiedAt,
      };
      saveVerificationRecord(key, record);
      return { verification: record, pullRequest: null };
    }

    const { pr, files } = inspection;
    const diffAudit = analyzeDiffQuality(files, pr, `${task.title} ${task.description}`);
    const aiAudit = await runAiCodeReview(task.title, task.description, pr, files);

    const checks: WorkVerificationChecks = {
      prLinked: true,
      prMerged: pr.state === 'merged',
      ciPassed:
        pr.checksConclusion === 'success'
          ? 'pass'
          : pr.checksConclusion === 'failure'
          ? 'fail'
          : 'pending',
      peerApproved: Boolean(pr.approvedAt || pr.state === 'approved' || (pr.state === 'merged' && pr.reviewers.length > 0)),
      testsIncluded: diffAudit.testsIncluded,
      smallBatch: diffAudit.smallBatch,
      cleanDiff: diffAudit.cleanDiff,
    };

    const blendedQuality = aiAudit
      ? Math.round(diffAudit.codeQualityScore * 0.55 + aiAudit.codeQualityScore * 0.45)
      : diffAudit.codeQualityScore;

    const readinessScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          (checks.prLinked ? 20 : 0) +
            (checks.prMerged ? 30 : pr.state === 'approved' ? 20 : 10) +
            (checks.ciPassed === 'pass' ? 20 : checks.ciPassed === 'fail' ? 0 : 8) +
            (checks.peerApproved ? 15 : 0) +
            Math.round(blendedQuality * 0.15)
        )
      )
    );

    let verdict: VerificationVerdict = 'PARTIAL_NEEDS_REVIEW';
    if (diffAudit.criticalFail || blendedQuality < 45) {
      verdict = 'FAILED_QUALITY';
    } else if (
      checks.prMerged &&
      checks.ciPassed !== 'fail' &&
      blendedQuality >= 65 &&
      (checks.peerApproved || checks.ciPassed === 'pass')
    ) {
      verdict = 'VERIFIED_DONE';
    }

    const mergedFindings = Array.from(new Set([...diffAudit.findings, ...(aiAudit?.findings || [])])).slice(0, 6);

    const record: WorkVerificationRecord = {
      key,
      targetType: 'task',
      targetId: task.taskId,
      verdict,
      score: readinessScore,
      codeQualityScore: blendedQuality,
      requirementMatchPct: aiAudit?.requirementMatchPct,
      linkedPrId: pr.id,
      prUrl: pr.url,
      prState: pr.state,
      repo: pr.repo,
      checks,
      findings: mergedFindings,
      aiSummary: aiAudit?.summary,
      provider: aiAudit?.provider || 'deterministic',
      verifiedAt,
    };
    saveVerificationRecord(key, record);
    return { verification: record, pullRequest: pr };
  },

  async verifyStandup(standup: StandupRecord): Promise<WorkVerificationRecord> {
    const key = `standup:${standup.updateId}`;
    const verifiedAt = new Date().toISOString();
    const combinedText = `${standup.doneYesterday}\n${standup.plannedToday}`;

    const claimedTaskIds = Array.from(
      new Set(Array.from(combinedText.matchAll(TASK_ID_REGEX)).map((m) => m[1].toUpperCase()))
    );
    const claimedPrRefs = Array.from(combinedText.matchAll(PR_REF_REGEX)).map((m) =>
      m[1] && m[2] ? `${m[1]}#${m[2]}` : `#${m[3]}`
    );

    const allTasks = await DataService.getTasks(standup.orgId);
    const firstName = standup.internName.toLowerCase().split(/\s+/)[0] || '';
    const emailPrefix = standup.internEmail.toLowerCase().split('@')[0] || '';
    const devGh = resolveDeveloperGitHub(standup.internEmail, undefined, standup.orgId);

    const developerTasks = allTasks.filter(
      (t) =>
        (standup.internEmail && t.assigneeEmail.toLowerCase() === standup.internEmail.toLowerCase()) ||
        (standup.internName && t.assignee.toLowerCase() === standup.internName.toLowerCase()) ||
        claimedTaskIds.includes(t.taskId.toUpperCase())
    );
    const reposToCheck = Array.from(
      new Set([
        ...developerTasks.map((t) => (t.repo || '').trim()).filter(Boolean),
        ...(devGh.repo ? [devGh.repo] : []),
      ])
    );

    if (devGh.token) {
      const prFetches = claimedPrRefs
        .map((ref) => parsePrReference(ref, reposToCheck[0]))
        .filter(
          (parsed) =>
            parsed.prNumber &&
            !store.pullRequests.some((p) => p.prNumber === parsed.prNumber && p.repo === parsed.repo)
        )
        .map((parsed) => fetchLivePullRequest(parsed.repo, parsed.prNumber!, devGh.token));
      await Promise.all([
        ...prFetches,
        ...reposToCheck.map((repoName) => syncRecentRepoPrs(repoName, devGh.token!)),
      ]);
    }

    const matchesPrRef = (p: PullRequestRecord) =>
      claimedPrRefs.some((ref) => {
        if (ref.startsWith('#')) return ref === `#${p.prNumber}`;
        return ref.toLowerCase() === `${p.repo}#${p.prNumber}`.toLowerCase();
      });

    const matchingPrs = store.pullRequests
      .filter((p) => {
        const taskClaimMatch = Boolean(p.linkedTaskId && claimedTaskIds.includes(p.linkedTaskId.toUpperCase()));
        const prRefMatch = matchesPrRef(p);
        const repoScopeOk = reposToCheck.length === 0 || reposToCheck.some((r) => r.toLowerCase() === p.repo.toLowerCase());
        const oauthLoginMatch = Boolean(
          devGh.githubLogin && repoScopeOk && p.authorLogin.toLowerCase() === devGh.githubLogin.toLowerCase()
        );
        const authorMatch =
          oauthLoginMatch ||
          (firstName.length > 2 && p.authorLogin.toLowerCase().includes(firstName)) ||
          (emailPrefix.length > 2 && p.authorLogin.toLowerCase().includes(emailPrefix));
        return taskClaimMatch || prRefMatch || authorMatch;
      })
      .sort((a, b) => {
        const aDirect = (a.linkedTaskId && claimedTaskIds.includes(a.linkedTaskId.toUpperCase())) || matchesPrRef(a) ? 1 : 0;
        const bDirect = (b.linkedTaskId && claimedTaskIds.includes(b.linkedTaskId.toUpperCase())) || matchesPrRef(b) ? 1 : 0;
        if (aDirect !== bDirect) return bDirect - aDirect;
        return b.prNumber - a.prNumber;
      });

    const primaryPr =
      matchingPrs.find((p) => p.state === 'merged') || matchingPrs[0] || null;

    if (!primaryPr) {
      const doneClaimedTasks = claimedTaskIds.filter((id) =>
        allTasks.some((t) => t.taskId.toUpperCase() === id && t.status === 'Done')
      );
      const findings: string[] = [];
      if (!devGh.token) {
        findings.push(
          'Developer has not connected GitHub via OAuth yet — connect GitHub in Standups or Settings to independently inspect PRs.'
        );
      } else if (claimedTaskIds.length > 0) {
        findings.push(
          `Checked ${reposToCheck.join(', ') || 'configured repos'} via OAuth (${devGh.githubLogin || 'connected account'}): standup references ${claimedTaskIds.join(', ')} (${doneClaimedTasks.length} marked Done), but no matching PR was found.`
        );
      } else {
        findings.push(
          `Checked ${reposToCheck.join(', ') || 'configured repos'} via OAuth${devGh.githubLogin ? ` (@${devGh.githubLogin})` : ''}: no linked PRs (#123), quest IDs (QST-xxx), or author PRs matched.`
        );
      }

      const record: WorkVerificationRecord = {
        key,
        targetType: 'standup',
        targetId: standup.updateId,
        verdict: 'UNVERIFIED',
        score: doneClaimedTasks.length > 0 ? 30 : 10,
        codeQualityScore: 0,
        checks: {
          prLinked: false,
          prMerged: false,
          ciPassed: 'unknown',
          peerApproved: false,
          testsIncluded: false,
          smallBatch: false,
          cleanDiff: false,
        },
        findings,
        verifiedAt,
      };
      saveVerificationRecord(key, record);
      return record;
    }

    const live = await fetchLivePullRequest(primaryPr.repo, primaryPr.prNumber, devGh.token);
    const pr = live?.pr || primaryPr;
    const files = live?.files || [];
    const diffAudit = analyzeDiffQuality(files, pr, standup.doneYesterday);
    const aiAudit = await runAiCodeReview(
      `Daily Standup by ${standup.internName}`,
      standup.doneYesterday,
      pr,
      files
    );

    const mergedCount = matchingPrs.filter((p) => p.state === 'merged').length;
    const blendedQuality = aiAudit
      ? Math.round(diffAudit.codeQualityScore * 0.55 + aiAudit.codeQualityScore * 0.45)
      : diffAudit.codeQualityScore;

    const checks: WorkVerificationChecks = {
      prLinked: true,
      prMerged: mergedCount > 0,
      ciPassed:
        pr.checksConclusion === 'success'
          ? 'pass'
          : pr.checksConclusion === 'failure'
          ? 'fail'
          : 'pending',
      peerApproved: Boolean(pr.approvedAt || pr.state === 'approved' || (pr.state === 'merged' && pr.reviewers.length > 0)),
      testsIncluded: diffAudit.testsIncluded,
      smallBatch: diffAudit.smallBatch,
      cleanDiff: diffAudit.cleanDiff,
    };

    const score = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          25 +
            (checks.prMerged ? 30 : 10) +
            (checks.ciPassed === 'pass' ? 20 : checks.ciPassed === 'fail' ? 0 : 8) +
            (checks.peerApproved ? 10 : 0) +
            Math.round(blendedQuality * 0.15)
        )
      )
    );

    let verdict: VerificationVerdict = 'PARTIAL_NEEDS_REVIEW';
    if (diffAudit.criticalFail || blendedQuality < 45) verdict = 'FAILED_QUALITY';
    else if (checks.prMerged && checks.ciPassed !== 'fail' && blendedQuality >= 65) verdict = 'VERIFIED_DONE';

    const findings = Array.from(
      new Set([
        `Matched ${matchingPrs.length} GitHub PR(s) (${mergedCount} merged) — primary PR #${pr.prNumber} (${pr.state}).`,
        ...diffAudit.findings,
        ...(aiAudit?.findings || []),
      ])
    ).slice(0, 6);

    const record: WorkVerificationRecord = {
      key,
      targetType: 'standup',
      targetId: standup.updateId,
      verdict,
      score,
      codeQualityScore: blendedQuality,
      requirementMatchPct: aiAudit?.requirementMatchPct,
      linkedPrId: pr.id,
      prUrl: pr.url,
      prState: pr.state,
      repo: pr.repo,
      checks,
      findings,
      aiSummary: aiAudit?.summary,
      provider: aiAudit?.provider || 'deterministic',
      verifiedAt,
    };
    saveVerificationRecord(key, record);
    return record;
  },
};
