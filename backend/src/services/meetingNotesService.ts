import crypto from 'node:crypto';
import fs from 'node:fs';
import { DataService } from './dataService.js';
import { AiService } from './aiService.js';
import { RedisService } from './redisService.js';
import { SlackApi } from './slackApi.js';
import { dmUser, slackTokenFor, slackUserFor } from './standupAgentCore.js';
import { slackEscape } from './standupAgentUtils.js';
import { appLink, deliverToPerson, fmtDay } from './leaveNotify.js';
import { asIsoDate } from './handoverPlanner.js';
import { getWorkspaceTeamDirectory, resolveWorkspaceActor, WorkspaceActor } from './workspaceService.js';
import { TaskRecord } from '../store/memoryStore.js';
import { extractActionItems, LlmFn, RosterPerson, sameWork } from './meetingExtractor.js';
import { AudioError, audioToolsAvailable, sweepStaleTemp, transcribeRecording, withAudioSlot } from './meetingAudio.js';
import { ActionItem, findNote, MeetingNote, mnState, noteById, PriorityLabel, saveMeetingNotes } from './meetingNotesStore.js';
import { hasSpeakerLabels, MAX_TRANSCRIPT_CHARS, parseTranscriptFile } from './transcriptText.js';

/**
 * Meeting to quests. A recording or a transcript becomes proposed action items, a person approves them (in the app or
 * from a Slack card), and only then do quests exist. Everything that creates quests goes through approveNote.
 */

export type ServiceError = { error: string; message: string };
const fail = (error: string, message: string): ServiceError => ({ error, message });
export const isServiceError = (x: unknown): x is ServiceError => Boolean(x && typeof x === 'object' && 'error' in (x as object) && 'message' in (x as object));

/** Overridable in tests: the clock and the language model. Storage, Slack and email stay real. */
export const meetingDeps = {
  now: (): Date => new Date(),
  llm: ((prompt, system, validate) => AiService.generateJson(prompt, system, validate)) as LlmFn,
};

