// ─── Stored player seasons: the same board, whichever way it was built ─────────
//
// The Stats tab and the search box read `wpbl_player_seasons` when it is current and the lines and
// plays when it is not, and promise the reader cannot tell which. Nothing on screen would catch a
// difference: a wrong leader still renders and still looks plausible. So this builds both from the
// same real season (the layout sweep's recorded snapshot, which holds the whole 2026 league) and
// requires every cell of every column, and the leader of every ranking, to come out identical,
// after a JSON round trip, which is what a row goes through on its way to the database and back.

import { describe, expect, it, vi } from 'vitest'
import { gunzipSync } from 'node:zlib'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const api = vi.hoisted(() => ({
  fetchWpblPlayerSeasons: vi.fn(),
  fetchWpblAllLines: vi.fn(),
  fetchWpblAllRunValuePlays: vi.fn(),
  fetchWpblRunEnvironment: vi.fn(),
}))
vi.mock('../api', () => api)

import { cleanSchedule } from '../gameOver'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { withDetails, type DetailRow } from '../playDetails'
import { playCountsBy, withPlayCounts } from '../derive/playCounts'
import { aggregatePitchCodes } from '../derive/pitches'
import { currentSeason, gamesInSeason, inSeason, type SeasonScope } from '../season'
import { aggregateBatting, aggregatePitching, seasonClubs, type EraBasis } from '../stats'
import { leagueLine } from '../statColumns'
import { buildPositionIndex } from '../positions'
import {
  buildPlayerSeasonRows, playerSeasonsCurrent, storedSeasonClubs, storedTeamWar, viewPlayerSeasons, LEAGUE_ROW, PLAYER_SEASONS_VERSION,
  type WpblPlayerSeasonRow,
} from '../derive/playerSeasons'
import { buildWpblBoard, loadWpblBoard, storedWpblBoard, wpblLeaderPeek, wpblLeaderTop, wpblPlayerAnswer, type WpblBoard } from '../searchAnswers'
import type { RankSide } from '../../league/finderParse'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay, WpblTeam } from '../types'

// The snapshot: one response per file, keyed by the request.
const FIXTURES = join(__dirname, '../../../scripts/fixtures/layout-sweep')
const responses = readdirSync(FIXTURES).filter(f => f.endsWith('.json.gz')).map(f =>
  JSON.parse(gunzipSync(readFileSync(join(FIXTURES, f))).toString('utf8')) as { key: string; text: string })
function read<T>(test: (key: string) => boolean): T[] {
  const pages = responses.filter(r => test(r.key))
    .sort((a, b) => Number(/offset=(\d+)/.exec(a.key)?.[1] ?? 0) - Number(/offset=(\d+)/.exec(b.key)?.[1] ?? 0))
  if (pages.length === 0) throw new Error('fixture missing')
  return pages.flatMap(p => JSON.parse(p.text) as T[])
}
const rest = (path: string) => (key: string) => key.startsWith(`GET supabase/rest/v1/${path}`)

const schedule = cleanSchedule(read<WpblGame>(k => k.trim() === 'GET supabase/rest/v1/wpbl_games?select=*&order=game_date.asc'))
const players = read<WpblPlayer>(k => k.trim() === 'GET supabase/rest/v1/wpbl_players?select=*')
const teams = read<WpblTeam>(rest('wpbl_teams?select=*&order=sort_order.asc'))
const lines = {
  batting: read<WpblBattingLine>(rest('wpbl_batting_lines?select=id%2Cgame_id%2Cplayer_id%2Cteam_id%2Cbatting_order')),
  pitching: read<WpblPitchingLine>(rest('wpbl_pitching_lines?select=id%2Cgame_id%2Cplayer_id%2Cteam_id%2Couts%2Cbf')),
}
// Paged since Dec 2, 2026, so the read is the ordered one.
const corrections = read<WpblPlayCorrection>(rest('wpbl_play_corrections?select=game_id%2Csequence%2Cfield%2Cnew_value%2Csource&order='))
// RetroWPBL's details, the season's read (the snapshot is one season).
const details = read<DetailRow>(rest('wpbl_play_details?select='))
// Every season's log, as the job reads it, with the details laid on as both paths lay them.
const plays = withDetails(applyPlayCorrections(
  read<WpblRunValuePlay>(k => rest('wpbl_game_plays?select=game_id%2Csequence%2Cinning')(k) && !k.includes('inner')), corrections), details)
