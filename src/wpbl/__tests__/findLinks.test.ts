import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  decodeFinderByClub, decodeFinderCuts, decodeFinderPer, decodeFinderQuery, encodeFinderQuery, finderFields, type FinderBoardSide,
} from '../derive/finder'
import type { FinderCuts, FinderPer } from '../../league/finder'

// A Find question lives in its link, and a part that is written but not read back is dropped without a
// word: the link opens on a wider question than the one shared. Every kind of question goes out and back.

const SIDES: FinderBoardSide[] = ['hitting', 'pitching', 'fielding']
const GRAINS: [FinderPer, boolean][] = [['game', false], ['season', false], ['season', true], ['inning', false], ['inning', true], ['pa', false], ['club', false]]
const day = fc.tuple(fc.constantFrom('', '2026', '2027'), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }))
  .map(([y, m, d]) => `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`)
const cuts: fc.Arbitrary<FinderCuts> = fc.record({
  from: day, to: day, last: fc.integer({ min: 1, max: 99 }), hand: fc.constantFrom('L' as const, 'R' as const), extra: fc.constant(true),
  dh: fc.constantFrom('any' as const, 1 as const, 2 as const), stretch: fc.integer({ min: 2, max: 30 }), career: fc.constant(true),
  order: fc.constantFrom('asc' as const, 'desc' as const),
}, { requiredKeys: [] })
const question = fc.tuple(fc.constantFrom(...SIDES), fc.constantFrom(...GRAINS), cuts, fc.array(fc.tuple(fc.nat(999), fc.constantFrom('gte' as const, 'lte' as const, 'eq' as const), fc.nat(500)), { maxLength: 6 }))
  .map(([side, [per, byClub], cut, asked]) => {
    const fields = finderFields(side, per, true, byClub)
    return { side, per, byClub, cut, conditions: fields.length ? asked.map(([i, op, value]) => ({ field: fields[i % fields.length].key, op, value })) : [] }
  })

describe('a Find link', () => {
  it('opens on the question it was made from', () => {
    fc.assert(fc.property(question, ({ side, per, byClub, cut, conditions }) => {
      const link = encodeFinderQuery({ per, byClub, conditions, ...cut })
      expect(decodeFinderPer(link), link).toBe(per)
      // A team's whole game is its own grain, so it has no flag.
      expect(!!decodeFinderByClub(link), link).toBe(byClub)
      expect(decodeFinderCuts(link), link).toEqual(cut)
      expect(decodeFinderQuery(link, side), link).toEqual(conditions)
      // Pasted in a chat it has to survive as it is.
      expect(encodeURIComponent(link).replace(/%7E/gi, '~')).toBe(link)
    }), { numRuns: 2000, seed: 2026 })
  })

  it('drops a cut it cannot read, and keeps the rest', () => {
    const kept = { last: 5 }
    for (const bad of ['from.13', 'from.080', 'to.2026080', 'last.0', 'last.-1', 'last.1000', 'hand.s', 'hand.L', 'extra.0', 'dh.3', 'stretch.1', 'stretch.31', 'stretch.x', 'career.0', 'order.up', 'from', 'last.5.5', 'nonsense.1']) {
      expect(decodeFinderCuts(`season~${bad}~last.5~hr.gte.1`), bad).toEqual(kept)
    }
    expect(decodeFinderCuts(null)).toEqual({})
  })
})
