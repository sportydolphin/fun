import { describe, it, expect } from 'vitest'
import {
  NO_SCORES_FILTER, filterPostRows, filterScoresGames, readScoresFilter, scoresMonths, scoresSearch,
} from '../derive/scoresFilter'
import type { PostseasonScheduleRow } from '../derive/bracket'
import type { WpblGame } from '../types'

const game = (id: string, over: Partial<WpblGame> = {}): WpblGame => ({
  id, game_date: '2026-08-01', start_time: '6:30 PM', home_team_id: 'SF', away_team_id: 'LA',
  venue: null, status: 'final', home_score: 5, away_score: 2, innings: 7, notes: null,
  created_at: '', updated_at: '', game_type: 'regular', counts_in_standings: true, ...over,
})
const GAMES = [
  game('a'),
  game('b', { game_date: '2026-09-02', home_team_id: 'BOS', away_team_id: 'SF' }),
  game('c', { game_date: '2026-09-20', home_team_id: 'LA', away_team_id: 'NY', counts_in_standings: false }),
]
const ids = (games: WpblGame[]) => games.map(g => g.id)
const row = (id: string, first: string | null, second: string | null) =>
  ({ id, date: '2026-09-21', first: { team: first && { id: first } }, second: { team: second && { id: second } } }) as unknown as PostseasonScheduleRow

describe('scores filter address', () => {
  it('round trips, writes nothing by default and keeps other parameters', () => {
    const f = { team: 'bos', month: '2026-08', stage: 'postseason' as const }
    expect(readScoresFilter(scoresSearch('', f))).toEqual(f)
    expect(scoresSearch('?team=bos&x=1', NO_SCORES_FILTER)).toBe('?x=1')
    expect(scoresSearch('', NO_SCORES_FILTER)).toBe('')
  })
  it('falls back to every game on values it does not know', () => {
    expect(readScoresFilter('?month=2026-13&games=spring')).toEqual(NO_SCORES_FILTER)
  })
})

describe('scores filters', () => {
  it('keeps a team home or away', () => {
    expect(ids(filterScoresGames(GAMES, NO_SCORES_FILTER, 'SF'))).toEqual(['a', 'b'])
  })
  it('splits the regular season from the playoffs', () => {
    expect(ids(filterScoresGames(GAMES, { ...NO_SCORES_FILTER, stage: 'regular' }, null))).toEqual(['a', 'b'])
    expect(ids(filterScoresGames(GAMES, { ...NO_SCORES_FILTER, stage: 'postseason' }, null))).toEqual(['c'])
  })
  it('combines', () => {
    expect(ids(filterScoresGames(GAMES, { team: 'la', month: '2026-09', stage: 'all' }, 'LA'))).toEqual(['c'])
  })
  it('lists the months games fall in, published playoff dates included', () => {
    expect(scoresMonths([GAMES[2], GAMES[0]], [{ date: '2026-10-01' }])).toEqual(['2026-08', '2026-09', '2026-10'])
  })
  it('leaves an unseeded playoff game out of a team list', () => {
    const rows = [row('x', 'SF', 'NY'), row('y', null, null)]
    expect(filterPostRows(rows, NO_SCORES_FILTER, 'SF').map(r => r.id)).toEqual(['x'])
    expect(filterPostRows(rows, NO_SCORES_FILTER, null)).toHaveLength(2)
    expect(filterPostRows(rows, { ...NO_SCORES_FILTER, stage: 'regular' }, null)).toHaveLength(0)
  })
})