const season = currentSeason(schedule)!

const STAMP = 'fixture'
function stored(stamp = STAMP): WpblPlayerSeasonRow[] {
  const rows = buildPlayerSeasonRows({ season, schedule, lines, plays, players, stamp })
  // Through JSON, as the rows reach the database and come back.
  return JSON.parse(JSON.stringify(rows.map(r => ({ ...r, season_rows: rows.length }))))
}
const rows = stored()
const view = viewPlayerSeasons(rows, players)

const fmtEra = (v: number | null) => (v == null ? '—' : v.toFixed(2))
const base = { season, schedule, players, teams, fmtEra, eraBasis: 7 as EraBasis }
const fromLines = buildWpblBoard({ ...base, lines, env: null, plays })
const fromStore = storedWpblBoard(base, view)

const SIDES: RankSide[] = ['hitting', 'pitching', 'overall']
const ids = (b: WpblBoard, side: RankSide) =>
  [...(side === 'hitting' ? b.batting : side === 'pitching' ? b.pitching : b.value ?? new Map())].map(([id]) => id).sort()

describe('the snapshot', () => {
  it('is a whole season, so the comparison below means something', () => {
    expect(season).toBe(2026)
    expect(inSeason(lines.batting, schedule, season).length).toBeGreaterThan(900)
    expect(inSeason(plays, schedule, season).length).toBeGreaterThan(3000)
    expect(corrections.length).toBeGreaterThan(0)
    // Nearly every plate appearance has RetroWPBL's details, so the GB% cells compared below are
    // real shares, not two matching dashes.
    expect(plays.filter(p => p.details?.battedBall).length).toBeGreaterThan(2000)
  })
})

