-- wpbl tracked balls xslg
-- Created 2026-12-13. Applied by scripts/migrate.mjs.
--
-- Each stored ball's expected total bases, beside its xBA. A barrel (docs/SAVANT_PLAN.md) is a ball
-- whose own xBA is at least .500 and xSLG at least 1.500, Savant's rule under its speed table, so
-- the player rows' Barrel% is counted from the same two prices and can be checked here in SQL.
-- Null where xba is null: the same balls are priced or not.
alter table public.wpbl_tracked_balls
  add column if not exists xslg real check (xslg is null or (xslg >= 0 and xslg <= 4));
