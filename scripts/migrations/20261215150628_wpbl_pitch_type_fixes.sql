-- wpbl pitch type fixes: TrackMan's fastball label checked against how the pitch moved.
-- Created 2026-12-15. Applied by scripts/migrate.mjs.
--
-- WHY. A pitcher's fastball velocity averages the pitches TrackMan called "Fastball", and its
-- labels are not always right. Jacqui Reynolds' 2026 "fastballs" were two groups: 76 at 66-71 mph
-- breaking 10-12 inches arm side, and 28 at 62-65 mph breaking 2-7 inches glove side, which is
-- where sliders go and no fastball does. Those 28 read as a 67.4 mph fastball that is 68.3. The
-- other way, 45 of the same pitcher's pitches came as "Undefined", some at the fastball's speed and
-- movement, and counted nowhere.
--
-- THE RULE (`wpbl_pitch_type_rule`), per pitcher and season, against the median of the pitches the
-- feed itself called a fastball (30 at least, or the pitcher is left alone):
--   "Fastball" -> "Undefined"  8+ inches glove side of that median and 2+ mph under it.
--   "Undefined" -> "Fastball"  within 2 mph, within 4 inches glove side (any amount arm side, so a
--                              two-seamer with more run stays in) and within 4 inches vertically.
-- Checked on 2026 against TrackMan's own labels: the first test catches 90% of its sliders and 84%
-- of its curveballs but only 2.4% of its fastballs; the second passes no slider or curveball, 11%
-- of its changeups and 65% of its fastballs. A misnamed fastball becomes "Undefined" (unknown), not
-- a slider or cutter, because movement alone cannot say which it was.
-- The medians come from the feed's labels (`pitch_type_feed` once a fix is in), never from fixed
-- ones, so a fix cannot feed the next run's medians and drift.
--
-- WHY A TABLE AND A TRIGGER, the same as wpbl_tracking_fills (20261211012306): `pitch_type` is
-- generated from `raw`, and every reader (the boards' views, the game page, the arsenal, the stored
-- seasons) reads that column. Laid into `raw`, one fix reaches all of them, and the ingest's next
-- upsert of the feed's row gets it back from the trigger. `raw.pitch_type_feed` keeps the feed's
-- word, and a fix applies only while the feed still says what the fix was made from, so a league
-- relabel wins by itself.
--
-- WHO RUNS IT. `wpbl_refresh_pitch_type_fixes()` rewrites the table to the rule and re-lays only the
-- rows that changed: once below, and nightly after the drift check (`npm run fix-pitch-types`),
-- since a new game moves a pitcher's medians. Those writes move the tracked-inputs marker, so the
-- stored seasons recompute.

create table if not exists public.wpbl_pitch_type_fixes (
  activity_id text primary key,
  game_id     uuid not null references public.wpbl_games(id) on delete cascade,
  season      integer not null,
  pitcher     text not null,          -- the player's id, or the feed's id when no player holds it
  feed_type   text not null,          -- what the feed called it when the fix was made
  pitch_type  text not null,          -- what readers see instead
  method      text not null,          -- 'movement'
  created_at  timestamptz not null default now()
);
create index if not exists wpbl_pitch_type_fixes_game_idx on public.wpbl_pitch_type_fixes (game_id);

-- Written only by the refresh function. No policy: readers see the fixed type on wpbl_pitch_tracking.
alter table public.wpbl_pitch_type_fixes enable row level security;

create or replace view public.wpbl_pitch_type_rule with (security_invoker = true) as
-- Per player, not per feed id: a player can hold several (`api_ids`), and a pitcher split across two
-- would get two sets of medians, each from part of the fastballs.
with ids as (
  select distinct on (a) a, pl.id::text as player
  from public.wpbl_players pl, unnest(array_append(coalesce(pl.api_ids, '{}'), pl.api_id)) a
  where a is not null
  order by a, pl.id
), p as (
  select t.activity_id, t.game_id, extract(year from g.game_date)::integer as season,
         coalesce(ids.player, t.pitcher_id) as pitcher,
         coalesce(t.raw ->> 'pitch_type_feed', t.raw ->> 'pitch_type') as feed_type,
         t.release_speed as v, t.horizontal_break as hb, t.vertical_break as vb
  from public.wpbl_pitch_tracking t
  join public.wpbl_games g on g.id = t.game_id
  left join ids on ids.a = t.pitcher_id
  where t.pitcher_id is not null and t.release_speed > 0
    and t.horizontal_break is not null and t.vertical_break is not null
), fb as (
  -- Arm side is the median fastball's side: TrackMan signs break toward third base, so a
  -- right-hander's fastball is positive and a left-hander's negative (trackingReadings.ts).
  select season, pitcher, sign(percentile_cont(0.5) within group (order by hb)) as arm,
         percentile_cont(0.5) within group (order by v) as mv,
         percentile_cont(0.5) within group (order by hb) as mhb,
         percentile_cont(0.5) within group (order by vb) as mvb
  from p
  where feed_type ~* '^(fastball|(fourseam|twoseam)(fastball)?)$'
  group by season, pitcher
  having count(*) >= 30
)
select p.activity_id, p.game_id, p.season, p.pitcher, p.feed_type,
       case when p.feed_type = 'Undefined' then 'Fastball' else 'Undefined' end as pitch_type
