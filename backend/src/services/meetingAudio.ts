import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { transcribeDictation, whisperLanguageCode } from './dictationPipeline.js';
import { joinWithOverlap } from './transcriptText.js';

/**
 * Meeting recordings are long, so they never sit in memory as one buffer: the upload is streamed to a temp file,
 * ffmpeg cuts it into short 16 kHz mono WAV pieces, and each piece goes through the existing dictation pipeline.
 * Child processes are started with an argument array and no shell, so a file name can't become a command.
 */

/** 200 MB unless QUESTO_MEETING_MAX_UPLOAD_MB says otherwise. (Bun's own HTTP server refuses bodies over 128 MB; Node has no such limit.) */
export function maxUploadBytes(): number {
  const mb = Number(process.env.QUESTO_MEETING_MAX_UPLOAD_MB);
  return (Number.isFinite(mb) && mb >= 1 && mb <= 2000 ? Math.floor(mb) : 200) * 1024 * 1024;
}
export const MAX_RECORDING_SECONDS = 3 * 3600;
const OVERLAP_SECONDS = 3;
const PROCESS_TIMEOUT_MS = 120_000;

const ffmpegBin = () => process.env.QUESTO_FFMPEG || 'ffmpeg';
const ffprobeBin = () => process.env.QUESTO_FFPROBE || 'ffprobe';

export function chunkSeconds(): number {
  const n = Number(process.env.QUESTO_MEETING_CHUNK_SECONDS);
  return Number.isFinite(n) && n >= 5 ? Math.min(900, Math.floor(n)) : 300;
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function run(bin: string, args: string[], timeoutMs = PROCESS_TIMEOUT_MS): Promise<RunResult> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let child;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    } catch {
      resolve({ code: null, stdout: '', stderr: 'spawn failed', timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      if (out.length < 20_000) out += d;
    });
    child.stderr.on('data', (d) => {
      err = (err + d).slice(-4_000); // the end matters: ffmpeg prints its final time last
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: null, stdout: out, stderr: e.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err, timedOut });
    });
  });
}

let toolsCache: { at: number; ok: boolean } | null = null;

/** True when ffmpeg and ffprobe can run on this server. Cached briefly because the answer rarely changes. */
export async function audioToolsAvailable(): Promise<boolean> {
  if (toolsCache && Date.now() - toolsCache.at < 60_000) return toolsCache.ok;
  const [a, b] = await Promise.all([run(ffmpegBin(), ['-version'], 10_000), run(ffprobeBin(), ['-version'], 10_000)]);
  toolsCache = { at: Date.now(), ok: a.code === 0 && b.code === 0 };
  return toolsCache.ok;
}

export function resetAudioToolsCache(): void {
  toolsCache = null;
}

export class AudioError extends Error {
  constructor(message: string, readonly kind: 'unsupported' | 'too-long' | 'tools' | 'failed' = 'failed') {
    super(message);
  }
}

/** Length of the first audio stream in seconds. Throws AudioError when the file holds no audio. */
export async function probeDuration(file: string): Promise<number> {
  const r = await run(ffprobeBin(), ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'format=duration:stream=codec_type', '-of', 'default=nw=1', file]);
  if (r.code === null && /ENOENT|spawn/i.test(r.stderr)) throw new AudioError('ffmpeg is not installed on the server', 'tools');
  if (r.code !== 0 || !/codec_type=audio/.test(r.stdout)) throw new AudioError('That file has no readable audio. Upload an mp3, m4a, wav, webm or ogg recording.', 'unsupported');
  const m = /duration=([\d.]+)/.exec(r.stdout);
  const d = m ? Number(m[1]) : NaN;
  if (Number.isFinite(d) && d > 0) return d;
  // Recordings made in the browser (webm) often carry no length in the header: decode once and read the final time.
  const probe = await run(ffmpegBin(), ['-nostdin', '-v', 'info', '-i', file, '-map', '0:a:0', '-vn', '-f', 'null', '-'], 300_000);
  const times = [...probe.stderr.matchAll(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)];
  const last = times[times.length - 1];
  const decoded = last ? Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]) : NaN;
  if (probe.code !== 0 || !Number.isFinite(decoded) || decoded <= 0) throw new AudioError('Could not read the length of that recording. It may be damaged or cut short.', 'unsupported');
  return decoded;
}

let uploadsInFlight = 0;
/** Uploads being received right now (each can be up to the size cap on disk), counted with the queue to bound disk use. */
export const uploadsActive = () => uploadsInFlight;

/**
 * Writes an upload to a private temp file, refusing anything over the cap. On refusal the request is left paused so the
 * caller can still send its 413 before the connection is closed.
 */
