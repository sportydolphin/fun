import type { TrackedRole } from '../derive/trackedSeasonRow'

/** One block of the panel: a heading and the stored stats it draws, in order. */
export interface PanelSection { title: string; role: TrackedRole; keys: readonly string[] }

/**
 * The percentile panel's rows, in Savant's order where it has the stat. Ranked stats only: one
 * stored without a rank (`ranked: false`) had no spread between players beyond chance in 2026, so
 * a percentile on it would rank luck, and the panel is a ranking. Those print on the Tracked board.
 * A stat joins here once `npm run tracking-reliability` finds a gate for it.
 */
export const PANEL_SECTIONS: Record<'hitting' | 'pitching', readonly PanelSection[]> = {
  hitting: [
    { title: 'Value', role: 'hitting', keys: ['batRuns'] },
    { title: 'Hitting', role: 'hitting', keys: ['xwoba', 'xba', 'xslg', 'exit', 'barrel', 'hardHit', 'chase', 'whiff', 'kPct', 'zoneContact'] },
    // A catcher's arm. The outfield's figures are unranked (trackedSeasonRow.ts says why).
    { title: 'Fielding', role: 'fielding', keys: ['pop', 'exchange'] },
  ],
  pitching: [
    // Max velocity beside the fastball's average: the fastest pitch of any type, so it needs no
    // pitch label, and a pitcher whose fastballs TrackMan partly misnamed still shows their top speed.
    { title: 'Pitching', role: 'pitching', keys: ['xera', 'xwoba', 'xba', 'fbVelo', 'maxVelo', 'spin', 'extension', 'zone', 'chase', 'whiff', 'xWhiff', 'kPct', 'bbPct'] },
  ],
}
