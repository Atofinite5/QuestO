import { env } from '../config/env.js';

/**
 * High-accuracy dictation, ported from the Swades AI Hackathon "Layer 2" finalize pipeline:
 *   16 kHz mono WAV → light normalisation (boost only, max +6 dB, no clipping)
 *   → adaptive silence segmentation (15–20 s, 1.5 s overlap, short tails absorbed)
 *   → parallel whisper-large-v3 (temperature 0, word + segment timestamps, 429 retry)
 *   → confidence / hallucination filter per segment → overlap-aware stitch → one transcript.
 *
 * Differences from the hackathon code (fixes found while porting):
 *   - Low-confidence segments are dropped by their time span, not by comparing segment text to single words.
 *   - Text keeps Whisper's punctuation and casing (segment text), and word timestamps only decide what to trim at an overlap.
 *   - With no silence inside the 15–20 s window, the split goes to the quietest 20 ms frame there, never mid-word at 20 s.
 *   - Language is detected once on the first segment and pinned for the rest, so one recording can't switch language halfway.
 *   - Audio that is silence end to end returns no text without calling Whisper (Whisper invents sentences over silence).
 *   - No Whisper `prompt`, ever. Measured on Groq whisper-large-v3: with a names prompt a 20 s segment came back with
 *     41 of 59 words, with a one-sentence prompt 14 of 59, while its timestamps still claimed full coverage. Names are
 *     instead corrected afterwards against the workspace roster (sound-alike match, capitalised words only).
 *   - A period Whisper puts at a cut before a lowercase continuation ("the bug. that customers") is removed.
 */

const SAMPLE_RATE_TARGET = 16_000;
const MIN_SEC = 15;
const MAX_SEC = 20;
const HARD_CAP_SEC = 25;
const TAIL_MIN_SEC = 10;
const OVERLAP_SEC = 1.5;
const BATCH = 5;

/** Whisper's own thresholds: a segment is silence when no_speech_prob > 0.6 and avg_logprob < -1. */
const NO_SPEECH_PROB = 0.6;
const NO_SPEECH_LOGPROB = -1;
const MIN_AVG_LOGPROB = -2;
const LOW_CONFIDENCE_LOGPROB = -1;
const MAX_COMPRESSION_RATIO = 2.4;

/** Phrases Whisper produces over silence (subtitle artefacts). Exact match after normalisation, never substring. */
const HALLUCINATIONS = new Set([
  'thank you for watching',
  'thanks for watching',
  'thank you so much for watching',
  'please subscribe',
  'please subscribe to my channel',
  'please like and subscribe',
  'like and subscribe',
  'subtitles by the amara org community',
  'subtitles by amara org',
  'see you in the next one',
  'see you next time',
  'see you in the next video',
  'bye bye bye',
  'thank you thank you',
]);

const normalise = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
const isHallucination = (t: string) => HALLUCINATIONS.has(normalise(t));

interface GroqWord { word: string; start: number; end: number }
interface GroqSegment { start: number; end: number; text: string; avg_logprob: number; no_speech_prob: number; compression_ratio: number }
interface GroqVerbose { text?: string; language?: string; duration?: number; words?: GroqWord[]; segments?: GroqSegment[] }

export interface DictationResult {
  text: string;
  language?: string;
  durationSeconds?: number;
  /** Duration-weighted mean of exp(avg_logprob) over kept segments, 0–1. */
  confidence?: number;
  segmentsTranscribed: number;
  /** Spans removed as silence, low confidence or known hallucination. */
  dropped: Array<{ start: number; end: number; text: string; reason: string }>;
  /** Kept spans Whisper was unsure about; worth a second look. */
  uncertain: Array<{ start: number; end: number; text: string }>;
  /** Names respelled to match the workspace roster. */
  corrected: Array<{ from: string; to: string }>;
  model: string;
}

/* ─── WAV codec ──────────────────────────────────────────────── */

export function isWav(buf: Buffer): boolean {
  return buf.length > 44 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
}

