import { env } from '../config/env.js';
import { store, WorkspaceSheetsAuthRecord } from '../store/memoryStore.js';
import { DataService } from './dataService.js';
import { forwardToN8n, n8nOrgContext } from './slackService.js';
import { getWorkspaceName } from './workspaceService.js';
import { OutboxService } from './outboxService.js';
import { RedisService } from './redisService.js';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEET_TABS = ['Overview', 'Team', 'Tasks', 'Standups', 'Leaves', 'Meetings', 'Talent'] as const;

let persistHook: (() => void) | null = null;
export function registerSheetsPersistHook(fn: () => void): void {
  persistHook = fn;
}

function nowStamp(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function normalizeOrgKey(orgId?: string): string {
  const clean = String(orgId || '').trim().toLowerCase();
  return clean || 'default';
}

function getGoogleClientCreds(): { clientId: string; clientSecret: string } {
  const saved = store.oauthApps.sheets || store.oauthApps.mail;
  return {
    clientId: env.googleClientId || saved?.clientId || '',
    clientSecret: env.googleClientSecret || saved?.clientSecret || '',
  };
}

async function ensureValidAccessToken(rec: WorkspaceSheetsAuthRecord, forceRefresh = false): Promise<string> {
  const stillFresh = !forceRefresh && rec.accessToken && (!rec.expiresAt || Date.now() + 60_000 < rec.expiresAt);
  if (stillFresh) return rec.accessToken;
  if (!rec.refreshToken) return rec.accessToken;

  const { clientId, clientSecret } = getGoogleClientCreds();
  if (!clientId || !clientSecret) return rec.accessToken;

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: rec.refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || `Google token refresh failed (HTTP ${res.status})`);
  }
  rec.accessToken = json.access_token;
  rec.expiresAt = Date.now() + Math.max(300, Number(json.expires_in) || 3600) * 1000;
  persistHook?.();
  return rec.accessToken;
}

async function sheetsFetch(
  rec: WorkspaceSheetsAuthRecord,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  let token = await ensureValidAccessToken(rec, false);
  let res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    signal: init.signal || AbortSignal.timeout(15_000),
  });
  if (res.status === 401 && rec.refreshToken) {
    token = await ensureValidAccessToken(rec, true);
    res = await fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      signal: init.signal || AbortSignal.timeout(15_000),
    });
  }
  return res;
}

async function createFormattedSpreadsheet(
  rec: WorkspaceSheetsAuthRecord,
  workspaceLabel: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string }> {
  const title = `QuestO — ${workspaceLabel} Live Ops`;
  const createBody = {
    properties: { title },
    sheets: SHEET_TABS.map((tabName, index) => ({
      properties: {
        sheetId: index + 1,
        title: tabName,
        gridProperties: {
          rowCount: 500,
          columnCount: 12,
          frozenRowCount: 1,
        },
      },
    })),
  };

  const res = await sheetsFetch(rec, SHEETS_API_BASE, {
    method: 'POST',
    body: JSON.stringify(createBody),
  });
  const json = (await res.json().catch(() => ({}))) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.spreadsheetId) {
    throw new Error(json.error?.message || `Could not create Google Sheet (HTTP ${res.status})`);
  }

  // Style the top header banner row across all 7 tabs
  const formatRequests = SHEET_TABS.map((_, index) => ({
    repeatCell: {
      range: { sheetId: index + 1, startRowIndex: 0, endRowIndex: 1 },
      cell: {
        userEnteredFormat: {
          backgroundColor: { red: 0.094, green: 0.094, blue: 0.106 },
          textFormat: {
            foregroundColor: { red: 1, green: 1, blue: 1 },
            bold: true,
            fontSize: 10,
          },
          verticalAlignment: 'MIDDLE',
        },
      },
      fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment)',
    },
  }));

  await sheetsFetch(rec, `${SHEETS_API_BASE}/${encodeURIComponent(json.spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: formatRequests }),
  }).catch(() => null);

  return {
    spreadsheetId: json.spreadsheetId,
    spreadsheetUrl: json.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${json.spreadsheetId}/edit`,
    title,
  };
}

