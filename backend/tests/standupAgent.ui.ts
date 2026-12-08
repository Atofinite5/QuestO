/**
 * Browser check of the Standups page agent panel against a sandboxed backend and a mocked Slack API.
 * Needs: PW_CORE (path to playwright-core), CHROME (browser binary), FRONTEND_DIR. Run via tests/run-standup-ui.sh.
 */
import fs from 'node:fs';
import { spawn, ChildProcess } from 'node:child_process';

const { chromium } = await import(process.env.PW_CORE as string);
const API_PORT = 4611;
const WEB_PORT = 5199;
const OWNER = 'ui.owner@acme-ui.io';
const PASSWORD = 'pass-ui-1234';
const calls: Array<{ method: string; body: any }> = [];

const mock = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const method = url.pathname.slice(1);
    const body = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
    calls.push({ method, body });
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'chat:write,im:write,users:read,users:read.email' } });
    if (method === 'users.lookupByEmail') return body.email === OWNER ? json({ ok: true, user: { id: 'UUI', tz: 'Asia/Kolkata' } }) : json({ ok: false, error: 'users_not_found' });
    if (method === 'conversations.open') return json({ ok: true, channel: { id: `D${body.users}` } });
    if (method === 'chat.postMessage') return json({ ok: true, ts: `${Date.now()}.1`, channel: body.channel });
    return json({ ok: true });
  },
});

