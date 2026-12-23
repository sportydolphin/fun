-- /admin leaves the owner's own browsers out of every event count (Dec 22, 2026).
--
-- Over 30 days the owner was 14% of all events, 40% of the WPBL searches and 44% of the search box
-- opens, and only the Search tab could leave them out. Every RPC that reads `events` for a count now
-- takes `exclude_me` and `me_sessions`, as `admin_search_log` does, and reads through
-- `admin_visible_events`. Three reads stay on the raw table on purpose: "since when" dates
-- (`first_event`, `history_from`, `since`), because they describe the table and not a reader, and
-- the briefing's error screens, because an error the owner hit is still an error.
--
-- The default is false, so the page deployed before this one keeps its old numbers until it reloads.
-- Each function is DROPPED first: a new parameter list makes a second overload, and PostgREST refuses
-- a call that two overloads could answer. The drop loses the grants, so each is set again below.
--
-- `admin_briefing` also gains `week`: the last seven whole days against the seven before them. The
-- range tiles end with a partial today, which reads low against a full week. Otherwise the bodies
-- are the live ones, unchanged. `admin_daily_trend` reads a rollup with no browser ids in it, so it
-- cannot leave anyone out.

create or replace function public.admin_visible_events(exclude_me boolean, me_sessions text[])
returns setof public.events
language sql stable as $$
  -- NO `set search_path` here, on purpose: a function with a SET clause is never inlined, and this
  -- one must be, or every caller materializes all 90 days of rows and loses the indexes
  -- (admin_traffic_sources went past a 20s timeout). Every name below is qualified, and the only
  -- callers run with an empty search_path.
  -- One array for the whole scan (an uncorrelated subquery runs once), not a lookup per row.
  select e.* from public.events e
  where not coalesce(exclude_me, false)
     or e.session_id <> all (array(
          select o.session_id from public.events o
          where o.user_id = auth.uid() and o.session_id <> 'no-storage'
          union
          select s from unnest(coalesce(me_sessions, '{}')) s where s is not null and s <> 'no-storage'
        ))
$$;
-- Only the definer functions below call it, as their owner.
revoke all on function public.admin_visible_events(boolean, text[]) from public, anon, authenticated;

