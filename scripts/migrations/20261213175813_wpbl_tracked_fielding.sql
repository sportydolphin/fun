-- wpbl tracked fielding
-- Created 2026-12-13. Applied by scripts/migrate.mjs.
--
-- THE RADAR'S FIELDING IN THE STORED SEASONS (src/wpbl/derive/trackedFielding.ts): outfield catch
-- probability from each ball's landing and hang time, and catcher pop times on steals of second.
--
-- 1. wpbl_tracking_events gains three columns at its end (create or replace allows only that):
--    `hang_time` from /hits (wpbl_batted_balls), and `pop_time` and `exchange_time`, which the
--    radar puts in a pitch's raw record when the catcher threw after it (158 of 2026's pitches).
--    The body is 20261211044659's with the lateral join reading one more column.
-- 2. wpbl_tracked_seasons takes a third role, 'fielding'.
-- 3. wpbl_batted_balls joins the tables whose writes move the tracked-inputs marker, and the job's
--    fingerprint, since the hang time is now an input. Left out, a /hits correction would leave the
--    stored outfield figures marked current while they described the old ball.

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
       coalesce(h.spray_angle_deg, wpbl_num(t.raw ->> 'horizontal_angle_deg')) as spray_angle,
       h.hang_time_seconds as hang_time,
       wpbl_num(t.raw ->> 'pop_time_seconds') as pop_time,
       wpbl_num(t.raw ->> 'exchange_time_seconds') as exchange_time
from public.wpbl_pitch_tracking t
join public.wpbl_games g on g.id = t.game_id
-- One /hits row per event in 2026 (2,908 of 2,908); the limit keeps a repeat from doubling a pitch.
left join lateral (
  select b.play_result, b.spray_angle_deg, b.hang_time_seconds from public.wpbl_batted_balls b
  where t.play_id is not null and b.provider_event_id = t.play_id
  order by b.hit_id limit 1
) h on true;

alter table public.wpbl_tracked_seasons drop constraint if exists wpbl_tracked_seasons_role_check;
alter table public.wpbl_tracked_seasons add constraint wpbl_tracked_seasons_role_check
  check (role in ('hitting', 'pitching', 'fielding'));

drop trigger if exists wpbl_tracked_inputs_write on public.wpbl_batted_balls;
create trigger wpbl_tracked_inputs_write after insert or delete or truncate on public.wpbl_batted_balls
  for each statement execute function public.wpbl_mark_tracked_inputs();
-- An update marks only when the row became something else: the ingest rewrites rows it already holds.
drop trigger if exists wpbl_tracked_inputs_change on public.wpbl_batted_balls;
create trigger wpbl_tracked_inputs_change after update on public.wpbl_batted_balls
  for each row when (old.* is distinct from new.*) execute function public.wpbl_mark_tracked_inputs();

-- The fingerprint, 20261212221206's with the batted balls' columns the figures read.
create or replace view public.wpbl_tracked_season_stamp with (security_invoker = true) as
select md5(concat_ws('|',
  (select stamp from public.wpbl_player_season_stamp),
  (select md5(coalesce(string_agg(x, ',' order by activity_id), '')) from (
    select activity_id, jsonb_build_array(activity_id, game_id, kind, pitch_type, pitcher_id, batter_id,
      release_speed, spin_rate_rpm, extension, vertical_break, horizontal_break, plate_location_height,
      md5(raw::text))::text as x
    from public.wpbl_pitch_tracking) t),
  (select md5(coalesce(string_agg(x, ',' order by activity_id), '')) from (
    select activity_id, jsonb_build_array(activity_id, game_id, play_sequence, pitch_index, code, match)::text as x
    from public.wpbl_pitch_links) l),
  (select md5(coalesce(string_agg(x, ',' order by id), '')) from (
    select id, jsonb_build_array(id, api_id, api_ids, bats, throws, height_in)::text as x
    from public.wpbl_players) r),
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.scope), '')) from public.wpbl_run_environment e),
  (select md5(coalesce(string_agg(x, ',' order by hit_id), '')) from (
    select hit_id, jsonb_build_array(hit_id, provider_event_id, play_result, spray_angle_deg, hang_time_seconds)::text as x
    from public.wpbl_batted_balls) b)
)) as stamp;

revoke all on public.wpbl_tracked_season_stamp from anon, authenticated;
grant select on public.wpbl_tracked_season_stamp to service_role;
