-- Questo Enterprise 2.0 — Operational Tables Migration
-- Run in Supabase SQL Editor or via psql against db.dtwxgswwykyfhqumrpcu.supabase.co

create table if not exists public.team_members (
  email text primary key,
  name text not null,
  role text not null default 'ENGINEER',
  title text not null default '',
  department text not null default 'Engineering',
  reports_to text not null default '',
  total_xp integer not null default 0,
  level integer not null default 1,
  streak_days integer not null default 0,
  tasks_completed integer not null default 0,
  delivery_reliability integer not null default 90,
  avatar_color text not null default 'from-indigo-500 to-purple-600',
  initials text not null default '',
  joined_at text not null default '',
  status text not null default 'Active'
);

create table if not exists public.standups (
  update_id text primary key,
  timestamp text not null,
  intern_email text not null,
  intern_name text not null,
  done_yesterday text not null default '',
  planned_today text not null default '',
  blockers text not null default 'None',
  has_blocker boolean not null default false,
  sentiment_health text not null default '',
  extracted_risks text not null default 'None',
  xp_awarded integer not null default 20,
  review_status text not null default 'Pending CTO Review',
  cto_feedback text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  task_id text primary key,
  title text not null,
  description text not null default '',
  assignee text not null,
  assignee_email text not null,
  priority text not null default 'P2 - Medium',
  status text not null default 'Backlog',
  xp_bounty integer not null default 30,
  created_at text not null,
  deadline text not null default '',
  completed_at text,
  blocker_details text,
  tags jsonb not null default '[]'::jsonb
);

create table if not exists public.leaves (
  leave_id text primary key,
  employee_email text not null,
  employee_name text not null,
  leave_type text not null,
  start_date text not null,
  end_date text not null,
  days_count integer not null default 1,
  reason text not null default '',
  status text not null default 'Pending',
  approver_email text,
  streak_protected boolean not null default false,
  tasks_rescheduled integer not null default 0,
  submitted_at text not null
);

create table if not exists public.meetings (
  meeting_id text primary key,
  title text not null,
  attendees jsonb not null default '[]'::jsonb,
  meet_link text not null,
  scheduled_at text not null,
  duration integer not null default 30,
  type text not null,
  agenda jsonb not null default '[]'::jsonb,
  created_by text not null,
  status text not null default 'Scheduled'
);

create table if not exists public.applicants (
  app_id text primary key,
  name text not null,
  email text not null,
  role text not null,
  skills text not null default '',
  resume_url text not null default '',
  decision text not null default 'Pending',
  feedback text not null default '',
  timestamp text not null
);

create table if not exists public.organizations (
  id text primary key,
  name text not null,
  slug text not null unique,
  status text not null default 'ACTIVE',
  plan text not null default 'Enterprise 2.0',
  currency text not null default 'USD',
  member_count integer not null default 1,
  ai_tokens_used text not null default '0',
  created_at text not null,
  region text not null default 'us-east-1'
);

-- Enable Row-Level Security (backend service_role bypasses RLS; authenticated read access for app users)
alter table public.team_members enable row level security;
alter table public.standups enable row level security;
alter table public.tasks enable row level security;
alter table public.leaves enable row level security;
alter table public.meetings enable row level security;
alter table public.applicants enable row level security;
alter table public.organizations enable row level security;

create policy "Authenticated users read team_members" on public.team_members for select to authenticated using (true);
create policy "Authenticated users read standups" on public.standups for select to authenticated using (true);
create policy "Authenticated users read tasks" on public.tasks for select to authenticated using (true);
create policy "Authenticated users read leaves" on public.leaves for select to authenticated using (true);
create policy "Authenticated users read meetings" on public.meetings for select to authenticated using (true);
create policy "Authenticated users read applicants" on public.applicants for select to authenticated using (true);
create policy "Authenticated users read organizations" on public.organizations for select to authenticated using (true);
