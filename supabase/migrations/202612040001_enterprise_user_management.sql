-- Questo Enterprise 2.0 — Enterprise User Management & Fine-Grained RBAC
-- Stores provisioned organization users, salted password hashes, position/role metadata,
-- custom permission grants/revokes, and mandatory first-login password rotation state.

create table if not exists public.workspace_users (
  email text primary key,
  org_id text not null default '',
  name text not null,
  position text not null default '',
  department text not null default 'Engineering',
  role text not null default 'ENGINEER',
  permission_grants jsonb not null default '[]'::jsonb,
  permission_revokes jsonb not null default '[]'::jsonb,
  password_hash text not null default '',
  must_change_password boolean not null default true,
  status text not null default 'Invited',
  invited_by text not null default '',
  invited_at text not null default '',
  last_login_at text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists idx_workspace_users_org_id on public.workspace_users (org_id);
create index if not exists idx_workspace_users_status on public.workspace_users (status);

alter table public.workspace_users enable row level security;

create policy "Authenticated users read workspace_users"
  on public.workspace_users for select to authenticated
  using (true);
