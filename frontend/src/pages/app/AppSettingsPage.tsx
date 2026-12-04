import React, { useState, useEffect } from 'react';
import {
  Database, RefreshCw, CheckCircle2, AlertCircle, LogOut, Shield,
  Sparkles, GitPullRequest, MessageSquare, Mail, Calendar, FileSpreadsheet,
  Workflow, Copy, Check, SlidersHorizontal, Loader2, ExternalLink, X, KeyRound,
  Kanban, Layers, FileText, Palette
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  ApiService,
  BackendSettings,
  BackendHealth,
  AiStatus,
  IntegrationConnectorItem,
  IntegrationSignalItem,
  IntegrationProviderId,
  SlackWorkspaceStatus,
} from '../../services/api';
import { PageHeader } from '../../components/ui/PageHeader';
import { PERMISSIONS } from '../../lib/permissions';

const UPCOMING_INTEGRATIONS: Array<{
  id: string;
  name: string;
  subtitle: string;
  category: string;
  icon: React.ReactNode;
}> = [
    {
      id: 'jira',
      name: 'Jira',
      subtitle: 'Syncs Jira issues, epics & sprint velocity directly into QuestO quests.',
      category: 'Issue Tracking',
      icon: <Kanban className="w-5 h-5 text-blue-600 dark:text-blue-400" />,
    },
    {
      id: 'linear',
      name: 'Linear',
      subtitle: 'Auto-links Linear cycles, issue states & engineering triage queues.',
      category: 'Issue Tracking',
      icon: <Layers className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />,
    },
    {
      id: 'notion',
      name: 'Notion',
      subtitle: 'Imports engineering RFCs, standup notes & roadmap specs.',
      category: 'Knowledge Base',
      icon: <FileText className="w-5 h-5 text-zinc-700 dark:text-zinc-300" />,
    },
    {
      id: 'figma',
      name: 'Figma',
      subtitle: 'Connects design review threads & component handoff status.',
      category: 'Design Ops',
      icon: <Palette className="w-5 h-5 text-pink-600 dark:text-pink-400" />,
    },
    {
      id: 'google-auth',
      name: 'Google Auth (SSO)',
      subtitle: 'Workspace single sign-on & organization directory sync via Google OAuth.',
      category: 'Authentication',
      icon: <Shield className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
    },
  ];

const PROVIDER_META: Record<
  IntegrationProviderId,
  {
    icon: React.ReactNode;
    subtitle: string;
    cta: string;
    tokenLabel: string;
    tokenPlaceholder: string;
    targetLabel: string;
    targetPlaceholder: string;
    oauthLabel?: string;
    oauthEnvHint?: string;
    tokenHelp: string;
  }
> = {
  github: {
    icon: <GitPullRequest className="w-5 h-5 text-zinc-900 dark:text-white" />,
    subtitle: 'Auto-updates quests, XP & PR velocity from your real repositories.',
    cta: 'Connect GitHub',
    tokenLabel: 'GitHub Personal Access Token',
    tokenPlaceholder: 'ghp_... or github_pat_...',
    targetLabel: 'Repository (owner/repo)',
    targetPlaceholder: 'Atofinite5/QuestO',
    oauthLabel: 'Continue with GitHub OAuth',
    oauthEnvHint: 'GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET',
    tokenHelp: 'Generate a token at github.com/settings/tokens (repo + read:user) or authorize via GitHub OAuth.',
  },
  slack: {
    icon: <MessageSquare className="w-5 h-5 text-purple-600 dark:text-purple-400" />,
    subtitle: 'Pulls real standups & blocker alerts directly from your Slack channels.',
    cta: 'Connect Slack',
    tokenLabel: 'Slack Bot User OAuth Token',
    tokenPlaceholder: 'xoxb-...',
    targetLabel: 'Channel Name (e.g. #eng-standups)',
    targetPlaceholder: '#eng-standups',
    oauthLabel: 'Add to Slack Workspace',
    oauthEnvHint: 'SLACK_CLIENT_ID & SLACK_CLIENT_SECRET',
    tokenHelp: 'Use a Slack Bot Token (xoxb-...) with channels:read & channels:history from api.slack.com/apps.',
  },
  teams: {
    icon: <MessageSquare className="w-5 h-5 text-[#4F46E5] dark:text-[#818CF8]" strokeWidth={1.5} />,
    subtitle: 'Creates live Microsoft Teams meetings & manages workspace team channels from Questo.',
    cta: 'Connect Teams',
    tokenLabel: 'Microsoft Teams Webhook URL or Graph Token',
    tokenPlaceholder: 'https://...webhook.office.com/webhookb2/...',
    targetLabel: 'Team / Channel Link',
    targetPlaceholder: 'https://teams.microsoft.com/l/meetup-join/...',
    oauthLabel: 'Sign in with Microsoft Teams',
    oauthEnvHint: 'MS_TEAMS_CLIENT_ID & MS_TEAMS_CLIENT_SECRET',
    tokenHelp: 'Sign in with Microsoft Teams (OAuth) or paste a Microsoft Teams meeting/webhook URL.',
  },
  mail: {
    icon: <Mail className="w-5 h-5 text-rose-600 dark:text-rose-400" />,
    subtitle: 'Dispatches workspace invites & meeting alerts via SMTP and reads Gmail threads.',
    cta: 'Connect SMTP / Email',
    tokenLabel: 'Google OAuth / Hostinger Token',
    tokenPlaceholder: 'ya29.... or Hostinger API token',
    targetLabel: 'Inbox Label / Account (optional)',
    targetPlaceholder: 'me',
    oauthLabel: 'Continue with Google (Gmail)',
    oauthEnvHint: 'GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET',
    tokenHelp: 'Configure SMTP above for outbound workspace invites, or connect via Google OAuth / Hostinger API.',
  },
  calendar: {
    icon: <Calendar className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />,
    subtitle: 'Syncs real upcoming meetings from Google Calendar into focus load.',
    cta: 'Connect Calendar',
    tokenLabel: 'Google OAuth Access Token',
    tokenPlaceholder: 'ya29....',
    targetLabel: 'Calendar ID',
    targetPlaceholder: 'primary',
    oauthLabel: 'Continue with Google Calendar',
    oauthEnvHint: 'GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET',
    tokenHelp: 'Connect via 1-click Google OAuth or paste a Google OAuth token with calendar.readonly scope.',
  },
  sheets: {
    icon: <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
    subtitle: 'Live two-way sync with your Google Apps Script spreadsheet.',
    cta: 'Connect Sheets',
    tokenLabel: 'Apps Script Web App URL',
    tokenPlaceholder: 'https://script.google.com/macros/s/.../exec',
    targetLabel: 'Sheet Label',
    targetPlaceholder: 'Questo Ops Sheet',
    oauthLabel: 'Continue with Google Sheets',
    oauthEnvHint: 'GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET',
    tokenHelp: 'Deploy questo/gas/Code.js as a Web App and paste the /exec URL to verify live reads.',
  },
  n8n: {
    icon: <Workflow className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
    subtitle: 'Triggers live n8n workflows when blockers or PR reviews stall.',
    cta: 'Connect n8n',
    tokenLabel: 'n8n Webhook URL',
    tokenPlaceholder: 'https://your-n8n.app/webhook/questo',
    targetLabel: 'Workflow Label',
    targetPlaceholder: 'Blocker Escalation Workflow',
    tokenHelp: 'Paste an active n8n Webhook trigger URL; QuestO will verify it with a live HTTP POST.',
  },
};

