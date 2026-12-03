-- Questo Enterprise 2.0 — AWS-Style Governing Org & Multi-Tenant Data Isolation
-- Adds org_id scoping across operational tables and parent hierarchy metadata on organizations.

alter table public.team_members
  add column if not exists org_id text not null default '';

alter table public.standups
  add column if not exists org_id text not null default '';

alter table public.tasks
  add column if not exists org_id text not null default '';

alter table public.leaves
  add column if not exists org_id text not null default '';

alter table public.meetings
  add column if not exists org_id text not null default '';

alter table public.applicants
  add column if not exists org_id text not null default '';

alter table public.organizations
  add column if not exists parent_org_id text not null default 'questo-global-platform',
  add column if not exists root_admin_email text not null default '';

create index if not exists idx_team_members_org_id on public.team_members (org_id);
create index if not exists idx_standups_org_id on public.standups (org_id);
create index if not exists idx_tasks_org_id on public.tasks (org_id);
create index if not exists idx_leaves_org_id on public.leaves (org_id);
create index if not exists idx_meetings_org_id on public.meetings (org_id);
create index if not exists idx_applicants_org_id on public.applicants (org_id);
create index if not exists idx_organizations_parent_org_id on public.organizations (parent_org_id);