describe('stored player seasons', () => {
  it('hold the same players on every side', () => {
    for (const side of SIDES) expect(ids(fromStore, side)).toEqual(ids(fromLines, side))
    expect(ids(fromStore, 'overall').length).toBeGreaterThan(60)
  })

  it('print every cell of every column identically, OPS+, wRC+, FIP and WAR included', () => {
    for (const side of SIDES) {
      const a = fromLines.columns[side], b = fromStore.columns[side]
      expect(b.map(c => c.key)).toEqual(a.map(c => c.key))
      const totals = (board: WpblBoard, id: string) =>
        (side === 'hitting' ? board.batting : side === 'pitching' ? board.pitching : board.value!).get(id)!
      for (const id of ids(fromLines, side)) {
        a.forEach((col, i) => {
          const x = totals(fromLines, id), y = totals(fromStore, id)
          expect([col.key, id, b[i].value(y)]).toEqual([col.key, id, col.value(x)])
          if (col.display) expect([col.key, id, b[i].display!(y)]).toEqual([col.key, id, col.display(x)])
        })
      }
    }
    // The weighted columns are real numbers here, not two matching dashes; so are the batted balls.
    const wrc = fromStore.columns.hitting.find(c => c.key === 'wrcPlus')!
    expect([...fromStore.batting.values()].some(t => wrc.value(t) != null)).toBe(true)
    const gb = fromStore.columns.pitching.find(c => c.key === 'gbPct')!
    expect([...fromStore.pitching.values()].some(t => gb.value(t) != null)).toBe(true)
    // And the pitch mix: P/PA, Swing%, Whiff% and CSW% are real on both paths.
    for (const [side, key] of [['hitting', 'pPerPa'], ['hitting', 'whiffPct'], ['pitching', 'cswPct']] as const) {
      const col = fromStore.columns[side].find(c => c.key === key)!
      expect([...(side === 'hitting' ? fromStore.batting : fromStore.pitching).values()].some(t => col.value(t) != null), key).toBe(true)
    }
  })

  it('name the same leader for every ranking, in both directions', () => {
    for (const side of SIDES) {
      for (const col of fromLines.columns[side]) {
        for (const dir of [null, 'asc', 'desc'] as const) {
          const ask = { side, sort: col.key, dir, season: null, career: false }
          expect([side, col.key, dir, wpblLeaderPeek(ask, players, fromStore)])
            .toEqual([side, col.key, dir, wpblLeaderPeek(ask, players, fromLines)])
        }
      }
    }
    expect(wpblLeaderPeek({ side: 'overall', sort: 'war', dir: null, season: null, career: false }, players, fromStore)?.name).toBeTruthy()
  })

  it("answer a stat beside a name the same way", () => {
    for (const p of players) {
      for (const columns of [{ hitting: 'wrcPlus' }, { pitching: 'fip' }, { overall: 'war' }, { hitting: 'so', pitching: 'so' }]) {
        const ask = { columns, lean: null, season: null }
        expect(wpblPlayerAnswer(p, ask, fromStore)).toBe(wpblPlayerAnswer(p, ask, fromLines))
      }
    }
  })

  it('carry the Stats tab\'s three slices, its league line and its position labels', () => {
    const games = gamesInSeason(schedule, season)
    const cut = { batting: inSeason(lines.batting, schedule, season), pitching: inSeason(lines.pitching, schedule, season) }
    const byId = <T extends { player: WpblPlayer; totals: unknown }>(xs: T[]) =>
      Object.fromEntries(xs.map(x => [x.player.id, x.totals]))
    for (const scope of ['regular', 'postseason', 'all'] as SeasonScope[]) {
      // The lines' totals with the plays' counts on, as StatsView builds them on the lines path.
      const c = playCountsBy(inSeason(plays, schedule, season), games, scope)
      expect(byId(view.batting(scope))).toEqual(byId(aggregateBatting(players, cut.batting, games, scope)
        .map(s => ({ ...s, totals: withPlayCounts(s.totals, c, 'batting', s.player.id) }))))
      expect(byId(view.pitching(scope))).toEqual(byId(aggregatePitching(players, cut.pitching, games, scope)
        .map(s => ({ ...s, totals: withPlayCounts(s.totals, c, 'pitching', s.player.id) }))))
      const l = leagueLine(cut.batting, cut.pitching, games, scope)
      expect(view.league(scope)).toEqual({
        batting: withPlayCounts(l.batting, c, 'batting', null),
        pitching: withPlayCounts(l.pitching, c, 'pitching', null),
      })
    }
    expect(view.batting('postseason').length).toBeGreaterThan(0)
    expect(view.positions).toEqual(buildPositionIndex(cut.batting, games))
  })
})

// The table's Whiff% and the Pitch by pitch board's are one division of the same integers.
describe('the pitch mix', () => {
  it('matches the Pitch by pitch board for every player with a sequence', () => {
    const games = gamesInSeason(schedule, season)
    const board = aggregatePitchCodes(inSeason(plays, schedule, season), players, games, 'regular')
    const bat = new Map(view.batting('regular').map(s => [s.player.id, s.totals]))
    const pit = new Map(view.pitching('regular').map(s => [s.player.id, s.totals]))
    let checked = 0
    for (const p of board.batters) {
      const t = p.player && bat.get(p.player.id)
      if (!t) continue
      expect([p.name, t.whiffPct, t.swingPct]).toEqual([p.name, p.whiffPct, p.swingPct])
      expect(t.pPerPa).toBeCloseTo(p.pitches / p.pa, 12)
      checked++
    }
    for (const p of board.pitchers) {
      const t = p.player && pit.get(p.player.id)
      if (!t) continue
      expect([p.name, t.whiffPct]).toEqual([p.name, p.whiffPct])
      checked++
    }
    expect(checked).toBeGreaterThan(100)
  })
})

