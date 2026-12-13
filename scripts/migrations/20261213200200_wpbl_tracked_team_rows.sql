-- wpbl tracked team rows
-- Created 2026-12-13. Applied by scripts/migrate.mjs.
--
-- wpbl_tracked_seasons takes two more roles, 'team_hitting' and 'team_pitching': each team's tracked
-- season for the Teams table's Tracked view, written by the same job from the same code
-- (trackedTeamRows in src/wpbl/derive/trackedSeason.ts). On those rows `player_id` holds the team's
-- id. Their own roles rather than 'hitting' and 'pitching' so the Players table, which reads every
-- row of a season and slice, can never list a team as a player. No new table: the rows share the
-- players' marker, version and fingerprint, so the two views can never be current at different times.

alter table public.wpbl_tracked_seasons drop constraint if exists wpbl_tracked_seasons_role_check;
alter table public.wpbl_tracked_seasons add constraint wpbl_tracked_seasons_role_check
  check (role in ('hitting', 'pitching', 'fielding', 'team_hitting', 'team_pitching'));
