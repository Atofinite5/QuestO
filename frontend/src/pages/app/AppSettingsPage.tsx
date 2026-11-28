import React, { useState, useEffect } from 'react';
import { 
  Settings, Database, RefreshCw, CheckCircle2,
  AlertCircle, LogOut, Shield, Sparkles
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiService, BackendSettings, BackendHealth, AiStatus } from '../../services/api';
import { PageHeader } from '../../components/ui/PageHeader';
import { PERMISSIONS } from '../../lib/permissions';

export const AppSettingsPage: React.FC = () => {
  const { user, logout } = useAuth();

  const [settings, setSettings] = useState<BackendSettings>({
    webAppUrl: '',
    n8nWebhookUrl: '',
    useLiveBackend: true
  });

  const [isTesting, setIsTesting] = useState(false);
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [savedNotification, setSavedNotification] = useState(false);

  useEffect(() => {
    const loaded = ApiService.getSettings();
    setSettings(loaded);
    ApiService.getBackendHealth().then(setHealth);
    ApiService.getAiStatus().then(setAiStatus);
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    ApiService.saveSettings(settings);
    setSavedNotification(true);
    setTimeout(() => setSavedNotification(false), 3000);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);

    const [res, h, ai] = await Promise.all([
      ApiService.testBackendConnection(settings.webAppUrl),
      ApiService.getBackendHealth(),
      ApiService.getAiStatus(),
    ]);
    setHealth(h);
    setAiStatus(ai);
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

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-8">
      <PageHeader
        title="Settings & Cloud Gateway"
        subtitle="Manage your workspace connector and review agent credentials and operational boundaries."
      />

      {/* Account Info Card */}
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm space-y-4">
        <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-indigo-500" />
          <span>Active Session & Access Permissions</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[10px] text-zinc-400 uppercase font-semibold block mb-0.5">Signed In As</span>
            <span className="font-bold text-zinc-900 dark:text-white text-sm">{user?.name}</span>
            <span className="text-zinc-500 block">{user?.email}</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-100 dark:border-zinc-800">
            <span className="text-[10px] text-zinc-400 uppercase font-semibold block mb-0.5">Assigned Organizational Role</span>
            <span className="font-bold text-indigo-600 dark:text-indigo-400 text-sm">{user?.role}</span>
            <span className="text-zinc-500 block">{user?.companyName}</span>
          </div>
        </div>
      </div>

      {/* Backend Settings Form */}
      <form onSubmit={handleSave} className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-indigo-500" />
              <span>Operations Connector</span>
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Identity and company membership live in Supabase PostgreSQL. Google Sheets stays an optional operations connector.
            </p>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold">
            <span className={`w-2 h-2 rounded-full ${health?.status === 'ok' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            <span className={health?.status === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
              {health?.status === 'ok' ? `Microservice Online (:${health.port})` : 'Offline Preview Mode'}
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {/* Microservice Endpoint Readout */}
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Backend Microservice Gateway (VITE_API_BASE_URL)
              </span>
              <div className="flex items-center gap-3">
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
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold uppercase text-zinc-500">
                Google Apps Script Web App URL (Optional Override)
              </label>
            </div>
            <input
              type="url"
              value={settings.webAppUrl}
              onChange={(e) => setSettings({ ...settings, webAppUrl: e.target.value })}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {testResult && (
              <div className={`mt-2 p-2.5 rounded-xl text-xs flex items-center gap-2 ${
                testResult.success 
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20' 
                  : 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/20'
              }`}>
                {testResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 text-xs text-zinc-600 dark:text-zinc-300 space-y-1.5">
            <div>
              <span className="font-semibold text-zinc-900 dark:text-white">Autonomous Agent Engine:</span> Primary LLM via Groq (<code className="font-mono">GROQ_API_KEY</code>, <code className="font-mono">GROQ_CHAT_MODEL=openai/gpt-oss-120b</code>), automatic fallback via AiCredits (<code className="font-mono">AI_PROVIDER_API_KEY</code>), and Audio STT via Groq (<code className="font-mono">whisper-large-v3</code>) in <code className="font-mono">backend/.env</code>.
            </div>
            {aiStatus && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                <span className={`px-2 py-0.5 rounded-md ${aiStatus.isLive ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>
                  Primary LLM: {aiStatus.isLive ? `${aiStatus.provider} (${aiStatus.model})` : 'Telemetry Fallback (set GROQ_API_KEY or AI_PROVIDER_API_KEY)'}
                </span>
                {aiStatus.fallbackProvider && (
                  <span className="px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                    Fallback: {aiStatus.fallbackProvider}
                  </span>
                )}
                <span className={`px-2 py-0.5 rounded-md ${aiStatus.isAudioLive ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'}`}>
                  Audio: {aiStatus.isAudioLive ? `${aiStatus.audioProvider} (${aiStatus.audioModel})` : `Groq ${aiStatus.audioModel || 'whisper-large-v3'} (set GROQ_API_KEY)`}
                </span>
              </div>
            )}
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400">Secret tokens (<code className="font-mono">AI_PROVIDER_API_KEY</code>, <code className="font-mono">GROQ_API_KEY</code>, <code className="font-mono">GAS_SHARED_TOKEN</code>, <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code>) belong strictly in <code className="font-mono">backend/.env</code>.</p>

          <div>
            <label className="block text-xs font-semibold uppercase text-zinc-500 mb-1">
              n8n Incident Webhook Dispatcher URL
            </label>
            <input
              type="url"
              value={settings.n8nWebhookUrl}
              onChange={(e) => setSettings({ ...settings, n8nWebhookUrl: e.target.value })}
              placeholder="https://n8n.company.com/webhook/questo-blocker"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-mono outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <div>
            {savedNotification && (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Settings Saved Successfully
              </span>
            )}
          </div>
          {PERMISSIONS.canManageSettings(user?.role) ? (
            <button
              type="submit"
              className="px-5 py-2 rounded-full bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold text-xs hover:opacity-90 transition-opacity shadow-sm"
            >
              Save Gateway Settings
            </button>
          ) : (
            <span className="text-[11px] text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 rounded-full font-mono">
              Read-Only • Requires CEO or Super Admin clearance to update
            </span>
          )}
        </div>
      </form>

      {/* Setup Guide Card */}
      <div className="p-6 rounded-3xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-500/20 space-y-3">
        <h4 className="text-sm font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-indigo-500" />
          <span>Quick 3-Step Google Sheet Connection Guide</span>
        </h4>
        <ol className="text-xs text-zinc-700 dark:text-zinc-300 space-y-1.5 list-decimal list-inside pl-1">
          <li>Create a new spreadsheet at <a href="https://sheets.new" target="_blank" rel="noreferrer" className="text-indigo-600 underline">sheets.new</a></li>
          <li>Open <strong>Extensions → Apps Script</strong> and paste the contents of <code className="bg-white/80 dark:bg-zinc-900 px-1 py-0.5 rounded font-mono">questo/gas/QuestoBundle.js</code></li>
              <li>Store the Sentinel Agent API key in the private project properties. Never put it in a Sheet or browser setting.</li>
        </ol>
      </div>

      {/* Danger Zone */}
      <div className="p-6 rounded-3xl bg-rose-50/30 dark:bg-rose-950/10 border border-rose-200/50 dark:border-rose-500/10 flex items-center justify-between">
        <div>
          <h4 className="text-sm font-bold text-rose-950 dark:text-rose-200">Sign Out of Workspace</h4>
          <p className="text-xs text-rose-700/80 dark:text-rose-400">Terminates active session on this device.</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs transition-colors flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );
};

