import { describe, it, expect, vi } from 'vitest'
import type { WpblBattingLine, WpblGame, WpblTeam } from '../types'
import type { WpblBoard } from '../searchAnswers'

// The search box's cards for a team ranking and a position ranking (Nov 30, 2026), read off the
// board link the row opens. The team card is the Teams board's own rows (`buildRows`), so it is
// pinned here on one season of a schedule that holds two, and on a playoff game it must leave out.

const lines: { batting: WpblBattingLine[]; pitching: never[] } = { batting: [], pitching: [] }
vi.mock('../api', () => ({ fetchWpblAllLines: async () => lines }))

const { boardLinkAsk, wpblTeamCard, wpblTeamPerGame } = await import('../searchBoardCards')
const { HIT_COLS, PIT_COLS } = await import('../statColumns')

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

describe('the team card', () => {
  const teams = [{ id: 'NY', abbr: 'NY', city: 'New York', name: 'Heights' }, { id: 'LA', abbr: 'LA', city: 'Los Angeles', name: 'Queens' }] as WpblTeam[]
  const games = [game('old', '2025-08-01'), game('g1', '2026-08-01'), game('semi', '2026-09-12', { game_type: 'semifinal', counts_in_standings: false })]
  const board = { qual: { active: false, teamGames: 0, minPa: 0, minOuts: 0, minG: 0 }, columns: { hitting: HIT_COLS, pitching: [], overall: [] } } as unknown as WpblBoard

  it('ranks the season’s regular-season totals and marks the team asked about', async () => {
    lines.batting = [bat('old', 'LA', 9), bat('g1', 'NY', 1), bat('g1', 'LA', 2), bat('semi', 'NY', 5)]
    const ask = boardLinkAsk('/wpbl/stats?board=teams&side=hitting&sort=hr')!
    const card = (await wpblTeamCard(ask, board, { teams, games, season: 2026 }, t => ({ fallbackText: t.abbr }), 'NY'))!
    expect(card.table!.rows.map(r => [r.place, r.value, !!r.mark])).toEqual([['1', '2', false], ['2', '1', true]])
  })

  it('gives one team’s count per game over its own games, and its place among the teams', async () => {
    const two = [...games, game('g2', '2026-08-02')]
    lines.batting = [bat('old', 'LA', 9), bat('g1', 'NY', 1), bat('g1', 'LA', 2), bat('g2', 'NY', 2), bat('g2', 'LA', 0), bat('semi', 'NY', 5)]
    const rows = await wpblTeamPerGame({ side: 'hitting', column: 'hr', teamId: 'NY' }, board, { teams, games: two, season: 2026 })
    // NY: 3 HR over 2 regular-season games, the semifinal left out; LA: 2 over 2.
    expect(rows).toEqual([expect.objectContaining({
      title: 'New York Heights HR per game', detail: '1.50 · 1st of 2 · 2026',
      href: '/wpbl/stats?board=teams&side=hitting&sort=hr&season=2026',
    })])
    expect(await wpblTeamPerGame({ side: 'hitting', column: 'avg', teamId: 'NY' }, board, { teams, games: two, season: 2026 })).toEqual([])
  })

  it('ranks what a staff allowed fewest first, and names it as allowed', async () => {
    const pit = (game_id: string, team_id: string, r: number) => ({ id: `${game_id}-${team_id}-p`, game_id, player_id: `q-${team_id}`, team_id, outs: 21, bf: 30, r, er: r, h: 0, bb: 0, so: 5, hr: 0 })
    lines.batting = [bat('g1', 'NY', 0), bat('g1', 'LA', 0)]
    ;(lines as unknown as { pitching: unknown[] }).pitching = [pit('g1', 'NY', 2), pit('g1', 'LA', 6)]
    const pitBoard = { ...board, columns: { hitting: [], pitching: PIT_COLS, overall: [] } } as unknown as WpblBoard
    const rows = await wpblTeamPerGame({ side: 'pitching', column: 'r', teamId: 'NY' }, pitBoard, { teams, games, season: 2026 })
    expect(rows).toEqual([expect.objectContaining({ title: 'New York Heights R allowed per game', detail: '2.00 · 1st of 2 · 2026' })])
    ;(lines as unknown as { pitching: unknown[] }).pitching = []
  })
})
