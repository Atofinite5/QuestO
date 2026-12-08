/**
 * Meeting notes to quests: add a recording or transcript, check the action items the AI found against the quotes
 * they came from, fix owners and dates, and only then create the quests.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronUp, FileText, Mic, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { ApiService, MeetingActionItemView, MeetingItemEdit, MeetingNoteView, MeetingNotesCapabilities, MeetingPriority } from '../services/api';
import { QuestoLoader } from './ui/Loading';

const PRIORITIES: MeetingPriority[] = ['P0 - Blocker', 'P1 - High', 'P2 - Medium', 'P3 - Low'];
const BUSY = new Set(['transcribing', 'extracting']);

const fmtDay = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};

const field =
  'w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

const STATUS_TONE: Record<MeetingNoteView['status'], { label: string; tone: string }> = {
  transcribing: { label: 'Transcribing', tone: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
  extracting: { label: 'Finding action items', tone: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
  review: { label: 'Waiting for your approval', tone: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  approved: { label: 'Quests created', tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
  dismissed: { label: 'Dismissed', tone: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400' },
  failed: { label: 'Failed', tone: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' },
};

interface Person {
  name: string;
  email: string;
}

interface Props {
  caps: MeetingNotesCapabilities;
  meetings: Array<{ meetingId: string; title: string; scheduledAt: string }>;
  directory: Person[];
  /** Called after quests are created so the page can refresh. */
  onQuestsCreated?: () => void;
}

type Edits = Record<string, Partial<MeetingItemEdit>>;

