-- wpbl_bluesky_shop_items / wpbl_bluesky_shop_threads: shop drops and restocks posted to Bluesky.
--
-- WHY A QUEUE AND NOT A POST FROM THE WATCHER. scripts/watch-wpbl-restock.mjs already announces
-- every change to Discord the run it sees it, and Discord can take a second message a minute later
-- at no cost. Bluesky has no edit, and drops arrive over several runs (the Sep 7, 2026 jerseys and
-- the Nov 23 jerseys both landed in pieces), so posting per run would make one drop two or three
-- permanent posts. The watcher queues each item here; scripts/post-wpbl-bluesky-shop.ts posts a
-- kind's items as one thread once nothing new has joined the queue for a quiet window.
--
-- It also keeps the two halves from sharing a failure: Bluesky being down must not stop the
-- Discord feed or the snapshot advancing, and the watcher's failure handling is not this job's.

create table if not exists public.wpbl_bluesky_shop_threads (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('new', 'restock')),
  -- The root post, kept so a wrong thread can be found and deleted by hand, and so replies can
  -- reference it.
  root_uri    text not null,
  root_cid    text not null,
  -- The post the next reply hangs from. Replies chain, so the thread reads top to bottom; a crash
  -- mid-thread resumes from here rather than posting the root again.
  last_uri    text not null,
  last_cid    text not null,
  created_at  timestamptz not null default now(),
  -- Null while replies are still owed.
  finished_at timestamptz
);

create table if not exists public.wpbl_bluesky_shop_items (
  id             bigint generated always as identity primary key,
  -- 'new' is a product never seen before; 'restock' is a product that had no size in stock and
  -- now has one. A single size coming back is Discord's business, not a public post.
  kind           text not null check (kind in ('new', 'restock')),
  product_id     bigint not null,
  handle         text not null,
  title          text not null,
  url            text not null,
  -- Shopify's first product image, read from /products.json at detection. Width and height give
  -- Bluesky the aspect ratio, without which clients crop a tall shirt photo to a square.
  image_url      text,
  image_width    int,
  image_height   int,
  -- Every variant in the store's own order, as [{ "id": 123, "title": "M" }]. Availability is
  -- read fresh from wpbl_shop_variants at post time; the order is kept here because that table
  -- has no position column, and a size range ("S–XL") is only right in the store's order.
  variants       jsonb not null default '[]'::jsonb,
  detected_at    timestamptz not null default now(),
  thread_id      bigint references public.wpbl_bluesky_shop_threads (id),
  -- The item's own reply in the thread, set once it is posted. Null on an item that rides in the
  -- root's "+N more" past the reply cap.
  reply_uri      text,
  posted_at      timestamptz,
  -- Set when the poster drops an item without posting it: sold out again before the quiet window
  -- closed, or too old to be news. A row with this set is never posted.
  skipped_reason text
);

-- The job's one hot query: what is still waiting.
create index if not exists wpbl_bluesky_shop_items_pending_idx
  on public.wpbl_bluesky_shop_items (kind, detected_at)
  where thread_id is null and skipped_reason is null;

create index if not exists wpbl_bluesky_shop_items_thread_idx
  on public.wpbl_bluesky_shop_items (thread_id);

comment on table public.wpbl_bluesky_shop_items is
  'WPBL shop items queued for Bluesky by scripts/watch-wpbl-restock.mjs and posted as one thread '
  'per drop by scripts/post-wpbl-bluesky-shop.ts after a quiet window. New products and whole-item '
  'restocks only.';
comment on table public.wpbl_bluesky_shop_threads is
  'One Bluesky thread per WPBL shop drop or restock: the root post and the reply chain''s tail, '
  'so a crashed run resumes the replies instead of posting the drop twice.';

-- Server-only bookkeeping, like every other posting job: RLS on, no policies, so the anon and
-- authenticated keys read both as empty. The watcher and the poster use the service role.
alter table public.wpbl_bluesky_shop_threads enable row level security;
alter table public.wpbl_bluesky_shop_items enable row level security;
