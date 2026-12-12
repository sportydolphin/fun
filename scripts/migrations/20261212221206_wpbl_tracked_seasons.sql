-- wpbl tracked seasons
-- Created 2026-12-12. Applied by scripts/migrate.mjs.
--
-- wpbl_tracked_seasons: every player's Tracked-board figures and where they rank, computed once on a
-- schedule instead of in every reader's browser.
--
-- WHY. The player page's Tracked strip ranks a player's exit velocity, xwOBA, Chase%, expected whiff
-- rate and the rest against the league. Built in the browser that is every pitch of the season (11
-- pages), every tracked ball and every season's play log, on every player page opened cold. The
-- owner's rule (Dec 12, 2026) is speed on the reader's end first, so
-- scripts/compute-wpbl-tracked-seasons.ts runs the Tracked board's own code
-- (src/wpbl/derive/trackedSeason.ts) over the board's own reads and stores each player's result
-- here: the page reads a player's few rows.
--
-- ONE ROW PER (season, scope, player, role). Scope is 'regular', 'postseason' or 'all': unlike the
-- counts in wpbl_player_seasons, a percentile does not add, so "Both" is stored rather than summed.
-- `stats` is an array of { key, value, n, gate, rank, of, pct } in TRACKED_STATS' order; `rank`, `of`
-- and `pct` are against the players past the board's own gate for that stat, and null below it.
--
-- CURRENT, BY A MARKER THE DATABASE KEEPS, not by the stamp a reader checks for wpbl_player_seasons.
-- That fingerprint, extended to the radar's 10,849 pitches and their links, took 600 ms to answer
-- (Dec 12, 2026), on a read every player page would make. So the inputs mark themselves instead:
-- every table the figures read carries a trigger that sets `wpbl_tracked_inputs.changed_at` when a
-- row is inserted or deleted, or updated to something different. No writer has to remember it (the
-- reason wpbl_player_seasons turned down a version table bumped by its writers): the database does
-- it for the hand-deployed ingest, the drift job, the RetroWPBL resolver and a hand correction alike.
-- Each row stores `inputs_at`, the marker as the job read it BEFORE reading anything else, and a
-- reader shows a row only while `inputs_at` is at or past the live marker and the version is current.
-- A change from any path can hide the strip until the next run (hourly), never print a stale figure.
--
-- THE JOB STILL FINGERPRINTS, to tell a real change from churn. The ingest deletes and reinserts a
-- game's plays with new ids and identical content, which moves the marker and changes nothing. The
-- job reads `wpbl_tracked_season_stamp` (the player-season stamp plus the radar's rows, the links,
-- the roster columns the zone and attribution read, and the run environment) and, when it matches
-- the stored one, only moves `inputs_at` forward. That view is the job's alone: at 600 ms it is
-- not for readers, so anon and authenticated cannot select it. The radar's rows are hashed in key
-- order: sorted by their text they spilled to disk, and `raw` is hashed whole, since
-- wpbl_tracking_fills names a pitch by writing into it.
--
-- Written by the job with the service role; read by everyone, like the tracking it summarizes.

create table if not exists public.wpbl_tracked_seasons (
  season       integer not null,
  scope        text not null check (scope in ('regular', 'postseason', 'all')),
  player_id    text not null,
  role         text not null check (role in ('hitting', 'pitching')),
  stats        jsonb not null,
  stamp        text not null,
  inputs_at    timestamptz not null,
  version      integer not null,
  computed_at  timestamptz not null default now(),
  primary key (season, scope, player_id, role)
);

-- The page asks for one player's rows.
create index if not exists wpbl_tracked_seasons_player on public.wpbl_tracked_seasons (player_id, season);

alter table public.wpbl_tracked_seasons enable row level security;

drop policy if exists "WPBL tracked seasons are public" on public.wpbl_tracked_seasons;
create policy "WPBL tracked seasons are public" on public.wpbl_tracked_seasons for select using (true);

-- ── The marker: one row. ──
create table if not exists public.wpbl_tracked_inputs (
  id          boolean primary key default true check (id),
  changed_at  timestamptz not null default now()
);
insert into public.wpbl_tracked_inputs (id) values (true) on conflict (id) do nothing;

alter table public.wpbl_tracked_inputs enable row level security;
drop policy if exists "WPBL tracked inputs marker is public" on public.wpbl_tracked_inputs;
create policy "WPBL tracked inputs marker is public" on public.wpbl_tracked_inputs for select using (true);

-- Security definer, because the writers include the owner's browser (a hand correction), which has
-- no write on the marker. A trigger function cannot be called through the API, but it is revoked
-- all the same, by the rule in scripts/migrations/CLAUDE.md.
create or replace function public.wpbl_mark_tracked_inputs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- now() is the transaction's, so a bulk write marks once and every further row is a no-op.
  update public.wpbl_tracked_inputs set changed_at = now() where changed_at < now();
  return null;
end $$;
revoke all on function public.wpbl_mark_tracked_inputs() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'wpbl_games', 'wpbl_batting_lines', 'wpbl_pitching_lines', 'wpbl_game_plays', 'wpbl_play_corrections',
    'wpbl_play_details', 'wpbl_players', 'wpbl_pitch_tracking', 'wpbl_pitch_links', 'wpbl_run_environment'
  ] loop
    execute format('drop trigger if exists wpbl_tracked_inputs_write on public.%I', t);
    execute format('create trigger wpbl_tracked_inputs_write after insert or delete or truncate on public.%I
      for each statement execute function public.wpbl_mark_tracked_inputs()', t);
    -- An update marks only when the row became something else: the ingest rewrites rows it already
    -- holds, and a marker that moved on every run would hide the strip for nothing.
    execute format('drop trigger if exists wpbl_tracked_inputs_change on public.%I', t);
    execute format('create trigger wpbl_tracked_inputs_change after update on public.%I
      for each row when (old.* is distinct from new.*) execute function public.wpbl_mark_tracked_inputs()', t);
  end loop;
end $$;

-- ── The job's fingerprint. security_invoker, so it reads every table under the caller's own RLS. ──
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
  (select md5(coalesce(string_agg(to_jsonb(e)::text, ',' order by e.scope), '')) from public.wpbl_run_environment e)
)) as stamp;

revoke all on public.wpbl_tracked_season_stamp from anon, authenticated;
grant select on public.wpbl_tracked_season_stamp to service_role;
