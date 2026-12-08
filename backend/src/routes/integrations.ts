import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Request, Response, Router } from 'express';
import { env } from '../config/env.js';
import { callGasGateway } from '../services/gasGateway.js';
import { handleGoogleAuthCallback, isWorkspaceCreator, joinOrLoginViaSlackOAuth } from '../services/workspaceService.js';
import { computeEffectivePermissions, verifyAuthToken } from '../services/userAuthService.js';
import {
  clearCachedMailbox,
  getSmtpConfig,
  isHostingerMailConfigured,
  isMailConfigured,
  isSmtpConfigured,
  listHostingerInboxMessages,
  resolveHostingerMailbox,
  SmtpConfig,
  verifySmtpConnection,
} from '../services/mailService.js';
import {
  assertSafeOutboundUrl,
  assertSafeSmtpHost,
  isValidGitHubRepoSlug,
  sanitizeRelativeRedirect,
  signOAuthState,
  verifyOAuthState,
} from '../utils/security.js';
import {
  IntegrationProviderId,
  IntegrationSignalRecord,
  PullRequestRecord,
  store,
  TaskRecord,
} from '../store/memoryStore.js';
import { ActivityLedger, resolveSlackOrg } from '../services/activityLedger.js';
import { StandupAgent } from '../services/standupAgent.js';
import { handleCardAction } from '../services/meetingNotesService.js';
import { mayAssignTasks } from './leaveRebalance.js';
import { isInternalIntegration, n8nOrgContext, SlackService } from '../services/slackService.js';
import { DataService, registerWorkspaceMutationHook, resolveRequestOrgId } from '../services/dataService.js';
import {
  connectAndProvisionWorkspaceSheet,
  disconnectWorkspaceSheet,
  getWorkspaceSheetsConnection,
  registerSheetsPersistHook,
  scheduleWorkspaceSheetSync,
  syncWorkspaceGoogleSheet,
} from '../services/googleSheetsService.js';

export const integrationsRouter = Router();

const INTEGRATION_ADMIN_ROLES = new Set(['SUPER_ADMIN', 'CEO', 'CTO', 'CMO', 'CBO', 'HR']);

interface VerifiedIntegrationCaller {
  email: string;
  role: string;
  orgId: string;
  isSuperAdmin: boolean;
}

function readBearerPayload(req: Request) {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  return bearer ? verifyAuthToken(bearer) : null;
}

function resolveCallerIdentity(req: Request): {
  authenticated: boolean;
  orgId: string;
  actorEmail: string;
  isSuperAdmin: boolean;
} {
  const payload = readBearerPayload(req);
  const rawOrg =
    resolveRequestOrgId(req) ||
    String(req.query.companyId || req.body?.companyId || payload?.orgId || '').trim();
  const orgId = rawOrg.toLowerCase() || 'default';
  const isSuperAdmin = payload?.role === 'SUPER_ADMIN';
  const headerActor = String(req.headers['x-questo-actor'] || '').trim().toLowerCase();

  if (!payload) {
    return { authenticated: false, orgId, actorEmail: '', isSuperAdmin: false };
  }
  const actorEmail = isSuperAdmin ? headerActor || payload.email.toLowerCase() : payload.email.toLowerCase();
  return { authenticated: true, orgId, actorEmail, isSuperAdmin };
}

async function authorizeIntegrationAction(
  req: Request,
  res: Response,
  id: IntegrationProviderId | 'oauth_config' | 'sheets_webhook'
): Promise<VerifiedIntegrationCaller | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ status: 'error', message: 'Authentication token is required.' });
    return null;
  }
  const payload = verifyAuthToken(bearer);
  if (!payload) {
    res.status(401).json({ status: 'error', message: 'Invalid or expired session token.' });
    return null;
  }

  const headerOrg = resolveRequestOrgId(req);
  const rawBodyOrg = typeof req.body?.companyId === 'string' ? req.body.companyId.trim() : '';
  const canonicalOrg = headerOrg || rawBodyOrg || payload.orgId || '';
  const effectiveOrg = (
    payload.role === 'SUPER_ADMIN'
      ? canonicalOrg
      : headerOrg || payload.orgId || ''
  ).toLowerCase() || 'default';

  const headerActor = String(req.headers['x-questo-actor'] || '').trim().toLowerCase();
  const actingEmail =
    payload.role === 'SUPER_ADMIN' && headerActor ? headerActor : payload.email.toLowerCase();

  const dbUser = await DataService.getWorkspaceUserByEmail(payload.email, effectiveOrg);
  if (dbUser && dbUser.status === 'Suspended') {
    res.status(403).json({ status: 'error', message: 'Your account is suspended.' });
    return null;
  }
  if (
    payload.role !== 'SUPER_ADMIN' &&
    dbUser?.orgId &&
    effectiveOrg !== 'default' &&
    dbUser.orgId.toLowerCase() !== effectiveOrg
  ) {
    res.status(403).json({ status: 'error', message: 'Cross-organization integration access denied.' });
    return null;
  }
  if (
    payload.role !== 'SUPER_ADMIN' &&
    payload.orgId &&
    effectiveOrg !== 'default' &&
    payload.orgId.toLowerCase() !== effectiveOrg &&
    !(dbUser?.orgId && dbUser.orgId.toLowerCase() === effectiveOrg)
  ) {
    res.status(403).json({ status: 'error', message: 'Cross-organization integration access denied.' });
    return null;
  }

  // GitHub OAuth & personal sync/disconnect belong to each signed-in user personally.
  if (id === 'github') {
    return {
      email: actingEmail,
      role: payload.role,
      orgId: effectiveOrg,
      isSuperAdmin: payload.role === 'SUPER_ADMIN',
    };
  }

  if (dbUser) {
    const creator = Boolean(dbUser.isCreator) || isWorkspaceCreator(dbUser.orgId || effectiveOrg, dbUser.email);
    const perms = computeEffectivePermissions(dbUser.role, dbUser.permissionGrants, dbUser.permissionRevokes, creator);
    const isHierarchy = INTEGRATION_ADMIN_ROLES.has(dbUser.role) || creator;
    const canManage =
      isHierarchy &&
      (dbUser.role === 'SUPER_ADMIN' || creator || perms.includes('manage_settings') || perms.includes('manage_users'));
    if (!canManage) {
      res.status(403).json({
        status: 'error',
        message: 'Only Hierarchy admins with Settings permission can modify integrations.',
      });
      return null;
    }
    return { email: actingEmail, role: dbUser.role, orgId: effectiveOrg, isSuperAdmin: dbUser.role === 'SUPER_ADMIN' };
  }

  const creator = isWorkspaceCreator(payload.orgId || effectiveOrg, payload.email);
  const perms = computeEffectivePermissions(payload.role, undefined, undefined, creator);
  const isHierarchy = INTEGRATION_ADMIN_ROLES.has(payload.role) || creator;
  const canManage =
    isHierarchy &&
    (payload.role === 'SUPER_ADMIN' || creator || perms.includes('manage_settings') || perms.includes('manage_users'));
  if (!canManage) {
    res.status(403).json({
      status: 'error',
      message: 'Only Hierarchy admins with Settings permission can modify integrations.',
    });
    return null;
  }
  return { email: actingEmail, role: payload.role, orgId: effectiveOrg, isSuperAdmin: payload.role === 'SUPER_ADMIN' };
}

const TASK_ID_REGEX = /\b(QST-(?:[A-Z]+-)?\d+)\b/i;
const PERSIST_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.questo-integrations.json'
);

const CURRENT_INTEGRATIONS_SCHEMA = 2;

interface PersistedIntegrationsState {
  schemaVersion?: number;
  oauthApps?: typeof store.oauthApps;
  integrationSecrets?: typeof store.integrationSecrets;
  developerGithubAuth?: typeof store.developerGithubAuth;
  workspaceSlackAuth?: typeof store.workspaceSlackAuth;
  workspaceSheetsAuth?: typeof store.workspaceSheetsAuth;
  orgIntegrations?: typeof store.orgIntegrations;
  orgManuallyDisconnected?: typeof store.orgManuallyDisconnected;
  manuallyDisconnected?: Partial<Record<string, boolean>>;
  connectors?: Array<{
    id: IntegrationProviderId;
    enabled: boolean;
    target: string;
    connectedAccount?: string;
    eventsIngested: number;
    lastSyncAt: string;
  }>;
}

const manuallyDisconnected: Partial<Record<string, boolean>> = {};

function userGithubKey(orgId: string, email: string): string {
  const o = orgId.trim().toLowerCase() || 'default';
  const e = email.trim().toLowerCase();
  return e ? `${o}::${e}` : '';
}

function getUserGithubAuth(orgId: string, email?: string) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return undefined;
  return store.developerGithubAuth[userGithubKey(orgId, cleanEmail)];
}

function getOrgConnectorState(orgId: string, id: IntegrationProviderId) {
  const key = orgId.trim().toLowerCase() || 'default';
  return store.orgIntegrations[key]?.[id];
}

function setOrgConnectorState(
  orgId: string,
  id: IntegrationProviderId,
  patch: Partial<{
    enabled: boolean;
    target: string;
    connectedAccount?: string;
    eventsIngested: number;
    lastSyncAt: string;
    accessToken?: string;
  }>
) {
  const key = orgId.trim().toLowerCase() || 'default';
  if (!store.orgIntegrations[key]) store.orgIntegrations[key] = {};
  const prev = store.orgIntegrations[key][id] || {
    enabled: false,
    target: '',
    eventsIngested: 0,
    lastSyncAt: '',
  };
  store.orgIntegrations[key][id] = { ...prev, ...patch };
  return store.orgIntegrations[key][id]!;
}

function isOrgManuallyDisconnected(orgId: string, id: IntegrationProviderId): boolean {
  const key = orgId.trim().toLowerCase() || 'default';
  return Boolean(store.orgManuallyDisconnected[key]?.[id]);
}

function setOrgManuallyDisconnected(orgId: string, id: IntegrationProviderId, value: boolean) {
  const key = orgId.trim().toLowerCase() || 'default';
  if (!store.orgManuallyDisconnected[key]) store.orgManuallyDisconnected[key] = {};
  if (value) store.orgManuallyDisconnected[key][id] = true;
  else delete store.orgManuallyDisconnected[key][id];
}

