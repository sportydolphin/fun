// ─── The search box's answers: a stat beside a name, and who leads a ranking ──
//
// "Whitmore avg" answers in the player row's subtitle and "most hr" names the leader in the ranking
// row. Both promise to agree with the stats table a tap away, which is the thing nothing else would
// catch: a wrong leader still renders, still looks plausible, and contradicts the board it links to.
// So the WPBL half is pinned on the table's own rules (the year cut, the qualifying bar on every
// sort but Overall's, ties to the bigger sample) and the MLB half on its (the bar on rates only, a
// traded player's whole-season line, the advanced figures from the table's own reads).

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../mlb/api', async importOriginal => {
  const actual = await importOriginal<typeof import('../mlb/api')>()
  return { ...actual, fetchLeaderboardData: vi.fn(), fetchAllTimeLeaderboardData: vi.fn() }
})
vi.mock('../mlb/apiSeasonStats', async importOriginal => {
  const actual = await importOriginal<typeof import('../mlb/apiSeasonStats')>()
  return { ...actual, fetchSeasonSabermetrics: vi.fn(), fetchParkFactors: vi.fn() }
})

import CommandPalette from '../CommandPalette'
import { nameWords, typedStat } from '../league/finderParse'
import { leaderSuggestions, peekText } from '../finderSearch'
import { getRecentQuestions } from '../lib/recentQuestions'
import { boardNeeds, buildWpblBoard, wpblLeaderPeek, wpblLeaderTop, wpblLeagueAnswers, wpblPlayerAnswer, wpblPlayerLine, wpblPlayerSeries, type WpblBoard, type WpblLines } from '../wpbl/searchAnswers'
import { mlbLeaderPeek, mlbPlayerAnswer } from '../mlb/searchAnswers'
import { fetchAllTimeLeaderboardData, fetchLeaderboardData } from '../mlb/api'
import { fetchParkFactors, fetchSeasonSabermetrics } from '../mlb/apiSeasonStats'
import type { WpblValueTotals } from '../wpbl/derive/playerValue'
import type { SearchBridgeState, SearchResultRow } from '../mlb/state/SearchBridgeContext'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay, WpblTeam } from '../wpbl/types'

describe('typedStat', () => {
  it('reads one stat beside a name', () => {
    expect(typedStat('whitmore avg')).toEqual({ hitting: 'avg' })
    expect(typedStat('ibarra strikeouts 2026')).toMatchObject({ hitting: 'so', pitching: 'so', lean: 'pitching' })
  })

  it('reads nothing without a name, without a stat, or with two stats', () => {
    expect(typedStat('avg')).toBeNull()
    expect(typedStat('whitmore')).toBeNull()
    expect(typedStat('whitmore 2026')).toBeNull()
    expect(typedStat('whitmore hr rbi')).toBeNull()
  })
})

describe('the season figures (OPS+, wRC+, FIP, WAR)', () => {
  it('ranks them under their own names, on the column each table sorts', () => {
    expect(leaderSuggestions('wpbl', 'highest wrc+')[0]).toMatchObject({
      title: 'Highest wRC+', href: '/wpbl/stats?board=players&side=hitting&sort=wrcPlus&dir=desc',
    })
    expect(leaderSuggestions('mlb', 'lowest fip')[0]).toMatchObject({ title: 'Lowest FIP', href: '/mlb/stats?lb=pitching&sort=fip&dir=asc' })
    expect(leaderSuggestions('wpbl', 'best era+')[0]).toMatchObject({ title: 'Highest ERA+', ask: { side: 'pitching', sort: 'eraPlus', dir: null } })
  })

  it("puts WAR on WPBL's Overall side, and offers no MLB row, since the site has no MLB WAR", () => {
    expect(leaderSuggestions('wpbl', 'most war')[0]).toMatchObject({
      title: 'Most WAR', subtitle: 'Overall · This season', href: '/wpbl/stats?board=players&side=overall&sort=war&dir=desc',
    })
    expect(leaderSuggestions('mlb', 'most war')).toEqual([])
  })

  it('reads one beside a name, and takes it out of the name search', () => {
    expect(typedStat('whitmore war')).toEqual({ overall: 'war' })
    expect(typedStat('ohtani wrc+')).toEqual({ hitting: 'wrcPlus' })
    expect(nameWords('whitmore war')).toBe('whitmore')
    expect(nameWords('skenes fip 2025')).toBe('skenes')
  })

  it('never makes a line question of one: "2 war" is not a game', () => {
    expect(leaderSuggestions('wpbl', '2 war')).toEqual([])
  })
})