async function verifyOrRepairSpreadsheetTabs(
  rec: WorkspaceSheetsAuthRecord,
  workspaceLabel: string
): Promise<void> {
  if (!rec.spreadsheetId) {
    const created = await createFormattedSpreadsheet(rec, workspaceLabel);
    rec.spreadsheetId = created.spreadsheetId;
    rec.spreadsheetUrl = created.spreadsheetUrl;
    rec.spreadsheetTitle = created.title;
    return;
  }

  const metaRes = await sheetsFetch(
    rec,
    `${SHEETS_API_BASE}/${encodeURIComponent(rec.spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`
  );
  if (metaRes.status === 404 || metaRes.status === 403) {
    // User deleted or revoked the old sheet — create a fresh one automatically
    const created = await createFormattedSpreadsheet(rec, workspaceLabel);
    rec.spreadsheetId = created.spreadsheetId;
    rec.spreadsheetUrl = created.spreadsheetUrl;
    rec.spreadsheetTitle = created.title;
    return;
  }
  if (!metaRes.ok) {
    const errJson = (await metaRes.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errJson.error?.message || `Google Sheets metadata check failed (HTTP ${metaRes.status})`);
  }

  const meta = (await metaRes.json()) as {
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  if (meta.spreadsheetUrl) rec.spreadsheetUrl = meta.spreadsheetUrl;
  if (meta.properties?.title) rec.spreadsheetTitle = meta.properties.title;

  const existingTabs = new Set((meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean));
  const missingTabs = SHEET_TABS.filter((t) => !existingTabs.has(t));
  if (missingTabs.length > 0) {
    await sheetsFetch(rec, `${SHEETS_API_BASE}/${encodeURIComponent(rec.spreadsheetId)}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { rowCount: 500, columnCount: 12, frozenRowCount: 1 },
            },
          },
        })),
      }),
    });
  }
}

function cell(v: unknown): string | number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v === null || v === undefined) return '';
  return String(v).replace(/\r\n/g, '\n');
}

export function getWorkspaceSheetsConnection(orgId?: string): WorkspaceSheetsAuthRecord | undefined {
  const key = normalizeOrgKey(orgId);
  return store.workspaceSheetsAuth[key] || (key !== 'default' ? undefined : Object.values(store.workspaceSheetsAuth)[0]);
}

export async function connectAndProvisionWorkspaceSheet(params: {
  orgId?: string;
  account: string;
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}): Promise<{
  record: WorkspaceSheetsAuthRecord;
  rowsSynced: number;
  createdNew: boolean;
}> {
  const key = normalizeOrgKey(params.orgId);
  const existing = store.workspaceSheetsAuth[key];
  const sameAccount = existing && existing.account.toLowerCase() === params.account.toLowerCase();

  const rec: WorkspaceSheetsAuthRecord = {
    orgId: key,
    account: params.account,
    accessToken: params.accessToken,
    refreshToken: params.refreshToken || (sameAccount ? existing?.refreshToken : undefined),
    expiresAt: Date.now() + Math.max(300, Number(params.expiresIn) || 3600) * 1000,
    spreadsheetId: sameAccount ? existing?.spreadsheetId || '' : '',
    spreadsheetUrl: sameAccount ? existing?.spreadsheetUrl || '' : '',
    spreadsheetTitle: sameAccount ? existing?.spreadsheetTitle || '' : '',
    connectedAt: existing?.connectedAt || nowStamp(),
    lastSyncAt: '',
    rowsSynced: existing?.rowsSynced || 0,
  };

  const hadSheet = Boolean(rec.spreadsheetId);
  store.workspaceSheetsAuth[key] = rec;

  const syncResult = await syncWorkspaceGoogleSheet(key, hadSheet ? 'oauth_reconnect' : 'oauth_provision');
  return {
    record: rec,
    rowsSynced: syncResult.rowsSynced,
    createdNew: !hadSheet,
  };
}

export async function syncWorkspaceGoogleSheet(
  orgId?: string,
  reason = 'live_sync'
): Promise<{
  synced: boolean;
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  rowsSynced: number;
  account: string;
}> {
  const key = normalizeOrgKey(orgId);
  const rec = store.workspaceSheetsAuth[key];
  if (!rec) {
    throw new Error('No Google Sheets OAuth connection found for this workspace.');
  }

  const effectiveOrg = rec.orgId === 'default' ? undefined : rec.orgId;
  const workspaceLabel = getWorkspaceName(rec.orgId) || (rec.orgId === 'default' ? 'Workspace' : rec.orgId.toUpperCase());

  await verifyOrRepairSpreadsheetTabs(rec, workspaceLabel);

  const [team, tasks, eods, leaves, meetings, applicants] = await Promise.all([
    DataService.getTeam(effectiveOrg),
    DataService.getTasks(effectiveOrg),
    DataService.getEods(effectiveOrg),
    DataService.getLeaves(effectiveOrg),
    DataService.getMeetings(effectiveOrg),
    DataService.getApplicants(effectiveOrg),
  ]);

  const syncedAt = nowStamp();
  const doneTasks = tasks.filter((t) => t.status === 'Done').length;
  const inProgTasks = tasks.filter((t) => t.status === 'In Progress' || t.status === 'In Review').length;
  const blockedTasks = tasks.filter((t) => t.priority === 'P0 - Blocker' || Boolean(t.blockerDetails)).length;
  const pendingLeaves = leaves.filter((l) => l.status === 'Pending').length;
  const activeBlockers = eods.filter((e) => e.hasBlocker).length;

  const overviewRows: Array<Array<string | number>> = [
    ['Metric', 'Value', 'Notes'],
    ['Workspace', workspaceLabel, `Org ID: ${rec.orgId}`],
    ['Connected Google Account', rec.account, `Sync trigger: ${reason}`],
    ['Last Synced (UTC)', syncedAt, 'Auto-synced live by QuestO + n8n'],
    ['Team Members', team.length, `${team.filter((m) => m.status === 'Active').length} active`],
    ['Total Tasks', tasks.length, `${doneTasks} done · ${inProgTasks} active · ${blockedTasks} P0/blocked`],
    ['Standup Updates', eods.length, `${activeBlockers} standup(s) with blockers`],
    ['Leave Requests', leaves.length, `${pendingLeaves} pending approval`],
    ['Scheduled Meetings', meetings.filter((m) => m.status === 'Scheduled').length, `${meetings.length} total meetings`],
    ['Hiring Applicants', applicants.length, `${applicants.filter((a) => a.decision === 'Selected' || a.decision === 'Offer Extended').length} selected/offered`],
  ];

  const teamRows: Array<Array<string | number>> = [
    ['Name', 'Email', 'Role', 'Title', 'Department', 'Status', 'Level', 'Total XP', 'Tasks Completed', 'Streak (Days)'],
    ...team.map((m) => [
      cell(m.name),
      cell(m.email),
      cell(m.role),
      cell(m.title),
      cell(m.department),
      cell(m.status),
      cell(m.level),
      cell(m.totalXp),
      cell(m.tasksCompleted),
      cell(m.streakDays),
    ]),
  ];

  const taskRows: Array<Array<string | number>> = [
    ['Task ID', 'Title', 'Status', 'Priority', 'Assignee', 'Assignee Email', 'XP Bounty', 'Repo', 'Deadline', 'Blocker Details'],
    ...tasks.map((t) => [
      cell(t.taskId),
      cell(t.title),
      cell(t.status),
      cell(t.priority),
      cell(t.assignee),
      cell(t.assigneeEmail),
      cell(t.xpBounty),
      cell(t.repo || ''),
      cell(t.deadline),
      cell(t.blockerDetails || ''),
    ]),
  ];

  const standupRows: Array<Array<string | number>> = [
    ['Update ID', 'Timestamp', 'Member', 'Email', 'Done Yesterday', 'Planned Today', 'Blockers', 'Has Blocker', 'Sentiment', 'Review Status'],
    ...eods.map((e) => [
      cell(e.updateId),
      cell(e.timestamp),
      cell(e.internName),
      cell(e.internEmail),
      cell(e.doneYesterday),
      cell(e.plannedToday),
      cell(e.blockers),
      e.hasBlocker ? 'YES' : 'NO',
      cell(e.sentimentHealth),
      cell(e.reviewStatus),
    ]),
  ];

  const leaveRows: Array<Array<string | number>> = [
    ['Leave ID', 'Employee', 'Email', 'Type', 'Start Date', 'End Date', 'Days', 'Status', 'Reason', 'Submitted At'],
    ...leaves.map((l) => [
      cell(l.leaveId),
      cell(l.employeeName),
      cell(l.employeeEmail),
      cell(l.leaveType),
      cell(l.startDate),
      cell(l.endDate),
      cell(l.daysCount),
      cell(l.status),
      cell(l.reason),
      cell(l.submittedAt),
    ]),
  ];

  const meetingRows: Array<Array<string | number>> = [
    ['Meeting ID', 'Title', 'Scheduled At', 'Duration (min)', 'Type', 'Status', 'Organizer', 'Attendees', 'Meet Link'],
    ...meetings.map((m) => [
      cell(m.meetingId),
      cell(m.title),
      cell(m.scheduledAt),
      cell(m.duration),
      cell(m.type),
      cell(m.status),
      cell(m.createdBy),
      cell([...(m.attendees || []), ...(m.guests || [])].join(', ')),
      cell(m.meetLink),
    ]),
  ];

  const talentRows: Array<Array<string | number>> = [
    ['Applicant ID', 'Name', 'Email', 'Role', 'Decision', 'Skills', 'GitHub', 'Resume URL', 'Applied At'],
    ...applicants.map((a) => [
      cell(a.appId),
      cell(a.name),
      cell(a.email),
      cell(a.role),
      cell(a.decision),
      cell(a.skills),
      cell(a.githubUrl || ''),
      cell(a.resumeUrl),
      cell(a.timestamp),
    ]),
  ];

  // Clear previous contents first so deleted rows don't linger
  await sheetsFetch(rec, `${SHEETS_API_BASE}/${encodeURIComponent(rec.spreadsheetId)}/values:batchClear`, {
    method: 'POST',
    body: JSON.stringify({
      ranges: SHEET_TABS.map((tab) => `${tab}!A1:L500`),
    }),
  });

  const writeRes = await sheetsFetch(
    rec,
    `${SHEETS_API_BASE}/${encodeURIComponent(rec.spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Overview!A1', values: overviewRows },
          { range: 'Team!A1', values: teamRows },
          { range: 'Tasks!A1', values: taskRows },
          { range: 'Standups!A1', values: standupRows },
          { range: 'Leaves!A1', values: leaveRows },
          { range: 'Meetings!A1', values: meetingRows },
          { range: 'Talent!A1', values: talentRows },
        ],
      }),
    }
  );
  if (!writeRes.ok) {
    const errJson = (await writeRes.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errJson.error?.message || `Google Sheets write failed (HTTP ${writeRes.status})`);
  }

  const totalRows =
    team.length + tasks.length + eods.length + leaves.length + meetings.length + applicants.length;
  rec.lastSyncAt = syncedAt;
  rec.rowsSynced = totalRows;

  const connector = store.integrations.find((c) => c.id === 'sheets');
  if (connector) {
    connector.enabled = true;
    connector.connectedAccount = rec.account;
    connector.target = rec.spreadsheetUrl;
    connector.eventsIngested = totalRows;
    connector.lastSyncAt = syncedAt;
  }
  persistHook?.();

  n8nOrgContext.run({ orgId: rec.orgId }, () => {
    forwardToN8n('questo-sheets', {
      type: reason === 'oauth_provision' ? 'SHEETS_PROVISIONED' : 'SHEETS_SYNCED',
      orgId: rec.orgId,
      workspaceName: workspaceLabel,
      account: rec.account,
      spreadsheetId: rec.spreadsheetId,
      spreadsheetUrl: rec.spreadsheetUrl,
      spreadsheetTitle: rec.spreadsheetTitle,
      rowsSynced: totalRows,
      reason,
    });
  });

  return {
    synced: true,
    spreadsheetId: rec.spreadsheetId,
    spreadsheetUrl: rec.spreadsheetUrl,
    spreadsheetTitle: rec.spreadsheetTitle,
    rowsSynced: totalRows,
    account: rec.account,
  };
}

export function scheduleWorkspaceSheetSync(orgId?: string, reason = 'data_mutation'): void {
  const key = normalizeOrgKey(orgId);
  const targetRec = store.workspaceSheetsAuth[key] || (key !== 'default' ? store.workspaceSheetsAuth.default : undefined);
  if (!targetRec) return;

  const targetKey = targetRec.orgId;
  void RedisService.scheduleDebouncedTask(`sheets:${targetKey}`, 2000, async () => {
    await OutboxService.enqueueJob({
      orgId: targetKey,
      jobType: 'sync_sheets',
      routingKey: 'sync.sheets',
      payload: { orgId: targetKey, reason },
      idempotencyKey: `sheets:${targetKey}:${Math.floor(Date.now() / 2000)}`,
    }).catch((err) => {
      console.warn(`[googleSheetsService] Outbox enqueue failed for org "${targetKey}":`, err instanceof Error ? err.message : err);
    });
  });
}

export function disconnectWorkspaceSheet(orgId?: string): void {
  const key = normalizeOrgKey(orgId);
  delete store.workspaceSheetsAuth[key];
  if (Object.keys(store.workspaceSheetsAuth).length === 0) {
    delete store.integrationSecrets.sheets;
  }
  persistHook?.();
}
