create table if not exists public.security_audit_logs (
  id text primary key,
  created_at text not null,
  category text not null default 'SECURITY',
  action text not null,
  severity text not null default 'INFO',
  actor_email text not null default '',
  actor_name text not null default '',
  actor_role text not null default '',
  company_id text not null default '',
  route text not null default '',
  method text not null default '',
  ip_address text not null default '',
  user_agent text not null default '',
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_security_audit_created_at on public.security_audit_logs (created_at desc);
create index if not exists idx_security_audit_category on public.security_audit_logs (category);
create index if not exists idx_security_audit_actor on public.security_audit_logs (actor_email);

alter table public.security_audit_logs enable row level security;
