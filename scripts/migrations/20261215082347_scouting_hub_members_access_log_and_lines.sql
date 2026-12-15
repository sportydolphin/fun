-- The scouting hub (/scouting): stats on every player off a 2027 WPBL roster, for a few people
-- the owner lets in, with every read logged. docs/SCOUTING_HUB.md has the whole design.
--
-- WHY EVERY TABLE HERE HAS RLS ON AND NO POLICY: the point of the hub is knowing who looked. A
-- table the browser can read directly is a read the log never sees, so nothing here is readable
-- except through the definer functions below, and each of those writes its log row before it
-- returns anything. Undo that (add a select policy, put a table on the edge cache list) and the
-- access log stops being a record of access.
--
-- WHY THE DENIED READS ARE LOGGED TOO, and why the readers never raise: someone signed in who is
-- not a member, or a call with only the anon key, is exactly the reader the owner wants to see.
-- An exception would roll the log row back with it, so a refusal returns `{"denied": true}`.

create table if not exists public.scout_members (
  email text primary key check (email = lower(btrim(email)) and email like '%@%'),
  name text not null check (btrim(name) <> ''),
  active boolean not null default true,
  added_at timestamptz not null default now()
);
alter table public.scout_members enable row level security;

create table if not exists public.scout_access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  email text,
  allowed boolean not null,
  view text not null,
  subject text,
  ip text,
  country text,
  user_agent text
);
alter table public.scout_access_log enable row level security;
create index if not exists scout_access_log_at on public.scout_access_log (at desc);
create index if not exists scout_access_log_ip_at on public.scout_access_log (ip, at desc);

