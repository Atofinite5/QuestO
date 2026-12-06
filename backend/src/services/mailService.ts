import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { store } from '../store/memoryStore.js';
import { isValidEmail, stripHeaderControls } from '../utils/security.js';
import { OutboxService } from './outboxService.js';
import { n8nOrgContext } from './slackService.js';

const HOSTINGER_MAIL_BASE = 'https://api.mail.hostinger.com/api/v1';

export type QuestOEmailTemplate =
  | 'member_invite'
  | 'trial_invite'
  | 'meeting_invite'
  | 'offer_invite'
  | 'user_credentials_invite'
  | 'credentials_reset';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  fromName: string;
}

export interface HostingerMailboxInfo {
  resourceId: string;
  address: string;
}

export interface SendMailResult {
  sent: boolean;
  provider?: 'smtp' | 'hostinger';
  from: string;
  to: string[];
  messageId?: string;
  error?: string;
}

export interface EmailAttachment {
  filename: string;
  content: string;
  contentType: string;
  /** 'base64' when content carries binary file bytes (HR Mail uploads); default is utf8 text. */
  encoding?: 'base64';
}

let cachedMailbox: HostingerMailboxInfo | null = null;
let cachedTransporterKey = '';
let cachedTransporter: Transporter | null = null;

export function clearCachedMailbox(): void {
  cachedMailbox = null;
  if (cachedTransporter) {
    try {
      cachedTransporter.close();
    } catch {}
    cachedTransporter = null;
    cachedTransporterKey = '';
  }
}

function getMailToken(overrideToken?: string): string {
  if (overrideToken?.trim()) return overrideToken.trim();
  const dyn = store.integrationSecrets.mail?.accessToken;
  if (dyn && !dyn.startsWith('ya29.') && dyn !== 'smtp-configured') return dyn;
  return env.hostingerMailToken || '';
}

export function getSmtpConfig(override?: Partial<SmtpConfig>): SmtpConfig {
  const dyn = store.integrationSecrets.mail?.smtp;
  const host = (override?.host ?? dyn?.host ?? env.smtpHost ?? '').trim();
  const port = Number(override?.port ?? dyn?.port ?? env.smtpPort ?? 587) || 587;
  const secure =
    typeof override?.secure === 'boolean'
      ? override.secure
      : typeof dyn?.secure === 'boolean'
      ? dyn.secure
      : port === 465
      ? true
      : env.smtpSecure;
  const user = (override?.user ?? dyn?.user ?? env.smtpUser ?? '').trim();
  const pass = override?.pass ?? dyn?.pass ?? env.smtpPass ?? '';
  const from = (
    override?.from ??
    dyn?.from ??
    (env.smtpFrom || user || env.hostingerMailFrom || 'team@questo.sbs')
  ).trim();
  const fromName = (override?.fromName ?? dyn?.fromName ?? env.smtpFromName ?? 'QuestO').trim() || 'QuestO';

  return { host, port, secure, user, pass, from, fromName };
}

export function isSmtpConfigured(override?: Partial<SmtpConfig>): boolean {
  const cfg = getSmtpConfig(override);
  return Boolean(cfg.host && (!cfg.user || cfg.pass));
}

export function isHostingerMailConfigured(): boolean {
  return Boolean(getMailToken());
}

export function getMailProviderName(): 'smtp' | 'hostinger' | 'none' {
  if (isSmtpConfigured()) return 'smtp';
  if (isHostingerMailConfigured()) return 'hostinger';
  return 'none';
}

export function isMailConfigured(): boolean {
  return isSmtpConfigured() || isHostingerMailConfigured();
}

export function getMailSenderAddress(): string {
  if (isSmtpConfigured()) return getSmtpConfig().from;
  if (cachedMailbox?.address) return cachedMailbox.address;
  return env.hostingerMailFrom || env.smtpFrom || 'team@questo.sbs';
}

