-- Add dedicated GitHub URL and structured Other Links metadata to applicants
alter table if exists public.applicants
  add column if not exists github_url text not null default '',
  add column if not exists other_links jsonb not null default '[]'::jsonb;
