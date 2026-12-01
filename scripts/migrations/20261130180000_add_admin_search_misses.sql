-- /admin's weekly misses digest: what the search box offered nothing for, week by week.
--
-- `admin_search_log` already lists the text that found nothing, but as one pile over the window,
-- capped at 60 and ranked by browsers. From April the season brings stat questions, and the next
-- readers should be picked from what readers typed that week, not guessed in winter
-- (ROADMAP-WPBL, "Search: ready for the 2027 season", item 7). That needs the misses split by week,
-- and each phrasing's first week ever, so a question asked for the first time stands out from one
-- that has missed every week since October. The grouping of phrasings ("Whitmore first hr" and
-- "Sato first hr" are one question) happens in the browser, which has the roster and the parsers.
--
-- Reads the same two places `admin_search_log` does, and only them: the close that keeps `q`
-- (`command_palette_dismissed`, both sections, since Oct 14, 2026) and `wpbl_searched` before it.
-- Leaves out the owner's browsers the same way, since the owner is about half of every search.

create or replace function public.admin_search_misses(
  weeks_back  int     default 8,
  tz          text    default 'UTC',
  exclude_me  boolean default true,
  me_sessions text[]  default '{}',
  sect        text    default 'all'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  zone      text := public.admin_safe_tz(tz);
  me        uuid := auth.uid();
  mine      text[];
  win_start timestamptz;
  payload   jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_search_misses: not authorized' using errcode = '42501';
  end if;

  weeks_back := least(greatest(coalesce(weeks_back, 8), 1), 52);
  -- Weeks start on Monday in the caller's zone, so "this week" is the week the owner sees.
  win_start := ((date_trunc('week', now() at time zone zone) - make_interval(weeks => weeks_back - 1))::timestamp) at time zone zone;

  select coalesce(array_agg(distinct s), '{}') into mine from (
    select session_id as s from public.events where user_id = me
    union select unnest(coalesce(me_sessions, '{}'))
  ) x where s is not null and s <> 'no-storage';

  with every_miss as (
    select coalesce(ev.props->>'section', 'wpbl') as section,
           lower(trim(ev.props->>'q')) as q,
           ev.session_id, ev.created_at
    from public.events ev
    where ev.event in ('command_palette_dismissed', 'wpbl_searched')
      and coalesce(trim(ev.props->>'q'), '') <> ''
      and not (exclude_me and ev.session_id = any(mine))
      and (coalesce(sect, 'all') = 'all' or coalesce(ev.props->>'section', 'wpbl') = sect)
  ),
  -- The first week a phrasing missed, over all time, so the window's own first week is not "new"
  -- for text that has been missing since October.
  first_seen as (
    select section, q, min(created_at) as first_at from every_miss group by section, q
  )
  select jsonb_build_object(
    'excluded_browsers', case when exclude_me then coalesce(array_length(mine, 1), 0) else 0 end,
    'weeks', (
      select coalesce(jsonb_agg(to_char(w, 'YYYY-MM-DD') order by w desc), '[]'::jsonb)
      from generate_series(date_trunc('week', win_start at time zone zone), date_trunc('week', now() at time zone zone), interval '1 week') w
    ),
    'misses', coalesce((
      select jsonb_agg(x order by x->>'week' desc, (x->>'browsers')::int desc) from (
        select jsonb_build_object(
          'week', to_char(date_trunc('week', m.created_at at time zone zone), 'YYYY-MM-DD'),
          'section', m.section, 'q', m.q,
          -- Once per browser per day, as `admin_search_log` counts: one reader retyping is one miss.
          'events', count(distinct (m.session_id, (m.created_at at time zone zone)::date)),
          'browsers', count(distinct m.session_id) filter (where m.session_id <> 'no-storage'),
          'last_at', max(m.created_at),
          'first_at', f.first_at
        ) as x
        from every_miss m join first_seen f using (section, q)
        where m.created_at >= win_start
        group by date_trunc('week', m.created_at at time zone zone), m.section, m.q, f.first_at
        order by date_trunc('week', m.created_at at time zone zone) desc, count(distinct m.session_id) desc
        limit 2000
      ) s
    ), '[]'::jsonb)
  ) into payload;

  return payload;
end;
$$;

revoke all    on function public.admin_search_misses(int, text, boolean, text[], text) from public;
revoke all    on function public.admin_search_misses(int, text, boolean, text[], text) from anon;
grant execute on function public.admin_search_misses(int, text, boolean, text[], text) to authenticated;
