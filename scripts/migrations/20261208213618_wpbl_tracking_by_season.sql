-- wpbl tracking by season
-- Created 2026-12-08. Applied by scripts/migrate.mjs.
--
-- TrackMan has to hold up for a tracked season. 2026 left 766 rows from two games; a tracked 2027
-- is about 380 events a game, some 20k rows a season, and three browser reads were built on the
-- 766: Home listed the tracked games by paging every row's game_id (20 requests at 20k), the
-- Tracking tab shipped every row of every season to sum on the client (about 7 MB of JSON a
-- season, measured on the 2026 rows at 362 bytes each), and a pitcher's location map filtered on
-- `raw->>'pitcher_id'` with no index.
--
-- 1. pitcher_id, batter_id and pitch_type become real columns, GENERATED from `raw`, so neither
--    writer (wpbl-ingest's trackingRows, the socket listener's insert) has to change and none can
--    disagree with the payload. Neither writer names these columns, which is what a generated
--    column requires; a writer that sends one fails loudly rather than storing a second opinion.
-- 2. Three views, each keyed by `season` (the game's year, as seasonOf in src/wpbl/season.ts),
--    which the browser reads through the edge cache (views are /rest/v1/<name> like a table; an
--    RPC is not, which is why these are not functions).
--
-- THE VIEWS GROUP, THEY DO NOT DECIDE. Attribution (feed id, then name, then the per-game rescue
-- of an unnamed starter) and the postseason cut stay in src/wpbl/tracking.ts, the one place they
-- are defined. That is why every view keeps `game_id`: a postseason game's rows are dropped by the
-- client against the schedule (countsInStandings fails open; a SQL copy of it would be a second
-- rule), and the rescue works per game. Grouping per (game, pitcher id, pitcher name) loses
-- nothing either of them needs.
--
-- security_invoker, so each reads the tables under the caller's RLS, both of which are public read.

-- A number out of the payload, or null for anything that is not one. TrackMan sends numbers, but a
-- bare ::numeric over a jsonb text field fails the whole view on the first value that is not, and
-- the client's numOrNull already treats those as missing. Immutable and harmless, so the default
-- grant to anon is fine.
create or replace function public.wpbl_num(v text) returns numeric
language sql immutable parallel safe set search_path = '' as $$
  select case when v ~ '^\s*-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$' then v::numeric end
$$;

alter table public.wpbl_pitch_tracking
  add column if not exists pitcher_id text generated always as (raw->>'pitcher_id') stored,
  add column if not exists batter_id  text generated always as (raw->>'batter_id') stored,
  add column if not exists pitch_type text generated always as (raw->>'pitch_type') stored;

-- A pitcher's location map: kind = 'pitch', pitcher_id in (every feed id they have held), paged
-- by activity_id.
create index if not exists wpbl_pitch_tracking_pitcher_idx
  on public.wpbl_pitch_tracking (pitcher_id, activity_id) where kind = 'pitch';
create index if not exists wpbl_pitch_tracking_batter_idx
  on public.wpbl_pitch_tracking (batter_id);

-- The rows the board counts, with the payload's fields read once. A board pitch is any row with a
-- velocity that was thrown to a batter (the warmup rows carry neither batter nor pitcher); a batted
-- ball is any row with an exit velocity or a distance, of either kind. Same tests as
-- aggregateTracking, which this view exists to feed.
create or replace view public.wpbl_tracking_events with (security_invoker = true) as
select t.activity_id, t.game_id, extract(year from g.game_date)::int as season,
       g.counts_in_standings, g.game_type,
       t.pitcher_id, t.raw->>'pitcher_name' as pitcher_name,
       t.batter_id, t.raw->>'batter_name' as batter_name,
       t.release_speed, t.spin_rate_rpm, t.pitch_type,
       public.wpbl_num(t.raw->>'exit_speed') as exit_speed,
       public.wpbl_num(t.raw->>'launch_angle_deg') as launch_angle,
       public.wpbl_num(t.raw->>'distance') as distance,
       t.raw->>'hit_type' as hit_type,
       (t.release_speed > 0 and t.raw->>'batter_name' is not null) as board_pitch,
       (coalesce(public.wpbl_num(t.raw->>'exit_speed'), 0) > 0
         or coalesce(public.wpbl_num(t.raw->>'distance'), 0) > 0) as batted
from public.wpbl_pitch_tracking t
join public.wpbl_games g on g.id = t.game_id;
-- The browser reads the three below, not this one. It keeps the default grants all the same: an
-- invoker view checks the caller's rights on every relation under it, so revoking anon here would
-- refuse every read of the three.

-- Every game with tracking, one row each: Home's "new tracking" banner reads the ids, the board
-- its counts. Replaces paging every row's game_id. A game whose rows are all warmups still has
-- tracking, so it is listed with zero pitches.
create or replace view public.wpbl_tracked_games with (security_invoker = true) as
select game_id, season,
       count(*) filter (where board_pitch)::int as pitches,
       count(*) filter (where batted)::int as batted
from public.wpbl_tracking_events
group by game_id, season;

-- Each pitcher's board pitches in one game, summed. Velocity and spin leaders need only the count,
-- the sum and the top of each; the rescue needs the game and whether the group has a name.
create or replace view public.wpbl_tracking_pitchers with (security_invoker = true) as
select game_id, season, pitcher_id, pitcher_name,
       count(*)::int as pitches,
       sum(release_speed) as velo_sum, max(release_speed) as velo_max,
       (count(*) filter (where spin_rate_rpm > 0))::int as spins,
       sum(spin_rate_rpm) filter (where spin_rate_rpm > 0) as spin_sum,
       max(spin_rate_rpm) filter (where spin_rate_rpm > 0) as spin_max
from public.wpbl_tracking_events
where board_pitch
group by game_id, season, pitcher_id, pitcher_name;

-- The individual rows the board lists: the 12 fastest pitches, 12 hardest-hit balls and 12 longest,
-- per season AND per kind of game (counts_in_standings, game_type). Which games count is the
-- client's call (countsInStandings, the postseason cut above), and that call is a function of
-- exactly those two columns, so it keeps or drops each partition whole: the top 12 of the games
-- it keeps are always among the top 12s of the partitions it keeps. Ranked per game instead, the
-- same guarantee cost 36 rows a game, about 740 KB of JSON over a 60-game season. A row in two
-- lists is listed once; the client re-sorts each list from the same rows.
create or replace view public.wpbl_tracking_highlights with (security_invoker = true) as
select activity_id, game_id, season, pitcher_id, pitcher_name, batter_id, batter_name,
       release_speed, pitch_type, exit_speed, launch_angle, distance, hit_type
from (
  select e.*,
         case when board_pitch then row_number() over (
           partition by season, counts_in_standings, game_type, board_pitch
           order by release_speed desc, activity_id) end as by_velo,
         case when exit_speed > 0 then row_number() over (
           partition by season, counts_in_standings, game_type, exit_speed > 0
           order by exit_speed desc, activity_id) end as by_exit,
         case when distance > 0 then row_number() over (
           partition by season, counts_in_standings, game_type, distance > 0
           order by distance desc, activity_id) end as by_distance
  from public.wpbl_tracking_events e
) ranked
where by_velo <= 12 or by_exit <= 12 or by_distance <= 12;

-- Said outright rather than left to the default privileges, which depend on the role that runs this.
grant select on public.wpbl_tracking_events, public.wpbl_tracked_games, public.wpbl_tracking_pitchers,
  public.wpbl_tracking_highlights to anon, authenticated;
