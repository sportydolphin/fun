-- wpbl_draft_night: whether the draft is being announced right now, one row a season.
--
-- WHY A SWITCH. The picks are wpbl_roster_moves rows, a table read from the edge cache for five
-- minutes and then stale for up to a day, which is right for eleven months and useless while a pick
-- lands every few minutes. While `live` is on, the edge holds that table ten seconds
-- (functions/api/sb) and an open /wpbl/draft asks again every 15. It is the owner's to turn on, from
-- /admin → Draft, because the league announces the day but not the minute.
--
-- Public read (every reader sees the same row); writes are the owner's alone.

create table if not exists public.wpbl_draft_night (
  season     integer primary key check (season between 2027 and 2100),
  live       boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.wpbl_draft_night enable row level security;

drop policy if exists "WPBL draft night is public" on public.wpbl_draft_night;
create policy "WPBL draft night is public" on public.wpbl_draft_night for select using (true);

drop policy if exists "Owner writes WPBL draft night" on public.wpbl_draft_night;
create policy "Owner writes WPBL draft night" on public.wpbl_draft_night
  for all using (public.is_site_owner()) with check (public.is_site_owner());

insert into public.wpbl_draft_night (season) values (2027) on conflict (season) do nothing;
