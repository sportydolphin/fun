-- draft pool national team
-- Created 2026-12-15. Applied by scripts/migrate.mjs.

-- A draft pool addition's regional national-team events (Americas, Asia, Europe), beside the World
-- Cups the row already copies. The lines are the scouting hub's (`scout_lines`, sources
-- wbsc-americas, wbsc-asia, wbsc-europe; scripts/load-scouting.ts), which nobody but a scout reads.
-- So, as with world_cup, the row holds a COPY, made by a trigger, and the public page reads only the
-- row: the site works the same with the hub's tables emptied, and a reload of the hub re-copies them
-- (load-scouting.ts touches the rows before it commits).
--
-- Venezuela's domestic events stay out: they are between states, not national teams.

alter table public.wpbl_draft_pool_additions
  -- The hub person (scout_people.id) whose lines are copied, or null for none. A World Cup id
  -- (wbsc_person_id) is per person on WBSC's main site; the regional sites number players per event,
  -- so the hub's own id is the only key that spans them.
  add column if not exists scout_person_id text,
  -- InternationalEvent[] (src/intl/wbsc/international.ts) with no games, or null when none.
  add column if not exists regional jsonb;

-- The hub's lines as InternationalEvents, oldest first. The regional box scores carry no total
-- bases, wild pitches, balks or strikes: tb is counted from the hits, and the rest are what no table
-- on the page shows (wp and bk as 0, strikes as unknown).
create or replace function public.wpbl_pool_regional_events(p_person text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
      'event_key', l.event_key, 'event', l.event, 'year', l.season, 'team_id', coalesce(l.team, ''),
      'wbsc_name', p.name, 'wbsc_id', p.id, 'url', coalesce(l.url, ''),
      'batting', case when l.batting is null then null else
        jsonb_build_object('tb', coalesce((l.batting->>'h')::int, 0) + coalesce((l.batting->>'doubles')::int, 0)
          + 2 * coalesce((l.batting->>'triples')::int, 0) + 3 * coalesce((l.batting->>'hr')::int, 0)) || l.batting end,
      'pitching', case when l.pitching is null then null else
        jsonb_build_object('wp', 0, 'bk', 0, 'pitches', null, 'strikes', null) || l.pitching end,
      'games', '[]'::jsonb
    ) order by l.season, l.event_key)
  from public.scout_lines l
  join public.scout_people p on p.id = l.person_id
  where l.person_id = p_person and l.source in ('wbsc-americas', 'wbsc-asia', 'wbsc-europe')
$$;
revoke all on function public.wpbl_pool_regional_events(text) from public, anon, authenticated;

-- The World Cup copy, plus the regional one. On INSERT a row with no hub person takes the one hub
-- person with regional lines under that exact name (and country, when both are known), as the
-- Instagram watcher's World Cup match does; a name two people share links nobody. Only on insert: an
-- update that clears the person is the owner saying "nobody", and must not be matched straight back.
create or replace function public.wpbl_pool_fill_world_cup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  shelf public.wbsc_person_world_cups;
  found text[];
begin
  if new.wbsc_person_id is null then
    new.world_cup := null;
  else
    select * into shelf from public.wbsc_person_world_cups where person_id = new.wbsc_person_id;
    new.world_cup := shelf.events;
    new.country := coalesce(new.country, shelf.country);
  end if;

  if tg_op = 'INSERT' and new.scout_person_id is null then
    select array_agg(distinct p.id) into found
    from public.scout_people p
    where lower(btrim(p.name)) = lower(btrim(new.name))
      and (new.country is null or p.country is null or p.country = new.country)
      and exists (select 1 from public.scout_lines l
        where l.person_id = p.id and l.source in ('wbsc-americas', 'wbsc-asia', 'wbsc-europe'));
    if cardinality(found) = 1 then new.scout_person_id := found[1]; end if;
  end if;

  new.regional := case when new.scout_person_id is null then null
    else public.wpbl_pool_regional_events(new.scout_person_id) end;
  if new.scout_person_id is not null then
    new.country := coalesce(new.country, (select p.country from public.scout_people p where p.id = new.scout_person_id));
  end if;
  return new;
end;
$$;
revoke all on function public.wpbl_pool_fill_world_cup() from public, anon, authenticated;

drop trigger if exists wpbl_pool_fill_world_cup on public.wpbl_draft_pool_additions;
create trigger wpbl_pool_fill_world_cup
  before insert or update of wbsc_person_id, scout_person_id on public.wpbl_draft_pool_additions
  for each row execute function public.wpbl_pool_fill_world_cup();

-- /admin → Rosters picks the hub person by hand from everyone with a regional line. Owner only: the
-- names are the hub's, which the public does not read.
create or replace function public.admin_pool_regional_people()
returns table (id text, name text, country text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, p.country from public.scout_people p
  where public.is_site_owner()
    and exists (select 1 from public.scout_lines l
      where l.person_id = p.id and l.source in ('wbsc-americas', 'wbsc-asia', 'wbsc-europe'))
  order by p.name
$$;
revoke all on function public.admin_pool_regional_people() from public, anon;
grant execute on function public.admin_pool_regional_people() to authenticated;

-- The rows already held, matched as an insert would match them. Setting the column fires the copy.
update public.wpbl_draft_pool_additions a set scout_person_id = (
  select min(p.id) from public.scout_people p
  where lower(btrim(p.name)) = lower(btrim(a.name))
    and (a.country is null or p.country is null or p.country = a.country)
    and exists (select 1 from public.scout_lines l
      where l.person_id = p.id and l.source in ('wbsc-americas', 'wbsc-asia', 'wbsc-europe'))
  having count(distinct p.id) = 1
)
where a.scout_person_id is null;
