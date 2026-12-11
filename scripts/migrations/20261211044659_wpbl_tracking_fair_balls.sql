-- wpbl tracking fair balls
-- Created 2026-12-11. Applied by scripts/migrate.mjs.
--
-- FOUL BALLS WERE COUNTED AS BALLS IN PLAY. TrackMan reads an exit speed off every ball a batter
-- hits, fouls included, and its /hits record (wpbl_batted_balls) marks a foul with play_result
-- 'Undefined': 1,018 of 2026's 2,908 readings, 921 of them landing outside the foul lines. The
-- board's exit-velocity average and its hardest and longest lists read every one, so a batter who
-- fouls off a lot of pitches ranked low on the average (fair balls average 72.7 mph, the board
-- said 69), and a long foul could top "Longest tracked hits". A foul caught for an out is 'Out',
-- not 'Undefined', and stays: it was put in play.
--
-- A reading with no /hits row, or one whose play_result is null (210, mostly the two August games
-- read before /hits was), counts as fair. Dropping them would lose real balls in play; keeping them
-- keeps at most the few fouls among them.
--
-- 1. wpbl_tracking_events gains three columns at its end (create or replace allows only that):
--    `horizontal_break` for the league's pitch-type table, and `fair` and `spray_angle` from
--    /hits. `spray_angle` is degrees from straight away center, negative toward third base.
-- 2. wpbl_tracking_batters counts fair balls only, and gains `hard`: balls at or above
--    WPBL_HARD_HIT_MPH (src/wpbl/tracking.ts; change both or neither). MLB's 95 mph would make
--    almost every ball in this league soft; 85 is about the top quarter (437 of 1,890, 23%).
--    And the launch angle, as a sum and in Statcast's four bands (ground ball under 10 degrees,
--    line drive to 25, fly ball to 50, popup above), so a batter's page can set its mix against
--    the league's from the rows the board already reads. The bands are by angle, not the radar's
--    own hit_type, which is 'Undefined' on every foul and missing on 210 more.
-- 3. wpbl_tracking_highlights ranks exit speed and distance over fair balls only, and carries
--    `fair` at its end: a row there for its velocity can still be a foul with an exit speed, and
--    the client must not list it among the hardest hit.
-- 4. wpbl_tracking_pitch_types: one row per game, pitcher and pitch type, so the board can
--    compare every pitcher's sliders across the league without reading pitches whole. The feed's
--    own types only: a pitch the radar left untyped stays out of it (the player page estimates
--    those, and an estimate does not belong in a league ranking).

create index if not exists wpbl_batted_balls_event_idx on public.wpbl_batted_balls (provider_event_id);

create or replace view public.wpbl_tracking_events with (security_invoker = true) as
select t.activity_id,
       t.game_id,
       extract(year from g.game_date)::integer as season,
       g.counts_in_standings,
       g.game_type,
       t.pitcher_id,
       t.raw ->> 'pitcher_name' as pitcher_name,
       t.batter_id,
       t.raw ->> 'batter_name' as batter_name,
       t.release_speed,
       case when t.spin_rate_rpm < 3000 then t.spin_rate_rpm else null end as spin_rate_rpm,
       t.pitch_type,
       case
         when wpbl_num(t.raw ->> 'exit_speed') > 105 and wpbl_num(t.raw ->> 'launch_angle_deg') < -20 then null
         else wpbl_num(t.raw ->> 'exit_speed')
       end as exit_speed,
       wpbl_num(t.raw ->> 'launch_angle_deg') as launch_angle,
       wpbl_num(t.raw ->> 'distance') as distance,
       t.raw ->> 'hit_type' as hit_type,
       t.release_speed > 0 and (t.raw ->> 'batter_name') is not null as board_pitch,
       coalesce(wpbl_num(t.raw ->> 'exit_speed'), 0) > 0 or coalesce(wpbl_num(t.raw ->> 'distance'), 0) > 0 as batted,
       t.horizontal_break,
       coalesce(h.play_result, '') <> 'Undefined' as fair,
       coalesce(h.spray_angle_deg, wpbl_num(t.raw ->> 'horizontal_angle_deg')) as spray_angle
from public.wpbl_pitch_tracking t
join public.wpbl_games g on g.id = t.game_id
-- One /hits row per event in 2026 (2,908 of 2,908); the limit keeps a repeat from doubling a pitch.
left join lateral (
  select b.play_result, b.spray_angle_deg from public.wpbl_batted_balls b
  where t.play_id is not null and b.provider_event_id = t.play_id
  order by b.hit_id limit 1
) h on true;

create or replace view public.wpbl_tracking_batters with (security_invoker = true) as
select game_id, season, batter_id, batter_name,
       count(*)::int as balls,
       sum(exit_speed) as exit_sum, max(exit_speed) as exit_max,
       (count(*) filter (where exit_speed >= 85))::int as hard,
       (count(*) filter (where launch_angle is not null))::int as angles,
       sum(launch_angle) as angle_sum,
       (count(*) filter (where launch_angle < 10))::int as grounders,
       (count(*) filter (where launch_angle >= 10 and launch_angle < 25))::int as liners,
       (count(*) filter (where launch_angle >= 25 and launch_angle < 50))::int as flies,
       (count(*) filter (where launch_angle >= 50))::int as popups
from public.wpbl_tracking_events
where exit_speed > 0 and fair
group by game_id, season, batter_id, batter_name;

create or replace view public.wpbl_tracking_highlights with (security_invoker = true) as
select activity_id, game_id, season, pitcher_id, pitcher_name, batter_id, batter_name,
       release_speed, pitch_type, exit_speed, launch_angle, distance, hit_type, fair
from (
  select e.*,
         case when e.board_pitch then row_number() over (
           partition by e.season, e.counts_in_standings, e.game_type, e.board_pitch
           order by e.release_speed desc, e.activity_id) end as by_velo,
         case when e.exit_speed > 0 and e.fair then row_number() over (
           partition by e.season, e.counts_in_standings, e.game_type, (e.exit_speed > 0 and e.fair)
           order by e.exit_speed desc, e.activity_id) end as by_exit,
         case when e.distance > 0 and e.fair then row_number() over (
           partition by e.season, e.counts_in_standings, e.game_type, (e.distance > 0 and e.fair)
           order by e.distance desc, e.activity_id) end as by_distance
  from public.wpbl_tracking_events e
) ranked
where by_velo <= 12 or by_exit <= 12 or by_distance <= 12;

create view public.wpbl_tracking_pitch_types with (security_invoker = true) as
select game_id, season, pitcher_id, pitcher_name, pitch_type,
       count(*)::int as pitches,
       sum(release_speed) as velo_sum,
       (count(*) filter (where spin_rate_rpm > 0))::int as spins,
       sum(spin_rate_rpm) filter (where spin_rate_rpm > 0) as spin_sum,
       (count(*) filter (where horizontal_break is not null))::int as breaks,
       sum(horizontal_break) as hbreak_sum
from public.wpbl_tracking_events
where board_pitch and pitch_type is not null and pitch_type not in ('Undefined', 'Other')
group by game_id, season, pitcher_id, pitcher_name, pitch_type;

grant select on public.wpbl_tracking_pitch_types to anon, authenticated;
