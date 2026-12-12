-- A hitter's season against fastballs, breaking balls and offspeed pitches, for the player page.
-- Stored beside the figures (TRACKED_SEASONS_VERSION 2) rather than computed on the page: the page
-- would otherwise read every pitch the hitter saw and the season's play log to count them.
-- Null for a pitcher's row and for a hitter with no typed pitch.
alter table public.wpbl_tracked_seasons add column if not exists splits jsonb;
