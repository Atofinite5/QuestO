import { env } from '../config/env.js';
import { store } from '../store/memoryStore.js';

const HOSTINGER_MAIL_BASE = 'https://api.mail.hostinger.com/api/v1';

export type QuestOEmailTemplate = 'member_invite' | 'trial_invite' | 'meeting_invite' | 'offer_invite';

export interface HostingerMailboxInfo {
  resourceId: string;
  address: string;
}

export interface SendMailResult {
  sent: boolean;
  from: string;
  to: string[];
  messageId?: string;
  error?: string;
}

let cachedMailbox: HostingerMailboxInfo | null = null;

function getMailToken(overrideToken?: string): string {
  if (overrideToken?.trim()) return overrideToken.trim();
  const dyn = store.integrationSecrets.mail?.accessToken;
  if (dyn && !dyn.startsWith('ya29.')) return dyn;
  return env.hostingerMailToken || '';
}

export function isHostingerMailConfigured(): boolean {
  return Boolean(getMailToken());
}

export async function resolveHostingerMailbox(overrideToken?: string): Promise<HostingerMailboxInfo | null> {
  const token = getMailToken(overrideToken);
  if (!token) return null;

  if (!overrideToken && env.hostingerMailboxId) {
    return {
      resourceId: env.hostingerMailboxId,
      address: env.hostingerMailFrom || 'bhargav@questo.sbs',
    };
  }
  if (!overrideToken && cachedMailbox) return cachedMailbox;

  const res = await fetch(`${HOSTINGER_MAIL_BASE}/me`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;

  const json = (await res.json()) as { data?: { mailboxes?: HostingerMailboxInfo[] } };
  const list = json.data?.mailboxes || [];
  const preferred =
    list.find((m) => m.address.toLowerCase() === (env.hostingerMailFrom || '').toLowerCase()) || list[0];

  if (preferred && !overrideToken) cachedMailbox = preferred;
  return preferred || null;
}

export async function listHostingerInboxMessages(limit = 5): Promise<{
  address: string;
  messages: Array<{ uid?: string | number; subject?: string; from?: string; date?: string }>;
}> {
  const token = getMailToken();
  const mailbox = await resolveHostingerMailbox();
  if (!token || !mailbox) {
    throw new Error('Hostinger Mail API is not configured.');
  }

  const res = await fetch(
    `${HOSTINGER_MAIL_BASE}/mailboxes/${encodeURIComponent(mailbox.resourceId)}/folders/INBOX/messages?limit=${limit}`,
    {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    }
  );
  const json = (await res.json()) as { data?: any[]; message?: string };
  if (!res.ok) {
    throw new Error(json.message || `Hostinger inbox fetch failed (HTTP ${res.status})`);
  }
  const msgs = (Array.isArray(json.data) ? json.data : []).map((m: any) => ({
    uid: m.uid ?? m.id,
    subject: String(m.subject || '(No subject)'),
    from: String(m.from?.address || m.from?.name || m.from || 'unknown'),
    date: String(m.date || m.receivedAt || ''),
  }));
  return { address: mailbox.address, messages: msgs };
}

export async function sendHostingerEmail(params: {
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  html: string;
  displayName?: string;
  overrideToken?: string;
}): Promise<SendMailResult> {
  const recipients = (params.to || []).map((e) => e.trim()).filter((e) => e.includes('@'));
  const token = getMailToken(params.overrideToken);
  if (!token) {
    return {
      sent: false,
      from: env.hostingerMailFrom || 'bhargav@questo.sbs',
      to: recipients,
      error: 'HOSTINGER_MAIL_TOKEN is not configured.',
    };
  }
  if (recipients.length === 0) {
    return {
      sent: false,
      from: env.hostingerMailFrom || 'bhargav@questo.sbs',
      to: [],
      error: 'No valid recipient email address provided.',
    };
  }

  try {
    const mailbox = await resolveHostingerMailbox(params.overrideToken);
    if (!mailbox) {
      return {
        sent: false,
        from: env.hostingerMailFrom || 'bhargav@questo.sbs',
        to: recipients,
        error: 'Could not resolve Hostinger mailbox resource ID.',
      };
    }

    const res = await fetch(`${HOSTINGER_MAIL_BASE}/mailboxes/${encodeURIComponent(mailbox.resourceId)}/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        to: recipients,
        ...(params.cc?.length ? { cc: params.cc } : {}),
        displayName: params.displayName || 'QuestO',
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const data = (await res.json().catch(() => ({}))) as { data?: { messageId?: string; id?: string }; message?: string };
    if (!res.ok) {
      return {
        sent: false,
        from: mailbox.address,
        to: recipients,
        error: data.message || `Hostinger send failed (HTTP ${res.status})`,
      };
    }

    return {
      sent: true,
      from: mailbox.address,
      to: recipients,
      messageId: data.data?.messageId || data.data?.id || `hostinger-${Date.now()}`,
    };
  } catch (err) {
    return {
      sent: false,
      from: env.hostingerMailFrom || 'bhargav@questo.sbs',
      to: recipients,
      error: err instanceof Error ? err.message : 'Hostinger Mail request failed',
    };
  }
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapEmailLayout(badge: string, heading: string, bodyHtml: string, ctaLabel: string, ctaUrl: string): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;">
    <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:20px;border:1px solid #e4e4e7;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 20px;border-bottom:1px solid #f4f4f5;">
                <span style="display:inline-block;font-size:20px;font-weight:900;letter-spacing:-0.03em;color:#09090b;">Quest<span style="color:#4f46e5;">O</span></span>
                <span style="float:right;font-size:11px;font-weight:600;padding:4px 10px;border-radius:999px;background:#eef2ff;color:#4338ca;">${escapeHtml(badge)}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#09090b;">${escapeHtml(heading)}</h1>
                <div style="font-size:14px;line-height:1.6;color:#3f3f46;">
                  ${bodyHtml}
                </div>
                <div style="margin-top:24px;">
                  <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#09090b;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;">
                    ${escapeHtml(ctaLabel)} →
                  </a>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background:#fafafa;border-top:1px solid #f4f4f5;font-size:11px;color:#71717a;">
                Sent via QuestO · Reply directly to ${escapeHtml(env.hostingerMailFrom || 'bhargav@questo.sbs')}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderQuestOEmailTemplate(
  kind: QuestOEmailTemplate,
  data: {
    name?: string;
    email?: string;
    role?: string;
    department?: string;
    customNote?: string;
    tasks?: Array<{ taskId: string; title: string; xpBounty: number; deadline: string }>;
    meetingTitle?: string;
    scheduledAt?: string;
    duration?: number;
    meetLink?: string;
    agenda?: string[];
    organizerName?: string;
    organizerEmail?: string;
    isExecutiveOrganizer?: boolean;
  }
): { subject: string; text: string; html: string } {
  const loginUrl = `${env.frontendUrl}/login`;
  const firstName = (data.name || 'Teammate').split(/\s+/)[0];

  if (kind === 'trial_invite') {
    const taskList = data.tasks || [];
    const subject = `Your 3-Day Work-Sample Trial on QuestO (${data.role || 'Engineering'})`;
    const listHtml = taskList.length
      ? `<ul style="padding-left:18px;margin:14px 0;">${taskList
          .map(
            (t) =>
              `<li style="margin-bottom:8px;"><strong>${escapeHtml(t.taskId)}</strong>: ${escapeHtml(t.title)} <span style="color:#d97706;font-weight:600;">(+${t.xpBounty} XP)</span></li>`
          )
          .join('')}</ul>`
      : '';
    const html = wrapEmailLayout(
      '3-Day Work Trial',
      `Welcome to your QuestO Trial, ${firstName}!`,
      `<p>Hi ${escapeHtml(firstName)},</p>
       <p>We've invited you to a <strong>3-Day Work-Sample Trial</strong> for the <strong>${escapeHtml(data.role || 'Engineering')}</strong> role. Your scoped quests are live on the QuestO board:</p>
       ${listHtml}
       <p>Sign in with <strong>${escapeHtml(data.email || '')}</strong>, reference the quest ID in your PR branch or title, and post a quick daily standup check-in.</p>`,
      'Open QuestO Trial Workspace',
      loginUrl
    );
    const text = `Hi ${firstName},\n\nYou've been invited to a 3-Day Work-Sample Trial on QuestO (${data.role || 'Engineering'}).\n\nAssigned Quests:\n${taskList.map((t) => `- ${t.taskId}: ${t.title} (+${t.xpBounty} XP)`).join('\n')}\n\nSign in here: ${loginUrl}`;
    return { subject, text, html };
  }

  if (kind === 'meeting_invite') {
    const subject = `Meeting Invite: ${data.meetingTitle || 'QuestO Sync'} (${data.scheduledAt || ''})`;
    const agendaHtml = (data.agenda || []).length
      ? `<div style="margin:14px 0;padding:12px 14px;border-radius:12px;background:#f4f4f5;"><strong>Agenda:</strong><ul style="margin:8px 0 0;padding-left:18px;">${(data.agenda || [])
          .map((a) => `<li>${escapeHtml(a)}</li>`)
          .join('')}</ul></div>`
      : '';
    const joinUrl = data.meetLink || `${env.frontendUrl}/app/meetings`;
    const organizerLine = data.isExecutiveOrganizer
      ? `Leadership Invite (${escapeHtml(env.hostingerMailFrom || 'bhargav@questo.sbs')})`
      : `${escapeHtml(data.organizerName || 'Team Member')} (${escapeHtml(data.organizerEmail || '')})`;
    const html = wrapEmailLayout(
      data.isExecutiveOrganizer ? 'CTO / Leadership Meeting' : 'Team Meeting Invite',
      data.meetingTitle || 'QuestO Engineering Sync',
      `<p>You are invited to a live QuestO session.</p>
       <p><strong>Organizer:</strong> ${organizerLine}<br/>
       <strong>When:</strong> ${escapeHtml(data.scheduledAt || 'Scheduled')}<br/>
       <strong>Duration:</strong> ${data.duration || 30} minutes</p>
       ${agendaHtml}`,
      'Join Video Call',
      joinUrl
    );
    const text = `Meeting Invite: ${data.meetingTitle}\nOrganizer: ${data.isExecutiveOrganizer ? env.hostingerMailFrom : `${data.organizerName || ''} (${data.organizerEmail || ''})`}\nWhen: ${data.scheduledAt} (${data.duration || 30} mins)\nJoin Video Call: ${joinUrl}\n\nAgenda:\n${(data.agenda || []).join('\n')}`;
    return { subject, text, html };
  }

  if (kind === 'offer_invite') {
    const subject = `Offer Extended: Welcome to QuestO, ${firstName}!`;
    const html = wrapEmailLayout(
      'Offer Extended',
      `Congratulations, ${firstName}!`,
      `<p>Hi ${escapeHtml(firstName)},</p>
       <p>The hiring team has approved your selection for <strong>${escapeHtml(data.role || 'Engineering')}</strong> on QuestO.</p>
       ${data.customNote ? `<p style="padding:12px;border-radius:12px;background:#f4f4f5;">"${escapeHtml(data.customNote)}"</p>` : ''}
       <p>Sign in with your workspace email <strong>${escapeHtml(data.email || '')}</strong> to start your onboarding roadmap.</p>`,
      'Accept & Open Workspace',
      loginUrl
    );
    const text = `Congratulations ${firstName}! Offer extended for ${data.role || 'Engineering'} on QuestO. Sign in at ${loginUrl}`;
    return { subject, text, html };
  }

  // Default: member_invite (Intern / Engineer / Team Lead / Collaborator)
  const roleLabel = data.role || 'INTERN';
  const subject = `You're invited to join QuestO as ${roleLabel}`;
  const html = wrapEmailLayout(
    'Workspace Invite',
    `Welcome to QuestO, ${firstName}`,
    `<p>Hi ${escapeHtml(firstName)},</p>
     <p>You have been invited to collaborate on <strong>QuestO</strong> as <strong>${escapeHtml(roleLabel)}</strong>${data.department ? ` in <strong>${escapeHtml(data.department)}</strong>` : ''}.</p>
     ${data.customNote ? `<p style="padding:12px 14px;border-radius:12px;background:#eef2ff;color:#312e81;">${escapeHtml(data.customNote)}</p>` : ''}
     <p>Sign in using <strong>${escapeHtml(data.email || '')}</strong> to access your quests, daily standups, and team leaderboard.</p>`,
    'Accept Invite & Sign In',
    loginUrl
  );
  const text = `Hi ${firstName},\n\nYou have been invited to QuestO as ${roleLabel}.\nSign in with ${data.email || ''} at: ${loginUrl}\n\n${data.customNote || ''}`;
  return { subject, text, html };
}
