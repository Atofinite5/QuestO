/**
 * Browser check of meeting-to-quests on the Meetings page: paste a transcript, review what was found against the
 * quotes, fix an owner, create the quests; upload a recording and a transcript file; a failed upload; the agenda
 * button; what a plain member sees; and the phone layout. Groq is a local mock. Needs PW_CORE, CHROME and
 * FRONTEND_DIR. Run via tests/run-meeting-ui.sh.
 */
import { spawn, spawnSync, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeSmtp } from './helpers/fakeSmtp.js';

const { chromium } = await import(process.env.PW_CORE as string);
const API_PORT = 4617;
const WEB_PORT = 5200;
const SMTP_PORT = 4733;
const API = `http://127.0.0.1:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const PASSWORD = 'pass-ui-1234';
const smtp = await startFakeSmtp(SMTP_PORT);

let whisperCalls = 0;
const groq = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.endsWith('/chat/completions')) {
      const body = (await req.json()) as { messages: Array<{ content: string }> };
      const prompt = body.messages.map((m) => m.content).join('\n');
      const items: object[] = [];
      if (/retry logic/.test(prompt)) items.push({ title: 'Fix billing webhook retry logic', description: 'Retries are failing.', owner: 'Bo', dueText: 'by Friday', priority: 'P1', quote: "Bo: I'll take a look at the retry logic by Friday" });
      if (/runbook/.test(prompt)) items.push({ title: 'Update the runbook', description: '', owner: 'Sam', dueText: 'next week', priority: 'P2', quote: 'Sam will update the runbook next week' });
      if (/invoice/.test(prompt)) items.push({ title: 'Send the vendor invoice to finance', description: '', owner: 'Dana', dueText: 'today', priority: 'P3', quote: 'Dana please send the vendor invoice to finance today' });
      if (/pricing page/.test(prompt)) items.push({ title: 'Review the pricing page', description: '', owner: 'Ann', dueText: 'tomorrow', priority: 'P2', quote: 'I will review the pricing page tomorrow' });
      return Response.json({ choices: [{ message: { content: JSON.stringify({ summary: 'Billing and runbook follow-ups.', decisions: [], actionItems: items }) } }] });
    }
    if (url.pathname.endsWith('/audio/transcriptions')) {
      const file = (await req.formData()).get('file') as File;
      whisperCalls += 1;
      const seconds = Math.max(0.5, (file.size - 44) / 32000);
      const text = 'Ann: I will review the pricing page tomorrow, and that is the only thing we need.';
      return Response.json({ text, language: 'english', duration: seconds, segments: [{ start: 0, end: seconds, text, avg_logprob: -0.1, no_speech_prob: 0.01, compression_ratio: 1.2 }] });
    }
    return new Response('nope', { status: 404 });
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
      if ((await fetch(url)).status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timeout waiting for ${url}`);
}
async function api(method: string, p: string, opts: { token?: string; org?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.org) headers['X-Questo-Org-Id'] = opts.org;
  const res = await fetch(`${API}${p}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

const TRANSCRIPT = ["Bo: I'll take a look at the retry logic by Friday.", 'Ann: Sam will update the runbook next week.', 'Lead: Dana please send the vendor invoice to finance today.', 'Ann: Okay, that is all.'].join('\n');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mn-ui-'));

let browser: any;
try {
  start('bun', ['src/index.ts'], process.cwd(), {
    NODE_ENV: 'development', PORT: String(API_PORT), HOST: '127.0.0.1', AUTH_SESSION_SECRET: 'ui-meeting-session-secret-0123456789a',
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false', SMTP_FROM: 'team@questo.test',
    GROQ_BASE_URL: `http://127.0.0.1:${groq.port}`, GROQ_API_KEY: 'gsk_ui_mock_key_value', QUESTO_MEETING_CHUNK_SECONDS: '10',
    FRONTEND_URL: WEB, QUESTO_WATCHDOG: 'off', QUESTO_STANDUP_AGENT: 'off', QUESTO_LEAVE_REBALANCE: 'off', QUESTO_ROADMAP_REVIEW: 'off',
  });
  await waitHttp(`${API}/health`);
  const owner = await api('POST', '/api/workspaces/create', { body: { name: 'Uma Owner', email: 'owner@acme-ui.io', password: PASSWORD, workspaceName: 'Acme UI', role: 'CTO' } });
  const org: string = owner.json?.workspace?.workspaceId;
  const ownerToken: string = owner.json?.token;
  const code: string = owner.json?.workspace?.inviteCode;
  for (const [name, email] of [['Ann Lee', 'ann@acme-ui.io'], ['Bo Chen', 'bo@acme-ui.io'], ['Sam Lee', 'sam.lee@acme-ui.io'], ['Sam Kim', 'sam.kim@acme-ui.io']]) {
    await api('POST', '/api/workspaces/join', { body: { inviteCode: code, name, email, password: PASSWORD, role: 'DEVELOPER' } });
  }
  await api('POST', '/api/tasks', { token: ownerToken, org, body: { taskId: 'EXIST-1', title: 'Fix billing webhook retry logic', assigneeEmail: 'bo@acme-ui.io', status: 'In Progress' } });
  await api('POST', '/api/tasks', { token: ownerToken, org, body: { taskId: 'BLK-1', title: 'Payments sandbox is down', priority: 'P0 - Blocker', assigneeEmail: 'ann@acme-ui.io' } });
  check('workspace, people and two open quests created', Boolean(org && ownerToken));

  start('npx', ['vite', '--port', String(WEB_PORT), '--strictPort', '--host', 'localhost'], process.env.FRONTEND_DIR!, { VITE_API_BASE_URL: API, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' });
  await waitHttp(`${WEB}/`);

  browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
  const supabaseHits: string[] = [];
  const pageErrors: string[] = [];
  const newPage = async (width = 1280, height = 1000) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e: Error) => pageErrors.push(e.message));
    await page.route(/supabase\.co/, (route: any) => {
      supabaseHits.push(route.request().url());
      return route.abort();
    });
    return page;
  };
  const login = async (page: any, email: string) => {
    await page.goto(`${WEB}/login`);
    await page.getByRole('button', { name: 'Sign In', exact: true }).first().click();
    await page.fill('input[type="email"]', email);
    await page.fill('input[placeholder="Minimum 4 characters"]', PASSWORD);
    await page.locator('button[type="submit"]').last().click();
    await page.waitForURL(/\/app/, { timeout: 20_000 });
  };
  const questsOf = async (noteTitle: string) => ((await api('GET', '/api/tasks', { token: ownerToken, org })).json?.tasks || []).filter((t: any) => (t.description || '').includes(`From the meeting "${noteTitle}"`));

  /* ── Paste, review, correct, create ────────────────────────── */
  const page = await newPage();
  await login(page, 'owner@acme-ui.io');
  await page.goto(`${WEB}/app/meetings`);
  const panel = page.getByRole('region', { name: 'Meeting notes to quests' });
  await panel.waitFor({ timeout: 20_000 });
  check('an owner sees the meeting notes panel', await panel.isVisible());
  check('recording upload is offered (ffmpeg and Groq available)', await panel.getByRole('tab', { name: 'Recording' }).isEnabled());
  await panel.getByRole('tab', { name: 'Paste text' }).click();
  await panel.getByLabel('Title', { exact: true }).fill('Weekly sync');
  check('"Find action items" waits for text', await panel.getByRole('button', { name: 'Find action items' }).isDisabled());
  await panel.getByLabel('Transcript').fill(TRANSCRIPT);
  await panel.getByRole('button', { name: 'Find action items' }).click();
  const card = panel.getByRole('article', { name: 'Meeting notes: Weekly sync' });
  await card.getByText('Waiting for your approval').waitFor({ timeout: 30_000 });
  check('the note appears and reaches "waiting for your approval"', true);
  check('nothing was created before approval', (await questsOf('Weekly sync')).length === 0);
  check('three proposals are listed', (await card.getByRole('listitem').count()) === 3);

  const dup = card.getByRole('listitem').filter({ hasText: 'EXIST-1' });
  check('the one matching an open quest says so and starts unchecked', (await dup.innerText()).includes('EXIST-1') && !(await dup.getByRole('checkbox').isChecked()));
  const sam = card.getByRole('listitem').filter({ hasText: 'Which Sam?' });
  check('"Sam" is flagged as ambiguous, listing both Sams', /Which Sam\?/.test(await sam.innerText()) && /Sam Lee/.test(await sam.innerText()) && /Sam Kim/.test(await sam.innerText()));
  check('the owner starts unassigned, never guessed', (await sam.getByLabel('Owner').inputValue()) === '');
  const dana = card.getByRole('listitem').filter({ hasText: 'Dana is not on the team' });
  check('someone who is not on the team is called out', /Dana is not on the team/.test(await dana.innerText()));
  await sam.getByRole('button', { name: 'What was said' }).click();
  check('the quote the item came from can be read', (await sam.locator('blockquote').innerText()).includes('Sam will update the runbook next week'));
  check('the date the server worked out is shown (next week = a Friday)', /^\d{4}-\d{2}-\d{2}$/.test(await sam.getByLabel('Due date').inputValue()));
  await card.screenshot({ path: path.join(tmp, 'review-desktop.png') });
  check('"Create 2 quests" counts the checked items', await card.getByRole('button', { name: 'Create 2 quests' }).isVisible());

  await sam.getByLabel('Owner').selectOption({ label: 'Sam Kim' });
  await sam.getByLabel('Priority').selectOption('P1 - High');
  await sam.getByLabel('Quest title').fill('Update the on-call runbook');
  await dana.getByRole('checkbox').uncheck();
  check('unchecking an item lowers the count', await card.getByRole('button', { name: 'Create 1 quest', exact: true }).isVisible());
  await dup.getByRole('checkbox').check();
  check('checking the duplicate on purpose raises it again', await card.getByRole('button', { name: 'Create 2 quests' }).isVisible());
  await sam.getByLabel('Quest title').fill('   ');
  await card.getByRole('button', { name: 'Create 2 quests' }).click();
  await panel.getByRole('alert').getByText('Every quest needs a title.').waitFor({ timeout: 5000 });
  check('a blank title is refused in the page, and nothing is created', (await questsOf('Weekly sync')).length === 0);
  await sam.getByLabel('Quest title').fill('Update the on-call runbook');
  await card.getByRole('button', { name: 'Create 2 quests' }).click();
  await panel.getByText(/Created 2 quests, skipped 1/).waitFor({ timeout: 20_000 }).catch(async (e: Error) => {
    throw new Error(`${e.message}\nPanel said: ${(await panel.getByRole('alert').allInnerTexts()).join(' | ')}`);
  });
  check('the page confirms what was created', true);
  const made = await questsOf('Weekly sync');
  check('exactly the approved quests exist, with the edits', made.length === 2 && made.some((t: any) => t.title === 'Update the on-call runbook' && t.assigneeEmail === 'sam.kim@acme-ui.io' && t.priority === 'P1 - High') && made.some((t: any) => t.title === 'Fix billing webhook retry logic' && t.assigneeEmail === 'bo@acme-ui.io'), JSON.stringify(made.map((t: any) => [t.title, t.assigneeEmail, t.priority])));
  check('the note now reads "Quests created"', await card.getByText('Quests created').isVisible());
  check('an approved item shows as created, not editable', (await card.getByLabel('Created').count()) === 2 && (await card.getByLabel('Owner').count()) === 0);
  check('Sam Kim was told by email', smtp.mails.some((m) => m.to.includes('sam.kim@acme-ui.io') && /New quest/.test(m.subject)));
  check('the person who approved got an approval request by email too', smtp.mails.some((m) => m.to.includes('owner@acme-ui.io') && /Approve 3 action items/.test(m.subject)));

  /* ── A transcript file ─────────────────────────────────────── */
  await panel.getByRole('tab', { name: 'Transcript file' }).click();
  const vtt = path.join(tmp, 'standup.vtt');
  fs.writeFileSync(vtt, 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:05.000\n<v Ann Lee>I will review the pricing page tomorrow.\n\n2\n00:00:06.000 --> 00:00:09.000\n<v Bo Chen>Sounds good to me.\n');
  await panel.getByLabel('Title', { exact: true }).fill('Design review');
  await panel.getByLabel('Transcript file').setInputFiles(vtt);
  await panel.getByRole('button', { name: 'Find action items' }).click();
  const card2 = panel.getByRole('article', { name: 'Meeting notes: Design review' });
  await card2.getByText('Waiting for your approval').waitFor({ timeout: 30_000 });
  check('a .vtt file is read and its speaker owns "I will"', (await card2.getByLabel('Owner').first().inputValue()) === 'ann@acme-ui.io');
  await card2.getByRole('button', { name: 'Dismiss' }).click();
  await card2.getByText('Dismissed').waitFor();
  check('dismissing creates nothing', (await questsOf('Design review')).length === 0);

  /* ── A recording ───────────────────────────────────────────── */
  const rec = path.join(tmp, 'call.m4a');
  if (spawnSync('which', ['say']).status === 0) {
    spawnSync('say', ['-o', path.join(tmp, 'c.aiff'), 'I will review the pricing page tomorrow. That is the only thing we need to do after this call, so thank you all for joining today.']);
    spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(tmp, 'c.aiff'), '-c:a', 'aac', rec]);
  } else spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=15', '-c:a', 'aac', rec]);
  await panel.getByRole('tab', { name: 'Recording' }).click();
  await panel.getByLabel('Title', { exact: true }).fill('Recorded call');
  await panel.getByLabel('Recording file').setInputFiles(rec);
  await panel.getByRole('button', { name: 'Find action items' }).click();
  const card3 = panel.getByRole('article', { name: 'Meeting notes: Recorded call' });
  await card3.waitFor({ timeout: 15_000 });
  check('a recording shows as being processed', /Transcribing|Finding action items|Waiting for your approval/.test(await card3.innerText()));
  await card3.getByText('Waiting for your approval').waitFor({ timeout: 60_000 });
  check('and reaches review without a page reload (the panel polls)', true);
  check('the recording\'s item was found', (await card3.getByRole('listitem').count()) === 1 && whisperCalls >= 1);

  /* ── A file that is not a recording ────────────────────────── */
  const junk = path.join(tmp, 'notes.mp3');
  fs.writeFileSync(junk, 'this is not audio '.repeat(300));
  await panel.getByLabel('Title', { exact: true }).fill('Broken upload');
  await panel.getByLabel('Recording file').setInputFiles(junk);
  await panel.getByRole('button', { name: 'Find action items' }).click();
  const card4 = panel.getByRole('article', { name: 'Meeting notes: Broken upload' });
  await card4.getByText('Failed', { exact: true }).waitFor({ timeout: 30_000 });
  check('a file that is not audio fails with a plain reason', /no readable audio/i.test(await card4.innerText()));
  page.once('dialog', (d: any) => d.accept());
  await card4.getByRole('button', { name: 'Delete' }).click();
  await card4.waitFor({ state: 'detached', timeout: 10_000 });
  check('and can be deleted', true);

  /* ── Agenda from open blockers ─────────────────────────────── */
  const agendaBtn = page.getByRole('button', { name: 'Build from open blockers' });
  await agendaBtn.scrollIntoViewIfNeeded();
  await agendaBtn.click();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('textarea')).some((t) => /Unblock: Payments sandbox is down/.test((t as HTMLTextAreaElement).value)), null, { timeout: 15_000 });
  check('the agenda form is filled with the open blocker, numbered and timed', true);

  /* ── A plain member sees none of it ────────────────────────── */
  const memberPage = await newPage();
  await login(memberPage, 'ann@acme-ui.io');
  await memberPage.goto(`${WEB}/app/meetings`);
  await memberPage.getByRole('heading', { name: /Meetings & Calendar/ }).waitFor({ timeout: 20_000 });
  await memberPage.waitForTimeout(1500);
  check('a member sees no meeting notes panel and no agenda button', (await memberPage.getByRole('region', { name: 'Meeting notes to quests' }).count()) === 0 && (await memberPage.getByRole('button', { name: 'Build from open blockers' }).count()) === 0);

  /* ── Phone ─────────────────────────────────────────────────── */
  const phone = await newPage(375, 800);
  await login(phone, 'owner@acme-ui.io');
  await phone.goto(`${WEB}/app/meetings`);
  const phonePanel = phone.getByRole('region', { name: 'Meeting notes to quests' });
  await phonePanel.waitFor({ timeout: 20_000 });
  await phonePanel.getByRole('article', { name: 'Meeting notes: Recorded call' }).getByLabel('Owner').first().waitFor();
  await phonePanel.screenshot({ path: path.join(tmp, 'review-phone.png') });
  console.log(`screenshots in ${tmp}`);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('at 375px nothing scrolls sideways', overflow <= 1, `overflow ${overflow}px`);
  const tooWide = await phone.evaluate(() => {
    const region = document.querySelector('[aria-label="Meeting notes to quests"]') as HTMLElement;
    return Array.from(region.querySelectorAll('*')).filter((el) => (el as HTMLElement).getBoundingClientRect().right > window.innerWidth + 1).length;
  });
  check('no part of the panel is wider than the screen', tooWide === 0, `${tooWide} elements`);

  check('the browser never contacted Supabase', supabaseHits.length === 0, supabaseHits[0] || '');
  check('no uncaught page errors', pageErrors.length === 0, pageErrors[0] || '');
} catch (err) {
  console.error('UI test crashed:', err);
  failures += 1;
} finally {
  await browser?.close().catch(() => undefined);
  for (const p of procs) p.kill('SIGTERM');
  smtp.close();
  groq.stop(true);
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
