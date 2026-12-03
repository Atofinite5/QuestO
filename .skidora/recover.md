- [2026-11-18] Added Supabase identity/RLS foundation and DeepSeek V4.1 Flash routing; frontend build passes, database migration UNVERIFIED without a Supabase endpoint.
- [2026-11-20] Wired ApiService data layer to TasksPage, LeavesPage, MeetingsPage, TeamPage — all CRUD now persists to localStorage; added getTasks/saveTask/updateTaskStatus/getLeaves/submitLeave/updateLeaveStatus/getMeetings/saveMeeting/getTeam to api.ts.
- [2026-11-20] Made DashboardHome KPI metrics dynamic via ApiService (active tasks, team XP pool, standup rate, blockers).
- [2026-11-20] Connected RoadmapsPage "Accept & Provision" to ApiService.saveTasksBatch for atomic quest generation.
- [2026-11-20] Implemented Gamification Loop: Task completion grants XP, increments completed count, recalculates level, and updates Team Leaderboard.
- [2026-11-20] Fixed duplicate submitApplication in api.ts; TypeScript build passes cleanly with 0 errors.
- [2026-11-20] Implemented Role-Based Views: tailored Dashboard and Leaves workflows for Intern vs CTO/Execs.
- [2026-11-20] Added native Google Sheets visual charts (Pie, Bar, Column) and menu trigger in GAS AnalyticsService and Code.js.
- [2026-11-24] Resolved theme synchronization: added global ThemeProvider with localStorage persistence and zero-FOUC head script.
- [2026-11-18] QA: disabled unsafe false-success GAS browser mode and corrected preview-only action labels. (frontend build and GAS syntax checks pass)
- [2026-11-28] Added HMAC-SHA256 GitHub webhook engine (`POST /api/webhooks/github`), PR->Task/XP auto-sync, `/api/github/metrics`, `/api/github/standup-autofill`, and Supabase telemetry migration.
- [2026-11-28] Wired GitHub PR autofill into StandupsPage and live DORA/PR flow telemetry card into AnalyticsPage (`api.ts`, `StandupsPage.tsx`, `AnalyticsPage.tsx`).