function loadPersistedIntegrations(): void {
  try {
    if (!fs.existsSync(PERSIST_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(PERSIST_PATH, 'utf8')) as PersistedIntegrationsState;
    if (raw.oauthApps) Object.assign(store.oauthApps, raw.oauthApps);

    if (raw.schemaVersion !== CURRENT_INTEGRATIONS_SCHEMA) {
      // Purge v1 global singletons (e.g. shared @Quick-Genius GitHub token & cross-org connectors).
      if (raw.integrationSecrets?.mail) {
        store.integrationSecrets.mail = raw.integrationSecrets.mail;
      }
      if (raw.workspaceSheetsAuth) Object.assign(store.workspaceSheetsAuth, raw.workspaceSheetsAuth);
      savePersistedIntegrations();
      return;
    }

    if (raw.integrationSecrets?.mail) store.integrationSecrets.mail = raw.integrationSecrets.mail;
    if (raw.developerGithubAuth) {
      for (const [k, rec] of Object.entries(raw.developerGithubAuth)) {
        if (k.includes('::') && rec?.email) store.developerGithubAuth[k] = rec;
      }
    }
    if (raw.workspaceSlackAuth) Object.assign(store.workspaceSlackAuth, raw.workspaceSlackAuth);
    if (raw.workspaceSheetsAuth) Object.assign(store.workspaceSheetsAuth, raw.workspaceSheetsAuth);
    if (raw.orgIntegrations) Object.assign(store.orgIntegrations, raw.orgIntegrations);
    if (raw.orgManuallyDisconnected) Object.assign(store.orgManuallyDisconnected, raw.orgManuallyDisconnected);
  } catch (err) {
    console.warn('[integrations] Could not load persisted state:', err);
  }
}

let persistChain: Promise<void> = Promise.resolve();

function savePersistedIntegrations(): void {
  const data: PersistedIntegrationsState = {
    schemaVersion: CURRENT_INTEGRATIONS_SCHEMA,
    oauthApps: store.oauthApps,
    integrationSecrets: store.integrationSecrets.mail ? { mail: store.integrationSecrets.mail } : {},
    developerGithubAuth: store.developerGithubAuth,
    workspaceSlackAuth: store.workspaceSlackAuth,
    workspaceSheetsAuth: store.workspaceSheetsAuth,
    orgIntegrations: store.orgIntegrations,
    orgManuallyDisconnected: store.orgManuallyDisconnected,
  };
  const json = JSON.stringify(data, null, 2);
  persistChain = persistChain
    .then(() => fs.promises.writeFile(PERSIST_PATH, json, { mode: 0o600 }))
    .catch((err) => {
      console.warn('[integrations] Could not save persisted state:', err);
    });
}

loadPersistedIntegrations();
registerSheetsPersistHook(() => savePersistedIntegrations());
registerWorkspaceMutationHook((orgId, label) => {
  scheduleWorkspaceSheetSync(orgId, `auto:${label}`);
});

function nowTimestamp(): string {
  return new Date().toISOString().replace('T', ' ').substring(0, 19);
}

function pushSignal(signal: Omit<IntegrationSignalRecord, 'id' | 'timestamp'>): IntegrationSignalRecord {
  const entry: IntegrationSignalRecord = {
    id: `sig-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    timestamp: nowTimestamp(),
    ...signal,
  };
  store.integrationSignals.unshift(entry);
  if (store.integrationSignals.length > 50) store.integrationSignals.pop();
  return entry;
}

function isGoogleProvider(id: string): id is 'mail' | 'calendar' | 'sheets' {
  return id === 'mail' || id === 'calendar' || id === 'sheets';
}

function getEffectiveToken(id: IntegrationProviderId, orgId = 'default', actorEmail = ''): string {
  if (id === 'github') {
    return getUserGithubAuth(orgId, actorEmail)?.accessToken || '';
  }
  if (id === 'sheets') {
    return getWorkspaceSheetsConnection(orgId)?.accessToken || getOrgConnectorState(orgId, 'sheets')?.accessToken || '';
  }
  if (id === 'slack') {
    const cleanOrg = orgId.trim().toLowerCase() || 'default';
    return store.workspaceSlackAuth[cleanOrg]?.accessToken || getOrgConnectorState(orgId, 'slack')?.accessToken || '';
  }
  if (id === 'mail') {
    return (
      getOrgConnectorState(orgId, 'mail')?.accessToken ||
      (isSmtpConfigured() ? 'smtp-configured' : env.hostingerMailToken || '')
    );
  }
  return getOrgConnectorState(orgId, id)?.accessToken || '';
}

function primaryFrontendOrigin(): string {
  return env.frontendUrl.split(',')[0]?.trim().replace(/\/$/, '') || 'http://localhost:5173';
}

function getOAuthCreds(id: string): { clientId: string; clientSecret: string; appSlug?: string } {
  if (id === 'google' || isGoogleProvider(id)) {
    if (env.googleClientId && env.googleClientSecret) {
      return { clientId: env.googleClientId, clientSecret: env.googleClientSecret };
    }
    return store.oauthApps.mail || store.oauthApps[id as IntegrationProviderId] || { clientId: '', clientSecret: '' };
  }
  if (id === 'github') {
    if (env.githubClientId && env.githubClientSecret) {
      return { clientId: env.githubClientId, clientSecret: env.githubClientSecret };
    }
    return store.oauthApps.github || { clientId: '', clientSecret: '' };
  }
  if (id === 'slack') return { clientId: env.slackClientId, clientSecret: env.slackClientSecret };
  if (id === 'teams') return { clientId: env.msTeamsClientId, clientSecret: env.msTeamsClientSecret };
  return { clientId: '', clientSecret: '' };
}

function isOAuthConfigured(id: IntegrationProviderId): boolean {
  const { clientId, clientSecret } = getOAuthCreds(id);
  return Boolean(clientId && clientSecret);
}

function getEnrichedConnectors(orgId = 'default', actorEmail = '') {
  const cleanOrg = orgId.trim().toLowerCase() || 'default';
  const smtpCfg = getSmtpConfig();
  const smtpReady = isSmtpConfigured();
  const orgSheets = getWorkspaceSheetsConnection(cleanOrg);
  const wsSlack = store.workspaceSlackAuth[cleanOrg];
  const devGithub = getUserGithubAuth(cleanOrg, actorEmail);

  return store.integrations.filter((c) => !isInternalIntegration(c.id)).map((c) => {
    if (c.id === 'github') {
      const target = devGithub?.defaultRepo || devGithub?.repos?.[0] || '';
      const userPrCount = store.pullRequests.filter(
        (p) =>
          (!p.orgId || p.orgId.toLowerCase() === cleanOrg) &&
          (!p.ownerEmail || (actorEmail && p.ownerEmail.toLowerCase() === actorEmail.toLowerCase())) &&
          (devGithub?.githubLogin ? p.authorLogin.toLowerCase() === devGithub.githubLogin.toLowerCase() || p.ownerEmail?.toLowerCase() === actorEmail.toLowerCase() : false)
      ).length;
      return {
        ...c,
        enabled: Boolean(devGithub?.accessToken),
        connectedAccount: devGithub?.githubLogin ? `@${devGithub.githubLogin}` : undefined,
        target,
        oauthReady: isOAuthConfigured('github'),
        hasToken: Boolean(devGithub?.accessToken),
        publicUrl: env.publicUrl,
        frontendUrl: primaryFrontendOrigin(),
        lastSyncAt: devGithub?.connectedAt || '',
        eventsIngested: Math.max(devGithub?.eventsIngested || 0, userPrCount),
      };
    }

    const orgState = getOrgConnectorState(cleanOrg, c.id);
    const isDisconnected = isOrgManuallyDisconnected(cleanOrg, c.id);

    if (c.id === 'slack') {
      const token = wsSlack?.accessToken || orgState?.accessToken || '';
      const enabled = !isDisconnected && Boolean(wsSlack || orgState?.enabled);
      return {
        ...c,
        enabled,
        connectedAccount: enabled ? wsSlack?.teamName || orgState?.connectedAccount : undefined,
        target: wsSlack?.defaultChannelName || orgState?.target || '',
        oauthReady: isOAuthConfigured('slack'),
        hasToken: Boolean(token),
        publicUrl: env.publicUrl,
        frontendUrl: primaryFrontendOrigin(),
        lastSyncAt: orgState?.lastSyncAt || wsSlack?.connectedAt || '',
        eventsIngested: orgState?.eventsIngested || 0,
      };
    }

    if (c.id === 'sheets') {
      const token = orgSheets?.accessToken || orgState?.accessToken || '';
      const enabled = !isDisconnected && Boolean(orgSheets?.spreadsheetId || orgState?.enabled);
      return {
        ...c,
        enabled,
        connectedAccount: enabled ? orgSheets?.account || orgState?.connectedAccount : undefined,
        target: orgSheets?.spreadsheetUrl || orgState?.target || '',
        oauthReady: isOAuthConfigured('sheets'),
        hasToken: Boolean(token || orgSheets?.spreadsheetUrl),
        publicUrl: env.publicUrl,
        frontendUrl: primaryFrontendOrigin(),
        lastSyncAt: orgSheets?.lastSyncAt || orgState?.lastSyncAt || '',
        eventsIngested: orgSheets ? orgSheets.rowsSynced : orgState?.eventsIngested || 0,
      };
    }

    if (c.id === 'mail') {
      const token = orgState?.accessToken || (isSmtpConfigured() ? 'smtp-configured' : env.hostingerMailToken || '');
      const enabled = !isDisconnected && Boolean(orgState?.enabled || isMailConfigured());
      return {
        ...c,
        enabled,
        connectedAccount:
          orgState?.connectedAccount ||
          (smtpReady ? smtpCfg.from : isHostingerMailConfigured() ? env.hostingerMailFrom : undefined),
        target:
          orgState?.target ||
          (smtpReady ? `${smtpCfg.host}:${smtpCfg.port}` : isHostingerMailConfigured() ? env.hostingerMailFrom : ''),
        oauthReady: isOAuthConfigured('mail'),
        hasToken: Boolean(token || isMailConfigured()),
        publicUrl: env.publicUrl,
        frontendUrl: primaryFrontendOrigin(),
        lastSyncAt: orgState?.lastSyncAt || '',
        eventsIngested: orgState?.eventsIngested || 0,
      };
    }

    // teams, calendar — strictly org-scoped
    const token = orgState?.accessToken || '';
    const enabled = !isDisconnected && Boolean(orgState?.enabled);
    return {
      ...c,
      enabled,
      connectedAccount: enabled ? orgState?.connectedAccount : undefined,
      target: orgState?.target || (c.id === 'calendar' ? 'primary' : ''),
      oauthReady: isOAuthConfigured(c.id),
      hasToken: Boolean(token),
      publicUrl: env.publicUrl,
      frontendUrl: primaryFrontendOrigin(),
      lastSyncAt: orgState?.lastSyncAt || '',
      eventsIngested: orgState?.eventsIngested || 0,
    };
  });
}

/* n8n and other internal plumbing: invisible to users, so every /:id route treats it as unknown. */
integrationsRouter.param('id', (req: Request, res: Response, next, id: string) => {
  if (isInternalIntegration(String(id))) return res.status(404).json({ status: 'error', message: `Unknown integration "${id}"` });
  next();
});

/* ─── List Real Connectors & Telemetry ───────────────────────── */
integrationsRouter.get('/', (req: Request, res: Response) => {
  const { authenticated, orgId, actorEmail } = resolveCallerIdentity(req);
  if (!authenticated) {
    return res.status(401).json({ status: 'error', message: 'Authentication token is required.' });
  }
  const connectors = getEnrichedConnectors(orgId, actorEmail);
  const signals = store.integrationSignals
    .filter((sig) => {
      if (isInternalIntegration(sig.provider)) return false;
      if (sig.orgId && sig.orgId.toLowerCase() !== orgId) return false;
      if (!sig.orgId) return false;
      if (sig.provider === 'github' && sig.actorEmail && actorEmail && sig.actorEmail.toLowerCase() !== actorEmail) {
        return false;
      }
      return true;
    })
    .slice(0, 25);
  res.json({
    status: 'success',
    connectors,
    signals,
    authProviders: {
      googleAuthReady: isOAuthConfigured('mail'),
      githubReady: isOAuthConfigured('github'),
      slackReady: isOAuthConfigured('slack'),
      teamsReady: isOAuthConfigured('teams'),
    },
    summary: {
      connectedCount: connectors.filter((c) => c.enabled).length,
      totalConnectors: connectors.length,
      totalSignalsIngested: connectors.reduce((acc, c) => acc + c.eventsIngested, 0) + signals.length,
      criticalSignals: signals.filter((s) => s.severity === 'critical').length,
    },
  });
});

/* ─── Save OAuth App Credentials (Shared Google or Single) ───── */
integrationsRouter.post('/:id/oauth/config', async (req: Request, res: Response) => {
  if (!(await authorizeIntegrationAction(req, res, 'oauth_config'))) return;
  const id = String(req.params.id);
  const { clientId, clientSecret } = req.body || {};
  if (!clientId || !clientSecret) {
    return res.status(400).json({ status: 'error', message: 'clientId and clientSecret are required' });
  }
  const clean = {
    clientId: String(clientId).trim(),
    clientSecret: String(clientSecret).trim(),
  };

  if (id === 'google' || isGoogleProvider(id)) {
    store.oauthApps.mail = { ...(store.oauthApps.mail || {}), ...clean };
    store.oauthApps.calendar = { ...(store.oauthApps.calendar || {}), ...clean };
    store.oauthApps.sheets = { ...(store.oauthApps.sheets || {}), ...clean };
  } else {
    const key = id as IntegrationProviderId;
    store.oauthApps[key] = { ...(store.oauthApps[key] || {}), ...clean };
  }

  savePersistedIntegrations();
  res.json({ status: 'success', oauthReady: true });
});

/* ─── GitHub App Manifest Auto-Setup (Zero-Token Connect) ────── */
integrationsRouter.get('/github/manifest/callback', async (req: Request, res: Response) => {
  const code = String(req.query.code || '');
  if (!code) {
    return res.redirect(`${primaryFrontendOrigin()}/app/settings?oauth_error=missing_manifest_code`);
  }

  try {
    const convRes = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'QuestO',
      },
      signal: AbortSignal.timeout(10_000),
    });
    const conv = (await convRes.json()) as {
      client_id?: string;
      client_secret?: string;
      slug?: string;
      webhook_secret?: string;
      message?: string;
    };
    if (!convRes.ok || !conv.client_id || !conv.client_secret) {
      throw new Error(conv.message || `GitHub manifest conversion failed (HTTP ${convRes.status})`);
    }

    store.oauthApps.github = {
      clientId: conv.client_id,
      clientSecret: conv.client_secret,
      appSlug: conv.slug,
      webhookSecret: conv.webhook_secret,
    };
    savePersistedIntegrations();

    if (conv.slug) {
      return res.redirect(`https://github.com/apps/${encodeURIComponent(conv.slug)}/installations/new`);
    }
    return res.redirect(`${env.publicUrl}/api/integrations/github/oauth/start`);
  } catch (err) {
    const msg = encodeURIComponent(err instanceof Error ? err.message : 'GitHub app creation failed');
    return res.redirect(`${primaryFrontendOrigin()}/app/settings?oauth_error=${msg}`);
  }
});

interface OAuthStatePayload {
  [key: string]: unknown;
  email?: string;
  companyId?: string;
  returnTo?: string;
  provider?: string;
  mode?: 'workspace_connect' | 'user_join' | 'auth_login';
  role?: string;
  inviteCode?: string;
}

function encodeOAuthState(payload: OAuthStatePayload, secret?: string): string {
  return signOAuthState(payload, secret);
}

function decodeOAuthState(state: string, secret?: string): OAuthStatePayload | null {
  if (!state) return null;
  return verifyOAuthState<OAuthStatePayload>(state, secret);
}

const slackJoinHandoffStore = new Map<
  string,
  { user: unknown; workspace: unknown; token: string; expiresAt: number }
>();

function createSlackJoinHandoff(payload: { user: unknown; workspace: unknown; token: string }): string {
  const now = Date.now();
  for (const [k, v] of slackJoinHandoffStore.entries()) {
    if (v.expiresAt <= now) slackJoinHandoffStore.delete(k);
  }
  const code = crypto.randomBytes(24).toString('hex');
  slackJoinHandoffStore.set(code, { ...payload, expiresAt: now + 120_000 });
  return code;
}

