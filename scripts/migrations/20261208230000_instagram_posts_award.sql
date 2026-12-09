-- instagram posts award
-- Created 2026-12-08. Applied by scripts/migrate.mjs.
--
-- The Instagram watch now files the league's award reveals as 'award' and records each winner in
-- wpbl_league_award_winners, so a reveal no longer waits for a pick from /admin. award_id is the
-- id in src/wpbl/leagueAwards.ts the post reveals; null on every other kind.

alter table public.wpbl_instagram_posts add column if not exists award_id text;

alter table public.wpbl_instagram_posts drop constraint if exists wpbl_instagram_posts_kind_check;
alter table public.wpbl_instagram_posts add constraint wpbl_instagram_posts_kind_check
  check (kind in ('resign', 'trade', 'award', 'other'));

-- The two reveals so far (Defensive Player of the Year, Dec 7, and Pitcher of the Year, Dec 8,
-- 2026) are already picked from /admin. The watch re-classifies every post in view on each run, so
-- they would come back as unannounced awards and ping Discord about winners already recorded.
-- Filed as awards, already announced.
update public.wpbl_instagram_posts
   set kind = 'award', player_ids = array['030a471e-8821-481c-a1e1-aa3f3789e46e']::uuid[],
       player_names = array['Ashton Lansdell'], award_id = 'dpoy', announced_at = coalesce(announced_at, now())
 where media_id = '17994972894078207';
update public.wpbl_instagram_posts
   set kind = 'award', player_ids = array['bcdea34a-c9f1-41c6-b9f8-66360cb33bee']::uuid[],
       player_names = array['Meggie Meidlinger'], award_id = 'poy', announced_at = coalesce(announced_at, now())
 where media_id = '17921048412263365';
