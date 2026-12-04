-- The player-season stamp covers RetroWPBL's defense (wpbl_play_details.fielders).
--
-- Since PLAYER_SEASONS_VERSION 8 every stored row carries its player's outs at each position
-- (`fieldOuts`, the Fielding board's Inn), and WAR's fielding runs were always credited to whoever
-- stood at a position. Both now read RetroWPBL's fielders where it has them, so a re-transcribed
-- lineup must move the stamp, or the boards keep printing the old innings as current.
--
-- The rest is 20261202151609 unchanged: only the columns the job reads (`DETAIL_SELECT`).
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
      runner_going, auto_balls, auto_strikes, fielders)::text as x
    from public.wpbl_play_details) d)
)) as stamp;

grant select on public.wpbl_player_season_stamp to anon, authenticated;
