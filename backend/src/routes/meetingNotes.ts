import { rmSync } from 'node:fs';
import { Request, Response, Router } from 'express';
import { AiService } from '../services/aiService.js';
import { buildAgenda } from '../services/meetingAgenda.js';
import { AudioError, audioQueueDepth, uploadsActive, audioToolsAvailable, chunkSeconds, MAX_RECORDING_SECONDS, maxUploadBytes, MAX_WAITING, saveUpload } from '../services/meetingAudio.js';
import {
  approveNote,
  createFromRecording,
  createFromText,
  deleteNote,
  dismissNote,
  isServiceError,
  retryNote,
  ServiceError,
} from '../services/meetingNotesService.js';
import { findNote, MeetingNote, notesOf } from '../services/meetingNotesStore.js';
import { MAX_TRANSCRIPT_CHARS } from '../services/transcriptText.js';
import { RedisService } from '../services/redisService.js';
import { DataService } from '../services/dataService.js';
import { mayAssignTasks, requireActor } from './leaveRebalance.js';

/**
 * Meeting notes, mounted at /api/meeting-notes. Everything needs a signed-in person who may assign tasks.
 *   GET  /capabilities        what this server can do (AI, audio) and whether the caller may use it
 *   POST /                    JSON { text, fileName?, title?, meetingId?, meetingDate?, attendees? }
 *   POST /audio               the recording as the request body (Content-Type audio/*), details in the query string
 *   GET  /                    notes of the workspace            GET /:id    one note (?transcript=1 includes the text)
 *   POST /:id/approve         { items?: [{ id, include?, title?, assigneeEmail?, priority?, dueDate? }] }
 *   POST /:id/dismiss | /retry        DELETE /:id
 *   GET  /agenda              ?meetingId= or ?attendees=a@x,b@x, &durationMinutes=, &date=
 */
export const meetingNotesRouter = Router();

const STATUS: Record<string, number> = {
  not_found: 404,
  meeting_not_found: 404,
  not_open: 409,
  not_ready: 409,
  not_retryable: 409,
  busy: 409,
  no_transcript: 409,
  too_large: 413,
  db_refused: 502,
};
const sendError = (res: Response, e: ServiceError) => res.status(STATUS[e.error] || 400).json({ status: 'error', message: e.message, code: e.error });
const denied = (res: Response) => res.status(403).json({ status: 'error', message: 'Turning meetings into quests needs a Hierarchy role, Team Lead, or the assign_tasks permission.' });
const noOrg = (res: Response) => res.status(400).json({ status: 'error', message: 'Select a workspace first (X-Questo-Org-Id).' });

/** A note as the app sees it: no Slack ids, and the transcript only when asked for. */
function noteView(n: MeetingNote, withTranscript = false) {
  const { transcript, card, ...rest } = n;
  return { ...rest, transcriptChars: transcript.length, slackCard: Boolean(card), ...(withTranscript ? { transcript } : {}) };
}

/** Sign-in and permission, in that order: 401 / 403 / 400 are answered here and null is returned. */
async function gate(req: Request, res: Response): Promise<{ orgId: string; email: string } | null> {
  const base = await requireActor(req, res);
  if (!base) return null;
  if (!mayAssignTasks(base.actor)) {
    denied(res);
    return null;
  }
  if (!base.orgId) {
    noOrg(res);
    return null;
  }
  return { orgId: base.orgId, email: base.actor.email };
}

const safeId = (v: string) => /^[A-Za-z0-9_-]{1,40}$/.test(v);

meetingNotesRouter.get('/capabilities', async (req, res) => {
  const base = await requireActor(req, res);
  if (!base) return;
  const canManage = mayAssignTasks(base.actor);
  const ai = AiService.getStatus();
  const audio = ai.isAudioLive && (await audioToolsAvailable());
  res.json({
    status: 'success',
    canManage,
    extraction: ai.isLive ? 'ai' : 'rules',
    audio,
    audioReason: audio ? undefined : !ai.isAudioLive ? 'Transcription is not configured on this server.' : 'ffmpeg is not installed on this server.',
    maxUploadMb: Math.round(maxUploadBytes() / 1024 / 1024),
    maxRecordingHours: MAX_RECORDING_SECONDS / 3600,
    maxTranscriptChars: MAX_TRANSCRIPT_CHARS,
    chunkSeconds: chunkSeconds(),
    queue: audioQueueDepth(),
  });
});

meetingNotesRouter.get('/agenda', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  const q = req.query;
  const one = (v: unknown) => (typeof v === 'string' ? v : '');
  let attendees = one(q.attendees).split(',').map((a) => a.trim()).filter(Boolean).slice(0, 200);
  let duration = Number(one(q.durationMinutes)) || 30;
  let date = one(q.date);
  const meetingId = one(q.meetingId);
  if (meetingId) {
    const m = (await DataService.getMeetings(g.orgId)).find((x) => x.meetingId === meetingId && (x.orgId || '').toLowerCase() === g.orgId.toLowerCase());
    if (!m) return res.status(404).json({ status: 'error', message: 'Meeting not found.', code: 'meeting_not_found' });
    attendees = [...attendees, ...(m.attendees || [])];
    duration = Number(m.duration) || duration;
    date = date || String(m.scheduledAt || '').slice(0, 10);
  }
  const agenda = await buildAgenda({ orgId: g.orgId, attendees, durationMinutes: duration, date });
  res.json({ status: 'success', agenda });
});