/** Reads a PCM WAV (8/16/24/32-bit int or 32-bit float, any channel count) into mono Float32 samples. */
export function decodeWav(buf: Buffer): { pcm: Float32Array; sampleRate: number } {
  let pos = 12;
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') {
      fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data' && fmt) {
      const end = Math.min(buf.length, body + size);
      const bytes = fmt.bits / 8;
      const frame = bytes * fmt.channels;
      const frames = Math.floor((end - body) / frame);
      const pcm = new Float32Array(frames);
      const float = fmt.format === 3;
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < fmt.channels; c++) {
          const o = body + i * frame + c * bytes;
          if (float && bytes === 4) sum += buf.readFloatLE(o);
          else if (bytes === 2) sum += buf.readInt16LE(o) / 32768;
          else if (bytes === 3) sum += buf.readIntLE(o, 3) / 8388608;
          else if (bytes === 4) sum += buf.readInt32LE(o) / 2147483648;
          else sum += (buf.readUInt8(o) - 128) / 128;
        }
        pcm[i] = sum / fmt.channels;
      }
      return { pcm, sampleRate: fmt.sampleRate };
    }
    pos = body + size + (size % 2);
  }
  throw new Error('The WAV file has no PCM audio data.');
}

export function encodeWav(samples: Float32Array, sampleRate: number): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

/** Fallback resampler for WAVs not already at 16 kHz (QuestO's recorder sends 16 kHz): box low-pass, then decimate. */
function resampleTo16k(pcm: Float32Array, rate: number): Float32Array {
  if (rate === SAMPLE_RATE_TARGET) return pcm;
  const ratio = rate / SAMPLE_RATE_TARGET;
  const out = new Float32Array(Math.floor(pcm.length / ratio));
  const half = Math.max(0, Math.floor(ratio / 2));
  for (let i = 0; i < out.length; i++) {
    const centre = i * ratio;
    const lo = Math.max(0, Math.floor(centre) - half);
    const hi = Math.min(pcm.length - 1, Math.floor(centre) + half);
    let sum = 0;
    for (let j = lo; j <= hi; j++) sum += pcm[j];
    out[i] = sum / (hi - lo + 1);
  }
  return out;
}

/* ─── Signal conditioning ────────────────────────────────────── */

/** Boost quiet speech toward -20 dBFS RMS; at most +6 dB and never past full scale. Loud audio is left alone. */
export function normaliseAmplitude(pcm: Float32Array): Float32Array {
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    sumSq += pcm[i] * pcm[i];
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, pcm.length));
  if (rms <= 0 || rms >= 0.1 || peak <= 0) return pcm;
  const gain = Math.min(0.1 / rms, 2, 0.98 / peak);
  if (gain <= 1.01) return pcm;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] * gain;
  return out;
}

function frameRms(pcm: Float32Array, win: number): Float32Array {
  const n = Math.floor(pcm.length / win);
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * win; j < (i + 1) * win; j++) s += pcm[j] * pcm[j];
    rms[i] = Math.sqrt(s / win);
  }
  return rms;
}

