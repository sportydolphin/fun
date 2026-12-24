import { countsInStandings } from '../season'
import type { WpblGame } from '../types'
import type { PostseasonScheduleRow } from './bracket'

// The Scores tab's three filters, apart from the view so they can be tested without drawing it.

export type ScoresStage = 'all' | 'regular' | 'postseason'

/** `team` is a lowercased abbreviation and `month` a YYYY-MM, as the address bar spells them. */
export interface ScoresFilter { team: string; month: string; stage: ScoresStage }

export const NO_SCORES_FILTER: ScoresFilter = { team: 'all', month: 'all', stage: 'all' }

/** Anything the address does not recognize reads as the default, so an old link still opens. */
export function readScoresFilter(search: string): ScoresFilter {
  const q = new URLSearchParams(search)
  const month = q.get('month') ?? '', stage = q.get('games')
  return {
    team: q.get('team')?.toLowerCase() || 'all',
    month: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : 'all',
    stage: stage === 'regular' || stage === 'postseason' ? stage : 'all',
  }
}

/** The query string for a filter, keeping parameters this page does not own. Only what differs from
 *  the default is written, so the plain page keeps a bare address. */
export function scoresSearch(search: string, f: ScoresFilter): string {
  const q = new URLSearchParams(search)
  const put = (key: string, v: string) => { if (v === 'all') q.delete(key); else q.set(key, v) }
  put('team', f.team); put('month', f.month); put('games', f.stage)
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Every month with a game in it, oldest first. */
export function scoresMonths(games: readonly Pick<WpblGame, 'game_date'>[], post: readonly Pick<PostseasonScheduleRow, 'date'>[]): string[] {
  return [...new Set([...games.map(g => g.game_date), ...post.map(r => r.date)].map(d => d.slice(0, 7)))].sort()
}

/** `teamId` is the filter's team resolved to its row, null for every team. */
export function filterScoresGames(games: WpblGame[], f: ScoresFilter, teamId: string | null): WpblGame[] {
  return games.filter(g =>
    (!teamId || g.home_team_id === teamId || g.away_team_id === teamId)
    && (f.month === 'all' || g.game_date.startsWith(f.month))
    && (f.stage === 'all' || countsInStandings(g) === (f.stage === 'regular')))
}

/** The published postseason games the feed has no row for yet. One whose seats are still seeds
 *  belongs to no team, so a team's list leaves it out rather than guess. */
export function filterPostRows(rows: PostseasonScheduleRow[], f: ScoresFilter, teamId: string | null): PostseasonScheduleRow[] {
  return rows.filter(r =>
    f.stage !== 'regular'
    && (!teamId || r.first.team?.id === teamId || r.second.team?.id === teamId)
    && (f.month === 'all' || r.date.startsWith(f.month)))
}
