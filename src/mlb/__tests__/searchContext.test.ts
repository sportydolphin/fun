import { describe, expect, it } from 'vitest'
import { mlbPageContext } from '../searchContext'
import type { Player } from '../types'

const ohtani = { id: 660271, fullName: 'Shohei Ohtani', primaryPosition: { code: 'Y', name: 'Two-Way Player', type: 'Two-Way Player', abbreviation: 'TWP' }, currentTeam: { id: 119, name: 'Los Angeles Dodgers' } } as Player
const betts = { id: 605141, fullName: 'Mookie Betts', primaryPosition: { code: '6', name: 'Shortstop', type: 'Infielder', abbreviation: 'SS' }, currentTeam: { id: 119, name: 'Los Angeles Dodgers' } } as Player

describe('the search box on an MLB page', () => {
  it("offers a player's comparison and card parts once the player is in hand", () => {
    const ctx = mlbPageContext('/mlb/players/shohei-ohtani-660271', ohtani)
    expect(ctx?.label).toBe('Shohei Ohtani')
    expect(ctx?.rows.map(r => r.title)).toEqual(['Compare with…', 'Splits', 'Game log', 'Pitch mix', 'Advanced stats', 'Fielding', 'Los Angeles Dodgers'])
    expect(ctx?.rows[0].fill).toBe('Ohtani vs ')
    expect(mlbPageContext('/mlb/players/mookie-betts-605141', betts)?.rows.map(r => r.title)).not.toContain('Pitch mix')
  })

  it('offers nothing for a player not yet loaded, or another player than the one in hand', () => {
    expect(mlbPageContext('/mlb/players/shohei-ohtani-660271', null)).toBeNull()
    expect(mlbPageContext('/mlb/players/mookie-betts-605141', ohtani)).toBeNull()
  })

  it("offers a club page's parts", () => {
    const ctx = mlbPageContext('/mlb/teams/dodgers', null)
    expect(ctx?.label).toBe('Los Angeles Dodgers')
    expect(ctx?.rows.map(r => r.scrollTo)).toEqual(['roster', 'schedule', 'leaders', 'standings'])
    expect(mlbPageContext('/mlb/teams/nowhere', null)).toBeNull()
    expect(mlbPageContext('/mlb/stats', null)).toBeNull()
  })
})
