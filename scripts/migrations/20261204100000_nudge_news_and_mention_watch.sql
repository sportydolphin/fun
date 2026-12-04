-- nudge the news and mention watches from pg_cron
-- Created 2026-12-04. Applied by scripts/migrate.mjs.
--
-- Both watches were still on GitHub's schedule alone, and on Dec 3 to 4, 2026 GitHub ran each of
-- them once in a day: the news watch asks for every 3 hours, the mention watch for hourly. Each
-- job's own "is missing" alert fired, correctly. The shop and Instagram watches, dispatched by
-- pg_cron through wpbl_dispatch_workflow, ran every 10 and 15 minutes over the same hours, so
-- the bridge works and these two were simply never put on it.
--
-- The gaps are a few minutes under each workflow's cron, so a nudge on that cron always clears
-- the gate. The `schedule:` lines stay in both workflows as the backstop for an expired token.

create or replace function public.wpbl_nudge_news_watch()
returns boolean
language sql
set search_path = public
as $$ select public.wpbl_dispatch_workflow('wpbl-news-watch', '', interval '170 minutes') $$;

create or replace function public.wpbl_nudge_mention_watch()
returns boolean
language sql
set search_path = public
as $$ select public.wpbl_dispatch_workflow('wpbl-mention-watch', '', interval '55 minutes') $$;

-- Callable by anon otherwise (Supabase's default grants), and each call starts a workflow run.
-- Only pg_cron, as the postgres role, needs them. Same lock as the siblings.
revoke all on function public.wpbl_nudge_news_watch() from public;
revoke all on function public.wpbl_nudge_news_watch() from anon, authenticated;
revoke all on function public.wpbl_nudge_mention_watch() from public;
revoke all on function public.wpbl_nudge_mention_watch() from anon, authenticated;

-- cron.schedule replaces a job of the same name, so re-running this file is safe.
select cron.schedule('wpbl-news-watch-nudge',    '20 */3 * * *', $$ select public.wpbl_nudge_news_watch(); $$);
select cron.schedule('wpbl-mention-watch-nudge', '17 * * * *',   $$ select public.wpbl_nudge_mention_watch(); $$);
