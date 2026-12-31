-- Player page opens per day, kept for good. Created 2026-12-31. Applied by scripts/migrate.mjs.
--
-- WHY. Raw `events` rows are deleted after 90 days and `events_daily` counts each event without
-- saying who it was about, so "most viewed player of the season" could not be answered: by
-- Dec 31, 2026 every open from the 2026 season (August and September) was gone. This table is
-- one small row per player per UTC day, both leagues, written before the raw rows go.
--
-- `browsers` is distinct WITHIN a day. Summed over a season it is browser-days, never "browsers":
-- one reader on ten days counts ten. It still beats summed `opens` for a ranking, because one
-- reader opened 916 pages, 24% of the total, from October to December 2026.
--
-- THE OWNER IS LEFT OUT HERE, unlike in `events_daily`. The rollup holds no browser ids, so nobody
-- can take them out afterwards, and the owner is a large share of all use. Same rule as
-- `wpbl_most_searched`: every browser ever signed in as the owner.
--
-- Opens are the `*_player_opened` events, which fire on a click inside the site. A page load that
-- starts on a player page writes `landed` instead and is not counted.

create table if not exists public.player_opens_daily (
  day       date not null,
  league    text not null check (league in ('wpbl', 'mlb')),
  -- Text because the leagues differ: a wpbl_players uuid, or MLB's numeric person id.
  player_id text not null,
  opens     int  not null,
  browsers  int  not null,
  primary key (day, league, player_id)
);

alter table public.player_opens_daily enable row level security;
drop policy if exists "Owner can read player opens" on public.player_opens_daily;
create policy "Owner can read player opens"
  on public.player_opens_daily for select using (public.is_site_owner());

