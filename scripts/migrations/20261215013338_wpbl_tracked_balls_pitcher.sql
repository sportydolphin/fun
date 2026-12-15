-- wpbl tracked balls pitcher
-- Created 2026-12-15. Applied by scripts/migrate.mjs.
--
-- Each stored ball's pitcher and the team in the field, so the search box can answer from the
-- pitcher's side: "hardest-hit ball off Sato", "longest home run allowed by the Hunters". Until now a
-- ball carried only its batter, and those questions had nothing to read but every pitch.
--
-- `pitcher_id` is the play's, which is the corrected play log's (RetroWPBL's responsible pitcher where
-- it has one). `pitcher_team_id` is the team in the field for that half-inning: the home team in the
-- top, the visitors in the bottom, from the schedule, never the roster's team now. Null on rows the
-- tracked-seasons job wrote before this, until its next run fills them.
alter table public.wpbl_tracked_balls
  add column if not exists pitcher_id text,
  add column if not exists pitcher_team_id text;

-- The pitcher's-side records and the hardest-hit home run: a season's top few by exit speed.
create index if not exists wpbl_tracked_balls_hardest
  on public.wpbl_tracked_balls (season, postseason, exit desc nulls last);
