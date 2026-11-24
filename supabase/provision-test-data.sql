-- Questo test data provisioning
-- Run this whole file once in the Supabase SQL Editor (project QuestO).
-- Creates the "Questo" company and assigns the 5 test accounts their roles.
-- The test accounts themselves must already exist in Auth (created separately).

with c as (
  insert into public.companies (name, slug)
  values ('Questo', 'questo')
  returning id
)
insert into public.company_memberships (company_id, user_id, role)
select c.id, p.id, r.role::public.questo_role
from c
cross join public.profiles p
join (values
  ('ceo@questo.app', 'CEO'),
  ('cto@questo.app', 'CTO'),
  ('lead@questo.app', 'TEAM_LEAD'),
  ('engineer@questo.app', 'ENGINEER'),
  ('intern@questo.app', 'INTERN')
) as r(email, role) on r.email = p.email;

-- Verification: expect companies = 1, memberships = 5, profiles = 5
select
  (select count(*) from public.companies) as companies,
  (select count(*) from public.company_memberships) as memberships,
  (select count(*) from public.profiles) as profiles;
