// Each player's pitch mix over a slice of the season, counted off the play log's pitch sequences
// with the Pitch by pitch board's own decoder (`readSequence`), so a Whiff% in the Players table and
// one on that board are the same division of the same integers.
//
// ONE COUNT FOR EVERY PATH, as battedBalls.ts has: the job that stores each season
// (derive/playerSeasons.ts) and the two readers that build a season from the lines when the stored
// rows are stale (StatsView and searchAnswers.ts) all count here and attach with `withPitchMix`.
//
// No runtime imports beyond pure modules, for the job's bundle.
import { pitchMixRates, type PitchMix, type WpblBattingTotals, type WpblPitchingTotals } from '../stats'
import { scopedLines, type SeasonScope } from '../season'
import { readSequence } from './pitches'
import type { WpblGame, WpblRunValuePlay } from '../types'

export interface PitchMixBy {
  /** What a batter saw, by player id. */
  batting: Map<string, PitchMix>
  /** What a pitcher threw, by player id. */
  pitching: Map<string, PitchMix>
  /** The whole league's, the same on both sides. */
  league: PitchMix
}

export const NO_PITCH_MIX: PitchMix = { pa: 0, n: 0, swing: 0, whiff: 0, called: 0, fps: 0, two: 0, twoK: 0, three: 0 }

export function pitchMixBy(plays: readonly WpblRunValuePlay[], games: WpblGame[], scope: SeasonScope): PitchMixBy {
  const batting = new Map<string, PitchMix>(), pitching = new Map<string, PitchMix>()
  const league = { ...NO_PITCH_MIX }
  const add = (m: PitchMix, c: ReturnType<typeof readSequence>, k: boolean) => {
    m.pa++
    m.n += c.pitches
    m.swing += c.counts.swinging + c.counts.foul + c.counts.inplay
    m.whiff += c.counts.swinging
    m.called += c.counts.called
    if (c.firstPitchStrike) m.fps++
    if (c.reachedTwoStrikes) { m.two++; if (k) m.twoK++ }
    // Balls never come off the count, so three of them in the sequence is a three-ball count reached.
    if (c.counts.ball >= 3) m.three++
  }
  const of = (m: Map<string, PitchMix>, id: string) => {
    let x = m.get(id)
    if (!x) m.set(id, x = { ...NO_PITCH_MIX })
    return x
  }
  for (const p of scopedLines([...plays], games, scope)) {
    // Only the rows that end a plate appearance carry a sequence; steals and substitutions are null.
    if (!p.pitch_sequence) continue
    const c = readSequence(p.pitch_sequence)
    const k = p.event_type === 'strikeout'
    add(league, c, k)
    if (p.batter_id) add(of(batting, p.batter_id), c, k)
    if (p.pitcher_id) add(of(pitching, p.pitcher_id), c, k)
  }
  return { batting, pitching, league }
}

/** A total with its pitch mix and the rates on it. None in the slice is zeros (the plays were read),
 *  whose rates are null, which the board prints as a dash. */
export function withPitchMix<T extends WpblBattingTotals | WpblPitchingTotals>(t: T, m: PitchMix | undefined): T {
  const mix = m ?? NO_PITCH_MIX
  const r = pitchMixRates(mix)
  return 'outs' in t
    ? { ...t, mix, whiffPct: r.whiffPct, cswPct: r.cswPct, fStrikePct: r.fStrikePct, putAwayPct: r.putAwayPct, threeBallPct: r.threeBallPct }
    : { ...t, mix, pPerPa: r.pPerPa, swingPct: r.swingPct, whiffPct: r.whiffPct }
}
