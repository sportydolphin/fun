-- wpbl tracking misreads
-- Created 2026-12-11. Applied by scripts/migrate.mjs.
--
-- The league published TrackMan for all 40 finals of 2026 on Dec 8-10 (10,849 rows), and two kinds
-- of reading in it are the radar's mistakes, not the game's. Left in, they top the very boards built
-- on them: the "hardest hit" of the season and a fan-award shortlist line both came from one.
--
-- 1. Spin read at about twice its true rate. Every reading at or above 3,000 rpm (51 rows) sits 1.8
--    to 2.25 times the median of the same pitcher's same pitch, after a gap in the distribution
--    between 2,750 and 3,000 that nothing honest falls into. Jaida Lee's fastballs spin about
--    1,750; one reads 3,557.
-- 2. An exit speed on a ball driven into the ground. 113.7 and 110.9 mph, at -27 and -46 degrees,
--    that went 8 and 2 feet; the next-hardest ball of the season is 104.9, a 252-foot line drive.
--    A ball hit hard enough to beat every honest reading by 6 mph does not stop in two steps.
--
-- Only the reading is dropped, never the row: the pitch still counts, its velocity still ranks, and
-- a batted ball keeps its distance. The same two tests are TRACKING_SPIN_MAX and trustedExit in
-- src/wpbl/tracking.ts, which the game page's own read of the table applies; change both or neither.
-- `create or replace` with the same columns, so the three views over this one are untouched.

create or replace view public.wpbl_tracking_events with (security_invoker = true) as
select t.activity_id, t.game_id, extract(year from g.game_date)::int as season,
       g.counts_in_standings, g.game_type,
       t.pitcher_id, t.raw->>'pitcher_name' as pitcher_name,
       t.batter_id, t.raw->>'batter_name' as batter_name,
       t.release_speed,
       case when t.spin_rate_rpm < 3000 then t.spin_rate_rpm end as spin_rate_rpm,
       t.pitch_type,
       -- Written as "misread, then null" so a missing launch angle keeps its exit speed.
       case when public.wpbl_num(t.raw->>'exit_speed') > 105
             and public.wpbl_num(t.raw->>'launch_angle_deg') < -20 then null
            else public.wpbl_num(t.raw->>'exit_speed') end as exit_speed,
       public.wpbl_num(t.raw->>'launch_angle_deg') as launch_angle,
       public.wpbl_num(t.raw->>'distance') as distance,
       t.raw->>'hit_type' as hit_type,
       (t.release_speed > 0 and t.raw->>'batter_name' is not null) as board_pitch,
       (coalesce(public.wpbl_num(t.raw->>'exit_speed'), 0) > 0
         or coalesce(public.wpbl_num(t.raw->>'distance'), 0) > 0) as batted
from public.wpbl_pitch_tracking t
join public.wpbl_games g on g.id = t.game_id;
