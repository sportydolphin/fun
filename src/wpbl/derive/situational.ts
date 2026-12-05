// A batter's and a team's plate appearances with runners on (`Situ` in stats.ts): the line with
// runners in scoring position, the runner on third with fewer than two out, and two-out RBI.
//
// FIND'S OWN PLATE APPEARANCES. Every count is a sum of `plateAppearanceLines`, the lines the
// player page's RISP split and Find's "with runners in scoring position" read, so the board, the
// split and a typed question cannot disagree. RBI are the line's (`rbiOnPlay`): the runs on the
// play less any the rules deny, so a run in on an error or a double play is nobody's RBI here
// either.
//
// THE RUNNER ON THIRD. A plate appearance with a runner on third and nobody or one out is a chance;
// it is converted when that runner scored on the play, read off the narrative by name ("Ann Lee
// scored"), which is how the log credits every run. Over 2026's regular season that was 237
// chances and 137 runs, 58%.
//
// No runtime imports beyond pure modules, for the job's bundle.
import { NO_SITU, type Situ } from '../stats'
import { scopedGames, type SeasonScope } from '../../league/season'
import { plateAppearanceLines } from '../../league/inningLines'
import { WPBL_LEAGUE } from '../league'
import type { WpblGame, WpblRunValuePlay } from '../types'

const on = (name: string | null | undefined) => !!name?.trim()

export interface SituBy {
  batting: Map<string, Situ>
  /** By the batting team, for the Teams board. */
  team: Map<string, Situ>
  league: Situ
}

export function situationalCounts(
  plays: readonly WpblRunValuePlay[],
  games: WpblGame[],
  scope: SeasonScope = 'regular',
): SituBy {
  const scoped = scopedGames([...games], scope).filter(g => g.status === 'final')
  const inScope = new Set(scoped.map(g => g.id))
  const mine = plays.filter(p => inScope.has(p.game_id))
  const playAt = new Map(mine.map(p => [`${p.game_id}|${p.sequence}`, p]))
  const batting = new Map<string, Situ>()
  const team = new Map<string, Situ>()
  const league = { ...NO_SITU }
  const rowOf = (m: Map<string, Situ>, id: string) => {
    let r = m.get(id)
    if (!r) m.set(id, r = { ...NO_SITU })
    return r
  }

  for (const l of plateAppearanceLines(WPBL_LEAGUE, mine as WpblRunValuePlay[], scoped)) {
    const p = playAt.get(l.id)
    if (!p) continue
    const rows = [league]
    if (l.batter_id) rows.push(rowOf(batting, l.batter_id))
    if (l.batting_team) rows.push(rowOf(team, l.batting_team))
    const sf = l.sf ?? 0, sh = l.sh ?? 0
    const third = p.third_base?.trim() ?? ''
    const r3 = on(third) && l.paouts < 2
    const r3s = r3 && (p.narrative ?? '').includes(`${third} scored`)
    for (const r of rows) {
      if (l.risp) {
        r.rpa++
        r.rab += 1 - l.bb - l.hbp - sf - sh
        r.rh += l.h; r.rtb += l.tb; r.rbb += l.bb; r.rhbp += l.hbp; r.rsf += sf
      }
      if (r3) { r.r3++; if (r3s) r.r3s++ }
      if (l.paouts === 2) r.rbi2 += l.rbi
    }
  }
  return { batting, team, league }
}
