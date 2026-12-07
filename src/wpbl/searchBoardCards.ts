// The search box's preview cards for a row that opens a stats board other than through a ranking's
// own ask: a team ranking ("most runs by a team", "SF team ERA") opens the Teams board, and a
// position ranking ("best catchers", "most hr by a shortstop") the Players board with `pos=`. Read
// off the row's link, the way the Find card is, so the card is the board the click opens.

import { ordinal } from '../league/firsts'
import { matchesPositionFilter, parsePositionFilter, positionFilterDef } from '../league/positionFilter'
import { fetchWpblAllLines } from './api'
import { wpblFullName } from './constants'
import { displayPositionFromIndex, type buildPositionIndex } from './positions'
import { seasonCut, seasonGames } from './season'
import { HIT_COLS, PIT_COLS, type Col } from './statColumns'
import { defaultSort, type Totals } from './stats/axes'
import { TEAM_RECORD_COLS } from './stats/columns'
import { buildRows } from './stats/rows'
import { RATE_COLUMNS, boardTeamOf, wpblLeaderTop, type WpblBoard } from './searchAnswers'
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
        // The team the player had that season, as the board the card opens labels them.
        const found = byId.get(r.id)
        const p = found && { ...found, team_id: boardTeamOf(board, found) }
        return { place: r.place, title: r.name, value: r.value, subtitle: p?.team_id ? teams.find(t => t.id === p.team_id)?.abbr : undefined, avatar: p ? avatar(p) : undefined }
      }),
    },
  }
}

/**
 * A team ranking: every team, ranked on the column as the Teams board ranks them. Built by the
 * board's own `buildRows`, so a team's figure (its games, its record, every sum scoped to the
 * regular season) is the board's by construction. `mark` is the team the question named.
 */
export async function wpblTeamCard(ask: BoardLinkAsk, board: WpblBoard, ctx: { teams: WpblTeam[]; games: WpblGame[]; season: number },
  logo: (team: WpblTeam) => SearchResultAvatar, mark: string | null): Promise<SearchPreview | null> {
  const col = teamColumn(board, ask.side, ask.sort)
  if (!col) return null
  const rows = await teamRows(ask.side, col, ask.asc, ctx, board, 'regular')
  const shown = rows.map(r => ({ r, v: col.display ? col.display(r.totals) : String(col.value(r.totals) ?? '—') }))
  return {
    lines: [], facts: [],
    table: {
      lead: '#', name: 'Team', column: col.label,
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

/** The board's own column where the search board built it (the league-relative ones need the
 *  season's league line), else the plain one. */
function teamColumn(board: WpblBoard, side: 'hitting' | 'pitching', key: string): Col<Totals> | undefined {
  const sideCols = (side === 'hitting' ? HIT_COLS : PIT_COLS) as Col<Totals>[]
  const built = board.columns[side].find(c => c.key === key) as Col<Totals> | undefined
  return built ?? [...TEAM_RECORD_COLS as Col<Totals>[], ...sideCols].find(c => c.key === key)
}

/**
 * "Hunters runs per game": the team's count over its own games, and where that places it among the
 * teams. Off the Teams board's own rows (`teamRows`), so the count and G are the board's, scoped the
 * board's way. A rate has no per-game form and offers nothing, as the league's figure does not.
 */
export async function wpblTeamPerGame(ask: { side: 'hitting' | 'pitching'; column: string; teamId: string; post?: boolean },
  board: WpblBoard, ctx: { teams: WpblTeam[]; games: WpblGame[]; season: number }): Promise<{ key: string; title: string; detail: string; href: string }[]> {
  const col = teamColumn(board, ask.side, ask.column)
  if (!col || RATE_COLUMNS.has(col.key)) return []
  const rows = await teamRows(ask.side, col, false, ctx, board, ask.post ? 'postseason' : 'regular')
  const per = rows.map(r => {
    const v = col.value(r.totals)
    const g = (r.totals as { g?: number }).g ?? 0
    return { id: r.team?.id, name: r.team ? wpblFullName(r.team) : r.label, pg: v == null || g === 0 ? null : v / g }
  }).filter(r => r.pg != null)
  const mine = per.find(r => r.id === ask.teamId)
  if (!mine || mine.pg == null) return []
  // First is the best: most of a hitting count, and fewest of what a staff allows. The pitching
  // board's count columns carry no direction (it sorts most first), so it is said here: everything
  // a staff gives up reads lower-better, its own strikeouts and wins do not.
  const asc = ask.side === 'pitching' ? !STAFF_GAINS.has(col.key) : defaultSort(ask.side, col.key).asc
  const better = (a: number, b: number) => (asc ? a < b : a > b)
  const shown = (n: number) => n.toFixed(2)
  const place = 1 + per.filter(r => better(r.pg!, mine.pg!) && shown(r.pg!) !== shown(mine.pg!)).length
  const tied = per.filter(r => shown(r.pg!) === shown(mine.pg!)).length > 1
  const params = new URLSearchParams({ board: 'teams', side: ask.side, sort: col.key, season: String(ctx.season) })
  if (ask.post) params.set('games', 'post')
  return [{
    key: `team-pg-${ask.teamId}-${ask.side}-${col.key}-${ctx.season}${ask.post ? '-post' : ''}`,
    // A pitching count is one the staff allowed ("R allowed"), except its own ("staff SO").
    title: ask.side === 'pitching' ? `${mine.name} ${STAFF_GAINS.has(col.key) ? `staff ${col.label}` : `${col.label} allowed`} per game` : `${mine.name} ${col.label} per game`,
    detail: [shown(mine.pg), `${tied ? 'T-' : ''}${ordinal(place)} of ${per.length}`, ask.post ? `${ctx.season} postseason` : String(ctx.season)].join(' · '),
    href: `/wpbl/stats?${params}`,
  }]
}

/** A staff's own counts, more of which is better; every other pitching count is one it allowed. */
const STAFF_GAINS = new Set(['so', 'w', 'sv', 'cg', 'sho', 'ip', 'outs', 'g', 'gs', 'hld', 'pk'])

/** The Teams board's rows for one season and scope, built by the board's own `buildRows`. */
async function teamRows(side: 'hitting' | 'pitching', col: Col<Totals>, asc: boolean, ctx: { teams: WpblTeam[]; games: WpblGame[]; season: number },
  board: WpblBoard, scope: 'regular' | 'postseason') {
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
  return buildRows({
    mode: 'teams', side, players: [], lines, fielding: null, valueSeasons: null, batSeasons: [], pitSeasons: [],
    teams: ctx.teams, teamById: new Map(ctx.teams.map(t => [t.id, t])), teamId: null, qualified: false, qual: board.qual,
    activeCol: col, sortAsc: asc, onOpenPlayer: noop, playerLink: (() => ({})) as never, lobByGameTeam, games, scope,
    positionIndex: new Map() as never, pos: null, teamDp: null, armCs: null,
  })
}
