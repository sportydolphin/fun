-- wpbl tracked seasons zones
-- Created 2026-12-19. Applied by scripts/migrate.mjs.
--
-- Each qualifying hitter's zone maps on their stored season row: Hard-hit%, exit velocity and
-- Swing% across the plate, smoothed and pulled toward the league (src/wpbl/derive/zoneMap.ts), for
-- the player page's Strike zone chart. Built from every pitch of the slice, which a player page
-- cannot read; stored here, the page reads its own row. Written by the same job under the same stamp
-- and version as `stats`. Null on rows below every stat's floor and on rows written before this.
-- Only the player page's read selects it: the board's reads name their columns.
alter table public.wpbl_tracked_seasons add column if not exists zones jsonb;
