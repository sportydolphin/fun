-- wpbl_retro_records and wpbl_retro_players: RetroWPBL's event files, stored as written.
--
-- WHY STORE THEM NOW. Until Dec 1, 2026 the rule was that RetroWPBL's play records are read,
-- added up and thrown away, so the site never held a second copy of the play-by-play. The
-- owner has since made RetroWPBL the final layer over the league feed: it is a video-reviewed
-- transcription, and on the 44 plate appearances where logic alone can tell which source is
-- wrong, the feed was wrong 39 times. A final layer needs its source on hand to be resolved
-- from, audited against and re-resolved when the transcriber corrects a game. The rule that
-- survives is narrower: these rows are stored, never rendered. Every surface reads the
-- resolved play log (wpbl_game_plays with wpbl_play_corrections over it), so there is still
-- one version of each play for a reader to see.
--
-- WHY NO PUBLIC READ. Row-level security is on with no policy, so only the service-role jobs
-- and a direct connection can read these. That is the "never rendered" rule made structural:
-- a component that reached for a raw record would get nothing back, in development as well.
--
-- Written by scripts/sync-wpbl-retro.mjs, which replaces a game's records whole on every run.
-- Used with the transcriber's permission (granted Aug 21, 2026, widened to their stats on
-- Dec 1, 2026).

create table if not exists public.wpbl_retro_records (
  -- Their game id ("NYH202608010"), and the record's position in that game's block of the
  -- event file. Position is the identity because Retrosheet records carry none of their own,
  -- and their order is meaningful: a plate appearance that spans a stolen base is two `play`
  -- records in a row, the second repeating the first's pitches.
  retro_game_id    text not null,
  idx              int  not null,
  game_id          uuid not null references public.wpbl_games(id) on delete cascade,

  -- The record type: info, start, sub, play, com, data, or one of the adjustments (radj,
  -- badj, padj, ladj, presadj). Open on purpose: a type this list did not foresee should be
  -- stored and noticed, not refused by a constraint in the middle of a sync.
  kind             text not null,

  -- `play` records, split out because every reader of this table wants them:
  -- play,inning,side,player,count,pitches,event. `side` is 0 for the visitors' turn at bat.
  -- `retro_player_id` is also the person on a start or sub record.
  inning           int,
  side             smallint check (side is null or side in (0, 1)),
  retro_player_id  text,
  count            text,
  pitches          text,
  event            text,

  -- The line exactly as the file has it. Everything above is a convenience derived from it,
  -- so a parsing mistake can be found and fixed from here without refetching anything.
  raw              text not null,

  -- The upstream commit the game was read at.
  source_commit    text,
  synced_at        timestamptz not null default now(),

  primary key (retro_game_id, idx)
);

create index if not exists wpbl_retro_records_game_idx
  on public.wpbl_retro_records (game_id, idx);

comment on table public.wpbl_retro_records is
  'RetroWPBL event files as written, one row per record. Stored to resolve from, never rendered.';

alter table public.wpbl_retro_records enable row level security;

-- Their player ids ("davim201") to ours.
--
-- WHY A STORED MAP AND NOT A NAME MATCH AT READ TIME. The two sources spell people
-- differently: their files have Addie Frank and Britt Apgar where the league's box score has
-- Adelaide Frank and Brittany Apgar, and the league's own play text disagrees with its box
-- score (Val Perez, Emi Saki). A name match repeated by every job is a guess repeated, and the
-- day two jobs guess differently they disagree about who batted. Matched once, by the sync,
-- against the league's box-score lines for the same game and team, and kept.
create table if not exists public.wpbl_retro_players (
  retro_id      text primary key,
  -- Null when nothing on our side matches yet. Those are reported by the sync, never guessed.
  player_id     uuid references public.wpbl_players(id) on delete set null,
  retro_name    text not null,
  -- exact: the same name after accents and case. surname: the only player with that surname
  -- on that team's box score that day. manual: set by hand, and a sync never overwrites it.
  matched_by    text check (matched_by is null or matched_by in ('exact', 'surname', 'manual')),
  -- Games in which the match was made. One player in every one of them, or there is no match.
  games         int not null default 0,
  updated_at    timestamptz not null default now()
);

create index if not exists wpbl_retro_players_player_idx
  on public.wpbl_retro_players (player_id);

comment on table public.wpbl_retro_players is
  'RetroWPBL player ids to wpbl_players, matched against box-score lines by sync-wpbl-retro.';

alter table public.wpbl_retro_players enable row level security;
