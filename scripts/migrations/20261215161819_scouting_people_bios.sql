-- Bios for the scouting hub's people from outside the WPBL: position, bats, throws and birth year,
-- from WBSC's event rosters (scripts/load-scouting.ts --source wbsc-events). WBSC gives the year
-- only, so it is its own column rather than a made-up date; the page reads age from either.
--
-- The WPBL's own fields win where it has them (scout_all_people coalesces wpbl_players first):
-- the league's roster is checked against its players, a WBSC roster is typed in per event.

alter table public.scout_people
  add column if not exists position text,
  add column if not exists bats text,
  add column if not exists throws text,
  add column if not exists birth_year int check (birth_year between 1940 and 2020);

-- The return type grows a column, which `create or replace` cannot do. The readers that call it are
-- plpgsql, so nothing holds a dependency that the drop would break.
drop function if exists public.scout_all_people();
create function public.scout_all_people()
returns table (id text, name text, country text, wpbl_player_id uuid, bats text, throws text,
               "position" text, birth_date date, birth_year int, rostered boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with ppl as (
    select sp.id, sp.name, sp.country, sp.wpbl_player_id, sp.bats, sp.throws, sp.position, sp.birth_year
    from public.scout_people sp
    union all
    select 'wpbl:' || p.id, p.name, null, p.id, null, null, null, null
    from public.wpbl_players p
    where exists (select 1 from public.wpbl_player_seasons s where s.player_id = p.id::text)
      and not exists (select 1 from public.scout_people sp where sp.id = 'wpbl:' || p.id)
  )
  select ppl.id, coalesce(w.name, ppl.name), ppl.country, ppl.wpbl_player_id,
         coalesce(w.bats, ppl.bats), coalesce(w.throws, ppl.throws), coalesce(w.position, ppl.position),
         w.birth_date, coalesce(extract(year from w.birth_date)::int, ppl.birth_year),
         coalesce(ppl.wpbl_player_id in (select r.player_id from public.scout_rostered_2027() r), false)
  from ppl left join public.wpbl_players w on w.id = ppl.wpbl_player_id
$$;
revoke all on function public.scout_all_people() from public, anon, authenticated;
