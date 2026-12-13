// The Tracked board's pitch-type table: one row per pitcher and pitch type, Savant's Pitch Arsenals.
// It replaced two one-type-at-a-time cards (velocity and the stuff grade, Dec 2026), which ranked
// ten pitchers of one type and hid every other pitch a pitcher threw.
//
// FEED TYPES ONLY, as the cards were: a league table sets one pitcher's slider against everyone
// else's, and a type the radar did not name is an estimate fit to that pitcher alone (the pitcher's
// page shows those). Spin runs through `trustedSpin`, so a ball read twice does not lift an average.
import { scopedLines, type SeasonScope } from '../season'
import { trustedSpin } from '../trackingReadings'
import type { WpblGame } from '../types'
import type { ExplorerPitch } from './pitchExplorer'
import type { StuffRow } from './stuff'

export interface ArsenalRow {
  pitcherId: string
  type: string
  pitches: number
  /** Share of the pitcher's feed-typed pitches. */
  usage: number
  velo: number | null
  spin: number | null
  /** Inches, signed as the feed gives it; `breakText` names the side from the pitcher's hand. */
  hbreak: number | null
  /** Inches, total break with gravity in it. */
  vbreak: number | null
  /** The stuff grade (derive/stuff.ts), or null where the type had too few pitches with every trait. */
  xWhiff: number | null
  /** Swings missed over swings, by the scorer's calls. Null with no swing. */
  whiff: number | null
}

const SWINGS = new Set(['swinging', 'foul', 'inplay'])

/** Every pitcher's feed-typed pitches over the slice, by type, at `min` pitches of the type or more.
 *  Unsorted: the table orders them by the reader's column. */
export function pitchArsenal(
  seasonPitches: readonly ExplorerPitch[], games: WpblGame[], scope: SeasonScope,
  stuff: readonly StuffRow[], min: number,
): ArsenalRow[] {
  type Acc = { n: number; velo: [number, number]; spin: [number, number]; hb: [number, number]; vb: [number, number]; swings: number; whiffs: number }
  const by = new Map<string, Map<string, Acc>>()
  const typed = new Map<string, number>()
  const add = (a: [number, number], v: number | null) => { if (v != null) { a[0] += v; a[1]++ } }
  for (const p of scopedLines([...seasonPitches], games, scope)) {
    if (!p.pitcherId || p.estimated || p.type === 'Other') continue
    typed.set(p.pitcherId, (typed.get(p.pitcherId) ?? 0) + 1)
    const mine = by.get(p.pitcherId) ?? new Map<string, Acc>()
    by.set(p.pitcherId, mine)
    const a = mine.get(p.type) ?? { n: 0, velo: [0, 0], spin: [0, 0], hb: [0, 0], vb: [0, 0], swings: 0, whiffs: 0 }
    mine.set(p.type, a)
    a.n++
    add(a.velo, p.speed); add(a.spin, trustedSpin(p.spin)); add(a.hb, p.hbreak); add(a.vb, p.vbreak)
    if (p.call && SWINGS.has(p.call)) { a.swings++; if (p.call === 'swinging') a.whiffs++ }
  }
  const grade = new Map(stuff.map(s => [`${s.pitcherId}|${s.type}`, s.xWhiff]))
  const mean = (a: [number, number]) => (a[1] ? a[0] / a[1] : null)
  const out: ArsenalRow[] = []
  for (const [pitcherId, types] of by) {
    const total = typed.get(pitcherId) ?? 0
    for (const [type, a] of types) {
      if (a.n < min) continue
      out.push({
        pitcherId, type, pitches: a.n, usage: total ? a.n / total : 0,
        velo: mean(a.velo), spin: mean(a.spin), hbreak: mean(a.hb), vbreak: mean(a.vb),
        xWhiff: grade.get(`${pitcherId}|${type}`) ?? null,
        whiff: a.swings ? a.whiffs / a.swings : null,
      })
    }
  }
  return out
}
