import { describe, it, expect, vi } from 'vitest'
import type { WpblBattingLine, WpblGame, WpblTeam } from '../types'
import type { WpblBoard } from '../searchAnswers'

// The search box's cards for a club ranking and a position ranking (Nov 30, 2026), read off the
// board link the row opens. The club card is the Teams board's own rows (`buildRows`), so it is
// pinned here on one season of a schedule that holds two, and on a playoff game it must leave out.

const lines: { batting: WpblBattingLine[]; pitching: never[] } = { batting: [], pitching: [] }
vi.mock('../api', () => ({ fetchWpblAllLines: async () => lines }))

const { boardLinkAsk, wpblTeamCard } = await import('../searchBoardCards')
const { HIT_COLS } = await import('../statColumns')

describe('a board link, read as a question', () => {
  it('takes the board, side, sort, direction, year and position', () => {
    expect(boardLinkAsk('/wpbl/stats?board=players&side=hitting&sort=hr&dir=asc&season=2026&pos=SS')).toEqual({
      board: 'players', side: 'hitting', sort: 'hr', asc: true, season: 2026, pos: 'SS',
    })
  })

  it('falls back to the board’s own sort, in its own direction', () => {
    const ask = boardLinkAsk('/wpbl/stats?board=players&side=pitching&pos=RP')!
    expect(ask.sort).toBe('era')
    expect(ask.asc).toBe(true)
  })

  it('is no question on Find or another page', () => {
    expect(boardLinkAsk('/wpbl/stats?board=find&q=h.gte.3')).toBeNull()
    expect(boardLinkAsk('/wpbl/standings')).toBeNull()
  })
})

const game = (id: string, game_date: string, o: Partial<WpblGame> = {}): WpblGame => ({
  id, status: 'final', game_date, home_team_id: 'NY', away_team_id: 'LA', home_score: 3, away_score: 1,
  game_type: 'regular', counts_in_standings: true, ...o,
} as WpblGame)
const bat = (game_id: string, team_id: string, hr: number): WpblBattingLine => ({
  id: `${game_id}-${team_id}`, game_id, player_id: `p-${team_id}`, team_id,
  ab: 4, r: 0, h: hr, doubles: 0, triples: 0, hr, rbi: 0, bb: 0, so: 0, hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, tb: hr * 4, lob: 0,
} as WpblBattingLine)

describe('the club card', () => {
  const teams = [{ id: 'NY', abbr: 'NY', city: 'New York', name: 'Heights' }, { id: 'LA', abbr: 'LA', city: 'Los Angeles', name: 'Queens' }] as WpblTeam[]
  const games = [game('old', '2025-08-01'), game('g1', '2026-08-01'), game('semi', '2026-09-12', { game_type: 'semifinal', counts_in_standings: false })]
  const board = { qual: { active: false, teamGames: 0, minPa: 0, minOuts: 0, minG: 0 }, columns: { hitting: HIT_COLS, pitching: [], overall: [] } } as unknown as WpblBoard

  it('ranks the season’s regular-season totals and marks the club asked about', async () => {
    lines.batting = [bat('old', 'LA', 9), bat('g1', 'NY', 1), bat('g1', 'LA', 2), bat('semi', 'NY', 5)]
    const ask = boardLinkAsk('/wpbl/stats?board=teams&side=hitting&sort=hr')!
    const card = (await wpblTeamCard(ask, board, { teams, games, season: 2026 }, t => ({ fallbackText: t.abbr }), 'NY'))!
    expect(card.table!.rows.map(r => [r.place, r.value, !!r.mark])).toEqual([['1', '2', false], ['2', '1', true]])
  })
})
