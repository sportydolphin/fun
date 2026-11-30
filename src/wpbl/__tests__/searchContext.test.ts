import { describe, expect, it } from 'vitest'
import { wpblPageContext, type WpblContextInput } from '../searchContext'
import { wpblGamePath, wpblPlayerPath, wpblTeamPath } from '../routes'
import type { WpblGame, WpblPlayer, WpblTeam } from '../types'

const teams = [
  { id: 'BOS', city: 'Boston', name: 'Hunters', abbr: 'BOS' },
  { id: 'SF', city: 'San Francisco', name: 'Firebells', abbr: 'SF' },
] as WpblTeam[]
const players = [
  { id: 'p1', name: 'Kelsie Whitmore', team_id: 'SF' },
  { id: 'p2', name: 'Amira Hondras', team_id: 'BOS' },
] as WpblPlayer[]
const game = (id: string, game_date: string, status: WpblGame['status'], scores: [number | null, number | null] = [null, null]) =>
  ({ id, game_date, status, away_team_id: 'SF', home_team_id: 'BOS', away_score: scores[0], home_score: scores[1] } as WpblGame)
const games = [game('g1', '2026-08-01', 'final', [3, 2]), game('g2', '2026-08-03', 'scheduled')]
const input = (o: Partial<WpblContextInput> = {}): WpblContextInput => ({
  players, teams, games, today: '2026-08-02', positionOf: p => (p.id === 'p1' ? 'RHP' : '3B'), ...o,
})
const titles = (path: string, o?: Partial<WpblContextInput>) => wpblPageContext(path, input(o))?.rows.map(r => r.title)

describe('the search box on a WPBL page', () => {
  it("offers a player's comparison, the card's parts for the role, and the club", () => {
    const ctx = wpblPageContext(wpblPlayerPath(players[0], players), input())
    expect(ctx?.label).toBe('Kelsie Whitmore')
    expect(ctx?.rows.map(r => r.title)).toEqual(['Compare with…', 'Game log', 'Pitch mix', 'Matchups', 'Advanced stats', 'Fielding', 'San Francisco Firebells'])
    expect(ctx?.rows[0].fill).toBe('Whitmore vs ')
    expect(ctx?.rows[1].scrollTo).toBe('player-log')
    expect(titles(wpblPlayerPath(players[1], players))).toEqual(['Compare with…', 'Game log', 'Hit locations', 'Advanced stats', 'Fielding', 'Boston Hunters'])
    // A two-way player gets both sides' parts.
    expect(titles(wpblPlayerPath(players[0], players), { positionOf: () => 'TWP' })).toEqual(
      ['Compare with…', 'Game log', 'Pitch mix', 'Matchups', 'Hit locations', 'Advanced stats', 'Fielding', 'San Francisco Firebells'])
  })

  it("offers a club's next game, else its last, and the parts of its page", () => {
    const ctx = wpblPageContext(wpblTeamPath(teams[0], teams), input())
    expect(ctx?.label).toBe('Boston Hunters')
    expect(ctx?.rows.map(r => r.title)).toEqual(['SF at BOS', 'Roster', 'Team stats', 'Schedule'])
    expect(titles(wpblTeamPath(teams[0], teams), { today: '2026-12-01' })?.[0]).toBe('SF 3 at BOS 2')
  })

  it("offers a game's two clubs and their season series", () => {
    const ctx = wpblPageContext(wpblGamePath(games[0], teams, games), input())
    expect(ctx?.label).toBe('SF 3 at BOS 2')
    expect(ctx?.rows.map(r => r.title)).toEqual(['San Francisco Firebells', 'Boston Hunters', 'Firebells vs Hunters'])
  })

  it('offers nothing on a page that is not one thing, or a name it cannot find', () => {
    expect(wpblPageContext('/wpbl/stats', input())).toBeNull()
    expect(wpblPageContext('/wpbl/players/nobody-here', input())).toBeNull()
  })
})
