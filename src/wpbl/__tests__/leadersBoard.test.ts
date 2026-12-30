import { describe, it, expect } from 'vitest'
import { LEAGUE_CARDS, LEADER_CARDS, leaderCards, leadersFor, TRACKED_LEADER_CARDS, type LeaderCol, type LeaderSeason } from '../LeadersBoard'
import type { WpblBattingTotals, WpblPitchingTotals } from '../stats'
import { FLD_COLS, FLD_RANGE_COL } from '../stats/columns'
import { trackedColumns } from '../stats/trackedColumns'
import { hasLeagueFigure, HIT_COLS, OVR_COLS, PIT_COLS } from '../statColumns'
import type { WpblPlayer } from '../types'

const player = (id: string) => ({ id, name: `Player ${id}`, team_id: 'SF' } as WpblPlayer)
// Only the fields these columns and `plateAppearances` read.
const season = (id: string, t: Partial<WpblBattingTotals>): LeaderSeason<WpblBattingTotals> => ({
  player: player(id),
  totals: { ab: 0, bb: 0, hbp: 0, sf: 0, sh: 0, hr: 0, avg: null, ...t } as WpblBattingTotals,
})
const AVG: LeaderCol<WpblBattingTotals> = { key: 'avg', label: 'AVG', value: t => t.avg, display: t => (t.avg ?? 0).toFixed(3).replace(/^0/, ''), rate: true }
const HR: LeaderCol<WpblBattingTotals> = { key: 'hr', label: 'HR', value: t => t.hr }
const QUAL = { active: true, minPa: 10, minOuts: 30, minG: 5 }

describe('leadersFor', () => {
  it('ranks a rate among qualifiers only, by plate appearances', () => {
    const rows = leadersFor([
      season('cameo', { ab: 2, avg: 1 }),           // 2 PA: under the bar
      season('regular', { ab: 40, avg: 0.3 }),
      season('walker', { ab: 6, bb: 6, avg: 0.5 }), // 12 PA on 6 AB: over a PA bar, under an AB one
    ], AVG, 'hitting', QUAL)
    expect(rows.map(r => r.player.id)).toEqual(['walker', 'regular'])
  })

  it('ranks a counting stat among everyone, and leaves out whoever has none', () => {
    const rows = leadersFor([
      season('cameo', { ab: 2, hr: 2 }),
      season('regular', { ab: 40, hr: 1 }),
      season('none', { ab: 40, hr: 0 }),
    ], HR, 'hitting', QUAL)
    expect(rows.map(r => r.player.id)).toEqual(['cameo', 'regular'])
  })

  it('shares a rank between two values that print the same', () => {
    const rows = leadersFor([
      season('a', { ab: 40, hr: 5 }), season('b', { ab: 30, hr: 5 }), season('c', { ab: 40, hr: 3 }),
    ], HR, 'hitting', QUAL)
    expect(rows.map(r => r.rank)).toEqual([1, 1, 3])
    expect(rows.map(r => r.tied)).toEqual([true, true, false])
    // The tie breaks toward the bigger sample.
    expect(rows[0].player.id).toBe('a')
  })

  it('shows five', () => {
    const rows = leadersFor(Array.from({ length: 9 }, (_, i) => season(String(i), { ab: 40, hr: i + 1 })), HR, 'hitting', QUAL)
    expect(rows).toHaveLength(5)
  })
})

describe('the Tracked cards', () => {
  const stat = (key: string, value: number, n: number, gate: number) => [key, { key, value, n, gate, rank: null, of: 0, pct: null }] as const
  const pitcher = (id: string, outs: number, tempo: [number, number] | null) => ({
    player: player(id),
    totals: { outs, tracked: tempo ? new Map([stat('tempo', tempo[0], tempo[1], 19)]) : null } as unknown as WpblPitchingTotals,
  })
  const tempo = trackedColumns<WpblPitchingTotals>('pitching', 'imperial').find(c => c.key === 'tempo')!

  it('rank by the stat\'s own gate, quickest tempo first, and never a pitcher with no stored row', () => {
    const rows = leadersFor([
      pitcher('quick-few', 60, [10.2, 12]), // under the 19-gap gate
      pitcher('slow', 60, [16.4, 40]),
      pitcher('quick', 3, [11.8, 25]),      // under the outs bar, over the gate
      pitcher('none', 60, null),
    ], tempo, 'pitching', QUAL)
    expect(rows.map(r => r.player.id)).toEqual(['quick', 'slow'])
    expect(rows[0].text).toBe('11.8')
  })

  it('are every ranked column of the Tracked view, Tempo titled "Tempo"', () => {
    for (const side of ['hitting', 'pitching', 'fielding'] as const) {
      const ranked = trackedColumns(side, 'imperial').filter(c => c.qualifies).map(c => c.key)
      expect(TRACKED_LEADER_CARDS[side].map(c => c.key).sort()).toEqual([...ranked].sort())
    }
    expect(leaderCards('pitching', 'tracked').find(c => c.key === 'tempo')?.title).toBe('Tempo')
    expect(leaderCards('overall', 'tracked')).toEqual(leaderCards('overall'))
  })
})

describe('the League avg line', () => {
  // The ghost has no columns to ask, so it reads a list; a card the two disagree on moves every card
  // under it when the figures land.
  it('is reserved on exactly the cards whose column has a league figure', () => {
    const cols = (side: keyof typeof LEADER_CARDS): { key: string; rate?: boolean; league?: false }[] =>
      ({ overall: OVR_COLS, hitting: HIT_COLS, pitching: PIT_COLS, fielding: [...FLD_COLS, FLD_RANGE_COL] })[side]
    // Built from the league at render, so not in the lists above (statColumns.ts).
    const built = new Set(['k9', 'fip'])
    for (const side of ['overall', 'hitting', 'pitching', 'fielding'] as const) {
      for (const { key } of LEADER_CARDS[side]) {
        const col = cols(side).find(c => c.key === key)
        if (!col) expect(built.has(key), key).toBe(true)
        expect(LEAGUE_CARDS.has(key), key).toBe(col ? hasLeagueFigure(col) : true)
      }
      if (side === 'overall') continue
      for (const c of trackedColumns(side, 'imperial').filter(c => c.qualifies)) {
        expect(LEAGUE_CARDS.has(c.key), c.key).toBe(hasLeagueFigure(c))
      }
    }
  })
})