-- One person, whatever sources they appear in. The id is `wpbl:<uuid>` for anyone the WPBL
-- knows, so a World Cup player later signed by the league keeps the id their lines hang from, and
-- `wbsc:<slug>` otherwise. WPBL players with no other source are not stored: the readers take them
-- from wpbl_players, so a new signing needs no load.
create table if not exists public.scout_people (
  id text primary key check (id ~ '^(wpbl|wbsc):'),
  name text not null,
  country text,
  wpbl_player_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.scout_people enable row level security;

-- One line per person per event, as the source gives it (batting and pitching in the source's own
-- field names; the page normalizes). WPBL lines are not copied here either: the readers take them
-- from wpbl_player_seasons, which the ingest keeps current.
create table if not exists public.scout_lines (
  person_id text not null references public.scout_people (id) on delete cascade,
  source text not null,
  event_key text not null,
  season int not null,
  event text not null,
  team text,
  level text not null,
  batting jsonb,
  pitching jsonb,
  url text,
  primary key (person_id, source, event_key)
);
alter table public.scout_lines enable row level security;

-- ── Who may read ─────────────────────────────────────────────────────────────────────────────
-- The confirmed email from auth.users, as is_site_owner() does: a JWT's email claim is whatever
-- the account says, and an unconfirmed sign-up could claim a member's address.
create or replace function public.scout_caller_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;
revoke all on function public.scout_caller_email() from public, anon, authenticated;

create or replace function public.is_scout()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_site_owner()
      or exists (select 1 from public.scout_members m where m.active and m.email = public.scout_caller_email())
$$;
revoke all on function public.is_scout() from public, anon, authenticated;

-- Writes the row and says whether the caller is let in. The address comes from the headers
-- PostgREST passes through; a browser reaches Supabase directly, so it is the reader's own.
-- Refusals from one address are capped at 60 an hour, so a script hammering the anon key cannot
-- grow the table without bound; allowed reads are never dropped.
create or replace function public.scout_log(p_view text, p_subject text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text := coalesce(h->>'cf-connecting-ip', nullif(btrim(split_part(h->>'x-forwarded-for', ',', 1)), ''), h->>'x-real-ip');
  v_ok boolean := public.is_scout();
begin
  if not v_ok and (
    select count(*) from public.scout_access_log
    where ip is not distinct from v_ip and not allowed and at > now() - interval '1 hour'
  ) >= 60 then
    return false;
  end if;
  insert into public.scout_access_log (user_id, email, allowed, view, subject, ip, country, user_agent)
  values (auth.uid(), (select lower(email) from auth.users where id = auth.uid()), v_ok, left(p_view, 40),
          left(p_subject, 200), v_ip, h->>'cf-ipcountry', left(h->>'user-agent', 400));
  return v_ok;
end
$$;
revoke all on function public.scout_log(text, text) from public, anon, authenticated;

-- On a 2027 roster: the player's latest 2027 move is anything but a release (offseason2027.ts
-- places players the same way). Everyone else is a prospect.
create or replace function public.scout_rostered_2027()
returns table (player_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.player_id
  from (
    select distinct on (player_id) player_id, kind
    from public.wpbl_roster_moves
    where season = 2027 and player_id is not null
    order by player_id, announced_on desc nulls last, created_at desc
  ) m
  where m.kind <> 'released'
$$;
revoke all on function public.scout_rostered_2027() from public, anon, authenticated;

-- ── The readers ─────────────────────────────────────────────────────────────────────────────
-- Every line, WPBL and stored, in one shape: the list and a player's page both read it.
create or replace function public.scout_all_lines()
returns table (person_id text, source text, event_key text, season int, event text, team text,
               level text, batting jsonb, pitching jsonb, url text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.person_id, l.source, l.event_key, l.season, l.event, l.team, l.level, l.batting, l.pitching, l.url
  from public.scout_lines l
  union all
  select 'wpbl:' || p.id, 'wpbl', 'wpbl-' || s.season || '-' || s.scope, s.season,
         case when s.scope = 'postseason' then 'WPBL ' || s.season || ' postseason' else 'WPBL ' || s.season end,
         p.team_id, 'Pro', s.batting, s.pitching, null
  from public.wpbl_player_seasons s
  join public.wpbl_players p on p.id::text = s.player_id
  where s.scope in ('regular', 'postseason')
$$;
revoke all on function public.scout_all_lines() from public, anon, authenticated;

create or replace function public.scout_all_people()
returns table (id text, name text, country text, wpbl_player_id uuid, bats text, throws text,
               "position" text, birth_date date, rostered boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with ppl as (
    select sp.id, sp.name, sp.country, sp.wpbl_player_id from public.scout_people sp
    union all
    select 'wpbl:' || p.id, p.name, null, p.id
    from public.wpbl_players p
    where exists (select 1 from public.wpbl_player_seasons s where s.player_id = p.id::text)
      and not exists (select 1 from public.scout_people sp where sp.id = 'wpbl:' || p.id)
  )
  select ppl.id, coalesce(w.name, ppl.name), ppl.country, ppl.wpbl_player_id, w.bats, w.throws, w.position,
         w.birth_date, coalesce(ppl.wpbl_player_id in (select r.player_id from public.scout_rostered_2027() r), false)
  from ppl left join public.wpbl_players w on w.id = ppl.wpbl_player_id
$$;
revoke all on function public.scout_all_people() from public, anon, authenticated;

-- The list: every prospect with every line (the page sums them; a line is a few hundred bytes and
-- there are about two thousand). Rostered players come back only when asked for, for comparison.
create or replace function public.scout_prospects(p_include_rostered boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log('list', case when p_include_rostered then 'with rostered' end) then
    return jsonb_build_object('denied', true);
  end if;
  return (
    with p as (select * from public.scout_all_people() where p_include_rostered or not rostered)
    select jsonb_build_object(
      'people', (select coalesce(jsonb_agg(to_jsonb(p) order by p.name), '[]'::jsonb) from p),
      'lines', (
        select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb)
        from public.scout_all_lines() l where l.person_id in (select id from p)
      )
    )
  );
end
$$;
revoke all on function public.scout_prospects(boolean) from public;
grant execute on function public.scout_prospects(boolean) to anon, authenticated;

-- One player's page. Its own call, though the list already holds the lines, so the log says
-- which players each reader opened.
create or replace function public.scout_player(p_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log('player', p_id) then
    return jsonb_build_object('denied', true);
  end if;
  return jsonb_build_object(
    'person', (select to_jsonb(p) from public.scout_all_people() p where p.id = p_id),
    'lines', (
      select coalesce(jsonb_agg(to_jsonb(l) order by l.season desc, l.event), '[]'::jsonb)
      from public.scout_all_lines() l where l.person_id = p_id
    )
  );
end
$$;
revoke all on function public.scout_player(text) from public;
grant execute on function public.scout_player(text) to anon, authenticated;

-- Exports are logged as their own view: a CSV can leave the building in a way a screen cannot.
create or replace function public.scout_note_export(p_what text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select public.scout_log('export', p_what)
$$;
revoke all on function public.scout_note_export(text) from public;
grant execute on function public.scout_note_export(text) to anon, authenticated;

-- Who am I, to the page: a member's name, or a refusal. Logged, so a signed-in stranger who opens
-- /scouting shows up even if they never reach the list.
create or replace function public.scout_whoami()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log('open', null) then
    return jsonb_build_object('denied', true, 'email', public.scout_caller_email());
  end if;
  return jsonb_build_object(
    'email', public.scout_caller_email(),
    'name', coalesce((select name from public.scout_members where email = public.scout_caller_email()),
                     case when public.is_site_owner() then 'Owner' end)
  );
end
$$;
revoke all on function public.scout_whoami() from public;
grant execute on function public.scout_whoami() to anon, authenticated;

-- ── The owner's side (/admin, Scouting) ─────────────────────────────────────────────────────
create or replace function public.admin_scout_access(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_site_owner() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'email', m.email, 'name', m.name, 'active', m.active, 'added_at', m.added_at,
        'has_account', exists (select 1 from auth.users u where lower(u.email) = m.email and u.email_confirmed_at is not null),
        'last_seen', (select max(l.at) from public.scout_access_log l where l.email = m.email and l.allowed),
        'reads', (select count(*) from public.scout_access_log l where l.email = m.email and l.allowed and l.at > now() - make_interval(days => p_days))
      ) order by m.name), '[]'::jsonb)
      from public.scout_members m
    ),
    'log', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]'::jsonb)
      from (
        select * from (
          select l.id, l.at, l.email, l.allowed, l.view, l.subject, l.ip, l.country, l.user_agent,
                 -- The first time this reader came from this country on this browser, over the
                 -- whole log: a new device, or a password someone else is using, shows up here.
                 l.at = min(l.at) over (partition by coalesce(l.email, l.ip), l.country, l.user_agent) as first_seen
          from public.scout_access_log l
        ) w
        where w.at > now() - make_interval(days => p_days)
        order by w.at desc
        limit 2000
      ) x
    )
  );
end
$$;
revoke all on function public.admin_scout_access(int) from public, anon;
grant execute on function public.admin_scout_access(int) to authenticated;

create or replace function public.admin_scout_member_save(p_email text, p_name text, p_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_site_owner() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.scout_members (email, name, active)
  values (lower(btrim(p_email)), btrim(p_name), p_active)
  on conflict (email) do update set name = excluded.name, active = excluded.active;
end
$$;
revoke all on function public.admin_scout_member_save(text, text, boolean) from public, anon;
grant execute on function public.admin_scout_member_save(text, text, boolean) to authenticated;
