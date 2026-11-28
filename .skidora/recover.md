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