/* ─── Per-Developer GitHub OAuth Status & Repo Discovery ─────── */
integrationsRouter.get('/github/status', async (req: Request, res: Response) => {
  const { authenticated, orgId, actorEmail } = resolveCallerIdentity(req);
  if (!authenticated) {
    return res.status(401).json({ status: 'error', message: 'Authentication token is required.' });
  }
  const devAuth = getUserGithubAuth(orgId, actorEmail);
  const token = devAuth?.accessToken || '';

  let repos = devAuth?.repos || [];
  if (repos.length === 0 && token) {
    try {
      const rRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=25', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'QuestO' },
        signal: AbortSignal.timeout(6000),
      });
      if (rRes.ok) {
        const list = (await rRes.json()) as Array<{ full_name?: string }>;
        repos = list.map((r) => r.full_name || '').filter(Boolean);
        if (devAuth) {
          devAuth.repos = repos;
          if (!devAuth.defaultRepo && repos[0]) devAuth.defaultRepo = repos[0];
          savePersistedIntegrations();
        }
      }
    } catch {
      /* ignore network timeout */
    }
  }
  const defaultRepo = devAuth?.defaultRepo || repos[0] || '';
  if (defaultRepo && !repos.includes(defaultRepo)) {
    repos = [defaultRepo, ...repos];
  }

  res.json({
    status: 'success',
    oauthReady: isOAuthConfigured('github'),
    connected: Boolean(devAuth?.accessToken),
    developerConnected: Boolean(devAuth?.accessToken),
    githubLogin: devAuth?.githubLogin || '',
    avatarUrl: devAuth?.avatarUrl || '',
    defaultRepo,
    repos,
    connectedDevelopers: Object.values(store.developerGithubAuth)
      .filter((d) => (d.orgId || '').toLowerCase() === orgId)
      .map((d) => ({
        email: d.email,
        githubLogin: d.githubLogin,
        connectedAt: d.connectedAt,
        repoCount: d.repos?.length || 0,
      })),
  });
});

/* ─── Per-Workspace Slack OAuth Status & Channel Switcher ───── */
integrationsRouter.get('/slack/status', (req: Request, res: Response) => {
  const companyId = (String(req.query.companyId || '').trim() || resolveRequestOrgId(req) || 'default').toLowerCase();
  const wsAuth = store.workspaceSlackAuth[companyId];
  const orgState = getOrgConnectorState(companyId, 'slack');
  const disconnected = isOrgManuallyDisconnected(companyId, 'slack');
  res.json({
    status: 'success',
    oauthReady: isOAuthConfigured('slack'),
    connected: !disconnected && Boolean(wsAuth || orgState?.enabled),
    teamId: wsAuth?.teamId || '',
    teamName: wsAuth?.teamName || orgState?.connectedAccount || '',
    workspaceUrl: wsAuth?.workspaceUrl || '',
    defaultChannelName: wsAuth?.defaultChannelName || orgState?.target || env.slackChannel,
    channels: wsAuth?.channels || [],
    memberCount: wsAuth?.memberCount || 0,
    connectedByEmail: wsAuth?.connectedByEmail || '',
    connectedAt: wsAuth?.connectedAt || orgState?.lastSyncAt || '',
    publicUrl: env.publicUrl,
  });
});

integrationsRouter.post('/slack/channel', async (req: Request, res: Response) => {
  const caller = await authorizeIntegrationAction(req, res, 'slack');
  if (!caller) return;
  const companyId = (String(req.body?.companyId || '').trim() || caller.orgId || 'default').toLowerCase();
  const rawChannel = String(req.body?.channel || '').trim();
  if (!rawChannel) {
    return res.status(400).json({ status: 'error', message: 'channel is required' });
  }
  const normalized = rawChannel.startsWith('#') ? rawChannel : `#${rawChannel}`;
  setOrgConnectorState(companyId, 'slack', {
    target: normalized,
    lastSyncAt: nowTimestamp(),
  });
  const wsAuth = store.workspaceSlackAuth[companyId];
  if (wsAuth) {
    wsAuth.defaultChannelName = normalized;
    const match = wsAuth.channels.find((c) => `#${c.name}`.toLowerCase() === normalized.toLowerCase());
    if (match) wsAuth.defaultChannelId = match.id;
  }
  savePersistedIntegrations();
  return res.json({ status: 'success', channel: normalized });
});

integrationsRouter.post('/slack/oauth/exchange', (req: Request, res: Response) => {
  const code = String(req.body?.code || '').trim();
  if (!code) {
    return res.status(400).json({ status: 'error', message: 'Missing Slack join handoff code.' });
  }
  const entry = slackJoinHandoffStore.get(code);
  slackJoinHandoffStore.delete(code);
  if (!entry || entry.expiresAt <= Date.now()) {
    return res.status(401).json({ status: 'error', message: 'Slack sign-in session expired. Please try again.' });
  }
  return res.json({
    status: 'success',
    user: entry.user,
    workspace: entry.workspace,
    token: entry.token,
  });
});

/* ─── OAuth2 Start Redirect (GitHub / Slack / Google / Teams) ─ */
integrationsRouter.get('/:id/oauth/start', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const creds = getOAuthCreds(id);
  const frontendOrigin = primaryFrontendOrigin();

  if (id === 'github') {
    const safeReturnTo = sanitizeRelativeRedirect(req.query.returnTo, '/app/settings');
    if (!creds.clientId || !creds.clientSecret) {
      return res.redirect(`${frontendOrigin}${safeReturnTo}?oauth_setup=github`);
    }
    const email = String(req.query.email || '').trim().toLowerCase();
    const companyId = (String(req.query.companyId || '').trim() || resolveRequestOrgId(req) || 'default').toLowerCase();
    const redirectUri = `${env.publicUrl}/api/integrations/github/oauth/callback`;
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', creds.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', 'repo read:user read:org');
    url.searchParams.set('prompt', 'select_account');
    url.searchParams.set('allow_signup', 'true');
    url.searchParams.set(
      'state',
      encodeOAuthState({ email, companyId, returnTo: safeReturnTo, provider: 'github' }, creds.clientSecret)
    );
    return res.redirect(url.toString());
  }

  if (id === 'slack') {
    const mode = req.query.mode === 'user_join' ? 'user_join' : 'workspace_connect';
    const defaultReturn = mode === 'user_join' ? '/login' : '/app/settings';
    const returnPath = sanitizeRelativeRedirect(req.query.returnTo, defaultReturn);
    if (!creds.clientId || !creds.clientSecret) {
      return res.redirect(`${frontendOrigin}${returnPath}?oauth_setup=slack`);
    }
    const email = String(req.query.email || '').trim().toLowerCase();
    const companyId = String(req.query.companyId || 'default').trim().toLowerCase() || 'default';
    const role = String(req.query.role || 'DEVELOPER').trim().toUpperCase();
    const redirectUri = `${env.publicUrl}/api/integrations/slack/oauth/callback`;
    const url = new URL('https://slack.com/oauth/v2/authorize');
    url.searchParams.set('client_id', creds.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    if (mode === 'user_join') {
      url.searchParams.set('user_scope', 'identity.basic,identity.email,identity.team');
    } else {
      url.searchParams.set(
        'scope',
        'channels:read,channels:history,channels:join,groups:read,users:read,users:read.email,chat:write,team:read,im:write,im:history'
      );
    }
    url.searchParams.set(
      'state',
      encodeOAuthState({ email, companyId, returnTo: returnPath, provider: 'slack', mode, role }, creds.clientSecret)
    );
    return res.redirect(url.toString());
  }

  if (id === 'google' || isGoogleProvider(id)) {
    const mode = req.query.mode === 'auth_login' ? 'auth_login' : 'workspace_connect';
    const returnPath = sanitizeRelativeRedirect(req.query.returnTo, mode === 'auth_login' ? '/login' : '/app/settings');
    if (!creds.clientId || !creds.clientSecret) {
      return res.redirect(`${frontendOrigin}${returnPath}?oauth_setup=google`);
    }
    const inviteCode = String(req.query.invite || req.query.inviteCode || '').trim().toUpperCase();
    const companyId = String(req.query.companyId || resolveRequestOrgId(req) || 'default').trim().toLowerCase() || 'default';
    const email = String(req.query.email || '').trim().toLowerCase();
    const redirectUri = `${env.publicUrl}/api/integrations/google/oauth/callback`;
    const scopes =
      mode === 'auth_login'
        ? 'openid email profile'
        : id === 'sheets'
        ? ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.file'].join(' ')
        : id === 'calendar'
        ? ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/calendar.events'].join(' ')
        : [
            'openid',
            'email',
            'profile',
            'https://www.googleapis.com/auth/gmail.readonly',
            'https://www.googleapis.com/auth/calendar.events',
            'https://www.googleapis.com/auth/drive.file',
          ].join(' ');
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', creds.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scopes);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', mode === 'auth_login' ? 'select_account' : 'consent');
    url.searchParams.set(
      'state',
      encodeOAuthState(
        {
          provider: id === 'google' ? 'mail' : id,
          mode,
          email: email || undefined,
          companyId,
          returnTo: returnPath,
          inviteCode: inviteCode || undefined,
        },
        creds.clientSecret
      )
    );
    return res.redirect(url.toString());
  }

  if (id === 'teams') {
    const returnPath = sanitizeRelativeRedirect(req.query.returnTo, '/app/settings');
    if (!creds.clientId || !creds.clientSecret) {
      return res.redirect(`${frontendOrigin}${returnPath}?oauth_setup=teams`);
    }
    const email = String(req.query.email || '').trim().toLowerCase();
    const companyId = String(req.query.companyId || 'default').trim().toLowerCase() || 'default';
    const redirectUri = `${env.publicUrl}/api/integrations/teams/oauth/callback`;
    const url = new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
    url.searchParams.set('client_id', creds.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_mode', 'query');
    url.searchParams.set(
      'scope',
      'User.Read Team.ReadBasic.All Channel.ReadBasic.All OnlineMeetings.ReadWrite Calendars.ReadWrite offline_access'
    );
    url.searchParams.set('state', encodeOAuthState({ email, companyId, returnTo: returnPath, provider: 'teams' }, creds.clientSecret));
    return res.redirect(url.toString());
  }

  return res.status(400).json({ status: 'error', message: `OAuth not supported for "${id}".` });
});

