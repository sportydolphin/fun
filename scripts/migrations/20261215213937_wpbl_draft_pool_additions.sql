-- wpbl draft pool additions
-- Created 2026-12-15. Applied by scripts/migrate.mjs.

-- The players the league adds to the 2027 draft pool who never played a WPBL game (ROADMAP-PRIORITIES,
-- "Newcomers"). The league announces them one Instagram post at a time from Dec 15, 2026 (Olivia
-- Pichardo, Mia Valcke). Each gets a player page at /wpbl/players/<slug> before the feed knows them.
--
-- NOT ROWS IN wpbl_players. That table is the feed's roster: the ingest matches, moves and adopts its
-- rows, and every 2026 surface (team cards, the 2027 filter, the archive) reads it as "played in
-- 2026". A pool player is neither, so they live here, and the client adds them to the name pool
-- (src/wpbl/api/pool.ts). When a pick reaches the feed, the two are joined by hand until the
-- January newcomers work decides how.

-- ─── Every World Cup person's lines, private ────────────────────────────────
-- Built by `npm run wbsc -- --upload-people` from people.json: one row per person across every World
-- Cup, the same per-event totals wbsc_world_cup_lines holds for WPBL players. NOT PUBLIC: nobody but
-- the service role reads it. It is the shelf the pool rows copy from, so a newly announced player's
-- World Cups appear without a run on the owner's machine, and the Instagram watcher matches captions
-- against its names.
create table if not exists public.wbsc_person_world_cups (
  person_id text primary key,
  name text not null,
  -- Every name WBSC registered them under, for matching a caption that uses a middle name.
  names text[] not null default '{}',
  -- IOC code of their latest World Cup.
  country text,
  events jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.wbsc_person_world_cups enable row level security;
revoke all on table public.wbsc_person_world_cups from anon, authenticated;

-- ─── The pool additions, public ─────────────────────────────────────────────
create table if not exists public.wpbl_draft_pool_additions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- IOC code, when known.
  country text,
  -- As the league offers them; null until it says (a caption's "shortstop" is often an old award).
  position text,
  -- The World Cup person they are, or null when we hold no World Cup for them yet.
  wbsc_person_id text,
  -- Copied from wbsc_person_world_cups by the trigger below: InternationalEvent[], or null.
  world_cup jsonb,
  -- The league's announcement.
  source_url text,
  announced_on date not null,
  created_at timestamptz not null default now()
);
create unique index if not exists wpbl_draft_pool_additions_source_url
  on public.wpbl_draft_pool_additions (source_url) where source_url is not null;
-- One page per person: a second row for a name would make both slugs ambiguous (routes.ts).
create unique index if not exists wpbl_draft_pool_additions_name
  on public.wpbl_draft_pool_additions (lower(name));

-- Every reader sees the same rows, so it is on the edge cache's list (src/lib/edgeTables.ts).
alter table public.wpbl_draft_pool_additions enable row level security;
drop policy if exists "WPBL draft pool additions are public" on public.wpbl_draft_pool_additions;
create policy "WPBL draft pool additions are public" on public.wpbl_draft_pool_additions
  for select using (true);
drop policy if exists "Owner writes WPBL draft pool additions" on public.wpbl_draft_pool_additions;
create policy "Owner writes WPBL draft pool additions" on public.wpbl_draft_pool_additions
  for all using (public.is_site_owner()) with check (public.is_site_owner());

-- ─── The copy ───────────────────────────────────────────────────────────────
-- Security definer because the owner's browser writes the row and cannot read the private shelf.
-- A person id that names nobody leaves world_cup null rather than failing the insert: the page then
-- reads as a name with no World Cup, which is true of what we hold.
--
-- A "no" from WBSC: empty wbsc_person_world_cups and `update wpbl_draft_pool_additions set
-- world_cup = null`, beside emptying wbsc_world_cup_lines (docs/WBSC_INGEST.md).
create or replace function public.wpbl_pool_fill_world_cup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  shelf public.wbsc_person_world_cups;
begin
  if new.wbsc_person_id is null then
    new.world_cup := null;
    return new;
  end if;
  select * into shelf from public.wbsc_person_world_cups where person_id = new.wbsc_person_id;
  new.world_cup := shelf.events;
  new.country := coalesce(new.country, shelf.country);
  return new;
end;
$$;
revoke all on function public.wpbl_pool_fill_world_cup() from public, anon, authenticated;

drop trigger if exists wpbl_pool_fill_world_cup on public.wpbl_draft_pool_additions;
create trigger wpbl_pool_fill_world_cup
  before insert or update of wbsc_person_id on public.wpbl_draft_pool_additions
  for each row execute function public.wpbl_pool_fill_world_cup();

-- ─── The Instagram watcher's new kind ───────────────────────────────────────
alter table public.wpbl_instagram_posts drop constraint if exists wpbl_instagram_posts_kind_check;
alter table public.wpbl_instagram_posts add constraint wpbl_instagram_posts_kind_check
  check (kind = any (array['resign', 'trade', 'award', 'pool', 'other']));
