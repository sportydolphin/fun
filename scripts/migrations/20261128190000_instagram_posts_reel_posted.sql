-- instagram posts reel posted
-- Created 2026-11-28. Applied by scripts/migrate.mjs.
--
-- The Instagram watcher now also sends each club's new reels to the Discord highlights channel
-- (scripts/watch-wpbl-instagram.mjs, clubReels). This is when it did, so it does so once. Its own
-- column rather than announced_at, which means "the re-signing or trade alert went out" and gates
-- the roster write: a re-signing posted as a reel must still be recorded.

alter table public.wpbl_instagram_posts add column if not exists reel_posted_at timestamptz;

-- No backfill. Every video already held is marked handled, so switching this on puts the next
-- new reel in the channel rather than three months of them.
update public.wpbl_instagram_posts set reel_posted_at = now()
  where media_type = 'VIDEO' and reel_posted_at is null;
