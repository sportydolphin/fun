-- The draft start alert: one push a season, to the readers who asked for it, sent by the owner.
--
-- A SETTING OF ITS OWN. notify_wpbl_resigns ("Roster moves") is a push for every re-signing and
-- trade; someone who wants to know the draft has started has not asked for those, and the other way
-- round. Off by default, written by the reader through user_preferences' own-row policies.
--
-- NOT THE LIVE SWITCH (wpbl_draft_night). The owner turns that on early, and in a rehearsal, and
-- neither may reach a phone. This is a second button, in /admin → Draft.
--
-- scripts/notify-draft-start.mjs sends, woken through wpbl_dispatch_workflow like the photo notices
-- (20261113200000), because Postgres cannot sign a Web Push.

alter table public.user_preferences
  add column if not exists notify_wpbl_draft boolean not null default false;

comment on column public.user_preferences.notify_wpbl_draft is
  'Opt-in for one push when the WPBL draft starts. Read by scripts/notify-draft-start.mjs.';

-- What the owner asked for and what the job answered, one row a season. `finished_at` older than
-- `requested_at` is a run still owed. `announced_at` is set once nobody is left to tell.
create table if not exists public.wpbl_draft_alert (
  season            integer primary key check (season between 2027 and 2100),
  requested_at      timestamptz,
  finished_at       timestamptz,
  announced_at      timestamptz,
  note              text,
  test_requested_at timestamptz,
  test_finished_at  timestamptz,
  test_note         text
);
insert into public.wpbl_draft_alert (season) values (2027) on conflict (season) do nothing;

-- Who has been told, so a retry after a failed run reaches only the rest.
create table if not exists public.wpbl_draft_alert_sent (
  season  integer not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (season, user_id)
);

-- No policies on either: the browser reaches them only through the two functions below.
alter table public.wpbl_draft_alert enable row level security;
alter table public.wpbl_draft_alert_sent enable row level security;

create or replace function public.wpbl_draft_alert_status(p_season integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not public.is_site_owner() then raise exception 'not authorized'; end if;
  return (
    select to_jsonb(a) || jsonb_build_object('waiting', (
      select count(*) from public.user_preferences p
       where p.notify_wpbl_draft
         and exists (select 1 from public.push_subscriptions s where s.user_id = p.user_id)
         and not exists (select 1 from public.wpbl_draft_alert_sent t where t.season = p_season and t.user_id = p.user_id)))
      from public.wpbl_draft_alert a where a.season = p_season);
end;
$fn$;
revoke all on function public.wpbl_draft_alert_status(integer) from public, anon;
grant execute on function public.wpbl_draft_alert_status(integer) to authenticated;

-- Ask for the alert, to the owner alone (p_test) or to everyone. False when it did not go out: it
-- has been sent already, or one was asked for in the last minute.
create or replace function public.wpbl_draft_alert_send(p_season integer, p_test boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if not public.is_site_owner() then raise exception 'not authorized'; end if;
  if p_test is null then raise exception 'p_test is required'; end if;
  if not p_test and exists (select 1 from public.wpbl_draft_alert where season = p_season and announced_at is not null) then
    return false;
  end if;
  if not public.wpbl_dispatch_workflow('draft-start', case when p_test then 'test' else 'all' end, interval '1 minute') then
    return false;
  end if;
  insert into public.wpbl_draft_alert (season) values (p_season) on conflict (season) do nothing;
  if p_test then
    update public.wpbl_draft_alert set test_requested_at = now(), test_note = null where season = p_season;
  else
    update public.wpbl_draft_alert set requested_at = now(), note = null where season = p_season;
  end if;
  return true;
end;
$fn$;
revoke all on function public.wpbl_draft_alert_send(integer, boolean) from public, anon;
grant execute on function public.wpbl_draft_alert_send(integer, boolean) to authenticated;
