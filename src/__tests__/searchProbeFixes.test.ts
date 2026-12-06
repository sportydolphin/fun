// The Dec 6, 2026 probe: 258 phrasings typed into the real box, and the readings it found missing
// or wrong, pinned at the parser.

import { describe, expect, it } from 'vitest'
import { finderSuggestions, matchupSuggestions, teamRankSuggestions, unrecordedSuggestions } from '../finderSearch'
import { parseCompareText } from '../league/finderParse'

describe('two players compared, asked in words', () => {
  it('reads "compare" with two surnames and "who is better"', () => {
    expect(parseCompareText('compare whitmore sato')).toEqual({ a: 'whitmore', b: 'sato', season: null })
    expect(parseCompareText('who is better whitmore or sato')).toEqual({ a: 'whitmore', b: 'sato', season: null })
    expect(parseCompareText("who's the better hitter, whitmore or sato")).toEqual({ a: 'whitmore', b: 'sato', season: null })
  })
  it('needs a join past two words, since a full name has two', () => {
    expect(parseCompareText('compare kelsie whitmore ayami sato')).toBeNull()
  })
})

describe('an ordinal is an inning only where it can be', () => {
  it('leaves a milestone ordinal alone', () => {
    expect(finderSuggestions('wpbl', 'hits 50th').map(f => f.title).join()).not.toMatch(/inning/)
  })
  it('keeps the innings of a game, and a late one said in full', () => {
    expect(finderSuggestions('wpbl', 'hr in the 9th')[0]?.title).toBe('Home run, 9th inning')
    expect(finderSuggestions('wpbl', 'hr in the 15th inning')[0]?.title).toBe('Home run, 15th inning')
  })
})

describe('team phrasings', () => {
  it('reads a side of the team table as its headline rate', () => {
    expect(teamRankSuggestions('wpbl', 'team pitching')[0]?.title).toBe('Lowest ERA by a team')
    expect(teamRankSuggestions('wpbl', 'team hitting')[0]?.title).toBe('Highest batting average by a team')
  })
  it('lists one team\'s season series with each of the others', () => {
    expect(matchupSuggestions('wpbl', 'hunters season series').map(m => m.title)).toEqual(['Hunters vs Queens', 'Hunters vs Heights', 'Hunters vs Firebells'])
    expect(matchupSuggestions('wpbl', 'hunters vs queens').map(m => m.title)).toEqual(['Hunters vs Queens'])
  })
})

describe('what the league never records', () => {
  it('says so for a crowd, a height and a school', () => {
    for (const q of ['attendance', 'tallest player', 'how tall is whitmore', 'college players'])
      expect(unrecordedSuggestions('wpbl', q)).toHaveLength(1)
    expect(unrecordedSuggestions('mlb', 'attendance')).toEqual([])
    expect(unrecordedSuggestions('wpbl', 'heights')).toEqual([])
    expect(unrecordedSuggestions('wpbl', 'ny heights')).toEqual([])
  })
})
