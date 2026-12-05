import { describe, expect, it } from 'vitest'
import { leagueChartData } from '../player/LeagueChart'
import type { WpblBattingLine, WpblGame, WpblPlayer, WpblTeam } from '../types'

// The player page's chart against the league: the player always, everyone else only as a regular.
const games = Array.from({ length: 10 }, (_, i) => ({
  id: `g${i}`, game_date: `2026-07-${10 + i}`, game_type: 'regular', counts_in_standings: true, status: 'final',
  home_team_id: 'SF', away_team_id: 'LA',
})) as unknown as WpblGame[]
const teams = [{ id: 'SF' }, { id: 'LA' }] as WpblTeam[]
const players = ['me', 'regular', 'cameo'].map(id => ({ id, name: `Player ${id}`, team_id: 'SF' })) as WpblPlayer[]
const line = (player_id: string, game_id: string): WpblBattingLine => ({
  id: `${player_id}${game_id}`, game_id, player_id, team_id: 'SF',
  ab: 4, r: 0, h: 1, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 1, sb: 0, cs: 0, hbp: 0, sf: 0, sh: 0,
} as WpblBattingLine)
const batting = [
  ...games.slice(0, 1).map(g => line('me', g.id)),
  ...games.map(g => line('regular', g.id)),
  ...games.slice(0, 1).map(g => line('cameo', g.id)),
]

describe('the chart against the league', () => {
  it('draws the player under the bar, and only regulars behind them', () => {
    const d = leagueChartData('batting', 'me', players, teams, games, { batting, pitching: [] })!
    expect(d.points.map(p => p.player.id).sort()).toEqual(['me', 'regular'])
    expect(d.notable).toEqual(['me'])
  })

  it('is nothing for a player with no line that season', () => {
    expect(leagueChartData('pitching', 'me', players, teams, games, { batting, pitching: [] })).toBeNull()
  })
})
