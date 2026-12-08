import { describe, expect, it } from 'vitest'
import {
  LEAGUE_AWARDS, LEAGUE_AWARDS_HOME_FROM, LEAGUE_AWARDS_HOME_UNTIL, leagueAwardResults, leagueAwardRevealed, leagueAwardsOnHome,
  leagueAwardsWon, revealLabel,
} from '../leagueAwards'

describe('the league awards catalog', () => {
  it('is the five the league announced, in its reveal order', () => {
    expect(LEAGUE_AWARDS.map(a => [a.revealOn, a.title])).toEqual([
      ['2026-12-07', 'Defensive Player of the Year'],
      ['2026-12-08', 'Pitcher of the Year'],
      ['2026-12-09', 'Legacy Award'],
      ['2026-12-10', 'Offensive Player of the Year'],
      ['2026-12-11', 'Most Valuable Player'],
    ])
    expect(new Set(LEAGUE_AWARDS.map(a => a.id)).size).toBe(LEAGUE_AWARDS.length)
  })

  it('pairs each award with its recorded winner, and ignores rows it does not list', () => {
    const rows = [
      { season: 2026, award_id: 'dpoy', player_id: 'lansdell', team_id: 'LA', source_url: null },
      { season: 2025, award_id: 'mvp', player_id: 'old', team_id: 'SF', source_url: null },
      { season: 2026, award_id: 'rookie', player_id: 'x', team_id: null, source_url: null },
    ]
    const results = leagueAwardResults(rows)
    expect(results.map(a => [a.id, a.winner, a.teamId])).toEqual([
      ['dpoy', 'lansdell', 'LA'], ['poy', null, null], ['legacy', null, null], ['opoy', null, null], ['mvp', null, null],
    ])
    expect(leagueAwardResults([]).every(a => a.winner == null)).toBe(true)
  })

  it('counts an award as revealed from its own day', () => {
    expect(leagueAwardRevealed(LEAGUE_AWARDS[1], '2026-12-07')).toBe(false)
    expect(leagueAwardRevealed(LEAGUE_AWARDS[1], '2026-12-08')).toBe(true)
  })

  it('is on Home from the announcement to the new year', () => {
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_FROM) - 1)).toBe(false)
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_FROM))).toBe(true)
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_UNTIL) - 1)).toBe(true)
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_UNTIL))).toBe(false)
  })

  it('finds a player only in the awards they won', () => {
    const rows = [{ season: 2026, award_id: 'dpoy', player_id: 'lansdell', team_id: 'LA', source_url: null }]
    expect(leagueAwardsWon('nobody', rows)).toEqual([])
    expect(leagueAwardsWon('lansdell', rows).map(a => a.id)).toEqual(['dpoy'])
  })

  it('labels a reveal by its weekday', () => {
    expect(revealLabel('2026-12-07')).toBe('Mon, Dec 7')
  })
})
