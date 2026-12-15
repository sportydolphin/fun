-- The scouting hub's matcher (docs/SCOUTING_HUB.md, "The matcher"): which Omyutech player, if any,
-- is a romanized player the hub already holds. Until now the answers lived in a JSON file on the
-- owner's machine and took effect only at the next load; now members the owner picks answer them
-- on /scouting, and the readers apply them at once.
--
-- WHY THE READERS JOIN THROUGH THE ANSWERS instead of the answer rewriting scout_lines: an answer
-- can be wrong and taken back. Lines moved onto another person cannot be told apart from that
-- person's own afterwards, so undoing a match would need a reload. Here the stored lines never
-- change hands; `scout_all_lines()` hangs a matched player's lines on the person they were matched
-- to, and `scout_all_people()` drops the matched player as a person of their own.

alter table public.scout_members add column if not exists can_match boolean not null default false;

-- One question per hub person: which of `candidates` (written by the loader) is them. `answer` is a
-- candidate's id, 'none', or null while open. RLS on and no policy, as for every scout_* table: the
-- matcher's reads and writes go through the definer functions below, which log first.
create table if not exists public.scout_matches (
  source text not null,
  hub_id text not null,
  hub_name text not null,
  hub_birth text,
  candidates jsonb not null default '[]'::jsonb,
  answer text check (answer is null or answer = 'none' or answer ~ '^omyu:'),
  answered_by text,
  answered_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (source, hub_id)
);
alter table public.scout_matches enable row level security;
-- One player is one person: two hub people cannot both be matched to the same Omyutech player.
create unique index if not exists scout_matches_one_answer on public.scout_matches (answer) where answer like 'omyu:%';

-- ── Who may match ────────────────────────────────────────────────────────────────────────────
create or replace function public.is_scout_matcher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_site_owner()
      or exists (select 1 from public.scout_members m where m.active and m.can_match and m.email = public.scout_caller_email())
$$;
revoke all on function public.is_scout_matcher() from public, anon, authenticated;

