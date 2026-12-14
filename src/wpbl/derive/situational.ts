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
// THE LINES ARE THE STORE'S. They are asked for on the plays and games exactly as handed in, and the
// slice is cut from the lines afterward, so a board reading the season's log shares the lines the
// search box, Find and the player page already built (inningLines.ts keeps them by the identity of
// both arrays). Cut first, as this did until Dec 2026, every call built a whole season again: half a
// second at a phone's speed each time the search box answered a stat. A line is one game's, so the
// cut afterward counts the same plate appearances.
//
// No runtime imports beyond pure modules, for the job's bundle.
import { NO_SITU, type Situ } from '../stats'
import { scopedGames, type SeasonScope } from '../../league/season'
import { plateAppearanceLines } from '../../league/inningLines'
import { WPBL_LEAGUE } from '../league'
import type { WpblGame, WpblRunValuePlay } from '../types'

/** The plays by a line's id (`game|sequence`), kept per log like the lines it is read beside. */
const byKey = new WeakMap<readonly WpblRunValuePlay[], Map<string, WpblRunValuePlay>>()
export function playsByKey(plays: readonly WpblRunValuePlay[]): Map<string, WpblRunValuePlay> {
  let m = byKey.get(plays)
  if (!m) { m = new Map(plays.map(p => [`${p.game_id}|${p.sequence}`, p])); byKey.set(plays, m) }
  return m
}

const on = (name: string | null | undefined) => !!name?.trim()

export interface SituBy {
  batting: Map<string, Situ>
  /** By the batting team, for the Teams board. */
  team: Map<string, Situ>
  league: Situ
}

/** `keepBatter` narrows to each batter's own games (derive/recent.ts's last N). */
export function situationalCounts(
  plays: readonly WpblRunValuePlay[],
  games: WpblGame[],
  scope: SeasonScope = 'regular',
  keepBatter?: (batterId: string, gameId: string) => boolean,
): SituBy {
  const inScope = new Set(scopedGames([...games], scope).filter(g => g.status === 'final').map(g => g.id))
  const playAt = playsByKey(plays)
  const batting = new Map<string, Situ>()
  const team = new Map<string, Situ>()
  const league = { ...NO_SITU }
  const rowOf = (m: Map<string, Situ>, id: string) => {
    let r = m.get(id)
    if (!r) m.set(id, r = { ...NO_SITU })
    return r
  }

  for (const l of plateAppearanceLines(WPBL_LEAGUE, plays as WpblRunValuePlay[], games)) {
    if (!inScope.has(l.game_id)) continue
    if (keepBatter && !(l.batter_id && keepBatter(l.batter_id, l.game_id))) continue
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
        r.rab += 1 - l.bb - l.hbp - sf - sh - (l.ci ?? 0)
        r.rh += l.h; r.rtb += l.tb; r.rbb += l.bb; r.rhbp += l.hbp; r.rsf += sf
      }
      if (r3) { r.r3++; if (r3s) r.r3s++ }
      if (l.paouts === 2) r.rbi2 += l.rbi
    }
  }
  return { batting, team, league }
}
