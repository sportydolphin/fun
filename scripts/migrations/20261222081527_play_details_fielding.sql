-- wpbl_play_details.fielding: who fielded the ball, and the throws.
--
-- WHY. The game replay draws the play, and the feed stops at "grounded out to ss". RetroWPBL credits
-- every fielder in order, but wpbl_retro_events has no public read on purpose, so the resolver copies
-- the few fields a drawing needs, as it already does for `fielders`.
--
-- PUBLIC, LIKE THE REST OF THIS TABLE: anyone can read it, although the replay is owner-only.
--
-- SHAPE. {"by": "ss", "plays": [{"from": 1, "by": ["ss", "2b"], "out": true},
--         {"from": 0, "by": ["2b", "1b"], "out": true}], "wild": [{"by": "ss", "base": 1}]}
--   by     the first fielder to the ball, null when none was (a home run, a strikeout).
--   plays  one chain per runner a fielder made a play on, `from` the base they started at (0 is the
--          batter). `out` is false where the last fielder dropped the throw.
--   wild   throwing errors: who threw it and the base it was going to (4 is home), null if not said.
-- Null for a plate appearance with none of these.
alter table public.wpbl_play_details add column if not exists fielding jsonb;

comment on column public.wpbl_play_details.fielding is
  'RetroWPBL''s fielders on this play, in order: {by, plays: [{from, by, out}], wild: [{by, base}]}. '
  'Null where nobody fielded a ball. Written by resolve-wpbl-retro.';