function getSmtpTransporter(cfg: SmtpConfig): Transporter {
  const key = crypto
    .createHash('sha256')
    .update(`${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}|${cfg.pass}`)
    .digest('hex');

  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }

  if (cachedTransporter) {
    try {
      cachedTransporter.close();
    } catch {}
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    ...(cfg.user ? { auth: { user: cfg.user, pass: cfg.pass } } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

export async function verifySmtpConnection(override?: Partial<SmtpConfig>): Promise<{
  ok: boolean;
  host: string;
  port: number;
  from: string;
  error?: string;
}> {
  const cfg = getSmtpConfig(override);
  if (!isSmtpConfigured(override)) {
    return {
      ok: false,
      host: cfg.host,
      port: cfg.port,
      from: cfg.from,
      error: 'SMTP host and credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) are required.',
    };
  }
  try {
    const transporter = getSmtpTransporter(cfg);
    await transporter.verify();
    return { ok: true, host: cfg.host, port: cfg.port, from: cfg.from };
  } catch (err) {
    return {
      ok: false,
      host: cfg.host,
      port: cfg.port,
      from: cfg.from,
      error: err instanceof Error ? err.message : 'SMTP verification failed',
    };
  }
}

export async function sendSmtpEmail(
  params: {
    to: string[];
    cc?: string[];
    bcc?: string[];
    replyTo?: string;
    fromEmail?: string;
    subject: string;
    text: string;
    html: string;
    displayName?: string;
    attachments?: EmailAttachment[];
  },
  override?: Partial<SmtpConfig>
): Promise<SendMailResult> {
  const cfg = getSmtpConfig(override);
  const recipients = (params.to || []).map((e) => String(e || '').trim()).filter((e) => isValidEmail(e));
  const ccList = (params.cc || []).map((e) => String(e || '').trim()).filter((e) => isValidEmail(e));
  const bccList = (params.bcc || []).map((e) => String(e || '').trim()).filter((e) => isValidEmail(e));
  const safeReplyTo = isValidEmail(params.replyTo) ? params.replyTo.trim() : undefined;
  const preferredFrom = isValidEmail(params.fromEmail) ? params.fromEmail!.trim() : cfg.from;
  const safeFrom = isValidEmail(preferredFrom) ? preferredFrom : 'team@questo.sbs';

  if (!isSmtpConfigured(override)) {
    return {
      sent: false,
      provider: 'smtp',
      from: safeFrom,
      to: recipients,
      error: 'SMTP is not configured (set SMTP_HOST, SMTP_USER, and SMTP_PASS).',
    };
  }
  if (recipients.length === 0) {
    return {
      sent: false,
      provider: 'smtp',
      from: safeFrom,
      to: [],
      error: 'No valid recipient email address provided.',
    };
  }

  try {
    const transporter = getSmtpTransporter(cfg);
    const senderLabel = stripHeaderControls(params.displayName || cfg.fromName || 'QuestO').replace(/"/g, '').trim();
    const formattedFrom = senderLabel ? `"${senderLabel}" <${safeFrom}>` : safeFrom;

    const calAttachment = params.attachments?.find((a) => a.contentType.includes('text/calendar'));
    const info = await transporter.sendMail({
      from: formattedFrom,
      to: recipients.join(', '),
      ...(ccList.length > 0 ? { cc: ccList.join(', ') } : {}),
      ...(bccList.length > 0 ? { bcc: bccList.join(', ') } : {}),
      ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
      subject: stripHeaderControls(params.subject),
      text: params.text,
      html: params.html,
      ...(calAttachment
        ? {
            icalEvent: {
              filename: calAttachment.filename,
              method: 'REQUEST',
              content: calAttachment.content,
            },
          }
        : {}),
      ...(params.attachments?.length
        ? {
            attachments: params.attachments.map((a) => ({
              filename: a.filename,
              content: a.encoding === 'base64' ? Buffer.from(a.content, 'base64') : a.content,
              contentType: a.contentType,
            })),
          }
        : {}),
    });

    return {
      sent: true,
      provider: 'smtp',
      from: safeFrom,
      to: recipients,
      messageId: info.messageId || `smtp-${Date.now()}`,
    };
  } catch (err) {
    return {
      sent: false,
      provider: 'smtp',
      from: safeFrom,
      to: recipients,
      error: err instanceof Error ? err.message : 'SMTP send failed',
    };
  }
}

export async function resolveHostingerMailbox(
  overrideToken?: string,
  preferredAddress?: string
): Promise<HostingerMailboxInfo | null> {
  const token = getMailToken(overrideToken);
  if (!token) return null;

  const targetAddr = (preferredAddress || env.hostingerMailFrom || 'team@questo.sbs').trim().toLowerCase();
  if (!overrideToken && env.hostingerMailboxId && (!preferredAddress || preferredAddress.toLowerCase() === (env.hostingerMailFrom || '').toLowerCase())) {
    return {
      resourceId: env.hostingerMailboxId,
      address: env.hostingerMailFrom || 'team@questo.sbs',
    };
  }
  if (!overrideToken && cachedMailbox && cachedMailbox.address.toLowerCase() === targetAddr) {
    return cachedMailbox;
  }

  const res = await fetch(`${HOSTINGER_MAIL_BASE}/me`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;

  const json = (await res.json()) as { data?: { mailboxes?: HostingerMailboxInfo[] } };
  const list = json.data?.mailboxes || [];
  const preferred =
    list.find((m) => m.address.toLowerCase() === targetAddr) ||
    list.find((m) => m.address.toLowerCase() === 'team@questo.sbs') ||
    list.find((m) => m.address.toLowerCase() === (env.hostingerMailFrom || '').toLowerCase()) ||
    list.find((m) => m.address.toLowerCase() === 'tech@questo.sbs') ||
    list[0];

  if (preferred && !overrideToken) cachedMailbox = preferred;
  return preferred || null;
}

export interface HostingerInboxMessage {
  uid: string;
  subject: string;
  from: string;
  fromName?: string;
  to: string[];
  date: string;
  unseen: boolean;
  attachmentsCount: number;
}

export async function listHostingerInboxMessages(limit = 5): Promise<{
  address: string;
  messages: HostingerInboxMessage[];
}> {
  const token = getMailToken();
  const mailbox = await resolveHostingerMailbox();
  if (!token || !mailbox) {
    throw new Error('Hostinger Mail API is not configured.');
  }

  const res = await fetch(
    `${HOSTINGER_MAIL_BASE}/mailboxes/${encodeURIComponent(mailbox.resourceId)}/folders/INBOX/messages?limit=${Math.min(Math.max(1, limit), 100)}`,
    {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    }
  );
  const json = (await res.json()) as { data?: any[]; message?: string };
  if (!res.ok) {
    throw new Error(json.message || `Hostinger inbox fetch failed (HTTP ${res.status})`);
  }
  const msgs: HostingerInboxMessage[] = (Array.isArray(json.data) ? json.data : [])
    .map((m: any) => ({
      uid: String(m.uid ?? m.id ?? ''),
      subject: String(m.subject || '(No subject)'),
      from: String(m.from?.address || m.from?.name || m.from || 'unknown'),
      fromName: typeof m.from?.name === 'string' && m.from.name.trim() ? m.from.name.trim() : undefined,
      to: Array.isArray(m.to)
        ? m.to.map((r: any) => String(r?.address || r?.name || r || '')).filter(Boolean)
        : [],
      date: String(m.date || m.receivedAt || ''),
      unseen: Boolean(m.unseen),
      attachmentsCount: Array.isArray(m.attachments) ? m.attachments.length : 0,
    }))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return { address: mailbox.address, messages: msgs };
}

export async function getHostingerInboxMessageText(uid: string | number): Promise<{ uid: string; text: string; html?: string }> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid || cleanUid.includes('..') || !/^[a-zA-Z0-9_.:-]+$/.test(cleanUid)) {
    throw new Error('Invalid message id.');
  }
  const token = getMailToken();
  const mailbox = await resolveHostingerMailbox();
  if (!token || !mailbox) {
    throw new Error('Hostinger Mail API is not configured.');
  }
  const res = await fetch(
    `${HOSTINGER_MAIL_BASE}/mailboxes/${encodeURIComponent(mailbox.resourceId)}/folders/INBOX/messages/${encodeURIComponent(cleanUid)}/text`,
    {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    }
  );
  const json = (await res.json().catch(() => ({}))) as {
    data?: { text?: string; html?: string; plain?: string };
    message?: string;
  };
  if (!res.ok) {
    throw new Error(json.message || `Could not load email body (HTTP ${res.status})`);
  }
  const text = String(json.data?.text ?? json.data?.plain ?? '');
  const html = typeof json.data?.html === 'string' && json.data.html.trim() ? json.data.html : undefined;
  return { uid: cleanUid, text, ...(html ? { html } : {}) };
}

export async function sendHostingerEmail(params: {
  to: string[];
  cc?: string[];
  fromEmail?: string;
  subject: string;
  text: string;
  html: string;
  displayName?: string;
  overrideToken?: string;
  attachments?: EmailAttachment[];
}): Promise<SendMailResult> {
  const recipients = (params.to || []).map((e) => String(e || '').trim()).filter((e) => isValidEmail(e));
  const token = getMailToken(params.overrideToken);
  const fallbackFrom = params.fromEmail || env.hostingerMailFrom || 'team@questo.sbs';
  if (!token) {
    return {
      sent: false,
      from: fallbackFrom,
      to: recipients,
      error: 'HOSTINGER_MAIL_TOKEN is not configured.',
    };
  }
  if (recipients.length === 0) {
    return {
      sent: false,
      from: fallbackFrom,
      to: [],
      error: 'No valid recipient email address provided.',
    };
  }

  try {
    const mailbox = await resolveHostingerMailbox(params.overrideToken, params.fromEmail);
    if (!mailbox) {
      return {
        sent: false,
        from: fallbackFrom,
        to: recipients,
        error: 'Could not resolve Hostinger mailbox resource ID.',
      };
    }

    const basePayload = {
      to: recipients,
      ...(params.cc?.length ? { cc: params.cc } : {}),
      displayName: params.displayName || 'QuestO',
      subject: params.subject,
      text: params.text,
      html: params.html,
    };

    const encodedAttachments =
      params.attachments && params.attachments.length > 0
        ? params.attachments.map((a) => ({
            filename: a.filename,
            content: a.encoding === 'base64' ? a.content : Buffer.from(a.content, 'utf8').toString('base64'),
            contentType: a.contentType,
          }))
        : undefined;

    let res = await fetch(`${HOSTINGER_MAIL_BASE}/mailboxes/${encodeURIComponent(mailbox.resourceId)}/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        ...basePayload,
        ...(encodedAttachments ? { attachments: encodedAttachments } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok && encodedAttachments) {
      const errPreview = await res.text().catch(() => '');
      console.warn(`[mailService] Hostinger send with attachments returned HTTP ${res.status}; retrying without attachments.`, errPreview.slice(0, 200));
      res = await fetch(`${HOSTINGER_MAIL_BASE}/mailboxes/${encodeURIComponent(mailbox.resourceId)}/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(basePayload),
        signal: AbortSignal.timeout(10000),
      });
    }

    const rawBody = await res.text().catch(() => '');
    let data: { data?: { messageId?: string; id?: string }; message?: string } = {};
    if (rawBody.trim()) {
      try {
        const parsed = JSON.parse(rawBody);
        if (parsed && typeof parsed === 'object') data = parsed;
      } catch {
        data = {};
      }
    }
    if (!res.ok) {
      return {
        sent: false,
        from: mailbox.address,
        to: recipients,
        error: data?.message || `Hostinger send failed (HTTP ${res.status})`,
      };
    }

    return {
      sent: true,
      provider: 'hostinger',
      from: mailbox.address,
      to: recipients,
      messageId: data?.data?.messageId || data?.data?.id || res.headers.get('x-correlation-id') || `hostinger-${Date.now()}`,
    };
  } catch (err) {
    return {
      sent: false,
      provider: 'hostinger',
      from: fallbackFrom,
      to: recipients,
      error: err instanceof Error ? err.message : 'Hostinger Mail request failed',
    };
  }
}

