-- wpbl tracked balls
-- Created 2026-12-13. Applied by scripts/migrate.mjs.
--
-- wpbl_tracked_balls: every fair ball in play the radar read and the linker tied to its play
-- (wpbl_pitch_links, code P), with what came of it and its xBA, computed once by the tracked-seasons
-- job (scripts/compute-wpbl-tracked-seasons.ts) instead of in every reader's browser.
--
-- WHY STORED. A ball's xBA comes from the contact model (src/wpbl/derive/expectedStats.ts), fit to
-- every tracked ball the league has, both kinds of game, against the whole corrected play log. A game
-- page that priced its own balls would read all of that to show a few dozen numbers, and the recap
-- engine also runs in Deno at the final, where none of it is at hand. The owner's rule (Dec 12, 2026):
-- a league-wide figure is stored and read in a few rows. So the play-by-play's xBA and the recap's
-- "Hardest-hit out" and "Unluckiest out" read one game's rows, and the search box's "longest home run"
-- reads the top few of a season, both by index.
--
-- ONE ROW PER BALL, keyed by its play. `result` is the batter's (expectedStats' contactResult: an
-- error or a fielder's choice is an out, as in batting average); `batter_out` says the batter was
-- actually put out, so a ball the shortstop booted is never a recap's "Hardest-hit out". `team_id` is
-- the batter's team on that game's box-score line, never the roster's. `xba` is null where the radar's
-- exit speed or launch angle was dropped (wpbl_tracking_events drops the misreads); `distance` is
-- TrackMan's projected carry in feet, null where it has none. `postseason` is the schedule's word
-- (countsInStandings), so a playoff ball never answers a regular-season question.
--
-- CURRENT BY THE SAME MARKER AND FINGERPRINT AS wpbl_tracked_seasons, and with the same version
-- (TRACKED_SEASONS_VERSION): the job writes both tables from one read, in one transaction, so a ball's
-- xBA and the season figures built from the same model can never be current at different times. A
-- reader shows rows only while `inputs_at` is at or past wpbl_tracked_inputs.changed_at. The radar's
-- distance and the play log are already in the fingerprint (`raw` and wpbl_game_plays).
--
-- Written by the job with the service role; read by everyone, like the tracking it comes from.

create table if not exists public.wpbl_tracked_balls (
  game_id        text not null,
  play_sequence  integer not null,
  season         integer not null,
  postseason     boolean not null,
  batter_id      text,
  team_id        text,
  result         text not null check (result in ('out', 'single', 'double', 'triple', 'hr')),
  batter_out     boolean not null,
  exit           real,
  launch         real,
  distance       real,
  xba            real check (xba is null or (xba >= 0 and xba <= 1)),
  stamp          text not null,
  inputs_at      timestamptz not null,
  version        integer not null,
  computed_at    timestamptz not null default now(),
  primary key (game_id, play_sequence)
);

-- The search box's records: a season's longest home runs, by kind of game.
create index if not exists wpbl_tracked_balls_longest
  on public.wpbl_tracked_balls (season, postseason, result, distance desc nulls last);

alter table public.wpbl_tracked_balls enable row level security;

drop policy if exists "WPBL tracked balls are public" on public.wpbl_tracked_balls;
create policy "WPBL tracked balls are public" on public.wpbl_tracked_balls for select using (true);
