import { describe, expect, it } from 'vitest'
import { wpblFieldingAnswer } from '../searchAnswers'
import type { WpblFieldingLine, WpblGame, WpblPlayer } from '../types'

const game = (id: string, date: string, post = false): WpblGame => ({
  id, status: 'final', game_date: date, home_team_id: 'NY', away_team_id: 'LA',
  game_type: post ? 'postseason' : 'regular', counts_in_standings: !post,
} as WpblGame)

const fld = (o: Partial<WpblFieldingLine>): WpblFieldingLine => ({
  id: Math.random().toString(36).slice(2), game_id: 'g1', player_id: 'a', team_id: 'NY',
  po: 2, a: 1, e: 0, dp: 0, pb: 0, sba: 0, cs: 0, ci: 0, ...o,
} as WpblFieldingLine)

const player = { id: 'a', name: 'Denver Bryant' } as WpblPlayer
const games = [game('g1', '2026-07-01'), game('g2', '2026-07-02'), game('g0', '2025-07-01'), game('p1', '2026-09-10', true)]
const lines = [
  fld({ game_id: 'g1', po: 3, a: 4, e: 1 }),
  fld({ game_id: 'g2', po: 1, a: 2, e: 0 }),
  fld({ game_id: 'g0', po: 9, a: 9, e: 9 }),
  fld({ game_id: 'p1', po: 5, a: 0, e: 2 }),
  fld({ game_id: 'g1', player_id: 'b', po: 7, a: 7, e: 7 }),
]

// "Bryant fielding" and "Bryant errors": the row's answer, the same figures the card's Fielding
// table prints, for the player and the year asked, regular season unless the playoffs were.
describe('wpblFieldingAnswer', () => {
  it('reads the line for the season, regular season only', () => {
    expect(wpblFieldingAnswer(player, 'line', lines, games, 2026)).toBe('.909 FPCT · 1 E · 4 PO · 6 A · 2026')
  })
  it('reads one figure', () => {
    expect(wpblFieldingAnswer(player, 'e', lines, games, 2026)).toBe('1 E · 2026')
    expect(wpblFieldingAnswer(player, 'fpct', lines, games, 2026)).toBe('.909 FPCT · 2026')
  })
  it('reads the playoffs when asked', () => {
    expect(wpblFieldingAnswer(player, 'e', lines, games, 2026, true)).toBe('2 E · 2026 playoffs')
  })
  it('sums a career', () => {
    expect(wpblFieldingAnswer(player, 'e', lines, games, null)).toBe('10 E · career')
  })
  it('says nothing for a player with no chances, or a field the line does not keep', () => {
    expect(wpblFieldingAnswer({ ...player, id: 'z' }, 'line', lines, games, 2026)).toBeNull()
    expect(wpblFieldingAnswer(player, 'ci', lines, games, 2026)).toBeNull()
  })
})
