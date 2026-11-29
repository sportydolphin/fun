-- /admin counts the picks that came from a finished question.
--
-- Since Nov 28, 2026 (v1.269.0) the search box finishes a stat from its first letters ("inh" is
-- "inherited runners", completeQuestion in src/league/finderParse.ts), and a pick of a row that
-- answered a finish carries `completed: true`. Nothing counted it, so whether readers take a stat
-- before typing all of it, which is the whole point of finishing, could only be read from
-- `events.props` by hand. Now `admin_search_palette` counts it per kind (`picks[].completed`) and
-- `admin_search_log` in its totals and on each log row. Picks before Nov 28 never carry it and
-- read as 0.
--
-- The text the box offered nothing for is already listed by both (`missed`), from the closes that
-- keep `q`; that is unchanged.
--
-- Otherwise each function is unchanged from its last migration:
-- 20261014194835_admin_search_palette_forgiving_picks.sql and
-- 20261124065802_admin_search_log_result_ambiguity.sql. Both end by revoking anon's EXECUTE, as
-- 20261107195944 did for the palette's, so this file stands on its own if it is ever re-read.

create or replace function public.admin_search_palette(
  days_back int  default 30,
  tz        text default 'UTC'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
    from public.events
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
    -- The stat questions that were opened, by side, and how many named a club or dropped a word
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
      from public.events
      where event = 'wpbl_searched' and created_at >= win_start
        and coalesce((props->>'finder')::int, 0) > 0
    )
  ) into result;

  return result;
end;
$$;

revoke all    on function public.admin_search_palette(int, text) from public;
grant execute on function public.admin_search_palette(int, text) to authenticated;
revoke all    on function public.admin_search_palette(int, text) from anon;