function percentile(values: Float32Array, p: number): number {
  if (values.length === 0) return 0;
  const sorted = Array.from(values).sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/** True when nothing in the recording rises above room noise (an untouched or muted mic). */
export function isSilent(pcm: Float32Array, sampleRate: number): boolean {
  const rms = frameRms(pcm, Math.max(1, Math.floor(sampleRate * 0.02)));
  return rms.length === 0 || percentile(rms, 0.98) < 0.004;
}

/* ─── Adaptive silence segmentation ─────────────────────────── */

export interface AudioSegment {
  wav: Buffer;
  /** Session time where this segment's new audio starts (after its overlap prefix). */
  startSec: number;
  /** Seconds of the previous segment repeated at the start of this one. */
  overlapSec: number;
}

export function segmentAudio(pcm: Float32Array, sampleRate: number): AudioSegment[] {
  const win = Math.floor(sampleRate * 0.02);
  const minS = Math.floor(MIN_SEC * sampleRate);
  const maxS = Math.floor(MAX_SEC * sampleRate);
  const capS = Math.floor(HARD_CAP_SEC * sampleRate);
  const tailS = Math.floor(TAIL_MIN_SEC * sampleRate);
  const ovS = Math.floor(OVERLAP_SEC * sampleRate);

  if (pcm.length <= capS) return [{ wav: encodeWav(pcm, sampleRate), startSec: 0, overlapSec: 0 }];

  const rms = frameRms(pcm, win);
  const floor = percentile(rms, 0.05);
  const peak = percentile(rms, 0.95);
  const threshold = floor + (peak - floor) * 0.15;
  let voiced = 0;
  for (const r of rms) if (r >= threshold) voiced++;
  const density = voiced / Math.max(1, rms.length);
  // Fast talkers leave shorter pauses: 120 ms; slow speech 300 ms; otherwise 200 ms.
  const minSilFrames = density > 0.6 ? 6 : density < 0.3 ? 15 : 10;

  const mids: number[] = [];
  let start = -1;
  for (let i = 0; i <= rms.length; i++) {
    const silent = i < rms.length && rms[i] < threshold;
    if (silent && start < 0) start = i;
    if (!silent && start >= 0) {
      if (i - start >= minSilFrames) mids.push(Math.floor(((start + i) / 2) * win));
      start = -1;
    }
  }

  const quietestIn = (from: number, to: number): number => {
    let best = to;
    let bestRms = Infinity;
    for (let f = Math.floor(from / win); f < Math.min(rms.length, Math.floor(to / win)); f++) {
      if (rms[f] < bestRms) { bestRms = rms[f]; best = f * win + Math.floor(win / 2); }
    }
    return best;
  };

  const segments: AudioSegment[] = [];
  let pos = 0;
  while (pos < pcm.length) {
    const left = pcm.length - pos;
    let splitAt: number;
    if (left <= maxS) splitAt = pcm.length;
    else {
      const inWindow = mids.filter((m) => m > pos + minS && m <= pos + maxS);
      splitAt = inWindow.length ? inWindow[inWindow.length - 1] : quietestIn(pos + minS, pos + maxS);
      if (pcm.length - splitAt < tailS) splitAt = Math.min(pos + capS, pcm.length);
    }
    const from = Math.max(0, pos - ovS);
    segments.push({ wav: encodeWav(pcm.slice(from, splitAt), sampleRate), startSec: pos / sampleRate, overlapSec: (pos - from) / sampleRate });
    pos = splitAt;
  }
  return segments;
}

/* ─── Whisper call ───────────────────────────────────────────── */

async function callWhisper(
  audio: Buffer,
  opts: { fileName: string; mime: string; model: string; language?: string; words: boolean },
  attempt = 0
): Promise<GroqVerbose> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: opts.mime }), opts.fileName);
  form.append('model', opts.model);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  if (opts.language) form.append('language', opts.language);
  form.append('timestamp_granularities[]', 'segment');
  if (opts.words) form.append('timestamp_granularities[]', 'word');

  const res = await fetch(`${env.groqBaseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.groqApiKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    const raw = parseInt(res.headers.get('retry-after') || '', 10);
    const wait = Number.isNaN(raw) ? 2 ** attempt * 2 : Math.max(1, Math.min(raw, 30));
    await new Promise((r) => setTimeout(r, wait * 1000));
    return callWhisper(audio, opts, attempt + 1);
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq transcription failed (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }
  return (await res.json()) as GroqVerbose;
}

interface CleanSegment { start: number; end: number; text: string; logprob: number }

/** Keeps the segments that are real, confident speech; reports the rest. Times are relative to this audio file. */
function filterSegments(raw: GroqVerbose, dropped: DictationResult['dropped'], uncertain: DictationResult['uncertain'], offset: number): CleanSegment[] {
  const segs = raw.segments || [];
  if (segs.length === 0) {
    const t = (raw.text || '').trim();
    return t && !isHallucination(t) ? [{ start: 0, end: raw.duration || 0, text: t, logprob: -0.3 }] : [];
  }
  const kept: CleanSegment[] = [];
  for (const s of segs) {
    const text = (s.text || '').trim();
    const at = { start: round1(offset + s.start), end: round1(offset + s.end), text };
    if (!text) continue;
    let reason = '';
    if (s.no_speech_prob > NO_SPEECH_PROB && s.avg_logprob < NO_SPEECH_LOGPROB) reason = 'silence';
    else if (s.avg_logprob < MIN_AVG_LOGPROB) reason = 'low confidence';
    else if (isHallucination(text)) reason = 'known Whisper hallucination';
    else if (s.compression_ratio > MAX_COMPRESSION_RATIO && text.length > 40) reason = 'repetition loop';
    if (reason) { dropped.push({ ...at, reason }); continue; }
    if (s.avg_logprob < LOW_CONFIDENCE_LOGPROB) uncertain.push(at);
    kept.push({ start: s.start, end: s.end, text, logprob: s.avg_logprob });
  }
  return kept;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Removes the words of `next` that repeat the overlap with `prev`.
 * `hint` = how many of next's words Whisper timed inside the overlap; a textual suffix/prefix match wins when found.
 */
export function stitch(prev: string, next: string, hint: number): string {
  const nextWords = next.split(/\s+/).filter(Boolean);
  if (!prev || nextWords.length === 0) return next.trim();
  const prevNorm = prev.split(/\s+/).map(normalise).filter(Boolean).slice(-20);
  const nextNorm = nextWords.map(normalise);
  for (let n = Math.min(15, prevNorm.length, nextNorm.length); n >= 1; n--) {
    if (prevNorm.slice(-n).join(' ') === nextNorm.slice(0, n).join(' ')) return nextWords.slice(n).join(' ');
  }
  return nextWords.slice(Math.min(hint, nextWords.length)).join(' ');
}

/* ─── Roster name correction ───────────────────────────────── */

const NOT_NAMES = new Set('the this that these those then there they their them we our you your he she his her it its i a an and but or so if on in at to of for from with by as is are was were be been have has had do does did will would can could should may might must not no yes ok okay hi hello dear thanks thank please team today tomorrow yesterday monday tuesday wednesday thursday friday saturday sunday'.split(' '));

/** Sound-alike key tuned for English and Indian-English spellings: Aneeta≈Anita, Calamb≈Kalambhe, Shreya≈Sreya. */
export function soundKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f').replace(/ck|q/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/w/g, 'v')
    .replace(/ee|ie|ea|y/g, 'i').replace(/oo|ou/g, 'u')
    .replace(/([bcdgjkpstv])h/g, '$1').replace(/h$/, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/(?<=.{3})[aeiou]+$/, '');
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/**
 * Respells capitalised words that sound like a roster name ("Aneeta" → "Anita", "CalAmb Labs" → "Kalambhe Labs").
 * Only words Whisper itself capitalised, never common words, and only on an exact sound-key match
 * (or one edit for keys of 5+ letters), so ordinary speech is never rewritten into a name.
 */
export function correctNames(text: string, vocabulary: string[]): { text: string; corrected: Array<{ from: string; to: string }> } {
  const names = Array.from(new Set(vocabulary.map((v) => v.trim()).filter((v) => /[A-Za-z]{3,}/.test(v))))
    .map((v) => ({ name: v, words: v.split(/\s+/), key: v.split(/\s+/).map(soundKey).join(' ') }))
    .sort((a, b) => b.words.length - a.words.length);
  if (!names.length) return { text, corrected: [] };
  const corrected: Array<{ from: string; to: string }> = [];
  const tokens = text.split(/(\s+)/);
  const wordIdx = tokens.map((t, i) => (/\S/.test(t) ? i : -1)).filter((i) => i >= 0);
  const bare = (t: string) => t.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  for (let w = 0; w < wordIdx.length; w++) {
    for (const n of names) {
      const span = wordIdx.slice(w, w + n.words.length);
      if (span.length < n.words.length) continue;
      const said = span.map((i) => bare(tokens[i]));
      if (!said.every((x) => /^[A-Z]/.test(x) && x.length >= 3 && !NOT_NAMES.has(x.toLowerCase()))) continue;
      if (said.join(' ') === n.name) break;
      const key = said.map(soundKey).join(' ');
      const ok = key === n.key || (n.key.replace(/ /g, '').length >= 5 && editDistance(key, n.key) <= 1);
      if (!ok) continue;
      corrected.push({ from: said.join(' '), to: n.name });
      n.words.forEach((nw, k) => {
        const i = span[k];
        const m = tokens[i].match(/^([^A-Za-z]*)([A-Za-z].*?)([^A-Za-z]*)$/);
        tokens[i] = m ? `${m[1]}${nw}${m[3]}` : nw;
      });
      w += n.words.length - 1;
      break;
    }
  }
  return { text: tokens.join(''), corrected };
}

/* ─── Entry point ────────────────────────────────────────────── */

export async function transcribeDictation(params: {
  audio: Buffer;
  mimeType?: string;
  fileName?: string;
  language?: string;
  /** Accepted for older callers and deliberately not sent to Whisper (see the header). */
  prompt?: string;
  vocabulary?: string[];
}): Promise<DictationResult> {
  const model = env.groqTranscribeModel || 'whisper-large-v3';
  const vocabulary = params.vocabulary || [];
  const dropped: DictationResult['dropped'] = [];
  const uncertain: DictationResult['uncertain'] = [];
  let language = params.language && params.language !== 'auto' ? params.language : undefined;

  // Compressed formats (webm/ogg/m4a/mp3) can't be split without a decoder: one call, same filtering.
  if (!isWav(params.audio)) {
    const mime = params.mimeType || 'audio/webm';
    const raw = await callWhisper(params.audio, { fileName: params.fileName || 'audio.webm', mime, model, language, words: false });
    const kept = filterSegments(raw, dropped, uncertain, 0);
    return finish(kept.map((k) => k.text).join(' '), kept, raw.language || language, raw.duration, 1, dropped, uncertain, model, vocabulary);
  }

  const decoded = decodeWav(params.audio);
  const pcm16 = normaliseAmplitude(resampleTo16k(decoded.pcm, decoded.sampleRate));
  const duration = pcm16.length / SAMPLE_RATE_TARGET;
  if (duration < 0.3 || isSilent(pcm16, SAMPLE_RATE_TARGET)) {
    return { text: '', language, durationSeconds: round1(duration), confidence: undefined, segmentsTranscribed: 0, dropped: [], uncertain: [], corrected: [], model };
  }

  const segments = segmentAudio(pcm16, SAMPLE_RATE_TARGET);
  const results: Array<{ raw: GroqVerbose; seg: AudioSegment }> = [];

  // The first segment fixes the language; the rest run in parallel batches.
  const first = await callWhisper(segments[0].wav, { fileName: 'seg-0000.wav', mime: 'audio/wav', model, language, words: false });
  results.push({ raw: first, seg: segments[0] });
  language = language || first.language;
  for (let i = 1; i < segments.length; i += BATCH) {
    const batch = segments.slice(i, i + BATCH);
    const out = await Promise.all(
      batch.map((seg, j) =>
        callWhisper(seg.wav, { fileName: `seg-${String(i + j).padStart(4, '0')}.wav`, mime: 'audio/wav', model, language: whisperLanguageCode(language), words: true }).then((raw) => ({ raw, seg }))
      )
    );
    results.push(...out);
  }

  let text = '';
  const allKept: CleanSegment[] = [];
  for (const { raw, seg } of results) {
    const offset = seg.startSec - seg.overlapSec;
    const kept = filterSegments(raw, dropped, uncertain, offset).filter((k) => k.end > seg.overlapSec + 0.05);
    allKept.push(...kept);
    const piece = kept.map((k) => k.text).join(' ').trim();
    if (!piece) continue;
    const firstKeptStart = kept[0]?.start ?? 0;
    const hint = (raw.words || []).filter((w) => w.start >= firstKeptStart - 0.05 && (w.start + w.end) / 2 < seg.overlapSec).length;
    const add = seg.overlapSec > 0 ? stitch(text, piece, hint) : piece;
    text = text ? `${text} ${add}`.trim() : add;
  }
  return finish(text, allKept, language, duration, segments.length, dropped, uncertain, model, vocabulary);
}

/** Whisper reports names ("english"); the request wants ISO-639-1 ("en"). */
export function whisperLanguageCode(lang?: string): string | undefined {
  if (!lang) return undefined;
  if (lang.length <= 3) return lang;
  const map: Record<string, string> = { english: 'en', hindi: 'hi', marathi: 'mr', gujarati: 'gu', tamil: 'ta', telugu: 'te', bengali: 'bn', kannada: 'kn', malayalam: 'ml', punjabi: 'pa', urdu: 'ur', spanish: 'es', french: 'fr', german: 'de' };
  return map[lang.toLowerCase()];
}

function finish(
  text: string,
  kept: CleanSegment[],
  language: string | undefined,
  duration: number | undefined,
  segmentsTranscribed: number,
  dropped: DictationResult['dropped'],
  uncertain: DictationResult['uncertain'],
  model: string,
  vocabulary: string[]
): DictationResult {
  let weight = 0;
  let acc = 0;
  for (const k of kept) {
    const w = Math.max(0.1, k.end - k.start);
    weight += w;
    acc += w * Math.exp(k.logprob);
  }
  const tidy = text
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .replace(/\b([a-z]{3,})\.\s+(?=[a-z])/g, '$1 ')
    .trim();
  const names = correctNames(tidy, vocabulary);
  return {
    text: names.text,
    corrected: names.corrected,
    language,
    durationSeconds: duration === undefined ? undefined : round1(duration),
    confidence: weight ? Math.round((acc / weight) * 100) / 100 : undefined,
    segmentsTranscribed,
    dropped,
    uncertain,
    model,
  };
}
