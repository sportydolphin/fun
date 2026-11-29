-- instagram posts discord posted
-- Created 2026-11-28. Applied by scripts/migrate.mjs.
--
-- The highlights channel now takes every Instagram post from the league and the four clubs, not
-- only the clubs' reels, so the column the previous migration added is renamed for what it
-- records: when this post went to Discord's highlights channel (or was judged and skipped).

alter table public.wpbl_instagram_posts rename column reel_posted_at to discord_posted_at;

-- No backfill. Every post already held, photos and the league's included, is marked handled.
update public.wpbl_instagram_posts set discord_posted_at = now() where discord_posted_at is null;