-- scout_log's body, with the verdict passed in, so the matcher's calls log against matcher access
-- rather than membership: a member without it who calls them is a refusal the owner should see.
create or replace function public.scout_log_as(p_view text, p_subject text, p_ok boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text := coalesce(h->>'cf-connecting-ip', nullif(btrim(split_part(h->>'x-forwarded-for', ',', 1)), ''), h->>'x-real-ip');
begin
  if not p_ok and (
    select count(*) from public.scout_access_log
    where ip is not distinct from v_ip and not allowed and at > now() - interval '1 hour'
  ) >= 60 then
    return false;
  end if;
  insert into public.scout_access_log (user_id, email, allowed, view, subject, ip, country, user_agent)
  values (auth.uid(), (select lower(email) from auth.users where id = auth.uid()), p_ok, left(p_view, 40),
          left(p_subject, 200), v_ip, h->>'cf-ipcountry', left(h->>'user-agent', 400));
  return p_ok;
end
$$;
revoke all on function public.scout_log_as(text, text, boolean) from public, anon, authenticated;

create or replace function public.scout_log(p_view text, p_subject text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select public.scout_log_as(p_view, p_subject, public.is_scout())
$$;
revoke all on function public.scout_log(text, text) from public, anon, authenticated;

-- ── The answers, as the readers use them ─────────────────────────────────────────────────────
-- Matched: this Omyutech player's lines belong to that hub person.
create or replace function public.scout_matched()
returns table (from_id text, to_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.answer, m.hub_id from public.scout_matches m where m.answer like 'omyu:%'
$$;
revoke all on function public.scout_matched() from public, anon, authenticated;

-- Held: born the same day as a WPBL player whose question is open. Shown as a person of their own,
-- a player on a 2027 roster would appear as a prospect under their kanji name, which is what the
-- roster exclusion exists to prevent, so they stay out of the hub until someone answers. (Never a
-- null id: one null in a `not in` list hides every line.)
create or replace function public.scout_held()
returns table (id text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct c->>'omyu_id'
  from public.scout_matches m, jsonb_array_elements(m.candidates) c
  where m.answer is null and m.hub_id like 'wpbl:%' and (c->>'same_day')::boolean and c->>'omyu_id' is not null
$$;
revoke all on function public.scout_held() from public, anon, authenticated;

create or replace function public.scout_all_lines()
returns table (person_id text, source text, event_key text, season int, event text, team text,
               level text, batting jsonb, pitching jsonb, url text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(j.to_id, l.person_id), l.source, l.event_key, l.season, l.event, l.team, l.level, l.batting, l.pitching, l.url
  from public.scout_lines l
  left join public.scout_matched() j on j.from_id = l.person_id
  where j.to_id is not null or l.person_id not in (select h.id from public.scout_held() h)
  union all
  select 'wpbl:' || p.id, 'wpbl', 'wpbl-' || s.season || '-' || s.scope, s.season,
         case when s.scope = 'postseason' then 'WPBL ' || s.season || ' postseason' else 'WPBL ' || s.season end,
         p.team_id, 'Pro', s.batting, s.pitching, null
  from public.wpbl_player_seasons s
  join public.wpbl_players p on p.id::text = s.player_id
  where s.scope in ('regular', 'postseason')
$$;
revoke all on function public.scout_all_lines() from public, anon, authenticated;

-- A matched player is no longer a person of their own; what they knew that the hub person lacks (a
-- full birthday where WBSC gave a year, a position) fills in. A WPBL player matched before they
-- have played a WPBL game is listed too, or the lines matched to them would hang from nobody.
create or replace function public.scout_all_people()
returns table (id text, name text, country text, wpbl_player_id uuid, bats text, throws text,
               "position" text, birth_date date, birth_year int, rostered boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with ppl as (
    select sp.id, sp.name, sp.country, sp.wpbl_player_id, sp.bats, sp.throws, sp.position, sp.birth_date, sp.birth_year
    from public.scout_people sp
    where sp.id not in (select j.from_id from public.scout_matched() j)
      and sp.id not in (select h.id from public.scout_held() h)
    union all
    select 'wpbl:' || p.id, p.name, null, p.id, null, null, null, null, null
    from public.wpbl_players p
    where (exists (select 1 from public.wpbl_player_seasons s where s.player_id = p.id::text)
           or 'wpbl:' || p.id in (select j.to_id from public.scout_matched() j))
      and not exists (select 1 from public.scout_people sp where sp.id = 'wpbl:' || p.id)
  )
  select ppl.id, coalesce(w.name, ppl.name), coalesce(ppl.country, o.country), ppl.wpbl_player_id,
         coalesce(w.bats, ppl.bats, o.bats), coalesce(w.throws, ppl.throws, o.throws),
         coalesce(w.position, ppl.position, o.position),
         coalesce(w.birth_date, ppl.birth_date, o.birth_date),
         coalesce(extract(year from w.birth_date)::int, extract(year from ppl.birth_date)::int, ppl.birth_year,
                  extract(year from o.birth_date)::int),
         coalesce(ppl.wpbl_player_id in (select r.player_id from public.scout_rostered_2027() r), false)
  from ppl
  left join public.wpbl_players w on w.id = ppl.wpbl_player_id
  left join public.scout_matched() j on j.to_id = ppl.id
  left join public.scout_people o on o.id = j.from_id
$$;
revoke all on function public.scout_all_people() from public, anon, authenticated;

-- ── The matcher (/scouting, Matches) ─────────────────────────────────────────────────────────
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
                     case when public.is_site_owner() then 'Owner' end),
    'can_match', public.is_scout_matcher()
  );
end
$$;
revoke all on function public.scout_whoami() from public;
grant execute on function public.scout_whoami() to anon, authenticated;

-- Every question, the candidates' own bios and lines (stored rows, before any answer moves them),
-- and the hub people's lines from every other source, for comparing.
create or replace function public.scout_match_list()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.scout_log_as('matches', null, public.is_scout_matcher()) then
    return jsonb_build_object('denied', true);
  end if;
  return (
    with q as (select * from public.scout_matches),
    cand as (select distinct c->>'omyu_id' as id from q, jsonb_array_elements(q.candidates) c)
    select jsonb_build_object(
      'questions', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'source', q.source, 'hub_id', q.hub_id, 'hub_name', q.hub_name, 'hub_birth', q.hub_birth,
          'candidates', q.candidates, 'answer', q.answer, 'answered_at', q.answered_at,
          'answered_by', coalesce((select m.name from public.scout_members m where m.email = q.answered_by), q.answered_by)
        ) order by q.hub_name), '[]'::jsonb)
        from q
      ),
      'people', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', p.id, 'name', p.name, 'country', p.country, 'wpbl_player_id', p.wpbl_player_id,
          'bats', p.bats, 'throws', p.throws, 'position', p.position, 'birth_date', p.birth_date,
          'birth_year', p.birth_year, 'rostered', false
        )), '[]'::jsonb)
        from public.scout_people p where p.id in (select id from cand)
      ),
      'lines', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'person_id', l.person_id, 'source', l.source, 'event_key', l.event_key, 'season', l.season,
          'event', l.event, 'team', l.team, 'level', l.level, 'url', l.url,
          'batting', public.scout_numbers(l.batting), 'pitching', public.scout_numbers(l.pitching)
        )), '[]'::jsonb)
        from (
          select s.person_id, s.source, s.event_key, s.season, s.event, s.team, s.level, s.url, s.batting, s.pitching
          from public.scout_lines s where s.person_id in (select id from cand)
          union all
          select a.person_id, a.source, a.event_key, a.season, a.event, a.team, a.level, a.url, a.batting, a.pitching
          from public.scout_all_lines() a
          where a.person_id in (select hub_id from q) and a.source not in (select distinct source from q)
        ) l
      )
    )
  );
