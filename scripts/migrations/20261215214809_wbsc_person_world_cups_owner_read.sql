-- wbsc person world cups owner read
-- Created 2026-12-15. Applied by scripts/migrate.mjs.

-- /admin → Rosters picks a draft pool addition's World Cup person from the shelf (20261215213937),
-- for the posts the Instagram watcher could not settle: a name two people share, or a spelling WBSC
-- registered differently. The site owner reads the names; nobody else reads anything.
grant select on table public.wbsc_person_world_cups to authenticated;
drop policy if exists "Owner reads World Cup people" on public.wbsc_person_world_cups;
create policy "Owner reads World Cup people" on public.wbsc_person_world_cups
  for select to authenticated using (public.is_site_owner());
