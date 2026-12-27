-- wpbl player links

-- Each player's pages elsewhere: socials, the league's own player page, Baseball-Reference's Bullpen
-- wiki, Wikipedia. scripts/sync-wpbl-player-links.ts proposes them daily from the league's website,
-- and the site owner approves each one on /admin → Rosters before a reader sees it.
--
-- WHY A REVIEW. The league types the handles by hand, and a typo is still a valid handle: it would
-- send readers to a stranger's account under a player's name.
--
-- NOT PUBLIC. Proposals are unchecked, so only the owner reads this table. What is approved is copied
-- by a trigger into `links` on the player's own row, which every page already reads: no second
-- request, and the links are there on the band's first paint instead of pushing it down later.
create table if not exists public.wpbl_player_links (
  -- wpbl_players.id or wpbl_draft_pool_additions.id, so no foreign key.
  player_id uuid not null,
  network text not null check (network in ('instagram', 'x', 'tiktok', 'youtube', 'league', 'bullpen', 'wikipedia')),
  -- What readers get. Null shows nothing.
  url text check (url like 'https://%'),
  -- Set by the owner: the sync never changes `url` again, a null one (hidden) included.
  manual boolean not null default false,
  -- The source's current value, and the one the owner last ruled on. Different means "to review".
  proposed_url text check (proposed_url like 'https://%'),
  reviewed_url text,
  -- The source's value when it names no account ("Rosi del Castillo" as a handle).
  problem text,
  updated_at timestamptz not null default now(),
  primary key (player_id, network)
);
alter table public.wpbl_player_links enable row level security;
revoke all on table public.wpbl_player_links from anon;
drop policy if exists "Owner manages WPBL player links" on public.wpbl_player_links;
create policy "Owner manages WPBL player links" on public.wpbl_player_links
  for all to authenticated using (public.is_site_owner()) with check (public.is_site_owner());

alter table public.wpbl_players add column if not exists links jsonb;
alter table public.wpbl_draft_pool_additions add column if not exists links jsonb;

-- Security definer because the owner's browser has no write on wpbl_players.
create or replace function public.wpbl_publish_player_links()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  pid uuid := case when tg_op = 'DELETE' then old.player_id else new.player_id end;
  shown jsonb;
begin
  select jsonb_object_agg(network, url) into shown
    from public.wpbl_player_links where player_id = pid and url is not null;
  update public.wpbl_players set links = shown where id = pid and links is distinct from shown;
  update public.wpbl_draft_pool_additions set links = shown where id = pid and links is distinct from shown;
  return null;
end;
$$;
revoke all on function public.wpbl_publish_player_links() from public, anon, authenticated;

drop trigger if exists wpbl_publish_player_links on public.wpbl_player_links;
create trigger wpbl_publish_player_links
  after insert or delete or update of url on public.wpbl_player_links
  for each row execute function public.wpbl_publish_player_links();

-- Approve the proposals the owner was looking at. Each is named with its address, so one the sync
-- changed after the page loaded stays for review instead of being approved unseen. Security invoker:
-- the table's policy is the check, and anyone but the owner updates nothing.
create or replace function public.wpbl_approve_player_links(p_links jsonb)
returns integer
language sql
set search_path to 'public'
as $$
  with done as (
    update public.wpbl_player_links l
       set url = l.proposed_url, reviewed_url = l.proposed_url, updated_at = now()
      from jsonb_to_recordset(p_links) as a(player_id uuid, network text, proposed_url text)
     where l.player_id = a.player_id and l.network = a.network
       and l.proposed_url = a.proposed_url and not l.manual
    returning 1)
  select count(*)::integer from done;
$$;
revoke all on function public.wpbl_approve_player_links(jsonb) from public, anon;
grant execute on function public.wpbl_approve_player_links(jsonb) to authenticated;
