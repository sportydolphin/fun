-- wpbl_pitch_links: which logged pitch in wpbl_game_plays each TrackMan pitch is.
-- Created 2026-12-11. Applied by scripts/migrate.mjs.
--
-- TrackMan's play_id names nothing in our play log, and the two lists do not agree pitch for pitch
-- (pickoff throws and warmups the radar caught, pitches it missed, calls read differently), so
-- scripts/link-wpbl-pitches.mjs aligns them and writes the answer here. It is what puts a pitch's
-- speed and type on the play-by-play and a play's result on its last pitch.
--
-- A TABLE OF ITS OWN, not columns on wpbl_pitch_tracking: that table is a mirror the ingest
-- upserts from the feed, and this is derived from it and from the corrected play log together.
--
-- Keyed on the play's (game_id, sequence), never its uuid, because the ingest upserts plays on that
-- pair. `pitch_index` is 1-based within the play's pitch_sequence as corrected, and `code` is the
-- scorer's letter there, which a reader takes over TrackMan's call on a 'conflict'.
--
-- Written only by the script, as the database owner. Public read, like the tracking it links. Not
-- in archive/: the script rebuilds every row from tables that are.

create table if not exists public.wpbl_pitch_links (
  activity_id    text primary key references public.wpbl_pitch_tracking (activity_id) on delete cascade,
  game_id        uuid not null references public.wpbl_games (id) on delete cascade,
  play_sequence  integer not null,
  pitch_index    integer not null check (pitch_index >= 1),
  code           text not null,
  match          text not null check (match in ('exact', 'nocall', 'conflict')),
  linker_version integer not null,
  linked_at      timestamptz not null default now(),
  unique (game_id, play_sequence, pitch_index)
);

alter table public.wpbl_pitch_links enable row level security;

drop policy if exists "WPBL pitch links are public" on public.wpbl_pitch_links;
create policy "WPBL pitch links are public" on public.wpbl_pitch_links for select using (true);

drop policy if exists "Owner writes WPBL pitch links (insert)" on public.wpbl_pitch_links;
drop policy if exists "Owner writes WPBL pitch links (update)" on public.wpbl_pitch_links;
drop policy if exists "Owner writes WPBL pitch links (delete)" on public.wpbl_pitch_links;
create policy "Owner writes WPBL pitch links (insert)" on public.wpbl_pitch_links
  for insert with check ((select public.is_site_owner()));
create policy "Owner writes WPBL pitch links (update)" on public.wpbl_pitch_links
  for update using ((select public.is_site_owner())) with check ((select public.is_site_owner()));
create policy "Owner writes WPBL pitch links (delete)" on public.wpbl_pitch_links
  for delete using ((select public.is_site_owner()));
