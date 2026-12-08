import { StandupRecord, WorkVerificationRecord } from '../store/memoryStore.js';
import { randomIdSuffix } from '../utils/security.js';
import { DataService } from './dataService.js';
import { OutboxService } from './outboxService.js';
import { SlackService } from './slackService.js';
import { onStandupSubmitted } from './streakService.js';
import { WorkVerificationService } from './workVerificationService.js';

export interface StandupSubmissionInput {
  orgId?: string;
  internName?: string;
  internEmail: string;
  tasksCompleted: string;
  challengesOvercome?: string;
  blockers?: string;
  tomorrowPlan?: string;
  replaceExisting?: boolean;
  sentiment?: string;
  isHardBlocker?: boolean;
  /** When the standup happened; defaults to now. The Slack agent passes its own clock. */
  at?: Date;
}

export interface StandupSubmissionResult {
  item: StandupRecord;
  hasBlocker: boolean;
  verification: WorkVerificationRecord;
}

const NO_BLOCKER = new Set(['none', 'no', 'nil']);

const SENTIMENT_MAP: Record<string, string> = {
  'High Velocity': '9/10 - High velocity momentum and strong sprint delivery',
  'On Track': '8/10 - Solid sprint progress on active deliverables',
  'Steady Pace': '7/10 - Steady sprint progress on active deliverables',
  Overloaded: '5/10 - High friction / overloaded, needs async technical guidance',
  Struggling: '5/10 - Experiencing friction, needs async technical guidance',
  Blocked: '4/10 - Blocked on external dependency, requires CTO triage',
};

/** Blank, "none", "no" and "nil" mean no blocker. */
export function blockerTextIndicatesBlocker(text: string): boolean {
  const clean = String(text || '').trim();
  return clean.length > 0 && !NO_BLOCKER.has(clean.toLowerCase());
}

/**
 * The one path that records a daily standup: web form (POST /api/eods) and the Slack standup agent both use it.
 * Stores the EOD, runs work verification through the outbox, and escalates blockers to Slack/n8n.
 */
export async function submitStandup(input: StandupSubmissionInput): Promise<StandupSubmissionResult> {
  const blockerText = String(input.blockers || '').trim();
  const hasBlocker = Boolean(input.isHardBlocker) || blockerTextIndicatesBlocker(blockerText);
  const resolvedBlockers = blockerText || (hasBlocker ? 'P0 Blocker flagged via check-in' : 'None');

  const resolvedSentiment =
    (input.sentiment && SENTIMENT_MAP[String(input.sentiment)]) ||
    (hasBlocker
      ? '6/10 - High effort, blocker requires leadership attention'
      : '9/10 - Exceptional momentum and strong sprint delivery');

  const challenges = String(input.challengesOvercome || '').trim();
  const formattedDone = `📋 TASKS COMPLETED:\n${input.tasksCompleted}${
    challenges && challenges.toLowerCase() !== 'none' ? `\n\n⚡ CHALLENGES OVERCOME:\n${challenges}` : ''
  }`;

  const cleanEmail = input.internEmail.trim();
  const item: StandupRecord = {
    updateId: `EOD-${randomIdSuffix(3)}`,
    orgId: input.orgId || '',
    timestamp: (input.at || new Date()).toISOString().replace('T', ' ').substring(0, 19),
    internEmail: cleanEmail,
    internName: String(input.internName || cleanEmail.split('@')[0]).trim(),
    doneYesterday: formattedDone,
    plannedToday: String(input.tomorrowPlan || ''),
    blockers: resolvedBlockers,
    hasBlocker,
    sentimentHealth: resolvedSentiment,
    extractedRisks: hasBlocker ? `Blocker Detected: ${resolvedBlockers}` : 'None',
    xpAwarded: 20,
    reviewStatus: hasBlocker ? '🚨 Blocker Escalated' : input.replaceExisting ? '✅ Checked In Today' : 'Pending CTO Review',
    ctoFeedback: '',
  };

  await DataService.createEod(item, Boolean(input.replaceExisting));
  await onStandupSubmitted(item); // counts toward the streak; leave days are skipped, never fatal
  const { value } = await OutboxService.executeAndTrack(
    {
      orgId: item.orgId || '',
      jobType: 'verify_standup',
      routingKey: 'verify.standup',
      payload: { updateId: item.updateId, orgId: item.orgId, source: 'eod-create' },
    },
    () => WorkVerificationService.verifyStandup(item)
  );

  if (hasBlocker) {
    SlackService.enqueueOperationalEvent({
      type: 'BLOCKER_ESCALATED',
      internName: item.internName,
      internEmail: item.internEmail,
      blockers: resolvedBlockers,
      updateId: item.updateId,
    });
  }

  return { item, hasBlocker, verification: value as unknown as WorkVerificationRecord };
}