/* ─── OAuth2 Callback Handler ────────────────────────────────── */
integrationsRouter.get('/:id/oauth/callback', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const oauthError = String(req.query.error || '');
  const creds = getOAuthCreds(id);
  const frontendOrigin = primaryFrontendOrigin();
  const softState = decodeOAuthState(state, creds.clientSecret);
  const errReturnPath = sanitizeRelativeRedirect(
    softState?.returnTo,
    softState?.mode === 'auth_login' || softState?.mode === 'user_join' ? '/login' : '/app/settings'
  );

  if (oauthError) {
    return res.redirect(`${frontendOrigin}${errReturnPath}?oauth_error=${encodeURIComponent(oauthError)}`);
  }

  if (!code) {
    return res.redirect(`${frontendOrigin}${errReturnPath}?oauth_error=missing_code`);
  }

  try {
    if (id === 'github') {
      const decodedState = decodeOAuthState(state, creds.clientSecret);
      if (state && !decodedState) {
        return res.redirect(`${frontendOrigin}/app/settings?oauth_error=invalid_oauth_state`);
      }
      const targetOrgId = (decodedState?.companyId || 'default').trim().toLowerCase() || 'default';
      const redirectUri = `${env.publicUrl}/api/integrations/github/oauth/callback`;
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
      if (!tokenJson.access_token) throw new Error(tokenJson.error_description || 'GitHub OAuth failed');

      const ghHeaders = { Authorization: `Bearer ${tokenJson.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'QuestO' };
      const [userRes, reposRes] = await Promise.all([
        fetch('https://api.github.com/user', { headers: ghHeaders, signal: AbortSignal.timeout(10_000) }),
        fetch('https://api.github.com/user/repos?sort=updated&per_page=25', { headers: ghHeaders, signal: AbortSignal.timeout(10_000) }).catch(() => null),
      ]);
      const userJson = (await userRes.json()) as { login?: string; email?: string; avatar_url?: string };
      const githubLogin = userJson.login || '';
      const account = githubLogin ? `@${githubLogin}` : 'GitHub Account';

      const reposJson = reposRes?.ok ? ((await reposRes.json().catch(() => [])) as Array<{ full_name?: string }>) : [];
      const repoNames = Array.isArray(reposJson) ? reposJson.map((r) => r.full_name || '').filter(Boolean) : [];
      const targetRepo = repoNames[0] || '';
      let boundEmail = (decodedState?.email || userJson.email || '').trim().toLowerCase();
      if (!boundEmail) {
        try {
          const emRes = await fetch('https://api.github.com/user/emails', { headers: ghHeaders, signal: AbortSignal.timeout(6000) });
          if (emRes.ok) {
            const emList = (await emRes.json().catch(() => [])) as Array<{ email?: string; primary?: boolean; verified?: boolean }>;
            const primaryVerified = emList.find((e) => e.primary && e.verified) || emList.find((e) => e.verified) || emList[0];
            if (primaryVerified?.email) boundEmail = primaryVerified.email.trim().toLowerCase();
          }
        } catch {
          /* ignore email scope fallback */
        }
      }

      // Auto-pull recent PRs for the active repository on 1-click sign-in
      let pulledPrCount = 0;
      if (targetRepo && isValidGitHubRepoSlug(targetRepo)) {
        try {
          const prRes = await fetch(`https://api.github.com/repos/${targetRepo}/pulls?state=all&per_page=10`, {
            headers: ghHeaders,
            signal: AbortSignal.timeout(8000),
          });
          const prs = prRes.ok ? ((await prRes.json().catch(() => [])) as any[]) : [];
          if (Array.isArray(prs)) {
            pulledPrCount = prs.length;
            for (const pr of prs) {
              const prId = `${targetOrgId}:${targetRepo}#${pr.number}`;
              const existing = store.pullRequests.find((p) => p.id === prId);
              const createdAt = String(pr.created_at || new Date().toISOString());
              const mergedAt = pr.merged_at ? String(pr.merged_at) : undefined;
              const closedAt = pr.closed_at ? String(pr.closed_at) : undefined;
              const match = `${pr.head?.ref || ''} ${pr.title || ''} ${pr.body || ''}`.match(TASK_ID_REGEX);
              const cycleMs = mergedAt ? new Date(mergedAt).getTime() - new Date(createdAt).getTime() : undefined;
              const record: PullRequestRecord = {
                id: prId,
                orgId: targetOrgId,
                ownerEmail: boundEmail || undefined,
                repo: targetRepo,
                prNumber: Number(pr.number),
                title: String(pr.title || ''),
                branch: String(pr.head?.ref || ''),
                url: String(pr.html_url || ''),
                authorLogin: String(pr.user?.login || 'unknown'),
                linkedTaskId: existing?.linkedTaskId || (match ? match[1].toUpperCase() : undefined),
                state: mergedAt ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open',
                additions: existing?.additions ?? 0,
                deletions: existing?.deletions ?? 0,
                changedFiles: existing?.changedFiles ?? 0,
                createdAt,
                mergedAt,
                closedAt,
                cycleTimeHours: cycleMs && cycleMs > 0 ? Math.round((cycleMs / 3_600_000) * 100) / 100 : undefined,
                reviewers: existing?.reviewers ?? [],
              };
              const idx = store.pullRequests.findIndex((p) => p.id === prId);
              if (idx >= 0) store.pullRequests[idx] = { ...store.pullRequests[idx], ...record };
              else store.pullRequests.unshift(record);
            }
          }
        } catch {
          /* Best-effort initial GitHub PR pull on OAuth connect */
        }
      }

      if (boundEmail && githubLogin) {
        const key = userGithubKey(targetOrgId, boundEmail);
        const prev = store.developerGithubAuth[key];
        store.developerGithubAuth[key] = {
          email: boundEmail,
          orgId: targetOrgId,
          githubLogin,
          accessToken: tokenJson.access_token,
          avatarUrl: userJson.avatar_url,
          repos: repoNames,
          defaultRepo: targetRepo,
          eventsIngested: (prev?.eventsIngested || 0) + repoNames.length + pulledPrCount,
          connectedAt: nowTimestamp(),
        };
      }

      savePersistedIntegrations();

      pushSignal({
        orgId: targetOrgId,
        actorEmail: boundEmail || undefined,
        provider: 'github',
        kind: 'acp_pull',
        title: `GitHub Connected & Auto-Pulled via OAuth`,
        summary: `Verified ${account}${boundEmail ? ` (${boundEmail})` : ''}; synced ${repoNames.length} repo(s) and ${pulledPrCount} PR(s)${targetRepo ? ` for ${targetRepo}` : ''}.`,
        author: account,
        severity: 'info',
      });
      const returnPath = sanitizeRelativeRedirect(decodedState?.returnTo, '/app/settings');
      return res.redirect(`${frontendOrigin}${returnPath}?connected=github&githubLogin=${encodeURIComponent(githubLogin)}`);
    }

    if (id === 'slack') {
      const decodedState = decodeOAuthState(state, creds.clientSecret);
      if (!decodedState) {
        return res.redirect(`${primaryFrontendOrigin()}/app/settings?oauth_error=invalid_oauth_state`);
      }
      const redirectUri = `${env.publicUrl}/api/integrations/slack/oauth/callback`;
      const form = new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        code,
        redirect_uri: redirectUri,
      });
      const tokenRes = await fetch('https://slack.com/api/oauth.v2.access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenRes.json()) as {
        ok: boolean;
        access_token?: string;
        bot_user_id?: string;
        authed_user?: { id?: string; access_token?: string };
        team?: { id?: string; name?: string };
        error?: string;
      };

      if (decodedState.mode === 'user_join') {
        const userToken = tokenJson.authed_user?.access_token;
        if (!tokenJson.ok || !userToken) {
          throw new Error(tokenJson.error || 'Slack user identity authorization failed');
        }
        const identRes = await fetch('https://slack.com/api/users.identity', {
          headers: { Authorization: `Bearer ${userToken}` },
          signal: AbortSignal.timeout(8000),
        });
        const identJson = (await identRes.json()) as {
          ok?: boolean;
          user?: { id?: string; name?: string; email?: string };
          team?: { id?: string; name?: string };
          error?: string;
        };

        const slackTeamId = identJson.team?.id || tokenJson.team?.id || '';
        const slackTeamName = identJson.team?.name || tokenJson.team?.name || 'Slack Workspace';
        const slackUserId = identJson.user?.id || tokenJson.authed_user?.id || '';
        let userEmail = identJson.user?.email || '';
        let userName = identJson.user?.name || '';

        const linkedWs = Object.values(store.workspaceSlackAuth).find((w) => w.teamId === slackTeamId);
        if (!linkedWs) {
          return res.redirect(
            `${primaryFrontendOrigin()}/login?oauth_error=${encodeURIComponent(
              `No QuestO organization is linked to Slack workspace "${slackTeamName}". Ask your workspace admin to connect Slack in Settings first.`
            )}`
          );
        }

        if ((!userEmail || !userName) && slackUserId && linkedWs.accessToken) {
          const infoRes = await fetch(`https://slack.com/api/users.info?user=${encodeURIComponent(slackUserId)}`, {
            headers: { Authorization: `Bearer ${linkedWs.accessToken}` },
            signal: AbortSignal.timeout(6000),
          }).catch(() => null);
          if (infoRes?.ok) {
            const infoJson = (await infoRes.json().catch(() => ({}))) as {
              ok?: boolean;
              user?: { real_name?: string; name?: string; profile?: { email?: string; real_name?: string } };
            };
            userEmail = userEmail || infoJson.user?.profile?.email || '';
            userName = userName || infoJson.user?.profile?.real_name || infoJson.user?.real_name || infoJson.user?.name || '';
          }
        }

        const joined = await joinOrLoginViaSlackOAuth({
          companyId: linkedWs.companyId,
          teamId: slackTeamId,
          teamName: linkedWs.teamName || slackTeamName,
          connectedByEmail: linkedWs.connectedByEmail,
          email: userEmail,
          name: userName,
          requestedRole: decodedState.role,
          frontendOrigin: primaryFrontendOrigin(),
        });

        const handoffCode = createSlackJoinHandoff(joined);
        return res.redirect(`${primaryFrontendOrigin()}/login?slack_code=${encodeURIComponent(handoffCode)}`);
      }

      const connector = store.integrations.find((c) => c.id === 'slack')!;
      if (!tokenJson.ok || !tokenJson.access_token) throw new Error(tokenJson.error || 'Slack OAuth failed');

      const botToken = tokenJson.access_token;
      const authHeaders = { Authorization: `Bearer ${botToken}` };

      // Automatically pull workspace metadata, channels, and human team member count
      const [authInfoRes, channelsRes, usersRes] = await Promise.all([
        fetch('https://slack.com/api/auth.test', { method: 'POST', headers: authHeaders, signal: AbortSignal.timeout(8000) }).catch(() => null),
        fetch('https://slack.com/api/conversations.list?types=public_channel,private_channel&exclude_archived=true&limit=50', {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
        fetch('https://slack.com/api/users.list?limit=100', { headers: authHeaders, signal: AbortSignal.timeout(8000) }).catch(() => null),
      ]);

      const authInfo = authInfoRes?.ok
        ? ((await authInfoRes.json().catch(() => ({}))) as { url?: string; team_id?: string; team?: string })
        : {};
      const chJson = channelsRes?.ok
        ? ((await channelsRes.json().catch(() => ({}))) as {
            ok?: boolean;
            channels?: Array<{ id: string; name: string; is_private?: boolean }>;
          })
        : {};
      const usrJson = usersRes?.ok
        ? ((await usersRes.json().catch(() => ({}))) as {
            members?: Array<{ id?: string; deleted?: boolean; is_bot?: boolean; id_bot?: boolean }>;
          })
        : {};

      const channels = (chJson.channels || []).map((c) => ({
        id: c.id,
        name: c.name,
        isPrivate: Boolean(c.is_private),
      }));
      const preferredOrder = ['questo-alerts', 'alerts', 'engineering', 'standups', 'general'];
      const chosenChannel =
        channels.find((c) => preferredOrder.includes(c.name.toLowerCase())) || channels[0];

      // Auto-join chosen public channel & pull initial messages
      let pulledMessages = 0;
      if (chosenChannel) {
        if (!chosenChannel.isPrivate) {
          await fetch('https://slack.com/api/conversations.join', {
            method: 'POST',
            headers: { ...authHeaders, 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ channel: chosenChannel.id }),
            signal: AbortSignal.timeout(6000),
          }).catch(() => {});
        }
        const histRes = await fetch(`https://slack.com/api/conversations.history?channel=${chosenChannel.id}&limit=10`, {
          headers: authHeaders,
          signal: AbortSignal.timeout(6000),
        }).catch(() => null);
        if (histRes?.ok) {
          const histJson = (await histRes.json().catch(() => ({}))) as { ok?: boolean; messages?: unknown[] };
          if (histJson.ok && Array.isArray(histJson.messages)) {
            pulledMessages = histJson.messages.length;
          }
        }
      }

      const memberCount = Array.isArray(usrJson.members)
        ? usrJson.members.filter((m) => !m.deleted && !m.is_bot && m.id !== 'USLACKBOT').length
        : 0;

      const teamId = tokenJson.team?.id || authInfo.team_id || '';
      const teamName = tokenJson.team?.name || authInfo.team || 'Slack Workspace';
      const defaultChannelName = chosenChannel ? `#${chosenChannel.name}` : env.slackChannel || '#general';
      const companyId = (decodedState.companyId || 'default').trim().toLowerCase() || 'default';

      store.workspaceSlackAuth[companyId] = {
        companyId,
        teamId,
        teamName,
        workspaceUrl: authInfo.url,
        accessToken: botToken,
        authedUserId: tokenJson.authed_user?.id,
        botUserId: tokenJson.bot_user_id,
        connectedByEmail: decodedState.email,
        defaultChannelId: chosenChannel?.id,
        defaultChannelName,
        channels,
        memberCount,
        connectedAt: nowTimestamp(),
      };

      setOrgManuallyDisconnected(companyId, 'slack', false);
      const prevSlack = getOrgConnectorState(companyId, 'slack');
      setOrgConnectorState(companyId, 'slack', {
        enabled: true,
        connectedAccount: teamName,
        target: defaultChannelName,
        accessToken: botToken,
        eventsIngested: (prevSlack?.eventsIngested || 0) + pulledMessages,
        lastSyncAt: nowTimestamp(),
      });
      savePersistedIntegrations();

      pushSignal({
        orgId: companyId,
        actorEmail: decodedState.email,
        provider: 'slack',
        kind: 'acp_pull',
        title: `Slack Logged In & Synced (${teamName})`,
        summary: `Authorized via Slack OAuth — pulled ${channels.length} channel(s), ${memberCount} member(s), and ${pulledMessages} message(s) (${defaultChannelName}).`,
        author: teamName,
        severity: 'info',
      });
      const returnPath = sanitizeRelativeRedirect(decodedState.returnTo, '/app/settings');
      return res.redirect(
        `${frontendOrigin}${returnPath}?connected=slack&team=${encodeURIComponent(teamName)}&channels=${channels.length}&members=${memberCount}`
      );
    }

    if (id === 'teams') {
      const decodedState = decodeOAuthState(state, creds.clientSecret);
      if (!decodedState) {
        return res.redirect(`${primaryFrontendOrigin()}/app/settings?oauth_error=invalid_oauth_state`);
      }
      const targetOrgId = (decodedState.companyId || 'default').trim().toLowerCase() || 'default';
      const redirectUri = `${env.publicUrl}/api/integrations/teams/oauth/callback`;
      const form = new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      });
      const tokenRes = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
      if (!tokenJson.access_token) throw new Error(tokenJson.error_description || 'Microsoft Teams OAuth failed');

      const msHeaders = { Authorization: `Bearer ${tokenJson.access_token}` };
      const [meRes, teamsRes, calRes] = await Promise.all([
        fetch('https://graph.microsoft.com/v1.0/me', { headers: msHeaders, signal: AbortSignal.timeout(8000) }).catch(() => null),
        fetch('https://graph.microsoft.com/v1.0/me/joinedTeams', { headers: msHeaders, signal: AbortSignal.timeout(8000) }).catch(() => null),
        fetch('https://graph.microsoft.com/v1.0/me/events?$top=10&$select=subject,start,onlineMeetingUrl', {
          headers: msHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
      ]);
      const meJson = meRes?.ok ? ((await meRes.json().catch(() => ({}))) as { userPrincipalName?: string; mail?: string; displayName?: string }) : {};
      const teamsJson = teamsRes?.ok ? ((await teamsRes.json().catch(() => ({}))) as { value?: Array<{ id?: string; displayName?: string }> }) : {};
      const calJson = calRes?.ok ? ((await calRes.json().catch(() => ({}))) as { value?: Array<{ subject?: string }> }) : {};

      const account = meJson.mail || meJson.userPrincipalName || meJson.displayName || 'Microsoft Teams Account';
      const joinedTeams = Array.isArray(teamsJson.value) ? teamsJson.value : [];
      const calEvents = Array.isArray(calJson.value) ? calJson.value : [];
      const prevTeams = getOrgConnectorState(targetOrgId, 'teams');
      setOrgManuallyDisconnected(targetOrgId, 'teams', false);
      setOrgConnectorState(targetOrgId, 'teams', {
        accessToken: tokenJson.access_token,
        connectedAccount: account,
        target: joinedTeams[0]?.displayName || 'OnlineMeetings',
        enabled: true,
        eventsIngested: (prevTeams?.eventsIngested || 0) + joinedTeams.length + calEvents.length,
        lastSyncAt: nowTimestamp(),
      });
      savePersistedIntegrations();

      pushSignal({
        orgId: targetOrgId,
        actorEmail: decodedState.email,
        provider: 'teams',
        kind: 'acp_pull',
        title: `Microsoft Teams Connected & Synced via OAuth`,
        summary: `Authorized ${account}; auto-pulled ${joinedTeams.length} Teams group(s) and ${calEvents.length} calendar event(s).`,
        author: account,
        severity: 'info',
      });
      const returnPath = sanitizeRelativeRedirect(decodedState.returnTo, '/app/settings');
      return res.redirect(`${frontendOrigin}${returnPath}?connected=teams&teams=${joinedTeams.length}`);
    }

    if (id === 'google' || isGoogleProvider(id)) {
      const decodedState = decodeOAuthState(state, creds.clientSecret);
      if (!decodedState) {
        return res.redirect(`${frontendOrigin}${errReturnPath}?oauth_error=invalid_oauth_state`);
      }
      const redirectUri =
        id === 'google'
          ? `${env.publicUrl}/api/integrations/google/oauth/callback`
          : `${env.publicUrl}/api/integrations/${id}/oauth/callback`;
      const form = new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      });
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error_description?: string;
      };
      if (!tokenJson.access_token) throw new Error(tokenJson.error_description || 'Google OAuth failed');

      const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(10_000),
      });
      const userJson = (await userRes.json()) as { email?: string; name?: string; picture?: string; email_verified?: boolean };
      if (!userJson.email || userJson.email_verified === false) {
        throw new Error('Google account must have a verified email address.');
      }

      if (decodedState.mode === 'auth_login') {
        const result = await handleGoogleAuthCallback({
          email: userJson.email,
          name: userJson.name || userJson.email.split('@')[0],
          picture: userJson.picture,
          inviteCode: decodedState.inviteCode,
          frontendOrigin,
        });
        if (result.kind === 'session') {
          return res.redirect(`${frontendOrigin}/login?google_code=${encodeURIComponent(result.handoffCode)}`);
        }
        const extraInvite = decodedState.inviteCode ? `&invite=${encodeURIComponent(decodedState.inviteCode)}` : '';
        return res.redirect(`${frontendOrigin}/login?google_onboarding=${encodeURIComponent(result.onboardingToken)}${extraInvite}`);
      }

      const account = userJson.email;
      const gHeaders = { Authorization: `Bearer ${tokenJson.access_token}` };
      const primary = (isGoogleProvider(decodedState.provider || '') ? decodedState.provider : 'mail') as IntegrationProviderId;
      const returnPath = sanitizeRelativeRedirect(decodedState.returnTo, '/app/settings');

      const targetOrgId = (decodedState.companyId || 'default').trim().toLowerCase() || 'default';
      // Dedicated 1-click Google Sheets auto-provisioning & live 7-tab sync
      if (primary === 'sheets') {
        setOrgManuallyDisconnected(targetOrgId, 'sheets', false);
        const provisioned = await connectAndProvisionWorkspaceSheet({
          orgId: targetOrgId,
          account,
          accessToken: tokenJson.access_token,
          refreshToken: tokenJson.refresh_token,
          expiresIn: tokenJson.expires_in,
        });
        setOrgConnectorState(targetOrgId, 'sheets', {
          accessToken: tokenJson.access_token,
          connectedAccount: account,
          target: provisioned.record.spreadsheetUrl,
          enabled: true,
          eventsIngested: provisioned.rowsSynced,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();

        pushSignal({
          orgId: targetOrgId,
          actorEmail: decodedState.email,
          provider: 'sheets',
          kind: 'acp_pull',
          title: provisioned.createdNew ? `Google Sheet Auto-Created & Synced` : `Google Sheet Reconnected & Synced`,
          summary: `${provisioned.record.spreadsheetTitle} (${account}) — synced ${provisioned.rowsSynced} live workspace record(s) across 7 tabs.`,
          author: account,
          severity: 'info',
        });
        return res.redirect(`${frontendOrigin}${returnPath}?connected=sheets`);
      }

      if (primary === 'calendar') {
        setOrgManuallyDisconnected(targetOrgId, 'calendar', false);
        const calRes = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=10&singleEvents=true&timeMin=${encodeURIComponent(new Date().toISOString())}`,
          { headers: gHeaders, signal: AbortSignal.timeout(8000) }
        ).catch(() => null);
        const calJson = calRes?.ok ? ((await calRes.json().catch(() => ({}))) as { items?: unknown[] }) : {};
        const calCount = Array.isArray(calJson.items) ? calJson.items.length : 0;
        const prevCal = getOrgConnectorState(targetOrgId, 'calendar');
        setOrgConnectorState(targetOrgId, 'calendar', {
          accessToken: tokenJson.access_token,
          connectedAccount: account,
          target: prevCal?.target || 'primary',
          enabled: true,
          eventsIngested: (prevCal?.eventsIngested || 0) + calCount,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();
        pushSignal({
          orgId: targetOrgId,
          actorEmail: decodedState.email,
          provider: 'calendar',
          kind: 'acp_pull',
          title: `Google Calendar Connected`,
          summary: `Verified ${account}; pulled ${calCount} upcoming calendar event(s).`,
          author: account,
          severity: 'info',
        });
        return res.redirect(`${frontendOrigin}${returnPath}?connected=calendar`);
      }

      // Full Google Workspace connect (Gmail + Calendar + auto-provisioned Google Sheet)
      const [gmailRes, calRes, provisionedSheet] = await Promise.all([
        fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10', {
          headers: gHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
        fetch(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=10&singleEvents=true&timeMin=${encodeURIComponent(new Date().toISOString())}`,
          { headers: gHeaders, signal: AbortSignal.timeout(8000) }
        ).catch(() => null),
        connectAndProvisionWorkspaceSheet({
          orgId: targetOrgId,
          account,
          accessToken: tokenJson.access_token,
          refreshToken: tokenJson.refresh_token,
          expiresIn: tokenJson.expires_in,
        }).catch(() => null),
      ]);

      const gmailJson = gmailRes?.ok ? ((await gmailRes.json().catch(() => ({}))) as { messages?: unknown[] }) : {};
      const calJson = calRes?.ok ? ((await calRes.json().catch(() => ({}))) as { items?: unknown[] }) : {};

      const mailCount = Array.isArray(gmailJson.messages) ? gmailJson.messages.length : 0;
      const calCount = Array.isArray(calJson.items) ? calJson.items.length : 0;

      for (const gId of ['mail', 'calendar', 'sheets'] as const) {
        setOrgManuallyDisconnected(targetOrgId, gId, false);
        const prev = getOrgConnectorState(targetOrgId, gId);
        setOrgConnectorState(targetOrgId, gId, {
          accessToken: tokenJson.access_token,
          connectedAccount: account,
          enabled: true,
          target:
            gId === 'mail'
              ? prev?.target || account
              : gId === 'calendar'
              ? prev?.target || 'primary'
              : provisionedSheet?.record.spreadsheetUrl || prev?.target || '',
          eventsIngested:
            gId === 'sheets' && provisionedSheet
              ? provisionedSheet.rowsSynced
              : (prev?.eventsIngested || 0) + (gId === 'mail' ? mailCount : calCount),
          lastSyncAt: nowTimestamp(),
        });
      }
      savePersistedIntegrations();

      pushSignal({
        orgId: targetOrgId,
        actorEmail: decodedState.email,
        provider: primary,
        kind: 'acp_pull',
        title: `Google Workspace Connected & Auto-Pulled`,
        summary: `Verified ${account}; pulled ${mailCount} Gmail message(s), ${calCount} calendar event(s), and provisioned live Google Sheet.`,
        author: account,
        severity: 'info',
      });
      return res.redirect(`${frontendOrigin}${returnPath}?connected=${primary}`);
    }

    return res.redirect(`${frontendOrigin}${errReturnPath}?oauth_error=unsupported_provider`);
  } catch (err) {
    const msg = encodeURIComponent(err instanceof Error ? err.message : 'OAuth error');
    return res.redirect(`${frontendOrigin}${errReturnPath}?oauth_error=${msg}`);
  }
});

