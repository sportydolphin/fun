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

/** How many of `lines` each row of a group took, in the group's own order. */
const counts = (groups: ReturnType<typeof playerSplits>, g: string) =>
  Object.fromEntries(groups.find(x => x.key === g)!.rows.map(r => [r.key, r.line.pa]))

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
    const spot = { batting_order: 3, ab: 4, h: 2, doubles: 0, triples: 0, hr: 0, bb: 0, so: 0, hbp: 0, sf: 0, sh: 0 }
    expect(playerSplits('pitching', [], handOf, [spot]).some(g => g.key === 'spot')).toBe(false)
  })

  it('names the hand after the other side', () => {
    const labels = (side: 'batting' | 'pitching') => playerSplits(side, [], handOf)[0].rows.map(r => r.label).sort()
    expect(labels('batting')).toEqual(['vs LHP', 'vs RHP'])
    expect(labels('pitching')).toEqual(['vs LHB', 'vs RHB'])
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

  // Two at-bats against one of everything else: with one of each, a rule turned inside out (only the
  // walks are at-bats) still counted one.
  it('counts an at-bat only where nothing took the plate appearance out of one', () => {
    const out = [pa({ bb: 1 }), pa({ hbp: 1 }), pa({ sf: 1 }), pa({ sh: 1 }), pa({ ci: 1 })]
    const ab = (lines: PlateAppearanceLine[]) => row(playerSplits('batting', lines, handOf), 'situation', 'empty').ab
    for (const l of out) expect(ab([l]), JSON.stringify(l)).toBe(0)
    expect(ab([pa({}), pa({ h: 1 }), ...out])).toBe(2)
  })

  it('adds up every kind of hit', () => {
    const s = row(playerSplits('batting', [
      pa({ h: 1, tb: 1 }), pa({ h: 1, doubles: 1, tb: 2 }), pa({ h: 1, triples: 1, tb: 3 }), pa({ h: 1, hr: 1, tb: 4 }), pa({ h: 1, hr: 1, tb: 4 }),
    ], handOf), 'situation', 'empty')
    expect(s).toMatchObject({ ab: 5, h: 5, doubles: 1, triples: 1, hr: 2, tb: 14 })
  })

  it('files each plate appearance under its own hand alone', () => {
    const lines = [pa({ pitcher_id: 'p' }), pa({ pitcher_id: 'p' }), pa({ pitcher_id: 'q' }), pa({ pitcher_id: 'nobody' })]
    expect(counts(playerSplits('batting', lines, handOf), 'hand')).toEqual({ vr: 2, vl: 1 })
    // To a pitcher the hand is the batter's: a left-handed one, a switch hitter against each arm, and
    // a switch hitter against an arm nobody has recorded, who is in neither row.
    const faced = (batter_id: string, pitcher_id: string) =>
      counts(playerSplits('pitching', [pa({ batter_id, pitcher_id })], handOf), 'hand')
    expect(faced('b', 'p')).toEqual({ vl: 1, vr: 0 })
    expect(faced('s', 'p')).toEqual({ vl: 1, vr: 0 })
    expect(faced('s', 'q')).toEqual({ vl: 0, vr: 1 })
    expect(faced('s', 'nobody')).toEqual({ vl: 0, vr: 0 })
  })

  it('files the base-out situation', () => {
    const situation = (over: Partial<PlateAppearanceLine>) => {
      const c = counts(playerSplits('batting', [pa(over)], handOf), 'situation')
      return Object.keys(c).filter(k => c[k])
    }
    expect(situation({})).toEqual(['empty'])
    expect(situation({ on: 1, paouts: 1 })).toEqual(['on'])
    expect(situation({ on: 2, risp: 1 })).toEqual(['on', 'risp'])
    expect(situation({ paouts: 2 })).toEqual(['empty', 'two'])
    expect(situation({ on: 1, paouts: 2 })).toEqual(['on', 'two'])
    expect(situation({ on: 3, risp: 2, paouts: 2 })).toEqual(['on', 'risp', 'two', 'tworisp'])
  })

  // Every count there is, so no row can borrow or lose one.
  it('files each of the twelve counts', () => {
    const rows = (balls: number, scount: number, pitches = 1) => {
      const c = counts(playerSplits('batting', [pa({ balls, scount, pitches })], handOf), 'count')
      return Object.keys(c).filter(k => c[k]).sort().join(' ')
    }
    expect(Object.fromEntries([0, 1, 2, 3].flatMap(b => [0, 1, 2].map(s => [`${b}-${s}`, rows(b, s)])))).toEqual({
      '0-0': 'first', '1-0': 'ahead', '2-0': 'ahead', '3-0': 'ahead',
      '0-1': 'behind', '1-1': 'even', '2-1': 'ahead', '3-1': 'ahead',
      '0-2': 'behind twok', '1-2': 'behind twok', '2-2': 'even twok', '3-2': 'full twok',
    })
    for (const b of [0, 1, 2, 3]) for (const s of [0, 1, 2]) expect(rows(b, s, 0), `${b}-${s}, no pitches`).toBe('')
  })

  it('files every inning in exactly one row', () => {
    const inning = (n: number) => {
      const c = counts(playerSplits('batting', [pa({ inning: n })], handOf), 'inning')
      return Object.keys(c).filter(k => c[k])
    }
    expect([1, 2, 3, 4, 5, 6, 7, 8, 12].map(inning))
      .toEqual([['i13'], ['i13'], ['i13'], ['i46'], ['i46'], ['i46'], ['i7'], ['i7'], ['i7']])
  })

  it('turns the pitch count over at 25, 50 and 75, whatever order the log is in', () => {
    // Begun at 0, 24, 25, 49, 50, 74, 75 and 90.
    const pitches = [24, 1, 24, 1, 24, 1, 15, 4]
    const lines = pitches.map((n, i) => pa({ id: `g|${i}`, sequence: i, batter_id: `b${i}`, pitches: n }))
    const want = { pc1: 2, pc2: 2, pc3: 2, pc4: 2 }
    expect(counts(playerSplits('pitching', lines, handOf), 'pitches')).toEqual(want)
    expect(counts(playerSplits('pitching', [...lines].reverse(), handOf), 'pitches')).toEqual(want)
  })

  it('sums a lineup spot over its games, in lineup order, and leaves out a spot never batted from', () => {
    const at = (batting_order: number | null, over = {}) =>
      ({ batting_order, ab: 0, h: 0, doubles: 0, triples: 0, hr: 0, bb: 0, so: 0, hbp: 0, sf: 0, sh: 0, ...over })
    const spots = playerSplits('batting', [], handOf, [
      at(9, { ab: 3, so: 2 }),
      at(1, { ab: 4, h: 4, doubles: 1, triples: 1, hr: 1, bb: 1, so: 0, hbp: 1, sf: 1, sh: 1 }),
      at(1, { ab: 2, h: 2, doubles: 1, triples: 1, hr: 0, bb: 2, so: 1, hbp: 1, sf: 1, sh: 1 }),
      at(5), at(0, { ab: 1 }), at(null, { ab: 1 }),
    ]).find(g => g.key === 'spot')!.rows
    expect(spots.map(r => r.label)).toEqual(['Batting 1st', 'Batting 9th'])
    expect(spots[0].line).toEqual({ pa: 15, ab: 6, h: 6, doubles: 2, triples: 2, hr: 1, bb: 3, so: 1, hbp: 2, sf: 2, tb: 15 })
    expect(playerSplits('batting', [], handOf, [at(5)]).some(g => g.key === 'spot')).toBe(false)
  })

  it('has no Catcher group where nobody can be named', () => {
    expect(playerSplits('pitching', [pa({})], handOf, [], () => null).some(g => g.key === 'catcher')).toBe(false)
  })
})

describe('splitRates', () => {
  const line = { pa: 10, ab: 8, h: 4, doubles: 1, triples: 0, hr: 1, bb: 1, so: 2, hbp: 0, sf: 1, tb: 8 }

  it('is the four rates of the line', () => {
    expect(splitRates(line)).toEqual({ avg: 0.5, obp: 0.5, slg: 1, ops: 1.5 })
  })

  it('has no rate without the plate appearances for it', () => {
    const none = { pa: 0, ab: 0, h: 0, doubles: 0, triples: 0, hr: 0, bb: 0, so: 0, hbp: 0, sf: 0, tb: 0 }
    expect(splitRates(none)).toEqual({ avg: null, obp: null, slg: null, ops: null })
    // Two walks: an on-base percentage, and no average, slugging or OPS.
    expect(splitRates({ ...none, pa: 2, bb: 2 })).toEqual({ avg: null, obp: 1, slg: null, ops: null })
  })
})
