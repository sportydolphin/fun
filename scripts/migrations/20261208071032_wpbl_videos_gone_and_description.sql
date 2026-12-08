-- wpbl_videos: hide what YouTube no longer plays, and keep each upload's description.
--
-- GONE. The sync mirrors uploads and never removed one, so a video the league deleted, made
-- private, or scheduled as a stream that never aired stayed on the Watch page as a player reading
-- "Video unavailable" (lQRl7PnFv5U, removed; 36MGGNcxYe8, a postgame press conference stream that
-- never started, listed as a second copy of the one that did). The sync's details step now stamps
-- `gone_at` when the Data API stops returning a video, or a scheduled stream is a day past its
-- start with no broadcast, and clears it if the video comes back. The public read hides those rows,
-- so every surface (the Watch page, Game Center, a shared link to the video) stops offering it
-- without any reader-side filter to forget. The service role still sees them, which is what lets
-- the sync clear the stamp.
--
-- DESCRIPTION. Most of the league's Shorts name nobody in the title ("THE BELLS FORCE GAME 5!")
-- and the player in the description ("Absolute cinema from Andréanne Leblanc!"), so the clip tagger
-- reads both. Filled by the same details step; the reader never selects it.

alter table public.wpbl_videos add column if not exists gone_at timestamptz;
alter table public.wpbl_videos add column if not exists description text;

drop policy if exists "WPBL videos are public" on public.wpbl_videos;
create policy "WPBL videos are public" on public.wpbl_videos for select using (gone_at is null);

-- The two the Dec 7, 2026 audit found, checked by hand that day; the sync keeps it from here.
update public.wpbl_videos set gone_at = now() where video_id in ('lQRl7PnFv5U', '36MGGNcxYe8') and gone_at is null;