// IR on Pitching and IR on Overall are the same walk of the same plays (derive/inherited.ts).
describe('inherited runners', () => {
  it('match the Overall side for every pitcher, and are real', () => {
    const overall = new Map(view.value('regular').map(v => [v.player.id, v.totals]))
    let inherited = 0
    for (const s of view.pitching('regular')) {
      const o = overall.get(s.player.id)
      expect([s.player.name, s.totals.ir]).toEqual([s.player.name, o?.ir ?? 0])
      expect([s.player.name, s.totals.irsPct]).toEqual([s.player.name, o?.ir ? (o.irs ?? 0) / o.ir : null])
      inherited += s.totals.ir ?? 0
    }
    expect(inherited).toBeGreaterThan(50)
  })
})

describe('team WAR', () => {
  // Each team's WAR is its players' WAR filed by where they played, so the four must add back to
  // the league's whole: a player dropped or counted twice would show here and nowhere on screen.
  it.each(['regular', 'postseason'] as const)('adds up to every player\'s WAR, %s', scope => {
    const teamWar = storedTeamWar(rows, scope)!
    expect([...teamWar.keys()].sort()).toEqual(teams.map(t => t.id).sort())
    const byTeams = [...teamWar.values()].reduce((s, t) => s + t.bat + t.pit, 0)
    const byPlayers = view.value(scope).reduce((s, p) => s + p.totals.batWar + p.totals.pitWar, 0)
    expect(byTeams).toBeCloseTo(byPlayers, 6)
  })
  it('reads Both as the two slices added', () => {
    const reg = storedTeamWar(rows, 'regular')!, post = storedTeamWar(rows, 'postseason')!
    for (const [id, t] of view.teamWar('all')) {
      expect(t.bat).toBeCloseTo(reg.get(id)!.bat + (post.get(id)?.bat ?? 0), 9)
      expect(t.pit).toBeCloseTo(reg.get(id)!.pit + (post.get(id)?.pit ?? 0), 9)
    }
  })
})

describe('whether the rows are current', () => {
  it('trusts rows written against the stamp the database reports', () => {
    expect(playerSeasonsCurrent(rows, STAMP)).toBe(true)
  })

  it('refuses a stamp that has moved, which a drift repair or a play correction does', () => {
    expect(playerSeasonsCurrent(rows, 'after a correction')).toBe(false)
    expect(playerSeasonsCurrent(rows, null)).toBe(false)
  })

  it('refuses rows from another version, a short read, and a season half rewritten', () => {
    expect(playerSeasonsCurrent(rows.map(r => ({ ...r, version: PLAYER_SEASONS_VERSION + 1 })), STAMP)).toBe(false)
    expect(playerSeasonsCurrent(rows.slice(0, -1), STAMP)).toBe(false)
    expect(playerSeasonsCurrent(rows.filter(r => r.player_id !== LEAGUE_ROW), STAMP)).toBe(false)
    expect(playerSeasonsCurrent(rows.map((r, i) => (i === 3 ? { ...r, stamp: 'older' } : r)), STAMP)).toBe(false)
    expect(playerSeasonsCurrent([], STAMP)).toBe(false)
  })
})

