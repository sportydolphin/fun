-- wpbl_play_details.between_pitches: pickoff throws, runners' plays and runners going, on their pitch.
--
-- WHY. The columns beside it count pickoff throws and runners going per plate appearance, and a replay
-- needs which pitch. The league's log cannot say: it puts a steal ahead of the plate appearance it
-- interrupted, with no count. RetroWPBL's pitch string has it, and wpbl_retro_events has no public read
-- on purpose, so the resolver copies what a drawing needs, as it does for `fielding`.
--
-- PUBLIC, LIKE THE REST OF THIS TABLE: anyone can read it, although the replay is owner-only.
--
-- SHAPE. {"events": [{"after": 2, "base": 1, "by": "p", "row": 41}, {"after": 3, "row": 42}], "going": [3]}
--   events  in order. `after` is how many of the plate appearance's pitches had been thrown. `base` and
--           `by` (p or c) are a throw; `row` is the league's own row for it, when it logged one. `play`
--           marks a throw that ended in a play the league has no row for.
--   going   the pitches (1 is the first) a runner was going on. Which runner is not recorded.
-- Null with nothing between the pitches, and where the sequence shown is not RetroWPBL's.
alter table public.wpbl_play_details add column if not exists between_pitches jsonb;

comment on column public.wpbl_play_details.between_pitches is
  'Pickoff throws, runners'' plays and pitches with a runner going, from RetroWPBL''s pitch string: '
  '{events: [{after, base, by, row, play}], going: [pitch]}. Null where there are none. Written by resolve-wpbl-retro.';