describe('peekText', () => {
  it('names one leader, two, or counts a wider tie', () => {
    expect(peekText({ name: 'Kelsie Whitmore', others: 0, value: '9' })).toBe('Kelsie Whitmore leads with 9')
    expect(peekText({ name: 'Kelsie Whitmore', others: 1, value: '9' })).toBe('Kelsie Whitmore and 1 more lead with 9')
    expect(peekText({ name: 'Kelsie Whitmore', others: 3, value: '9' })).toBe('4 tied at 9')
  })
})

// ─── WPBL ────────────────────────────────────────────────────────────────────

const teams = [{ id: 'SF' }, { id: 'LA' }] as WpblTeam[]
const game = (id: string, game_date: string): WpblGame =>
  ({ id, game_date, status: 'final', home_team_id: 'SF', away_team_id: 'LA', home_score: 1, away_score: 0, game_type: 'regular', counts_in_standings: true } as WpblGame)
// Two 2026 games, so the bar is in force (6 PA, 9 outs), and a 2025 game the year cut must leave out.
const games = [game('old', '2025-07-01'), game('g1', '2026-06-01'), game('g2', '2026-06-02')]
const player = (id: string, name: string) => ({ id, name, team_id: 'SF' } as WpblPlayer)
const players = [player('p1', 'Kelsie Whitmore'), player('p2', 'Diana Ibarra'), player('p3', 'Bench Player')]

const bat = (player_id: string, game_id: string, o: Partial<WpblBattingLine>): WpblBattingLine => ({
  game_id, player_id, team_id: 'SF', ab: 0, r: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0,
  hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, ...o,
} as WpblBattingLine)
const pit = (player_id: string, game_id: string, o: Partial<WpblPitchingLine>): WpblPitchingLine => ({
  game_id, player_id, team_id: 'SF', outs: 0, h: 0, r: 0, er: 0, bb: 0, so: 0, hr: 0, ...o,
} as WpblPitchingLine)

const lines: WpblLines = {
  batting: [
    bat('p1', 'old', { ab: 4, h: 4, hr: 5 }),
    bat('p1', 'g1', { ab: 4, h: 2, hr: 1 }), bat('p1', 'g2', { ab: 3, h: 1, hr: 1 }),          // 7 PA, .429, 2 HR
    bat('p2', 'g1', { ab: 4, h: 1, hr: 2, bb: 1 }), bat('p2', 'g2', { ab: 3, h: 0 }),           // 8 PA, .143, 2 HR
    bat('p3', 'g1', { ab: 1, h: 1, hr: 1 }),                                                    // 1 PA: under the bar
  ],
  pitching: [pit('p2', 'g1', { outs: 9, er: 1, so: 5 })],
}
const fmtEra = (v: number | null) => (v == null ? '—' : v.toFixed(2))
const board = (season: number | null): WpblBoard =>
  buildWpblBoard({ season, schedule: games, players, teams, lines, env: null, plays: null, fmtEra, eraBasis: 7 })
const ask = (columns: Record<string, string>, season: number | 'career' | null = null, lean: 'hitting' | 'pitching' | null = null) =>
  ({ columns, lean, season })

