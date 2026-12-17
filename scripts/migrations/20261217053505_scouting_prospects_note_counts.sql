-- scouting prospects note counts
-- Created 2026-12-17. Applied by scripts/migrate.mjs.
--
-- The list on /scouting marks a player who has notes, so a member sees which players others have
-- written on without opening each one. scout_prospects now sends `notes`: the count of live notes
-- per person id, counted where scout_notes_of() would show them (a note on an Omyutech player
-- since matched counts on the person they were matched to). Only counts: the bodies still come
-- with the player, through scout_player, which logs the read.
-- The client reads `notes` as optional, so the page works on either side of this migration.

create or replace function public.scout_prospects(p_include_rostered boolean default false)
returns jsonb
language plpgsql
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
          -- The keys battingOf / pitchingOf sum (src/scouting/lines.ts); keep the two lists alike.
          'batting', public.scout_list_numbers(l.batting,
            array['g','pa','ab','h','doubles','triples','hr','bb','hbp','sf','sh','so','sb','cs','r','rbi']),
          'pitching', public.scout_list_numbers(l.pitching,
            array['g','gs','outs','h','r','er','bb','hbp','so','hr','bf'])
        )), '[]'::jsonb)
        from public.scout_all_lines() l where l.person_id in (select id from p)
      ),
      'notes', (
        select coalesce(jsonb_object_agg(c.person_id, c.n), '{}'::jsonb)
        from (
          select coalesce(j.to_id, n.person_id) as person_id, count(*) as n
          from public.scout_notes n
          left join public.scout_matched() j on j.from_id = n.person_id
          where n.deleted_at is null
          group by 1
        ) c
        where c.person_id in (select id from p)
      )
    )
  );
end
$$;
