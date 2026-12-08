/** Transcript handling: reading caption files, splitting long text for the model, and checking quotes against it. */

export const MAX_TRANSCRIPT_CHARS = 400_000;

const SPEAKER_LINE = /^\s*([\p{L}][\p{L}\p{M}.'’ -]{0,40}):\s+\S/u;

export function cleanText(raw: string): string {
  return String(raw ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((l) => l.trimEnd()) // not a regex: a long run of spaces would make `[ \t]+\n` quadratic
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Words for matching: lower case letters and digits only, apostrophes dropped ("I'll" and "Ill" match). */
export function tokens(s: string): string[] {
  return (s.normalize('NFC').toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) || []) as string[];
}

export const normalizeText = (s: string) => tokens(s).join(' ');

export function hasSpeakerLabels(text: string): boolean {
  let n = 0;
  for (const line of text.split('\n')) if (SPEAKER_LINE.test(line) && ++n >= 3) return true;
  return false;
}

const TIMING = /^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}.*$/;

/**
 * Reads .txt, .vtt (Zoom, Teams, Meet) and .srt exports. Timestamps, cue numbers and markup are removed and
 * consecutive cues from the same speaker are joined, so the model sees "Ann: ..." lines.
 */
export function parseTranscriptFile(raw: string, filename = ''): { text: string; hasSpeakers: boolean; format: 'vtt' | 'srt' | 'text' } {
  const text = cleanText(raw);
  // One line that looks like a timestamp in ordinary text does not make it a caption file.
  const looksCaption = /^WEBVTT/i.test(text) || text.split('\n').filter((l) => TIMING.test(l)).length >= 2;
  if (!looksCaption && !/\.(vtt|srt)$/i.test(filename)) return { text, hasSpeakers: hasSpeakerLabels(text), format: 'text' };

  const lines = text.split('\n');
  const cues: Array<{ speaker: string; text: string }> = [];
  let i = 0;
  while (i < lines.length) {
    if (!TIMING.test(lines[i])) {
      i += 1;
      continue;
    }
    i += 1;
    const body: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !TIMING.test(lines[i])) {
      body.push(lines[i]);
      i += 1;
    }
    // A cue number belongs to the next cue, not this one.
    if (body.length && /^\d+$/.test(body[body.length - 1].trim()) && i < lines.length && TIMING.test(lines[i])) body.pop();
    let joined = body.join(' ').trim();
    let speaker = '';
    const voice = /^<v(?:\.[^\s>]*)?\s+([^>]+)>/i.exec(joined);
    if (voice) {
      speaker = voice[1].trim();
      joined = joined.replace(/<v[^>]*>/gi, '');
    } else {
      const m = SPEAKER_LINE.exec(joined);
      if (m) {
        speaker = m[1].trim();
        joined = joined.slice(joined.indexOf(':') + 1).trim();
      }
    }
    // Only caption markup is removed; "a < b and c > d" is speech.
    joined = joined
      .replace(/<\/?(?:c|i|b|u|v|lang|ruby|rt)(?:\.[\w.-]+)?(?:\s[^<>]*)?>/gi, '')
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    if (joined) cues.push({ speaker, text: joined });
  }
  const out: string[] = [];
  let last = '\u0000';
  for (const c of cues) {
    if (c.speaker && c.speaker === last && out.length) out[out.length - 1] += ` ${c.text}`;
    else out.push(c.speaker ? `${c.speaker}: ${c.text}` : c.text);
    last = c.speaker || '\u0000';
  }
  const result = out.join('\n');
  return { text: result, hasSpeakers: hasSpeakerLabels(result), format: /^WEBVTT/i.test(text) ? 'vtt' : 'srt' };
}

/**
 * Splits a transcript into pieces small enough for one model call, on line boundaries, each starting with the end of
 * the one before so a commitment that straddles a boundary is seen whole at least once.
 */
export function chunkTranscript(text: string, maxChars = 8000, overlapChars = 600): string[] {
  const pieces: string[] = [];
  for (const line of text.split('\n')) {
    if (line.length <= maxChars) pieces.push(line);
    else for (let i = 0; i < line.length; i += maxChars) pieces.push(line.slice(i, i + maxChars));
  }
  const chunks: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const p of pieces) {
    if (len + p.length + 1 > maxChars && cur.length) {
      chunks.push(cur.join('\n'));
      const tail: string[] = [];
      let tl = 0;
      for (let k = cur.length - 1; k >= 0 && tl + cur[k].length <= overlapChars; k -= 1) {
        tail.unshift(cur[k]);
        tl += cur[k].length + 1;
      }
      cur = tail;
      len = tl;
    }
    cur.push(p);
    len += p.length + 1;
  }
  if (cur.length) chunks.push(cur.join('\n'));
  return chunks.length ? chunks : [''];
}

