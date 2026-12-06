import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Database, ExternalLink, Inbox, Loader2, Paperclip, RefreshCw, Reply, Send, ShieldCheck, Sparkles, Undo2, X,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { QuestoLoader } from '../../components/ui/Loading';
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

function buildSafeEmailSrcDoc(rawHtml: string): string {
  const cleaned = rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, 'blocked:');

  const headInject = `<base target="_blank" rel="noopener noreferrer" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #18181b;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    font-size: 14px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  body { padding: 20px; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
  a { color: #4f46e5; }
</style>`;

  if (/<head[\s>]/i.test(cleaned)) {
    return cleaned.replace(/<head([^>]*)>/i, `<head$1>${headInject}`);
  }
  return `<!doctype html><html><head><meta charset="utf-8" />${headInject}</head><body>${cleaned}</body></html>`;
}

function formatDisplayUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const shortPath = u.pathname && u.pathname !== '/' ? u.pathname : '';
    const combined = `${u.hostname}${shortPath}`;
    return combined.length > 48 ? `${combined.slice(0, 45)}…` : combined;
  } catch {
    return rawUrl.length > 52 ? `${rawUrl.slice(0, 49)}…` : rawUrl;
  }
}

function htmlToReadableText(html: string): string {
  return html
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function FormattedEmailText({ text }: { text: string }) {
  const lines = (text || '').split(/\r?\n/);
  const tokenRe = /(https?:\/\/[^\s)<>\]"']+)/g;

  return (
    <div className="space-y-1.5 text-[13.5px] leading-6 text-zinc-700 dark:text-zinc-200 break-words">
      {lines.map((line, lineIdx) => {
        if (!line.trim()) {
          return <div key={lineIdx} className="h-2.5" />;
        }
        const parts = line.split(tokenRe);
        return (
          <p key={lineIdx} className="min-w-0">
            {parts.map((part, idx) => {
              if (/^https?:\/\//i.test(part)) {
                const cleanUrl = part.replace(/[.,;!?]+$/, '');
                const trailing = part.slice(cleanUrl.length);
                return (
                  <React.Fragment key={idx}>
                    <a
                      href={cleanUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={cleanUrl}
                      className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-medium break-all"
                    >
                      <span>{formatDisplayUrl(cleanUrl)}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 inline" />
                    </a>
                    {trailing}
                  </React.Fragment>
                );
              }
              return <React.Fragment key={idx}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

type CachedInboxBody = { text: string; html?: string; error?: string };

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
  const [inboxBodies, setInboxBodies] = useState<Record<string, CachedInboxBody>>({});
  const [loadingBodyUid, setLoadingBodyUid] = useState<string | null>(null);
  const [mailTab, setMailTab] = useState<'received' | 'sent'>('received');
  const [mailer, setMailer] = useState<{ configured: boolean; provider: string; sender: string } | undefined>();
  const [selectedMail, setSelectedMail] = useState<{ kind: 'received'; uid: string } | { kind: 'sent'; id: string } | null>(null);
  const [viewerMode, setViewerMode] = useState<'html' | 'text'>('html');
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

  const openReceivedMail = async (uid: string) => {
    setSelectedMail({ kind: 'received', uid });
    setViewerMode('html');
    const cached = inboxBodies[uid];
    if (cached && !cached.error) return;
    setLoadingBodyUid(uid);
    try {
      const { text, html } = await ApiService.getHrInboxMessageBody(uid);
      setInboxBodies((prev) => ({
        ...prev,
        [uid]: { text: text || '(Empty message)', html },
      }));
    } catch (err) {
      setInboxBodies((prev) => ({
        ...prev,
        [uid]: {
          text: '',
          error: err instanceof Error ? err.message : 'Could not load message body.',
        },
      }));
    } finally {
      setLoadingBodyUid((curr) => (curr === uid ? null : curr));
    }
  };

  const openSentMail = (id: string) => {
    setSelectedMail({ kind: 'sent', id });
    setViewerMode('text');
  };

  const startReply = (m: HrReceivedMail) => {
    const rawFrom = m.from.trim();
    const angleMatch = rawFrom.match(/<([^>\s]+@[^>\s]+)>/);
    const addr = (angleMatch ? angleMatch[1] : rawFrom).trim().toLowerCase();
    setTo(EMAIL_RE.test(addr) ? [addr] : []);
    setCc([]);
    setBcc([]);
    setBody('');
    setFiles([]);
    setNotes(null);
    setUndo(null);
    setGrounded(null);
    setSubject(m.subject.toLowerCase().startsWith('re:') ? m.subject : `Re: ${m.subject}`);
    setSelectedMail(null);
    setBanner({ tone: 'ok', text: `Replying to ${m.fromName || m.from}.` });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!selectedMail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedMail(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedMail]);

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

        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => { setMailTab('received'); setSelectedMail(null); }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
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
                onClick={() => { setMailTab('sent'); setSelectedMail(null); }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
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
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${inboxLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {mailTab === 'received' ? (
            inboxLoading && inbox.length === 0 ? (
              <div className="px-4 py-10 flex flex-col items-center justify-center gap-2.5 text-[12px] text-zinc-500">
                <QuestoLoader size="lg" />
                <span>Loading inbox…</span>
              </div>
            ) : inboxError ? (
              <p className="px-4 py-6 text-[12px] text-rose-700 dark:text-rose-300">{inboxError}</p>
            ) : inbox.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12px] text-zinc-500">
                No received emails in {inboxAddress || 'the inbox'} yet.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[640px] overflow-y-auto">
                {inbox.map((m) => {
                  const isActive = selectedMail?.kind === 'received' && selectedMail.uid === m.uid;
                  const senderLabel = m.fromName || m.from || 'Unknown';
                  const initial = senderLabel.trim().charAt(0).toUpperCase() || '?';
                  return (
                    <li key={m.uid}>
                      <button
                        type="button"
                        onClick={() => void openReceivedMail(m.uid)}
                        className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-indigo-50/75 dark:bg-indigo-500/10'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5 ${
                          m.unseen
                            ? 'bg-indigo-600 text-white'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                        }`}>
                          {initial}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[13px] truncate ${m.unseen ? 'font-semibold text-zinc-950 dark:text-white' : 'font-medium text-zinc-900 dark:text-zinc-100'}`}>
                              {m.subject}
                            </span>
                            <span className="text-[11px] text-zinc-400 shrink-0 tabular-nums">
                              {m.date ? new Date(m.date).toLocaleString([], { month: 'short', day: 'numeric' }) : ''}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <span className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                              {m.fromName ? `${m.fromName} · ${m.from}` : m.from}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {m.attachmentsCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] text-zinc-500 font-medium">
                                  <Paperclip className="w-2.5 h-2.5" /> {m.attachmentsCount}
                                </span>
                              )}
                              {m.unseen && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />}
                            </div>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : sent.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-zinc-500">Emails you send from here appear in this list.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[640px] overflow-y-auto">
              {sent.map((m) => {
                const isActive = selectedMail?.kind === 'sent' && selectedMail.id === m.id;
                const recipientLabel = m.to[0] || 'Recipient';
                const initial = recipientLabel.trim().charAt(0).toUpperCase() || '?';
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      onClick={() => openSentMail(m.id)}
                      className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-indigo-50/75 dark:bg-indigo-500/10'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5">
                        {initial}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100 truncate">{m.subject}</span>
                          <span className="text-[11px] text-zinc-400 shrink-0 tabular-nums">
                            {new Date(m.sentAt).toLocaleString([], { month: 'short', day: 'numeric' })}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                            To {m.to.join(', ')}{m.cc.length ? ` · Cc ${m.cc.length}` : ''}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {m.attachments.length > 0 && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] text-zinc-500 font-medium">
                                <Paperclip className="w-2.5 h-2.5" /> {m.attachments.length}
                              </span>
                            )}
                            {m.status === 'failed' && (
                              <span className="inline-flex items-center gap-1 text-[10.5px] text-rose-700 dark:text-rose-300 font-medium">
                                <AlertTriangle className="w-3 h-3" /> Failed
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Email Reader Modal */}
      {selectedMail && (() => {
        if (selectedMail.kind === 'received') {
          const idx = inbox.findIndex((m) => m.uid === selectedMail.uid);
          const mail = idx >= 0 ? inbox[idx] : undefined;
          if (!mail) return null;
          const prevMail = idx > 0 ? inbox[idx - 1] : undefined;
          const nextMail = idx < inbox.length - 1 ? inbox[idx + 1] : undefined;
          const cached = inboxBodies[mail.uid];
          const isLoading = loadingBodyUid === mail.uid && !cached;
          const hasHtml = Boolean(cached?.html);
          const showHtml = hasHtml && viewerMode === 'html';

          return (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
              onClick={() => setSelectedMail(null)}
            >
              <div
                className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Toolbar */}
                <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 bg-zinc-50/70 dark:bg-zinc-950/50">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!prevMail}
                      onClick={() => prevMail && void openReceivedMail(prevMail.uid)}
                      title="Newer email"
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!nextMail}
                      onClick={() => nextMail && void openReceivedMail(nextMail.uid)}
                      title="Previous email"
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <span className="text-[11px] text-zinc-400 ml-1 tabular-nums">
                      {idx + 1} of {inbox.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {hasHtml && (
                      <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-700 p-0.5 bg-white dark:bg-zinc-900 text-[11px] font-medium">
                        <button
                          type="button"
                          onClick={() => setViewerMode('html')}
                          className={`px-2 py-0.5 rounded-md cursor-pointer ${viewerMode === 'html' ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500'}`}
                        >
                          Rich View
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewerMode('text')}
                          className={`px-2 py-0.5 rounded-md cursor-pointer ${viewerMode === 'text' ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-zinc-500'}`}
                        >
                          Plain Text
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => startReply(mail)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs font-semibold cursor-pointer"
                    >
                      <Reply className="w-3.5 h-3.5" /> Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMail(null)}
                      aria-label="Close email"
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Email Header Metadata */}
                <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 space-y-2">
                  <h2 className="text-base font-semibold text-zinc-950 dark:text-white leading-snug">
                    {mail.subject}
                  </h2>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 flex items-center justify-center font-semibold text-xs shrink-0">
                        {(mail.fromName || mail.from || '?').trim().charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {mail.fromName ? `${mail.fromName} ` : ''}
                          <span className="font-normal text-zinc-500">&lt;{mail.from}&gt;</span>
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          To: {mail.to.join(', ') || inboxAddress}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400 shrink-0">
                      {mail.attachmentsCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 font-medium">
                          <Paperclip className="w-3 h-3" /> {mail.attachmentsCount} attachment{mail.attachmentsCount === 1 ? '' : 's'}
                        </span>
                      )}
                      <span>
                        {mail.date ? new Date(mail.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Email Body */}
                <div className="flex-1 overflow-y-auto px-6 py-5 bg-white dark:bg-zinc-900">
                  {isLoading ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-zinc-500">
                      <QuestoLoader size="lg" />
                      <span>Loading email content…</span>
                    </div>
                  ) : cached?.error ? (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
                      <span>{cached.error}</span>
                      <button
                        type="button"
                        onClick={() => void openReceivedMail(mail.uid)}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-500/30 font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : showHtml && cached?.html ? (
                    <iframe
                      title={mail.subject}
                      sandbox="allow-popups allow-popups-to-escape-sandbox"
                      srcDoc={buildSafeEmailSrcDoc(cached.html)}
                      className="w-full h-[58vh] min-h-[380px] rounded-xl border border-zinc-200/80 dark:border-zinc-700 bg-white"
                    />
                  ) : (
                    <FormattedEmailText
                      text={
                        cached?.text && cached.text !== '(Empty message)'
                          ? cached.text
                          : cached?.html
                          ? htmlToReadableText(cached.html) || '(Empty message)'
                          : '(Empty message)'
                      }
                    />
                  )}
                </div>
              </div>
            </div>
          );
        }

        const idx = sent.findIndex((m) => m.id === selectedMail.id);
        const mail = idx >= 0 ? sent[idx] : undefined;
        if (!mail) return null;
        const prevSent = idx > 0 ? sent[idx - 1] : undefined;
        const nextSent = idx < sent.length - 1 ? sent[idx + 1] : undefined;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setSelectedMail(null)}
          >
            <div
              className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3 bg-zinc-50/70 dark:bg-zinc-950/50">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!prevSent}
                    onClick={() => prevSent && openSentMail(prevSent.id)}
                    title="Newer sent email"
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!nextSent}
                    onClick={() => nextSent && openSentMail(nextSent.id)}
                    title="Previous sent email"
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-35 cursor-pointer disabled:cursor-default"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] text-zinc-400 ml-1 tabular-nums">
                    {idx + 1} of {sent.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMail(null)}
                  aria-label="Close email"
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-zinc-950 dark:text-white leading-snug">
                    {mail.subject}
                  </h2>
                  {mail.status === 'failed' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] font-medium shrink-0">
                      <AlertTriangle className="w-3 h-3" /> Failed
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                  <div className="space-y-0.5">
                    <p>To: <span className="text-zinc-800 dark:text-zinc-200">{mail.to.join(', ')}</span></p>
                    {mail.cc.length > 0 && <p>Cc: {mail.cc.join(', ')}</p>}
                    {mail.bcc.length > 0 && <p>Bcc: {mail.bcc.join(', ')}</p>}
                  </div>
                  <span className="text-[11px] text-zinc-400">
                    {new Date(mail.sentAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </div>
                {mail.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {mail.attachments.map((a, idx) => (
                      <span key={`${a.filename}-${a.size}-${idx}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-300">
                        <Paperclip className="w-3 h-3" /> {a.filename} ({kb(a.size)})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-5 bg-white dark:bg-zinc-900 space-y-3">
                {mail.error && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                    {mail.error}
                  </div>
                )}
                <FormattedEmailText text={mail.body} />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
