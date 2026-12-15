-- Japan's women's cups in the scouting hub (scripts/load-scouting.ts --source japan), from
-- Omyutech. Its people are keyed `omyu:<birthday>-<kanji name>`, so the id check takes the prefix,
-- and Omyutech gives a full birthday where WBSC gives a year, so the date gets its own column.

alter table public.scout_people drop constraint if exists scout_people_id_check;
alter table public.scout_people add constraint scout_people_id_check check (id ~ '^(wpbl|wbsc|omyu):');
alter table public.scout_people add column if not exists birth_date date;

-- The WPBL's own fields still win where it has them; then a stored date, then a stored year.
create or replace function public.scout_all_people()
returns table (id text, name text, country text, wpbl_player_id uuid, bats text, throws text,
               "position" text, birth_date date, birth_year int, rostered boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with ppl as (
    select sp.id, sp.name, sp.country, sp.wpbl_player_id, sp.bats, sp.throws, sp.position, sp.birth_date, sp.birth_year
    from public.scout_people sp
    union all
    select 'wpbl:' || p.id, p.name, null, p.id, null, null, null, null, null
    from public.wpbl_players p
    where exists (select 1 from public.wpbl_player_seasons s where s.player_id = p.id::text)
      and not exists (select 1 from public.scout_people sp where sp.id = 'wpbl:' || p.id)
  )
  select ppl.id, coalesce(w.name, ppl.name), ppl.country, ppl.wpbl_player_id,
         coalesce(w.bats, ppl.bats), coalesce(w.throws, ppl.throws), coalesce(w.position, ppl.position),
         coalesce(w.birth_date, ppl.birth_date),
         coalesce(extract(year from w.birth_date)::int, extract(year from ppl.birth_date)::int, ppl.birth_year),
         coalesce(ppl.wpbl_player_id in (select r.player_id from public.scout_rostered_2027() r), false)
  from ppl left join public.wpbl_players w on w.id = ppl.wpbl_player_id
$$;
revoke all on function public.scout_all_people() from public, anon, authenticated;