// Nov 30, 2026: a name alone shows the player's season on the row.
describe('WPBL: the season line on a player row', () => {
  it('reads a hitter as AVG, HR and RBI, for the span', () => {
    expect(wpblPlayerLine(players[0], board(2026))).toBe('.429 AVG · 2 HR · 0 RBI · 2026')
    expect(wpblPlayerLine(players[0], board(null))).toBe('.636 AVG · 7 HR · 0 RBI · career')
  })

  it('leads with the bigger side, and keeps the other only with a real sample', () => {
    const withBf = { ...lines, pitching: [pit('p2', 'g1', { outs: 9, er: 1, so: 5, bf: 30 } as Partial<WpblPitchingLine>)] }
    const b = buildWpblBoard({ season: 2026, schedule: games, players, teams, lines: withBf, env: null, plays: null, fmtEra, eraBasis: 7 })
    // 30 batters faced against 8 plate appearances: a pitcher's line, the 8 under the bar left off.
    expect(wpblPlayerLine(players[1], b)).toMatch(/^2\.33 ERA · 5 SO · 3(\.0)? IP · 2026$/)
  })

  it('says nothing for a player with no line in the span', () => {
    expect(wpblPlayerLine(player('p9', 'New Signing'), board(2026))).toBeNull()
  })
})

// Dec 3, 2026: the season behind a stat, as a line beside the figure in the search box.
describe('WPBL: the season game by game', () => {
  const four = [game('s1', '2026-06-01'), game('s2', '2026-06-02'), game('s3', '2026-06-03'), game('s4', '2026-06-04'),
    { ...game('s5', '2026-09-20'), counts_in_standings: false, game_type: 'postseason' } as WpblGame]
  const ls: WpblLines = {
    // Out of date order on purpose: the line is the season's order, not the rows'.
    batting: [bat('p1', 's3', { ab: 4, h: 0 }), bat('p1', 's1', { ab: 4, h: 2, hr: 1 }), bat('p1', 's2', { ab: 2, h: 2, hr: 2 }),
      bat('p1', 's4', { ab: 4, h: 1, hr: 1 }), bat('p1', 's5', { ab: 4, h: 4, hr: 3 })],
    pitching: [],
  }
  const b = buildWpblBoard({ season: 2026, schedule: four, players, teams, lines: ls, env: null, plays: null, fmtEra, eraBasis: 7 })

  it('climbs as a total for a count, and ends on the figure the row shows', () => {
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'hr' }), b)).toBe('4 HR · 2026')
    expect(wpblPlayerSeries(players[0], ask({ hitting: 'hr' }), b, ls, four, 2026)).toEqual([1, 3, 3, 4])
  })

  it('runs as the rate stood after each game', () => {
    const avg = wpblPlayerSeries(players[0], ask({ hitting: 'avg' }), b, ls, four, 2026)!
    expect(avg.map(v => v.toFixed(3))).toEqual(['0.500', '0.667', '0.400', '0.357'])
  })

  it('draws no line under three games, for WAR, or one that would not end on the figure', () => {
    expect(wpblPlayerSeries(players[0], ask({ hitting: 'hr' }), board(2026), lines, games, 2026)).toBeNull()
    expect(wpblPlayerSeries(players[0], ask({ overall: 'war' }), b, ls, four, 2026)).toBeNull()
    // The board says one thing (four), the lines another (a game short): no line rather than a wrong one.
    expect(wpblPlayerSeries(players[0], ask({ hitting: 'hr' }), b, { ...ls, batting: ls.batting.filter(l => l.game_id !== 's2') }, four, 2026)).toBeNull()
  })
})