create or replace function public.events_rollup_player_opens(d date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.player_opens_daily where day = d;
  insert into public.player_opens_daily (day, league, player_id, opens, browsers)
  select d,
         case e.event when 'mlb_player_opened' then 'mlb' else 'wpbl' end,
         e.props->>'playerId',
         count(*),
         count(distinct e.session_id) filter (where e.session_id <> 'no-storage')
  from public.events e
  where e.event in ('wpbl_player_opened', 'mlb_player_opened')
    and e.created_at >= d::timestamp at time zone 'UTC'
    and e.created_at <  (d + 1)::timestamp at time zone 'UTC'
    and coalesce(e.props->>'playerId', '') <> ''
    and not exists (select 1 from auth.users u
                    where u.id = e.user_id and u.email = 'snichols246@gmail.com')
    -- `no-storage` is shared by every browser without storage, so it can never mean the owner.
    and (e.session_id is null or e.session_id = 'no-storage' or e.session_id not in (
          select o.session_id from public.events o
          join auth.users u on u.id = o.user_id
          where u.email = 'snichols246@gmail.com' and o.session_id is not null))
  group by 1, 2, 3;
end;
$$;

-- Unchanged but for the last statement. Called from here rather than from `events_maintain` so a
-- day is in both rollups or in neither: a failure raises, and that aborts the prune.
create or replace function public.events_rollup_day(d date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.events_daily where day = d;
  -- The empty grouping set yields a row even on a day with no events, so a quiet day is
  -- recorded as zero rather than looking like a day nobody rolled up.
  with e as (
    select event, coalesce(public.admin_event_league(props, path), 'other') as league,
           session_id, user_id
    from public.events
    where created_at >= d::timestamp at time zone 'UTC'
      and created_at <  (d + 1)::timestamp at time zone 'UTC'
  )
  insert into public.events_daily (day, event, league, events, browsers, users)
  select d,
         case when grouping(event)  = 1 then 'all' else event  end,
         case when grouping(league) = 1 then 'all' else league end,
         count(*),
         count(distinct session_id) filter (where session_id <> 'no-storage'),
         count(distinct user_id)
  from e
  group by grouping sets ((event, league), (event), (league), ());

  perform public.events_rollup_player_opens(d);
end;
$$;

revoke all on function public.events_rollup_player_opens(date) from public, anon, authenticated;
revoke all on function public.events_rollup_day(date)          from public, anon, authenticated;

-- A merge moves the record with the player. Otherwise the body is the live one, unchanged.
CREATE OR REPLACE FUNCTION public.wpbl_merge_players(keep uuid, dupe uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if keep = dupe then
    raise exception 'wpbl_merge_players: keep and dupe are the same row (%)', keep;
  end if;
  if not exists (select 1 from wpbl_players where id = keep) then
    raise exception 'wpbl_merge_players: keep row % does not exist', keep;
  end if;
  if not exists (select 1 from wpbl_players where id = dupe) then
    raise exception 'wpbl_merge_players: dupe row % does not exist', dupe;
  end if;

  delete from wpbl_batting_lines d
   where d.player_id = dupe
     and exists (select 1 from wpbl_batting_lines k where k.player_id = keep and k.game_id = d.game_id);
  delete from wpbl_pitching_lines d
   where d.player_id = dupe
     and exists (select 1 from wpbl_pitching_lines k where k.player_id = keep and k.game_id = d.game_id);
  delete from wpbl_fielding_lines d
   where d.player_id = dupe
     and exists (select 1 from wpbl_fielding_lines k where k.player_id = keep and k.game_id = d.game_id);

  update wpbl_batting_lines  set player_id = keep where player_id = dupe;
  update wpbl_pitching_lines set player_id = keep where player_id = dupe;
  update wpbl_fielding_lines set player_id = keep where player_id = dupe;

  update wpbl_game_plays set batter_id  = keep where batter_id  = dupe;
  update wpbl_game_plays set pitcher_id = keep where pitcher_id = dupe;

  update wpbl_games set home_pitcher_id = keep where home_pitcher_id = dupe;
  update wpbl_games set away_pitcher_id = keep where away_pitcher_id = dupe;
  update wpbl_games set runner_first    = keep where runner_first    = dupe;
  update wpbl_games set runner_second   = keep where runner_second   = dupe;
  update wpbl_games set runner_third    = keep where runner_third    = dupe;

  delete from wpbl_discord_birthday_posts d
   where d.player_id = dupe
     and exists (select 1 from wpbl_discord_birthday_posts k
                  where k.player_id = keep and k.birthday_on = d.birthday_on);
  update wpbl_discord_birthday_posts set player_id = keep where player_id = dupe;

  -- Unique on (player_id, game_id, from_team_id, to_team_id) since the Sep 1 dedupe, so
  -- re-pointing the duplicate's rows can now COLLIDE with the kept player's: both logging the
  -- same move out of the same box score is precisely what a mergeable pair looks like. Same
  -- shape as the birthday block above, and for the same reason: an unmergeable pair is worse
  -- than losing a log line that says what a surviving line already says.
  delete from wpbl_player_team_changes d
   where d.player_id = dupe
     and exists (select 1 from wpbl_player_team_changes k
                  where k.player_id = keep
                    and k.game_id is not distinct from d.game_id
                    and k.from_team_id is not distinct from d.from_team_id
                    and k.to_team_id = d.to_team_id);
  update wpbl_player_team_changes set player_id = keep where player_id = dupe;

  -- Photo tags are unique on (photo_id, player_id): if both rows tag the same photo, drop the
  -- duplicate before repointing, the same shape as the box-score lines above. Miss this block
  -- and a merge orphans every fan photo of the merged player.
  delete from wpbl_photo_subjects d
   where d.player_id = dupe
     and exists (select 1 from wpbl_photo_subjects k where k.player_id = keep and k.photo_id = d.photo_id);
  update wpbl_photo_subjects set player_id = keep where player_id = dupe;

  update wpbl_articles
     set player_ids = (select array_agg(distinct x) from unnest(array_replace(player_ids, dupe, keep)) x)
   where player_ids @> array[dupe];

  -- Clip tags hold players in an array, like wpbl_articles above. Miss this and a merge leaves
  -- the merged player's clips pointing at a row that no longer exists: gone from the player page
  -- and the clips filter until the next --relink rebuilds them, and a manual tag never comes back.
  update wpbl_video_tags
     set player_ids = (select array_agg(distinct x) from unnest(array_replace(player_ids, dupe, keep)) x)
   where player_ids @> array[dupe];

  delete from wpbl_photo_tag_suggestions d
   where d.player_id = dupe
     and exists (select 1 from wpbl_photo_tag_suggestions k
                  where k.player_id = keep and k.photo_id = d.photo_id and k.suggester_key = d.suggester_key);
  update wpbl_photo_tag_suggestions set player_id = keep where player_id = dupe;

  -- Both rows recorded as re-signed is what a mergeable pair looks like, so drop the duplicate's copy
  -- before repointing, as with the photo tags above. The same test as the two unique indexes: a
  -- signing or release is a copy only on the same team and day, or a merge would lose the second one.
  -- Trades are not unique per player and season: the duplicate's is another trade, so it moves.
  delete from wpbl_roster_moves d
   where d.player_id = dupe
     and d.kind <> 'traded'
     and exists (select 1 from wpbl_roster_moves k
                  where k.player_id = keep and k.season = d.season and k.kind = d.kind
                    and (d.kind in ('re-signed', 'drafted')
                         or (k.team_id = d.team_id and k.announced_on = d.announced_on)));
  update wpbl_roster_moves set player_id = keep where player_id = dupe;

  -- WPBL NOW tags, unique on (post_id, kind, target): a story tagging both rows keeps one tag.
  -- Miss this and every story about the merged player drops off their page.
  delete from news_post_tags d
   where d.player_id = dupe
     and exists (select 1 from news_post_tags k where k.player_id = keep and k.post_id = d.post_id);
  update news_post_tags set player_id = keep where player_id = dupe;

  update wpbl_league_award_winners set player_id = keep where player_id = dupe;

  -- The page-open record, one row per player per day: on a day both rows were opened the counts are
  -- added (a browser that opened both is counted twice, which nothing can undo without the raw
  -- rows). Miss this and the merged player's history sits under an id that no longer has a name.
  insert into player_opens_daily as k (day, league, player_id, opens, browsers)
  select day, league, keep::text, opens, browsers from player_opens_daily
   where league = 'wpbl' and player_id = dupe::text
  on conflict (day, league, player_id) do update
     set opens = k.opens + excluded.opens, browsers = k.browsers + excluded.browsers;
  delete from player_opens_daily where league = 'wpbl' and player_id = dupe::text;

  update wpbl_players k
     set api_ids = (select coalesce(array_agg(distinct a), '{}'::text[])
                      from unnest(k.api_ids || d.api_ids || array[k.api_id, d.api_id]) a
                     where a is not null and a <> ''),
         position          = coalesce(k.position,          d.position),
         bats              = coalesce(k.bats,              d.bats),
         throws            = coalesce(k.throws,            d.throws),
         jersey_number     = coalesce(k.jersey_number,     d.jersey_number),
         age               = coalesce(k.age,               d.age),
         hometown          = coalesce(k.hometown,          d.hometown),
         bio               = coalesce(k.bio,               d.bio),
         birth_date        = coalesce(k.birth_date,        d.birth_date),
         birth_date_source = coalesce(k.birth_date_source, d.birth_date_source),
         draft_round       = coalesce(k.draft_round,       d.draft_round),
         draft_pick        = coalesce(k.draft_pick,        d.draft_pick)
    from wpbl_players d
   where k.id = keep and d.id = dupe;

  delete from wpbl_players where id = dupe;
end;
$function$;
revoke all on function public.wpbl_merge_players(uuid, uuid) from public, anon, authenticated;

-- Every complete day the raw rows still hold. `events_maintain` skips days already in
-- `events_daily`, so it would never go back for these.
select public.events_rollup_player_opens(g::date)
from generate_series(
  (select (min(created_at) at time zone 'UTC')::date from public.events)::timestamp,
  ((now() at time zone 'UTC')::date - 1)::timestamp,
  interval '1 day') g;
