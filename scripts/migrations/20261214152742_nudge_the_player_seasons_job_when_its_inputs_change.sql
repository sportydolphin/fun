-- nudge the player seasons job when its inputs change
-- Created 2026-12-14. Applied by scripts/migrate.mjs.
--
-- The player page hides its percentile panel while `wpbl_tracked_seasons` is behind the inputs
-- marker (`wpbl_tracked_inputs.changed_at`), and only wpbl-player-seasons.yml brings it level. That
-- workflow asks GitHub for an hourly run and gets a handful a day: on Dec 14, 2026 an ingest write
-- at 12:00 UTC moved the marker, the last run had been at 08:12, and every player page went
-- without percentiles until the job was started by hand at 15:18.
--
-- So pg_cron watches the marker and dispatches the job once the stored rows fall behind it. The
-- job then rewrites the rows, or, when nothing it reads really changed, only moves `inputs_at`
-- forward, which settles this check either way. The same marker covers the player seasons'
-- inputs (games, lines, plays, corrections, players), so one check wakes both steps. The `schedule:`
-- line stays in the workflow as the backstop for an expired token.

create or replace function public.wpbl_nudge_player_seasons()
returns boolean
language plpgsql
set search_path = public
as $$
declare
  behind boolean;
begin
  -- Both of the job's steps write nothing while a game is live (its plays are rewritten every two
  -- minutes), so waking it then would only spend a runner. The first check after the final does.
  if exists (select 1 from public.wpbl_games where status = 'live') then
    return false;
  end if;
  -- No stored rows is behind too: an empty table is what a reader hides the panel for.
  select coalesce(
    (select max(s.inputs_at) from public.wpbl_tracked_seasons s)
      < (select i.changed_at from public.wpbl_tracked_inputs i limit 1),
    true
  ) into behind;
  if not behind then
    return false;
  end if;
  -- 14 minutes: a run takes about a minute and a half once a runner picks it up, and a dispatch that
  -- waits in GitHub's queue should not be joined by two more behind it.
  return public.wpbl_dispatch_workflow('wpbl-player-seasons', '', interval '14 minutes');
end;
$$;

-- Callable by anon otherwise (Supabase's default grants), and each call can start a workflow run.
-- Only pg_cron, as the postgres role, needs it. Same lock as the siblings.
revoke all on function public.wpbl_nudge_player_seasons() from public;
revoke all on function public.wpbl_nudge_player_seasons() from anon, authenticated;

-- cron.schedule replaces a job of the same name, so re-running this file is safe.
select cron.schedule('wpbl-player-seasons-nudge', '*/5 * * * *', $$ select public.wpbl_nudge_player_seasons(); $$);
