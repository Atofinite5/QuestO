import { AiService } from './aiService.js';

export interface StandupTriageInput {
  internName?: string;
  blockers?: string;
  doneYesterday?: string;
  plannedToday?: string;
}

export interface StandupTriageResult {
  provider: string;
  draftedDirective: string;
  severity: 'P0' | 'P1' | 'Low';
  suggestedAction: string;
}

/**
 * Drafts a suggested unblocking step for a lead. The fallback only suggests next steps; it never claims that
 * something was already provisioned or fixed.
 */
export async function triageStandup(input: StandupTriageInput): Promise<StandupTriageResult> {
  const name = String(input.internName || 'Engineer').trim();
  const blockerText = String(input.blockers || '').trim();
  const hasBlocker = blockerText.length > 0 && !['none', 'no', 'nil'].includes(blockerText.toLowerCase());

  const live = await AiService.generateJson<{
    draftedDirective: string;
    severity: 'P0' | 'P1' | 'Low';
    suggestedAction: string;
  }>(
    `Engineer: ${name}\nDone: ${input.doneYesterday || ''}\nPlanned: ${input.plannedToday || ''}\nBlockers: ${blockerText}`,
    'You are an engineering lead assistant. Suggest how a lead could unblock this engineer. Do not claim any action has already been taken. Return JSON with keys: draftedDirective (a concrete suggested next step in 1-2 sentences), severity ("P0" | "P1" | "Low"), suggestedAction (short label).',
    (d) => Boolean(d?.draftedDirective)
  );
  if (live) {
    const severity = ['P0', 'P1', 'Low'].includes(live.data.severity) ? live.data.severity : hasBlocker ? 'P1' : 'Low';
    return { provider: live.provider, ...live.data, severity };
  }

  const lower = blockerText.toLowerCase();
  let draftedDirective = `No blocker reported by ${name}. No intervention needed.`;
  if (hasBlocker) {
    if (/\b(quota|api key|key|rate limit)\b/.test(lower)) {
      draftedDirective = `Check who owns the API quota or key ${name} needs and get it granted or raised today.`;
    } else if (/\b(ssl|cors|auth|token|permission|access|401|403)\b/.test(lower)) {
      draftedDirective = `Confirm which credential or access ${name} is missing and assign someone with admin rights to grant it.`;
    } else if (/\b(review|approval|waiting)\b/.test(lower)) {
      draftedDirective = `Find a reviewer or approver for ${name}'s pending item and set a time for it today.`;
    } else {
      draftedDirective = `Talk to ${name} about "${blockerText.slice(0, 160)}" and assign an owner for the dependency.`;
    }
  }
  return {
    provider: 'local-fallback',
    draftedDirective,
    severity: hasBlocker ? 'P0' : 'Low',
    suggestedAction: hasBlocker ? 'Assign an owner and follow up with the engineer' : 'No intervention needed',
  };
}
