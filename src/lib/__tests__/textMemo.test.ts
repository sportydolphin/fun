import { describe, expect, it } from 'vitest'
import { cached } from '../textMemo'
import { parseLeaderText, parseScopedRank, parseFinderText } from '../../league/finderParse'
import { finderFields } from '../../league/finder'
import { leaderSuggestions } from '../../finderSearch'

describe('cached', () => {
  it('reads each question once, and answers the same object after', () => {
    let reads = 0
    const read = (t: string) => { reads++; return [t.length] }
    const a = cached(read, 'sato')
    const b = cached(read, 'sato')
    expect(a).toBe(b)
    expect(reads).toBe(1)
    cached(read, 'whitmore')
    expect(reads).toBe(2)
  })

  it('keys text and numbers by value, and never mixes a string with the number it spells', () => {
    let reads = 0
    const read = (a: unknown) => { reads++; return { a } }
    expect(cached(read, '1')).not.toBe(cached(read, 1))
    expect(reads).toBe(2)
    expect(cached(read, undefined)).not.toBe(cached(read, null))
  })

  it('keys an options bag by its entries, so a literal written at the call still finds its answer', () => {
    let reads = 0
    const read = (t: string, o: { seasonCount?: number | null }) => { reads++; return [t, o.seasonCount] }
    expect(cached(read, 'hr', { seasonCount: 2 })).toBe(cached(read, 'hr', { seasonCount: 2 }))
    expect(cached(read, 'hr', { seasonCount: 1 })).not.toBe(cached(read, 'hr', { seasonCount: 2 }))
    expect(reads).toBe(2)
  })

  it('keys a list of objects by identity: the same list hits, an equal new one misses rather than guessing', () => {
    let reads = 0
    const read = (t: string, list: readonly { id: string }[]) => { reads++; return [t, list.length] }
    const teams = [{ id: 'hunters' }]
    cached(read, 'hr', teams)
    cached(read, 'hr', teams)
    expect(reads).toBe(1)
    cached(read, 'hr', [{ id: 'hunters' }])
    expect(reads).toBe(2)
  })

  it('keys a list of plain values by its values, so one written at the call still hits', () => {
    let reads = 0
    const read = (t: string, sides: readonly string[]) => { reads++; return [t, ...sides] }
    expect(cached(read, 'hr', ['hitting'])).toBe(cached(read, 'hr', ['hitting']))
    expect(cached(read, 'hr', ['pitching'])).not.toBe(cached(read, 'hr', ['hitting']))
    expect(cached(read, 'hr', ['a,b'])).not.toBe(cached(read, 'hr', ['a', 'b']))
    expect(reads).toBe(4)
  })

  it('keeps each reader apart', () => {
    const one = (t: string) => ({ one: t })
    const two = (t: string) => ({ two: t })
    expect(cached(one, 'x')).toEqual({ one: 'x' })
    expect(cached(two, 'x')).toEqual({ two: 'x' })
  })

  it('freezes what it keeps under tests, so a caller that edits a shared answer fails here', () => {
    const out = cached((t: string) => [{ t, n: [1, 2] }], 'freeze')
    expect(Object.isFrozen(out)).toBe(true)
    expect(Object.isFrozen(out[0].n)).toBe(true)
    expect(() => { (out as { t: string }[]).push({ t: 'x' }) }).toThrow(TypeError)
  })

  it('clears a full store whole and reads again, rather than growing over a long session', () => {
    let reads = 0
    const read = (t: string) => { reads++; return t }
    for (let i = 0; i < 256; i++) cached(read, `q${i}`)
    expect(reads).toBe(256)
    cached(read, 'q0')
    expect(reads).toBe(256)
    cached(read, 'one more')
    cached(read, 'q0')
    expect(reads).toBe(258)
  })
})

const NO_TEAMS: never[] = []

describe('the readers the search box runs on every key', () => {
  it('answer a repeated question with the same reading', () => {
    expect(parseLeaderText('most hr')).toBe(parseLeaderText('most hr'))
    expect(parseScopedRank('avg vs lefties', NO_TEAMS, { plays: true })).toBe(parseScopedRank('avg vs lefties', NO_TEAMS, { plays: true }))
    expect(parseFinderText('3 hr games')).toBe(parseFinderText('3 hr games'))
    expect(finderFields('hitting', 'season')).toBe(finderFields('hitting', 'season'))
    expect(leaderSuggestions('wpbl', 'most hr', { seasonCount: 1 })).toBe(leaderSuggestions('wpbl', 'most hr', { seasonCount: 1 }))
  })

  it('still tell apart what only the options change', () => {
    expect(finderFields('hitting', 'season')).not.toEqual(finderFields('hitting', 'game'))
    expect(finderFields('hitting', 'season', true, true)).not.toBe(finderFields('hitting', 'season'))
  })
})
