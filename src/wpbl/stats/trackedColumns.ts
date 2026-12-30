import { fmtPct, fmtRate } from '../stats'
import { fmtSpeed } from '../../lib/units'
import type { UnitSystem } from '../../UnitsContext'
import { TRACKED_STATS, type TrackedStat } from '../derive/trackedSeasonRow'
import type { Col } from '../statColumns'
import { NOT_AVERAGED } from '../derive/trackedLeague'
import { TRACKED_SORTS } from './axes'

/** A count from a stored row: a dash where the player has none, never a claimed zero. */
const count = (v: number | null) => (v == null ? '—' : String(v))

// THE TRACKED VIEW, on Hitting and Pitching (Dec 2026): each player's TrackMan season from
// `wpbl_tracked_seasons`, joined on by the Players board the way the Win Prob view joins the priced
// season. Savant's leaderboards and FanGraphs' Statcast tab are the model. Every figure is stored
// with its own sample and gate, and QUALIFIED FOLLOWS THE SORTED COLUMN'S GATE (`qualifies`): the
// side's PA bar would rank hitters on six balls in play, and exit velocity is noise before thirty.
// A figure below its gate still prints; it is only kept off the qualified board.
// Out of statColumns.ts, which every first load carries for the search box: only the Stats page
// draws these. Each column's direction is axes.ts's TRACKED_SORTS, which links need on first load.
export type TrackedOn = { tracked?: ReadonlyMap<string, TrackedStat> | null }
export type TrackedSide = 'hitting' | 'pitching' | 'fielding'
type TrackedSpec = { key: string; stored: string; label: string; kind: 'speed' | 'rate' | 'gap' | 'pct' | 'whole' | 'secs' | 'tenths' | 'count' }
const TRACKED_SPECS: Record<TrackedSide, readonly TrackedSpec[]> = {
  hitting: [
    { key: 'bip', stored: 'exit', label: 'BIP', kind: 'count' },
    { key: 'ev', stored: 'exit', label: 'EV', kind: 'speed' },
    { key: 'maxEv', stored: 'maxExit', label: 'Max EV', kind: 'speed' },
    { key: 'hardHitPct', stored: 'hardHit', label: 'Hard-hit%', kind: 'pct' },
    { key: 'xba', stored: 'xba', label: 'xBA', kind: 'rate' },
    { key: 'xslg', stored: 'xslg', label: 'xSLG', kind: 'rate' },
    { key: 'xwoba', stored: 'xwoba', label: 'xwOBA', kind: 'rate' },
    { key: 'wobaGap', stored: 'wobaGap', label: 'wOBA Diff', kind: 'gap' },
    { key: 'chasePct', stored: 'chase', label: 'Chase%', kind: 'pct' },
    { key: 'zContactPct', stored: 'zoneContact', label: 'Z-Contact%', kind: 'pct' },
  ],
  pitching: [
    { key: 'tPitches', stored: 'maxVelo', label: 'Pitches', kind: 'count' },
    { key: 'fbVelo', stored: 'fbVelo', label: 'FB Velo', kind: 'speed' },
    { key: 'maxVelo', stored: 'maxVelo', label: 'Max Velo', kind: 'speed' },
    { key: 'spin', stored: 'spin', label: 'Spin', kind: 'whole' },
    { key: 'xWhiffPct', stored: 'xWhiff', label: 'xWhiff%', kind: 'pct' },
    { key: 'zonePct', stored: 'zone', label: 'Zone%', kind: 'pct' },
    { key: 'chasePct', stored: 'chase', label: 'Chase%', kind: 'pct' },
    { key: 'xba', stored: 'xba', label: 'xBA', kind: 'rate' },
    { key: 'xslg', stored: 'xslg', label: 'xSLG', kind: 'rate' },
    { key: 'xwoba', stored: 'xwoba', label: 'xwOBA', kind: 'rate' },
    { key: 'wobaGap', stored: 'wobaGap', label: 'wOBA Diff', kind: 'gap' },
    { key: 'tempo', stored: 'tempo', label: 'Tempo', kind: 'tenths' },
    { key: 'tempoOn', stored: 'tempoOn', label: 'Tempo On', kind: 'tenths' },
  ],
  // Two samples, the outfield's chances and the catcher's throws: an outfielder has no throws and a
  // catcher no chances, so each figure sits beside the count it was taken over.
  fielding: [
    { key: 'ofChances', stored: 'oaa', label: 'Chances', kind: 'count' },
    { key: 'catchPct', stored: 'catchPct', label: 'Catch%', kind: 'pct' },
    { key: 'xCatchPct', stored: 'xCatchPct', label: 'xCatch%', kind: 'pct' },
    { key: 'popThrows', stored: 'pop', label: 'Throws', kind: 'count' },
    { key: 'pop', stored: 'pop', label: 'Pop', kind: 'secs' },
    { key: 'exchange', stored: 'exchange', label: 'Exch', kind: 'secs' },
  ],
}

const unitOf = (side: TrackedSide, stored: string) =>
  TRACKED_STATS.find(d => d.role === side && d.key === stored)?.unit ?? ''
const rankedOn = (side: TrackedSide, stored: string) =>
  TRACKED_STATS.find(d => d.role === side && d.key === stored)?.ranked !== false
/** The Tracked view's columns for a side: each sample count, then the figures taken over it. Speeds
 *  print in the reader's units and sort in mph, as everywhere else. */
export function trackedColumns<T extends object>(side: TrackedSide, units: UnitSystem): Col<T>[] {
  const stat = (t: T, k: string) => (t as TrackedOn).tracked?.get(k) ?? null
  return TRACKED_SPECS[side].map((c): Col<T> => {
    // A sample: balls in play behind the exit speeds, pitches behind the velocities, chances behind
    // the catches. A dash, not a zero, for a player with no stored row: no row is not "tracked and
    // nothing happened".
    if (c.kind === 'count') {
      return { key: c.key, label: c.label, value: t => stat(t, c.stored)?.n ?? null, display: t => count(stat(t, c.stored)?.n ?? null) }
    }
    const value = (t: T) => stat(t, c.stored)?.value ?? null
    const display = (t: T) => {
      const v = value(t)
      if (v == null) return '\u2014'
      if (c.kind === 'speed') return fmtSpeed(v, units)
      if (c.kind === 'pct') return fmtPct(v)
      if (c.kind === 'whole') return String(Math.round(v))
      if (c.kind === 'secs') return v.toFixed(2)
      if (c.kind === 'tenths') return v.toFixed(1)
      // A gap, signed as a box score prints one: "+.087", "−.042" (a minus sign, not a hyphen).
      if (c.kind === 'gap') return `${v >= 0 ? '+' : '−'}${fmtRate(Math.abs(v))}`
      return fmtRate(v)
    }
    const col: Col<T> = { key: c.key, label: c.label, value, display, rate: true, lowerBetter: TRACKED_SORTS[side][c.key], ...(NOT_AVERAGED.has(c.stored) ? { league: false as const } : null) }
    // A figure that ranks nobody (the outfield's catch rates) qualifies by the side's own
    // bar, as any other column does: a bar of its own would claim a sample that measures the player.
    if (!rankedOn(side, c.stored)) return col
    return {
      ...col,
      qualifies: t => { const s = stat(t, c.stored); return s != null && s.n >= s.gate },
      barOf: t => { const s = stat(t, c.stored); return s ? `${s.gate} ${unitOf(side, c.stored)}` : null },
    }
  })
}
