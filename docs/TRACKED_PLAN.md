# Tracked board: enrichment plan

Written Dec 12, 2026 as a handoff; revised the same day against `main` and a new measurement (below). The Tracked board is `/wpbl/stats?board=tracked` (Stats >
Analysis > Tracked), drawn by `src/wpbl/TrackingView.tsx`. Read this file, `CLAUDE.md`, and
`src/wpbl/CLAUDE.md` (the TrackMan traps) before starting.

## Where it stands (on `main`)

- **Data:** every 2026 final is tracked: 40 games (30 regular season, 10 playoff), 10,849 pitch rows.
  `wpbl_tracking_events` is the view to read: it drops the radar's misreads (doubled spin, exit
  speeds driven into the ground; `src/wpbl/trackingReadings.ts`). Pitches tie to plays through
  `wpbl_pitch_links` (98.9% linked); the call is the scorer's letter (`derive/pitchResults.ts`).
- **Board today:** velocity, spin, pitch-type table, exit velocity, hard-hit rate (85 mph,
  `WPBL_HARD_HIT_MPH`), distance, and expected stats (xBA/xSLG/xwOBA, `derive/expectedStats.ts`,
  `src/wpbl/ExpectedCards.tsx`, v1.355.0). Takes the Stats bar's slice: Regular season, Playoffs, Both.
- **Already built elsewhere, so not to be built again:** Whiff%, CSW%, SwStr%, Swing% and Contact%
  from the play log on the Pitch by pitch board (`board=pitches`, `src/wpbl/PitchView.tsx`); Zone%,
  Swing%, Chase%, Whiff% and CSW% for any selection on the pitch explorer (`/wpbl/pitches`,
  `derive/pitchExplorer.ts`); each pitch priced by the count it moved to (`derive/pitchValue.ts`,
  the Run value board).
- **Plate discipline's one definition:** `src/wpbl/derive/discipline.ts` (swing, whiff, in the
  batter's own zone, chase, intentional balls left out of the zone rates; every rate with its own
  numerator, denominator and gate). The explorer's `summarize` and the reliability script read it.
- **Checks:** `npm run validate-pbp` has `trackingCoverage`, `pitchLinks`, `pitchLinkBatters` and
  `trackingCalibration` (a game whose radar reads every arm >1.5 mph off their norm).
  `npm run expected-check` re-derives the expected-stats model.
  `npm run tracking-reliability` measures how many balls or pitches each stat needs.

## Measured facts to build on (Dec 12, 2026)

- **No radar correction needed.** Game-to-game radar offset is about 0.3 mph, the largest 1.0, mixed
  with arms gaining speed through August. The calibration check guards 2027 instead.
- **2026 was small: 30 regular-season games, 15 a team.** The busiest batter saw 265 pitches
  (67 plate appearances); the busiest pitcher threw 461. Every gate below is measured against that.
- **Reliability** (`npm run tracking-reliability`, regular season). The script now reports two
  methods: split halves (as before, with the harmonic mean of the half sizes, which the plain mean
  overstated for rates) and one-way analysis of variance (deterministic, weighs each player by
  their sample). With about 40 players the split halves moved with the cutoff (batters' Chase%
  needed 480 to 3,000 pitches for 0.7 depending on it), so **gates are set from the analysis of
  variance** and the split halves stay as a check. Events are the stat's own denominator.

  | Stat | n for 0.7, split halves | n for 0.7, ANOVA | Players past that n |
  |---|---|---|---|
  | Exit velocity | 36 balls | 26 balls | (gate 30) |
  | Hard-hit rate | 15 balls | 21 balls | (gate 30) |
  | Launch angle | 236 balls | 71 balls | none ranked |
  | Ground-ball rate | 156 balls | 79 balls | none ranked |
  | Fastball speed / spin | 1-2 fastballs | 1-2 fastballs | (gate 45 pitches) |
  | Batter Chase% | 597 out-of-zone pitches | 190 | **0** |
  | Batter Z-Contact% | 37 swings in the zone | 70 | **0** |
  | Batter Whiff% | 121 swings | 62 | (already on Pitch by pitch) |
  | Batter Zone% | no spread | 1,255 | a batter does not choose it |
  | Pitcher Zone% | 337 located pitches | 244 | **15** |
  | Pitcher Chase% | 151 out-of-zone pitches | 303 | **1** |
  | Pitcher Whiff% | 173 swings | 175 | (already on Pitch by pitch) |
  | Pitcher CSW% | 742 pitches | 703 | (already on Pitch by pitch) |
  | Pitcher run value, one type | 123 pitches | 2,375 (1,018 for 0.5) | **0**: not ranked (step 2) |
  | Pitcher run value, all pitches | 639 pitches | 3,040 | **0** |

  Launch angle and ground-ball rate still must not rank on the 30-ball gate. The two methods
  disagree on them by 3x, so re-measure with 2027's data before giving them a gate. The playoffs
  are too few games to measure on their own; use the regular season's numbers. The playoff slice
  keeps its 10-ball gate on purpose (decided Dec 12): small samples are normal for playoff boards.
