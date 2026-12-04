-- wpbl_play_details.fielders: who RetroWPBL has at each position when the plate appearance ends.
--
-- WHY. Playing time at a position (outs, and so innings) and every fielding rate are credited to
-- whoever stood there at each play. The feed says it only through the box score's starting
-- positions and its substitution rows, replayed by defenseIndex in src/wpbl/derive/fielding.ts,
-- which is right on 99.4% of 2026's fielder-plays once its names are matched loosely. RetroWPBL
-- writes the whole defense on every event, so where it has the game, it settles the rest: two box
-- scores that swap an outfield pair, a starter the feed never names.
--
-- THE FEED STAYS THE FIRST LAYER. RetroWPBL arrives days after a game; the feed's account is what a
-- reader sees until then, and what stands wherever this is null.
--
-- SHAPE. {"team": <fielding team id>, "c": <player id>, "1b": ..., "rf": ...}, the eight fielders
-- besides the pitcher, who is on the play row already. Null where the resolver did not write it:
-- a plate appearance RetroWPBL does not have, or a team-game whose RetroWPBL lineup contradicts
-- itself (a position empty, or one player at two), which the resolver reports instead. The team is
-- in the value because a play row is the batting team's and a reader asks by the fielding one.
alter table public.wpbl_play_details add column if not exists fielders jsonb;

comment on column public.wpbl_play_details.fielders is
  'RetroWPBL''s defense at this PA: {team, c, 1b, 2b, 3b, ss, lf, cf, rf} as player ids. Null where '
  'RetroWPBL has no consistent lineup for the team-game. Written by resolve-wpbl-retro.';
