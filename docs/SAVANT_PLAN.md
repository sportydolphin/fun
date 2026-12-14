# Percentile panel: plan

A player page's percentile panel in the form Baseball Savant made familiar: one row per stat, a
circle on a blue-to-red scale at the player's percentile, the figure beside it, grouped by side.
Planned Dec 13, 2026, after xBA on each batted ball (v1.367.0).

## Where it stands

The player page already has the bones (docs/TRACKED_PLAN.md step 3): `wpbl_tracked_seasons` stores
each player's tracked figures with rank and percentile against the Tracked board's own gates, and
`player/Tracked.tsx` draws them as single-color bars. What is missing is the rest of Savant's rows
and its look.

| Savant row | Here |
|---|---|
| xwOBA, xBA, xSLG, exit velocity, Hard-hit%, Chase% | Stored and ranked |
| Fastball velocity, spin, xwOBA against, Zone%, xWhiff% | Stored and ranked |
| K%, BB%, Whiff% | Stored (step 1): K% and BB% off the box score, Whiff% over the linked swings. A hitter's BB% unranked |
| Sweet-spot% (8 to 32 degrees) | Stored unranked (step 1): no spread between hitters beyond chance in 2026 |
| Barrel% | Stored (step 1): a ball whose own xBA is at least .500 and xSLG at least 1.500, from the league's contact model, Savant's own rule under its speed table; MLB's 98 mph floor fits almost nobody here |
| Extension | Stored (step 1) |
| GB% | Not stored: a pitcher's needs 92 balls for 0.5 (the most allowed is 83), and it is no hitter row on Savant |
| xERA | Stored (step 1b): Base Runs over the expected line, per out, on the league's ERA |
| Batting, baserunning, fielding run value | Stored (step 1b): WAR's own parts, so they match the Overall board. Batting ranked; the other two unranked |
| Pitching run value; by pitch group | Stored unranked (step 1b): linear weights against for the total, each pitch off its count for the groups |
| Outs above average, pop time | Stored; OAA unranked until a season's chances measure the fielder |
| Bat speed, squared-up, sprint speed, arm strength | Not possible: the league's TrackMan feed has pitches and the balls hit off them, no bat, runner or outfield-throw tracking |

**Sample.** About 28 hitters reach 25 tracked balls in play in 2026 and about 32 pitchers qualify,
so a rank moves a percentile about 3 points. Gates come from `npm run tracking-reliability`, at the
0.7 bar where it leaves a board populated and 0.5 where 0.7 empties it (the owner's rule, Dec 12,
2026). Below the gate a row shows its sample instead of a circle, as the strip does now.

## Order of work

1. **The missing rates, stored (no new screen). Done.** `TRACKED_STATS` version 6, in
   `derive/trackedSeason.ts`'s `panelRates` for players and teams, each ball's xSLG stored beside its
   xBA. Gates measured Dec 13, 2026 (`npm run tracking-reliability`, 2026 regular season):

   | Stat | Bar | Gate | Ranked |
   |---|---|---|---|
   | Barrel% | 0.70 at 26 balls | the exit gate, 1 ball a tracked game | 16 hitters |
   | Whiff% | 0.50 at 27 swings / 75 swings | 0.9 / 2.5 a tracked game | 50 hitters / 19 pitchers |
   | K% | 0.50 at 33 PA / 56 batters faced | 1.1 / 1.9 a game played | 34 hitters / 17 pitchers |
   | BB% (pitchers) | 0.50 at 59 batters faced | 2.0 a game played | 17 pitchers |
   | Extension | 0.99 by the second pitch | the pitch gate | 32 pitchers |

   A hitter's BB% (1,373 PA for 0.5) and Sweet-spot% (94 balls) are stored unranked; barrels and
   ground balls against a pitcher showed no spread beyond chance and are not stored.
   - **1b. Done.** Version 7. xERA is a pitcher's expected runs per out against the league's, on
     the league's ERA: Base Runs over the expected line (each tracked ball's expected hits, total
     bases and home runs, the walks and strikeouts as they were), its advancement multiplier fit so
     the league's line scores the league's runs. Savant's straight line from xwOBA does not survive
     this run environment: linear weights reach zero runs near a .250 xwOBA, which put 2026's best
     contact against (.254, a 1.83 ERA) at 0.07. Base Runs puts that pitcher at 1.84.

     | Stat | Bar | Gate | Ranked |
     |---|---|---|---|
     | Batting run value | 0.50 at 49 PA | 1.6 a game played | 18 hitters |
     | xERA | xwOBA against's | the ball gate | 20 pitchers |
     | Pitching run value | 0.50 needs 209 batters faced, the most is 133 | none | unranked |
     | Baserunning run value | no spread beyond chance | none | unranked |
     | Pitch-group run value | about 1,260 pitches for 0.50 | none | unranked |
     | Fielding run value | the outfield's chances again (`trackedFielding.ts`) | none | unranked |

     The batting, baserunning and fielding figures are the job running `playerValueSeasons` itself,
     so the Tracked board's chunk never loads the WAR engine. Teams get xERA only; their Value rows
     wait for step 3. A reader rescales xERA to its ERA basis (`eraBasis` on the definition).
2. **The panel. Done (v1.368.0).** `PercentilePanel` in `player/Tracked.tsx` replaces the strip,
   in the look the owner picked from six mockups on Dec 13, 2026 ("fill bar"): per row the label,
   a track whose color fills from the left to a circle at the percentile holding the number, and
   the figure at the right. Blue low, gray near the 50th, red high (`percentileTone.ts`, one set of
   stops per theme so the circle holds 3:1 against the card and its number 4.5:1 on it). Ranked
   stats only (`panelSections.ts`): an unranked stat would put a figure with no circle in a
   ranking, so those stay on the Tracked board. Hitters get Value (batting run value) and Hitting,
   catchers a Fielding block (pop time, exchange), pitchers Pitching. Below a stat's gate the row
   carries a faded bar in its color to where the figure would sit among the qualified, with no
   circle and no number (`provisional`, stored from half the gate, version 8; below half the track is
   empty, since a handful of balls ranks anywhere), and one key line under the panel says what faded
   means. Two earlier tries read as too much text: the sample on every row, then a hollow numbered
   circle with "16 balls in play · 30 to qualify" under it. "Poor, Average, Great" heads the track
   column and a tick marks the middle of every track. Pitch mix became bars from the league's share in the panel's colors (red better,
   blue worse). The season picker is the card's own.
3. **Fielding ranked, and teams.** OAA ranks once a season's outfield chances measure the fielder;
   the team page gets the panel from the `team_hitting` and `team_pitching` rows.