export type QuoteMatch = 'exact' | 'fuzzy' | 'none';

export interface TranscriptIndex {
  words: string[];
  joined: string;
  /** The words with nothing between them, for scripts written without spaces. */
  compact: string;
}

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

export function indexTranscript(text: string): TranscriptIndex {
  const words = tokens(text);
  return { words, joined: ` ${words.join(' ')} `, compact: words.join('') };
}

/**
 * Whether `quote` really appears in the transcript. "exact" means the words occur in order; "fuzzy" means at least
 * 85% of the quote's words sit close together somewhere (a model may fix punctuation or drop a filler word).
 */
export function matchQuote(index: TranscriptIndex, quote: string): QuoteMatch {
  const q = tokens(quote);
  // Chinese, Japanese, Thai and similar have no spaces, so a whole sentence is a single "word": compare the letters.
  if (UNSPACED.test(quote)) {
    const c = q.join('');
    return c.length >= 6 && index.compact.includes(c) ? 'exact' : 'none';
  }
  if (q.length < 3) return 'none';
  if (index.joined.includes(` ${q.join(' ')} `)) return 'exact';
  const need = new Map<string, number>();
  for (const w of q) need.set(w, (need.get(w) || 0) + 1);
  const size = Math.ceil(q.length * 1.6) + 2;
  const have = new Map<string, number>();
  let matched = 0;
  const words = index.words;
  for (let i = 0; i < words.length; i += 1) {
    const add = words[i];
    const wantAdd = need.get(add) || 0;
    const haveAdd = have.get(add) || 0;
    if (wantAdd > haveAdd) matched += 1;
    have.set(add, haveAdd + 1);
    if (i >= size) {
      const drop = words[i - size];
      const haveDrop = have.get(drop) || 0;
      have.set(drop, haveDrop - 1);
      if ((need.get(drop) || 0) >= haveDrop) matched -= 1;
    }
    if (matched / q.length >= 0.85) return 'fuzzy';
  }
  return 'none';
}

/**
 * The speaker label ("Ann") of the line that holds the whole quote. When the quote is spread over several lines, or the
 * same words were said by different people, nobody is named: the approver chooses.
 */
export function speakerOf(transcript: string, quote: string): string {
  const full = normalizeText(quote);
  if (!full) return '';
  const speakers = new Set<string>();
  for (const line of transcript.split('\n')) {
    if (!normalizeText(line).includes(full)) continue;
    const m = SPEAKER_LINE.exec(line);
    speakers.add(m ? m[1].trim() : '');
  }
  return speakers.size === 1 ? [...speakers][0] : '';
}

/**
 * Joins two consecutive transcript pieces that share an overlap (the same words at the end of one and the start of the
 * next, because the audio was cut with a few seconds of overlap).
 */
export function joinWithOverlap(prev: string, next: string): string {
  const a = prev.trim();
  const b = next.trim();
  if (!a) return b;
  if (!b) return a;
  const aw = a.split(/\s+/);
  const bw = b.split(/\s+/);
  const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  for (let k = Math.min(40, aw.length, bw.length); k >= 3; k -= 1) {
    let same = true;
    for (let j = 0; j < k && same; j += 1) same = norm(aw[aw.length - k + j]) === norm(bw[j]) && norm(bw[j]) !== '';
    if (same) return `${a} ${bw.slice(k).join(' ')}`.trim();
  }
  return `${a} ${b}`;
}
