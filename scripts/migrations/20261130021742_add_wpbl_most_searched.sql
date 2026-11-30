-- The empty search box's "Most searched": the WPBL players readers picked from search results.
-- Created 2026-11-30. Applied by scripts/migrate.mjs.
--
-- Readers use the box to find a player by name: over the 45 days to Nov 29, 2026, 86 of 116 picks
-- by browsers other than the owner's were a player or club found by name, and the 27 example rows
-- got 4. So the empty box leads with the players other readers looked up.
--
-- Called by every visitor, signed in or not, so it is security definer over `events` (which the
-- browser cannot read) and returns aggregates only: a player id and how many browsers picked them.
-- Never a browser, a user or a typed query. A player counts only once at least two browsers picked
-- them, so no row says what one reader looked up. The owner's browsers are left out the way
-- admin_search_log leaves them out (every session ever signed in as the owner), or the list would
-- be the owner's own habits: they are about half of every search event.
--
-- Picks from Recent are not searches, so only `source = 'result'` counts.

create or replace function public.wpbl_most_searched(days_back int default 30, lim int default 3)
returns table (player_id text, browsers int)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select distinct ev.session_id
    from public.events ev
    join auth.users u on u.id = ev.user_id
    where u.email = 'snichols246@gmail.com' and ev.session_id is not null
  )
  select ev.props->>'id' as player_id, count(distinct ev.session_id)::int as browsers
  from public.events ev
  where ev.event = 'wpbl_search_picked'
    and ev.props->>'type' = 'player'
    and ev.props->>'source' = 'result'
    and ev.created_at >= now() - make_interval(days => least(greatest(coalesce(days_back, 30), 1), 90))
    and ev.session_id is not null and ev.session_id <> 'no-storage'
    and not exists (select 1 from mine m where m.session_id = ev.session_id)
  group by 1
  having count(distinct ev.session_id) >= 2
  order by 2 desc, max(ev.created_at) desc
  limit least(greatest(coalesce(lim, 3), 1), 10)
$$;

-- Meant for the public: the anon key calls it from the search box.
grant execute on function public.wpbl_most_searched(int, int) to anon, authenticated;