export async function sendEmailDirect(params: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  fromEmail?: string;
  subject: string;
  text: string;
  html: string;
  displayName?: string;
  overrideToken?: string;
  attachments?: EmailAttachment[];
}): Promise<SendMailResult> {
  if (isSmtpConfigured()) {
    return sendSmtpEmail(params);
  }
  if (params.bcc?.length) {
    return { sent: false, from: getMailSenderAddress(), to: params.to, error: 'Bcc needs SMTP. Connect SMTP in Settings or remove the Bcc recipients.' };
  }
  if (isHostingerMailConfigured() || params.overrideToken) {
    return sendHostingerEmail(params);
  }
  const recipients = (params.to || []).map((e) => String(e || '').trim()).filter((e) => isValidEmail(e));
  return {
    sent: false,
    from: getMailSenderAddress(),
    to: recipients,
    error: 'Email provider is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in backend/.env or connect SMTP in Settings.',
  };
}

export async function enqueueEmail(params: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  fromEmail?: string;
  subject: string;
  text: string;
  html: string;
  displayName?: string;
  overrideToken?: string;
  orgId?: string;
}): Promise<{ jobId: string }> {
  const orgId = params.orgId || n8nOrgContext.getStore()?.orgId || '';
  const { job } = await OutboxService.enqueueJob({
    orgId,
    jobType: 'dispatch_email',
    routingKey: 'sync.email',
    payload: {
      to: params.to,
      cc: params.cc,
      bcc: params.bcc,
      replyTo: params.replyTo,
      fromEmail: params.fromEmail,
      subject: params.subject,
      text: params.text,
      html: params.html,
      displayName: params.displayName,
      overrideToken: params.overrideToken,
    },
  });
  return { jobId: job.id };
}