export async function saveUpload(stream: Readable, maxBytes = maxUploadBytes()): Promise<{ file: string; dir: string; bytes: number }> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'questo-meeting-'));
  const file = path.join(dir, `upload-${crypto.randomBytes(4).toString('hex')}`);
  const out = fs.createWriteStream(file, { mode: 0o600 });
  let bytes = 0;
  uploadsInFlight += 1;
  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        stream.off('data', onData);
        if (err) {
          stream.pause();
          out.destroy();
          reject(err);
        } else out.end(() => resolve());
      };
      const onData = (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxBytes) return done(new AudioError('Recording is too large.', 'too-long'));
        if (!out.write(chunk)) {
          stream.pause();
          out.once('drain', () => stream.resume());
        }
      };
      stream.on('data', onData);
      stream.once('end', () => done());
      stream.once('error', (e) => done(e instanceof Error ? e : new Error('upload failed')));
      stream.once('aborted', () => done(new Error('upload aborted')));
      stream.once('close', () => done(new Error('upload closed early')));
      out.once('error', (e) => done(e));
    });
  } catch (e) {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  } finally {
    uploadsInFlight -= 1;
  }
  return { file, dir, bytes };
}

/** Removes leftovers from a crash or kill: upload and chunk folders more than two hours old. */
export async function sweepStaleTemp(maxAgeMs = 2 * 3600_000): Promise<number> {
  let removed = 0;
  try {
    for (const name of await fs.promises.readdir(os.tmpdir())) {
      if (!name.startsWith('questo-meeting-') && !name.startsWith('questo-chunks-')) continue;
      const full = path.join(os.tmpdir(), name);
      const st = await fs.promises.stat(full).catch(() => null);
      if (st?.isDirectory() && Date.now() - st.mtimeMs > maxAgeMs) {
        await fs.promises.rm(full, { recursive: true, force: true });
        removed += 1;
      }
    }
  } catch {
    /* best effort */
  }
  return removed;
}

export interface RecordingResult {
  text: string;
  durationSeconds: number;
  chunks: number;
  language?: string;
  confidence?: number;
  uncertain: number;
  dropped: number;
}

export interface TranscribeOptions {
  vocabulary?: string[];
  language?: string;
  onProgress?: (done: number, total: number) => void;
}

/** Cuts the recording into pieces, transcribes each and joins them, dropping the words repeated in the overlap. */
export async function transcribeRecording(file: string, opts: TranscribeOptions = {}): Promise<RecordingResult> {
  const duration = await probeDuration(file);
  if (duration > MAX_RECORDING_SECONDS) {
    throw new AudioError(`That recording is ${Math.round(duration / 60)} minutes long. The limit is ${MAX_RECORDING_SECONDS / 3600} hours.`, 'too-long');
  }
  const step = chunkSeconds();
  const total = Math.max(1, Math.ceil(duration / step));
  const work = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'questo-chunks-'));
  let text = '';
  let language = opts.language && opts.language !== 'auto' ? whisperLanguageCode(opts.language) || opts.language : undefined;
  let weight = 0;
  let acc = 0;
  let uncertain = 0;
  let dropped = 0;
  try {
    for (let i = 0; i < total; i += 1) {
      const start = Math.max(0, i * step - (i > 0 ? OVERLAP_SECONDS : 0));
      const length = Math.min(step + (i > 0 ? OVERLAP_SECONDS : 0), duration - start);
      if (length <= 0.2) continue;
      const out = path.join(work, `piece-${i}.wav`);
      const r = await run(ffmpegBin(), ['-nostdin', '-v', 'error', '-ss', start.toFixed(3), '-t', length.toFixed(3), '-i', file, '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', '-y', out]);
      if (r.code !== 0) throw new AudioError(r.timedOut ? 'Converting the recording took too long.' : 'The recording could not be converted. It may be damaged.', 'failed');
      const audio = await fs.promises.readFile(out);
      await fs.promises.rm(out, { force: true });
      const piece = await transcribeDictation({ audio, mimeType: 'audio/wav', fileName: `piece-${i}.wav`, language, vocabulary: opts.vocabulary });
      if (!language && piece.language) language = whisperLanguageCode(piece.language) || undefined;
      text = joinWithOverlap(text, piece.text || '');
      uncertain += piece.uncertain.length;
      dropped += piece.dropped.length;
      if (piece.confidence !== undefined) {
        const w = Math.max(1, piece.durationSeconds || length);
        weight += w;
        acc += w * piece.confidence;
      }
      opts.onProgress?.(i + 1, total);
    }
  } finally {
    await fs.promises.rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
  return { text: text.trim(), durationSeconds: Math.round(duration), chunks: total, language, confidence: weight ? Math.round((acc / weight) * 100) / 100 : undefined, uncertain, dropped };
}

/* One recording is converted and transcribed at a time: a long file is several hundred MB of working memory. */
let busy = false;
const waiting: Array<() => void> = [];
export const MAX_WAITING = 3;

/** Runs `fn` when it is this recording's turn. Returns null when too many are already queued. */
export async function withAudioSlot<T>(fn: () => Promise<T>): Promise<T | null> {
  if (busy) {
    if (waiting.length >= MAX_WAITING) return null;
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    busy = true;
  }
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else busy = false;
  }
}

export function audioQueueDepth(): { running: boolean; waiting: number } {
  return { running: busy, waiting: waiting.length };
}
