import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const candidateEnvPaths = [
  path.resolve(moduleDir, '../../.env'),
  path.resolve(process.cwd(), '.env'),
];
const envPath = candidateEnvPaths.find((p) => fs.existsSync(p));
if (envPath && typeof (process as any).loadEnvFile === 'function') {
  try {
    (process as any).loadEnvFile(envPath);
  } catch {
    /* ignore malformed or duplicate .env */
  }
}

export const env = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  authSessionSecret: process.env.AUTH_SESSION_SECRET || '',
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, ''),
  publicUrl: (
    process.env.RENDER_EXTERNAL_URL ||
    process.env.PUBLIC_URL ||
    `http://localhost:${Number(process.env.PORT || 4000)}`
  ).replace(/\/$/, ''),
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  databaseUrl: process.env.DATABASE_URL || '',
  rabbitmqUrl: process.env.RABBITMQ_URL || '',
  redisUrl: process.env.REDIS_URL || '',
  outboxSweepIntervalMs: Math.max(2000, Number(process.env.OUTBOX_SWEEP_INTERVAL_MS || 10000)),
  sessionIdleMinutes: Math.min(20, Math.max(15, Number(process.env.SESSION_IDLE_MINUTES || 15))),
  gasWebAppUrl: process.env.GAS_WEBAPP_URL || '',
  gasSharedToken: process.env.GAS_SHARED_TOKEN || '',
  aiProviderApiKey: process.env.AI_PROVIDER_API_KEY || process.env.AICREDITS_API_KEY || '',
  aiProviderBaseUrl: (process.env.AI_PROVIDER_BASE_URL || 'https://aicredits.in/v1').replace(/\/$/, ''),
  openRouterApiKey: process.env.OPENROUTER_API_KEY || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  openAiApiKey: process.env.OPENAI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'openai/gpt-oss-120b',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqBaseUrl: (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
  groqChatModel: process.env.GROQ_CHAT_MODEL || process.env.AI_MODEL || 'openai/gpt-oss-120b',
  groqTranscribeModel: process.env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3',
  n8nWebhookUrl: process.env.N8N_WEBHOOK_URL || '',
  githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET || '',
  githubToken: process.env.GITHUB_TOKEN || '',
  githubClientId: process.env.GITHUB_CLIENT_ID || '',
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET || '',
  slackWebhookUrl: process.env.SLACK_WEBHOOK_URL || '',
  slackBotToken: process.env.SLACK_BOT_TOKEN || '',
  slackChannel: process.env.SLACK_CHANNEL || '#questo-alerts',
  slackClientId: process.env.SLACK_CLIENT_ID || '',
  slackClientSecret: process.env.SLACK_CLIENT_SECRET || '',
  slackSigningSecret: process.env.SLACK_SIGNING_SECRET || '',
  msTeamsClientId: process.env.MS_TEAMS_CLIENT_ID || '',
  msTeamsClientSecret: process.env.MS_TEAMS_CLIENT_SECRET || '',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  dailyApiKey: process.env.DAILY_API_KEY || '',
  openMeetBaseUrl: (process.env.OPEN_MEET_BASE_URL || 'https://meet.ffmuc.net').replace(/\/$/, ''),
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE.toLowerCase() === 'true'
    : Number(process.env.SMTP_PORT || 587) === 465,
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.HOSTINGER_MAIL_FROM || 'team@questo.sbs',
  smtpFromName: process.env.SMTP_FROM_NAME || 'Questo',
  hostingerMailToken: process.env.HOSTINGER_MAIL_TOKEN || '',
  hostingerMailFrom: process.env.HOSTINGER_MAIL_FROM || 'team@questo.sbs',
  hostingerMailboxId: process.env.HOSTINGER_MAILBOX_ID || '',
};
