import { ActivityLedger } from './activityLedger.js';
import { DataService } from './dataService.js';
import { store } from '../store/memoryStore.js';
import { StandupDraft, StandupRun } from './standupAgentStore.js';
import { parseStoredTimestamp, slackEscape } from './standupAgentUtils.js';

/**
 * Builds a standup draft only from recorded activity (GitHub commits/PRs/reviews in the ActivityLedger,
 * webhook PRs, and the member's own quests). Nothing is generated, so the draft cannot invent work.
 */
export async function collectStandupDraft(orgId: string, email: string, sinceMs: number): Promise<StandupDraft> {
  const lowEmail = email.toLowerCase();
  const lowOrg = orgId.toLowerCase();
  const login = Object.values(store.developerGithubAuth)
    .find((a) => a.email?.toLowerCase() === lowEmail && (!a.orgId || a.orgId.toLowerCase() === lowOrg))
    ?.githubLogin?.toLowerCase();

  const mine = (e: { actorEmail?: string; actorLogin?: string }) =>
    e.actorEmail?.toLowerCase() === lowEmail || Boolean(login && e.actorLogin?.toLowerCase() === login);

  const ledger = ActivityLedger.list(orgId, sinceMs).filter(mine);
  const seen = new Set<string>();
  const once = (key: string) => {
    const k = key.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  };

  const done: string[] = [];
  const sources = new Set<string>();

  const prs = login
    ? store.pullRequests.filter(
        (p) =>
          String(p.orgId || '').toLowerCase() === lowOrg &&
          p.authorLogin.toLowerCase() === login &&
          parseStoredTimestamp(p.mergedAt || p.createdAt) >= sinceMs
      )
    : [];
  for (const p of prs.filter((p) => p.state === 'merged')) {
    if (once(p.url || p.title)) done.push(`Merged PR #${p.prNumber}: ${p.title}${p.linkedTaskId ? ` (${p.linkedTaskId})` : ''}`);
    sources.add('Pull requests');
  }
  for (const e of ledger.filter((e) => e.kind === 'pr_merged')) {
    if (once(e.url || e.title)) done.push(`Merged PR: ${e.title}`);
    sources.add('Pull requests');
  }
  for (const p of prs.filter((p) => p.state !== 'merged' && p.state !== 'closed')) {
    if (once(p.url || p.title)) done.push(`Opened PR #${p.prNumber} (${p.state.replace('_', ' ')}): ${p.title}`);
    sources.add('Pull requests');
  }
  for (const e of ledger.filter((e) => e.kind === 'pr_opened')) {
    if (once(e.url || e.title)) done.push(`Opened PR: ${e.title}`);
    sources.add('Pull requests');
  }
  const pushes = ledger.filter((e) => e.kind === 'push');
  for (const e of pushes.slice(0, 6)) {
    if (once(e.url || e.title)) done.push(/^\d+ commits? to /.test(e.title) ? e.title : `Commit: ${e.title}`);
  }
  if (pushes.length) sources.add('GitHub commits');
  for (const e of ledger.filter((e) => e.kind === 'pr_review').slice(0, 4)) {
    if (once(e.url ? `${e.url}#review` : e.title)) done.push(e.title);
    sources.add('Code reviews');
  }
  for (const e of ledger.filter((e) => e.kind === 'issue_closed').slice(0, 4)) {
    if (once(e.url || e.title)) done.push(`Closed issue: ${e.title}`);
  }

  const tasks = (await DataService.getTasks(orgId)).filter((t) => (t.assigneeEmail || '').toLowerCase() === lowEmail);
  for (const t of tasks) {
    if (t.status === 'Done' && t.completedAt && parseStoredTimestamp(t.completedAt) >= sinceMs && once(t.taskId)) {
      done.push(`Completed ${t.taskId}: ${t.title}`);
      sources.add('Quest board');
    }
  }
  const plan = tasks
    .filter((t) => t.status === 'In Progress' || t.status === 'In Review' || t.status === 'Ready')
    .slice(0, 5)
    .map((t) => `${t.taskId} [${t.status}]: ${t.title}`);
  if (plan.length) sources.add('Quest board');
  const openBlockers = tasks
    .filter((t) => t.status !== 'Done' && (t.priority === 'P0 - Blocker' || Boolean(t.blockerDetails)))
    .slice(0, 3)
    .map((t) => `${t.taskId}: ${t.blockerDetails || t.title}`);

  return {
    done: done.slice(0, 10),
    plan,
    openBlockers,
    sources: Array.from(sources),
    sinceIso: new Date(sinceMs).toISOString(),
  };
}

const lines = (items: string[]) => items.map((l) => `• ${slackEscape(l)}`).join('\n');

export function promptBlocks(run: StandupRun, firstName: string): { text: string; blocks: unknown[] } {
  const draft = run.draft;
  const hasDraft = Boolean(draft && draft.done.length);
  const text = `Good morning ${firstName}, time for your daily standup.`;
  const blocks: unknown[] = [
    { type: 'section', text: { type: 'mrkdwn', text: `:wave: *Good morning ${slackEscape(firstName)}, time for your daily standup.*` } },
  ];
  if (hasDraft && draft) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Done (from ${slackEscape(draft.sources.join(', ') || 'your activity')}):*\n${lines(draft.done)}`,
      },
    });
  } else {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '_I found no GitHub or quest activity since your last standup._' } });
  }
  if (draft?.plan.length) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Planned today (open quests):*\n${lines(draft.plan)}` } });
  }
  if (draft?.openBlockers.length) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*Still blocked?*\n${lines(draft.openBlockers)}` } });
  }
  blocks.push({
    type: 'context',
    elements: [
      {
        type: 'mrkdwn',
        text: 'Reply here with your update, for example:\n`done: …` `today: …` `blockers: …`\nor plain sentences. Reply `ok` to submit the draft as is, or `skip` if you are off today.',
      },
    ],
  });
  const buttons: unknown[] = [];
  if (hasDraft) {
    buttons.push({
      type: 'button',
      style: 'primary',
      action_id: 'standup_submit_draft',
      text: { type: 'plain_text', text: 'Submit draft' },
      value: run.key,
    });
  }
  buttons.push({ type: 'button', action_id: 'standup_skip', text: { type: 'plain_text', text: 'Not working today' }, value: run.key });
  blocks.push({ type: 'actions', block_id: 'questo_standup', elements: buttons });
  return { text, blocks };
}

export function closedPromptBlocks(headline: string): { text: string; blocks: unknown[] } {
  return { text: headline, blocks: [{ type: 'section', text: { type: 'mrkdwn', text: headline } }] };
}
