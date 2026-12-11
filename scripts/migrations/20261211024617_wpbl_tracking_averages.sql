-- wpbl tracking averages
-- Created 2026-12-11. Applied by scripts/migrate.mjs.
--
-- With every 2026 game tracked, the Tracking board can rank season averages, not only single
-- readings: one pitch or one swing says little about a player, 300 of them say a lot. Two averages
-- the existing views could not give:
--
-- 1. Fastball velocity. `velo_sum` averages every pitch, so a pitcher who throws more breaking balls
--    ranks slower for it. The fastball columns are appended, which `create or replace` allows, so
--    the board's existing select is untouched. "Fastball" is the same test as pitchTypeKey in
--    src/wpbl/trackingReadings.ts (the feed's Fastball, and its rare FourSeam/TwoSeamFastBall);
--    change both or neither.
-- 2. Exit velocity per batter: a new view, one row per game and batter, grouped on the server like
--    the other three, so it grows with batters rather than with balls. Exit speed is the events
--    view's, so a ball the radar read into the ground is already out.

create or replace view public.wpbl_tracking_pitchers with (security_invoker = true) as
select game_id, season, pitcher_id, pitcher_name,
       count(*)::int as pitches,
       sum(release_speed) as velo_sum, max(release_speed) as velo_max,
       (count(*) filter (where spin_rate_rpm > 0))::int as spins,
       sum(spin_rate_rpm) filter (where spin_rate_rpm > 0) as spin_sum,
       max(spin_rate_rpm) filter (where spin_rate_rpm > 0) as spin_max,
       (count(*) filter (where pitch_type ~* '^(fastball|(fourseam|twoseam)(fastball)?)$'))::int as fastballs,
       sum(release_speed) filter (where pitch_type ~* '^(fastball|(fourseam|twoseam)(fastball)?)$') as fb_velo_sum
from public.wpbl_tracking_events
where board_pitch
group by game_id, season, pitcher_id, pitcher_name;

create view public.wpbl_tracking_batters with (security_invoker = true) as
select game_id, season, batter_id, batter_name,
       count(*)::int as balls,
       sum(exit_speed) as exit_sum, max(exit_speed) as exit_max
from public.wpbl_tracking_events
where exit_speed > 0
group by game_id, season, batter_id, batter_name;

grant select on public.wpbl_tracking_batters to anon, authenticated;