export const AppSettingsPage: React.FC = () => {
  const { user, logout } = useAuth();

  const [settings, setSettings] = useState<BackendSettings>({
    webAppUrl: '',
    n8nWebhookUrl: '',
    useLiveBackend: true,
  });

  const [isTesting, setIsTesting] = useState(false);
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [savedNotification, setSavedNotification] = useState(false);

  const [connectors, setConnectors] = useState<IntegrationConnectorItem[]>([]);
  const [signals, setSignals] = useState<IntegrationSignalItem[]>([]);
  const [syncBusyId, setSyncBusyId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'integrations' | 'account'>('integrations');
  const [showGatewayAdvanced, setShowGatewayAdvanced] = useState(false);

  // Real Connect Modal state
  const [modalConnector, setModalConnector] = useState<IntegrationConnectorItem | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectBusy, setConnectBusy] = useState(false);
  const [showManualToken, setShowManualToken] = useState(false);
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [slackStatus, setSlackStatus] = useState<SlackWorkspaceStatus | null>(null);
  const [showSlackHostSetup, setShowSlackHostSetup] = useState(false);
  const [slackChannelBusy, setSlackChannelBusy] = useState(false);

  const loadAll = async () => {
    const [h, ai, intg, slk] = await Promise.all([
      ApiService.getBackendHealth(),
      ApiService.getAiStatus(),
      ApiService.getIntegrations(),
      ApiService.getSlackStatus(user?.companyId),
    ]);
    setHealth(h);
    setAiStatus(ai);
    setConnectors(intg.connectors);
    setSignals(intg.signals);
    setSlackStatus(slk);
  };

  useEffect(() => {
    setSettings(ApiService.getSettings());
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('connected');
    const oauthError = params.get('oauth_error');
    const oauthSetup = params.get('oauth_setup');
    const teamParam = params.get('team');
    const chParam = params.get('channels');
    const memParam = params.get('members');

    if (connected === 'slack') {
      const details = [
        teamParam ? `workspace ${teamParam}` : 'Slack workspace',
        chParam ? `${chParam} channels` : null,
        memParam ? `${memParam} members` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      setStatusBanner({ ok: true, text: `Slack logged in & synced automatically (${details}).` });
      void loadAll();
    } else if (connected) {
      const id = connected as IntegrationProviderId;
      setStatusBanner({ ok: true, text: `${connected.toUpperCase()} connected directly! Syncing live data...` });
      ApiService.pullIntegrationTool(id).then(() => loadAll());
    } else if (oauthError) {
      setStatusBanner({ ok: false, text: `OAuth error: ${oauthError}` });
    } else if (oauthSetup === 'slack') {
      setStatusBanner({
        ok: false,
        text: 'One-time QuestO Slack App setup required before entities can sign in with Slack.',
      });
      setShowSlackHostSetup(true);
    }
    void loadAll();
  }, []);

  const openConnectModal = (c: IntegrationConnectorItem) => {
    setModalConnector(c);
    setTokenInput('');
    setTargetInput(c.target || PROVIDER_META[c.id].targetPlaceholder);
    setConnectError(null);
    setShowManualToken(c.id === 'sheets' || c.id === 'n8n');
    setShowSlackHostSetup(false);
    setOauthClientId('');
    setOauthClientSecret('');
    const [existingHost, existingPort] = (c.id === 'mail' && c.target ? c.target : '').split(':');
    setSmtpHost(existingHost && existingHost.includes('.') ? existingHost : '');
    setSmtpPort(existingPort && /^\d+$/.test(existingPort) ? existingPort : '587');
    setSmtpSecure(existingPort === '465');
    setSmtpUser(c.id === 'mail' && c.connectedAccount ? c.connectedAccount : '');
    setSmtpPass('');
    setSmtpFrom(c.id === 'mail' && c.connectedAccount ? c.connectedAccount : '');
  };

  const handleConnectSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalConnector) return;
    if (!smtpHost.trim()) {
      setConnectError('SMTP host is required (e.g. smtp.hostinger.com or smtp.gmail.com).');
      return;
    }
    setConnectBusy(true);
    setConnectError(null);
    const portNum = Number(smtpPort) || 587;
    const res = await ApiService.connectIntegration('mail', {
      enabled: true,
      smtp: {
        host: smtpHost.trim(),
        port: portNum,
        secure: smtpSecure || portNum === 465,
        user: smtpUser.trim(),
        pass: smtpPass,
        from: (smtpFrom || smtpUser).trim(),
        fromName: 'QuestO',
      },
    });
    if (!res.success) {
      setConnectError(res.message || 'SMTP verification failed.');
      setConnectBusy(false);
      return;
    }
    const pullRes = await ApiService.pullIntegrationTool('mail');
    await loadAll();
    setConnectBusy(false);
    setModalConnector(null);
    setStatusBanner({
      ok: true,
      text: pullRes.signal?.summary || 'SMTP email provider verified & connected!',
    });
  };

  const handleDirectGitHubFlow = (c: IntegrationConnectorItem) => {
    if (c.oauthReady) {
      window.location.href = `${ApiService.API_BASE_URL}/api/integrations/github/oauth/start`;
      return;
    }
    const basePublic = (c.publicUrl || ApiService.API_BASE_URL).replace(/\/$/, '');
    const appBase = (c.frontendUrl || window.location.origin).replace(/\/$/, '');
    const isLocalhost = basePublic.startsWith('http://localhost') || basePublic.startsWith('http://127.0.0.1');
    const manifest: Record<string, unknown> = {
      name: `QuestO-Sync-${Math.floor(1000 + Math.random() * 9000)}`,
      url: appBase,
      redirect_url: `${basePublic}/api/integrations/github/manifest/callback`,
      callback_urls: [`${basePublic}/api/integrations/github/oauth/callback`],
      request_oauth_on_install: true,
      public: false,
      default_permissions: {
        contents: 'read',
        issues: 'read',
        pull_requests: 'read',
        metadata: 'read',
      },
      default_events: ['pull_request', 'pull_request_review'],
    };
    if (!isLocalhost) {
      manifest.hook_attributes = { url: `${basePublic}/api/webhooks/github`, active: true };
    }
    const form = document.createElement('form');
    form.method = 'post';
    form.action = 'https://github.com/settings/apps/new';
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = 'manifest';
    input.value = JSON.stringify(manifest);
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
    document.body.removeChild(form);
  };

  const handleSaveOAuthAppAndLaunch = async () => {
    if (!modalConnector) return;
    if (!oauthClientId.trim() || !oauthClientSecret.trim()) {
      setConnectError('Both Client ID and Client Secret are required to enable OAuth.');
      return;
    }
    setConnectBusy(true);
    setConnectError(null);
    const oauthGroupId =
      modalConnector.id === 'mail' || modalConnector.id === 'calendar' || modalConnector.id === 'sheets'
        ? ('google' as IntegrationProviderId)
        : modalConnector.id;
    const saved = await ApiService.saveOAuthConfig(oauthGroupId, oauthClientId.trim(), oauthClientSecret.trim());
    setConnectBusy(false);
    if (!saved.success) {
      setConnectError(saved.message || 'Failed to save OAuth configuration.');
      return;
    }
    window.location.href = `${ApiService.API_BASE_URL}/api/integrations/${modalConnector.id}/oauth/start`;
  };

  const buildSlackManifestUrl = (c: IntegrationConnectorItem) => {
    const basePublic = (c.publicUrl || ApiService.API_BASE_URL).replace(/\/$/, '');
    const manifest = {
      display_information: { name: 'Questo', description: 'Sync engineering standups, blockers and alerts' },
      features: { bot_user: { display_name: 'Questo', always_online: true } },
      oauth_config: {
        redirect_urls: [`${basePublic}/api/integrations/slack/oauth/callback`],
        scopes: {
          bot: [
            'channels:read',
            'channels:history',
            'channels:join',
            'groups:read',
            'users:read',
            'users:read.email',
            'chat:write',
            'team:read',
          ],
        },
      },
      settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
    };
    return `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(manifest))}`;
  };

  const handleSlackDirectLogin = (c: IntegrationConnectorItem) => {
    if (c.oauthReady) {
      window.location.href = ApiService.getSlackOAuthUrl(user?.companyId, user?.email, '/app/settings');
      return;
    }
    setShowSlackHostSetup(true);
    setConnectError(null);
  };

  const handleSelectSlackChannel = async (channelName: string) => {
    setSlackChannelBusy(true);
    const res = await ApiService.selectSlackChannel(channelName, user?.companyId);
    await loadAll();
    setSlackChannelBusy(false);
    if (res.success && res.channel) {
      setStatusBanner({ ok: true, text: `Slack alert channel updated to ${res.channel}.` });
    }
  };

  const handleVerifyAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalConnector) return;
    setConnectBusy(true);
    setConnectError(null);

    const payload =
      modalConnector.id === 'sheets' || modalConnector.id === 'n8n'
        ? { enabled: true, target: tokenInput.trim() || targetInput.trim(), token: tokenInput.trim() }
        : { enabled: true, token: tokenInput.trim(), target: targetInput.trim() };

    const res = await ApiService.connectIntegration(modalConnector.id, payload);
    if (!res.success) {
      setConnectError(res.message || 'Verification failed.');
      setConnectBusy(false);
      return;
    }

    // Immediately execute first real live pull
    const pullRes = await ApiService.pullIntegrationTool(modalConnector.id);
    await loadAll();
    setConnectBusy(false);
    setModalConnector(null);
    setStatusBanner(
      pullRes.success
        ? { ok: true, text: `${modalConnector.name} connected and synced live!` }
        : { ok: true, text: `${modalConnector.name} connected. (${pullRes.message || 'Run Sync Now to pull records'})` }
    );
  };

  const handleDisconnect = async (c: IntegrationConnectorItem) => {
    setConnectBusy(true);
    await ApiService.connectIntegration(c.id, { enabled: false });
    if (c.id === 'slack') setSlackStatus(null);
    await loadAll();
    setConnectBusy(false);
    setModalConnector(null);
    setStatusBanner({ ok: true, text: `Disconnected ${c.name}.` });
  };

  const handleSyncNow = async (c: IntegrationConnectorItem) => {
    setSyncBusyId(c.id);
    setStatusBanner(null);
    const res = await ApiService.pullIntegrationTool(c.id);
    await loadAll();
    setSyncBusyId(null);
    setStatusBanner(
      res.success
        ? { ok: true, text: res.signal?.summary || `${c.name} synced live.` }
        : { ok: false, text: res.message || `Failed to sync ${c.name}.` }
    );
  };

  const handleCopyWebhook = async (id: string, fullUrl: string) => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      /* ignore */
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    ApiService.saveSettings(settings);
    setSavedNotification(true);
    setTimeout(() => setSavedNotification(false), 3000);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    const [res] = await Promise.all([
      ApiService.testBackendConnection(settings.webAppUrl),
      loadAll(),
    ]);
    setIsTesting(false);
    setTestResult(res);
  };

  const handleTestSlack = async () => {
    setIsTesting(true);
    setTestResult(null);
    const res = await ApiService.testSlackAlert();
    setIsTesting(false);
    setTestResult({
      success: Boolean(res?.slack?.sent),
      message: res?.slack?.sent
        ? `Test Slack alert sent via ${res.slack.via || 'webhook'} ✓`
        : `Slack test failed: ${res?.slack?.reason || 'Set SLACK_WEBHOOK_URL in backend/.env'}`,
    });
  };

  const handleTestSmtp = async () => {
    setIsTesting(true);
    setTestResult(null);
    const res = await ApiService.testSmtpMail();
    setIsTesting(false);
    setTestResult({
      success: Boolean(res?.mail?.verified || res?.mail?.sent),
      message:
        res?.mail?.verified || res?.mail?.sent
          ? `SMTP verified (${res.mail.host}:${res.mail.port} · ${res.mail.from}) ✓`
          : `SMTP check failed: ${res?.mail?.reason || 'Set SMTP_HOST, SMTP_USER, SMTP_PASS in backend/.env'}`,
    });
  };

  const connectedCount = connectors.filter((c) => c.enabled).length;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <PageHeader
          title="Settings"
          subtitle="Manage your connected workspace apps, account profile, and security preferences."
        />

        {/* Segmented Tab Switcher: Integrations | Account */}
        <div className="inline-flex items-center p-1 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shrink-0 self-start sm:self-auto">
          {[
            { id: 'integrations' as const, label: 'Integrations' },
            { id: 'account' as const, label: 'Account' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${activeTab === tab.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white '
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-medium flex items-center justify-between gap-3 border ${statusBanner.ok
              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/25'
              : 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-500/25'
            }`}
        >
          <div className="flex items-center gap-2">
            {statusBanner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{statusBanner.text}</span>
          </div>
          <button type="button" onClick={() => setStatusBanner(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'integrations' && (() => {
        const visibleConnectors = connectors.filter((c) => c.id !== 'mail' && c.id !== 'n8n');
        const visibleConnectedCount = visibleConnectors.filter((c) => c.enabled).length;
        return (
          <div className="space-y-8">
            {/* Real Direct Integrations Grid */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                    Apps & Tools
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {visibleConnectedCount} of {visibleConnectors.length || 5} connected · Verified against live external APIs
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleConnectors.map((c) => {
                  const meta = PROVIDER_META[c.id];
                  const isBusy = syncBusyId === c.id;

                  return (
                    <div
                      key={c.id}
                      className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 p-5 space-y-3.5  transition-all hover:border-zinc-300 dark:hover:border-zinc-700"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-center shrink-0">
                          {meta.icon}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-zinc-950 dark:text-white truncate">{c.name}</h4>
                            {c.enabled ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {c.connectedAccount || 'Connected'}
                              </span>
                            ) : (
                              <span className="text-[10px] font-medium text-zinc-400 shrink-0">Not connected</span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                            {meta.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
                        <span className="text-[11px] text-zinc-400 truncate">
                          {c.enabled
                            ? `${c.target ? `${c.target} · ` : ''}${c.eventsIngested} live records`
                            : 'Requires real OAuth or API token'}
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {c.enabled && (
                            <button
                              type="button"
                              onClick={() => openConnectModal(c)}
                              title="Manage Connection"
                              className="p-1.5 rounded-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {c.enabled ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSyncNow(c)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                              <span>{isBusy ? 'Syncing...' : 'Sync Now'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openConnectModal(c)}
                              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                            >
                              <span>{meta.cta}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Upcoming & Other Integrations */}
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                  Other Integrations &amp; Auth
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Upcoming connectors in development — Jira, Linear, Notion, Figma &amp; Google Auth
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {UPCOMING_INTEGRATIONS.map((item) => (
                  <div
                    key={item.id}
                    className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 p-5 space-y-3.5 opacity-90"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-center shrink-0">
                        {item.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-sm font-bold text-zinc-950 dark:text-white truncate">{item.name}</h4>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold shrink-0">
                            Coming Soon
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
                      <span className="text-[11px] text-zinc-400 truncate">{item.category}</span>
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 text-xs font-semibold cursor-not-allowed"
                      >
                        Coming Soon
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Synced Activity */}
            <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-6  space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-500" />
                    <span>Live Synced Updates</span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Real events pulled via API or received via webhook from your connected accounts.
                  </p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                  {signals.length} event(s)
                </span>
              </div>

              {signals.length > 0 ? (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {signals.slice(0, 8).map((sig) => (
                    <div key={sig.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                          {PROVIDER_META[sig.provider]?.icon || <Workflow className="w-5 h-5 text-zinc-400" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-zinc-900 dark:text-white">{sig.title}</span>
                            {sig.severity !== 'info' && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300">
                                Needs Attention
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">{sig.summary}</p>
                        </div>
                      </div>
                      <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">{sig.timestamp}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-400 py-5 text-center">
                  No live events synced yet. Connect a real account above (e.g., GitHub or Slack) to pull real data.
                </p>
              )}
            </div>
          </div>
        );
      })()}

      {activeTab === 'account' && (
        <div className="space-y-6">
          {/* Account Profile Card */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-6  space-y-4">
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-500" />
              <span>Account Profile & Role</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800">
                <span className="text-[10px] text-zinc-400 uppercase font-semibold block mb-0.5">Signed In As</span>
                <span className="font-bold text-zinc-900 dark:text-white text-sm">{user?.name}</span>
                <span className="text-zinc-500 block">{user?.email}</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800">
                <span className="text-[10px] text-zinc-400 uppercase font-semibold block mb-0.5">Workspace & Role</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400 text-sm">{user?.role}</span>
                <span className="text-zinc-500 block">{user?.companyName}</span>
              </div>
            </div>
          </div>

          {/* Collapsible Advanced Settings */}
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-6  space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-indigo-500" />
                  <span>Workspace & System Details</span>
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Signed in as {user?.name} ({user?.role}) · {health?.status === 'ok' ? `Backend online :${health.port}` : 'Backend offline'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGatewayAdvanced(!showGatewayAdvanced)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                <span>{showGatewayAdvanced ? 'Hide Advanced' : 'Advanced Settings'}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            {showGatewayAdvanced && (
              <form onSubmit={handleSave} className="pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-4">
                {/* Microservice Endpoint Readout */}
                <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Backend Microservice Gateway (VITE_API_BASE_URL)
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleTestSmtp}
                        disabled={isTesting}
                        className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        Test SMTP
                      </button>
                      <button
                        type="button"
                        onClick={handleTestSlack}
                        disabled={isTesting}
                        className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Test Slack Alert
                      </button>
                      <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={isTesting}
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isTesting ? 'animate-spin' : ''}`} />
                        <span>Test Microservice Health</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-xs font-mono text-zinc-800 dark:text-zinc-200">{ApiService.API_BASE_URL}</div>
                  {health && (
                    <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-mono">
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.supabaseConnected ? 'bg-emerald-500/10 text-emerald-600' : health.integrations.supabaseConfigured ? 'bg-amber-500/10 text-amber-600' : 'bg-zinc-200/60 dark:bg-zinc-800 text-zinc-500'}`}>
                        Supabase: {health.integrations.supabaseConnected ? 'Connected ✓' : health.integrations.supabaseConfigured ? 'Error (check key)' : 'Set service_role key in backend/.env'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.gasConfigured ? 'bg-emerald-500/10 text-emerald-600' : 'bg-zinc-200/60 dark:bg-zinc-800 text-zinc-500'}`}>
                        Apps Script: {health.integrations.gasConfigured ? 'Configured' : 'Unset in backend/.env'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.aiConfigured ? 'bg-emerald-500/10 text-emerald-600' : 'bg-zinc-200/60 dark:bg-zinc-800 text-zinc-500'}`}>
                        Agent Keys: {health.integrations.aiConfigured ? 'Configured' : 'Unset in backend/.env'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.audioConfigured ? 'bg-emerald-500/10 text-emerald-600' : 'bg-zinc-200/60 dark:bg-zinc-800 text-zinc-500'}`}>
                        Audio STT: {health.integrations.audioConfigured ? `Groq (${health.integrations.audioModel || 'whisper-large-v3'})` : 'Add GROQ_API_KEY in backend/.env'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.githubWebhookConfigured ? 'bg-emerald-500/10 text-emerald-600' : 'bg-zinc-200/60 dark:bg-zinc-800 text-zinc-500'}`}>
                        GitHub Webhook: {health.integrations.githubWebhookConfigured ? 'Configured ✓' : 'Unset in backend/.env'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.slackConfigured ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}`}>
                        Slack Alerts: {health.integrations.slackConfigured ? 'Configured ✓' : 'Add SLACK_WEBHOOK_URL in backend/.env'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md ${health.integrations.smtpConfigured || health.integrations.mailConfigured ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}`}>
                        Email ({health.integrations.smtpConfigured ? 'SMTP' : health.integrations.mailProvider || 'SMTP'}): {health.integrations.smtpConfigured || health.integrations.mailConfigured ? `${health.integrations.mailFrom || 'Configured'} ✓` : 'Add SMTP_HOST/USER/PASS in backend/.env'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-500 mb-1">
                      Google Apps Script URL (Optional)
                    </label>
                    <input
                      type="url"
                      value={settings.webAppUrl}
                      onChange={(e) => setSettings({ ...settings, webAppUrl: e.target.value })}
                      placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-500 mb-1">
                      n8n Webhook URL (Optional)
                    </label>
                    <input
                      type="url"
                      value={settings.n8nWebhookUrl}
                      onChange={(e) => setSettings({ ...settings, n8nWebhookUrl: e.target.value })}
                      placeholder="https://n8n.company.com/webhook/questo-blocker"
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {testResult && (
                  <div className={`p-2.5 rounded-xl text-xs flex items-center gap-2 ${testResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20'
                      : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/20'
                    }`}>
                    {testResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                    <span>{testResult.message}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  {savedNotification ? (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Saved
                    </span>
                  ) : <span />}
                  {PERMISSIONS.canManageSettings(user) && (
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
                    >
                      Save Overrides
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          {/* Sign Out Card */}
          <div className="p-6 rounded-xl bg-rose-50/30 dark:bg-rose-950/10 border border-rose-200/50 dark:border-rose-500/10 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-rose-950 dark:text-rose-200 flex items-center gap-2">
                <Shield className="w-4 h-4 text-rose-500" />
                <span>Sign Out of Workspace</span>
              </h4>
              <p className="text-xs text-rose-700/80 dark:text-rose-400 mt-0.5">Terminates active session on this device.</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}

      {/* Real Account Connection Modal */}
      {modalConnector && (() => {
        const meta = PROVIDER_META[modalConnector.id];
        const webhookUrl = `${ApiService.API_BASE_URL}${modalConnector.webhookPath}`;
        const isGoogle = modalConnector.id === 'mail' || modalConnector.id === 'calendar' || modalConnector.id === 'sheets';
        const basePublic = (modalConnector.publicUrl || ApiService.API_BASE_URL).replace(/\/$/, '');
        const callbackUrl = isGoogle
          ? `${basePublic}/api/integrations/google/oauth/callback`
          : `${basePublic}/api/integrations/${modalConnector.id}/oauth/callback`;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md bg-[#FFFFFF] dark:bg-[#18181B] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] shadow-[0_8px_24px_rgba(0,0,0,0.08)] p-6 space-y-5 max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center">
                    {meta.icon}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                      Connect {modalConnector.name}
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {modalConnector.id === 'github'
                        ? 'Authorize QuestO directly on GitHub — zero token copying.'
                        : 'Authorize with your real workspace account.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalConnector(null)}
                  className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* PRIMARY: SMTP Configuration for Mail Connector */}
              {modalConnector.id === 'mail' && (
                <form onSubmit={handleConnectSmtp} className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-900 dark:text-white">SMTP Email Provider</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                      Recommended
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      placeholder="smtp.hostinger.com"
                      className="col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <input
                      type="number"
                      value={smtpPort}
                      onChange={(e) => {
                        setSmtpPort(e.target.value);
                        if (e.target.value === '465') setSmtpSecure(true);
                        else if (e.target.value === '587') setSmtpSecure(false);
                      }}
                      placeholder="587"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={smtpUser}
                      onChange={(e) => setSmtpUser(e.target.value)}
                      placeholder="SMTP username / email"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <input
                      type="password"
                      value={smtpPass}
                      onChange={(e) => setSmtpPass(e.target.value)}
                      placeholder="SMTP password / app pass"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <input
                    type="email"
                    value={smtpFrom}
                    onChange={(e) => setSmtpFrom(e.target.value)}
                    placeholder="From address (defaults to SMTP username)"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smtpSecure}
                      onChange={(e) => setSmtpSecure(e.target.checked)}
                      className="rounded border-zinc-300 dark:border-zinc-700"
                    />
                    <span>Use implicit TLS/SSL (usually port 465; leave unchecked for STARTTLS on 587)</span>
                  </label>
                  <button
                    type="submit"
                    disabled={connectBusy}
                    className="w-full py-2.5 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {connectBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{connectBusy ? 'Verifying SMTP...' : 'Verify & Connect SMTP'}</span>
                  </button>
                </form>
              )}

              {/* PRIMARY: Direct 1-Click OAuth Connect */}
              {modalConnector.id === 'github' ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => handleDirectGitHubFlow(modalConnector)}
                    className="w-full h-9 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#818CF8] dark:hover:bg-[#6366F1] text-white dark:text-[#09090B] text-xs font-semibold flex items-center justify-center gap-2 transition-ui cursor-pointer"
                  >
                    <GitPullRequest className="w-4 h-4" strokeWidth={1.5} />
                    <span>{modalConnector.oauthReady ? 'Continue with GitHub' : 'Connect GitHub Directly'}</span>
                  </button>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] text-center leading-relaxed">
                    {modalConnector.oauthReady
                      ? 'Redirects to GitHub to authorize your repositories.'
                      : 'Opens GitHub to create & authorize your Questo sync app in 2 clicks — no tokens required.'}
                  </p>
                </div>
              ) : modalConnector.id === 'slack' ? (
                <div className="space-y-3">
                  {slackStatus?.connected && (
                    <div className="p-3.5 rounded-xl bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#18181B] dark:text-[#FAFAFA]">
                            {slackStatus.teamName || modalConnector.connectedAccount || 'Connected Slack Workspace'}
                          </p>
                          <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] font-mono">
                            {slackStatus.channels.length} channels · {slackStatus.memberCount} members synced
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#16A34A]/10 text-[#16A34A] text-[11px] font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                          Connected
                        </span>
                      </div>

                      {slackStatus.channels.length > 0 && (
                        <div>
                          <label className="block text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                            Active Alert & Standup Channel
                          </label>
                          <select
                            disabled={slackChannelBusy}
                            value={(slackStatus.defaultChannelName || modalConnector.target || '').replace(/^#/, '')}
                            onChange={(e) => void handleSelectSlackChannel(e.target.value)}
                            className="w-full h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                          >
                            {slackStatus.channels.map((ch) => (
                              <option key={ch.id} value={ch.name}>
                                #{ch.name} {ch.isPrivate ? '(private)' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => handleSlackDirectLogin(modalConnector)}
                    className="w-full h-10 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#818CF8] dark:hover:bg-[#6366F1] text-white dark:text-[#09090B] text-xs font-semibold flex items-center justify-center gap-2 transition-ui cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
                    <span>
                      {slackStatus?.connected ? 'Switch / Sign in with another Slack Workspace' : 'Sign in with Slack'}
                    </span>
                  </button>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] text-center leading-relaxed">
                    Opens Slack login to authorize your workspace and automatically pull OAuth credentials, channels, and members.
                  </p>

                  {!modalConnector.oauthReady && showSlackHostSetup && (
                    <div className="p-4 rounded-xl bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] space-y-3">
                      <div className="text-xs space-y-1.5">
                        <p className="font-bold text-[#18181B] dark:text-[#FAFAFA]">
                          One-Time Platform Slack App Setup
                        </p>
                        <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                          Register Questo once on Slack (or set <code className="font-mono">SLACK_CLIENT_ID</code> &amp; <code className="font-mono">SLACK_CLIENT_SECRET</code> in <code className="font-mono">backend/.env</code>) so every workspace entity can sign in with 1 click.
                        </p>
                        <a
                          href={buildSlackManifestUrl(modalConnector)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-[#18181B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#27272A] text-[11px] font-semibold transition-ui"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#818CF8]" strokeWidth={1.5} />
                          <span>Create Questo Slack App</span>
                        </a>
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                          <span className="truncate font-mono">Redirect URI: {callbackUrl}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyWebhook(`cb-${modalConnector.id}`, callbackUrl)}
                            className="text-[#4F46E5] dark:text-[#818CF8] font-semibold shrink-0 cursor-pointer"
                          >
                            {copiedKey === `cb-${modalConnector.id}` ? 'Copied' : 'Copy URI'}
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={oauthClientId}
                        onChange={(e) => setOauthClientId(e.target.value)}
                        placeholder="Slack App Client ID"
                        className="w-full h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      />
                      <input
                        type="password"
                        value={oauthClientSecret}
                        onChange={(e) => setOauthClientSecret(e.target.value)}
                        placeholder="Slack App Client Secret"
                        className="w-full h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      />
                      <button
                        type="button"
                        disabled={connectBusy}
                        onClick={handleSaveOAuthAppAndLaunch}
                        className="w-full h-9 rounded-lg bg-[#18181B] dark:bg-[#FAFAFA] text-[#FAFAFA] dark:text-[#18181B] text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        {connectBusy ? 'Saving & Launching...' : 'Save App Keys & Sign in with Slack'}
                      </button>
                    </div>
                  )}
                </div>
              ) : meta.oauthLabel ? (
                <div className="space-y-3">
                  {modalConnector.oauthReady ? (
                    <a
                      href={`${ApiService.API_BASE_URL}/api/integrations/${modalConnector.id}/oauth/start`}
                      className="w-full h-9 px-4 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#818CF8] dark:hover:bg-[#6366F1] text-white dark:text-[#09090B] text-xs font-semibold flex items-center justify-center gap-2 transition-ui"
                    >
                      <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
                      <span>{meta.oauthLabel}</span>
                    </a>
                  ) : (
                    <div className="p-4 rounded-xl bg-[#FAFAFA] dark:bg-[#09090B] border border-[#E4E4E7] dark:border-[#27272A] space-y-3">
                      <div className="text-xs space-y-1.5">
                        <p className="font-bold text-[#18181B] dark:text-[#FAFAFA]">
                          {isGoogle
                            ? 'Connect Google Workspace (Gmail, Calendar & Sheets)'
                            : modalConnector.id === 'teams'
                              ? 'Microsoft Teams OAuth Setup (Azure AD App)'
                              : `1-Click ${modalConnector.name} OAuth Setup`}
                        </p>
                        <a
                          href={
                            modalConnector.id === 'teams'
                              ? 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade'
                              : 'https://console.cloud.google.com/apis/credentials'
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-[11px] font-semibold transition-ui"
                        >
                          <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>
                            {modalConnector.id === 'teams'
                              ? 'Step 1: Register Azure App for Teams'
                              : 'Step 1: Open Google OAuth Credentials'}
                          </span>
                        </a>
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                          <span className="truncate font-mono">Redirect URI: {callbackUrl}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyWebhook(`cb-${modalConnector.id}`, callbackUrl)}
                            className="text-[#4F46E5] dark:text-[#818CF8] font-semibold shrink-0 cursor-pointer"
                          >
                            {copiedKey === `cb-${modalConnector.id}` ? 'Copied' : 'Copy URI'}
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={oauthClientId}
                        onChange={(e) => setOauthClientId(e.target.value)}
                        placeholder={modalConnector.id === 'teams' ? 'Azure App Client ID' : 'Google OAuth Client ID'}
                        className="w-full h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      />
                      <input
                        type="password"
                        value={oauthClientSecret}
                        onChange={(e) => setOauthClientSecret(e.target.value)}
                        placeholder={modalConnector.id === 'teams' ? 'Azure App Client Secret' : 'Google OAuth Client Secret'}
                        className="w-full h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-xs focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                      />
                      <button
                        type="button"
                        disabled={connectBusy}
                        onClick={handleSaveOAuthAppAndLaunch}
                        className="w-full h-9 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold transition-ui disabled:opacity-50 cursor-pointer"
                      >
                        {connectBusy ? 'Saving...' : `Authorize & ${meta.oauthLabel}`}
                      </button>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Optional Toggle for Token / URL Fallback */}
              {modalConnector.id !== 'sheets' && modalConnector.id !== 'n8n' && (
                <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                  <button
                    type="button"
                    onClick={() => setShowManualToken(!showManualToken)}
                    className="hover:text-zinc-700 dark:hover:text-zinc-200 font-medium cursor-pointer"
                  >
                    {showManualToken ? 'Hide manual token option' : 'Or use API token / repo'}
                  </button>
                  <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                </div>
              )}

              {showManualToken && (
                <form onSubmit={handleVerifyAndConnect} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                      <span>{meta.tokenLabel}</span>
                    </label>
                    <input
                      type={modalConnector.id === 'sheets' || modalConnector.id === 'n8n' ? 'url' : 'password'}
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder={modalConnector.hasToken ? '•••••••• (stored — leave blank to keep)' : meta.tokenPlaceholder}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">{meta.tokenHelp}</p>
                  </div>

                  {modalConnector.id !== 'sheets' && modalConnector.id !== 'n8n' && (
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                        {meta.targetLabel}
                      </label>
                      <input
                        type="text"
                        value={targetInput}
                        onChange={(e) => setTargetInput(e.target.value)}
                        placeholder={meta.targetPlaceholder}
                        className="w-full px-3.5 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/70 dark:border-zinc-800 text-[11px] text-zinc-500">
                    <span className="truncate">Webhook URL: {webhookUrl}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyWebhook(modalConnector.id, webhookUrl)}
                      className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold shrink-0 cursor-pointer"
                    >
                      {copiedKey === modalConnector.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === modalConnector.id ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={connectBusy}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {connectBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{connectBusy ? 'Verifying...' : 'Verify & Save'}</span>
                    </button>
                  </div>
                </form>
              )}

              {connectError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{connectError}</span>
                </div>
              )}

              {modalConnector.enabled && (
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex justify-between items-center">
                  <span className="text-[11px] text-zinc-400">
                    Connected as {modalConnector.connectedAccount || modalConnector.name}
                  </span>
                  <button
                    type="button"
                    disabled={connectBusy}
                    onClick={() => handleDisconnect(modalConnector)}
                    className="px-3.5 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-50 hover:text-rose-600 text-xs font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer"
                  >
                    Disconnect
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
