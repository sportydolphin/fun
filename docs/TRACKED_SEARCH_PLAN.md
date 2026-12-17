# Tracked search: plan

Written Dec 16, 2026. What the search box can ask of TrackMan's data beyond what it answered on that
day, one pull request a step. The parser is `src/wpbl/searchTracking.ts` (its header lists every kind
of answer), pitch types are `src/wpbl/searchPitchTypes.ts`, and the stored balls are
`wpbl_tracked_balls` (`src/wpbl/api/trackedBalls.ts`).

## Already answered before this plan

Fastest pitch, hardest-hit ball, longest ball, longest and hardest-hit home run (batter's side and
"allowed"), max exit velocity and max velo leaders, every stored season figure (xBA, xwOBA, barrel
rate, chase rate, pop time and the rest), and pitch types ("Sato slider spin", "best changeup").

## 1. One ball by its xBA, launch angle or result (v1.390.0)

From the stored balls, which carry the result, xBA, exit speed, launch angle and distance, and both
the batter's and the pitcher's side. No new table or job.

| Question | Balls | Ranked by |
|---|---|---|
| lowest-xBA hit, luckiest hit | hits | xBA, lowest first |
| highest-xBA out, unluckiest out | batter put out | xBA, highest first |
| hardest-hit out | batter put out | exit speed |
| shortest home run | home runs | distance, shortest first |
| lowest-xBA home run, cheapest home run | home runs | xBA, lowest first |
| highest / lowest launch angle home run | home runs | launch angle |

The labels match the Tracked board's own lists ("Highest-xBA outs", "Lowest-xBA hits"). Each names
a kind of ball, which keeps it apart from the season figure: "lowest xBA" is still a hitter's season.

**Left out: softest hit.** The slowest readings on hits are chops read at -40 to -65 degrees that
went under 10 feet (14.9 mph on a single to the pitcher). That is the bounce, not the bat, and
`trustedExit` only drops misreads at the fast end. Revisit if a low-end misread rule is added.

## 2. Thresholds and counts

"100 mph balls", "Whitmore balls over 95", "home runs over 300 feet", "hits under 70 mph",
"Hunters 90+ mph pitches allowed". A head count on the stored balls with the same owners as step 1,
and the top few as rows. Pitch speeds need step 4's stored pitches, so balls first.

## 3. One game or one day

"Hardest-hit ball last night", "longest ball Hunters vs Queens Aug 21", "lowest-xBA hit in
game X". `fetchWpblGameBalls` already reads one final's balls for the play-by-play; the date and
matchup words come from the parsing search already has.

## 4. Pitch records beyond speed

"Highest-spin pitch", "biggest-breaking curveball", "fastest pitch hit for a home run", "fastest
strikeout pitch", "slowest pitch". The Tracked board's stored lists hold only the fastest pitches,
and a season is about 10,000 pitch rows, too many for a keystroke (the precompute rule). Needs a
small stored top-N per record from the tracked-seasons job: a migration, the job, a reader and the
parser. The largest step.

## 5. A player's luck (owner's decision)

"Whitmore BA vs xBA". `searchTracking.ts` already refuses to rank a figure that ranks nobody, since
a list would rank luck. Proposed: the named player's answer only, no leaders list, unless the owner
wants that rule changed.