const clip = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, max);
const rand = (n: number) => Array.from(crypto.randomBytes(n), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const PRIORITIES: PriorityLabel[] = ['P0 - Blocker', 'P1 - High', 'P2 - Medium', 'P3 - Low'];
const XP: Record<PriorityLabel, number> = { 'P0 - Blocker': 75, 'P1 - High': 50, 'P2 - Medium': 30, 'P3 - Low': 20 };
const today = () => meetingDeps.now().toISOString().slice(0, 10);
const lockFor = (id: string) => `meetnote:${id}`;
const emailRe = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/* One background job per note at a time; tests wait for them with settle(). */
const inflight = new Set<Promise<unknown>>();
function track<T>(p: Promise<T>): Promise<T> {
  inflight.add(p);
  void p.finally(() => inflight.delete(p)).catch(() => undefined);
  return p;
}
export async function settle(): Promise<void> {
  while (inflight.size) await Promise.allSettled([...inflight]);
}

export async function rosterOf(orgId: string): Promise<RosterPerson[]> {
  const team = await getWorkspaceTeamDirectory(orgId).catch(() => []);
  const seen = new Set<string>();
  const out: RosterPerson[] = [];
  for (const m of team) {
    const email = String(m.email || '').toLowerCase();
    if (!emailRe.test(email) || seen.has(email) || m.status === 'Inactive' || String(m.role || '').toUpperCase() === 'SUPER_ADMIN') continue;
    seen.add(email);
    out.push({ email, name: String(m.name || email.split('@')[0]) });
  }
  return out;
}

/** Runs `fn` while holding the note's lock, so retry, delete, approve and dismiss never interleave. */
async function withNoteLock<T>(id: string, fn: () => Promise<T>): Promise<T | ServiceError> {
  try {
    return await RedisService.withDistributedLock(lockFor(id), 30_000, fn, 15_000);
  } catch {
    return fail('busy', 'Another action is in progress. Try again in a moment.');
  }
}

/* ─── Creating a note ────────────────────────────────────────── */

export interface CreateInput {
  title?: unknown;
  meetingId?: unknown;
  meetingDate?: unknown;
  attendees?: unknown;
  /** Pasted text, or the contents of an uploaded .txt / .vtt / .srt file. */
  text?: unknown;
  fileName?: unknown;
}

interface NoteBase {
  title: string;
  meetingId?: string;
  meetingDate: string;
  attendees: string[];
}

async function noteBase(orgId: string, input: CreateInput): Promise<NoteBase | ServiceError> {
  let title = clip(input.title, 160);
  let meetingDate = asIsoDate(input.meetingDate) || '';
  let attendees: string[] = Array.isArray(input.attendees) ? input.attendees.map((a) => clip(a, 200).toLowerCase()).filter((a) => emailRe.test(a)) : [];
  let meetingId: string | undefined;
  if (input.meetingId !== undefined && input.meetingId !== null && input.meetingId !== '') {
    const id = clip(input.meetingId, 80);
    const meeting = (await DataService.getMeetings(orgId)).find((m) => m.meetingId === id && (m.orgId || '').toLowerCase() === orgId.toLowerCase());
    if (!meeting) return fail('meeting_not_found', 'That meeting is not in this workspace.');
    meetingId = meeting.meetingId;
    title = title || meeting.title;
    meetingDate = meetingDate || asIsoDate(meeting.scheduledAt) || '';
    attendees = [...attendees, ...(meeting.attendees || []).map((a) => String(a).toLowerCase()).filter((a) => emailRe.test(a))];
  }
  meetingDate = meetingDate || today();
  return { title: title || `Meeting notes, ${meetingDate}`, meetingId, meetingDate, attendees: [...new Set(attendees)].slice(0, 200) };
}

function newNote(orgId: string, createdBy: string, source: MeetingNote['source'], base: NoteBase): MeetingNote {
  const now = meetingDeps.now().toISOString();
  let id = `MN${rand(6)}`;
  while (Object.hasOwn(mnState.notes, id)) id = `MN${rand(6)}`;
  const note: MeetingNote = {
    id,
    orgId,
    title: base.title,
    meetingId: base.meetingId,
    meetingDate: base.meetingDate,
    createdBy: createdBy.toLowerCase(),
    createdAt: now,
    updatedAt: now,
    source,
    status: source === 'audio' ? 'transcribing' : 'extracting',
    stage: source === 'audio' ? 'Waiting to transcribe' : 'Reading the transcript',
    transcript: '',
    attendees: base.attendees,
    summary: '',
    decisions: [],
    items: [],
    warnings: [],
    createdTaskIds: [],
    notified: [],
  };
  mnState.notes[id] = note;
  saveMeetingNotes();
  return note;
}

/** A transcript that is already text (pasted, or a .txt / .vtt / .srt file). Extraction runs in the background. */
export async function createFromText(orgId: string, createdBy: string, input: CreateInput): Promise<MeetingNote | ServiceError> {
  const raw = typeof input.text === 'string' ? input.text : '';
  if (raw.length > MAX_TRANSCRIPT_CHARS * 2) return fail('too_large', `The transcript is longer than ${MAX_TRANSCRIPT_CHARS.toLocaleString('en-US')} characters.`);
  const parsed = parseTranscriptFile(raw, typeof input.fileName === 'string' ? input.fileName : '');
  if (parsed.text.length < 20) return fail('too_short', 'That is too short to hold any action items.');
  if (parsed.text.length > MAX_TRANSCRIPT_CHARS) return fail('too_large', `The transcript is longer than ${MAX_TRANSCRIPT_CHARS.toLocaleString('en-US')} characters.`);
  const base = await noteBase(orgId, input);
  if (isServiceError(base)) return base;
  const note = newNote(orgId, createdBy, input.fileName ? 'transcript' : 'text', base);
  note.transcript = parsed.text;
  note.transcriptMeta = { hasSpeakers: parsed.hasSpeakers };
  saveMeetingNotes();
  track(extractNote(note.id));
  return note;
}

/** A recording already saved to disk. The file and its folder are removed when transcription ends, whatever happens. */
export async function createFromRecording(orgId: string, createdBy: string, input: CreateInput, upload: { file: string; dir: string; bytes: number }): Promise<MeetingNote | ServiceError> {
  const cleanup = () => fs.promises.rm(upload.dir, { recursive: true, force: true }).catch(() => undefined);
  const base = await noteBase(orgId, input);
  if (isServiceError(base)) {
    await cleanup();
    return base;
  }
  const note = newNote(orgId, createdBy, 'audio', base);
  track(
    (async () => {
      try {
        await transcribeNote(note.id, upload.file);
      } finally {
        await cleanup();
      }
    })()
  );
  return note;
}

async function transcribeNote(id: string, file: string): Promise<void> {
  const note = noteById(id);
  if (!note) return;
  const setStage = (stage: string) => {
    note.stage = stage;
    note.updatedAt = meetingDeps.now().toISOString();
  };
  try {
    if (!AiService.getStatus().isAudioLive) throw new AudioError('Transcription is not configured on this server (GROQ_API_KEY).', 'tools');
    if (!(await audioToolsAvailable())) throw new AudioError('ffmpeg is not installed on this server, so recordings cannot be processed.', 'tools');
    const vocabulary = (await rosterOf(note.orgId)).map((p) => p.name).slice(0, 60);
    const result = await withAudioSlot(async () => {
      setStage('Transcribing');
      return transcribeRecording(file, {
        vocabulary,
        onProgress: (done, total) => {
          setStage(`Transcribing (${done} of ${total})`);
          saveMeetingNotes();
        },
      });
    });
    if (!result) throw new AudioError('Several recordings are already being processed. Try again in a few minutes.', 'failed');
    if (!result.text || result.text.length < 20) throw new AudioError('No speech could be heard in that recording.', 'unsupported');
    note.transcript = result.text.slice(0, MAX_TRANSCRIPT_CHARS);
    note.transcriptMeta = { durationSeconds: result.durationSeconds, language: result.language, confidence: result.confidence, chunks: result.chunks, uncertain: result.uncertain, dropped: result.dropped, hasSpeakers: false };
    if (result.text.length > MAX_TRANSCRIPT_CHARS) note.warnings.push('The recording is very long; only the first part of the transcript was analysed.');
    if (result.confidence !== undefined && result.confidence < 0.6) note.warnings.push('The audio was hard to understand. Check each proposed item against the quote before approving.');
    note.status = 'extracting';
    note.stage = 'Reading the transcript';
    saveMeetingNotes();
  } catch (err) {
    failNote(note, err instanceof Error ? err.message : 'Transcription failed.');
    return;
  }
  await extractNote(id);
}

function failNote(note: MeetingNote, message: string): void {
  note.status = 'failed';
  note.error = message.slice(0, 300);
  note.stage = undefined;
  note.updatedAt = meetingDeps.now().toISOString();
  saveMeetingNotes();
}

/* ─── Extraction ─────────────────────────────────────────────── */

/** Marks items that an open quest already covers, so they start unchecked instead of being created twice. */
export async function markDuplicates(orgId: string, noteId: string, items: ActionItem[]): Promise<void> {
  const open = (await DataService.getTasks(orgId).catch(() => [])).filter((t) => t.status !== 'Done' && !(t.tags || []).includes(`meeting-note:${noteId}`));
  for (const it of items) {
    if (it.decision !== 'pending') continue;
    const hit = open.find((t) => sameWork(t.title, it.title));
    if (hit) it.duplicateOf = { taskId: hit.taskId, title: hit.title };
    else delete it.duplicateOf;
  }
}

async function extractNote(id: string): Promise<void> {
  const note = noteById(id);
  if (!note) return;
  try {
    note.status = 'extracting';
    note.stage = 'Finding action items';
    note.error = undefined;
    saveMeetingNotes();
    const roster = await rosterOf(note.orgId);
    const result = await extractActionItems({
      transcript: note.transcript,
      title: note.title,
      meetingDate: note.meetingDate,
      roster,
      attendeeEmails: note.attendees,
      hasSpeakers: note.transcriptMeta?.hasSpeakers ?? hasSpeakerLabels(note.transcript),
      llm: meetingDeps.llm,
    });
    await markDuplicates(note.orgId, note.id, result.items);
    note.items = result.items;
    note.summary = result.summary;
    note.decisions = result.decisions;
    note.extractedBy = result.provider;
    note.warnings = [...note.warnings.filter((w) => !w.startsWith('Found by')), ...result.warnings];
    if (result.provider === 'rules') note.warnings.push('Found by simple rules because no AI is connected. Only explicit commitments are listed, so some may be missing.');
    note.status = 'review';
    note.stage = undefined;
    note.updatedAt = meetingDeps.now().toISOString();
    saveMeetingNotes();
  } catch (err) {
    failNote(note, err instanceof Error ? err.message : 'Could not read the transcript.');
    return;
  }
  await sendApprovalRequest(note).catch((err) => {
    note.cardError = err instanceof Error ? err.message : 'card_failed';
    saveMeetingNotes();
  });
}

/** Re-runs a failed or stuck note from whatever it has (a failed recording has to be uploaded again). */
export async function retryNote(orgId: string, id: string): Promise<MeetingNote | ServiceError> {
  return withNoteLock(id, async () => {
    const note = findNote(orgId, id);
    if (!note) return fail('not_found', 'Meeting notes not found.');
    if (note.status === 'approved' && note.notifyError) {
      await notifyAssignees(note);
      return note;
    }
    if (note.status !== 'failed' && note.status !== 'review') return fail('not_retryable', 'Only failed notes can be retried.');
    if (!note.transcript) return fail('no_transcript', 'There is no transcript to read again. Upload the recording once more.');
    if (note.status === 'review' && note.items.some((i) => i.decision !== 'pending')) return fail('not_retryable', 'These notes were already acted on.');
    note.status = 'extracting';
    note.items = [];
    note.card = undefined; // buttons on the earlier card no longer match what will be proposed
    saveMeetingNotes();
    track(extractNote(note.id));
    return note;
  });
}

/** Called once at startup: finishes notes that were being read when the server stopped. */
export function resumeMeetingNotes(): void {
  for (const note of Object.values(mnState.notes)) {
    if (note.status === 'extracting' && note.transcript) track(extractNote(note.id));
    else if (note.status === 'transcribing' || note.status === 'extracting') failNote(note, 'The server restarted while this was being processed. Upload the recording again.');
  }
}

/* ─── Approving ──────────────────────────────────────────────── */

export interface ItemEdit {
  id?: unknown;
  include?: unknown;
  title?: unknown;
  assigneeEmail?: unknown;
  priority?: unknown;
  dueDate?: unknown;
}

export interface ApproveResult {
  note: MeetingNote;
  created: Array<{ taskId: string; title: string; assigneeEmail: string }>;
  skipped: number;
  already?: boolean;
}

const itemNumber = (it: ActionItem) => it.id.replace(/\D/g, '') || '0';
export const taskIdFor = (note: MeetingNote, it: ActionItem) => `QST-${note.id}-${itemNumber(it)}`;

/** Creates the approved quests. Safe to call twice: the second call changes nothing. */
export async function approveNote(orgId: string, id: string, actorEmail: string, editsRaw: unknown): Promise<ApproveResult | ServiceError> {
  try {
    return await RedisService.withDistributedLock(lockFor(id), 30_000, () => approveLocked(orgId, id, actorEmail, editsRaw), 15_000);
  } catch {
    return fail('busy', 'Another approval is in progress. Try again in a moment.');
  }
}

async function approveLocked(orgId: string, id: string, actorEmail: string, editsRaw: unknown): Promise<ApproveResult | ServiceError> {
  const note = findNote(orgId, id);
  if (!note) return fail('not_found', 'Meeting notes not found.');
  if (note.status === 'approved') return { note, created: createdOf(note), skipped: note.items.filter((i) => i.decision === 'skipped').length, already: true };
  if (note.status === 'dismissed') return fail('not_open', 'These notes were dismissed.');
  if (note.status !== 'review') return fail('not_ready', note.status === 'failed' ? 'These notes failed and cannot be approved.' : 'These notes are still being processed.');

  const roster = await rosterOf(orgId);
  const byEmail = new Map(roster.map((p) => [p.email, p]));
  const edits = new Map<string, ItemEdit>();
  if (editsRaw !== undefined && editsRaw !== null) {
    if (!Array.isArray(editsRaw)) return fail('bad_items', 'items must be a list.');
    for (const e of editsRaw.slice(0, 200)) {
      if (!e || typeof e !== 'object' || Array.isArray(e) || typeof (e as ItemEdit).id !== 'string') return fail('bad_items', 'Each item needs the id it was listed with.');
      const edit = e as ItemEdit;
      if (edit.include !== undefined && typeof edit.include !== 'boolean') return fail('bad_items', 'include must be true or false.');
      if (edits.has(edit.id as string)) return fail('bad_items', `Item ${clip(edit.id, 20)} is listed twice.`);
      edits.set(edit.id as string, edit);
    }
  }
  for (const key of edits.keys()) if (!note.items.some((i) => i.id === key)) return fail('bad_items', `There is no item ${clip(key, 20)} in these notes.`);

  await markDuplicates(orgId, note.id, note.items);
  const chosen: Array<{ item: ActionItem; title: string; email: string; name: string; priority: PriorityLabel; due: string }> = [];
  for (const item of note.items) {
    const edit = edits.get(item.id);
    const include = edit && typeof edit.include === 'boolean' ? edit.include : !item.duplicateOf;
    if (!include) continue;
    let title = item.title;
    if (edit?.title !== undefined) {
      title = clip(edit.title, 160);
      if (!title) return fail('bad_title', 'A quest needs a title.');
    }
    let email = item.assigneeEmail;
    let name = item.assigneeName;
    if (edit?.assigneeEmail !== undefined) {
      email = clip(edit.assigneeEmail, 200).toLowerCase();
      if (email) {
        const person = byEmail.get(email);
        if (!person) return fail('bad_assignee', `${clip(edit.assigneeEmail, 80)} is not an active member of this workspace.`);
        name = person.name;
      } else name = '';
    }
    let priority = item.priority;
    if (edit?.priority !== undefined) {
      if (typeof edit.priority !== 'string' || !PRIORITIES.includes(edit.priority as PriorityLabel)) return fail('bad_priority', 'Priority must be P0 - Blocker, P1 - High, P2 - Medium or P3 - Low.');
      priority = edit.priority as PriorityLabel;
    }
    let due = item.dueDate;
    if (edit?.dueDate !== undefined) {
      const raw = clip(edit.dueDate, 20);
      due = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? asIsoDate(raw) || '' : '';
      if (raw && !due) return fail('bad_date', 'Due dates look like 2026-03-27.');
      if (due && (due < '2020-01-01' || due > '2100-01-01')) return fail('bad_date', 'That due date is out of range.');
    }
    chosen.push({ item, title, email, name, priority, due });
  }
  if (!chosen.length) return fail('nothing_selected', 'Select at least one action item to create.');

  const createdAt = meetingDeps.now().toISOString();
  const records: TaskRecord[] = chosen.map((c) => ({
    taskId: taskIdFor(note, c.item),
    orgId,
    title: c.title,
    description: [c.item.description, `From the meeting "${note.title}" (${note.meetingDate}):`, `"${c.item.quote}"`].filter(Boolean).join('\n\n').slice(0, 2000),
    assignee: c.name || (c.email ? c.email.split('@')[0] : 'Unassigned'),
    assigneeEmail: c.email,
    priority: c.priority,
    status: 'Backlog',
    xpBounty: XP[c.priority],
    createdAt,
    deadline: c.due ? `${c.due} 18:00:00` : '',
    tags: ['meeting-action', `meeting-note:${note.id}`],
  }));
  const ok = await DataService.upsertTasksBatch(records);
  if (!ok) return fail('db_refused', 'The database did not accept the quests. Nothing was marked as created; try again.');

  const chosenIds = new Set(chosen.map((c) => c.item.id));
  for (const c of chosen) {
    Object.assign(c.item, { title: c.title, assigneeEmail: c.email, assigneeName: c.name, priority: c.priority, dueDate: c.due, decision: 'created', taskId: taskIdFor(note, c.item), edited: edits.has(c.item.id) || undefined });
    if (edits.get(c.item.id)?.assigneeEmail !== undefined && c.email) c.item.ownerMatch = 'exact';
  }
  for (const it of note.items) if (!chosenIds.has(it.id)) it.decision = 'skipped';
  note.createdTaskIds = chosen.map((c) => taskIdFor(note, c.item));
  note.status = 'approved';
  note.approvedBy = actorEmail.toLowerCase();
  note.approvedAt = createdAt;
  note.updatedAt = createdAt;
  saveMeetingNotes();

  await notifyAssignees(note).catch(() => undefined);
  await closeCard(note, `Created ${chosen.length} quest${chosen.length === 1 ? '' : 's'} from "${note.title}".`).catch(() => undefined);
  return { note, created: createdOf(note), skipped: note.items.filter((i) => i.decision === 'skipped').length };
}

function createdOf(note: MeetingNote) {
  return note.items.filter((i) => i.decision === 'created').map((i) => ({ taskId: i.taskId || '', title: i.title, assigneeEmail: i.assigneeEmail }));
}

export async function dismissNote(orgId: string, id: string, actorEmail: string): Promise<MeetingNote | ServiceError> {
  try {
    return await RedisService.withDistributedLock(
      lockFor(id),
      30_000,
      async () => {
        const note = findNote(orgId, id);
        if (!note) return fail('not_found', 'Meeting notes not found.');
        if (note.status === 'dismissed') return note;
        if (note.status === 'approved') return fail('not_open', 'These notes were already approved.');
        if (note.status === 'transcribing' || note.status === 'extracting') return fail('not_ready', 'These notes are still being processed.');
        note.status = 'dismissed';
        note.updatedAt = meetingDeps.now().toISOString();
        note.approvedBy = actorEmail.toLowerCase();
        saveMeetingNotes();
        await closeCard(note, `Dismissed. No quests were created from "${note.title}".`).catch(() => undefined);
        return note;
      },
      15_000
    );
  } catch {
    return fail('busy', 'Another action is in progress. Try again in a moment.');
  }
}

export async function deleteNote(orgId: string, id: string): Promise<true | ServiceError> {
  return withNoteLock(id, async () => {
    const note = findNote(orgId, id);
    if (!note) return fail('not_found', 'Meeting notes not found.');
    if (note.status === 'transcribing' || note.status === 'extracting') return fail('not_ready', 'These notes are still being processed.');
    delete mnState.notes[id];
    saveMeetingNotes();
    return true as const;
  });
}

/* ─── Telling people ─────────────────────────────────────────── */

const MAX_CARD_ITEMS = 8;

function cardBlocks(note: MeetingNote): unknown[] {
  const lines = note.items.slice(0, MAX_CARD_ITEMS).map((i) => {
    const owner = i.assigneeName || (i.ownerHint ? `${i.ownerHint} (which one?)` : 'no owner yet');
    const due = i.dueDate ? `, due ${fmtDay(i.dueDate)}` : '';
    const dup = i.duplicateOf ? ' _(looks like a quest that already exists)_' : '';
    return `• *${slackEscape(i.title)}* – ${slackEscape(owner)}${due}${dup}`;
  });
  const more = note.items.length > MAX_CARD_ITEMS ? `\n…and ${note.items.length - MAX_CARD_ITEMS} more in QuestO.` : '';
  const creatable = note.items.filter((i) => !i.duplicateOf).length;
  return [
    { type: 'section', text: { type: 'mrkdwn', text: `*Action items from "${slackEscape(note.title)}"*\n${note.items.length} found. Nothing is created until you approve.` } },
    { type: 'section', text: { type: 'mrkdwn', text: `${lines.join('\n')}${more}` } },
    {
      type: 'actions',
      block_id: `meetnotes_${note.id}`,
      elements: [
        ...(creatable ? [{ type: 'button', style: 'primary', action_id: 'meetnotes_approve', text: { type: 'plain_text', text: `Create ${creatable} quest${creatable === 1 ? '' : 's'}` }, value: note.id }] : []),
        { type: 'button', action_id: 'meetnotes_review', text: { type: 'plain_text', text: 'Review and edit' }, url: appLink('/app/meetings') },
        { type: 'button', action_id: 'meetnotes_dismiss', text: { type: 'plain_text', text: 'Dismiss' }, value: note.id },
      ],
    },
  ];
}

/** Sends the approval request to whoever created the notes: a Slack card when they are in Slack, otherwise an email. */
export async function sendApprovalRequest(note: MeetingNote): Promise<void> {
  const creator = note.createdBy;
  if (!creator) return;
  const found = note.items.length;
  const headline = found ? `${found} action item${found === 1 ? '' : 's'} found in "${note.title}". Nothing is created until you approve.` : `No action items were found in "${note.title}".`;
  const slackHeadline = found ? `${found} action item${found === 1 ? '' : 's'} found in "${slackEscape(note.title)}". Nothing is created until you approve.` : `No action items were found in "${slackEscape(note.title)}".`;
  const token = slackTokenFor(note.orgId);
  if (token && found) {
    const user = await slackUserFor(note.orgId, creator, token);
    if (user.id) {
      const sent = await dmUser(token, user.id, slackHeadline, cardBlocks(note));
      if (sent.ok && sent.channelId && sent.ts) {
        note.card = { channelId: sent.channelId, ts: sent.ts, slackUserId: user.id };
        note.cardSent = 'slack';
        note.cardError = undefined;
        saveMeetingNotes();
        return;
      }
    }
  }
  const list = note.items.slice(0, 12).map((i) => `- ${i.title}${i.assigneeName ? ` (${i.assigneeName})` : ''}${i.dueDate ? `, due ${fmtDay(i.dueDate)}` : ''}`).join('\n');
  const res = await deliverToPerson(note.orgId, creator, {
    subject: found ? `Approve ${found} action item${found === 1 ? '' : 's'} from ${note.title}` : `No action items found in ${note.title}`,
    text: found ? `${headline}\n\n${list}` : headline,
    slackText: slackHeadline,
    link: { label: 'Review in QuestO', url: appLink('/app/meetings') },
  });
  note.cardSent = res.ok ? (res.via as 'slack' | 'email') : undefined;
  note.cardError = res.ok ? undefined : res.error || 'not_delivered';
  saveMeetingNotes();
}

async function closeCard(note: MeetingNote, text: string): Promise<void> {
  if (!note.card) return;
  const token = slackTokenFor(note.orgId);
  if (!token) return;
  await SlackApi.updateMessage(token, note.card.channelId, note.card.ts, slackEscape(text), [{ type: 'section', text: { type: 'mrkdwn', text: slackEscape(text) } }]);
}

/** Tells each assignee about their new quests once. A retry only reaches people who have not been told yet. */
export async function notifyAssignees(note: MeetingNote): Promise<void> {
  const byPerson = new Map<string, ActionItem[]>();
  for (const it of note.items) {
    if (it.decision !== 'created' || !it.assigneeEmail || it.assigneeEmail === note.approvedBy) continue;
    byPerson.set(it.assigneeEmail, [...(byPerson.get(it.assigneeEmail) || []), it]);
  }
  let failed = 0;
  for (const [email, items] of byPerson) {
    if (note.notified.includes(email)) continue;
    const lines = items.map((i) => `- ${i.title}${i.dueDate ? ` (due ${fmtDay(i.dueDate)})` : ''}`).join('\n');
    const text = `${items.length === 1 ? 'A quest was' : `${items.length} quests were`} assigned to you from the meeting "${note.title}":\n\n${lines}`;
    const slackLines = items.map((i) => `- ${slackEscape(i.title)}${i.dueDate ? ` (due ${fmtDay(i.dueDate)})` : ''}`).join('\n');
    const slackText = `${items.length === 1 ? 'A quest was' : `${items.length} quests were`} assigned to you from the meeting "${slackEscape(note.title)}":\n\n${slackLines}`;
    const res = await deliverToPerson(note.orgId, email, { subject: `New ${items.length === 1 ? 'quest' : 'quests'} from ${note.title}`, text, slackText, link: { label: 'Open quests', url: appLink('/app/tasks') } });
    if (res.ok) note.notified.push(email);
    else failed += 1;
  }
  note.notifyError = failed ? `${failed} ${failed === 1 ? 'person' : 'people'} could not be reached` : undefined;
  saveMeetingNotes();
}

/* ─── Slack buttons ──────────────────────────────────────────── */

/**
 * A press on the approval card. The press counts only when it comes from the person the card was sent to, the note is
 * in this workspace, and that person may still assign tasks.
 */
export async function handleCardAction(opts: { orgId: string; slackUserId: string; actionId: string; value: string; mayAssign: (a: WorkspaceActor) => boolean }): Promise<'approved' | 'dismissed' | 'ignored'> {
  const note = findNote(opts.orgId, opts.value);
  if (!note || !note.card || !opts.slackUserId || note.card.slackUserId !== opts.slackUserId) return 'ignored';
  const actor = await resolveWorkspaceActor(note.orgId, note.createdBy);
  if (!actor || actor.suspended || !opts.mayAssign(actor)) return 'ignored';
  if (opts.actionId === 'meetnotes_approve') {
    const r = await approveNote(note.orgId, note.id, note.createdBy, undefined);
    return isServiceError(r) ? 'ignored' : 'approved';
  }
  if (opts.actionId === 'meetnotes_dismiss') {
    const r = await dismissNote(note.orgId, note.id, note.createdBy);
    return isServiceError(r) ? 'ignored' : 'dismissed';
  }
  return 'ignored';
}

export function startMeetingNotes(): void {
  if (process.env.QUESTO_MEETING_NOTES === 'off') return;
  resumeMeetingNotes();
  void sweepStaleTemp();
  setInterval(() => void sweepStaleTemp(), 3600_000).unref();
}
