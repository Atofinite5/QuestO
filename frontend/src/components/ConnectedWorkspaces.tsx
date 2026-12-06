import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Network, Unlink, X } from 'lucide-react';
import { ApiService } from '../services/api';
import { QuestoLoader } from './ui/Loading';
import type { WorkspaceConnectionItem } from '../types/company';

/**
 * Connect this workspace with another one (e.g. a team in another country). Both stay independent;
 * once both Creators agree, their people show together on Team and Company Pulse. Creator-only actions.
 */
export const ConnectedWorkspacesCard: React.FC<{
  workspaceId: string;
  canManage: boolean;
  onChange?: (activeCount: number) => void;
}> = ({ workspaceId, canManage, onChange }) => {
  const [items, setItems] = useState<WorkspaceConnectionItem[]>([]);
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const apply = useCallback(
    (list: WorkspaceConnectionItem[]) => {
      setItems(list);
      onChange?.(list.filter((c) => c.status === 'active').length);
    },
    [onChange]
  );

  useEffect(() => {
    void ApiService.getWorkspaceConnections(workspaceId).then(apply);
  }, [workspaceId, apply]);

  const run = async (key: string, fn: () => Promise<{ connections: WorkspaceConnectionItem[]; connection?: string; partner?: string }>, ok: (r: { connection?: string; partner?: string }) => string) => {
    setBusy(key);
    setMessage(null);
    try {
      const r = await fn();
      apply(r.connections);
      setMessage({ ok: true, text: ok(r) });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Request failed' });
    } finally {
      setBusy(null);
    }
  };

  const incoming = items.filter((c) => c.status === 'incoming');
  const outgoing = items.filter((c) => c.status === 'outgoing');
  const active = items.filter((c) => c.status === 'active');

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-indigo-500" />
            <h3 className="text-[13px] font-semibold text-zinc-950 dark:text-white">Connected workspaces</h3>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 max-w-xl">
            Work with another company or team without merging. Each side keeps its own Creator and permissions; once both
            Creators accept, everyone appears together on Team and Company Pulse.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(workspaceId);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[12px] text-zinc-700 dark:text-zinc-200 font-mono"
          title="Share this ID with the other workspace's Creator"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {workspaceId}
        </button>
      </div>

      {canManage && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!target.trim()) return;
            void run('send', () => ApiService.requestWorkspaceConnection(workspaceId, target.trim(), note.trim()), (r) => {
              setTarget('');
              setNote('');
              return r.connection === 'active' ? `Connected with ${r.partner}.` : `Request sent to ${r.partner}. It connects once their Creator accepts.`;
            });
          }}
        >
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Their Workspace ID (WS-…) or invite code"
            className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-[12px] text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-400"
          />
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note for them (optional)"
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-[12px] text-zinc-900 dark:text-zinc-100 outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            disabled={busy === 'send' || !target.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 text-[12px] font-semibold disabled:opacity-50"
          >
            {busy === 'send' ? <QuestoLoader size="xs" tone="white" /> : <Link2 className="w-3.5 h-3.5" />} Send request
          </button>
        </form>
      )}

      {message && (
        <p className={`text-[12px] ${message.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{message.text}</p>
      )}

      {items.length === 0 ? (
        <p className="text-[12px] text-zinc-500">
          No connections yet.{canManage ? ' Ask the other Creator for their Workspace ID, or share yours above.' : ' Your Workspace Creator can connect this workspace with others.'}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {[...incoming, ...active, ...outgoing].map((c) => (
            <li key={c.workspaceId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
                  {c.name}
                  <span className="font-mono text-[10px] text-zinc-400">{c.workspaceId}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                      c.status === 'active'
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : c.status === 'incoming'
                        ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300'
                        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    {c.status === 'active' ? 'Connected' : c.status === 'incoming' ? 'Wants to connect' : 'Waiting for them'}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Creator {c.ownerName} · {c.memberCount} {c.memberCount === 1 ? 'person' : 'people'}
                  {c.note ? ` · “${c.note}”` : ''}
                </div>
              </div>
              {canManage && (
                <div className="flex items-center gap-1.5">
                  {c.status === 'incoming' && (
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void run(`acc-${c.workspaceId}`, () => ApiService.respondWorkspaceConnection(workspaceId, c.workspaceId, true), () => `Connected with ${c.name}.`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-medium disabled:opacity-50"
                    >
                      <Check className="w-3 h-3" /> Accept
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      if (c.status === 'active' && !window.confirm(`Disconnect from ${c.name}? Their people stop showing here, and yours stop showing there.`)) return;
                      void run(
                        `rm-${c.workspaceId}`,
                        () => (c.status === 'incoming' ? ApiService.respondWorkspaceConnection(workspaceId, c.workspaceId, false) : ApiService.removeWorkspaceConnection(workspaceId, c.workspaceId)),
                        () => (c.status === 'active' ? `Disconnected from ${c.name}.` : c.status === 'incoming' ? 'Request declined.' : 'Request cancelled.')
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-rose-50 text-zinc-600 hover:text-rose-700 dark:bg-zinc-800 dark:text-zinc-300 text-[11px] font-medium disabled:opacity-50"
                  >
                    {c.status === 'active' ? <Unlink className="w-3 h-3" /> : <X className="w-3 h-3" />}
                    {c.status === 'active' ? 'Disconnect' : c.status === 'incoming' ? 'Decline' : 'Cancel'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