export async function sendEmail(params: {
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  fromEmail?: string;
  subject: string;
  text: string;
  html: string;
  displayName?: string;
  overrideToken?: string;
  attachments?: EmailAttachment[];
}): Promise<SendMailResult> {
  if (!isSmtpConfigured() && !isHostingerMailConfigured() && !params.overrideToken) {
    return sendEmailDirect(params);
  }
  const serializedAttachments = Array.isArray(params.attachments)
    ? params.attachments.filter((att) => String(att.content || '').length <= 256 * 1024)
    : undefined;
  const orgId = n8nOrgContext.getStore()?.orgId || '';
  try {
    const { value } = await OutboxService.executeAndTrack(
      {
        orgId,
        jobType: 'dispatch_email',
        routingKey: 'sync.email',
        payload: {
          to: params.to,
          cc: params.cc,
          bcc: params.bcc,
          replyTo: params.replyTo,
          fromEmail: params.fromEmail,
          subject: params.subject,
          text: params.text,
          html: params.html,
          displayName: params.displayName,
          ...(serializedAttachments && serializedAttachments.length > 0 ? { attachments: serializedAttachments } : {}),
        },
      },
      async () => {
        const res = await sendEmailDirect(params);
        if (!res.sent) throw new Error(res.error || 'Email delivery failed');
        return res as unknown as Record<string, unknown>;
      }
    );
    return value as unknown as SendMailResult;
  } catch (err) {
    return {
      sent: false,
      from: getMailSenderAddress(),
      to: params.to,
      error: err instanceof Error ? err.message : 'Email delivery failed',
    };
  }
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeCtaUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${env.frontendUrl}/login`;
}

function renderUnblockedGridEmailHeader(badge: string): string {
  const tileBase = 'width:8px;height:8px;line-height:8px;font-size:1px;';
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td align="left" valign="middle">
        <table cellpadding="0" cellspacing="0" border="0" style="display:inline-table;vertical-align:middle;">
          <tr>
            <td style="vertical-align:middle;">
              <table cellpadding="0" cellspacing="0" border="0" role="img" aria-label="questo logo">
                <tr>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:5px 2px 2px 2px;">&nbsp;</div></td>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:2px;">&nbsp;</div></td>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:2px 5px 2px 2px;">&nbsp;</div></td>
                </tr>
                <tr>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:2px;">&nbsp;</div></td>
                  <td style="padding:1.5px;"><div style="${tileBase}">&nbsp;</div></td>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:2px;">&nbsp;</div></td>
                </tr>
                <tr>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:2px 2px 2px 5px;">&nbsp;</div></td>
                  <td style="padding:1.5px;"><div style="${tileBase}background:#18181b;border-radius:2px;">&nbsp;</div></td>
                  <td style="padding:1.5px;">
                    <div style="width:8px;height:8px;background:#e0e7ff;border-radius:2px 2px 4px 2px;">
                      <div style="${tileBase}background:#4f46e5;border-radius:2px 2px 5px 2px;margin:2px -2px -2px 2px;transform:rotate(10deg);">&nbsp;</div>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
            <td style="padding-left:10px;vertical-align:middle;">
              <span style="font-size:21px;font-weight:800;letter-spacing:-0.04em;line-height:1;color:#18181b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">questo</span>
            </td>
          </tr>
        </table>
      </td>
      <td align="right" valign="middle">
        <span style="display:inline-block;font-size:11px;font-weight:600;padding:4px 10px;border-radius:999px;background:#eef2ff;color:#4338ca;">${escapeHtml(badge)}</span>
      </td>
    </tr>
  </table>`;
}

