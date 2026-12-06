import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Emails sent from HR Mail, newest first, kept per workspace (last 300). Attachment bytes are never stored. */
export interface SentMailRecord {
  id: string;
  orgId: string;
  fromEmail: string;
  fromName: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachments: Array<{ filename: string; size: number }>;
  sentAt: string;
  status: 'sent' | 'failed';
  error?: string;
  provider?: string;
}

const HISTORY_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.questo-hr-mail.json');
let history: SentMailRecord[] = [];
try {
  if (fs.existsSync(HISTORY_PATH)) history = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8')).items || [];
} catch {
  history = [];
}

function save(): void {
  try {
    fs.writeFileSync(HISTORY_PATH, JSON.stringify({ items: history }, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* read-only environment */
  }
}

export const HrMailStore = {
  add(entry: SentMailRecord): void {
    history.unshift(entry);
    const perOrg = new Map<string, number>();
    history = history.filter((h) => {
      const n = (perOrg.get(h.orgId) || 0) + 1;
      perOrg.set(h.orgId, n);
      return n <= 300;
    });
    save();
  },
  list(orgId: string): SentMailRecord[] {
    const low = String(orgId || '').trim().toLowerCase();
    return history.filter((h) => h.orgId.toLowerCase() === low);
  },
};
