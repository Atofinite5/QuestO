/**
 * Browser check of roadmap replanning: create a roadmap through the real Milestone Deconstructor, see a late roadmap
 * get flagged, accept and undo a proposal, check what a teammate can and cannot do, and the phone layout.
 * Needs PW_CORE, CHROME and FRONTEND_DIR. Run via tests/run-roadmap-ui.sh.
 */
import { spawn, ChildProcess } from 'node:child_process';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const { chromium } = await import(process.env.PW_CORE as string);
const API_PORT = 4615;
const WEB_PORT = 5197;
const SMTP_PORT = 4730;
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
const isoDay = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

let browser: any;
try {
  start('bun', ['src/index.ts'], process.cwd(), {
    NODE_ENV: 'development', PORT: String(API_PORT), HOST: '127.0.0.1', AUTH_SESSION_SECRET: 'ui-roadmap-session-secret-0123456789a',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false', SMTP_FROM: 'team@questo.test',
    FRONTEND_URL: `http://localhost:${WEB_PORT}`, QUESTO_WATCHDOG: 'off', QUESTO_STANDUP_AGENT: 'off', QUESTO_LEAVE_REBALANCE: 'off', QUESTO_ROADMAP_REVIEW: 'off',
  });
  await waitHttp(`${API}/health`);
  const owner = await api('POST', '/api/workspaces/create', { body: { name: 'Uma Owner', email: 'owner@acme-ui.io', password: PASSWORD, workspaceName: 'Acme UI', role: 'CTO' } });
  const org: string = owner.json?.workspace?.workspaceId;
  const ownerToken: string = owner.json?.token;
  const code: string = owner.json?.workspace?.inviteCode;
  await api('POST', '/api/workspaces/join', { body: { inviteCode: code, name: 'Ann', email: 'ann@acme-ui.io', password: PASSWORD, role: 'DEVELOPER' } });
  check('workspace and a teammate created', Boolean(org && ownerToken));

  // A roadmap that started two weeks ago with only one quest finished: it is late.
  const plan = (weeks: number) => Array.from({ length: weeks }, (_, w) => ({ week: w + 1, title: `Phase ${w + 1}`, deliverables: [`Deliver ${w + 1}`], xpBounty: 150, tasks: [1, 2, 3].map((i) => ({ id: `T-${w + 1}0${i}`, title: `Phase ${w + 1} quest ${i}`, description: 'Do the work', xp: 50 })) }));
  const late = await api('POST', '/api/roadmaps', { token: ownerToken, org, body: { title: 'Billing launch', objective: 'Ship billing', assigneeEmail: 'ann@acme-ui.io', startDate: isoDay(-15), milestones: plan(3) } });
  const lateId: string = late.json?.roadmap?.id;
  const first = late.json?.roadmap?.milestones?.[0]?.tasks?.[0]?.taskId;
  await api('PATCH', `/api/tasks/${first}/status`, { token: ownerToken, org, body: { status: 'Done' } });
  check('a late roadmap and one finished quest exist', Boolean(lateId && first));

  start('npx', ['vite', '--port', String(WEB_PORT), '--strictPort', '--host', 'localhost'], process.env.FRONTEND_DIR!, { VITE_API_BASE_URL: API, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' });
  await waitHttp(`http://localhost:${WEB_PORT}/`);

  browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
  const supabaseHits: string[] = [];
  const pageErrors: string[] = [];
  const newPage = async (width = 1280, height = 900) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e: Error) => pageErrors.push(e.message));
    await page.route(/supabase\.co/, (route: any) => {
      supabaseHits.push(route.request().url());
      return route.abort();
    });
    return page;
  };
  const login = async (page: any, email: string) => {
    await page.goto(`http://localhost:${WEB_PORT}/login`);
    await page.getByRole('button', { name: 'Sign In', exact: true }).first().click();
    await page.fill('input[type="email"]', email);
    await page.fill('input[placeholder="Minimum 4 characters"]', PASSWORD);
    await page.locator('button[type="submit"]').last().click();
    await page.waitForURL(/\/app/, { timeout: 20_000 });
  };

  /* ── Create a roadmap through the real deconstructor ───────── */
  const page = await newPage();
  await login(page, 'owner@acme-ui.io');
  await page.goto(`http://localhost:${WEB_PORT}/app/roadmaps`);
  await page.getByRole('button', { name: /Milestone Deconstructor/ }).first().click();
  await page.locator('textarea').first().fill('Build an evaluation harness for our crawler in the existing Express backend with scheduled runs, regression dashboards, alerting on score drops and a weekly report for the leadership team');
  await page.getByRole('button', { name: /Deconstruct into Milestones/ }).click();
  await page.getByRole('button', { name: /Accept & Provision All Quests/ }).waitFor({ timeout: 40_000 });
  check('the deconstructor produced a plan to accept', true);
  await page.getByRole('button', { name: /Accept & Provision All Quests/ }).click();
  await page.getByText(/QuestO will compare progress against this plan every week/).waitFor({ timeout: 30_000 });
  check('provisioning confirms that weekly comparison is now on', true);
  const roadmaps = (await api('GET', '/api/roadmaps', { token: ownerToken, org })).json?.roadmaps || [];
  const created = roadmaps.find((r: any) => r.id !== lateId);
  check('the roadmap exists on the server, not only in the browser', Boolean(created) && roadmaps.length === 2);
  check('nothing was kept in browser storage for it', (await page.evaluate(() => localStorage.getItem('questo_initiatives') || '[]')) === '[]');
  check('its quests are on the board for Ann', ((await api('GET', '/api/tasks', { token: ownerToken, org })).json?.tasks || []).filter((t: any) => t.tags?.includes(`roadmap:${created.id}`) && t.assigneeEmail === 'ann@acme-ui.io').length >= 6);
  await page.getByRole('region', { name: 'Weekly roadmap review' }).waitFor({ timeout: 15_000 });
  check('the new roadmap shows a weekly review panel that starts "on track"', await page.getByRole('region', { name: 'Weekly roadmap review' }).getByText('On track').first().isVisible());

  /* ── A late roadmap is flagged and can be decided on ───────── */
  await page.reload();
  await page.getByText('Billing launch').first().waitFor({ timeout: 20_000 });
  check('the card for the late roadmap says "behind"', await page.getByText('behind', { exact: true }).first().isVisible());
  await page.getByText('Billing launch').first().click();
  const panel = page.getByRole('region', { name: 'Weekly roadmap review' });
  await panel.getByText('Behind').first().waitFor({ timeout: 15_000 });
  check('the panel shows real progress: 1 of 3 quests, with why it is late', (await panel.getByText(/1 of 3 quests done/).count()) > 0 && (await panel.getByText(/deadline|pace/i).count()) > 0);
  check('there are no proposals until a review is run', await panel.getByText(/Run a review to get proposals/).isVisible());
  await panel.getByRole('button', { name: /Review now/ }).click();
  await panel.getByRole('button', { name: 'Accept' }).first().waitFor({ timeout: 20_000 });
  const proposals = await panel.getByRole('button', { name: 'Accept' }).count();
  check('a review produces proposals to decide (slip and cut as alternatives)', proposals === 2, String(proposals));
  check('a hopeless plan recommends neither option, and says the plan needs rescoping', (await panel.getByText('Recommended', { exact: true }).count()) === 0 && (await panel.getByText(/cut scope, add people or re-plan/).count()) > 0);
  check('the slip card warns it is longer than the whole plan', (await panel.getByText(/longer than the whole original plan/).count()) > 0);
  await panel.getByRole('button', { name: /Why, and exactly what changes/ }).first().click();
  check('the reasoning and exact changes are available before deciding', (await panel.getByText(/Alternative|Needs about|Assuming|finishes|deadline/).count()) > 0);
  await page.screenshot({ path: process.env.SHOT_PANEL || '/tmp/roadmap-review-panel.png', fullPage: true });

  const slipCard = panel.locator('article', { hasText: 'Slip dates' });
  await slipCard.getByRole('button', { name: 'Accept' }).click();
  await panel.getByText(/Accepted\./).first().waitFor({ timeout: 20_000 });
  const detail = (await api('GET', `/api/roadmaps/${lateId}`, { token: ownerToken, org })).json;
  check('accepting moved the milestone date on the server', detail?.roadmap?.milestones?.[0]?.dueDate !== detail?.roadmap?.milestones?.[0]?.originalDueDate);
  check('the alternative is no longer offered', (await panel.getByRole('button', { name: 'Accept' }).count()) === 0);
  await panel.getByRole('button', { name: /Undo/ }).click();
  await panel.getByText(/Undone\./).first().waitFor({ timeout: 20_000 });
  const undone = (await api('GET', `/api/roadmaps/${lateId}`, { token: ownerToken, org })).json;
  check('undo put the milestone date back', undone?.roadmap?.milestones?.[0]?.dueDate === undone?.roadmap?.milestones?.[0]?.originalDueDate);

  /* ── Schedule ──────────────────────────────────────────────── */
  await panel.getByRole('button', { name: /Schedule/ }).click();
  await panel.getByLabel('Day').selectOption('3');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await panel.getByText('Schedule saved.').waitFor({ timeout: 10_000 });
  check('the schedule saved from the UI is what the server stores', (await api('GET', '/api/roadmaps/review-config', { token: ownerToken, org })).json?.config?.weekday === 3);

  /* ── Older browser-only initiative ─────────────────────────── */
  await page.evaluate(() => localStorage.setItem('questo_initiatives', JSON.stringify([{ id: 'init-legacy', title: 'Legacy initiative', objective: 'Made before reviews', status: 'In Progress', totalXp: 100, lead: 'Ann', targetQuarter: '2W Sprint', milestones: [{ week: 1, title: 'Old week', deliverables: ['Old deliverable'], xpBounty: 100, tasks: [] }] }])));
  await page.reload();
  await page.getByText('Legacy initiative').first().click();
  check('an older browser-only initiative says it has no weekly reviews', await page.getByText(/created before weekly reviews existed/).isVisible());

  /* ── A teammate can read but not decide ────────────────────── */
  const annPage = await newPage();
  await login(annPage, 'ann@acme-ui.io');
  await annPage.goto(`http://localhost:${WEB_PORT}/app/roadmaps`);
  await annPage.getByText('Billing launch').first().click();
  const annPanel = annPage.getByRole('region', { name: 'Weekly roadmap review' });
  await annPanel.getByText('Behind').first().waitFor({ timeout: 20_000 });
  check('a teammate sees the roadmap health', true);
  check('a teammate has no Review now, Accept or Schedule controls', (await annPanel.getByRole('button', { name: /Review now|Accept|Schedule|Undo/ }).count()) === 0);

  /* ── Phone width ───────────────────────────────────────────── */
  const mobile = await newPage(375, 780);
  await login(mobile, 'owner@acme-ui.io');
  await mobile.goto(`http://localhost:${WEB_PORT}/app/roadmaps`);
  await mobile.getByText('Billing launch').first().click();
  await mobile.getByRole('region', { name: 'Weekly roadmap review' }).getByText('Behind').first().waitFor({ timeout: 20_000 });
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no horizontal overflow at 375px', overflow <= 0, `${overflow}px`);
  await mobile.screenshot({ path: process.env.SHOT_MOBILE || '/tmp/roadmap-review-mobile.png' });

  check('the owner received the weekly review email', smtp.mails.some((m) => m.to.includes('owner@acme-ui.io') && /Weekly roadmap review/.test(m.subject)));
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
console.log(failures ? `\n${failures} check(s) failed` : '\nAll roadmap UI checks passed');
process.exit(failures ? 1 : 0);