- **2026's season is over, and what it holds is the sample.** Every stat in steps 2 to 5 is gated
  on the finished 2026 season. Where 0.7 leaves a card nearly empty, use the "0.5/g" column and
  say so in the gate's comment, as plate discipline does; do not wait for more data.
- **Every new stat gets its gate from that script.** Add the stat to
  `scripts/check-wpbl-tracking-reliability.ts`, run it, and set the gate where reliability reaches
  about 0.7 by the analysis of variance ("0.7/g" is the per-game figure a gate takes; plate discipline uses 0.5, below). Cite the
  number in a comment next to the gate. The "Ranked" column says how many players clear it: a card
  draws only when enough do (step 1), so a gate set honestly can leave a card off for a season.

## Order of work

One pull request per step. Ideas already on `ROADMAP-WPBL.md`'s TrackMan list (catcher pop times,
item 6; the umpires' zone, item 7; pitch mix by count; records and search answers) stay there and can
slot in between.

### 1. Plate discipline (v1.356.0)

Only what the board does not already have elsewhere: Whiff% and CSW% are on the Pitch by pitch
board, and repeating them on Tracked would be two leaderboards of one number.

| Hitting | Pitching |
|---|---|
| Chase% | Zone% |
| Z-Contact% (contact on swings in the zone) | Chase% (induced) |

- **Done on the branch:** `derive/discipline.ts` with unit tests (`__tests__/discipline.test.ts`),
  the explorer's `summarize` reading it, intentional balls (`strike_zone_decision`
  `BallIntentional`, 32 in 2026) left out of Zone% and Chase% on both surfaces, a per-season read of
  every pitch by its games (`fetchWpblGamesPitches`, so the read does not grow with each year), and
  the reliability script measuring every discipline rate with the board's own functions.
