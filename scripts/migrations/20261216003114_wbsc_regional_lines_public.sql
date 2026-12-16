-- wbsc regional lines public
-- Created 2026-12-16. Applied by scripts/migrate.mjs.

-- The National team table on WPBL player pages: each rostered player's regional national-team
-- events (Americas, Asia, Europe), as a draft pool addition's already show (20261215233620).
--
-- A COPY, NOT A VIEW. The lines are the scouting hub's (`scout_lines`), which only a scout reads, and
-- the public page must keep working with the hub's tables emptied. `refresh_wbsc_regional_lines()`
-- rebuilds this table from them; scripts/load-scouting.ts calls it in the transaction of every load,
-- so the copy is never older than the hub. The hub joined each WPBL player to their regional lines
-- by exact name and country (`scout_people.wpbl_player_id`, docs/SCOUTING_HUB.md).
--
-- EVERY READER SEES THE SAME ROWS, so it is on the edge cache's list (src/lib/edgeTables.ts).
-- On a "no" from WBSC: `delete from public.wbsc_regional_lines` and purge the edge cache, beside
-- nulling `wpbl_draft_pool_additions.regional`.

create table if not exists public.wbsc_regional_lines (
  wpbl_player_id uuid primary key,
  -- InternationalEvent[] with no games (src/intl/wbsc/international.ts), oldest first.
  events jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.wbsc_regional_lines enable row level security;
drop policy if exists "Everyone reads regional lines" on public.wbsc_regional_lines;
create policy "Everyone reads regional lines" on public.wbsc_regional_lines
  for select to anon, authenticated using (true);
grant select on table public.wbsc_regional_lines to anon, authenticated;
revoke insert, update, delete, truncate on table public.wbsc_regional_lines from anon, authenticated;

-- One hub person per WPBL player is the hub's own rule; should two ever name the same player, the
-- lower id wins rather than the refresh failing on the primary key.
create or replace function public.refresh_wbsc_regional_lines()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.wbsc_regional_lines where true;
  insert into public.wbsc_regional_lines (wpbl_player_id, events)
  select distinct on (p.wpbl_player_id) p.wpbl_player_id, public.wpbl_pool_regional_events(p.id)
  from public.scout_people p
  where p.wpbl_player_id is not null
    and exists (select 1 from public.scout_lines l
      where l.person_id = p.id and l.source in ('wbsc-americas', 'wbsc-asia', 'wbsc-europe'))
  order by p.wpbl_player_id, p.id;
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function public.refresh_wbsc_regional_lines() from public, anon, authenticated;

select public.refresh_wbsc_regional_lines();
