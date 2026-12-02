import { describe, it, expect } from 'vitest'
import { rankTeamStats } from '../teamRanks'

const fmt = { era: (n: number) => n.toFixed(2), hr: (n: number) => String(n) }
const defs = [{ key: 'era', better: 'low' }, { key: 'hr', better: 'high' }] as const

describe('rankTeamStats', () => {
  const raw = new Map<'era' | 'hr', Map<string, number>>([
    ['era', new Map([['a', 3.5], ['b', 2.5], ['c', 4.5]])],
    ['hr', new Map([['a', 20], ['b', 20], ['c', 10]])],
  ])
  const out = rankTeamStats(raw, defs, fmt)

  it('ranks a lower-is-better stat with the lowest first and a full bar', () => {
    expect(out.get('b')?.era).toEqual({ display: '2.50', rank: 1, pct: 1 })
    expect(out.get('c')?.era).toEqual({ display: '4.50', rank: 3, pct: 0 })
    expect(out.get('a')?.era?.pct).toBeCloseTo(0.5)
  })

  it('gives tied teams the better rank, and the next team its place', () => {
    expect([out.get('a')?.hr?.rank, out.get('b')?.hr?.rank, out.get('c')?.hr?.rank]).toEqual([1, 1, 3])
  })

  it('fills the bar when every team is level, and skips a stat with no values', () => {
    const level = rankTeamStats(new Map([['hr', new Map([['a', 5], ['b', 5]])], ['era', new Map()]]), defs, fmt)
    expect(level.get('a')).toEqual({ hr: { display: '5', rank: 1, pct: 1 } })
  })
})
