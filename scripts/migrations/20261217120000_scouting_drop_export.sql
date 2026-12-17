-- scouting drop export
-- Created 2026-12-17. Applied by scripts/migrate.mjs.
--
-- The hub's CSV export is gone: two of its publishers' terms forbid republishing what it holds
-- (src/scouting/sources.ts), and a file can be passed on in a way a sign-in page cannot. This was
-- the export's only server side, a log write the browser called before building the file. Past
-- `export` rows stay in scout_access_log as the record of what left.
-- Apply after the page without the button is live: a tab still open on the old page gets an
-- error from its CSV button rather than a file, which is the point.

drop function if exists public.scout_note_export(text);
