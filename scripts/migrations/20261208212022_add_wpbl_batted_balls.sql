-- add wpbl batted balls
-- Created 2026-12-08. Applied by scripts/migrate.mjs.
--
-- TrackMan's batted-ball record, from the league's partner endpoint `/v1/games/{id}/hits`
-- (needs WPBL_API_KEY, given to us Dec 8, 2026). It is not a copy of the `kind = 'hit'` rows in
-- wpbl_pitch_tracking: for the two games tracked in 2026 it holds 150 batted balls where
-- /activity holds 89, shares no ids with it, and carries what /activity never does: projected
-- distance, spray angle, hang time and the play's result. Those are what a spray chart and a
-- distance leaderboard need.
--
-- Keyed on the league's `hit_id` (session:play:hit), stable per event, so the ingest upserts.
-- `provider_event_id` is TrackMan's play id, the same value as wpbl_pitch_tracking.play_id,
-- which is how a batted ball finds its pitch. The batter and pitcher ids here are TrackMan's own
-- (e.g. 1000589381), not the league's, so they stay in `raw` and are joined through the pitch.
--
-- Written only by the service role (wpbl-ingest). Public read, like wpbl_pitch_tracking; the
-- owner's write policies are split per command, the shape the Nov 7, 2026 migration gave every
-- owner-written table so a SELECT evaluates one policy.

create table if not exists public.wpbl_batted_balls (
  hit_id             text primary key,
  game_id            uuid not null references public.wpbl_games (id) on delete cascade,
  provider_event_id  text,
  sequence           int,
  occurred_at        timestamptz,
  inning             int,
  half               text,
  outs               int,
  play_result        text,
  hit_type           text,
  exit_velocity_mph  numeric,
  launch_angle_deg   numeric,
  spray_angle_deg    numeric,
  projected_distance numeric,
  hang_time_seconds  numeric,
  raw                jsonb not null,
  created_at         timestamptz not null default now()
);
create index if not exists wpbl_batted_balls_game_idx on public.wpbl_batted_balls (game_id);

alter table public.wpbl_batted_balls enable row level security;

drop policy if exists "WPBL batted balls are public" on public.wpbl_batted_balls;
create policy "WPBL batted balls are public" on public.wpbl_batted_balls for select using (true);

drop policy if exists "Owner writes WPBL batted balls (insert)" on public.wpbl_batted_balls;
drop policy if exists "Owner writes WPBL batted balls (update)" on public.wpbl_batted_balls;
drop policy if exists "Owner writes WPBL batted balls (delete)" on public.wpbl_batted_balls;
create policy "Owner writes WPBL batted balls (insert)" on public.wpbl_batted_balls
  for insert with check ((select public.is_site_owner()));
create policy "Owner writes WPBL batted balls (update)" on public.wpbl_batted_balls
  for update using ((select public.is_site_owner())) with check ((select public.is_site_owner()));
create policy "Owner writes WPBL batted balls (delete)" on public.wpbl_batted_balls
  for delete using ((select public.is_site_owner()));
