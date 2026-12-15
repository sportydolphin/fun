-- wpbl pitch type rule by shape: a slow "fastball" is judged against the pitcher's own pitches.
-- Created 2026-12-15. Applied by scripts/migrate.mjs.
--
-- WHY. 20261215150628 took a "Fastball" out only when it broke 8+ inches glove side of the
-- pitcher's median fastball and came in 2+ mph under it: a slider. A pitcher pointed out what that
-- misses. A changeup moves like a sinking fastball, only slower, so a changeup TrackMan called a
-- fastball breaks arm side and passed the old test. In 2026, 94 "fastballs" were 3+ mph slow and
-- broke arm side; of the 81 from pitchers with labeled changeups, 72 moved like that changeup.
--
-- THE NEW TEST, for a "Fastball" 3+ mph under the pitcher's median fastball: which of the
-- pitcher's own pitch types (each TrackMan label with 10+ pitches that season, by its medians of
-- speed, side break and vertical break) is it nearest? Anything but the fastball, and it becomes
-- "Undefined". Distance weighs 1 mph as 2 inches of break, the scale the first rule used.
--   - 3 mph, not 2: 4.3% of TrackMan's fastballs are that slow and 63% of its changeups.
--   - Against the pitcher's own shapes, so a fastball that cuts naturally, or a sinker, is measured
--     from where it lives, and a tired fastball that still moves like one stays a fastball.
--   - A pitcher with no other type of 10+ pitches has nothing to compare against and is left alone.
-- Speed alone cannot decide it here: TrackMan's changeups average 3.8 mph under the pitcher's
-- fastball, and a quarter sit within 2.4.
-- The "Undefined" -> "Fastball" test is unchanged. 206 pitches leave "Fastball" (127 under the old
-- test) and 272 join it. No pitcher's fastball velocity goes down.
--
-- The view keeps its columns, so `create or replace` is enough; the refresh function and the
-- trigger read it as before.

create or replace view public.wpbl_pitch_type_rule with (security_invoker = true) as
-- Per player, not per feed id: a player can hold several (`api_ids`), and a pitcher split across two
-- would get two sets of medians, each from part of the fastballs.
with ids as (
  select distinct on (a) a, pl.id::text as player
  from public.wpbl_players pl, unnest(array_append(coalesce(pl.api_ids, '{}'), pl.api_id)) a
  where a is not null
  order by a, pl.id
), p as (
  -- The feed's own labels (`pitch_type_feed` once a fix is in), so a fix never feeds the medians.
  select t.activity_id, t.game_id, extract(year from g.game_date)::integer as season,
         coalesce(ids.player, t.pitcher_id) as pitcher,
         coalesce(t.raw ->> 'pitch_type_feed', t.raw ->> 'pitch_type') as feed_type,
         case when coalesce(t.raw ->> 'pitch_type_feed', t.raw ->> 'pitch_type') ~* '^(fastball|(fourseam|twoseam)(fastball)?)$'
              then 'Fastball' else coalesce(t.raw ->> 'pitch_type_feed', t.raw ->> 'pitch_type') end as kind,
         t.release_speed as v, t.horizontal_break as hb, t.vertical_break as vb
  from public.wpbl_pitch_tracking t
  join public.wpbl_games g on g.id = t.game_id
  left join ids on ids.a = t.pitcher_id
  where t.pitcher_id is not null and t.release_speed > 0
    and t.horizontal_break is not null and t.vertical_break is not null
), shapes as (
  select season, pitcher, kind, count(*) as n,
         percentile_cont(0.5) within group (order by v) as mv,
         percentile_cont(0.5) within group (order by hb) as mhb,
         percentile_cont(0.5) within group (order by vb) as mvb
  from p
  where kind is not null and kind not in ('Undefined', 'Other')
  group by season, pitcher, kind
  having count(*) >= 10
), fb as (
  -- Arm side is the median fastball's side: TrackMan signs break toward third base, so a
  -- right-hander's fastball is positive and a left-hander's negative (trackingReadings.ts).
  -- 30 fastballs at least, or the pitcher is left alone.
  select season, pitcher, sign(mhb) as arm, mv, mhb, mvb from shapes where kind = 'Fastball' and n >= 30
), slow as (
  select distinct on (p.activity_id) p.activity_id, s.kind as nearest
  from p
  join fb using (season, pitcher)
  join shapes s on s.season = p.season and s.pitcher = p.pitcher
  where p.kind = 'Fastball' and p.v <= fb.mv - 3
  order by p.activity_id, sqrt(((p.v - s.mv) / 2) ^ 2 + ((p.hb - s.mhb) / 4) ^ 2 + ((p.vb - s.mvb) / 4) ^ 2), s.kind
)
select p.activity_id, p.game_id, p.season, p.pitcher, p.feed_type,
       case when p.kind = 'Fastball' then 'Undefined' else 'Fastball' end as pitch_type
from p
join fb using (season, pitcher)
left join slow using (activity_id)
where (p.kind = 'Fastball' and slow.nearest <> 'Fastball')
   or (p.feed_type = 'Undefined' and fb.arm <> 0
       and abs(p.v - fb.mv) <= 2 and fb.arm * (p.hb - fb.mhb) >= -4 and abs(p.vb - fb.mvb) <= 4);
-- `create or replace` keeps the grants 20261215150628 revoked; said again so this file stands alone.
revoke all on public.wpbl_pitch_type_rule from anon, authenticated;

select public.wpbl_refresh_pitch_type_fixes();
