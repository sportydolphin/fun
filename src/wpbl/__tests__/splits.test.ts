import { describe, expect, it } from 'vitest'
import { playerSplits, splitRates } from '../derive/splits'
import type { PlateAppearanceLine } from '../../league/inningLines'

const pa = (over: Partial<PlateAppearanceLine>): PlateAppearanceLine => ({
  id: 'g|1', game_id: 'g', sequence: 1, inning: 1, half: 'top', batter_id: 'b', pitcher_id: 'p',
  batting_team: 'a', fielding_team: 'h', event: null, paouts: 0, on: 0, risp: 0, balls: 0, scount: 0,
  pitches: 1, strikes: 1, fouls: 0, h: 0, doubles: 0, triples: 0, hr: 0, tb: 0, bb: 0, so: 0, hbp: 0,
  runs: 0, rbi: 0, walkoff: 0, hrrow: 0, krow: 0, retired: 0, ...over,
})
const hands: Record<string, { bats?: string; throws?: string }> = {
  b: { bats: 'L' }, s: { bats: 'S' }, p: { throws: 'R' }, q: { throws: 'L' },
}
const handOf = (id: string | null, k: 'bats' | 'throws') => (id ? hands[id]?.[k] ?? null : null)
const row = (groups: ReturnType<typeof playerSplits>, g: string, r: string) =>
  groups.find(x => x.key === g)!.rows.find(x => x.key === r)!.line

describe('playerSplits', () => {
  it('files a hitter by the pitcher’s arm and a pitcher by where the batter stood', () => {
    const lines = [pa({ pitcher_id: 'p', h: 1, tb: 1 }), pa({ pitcher_id: 'q' }), pa({ batter_id: 's', pitcher_id: 'p' })]
    const bat = playerSplits('batting', lines.slice(0, 2), handOf)
    expect(row(bat, 'hand', 'vr')).toMatchObject({ pa: 1, h: 1 })
    expect(row(bat, 'hand', 'vl')).toMatchObject({ pa: 1, h: 0 })
    // A switch hitter against a righty bats left.
    const pit = playerSplits('pitching', [lines[2]], handOf)
    expect(row(pit, 'hand', 'vl').pa).toBe(1)
    expect(row(pit, 'hand', 'vr').pa).toBe(0)
  })

  it('takes walks, hit batters and sacrifices out of at-bats', () => {
    const s = row(playerSplits('batting', [pa({ bb: 1 }), pa({ hbp: 1 }), pa({ sf: 1 }), pa({ sh: 1 }), pa({ so: 1 })], handOf), 'situation', 'empty')
    expect(s).toMatchObject({ pa: 5, ab: 1, bb: 1, hbp: 1, sf: 1, so: 1 })
    expect(splitRates(s).obp).toBeCloseTo(2 / 4)
  })

  it('reads the count the plate appearance ended in, and skips one with no pitches', () => {
    const g = playerSplits('batting', [
      pa({ balls: 0, scount: 0, pitches: 1 }),
      pa({ balls: 3, scount: 2, pitches: 7 }),
      pa({ balls: 2, scount: 1, pitches: 4 }),
      pa({ balls: 0, scount: 2, pitches: 3 }),
      pa({ pitches: 0 }),
    ], handOf)
    expect(row(g, 'count', 'first').pa).toBe(1)
    expect(row(g, 'count', 'full').pa).toBe(1)
    expect(row(g, 'count', 'ahead').pa).toBe(1)
    expect(row(g, 'count', 'behind').pa).toBe(1)
    expect(row(g, 'count', 'twok').pa).toBe(2)
  })

  it('puts extra innings with the 7th and lists only the lineup spots batted in', () => {
    const g = playerSplits('batting', [pa({ inning: 8 })], handOf, [
      { batting_order: 3, ab: 4, h: 2, doubles: 1, triples: 0, hr: 0, bb: 1, so: 0, hbp: 0, sf: 0, sh: 0 },
      { batting_order: 10, ab: 1, h: 0, doubles: 0, triples: 0, hr: 0, bb: 0, so: 0, hbp: 0, sf: 0, sh: 0 },
    ])
    expect(row(g, 'inning', 'i7').pa).toBe(1)
    const spots = g.find(x => x.key === 'spot')!.rows
    expect(spots.map(r => r.label)).toEqual(['Batting 3rd'])
    expect(spots[0].line).toMatchObject({ pa: 5, tb: 3 })
  })

  it('has no lineup group for a pitcher', () => {
    expect(playerSplits('pitching', [], handOf).map(g => g.key)).toEqual(['hand', 'situation', 'count', 'inning', 'tto', 'pitches'])
    expect(playerSplits('batting', [], handOf).some(g => g.key === 'tto')).toBe(false)
  })

  it('files a pitcher by the times through the order and the pitches thrown before each batter', () => {
    // Two batters, three times each, ten pitches a plate appearance; game two starts the count again.
    const lines = [1, 2, 3, 4, 5, 6].map(n => pa({ id: `g|${n}`, sequence: n, batter_id: n % 2 ? 'b' : 's', pitches: 10 }))
    lines.push(pa({ id: 'g2|1', game_id: 'g2', sequence: 1, pitches: 10 }))
    const g = playerSplits('pitching', lines, handOf)
    expect(['tto1', 'tto2', 'tto3'].map(k => row(g, 'tto', k).pa)).toEqual([3, 2, 2])
    // Begun at 0, 10, 20 (1-25), 30, 40 (26-50), 50 (51-75), and game two's 0.
    expect(['pc1', 'pc2', 'pc3', 'pc4'].map(k => row(g, 'pitches', k).pa)).toEqual([4, 2, 1, 0])
  })

  it('gives a pitcher a Catcher group, one row per catcher, most plate appearances first', () => {
    const lines = [pa({ sequence: 1, h: 1, tb: 1 }), pa({ sequence: 2 }), pa({ sequence: 3, so: 1 }), pa({ sequence: 4 })]
    const catcherOf = (l: { sequence: number }) => (l.sequence === 4 ? null : l.sequence === 1 ? { id: 'c2', name: 'Dee Ray' } : { id: 'c1', name: 'Ann Lee' })
    const g = playerSplits('pitching', lines, handOf, [], catcherOf).find(x => x.key === 'catcher')!
    expect(g.rows.map(r => [r.label, r.line.pa])).toEqual([['Ann Lee', 2], ['Dee Ray', 1]])
    expect(playerSplits('batting', lines, handOf, [], catcherOf).some(x => x.key === 'catcher')).toBe(false)
  })
})
