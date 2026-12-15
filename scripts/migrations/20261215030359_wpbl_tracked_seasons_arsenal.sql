-- wpbl tracked seasons arsenal
-- Created 2026-12-15. Applied by scripts/migrate.mjs.
--
-- Each pitcher's pitch types on their stored season row: count, usage, velocity, spin, break, the
-- stuff grade and whiff rate, by the feed's type, as the Tracked board's pitch-type table draws them
-- (src/wpbl/derive/pitchArsenal.ts). The table builds them from every pitch of the season, a read
-- the search box cannot make on a keystroke; stored here, "Sato slider spin" or "fastest curveball"
-- reads one row a pitcher. Beside `splits`, the hitters' own by-pitch figures, and written by the
-- same job under the same stamp and version. Null on a hitter's row and on rows written before this.
alter table public.wpbl_tracked_seasons add column if not exists arsenal jsonb;
