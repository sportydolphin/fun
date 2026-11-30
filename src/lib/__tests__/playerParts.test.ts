import { describe, expect, it } from 'vitest'
import { partFromHash, requestPartFromAddress } from '../playerParts'
import { typedPart } from '../../league/finderParse'
import { mlbFieldingLine } from '../../mlb/searchAnswers'

// A link to a part of a player's card: "/wpbl/players/denver-bryant#fielding".
describe('partFromHash', () => {
  it('reads a part, and nothing that is not one', () => {
    expect(partFromHash('#fielding')).toBe('fielding')
    expect(partFromHash('#pitching')).toBe('pitching')
    expect(partFromHash('#play-79')).toBeNull()
    expect(partFromHash('#constructor')).toBeNull()
    expect(partFromHash('')).toBeNull()
  })
})

describe('requestPartFromAddress', () => {
  it('asks only on a player page, for a part that section draws', () => {
    expect(requestPartFromAddress('/wpbl/players/denver-bryant', '#fielding')).toBe('fielding')
    expect(requestPartFromAddress('/mlb/players/mookie-betts-605141', '#contract')).toBe('contract')
    // WPBL's card has no splits and no contract.
    expect(requestPartFromAddress('/wpbl/players/denver-bryant', '#splits')).toBeNull()
    expect(requestPartFromAddress('/wpbl/stats', '#fielding')).toBeNull()
    expect(requestPartFromAddress('/wpbl/players/a/b', '#fielding')).toBeNull()
  })
})

// "Sato era" opens at the Pitching section: on a phone that is the other pane of a two-way player's
// card, and on a desktop a long scroll down.
describe('typedPart for a stat one role records', () => {
  it('reads the role', () => {
    expect(typedPart('Whitmore era')).toBe('pitching')
    expect(typedPart('Whitmore avg')).toBe('batting')
    expect(typedPart('Whitmore whip 2026')).toBe('pitching')
  })
  it('leaves a stat both roles record, or the whole player, at the top', () => {
    expect(typedPart('Whitmore strikeouts')).toBeNull()
    expect(typedPart('Whitmore war')).toBeNull()
  })
})

describe('mlbFieldingLine', () => {
  const ss = { putOuts: 60, assists: 150, errors: 6, doublePlays: 30 }
  const of = { putOuts: 40, assists: 2, errors: 1, doublePlays: 0 }
  it('sums every position, FPCT from the sums', () => {
    expect(mlbFieldingLine([ss, of], 'line', 2026)).toBe('.973 FPCT · 7 E · 100 PO · 152 A · 2026')
    expect(mlbFieldingLine([ss, of], 'dp', 2026)).toBe('30 DP · 2026')
  })
  it('says nothing with no chances, or for a field StatsAPI does not keep', () => {
    expect(mlbFieldingLine([], 'line', 2026)).toBeNull()
    expect(mlbFieldingLine([ss], 'ci', 2026)).toBeNull()
  })
})
