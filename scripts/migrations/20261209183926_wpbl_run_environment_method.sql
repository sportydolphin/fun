-- wpbl_run_environment.method: which run-expectancy table the stored weights were priced from.
--
-- WHY. A reader trusts the stored row when its final_games matches the schedule. In Dec 2026 the
-- table itself changed (src/league/reModel.ts steadies rare cells with the rest of the table), with
-- no new game to move the count, so the old weights would have kept matching all offseason. The
-- browser now also requires method = RE_METHOD (src/league/runExpectancy.ts) and prices from the
-- play log until the hourly job rewrites the row.
--
-- DEFAULT 1, NOT 2. Rows already stored, and any the old job writes before the deploy lands, were
-- priced by the plain averages. Defaulting to the new method would mark them current.
--
-- Created 2026-12-09. Applied by scripts/migrate.mjs.

alter table public.wpbl_run_environment add column if not exists method smallint not null default 1;
