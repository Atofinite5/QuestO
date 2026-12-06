/**
 * Checks a drafted mail against the evidence it was allowed to use (the sender's own words + retrieved sources).
 *
 * Hard facts — numbers, dates, clock times, emails, links and workspace members' names — must each appear in the
 * evidence. A sentence with a hard fact found nowhere is unsupported: the caller repairs or removes it.
 * Soft flags — capitalised terms (project or product names) found nowhere — are shown to the sender for review.
 *
 * Citations: the model ends factual sentences with [S#]. A fact is checked against that sentence's cited sources
 * first, then all retrieved sources (and the citation is added), then the draft. Markers are stripped before sending.
 */

export interface EvidenceSource {
  ref: string;
  text: string;
}

export interface SentenceCheck {
  sentence: string;
  refs: string[];
  unsupported: string[];
  review: string[];
}

export interface GroundingReport {
  sentences: SentenceCheck[];
  unsupportedCount: number;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const monthIndex = (m: string) => MONTHS.findIndex((full) => full.startsWith(m.toLowerCase().slice(0, 3))) + 1;
const pad = (n: number) => String(n).padStart(2, '0');

const NUMBER_WORDS: Record<string, string> = {
  two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
  thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
  thirty: '30', forty: '40', fifty: '50', hundred: '100',
};

/** Words that may be capitalised mid-sentence without being a claim. */
const COMMON_CAPS = new Set(
  ('I Dear Hi Hello Team Kind Regards Best Thanks Thank Sincerely Please Monday Tuesday Wednesday Thursday Friday Saturday Sunday ' +
    'January February March April May June July August September October November December QuestO GitHub Slack Google Meet Zoom ' +
    'CEO CTO CMO CBO COO CFO HR PR PRs EOD ETA QA UI UX API APIs P0 P1 P2 P3 Backlog Ready Done Review Progress In Standup Standups ' +
    'Sprint Planning Blocker Triage Executive Mentorship UTC IST AM PM OK Mr Ms Mrs Dr').split(' ').map((w) => w.toLowerCase())
);

interface Facts {
  dates: string[];
  numbers: string[];
  times: string[];
  emails: string[];
  urls: string[];
}

/** Dates as MM-DD (and YYYY-MM-DD when a year is given), numbers as digits, from free text. */
export function extractFacts(text: string): Facts {
  let rest = text.replace(/\[S\d+\]/g, ' ');
  const dates: string[] = [];
  const take = (re: RegExp, fn: (m: RegExpExecArray) => string | null) => {
    rest = rest.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      const v = fn(m);
      if (v) dates.push(v);
      return ' ';
    });
  };
  take(/\b(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?\b/g, (m) => `${m[1]}-${m[2]}-${m[3]}`);
  take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\b\\.?(?:,?\\s+(\\d{4}))?`, 'gi'), (m) => {
    const mm = monthIndex(m[2]);
    return mm ? `${m[3] ? `${m[3]}-` : ''}${pad(mm)}-${pad(Number(m[1]))}` : null;
  });
  take(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'gi'), (m) => {
    const mm = monthIndex(m[1]);
    return mm ? `${m[3] ? `${m[3]}-` : ''}${pad(mm)}-${pad(Number(m[2]))}` : null;
  });
  const emails = (rest.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []).map((e) => e.toLowerCase());
  rest = rest.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ');
  const urls = (rest.match(/https?:\/\/[^\s)\]]+/g) || []).map((u) => u.replace(/[.,;]+$/, ''));
  rest = rest.replace(/https?:\/\/[^\s)\]]+/g, ' ');
  const times = (rest.match(/\b\d{1,2}:\d{2}\b/g) || []).map((t) => t.padStart(5, '0'));
  rest = rest.replace(/\b\d{1,2}:\d{2}\b/g, ' ').replace(/^\s*\d+[.)]\s+/gm, ' ');
  const numbers = (rest.match(/\b\d+(?:[.,]\d+)?\b/g) || []).map((n) => n.replace(/,/g, ''));
  for (const w of rest.toLowerCase().match(/\b[a-z]+\b/g) || []) if (NUMBER_WORDS[w]) numbers.push(NUMBER_WORDS[w]);
  return { dates, numbers, times, emails, urls };
}

interface EvidenceIndex {
  text: string;
  lower: string;
  /** Full dates plus their MM-DD form. */
  dates: Set<string>;
  /** MM-DD of dates written without a year ("4th December"). */
  yearless: Set<string>;
  numbers: Set<string>;
  times: Set<string>;
}

function indexEvidence(texts: string[]): EvidenceIndex {
  const text = texts.join('\n');
  const f = extractFacts(text);
  const dates = new Set<string>();
  const yearless = new Set<string>();
  for (const d of f.dates) {
    dates.add(d);
    if (d.length === 10) dates.add(d.slice(5));
    else yearless.add(d);
  }
  // Numbers inside dates are evidence too ("deadline 2026-12-04" supports "the 4th").
  const numbers = new Set(f.numbers);
  for (const d of dates) for (const part of d.split('-')) numbers.add(String(Number(part)));
  return { text, lower: text.toLowerCase(), dates, yearless, numbers, times: new Set(f.times) };
}

function missingFacts(sentence: string, ev: EvidenceIndex, people: string[]): { hard: string[]; soft: string[] } {
  const f = extractFacts(sentence);
  const hard: string[] = [];
  for (const d of f.dates) if (!ev.dates.has(d) && !(d.length === 10 && ev.yearless.has(d.slice(5)))) hard.push(d);
  for (const n of f.numbers) if (!ev.numbers.has(n) && !ev.numbers.has(String(Number(n)))) hard.push(n);
  for (const t of f.times) if (!ev.times.has(t)) hard.push(t);
  for (const e of f.emails) if (!ev.lower.includes(e)) hard.push(e);
  for (const u of f.urls) if (!ev.text.includes(u)) hard.push(u);
  for (const p of people) {
    const re = new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    if (re.test(sentence) && !re.test(ev.text)) hard.push(p);
  }
  const soft: string[] = [];
  const caps = sentence.replace(/\[S\d+\]/g, '').match(/(?<=[a-z,;:]\s+|["'(]\s*)[A-Z][\w-]*(?:\s+[A-Z][\w-]*)*/g) || [];
  for (const term of caps) {
    const words = term.split(/\s+/).filter((w) => !COMMON_CAPS.has(w.toLowerCase()));
    if (words.length && !ev.lower.includes(words.join(' ').toLowerCase()) && !words.every((w) => ev.lower.includes(w.toLowerCase()))) soft.push(words.join(' '));
  }
  return { hard: Array.from(new Set(hard)), soft: Array.from(new Set(soft)) };
}

/** Sentences (and list items) of a mail body, with the paragraph each came from. */
export function splitSentences(body: string): Array<{ para: number; line: number; text: string }> {
  const out: Array<{ para: number; line: number; text: string }> = [];
  body.split(/\n{2,}/).forEach((para, i) => {
    para.split('\n').forEach((line, j) => {
      const parts = /^\s*([-*•]|\d+[.)])\s+/.test(line) ? [line] : line.split(/(?<=[.!?](?:\s*\[S\d+\])*)\s+(?=[A-Z"'(])/);
      for (const p of parts) if (p.trim()) out.push({ para: i, line: j, text: p.trim() });
    });
  });
  return out;
}

export function checkGrounding(params: {
  body: string;
  draft: string;
  sources: EvidenceSource[];
  /** Text the mail may always use: greeting/sign-off names, titles, workspace name, today's date. */
  allowed: string[];
  /** Workspace members' names (full and first): naming one who is in no evidence is a hard error. */
  people: string[];
}): GroundingReport {
  const byRef = new Map(params.sources.map((s) => [s.ref, s.text]));
  const base = [params.draft, ...params.allowed];
  const all = indexEvidence([...base, ...params.sources.map((s) => s.text)]);
  const sentences: SentenceCheck[] = [];
  let unsupportedCount = 0;
  for (const { text } of splitSentences(params.body)) {
    const refs = Array.from(new Set((text.match(/\[S\d+\]/g) || []).map((r) => r.slice(1, -1)))).filter((r) => byRef.has(r));
    const cited = indexEvidence([...base, ...refs.map((r) => byRef.get(r)!)]);
    const first = missingFacts(text, cited, params.people);
    let unsupported = first.hard;
    if (unsupported.length) {
      // Not in what it cited: accept it from any retrieved source and cite that source.
      unsupported = missingFacts(text, all, params.people).hard;
      if (unsupported.length < first.hard.length) {
        for (const s of params.sources) {
          if (refs.includes(s.ref)) continue;
          const own = indexEvidence([...base, s.text]);
          if (missingFacts(text, own, params.people).hard.length < first.hard.length) refs.push(s.ref);
        }
      }
    }
    const review = missingFacts(text, all, []).soft;
    unsupportedCount += unsupported.length;
    sentences.push({ sentence: text, refs, unsupported, review });
  }
  return { sentences, unsupportedCount };
}

/** Drops sentences that still carry unsupported facts, keeps paragraphs and list layout, strips [S#] markers. */
export function removeUnsupported(body: string, report: GroundingReport): { body: string; removed: Array<{ sentence: string; claims: string[] }> } {
  const bad = new Map(report.sentences.filter((s) => s.unsupported.length).map((s) => [s.sentence, s.unsupported]));
  const removed: Array<{ sentence: string; claims: string[] }> = [];
  const paras: string[][][] = [];
  for (const { para, line, text } of splitSentences(body)) {
    const claims = bad.get(text);
    if (claims) { removed.push({ sentence: stripCitations(text), claims }); continue; }
    ((paras[para] ||= [])[line] ||= []).push(text);
  }
  const out = paras
    .filter(Boolean)
    .map((lines) => lines.filter((l) => l && l.length).map((l) => l.join(' ')).join('\n'))
    .filter(Boolean)
    .join('\n\n');
  return { body: stripCitations(out), removed };
}

export function stripCitations(text: string): string {
  return text.replace(/\s*\[S\d+\]/g, '').replace(/[ \t]+([,.!?;:])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}