describe('WPBL: the answer in the player row', () => {
  it('answers on the current season, cut against the whole schedule', () => {
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'avg' }), board(2026))).toBe('.429 AVG · 2026')
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'hr' }), board(2026))).toBe('2 HR · 2026')
  })

  it('answers a typed year, or the career', () => {
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'hr' }, 2025), board(2025))).toBe('5 HR · 2025')
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'hr' }, 'career'), board(null))).toBe('7 HR · career')
  })

  // Dec 3, 2026: a career over two seasons is the table's "All seasons", which reads no play log.
  it('reads no play log over every season, as the All seasons table does not', () => {
    const plays = [{ game_id: 'g1' }] as unknown as WpblRunValuePlay[]
    const every = buildWpblBoard({ season: null, schedule: games, players, teams, lines, env: null, plays, fmtEra, eraBasis: 7 })
    expect(every.every).toBe(true)
    expect(every.value).toBeNull()
    expect(every.weights).toEqual({ woba: null, fip: null })
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'wrcPlus' }, 'career'), every)).toBeNull()
    expect(board(2026).every).toBe(false)
  })

  it('opens a career league figure on All seasons', () => {
    const [a] = wpblLeagueAnswers({ columns: { hitting: 'avg' }, lean: 'hitting', perGame: false }, board(null))
    expect(a.href).toBe('/wpbl/stats?board=teams&side=hitting&sort=avg&season=all')
  })

  it('reads a two-sided word on the side the player has lines on, and on its lean for a two-way player', () => {
    const so = ask({ hitting: 'so', pitching: 'so' }, null, 'pitching')
    expect(wpblPlayerAnswer(players[1], so, board(2026))).toBe('5 SO · 2026')
    expect(wpblPlayerAnswer(players[0], so, board(2026))).toBe('0 SO · 2026')
  })

  // "sato hr" read a pitcher's two plate appearances as "0 HR" (Nov 30, 2026).
  it('reads a pitcher with a few plate appearances on the pitching side, whatever the word leans to', () => {
    const hr = ask({ hitting: 'hr', pitching: 'hr' }, null, 'hitting')
    const pitcher = { ...lines, pitching: [pit('p2', 'g1', { outs: 9, er: 1, so: 5, hr: 1, bf: 30 } as Partial<WpblPitchingLine>)] }
    const b = buildWpblBoard({ season: 2026, schedule: games, players, teams, lines: pitcher, env: null, plays: null, fmtEra, eraBasis: 7 })
    expect(wpblPlayerAnswer(players[1], hr, b)).toBe('1 HR · 2026')
    expect(wpblPlayerAnswer(players[0], hr, b)).toBe('2 HR · 2026')
  })

  it('prints ERA on the reader\'s basis, and answers nothing for a stat the player has no line for', () => {
    expect(wpblPlayerAnswer(players[1], ask({ pitching: 'era' }), board(2026))).toBe('2.33 ERA · 2026')
    expect(wpblPlayerAnswer(players[0], ask({ pitching: 'era' }), board(2026))).toBeNull()
  })
})

// Nov 30, 2026: a ranking row's preview card is the top of its board.
describe('WPBL: the top of the board on a ranking card', () => {
  it('ranks and qualifies as the table does, and marks a shared place', () => {
    expect(wpblLeaderTop({ side: 'hitting', sort: 'hr', dir: null, season: null, career: false }, players, board(2026))).toEqual({
      column: 'HR',
      rows: [
        { id: 'p2', place: 'T-1', name: 'Diana Ibarra', value: '2' },
        { id: 'p1', place: 'T-1', name: 'Kelsie Whitmore', value: '2' },
      ],
    })
  })

  it('has nothing for a column the board lacks', () => {
    expect(wpblLeaderTop({ side: 'hitting', sort: 'nope', dir: null, season: null, career: false }, players, board(2026))).toBeNull()
  })
})

