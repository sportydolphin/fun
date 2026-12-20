import { batStarScore } from '../derive/recap'
import type { WpblBattingLine, WpblPitchingLine } from '../types'

// The players a game's long video names under its title: the winning and losing pitchers, then the
// game's best batting lines. A clip names the players its tag lists; a highlights reel, a condensed
// game or a broadcast has no tag that lists anyone, so before this it linked nobody at all.
//
// RANKED ON batStarScore, the scale Game Center's Stars of the game use, so the hitters named here
// are the ones the box score's own stars put first and the two pages never disagree about who had
// the big day.
//
// TAKEN FROM THE BOX-SCORE LINES, never a roster: the line is the record of who played that game, and
// a player traded since is still on it (src/wpbl/CLAUDE.md).

export interface Standout { playerId: string; mark: 'W' | 'L' | null }

/** Hitters after the two decisions. Two keeps the row to one line on a phone at "F. Last". */
const HITTERS = 2

export function gameStandouts(batting: WpblBattingLine[], pitching: WpblPitchingLine[]): Standout[] {
  const out: Standout[] = []
  const seen = new Set<string>()
  const add = (playerId: string, mark: Standout['mark']) => {
    if (seen.has(playerId)) return
    seen.add(playerId)
    out.push({ playerId, mark })
  }
  for (const key of ['W', 'L'] as const) {
    const p = pitching.find(l => l.decision === key)
    if (p) add(p.player_id, key)
  }
  // Only a line that did something: a hitter who went 0-for-3 is not a top performer however the
  // rest of the lineup did. A tie goes to more hits, then to the id, so the row is the same on
  // every load whatever order the read returned.
  const hitters = batting
    .filter(b => b.h > 0 || b.rbi > 0 || b.r > 0)
    .sort((x, y) => batStarScore(y) - batStarScore(x) || y.h - x.h || x.player_id.localeCompare(y.player_id))
  let named = 0
  for (const b of hitters) {
    if (named >= HITTERS) break
    if (seen.has(b.player_id)) continue
    add(b.player_id, null)
    named++
  }
  return out
}
