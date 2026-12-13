import { fmtPct, fmtRate } from '../stats'
import { fmtSpeed } from '../../lib/units'
import type { UnitSystem } from '../../UnitsContext'
import { TRACKED_STATS, type TrackedStat } from '../derive/trackedSeasonRow'
import type { Col } from '../statColumns'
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
type TrackedSpec = { key: string; stored: string; label: string; kind: 'speed' | 'rate' | 'pct' | 'whole' }
const TRACKED_SPECS: Record<'hitting' | 'pitching', readonly TrackedSpec[]> = {
  hitting: [
    { key: 'ev', stored: 'exit', label: 'EV', kind: 'speed' },
    { key: 'maxEv', stored: 'maxExit', label: 'Max EV', kind: 'speed' },
    { key: 'hardHitPct', stored: 'hardHit', label: 'Hard-hit%', kind: 'pct' },
    { key: 'xba', stored: 'xba', label: 'xBA', kind: 'rate' },
    { key: 'xslg', stored: 'xslg', label: 'xSLG', kind: 'rate' },
    { key: 'xwoba', stored: 'xwoba', label: 'xwOBA', kind: 'rate' },
    { key: 'chasePct', stored: 'chase', label: 'Chase%', kind: 'pct' },
    { key: 'zContactPct', stored: 'zoneContact', label: 'Z-Contact%', kind: 'pct' },
  ],
  pitching: [
    { key: 'fbVelo', stored: 'fbVelo', label: 'FB Velo', kind: 'speed' },
    { key: 'maxVelo', stored: 'maxVelo', label: 'Max Velo', kind: 'speed' },
    { key: 'spin', stored: 'spin', label: 'Spin', kind: 'whole' },
    { key: 'xWhiffPct', stored: 'xWhiff', label: 'xWhiff%', kind: 'pct' },
    { key: 'zonePct', stored: 'zone', label: 'Zone%', kind: 'pct' },
    { key: 'chasePct', stored: 'chase', label: 'Chase%', kind: 'pct' },
    { key: 'xba', stored: 'xba', label: 'xBA', kind: 'rate' },
    { key: 'xslg', stored: 'xslg', label: 'xSLG', kind: 'rate' },
    { key: 'xwoba', stored: 'xwoba', label: 'xwOBA', kind: 'rate' },
  ],
}

const TRACKED_SAMPLE = {
  hitting: { key: 'bip', stored: 'exit', label: 'BIP' }, pitching: { key: 'tPitches', stored: 'maxVelo', label: 'Pitches' },
} as const
const unitOf = (side: 'hitting' | 'pitching', stored: string) =>
  TRACKED_STATS.find(d => d.role === side && d.key === stored)?.unit ?? ''

/** The Tracked view's columns for a side: its sample count, then each stored figure. Speeds print
 *  in the reader's units and sort in mph, as everywhere else. */
export function trackedColumns<T extends object>(side: 'hitting' | 'pitching', units: UnitSystem): Col<T>[] {
  const stat = (t: T, k: string) => (t as TrackedOn).tracked?.get(k) ?? null
  // The sample: balls in play behind the exit speeds, pitches behind the velocities. A dash, not a
  // zero, for a player with no stored row: no row is not "tracked and nothing happened".
  const sample = TRACKED_SAMPLE[side]
  const sampleCol: Col<T> = {
    key: sample.key, label: sample.label,
    value: t => stat(t, sample.stored)?.n ?? null,
    display: t => count(stat(t, sample.stored)?.n ?? null),
  }
  return [sampleCol, ...TRACKED_SPECS[side].map((c): Col<T> => {
    const value = (t: T) => stat(t, c.stored)?.value ?? null
    const display = (t: T) => {
      const v = value(t)
      if (v == null) return '—'
      if (c.kind === 'speed') return fmtSpeed(v, units)
      if (c.kind === 'pct') return fmtPct(v)
      if (c.kind === 'whole') return String(Math.round(v))
      return fmtRate(v)
    }
    return {
      key: c.key, label: c.label, value, display, rate: true, lowerBetter: TRACKED_SORTS[side][c.key],
      qualifies: t => { const s = stat(t, c.stored); return s != null && s.n >= s.gate },
      barOf: t => { const s = stat(t, c.stored); return s ? `${s.gate} ${unitOf(side, c.stored)}` : null },
    }
  })]
}