/* ─── Connect / Disconnect With Live Handshake Verification ─── */
integrationsRouter.post('/:id/connect', async (req: Request, res: Response) => {
  const id = String(req.params.id) as IntegrationProviderId;
  const caller = await authorizeIntegrationAction(req, res, id);
  if (!caller) return;
  const baseConnector = store.integrations.find((c) => c.id === id);
  if (!baseConnector) {
    return res.status(404).json({ status: 'error', message: `Unknown integration "${id}"` });
  }

  const orgId = caller.orgId;
  const actorEmail = caller.email;
  const { enabled, token, target } = req.body || {};

  if (enabled === false) {
    if (id === 'github') {
      const k = userGithubKey(orgId, actorEmail);
      if (k) delete store.developerGithubAuth[k];
      savePersistedIntegrations();
      const updated = getEnrichedConnectors(orgId, actorEmail).find((c) => c.id === 'github') || baseConnector;
      return res.json({ status: 'success', connector: updated });
    }

    setOrgManuallyDisconnected(orgId, id, true);
    setOrgConnectorState(orgId, id, {
      enabled: false,
      connectedAccount: undefined,
      accessToken: undefined,
      ...(id === 'sheets' ? { target: '' } : {}),
    });
    if (id === 'slack') {
      delete store.workspaceSlackAuth[orgId];
    }
    if (id === 'mail') clearCachedMailbox();
    if (id === 'sheets') {
      disconnectWorkspaceSheet(orgId);
    }
    savePersistedIntegrations();
    const updated = getEnrichedConnectors(orgId, actorEmail).find((c) => c.id === id) || baseConnector;
    return res.json({ status: 'success', connector: updated });
  }
  setOrgManuallyDisconnected(orgId, id, false);

  const prevOrgState = getOrgConnectorState(orgId, id);
  const devPrev = id === 'github' ? getUserGithubAuth(orgId, actorEmail) : undefined;
  const trimmedTarget =
    typeof target === 'string'
      ? target.trim()
      : id === 'github'
      ? devPrev?.defaultRepo || devPrev?.repos?.[0] || ''
      : prevOrgState?.target || '';
  const candidateToken =
    typeof token === 'string' && token.trim() ? token.trim() : getEffectiveToken(id, orgId, actorEmail);

  try {
    let connectedAccountLabel = '';
    if (id === 'github') {
      if (!candidateToken) {
        return res.status(400).json({ status: 'error', message: 'GitHub token or OAuth connection is required.' });
      }
      if (trimmedTarget && !isValidGitHubRepoSlug(trimmedTarget)) {
        return res.status(400).json({ status: 'error', message: 'Invalid GitHub repository format. Expected owner/repo.' });
      }
      const ghHeaders = { Authorization: `Bearer ${candidateToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'QuestO' };
      const [uRes, rRes, reposRes] = await Promise.all([
        fetch('https://api.github.com/user', { headers: ghHeaders, signal: AbortSignal.timeout(10_000) }),
        trimmedTarget
          ? fetch(`https://api.github.com/repos/${trimmedTarget}`, { headers: ghHeaders, signal: AbortSignal.timeout(10_000) })
          : Promise.resolve(null),
        fetch('https://api.github.com/user/repos?sort=updated&per_page=25', { headers: ghHeaders, signal: AbortSignal.timeout(10_000) }).catch(() => null),
      ]);
      const uJson = (await uRes.json()) as { login?: string; avatar_url?: string; message?: string };
      if (!uRes.ok || !uJson.login) {
        return res.status(401).json({ status: 'error', message: `GitHub verification failed: ${uJson.message || `HTTP ${uRes.status}`}` });
      }
      if (rRes && !rRes.ok) {
        const rErr = (await rRes.json().catch(() => ({}))) as { message?: string };
        return res.status(400).json({ status: 'error', message: `Repository "${trimmedTarget}" error: ${rErr.message || `HTTP ${rRes.status}`}` });
      }
      const reposJson = reposRes?.ok ? ((await reposRes.json().catch(() => [])) as Array<{ full_name?: string }>) : [];
      const repoNames = Array.isArray(reposJson) ? reposJson.map((r) => r.full_name || '').filter(Boolean) : [];
      const k = userGithubKey(orgId, actorEmail);
      if (k) {
        store.developerGithubAuth[k] = {
          email: actorEmail,
          orgId,
          githubLogin: uJson.login,
          accessToken: candidateToken,
          avatarUrl: uJson.avatar_url,
          repos: repoNames,
          defaultRepo: trimmedTarget || repoNames[0] || '',
          eventsIngested: devPrev?.eventsIngested || repoNames.length,
          connectedAt: nowTimestamp(),
        };
      }
      connectedAccountLabel = `@${uJson.login}`;
    } else if (id === 'slack') {
      if (!candidateToken) {
        return res.status(400).json({ status: 'error', message: 'Slack Bot User OAuth Token (xoxb-...) or OAuth connection is required.' });
      }
      const sRes = await fetch('https://slack.com/api/auth.test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${candidateToken}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      const sJson = (await sRes.json()) as { ok: boolean; team?: string; user?: string; error?: string };
      if (!sJson.ok) {
        return res.status(401).json({ status: 'error', message: `Slack verification failed: ${sJson.error || 'invalid_auth'}` });
      }
      const account = `${sJson.team || 'Workspace'} (@${sJson.user || 'bot'})`;
      connectedAccountLabel = account;
      setOrgConnectorState(orgId, 'slack', {
        accessToken: candidateToken,
        connectedAccount: account,
        target: trimmedTarget,
        enabled: true,
        lastSyncAt: nowTimestamp(),
      });
    } else if (id === 'mail') {
      const smtpBody = req.body?.smtp as Partial<SmtpConfig> | undefined;
      const explicitToken = typeof token === 'string' && token.trim() ? token.trim() : '';
      if (smtpBody && typeof smtpBody === 'object') {
        const currentSmtp = getSmtpConfig();
        const rawHost = String(smtpBody.host ?? currentSmtp.host).trim();
        await assertSafeSmtpHost(rawHost);
        const parsedPort = Number(smtpBody.port ?? currentSmtp.port ?? 587);
        if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
          return res.status(400).json({ status: 'error', message: 'Invalid SMTP port (must be 1-65535).' });
        }
        const mergedSmtp: SmtpConfig = {
          host: rawHost,
          port: parsedPort,
          secure: typeof smtpBody.secure === 'boolean' ? smtpBody.secure : parsedPort === 465,
          user: String(smtpBody.user ?? currentSmtp.user).trim(),
          pass: typeof smtpBody.pass === 'string' && smtpBody.pass ? smtpBody.pass : currentSmtp.pass,
          from: String(smtpBody.from || smtpBody.user || currentSmtp.from).trim(),
          fromName: String(smtpBody.fromName || currentSmtp.fromName || 'QuestO').trim() || 'QuestO',
        };
        const check = await verifySmtpConnection(mergedSmtp);
        if (!check.ok) {
          return res.status(401).json({ status: 'error', message: `SMTP verification failed: ${check.error}` });
        }
        store.integrationSecrets.mail = {
          accessToken: 'smtp-configured',
          account: check.from,
          smtp: mergedSmtp,
        };
        connectedAccountLabel = check.from;
        setOrgConnectorState(orgId, 'mail', {
          accessToken: 'smtp-configured',
          connectedAccount: check.from,
          target: `${check.host}:${check.port}`,
          enabled: true,
          lastSyncAt: nowTimestamp(),
        });
      } else if (!explicitToken && isSmtpConfigured()) {
        const check = await verifySmtpConnection();
        if (!check.ok) {
          return res.status(401).json({ status: 'error', message: `SMTP verification failed: ${check.error}` });
        }
        store.integrationSecrets.mail = {
          ...(store.integrationSecrets.mail || {}),
          accessToken: 'smtp-configured',
          account: check.from,
        };
        connectedAccountLabel = check.from;
        setOrgConnectorState(orgId, 'mail', {
          accessToken: 'smtp-configured',
          connectedAccount: check.from,
          target: `${check.host}:${check.port}`,
          enabled: true,
          lastSyncAt: nowTimestamp(),
        });
      } else {
        if (!candidateToken) {
          return res.status(400).json({ status: 'error', message: 'SMTP credentials, Hostinger Mail API token, or Google OAuth sign-in is required.' });
        }
        if (!candidateToken.startsWith('ya29.')) {
          const mb = await resolveHostingerMailbox(candidateToken);
          if (!mb) {
            return res.status(401).json({ status: 'error', message: 'Hostinger Mail verification failed: invalid token.' });
          }
          store.integrationSecrets.mail = { accessToken: candidateToken, account: mb.address };
          connectedAccountLabel = mb.address;
          setOrgConnectorState(orgId, 'mail', {
            accessToken: candidateToken,
            connectedAccount: mb.address,
            target: mb.address,
            enabled: true,
            lastSyncAt: nowTimestamp(),
          });
        } else {
          const gRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${candidateToken}` },
            signal: AbortSignal.timeout(10_000),
          });
          const gJson = (await gRes.json()) as { email?: string; error_description?: string };
          if (!gRes.ok || !gJson.email) {
            return res.status(401).json({ status: 'error', message: `Google verification failed: ${gJson.error_description || `HTTP ${gRes.status}`}` });
          }
          connectedAccountLabel = gJson.email;
          setOrgConnectorState(orgId, 'mail', {
            accessToken: candidateToken,
            connectedAccount: gJson.email,
            target: trimmedTarget || gJson.email,
            enabled: true,
            lastSyncAt: nowTimestamp(),
          });
        }
      }
    } else if (id === 'teams') {
      const targetUrl = trimmedTarget.startsWith('http') ? trimmedTarget : '';
      const tokenVal = candidateToken;
      if (!tokenVal && !targetUrl) {
        return res.status(400).json({ status: 'error', message: 'Sign in with Microsoft Teams OAuth or provide a Teams Incoming Webhook / Meeting URL.' });
      }
      if (targetUrl) {
        const parsed = await assertSafeOutboundUrl(targetUrl);
        connectedAccountLabel = parsed.host;
        setOrgConnectorState(orgId, 'teams', {
          accessToken: parsed.toString(),
          connectedAccount: parsed.host,
          target: parsed.toString(),
          enabled: true,
          lastSyncAt: nowTimestamp(),
        });
      } else {
        const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
          headers: { Authorization: `Bearer ${tokenVal}` },
          signal: AbortSignal.timeout(10_000),
        });
        const meJson = (await meRes.json().catch(() => ({}))) as { mail?: string; userPrincipalName?: string; error?: { message?: string } };
        if (!meRes.ok) {
          return res.status(401).json({ status: 'error', message: meJson.error?.message || `Microsoft Graph failed (HTTP ${meRes.status})` });
        }
        const acct = meJson.mail || meJson.userPrincipalName || 'Microsoft Teams';
        connectedAccountLabel = acct;
        setOrgConnectorState(orgId, 'teams', {
          accessToken: tokenVal,
          connectedAccount: acct,
          target: trimmedTarget || 'OnlineMeetings',
          enabled: true,
          lastSyncAt: nowTimestamp(),
        });
      }
    } else if (id === 'calendar') {
      if (!candidateToken) {
        return res.status(400).json({ status: 'error', message: 'Google OAuth sign-in or access token is required.' });
      }
      const gRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${candidateToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      const gJson = (await gRes.json()) as { email?: string; error_description?: string };
      if (!gRes.ok || !gJson.email) {
        return res.status(401).json({ status: 'error', message: `Google verification failed: ${gJson.error_description || `HTTP ${gRes.status}`}` });
      }
      connectedAccountLabel = gJson.email;
      setOrgConnectorState(orgId, 'calendar', {
        accessToken: candidateToken,
        connectedAccount: gJson.email,
        target: trimmedTarget || 'primary',
        enabled: true,
        lastSyncAt: nowTimestamp(),
      });
    } else if (id === 'sheets') {
      const sheetUrl = (typeof target === 'string' && target.trim().startsWith('http') ? target.trim() : '') || env.gasWebAppUrl;
      if (!sheetUrl) {
        return res.status(400).json({ status: 'error', message: 'Authorize via Google OAuth or provide your Apps Script Web App URL.' });
      }
      const gasRes = await callGasGateway('GET_INTERN_EODS', { limit: 1 }, sheetUrl);
      if (!gasRes || gasRes.status !== 'success') {
        return res.status(502).json({ status: 'error', message: 'Google Sheets Apps Script did not return status: success.' });
      }
      connectedAccountLabel = 'Live Google Sheet';
      setOrgConnectorState(orgId, 'sheets', {
        accessToken: sheetUrl,
        connectedAccount: 'Live Google Sheet',
        target: sheetUrl,
        enabled: true,
        lastSyncAt: nowTimestamp(),
      });
    }

    savePersistedIntegrations();
    const signal = pushSignal({
      orgId,
      actorEmail,
      provider: id,
      kind: 'acp_pull',
      title: `${baseConnector.name} Verified & Connected`,
      summary: `Live API handshake succeeded (${connectedAccountLabel || baseConnector.name}).`,
      author: connectedAccountLabel || baseConnector.name,
      severity: 'info',
    });

    const updatedConnector = getEnrichedConnectors(orgId, actorEmail).find((c) => c.id === id) || baseConnector;
    return res.json({ status: 'success', connector: updatedConnector, signal });
  } catch (err) {
    return res.status(502).json({
      status: 'error',
      message: err instanceof Error ? err.message : `Failed to verify ${baseConnector.name} connection`,
    });
  }
});

/* ─── Real Live Data Pull (Zero Fake Responses) ───────────────── */
integrationsRouter.post('/:id/pull', async (req: Request, res: Response) => {
  const id = String(req.params.id) as IntegrationProviderId;
  const caller = await authorizeIntegrationAction(req, res, id);
  if (!caller) return;
  const baseConnector = store.integrations.find((c) => c.id === id);
  if (!baseConnector) {
    return res.status(404).json({ status: 'error', message: `Unknown integration "${id}"` });
  }

  const orgId = caller.orgId;
  const actorEmail = caller.email;
  const orgState = getOrgConnectorState(orgId, id);
  const devAuth = id === 'github' ? getUserGithubAuth(orgId, actorEmail) : undefined;
  const orgSheetsConn = id === 'sheets' ? getWorkspaceSheetsConnection(orgId) : undefined;
  const token = orgSheetsConn?.accessToken || getEffectiveToken(id, orgId, actorEmail);
  if (!token && !(id === 'sheets' && (orgSheetsConn || orgState?.target?.startsWith('http')))) {
    return res.status(400).json({
      status: 'error',
      message: `${baseConnector.name} is not connected for your account. Authorize via OAuth first.`,
    });
  }

  try {
    let signal: IntegrationSignalRecord;

    if (id === 'github') {
      const repo = devAuth?.defaultRepo || devAuth?.repos?.[0] || '';
      if (!repo || !isValidGitHubRepoSlug(repo)) {
        return res.status(400).json({ status: 'error', message: 'No valid GitHub repository connected for this account.' });
      }
      const prRes = await fetch(`https://api.github.com/repos/${repo}/pulls?state=all&per_page=10`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'QuestO' },
        signal: AbortSignal.timeout(10_000),
      });
      const prs = (await prRes.json()) as any[];
      if (!prRes.ok || !Array.isArray(prs)) {
        return res.status(prRes.status || 502).json({ status: 'error', message: (prs as any)?.message || 'Failed to fetch GitHub PRs' });
      }

      for (const pr of prs) {
        const prId = `${orgId}:${repo}#${pr.number}`;
        const existing = store.pullRequests.find((p) => p.id === prId);
        const createdAt = String(pr.created_at || new Date().toISOString());
        const mergedAt = pr.merged_at ? String(pr.merged_at) : undefined;
        const closedAt = pr.closed_at ? String(pr.closed_at) : undefined;
        const match = `${pr.head?.ref || ''} ${pr.title || ''} ${pr.body || ''}`.match(TASK_ID_REGEX);
        const cycleMs = mergedAt ? new Date(mergedAt).getTime() - new Date(createdAt).getTime() : undefined;
        const record: PullRequestRecord = {
          id: prId,
          orgId,
          ownerEmail: actorEmail,
          repo,
          prNumber: Number(pr.number),
          title: String(pr.title || ''),
          branch: String(pr.head?.ref || ''),
          url: String(pr.html_url || ''),
          authorLogin: String(pr.user?.login || 'unknown'),
          linkedTaskId: existing?.linkedTaskId || (match ? match[1].toUpperCase() : undefined),
          state: mergedAt ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open',
          additions: existing?.additions ?? 0,
          deletions: existing?.deletions ?? 0,
          changedFiles: existing?.changedFiles ?? 0,
          createdAt,
          mergedAt,
          closedAt,
          cycleTimeHours: cycleMs && cycleMs > 0 ? Math.round((cycleMs / 3_600_000) * 100) / 100 : undefined,
          reviewers: existing?.reviewers ?? [],
        };
        const idx = store.pullRequests.findIndex((p) => p.id === prId);
        if (idx >= 0) store.pullRequests[idx] = { ...store.pullRequests[idx], ...record };
        else {
          store.pullRequests.unshift(record);
          if (store.pullRequests.length > 250) store.pullRequests.length = 250;
        }
      }

      if (devAuth) {
        devAuth.eventsIngested = (devAuth.eventsIngested || 0) + prs.length;
        devAuth.connectedAt = nowTimestamp();
      }
      savePersistedIntegrations();
      const acctLabel = devAuth?.githubLogin ? `@${devAuth.githubLogin}` : 'GitHub API';
      signal = pushSignal({
        orgId,
        actorEmail,
        provider: 'github',
        kind: 'acp_pull',
        title: `GitHub Synced (${repo})`,
        summary: `Pulled ${prs.length} live PR(s) from GitHub REST API (${prs.filter((p) => p.merged_at).length} merged, ${prs.filter((p) => p.state === 'open').length} open).`,
        author: acctLabel,
        severity: 'info',
      });
    } else if (id === 'slack') {
      const wsSlack = store.workspaceSlackAuth[orgId];
      const chRes = await fetch('https://slack.com/api/conversations.list?types=public_channel,private_channel&limit=20', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const chJson = (await chRes.json()) as { ok: boolean; channels?: Array<{ id: string; name: string }>; error?: string };
      if (!chJson.ok || !chJson.channels) {
        return res.status(502).json({ status: 'error', message: `Slack conversations.list failed: ${chJson.error}` });
      }
      const wanted = (wsSlack?.defaultChannelName || orgState?.target || env.slackChannel || '').replace(/#/g, '').split(',')[0]?.trim().toLowerCase();
      const targetChannel =
        chJson.channels.find((c) => c.name.toLowerCase() === wanted) || chJson.channels[0];
      if (!targetChannel) {
        return res.status(404).json({ status: 'error', message: 'No accessible Slack channels found for this bot token.' });
      }
      let histRes = await fetch(`https://slack.com/api/conversations.history?channel=${targetChannel.id}&limit=8`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      let histJson = (await histRes.json()) as { ok: boolean; messages?: Array<{ text?: string }>; error?: string };
      if (!histJson.ok && histJson.error === 'not_in_channel') {
        await fetch('https://slack.com/api/conversations.join', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ channel: targetChannel.id }),
        }).catch(() => {});
        histRes = await fetch(`https://slack.com/api/conversations.history?channel=${targetChannel.id}&limit=8`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        histJson = (await histRes.json()) as { ok: boolean; messages?: Array<{ text?: string }>; error?: string };
      }
      if (!histJson.ok) {
        const hint =
          histJson.error === 'not_in_channel'
            ? ` — In Slack, open #${targetChannel.name} → Integrations → Add an App → QuestO`
            : '';
        return res.status(502).json({ status: 'error', message: `Slack history failed (#${targetChannel.name}): ${histJson.error}${hint}` });
      }
      const msgs = histJson.messages || [];
      const blockerMsgs = msgs.filter((m) => /block|p0|urgent|stuck|down/i.test(m.text || ''));
      setOrgConnectorState(orgId, 'slack', {
        enabled: true,
        eventsIngested: (orgState?.eventsIngested || 0) + msgs.length,
        lastSyncAt: nowTimestamp(),
      });
      savePersistedIntegrations();
      const acct = wsSlack?.teamName || orgState?.connectedAccount || 'Slack API';
      signal = pushSignal({
        orgId,
        actorEmail,
        provider: 'slack',
        kind: blockerMsgs.length > 0 ? 'blocker_alert' : 'acp_pull',
        title: `Slack Synced (#${targetChannel.name})`,
        summary:
          blockerMsgs.length > 0
            ? `Pulled ${msgs.length} real message(s) — ${blockerMsgs.length} blocker alert(s): "${(blockerMsgs[0].text || '').slice(0, 90)}"`
            : `Pulled ${msgs.length} real message(s) from #${targetChannel.name}; 0 blockers detected.`,
        author: acct,
        severity: blockerMsgs.length > 0 ? 'critical' : 'info',
      });
    } else if (id === 'mail') {
      if (token === 'smtp-configured' || (!token.startsWith('ya29.') && isSmtpConfigured())) {
        const check = await verifySmtpConnection();
        if (!check.ok) {
          return res.status(502).json({ status: 'error', message: `SMTP connection failed: ${check.error}` });
        }
        setOrgConnectorState(orgId, 'mail', {
          enabled: true,
          connectedAccount: check.from,
          target: `${check.host}:${check.port}`,
          eventsIngested: (orgState?.eventsIngested || 0) + 1,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();
        signal = pushSignal({
          orgId,
          actorEmail,
          provider: 'mail',
          kind: 'acp_pull',
          title: `SMTP Mail Verified (${check.from})`,
          summary: `SMTP handshake succeeded against ${check.host}:${check.port} (sender: ${check.from}).`,
          author: check.from,
          severity: 'info',
        });
      } else if (!token.startsWith('ya29.')) {
        const inbox = await listHostingerInboxMessages(5);
        setOrgConnectorState(orgId, 'mail', {
          enabled: true,
          connectedAccount: inbox.address,
          target: inbox.address,
          eventsIngested: (orgState?.eventsIngested || 0) + inbox.messages.length,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();
        signal = pushSignal({
          orgId,
          actorEmail,
          provider: 'mail',
          kind: 'acp_pull',
          title: `Hostinger Mail Synced (${inbox.address})`,
          summary:
            inbox.messages.length > 0
              ? `Fetched ${inbox.messages.length} email(s). Latest: "${inbox.messages[0].subject?.slice(0, 80)}"`
              : `Connected as ${inbox.address} — INBOX checked (0 messages).`,
          author: inbox.address,
          severity: 'info',
        });
      } else {
        const listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const listJson = (await listRes.json()) as { messages?: Array<{ id: string }>; error?: { message?: string } };
        if (!listRes.ok) {
          return res.status(listRes.status).json({ status: 'error', message: listJson.error?.message || 'Gmail API fetch failed' });
        }
        const ids = listJson.messages || [];
        let firstSubject = 'Inbox checked';
        if (ids[0]) {
          const msgRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${ids[0].id}?format=metadata&metadataHeaders=Subject`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const msgJson = (await msgRes.json()) as { payload?: { headers?: Array<{ name: string; value: string }> } };
          const subj = msgJson.payload?.headers?.find((h) => h.name === 'Subject')?.value;
          if (subj) firstSubject = subj;
        }
        setOrgConnectorState(orgId, 'mail', {
          enabled: true,
          eventsIngested: (orgState?.eventsIngested || 0) + ids.length,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();
        const acct = orgState?.connectedAccount || 'Gmail API';
        signal = pushSignal({
          orgId,
          actorEmail,
          provider: 'mail',
          kind: 'acp_pull',
          title: `Gmail Synced (${acct})`,
          summary: `Fetched ${ids.length} recent thread(s). Latest: "${firstSubject.slice(0, 90)}"`,
          author: acct,
          severity: 'info',
        });
      }
    } else if (id === 'teams') {
      const acct = orgState?.connectedAccount || 'Microsoft Teams';
      if (token.startsWith('http')) {
        setOrgConnectorState(orgId, 'teams', {
          enabled: true,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();
        signal = pushSignal({
          orgId,
          actorEmail,
          provider: 'teams',
          kind: 'acp_pull',
          title: 'Microsoft Teams Room Active',
          summary: `Connected Microsoft Teams endpoint (${acct}).`,
          author: acct,
          severity: 'info',
        });
      } else {
        const tRes = await fetch('https://graph.microsoft.com/v1.0/me/joinedTeams', {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10_000),
        });
        const tJson = (await tRes.json().catch(() => ({}))) as { value?: Array<{ displayName?: string }>; error?: { message?: string } };
        if (!tRes.ok) {
          return res.status(tRes.status).json({ status: 'error', message: tJson.error?.message || 'Microsoft Teams Graph API pull failed' });
        }
        const teamsList = tJson.value || [];
        setOrgConnectorState(orgId, 'teams', {
          enabled: true,
          eventsIngested: (orgState?.eventsIngested || 0) + teamsList.length,
          lastSyncAt: nowTimestamp(),
        });
        savePersistedIntegrations();
        signal = pushSignal({
          orgId,
          actorEmail,
          provider: 'teams',
          kind: 'acp_pull',
          title: 'Microsoft Teams Synced',
          summary: `Loaded ${teamsList.length} team(s)${teamsList[0]?.displayName ? `: ${teamsList.map((t) => t.displayName).slice(0, 3).join(', ')}` : ''}.`,
          author: acct,
          severity: 'info',
        });
      }
    } else if (id === 'calendar') {
      const targetCal = orgState?.target && !orgState.target.includes('@') ? orgState.target : 'primary';
      const calId = encodeURIComponent(targetCal);
      const calUrl = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?timeMin=${encodeURIComponent(new Date().toISOString())}&maxResults=8&singleEvents=true&orderBy=startTime`;
      const calRes = await fetch(calUrl, { headers: { Authorization: `Bearer ${token}` } });
      const calJson = (await calRes.json()) as { items?: Array<{ summary?: string }>; error?: { message?: string } };
      if (!calRes.ok) {
        return res.status(calRes.status).json({ status: 'error', message: calJson.error?.message || 'Google Calendar API failed' });
      }
      const events = calJson.items || [];
      setOrgConnectorState(orgId, 'calendar', {
        enabled: true,
        eventsIngested: (orgState?.eventsIngested || 0) + events.length,
        lastSyncAt: nowTimestamp(),
      });
      savePersistedIntegrations();
      signal = pushSignal({
        orgId,
        actorEmail,
        provider: 'calendar',
        kind: 'acp_pull',
        title: `Google Calendar Synced`,
        summary: events.length > 0 ? `Loaded ${events.length} upcoming event(s). Next: "${events[0].summary || 'Meeting'}"` : 'Calendar synced — 0 upcoming events today.',
        author: orgState?.connectedAccount || 'Google Calendar API',
        severity: 'info',
      });
    } else if (id === 'sheets') {
      if (orgSheetsConn) {
        const synced = await syncWorkspaceGoogleSheet(orgId, 'manual_pull');
        signal = pushSignal({
          orgId,
          actorEmail,
          provider: 'sheets',
          kind: 'acp_pull',
          title: `Google Sheet Synced Live (${synced.account})`,
          summary: `Wrote ${synced.rowsSynced} live workspace record(s) into "${synced.spreadsheetTitle}" across 7 tabs.`,
          author: synced.account,
          severity: 'info',
        });
      } else {
        const sheetOrToken = token || orgState?.target || '';
        if (sheetOrToken.startsWith('http') && sheetOrToken.includes('script.google.com')) {
          const gasRes = await callGasGateway('GET_INTERN_EODS', { limit: 15 }, sheetOrToken);
          if (!gasRes || gasRes.status !== 'success') {
            return res.status(502).json({ status: 'error', message: 'Google Sheets Apps Script sync failed.' });
          }
          const rows = Array.isArray(gasRes.eods) ? gasRes.eods.length : 0;
          setOrgConnectorState(orgId, 'sheets', {
            enabled: true,
            eventsIngested: (orgState?.eventsIngested || 0) + rows,
            lastSyncAt: nowTimestamp(),
          });
          savePersistedIntegrations();
          signal = pushSignal({
            orgId,
            actorEmail,
            provider: 'sheets',
            kind: 'acp_pull',
            title: `Google Sheets Synced (Apps Script)`,
            summary: `Pulled ${rows} live row(s) from Apps Script operational ledger.`,
            author: 'Google Sheets API',
            severity: 'info',
          });
        } else {
          const synced = await connectAndProvisionWorkspaceSheet({
            orgId,
            account: orgState?.connectedAccount || 'Google OAuth',
            accessToken: sheetOrToken,
          });
          signal = pushSignal({
            orgId,
            actorEmail,
            provider: 'sheets',
            kind: 'acp_pull',
            title: `Google Sheet Created & Synced`,
            summary: `Provisioned "${synced.record.spreadsheetTitle}" and synced ${synced.rowsSynced} record(s).`,
            author: synced.record.account,
            severity: 'info',
          });
        }
      }
    } else {
      return res.status(404).json({ status: 'error', message: `Unknown integration "${id}"` });
    }

    const updatedConnector = getEnrichedConnectors(orgId, actorEmail).find((c) => c.id === id) || baseConnector;
    return res.json({ status: 'success', connector: updatedConnector, signal });
  } catch (err) {
    return res.status(502).json({
      status: 'error',
      message: err instanceof Error ? err.message : `Sync failed for ${baseConnector.name}`,
    });
  }
});

/* ─── Real Slack Events Webhook Receiver ─────────────────────── */
// Request URL for Event Subscriptions and the /questo slash command:
//   https://<api>/api/integrations/slack/webhook   (optionally ?org=<workspace id>)
// Messages like "backlog: …", "todo: …" or "#backlog …" become Backlog quests; blocker words become a
// P0 quest plus an alert. Everything else counts toward the author's activity.
const SLACK_BLOCKER_RE = /\b(blocked|blocker|p0|outage|is down|stuck|urgent|sev ?1)\b/i;
const SLACK_BACKLOG_RE = /^\s*(?:backlog|todo|to-do|task)\s*[:\-–]\s*/i;
const seenSlackEvents = new Set<string>();
const slackEmailCache = new Map<string, string>();

function verifySlackSignature(req: Request): { ok: true } | { ok: false; status: 401 | 503; message: string } {
  const secret = env.slackSigningSecret || store.oauthApps.slack?.webhookSecret || '';
  if (!secret) {
    return env.nodeEnv === 'production'
      ? { ok: false, status: 503, message: 'SLACK_SIGNING_SECRET is not configured.' }
      : { ok: true };
  }
  const raw = (req as Request & { rawBody?: Buffer }).rawBody;
  const ts = String(req.headers['x-slack-request-timestamp'] || '');
  const sig = String(req.headers['x-slack-signature'] || '');
  if (!raw || !/^\d+$/.test(ts) || !sig.startsWith('v0=')) return { ok: false, status: 401, message: 'Missing Slack signature' };
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return { ok: false, status: 401, message: 'Stale Slack request' };
  const expected = `v0=${crypto.createHmac('sha256', secret).update(`v0:${ts}:`).update(raw).digest('hex')}`;
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, status: 401, message: 'Invalid Slack signature' };
  return { ok: true };
}

async function slackUserEmail(userId: string, orgId?: string): Promise<string | undefined> {
  if (!userId) return undefined;
  if (slackEmailCache.has(userId)) return slackEmailCache.get(userId);
  const cleanOrg = orgId ? orgId.toLowerCase() : '';
  const wsAuth = cleanOrg ? store.workspaceSlackAuth[cleanOrg] : undefined;
  const orgToken = cleanOrg ? getOrgConnectorState(cleanOrg, 'slack')?.accessToken : undefined;
  const token = wsAuth?.accessToken || orgToken || env.slackBotToken;
  if (!token) return undefined;
  try {
    const r = await fetch(`https://slack.com/api/users.info?user=${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2500),
    });
    const j = (await r.json()) as { ok?: boolean; user?: { profile?: { email?: string } } };
    const email = j.ok ? String(j.user?.profile?.email || '').toLowerCase() : '';
    if (email) slackEmailCache.set(userId, email);
    return email || undefined;
  } catch {
    return undefined;
  }
}

async function ingestSlackText(opts: {
  orgId?: string;
  text: string;
  userId: string;
  userName: string;
  channel: string;
  forceKind?: 'backlog' | 'blocker';
  eventId: string;
}): Promise<{ kind: 'backlog' | 'blocker' | 'activity'; taskId?: string }> {
  const text = opts.text.replace(/<@[A-Z0-9]+>/g, '').trim();
  const isBacklog = opts.forceKind === 'backlog' || SLACK_BACKLOG_RE.test(text) || /(^|\s)#backlog\b/i.test(text);
  const isBlocker = opts.forceKind === 'blocker' || (!isBacklog && SLACK_BLOCKER_RE.test(text));
  const email = await slackUserEmail(opts.userId, opts.orgId);
  const author = email || opts.userName || opts.userId;

  pushSignal({
    orgId: opts.orgId,
    actorEmail: email,
    provider: 'slack',
    kind: isBlocker ? 'blocker_alert' : 'webhook',
    title: isBlocker ? `Slack Blocker (${opts.channel})` : isBacklog ? `Slack Backlog (${opts.channel})` : `Slack Update (${opts.channel})`,
    summary: text.slice(0, 180),
    author: `@${opts.userName || opts.userId}`,
    severity: isBlocker ? 'critical' : 'info',
  });

  if (!opts.orgId) return { kind: 'activity' };
  if (!isBacklog && !isBlocker) {
    ActivityLedger.record({ id: `slack-${opts.eventId}`, orgId: opts.orgId, source: 'slack', kind: 'slack_message', actorEmail: email, actorLogin: opts.userName, title: `Message in ${opts.channel}` });
    return { kind: 'activity' };
  }

  const title = text.replace(SLACK_BACKLOG_RE, '').replace(/(^|\s)#backlog\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) || 'Slack item';
  const priority: TaskRecord['priority'] = isBlocker ? 'P0 - Blocker' : /\b(p1|high|asap)\b/i.test(text) ? 'P1 - High' : 'P2 - Medium';
  const taskId = `SLK-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
  const task: TaskRecord = {
    taskId,
    orgId: opts.orgId,
    title,
    description: `From Slack ${opts.channel} by ${author}:\n${text.slice(0, 1500)}`,
    assignee: email ? opts.userName || email.split('@')[0] : 'Unassigned',
    assigneeEmail: email || '',
    priority,
    status: 'Backlog',
    xpBounty: isBlocker ? 80 : 30,
    createdAt: new Date().toISOString(),
    deadline: '',
    blockerDetails: isBlocker ? text.slice(0, 400) : undefined,
    tags: ['slack', isBlocker ? 'blocker' : 'backlog'],
  };
  await DataService.upsertTask(task);
  ActivityLedger.record({ id: `slack-${opts.eventId}`, orgId: opts.orgId, source: 'slack', kind: isBlocker ? 'slack_blocker' : 'slack_backlog', actorEmail: email, actorLogin: opts.userName, title });
  if (isBlocker) {
    await n8nOrgContext.run({ orgId: opts.orgId }, () =>
      SlackService.notifyOperationalEvent({ type: 'TASK_BLOCKED', taskId, title, assignee: task.assignee, priority })
    );
  }
  return { kind: isBlocker ? 'blocker' : 'backlog', taskId };
}

integrationsRouter.post('/slack/webhook', async (req: Request, res: Response) => {
  const check = verifySlackSignature(req);
  if (!check.ok) return res.status(check.status).json({ status: 'error', message: check.message });

  const body = req.body || {};
  if (body.type === 'url_verification' && body.challenge) {
    return res.json({ challenge: body.challenge });
  }

  const connector = store.integrations.find((c) => c.id === 'slack');
  if (connector) {
    connector.enabled = true;
    connector.eventsIngested += 1;
    connector.lastSyncAt = nowTimestamp();
    savePersistedIntegrations();
  }

  // Interactivity (buttons on the standup prompt). Slack posts form-encoded `payload=<json>`.
  if (typeof body.payload === 'string') {
    let payload: any = null;
    try {
      payload = JSON.parse(body.payload);
    } catch {
      return res.status(400).json({ status: 'error', message: 'Malformed Slack payload' });
    }
    res.status(200).send('');
    const action = Array.isArray(payload?.actions) ? payload.actions[0] : null;
    if (payload?.type === 'block_actions' && action && String(action.action_id || '').startsWith('standup_')) {
      const orgId = resolveSlackOrg({ queryOrg: req.query.org, teamId: payload.team?.id || payload.user?.team_id });
      void StandupAgent.handleBlockAction({
        orgId,
        slackUserId: String(payload.user?.id || ''),
        actionId: String(action.action_id),
        value: String(action.value || ''),
      }).catch((err) => console.warn('[standup-agent] action failed:', err instanceof Error ? err.message : err));
    }
    if (payload?.type === 'block_actions' && action && /^meetnotes_(approve|dismiss)$/.test(String(action.action_id || ''))) {
      const orgId = resolveSlackOrg({ queryOrg: req.query.org, teamId: payload.team?.id || payload.user?.team_id });
      if (orgId) {
        void handleCardAction({ orgId, slackUserId: String(payload.user?.id || ''), actionId: String(action.action_id), value: String(action.value || ''), mayAssign: mayAssignTasks }).catch((err) =>
          console.warn('[meeting-notes] card action failed:', err instanceof Error ? err.message : err)
        );
      }
    }
    return;
  }

  // Slash command: /questo backlog <title> · /questo blocker <text> · /questo <title>
  if (typeof body.command === 'string') {
    const orgId = resolveSlackOrg({ queryOrg: req.query.org, teamId: body.team_id });
    if (!orgId) {
      return res.json({ response_type: 'ephemeral', text: 'This Slack workspace is not linked to a QuestO workspace yet. Connect Slack from QuestO Settings.' });
    }
    const raw = String(body.text || '').trim();
    const [first, ...rest] = raw.split(/\s+/);
    const sub = (first || '').toLowerCase();
    const forceKind = sub === 'blocker' ? 'blocker' : 'backlog';
    const text = sub === 'blocker' || sub === 'backlog' || sub === 'todo' ? rest.join(' ') : raw;
    if (!text) {
      return res.json({ response_type: 'ephemeral', text: 'Usage: `/questo backlog <what needs doing>` or `/questo blocker <what is blocking you>`' });
    }
    const out = await ingestSlackText({
      orgId,
      text,
      userId: String(body.user_id || ''),
      userName: String(body.user_name || ''),
      channel: body.channel_name ? `#${body.channel_name}` : '#slack',
      forceKind,
      eventId: `cmd-${body.trigger_id || Date.now()}`,
    });
    return res.json({
      response_type: 'ephemeral',
      text: out.kind === 'blocker' ? `🚨 Blocker logged as \`${out.taskId}\` (P0). Leadership has been alerted.` : `✅ Added to the QuestO backlog as \`${out.taskId}\`.`,
    });
  }

  const event = body.event || {};
  const eventId = String(body.event_id || event.client_msg_id || event.ts || '');
  // Ignore bots (including our own alerts), edits/joins, and Slack's retries of events already handled.
  if (event.bot_id || event.subtype || (eventId && seenSlackEvents.has(eventId))) {
    return res.status(200).json({ status: 'ok', ignored: true });
  }
  const text = String(event.text || body.text || '');
  if (!text) return res.status(400).json({ status: 'error', message: 'Empty Slack event text' });
  if (eventId) {
    if (seenSlackEvents.size > 2000) seenSlackEvents.clear();
    seenSlackEvents.add(eventId);
  }

  const orgId = resolveSlackOrg({ queryOrg: req.query.org, teamId: body.team_id || event.team });
  const channel = String(body.channel_name || event.channel || '#slack');
  // Slack expects an answer within 3 seconds; do the work after acknowledging.
  res.status(200).json({ status: 'ok', ingested: true, orgMatched: Boolean(orgId) });
  const isDirectMessage = event.type === 'message' && event.channel_type === 'im';
  void (async () => {
    // A DM reply to an open standup prompt becomes the standup; any other DM is ingested as before.
    if (isDirectMessage && orgId) {
      const handled = await StandupAgent.handleDirectMessage({
        orgId,
        slackUserId: String(event.user || ''),
        text,
        threadTs: typeof event.thread_ts === 'string' ? event.thread_ts : undefined,
      });
      if (handled) return;
    }
    await ingestSlackText({
      orgId,
      text,
      userId: String(event.user || ''),
      userName: String(body.user_name || event.user || 'slack-user'),
      channel: channel.startsWith('#') ? channel : `<#${channel}>`,
      eventId: eventId || `${Date.now()}`,
    });
  })().catch((err) => console.warn('[slack] ingest failed:', err instanceof Error ? err.message : err));
});

/* ─── Real Inbound Email Webhook Receiver ────────────────────── */
integrationsRouter.post('/mail/webhook', (req: Request, res: Response) => {
  const body = req.body || {};
  const subject = String(body.subject || '');
  const snippet = String(body.snippet || body.text || '');
  if (!subject && !snippet) return res.status(400).json({ status: 'error', message: 'subject or text required' });

  const connector = store.integrations.find((c) => c.id === 'mail');
  if (connector) {
    connector.enabled = true;
    connector.eventsIngested += 1;
    connector.lastSyncAt = nowTimestamp();
    savePersistedIntegrations();
  }

  const from = String(body.from || 'external-sender');
  const isUrgent = /urgent|blocker|failed|p0|incident/i.test(`${subject} ${snippet}`);

  const signal = pushSignal({
    provider: 'mail',
    kind: isUrgent ? 'blocker_alert' : 'webhook',
    title: subject.slice(0, 90) || 'Inbound Email',
    summary: snippet.slice(0, 180),
    author: from,
    severity: isUrgent ? 'warning' : 'info',
  });

  return res.status(200).json({ status: 'ok', ingested: true, signal });
});

/* ─── n8n / Admin Google Sheets Live Sync Trigger ─────────────── */
integrationsRouter.post('/sheets/webhook', async (req: Request, res: Response) => {
  const caller = await authorizeIntegrationAction(req, res, 'sheets_webhook');
  if (!caller) return;
  const targetOrg = String(req.body?.orgId || caller.orgId || '').trim().toLowerCase() || undefined;
  try {
    if (targetOrg && store.workspaceSheetsAuth[targetOrg]) {
      const synced = await syncWorkspaceGoogleSheet(targetOrg, 'n8n_webhook');
      return res.json({ status: 'success', synced: [synced] });
    }
    if (!caller.isSuperAdmin) {
      return res.json({ status: 'success', synced: [], message: 'Google Sheets is not connected for this organization yet.' });
    }
    const keys = Object.keys(store.workspaceSheetsAuth);
    if (keys.length === 0) {
      return res.json({ status: 'success', synced: [], message: 'No Google Sheets workspaces connected yet.' });
    }
    const results = [];
    for (const key of keys) {
      results.push(await syncWorkspaceGoogleSheet(key, 'n8n_webhook'));
    }
    return res.json({ status: 'success', synced: results });
  } catch (err) {
    return res.status(502).json({
      status: 'error',
      message: err instanceof Error ? err.message : 'Google Sheets webhook sync failed.',
    });
  }
});