describe('the search board', () => {
  it('reads nothing else when the stored rows are current', async () => {
    vi.clearAllMocks()
    api.fetchWpblPlayerSeasons.mockResolvedValue({ rows, current: true })
    const board = await loadWpblBoard(base, { weights: true, plays: true })
    expect(api.fetchWpblAllLines).not.toHaveBeenCalled()
    expect(api.fetchWpblAllRunValuePlays).not.toHaveBeenCalled()
    expect(wpblLeaderPeek({ side: 'overall', sort: 'war', dir: null, season: null, career: false }, players, board))
      .toEqual(wpblLeaderPeek({ side: 'overall', sort: 'war', dir: null, season: null, career: false }, players, fromLines))
  })

  it('falls back to the lines and the play log when they are stale, and agrees anyway', async () => {
    vi.clearAllMocks()
    api.fetchWpblPlayerSeasons.mockResolvedValue({ rows: stored('older'), current: false })
    api.fetchWpblAllLines.mockResolvedValue(lines)
    api.fetchWpblRunEnvironment.mockResolvedValue(null)
    api.fetchWpblAllRunValuePlays.mockResolvedValue(inSeason(plays, schedule, season))
    const board = await loadWpblBoard(base, { weights: true, plays: true })
    expect(api.fetchWpblAllLines).toHaveBeenCalled()
    expect(api.fetchWpblAllRunValuePlays).toHaveBeenCalledWith(season)
    for (const [side, sort] of [['hitting', 'wrcPlus'], ['hitting', 'opsPlus'], ['pitching', 'fip'], ['overall', 'war']] as const) {
      expect(wpblLeaderPeek({ side, sort, dir: null, season: null, career: false }, players, board)).toEqual(wpblLeaderPeek({ side, sort, dir: null, season: null, career: false }, players, fromStore))
    }
  })

  it('answers a career of one season from that season\'s rows', async () => {
    vi.clearAllMocks()
    api.fetchWpblPlayerSeasons.mockResolvedValue({ rows, current: true })
    const board = await loadWpblBoard({ ...base, season: null }, { weights: false, plays: true })
    expect(api.fetchWpblPlayerSeasons).toHaveBeenCalledWith(season)
    expect(api.fetchWpblAllLines).not.toHaveBeenCalled()
    expect(board.span).toBe('career')
  })
})

// The season's teams ride on the league row, since the boards that read stored rows never read the
// lines. Both paths must name the same team for every player, or a board's team chip would hold
// different players depending on whether the hourly job had run.
describe('the season teams', () => {
  it('stores the team the lines give each player', () => {
    const fromLinesClubs = seasonClubs(
      inSeason(lines.batting, schedule, season), inSeason(lines.pitching, schedule, season), players)
    expect(fromLinesClubs.size).toBeGreaterThan(0)
    expect(storedSeasonClubs(rows)).toEqual(fromLinesClubs)
    expect(view.clubs).toEqual(fromLinesClubs)
  })
})

// A team's ranking is the team's players THAT SEASON. The roster's `team_id` is where a player is
// now, so filtering on it put an offseason trade's whole 2026 on the new team's ranking (Dec 7, 2026),
// while the Stats board the row links to (`team=`, through `seasonClubs`) still listed it under the old.
describe("a team's ranking", () => {
  it('reads the same season teams from the lines and from the stored rows', () => {
    expect(Object.fromEntries(fromStore.clubs)).toEqual(Object.fromEntries(fromLines.clubs))
  })

  it("lists a player under the team they played for that season, not the roster's", () => {
    // An offseason move, made here: a regular from the season moved on the roster to another team.
    const hitter = [...fromLines.batting.keys()].map(id => players.find(p => p.id === id)!).find(p => p && fromLines.clubs.get(p.id))!
    const then = fromLines.clubs.get(hitter.id)!
    const now = teams.find(t => t.id !== then)!.id
    const roster = players.map(p => (p.id === hitter.id ? { ...p, team_id: now } : p))
    const ask = (teamId: string) => ({ side: 'hitting' as const, sort: 'pa', dir: null, season, career: false, teamId })
    for (const b of [fromLines, fromStore]) {
      const listed = (teamId: string) => wpblLeaderTop(ask(teamId), roster, b, 100)?.rows.some(r => r.id === hitter.id) ?? false
      expect(listed(then)).toBe(true)
      expect(listed(now)).toBe(false)
    }
  })
})
