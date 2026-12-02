import { describe, expect, it } from 'vitest'
import { fuzzyMatches, fuzzyNameScore, matchRanges } from '../fuzzyName'
import { matchesClubNickname } from '../../mlb/clubNicknames'

const PLAYERS = ['Kelsie Whitmore', 'Diana Ibarra', 'Shohei Ohtani', 'Freddie Freeman', 'Pierson Ohl', 'José Ramírez']

describe('fuzzyNameScore', () => {
  it('forgives a slip, a swap and a name still being typed', () => {
    expect(fuzzyMatches(PLAYERS, 'whitmor', n => [n])).toEqual(['Kelsie Whitmore'])
    expect(fuzzyMatches(PLAYERS, 'ohatni', n => [n])).toEqual(['Shohei Ohtani'])
    expect(fuzzyMatches(PLAYERS, 'freddy freman', n => [n])).toEqual(['Freddie Freeman'])
    expect(fuzzyMatches(PLAYERS, 'jose ramires', n => [n])).toEqual(['José Ramírez'])
  })

  it('wants a short word exact, and every word typed to land on the name', () => {
    expect(fuzzyNameScore('Pierson Ohl', 'oxl')).toBe(0)
    expect(fuzzyNameScore('Kelsie Whitmore', 'kelsie ibarra')).toBe(0)
    expect(fuzzyMatches(PLAYERS, 'zzyzx', n => [n])).toEqual([])
  })
})

describe('matchesClubNickname', () => {
  it('reads a nickname whole, or its start from three letters', () => {
    expect(matchesClubNickname(138, 'Cards')).toBe(true)
    expect(matchesClubNickname(141, 'jay')).toBe(true)
    expect(matchesClubNickname(133, "A's")).toBe(true)
    // Two letters only whole, so "o" on the way to "Orioles" is not taken for "O's".
    expect(matchesClubNickname(110, 'o')).toBe(false)
    expect(matchesClubNickname(119, 'cards')).toBe(false)
  })
})

// What readers typed that found nothing, kept here once the forgiving pass answers it, so a change
// to the allowance cannot lose one again. From /admin's misses.
describe('real misses', () => {
  it('finds the player behind each', () => {
    // Nov 4, 2026, before one slip was forgiven on a name still being typed (v1.270.0).
    expect(fuzzyMatches(['Samaria Benítez', 'Kelsie Whitmore'], 'benid', n => [n])).toEqual(['Samaria Benítez'])
  })
})

describe('matchRanges', () => {
  const show = (name: string, q: string) => matchRanges(name, q).map(([s, e]) => name.slice(s, e))
  it('finds the typed letters at the start of a word, accents and apostrophes folded', () => {
    expect(show('Alyssa Zettlemoyer', 'zett')).toEqual(['Zett'])
    expect(show('Samaria Benítez', 'benitez')).toEqual(['Benítez'])
    expect(show('Kelsie Whitmore', 'kel whit')).toEqual(['Kel', 'Whit'])
    expect(show("Claire O'Sullivan", 'osul')).toEqual(["O'Sul"])
  })
  it('lets one word land inside a name, but not a word typed beside the name', () => {
    expect(show("Claire O'Sullivan", 'sullivan')).toEqual(['Sullivan'])
    expect(show('Kelsie Whitmore', 'whitmore more')).toEqual(['Whitmore'])
    expect(show('Kelsie Whitmore', 'zz')).toEqual([])
  })
})

describe('fuzzyMatches, fewest slips first', () => {
  // Search scorecard, Dec 1, 2026: one swap and two changed letters tied, and the roster's order won.
  const roster = ['Ayuri Shimano', 'Gigi Schiano', 'Madison Willan', 'Molly Paddison', 'Samaria Benítez', 'Denae Benites']
  const top = (q: string) => fuzzyMatches(roster, q, n => [n])[0]
  it('puts the name one swap away ahead of one two letters away', () => {
    expect(top('scihano')).toBe('Gigi Schiano')
    expect(top('padidson')).toBe('Molly Paddison')
    expect(top('beintes')).toBe('Denae Benites')
  })
})

// Dec 1, 2026: "mcul" left a letter out of McCullough and matched no start of the same length.
describe('a slip in a name still being typed', () => {
  it('fits a start one letter longer or shorter than the typed word', () => {
    for (const typed of ['mcul', 'mcull', 'mcullo']) expect(fuzzyNameScore('Arwen McCullough', typed), typed).toBeGreaterThan(0)
  })
  it('still needs four letters', () => {
    expect(fuzzyNameScore('Arwen McCullough', 'mcu')).toBe(0)
  })
})
