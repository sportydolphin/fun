import { scopedGames, type SeasonScope } from '../../league/season'
import type { WpblGame, WpblRunValuePlay } from '../types'

/**
 * Inherited runners: the runners on base when a reliever came in mid-inning, and how many of them
 * scored while that reliever was still pitching (IR and IS, Baseball-Reference's columns).
 *
 * WHY THIS LEAGUE NEEDS IT. Most outings here are two or three innings, so a handoff with runners
 * on is routine, and ERA hides it twice over: the runs those runners score go on the PREVIOUS
 * pitcher's line, so a reliever who lets them all in can keep a clean ERA.
 *
 * READ OFF THE PLAY LOG, NOT THE BOX SCORE, which has no such count. A play row carries the bases
 * as they stood BEFORE it, by runner name, and the pitcher it was thrown by, so a change of pitcher
 * inside a half-inning is the first row with a new `pitcher_id`, and the names on base on that row
 * are the runners inherited. A runner scored when a later row in the same half says "<name>
 * scored". A change between innings inherits nobody, which also keeps the runner the league places
 * on second in extra innings out of it, unless the change came after that half began.
 *
 * ONLY WHILE THAT RELIEVER IS PITCHING. If the reliever leaves with the runner still on, the next
 * one inherits the runner too, and a run scored then is the next one's. Each runner is counted
 * once per reliever who inherited them, as Baseball-Reference does.
 *
 * A pinch runner takes over the runner's place ("A pinch ran for B."), so the name is followed
 * across it. Regular season unless a slice is asked for, like every season total.
 */
export interface InheritedLine { ir: number; is: number }

const PINCH_RAN = /^(.+?) pinch ran for (.+?)\.?$/
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function inheritedRunners(
  plays: readonly WpblRunValuePlay[],
  games: readonly WpblGame[],
  scope: SeasonScope = 'regular',
  /** Count a reliever's runners only in the games this keeps (the boards' last N games). The walk
   *  still reads every play, since a pitching change is only seen against the rows before it. */
  keep?: (pitcherId: string, gameId: string) => boolean,
): Map<string, InheritedLine> {
  // The games kept rather than the lines cut (`scopedLines`), since the walk below needs each game whole.
  const regular = new Set(scopedGames([...games], scope).map(g => g.id))
  const out = new Map<string, InheritedLine>()
  const sorted = plays
    .filter(p => regular.has(p.game_id))
    .slice()
    .sort((a, b) => (a.game_id < b.game_id ? -1 : a.game_id > b.game_id ? 1 : a.sequence - b.sequence))

  let half = ''
  let pitcher: string | null = null
  // The reliever on the mound with runners they inherited, and those runners by name.
  let reliever: string | null = null
  let owed = new Set<string>()

  for (const p of sorted) {
    const key = `${p.game_id}|${p.inning}|${p.half}`
    const who = p.pitcher_id ?? p.pitcher_name ?? null
    if (key !== half) {
      half = key; pitcher = who; reliever = null; owed = new Set()
    } else if (who && pitcher && who !== pitcher) {
      pitcher = who
      owed = new Set([p.first_base, p.second_base, p.third_base].map(n => (n ?? '').trim()).filter(Boolean))
      reliever = p.pitcher_id ?? null
      if (reliever && keep && !keep(reliever, p.game_id)) reliever = null
      if (reliever && owed.size) {
        const l = out.get(reliever) ?? { ir: 0, is: 0 }
        l.ir += owed.size
        out.set(reliever, l)
      }
    } else if (who && !pitcher) {
      pitcher = who
    }
    if (!owed.size || !p.narrative) continue
    const text = p.narrative.trim()
    const pr = PINCH_RAN.exec(text)
    if (pr && owed.delete(pr[2].trim())) { owed.add(pr[1].trim()); continue }
    for (const name of [...owed]) {
      if (new RegExp(`(^|[;,.] ?)${escape(name)} scored`).test(text)) {
        owed.delete(name)
        if (reliever) out.get(reliever)!.is++
      }
    }
  }
  return out
}
