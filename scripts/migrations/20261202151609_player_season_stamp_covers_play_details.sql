-- The player-season stamp covers RetroWPBL's play details.
--
-- Since PLAYER_SEASONS_VERSION 7 every stored row carries its player's batted balls (GB%, LD%, FB%
-- and PU% on the Stats boards), counted off wpbl_play_details. The stamp is how a reader knows the
-- stored rows still describe their inputs (20261014213423_wpbl_player_seasons.sql), so it has to
-- move when a detail does; without this, a correction from the RetroWPBL resolver would leave the
-- boards printing the old shares as current until some other input happened to change.
--
-- ONLY THE COLUMNS THE JOB READS (`DETAIL_SELECT` in src/wpbl/playDetails.ts), not the whole row:
-- `resolved_at` is rewritten by every resolver run, and hashing it would mark every season stale
-- each morning for nothing.
create or replace view public.wpbl_player_season_stamp with (security_invoker = true) as
select md5(concat_ws('|',
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select jsonb_build_array(id, game_date, start_time, status, status_detail, game_type, counts_in_standings,
      home_team_id, away_team_id, home_score, away_score, innings, live_state)::text as x
    from public.wpbl_games) g),
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select (to_jsonb(l) - 'created_at')::text as x from public.wpbl_batting_lines l) b),
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select (to_jsonb(l) - 'created_at')::text as x from public.wpbl_pitching_lines l) p),
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select (to_jsonb(pl) - 'id' - 'created_at')::text as x from public.wpbl_game_plays pl) y),
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select (to_jsonb(c) - 'id' - 'created_at')::text as x from public.wpbl_play_corrections c) c),
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select jsonb_build_array(id, name, team_id, position)::text as x from public.wpbl_players) r),
  (select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select jsonb_build_array(game_id, sequence, batted_ball, pickoffs_1b, pickoffs_2b, pickoffs_3b,
      runner_going, auto_balls, auto_strikes)::text as x
    from public.wpbl_play_details) d)
)) as stamp;

grant select on public.wpbl_player_season_stamp to anon, authenticated;
