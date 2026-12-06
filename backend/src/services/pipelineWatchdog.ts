import { store } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { ActivityLedger } from './activityLedger.js';
import { forwardToN8n, n8nOrgContext, SlackService } from './slackService.js';
import { findWorkspaceIdLoose, findWorkspaceIdsForMember, getWorkspaceName, listWorkspaceIds } from './workspaceService.js';
import { syncIssueToBacklog } from '../routes/github.js';

/**
 * Keeps tracking autonomous:
 *  - every 15 min pulls GitHub issues and commits for members who linked GitHub (catches anything a webhook missed);
 *  - every 15 min checks each workspace for stale P0 blockers and overdue quests and alerts once per item per day
 *    (the workspace's own Slack if connected, otherwise the configured Slack channel, and always n8n with orgId).
 */

const POLL_MS = 15 * 60_000;
const DAY = 86_400_000;
const alerted = new Map<string, number>();
const lastPoll = new Map<string, string>();
let running = false;

function stamp(value?: string): number {
  const raw = String(value || '').trim();
  if (!raw) return NaN;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isFinite(t) ? t : Date.parse(raw);
}

function shouldAlert(key: string): boolean {
  const last = alerted.get(key) || 0;
  if (Date.now() - last < DAY) return false;
  alerted.set(key, Date.now());
  return true;
}

async function postOrgAlert(orgId: string, headline: string, detail: string): Promise<void> {
  const own = store.workspaceSlackAuth[orgId.toLowerCase()];
  forwardToN8n('questo-watchdog-alert', { orgId, headline, detail });
  if (own?.accessToken && own.defaultChannelId) {
    await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { Authorization: `Bearer ${own.accessToken}`, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ channel: own.defaultChannelId, text: `${headline}\n${detail}` }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
    return;
  }
  await SlackService.notifySection(headline, detail).catch(() => undefined);
}

async function checkWorkspace(orgId: string): Promise<number> {
  const tasks = await DataService.getTasks(orgId);
  const now = Date.now();
  let sent = 0;
  const staleBlockers = tasks.filter(
    (t) => t.status !== 'Done' && t.priority === 'P0 - Blocker' && now - stamp(t.createdAt) > DAY
  );
  for (const t of staleBlockers.slice(0, 5)) {
    if (!shouldAlert(`blocker:${orgId}:${t.taskId}`)) continue;
    const days = Math.floor((now - stamp(t.createdAt)) / DAY);
    await postOrgAlert(
      orgId,
      `🚨 *P0 blocker open ${days} day${days === 1 ? '' : 's'}* in ${getWorkspaceName(orgId)}: \`${t.taskId}\``,
      `${t.title}\nOwner: ${t.assignee || 'Unassigned'} • Status: ${t.status}`
    );
    sent += 1;
  }
  const overdue = tasks.filter((t) => {
    const due = stamp(t.deadline && t.deadline.length <= 10 ? `${t.deadline} 23:59:59` : t.deadline);
    return t.status !== 'Done' && Number.isFinite(due) && due < now;
  });
  if (overdue.length > 0 && shouldAlert(`overdue:${orgId}`)) {
    const list = overdue
      .slice(0, 6)
      .map((t) => `• \`${t.taskId}\` ${t.title.slice(0, 80)} (${t.assignee || 'Unassigned'})`)
      .join('\n');
    await postOrgAlert(orgId, `⏰ *${overdue.length} quest${overdue.length === 1 ? '' : 's'} past deadline* in ${getWorkspaceName(orgId)}`, list);
    sent += 1;
  }
  return sent;
}

async function ghJson(url: string, token: string): Promise<any> {
  const r = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'questo-tracker' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  return r.json();
}

async function pollGithub(): Promise<{ issues: number; commits: number }> {
  let issues = 0;
  let commits = 0;
  for (const auth of Object.values(store.developerGithubAuth)) {
    const orgId = (auth.orgId ? findWorkspaceIdLoose(auth.orgId) || auth.orgId : undefined) || findWorkspaceIdsForMember(auth.email)[0];
    if (!orgId || !auth.accessToken) continue;
    for (const repo of (auth.repos || []).slice(0, 10)) {
      const key = `${auth.email}:${repo}`;
      const since = lastPoll.get(key) || new Date(Date.now() - 3 * DAY).toISOString();
      const startedAt = new Date().toISOString();
      try {
        const list = await ghJson(`https://api.github.com/repos/${repo}/issues?state=all&since=${encodeURIComponent(since)}&per_page=50`, auth.accessToken);
        for (const issue of Array.isArray(list) ? list : []) {
          if (issue.pull_request) continue;
          const task = await n8nOrgContext.run({ orgId }, () => syncIssueToBacklog(orgId, repo, issue, issue.state === 'closed' ? 'closed' : 'opened'));
          if (task) issues += 1;
        }
        const recent = await ghJson(
          `https://api.github.com/repos/${repo}/commits?author=${encodeURIComponent(auth.githubLogin)}&since=${encodeURIComponent(since)}&per_page=50`,
          auth.accessToken
        );
        for (const c of Array.isArray(recent) ? recent : []) {
          const row = ActivityLedger.record({
            id: `gh-commit-${c.sha}`,
            orgId,
            source: 'github',
            kind: 'push',
            actorEmail: auth.email,
            actorLogin: auth.githubLogin,
            title: String(c.commit?.message || '').split('\n')[0].slice(0, 140),
            url: String(c.html_url || ''),
            count: 1,
            at: String(c.commit?.author?.date || startedAt),
          });
          if (row) commits += 1;
        }
        lastPoll.set(key, startedAt);
      } catch {
        /* token revoked, repo gone or rate-limited: try again next cycle */
      }
    }
  }
  return { issues, commits };
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const gh = await pollGithub();
    let alerts = 0;
    for (const orgId of listWorkspaceIds()) alerts += await checkWorkspace(orgId).catch(() => 0);
    if (gh.issues || gh.commits || alerts) {
      console.log(`[watchdog] GitHub sync: ${gh.issues} issues, ${gh.commits} commits • ${alerts} alerts sent`);
    }
  } finally {
    running = false;
  }
}

export function startPipelineWatchdog(): void {
  if (process.env.QUESTO_WATCHDOG === 'off') return;
  setTimeout(() => void tick(), 20_000).unref();
  setInterval(() => void tick(), POLL_MS).unref();
}
