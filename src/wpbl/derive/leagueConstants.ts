import { positionalRuns, POSITION_SHARE, type WarRates } from './war'
import { fipWeights, WOBA_MIN_EVENTS } from './linearWeights'
import { stealEconomy, type PlayRunValue } from './runExpectancy'
import { fipConstant, plateAppearances, type FipWeights, type WpblBattingTotals, type WpblPitchingTotals } from '../stats'
import type { FieldPosition } from './fielding'

/**
 * The season's constants: every number the site's wOBA, FIP and WAR are built from, in one place,
 * as FanGraphs publishes its own ("Guts"). Until Dec 2026 none of them was printed anywhere, so a
 * reader checking a wRC+ or a WAR had nothing to check it against.
 *
 * NOTHING HERE IS COMPUTED A SECOND WAY. The wOBA and WAR figures are the rates WAR itself was
 * priced at (`WarRates`), and FIP is the Pitching table's own: weights from `fipWeights` over the
 * same plays and the constant from `fipConstant` over the same league line. A number on the card
 * that disagreed with the column it explains would be worse than no card.
 */
export interface LeagueConstants {
  /** The weights as wOBA spends them: runs above an out, times the scale, as FanGraphs prints them. */
  woba: { bb: number; hbp: number; single: number; double: number; triple: number; hr: number }
  /** False while the season has too few triples to price one, and the weight is set halfway
   *  between a double and a home run (`wobaWeights`). */
  tripleMeasured: boolean
  wobaScale: number
  lgWoba: number
  runsPerGame: number
  runsPerPa: number
  runsPerOut: number
  runsPerWin: number
  /** Plain FIP, as the Pitching table prints it. WAR's ifFIP counts infield flies as strikeouts. */
  fip: FipWeights
  fipConstant: number
  /** Runs a stolen base and a caught stealing are worth, and the success rate where they cancel. */
  steal: { perSteal: number; perCaught: number; breakEven: number | null } | null
  /** The league's wins above replacement, and the share of them that goes to position players. */
  replacementWar: number
  positionShare: number
  /** Each position's adjustment over a full team season there, most demanding first. */
  positional: { pos: FieldPosition | 'dh'; runs: number }[]
}

/** The positions in FanGraphs' order, hardest first. A pitcher's fielding carries none. */
const POSITIONS: readonly (FieldPosition | 'dh')[] = ['c', 'ss', '2b', '3b', 'cf', 'lf', 'rf', '1b', 'dh']

export function leagueConstants(input: {
  values: PlayRunValue[]
  rates: WarRates | null | undefined
  batting: WpblBattingTotals
  pitching: WpblPitchingTotals
  /** Teams in the league: a team season is the league's outs (or a lineup slot's plate
   *  appearances) shared between them. */
  teams: number
}): LeagueConstants | null {
  const { rates: r, batting, pitching, teams } = input
  if (!r?.wW || !r.wCtx || teams <= 0 || pitching.outs <= 0) return null
  const fW = fipWeights(input.values)
  const fC = fipConstant(pitching, fW)
  if (!fW || fC == null) return null
  const econ = stealEconomy(input.values)
  const outsPerTeam = pitching.outs / teams
  // A designated hitter takes one lineup slot's plate appearances.
  const dhPaPerTeam = plateAppearances(batting) / teams / 9
  const w = r.wW, k = r.wCtx.scale
  return {
    woba: { bb: w.bb * k, hbp: w.hbp * k, single: w.single * k, double: w.double * k, triple: w.triple * k, hr: w.hr * k },
    tripleMeasured: w.n.triple >= WOBA_MIN_EVENTS,
    wobaScale: k, lgWoba: r.wCtx.lgWoba,
    runsPerGame: pitching.r / r.teamGames, runsPerPa: r.runsPerPa, runsPerOut: r.runsPerOut, runsPerWin: r.rpw,
    fip: fW, fipConstant: fC,
    steal: econ.steals > 0 && econ.caught > 0
      ? { perSteal: econ.perSteal, perCaught: econ.perCaught, breakEven: econ.breakEven }
      : null,
    replacementWar: r.totalWar, positionShare: POSITION_SHARE,
    positional: POSITIONS.map(pos => ({ pos, runs: positionalRuns(pos, r, pos === 'dh' ? dhPaPerTeam : outsPerTeam) })),
  }
}