create or replace function public.admin_search_log(
  days_back   int     default 30,
  tz          text    default 'UTC',
  exclude_me  boolean default true,
  me_sessions text[]  default '{}',
  lim         int     default 300,
  sect        text    default 'all'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  zone      text := public.admin_safe_tz(tz);
  win_start timestamptz;
  me        uuid := auth.uid();
  mine      text[];
  payload   jsonb;
begin
  if not public.is_site_owner() then
    raise exception 'admin_search_log: not authorized' using errcode = '42501';
  end if;

  days_back := least(greatest(coalesce(days_back, 30), 1), 365);
  lim       := least(greatest(coalesce(lim, 300), 1), 1000);
  win_start := (((now() at time zone zone)::date - (days_back - 1))::timestamp) at time zone zone;

  -- Every browser the owner has used, whether or not this window saw it signed in.
  select coalesce(array_agg(distinct s), '{}') into mine from (
    select session_id as s from public.events where user_id = me
    union select unnest(coalesce(me_sessions, '{}'))
  ) x where s is not null and s <> 'no-storage';

  with e as (
    select ev.id, ev.created_at, ev.event, ev.session_id, ev.user_id, ev.props,
           coalesce(ev.props->>'section', case when ev.event like 'wpbl_%' then 'wpbl' else '—' end) as section,
           ev.session_id = any(mine) as is_me
    from public.events ev
    where ev.event in ('command_palette_opened', 'command_palette_picked', 'command_palette_dismissed',
                       'wpbl_searched', 'wpbl_search_picked')
      and ev.created_at >= win_start
      and not (exclude_me and ev.session_id = any(mine))
      and (coalesce(sect, 'all') = 'all'
           or coalesce(ev.props->>'section', case when ev.event like 'wpbl_%' then 'wpbl' end) = sect)
  ),
  -- One row per finished search: a pick that left the box, or a close after typing.
  outcome as (
    select e.*,
      case when e.event = 'command_palette_picked' then 'picked'
           when coalesce((e.props->>'shown')::int, 0) = 0 then 'nothing'
           else 'closed' end as result
    from e
    where (e.event = 'command_palette_picked' and coalesce(e.props->>'kind', '') <> 'example')
       or (e.event = 'command_palette_dismissed' and coalesce((e.props->>'typed')::int, 0) > 0)
  ),
  -- The WPBL row a pick opened, from the section's own event in the same flush.
  named as (
    select o.*, coalesce(nullif(o.props->>'title', ''), sp.name) as title, sp.player_id, sp.team_id
    from outcome o
    left join lateral (
      select coalesce(p.name, case when t.id is not null then t.city || ' ' || t.name end) as name,
             case when w.props->>'type' = 'player' then w.props->>'id' end as player_id,
             coalesce(p.team_id, t.id) as team_id
      from e w
      left join public.wpbl_players p on w.props->>'type' = 'player' and p.id::text = w.props->>'id'
      left join public.wpbl_teams   t on w.props->>'type' = 'team'   and t.id = w.props->>'id'
      where o.result = 'picked' and w.event = 'wpbl_search_picked' and w.session_id = o.session_id
        and abs(extract(epoch from w.created_at - o.created_at)) < 3
      order by abs(extract(epoch from w.created_at - o.created_at))
      limit 1
    ) sp on true
  ),
  -- Text that found nothing, from both places that keep it.
  misses as (
    select section, lower(trim(props->>'q')) as q, session_id, created_at
    from e
    where event in ('command_palette_dismissed', 'wpbl_searched') and coalesce(trim(props->>'q'), '') <> ''
  )
  select jsonb_build_object(
    'excluded_browsers', case when exclude_me then coalesce(array_length(mine, 1), 0) else 0 end,
    'totals', (
      select jsonb_build_object(
        'opened',          (select count(*) from e where event = 'command_palette_opened'),
        'opened_browsers', (select count(distinct session_id) from e where event = 'command_palette_opened' and session_id <> 'no-storage'),
        'searches',        count(*),
        'browsers',        count(distinct session_id) filter (where session_id <> 'no-storage'),
        'picked',          count(*) filter (where result = 'picked'),
        'closed',          count(*) filter (where result = 'closed'),
        'nothing',         count(*) filter (where result = 'nothing'),
        'top_row',         count(*) filter (where result = 'picked' and props->>'top' = 'true'),
        'forgiving',       count(*) filter (where result = 'picked' and props->>'forgiving' = 'true'),
        'completed',       count(*) filter (where result = 'picked' and props->>'completed' = 'true'),
        'avg_rank',        round(avg((props->>'rank')::numeric) filter (where result = 'picked'), 1),
        'avg_typed',       round(avg((props->>'typed')::numeric) filter (where (props->>'typed')::int > 0), 1)
      ) from outcome
    ),
    -- Gap-filled, so a quiet day is a zero and not a missing bar.
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', d::date, 'picked', coalesce(x.picked, 0), 'closed', coalesce(x.closed, 0), 'nothing', coalesce(x.nothing, 0)
      ) order by d), '[]'::jsonb)
      from generate_series((win_start at time zone zone)::date, (now() at time zone zone)::date, interval '1 day') d
      left join (
        select (created_at at time zone zone)::date as day,
               count(*) filter (where result = 'picked')  as picked,
               count(*) filter (where result = 'closed')  as closed,
               count(*) filter (where result = 'nothing') as nothing
        from outcome group by 1
      ) x on x.day = d::date
    ),
    'kinds', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc) from (
        select jsonb_build_object(
          'section', section, 'kind', coalesce(props->>'kind', '—'),
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
          'avg_rank', round(avg((props->>'rank')::numeric), 1),
          'top', count(*) filter (where props->>'top' = 'true')
        ) as x
        from outcome where result = 'picked'
        group by section, props->>'kind'
      ) s
    ), '[]'::jsonb),
    -- WPBL players by how often a search opened them: from `wpbl_search_picked`, which has run
    -- since Aug 25, 2026, so this list has history the `title` prop does not.
    'players', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc, x->>'name') from (
        select jsonb_build_object(
          'id', w.props->>'id', 'name', coalesce(p.name, '—'), 'team_id', p.team_id,
          'events', count(*),
          'browsers', count(distinct w.session_id) filter (where w.session_id <> 'no-storage'),
          'last_at', max(w.created_at)
        ) as x
        from e w left join public.wpbl_players p on p.id::text = w.props->>'id'
        where w.event = 'wpbl_search_picked' and w.props->>'type' = 'player'
        group by w.props->>'id', p.name, p.team_id
        order by count(*) desc
        limit 50
      ) s
    ), '[]'::jsonb),
    -- Every picked row with a name, both sections and every kind (a ranking, a question, an MLB player).
    'picks', coalesce((
      select jsonb_agg(x order by (x->>'events')::int desc) from (
        select jsonb_build_object(
          'section', section, 'kind', coalesce(props->>'kind', '—'), 'title', title,
          'events', count(*),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
          'last_at', max(created_at)
        ) as x
        from named where result = 'picked' and title is not null
        group by section, props->>'kind', title
        order by count(*) desc
        limit 50
      ) s
    ), '[]'::jsonb),
    -- Counted once per browser per day: a reader retyping the same name is one miss, not four.
    'missed', coalesce((
      select jsonb_agg(x order by (x->>'browsers')::int desc, x->>'last_at' desc) from (
        select jsonb_build_object(
          'section', section, 'q', q,
          'events', count(distinct (session_id, (created_at at time zone zone)::date)),
          'browsers', count(distinct session_id) filter (where session_id <> 'no-storage'),
          'last_at', max(created_at)
        ) as x
        from misses group by section, q
        order by count(distinct session_id) desc, max(created_at) desc
        limit 60
      ) s
    ), '[]'::jsonb),
    -- The log, newest first. `browser` is a short hash rather than the id, which is enough to
    -- follow one reader down the list and is all a screenshot of this page should carry.
    'recent', coalesce((
      select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object(
          'at', n.created_at, 'section', n.section, 'result', n.result,
          'kind', n.props->>'kind', 'title', n.title, 'q', n.props->>'q',
          'player_id', n.player_id, 'team_id', n.team_id,
          'typed', (n.props->>'typed')::int, 'rank', (n.props->>'rank')::int,
          'shown', (n.props->>'shown')::int,
          'top', n.props->>'top' = 'true', 'forgiving', n.props->>'forgiving' = 'true', 'completed', n.props->>'completed' = 'true',
          'browser', left(md5(n.session_id), 6), 'me', n.is_me,
          'user', u.username
        ) as x
        from named n
        left join public.usernames u on n.user_id is not null and u.user_id = n.user_id::text and not coalesce(u.is_deleted, false)
        order by n.created_at desc
        limit lim
      ) s
    ), '[]'::jsonb)
  ) into payload;

  return payload;
end;
$$;

revoke all    on function public.admin_search_log(int, text, boolean, text[], int, text) from public;
grant execute on function public.admin_search_log(int, text, boolean, text[], int, text) to authenticated;
revoke all    on function public.admin_search_log(int, text, boolean, text[], int, text) from anon;
