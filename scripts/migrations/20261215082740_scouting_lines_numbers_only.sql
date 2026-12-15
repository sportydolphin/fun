-- The scouting list came back at 1.07 MB, nearly all of it the WPBL seasons' nested objects (the
-- pitch mix, situational splits, batted-ball counts) that no scouting column reads. Lines now
-- carry only their top-level numbers, and the list leaves out each line's event name, level and
-- link, which only a player's own page shows. A player's page still gets everything.

create or replace function public.scout_numbers(j jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(j) as e(k, v) where jsonb_typeof(v) = 'number')
  end
$$;

create or replace function public.scout_prospects(p_include_rostered boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log('list', case when p_include_rostered then 'with rostered' end) then
    return jsonb_build_object('denied', true);
  end if;
  return (
    with p as (select * from public.scout_all_people() where p_include_rostered or not rostered)
    select jsonb_build_object(
      'people', (select coalesce(jsonb_agg(to_jsonb(p) order by p.name), '[]'::jsonb) from p),
      'lines', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'person_id', l.person_id, 'source', l.source, 'season', l.season, 'team', l.team,
          'batting', public.scout_numbers(l.batting), 'pitching', public.scout_numbers(l.pitching)
        )), '[]'::jsonb)
        from public.scout_all_lines() l where l.person_id in (select id from p)
      )
    )
  );
end
$$;
revoke all on function public.scout_prospects(boolean) from public;
grant execute on function public.scout_prospects(boolean) to anon, authenticated;

create or replace function public.scout_player(p_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log('player', p_id) then
    return jsonb_build_object('denied', true);
  end if;
  return jsonb_build_object(
    'person', (select to_jsonb(p) from public.scout_all_people() p where p.id = p_id),
    'lines', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'person_id', l.person_id, 'source', l.source, 'event_key', l.event_key, 'season', l.season,
        'event', l.event, 'team', l.team, 'level', l.level, 'url', l.url,
        'batting', public.scout_numbers(l.batting), 'pitching', public.scout_numbers(l.pitching)
      ) order by l.season desc, l.event), '[]'::jsonb)
      from public.scout_all_lines() l where l.person_id = p_id
    )
  );
end
$$;
revoke all on function public.scout_player(text) from public;
grant execute on function public.scout_player(text) to anon, authenticated;
