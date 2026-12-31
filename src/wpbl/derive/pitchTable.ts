// The rows of a player page's "Pitch by pitch" table: every tracked pitch a batter saw or a pitcher
// threw, with its speed, its spin, the exit velocity off the bat and what came of it. Pure, so the
// tests can pin the order and the words.

import { ballOutcome } from '../ballOutcome'
import { TYPE_ORDER } from '../pitchPalette'
import { chronological, type ExplorerPitch } from './pitchExplorer'

/** The scorer's call on a pitch, in words. */
export const PITCH_CALL_LABEL: Record<string, string> = {
  ball: 'Ball', called: 'Called strike', swinging: 'Swinging strike', foul: 'Foul', inplay: 'In play', hbp: 'Hit by pitch',
}
/** The plate appearances ballOutcome leaves alone, since a batted ball is all it names. */
const NOT_BATTED: Record<string, string> = {
  strikeout: 'Strikeout', walk: 'Walk', intentional_walk: 'Intentional walk', hit_by_pitch: 'Hit by pitch',
}

/** What the plate appearance came to, on the pitch that ended it; null on any other pitch. */
export const plateResult = (p: Pick<ExplorerPitch, 'final' | 'event' | 'narrative'>): string | null =>
  p.final && p.event ? ballOutcome({ event_type: p.event, narrative: p.narrative }) ?? NOT_BATTED[p.event] ?? null : null

/** The result column: the plate appearance's on its last pitch, the call on the ones before, and
 *  null for a pitch the linker could not place in the play log. */
export const pitchResult = (p: Pick<ExplorerPitch, 'final' | 'event' | 'narrative' | 'call'>): string | null =>
  plateResult(p) ?? (p.call ? PITCH_CALL_LABEL[p.call] : null)

export type PitchView = 'inplay' | 'all'
export type PitchSortKey = 'date' | 'speed' | 'spin' | 'exit'
export interface PitchSort { key: PitchSortKey; asc: boolean }

/** The pitch types among these, in the order every pitch chart lists them. */
export function pitchTypesOf(pitches: readonly ExplorerPitch[]): string[] {
  const thrown = new Set(pitches.map(p => p.type))
  return TYPE_ORDER.filter(t => thrown.has(t))
}

/**
 * One player's pitches for a view and a pitch type (null for every type), sorted. In play is the SCORER's call, not "has an exit velocity":
 * the radar reads one off a foul too, and misses it on some balls put in play.
 *
 * A pitch without the figure sorted on goes last in BOTH directions, so "slowest first" never opens
 * on a run of dashes. Ties keep the newest first.
 */
export function pitchTableRows(pitches: readonly ExplorerPitch[], view: PitchView, sort: PitchSort, type: string | null = null): ExplorerPitch[] {
  const newest = chronological(pitches.filter(p => (view === 'all' || p.call === 'inplay') && (!type || p.type === type))).reverse()
  if (sort.key === 'date') return sort.asc ? newest.reverse() : newest
  const of = (p: ExplorerPitch) => (sort.key === 'speed' ? p.speed : sort.key === 'spin' ? p.spin : p.exitSpeed)
  return newest.sort((a, b) => {
    const x = of(a), y = of(b)
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
    return sort.asc ? x - y : y - x
  })
}

/** One plate appearance's tracked pitches, in the order thrown. */
export interface AtBat { key: string; pitches: ExplorerPitch[]; result: string | null }

/**
 * The pitches by plate appearance, for reading in order: the at-bats newest first (or oldest, `asc`),
 * the pitches inside each always first to last, since an at-bat read backwards tells no story.
 * A pitch the linker could not place joins the at-bat around it while the same two players are
 * still facing each other.
 */
export function atBatsOf(pitches: readonly ExplorerPitch[], asc: boolean): AtBat[] {
  const groups: ExplorerPitch[][] = []
  let play: number | null = null
  for (const p of chronological(pitches)) {
    const group = groups[groups.length - 1]
    const last = group?.[group.length - 1]
    const same = last && !last.final && last.game_id === p.game_id && last.batterId === p.batterId && last.pitcherId === p.pitcherId
      && (play == null || p.playSequence == null || play === p.playSequence)
    if (same) { group.push(p); play ??= p.playSequence }
    else { groups.push([p]); play = p.playSequence }
  }
  const out = groups.map(g => ({ key: g[0].id, pitches: g, result: plateResult(g[g.length - 1]) }))
  return asc ? out : out.reverse()
}

/** The first at-bats to show before "Show more": whole ones, about `rows` pitches of them. */
export function openingAtBats(atBats: readonly AtBat[], rows: number): AtBat[] {
  let n = 0
  const out: AtBat[] = []
  for (const a of atBats) {
    if (out.length > 0 && n + a.pitches.length > rows + 2) break
    out.push(a); n += a.pitches.length
    if (n >= rows) break
  }
  return out
}
