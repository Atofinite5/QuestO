-- QuestO Production Async Outbox + Multi-Device Security & Active Input Telemetry

create table if not exists public.job_outbox (
  id text primary key,
  org_id text not null default '',
  job_type text not null,
  routing_key text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'queued', 'processing', 'retry_scheduled', 'completed', 'failed')),
  idempotency_key text,
  attempts integer not null default 0,
  max_attempts integer not null default 4,
  last_error text not null default '',
  next_retry_at timestamptz,
  worker_id text not null default '',
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create unique index if not exists idx_job_outbox_idempotency
  on public.job_outbox (idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_job_outbox_status_retry
  on public.job_outbox (status, next_retry_at, created_at);

create index if not exists idx_job_outbox_org_created
  on public.job_outbox (org_id, created_at desc);

alter table public.job_outbox enable row level security;

create table if not exists public.user_devices (
  id text primary key,
  device_id text not null,
  email text not null,
  org_id text not null default '',
  device_name text not null default 'Unknown Device',
  device_type text not null default 'desktop',
  os text not null default 'Unknown OS',
  browser text not null default 'Unknown Browser',
  ip_address text not null default '',
  location text not null default '',
  signed_in_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  active_seconds_today integer not null default 0,
  total_active_seconds integer not null default 0,
  active_date text not null default '',
  status text not null default 'active'
    check (status in ('active', 'offline', 'revoked')),
  user_agent text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_devices_email_org
  on public.user_devices (email, org_id, last_active_at desc);

create index if not exists idx_user_devices_org_status
  on public.user_devices (org_id, status, last_active_at desc);

alter table public.user_devices enable row level security;
