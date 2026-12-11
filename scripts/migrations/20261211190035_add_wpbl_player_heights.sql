-- wpbl_players.height_in, height_source, height_grade: each player's listed height.
-- Created 2026-12-11. Applied by scripts/migrate.mjs; filled by scripts/set-wpbl-heights.mjs.
--
-- WHY A HEIGHT AT ALL: the strike zone's top and bottom are a fraction of the batter's height
-- (MLB's ABS zone is 27% and 53.5% of standing height). Without one, every batter is graded
-- against one league-wide box, and 2026's calls show the umpires did adjust: at 3.1 to 3.5 ft,
-- 32% of takes were strikes on batters 5'4" and under, against 61 to 70% on everyone taller.
--
-- WHY HERE AND NOT THE FEED: the league's stats API and its website both have a height field,
-- empty for every player (checked Dec 11, 2026). These come from team, federation and college
-- rosters and Baseball-Reference's Bullpen wiki; scripts/wpbl-heights.json keeps each source.
-- If the league ever fills its own field, that becomes the source and this the fallback.
--
-- Columns on the player rather than a table of their own: the app already reads wpbl_players
-- whole and caches it, so the player page and the umpire engine get the height with no new read.
-- The ingest writes this table only by naming its columns, so it never touches these.
--
-- height_grade is how far to trust the number: 'A' a team, federation or college roster (or two
-- sources that agree), 'B' the Bullpen wiki alone, 'C' a news story or recruiting profile.

alter table public.wpbl_players
  add column if not exists height_in smallint check (height_in between 48 and 84),
  add column if not exists height_source text,
  add column if not exists height_grade text check (height_grade in ('A', 'B', 'C'));

alter table public.wpbl_players
  drop constraint if exists wpbl_players_height_whole;
alter table public.wpbl_players
  add constraint wpbl_players_height_whole
  check ((height_in is null) = (height_source is null) and (height_in is null) = (height_grade is null));
