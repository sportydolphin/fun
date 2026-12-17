-- scouting season team and hometown country
-- Created 2026-12-17. Applied by scripts/migrate.mjs.
--
-- Three fixes from the Dec 17 audit of /scouting (docs/SCOUTING_HUB.md):
--
-- 1. A WPBL line's team is the team the player played for THAT season. scout_all_lines() used
--    wpbl_players.team_id, which is the player's team today: Alyssa Zettlemoyer, traded NY to BOS
--    for 2027, showed BOS on her 2026 lines. Every 2027 move would have relabeled a past season.
--    The team now comes from the season's own game lines, in the order played ("NY, BOS" for a
--    mid-season trade), and is null when the season has no game lines rather than a guess.
-- 2. A WPBL player the scouting tables never stored has no country, so 32 of them showed "—",
--    sorted last and missed a country search. Their hometown names one ("Kagawa, Japan").
-- 3. The list sent every numeric key of every line (2.4 MB): the WPBL's lines carry pitch counts,
--    wins and more that the table never sums. It now sends only the keys battingOf / pitchingOf
--    read (src/scouting/lines.ts). The player dialog still gets every number (scout_numbers).

-- ── 2. A hometown's country ─────────────────────────────────────────────────────────────────

-- The last comma part of `hometown`, as the IOC code the rest of the hub uses (src/intl/countries.ts).
-- A country not listed gives null, which shows "—" as before: add it here when one turns up.
create or replace function public.scout_hometown_country(p_hometown text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(btrim(regexp_replace(coalesce(p_hometown, ''), '^.*,', '')))
    when 'usa' then 'USA' when 'united states' then 'USA' when 'us' then 'USA'
    when 'canada' then 'CAN' when 'japan' then 'JPN' when 'australia' then 'AUS'
    when 'mexico' then 'MEX' when 'méxico' then 'MEX'
    when 'south korea' then 'KOR' when 'korea' then 'KOR'
    when 'curacao' then 'CUR' when 'curaçao' then 'CUR'
    when 'united kingdom' then 'GBR' when 'great britain' then 'GBR' when 'england' then 'GBR'
    when 'scotland' then 'GBR' when 'wales' then 'GBR'
    when 'puerto rico' then 'PUR' when 'france' then 'FRA' when 'venezuela' then 'VEN'
    when 'dominican republic' then 'DOM' when 'cuba' then 'CUB' when 'netherlands' then 'NED'
    when 'taiwan' then 'TPE' when 'chinese taipei' then 'TPE' when 'hong kong' then 'HKG'
    when 'philippines' then 'PHI' when 'india' then 'IND' when 'czechia' then 'CZE'
    when 'czech republic' then 'CZE' when 'italy' then 'ITA' when 'germany' then 'GER'
    when 'argentina' then 'ARG' when 'nicaragua' then 'NCA' when 'colombia' then 'COL'
    when 'panama' then 'PAN' when 'china' then 'CHN'
  end
$$;

-- ── 3. The list's numbers ───────────────────────────────────────────────────────────────────

-- A line's numbers, only the keys named. Not a definer: it reads nothing but its argument.
create or replace function public.scout_list_numbers(j jsonb, p_keys text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
     from jsonb_each(j) as e(k, v)
     where jsonb_typeof(v) = 'number' and k = any(p_keys))
  end
$$;

-- ── 1. The season's team ────────────────────────────────────────────────────────────────────

create or replace function public.scout_all_lines()
returns table(person_id text, source text, event_key text, season integer, event text, team text, level text, batting jsonb, pitching jsonb, url text)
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
         -- The postseason test is countsInStandings()'s pattern (src/league/season.ts), and fails
         -- open the same way: a game_type it does not recognize counts as the regular season.
         (select string_agg(t.team_id, ', ' order by t.first_game)
          from (
            select x.team_id, min(g.game_date) as first_game
            from (
              select b.game_id, b.team_id from public.wpbl_batting_lines b where b.player_id = p.id
              union all
              select pl.game_id, pl.team_id from public.wpbl_pitching_lines pl where pl.player_id = p.id
            ) x
            join public.wpbl_games g on g.id = x.game_id
            where extract(year from g.game_date)::int = s.season
              and (coalesce(g.game_type, '') ~* 'post|playoff|semi|champ|wild.?card') = (s.scope = 'postseason')
              and x.team_id is not null
            group by x.team_id
          ) t),
         'Pro', s.batting, s.pitching, null
  from public.wpbl_player_seasons s
  join public.wpbl_players p on p.id::text = s.player_id
  where s.scope in ('regular', 'postseason')
$$;

create or replace function public.scout_all_people()
returns table(id text, name text, country text, wpbl_player_id uuid, bats text, throws text, "position" text, birth_date date, birth_year integer, rostered boolean)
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
  select ppl.id, coalesce(w.name, ppl.name),
         coalesce(ppl.country, o.country, public.scout_hometown_country(w.hometown)), ppl.wpbl_player_id,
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

create or replace function public.scout_prospects(p_include_rostered boolean default false)
returns jsonb
language plpgsql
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
        select coalesce(jsonb_agg(jsonb_build_object(
          'person_id', l.person_id, 'source', l.source, 'season', l.season, 'team', l.team,
          -- The keys battingOf / pitchingOf sum (src/scouting/lines.ts); keep the two lists alike.
          'batting', public.scout_list_numbers(l.batting,
            array['g','pa','ab','h','doubles','triples','hr','bb','hbp','sf','sh','so','sb','cs','r','rbi']),
          'pitching', public.scout_list_numbers(l.pitching,
            array['g','gs','outs','h','r','er','bb','hbp','so','hr','bf'])
        )), '[]'::jsonb)
        from public.scout_all_lines() l where l.person_id in (select id from p)
      )
    )
  );
end
$$;

-- `create or replace` keeps the grants the three rewritten functions already have. The two new
-- ones read only their arguments, so the default execute grant is harmless; revoked anyway, since
-- nothing outside these definer functions calls them.
revoke all on function public.scout_hometown_country(text) from public, anon, authenticated;
revoke all on function public.scout_list_numbers(jsonb, text[]) from public, anon, authenticated;
