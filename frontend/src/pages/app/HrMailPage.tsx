import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Database, Inbox, Loader2, Paperclip, RefreshCw, Reply, Send, ShieldCheck, Sparkles, Undo2, X,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { VoiceMicButton } from '../../components/ui/VoiceMicButton';
import { ApiService } from '../../services/api';
import type { TeamMember } from '../../types';
import type { GroundedMail, HrMailAttachment, HrReceivedMail, HrSentMail } from '../../types/company';

const MAX_FILES = 8;
const MAX_BYTES = 15 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || '').replace(/^data:[^;]*;base64,/, ''));
    r.onerror = () => reject(new Error(`Could not read ${file.name}`));
    r.readAsDataURL(file);
  });
}

/** Address field with chips and suggestions from the workspace directory. */
function RecipientField({
  label, value, onChange, directory, autoFocus,
}: { label: string; value: string[]; onChange: (v: string[]) => void; directory: TeamMember[]; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const suggestions = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    return directory
      .filter((m) => !value.includes(m.email.toLowerCase()) && (m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [text, directory, value]);

  const commit = (raw: string) => {
    const parts = raw.split(/[,;\s]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
    const next = [...value];
    for (const p of parts) if (EMAIL_RE.test(p) && !next.includes(p)) next.push(p);
    onChange(next);
    setText('');
  };

  return (
    <div className="relative flex items-start gap-2 px-4 py-2 border-b border-zinc-100 dark:border-zinc-800">
      <span className="text-[12px] text-zinc-500 w-10 shrink-0 pt-1">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
        {value.map((e) => {
          const person = directory.find((m) => m.email.toLowerCase() === e);
          return (
            <span key={e} className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-[12px] text-zinc-800 dark:text-zinc-100" title={e}>
              {person ? person.name : e}
              <button type="button" aria-label={`Remove ${e}`} onClick={() => onChange(value.filter((x) => x !== e))} className="p-0.5 rounded-full hover:bg-zinc-200 dark:hover:bg-zinc-700">
                <X className="w-3 h-3" />
              </button>
            </span>
          );
        })}
        <input
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => { setText(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (['Enter', ',', ';', 'Tab'].includes(e.key) && text.trim()) { e.preventDefault(); commit(text); }
            if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => { window.setTimeout(() => setOpen(false), 150); if (text.trim()) commit(text); }}
          placeholder={value.length ? '' : 'Name or email'}
          className="flex-1 min-w-[160px] bg-transparent text-[13px] text-zinc-900 dark:text-zinc-100 outline-none py-1"
        />
      </div>
      {open && suggestions.length > 0 && (
        <div className="absolute left-16 top-full z-20 mt-1 w-80 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg py-1">
          {suggestions.map((m) => (
            <button
              key={m.email}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); onChange([...value, m.email.toLowerCase()]); setText(''); }}
              className="w-full text-left px-3 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <div className="text-[12px] font-medium text-zinc-900 dark:text-zinc-100">{m.name} <span className="text-zinc-400 font-normal">· {m.role}</span></div>
              <div className="text-[11px] text-zinc-500">{m.email}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const KIND_LABEL: Record<GroundedMail['sources'][number]['kind'], string> = {
  task: 'Task', standup: 'Standup', meeting: 'Meeting', leave: 'Leave', activity: 'GitHub/Slack', snapshot: 'Workspace totals', person: 'Person summary',
};

/** What a grounded draft is based on: each source with the sentences that cite it, plus what was removed or not found. */
function EvidencePanel({ mail, onClose }: { mail: GroundedMail; onClose: () => void }) {
  const [open, setOpen] = useState(true);
  const cites = (ref: string) => mail.citations.filter((c) => c.refs.includes(ref)).map((c) => c.sentence);
  return (
    <div className="mx-4 mb-3 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/5 text-[12px]">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 text-left text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Every detail checked against QuestO records: {mail.sources.length} source{mail.sources.length === 1 ? '' : 's'} used
            {mail.period ? ` · period: ${mail.period.label} (${mail.period.from} to ${mail.period.to})` : ''}
            {mail.removed.length ? ` · ${mail.removed.length} unsupported sentence${mail.removed.length === 1 ? '' : 's'} removed` : ''}
          </span>
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
        <button type="button" aria-label="Hide evidence" onClick={onClose} className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {open && (
        <div className="px-3 pb-3 space-y-2.5">
          {mail.missing.length > 0 && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-500/10 px-2.5 py-1.5 text-amber-900 dark:text-amber-200">
              <span className="font-medium">Not recorded in QuestO yet:</span> {mail.missing.join(' · ')}
            </div>
          )}
          {mail.removed.map((r) => (
            <div key={r.sentence} className="rounded-lg bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1.5 text-rose-900 dark:text-rose-200">
              <span className="font-medium">Removed</span> (no record of {r.claims.join(', ')}): <span className="line-through opacity-80">{r.sentence}</span>
            </div>
          ))}
          {mail.review.length > 0 && (
            <div className="rounded-lg bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1.5 text-zinc-700 dark:text-zinc-200">
              <span className="font-medium">Check these names, which appear in no record:</span> {mail.review.join(', ')}
            </div>
          )}
          {mail.sources.length === 0 ? (
            <p className="text-zinc-600 dark:text-zinc-300">The email uses only what you dictated; no workspace record was needed.</p>
          ) : (
            <ul className="space-y-1.5">
              {mail.sources.map((src) => (
                <li key={src.ref} className="rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <Database className="w-3 h-3" /> {KIND_LABEL[src.kind]}
                    {src.url && (
                      <a href={src.url} target="_blank" rel="noreferrer" className="ml-auto text-indigo-600 dark:text-indigo-400 hover:underline">open</a>
                    )}
                  </div>
                  <p className="text-zinc-800 dark:text-zinc-100 whitespace-pre-wrap leading-5">{src.text}</p>
                  {cites(src.ref).length > 0 && (
                    <p className="mt-1 text-[11px] text-emerald-800 dark:text-emerald-300">Supports: {cites(src.ref).map((c) => `“${c}”`).join(' ')}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export const HrMailPage: React.FC = () => {
  const [directory, setDirectory] = useState<TeamMember[]>([]);
  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCopies, setShowCopies] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<HrMailAttachment[]>([]);
  const [polishing, setPolishing] = useState(false);
  const [composing, setComposing] = useState(false);
  const [grounded, setGrounded] = useState<GroundedMail | null>(null);
  const [sending, setSending] = useState(false);
  const [notes, setNotes] = useState<string[] | null>(null);
  const [undo, setUndo] = useState<{ subject: string; body: string } | null>(null);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [sent, setSent] = useState<HrSentMail[]>([]);
  const [inbox, setInbox] = useState<HrReceivedMail[]>([]);
  const [inboxAddress, setInboxAddress] = useState('');
  const [inboxUnread, setInboxUnread] = useState(0);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [inboxBodies, setInboxBodies] = useState<Record<string, string>>({});
  const [loadingBodyUid, setLoadingBodyUid] = useState<string | null>(null);
  const [mailTab, setMailTab] = useState<'received' | 'sent'>('received');
  const [mailer, setMailer] = useState<{ configured: boolean; provider: string; sender: string } | undefined>();
  const [openId, setOpenId] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refreshSent = async () => {
    const r = await ApiService.getHrSentMail();
    setSent(r.items);
    setMailer(r.mailer);
  };

  const refreshInbox = async () => {
    setInboxLoading(true);
    setInboxError(null);
    try {
      const r = await ApiService.getHrInboxMail(30);
      setInbox(r.items);
      setInboxAddress(r.address);
      setInboxUnread(r.unreadCount);
      if (r.error) setInboxError(r.error);
    } finally {
      setInboxLoading(false);
    }
  };

  const toggleReceived = async (uid: string) => {
    if (openId === `in:${uid}`) {
      setOpenId(null);
      return;
    }
    setOpenId(`in:${uid}`);
    if (inboxBodies[uid] !== undefined) return;
    setLoadingBodyUid(uid);
    try {
      const { text } = await ApiService.getHrInboxMessageBody(uid);
      setInboxBodies((prev) => ({ ...prev, [uid]: text || '(Empty message)' }));
    } catch (err) {
      setInboxBodies((prev) => ({
        ...prev,
        [uid]: err instanceof Error ? err.message : 'Could not load message body.',
      }));
    } finally {
      setLoadingBodyUid((curr) => (curr === uid ? null : curr));
    }
  };

  const startReply = (m: HrReceivedMail) => {
    const addr = m.from.trim().toLowerCase();
    if (EMAIL_RE.test(addr)) setTo([addr]);
    setSubject(m.subject.toLowerCase().startsWith('re:') ? m.subject : `Re: ${m.subject}`);
    setBanner({ tone: 'ok', text: `Replying to ${m.fromName || m.from}.` });
  };

  useEffect(() => {
    void ApiService.getTeam().then(setDirectory);
    void refreshSent();
    void refreshInbox();
  }, []);

  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const recipientName = useMemo(() => {
    if (to.length !== 1) return to.length > 1 ? 'All' : '';
    const person = directory.find((m) => m.email.toLowerCase() === to[0]);
    return person ? person.name.split(' ')[0] : '';
  }, [to, directory]);

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    let bytes = totalBytes;
    for (const file of Array.from(list)) {
      if (next.length >= MAX_FILES) { setBanner({ tone: 'error', text: `At most ${MAX_FILES} attachments.` }); break; }
      if (bytes + file.size > MAX_BYTES) { setBanner({ tone: 'error', text: 'Attachments can add up to 15 MB.' }); break; }
      try {
        next.push({ filename: file.name, contentType: file.type || 'application/octet-stream', size: file.size, data: await readAsBase64(file) });
        bytes += file.size;
      } catch (err) {
        setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Could not read the file.' });
      }
    }
    setFiles(next);
    if (fileInput.current) fileInput.current.value = '';
  };

  const polish = async () => {
    if (!body.trim()) { setBanner({ tone: 'error', text: 'Write or dictate the message first.' }); return; }
    setPolishing(true);
    setBanner(null);
    try {
      const r = await ApiService.polishHrMail({ draft: body, subject, recipientName });
      setUndo({ subject, body });
      setSubject(r.subject);
      setBody(r.body);
      setNotes(r.notes.length ? r.notes : ['Tidied tone and wording']);
      setGrounded(null);
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Could not rewrite the email.' });
    } finally {
      setPolishing(false);
    }
  };

  const compose = async () => {
    if (!body.trim()) { setBanner({ tone: 'error', text: 'Dictate or type what the email should cover first, e.g. "update Anita on the payment work this week".' }); return; }
    setComposing(true);
    setBanner(null);
    try {
      const r = await ApiService.composeHrMail({ draft: body, subject, to });
      setUndo({ subject, body });
      setSubject(r.subject);
      setBody(r.body);
      setGrounded(r);
      setNotes(r.notes.length ? r.notes : ['Drafted from your words and QuestO records']);
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Could not draft the email.' });
    } finally {
      setComposing(false);
    }
  };

  const send = async () => {
    if (to.length === 0) { setBanner({ tone: 'error', text: 'Add at least one recipient.' }); return; }
    if (!subject.trim()) { setBanner({ tone: 'error', text: 'Add a subject, or use Make professional to write one.' }); return; }
    setSending(true);
    setBanner(null);
    try {
      await ApiService.sendHrMail({ to, cc, bcc, subject, body, attachments: files.map(({ filename, contentType, data }) => ({ filename, contentType, data })) });
      setBanner({ tone: 'ok', text: `Sent to ${[...to, ...cc, ...bcc].length} recipient${[...to, ...cc, ...bcc].length === 1 ? '' : 's'}.` });
      setTo([]); setCc([]); setBcc([]); setSubject(''); setBody(''); setFiles([]); setNotes(null); setUndo(null); setGrounded(null);
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'The email was not sent.' });
    } finally {
      setSending(false);
      void refreshSent();
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mail"
        subtitle="Write or dictate. Make professional fixes tone and wording. Draft from QuestO data writes the email from your words plus your workspace's tasks, standups, meetings and activity, and states nothing those records don't support."
      />

      {mailer && !mailer.configured && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30 px-4 py-3 text-[13px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> Mail is not configured on the server. Connect SMTP in Settings to send.
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 items-start">
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-visible">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-800">
            <span className="text-[13px] font-semibold text-zinc-950 dark:text-white">New message</span>
            <button type="button" onClick={() => setShowCopies((v) => !v)} className="text-[12px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
              {showCopies ? 'Hide Cc/Bcc' : 'Cc / Bcc'}
            </button>
          </div>
          <RecipientField label="To" value={to} onChange={setTo} directory={directory} autoFocus />
          {showCopies && (
            <>
              <RecipientField label="Cc" value={cc} onChange={setCc} directory={directory} />
              <RecipientField label="Bcc" value={bcc} onChange={setBcc} directory={directory} />
            </>
          )}
          <div className="flex items-center gap-2 px-4 py-2 border-b border-zinc-100 dark:border-zinc-800">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject (leave empty to generate it)"
              className="flex-1 bg-transparent text-[13px] text-zinc-900 dark:text-zinc-100 outline-none py-1"
            />
            <VoiceMicButton size="xs" promptHint="Email subject line" onTranscript={(t) => setSubject((s) => (s ? `${s} ${t}` : t))} />
          </div>
          <div className="px-4 pt-3">
            <textarea
              value={body}
              onChange={(e) => { setBody(e.target.value); setNotes(null); setGrounded(null); }}
              rows={14}
              placeholder="Type or press Dictate and speak naturally, e.g. “Tell Anita where the payment gateway work stands this week and what is blocking Ravi.” Then use Draft from QuestO data or Make professional."
              className="w-full resize-y bg-transparent text-[13px] leading-6 text-zinc-900 dark:text-zinc-100 outline-none"
            />
          </div>

          {notes && (
            <div className="mx-4 mb-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 px-3 py-2 text-[12px] text-indigo-900 dark:text-indigo-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>Rewritten: {notes.join(' · ')}. Read it through before sending.</span>
              </div>
              {undo && (
                <button type="button" onClick={() => { setSubject(undo.subject); setBody(undo.body); setUndo(null); setNotes(null); setGrounded(null); }} className="inline-flex items-center gap-1 shrink-0 font-medium hover:underline">
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </button>
              )}
            </div>
          )}

          {grounded && <EvidencePanel mail={grounded} onClose={() => setGrounded(null)} />}

          {files.length > 0 && (
            <div className="flex flex-wrap gap-2 px-4 pb-3">
              {files.map((f) => (
                <span key={f.filename + f.size} className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[12px] text-zinc-700 dark:text-zinc-200">
                  <Paperclip className="w-3 h-3 text-zinc-400" />
                  {f.filename} <span className="text-zinc-400">{kb(f.size)}</span>
                  <button type="button" aria-label={`Remove ${f.filename}`} onClick={() => setFiles(files.filter((x) => x !== f))} className="p-0.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {banner && (
            <div className={`mx-4 mb-3 rounded-xl px-3 py-2 text-[12px] flex items-center gap-2 ${banner.tone === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200'}`}>
              {banner.tone === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {banner.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-zinc-100 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => void send()}
              disabled={sending || polishing || composing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 text-[13px] font-semibold disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send
            </button>
            <button
              type="button"
              onClick={() => void polish()}
              disabled={polishing || sending || composing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300 text-[13px] font-medium hover:bg-indigo-50 dark:hover:bg-indigo-500/10 disabled:opacity-50"
            >
              {polishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Make professional
            </button>
            <button
              type="button"
              onClick={() => void compose()}
              disabled={composing || polishing || sending}
              title="Writes the email from your words plus this workspace's records, and removes anything those records don't support"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[13px] font-medium hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-50"
            >
              {composing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />} Draft from QuestO data
            </button>
            <VoiceMicButton size="sm" label="Dictate" onTranscript={(t) => { setBody((b) => (b ? `${b.trimEnd()} ${t}` : t)); setNotes(null); setGrounded(null); }} />
            <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-zinc-600 dark:text-zinc-300 text-[13px] hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <Paperclip className="w-4 h-4" /> Attach
            </button>
            <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />
            <span className="ml-auto text-[11px] text-zinc-400">
              {mailer?.configured ? `From ${mailer.sender} · replies come to you` : ''}
              {files.length ? ` · ${kb(totalBytes)} attached` : ''}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => { setMailTab('received'); setOpenId(null); }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors ${
                  mailTab === 'received'
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                    : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Inbox className="w-3.5 h-3.5" />
                Received
                <span className={`text-[11px] ${mailTab === 'received' ? 'opacity-80' : 'text-zinc-400'}`}>
                  {inbox.length}
                </span>
                {inboxUnread > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title={`${inboxUnread} unread`} />
                )}
              </button>
              <button
                type="button"
                onClick={() => { setMailTab('sent'); setOpenId(null); }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors ${
                  mailTab === 'sent'
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                    : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                Sent
                <span className={`text-[11px] ${mailTab === 'sent' ? 'opacity-80' : 'text-zinc-400'}`}>
                  {sent.length}
                </span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => { void refreshInbox(); void refreshSent(); }}
              disabled={inboxLoading}
              title={inboxAddress ? `Refresh ${inboxAddress}` : 'Refresh mail'}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${inboxLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {mailTab === 'received' ? (
            inboxLoading && inbox.length === 0 ? (
              <div className="px-4 py-6 flex items-center gap-2 text-[12px] text-zinc-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading inbox…
              </div>
            ) : inboxError ? (
              <p className="px-4 py-6 text-[12px] text-rose-700 dark:text-rose-300">{inboxError}</p>
            ) : inbox.length === 0 ? (
              <p className="px-4 py-6 text-[12px] text-zinc-500">
                No received emails in {inboxAddress || 'the inbox'} yet.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[640px] overflow-y-auto">
                {inbox.map((m) => {
                  const key = `in:${m.uid}`;
                  const isOpen = openId === key;
                  return (
                    <li key={m.uid}>
                      <button
                        type="button"
                        onClick={() => void toggleReceived(m.uid)}
                        className="w-full text-left px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[13px] truncate ${m.unseen ? 'font-semibold text-zinc-950 dark:text-white' : 'font-medium text-zinc-900 dark:text-zinc-100'}`}>
                            {m.subject}
                          </span>
                          <span className="text-[11px] text-zinc-400 shrink-0">
                            {m.date ? new Date(m.date).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-[11px] text-zinc-500 truncate">
                            From {m.fromName ? `${m.fromName} <${m.from}>` : m.from}
                            {m.attachmentsCount ? ` · ${m.attachmentsCount} file${m.attachmentsCount === 1 ? '' : 's'}` : ''}
                          </span>
                          <span className="text-zinc-400 shrink-0">
                            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </span>
                        </div>
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-3 text-[12px] text-zinc-700 dark:text-zinc-200 space-y-2">
                          {loadingBodyUid === m.uid ? (
                            <div className="flex items-center gap-1.5 text-zinc-500">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading message…
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap leading-5 break-words">{inboxBodies[m.uid] || ''}</p>
                          )}
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] text-zinc-400 truncate">
                              To {m.to.join(', ') || inboxAddress}
                            </span>
                            <button
                              type="button"
                              onClick={() => startReply(m)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                            >
                              <Reply className="w-3 h-3" /> Reply
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          ) : sent.length === 0 ? (
            <p className="px-4 py-6 text-[12px] text-zinc-500">Emails you send from here appear in this list.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[640px] overflow-y-auto">
              {sent.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => setOpenId(openId === m.id ? null : m.id)} className="w-full text-left px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100 truncate">{m.subject}</span>
                      <span className="text-[11px] text-zinc-400 shrink-0">{new Date(m.sentAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <span className="text-[11px] text-zinc-500 truncate">To {m.to.join(', ')}{m.cc.length ? ` · Cc ${m.cc.length}` : ''}{m.attachments.length ? ` · ${m.attachments.length} file${m.attachments.length === 1 ? '' : 's'}` : ''}</span>
                      {m.status === 'failed' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 dark:text-rose-300 shrink-0"><AlertTriangle className="w-3 h-3" />Failed</span>
                      ) : (
                        <span className="text-zinc-400 shrink-0">{openId === m.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}</span>
                      )}
                    </div>
                  </button>
                  {openId === m.id && (
                    <div className="px-4 pb-3 text-[12px] text-zinc-700 dark:text-zinc-200 space-y-2">
                      {m.error && <p className="text-rose-700 dark:text-rose-300">{m.error}</p>}
                      <p className="whitespace-pre-wrap leading-5">{m.body}</p>
                      {m.attachments.length > 0 && (
                        <p className="text-[11px] text-zinc-500">Attachments: {m.attachments.map((a) => `${a.filename} (${kb(a.size)})`).join(', ')}</p>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