describe('WPBL: the leader in the ranking row', () => {
  const lead = (sort: string, side: 'hitting' | 'pitching' = 'hitting', dir: 'asc' | 'desc' | null = null) =>
    wpblLeaderPeek({ side, sort, dir, season: null, career: false }, players, board(2026))

  it('keeps out a player under the bar on every sort, as the table does', () => {
    // Bench Player's 1.000 and the 2025 game's five home runs are both off the board.
    expect(lead('avg')).toEqual({ name: 'Kelsie Whitmore', others: 0, value: '.429' })
  })

  it('breaks a tie toward the bigger sample and says the lead is shared', () => {
    expect(lead('hr')).toEqual({ name: 'Diana Ibarra', others: 1, value: '2' })
  })

  it('follows the order asked for', () => {
    expect(lead('avg', 'hitting', 'asc')).toEqual({ name: 'Diana Ibarra', others: 0, value: '.143' })
    expect(lead('era', 'pitching')).toEqual({ name: 'Diana Ibarra', others: 0, value: '2.33' })
  })

  it("ranks OPS+ against the season's own league, and offers nothing for wRC+ until the run values land", () => {
    expect(lead('opsPlus')).toMatchObject({ name: 'Kelsie Whitmore', others: 0 })
    expect(lead('wrcPlus')).toBeNull()
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'wrcPlus' }), board(2026))).toBeNull()
  })

  it('ranks WAR with no qualifier, as the Overall side does', () => {
    const value = (war: number, pa: number) => ({ war, pa, outs: 0 } as WpblValueTotals)
    // The bench player's half a win off one trip to the plate tops Overall, where nobody is barred.
    const withWar: WpblBoard = { ...board(2026), value: new Map([['p1', value(0.3, 7)], ['p3', value(0.5, 1)]]) }
    expect(wpblLeaderPeek({ side: 'overall', sort: 'war', dir: null, season: null, career: false }, players, withWar))
      .toEqual({ name: 'Bench Player', others: 0, value: '0.50' })
    expect(wpblPlayerAnswer(players[0], ask({ overall: 'war' }), withWar)).toBe('0.30 WAR · 2026')
    // Without the play log there is no WAR to give.
    expect(wpblPlayerAnswer(players[0], ask({ overall: 'war' }), board(2026))).toBeNull()
  })

  it('reads the play log only for WAR, and the run values only for the columns built on them', () => {
    expect(boardNeeds({ hitting: 'avg' })).toEqual({ weights: false, plays: false })
    expect(boardNeeds({ hitting: 'wrcPlus' })).toEqual({ weights: true, plays: false })
    expect(boardNeeds({ pitching: 'fip' })).toEqual({ weights: true, plays: false })
    expect(boardNeeds({ overall: 'war' })).toEqual({ weights: false, plays: true })
  })
})

// ─── MLB ─────────────────────────────────────────────────────────────────────

const entry = (playerId: number, playerName: string, stat: Record<string, unknown>) =>
  ({ playerId, playerName, teamAbbr: 'SEA', teamId: 136, stat })

describe('MLB: the leader in the ranking row', () => {
  afterEach(() => { vi.mocked(fetchLeaderboardData).mockReset(); vi.mocked(fetchAllTimeLeaderboardData).mockReset() })

  it('qualifies a rate stat and not a count, as the table does', async () => {
    vi.mocked(fetchLeaderboardData).mockResolvedValue([
      entry(1, 'Cal Raleigh', { plateAppearances: 600, avg: '.300', homeRuns: 40 }),
      entry(2, 'Part Timer', { plateAppearances: 100, avg: '.400', homeRuns: 10 }),
      entry(3, 'Julio Rodriguez', { plateAppearances: 590, avg: '.310', homeRuns: 40 }),
    ])
    expect(await mlbLeaderPeek({ side: 'hitting', sort: 'avg', dir: null, season: 2026, career: false }))
      .toMatchObject({ name: 'Julio Rodriguez', others: 0, value: '.310' })
    expect(await mlbLeaderPeek({ side: 'hitting', sort: 'hr', dir: null, season: 2026, career: false }))
      .toMatchObject({ name: 'Cal Raleigh', others: 1, value: '40' })
    expect(fetchLeaderboardData).toHaveBeenCalledWith('hitting', 2026)
  })

  it('ranks a career rate on the career Qualified pool only', async () => {
    vi.mocked(fetchAllTimeLeaderboardData).mockResolvedValue([
      { ...entry(1, 'Short Career', { avg: '.400' }), qualified: false },
      { ...entry(2, 'Ty Cobb', { avg: '.366' }), qualified: true },
    ])
    expect(await mlbLeaderPeek({ side: 'hitting', sort: 'avg', dir: null, season: null, career: true }))
      .toEqual({ name: 'Ty Cobb', others: 0, value: '.366', season: null })
  })
})

