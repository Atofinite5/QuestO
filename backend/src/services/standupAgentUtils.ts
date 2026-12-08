/** Pure helpers for the Slack standup agent: time zones, reply parsing and Slack text escaping. */

export interface LocalParts {
  date: string; // YYYY-MM-DD in the zone
  minutes: number; // minutes since local midnight
  weekday: number; // 0 = Sunday … 6 = Saturday
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function localParts(at: Date, tz: string): LocalParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const hour = Number(get('hour')) % 24;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: hour * 60 + Number(get('minute')),
    weekday: WEEKDAYS[get('weekday')] ?? 0,
  };
}

/** Offset of `tz` from UTC at instant `at`, in ms (e.g. +05:30 → 19 800 000). */
function zoneOffsetMs(at: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at));
  const n = (t: string) => Number(p.find((x) => x.type === t)?.value || 0);
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour') % 24, n('minute'), n('second'));
  return asUtc - Math.floor(at / 1000) * 1000;
}

/**
 * The instant when the wall clock in `tz` shows `hhmm` on `localDate` (YYYY-MM-DD). Daylight-saving aware.
 * A time skipped by a spring-forward gap resolves to the first valid minute after it.
 */
export function zonedTimeToUtc(localDate: string, hhmm: string, tz: string): Date {
  const [y, mo, d] = localDate.split('-').map(Number);
  const mins = parseHm(hhmm) ?? 0;
  const guess = Date.UTC(y, mo - 1, d, Math.floor(mins / 60), mins % 60);
  // The zone's offsets either side of this date cover any daylight-saving change that day.
  const candidates = Array.from(
    new Set([guess - 86_400_000, guess, guess + 86_400_000].map((t) => guess - zoneOffsetMs(t, tz)))
  ).sort((a, b) => a - b);
  const exact = candidates.filter((t) => {
    const lp = localParts(new Date(t), tz);
    return lp.date === localDate && lp.minutes === mins;
  });
  if (exact.length) return new Date(exact[0]); // clocks going back: the first of the two occurrences
  return new Date(candidates[candidates.length - 1]); // clocks going forward: the first real time after the gap
}

/** "20:00" style wall-clock time of an instant in a zone. */
export function formatHmInZone(at: Date, tz: string): string {
  const lp = localParts(at, tz);
  return `${String(Math.floor(lp.minutes / 60)).padStart(2, '0')}:${String(lp.minutes % 60).padStart(2, '0')}`;
}

/** "09:30" → 570, or null when malformed. */
export function parseHm(value: unknown): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Standup timestamps are stored as UTC "YYYY-MM-DD HH:MM:SS" (or ISO from Postgres). */
export function parseStoredTimestamp(value?: string): number {
  const raw = String(value || '').trim();
  if (!raw) return NaN;
  const iso = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
  const t = Date.parse(withZone);
  return Number.isFinite(t) ? t : Date.parse(raw);
}

/** Escapes text for Slack mrkdwn so user input cannot inject mentions such as <!channel> or links. */
export function slackEscape(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export type ParsedReply =
  | { kind: 'accept' }
  | { kind: 'skip' }
  | { kind: 'structured'; done: string; plan: string; blockers: string }
  | { kind: 'freeform'; text: string };

const ACCEPT_RE = /^(ok|okay|yes|yep|y|submit|send|send it|looks good|lgtm|correct|confirm|👍|:\+1:|:thumbsup:|✅|:white_check_mark:)[.!\s]*$/i;
const SKIP_RE = /^(skip|skip today|off|off today|pto|on leave|leave|day off|not working( today)?|ooo|out of office)[.!\s]*$/i;
const LABEL_RE =
  /^\s*(?:[*_•\-]+\s*)?(done|yesterday|completed|did|finished|today|plan|planned|next|tomorrow|blockers?|blocked|blocking)\s*[*_]*\s*[:\-–]\s*(.*)$/i;

function sectionFor(label: string): 'done' | 'plan' | 'blockers' {
  const l = label.toLowerCase();
  if (['done', 'yesterday', 'completed', 'did', 'finished'].includes(l)) return 'done';
  if (['today', 'plan', 'planned', 'next', 'tomorrow'].includes(l)) return 'plan';
  return 'blockers';
}

/** Turns a Slack DM reply into an intent: accept the draft, skip today, labelled sections, or free text. */
export function parseStandupReply(raw: string): ParsedReply {
  const text = String(raw || '')
    .replace(/<@[A-Z0-9]+>/g, '')
    .trim();
  if (!text) return { kind: 'freeform', text: '' };
  if (ACCEPT_RE.test(text)) return { kind: 'accept' };
  if (SKIP_RE.test(text)) return { kind: 'skip' };

  const out = { done: [] as string[], plan: [] as string[], blockers: [] as string[] };
  let current: 'done' | 'plan' | 'blockers' | null = null;
  let labelled = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = LABEL_RE.exec(line);
    if (m) {
      current = sectionFor(m[1]);
      labelled += 1;
      if (m[2].trim()) out[current].push(m[2].trim());
    } else if (current && line.trim()) {
      out[current].push(line.trim());
    }
  }
  if (labelled > 0 && (out.done.length || out.plan.length)) {
    return {
      kind: 'structured',
      done: out.done.join('\n'),
      plan: out.plan.join('\n'),
      blockers: out.blockers.join('\n'),
    };
  }
  return { kind: 'freeform', text };
}

const NEGATED_BLOCKER_RE = /\b(not|no longer|never)\s+(blocked|stuck)\b|\bunblocked\b|\bno blockers?\b/i;
const BLOCKER_WORDS_RE = /\b(blocked|blocker|stuck|waiting (on|for)|can'?t proceed|cannot proceed)\b/i;

/** Sentences in free text that describe a blocker; empty when there are none. */
export function extractBlockerSentences(text: string): string {
  return String(text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => BLOCKER_WORDS_RE.test(s) && !NEGATED_BLOCKER_RE.test(s))
    .join(' ');
}

export function bulletize(text: string): string {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/^[•\-*]\s/.test(l) ? `• ${l.replace(/^[•\-*]\s+/, '')}` : `• ${l}`))
    .join('\n');
}
