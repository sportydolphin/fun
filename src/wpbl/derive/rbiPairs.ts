// Who drove in whom: each RBI on the play log, credited to the batter and the runner it brought
// home. The player page's RBI block reads it both ways (drove in, driven in by).
//
// THE RBI ARE THE LINE'S (`plateAppearanceLines`, `rbiOnPlay`), so a run in on an error or a
// double play is nobody's here either, and a batter's pairs add up to their RBI off the log. A
// play's runners come from its narrative ("Ann Lee scored"), skipping any clause that names an
// error; a home run's own RBI is the batter's and goes to nobody. Where the log credits fewer RBI
// than it names runners, the first runners named take them, which is the order they crossed.
//
// The lines are the store's, asked for on the plays and games as handed in and cut afterward, for the
// reason in situational.ts.
//
// The runner is resolved to a player the way every runner on the section is (`runnerIds`): the
// name batting for that team in that game, then the roster by name.
import { plateAppearanceLines } from '../../league/inningLines'
import { scopedGames, type SeasonScope } from '../../league/season'
import { WPBL_LEAGUE } from '../league'
import { runnerIds } from './baserunning'
import { playsByKey } from './situational'
import type { WpblGame, WpblPlayer, WpblRunValuePlay } from '../types'

export interface RbiPair {
  batterId: string
  /** Null when no player answers to the name. */
  runnerId: string | null
  runnerName: string
  n: number
}

const SCORED = /^\s*(.+?) scored\b/

/** The runners a play's narrative scores, in order, leaving out a run on an error. */
export function runnersScored(narrative: string | null | undefined): string[] {
  const out: string[] = []
  for (const clause of (narrative ?? '').split(';')) {
    const m = SCORED.exec(clause)
    if (m && !/\berror\b/i.test(clause)) out.push(m[1].trim())
  }
  return out
}

export function rbiPairs(
  plays: WpblRunValuePlay[],
  games: WpblGame[],
  players: Pick<WpblPlayer, 'id' | 'name'>[],
  scope: SeasonScope = 'regular',
): RbiPair[] {
  const inScope = new Set(scopedGames([...games], scope).filter(g => g.status === 'final').map(g => g.id))
  const playAt = playsByKey(plays)
  const idOf = runnerIds(plays, players)
  const pairs = new Map<string, RbiPair>()
  for (const l of plateAppearanceLines(WPBL_LEAGUE, plays, games)) {
    if (!inScope.has(l.game_id)) continue
    const p = playAt.get(l.id)
    if (!p || !l.batter_id || !l.batting_team || l.rbi <= 0) continue
    const others = l.rbi - (l.hr ? 1 : 0)
    for (const name of runnersScored(p.narrative).slice(0, Math.max(0, others))) {
      const runnerId = idOf(l.game_id, l.batting_team, name)
      const key = `${l.batter_id}|${runnerId ?? `name:${name}`}`
      const pair = pairs.get(key)
      if (pair) pair.n++
      else pairs.set(key, { batterId: l.batter_id, runnerId, runnerName: name, n: 1 })
    }
  }
  return [...pairs.values()].sort((a, b) => b.n - a.n || a.runnerName.localeCompare(b.runnerName))
}
