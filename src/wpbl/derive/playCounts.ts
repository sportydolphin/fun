// Everything a season total counts off the play log rather than the box score, in one pass per
// slice: RetroWPBL's batted balls (battedBalls.ts), the pitch mix (pitchMix.ts) and, for pitchers,
// inherited runners (inherited.ts) and the mound counts (mound.ts: innings, the running game, relief roles),
// and for batters the plate appearances with runners on (situational.ts).
//
// ONE PLACE FOR EVERY PATH. The job that stores each season (derive/playerSeasons.ts) and the two
// readers that build a season from the lines when the stored rows are stale (StatsView and
// searchAnswers.ts) all lay the counts on here, so a column built either way is the same division
// of the same integers, which playerSeasons.test.ts holds them to. A fourth count added to one path
// and not the others is the bug this file exists to prevent.
//
// No runtime imports beyond pure modules, for the job's bundle.
import type { BattedBalls, Inherited, Mound, PitchMix, Situ, WpblBattingTotals, WpblPitchingTotals } from '../stats'
import { inheritedRates, moundRates, NO_MOUND, NO_SITU, situRates } from '../stats'
import { battedBallsBy, withBattedBalls, type BattedBallsBy } from './battedBalls'
import { NO_PITCH_MIX, pitchMixBy, withPitchMix, type PitchMixBy } from './pitchMix'
import { inheritedRunners } from './inherited'
import { moundCounts } from './mound'
import { situationalCounts, type SituBy } from './situational'
import type { SeasonScope } from '../season'
import type { WpblGame, WpblRunValuePlay } from '../types'

export interface PlayCountsBy {
  batted: BattedBallsBy
  mix: PitchMixBy
  /** A reliever's inherited runners by player id; nobody is absent rather than zero. */
  inherited: Map<string, Inherited>
  leagueInherited: Inherited
  /** A pitcher's mound counts by player id (mound.ts), and the league's. */
  mound: Map<string, Mound>
  leagueMound: Mound
  /** A batter's plate appearances with runners on, by player and by team, and the league's. */
  situ: SituBy
}

export const NO_BATTED: BattedBalls = { gb: 0, ld: 0, fb: 0, pu: 0 }
export const NO_INHERITED: Inherited = { ir: 0, is: 0 }
export { NO_PITCH_MIX }

/** Each player's games to count, by side (derive/recent.ts's last N). Without it, every game in the slice. */
export interface PlayCountsKeep { batting: Map<string, Set<string>>; pitching: Map<string, Set<string>> }

export function playCountsBy(
  plays: readonly WpblRunValuePlay[], games: WpblGame[], scope: SeasonScope, keep?: PlayCountsKeep,
): PlayCountsBy {
  const inherited = new Map<string, Inherited>()
  const leagueInherited = { ...NO_INHERITED }
  const keepPitcher = keep && ((id: string, game: string) => !!keep.pitching.get(id)?.has(game))
  for (const [id, l] of inheritedRunners(plays, games, scope, keepPitcher)) {
    inherited.set(id, { ir: l.ir, is: l.is })
    leagueInherited.ir += l.ir; leagueInherited.is += l.is
  }
  const mc = moundCounts(plays, games, scope, keepPitcher || undefined)
  const mound = mc.pitching, leagueMound = mc.league
  if (!keep) {
    return {
      batted: battedBallsBy(plays, games, scope), mix: pitchMixBy(plays, games, scope), inherited, leagueInherited, mound, leagueMound,
      situ: situationalCounts(plays, games, scope),
    }
  }
  // A row is the batter's and the pitcher's at once, and each side keeps its own games, so each side
  // counts its own rows. The league's line is the batters' (the boards print the season's anyway).
  const bat = plays.filter(p => p.batter_id && keep.batting.get(p.batter_id)?.has(p.game_id))
  const pit = plays.filter(p => p.pitcher_id && keep.pitching.get(p.pitcher_id)?.has(p.game_id))
  const b = battedBallsBy(bat, games, scope), bp = battedBallsBy(pit, games, scope)
  const m = pitchMixBy(bat, games, scope), mp = pitchMixBy(pit, games, scope)
  return {
    batted: { batting: b.batting, pitching: bp.pitching, league: b.league },
    mix: { batting: m.batting, pitching: mp.pitching, league: m.league },
    inherited, leagueInherited, mound, leagueMound,
    // The whole log with a filter rather than `bat`, which is a new array each call and so would
    // build its own plate-appearance lines instead of reading the season's (situational.ts).
    situ: situationalCounts(plays, games, scope, (id, game) => !!keep.batting.get(id)?.has(game)),
  }
}

/** The counts as stored on a row: a player with none in the slice still gets zeros, since the plays
 *  were read and none is a fact. `id` null is the league's row. */
export function playCountsOf(c: PlayCountsBy, side: 'batting' | 'pitching', id: string | null):
  { batted: BattedBalls; mix: PitchMix; inherited?: Inherited; mound?: Mound; situ?: Situ } {
  const batted = (id ? c.batted[side].get(id) : c.batted.league) ?? NO_BATTED
  const mix = (id ? c.mix[side].get(id) : c.mix.league) ?? NO_PITCH_MIX
  if (side === 'batting') return { batted, mix, situ: (id ? c.situ.batting.get(id) : c.situ.league) ?? NO_SITU }
  return {
    batted, mix,
    inherited: (id ? c.inherited.get(id) : c.leagueInherited) ?? NO_INHERITED,
    mound: (id ? c.mound.get(id) : c.leagueMound) ?? NO_MOUND,
  }
}

/** A total with every play-log count laid on, and the rates built on them. */
export function withPlayCounts<T extends WpblBattingTotals | WpblPitchingTotals>(
  t: T, c: PlayCountsBy, side: 'batting' | 'pitching', id: string | null,
): T {
  const k = playCountsOf(c, side, id)
  const out = withPitchMix(withBattedBalls(t, k.batted), k.mix)
  return k.inherited
    ? { ...out, inherited: k.inherited, ...inheritedRates(k.inherited), mound: k.mound, ...moundRates(k.mound) }
    : { ...out, situ: k.situ, ...situRates(k.situ) }
}
