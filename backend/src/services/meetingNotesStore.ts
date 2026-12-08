import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Persisted meeting notes: the transcript, the proposed action items and what was approved. */

export type NoteStatus = 'transcribing' | 'extracting' | 'review' | 'approved' | 'dismissed' | 'failed';
export type ItemDecision = 'pending' | 'created' | 'skipped';
export type Confidence = 'high' | 'medium' | 'low';
export type OwnerMatch = 'exact' | 'first-name' | 'speaker' | 'ambiguous' | 'none';
export type PriorityLabel = 'P0 - Blocker' | 'P1 - High' | 'P2 - Medium' | 'P3 - Low';

export interface ActionItem {
  id: string;
  title: string;
  description: string;
  /** Who the transcript said, as spoken ("Sam"). Empty when nobody was named. */
  ownerHint: string;
  /** Resolved against the workspace roster by the server, never taken from the model. */
  assigneeEmail: string;
  assigneeName: string;
  ownerMatch: OwnerMatch;
  /** Roster people the hint could mean, when it is ambiguous. */
  ownerCandidates: Array<{ email: string; name: string }>;
  priority: PriorityLabel;
  /** YYYY-MM-DD, worked out by the server from the words used. Empty when there was no usable date. */
  dueDate: string;
  /** The words used about timing ("by Friday"), so the approver can see where the date came from. */
  dueHint: string;
  /** A verbatim passage of the transcript that contains the commitment. */
  quote: string;
  confidence: Confidence;
  /** An open quest that already covers this, so the item is proposed as a duplicate and starts unchecked. */
  duplicateOf?: { taskId: string; title: string };
  decision: ItemDecision;
  taskId?: string;
  /** Edits made on the approval card. */
  edited?: boolean;
}

export interface NoteCard {
  channelId: string;
  ts: string;
  /** The Slack user the card went to; only they can press its buttons. */
  slackUserId: string;
}

export interface MeetingNote {
  id: string;
  orgId: string;
  title: string;
  meetingId?: string;
  /** YYYY-MM-DD of the meeting, used to turn "by Friday" into a date. */
  meetingDate: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  source: 'audio' | 'transcript' | 'text';
  status: NoteStatus;
  stage?: string;
  error?: string;
  transcript: string;
  transcriptPurged?: boolean;
  transcriptMeta?: { durationSeconds?: number; language?: string; confidence?: number; chunks?: number; uncertain?: number; dropped?: number; hasSpeakers?: boolean };
  attendees: string[];
  summary: string;
  decisions: string[];
  items: ActionItem[];
  /** How the items were found: a model, or the conservative rules used when no AI is configured. */
  extractedBy?: string;
  warnings: string[];
  card?: NoteCard;
  /** How the approval request reached the creator, or why it did not. The note can always be approved in the app. */
  cardSent?: 'slack' | 'email';
  cardError?: string;
  approvedBy?: string;
  approvedAt?: string;
  createdTaskIds: string[];
  /** Recipients already told about created quests, so a retry never repeats a message. */
  notified: string[];
  notifyError?: string;
}

interface PersistedState {
  notes: Record<string, MeetingNote>;
}

const DEFAULT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.questo-meeting-notes.json');
const MAX_NOTES_PER_ORG = 200;
/** Transcripts are everything that was said in a meeting: they are dropped after this long, the proposed items stay. */
export const TRANSCRIPT_RETENTION_DAYS = 90;

function storePath(): string {
  return process.env.QUESTO_MEETING_NOTES_STORE || DEFAULT_PATH;
}

export const mnState: PersistedState = { notes: {} };

const STATUSES = new Set(['transcribing', 'extracting', 'review', 'approved', 'dismissed', 'failed']);

/** Only well-formed notes are kept; a hand-edited or damaged file must not take the server down. */
function usable(id: string, n: unknown): n is MeetingNote {
  const x = n as Partial<MeetingNote> | null;
  return Boolean(
    x && typeof x === 'object' && !Array.isArray(x) && x.id === id && typeof x.orgId === 'string' && x.orgId && typeof x.status === 'string' && STATUSES.has(x.status) &&
      typeof x.createdAt === 'string' && Array.isArray(x.items) && Array.isArray(x.warnings) && Array.isArray(x.attendees) && Array.isArray(x.createdTaskIds) && Array.isArray(x.notified)
  );
}

export function loadMeetingNotes(): void {
  mnState.notes = {};
  const file = storePath();
  try {
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const notes = raw?.notes;
    if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw new Error('unexpected shape');
    for (const [id, n] of Object.entries(notes)) {
      if (usable(id, n)) {
        n.transcript = typeof n.transcript === 'string' ? n.transcript : '';
        mnState.notes[id] = n;
      }
    }
  } catch {
    // Keep the unreadable file for inspection instead of overwriting it with an empty one on the next save.
    try {
      fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      /* nothing to keep */
    }
  }
}

const BUSY = new Set(['transcribing', 'extracting', 'review']);

/** Applies retention and the per-workspace cap, then writes synchronously (temp file then rename) so a reported decision is on disk. */
export function saveMeetingNotes(): void {
  const cutoff = Date.now() - TRANSCRIPT_RETENTION_DAYS * 86_400_000;
  for (const n of Object.values(mnState.notes)) {
    if (n.transcript && Date.parse(n.createdAt) < cutoff && n.status !== 'transcribing' && n.status !== 'extracting') {
      n.transcript = '';
      n.transcriptPurged = true;
    }
  }
  // Each workspace keeps its newest notes; one workspace can never push out another's. Notes still in progress or
  // waiting for a decision are never dropped to make room.
  const byOrg = new Map<string, MeetingNote[]>();
  for (const n of Object.values(mnState.notes)) byOrg.set(n.orgId.toLowerCase(), [...(byOrg.get(n.orgId.toLowerCase()) || []), n]);
  for (const list of byOrg.values()) {
    const done = list.filter((n) => !BUSY.has(n.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const room = Math.max(0, MAX_NOTES_PER_ORG - (list.length - done.length));
    for (const old of done.slice(room)) delete mnState.notes[old.id];
  }
  try {
    const file = storePath();
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(mnState, null, 1), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch {
    /* read-only environment */
  }
}

loadMeetingNotes();

/** Ids come from URLs: only real entries count, never inherited names like "constructor". */
export function noteById(id: string): MeetingNote | undefined {
  return Object.hasOwn(mnState.notes, id) ? mnState.notes[id] : undefined;
}

export function notesOf(orgId: string): MeetingNote[] {
  const low = orgId.toLowerCase();
  return Object.values(mnState.notes)
    .filter((n) => n.orgId.toLowerCase() === low)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function findNote(orgId: string, id: string): MeetingNote | undefined {
  const n = noteById(id);
  return n && n.orgId.toLowerCase() === orgId.toLowerCase() ? n : undefined;
}
