-- QuestO GitHub Webhook & Engineering Flow Telemetry Tables
CREATE TABLE IF NOT EXISTS public.github_pull_requests (
  id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  author_login TEXT NOT NULL,
  linked_task_id TEXT,
  state TEXT NOT NULL,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  changed_files INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL,
  first_reviewed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  merged_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  time_to_first_review_hours NUMERIC(8, 2),
  cycle_time_hours NUMERIC(8, 2),
  reviewers JSONB NOT NULL DEFAULT '[]'::jsonb,
  checks_conclusion TEXT DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS public.github_webhook_deliveries (
  delivery_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  repo TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_github_prs_linked_task ON public.github_pull_requests (linked_task_id);
CREATE INDEX IF NOT EXISTS idx_github_prs_author ON public.github_pull_requests (author_login);
