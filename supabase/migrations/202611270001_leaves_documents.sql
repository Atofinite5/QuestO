alter table if exists public.leaves
  add column if not exists document_name text,
  add column if not exists document_url text;
