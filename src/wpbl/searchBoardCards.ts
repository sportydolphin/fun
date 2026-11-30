// The search box's preview cards for a row that opens a stats board other than through a ranking's
// own ask: a club ranking ("most runs by a team", "SF team ERA") opens the Teams board, and a
// position ranking ("best catchers", "most hr by a shortstop") the Players board with `pos=`. Read
// off the row's link, the way the Find card is, so the card is the board the click opens.

import { matchesPositionFilter, parsePositionFilter, positionFilterDef } from '../league/positionFilter'
import { fetchWpblAllLines } from './api'
import { wpblFullName } from './constants'
import { displayPositionFromIndex, type buildPositionIndex } from './positions'
import { seasonCut, seasonGames } from './season'
import { HIT_COLS, PIT_COLS, type Col } from './statColumns'
import { defaultSort, type Totals } from './stats/axes'
import { TEAM_RECORD_COLS } from './stats/columns'
import { buildRows } from './stats/rows'
import { wpblLeaderTop, type WpblBoard } from './searchAnswers'
import type { LeaderAsk, SearchPreview, SearchResultAvatar } from '../mlb/state/SearchBridgeContext'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

/** What a Players or Teams board link asks: the board, the side, the sort and its direction, the
 *  year, and the position. Null for any other link, or a side these cards do not draw. */
export interface BoardLinkAsk {
  board: 'players' | 'teams'
  side: 'hitting' | 'pitching'
  sort: string
  asc: boolean
  season: number | null
  pos: ReturnType<typeof parsePositionFilter>
}

export function boardLinkAsk(href: string): BoardLinkAsk | null {
  const url = new URL(href, 'https://sportydolphin.fun')
  if (url.pathname.replace(/\/+$/, '') !== '/wpbl/stats') return null
  const p = url.searchParams
  const board = p.get('board')
  if (board !== 'players' && board !== 'teams') return null
  const side = p.get('side')
  if (side !== 'hitting' && side !== 'pitching') return null
  // The board's own default when the link names no sort ("best catchers"), and its own direction for
  // the column unless the link turns it.
  const sorted = defaultSort(side, p.get('sort') ?? undefined)
  const dir = p.get('dir')
  const year = Number(p.get('season'))
  return {
    board, side, sort: sorted.key,
    asc: dir === 'asc' ? true : dir === 'desc' ? false : sorted.asc,
    season: Number.isInteger(year) && year > 0 ? year : null,
    pos: parsePositionFilter(p.get('pos')),
  }
}

type Avatar = (player: WpblPlayer) => SearchResultAvatar | undefined

/** A position ranking: the Players board's top five among that position, as the board filters it. */
export function wpblPositionCard(ask: BoardLinkAsk, board: WpblBoard, players: WpblPlayer[],
  positionIndex: ReturnType<typeof buildPositionIndex>, teams: WpblTeam[], avatar: Avatar): SearchPreview | null {
  const pos = ask.pos
  const leader: LeaderAsk = { side: ask.side, sort: ask.sort, dir: ask.asc ? 'asc' : 'desc', season: ask.season, career: false }
  const top = wpblLeaderTop(leader, players, board, 5, pos
    ? (p, t) => matchesPositionFilter(pos, displayPositionFromIndex(p, positionIndex).label, ask.side === 'pitching' ? t as { g: number; gs: number } : null)
    : undefined)
  if (!top) return null
  const byId = new Map(players.map(p => [p.id, p]))
  return {
    lines: [], facts: [],
    table: {
      lead: '#', name: pos ? positionFilterDef(pos).label : 'Player', column: top.column,
      rows: top.rows.map(r => {
        const p = byId.get(r.id)
        return { place: r.place, title: r.name, value: r.value, subtitle: p?.team_id ? teams.find(t => t.id === p.team_id)?.abbr : undefined, avatar: p ? avatar(p) : undefined }
      }),
    },
  }
}

/**
 * A club ranking: every club, ranked on the column as the Teams board ranks them. Built by the
 * board's own `buildRows`, so a club's figure (its games, its record, every sum scoped to the
 * regular season) is the board's by construction. `mark` is the club the question named.
 */
export async function wpblTeamCard(ask: BoardLinkAsk, board: WpblBoard, ctx: { teams: WpblTeam[]; games: WpblGame[]; season: number },
  logo: (team: WpblTeam) => SearchResultAvatar, mark: string | null): Promise<SearchPreview | null> {
  const sideCols = (ask.side === 'hitting' ? HIT_COLS : PIT_COLS) as Col<Totals>[]
  // The board's own columns where the search board built them (the league-relative ones need the
  // season's league line), else the plain ones.
  const built = board.columns[ask.side].find(c => c.key === ask.sort) as Col<Totals> | undefined
  const col = built ?? [...TEAM_RECORD_COLS as Col<Totals>[], ...sideCols].find(c => c.key === ask.sort)
  if (!col) return null
  const all = await fetchWpblAllLines()
  const games = seasonGames(ctx.games, ctx.season)
  // Cut against the WHOLE schedule (src/wpbl/CLAUDE.md), then the board reads only this season.
  const lines = { batting: seasonCut(all.batting, ctx.games, ctx.season), pitching: seasonCut(all.pitching, ctx.games, ctx.season) }
  const lobByGameTeam = new Map<string, number>()
  for (const g of games) {
    if (g.home_lob != null) lobByGameTeam.set(`${g.id}|${g.home_team_id}`, g.home_lob)
    if (g.away_lob != null) lobByGameTeam.set(`${g.id}|${g.away_team_id}`, g.away_lob)
  }
  const noop = () => {}
  const rows = buildRows({
    mode: 'teams', side: ask.side, players: [], lines, fielding: null, valueSeasons: null, batSeasons: [], pitSeasons: [],
    teams: ctx.teams, teamById: new Map(ctx.teams.map(t => [t.id, t])), teamId: null, qualified: false, qual: board.qual,
    activeCol: col, sortAsc: ask.asc, onOpenPlayer: noop, playerLink: (() => ({})) as never, lobByGameTeam, games, scope: 'regular',
    positionIndex: new Map() as never, pos: null, teamDp: null, armCs: null,
  })
  const shown = rows.map(r => ({ r, v: col.display ? col.display(r.totals) : String(col.value(r.totals) ?? '—') }))
  return {
    lines: [], facts: [],
    table: {
      lead: '#', name: 'Club', column: col.label,
      rows: shown.map(({ r, v }) => {
        const first = shown.findIndex(x => x.v === v)
        const tied = shown.filter(x => x.v === v).length > 1
        return {
          place: `${tied ? 'T-' : ''}${first + 1}`, title: r.team ? wpblFullName(r.team) : r.label, value: v,
          avatar: r.team ? logo(r.team) : undefined, mark: !!mark && r.team?.id === mark,
        }
      }),
    },
  }
}
