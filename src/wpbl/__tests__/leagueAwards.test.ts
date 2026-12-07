import { describe, expect, it } from 'vitest'
import {
  LEAGUE_AWARDS, LEAGUE_AWARDS_HOME_FROM, LEAGUE_AWARDS_HOME_UNTIL, leagueAwardsOnHome, leagueAwardsWon, revealLabel,
} from '../leagueAwards'
import { WPBL_AWARDS } from '../awards'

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

  it('points each fan comparison at a real ballot category', () => {
    const ballot = new Set(WPBL_AWARDS.map(a => a.id))
    for (const a of LEAGUE_AWARDS) if (a.fanAward) expect(ballot.has(a.fanAward), a.id).toBe(true)
  })

  // A winner entered before the league names them would publish a guess as fact on Home.
  it('names no winner before the reveal date, and every winner with a team', () => {
    const today = new Date().toISOString().slice(0, 10)
    for (const a of LEAGUE_AWARDS) {
      if (a.winner) expect(a.revealOn <= today, a.id).toBe(true)
      expect(!!a.winner, a.id).toBe(!!a.teamId)
    }
  })

  it('is on Home from the announcement to the new year', () => {
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_FROM) - 1)).toBe(false)
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_FROM))).toBe(true)
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_UNTIL) - 1)).toBe(true)
    expect(leagueAwardsOnHome(Date.parse(LEAGUE_AWARDS_HOME_UNTIL))).toBe(false)
  })

  it('finds a player only in the awards they won', () => {
    expect(leagueAwardsWon('nobody')).toEqual([])
    expect(leagueAwardsWon('030a471e-8821-481c-a1e1-aa3f3789e46e').map(a => a.id)).toEqual(['dpoy'])
  })

  it('labels a reveal by its weekday', () => {
    expect(revealLabel('2026-12-07')).toBe('Mon, Dec 7')
  })
})