end
$$;
revoke all on function public.scout_match_list() from public;
grant execute on function public.scout_match_list() to anon, authenticated;

-- Answer one question: a candidate's id, 'none', or null to reopen it. A refusal or a bad answer
-- comes back as a value, never an exception, which would roll back the log row recording it.
create or replace function public.scout_match_answer(p_source text, p_hub_id text, p_answer text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_q public.scout_matches;
  v_taken text;
begin
  if not public.scout_log_as('match', left(p_hub_id || ' = ' || coalesce(p_answer, 'open'), 200), public.is_scout_matcher()) then
    return jsonb_build_object('denied', true);
  end if;
  select * into v_q from public.scout_matches where source = p_source and hub_id = p_hub_id;
  if not found then
    return jsonb_build_object('error', 'This question is gone. Reload the page.');
  end if;
  if p_answer is not null and p_answer <> 'none'
     and not exists (select 1 from jsonb_array_elements(v_q.candidates) c where c->>'omyu_id' = p_answer) then
    return jsonb_build_object('error', 'Not one of the candidates. Reload the page.');
  end if;
  select hub_name into v_taken from public.scout_matches
  where answer = p_answer and p_answer like 'omyu:%' and not (source = p_source and hub_id = p_hub_id);
  if v_taken is not null then
    return jsonb_build_object('error', 'Already matched to ' || v_taken || '.');
  end if;
  update public.scout_matches
  set answer = p_answer,
      answered_by = case when p_answer is null then null else public.scout_caller_email() end,
      answered_at = case when p_answer is null then null else now() end
  where source = p_source and hub_id = p_hub_id;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.scout_match_answer(text, text, text) from public;
grant execute on function public.scout_match_answer(text, text, text) to anon, authenticated;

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
        'email', m.email, 'name', m.name, 'active', m.active, 'can_match', m.can_match, 'added_at', m.added_at,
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

create or replace function public.admin_scout_member_matcher(p_email text, p_can_match boolean)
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
  update public.scout_members set can_match = p_can_match where email = lower(btrim(p_email));
end
$$;
revoke all on function public.admin_scout_member_matcher(text, boolean) from public, anon;
grant execute on function public.admin_scout_member_matcher(text, boolean) to authenticated;