const procs: ChildProcess[] = [];
function start(cmd: string, args: string[], cwd: string, env: Record<string, string>): ChildProcess {
  const p = spawn(cmd, args, { cwd, env: { PATH: process.env.PATH!, HOME: process.env.HOME!, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  if (process.env.E2E_VERBOSE) p.stderr?.on('data', (d) => process.stderr.write(d));
  procs.push(p);
  return p;
}
async function waitHttp(url: string, ms = 40_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      /* not up */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timeout waiting for ${url}`);
}
const backendEnv = {
  NODE_ENV: 'development', PORT: String(API_PORT), HOST: '127.0.0.1', AUTH_SESSION_SECRET: 'ui-session-secret-0123456789abcdef',
  SLACK_API_BASE: `http://127.0.0.1:${mock.port}`, FRONTEND_URL: `http://localhost:${WEB_PORT}`, QUESTO_WATCHDOG: 'off', QUESTO_STANDUP_AGENT: 'off',
};

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

let browser: any;
try {
  let api = start('bun', ['src/index.ts'], process.cwd(), backendEnv);
  await waitHttp(`http://127.0.0.1:${API_PORT}/health`);
  const created = await (await fetch(`http://127.0.0.1:${API_PORT}/api/workspaces/create`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Uma Owner', email: OWNER, password: PASSWORD, workspaceName: 'Acme UI', role: 'CTO' }),
  })).json();
  const org = String(created?.workspace?.workspaceId || '').toLowerCase();
  check('workspace created', Boolean(org), org);
  api.kill('SIGTERM');
  await new Promise((r) => api.once('exit', r));
  fs.writeFileSync('.questo-integrations.json', JSON.stringify({
    schemaVersion: 2,
    workspaceSlackAuth: { [org]: { companyId: org, teamId: 'TUI', teamName: 'Acme UI', accessToken: 'xoxb-ui', defaultChannelId: 'C0GENERAL1', defaultChannelName: 'general', channels: [{ id: 'C0GENERAL1', name: 'general' }, { id: 'C0STANDUP1', name: 'standups' }], memberCount: 1, connectedAt: new Date().toISOString() } },
  }));
  api = start('bun', ['src/index.ts'], process.cwd(), backendEnv);
  await waitHttp(`http://127.0.0.1:${API_PORT}/health`);
  start('npx', ['vite', '--port', String(WEB_PORT), '--strictPort', '--host', 'localhost'], process.env.FRONTEND_DIR!, { VITE_API_BASE_URL: `http://127.0.0.1:${API_PORT}`, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' });
  await waitHttp(`http://localhost:${WEB_PORT}/`);

  browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const consoleErrors: string[] = [];
  page.on('pageerror', (e: Error) => consoleErrors.push(e.message));
  const supabaseHits: string[] = [];
  await page.route(/supabase\.co/, (route: any) => {
    supabaseHits.push(route.request().url());
    return route.abort();
  });

  await page.goto(`http://localhost:${WEB_PORT}/login`);
  await page.getByRole('button', { name: 'Sign In', exact: true }).first().click();
  await page.fill('input[type="email"]', OWNER);
  await page.fill('input[placeholder="Minimum 4 characters"]', PASSWORD);
  await page.locator('button[type="submit"]').last().click();
  await page.waitForURL(/\/app/, { timeout: 20_000 }).catch(async (e: Error) => {
    await page.screenshot({ path: '/tmp/standup-login-fail.png' });
    console.log('login page text:', (await page.locator('body').innerText()).slice(0, 1500));
    throw e;
  });
  check('signed in through the UI', page.url().includes('/app'), page.url());

  await page.goto(`http://localhost:${WEB_PORT}/app/standups`);
  const header = page.getByRole('button', { name: /Slack standup agent/ });
  await header.waitFor({ timeout: 20_000 });
  check('agent panel visible for a CTO', await header.isVisible());
  await header.click();
  await page.getByText('Run the standup agent every workday').waitFor({ timeout: 10_000 });
  check('settings loaded from backend', await page.locator('input[type="time"]').first().inputValue() === '09:30');
  check('summary channel options come from Slack', (await page.locator('select option').allTextContents()).some((t) => t.includes('#standups')));
  check('scope warning shows missing im:history', await page.getByText(/missing im:history/).isVisible());

  await page.getByText('Run the standup agent every workday').click();
  await page.locator('select').nth(0).selectOption('all');
  await page.locator('select').nth(1).selectOption('C0STANDUP1');
  check('people table lists the owner with their Slack zone', await page.getByLabel('Time zone for Uma Owner').getAttribute('placeholder') === 'Asia/Kolkata (from Slack)');
  await page.getByLabel('Time zone for Uma Owner').fill('America/Chicago');
  await page.getByLabel('Ask time for Uma Owner').fill('08:45');
  await page.getByLabel('Reminder time for Uma Owner').fill('10:15');
  await page.getByRole('button', { name: 'Save schedule' }).click();
  await page.getByText(/Saved\. The agent will DM people/).waitFor({ timeout: 10_000 }).catch(async (e: Error) => {
    await page.screenshot({ path: '/tmp/standup-save-fail.png' });
    console.log('notice:', await page.locator('[role=status]').allTextContents(), 'checked:', await page.locator('input[type=checkbox]').first().isChecked());
    throw e;
  });
  check('save shows confirmation', true);
  const status = await (await fetch(`http://127.0.0.1:${API_PORT}/api/standup-agent/status`, { headers: { Authorization: `Bearer ${created.token}`, 'X-Questo-Org-Id': created.workspace.workspaceId } })).json();
  check('per-person override saved from the UI', JSON.stringify(status.config?.memberOverrides?.[OWNER]) === JSON.stringify({ timezone: 'America/Chicago', askAt: '08:45', nudgeAt: '10:15' }), JSON.stringify(status.config?.memberOverrides));
  const meRow = (status.people || []).find((p: any) => p.email === OWNER);
  check('backend resolves the owner to Chicago', meRow?.timezone === 'America/Chicago' && meRow?.timezoneSource === 'override');
  await page.getByText(/America\/Chicago/).first().waitFor({ timeout: 10_000 });
  check("table shows the owner's local time in Chicago after reload", await page.getByRole('cell', { name: /America\/Chicago/ }).first().isVisible());
  check('saved config persisted on backend', status.config?.enabled === true && status.config?.participants === 'all' && status.config?.summaryChannelId === 'C0STANDUP1', JSON.stringify(status).slice(0, 300));

  await page.getByRole('button', { name: 'Send prompts now' }).click();
  await page.getByText(/Prompted 1\./).waitFor({ timeout: 15_000 });
  check('"Send prompts now" reports one prompt', true);
  check('Slack DM was actually sent', calls.some((c) => c.method === 'chat.postMessage' && c.body.channel === 'DUUI'));
  await page.getByRole('cell', { name: 'asked' }).waitFor({ timeout: 10_000 });
  check("today's table shows the asked run", await page.getByRole('cell', { name: 'Uma Owner', exact: true }).first().isVisible());

  await page.getByRole('button', { name: 'Post summary now' }).click();
  await page.getByText(/Summary posted to the channel/).waitFor({ timeout: 15_000 });
  check('summary posted to the chosen channel', calls.some((c) => c.method === 'chat.postMessage' && c.body.channel === 'C0STANDUP1'));

  await header.locator('xpath=..').screenshot({ path: '/tmp/standup-agent-panel-desktop.png' });
  await page.setViewportSize({ width: 375, height: 800 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no horizontal overflow at 375px', overflow <= 0, `${overflow}px`);
  await page.screenshot({ path: process.env.SHOT || 'standup-agent-panel.png', fullPage: false });
  check('no requests reached Supabase', supabaseHits.length === 0, supabaseHits.slice(0, 2).join(' '));
  check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.join(' | '));
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  await browser?.close().catch(() => undefined);
  for (const p of procs) p.kill('SIGTERM');
  mock.stop(true);
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll UI checks passed');
process.exit(failures ? 1 : 0);
