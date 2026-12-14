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
| xERA | Step 1b: xwOBA against on the ERA scale |
| Batting, pitching run value; by pitch group | Step 1b: run expectancy and `countValue.ts` |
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
   - **1b.** xERA and the run-value rows.
2. **The panel.** Replaces the Tracked strip: Value, Hitting or Pitching, and Fielding sections; a
   circle per row on a diverging scale (blue low, gray near the 50th, red high) holding the
   percentile number, so color is never the only cue; the figure at the right; a season picker.
   The scale's ends hold 3:1 against the card in both themes. Reads the same stored row, so no new
   fetch, and its loading state is the panel drawn empty.
3. **Fielding ranked, and teams.** OAA ranks once a season's outfield chances measure the fielder;
   the team page gets the panel from the `team_hitting` and `team_pitching` rows.