- [2026-11-28] Phase 3: Added `TRIAL_CANDIDATE` role, `POST /api/applicants/:id/start-trial`, `GET /api/github/trial-scorecard`, and 3-Day Work-Sample Trial panel in TalentPage.
- [2026-11-28] Added SlackService (`SLACK_WEBHOOK_URL` / `SLACK_BOT_TOKEN`), `/webhook/github` route alias, `pull_request_review_comment` handling, and `GITHUB_WEBHOOK_SECRET` in `backend/.env`.
- [2026-11-28] Integrated Slack alerts across Standup Nudges (`POST /api/slack/nudge`), EOD blockers, Tasks, Leaves, Meetings, Talent/Trial events, and Settings (`AppSettingsPage.tsx`, `StandupsPage.tsx`).
- [2026-11-29] Unified SlackService with `store.integrationSecrets.slack`, defaulted Slack connector target to `env.slackChannel`, and added `not_in_channel` auto-join/hint in `integrations.ts`.
- [2026-12-02] Added independent work/PR/code-quality verification (`WorkVerificationService`, `/api/github/verify-task/:id`, `/api/github/verify-standup/:id`, `/api/github/verifications`) + UI audit cards in `TasksPage.tsx` and `StandupsPage.tsx`.
- [2026-12-02] Switched verification to per-developer GitHub OAuth (`developerGithubAuth`, `/api/integrations/github/status`, OAuth `state`) + per-task `repo` (`202612020001_task_repo.sql`, `TasksPage.tsx`, `StandupsPage.tsx`).
- [2026-12-02] Integrated SMTP (`nodemailer`) as primary email provider in `mailService.ts`, `env.ts`, `index.ts` (`/api/mail/test`, `/health`, invites), `integrations.ts`, and `AppSettingsPage.tsx`.
- [2026-12-03] QA/Sec/Perf audit & fixes: SSRF/OAuth-state/repo-path/CRLF/XSS/CSV-injection hardening, XP mutex & Supabase/store sync (`dataService.ts`), SMTP pooling, lazy route splitting (`RootRouter.tsx`), `useMemo`/context memoization.
- [2026-12-03] Removed all seeded operational data (`memoryStore.ts`), disabled auto-seeding (`dataService.ts`), purged seeded rows from Supabase, and pushed to `main`.
- [2026-12-03] Cleared non-SUPER_ADMIN personas from `DEV_ACCOUNTS` (`AuthContext.tsx`) and `DEV_WORKSPACE_DIRECTORY` (`backend/src/index.ts`), leaving only `admin@questo.app` (`SUPER_ADMIN`).
- [2026-12-02] Deployed & activated 7 production workflows on quest01.app.n8n.cloud (incl. WtdCAE1S4Uj6rw2j Master Orchestrator), synced questo/n8n/*.json, wired resolveN8nWebhookUrl() in backend, verified HTTP 200 + live EOD-to-n8n executions (1..10 success).

- [2026-12-03] Implemented AWS-style Governing Org (`Questo Global HQ` -> Organizations & Limits) vs isolated Tenant Org workspaces (`org_id` migration, backend `X-Questo-Org-Id` scoping, `AuthContext` switch/exit, `PlatformAdminPage` workspace launch).
- [2026-12-03] Added Parent Org all-roles RBAC clearance switcher (`AuthContext`/`DashboardLayout`), auto-purge of stale removed `dev-*` sessions, and Tenant Admin manual member add/role-change/remove CRUD (`/api/team`, `TeamPage.tsx`).
- [2026-12-04] Built enterprise User Management & IAM (`/app/users`, `workspace_users` SQL + `userAuthService` scrypt/CSPRNG/HMAC, `routes/users.ts`, credential invite emails, first-login password rotation, fine-grained grants/revokes); verified E2E + push.

- [2026-12-03] Removed leftover demo CTO/member refs; built multi-tenant Workspace & Invite Code infra (`workspaceService.ts`, `workspaces.ts`: `CEO/CTO/CMO/CBO/HR` create+invite vs `DEVELOPER/MARKETER/OTHER` code-join+track-switch), updated UI & verified 401/403/200/201 + clean builds.

- [2026-12-03] Designed & delivered Unblocked Grid brand SVG/PNG system (mark/lockup/reversed/app-icon/favicon16-32), updated Logo.tsx/ThemeContext/index.css/tailwind/DashboardLayout/Navbar/LoginPage/core pages to calm Engineering-Tool light-default theme, verified clean tsc/vite/backend builds & brand renders.

- [2026-12-03] Replaced manual Slack OAuth Client ID/Secret entity form with 1-click "Sign in with Slack" OAuth login & auto-pull (channels, members, messages, channel switcher) across `memoryStore.ts`, `integrations.ts`, `api.ts`, and `AppSettingsPage.tsx`.

- [2026-12-03] Updated Hostinger Mail token (verified live send from team@questo.sbs / prefers tech@questo.sbs when mailbox exists), added workspace domain/team grouping (workspaceService.ts, workspaces.ts), MS Teams connector/Graph meetings (meetingProvider.ts, integrations.ts), and team-by-team scheduler UI (MeetingsPage.tsx, AppSettingsPage.tsx).

- [2026-12-03] Restored and finalized deep-navy `#050B1F` / electric-blue `#1F6BFF` AI SaaS landing page (`App.tsx`, `Navbar.tsx`, `Hero.tsx`, `FeatureShowcase.tsx`, `InteractiveApp.tsx`, `Footer.tsx`, `CommandPalette.tsx`, `SettingsModal.tsx`); verified clean build & live render.
- [2026-12-04] Updated Navbar to medium size (`h-[84px]` top / `h-16` scrolled), matched Hero & Footer electric-blue aurora-to-white fade from reference, kept light sections below Hero; `tsc && vite build` passes (`1440`/`375` zero overflow).
- [2026-12-04] Fixed Vercel deployment failure: `framer-motion@14.14.0` added to `frontend/package.json` but lockfile outdated; regenerated `frontend/pnpm-lock.yaml` to include `framer-motion`, `motion-dom`, `motion-utils` deps; local build passes, locked/pushed to branch.
- [2026-12-04] Fixed broken `main` (48 tsc errors on Vercel): redid the develop(IAM)+feature(workspaces) merge — unified `AuthContext` (applySession), `permissions.ts` (CMO/CBO/HR/DEVELOPER/MARKETER/OTHER), TeamPage dual invite flow, DashboardLayout org-switcher+brand, backend router order (workspaces login defers to IAM); verified frontend `tsc && vite build`, backend `tsc`, and live workspace/IAM login/invite/rotation/isolation flows (200/201/401/403).