describe('MLB: the season figures', () => {
  afterEach(() => {
    vi.mocked(fetchLeaderboardData).mockReset(); vi.mocked(fetchSeasonSabermetrics).mockReset(); vi.mocked(fetchParkFactors).mockReset()
  })
  const pool = [
    entry(1, 'Cal Raleigh', { plateAppearances: 600, atBats: 500, hits: 150, totalBases: 300, obp: '.350', slg: '.600' }),
    entry(2, 'Part Timer', { plateAppearances: 100, atBats: 90, hits: 40, totalBases: 120, obp: '.500', slg: '1.333' }),
    entry(3, 'Julio Rodriguez', { plateAppearances: 590, atBats: 500, hits: 150, totalBases: 250, obp: '.340', slg: '.500' }),
  ]

  it('computes a figure the table computes, from the same pool and bar', async () => {
    vi.mocked(fetchLeaderboardData).mockResolvedValue(pool)
    expect(await mlbLeaderPeek({ side: 'hitting', sort: 'iso', dir: null, season: 2026, career: false }))
      .toMatchObject({ name: 'Cal Raleigh', others: 0 })
    // ISO needs neither of the slow reads.
    expect(fetchSeasonSabermetrics).not.toHaveBeenCalled()
    expect(fetchParkFactors).not.toHaveBeenCalled()
  })

  it("reads wRC+ from StatsAPI's sabermetrics, and only for that column", async () => {
    vi.mocked(fetchLeaderboardData).mockResolvedValue(pool)
    vi.mocked(fetchSeasonSabermetrics).mockResolvedValue(new Map([[1, { wrcPlus: 150 }], [2, { wrcPlus: 300 }], [3, { wrcPlus: 160 }]]))
    expect(await mlbLeaderPeek({ side: 'hitting', sort: 'wrcPlus', dir: null, season: 2026, career: false }))
      .toMatchObject({ name: 'Julio Rodriguez', others: 0, value: '160' })
    expect(fetchSeasonSabermetrics).toHaveBeenCalledWith(2026)
    expect(fetchParkFactors).not.toHaveBeenCalled()
  })

  it('park adjusts OPS+ as the table does, and answers a player off the same board', async () => {
    vi.mocked(fetchLeaderboardData).mockResolvedValue(pool)
    vi.mocked(fetchParkFactors).mockResolvedValue(new Map())
    const raleigh = { id: 1, fullName: 'Cal Raleigh', primaryPosition: { abbreviation: 'C', code: '2' }, active: true }
    const answer = await mlbPlayerAnswer(raleigh, { columns: { hitting: 'opsPlus' }, lean: null, season: 2026 })
    expect(answer).toMatch(/^\d+ OPS\+ · 2026$/)
    expect(fetchParkFactors).toHaveBeenCalledWith(2026)
  })
})

describe('MLB: the answer in the player row', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('reads a traded player\'s whole season, and a pitcher\'s strikeouts as a pitcher\'s', async () => {
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ stats: [{ splits: [
        { team: { id: 1 }, stat: { strikeOuts: 100 } },
        { team: { id: 2 }, stat: { strikeOuts: 50 } },
        { stat: { strikeOuts: 150 } },
      ] }] }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const pitcher = { id: 7001, fullName: 'Logan Gilbert', primaryPosition: { abbreviation: 'P', code: '1' }, active: true }
    const so = { columns: { hitting: 'k', pitching: 'k' }, lean: 'pitching' as const, season: 2025 }
    expect(await mlbPlayerAnswer(pitcher, so)).toBe('150 SO · 2025')
    expect(fetchMock.mock.calls[0][0]).toContain('/people/7001/stats?stats=season&season=2025&group=pitching')
  })
})