export const MeetingNotesPanel: React.FC<Props> = ({ caps, meetings, directory, onQuestsCreated }) => {
  const [notes, setNotes] = useState<MeetingNoteView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<'recording' | 'file' | 'paste'>(caps.audio ? 'recording' : 'paste');
  const [title, setTitle] = useState('');
  const [meetingId, setMeetingId] = useState('');
  const [pasted, setPasted] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const [showQuote, setShowQuote] = useState<Record<string, boolean>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const res = await ApiService.listMeetingNotes();
    if (res.ok && res.data) {
      setNotes(res.data.notes);
      setOpen((prev) => {
        const next = { ...prev };
        for (const n of res.data!.notes) if (n.status === 'review' && next[n.id] === undefined) next[n.id] = true;
        return next;
      });
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const anyBusy = notes.some((n) => BUSY.has(n.status));
  useEffect(() => {
    if (!anyBusy) return;
    const t = setInterval(() => void refresh(), 3000);
    return () => clearInterval(t);
  }, [anyBusy, refresh]);

  const people = useMemo(() => {
    const seen = new Set<string>();
    return directory.filter((p) => {
      const k = p.email.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [directory]);

  const chooseFile = (f: File | null) => {
    setNotice(null);
    if (f && mode === 'recording' && f.size > caps.maxUploadMb * 1024 * 1024) {
      setFile(null);
      setNotice({ tone: 'error', text: `That recording is ${(f.size / 1024 / 1024).toFixed(0)} MB. The limit is ${caps.maxUploadMb} MB.` });
      return;
    }
    setFile(f);
  };

  const canSubmit = !submitting && (mode === 'paste' ? pasted.trim().length >= 20 : Boolean(file));

  const submit = async () => {
    setSubmitting(true);
    setNotice(null);
    try {
      // The meeting date is today where the person is, not in UTC, so "by Friday" is counted from the right day.
      const now = new Date();
      const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const meta = { title: title.trim() || undefined, meetingId: meetingId || undefined, meetingDate: meetingId ? undefined : localToday };
      const res =
        mode === 'recording' && file
          ? await ApiService.createMeetingNoteFromRecording(file, { ...meta })
          : mode === 'file' && file
            ? await ApiService.createMeetingNoteFromText({ text: await file.text(), fileName: file.name, ...meta })
            : await ApiService.createMeetingNoteFromText({ text: pasted, ...meta });
      if (!res.ok) {
        setNotice({ tone: 'error', text: res.message || 'Could not add the meeting notes.' });
        return;
      }
      setNotice({ tone: 'ok', text: mode === 'recording' ? 'Recording received. Transcribing it now; this takes a few minutes for a long call.' : 'Reading the transcript now.' });
      setPasted('');
      setTitle('');
      setMeetingId('');
      setFile(null);
      if (fileInput.current) fileInput.current.value = '';
      await refresh();
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Approval ───────────────────────────────────────────────── */
  const editOf = (noteId: string, item: MeetingActionItemView): Required<Omit<MeetingItemEdit, 'id'>> => {
    const e = edits[noteId]?.[item.id] || {};
    return {
      include: e.include ?? !item.duplicateOf,
      title: e.title ?? item.title,
      assigneeEmail: e.assigneeEmail ?? item.assigneeEmail,
      priority: e.priority ?? item.priority,
      dueDate: e.dueDate ?? item.dueDate,
    };
  };
  const setEdit = (noteId: string, itemId: string, patch: Partial<MeetingItemEdit>) =>
    setEdits((prev) => ({ ...prev, [noteId]: { ...(prev[noteId] || {}), [itemId]: { ...(prev[noteId]?.[itemId] || {}), ...patch } } }));

  const approve = async (note: MeetingNoteView) => {
    // Only what the person changed is sent, so untouched items keep exactly what the server proposed.
    const payload: MeetingItemEdit[] = note.items.map((item) => {
      const e = editOf(note.id, item);
      return {
        id: item.id,
        include: e.include,
        ...(e.title !== item.title ? { title: e.title } : {}),
        ...(e.assigneeEmail !== item.assigneeEmail ? { assigneeEmail: e.assigneeEmail } : {}),
        ...(e.priority !== item.priority ? { priority: e.priority } : {}),
        ...(e.dueDate !== item.dueDate ? { dueDate: e.dueDate } : {}),
      };
    });
    if (!payload.some((p) => p.include)) return;
    if (note.items.some((item) => editOf(note.id, item).include && !editOf(note.id, item).title.trim())) {
      setNotice({ tone: 'error', text: 'Every quest needs a title.' });
      return;
    }
    setBusyNote(note.id);
    setNotice(null);
    const res = await ApiService.approveMeetingNote(note.id, payload);
    setBusyNote(null);
    if (!res.ok || !res.data) {
      setNotice({ tone: 'error', text: res.message || 'Could not create the quests.' });
      return;
    }
    const n = res.data.created.length;
    setNotice({ tone: 'ok', text: `Created ${n} ${n === 1 ? 'quest' : 'quests'}${res.data.skipped ? `, skipped ${res.data.skipped}` : ''}.` });
    await refresh();
    onQuestsCreated?.();
  };

  const act = async (note: MeetingNoteView, what: 'dismiss' | 'retry' | 'delete') => {
    if (what === 'delete' && !window.confirm('Delete these meeting notes? Quests already created are kept.')) return;
    setBusyNote(note.id);
    setNotice(null);
    const res = what === 'dismiss' ? await ApiService.dismissMeetingNote(note.id) : what === 'retry' ? await ApiService.retryMeetingNote(note.id) : await ApiService.deleteMeetingNote(note.id);
    setBusyNote(null);
    if (!res.ok) setNotice({ tone: 'error', text: res.message || 'That did not work.' });
    await refresh();
  };

  const selectedCount = (note: MeetingNoteView) => note.items.filter((i) => editOf(note.id, i).include).length;

  return (
    <section aria-label="Meeting notes to quests" className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">Meeting notes to quests</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
          Add a recording or transcript. QuestO proposes the action items, you check them against what was said, then create the quests.
        </p>
      </div>

      {caps.extraction === 'rules' && (
        <p role="note" className="flex items-start gap-2 text-xs rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 px-3 py-2">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>No AI is connected, so only explicit commitments such as &ldquo;Action: Ann to send the report&rdquo; or &ldquo;Bo will fix it&rdquo; are found.</span>
        </p>
      )}
      {!caps.audio && (
        <p role="note" className="text-xs rounded-lg bg-zinc-50 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300 px-3 py-2">
          Recording upload is unavailable. {caps.audioReason} Paste or upload a transcript instead.
        </p>
      )}

      {/* Add notes */}
      <div className="space-y-3">
        <div role="tablist" aria-label="How to add the notes" className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-700 p-0.5 text-xs">
          {([
            ['recording', 'Recording', Mic],
            ['file', 'Transcript file', FileText],
            ['paste', 'Paste text', Upload],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              disabled={key === 'recording' && !caps.audio}
              onClick={() => {
                setMode(key);
                setFile(null);
                setNotice(null);
                if (fileInput.current) fileInput.current.value = '';
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${mode === key ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-300'}`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs text-zinc-600 dark:text-zinc-300">
            <span className="block mb-1 font-medium">Title</span>
            <input type="text" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="Weekly sync" className={field} />
          </label>
          <label className="block text-xs text-zinc-600 dark:text-zinc-300">
            <span className="block mb-1 font-medium">Meeting (optional)</span>
            <select value={meetingId} onChange={(e) => setMeetingId(e.target.value)} className={field}>
              <option value="">Not linked</option>
              {meetings.map((m) => (
                <option key={m.meetingId} value={m.meetingId}>
                  {m.title} ({m.scheduledAt.slice(0, 10)})
                </option>
              ))}
            </select>
          </label>
        </div>

        {mode === 'paste' ? (
          <label className="block text-xs text-zinc-600 dark:text-zinc-300">
            <span className="block mb-1 font-medium">Transcript</span>
            <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={6} placeholder={'Ann: I\u2019ll look at the retry logic by Friday.\nBo: I can take the runbook.'} className={`${field} resize-y`} />
            <span className="block mt-1 text-[11px] text-zinc-400">Lines that start with a name (&ldquo;Ann: &hellip;&rdquo;) let QuestO tell who said &ldquo;I&rsquo;ll do it&rdquo;.</span>
          </label>
        ) : (
          <label className="block text-xs text-zinc-600 dark:text-zinc-300">
            <span className="block mb-1 font-medium">{mode === 'recording' ? `Recording (up to ${caps.maxUploadMb} MB, ${caps.maxRecordingHours} hours)` : 'Transcript file (.txt, .vtt or .srt)'}</span>
            <input
              ref={fileInput}
              type="file"
              aria-label={mode === 'recording' ? 'Recording file' : 'Transcript file'}
              accept={mode === 'recording' ? 'audio/*,video/mp4,video/webm,.m4a,.mp3,.wav,.ogg,.webm,.mp4' : '.txt,.vtt,.srt,text/plain,text/vtt'}
              onChange={(e) => chooseFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-zinc-600 dark:text-zinc-300 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-zinc-900 file:text-white dark:file:bg-white dark:file:text-zinc-900 file:text-xs file:font-medium file:cursor-pointer"
            />
            {mode === 'recording' && <span className="block mt-1 text-[11px] text-zinc-400">Speaker names are not detected in recordings, so say names out loud (&ldquo;Ann will&hellip;&rdquo;) for owners to be matched.</span>}
          </label>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void submit()}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting && <QuestoLoader size="sm" />}
            {submitting ? (mode === 'recording' ? 'Uploading…' : 'Sending…') : 'Find action items'}
          </button>
          {notice && (
            <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`text-xs ${notice.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {notice.text}
            </p>
          )}
        </div>
      </div>

      {/* Notes */}
      <div className="space-y-3">
        {!loaded && (
          <div className="flex justify-center py-4">
            <QuestoLoader size="sm" />
          </div>
        )}
        {loaded && notes.length === 0 && <p className="text-xs text-zinc-400">No meeting notes yet.</p>}
        {notes.map((note) => {
          const tone = STATUS_TONE[note.status];
          const expanded = open[note.id] ?? false;
          const working = busyNote === note.id;
          return (
            <article key={note.id} aria-label={`Meeting notes: ${note.title}`} className="rounded-xl border border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-3">
                <button type="button" aria-expanded={expanded} onClick={() => setOpen((p) => ({ ...p, [note.id]: !expanded }))} className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer">
                  {expanded ? <ChevronUp className="w-4 h-4 shrink-0 text-zinc-400" /> : <ChevronDown className="w-4 h-4 shrink-0 text-zinc-400" />}
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-zinc-900 dark:text-white truncate">{note.title}</span>
                    <span className="block text-[11px] text-zinc-400">
                      {fmtDay(note.meetingDate)} · {note.source === 'audio' ? 'recording' : 'transcript'}
                      {note.transcriptMeta?.durationSeconds ? ` · ${Math.max(1, Math.round(note.transcriptMeta.durationSeconds / 60))} min` : ''}
                    </span>
                  </span>
                </button>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${tone.tone}`}>{tone.label}</span>
              </div>

              {BUSY.has(note.status) && (
                <div className="flex items-center gap-2 px-4 pb-3 text-xs text-zinc-500" role="status">
                  <QuestoLoader size="sm" />
                  <span>{note.stage || tone.label}</span>
                </div>
              )}

              {note.status === 'failed' && (
                <div className="px-4 pb-3 space-y-2">
                  <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{note.error || 'Something went wrong.'}</p>
                  <div className="flex gap-2">
                    {note.transcriptChars > 0 && (
                      <button type="button" disabled={working} onClick={() => void act(note, 'retry')} className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                        <RefreshCw className="w-3.5 h-3.5" /> Try again
                      </button>
                    )}
                    <button type="button" disabled={working} onClick={() => void act(note, 'delete')} className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </div>
              )}

              {expanded && (note.status === 'review' || note.status === 'approved' || note.status === 'dismissed') && (
                <div className="border-t border-zinc-100 dark:border-zinc-800 px-3 sm:px-4 py-4 space-y-4">
                  {note.summary && <p className="text-xs text-zinc-600 dark:text-zinc-300 break-words">{note.summary}</p>}
                  {note.decisions.length > 0 && (
                    <div className="text-xs text-zinc-600 dark:text-zinc-300 break-words">
                      <p className="font-semibold text-zinc-800 dark:text-zinc-100 mb-1">Decisions</p>
                      <ul className="list-disc pl-4 space-y-0.5">{note.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
                    </div>
                  )}
                  {note.warnings.map((w, i) => (
                    <p key={i} className="flex items-start gap-2 text-xs rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 px-3 py-2">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span className="min-w-0 break-words">{w}</span>
                    </p>
                  ))}
                  {note.cardError && note.status === 'review' && <p className="text-[11px] text-zinc-400">The approval request could not be sent to you in Slack or email. You can approve it here.</p>}
                  {note.cardSent && note.status === 'review' && <p className="text-[11px] text-zinc-400">An approval request was also sent to you by {note.cardSent}.</p>}

                  {note.items.length === 0 ? (
                    <p className="text-xs text-zinc-500">No action items were found in this meeting.</p>
                  ) : (
                    <ul className="space-y-3">
                      {note.items.map((item) => {
                        const e = editOf(note.id, item);
                        const reviewing = note.status === 'review';
                        const unsure = item.ownerMatch === 'ambiguous' || item.ownerMatch === 'none';
                        return (
                          <li key={item.id} className={`rounded-lg border p-3 space-y-2 ${e.include || !reviewing ? 'border-zinc-200 dark:border-zinc-700' : 'border-dashed border-zinc-200 dark:border-zinc-800 opacity-70'}`}>
                            <div className="flex items-start gap-2">
                              {reviewing ? (
                                <input type="checkbox" aria-label={`Create a quest for ${item.title}`} checked={e.include} onChange={(ev) => setEdit(note.id, item.id, { include: ev.target.checked })} className="mt-1.5 shrink-0 cursor-pointer" />
                              ) : (
                                <span className={`mt-1 shrink-0 w-4 h-4 rounded-full inline-flex items-center justify-center ${item.decision === 'created' ? 'bg-emerald-500 text-white' : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-500'}`} aria-label={item.decision === 'created' ? 'Created' : 'Skipped'}>
                                  {item.decision === 'created' ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                                </span>
                              )}
                              <div className="min-w-0 flex-1 space-y-2">
                                {reviewing ? (
                                  <input type="text" aria-label="Quest title" value={e.title} maxLength={160} onChange={(ev) => setEdit(note.id, item.id, { title: ev.target.value })} className={`${field} font-medium`} />
                                ) : (
                                  <p className="text-xs font-medium text-zinc-900 dark:text-white break-words">{item.title}</p>
                                )}
                                <div className="flex flex-wrap gap-1.5">
                                  {item.duplicateOf && <span className="px-2 py-0.5 rounded-full text-[11px] max-w-full break-words bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Looks like {item.duplicateOf.taskId}: {item.duplicateOf.title}</span>}
                                  {item.ownerMatch === 'ambiguous' && <span className="px-2 py-0.5 rounded-full text-[11px] max-w-full break-words bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Which {item.ownerHint}? {item.ownerCandidates.map((c) => c.name).join(' or ')}</span>}
                                  {item.ownerMatch === 'none' && <span className="px-2 py-0.5 rounded-full text-[11px] max-w-full break-words bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{item.ownerHint ? `${item.ownerHint} is not on the team` : 'No owner named'}</span>}
                                  {item.confidence === 'low' && <span className="px-2 py-0.5 rounded-full text-[11px] bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">Low confidence</span>}
                                </div>
                                {reviewing ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <label className="text-[11px] text-zinc-500">
                                      <span className="block mb-0.5">Owner{unsure && e.assigneeEmail === '' ? ' (choose)' : ''}</span>
                                      <select aria-label="Owner" value={e.assigneeEmail} onChange={(ev) => setEdit(note.id, item.id, { assigneeEmail: ev.target.value })} className={field}>
                                        <option value="">Unassigned</option>
                                        {people.map((p) => (
                                          <option key={p.email} value={p.email}>{p.name}</option>
                                        ))}
                                      </select>
                                    </label>
                                    <label className="text-[11px] text-zinc-500">
                                      <span className="block mb-0.5">Priority</span>
                                      <select aria-label="Priority" value={e.priority} onChange={(ev) => setEdit(note.id, item.id, { priority: ev.target.value as MeetingPriority })} className={field}>
                                        {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                                      </select>
                                    </label>
                                    <label className="text-[11px] text-zinc-500">
                                      <span className="block mb-0.5">Due{item.dueHint ? ` (said: ${item.dueHint})` : ''}</span>
                                      <input type="date" aria-label="Due date" value={e.dueDate} onChange={(ev) => setEdit(note.id, item.id, { dueDate: ev.target.value })} className={field} />
                                    </label>
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-zinc-500">
                                    {item.assigneeName || 'Unassigned'} · {item.priority}{item.dueDate ? ` · due ${fmtDay(item.dueDate)}` : ''}{item.taskId ? ` · ${item.taskId}` : ''}
                                  </p>
                                )}
                                <div>
                                  <button type="button" onClick={() => setShowQuote((p) => ({ ...p, [`${note.id}:${item.id}`]: !p[`${note.id}:${item.id}`] }))} className="text-[11px] text-indigo-600 dark:text-indigo-400 cursor-pointer">
                                    {showQuote[`${note.id}:${item.id}`] ? 'Hide what was said' : 'What was said'}
                                  </button>
                                  {showQuote[`${note.id}:${item.id}`] && <blockquote className="mt-1 break-words border-l-2 border-zinc-300 dark:border-zinc-600 pl-3 text-xs italic text-zinc-600 dark:text-zinc-300">&ldquo;{item.quote}&rdquo;</blockquote>}
                                </div>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {note.status === 'review' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={working || selectedCount(note) === 0}
                        onClick={() => void approve(note)}
                        className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {working && <QuestoLoader size="sm" />}
                        Create {selectedCount(note)} {selectedCount(note) === 1 ? 'quest' : 'quests'}
                      </button>
                      <button type="button" disabled={working} onClick={() => void act(note, 'dismiss')} className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer disabled:opacity-50">
                        Dismiss
                      </button>
                      <span className="text-[11px] text-zinc-400">Nothing is created until you press Create.</span>
                    </div>
                  )}
                  {note.status === 'approved' && (
                    <p className="text-[11px] text-zinc-400">
                      Approved by {note.approvedBy}. {note.notifyError ? `${note.notifyError}. ` : ''}
                      {note.notifyError && (
                        <button type="button" onClick={() => void act(note, 'retry')} className="text-indigo-600 dark:text-indigo-400 cursor-pointer">Send the notices again</button>
                      )}
                    </p>
                  )}
                  {(note.status === 'dismissed' || note.status === 'approved') && (
                    <button type="button" disabled={working} onClick={() => void act(note, 'delete')} className="text-[11px] text-zinc-500 inline-flex items-center gap-1 cursor-pointer">
                      <Trash2 className="w-3 h-3" /> Delete these notes
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
