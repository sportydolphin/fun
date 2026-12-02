// Each player's batted balls over a slice of the season, counted off RetroWPBL's call on the row
// that ends each plate appearance (`PlayDetails.battedBall`, laid on by playDetails.ts).
//
// ONE COUNT FOR EVERY PATH. The job that stores each season (derive/playerSeasons.ts) and the two
// readers that build a season from the lines when the stored rows are stale (StatsView and the
// search board, searchAnswers.ts) all count here and attach with `withBattedBalls`, so a GB% built
// either way is the same division of the same integers, which playerSeasons.test.ts holds them to.
//
// No runtime imports beyond pure modules, for the job's bundle.
import { battedBallShares, type BattedBalls, type WpblBattingTotals, type WpblPitchingTotals } from '../stats'
import { scopedLines, type SeasonScope } from '../season'
import type { WpblGame, WpblRunValuePlay } from '../types'

export interface BattedBallsBy {
  /** A batter's own, by player id. */
  batting: Map<string, BattedBalls>
  /** Against a pitcher, by player id. */
  pitching: Map<string, BattedBalls>
  /** The whole league's, which is the same on both sides. */
  league: BattedBalls
}

const NONE: BattedBalls = { gb: 0, ld: 0, fb: 0, pu: 0 }
const KIND = { G: 'gb', L: 'ld', F: 'fb', P: 'pu' } as const

export function battedBallsBy(plays: readonly WpblRunValuePlay[], games: WpblGame[], scope: SeasonScope): BattedBallsBy {
  const batting = new Map<string, BattedBalls>(), pitching = new Map<string, BattedBalls>()
  const league = { ...NONE }
  const bump = (m: Map<string, BattedBalls>, id: string, k: keyof BattedBalls) => {
    let b = m.get(id)
    if (!b) m.set(id, b = { ...NONE })
    b[k]++
  }
  for (const p of scopedLines([...plays], games, scope)) {
    const call = p.details?.battedBall
    if (!call) continue
    const k = KIND[call]
    league[k]++
    if (p.batter_id) bump(batting, p.batter_id, k)
    if (p.pitcher_id) bump(pitching, p.pitcher_id, k)
  }
  return { batting, pitching, league }
}

/** A total with its batted balls and their shares. A player with none in the slice gets zeros (the
 *  counts were read, and none is a fact), whose shares are null, which the board prints as a dash. */
export function withBattedBalls<T extends WpblBattingTotals | WpblPitchingTotals>(t: T, b: BattedBalls | undefined): T {
  const batted = b ?? NONE
  return { ...t, batted, ...battedBallShares(batted) }
}