// ─── The palette ─────────────────────────────────────────────────────────────

const row = (key: string, title: string): SearchResultRow =>
  ({ key, title, subtitle: 'CF · SF', avatar: { fallbackText: title[0] }, onSelect: vi.fn() })

function Host({ results = [], resolveLeader, resolvePlayerStat, resolveFindAnswer }: {
  results?: SearchResultRow[]
  resolveLeader?: SearchBridgeState['resolveLeader']
  resolvePlayerStat?: SearchBridgeState['resolvePlayerStat']
  resolveFindAnswer?: SearchBridgeState['resolveFindAnswer']
}) {
  return <CommandPalette open onClose={() => {}} section="wpbl" results={results} idle={[]} searching={false}
    resolveLeader={resolveLeader} resolvePlayerStat={resolvePlayerStat} resolveFindAnswer={resolveFindAnswer} />
}

describe('the palette', () => {
  afterEach(() => { cleanup(); localStorage.clear() })

  // Nov 30, 2026: a name alone asks for the season line, which reads in the subtitle's ink, and the
  // typed letters are bold in the name.
  it('shows the season line for a name alone, and bolds the letters typed', async () => {
    const user = userEvent.setup()
    const resolvePlayerStat = vi.fn(async () => '.429 AVG · 2 HR · 2026')
    render(<Host results={[row('player-p1', 'Kelsie Whitmore')]} resolvePlayerStat={resolvePlayerStat} />)
    await user.type(screen.getByRole('combobox'), 'whit')
    await waitFor(() => expect(screen.getByRole('option', { name: /Kelsie Whitmore/ })).toHaveTextContent('Kelsie Whitmore.429 AVG · 2 HR · 2026'))
    expect(resolvePlayerStat).toHaveBeenCalledWith('player-p1', { columns: {}, lean: null, season: null, line: true })
    const marks = screen.getByRole('option', { name: /Kelsie Whitmore/ }).querySelectorAll('mark')
    expect([...marks].map(m => m.textContent)).toEqual(['Whit'])
  })

  it('puts the answer on its own line in the player row', async () => {
    const user = userEvent.setup()
    const resolvePlayerStat = vi.fn(async () => '.429 AVG · 2026')
    render(<Host results={[row('player-p1', 'Kelsie Whitmore'), row('team-SF', 'San Francisco')]} resolvePlayerStat={resolvePlayerStat} />)
    await user.type(screen.getByRole('combobox'), 'whitmore avg')
    // A beat after the last key, as the compare row asks.
    await waitFor(() => expect(screen.getByRole('option', { name: /Kelsie Whitmore/ })).toHaveTextContent('Kelsie Whitmore.429 AVG · 2026CF · SF'))
    // Only player rows are asked, and with the table's column on each side the word means.
    expect(resolvePlayerStat).toHaveBeenCalledWith('player-p1', { columns: { hitting: 'avg' }, lean: null, season: null })
    expect(resolvePlayerStat.mock.calls.every(c => (c as unknown[])[0] === 'player-p1')).toBe(true)
  })

  it('names the leader in a ranking row, and keeps the name out of Recent, where it would go stale', async () => {
    const user = userEvent.setup()
    const resolveLeader = vi.fn(async () => ({ name: 'Kelsie Whitmore', others: 0, value: '9' }))
    render(<Host resolveLeader={resolveLeader} />)
    await user.type(screen.getByRole('combobox'), 'most hr')
    // "hr" is a hitting board and a pitching one ("home runs allowed"); the hitting one comes first.
    // The answer on its own line under the title, then the table it opens and the year.
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('Most home runsKelsie Whitmore leads with 9Hitting stats · This season'))
    expect(resolveLeader).toHaveBeenCalledWith({ side: 'hitting', sort: 'hr', dir: 'desc', season: null, career: false })

    await user.keyboard('{Enter}')
    expect(getRecentQuestions('wpbl')[0]).toMatchObject({ title: 'Most home runs', subtitle: 'Hitting stats · This season' })
  })

  it('says how often and when last in a Find row, read off its link, and keeps it out of Recent', async () => {
    const user = userEvent.setup()
    const resolveFindAnswer = vi.fn(async (href: string) => (href.includes('q=so.gte.5') ? { text: '7 times · last Sep 2', target: null } : null))
    render(<Host resolveFindAnswer={resolveFindAnswer} />)
    await user.type(screen.getByRole('combobox'), '5 strikeouts no walks')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/7 times · last Sep 2Find · /))
    expect(resolveFindAnswer.mock.calls.every(c => (c as unknown[])[0] && String((c as unknown[])[0]).includes('board=find'))).toBe(true)

    await user.keyboard('{Enter}')
    expect(getRecentQuestions('wpbl')[0].subtitle).not.toMatch(/times/)
  })

  it('opens the one night a Find answer names, at its box score, and keeps the question in Recent', async () => {
    const user = userEvent.setup()
    const open = vi.fn()
    const resolveFindAnswer = vi.fn(async (href: string) => (href.includes('q=so.gte.5')
      ? { text: 'Once · Aug 22', target: { href: '/wpbl/games/2026-08-22-queens-at-firebells?tab=box&side=home', play: false, open } } : null))
    render(<Host resolveFindAnswer={resolveFindAnswer} />)
    await user.type(screen.getByRole('combobox'), '5 strikeouts no walks')
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent(/Once · Aug 22Box score · /))
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('href', '/wpbl/games/2026-08-22-queens-at-firebells?tab=box&side=home')

    await user.keyboard('{Enter}')
    expect(open).toHaveBeenCalled()
    const recent = getRecentQuestions('wpbl')[0]
    expect(recent.href).toContain('board=find')
    expect(recent.subtitle).toMatch(/^Find · /)
  })
})