drop function public.admin_analytics_overview(integer, text, text);
CREATE OR REPLACE FUNCTION public.admin_analytics_overview(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, league text DEFAULT 'all'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone       text := public.admin_safe_tz(tz);
  today_l    date;
  start_l    date;
  prev_l     date;
  win_start  timestamptz;
  win_end    timestamptz;
  prev_start timestamptz;
  result     jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_analytics_overview: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);

  today_l    := (now() at time zone zone)::date;
  start_l    := today_l - (days_back - 1);
  prev_l     := start_l - days_back;
  win_start  := (start_l::timestamp)          at time zone zone;
  win_end    := ((today_l + 1)::timestamp)    at time zone zone;
  prev_start := (prev_l::timestamp)           at time zone zone;

  with ev as (
    select
      ((created_at at time zone zone)::date) as day,
      created_at, session_id, user_id
    from public.admin_visible_events(exclude_me, me_sessions)
    where created_at >= prev_start and created_at < win_end
      and (league = 'all' or public.admin_event_league(props, path) = league)
  ),
  cur as (select * from ev where created_at >= win_start),
  prv as (select * from ev where created_at <  win_start),
  days as (
    select generate_series(start_l, today_l, interval '1 day')::date as day
  ),
  by_day as (
    select day,
           count(*)                                                       as events,
           count(distinct session_id) filter (where session_id <> 'no-storage') as browsers,
           count(distinct user_id)                                        as users
    from cur group by day
  )
  select jsonb_build_object(
    'tz',        zone,
    'days_back', days_back,
    'league',    league,
    -- Lets the UI label an over-long range honestly instead of drawing empty days
    -- before the table existed.
    'first_event', (select min(created_at at time zone zone)::date from public.events),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date',     d.day,
        'events',   coalesce(b.events,   0),
        'browsers', coalesce(b.browsers, 0),
        'users',    coalesce(b.users,    0)
      ) order by d.day)
      from days d left join by_day b on b.day = d.day
    ), '[]'::jsonb),
    'totals', (
      select jsonb_build_object(
        'events',   count(*),
        'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
        'users',    count(distinct user_id),
        'signed_in_browsers', count(distinct session_id)
                                filter (where user_id is not null and session_id <> 'no-storage')
      ) from cur
    ),
    'prev', (
      select jsonb_build_object(
        'events',   count(*),
        'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
        'users',    count(distinct user_id),
        'signed_in_browsers', count(distinct session_id)
                                filter (where user_id is not null and session_id <> 'no-storage')
      ) from prv
    ),
    -- Fixed windows, deliberately NOT scoped to the range chip: the "is anyone here right
    -- now" read, which should say the same thing whichever range is selected. Hence its own
    -- scan rather than a filter over `cur`: on a 7-day range `cur` has no month to count.
    'active', (
      select jsonb_build_object(
        'today', count(distinct session_id) filter (where day  = today_l),
        'week',  count(distinct session_id) filter (where day >  today_l - 7),
        'month', count(distinct session_id) filter (where day >  today_l - 30)
      )
      from (
        select ((created_at at time zone zone)::date) as day, session_id
        from public.admin_visible_events(exclude_me, me_sessions)
        where created_at >= ((today_l - 29)::timestamp at time zone zone)
          and session_id <> 'no-storage'
          and (league = 'all' or public.admin_event_league(props, path) = league)
      ) a
    )
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_analytics_overview(integer, text, text, boolean, text[]) from public, anon;
grant execute on function public.admin_analytics_overview(integer, text, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_audience(integer, text, text, text[]);
CREATE OR REPLACE FUNCTION public.admin_audience(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, league text DEFAULT 'all'::text, passive text[] DEFAULT '{}'::text[], exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone    text := public.admin_safe_tz(tz);
  today_l date;
  start_l date;
  prev_l  date;
  history date;
  result  jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_audience: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  league    := coalesce(league, 'all');
  today_l   := (now() at time zone zone)::date;
  start_l   := today_l - (days_back - 1);
  prev_l    := start_l - days_back;

  -- Raw rows are kept 90 days, so "first seen" can only mean first seen since this date. A
  -- browser that last came in August reads as new when it returns; the client says so.
  select (min(created_at) at time zone zone)::date into history from public.events;

  -- One row per browser per day is all any of this needs, and it is a fraction of the raw rows.
  with sd as materialized (
    select session_id, (created_at at time zone zone)::date as day,
           bool_or(public.admin_event_engaged(event, props, passive)) as engaged
    from public.admin_visible_events(exclude_me, me_sessions)
    where session_id <> 'no-storage'
      and (league = 'all' or public.admin_event_league(props, path) = league)
    group by 1, 2
  ),
  firsts as (select session_id, min(day) as first_day from sd group by session_id),
  win as (
    select sd.session_id,
           case when sd.day >= start_l then 'cur' else 'prev' end as w,
           bool_or(sd.engaged) as engaged,
           min(f.first_day) as first_day
    from sd join firsts f using (session_id)
    where sd.day >= prev_l and sd.day <= today_l
    group by 1, 2
  ),
  -- A cohort is the browsers first seen in one week (Monday start). It is complete once its last
  -- day has had its full 7 days to come back in, and it is left out within two weeks of the
  -- history line, where "first seen" is mostly "first seen since the rows began".
  cohort as (
    select f.session_id, date_trunc('week', f.first_day)::date as wk,
           bool_or(sd.day > f.first_day and sd.day <= f.first_day + 7) as back,
           bool_or(sd.day = f.first_day and sd.engaged) as engaged
    from firsts f join sd using (session_id)
    where f.first_day >= history + 14
      and date_trunc('week', f.first_day)::date + 13 < today_l
      and date_trunc('week', f.first_day)::date >= today_l - 13 - 7 * 8
    group by 1, 2
  )
  select jsonb_build_object(
    'tz', zone,
    'history_from', history,
    'totals', (
      select jsonb_build_object(
        'browsers', count(*),
        'new',      count(*) filter (where first_day >= start_l),
        'engaged',  count(*) filter (where engaged)
      ) from win where w = 'cur'
    ),
    'prev', (
      select jsonb_build_object(
        'browsers', count(*),
        'new',      count(*) filter (where first_day >= prev_l),
        'engaged',  count(*) filter (where engaged)
      ) from win where w = 'prev'
    ),
    'cohorts', coalesce((
      select jsonb_agg(jsonb_build_object('week', wk, 'new', n, 'back', b, 'engaged', e) order by wk)
      from (
        select wk, count(*) as n, count(*) filter (where back) as b, count(*) filter (where engaged) as e
        from cohort group by wk
      ) c
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_audience(integer, text, text, text[], boolean, text[]) from public, anon;
grant execute on function public.admin_audience(integer, text, text, text[], boolean, text[]) to authenticated, service_role;

drop function public.admin_briefing(text, text[], text);
CREATE OR REPLACE FUNCTION public.admin_briefing(tz text DEFAULT 'UTC'::text, passive text[] DEFAULT '{}'::text[], build text DEFAULT NULL::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  today_l   date;
  day_start timestamptz;
  elapsed   interval;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_briefing: not authorized' using errcode = '42501';
  end if;

  today_l   := (now() at time zone zone)::date;
  day_start := today_l::timestamp at time zone zone;
  elapsed   := now() - day_start;

  with recent as materialized (
    select session_id, created_at, event, props
    from public.admin_visible_events(exclude_me, me_sessions)
    where created_at >= ((today_l - 7)::timestamp at time zone zone)
      and session_id <> 'no-storage'
  ),
  today as (select * from recent where created_at >= day_start),
  sessions as (
    select session_id, bool_or(public.admin_event_engaged(event, props, passive)) as engaged
    from today group by session_id
  ),
  -- One scan of the older rows for the whole day's browsers, not a lookup per browser: there is
  -- no index on session_id, and a correlated probe would read the table once per visitor.
  seen_before as (
    select distinct session_id from public.admin_visible_events(exclude_me, me_sessions)
    where created_at < day_start and session_id in (select session_id from sessions)
  ),
  -- The same stretch of each of the last seven days (midnight to this clock time), so a morning
  -- read is compared with mornings rather than with whole days, which would read low until night.
  pace as (
    select k, count(distinct r.session_id) as browsers
    from generate_series(1, 7) k
    left join recent r
      on r.created_at >= ((today_l - k)::timestamp at time zone zone)
     and r.created_at <  ((today_l - k)::timestamp at time zone zone) + elapsed
    group by k
  ),
  -- The last seven whole days (0) and the seven before them (1).
  weeks as (
    select w, count(distinct session_id) as browsers
    from (
      select session_id, (today_l - 1 - (created_at at time zone zone)::date) / 7 as w
      from public.admin_visible_events(exclude_me, me_sessions)
      where created_at >= ((today_l - 14)::timestamp at time zone zone)
        and created_at < day_start
        and session_id <> 'no-storage'
    ) x group by w
  ),
  errs as (
    select session_id, created_at, props from public.events
    where event = 'app_error' and created_at >= day_start
  ),
  landed as (
    select nullif(props->>'ref', '') as ref, nullif(props->>'utm', '') as utm,
           coalesce((props->>'app')::boolean, false) as app, session_id
    from today where event = 'landed'
  )
  select jsonb_build_object(
    'tz', zone,
    'date', today_l,
    'browsers', (select count(*) from sessions),
    'new',      (select count(*) from sessions s where not exists (select 1 from seen_before b where b.session_id = s.session_id)),
    'engaged',  (select count(*) from sessions where engaged),
    'events',   (select count(*) from today),
    'pace', jsonb_build_object(
      'median', (select percentile_cont(0.5) within group (order by browsers) from pace),
      'days',   (select jsonb_agg(browsers order by k) from pace)
    ),
    'week', jsonb_build_object(
      'from',     today_l - 7,
      'to',       today_l - 1,
      'browsers', coalesce((select browsers from weeks where w = 0), 0),
      'prev',     coalesce((select browsers from weeks where w = 1), 0)
    ),
    'errors', jsonb_build_object(
      'today',          (select count(*) from errs),
      'today_browsers', (select count(distinct session_id) from errs),
      'last_message',   (select props->>'message' from errs order by created_at desc limit 1),
      'build',          build,
      'on_build',       case when build is null then null else
                          (select count(*) from public.events where event = 'app_error' and props->>'build' = build) end
    ),
    'sources', coalesce((
      select jsonb_agg(x order by x.browsers desc)
      from (
        select ref, utm, app, count(distinct session_id) as browsers
        from landed group by ref, utm, app
        order by browsers desc limit 6
      ) x
    ), '[]'::jsonb),
    'sources_since', (select min(created_at at time zone zone)::date from public.events where event = 'landed')
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_briefing(text, text[], text, boolean, text[]) from public, anon;
grant execute on function public.admin_briefing(text, text[], text, boolean, text[]) to authenticated, service_role;

drop function public.admin_event_counts(integer, text, text);
CREATE OR REPLACE FUNCTION public.admin_event_counts(days_back integer DEFAULT 30, league text DEFAULT 'all'::text, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone       text := public.admin_safe_tz(tz);
  today_l    date;
  win_start  timestamptz;
  win_end    timestamptz;
  prev_start timestamptz;
  result     jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_event_counts: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  today_l    := (now() at time zone zone)::date;
  win_start  := ((today_l - (days_back - 1))::timestamp) at time zone zone;
  win_end    := ((today_l + 1)::timestamp)               at time zone zone;
  prev_start := ((today_l - (2 * days_back - 1))::timestamp) at time zone zone;

  with ev as (
    select event, created_at, session_id, user_id
    from public.admin_visible_events(exclude_me, me_sessions)
    where created_at >= prev_start and created_at < win_end
      and (league = 'all' or public.admin_event_league(props, path) = league)
  ),
  cur as (
    select event,
           count(*)                                                       as events,
           count(distinct session_id) filter (where session_id <> 'no-storage') as browsers,
           count(distinct user_id)                                        as users
    from ev where created_at >= win_start group by event
  ),
  prv as (
    select event,
           count(*)                                                       as events,
           count(distinct session_id) filter (where session_id <> 'no-storage') as browsers
    from ev where created_at < win_start group by event
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'event',         coalesce(c.event, p.event),
    'events',        coalesce(c.events,   0),
    'browsers',      coalesce(c.browsers, 0),
    'users',         coalesce(c.users,    0),
    'prev_events',   coalesce(p.events,   0),
    'prev_browsers', coalesce(p.browsers, 0)
  ) order by coalesce(c.events, 0) desc, coalesce(c.event, p.event)), '[]'::jsonb)
  into result
  from cur c full outer join prv p on p.event = c.event;

  return result;
end;
$function$;
revoke all on function public.admin_event_counts(integer, text, text, boolean, text[]) from public, anon;
grant execute on function public.admin_event_counts(integer, text, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_home_funnels(integer, text, jsonb);
CREATE OR REPLACE FUNCTION public.admin_home_funnels(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, funnels jsonb DEFAULT '[]'::jsonb, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  today_l   date;
  win_start timestamptz;
  win_end   timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_home_funnels: not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(funnels) is distinct from 'array' or jsonb_array_length(funnels) > 32 then
    raise exception 'admin_home_funnels: funnels must be an array of at most 32' using errcode = '22023';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  today_l   := (now() at time zone zone)::date;
  win_start := ((today_l - (days_back - 1))::timestamp) at time zone zone;
  win_end   := ((today_l + 1)::timestamp)               at time zone zone;

  with f as (
    select ord, x->>'seen' as seen,
           array(select jsonb_array_elements_text(coalesce(x->'used', '[]'))) as used,
           case when x ? 'from' then array(select jsonb_array_elements_text(x->'from')) end as froms
    from jsonb_array_elements(funnels) with ordinality t(x, ord)
  ),
  names as (select seen as n from f union select unnest(used) from f),
  ev as (
    select event, session_id, props->>'from' as from_
    from public.admin_visible_events(exclude_me, me_sessions)
    where created_at >= win_start and created_at < win_end
      and session_id <> 'no-storage'
      and event in (select n from names)
  ),
  saw as (select distinct f.ord, ev.session_id from f join ev on ev.event = f.seen),
  used as (
    select distinct f.ord, ev.session_id
    from f join ev on ev.event = any(f.used) and (f.froms is null or ev.from_ = any(f.froms))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'seen',          f.seen,
    'seen_browsers', (select count(*) from saw where saw.ord = f.ord),
    'used_browsers', (select count(*) from used u join saw s on s.ord = u.ord and s.session_id = u.session_id where u.ord = f.ord)
  ) order by f.ord), '[]'::jsonb)
  into result
  from f;

  return result;
end;
$function$;
revoke all on function public.admin_home_funnels(integer, text, jsonb, boolean, text[]) from public, anon;
grant execute on function public.admin_home_funnels(integer, text, jsonb, boolean, text[]) to authenticated, service_role;

drop function public.admin_mlb_usage(integer, text);
CREATE OR REPLACE FUNCTION public.admin_mlb_usage(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_mlb_usage: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  with e as (
    select event, session_id, props
    from public.admin_visible_events(exclude_me, me_sessions)
    where event in ('mlb_card_seen', 'mlb_card_used', 'mlb_tab_viewed', 'mlb_player_opened', 'mlb_team_opened')
      and created_at >= win_start
  )
  select jsonb_build_object(
    'cards', coalesce((
      select jsonb_agg(x order by (x->>'seen')::int desc, x->>'card') from (
        select jsonb_build_object(
          'card', coalesce(props->>'card', '—'),
          'seen', count(distinct session_id) filter (where event = 'mlb_card_seen' and session_id <> 'no-storage'),
          'used', count(distinct session_id) filter (where event = 'mlb_card_used' and session_id <> 'no-storage')
        ) as x
        from e where event in ('mlb_card_seen', 'mlb_card_used')
        group by props->>'card'
      ) s
    ), '[]'::jsonb),
    'tabs', coalesce((
      select jsonb_agg(x order by x->>'view', (x->>'events')::int desc) from (
        select jsonb_build_object(
          'view', coalesce(props->>'view', '—'), 'via', coalesce(props->>'via', '—'),
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e where event = 'mlb_tab_viewed'
        group by props->>'view', props->>'via'
      ) s
    ), '[]'::jsonb),
    'opens', coalesce((
      select jsonb_agg(x order by x->>'kind', (x->>'browsers')::int desc) from (
        select jsonb_build_object(
          'kind', case event when 'mlb_player_opened' then 'player' else 'team' end,
          'from', coalesce(props->>'from', '—'),
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e where event in ('mlb_player_opened', 'mlb_team_opened')
        group by event, props->>'from'
      ) s
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_mlb_usage(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_mlb_usage(integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_search_palette(integer, text);
CREATE OR REPLACE FUNCTION public.admin_search_palette(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_search_palette: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  with e as (
    select event, session_id, props, coalesce(props->>'section', '—') as section
    from public.admin_visible_events(exclude_me, me_sessions)
    where event in ('command_palette_opened', 'command_palette_picked', 'command_palette_dismissed',
                    'command_palette_recents_cleared', 'search_finder_picked')
      and created_at >= win_start
  )
  select jsonb_build_object(
    -- One row per section: the funnel. Browsers beside events throughout, since the rates on the
    -- card are browsers over browsers (the funnel rule in docs/ADMIN_ANALYTICS.md section 4).
    'sections', coalesce((
      select jsonb_agg(x order by (x->>'opened')::int desc) from (
        select jsonb_build_object(
          'section',           section,
          'opened',            count(*) filter (where event = 'command_palette_opened'),
          'opened_browsers',   count(distinct session_id) filter (
                                 where event = 'command_palette_opened' and session_id <> 'no-storage'),
          'picked',            count(*) filter (
                                 where event = 'command_palette_picked' and props->>'kind' <> 'example'),
          'picked_browsers',   count(distinct session_id) filter (
                                 where event = 'command_palette_picked' and props->>'kind' <> 'example'
                                   and session_id <> 'no-storage'),
          'dismissed',         count(*) filter (where event = 'command_palette_dismissed'),
          -- Closed after typing something. The other dismissals are a reader who opened it and
          -- changed their mind; these are a reader who asked and did not get an answer worth taking.
          'dismissed_typed',   count(*) filter (
                                 where event = 'command_palette_dismissed' and coalesce((props->>'typed')::int, 0) > 0),
          -- Of those, the ones that were offered nothing at all.
          'dismissed_empty',   count(*) filter (
                                 where event = 'command_palette_dismissed' and coalesce((props->>'typed')::int, 0) > 0
                                   and coalesce((props->>'shown')::int, 0) = 0),
          'recents_cleared',   count(*) filter (where event = 'command_palette_recents_cleared')
        ) as x
        from e
        where event <> 'search_finder_picked'
        group by section
      ) s
    ), '[]'::jsonb),
    -- How it was opened. The shortcut and "/" are the keyboard readers; the field and the icon
    -- are everyone else. Whether anyone finds Ctrl+K at all is the question this exists for.
    'via', coalesce((
      select jsonb_agg(x order by x->>'section', (x->>'events')::int desc) from (
        select jsonb_build_object(
          'section', section, 'via', coalesce(props->>'via', '—'),
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e where event = 'command_palette_opened'
        group by section, props->>'via'
      ) s
    ), '[]'::jsonb),
    -- What kind of row is taken, and how far down the list it sat. `rank` counts from 0, so an
    -- average near 0 says the ordering is right and a high one says readers are scrolling past
    -- something. `top` is the share taken from the very first row.
    'picks', coalesce((
      select jsonb_agg(x order by x->>'section', (x->>'events')::int desc) from (
        select jsonb_build_object(
          'section',  section,
          'kind',     coalesce(props->>'kind', '—'),
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
          'avg_rank', round(avg((props->>'rank')::numeric), 1),
          'top',      count(*) filter (where props->>'top' = 'true'),
          -- Taken from a row only the forgiving pass found: a typo the exact search would have lost.
          'forgiving', count(*) filter (where props->>'forgiving' = 'true'),
          -- Taken from a row that answered a question finished from what was typed ("inh" read as
          -- "inherited runners"): a reader who got the stat before typing all of it.
          'completed', count(*) filter (where props->>'completed' = 'true'),
          'typed',    count(*) filter (where coalesce((props->>'typed')::int, 0) > 0)
        ) as x
        from e where event = 'command_palette_picked'
        group by section, props->>'kind'
      ) s
    ), '[]'::jsonb),
    -- The stat questions that were opened, by side, and how many named a team or dropped a word
    -- the parser could not place (a player's name, mostly: Find cannot ask about one).
    'finder', coalesce((
      select jsonb_agg(x order by x->>'section', (x->>'events')::int desc) from (
        select jsonb_build_object(
          'section',  section,
          'side',     coalesce(props->>'side', '—'),
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
          'clubs',    count(*) filter (where coalesce((props->>'clubs')::int, 0) > 0),
          'ignored',  count(*) filter (where coalesce((props->>'ignored')::int, 0) > 0)
        ) as x
        from e where event = 'search_finder_picked'
        group by section, props->>'side'
      ) s
    ), '[]'::jsonb),
    -- What the box had no answer for, per section, most asked first. Only closes that carry `q`,
    -- which the palette sends only when it offered nothing, so this is never a log of searches.
    'missed', coalesce((
      select jsonb_agg(x order by x->>'section', (x->>'events')::int desc) from (
        select jsonb_build_object(
          'section',  section,
          'q',        lower(props->>'q'),
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e
        where event = 'command_palette_dismissed' and coalesce(props->>'q', '') <> ''
        group by section, lower(props->>'q')
        order by count(*) desc
        limit 40
      ) s
    ), '[]'::jsonb),
    -- WPBL queries that read as a stat question, from `wpbl_searched`. Before Oct 14, 2026 these
    -- were counted as searches that found nothing, which is why the field is new.
    'wpbl_questions', (
      select jsonb_build_object(
        'events',   count(*),
        'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
      )
      from public.admin_visible_events(exclude_me, me_sessions)
      where event = 'wpbl_searched' and created_at >= win_start
        and coalesce((props->>'finder')::int, 0) > 0
    )
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_search_palette(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_search_palette(integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_top_players(integer, integer, text);
CREATE OR REPLACE FUNCTION public.admin_top_players(days_back integer DEFAULT 30, lim integer DEFAULT 10, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_top_players: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  lim       := least(greatest(coalesce(lim, 10), 1), 100);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  select coalesce(jsonb_agg(t order by (t->>'opens')::int desc), '[]'::jsonb)
  into result
  from (
    select jsonb_build_object(
      'player_id', e.props->>'playerId',
      'name',      coalesce(p.name, 'Unknown player'),
      'team_id',   coalesce(p.team_id, e.props->>'teamId'),
      'opens',     count(*),
      'browsers',  count(distinct e.session_id) filter (where e.session_id <> 'no-storage')
    ) as t
    from public.admin_visible_events(exclude_me, me_sessions) e
    left join public.wpbl_players p on p.id::text = e.props->>'playerId'
    where e.event = 'wpbl_player_opened'
      and e.created_at >= win_start
      and e.props->>'playerId' is not null
    group by e.props->>'playerId', p.name, p.team_id, e.props->>'teamId'
    order by count(*) desc
    limit lim
  ) s;

  return result;
end;
$function$;
revoke all on function public.admin_top_players(integer, integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_top_players(integer, integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_traffic_sources(integer, text, text[]);
CREATE OR REPLACE FUNCTION public.admin_traffic_sources(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, passive text[] DEFAULT '{}'::text[], exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  today_l   date;
  win_start timestamptz;
  win_end   timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_traffic_sources: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  today_l   := (now() at time zone zone)::date;
  win_start := (today_l - (days_back - 1))::timestamp at time zone zone;
  win_end   := (today_l + 1)::timestamp at time zone zone;

  with land as materialized (
    select id, session_id, created_at,
           nullif(props->>'ref', '') as ref, nullif(props->>'utm', '') as utm,
           coalesce((props->>'app')::boolean, false) as app,
           coalesce(nullif(props->>'route', ''), '—') as route
    from public.admin_visible_events(exclude_me, me_sessions)
    where event = 'landed' and created_at >= win_start and created_at < win_end
      and session_id <> 'no-storage'
  ),
  -- What the landing browsers did that counts, over the window plus the half hour after it so a
  -- load just before midnight still gets its chance.
  acts as (
    select session_id, created_at from public.admin_visible_events(exclude_me, me_sessions)
    where created_at >= win_start and created_at < win_end + interval '30 minutes'
      and session_id in (select session_id from land)
      and public.admin_event_engaged(event, props, passive)
  ),
  -- A load "did something" when its browser did an engaged event within 30 minutes of it. There
  -- is no page-load id on the other events, and a browser's next load re-lands anyway.
  scored as (
    select land.id, bool_or(a.session_id is not null) as engaged
    from land left join acts a
      on a.session_id = land.session_id
     and a.created_at >= land.created_at and a.created_at < land.created_at + interval '30 minutes'
    group by land.id
  ),
  firsts as (
    select session_id, min(created_at) as first_at from public.admin_visible_events(exclude_me, me_sessions)
    where session_id in (select session_id from land) group by session_id
  ),
  landed_rows as (
    select land.*, s.engaged,
           -- New when nothing from this browser came before the landing (a few seconds' slack for
           -- the order in which a load's first events are written).
           f.first_at >= land.created_at - interval '5 seconds' as is_new
    from land join scored s using (id) join firsts f using (session_id)
  )
  select jsonb_build_object(
    'since', (select min(created_at at time zone zone)::date from public.events where event = 'landed'),
    'sources', coalesce((
      select jsonb_agg(x order by x.browsers desc)
      from (
        select ref, utm, app,
               count(*) as loads,
               count(distinct session_id) as browsers,
               count(distinct session_id) filter (where is_new) as new,
               count(distinct session_id) filter (where engaged) as engaged
        from landed_rows group by ref, utm, app
      ) x
    ), '[]'::jsonb),
    'routes', coalesce((
      select jsonb_agg(x order by x.browsers desc)
      from (
        select route,
               count(*) as loads,
               count(distinct session_id) as browsers,
               count(distinct session_id) filter (where engaged) as engaged
        from landed_rows group by route
        order by browsers desc limit 15
      ) x
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_traffic_sources(integer, text, text[], boolean, text[]) from public, anon;
grant execute on function public.admin_traffic_sources(integer, text, text[], boolean, text[]) to authenticated, service_role;

drop function public.admin_web_vitals(integer, text);
CREATE OR REPLACE FUNCTION public.admin_web_vitals(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
  shifts    jsonb;
  box       jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_web_vitals: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  with v as (
    select
      props->>'device'  as device,
      props->>'section' as section,
      nullif(props->>'lcp',  '')::numeric as lcp,
      nullif(props->>'inp',  '')::numeric as inp,
      nullif(props->>'cls',  '')::numeric as cls,
      nullif(props->>'fcp',  '')::numeric as fcp,
      nullif(props->>'ttfb', '')::numeric as ttfb
    from public.admin_visible_events(exclude_me, me_sessions)
    where event = 'web_vitals' and created_at >= win_start
  ),
  g as (
    select
      device, section,
      grouping(device) as all_devices, grouping(section) as all_sections,
      count(*) as loads,
      percentile_cont(0.75) within group (order by lcp)  as lcp_p75,
      percentile_cont(0.75) within group (order by inp)  as inp_p75,
      percentile_cont(0.75) within group (order by cls)  as cls_p75,
      percentile_cont(0.75) within group (order by fcp)  as fcp_p75,
      percentile_cont(0.75) within group (order by ttfb) as ttfb_p75,
      avg((lcp  <= 2500)::int) filter (where lcp  is not null) as lcp_good,
      avg((inp  <= 200)::int)  filter (where inp  is not null) as inp_good,
      avg((cls  <= 0.1)::int)  filter (where cls  is not null) as cls_good,
      avg((fcp  <= 1800)::int) filter (where fcp  is not null) as fcp_good,
      avg((ttfb <= 800)::int)  filter (where ttfb is not null) as ttfb_good
    from v
    group by grouping sets ((device, section), (device), ())
  )
  select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object(
    'device',   case when all_devices  = 1 then null else coalesce(device,  '—') end,
    'section',  case when all_sections = 1 then null else coalesce(section, '—') end,
    'loads',    loads,
    'lcp_p75',  round(lcp_p75),  'inp_p75', round(inp_p75),  'cls_p75', round(cls_p75::numeric, 3),
    'fcp_p75',  round(fcp_p75),  'ttfb_p75', round(ttfb_p75),
    'lcp_good', round(lcp_good, 3), 'inp_good', round(inp_good, 3), 'cls_good', round(cls_good, 3),
    'fcp_good', round(fcp_good, 3), 'ttfb_good', round(ttfb_good, 3)
  ) order by all_devices desc, device, all_sections desc, section), '[]'::jsonb))
  into result
  from g;

  with s as (
    select
      coalesce(props->>'section', '—')   as section,
      coalesce(props->>'device',  '—')   as device,
      coalesce(props->>'cls_route', '—') as route,
      props->>'cls_target'               as target,
      props->>'cls_label'                as label,
      props->>'cls_state'                as state,
      nullif(props->>'cls', '')::numeric       as cls,
      nullif(props->>'cls_shift', '')::numeric as shift
    from public.admin_visible_events(exclude_me, me_sessions)
    where event = 'web_vitals' and created_at >= win_start
      and nullif(props->>'cls', '')::numeric > 0.1
  ),
  ranked as (
    select section, device, route, target,
           mode() within group (order by label) as label,
           count(*) as loads,
           percentile_cont(0.5) within group (order by shift) as shift_p50,
           avg((state = 'complete')::int) as after_load
    from s
    where target is not null
    group by section, device, route, target
    order by count(*) desc, sum(cls) desc
    limit 12
  )
  select jsonb_build_object(
    'over',  (select count(*) from s),
    'named', (select count(*) from s where target is not null),
    'rows',  coalesce((select jsonb_agg(jsonb_build_object(
      'section', section, 'device', device, 'route', route, 'target', target, 'label', label,
      'loads', loads, 'shift_p50', round(shift_p50::numeric, 3), 'after_load', round(after_load, 3)
    ) order by loads desc) from ranked), '[]'::jsonb)
  ) into shifts;

  -- The search box (src/lib/webVitals.ts): the visits that typed in it, by device and over all of
  -- them. `box_inp` is each visit's slowest interaction in the box, so its p75 is read as INP is.
  -- `page_inp_box` is the share of those visits whose page INP was the box itself.
  with b as (
    select props->>'device' as device,
           nullif(props->>'box_inp', '')::numeric as box_inp,
           (props->>'inp_target') = 'search box' as page_inp_box
    from public.admin_visible_events(exclude_me, me_sessions)
    where event = 'web_vitals' and created_at >= win_start and props ? 'box_inp'
  ),
  bg as (
    select device, grouping(device) as all_devices, count(*) as visits,
           percentile_cont(0.75) within group (order by box_inp) as inp_p75,
           avg((box_inp <= 200)::int) as good,
           avg(page_inp_box::int) as page_inp_box
    from b
    group by grouping sets ((device), ())
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'device', case when all_devices = 1 then null else coalesce(device, '—') end,
    'visits', visits, 'inp_p75', round(inp_p75), 'good', round(good, 3), 'page_inp_box', round(page_inp_box, 3)
  ) order by all_devices desc, device), '[]'::jsonb)
  into box
  from bg;

  return result || jsonb_build_object('shifts', shifts, 'box', box);
end;
$function$;
revoke all on function public.admin_web_vitals(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_web_vitals(integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_wpbl_entry_points(integer, text);
CREATE OR REPLACE FUNCTION public.admin_wpbl_entry_points(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_wpbl_entry_points: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  select jsonb_build_object(
    -- One array rather than three, keyed by destination, so the page can render it as a
    -- single table and the three destinations stay directly comparable. Rows older than the
    -- day `from` shipped have no prop at all and land in '—'; that is honest (we did not
    -- know) rather than being folded into whichever surface looks likeliest.
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
        'dest', dest, 'from', src, 'events', n, 'browsers', br
      ) order by dest, n desc) from (
        select
          case event
            when 'wpbl_player_opened'  then 'player'
            when 'wpbl_team_opened'    then 'team'
            when 'game_center_opened'  then 'game'
          end as dest,
          coalesce(nullif(props->>'from', ''), '—') as src,
          count(*) as n,
          count(distinct session_id) filter (where session_id <> 'no-storage') as br
        from public.admin_visible_events(exclude_me, me_sessions)
        where created_at >= win_start
          and (
            event in ('wpbl_player_opened', 'wpbl_team_opened')
            -- game_center_opened is shared with /mlb, which has its own entry points and
            -- none of this labeling. Filtering on the league prop keeps the two apart.
            or (event = 'game_center_opened' and props->>'league' = 'wpbl')
          )
        group by 1, 2
      ) g
    ), '[]'::jsonb),
    -- Inside a game. `via` splits the tab the modal opened on ('open') from the tabs the
    -- reader chose ('pill', 'swipe'); only the second kind says what anyone wanted, exactly
    -- as with the Stats boards. `status` separates a live game from a finished one, because
    -- Recap does not exist on the first and is the default on the second.
    'game_tabs', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc) from (
        select jsonb_build_object(
          'tab',      coalesce(props->>'tab', '—'),
          'via',      coalesce(props->>'via', '—'),
          'status',   coalesce(props->>'status', '—'),
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_game_tab' and created_at >= win_start
        group by props->>'tab', props->>'via', props->>'status'
      ) s
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_wpbl_entry_points(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_wpbl_entry_points(integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_wpbl_page_usage(integer, text);
CREATE OR REPLACE FUNCTION public.admin_wpbl_page_usage(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_wpbl_page_usage: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  with e as (
    select event, session_id, props,
           coalesce(props->>'page', '—') as page,
           coalesce(public.admin_page_section_key(props->>'section'), '—') as section
    from public.admin_visible_events(exclude_me, me_sessions)
    where event in ('wpbl_page_section_seen', 'wpbl_page_open', 'wpbl_page_control')
      and created_at >= win_start
  )
  select jsonb_build_object(
    'sections', coalesce((
      select jsonb_agg(x order by x->>'page', (x->>'browsers')::int desc) from (
        select jsonb_build_object(
          'page', page, 'section', section,
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e where event = 'wpbl_page_section_seen'
        group by page, section
      ) s
    ), '[]'::jsonb),
    'opens', coalesce((
      select jsonb_agg(x order by x->>'page', (x->>'events')::int desc) from (
        select jsonb_build_object(
          'page', page, 'section', section,
          'kind', coalesce(props->>'kind', '—'),
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e where event = 'wpbl_page_open'
        group by page, section, props->>'kind'
      ) s
    ), '[]'::jsonb),
    -- By control, not by value: "did anyone use the country picker" is the question, and which
    -- country is a detail the raw rows still hold.
    'controls', coalesce((
      select jsonb_agg(x order by x->>'page', (x->>'browsers')::int desc) from (
        select jsonb_build_object(
          'page', page, 'control', coalesce(props->>'control', '—'),
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from e where event = 'wpbl_page_control'
        group by page, props->>'control'
      ) s
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_wpbl_page_usage(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_wpbl_page_usage(integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_wpbl_search(integer, text, integer);
CREATE OR REPLACE FUNCTION public.admin_wpbl_search(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, lim integer DEFAULT 25, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_wpbl_search: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  lim       := least(greatest(coalesce(lim, 25), 1), 100);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        -- `searched` fires once per SETTLED query, not per keystroke, so this is a count of
        -- questions asked rather than of typing.
        'searched',        count(*) filter (where event = 'wpbl_searched'),
        'searched_browsers', count(distinct session_id) filter (
                               where event = 'wpbl_searched' and session_id <> 'no-storage'),
        -- The rate that matters. A search that finds nothing is a reader who came looking for
        -- something specific and left without it.
        'empty',           count(*) filter (where event = 'wpbl_searched' and props ? 'q'),
        'picked',          count(*) filter (where event = 'wpbl_search_picked'),
        'picked_browsers', count(distinct session_id) filter (
                             where event = 'wpbl_search_picked' and session_id <> 'no-storage')
      )
      from public.admin_visible_events(exclude_me, me_sessions)
      where event in ('wpbl_searched', 'wpbl_search_picked') and created_at >= win_start
    ),
    -- What a pick actually was. `source` says whether the typed results or the recents list
    -- did the work, which is the only evidence for whether recents earned the space they take
    -- in the empty-query dropdown.
    'picks', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc) from (
        select jsonb_build_object(
          'type',     coalesce(props->>'type', '—'),
          'source',   coalesce(props->>'source', '—'),
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_search_picked' and created_at >= win_start
        group by props->>'type', props->>'source'
      ) s
    ), '[]'::jsonb),
    -- The queries that matched nothing, which is the only place the typed text is stored at
    -- all (analytics.ts keeps `q` on a zero-result search and drops it otherwise). This is the
    -- actionable list: a player the roster is missing, a nickname the filter cannot reach, a
    -- spelling worth aliasing. Nobody will ever report these.
    'missed', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc, x->>'q') from (
        select jsonb_build_object(
          'q',        props->>'q',
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_searched' and created_at >= win_start and props ? 'q'
        group by props->>'q'
        order by count(*) desc, props->>'q'
        limit lim
      ) s
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_wpbl_search(integer, text, integer, boolean, text[]) from public, anon;
grant execute on function public.admin_wpbl_search(integer, text, integer, boolean, text[]) to authenticated, service_role;

drop function public.admin_wpbl_stats_boards(integer, text);
CREATE OR REPLACE FUNCTION public.admin_wpbl_stats_boards(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_wpbl_stats_boards: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  select jsonb_build_object(
    -- The board itself. 'draft' spans both sides, so it is named once rather than reported
    -- as two half-boards that would each look like a quarter of the traffic it has.
    'boards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'board', board, 'mode', mode, 'events', n, 'browsers', br
      ) order by n desc) from (
        select
          case when props->>'source' = 'draft' then 'draft'
               else coalesce(props->>'source', '—') || ' ' || coalesce(props->>'side', '—') end as board,
          -- Players/Teams only exists on the season table; reporting the stale value the
          -- reader happened to leave behind would split the tracked and draft rows in two.
          case when coalesce(props->>'source', '') = 'season'
               then coalesce(props->>'mode', '—') else '—' end as mode,
          count(*) as n,
          count(distinct session_id) filter (where session_id <> 'no-storage') as br
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_stats_board' and created_at >= win_start
        group by 1, 2
      ) g
    ), '[]'::jsonb),
    -- How the board was reached. 'open'/'return' are arrivals at the tab with the board
    -- already set; the rest are deliberate switches, which is the split worth reading.
    'via', coalesce((
      select jsonb_agg(v order by (v->>'events')::int desc) from (
        select jsonb_build_object(
          'via',      coalesce(props->>'via', '—'),
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as v
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_stats_board' and created_at >= win_start
        group by props->>'via'
      ) s
    ), '[]'::jsonb),
    -- Which column readers sort by: the stat they came for, and the input the archive's
    -- frozen leaderboards need. Direction is folded in (`era ↑` and `era ↓` are different
    -- questions: best in the league, or worst).
    'sorts', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc) from (
        select jsonb_build_object(
          'key',      coalesce(props->>'key', '—'),
          'side',     coalesce(props->>'side', '—'),
          'asc',      coalesce(props->>'asc', 'false') = 'true',
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as x
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_stats_sorted' and created_at >= win_start
        group by props->>'key', props->>'side', coalesce(props->>'asc', 'false') = 'true'
      ) s
    ), '[]'::jsonb),
    -- Does a four-team league need a team filter, and does Qualified earn its space.
    'filters', coalesce((
      select jsonb_agg(f order by (f->>'events')::int desc) from (
        select jsonb_build_object(
          'filter',   coalesce(props->>'filter', '—'),
          'on',       coalesce(props->>'on', 'false') = 'true',
          'events',   count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
        ) as f
        from public.admin_visible_events(exclude_me, me_sessions)
        where event = 'wpbl_stats_filtered' and created_at >= win_start
        group by props->>'filter', coalesce(props->>'on', 'false') = 'true'
      ) s
    ), '[]'::jsonb)
  ) into result;

  return result;
end;
$function$;
revoke all on function public.admin_wpbl_stats_boards(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_wpbl_stats_boards(integer, text, boolean, text[]) to authenticated, service_role;

drop function public.admin_wpbl_tab_stats(integer, text);
CREATE OR REPLACE FUNCTION public.admin_wpbl_tab_stats(days_back integer DEFAULT 30, tz text DEFAULT 'UTC'::text, exclude_me boolean DEFAULT false, me_sessions text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  result    jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_wpbl_tab_stats: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  select coalesce(jsonb_agg(t order by t->>'view', (t->>'events')::int desc), '[]'::jsonb)
  into result
  from (
    select jsonb_build_object(
      'view',     coalesce(props->>'view', '—'),
      'via',      coalesce(props->>'via',  '—'),
      'events',   count(*),
      'browsers', count(distinct session_id) filter (where session_id <> 'no-storage')
    ) as t
    from public.admin_visible_events(exclude_me, me_sessions)
    where event = 'wpbl_tab_viewed' and created_at >= win_start
    group by props->>'view', props->>'via'
  ) s;

  return result;
end;
$function$;
revoke all on function public.admin_wpbl_tab_stats(integer, text, boolean, text[]) from public, anon;
grant execute on function public.admin_wpbl_tab_stats(integer, text, boolean, text[]) to authenticated, service_role;
