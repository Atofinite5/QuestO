/**
 * Browser check of the leave handover dialog against a sandboxed backend, a fake SMTP server and no Supabase.
 * Needs PW_CORE (playwright-core), CHROME (browser binary) and FRONTEND_DIR. Run via tests/run-leave-ui.sh.
 */
import fs from 'node:fs';
import { spawn, ChildProcess } from 'node:child_process';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const { chromium } = await import(process.env.PW_CORE as string);
const API_PORT = 4613;
const WEB_PORT = 5198;
const SMTP_PORT = 4727;
const API = `http://127.0.0.1:${API_PORT}`;
const PASSWORD = 'pass-ui-1234';
const smtp = await startFakeSmtp(SMTP_PORT);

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
      if ((await fetch(url)).status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timeout waiting for ${url}`);
}
async function api(method: string, path: string, opts: { token?: string; org?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.org) headers['X-Questo-Org-Id'] = opts.org;
  const res = await fetch(`${API}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

let browser: any;
try {
  start('bun', ['src/index.ts'], process.cwd(), {
    NODE_ENV: 'development', PORT: String(API_PORT), HOST: '127.0.0.1', AUTH_SESSION_SECRET: 'ui-leave-session-secret-0123456789ab',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false', SMTP_FROM: 'team@questo.test',
    FRONTEND_URL: `http://localhost:${WEB_PORT}`, QUESTO_WATCHDOG: 'off', QUESTO_STANDUP_AGENT: 'off', QUESTO_LEAVE_REBALANCE: 'off',
  });
  await waitHttp(`${API}/health`);

  const owner = await api('POST', '/api/workspaces/create', { body: { name: 'Uma Owner', email: 'owner@acme-ui.io', password: PASSWORD, workspaceName: 'Acme UI', role: 'CTO' } });
  const org: string = owner.json?.workspace?.workspaceId;
  const ownerToken: string = owner.json?.token;
  const code: string = owner.json?.workspace?.inviteCode;
  const member = async (name: string) =>
    (await api('POST', '/api/workspaces/join', { body: { inviteCode: code, name, email: `${name.toLowerCase()}@acme-ui.io`, password: PASSWORD, role: 'DEVELOPER' } })).json?.token as string;
  const ann = await member('Ann');
  await member('Bo');
  await member('Cy');
  for (const t of [
    { taskId: 'QST-A1', title: 'Fix billing webhook', priority: 'P0 - Blocker', assignee: 'Ann', assigneeEmail: 'ann@acme-ui.io', status: 'In Progress' },
    { taskId: 'QST-A2', title: 'Write release notes', priority: 'P2 - Medium', assignee: 'Ann', assigneeEmail: 'ann@acme-ui.io', status: 'In Progress', deadline: '2026-12-16' },
    { taskId: 'QST-A3', title: 'Someday cleanup', priority: 'P3 - Low', assignee: 'Ann', assigneeEmail: 'ann@acme-ui.io', status: 'Backlog' },
    { taskId: 'QST-B1', title: 'Refactor auth', priority: 'P2 - Medium', assignee: 'Bo', assigneeEmail: 'bo@acme-ui.io', status: 'In Progress' },
  ]) await api('POST', '/api/tasks', { token: ownerToken, org, body: t });
  const filing = (start: string, end: string) => ({ employeeEmail: 'ann@acme-ui.io', employeeName: 'Ann', leaveType: 'Vacation', startDate: start, endDate: end, reason: 'Family trip' });
  const first = await api('POST', '/api/leaves', { token: ann, org, body: filing('2026-12-15', '2026-12-17') });
  const firstId: string = first.json?.leave?.leaveId;
  check('workspace, members, quests and a pending leave created', Boolean(org && ann && firstId));
  const taskOwner = async (id: string) => ((await api('GET', '/api/tasks', { token: ownerToken, org })).json?.tasks || []).find((t: any) => t.taskId === id)?.assigneeEmail;

  start('npx', ['vite', '--port', String(WEB_PORT), '--strictPort', '--host', 'localhost'], process.env.FRONTEND_DIR!, {
    VITE_API_BASE_URL: API, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '',
  });
  await waitHttp(`http://localhost:${WEB_PORT}/`);

  browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
  const supabaseHits: string[] = [];
  const pageErrors: string[] = [];
  const login = async (page: any, email: string) => {
    await page.goto(`http://localhost:${WEB_PORT}/login`);
    await page.getByRole('button', { name: 'Sign In', exact: true }).first().click();
    await page.fill('input[type="email"]', email);
    await page.fill('input[placeholder="Minimum 4 characters"]', PASSWORD);
    await page.locator('button[type="submit"]').last().click();
    await page.waitForURL(/\/app/, { timeout: 20_000 });
  };
  const newPage = async (width = 1280, height = 900) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e: Error) => pageErrors.push(e.message));
    await page.route(/supabase\.co/, (route: any) => {
      supabaseHits.push(route.request().url());
      return route.abort();
    });
    return page;
  };

  /* ── Approver flow ─────────────────────────────────────────── */
  const page = await newPage();
  await login(page, 'owner@acme-ui.io');
  check('signed in as the CTO', page.url().includes('/app'));
  await page.goto(`http://localhost:${WEB_PORT}/app/leaves`);
  await page.getByRole('button', { name: 'Approve', exact: true }).first().waitFor({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Approve', exact: true }).first().click();

  const dialog = page.getByRole('dialog');
  await dialog.getByText('Approve leave and hand over work').waitFor({ timeout: 15_000 });
  check('dialog lists the quests that need cover (P0, and the dated P2)', (await dialog.getByLabel(/New owner for/).count()) === 2);
  check('the quest that can wait is listed as staying with Ann', await dialog.getByText('Staying with Ann (1)').isVisible());
  const a1Select = dialog.getByLabel('New owner for QST-A1');
  const a1Options = await a1Select.locator('option').allTextContents();
  check('the recommended teammate comes first and Ann is not offered as cover', /\(recommended\)/.test(a1Options[0]) && !a1Options.some((o) => /^Ann\b/.test(o)), a1Options.join(' | '));
  check('the dialog explains what else approval does', (await dialog.getByText(/Freeze Ann's standup streak across 3 working days/).isVisible()) && (await dialog.getByText(/out-of-office invite/).isVisible()));
  await a1Select.selectOption('cy@acme-ui.io');
  await dialog.getByLabel('New owner for QST-A2').selectOption('keep');
  await page.screenshot({ path: process.env.SHOT_DIALOG || '/tmp/leave-handover-dialog.png' });
  await dialog.getByRole('button', { name: 'Approve and hand over' }).click();
  await page.getByText(/Approved Ann's leave\. 1 quest\(s\) handed over/).waitFor({ timeout: 20_000 });
  check('confirmation message names what happened', true);
  check('QST-A1 now belongs to Cy', (await taskOwner('QST-A1')) === 'cy@acme-ui.io');
  check('QST-A2 stayed with Ann because the approver chose to keep it', (await taskOwner('QST-A2')) === 'ann@acme-ui.io');
  check('the card shows the real count of quests moved', await page.getByText(/1 quest handed over or extended/).isVisible());
  check('Ann was emailed the out-of-office invite', smtp.mails.some((m) => m.to.includes('ann@acme-ui.io') && m.ics.includes('DTSTART;VALUE=DATE:20261215')));
  check('Cy was emailed what they now own', smtp.mails.some((m) => m.to.includes('cy@acme-ui.io') && /covering 1 quest for Ann/.test(m.subject)));

  await page.getByRole('button', { name: 'View handover' }).click();
  await dialog.getByText('Result').waitFor({ timeout: 10_000 });
  check('the result lists who took the quest', await dialog.getByText('Handed to Cy').isVisible());
  await dialog.getByRole('button', { name: /Return quests to Ann/ }).click();
  await page.getByText(/Returned 1 quest\(s\) to Ann/).waitFor({ timeout: 15_000 });
  check('returning the quest puts it back with Ann', (await taskOwner('QST-A1')) === 'ann@acme-ui.io');

  /* ── Decline ───────────────────────────────────────────────── */
  const declined = await api('POST', '/api/leaves', { token: ann, org, body: filing('2027-01-11', '2027-01-12') });
  await page.reload();
  await page.getByRole('button', { name: 'Decline', exact: true }).first().waitFor({ timeout: 15_000 });
  const declineResponse = page.waitForResponse((r: any) => r.url().includes('/status') && r.request().method() === 'PATCH', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Decline', exact: true }).first().click();
  const declineStatus = (await declineResponse).status();
  check('the decline request was accepted (200)', declineStatus === 200, String(declineStatus));
  await page.getByText('Declined', { exact: false }).first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  const afterDecline = ((await api('GET', '/api/leaves', { token: ownerToken, org })).json?.leaves || []).find((l: any) => l.leaveId === declined.json?.leave?.leaveId);
  check('declining from the page declines it on the server', afterDecline?.status === 'Rejected');

  /* ── The employee's view ───────────────────────────────────── */
  const annPage = await newPage();
  await login(annPage, 'ann@acme-ui.io');
  await annPage.goto(`http://localhost:${WEB_PORT}/app/leaves`);
  await annPage.getByText('Family trip').first().waitFor({ timeout: 20_000 });
  check('an employee cannot approve or review handovers', (await annPage.getByRole('button', { name: 'Approve', exact: true }).count()) === 0 && (await annPage.getByRole('button', { name: /View handover|Review handover/ }).count()) === 0);
  const downloadPromise = annPage.waitForEvent('download', { timeout: 10_000 }).catch(() => null);
  await annPage.getByRole('button', { name: 'Calendar invite' }).first().click();
  const download = await downloadPromise;
  check('the employee can download their calendar invite', Boolean(download) && /out-of-office/.test(download.suggestedFilename()), download?.suggestedFilename());

  /* ── Phone width ───────────────────────────────────────────── */
  const third = await api('POST', '/api/leaves', { token: ann, org, body: filing('2026-12-29', '2026-12-30') });
  const mobile = await newPage(375, 780);
  await login(mobile, 'owner@acme-ui.io');
  await mobile.goto(`http://localhost:${WEB_PORT}/app/leaves`);
  const approveButtons = mobile.getByRole('button', { name: 'Approve', exact: true });
  await approveButtons.first().waitFor({ timeout: 20_000 });
  await approveButtons.first().click();
  const mDialog = mobile.getByRole('dialog');
  await mDialog.getByText('Approve leave and hand over work').waitFor({ timeout: 15_000 });
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const box = await mDialog.boundingBox();
  check('no horizontal overflow at 375px with the dialog open', overflow <= 0, `${overflow}px`);
  check('the dialog fits inside the phone screen', Boolean(box) && box!.x >= 0 && box!.x + box!.width <= 375.5 && box!.y + box!.height <= 780.5, JSON.stringify(box));
  check('the approve button stays reachable', await mDialog.getByRole('button', { name: /Approve/ }).last().isVisible());
  await mobile.screenshot({ path: process.env.SHOT_MOBILE || '/tmp/leave-handover-mobile.png' });
  void third;

  check('no requests reached Supabase', supabaseHits.length === 0, supabaseHits.slice(0, 2).join(' '));
  check('no uncaught page errors', pageErrors.length === 0, pageErrors.join(' | '));
} catch (err) {
  console.error(err);
  failures += 1;
} finally {
  await browser?.close().catch(() => undefined);
  for (const p of procs) p.kill('SIGTERM');
  smtp.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll leave UI checks passed');
process.exit(failures ? 1 : 0);
void fs;