// The Nov 20, 2026 probe: "where does Whitmore rank in HR" and "league batting average" offered
// nothing, or the leaders.
describe('WPBL: a place on the board, and the league line', () => {
  it("says where the player sits, tied, and not under the bar", () => {
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'avg' }), board(2026), players)).toBe('.429 AVG · 2026 · 1st of 2')
    expect(wpblPlayerAnswer(players[0], ask({ hitting: 'hr' }), board(2026), players)).toBe('2 HR · 2026 · T-1st of 2')
    expect(wpblPlayerAnswer(players[2], ask({ hitting: 'avg' }), board(2026), players)).toBe('1.000 AVG · 2026')
  })

  it("reads the league's own line, a count per team game, and the line with no stat", () => {
    const b = board(2026)
    expect(wpblLeagueAnswers({ columns: { hitting: 'avg' }, lean: 'hitting', perGame: false }, b))
      .toEqual([expect.objectContaining({ title: 'League AVG', detail: '.333 · 2026', href: '/wpbl/stats?board=teams&side=hitting&sort=avg&season=2026' })])
    // Five home runs over two finals, four team games.
    expect(wpblLeagueAnswers({ columns: { hitting: 'hr', pitching: 'hr' }, lean: 'hitting', perGame: true }, b))
      .toEqual([expect.objectContaining({ title: 'HR per team game', detail: '1.25 · 2026' })])
    expect(wpblLeagueAnswers({ columns: { hitting: 'avg' }, lean: 'hitting', perGame: true }, b)).toEqual([])
    expect(wpblLeagueAnswers({ columns: {}, lean: null, perGame: false }, b).map(r => r.title)).toEqual(['League hitting', 'League pitching'])
  })
})
