import type { TrackedRowRole, TrackedStat } from './trackedSeasonRow'

// THE LEAGUE'S LINE ON THE TRACKED VIEW, from the rows the view already read. The league row there
// was blank until Dec 30, 2026, because an average of players' averages is not the league's. An
// average weighted by what each was taken over is: every tracked ball and pitch is on exactly one
// team's row, so the four teams' figures, each times its own sample, add back up to the league's.
//
// THE EXPECTED STATS WEIGH BY PLATE APPEARANCES, NOT THEIR STORED SAMPLE. That sample is balls in
// play, their gate, while xBA and xSLG are over at-bats and xwOBA over plate appearances, strikeouts
// and walks included: weighted by balls in play, 2026's xSLG came out .002 high. At-bats are not on
// the row, so plate appearances less walks stand in for them. Read off the pitching rows for both
// sides, so one league never prints two averages for the same plate appearances. Checked against
// box-score at-bats for 2026: the same three decimals in the regular season and in the playoffs.
//
// NO FIGURE FOR A MAX OR A MEDIAN (Max EV, Max Velo, Tempo): neither can be put back together from
// the teams' own. Their columns carry `league: false` (trackedColumns.ts).

type Rows = ReadonlyMap<string, ReadonlyMap<string, TrackedStat>>

/** Stats over at-bats and over plate appearances; every other one is over its own `n`. */
const PER_AB = new Set(['xba', 'xslg'])
const PER_PA = new Set(['xwoba', 'wobaGap'])
/** Stored keys the league has no figure for. */
export const NOT_AVERAGED: ReadonlySet<string> = new Set(['maxExit', 'maxVelo', 'tempo', 'tempoOn'])

function pooled(rows: Rows, keep: (key: string) => boolean): Map<string, TrackedStat> {
  const sums = new Map<string, { sum: number; weight: number; n: number }>()
  for (const stats of rows.values()) {
    const pa = stats.get('kPct')?.n ?? 0
    const walks = stats.get('bbPct')?.value ?? 0
    for (const [key, s] of stats) {
      if (!keep(key) || NOT_AVERAGED.has(key)) continue
      const w = PER_AB.has(key) ? pa * (1 - walks) : PER_PA.has(key) ? pa : s.n
      const a = sums.get(key) ?? { sum: 0, weight: 0, n: 0 }
      a.sum += s.value * w; a.weight += w; a.n += s.n
      sums.set(key, a)
    }
  }
  const out = new Map<string, TrackedStat>()
  for (const [key, a] of sums) {
    if (a.weight > 0) out.set(key, { key, value: a.sum / a.weight, n: a.n, gate: 0, rank: null, of: 0, pct: null })
  }
  return out
}

const expected = (key: string) => PER_AB.has(key) || PER_PA.has(key)

/** The league's tracked figures for a side, keyed as a player's are. Fielding has no team rows, and
 *  needs none: every chance and every timed throw is on one fielder's. */
export function trackedLeague(by: Record<TrackedRowRole, Rows>, side: 'hitting' | 'pitching' | 'fielding'): Map<string, TrackedStat> {
  if (side === 'fielding') return pooled(by.fielding, () => true)
  const own = pooled(side === 'hitting' ? by.team_hitting : by.team_pitching, k => !expected(k))
  for (const [k, s] of pooled(by.team_pitching, expected)) own.set(k, s)
  return own
}
