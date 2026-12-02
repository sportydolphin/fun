-- RetroWPBL as the final layer: what the resolver writes, and where.
--
-- On Dec 1, 2026 the owner made RetroWPBL the final layer over the league feed. It is reviewed
-- against game video, and on the 44 plate appearances where logic alone can tell which source
-- is wrong, the feed was wrong 39 times. scripts/resolve-wpbl-retro.mjs lines every plate
-- appearance of ours up with theirs and writes their account where the two differ. This
-- migration gives it room to.

-- ─── wpbl_retro_events: their plays, as Chadwick reads them ─────────────────────
--
-- RetroWPBL writes standard Retrosheet event files, and the standard way to read one is Chadwick's
-- `cwevent`, which turns each play into Retrosheet's expanded fields: event type, where every
-- runner ended up, RBI, outs, who was on base before the play, the batted-ball type, the plate
-- appearance's pitch counts. A reader written here instead got hard-hit balls, runners safe on
-- errors and force-outs wrong on its first day. The sync runs cwevent and stores every field of
-- every event, so the resolver (and the box-score layer after it) read Retrosheet's own
-- definitions and nothing else has to install Chadwick.
--
-- Stored and never rendered, like wpbl_retro_records: no public read.
create table if not exists public.wpbl_retro_events (
  retro_game_id  text not null,
  -- Chadwick's EVENT_ID: the play's number within the game, counting every play record except a
  -- substitution (NP).
  event_id       int  not null,
  game_id        uuid not null references public.wpbl_games(id) on delete cascade,
  -- The fields every reader joins or filters on, typed.
  inning         int  not null,
  side           smallint not null check (side in (0, 1)),
  bat_id         text not null,
  pit_id         text,
  event_cd       int  not null,
  -- True on the event that ends a plate appearance.
  bat_event      boolean not null,
  -- Every field cwevent writes (-f 0-96 -x 0-66), under Chadwick's own names (`RUN1_DEST_ID`,
  -- `BATTEDBALL_CD`), as text, exactly as it printed them.
  fields         jsonb not null,
  chadwick       text not null,
  source_commit  text,
  synced_at      timestamptz not null default now(),
  primary key (retro_game_id, event_id)
);

create index if not exists wpbl_retro_events_game_idx on public.wpbl_retro_events (game_id, event_id);

comment on table public.wpbl_retro_events is
  'RetroWPBL plays in Chadwick cwevent fields, one row per event. Stored to resolve from, never rendered.';

alter table public.wpbl_retro_events enable row level security;

-- ─── wpbl_play_corrections: four more fields, one more source ──────────────────
--
-- The pitch sequence and the three counts derived from it. They are corrected together, always:
-- the feed's `balls`, `strikes` and `fouls` follow from its pitch letters on every one of the
-- 2,855 rows that carry them, and a play whose letters changed but whose counts did not would
-- contradict itself on the page.
alter table public.wpbl_play_corrections drop constraint if exists wpbl_play_corrections_field_check;
alter table public.wpbl_play_corrections add constraint wpbl_play_corrections_field_check check (field in (
  'batter_id', 'batter_name', 'pitcher_id', 'pitcher_name',
  'event_type', 'runs_scored', 'is_hit', 'is_scoring_play', 'narrative',
  'pitch_sequence', 'balls', 'strikes', 'fouls'
));

-- 'retrowpbl' is the resolver's own, kept apart from 'external' (the Sep 9 gap fill, which
-- fills plays the league published empty) for two reasons. The resolver owns its rows: it
-- rewrites or removes them when the transcriber corrects a game, and must never touch a row it
-- did not write. And the two mean different things to a reader: one is a play the league never
-- described, the other a play the league described differently.
alter table public.wpbl_play_corrections drop constraint if exists wpbl_play_corrections_source_check;
alter table public.wpbl_play_corrections add constraint wpbl_play_corrections_source_check check (
  source in ('video', 'derived', 'external', 'league', 'retrowpbl')
);

-- ─── wpbl_play_details: what the feed has no column for ────────────────────────
--
-- One row per plate appearance of ours that lines up with one of theirs, keyed the way the
-- corrections are, on (game_id, sequence), because wpbl-ingest regenerates play uuids.
--
-- Everything here is RetroWPBL's alone: the league has no pickoff count it keeps up (it stopped
-- logging pickoff attempts after Sep 6, 2026), no trajectory on a hit, no runner-in-motion
-- marker and no foul tip. Foul tips themselves are NOT here: they are a pitch, so they live in
-- the pitch sequence as `T`, where every pitch board already reads.
create table if not exists public.wpbl_play_details (
  game_id          uuid not null references public.wpbl_games(id) on delete cascade,
  sequence         int  not null,

  -- Where the PA came from: their game id and the Chadwick event that ended it, in
  -- wpbl_retro_events, so any value here can be traced to the play that produced it.
  retro_game_id    text not null,
  retro_event_id   int  not null,

  -- How the two accounts compared. `same`: identical. `resolved`: they differed and theirs was
  -- written over ours. `kept`: they differed and ours stands, because theirs cannot have happened
  -- (a five-ball walk). The resolver reports every `kept` row.
  status           text not null check (status in ('same', 'resolved', 'kept')),

  -- Ground ball, fly ball, line drive, popup, as RetroWPBL called it, for every ball in play
  -- including hits. One scorer for every call, so the rates are consistent. Null on a ball in
  -- play they did not classify, which a rate leaves out of its denominator.
  batted_ball      text check (batted_ball is null or batted_ball in ('G', 'F', 'L', 'P')),
  bunt             boolean not null default false,
  -- Their hit-location code (`78D`, `5S`), where they have recorded one. Still being added
  -- upstream, so mostly null.
  location         text,

  -- During this plate appearance: throws by the pitcher to first, second and third, throws by
  -- the catcher, pitches with a runner going, pitches the umpire awarded without one being
  -- thrown (pitch-clock violations and the like), and balks or other no-pitch calls.
  pickoffs_1b      smallint not null default 0,
  pickoffs_2b      smallint not null default 0,
  pickoffs_3b      smallint not null default 0,
  catcher_pickoffs smallint not null default 0,
  runner_going     smallint not null default 0,
  auto_balls       smallint not null default 0,
  auto_strikes     smallint not null default 0,
  no_pitches       smallint not null default 0,

  resolved_at      timestamptz not null default now(),
  primary key (game_id, sequence)
);

comment on table public.wpbl_play_details is
  'Per plate appearance, what only RetroWPBL records: batted-ball type, hit location, pickoffs, '
  'runner going, automatic balls and strikes. Written by resolve-wpbl-retro.';

-- Public read, like the corrections: this is part of what the site shows.
alter table public.wpbl_play_details enable row level security;
drop policy if exists "wpbl_play_details public read" on public.wpbl_play_details;
create policy "wpbl_play_details public read" on public.wpbl_play_details for select using (true);
grant select on public.wpbl_play_details to anon, authenticated;
