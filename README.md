<div align="center">

<img src="frontend/public/logo-white.svg" alt="QuestO logo" width="84" />

# QuestO

### Enterprise Operations, Engineering Telemetry & Leadership Intelligence Platform

**One unified workspace connecting tasks, daily standups, AI roadmaps, hiring trials, leaves, meetings, GitHub PR flow, and Slack alerts.**

<br />

[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5%2F6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Bun](https://img.shields.io/badge/Runtime-Bun%20%2B%20Express%205-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%26%20PostgreSQL-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![Groq](https://img.shields.io/badge/AI-Groq%20%2B%20Whisper%20v3-F55036)](https://groq.com/)
[![Slack](https://img.shields.io/badge/Alerts-Slack%20Webhooks%20%26%20Bot%20API-4A154B?logo=slack&logoColor=white)](https://api.slack.com/)
[![License](https://img.shields.io/badge/License-MIT-2ea44f.svg)](LICENSE)

</div>

---

## Table of Contents

1. [Overview](#1-overview)
2. [System Architecture](#2-system-architecture)
3. [Key Automation Flows](#3-key-automation-flows)
4. [Application Modules & Routes](#4-application-modules--routes)
5. [Backend API Reference](#5-backend-api-reference)
6. [Database & Supabase Schema](#6-database--supabase-schema)
7. [Repository Structure](#7-repository-structure)
8. [Local Setup & Environment Variables](#8-local-setup--environment-variables)
9. [Deployment](#9-deployment)

---

## 1. Overview

**QuestO** unifies engineering execution, leadership visibility, people operations, and AI-assisted workflows into a single role-aware application spanning:

**`SUPER_ADMIN` → `CEO` → `CTO` → `TEAM_LEAD` → `ENGINEER` → `INTERN` → `TRIAL_CANDIDATE`**

Instead of fragmenting tasks across trackers, blockers across Slack threads, PR velocity inside GitHub, hiring feedback in docs, and invites in email clients, QuestO connects them around a continuous operational loop:

```mermaid
flowchart LR
    A["Plan Roadmaps & Quests"] --> B["Execute Tasks & Open PRs"]
    B --> C["GitHub Webhook Syncs Status & XP"]
    C --> D["Daily EOD Standup & Audio STT"]
    D --> E["Blocker Triage & Slack Escalation"]
    E --> F["Meetings, Leaves & Trial Scorecards"]
    F --> G["DORA & Delivery Analytics"]
    G --> A
```

---

## 2. System Architecture

QuestO pairs a React + Vite SPA (`frontend/`) with a standalone Express 5 microservice (`backend/`), backed by Supabase PostgreSQL (with in-memory resilience fallback), multi-provider LLM + audio transcription, and live third-party integrations.

```mermaid
flowchart TB
    subgraph Client["Frontend SPA (React 19 · Vite 8 · Tailwind CSS)"]
        UI["Role-Aware Dashboard (/app/*)"]
        API["ApiService Client (frontend/src/services/api.ts)"]
        UI --> API
    end

    subgraph Server["Backend Microservice (Express 5 · Bun / Node)"]
        CORE["Core REST API (backend/src/index.ts)"]
        GH["GitHub Webhook & DORA Router (/webhook/github, /api/github)"]
        AI["AI Router (/api/ai/*)"]
        INT["Integrations & OAuth Router (/api/integrations/*)"]
        SLACK["SlackService (Webhook + Bot API + n8n Forwarder)"]
        MAIL["MailService (Hostinger API)"]
        MEET["MeetingProvider (Google Meet · Daily.co · Jitsi)"]
        DATA["DataService (Supabase + MemoryStore Fallback)"]

        CORE --> DATA
        CORE --> SLACK
        CORE --> MAIL
        CORE --> MEET
        GH --> DATA
        GH --> SLACK
        INT --> SLACK
        INT --> MAIL
    end

    subgraph Storage["Data & Identity"]
        SUPA["Supabase Auth & PostgreSQL (supabase/migrations/*)"]
        GAS["Google Apps Script & Sheets (questo/gas/*)"]
    end

    subgraph External["External Services & AI"]
        GROQ["Groq (GPT-OSS 120B + Whisper Large v3)"]
        AICR["AiCredits / OpenRouter / Gemini / OpenAI Fallback"]
        GHUB["GitHub Webhooks & REST API"]
        SLK["Slack Workspace (#questo)"]
        N8N["n8n Workflows (questo/n8n/*)"]
        VIDEO["Google Calendar / Daily.co / Jitsi"]
    end

    API -->|"HTTP / JSON"| CORE
    API -->|"HTTP / JSON"| AI
    API -->|"HTTP / JSON"| GH
    API -->|"HTTP / JSON"| INT

    DATA --> SUPA
    CORE -.->|"Optional Legacy Proxy"| GAS
    AI --> GROQ
    AI -.->|"Automatic Fallback"| AICR
    GHUB -->|"HMAC-SHA256 Webhook"| GH
    SLACK --> SLK
    SLACK -.-> N8N
    MEET --> VIDEO
```

---

## 3. Key Automation Flows

### 3.1 GitHub PR Webhook → Task/XP Sync → Slack Alert

QuestO verifies incoming GitHub webhook payloads using raw-body HMAC-SHA256 (`X-Hub-Signature-256`), extracts linked quest IDs (`QST-...`), updates task status and developer XP, tracks DORA review/cycle metrics, and posts formatted Block Kit alerts to Slack.

```mermaid
sequenceDiagram
    autonumber
    participant GitHub as GitHub Repo (Atofinite5/QuestO)
    participant API as Backend (/webhook/github)
    participant DB as DataService / MemoryStore
    participant Slack as SlackService (#questo)

    GitHub->>API: POST pull_request / pull_request_review / pull_request_review_comment
    API->>API: Verify HMAC-SHA256 (GITHUB_WEBHOOK_SECRET) & dedupe X-GitHub-Delivery
    alt Invalid signature
        API-->>GitHub: 401 Invalid GitHub webhook signature
    else Valid payload
        API->>DB: Upsert PullRequestRecord & match QST-xxx task ID
        alt PR merged or moved to review
            API->>DB: Update task status (In Review / Done) & mint XP
        end
        API->>Slack: Post Block Kit summary via SLACK_WEBHOOK_URL or SLACK_BOT_TOKEN
        Slack-->>API: { sent: true, via: "webhook" }
        API-->>GitHub: 200 OK { status: "ok", taskSynced, xpAwarded, slack }
    end
```

### 3.2 Operational Slack & Meeting Automation

```mermaid
flowchart LR
    EOD["EOD Blocker Escalated (POST /api/eods)"] --> SLK["SlackService.notifyOperationalEvent"]
    NUDGE["Standup Nudge (POST /api/slack/nudge)"] --> SLK
    TASK["P0 Blocker / Quest Done (Tasks API)"] --> SLK
    LEAVE["Leave Requested / Decided (Leaves API)"] --> SLK
    TRIAL["Applicant / 3-Day Trial Started (Talent API)"] --> SLK
    MEET["Meeting Scheduled (POST /api/meetings)"] --> SLK
    MEET --> ROOM["Provision Video Room: Google Meet -> Daily.co -> Jitsi"]
    MEET --> ICS["Generate .ics & Send Email Invite"]
    SLK --> CH["Slack Channel (#questo) + n8n Master Orchestrator"]
```

### 3.3 n8n Cloud Orchestration (`questo/n8n/`)

QuestO forwards operational & GitHub events (`BLOCKER_ESCALATED`, `TASK_BLOCKED`, `LEAVE_REQUESTED`, `MEETING_SCHEDULED`, `TRIAL_STARTED`, `pull_request`, `check_suite`) via `resolveN8nWebhookUrl()` to `N8N_WEBHOOK_URL` or any UI-connected webhook:

- [`workflow_master_orchestrator.json`](questo/n8n/workflow_master_orchestrator.json) — Unified router classifying severity/SLA, optionally booking 15-min Incident Triage calls, and dispatching Slack alerts
- [`workflow_blocker_alert.json`](questo/n8n/workflow_blocker_alert.json) — P0 blocker & failed CI check escalation
- [`workflow_standup_agent.json`](questo/n8n/workflow_standup_agent.json) — Standup health scoring, risk keyword evaluation & backend sync
- [`workflow_leave_approval.json`](questo/n8n/workflow_leave_approval.json) — Leave/PTO notification & XP streak-freeze policy
- [`workflow_meeting_scheduler.json`](questo/n8n/workflow_meeting_scheduler.json) — Meeting type agenda generation & QuestO room provisioning
- [`workflow_meeting_parser.json`](questo/n8n/workflow_meeting_parser.json) — **Superseded, do not import.** Replaced by the backend meeting-notes pipeline (`/api/meeting-notes`). It posts to `/api/tasks/batch` without signing in, which the backend now refuses.
- [`workflow_weekly_digest.json`](questo/n8n/workflow_weekly_digest.json) — Friday 17:00 schedule + webhook digest of XP MVP & open blockers

---

## 4. Application Modules & Routes

Routes defined in [`frontend/src/RootRouter.tsx`](frontend/src/RootRouter.tsx):

| Route | Page | Access | Key Capabilities |
|---|---|---|---|
| `/` | Landing Page | Public | Product showcase, interactive sandbox, architecture overview, `Cmd+K` command palette |
| `/login` | Authentication | Public | Supabase Auth & role-based workspace sign-in |
| `/app` | Dashboard Home | Authenticated | Role-tailored KPIs, active quests, blocker visibility, team XP pulse |
| `/app/standups` | Standups & EOD | Authenticated | Daily check-ins, audio Whisper transcription, AI triage, live Slack nudges |
| `/app/tasks` | Tasks & Quests | Authenticated | Quest board, priorities (`P0 - Blocker`), XP bounties, PR-linked status sync |
| `/app/roadmaps` | AI Roadmaps | Authenticated | Deconstruct goals into weekly milestones and provision quest batches |
| `/app/team` | Team Directory | Authenticated | Org roster, XP/levels/streaks, member invites via Hostinger Mail |
| `/app/talent` | Talent & Trials | `SUPER_ADMIN`, `CEO`, `CTO`, `TEAM_LEAD` | 5-stage candidate pipeline, resume parsing, AI screening, 3-day work-sample trials & scorecards |
| `/app/leaves` | Leave & PTO | Authenticated | Leave submission, AI sprint-impact check, leadership approval & streak freeze |
| `/app/meetings` | Meetings | Authenticated | Hierarchy-aware scheduling, real Meet/Daily/Jitsi rooms, `.ics` export, email invites |
| `/app/analytics` | Analytics & DORA | Authenticated | Live GitHub PR cycle time, time-to-first-review, small-batch rate, stale PR detection |
| `/app/settings` | Settings & Gateway | `SUPER_ADMIN`, `CEO`, `CTO` | Live health badges, OAuth/token connectors (GitHub, Slack, Google, Hostinger), test Slack alert |
| `/app/platform` | Platform Admin | `SUPER_ADMIN` | Multi-tenant org provisioning, plan management, security & audit log stream |

---

## 5. Backend API Reference

Mounted in [`backend/src/index.ts`](backend/src/index.ts) and modular routers under `backend/src/routes/`:

| Group | Endpoints | Purpose |
|---|---|---|
| **Health** | `GET /`, `GET /health` | Service metadata & live integration readiness flags |
| **Standups** | `GET /api/eods`, `POST /api/eods`, `PATCH /api/eods/:id/acknowledge` | EOD submission, blocker escalation to Slack, CTO acknowledgement |
| **Tasks** | `GET /api/tasks`, `POST /api/tasks`, `POST /api/tasks/batch`, `PATCH /api/tasks/:id/status` | Quest CRUD (signed-in callers only), batch roadmap provisioning, XP awards, Slack completion/P0 alerts |
| **Meeting notes** | `GET /api/meeting-notes/capabilities`, `POST /api/meeting-notes` (transcript), `POST /api/meeting-notes/audio` (recording), `GET /api/meeting-notes[/:id]`, `POST /api/meeting-notes/:id/approve`, `/dismiss`, `/retry`, `DELETE /api/meeting-notes/:id`, `GET /api/meeting-notes/agenda` | Recording or transcript, then LLM-proposed action items, then approval (app or Slack card), then quests. Needs `assign_tasks`, Team Lead or a Hierarchy role. Recordings need `GROQ_API_KEY` and `ffmpeg`/`ffprobe` on the server. |
| **Team & Leaves** | `GET /api/team`, `GET/POST /api/leaves`, `PATCH /api/leaves/:id/status` | Roster, PTO requests, approvals, Slack notifications |
| **Meetings & Mail** | `GET/POST /api/meetings`, `GET/PATCH /api/meetings/policy`, `POST /api/meetings/:id/invite`, `GET /api/meetings/:id/ics`, `POST /api/mail/invite` | Room provisioning, hierarchy policy, `.ics` downloads, Hostinger Mail delivery |
| **Talent & Trials** | `GET/POST /api/applicants`, `PATCH /api/applicants/:id/decision`, `POST /api/applicants/:id/start-trial` | Applicant pipeline, decisions, 3-day work-sample quest provisioning |
| **GitHub & DORA** | `POST /webhook/github`, `POST /api/webhooks/github`, `GET /api/github/metrics`, `GET /api/github/standup-autofill`, `GET /api/github/trial-scorecard` | HMAC-SHA256 webhook receiver, DORA metrics, PR standup drafts, trial scorecards |
| **AI Engine** | `GET /api/ai/status`, `POST /api/ai/agent`, `POST /api/ai/agent/execute`, `POST /api/ai/standup/triage`, `POST /api/ai/roadmap/deconstruct`, `POST /api/ai/talent/screen`, `POST /api/ai/talent/parse-resume`, `POST /api/ai/leaves/impact`, `POST /api/ai/transcribe` | Autonomous assistant, standup triage, roadmap generator, resume PDF/DOCX parser, Whisper STT |
| **Integrations & Slack** | `GET /api/integrations`, `POST /api/integrations/:id/connect`, `POST /api/integrations/:id/pull`, `GET /api/integrations/:id/oauth/start`, `GET /api/integrations/:id/oauth/callback`, `POST /api/integrations/slack/webhook`, `POST /api/integrations/mail/webhook`, `POST /api/slack/nudge`, `POST /api/slack/test` | OAuth2 & token connectors, Slack channel sync, standup nudges, test Slack alerts |
| **Platform & Audit** | `GET/POST /api/orgs`, `PATCH /api/orgs/:id`, `GET/POST /api/security/events`, `GET /api/platform/audit`, `POST /api/gas/proxy` | Multi-tenant orgs, security telemetry, unified audit feed, GAS proxy |

---

## 6. Database & Supabase Schema

PostgreSQL migrations in [`supabase/migrations/`](supabase/migrations):

1. `202611180001_core_identity.sql` — Organizations, profiles, roles, and RLS identity foundation
2. `202611260001_operations_tables.sql` — Tasks, EOD standups, leaves, meetings, applicants
3. `202611270001_leaves_documents.sql` — Leave supporting document fields
4. `202611270002_security_audit_logs.sql` — Security and authentication audit events
5. `202611280001_github_telemetry.sql` — Pull request records & webhook delivery tracking

---

## 7. Repository Structure

```text
QuestO/
├── backend/
│   ├── .env.example                 # Backend environment template
│   ├── package.json                 # Bun + Express 5 + TypeScript scripts
│   └── src/
│       ├── config/env.ts            # Typed environment loader
│       ├── index.ts                 # Express app & operational routes
│       ├── routes/
│       │   ├── ai.ts                # LLM, Whisper STT, resume parser & agent routes
│       │   ├── github.ts            # HMAC GitHub webhooks, DORA & trial scorecards
│       │   └── integrations.ts      # OAuth2, GitHub/Slack/Google/Hostinger connectors
│       ├── services/
│       │   ├── aiService.ts         # Groq primary + AiCredits/OpenRouter/Gemini/OpenAI fallback
│       │   ├── dataService.ts       # Supabase persistence with in-memory fallback
│       │   ├── gasGateway.ts        # Optional Google Apps Script proxy
│       │   ├── mailService.ts       # SMTP (nodemailer) & Hostinger transactional email service
│       │   ├── meetingProvider.ts   # Google Meet / Daily.co / Jitsi room provisioner
│       │   └── slackService.ts      # Slack Webhook + Bot API + n8n dispatcher
│       └── store/memoryStore.ts     # Runtime store & fallback seed data
├── frontend/
│   ├── .env.example                 # Frontend Vite env template
│   ├── package.json                 # React 19 + Vite 8 + Tailwind CSS
│   └── src/
│       ├── App.tsx                  # Public landing & interactive sandbox
│       ├── RootRouter.tsx           # Auth & role-guarded /app/* routing
│       ├── pages/app/               # Dashboard, Standups, Tasks, Roadmaps, Team, Talent, Leaves, Meetings, Analytics, Settings, PlatformAdmin
│       └── services/api.ts          # Typed microservice API client + offline cache
├── supabase/
│   ├── README.md                    # Supabase setup guide
│   ├── migrations/                  # Ordered PostgreSQL SQL migrations
│   └── provision-test-data.sql      # Seed data helper
├── questo/
│   ├── gas/                         # Google Apps Script modules (Code.js, Setup.js, etc.)
│   └── n8n/                         # Production n8n orchestrator & modular workflow JSONs
├── package.json                     # Workspace helper scripts
└── vercel.json                      # Vercel SPA build & rewrite config
```

---

## 8. Local Setup & Environment Variables

### Prerequisites
- [Bun](https://bun.sh/) (recommended) or Node.js 20+
- Optional: a [Supabase](https://supabase.com/) project, [Groq](https://console.groq.com/) API key, and Slack / GitHub app credentials

### 1. Install dependencies
```sh
cd backend && bun install
cd ../frontend && bun install
```

### 2. Configure environment files
```sh
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Key variables in [`backend/.env.example`](backend/.env.example):

| Variable | Purpose |
|---|---|
| `PORT`, `FRONTEND_URL`, `BACKEND_PUBLIC_URL` | Backend port (`4000`), CORS origin, and public OAuth callback base URL |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Server-side Supabase PostgreSQL access |
| `GROQ_API_KEY`, `GROQ_CHAT_MODEL`, `GROQ_TRANSCRIBE_MODEL` | Primary LLM (`openai/gpt-oss-120b`) and Whisper audio STT (`whisper-large-v3`) |
| `AI_PROVIDER_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY` | Automatic AI provider fallbacks |
| `GITHUB_WEBHOOK_SECRET`, `GITHUB_TOKEN`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | HMAC-SHA256 webhook verification, PR API, and GitHub OAuth |
| `SLACK_WEBHOOK_URL`, `SLACK_BOT_TOKEN`, `SLACK_CHANNEL`, `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | Outbound Block Kit alerts, channel sync, and Slack OAuth |
| `HOSTINGER_MAIL_TOKEN`, `HOSTINGER_MAIL_FROM`, `HOSTINGER_MAILBOX_ID` | Transactional member, trial, offer, and meeting invites |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DAILY_API_KEY` | Google Meet / Calendar & Daily.co video room provisioning |
| `GAS_WEBAPP_URL`, `GAS_SHARED_TOKEN`, `N8N_WEBHOOK_URL` | Optional Google Apps Script and n8n workflow forwarding |

### 3. Run backend & frontend
From the repository root (two terminals):
```sh
bun run dev:backend
```
```sh
bun run dev:frontend
```

Verify the backend health endpoint:
```sh
curl http://localhost:4000/health
```

### 4. Production build check
```sh
bun run build:backend
bun run build:frontend
```

---

## 9. Deployment

- **Frontend (Vercel)**: Configured via [`vercel.json`](vercel.json) (`cd frontend && pnpm install && pnpm build`, output `frontend/dist`, SPA catch-all rewrite). Set `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in Vercel project settings.
- **Backend**: Deploy `backend/` (`bun run build && bun run start`, or `bun run start:bun`) on Render, Railway, Fly.io, or Cloud Run. Set `FRONTEND_URL`, `BACKEND_PUBLIC_URL` (or `RENDER_EXTERNAL_URL`), `GITHUB_WEBHOOK_SECRET`, and your Slack/AI/Supabase environment variables.
- **GitHub Webhook**: In your repository **Settings → Webhooks**, point Payload URL to `https://<your-backend-domain>/webhook/github` (or `/api/webhooks/github`), content type `application/json`, matching `GITHUB_WEBHOOK_SECRET`, with `pull_request`, `pull_request_review`, and `pull_request_review_comment` enabled.

---

<div align="center">

**Built by [Atofinite5](https://github.com/Atofinite5) · MIT License**

</div>