- **The bar is 0.5 for these, by the owner's decision (Dec 12, 2026).** 2026 is over and was 15
  games a team: at 0.7 no batter qualified for either hitting card and one pitcher for Chase%.
  At 0.5 (gates in `DISCIPLINE_GATES`, from the "0.5/g" column, re-measured after #528's heights): Chase% 28 batters, Z-Contact% 32,
  Zone% 28 pitchers, Chase% 20. **The season's sample is what we use**: a finished season does not
  get longer, so a gate that waits for more data only hides the card.
- **Rule for the cards:** a card draws only when at least 5 players clear its gate, so an early
  April shows nothing rather than a list of two. The InfoDot states the gate and the league rate.
- **Shipped in v1.356.0** (`src/wpbl/DisciplineCards.tsx`, last on each side of the board, fed by
  `fetchWpblGamesPitches` and cut through `scopedLines` like the rest).
- **Slice:** the postseason is read by `game_type`: the feed marks 2026's playoff games
  `counts_in_standings: true` (trap in `src/wpbl/CLAUDE.md`).

### 2. Stuff grade: expected whiff rate (v1.357.0)

Planned as runs by pitch type and then a stuff grade fit to them. Both were measured first, and
neither holds on 2026 (decided with the owner, Dec 12, 2026):

- **Runs by pitcher and pitch type are noise.** `derive/pitchValue.ts`'s `pitchWorths` prices each
  pitch, filed under its letter in the sequence (the index `wpbl_pitch_links` uses). Summed by
  pitcher and type they need about 1,000 pitches for 0.5 reliability by the analysis of variance,
  and the busiest arm threw 461. Not ranked anywhere; both checks still measure them.
- **A stuff grade fit to run value knows nothing:** out-of-sample R² below zero at every setting
  (`npm run stuff-check -- --target runs`).
- **Fit to whiffs it holds.** `derive/stuff.ts` grades a pitch by the league's whiff rate on swings
  at pitches with the same speed, spin, arm-side break, vertical break, extension and (off a
  fastball) gap to the pitcher's fastball, a kernel average per group as expected stats are.
  Out-of-sample R² +0.72%; fit to half the season's games, a pitcher's grade predicts their Whiff% in
  the other half at r = 0.64, against 0.37 from their actual whiffs (`npm run stuff-check`).
- **Shipped in v1.357.0** as `src/wpbl/StuffCard.tsx` on the pitching side: one type at a time, the
  velocity table's gate (`minTyped`), five pitchers or the type stays off. Feed types only, like the
  velocity table. The model is fit to the season's swings, both kinds of game; the slice picks which
  pitches are graded.
- **Next for it:** run value on top once 2027 adds pitches (rerun `--target runs` first); release
  height and side if the feed ever carries them.

### 3. Player pages: percentiles and batter vs pitch type

A stored table, by the owner's rule (Dec 12, 2026): speed on the reader's end first, so a player page
never reads the season's pitches. Two pull requests:

- **3a, the table (no UI).** `wpbl_tracked_seasons`, one row per season, slice (regular, postseason,
  all), player and role, each stat as `{ key, value, n, gate, rank, of, pct }` with rank and
  percentile only past the board's own gate. Written by `npm run tracked-seasons`
  (`scripts/compute-wpbl-tracked-seasons.ts`), hourly after the player seasons, from the board's own
  code: `derive/trackedSeason.ts`, which TrackingView now draws from too. Stats: exit velocity,
  hard-hit, xwOBA, Chase%, Z-Contact% (hitting); fastball velocity, spin, xwOBA against, Zone%,
  Chase%, expected whiff rate (pitching). Current by `wpbl_tracked_inputs`, a marker triggers keep
  on every input table (the migration says why not a reader-side fingerprint: 600 ms).
- **3b, the page (v1.358.0).** Tracked, after the splits (`player/Tracked.tsx`): each figure with
  its percentile, or its sample against the gate below it. Then By pitch type for a hitter:
  fastball, breaking, offspeed, with pitches, Swing%, Whiff% and the plate appearances ended on
  each. Stored too (`splits`, version 2), so the page reads one row and no pitches. Unranked. Feed
  types only: a batter's pitches come from many pitchers, too few of each to estimate an untyped one
  (83% are typed). The marker moved to a strictly increasing mark set once per writing transaction
  (a long write that began before a shorter one committed could skip it).

### 4. The full board: a Tracked view on Players

Decided with the owner (Dec 12, 2026): each player's season figures become a **Tracked view of the
Players table** (`View` in `src/wpbl/stats/axes.ts`, beside Standard, Advanced and Win Prob), the way
Win Prob took RE24 and WPA off Run value's ten-row lists, and the way FanGraphs puts Statcast and
plate discipline in tabs of its main leaderboard. The Tracked board stays under Analysis for what a
Players row cannot hold: single events (fastest pitches, hardest-hit and longest balls) and pitch
types (one row per pitcher and type, Savant's Pitch Arsenals). Its per-player cards come off once
the view ships. Three pull requests:

- **4a, the store (no UI).** `TRACKED_STATS` gains max exit velocity, xBA and xSLG (hitting) and max
  velocity, xBA and xSLG against (pitching), each flagged `strip: false` so the player page's strip
  keeps its eleven. Version 3. The gates stay: at 30 fair balls exit velocity is 0.73 reliable and
  hard-hit 0.78 (`npm run tracking-reliability`), so 17 batters rank in 2026's regular season. EV and
  hard-hit against for pitchers are measured by the script and left out: each needs about 70 fair
  balls for 0.5 (the most any pitcher allowed was 83), and xwOBA against already reads contact
  quality. Check them again on 2027's sample. Launch angle needs 71 balls for 0.7, more than anyone had.
- **4b, the view.** Columns: hitting PA, balls in play, EV, max EV, Hard-hit%, xBA, xSLG, xwOBA,
  Chase%, Z-Contact%; pitching IP, pitches, FB velocity, max velocity, spin, xWhiff%, Zone%, Chase%,
  xBA, xSLG and xwOBA against. Read from `wpbl_tracked_seasons` by season and slice (about 100 rows).
  **Qualified follows the sorted column's own gate** (its stored `gate` and `n`), as Savant's
  leaderboards take a minimum of the stat's own events: the Players PA bar would rank hitters on
  six balls in play. A cell below its gate prints its figure; only a cell past it is ranked. All
  seasons and Last 5/10 have no stored rows, so the view is disabled there with a hint. URL:
  `?board=season&cols=tracked`; `?board=tracked` keeps working.
  **Shipped in v1.360.0.** `trackedColumns` in `statColumns.ts` builds the columns; a column's own
  bar is `Col.qualifies`, which `rows.ts` uses in place of the side's while that column is the sort,
  and the footer names it (`barOf`). The read is `fetchWpblTrackedBoard(season, scope)`, rows
  without `splits`, shown only while current. The League avg cell stays blank under these columns:
  the stored rows are players', and the mean of their figures is not the league's. A link names a
  column (`?board=players&sort=ev`) and the view follows the sort.
- **4c, the board.** The per-player cards come off; the pitch-type picker becomes one table
  (pitcher, type, count, usage, velocity, spin, both breaks, xWhiff%, Whiff%).
  **Shipped in v1.361.0.** `PitchArsenalTable.tsx` over `derive/pitchArsenal.ts`, from the per-pitch
  read the board already made (feed types only, `trustedSpin`), so the server's pitch-type view is no
  longer read here. Opens on the pitcher, busiest pitch first; any header re-sorts. Kept: fastest
  pitches, hardest-hit and longest balls, wOBA minus xwOBA (no column holds it) and the xBA lists.
  `DisciplineCards` and `StuffCard` are deleted; the season's pitches are read on Pitching only.

### 5. Outfield defense and pop time

Catch probability from each batted ball's direction, distance and hang time (`wpbl_batted_balls`,
from `/hits`), credited to the fielder standing there; outs made minus expected.

**Shipped in v1.365.0 (Dec 13, 2026)** as a Tracked view on Fielding, from
`derive/trackedFielding.ts` through the stored seasons (role `fielding`, version 4). Measured first:
- The radar's direction holds. Of 285 caught fly balls, the left fielders' middle 80% sat from -37 to
  -18 degrees, the center fielders' from -16 to 4, the right fielders' from 7 to 25.
- The catch model (logistic in the speed needed and the hang time, the distance taken from each
  position's average spot since the radar never saw the fielders) fits: Brier 0.13 against 0.25 for
  the base rate, every decile within a few points. 653 chances over 2026, 474 in the regular season.
- OAA does not measure the fielder: split-half r -0.12 at 10 chances or more, 48 the most any
  outfielder had, and a short season will not reach the few hundred chances that would. So OAA is
  stored (Chances reads its sample) but not shown; Catch% and xCatch% print and rank nobody
  (`ranked: false`).
- Pop time counts only a throw in a plate appearance with one attempt at second and that one throw,
  no pickoff beside it and no strikeout on the pitch: 36 of 2026's 143 linked throws. Ranked from
  5 throws (Savant's floor), which 3 catchers reach.

Next: a fielding block on the player page; no infield ground-ball version, since it would share the
outfield's sample problem; catch probability in WAR's range only
as its own decision.

## How to ship each step

- Work on a branch off `origin/main` (the main checkout may be stale; compare first).
- Tests (`npm run test`), typecheck (`npx tsc -b`), lint (`npm run lint`, must print nothing).
- Layout sweep on the Tracked routes, both sides:
  `npm run sweep -- --routes "wpbl/stats?board=tracked,wpbl/stats?board=tracked&side=pitching" --shift`
  against the sweep dev server (`sweep-dev` in `.claude/launch.json`). A new Supabase read, or a changed select, needs
  its fixture recorded: `npm run sweep:record -- --merge --routes <route>`, and the new
  `scripts/fixtures/layout-sweep/*.json.gz` files committed.
- A visible change bumps `src/version.ts` and adds an entry at the top of `src/changelog.ts`.
- Copy follows the house rules: labels, not narration; definitions in an `InfoDot`; American
  English; no em dashes; "team", never the other word. `src/__tests__/houseRules.test.ts` enforces it.
- Open as a draft, `gh pr ready` once, `gh pr merge --auto --squash`. One PR in CI at a time.