function wrapEmailLayout(badge: string, heading: string, bodyHtml: string, ctaLabel: string, ctaUrl: string): string {
  const cleanUrl = safeCtaUrl(ctaUrl);
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b;">
    <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:20px;border:1px solid #e4e4e7;overflow:hidden;">
            <tr>
              <td style="padding:26px 32px 20px;border-bottom:1px solid #f4f4f5;">
                ${renderUnblockedGridEmailHeader(badge)}
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#09090b;">${escapeHtml(heading)}</h1>
                <div style="font-size:14px;line-height:1.6;color:#3f3f46;">
                  ${bodyHtml}
                </div>
                <div style="margin-top:24px;">
                  <a href="${escapeHtml(cleanUrl)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#09090b;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;">
                    ${escapeHtml(ctaLabel)} →
                  </a>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background:#fafafa;border-top:1px solid #f4f4f5;font-size:11px;color:#71717a;">
                Sent via questo · Reply directly to ${escapeHtml(getMailSenderAddress())}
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
    position?: string;
    department?: string;
    companyName?: string;
    tempPassword?: string;
    inviteCode?: string;
    inviteLink?: string;
    permissions?: string[];
    customNote?: string;
    tasks?: Array<{ taskId: string; title: string; xpBounty: number; deadline: string }>;
    meetingTitle?: string;
    scheduledAt?: string;
    duration?: number;
    meetLink?: string;
    calendarEventUrl?: string;
    icsUrl?: string;
    agenda?: string[];
    organizerName?: string;
    organizerEmail?: string;
    isExecutiveOrganizer?: boolean;
    teamLabel?: string;
    providerLabel?: string;
    isGuest?: boolean;
    hasIcsAttachment?: boolean;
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
    const teamTag = data.teamLabel ? ` [${data.teamLabel}]` : '';
    const subject = `Meeting Invite${teamTag}: ${data.meetingTitle || 'Questo Sync'} (${data.scheduledAt || ''})`;
    const agendaHtml = (data.agenda || []).length
      ? `<div style="margin:14px 0;padding:12px 14px;border-radius:12px;background:#f4f4f5;"><strong>Agenda:</strong><ul style="margin:8px 0 0;padding-left:18px;">${(data.agenda || [])
          .map((a) => `<li>${escapeHtml(a)}</li>`)
          .join('')}</ul></div>`
      : '';
    const joinUrl = data.meetLink || `${env.frontendUrl}/app/meetings`;
    let googleCalUrl = data.calendarEventUrl || '';
    if (!googleCalUrl) {
      const normalized = (data.scheduledAt || '').includes('T')
        ? data.scheduledAt || ''
        : (data.scheduledAt || '').replace(' ', 'T');
      const startDt = new Date(normalized);
      const safeStart = Number.isNaN(startDt.getTime()) ? new Date(Date.now() + 3_600_000) : startDt;
      const safeEnd = new Date(safeStart.getTime() + (data.duration || 30) * 60_000);
      const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
      const cal = new URL('https://calendar.google.com/calendar/render');
      cal.searchParams.set('action', 'TEMPLATE');
      cal.searchParams.set('text', data.meetingTitle || 'Questo Sync');
      cal.searchParams.set('dates', `${fmt(safeStart)}/${fmt(safeEnd)}`);
      cal.searchParams.set('location', joinUrl);
      cal.searchParams.set('details', `Join Video Call: ${joinUrl}\n\n${(data.agenda || []).join('\n')}`);
      googleCalUrl = cal.toString();
    }
    const isLocalIcs = Boolean(data.icsUrl && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(data.icsUrl));
    const safeRemoteIcs = data.icsUrl && !isLocalIcs ? data.icsUrl : '';
    const calendarButtonsHtml = `<div style="margin:14px 0 4px;">
      <a href="${escapeHtml(googleCalUrl)}" style="display:inline-block;margin:0 8px 6px 0;padding:8px 14px;border-radius:999px;background:#eef2ff;border:1px solid #c7d2fe;color:#4338ca;text-decoration:none;font-size:12px;font-weight:600;">Add to Google Calendar</a>
      ${safeRemoteIcs ? `<a href="${escapeHtml(safeRemoteIcs)}" style="display:inline-block;margin:0 0 6px 0;padding:8px 14px;border-radius:999px;background:#f4f4f5;border:1px solid #e4e4e7;color:#18181b;text-decoration:none;font-size:12px;font-weight:600;">Download .ics (Apple / Outlook)</a>` : ''}
      ${data.hasIcsAttachment ? `<p style="margin:6px 0 0;font-size:11px;color:#52525b;">A calendar invitation (<strong>invite.ics</strong>) is attached to this email — open it to add this meeting directly to your calendar.</p>` : ''}
    </div>`;
    const organizerSender = 'team@questo.sbs';
    const organizerLine = data.isExecutiveOrganizer
      ? `${escapeHtml(data.organizerName || 'Leadership')} (${escapeHtml(organizerSender)})`
      : `${escapeHtml(data.organizerName || 'Team Member')} (${escapeHtml(data.organizerEmail || '')})`;
    const teamRow = data.teamLabel ? `<br/><strong>Team:</strong> ${escapeHtml(data.teamLabel)}` : '';
    const guestRow = data.isGuest ? `<br/><strong>Access:</strong> External Guest Invitation (1-click join)` : '';
    const providerRow = data.providerLabel ? `<br/><strong>Room Provider:</strong> ${escapeHtml(data.providerLabel)}` : '';
    const html = wrapEmailLayout(
      data.isGuest ? 'Guest Meeting Invitation' : data.teamLabel ? `${data.teamLabel} Meeting` : data.isExecutiveOrganizer ? 'Leadership Meeting Invitation' : 'Team Meeting Invite',
      data.meetingTitle || 'Questo Sync',
      `<p>You have been invited to join a live QuestO video call.</p>
       <p><strong>Organizer:</strong> ${organizerLine}${teamRow}${guestRow}${providerRow}<br/>
       <strong>When:</strong> ${escapeHtml(data.scheduledAt || 'Scheduled')}<br/>
       <strong>Duration:</strong> ${data.duration || 30} minutes<br/>
       <strong>Joining Link:</strong> <a href="${escapeHtml(joinUrl)}" style="color:#4f46e5;">${escapeHtml(joinUrl)}</a></p>
       ${agendaHtml}
       ${calendarButtonsHtml}`,
      'Join Video Call',
      joinUrl
    );
    const text = `Meeting Invite${teamTag}: ${data.meetingTitle}\nOrganizer: ${data.isExecutiveOrganizer ? `${data.organizerName || 'Leadership'} (${organizerSender})` : `${data.organizerName || ''} (${data.organizerEmail || ''})`}${data.teamLabel ? `\nTeam: ${data.teamLabel}` : ''}${data.providerLabel ? `\nRoom Provider: ${data.providerLabel}` : ''}\nWhen: ${data.scheduledAt} (${data.duration || 30} mins)\nJoin Video Call: ${joinUrl}\nAdd to Google Calendar: ${googleCalUrl}${safeRemoteIcs ? `\nDownload .ics: ${safeRemoteIcs}` : ''}${data.hasIcsAttachment ? `\nCalendar Attachment: invite.ics attached to this email.` : ''}\n\nAgenda:\n${(data.agenda || []).join('\n')}`;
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

  if (kind === 'user_credentials_invite' || kind === 'credentials_reset') {
    const isReset = kind === 'credentials_reset';
    const orgLabel = data.companyName || 'QuestO Workspace';
    const roleLabel = String(data.role || 'ENGINEER').replace(/_/g, ' ');
    const positionLabel = data.position || roleLabel;
    const ctaUrl = data.inviteLink || loginUrl;
    const inviteCodeBlock = data.inviteCode
      ? `<div style="margin-top:6px;"><strong>Workspace Code:</strong> <code style="background:#ffffff;padding:3px 8px;border-radius:6px;border:1px solid #cbd5e1;font-weight:700;color:#4f46e5;letter-spacing:0.06em;">${escapeHtml(data.inviteCode)}</code></div>`
      : '';

    const subject = isReset
      ? `[${orgLabel}] Your QuestO login credentials have been reset`
      : `[${orgLabel}] Welcome to QuestO — Your login credentials & ${positionLabel} role`;

    const html = wrapEmailLayout(
      isReset ? 'Credentials Reset' : `${orgLabel} Onboarding`,
      isReset ? `Updated Sign-In Credentials, ${firstName}` : `Welcome to ${orgLabel}, ${firstName}`,
      `<p>Hi ${escapeHtml(firstName)},</p>
       <p>${
         isReset
           ? `Your organizational administrator has reset your workspace credentials at <strong>${escapeHtml(orgLabel)}</strong>.`
           : `Your account has been provisioned at <strong>${escapeHtml(orgLabel)}</strong>.`
       }</p>
       <div style="margin:16px 0;padding:14px 16px;border-radius:14px;background:#f8fafc;border:1px solid #e2e8f0;">
         <div style="font-size:12px;margin-bottom:6px;"><strong>Position:</strong> ${escapeHtml(positionLabel)}${data.department ? ` · ${escapeHtml(data.department)}` : ''}</div>
         <div style="font-size:12px;margin-bottom:10px;"><strong>RBAC Role:</strong> <span style="display:inline-block;padding:2px 8px;border-radius:999px;background:#eef2ff;color:#4338ca;font-weight:700;font-size:11px;">${escapeHtml(roleLabel)}</span></div>
         <div style="border-top:1px solid #e2e8f0;padding-top:10px;font-size:12px;">
           <div style="margin-bottom:4px;"><strong>Login Portal:</strong> <a href="${escapeHtml(ctaUrl)}" style="color:#4f46e5;">${escapeHtml(ctaUrl)}</a></div>
           <div style="margin-bottom:4px;"><strong>Email:</strong> <code style="background:#ffffff;padding:2px 6px;border-radius:6px;border:1px solid #e2e8f0;">${escapeHtml(data.email || '')}</code></div>
           <div><strong>Temporary Password:</strong> <code style="background:#ffffff;padding:3px 8px;border-radius:6px;border:1px solid #cbd5e1;font-weight:700;color:#0f172a;letter-spacing:0.03em;">${escapeHtml(data.tempPassword || '')}</code></div>
           ${inviteCodeBlock}
         </div>
       </div>
       ${data.customNote ? `<p style="padding:12px 14px;border-radius:12px;background:#eef2ff;color:#312e81;">${escapeHtml(data.customNote)}</p>` : ''}
       <p style="font-size:12px;color:#b45309;background:#fffbeb;border:1px solid #fde68a;padding:10px 12px;border-radius:10px;">
         <strong>Sign-In Options:</strong> Sign in directly with your Email + Temporary Password (you'll be prompted to set a new password right away), or click <strong>Continue with Google</strong> with <strong>${escapeHtml(data.email || '')}</strong>.
       </p>`,
      'Sign In to QuestO',
      ctaUrl
    );

    const text = [
      `Hi ${firstName},`,
      '',
      isReset
        ? `Your QuestO credentials for ${orgLabel} have been reset.`
        : `Welcome to ${orgLabel}! Your QuestO workspace account has been provisioned.`,
      '',
      `Position: ${positionLabel}${data.department ? ` (${data.department})` : ''}`,
      `Assigned Role: ${roleLabel}`,
      '',
      `Login Portal: ${ctaUrl}`,
      `Email: ${data.email || ''}`,
      `Temporary Password: ${data.tempPassword || ''}`,
      data.inviteCode ? `Workspace Code: ${data.inviteCode}` : '',
      '',
      'You can sign in with Email + Temporary Password (and rotate your password immediately) OR click "Continue with Google" with this email.',
      data.customNote ? `\nNote from your admin:\n${data.customNote}` : '',
    ]
      .filter(Boolean)
      .join('\n');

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