meetingNotesRouter.get('/', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  res.json({ status: 'success', notes: notesOf(g.orgId).map((n) => noteView(n)) });
});

meetingNotesRouter.post('/', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  const limit = await RedisService.checkOrgRateLimit(g.orgId, 'meeting-notes', 30, 3600);
  if (!limit.allowed) return res.status(429).json({ status: 'error', message: 'Too many meeting notes were added in the last hour. Try again later.' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const result = await createFromText(g.orgId, g.email, body);
  if (isServiceError(result)) return sendError(res, result);
  res.status(202).json({ status: 'success', note: noteView(result) });
});

meetingNotesRouter.post('/audio', async (req, res) => {
  // Identity and permission are settled before a single byte of the recording is read.
  const g = await gate(req, res);
  if (!g) return;
  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (!/^(audio|video)\//.test(type) && !type.startsWith('application/octet-stream') && !type.startsWith('application/ogg')) {
    return res.status(415).json({ status: 'error', message: 'Send the recording as the request body with an audio content type.' });
  }
  const declared = Number(req.headers['content-length']);
  const tooBig = () => {
    res.setHeader('Connection', 'close');
    return res.status(413).json({ status: 'error', message: `Recordings can be up to ${Math.round(maxUploadBytes() / 1024 / 1024)} MB.`, code: 'too_large' });
  };
  if (Number.isFinite(declared) && declared > maxUploadBytes()) return tooBig();
  const ai = AiService.getStatus();
  if (!ai.isAudioLive) return res.status(503).json({ status: 'error', message: 'Transcription is not configured on this server. Paste or upload a transcript instead.', code: 'audio_unavailable' });
  if (!(await audioToolsAvailable())) return res.status(503).json({ status: 'error', message: 'This server cannot read audio files (ffmpeg is missing). Paste or upload a transcript instead.', code: 'audio_unavailable' });
  if (audioQueueDepth().waiting + uploadsActive() >= MAX_WAITING + 1) return res.status(429).json({ status: 'error', message: 'Several recordings are already being processed. Try again in a few minutes.' });
  const limit = await RedisService.checkOrgRateLimit(g.orgId, 'meeting-audio', 10, 3600);
  if (!limit.allowed) return res.status(429).json({ status: 'error', message: 'Too many recordings were uploaded in the last hour. Try again later.' });

  let upload;
  try {
    upload = await saveUpload(req);
  } catch (err) {
    if (err instanceof AudioError && err.kind === 'too-long') {
      res.once('finish', () => req.destroy());
      return tooBig();
    }
    console.warn('[meeting-notes] upload failed:', err instanceof Error ? err.message : err);
    if (!res.headersSent) res.status(400).json({ status: 'error', message: 'The upload did not finish.' });
    return;
  }
  if (upload.bytes < 1000) {
    rmSync(upload.dir, { recursive: true, force: true });
    return res.status(400).json({ status: 'error', message: 'That recording is empty.' });
  }
  const one = (v: unknown) => (typeof v === 'string' ? v : '');
  const attendees = one(req.query.attendees).split(',').map((a) => a.trim()).filter(Boolean);
  const result = await createFromRecording(g.orgId, g.email, { title: one(req.query.title), meetingId: one(req.query.meetingId), meetingDate: one(req.query.meetingDate), attendees }, upload);
  if (isServiceError(result)) return sendError(res, result);
  res.status(202).json({ status: 'success', note: noteView(result) });
});

meetingNotesRouter.get('/:id', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  const note = safeId(req.params.id) ? findNote(g.orgId, req.params.id) : undefined;
  if (!note) return res.status(404).json({ status: 'error', message: 'Meeting notes not found.', code: 'not_found' });
  res.json({ status: 'success', note: noteView(note, req.query.transcript === '1') });
});

meetingNotesRouter.post('/:id/approve', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  if (!safeId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Meeting notes not found.', code: 'not_found' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const result = await approveNote(g.orgId, req.params.id, g.email, (body as { items?: unknown }).items);
  if (isServiceError(result)) return sendError(res, result);
  res.json({ status: 'success', note: noteView(result.note), created: result.created, skipped: result.skipped, already: Boolean(result.already) });
});

meetingNotesRouter.post('/:id/dismiss', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  if (!safeId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Meeting notes not found.', code: 'not_found' });
  const result = await dismissNote(g.orgId, req.params.id, g.email);
  if (isServiceError(result)) return sendError(res, result);
  res.json({ status: 'success', note: noteView(result) });
});

meetingNotesRouter.post('/:id/retry', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  if (!safeId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Meeting notes not found.', code: 'not_found' });
  const result = await retryNote(g.orgId, req.params.id);
  if (isServiceError(result)) return sendError(res, result);
  res.status(202).json({ status: 'success', note: noteView(result) });
});

meetingNotesRouter.delete('/:id', async (req, res) => {
  const g = await gate(req, res);
  if (!g) return;
  if (!safeId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Meeting notes not found.', code: 'not_found' });
  const result = await deleteNote(g.orgId, req.params.id);
  if (isServiceError(result)) return sendError(res, result);
  res.json({ status: 'success' });
});