from p
join fb using (season, pitcher)
where fb.arm <> 0 and (
  (p.feed_type ~* '^(fastball|(fourseam|twoseam)(fastball)?)$'
    and fb.arm * (fb.mhb - p.hb) >= 8 and p.v <= fb.mv - 2)
  or (p.feed_type = 'Undefined'
    and abs(p.v - fb.mv) <= 2 and fb.arm * (p.hb - fb.mhb) >= -4 and abs(p.vb - fb.mvb) <= 4)
);
-- New views in public are granted to anon by default; this one is the refresh's working, not a read.
revoke all on public.wpbl_pitch_type_rule from anon, authenticated;

create or replace function public.wpbl_tracking_pitch_type_raw() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.wpbl_pitch_type_fixes;
begin
  if new.raw is null then return new; end if;
  -- Back to the feed's own word first, so a removed fix comes out and a changed one is laid fresh.
  if new.raw ? 'pitch_type_feed' then
    new.raw := jsonb_set(new.raw, '{pitch_type}', new.raw -> 'pitch_type_feed') - 'pitch_type_feed' - 'pitch_type_fix';
  end if;
  select * into f from public.wpbl_pitch_type_fixes where activity_id = new.activity_id;
  if found and (new.raw ->> 'pitch_type') is not distinct from f.feed_type then
    new.raw := new.raw || jsonb_build_object(
      'pitch_type', f.pitch_type, 'pitch_type_feed', new.raw -> 'pitch_type', 'pitch_type_fix', f.method);
  end if;
  return new;
end $$;
revoke all on function public.wpbl_tracking_pitch_type_raw() from public, anon, authenticated;

drop trigger if exists wpbl_tracking_pitch_type_raw on public.wpbl_pitch_tracking;
create trigger wpbl_tracking_pitch_type_raw
  before insert or update of raw on public.wpbl_pitch_tracking
  for each row execute function public.wpbl_tracking_pitch_type_raw();

-- Returns how many pitches changed type. Two statements, not one: a delete and an upsert of the
-- same key in one statement is an error.
create or replace function public.wpbl_refresh_pitch_type_fixes() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  gone text[];
  added text[];
  changed text[];
begin
  with d as (
    delete from public.wpbl_pitch_type_fixes f
    where not exists (
      select 1 from public.wpbl_pitch_type_rule w
      where w.activity_id = f.activity_id and w.feed_type = f.feed_type and w.pitch_type = f.pitch_type)
    returning f.activity_id)
  select coalesce(array_agg(activity_id), '{}') into gone from d;

  with i as (
    insert into public.wpbl_pitch_type_fixes (activity_id, game_id, season, pitcher, feed_type, pitch_type, method)
    select w.activity_id, w.game_id, w.season, w.pitcher, w.feed_type, w.pitch_type, 'movement'
    from public.wpbl_pitch_type_rule w
    where not exists (select 1 from public.wpbl_pitch_type_fixes f where f.activity_id = w.activity_id)
    returning activity_id)
  select coalesce(array_agg(activity_id), '{}') into added from i;

  changed := gone || added;
  if cardinality(changed) > 0 then
    update public.wpbl_pitch_tracking set raw = raw where activity_id = any(changed);
  end if;
  return (select count(distinct x) from unnest(changed) x);
end $$;
revoke all on function public.wpbl_refresh_pitch_type_fixes() from public, anon, authenticated;

select public.wpbl_refresh_pitch_type_fixes();
