import { describe, it, expect } from 'vitest'
import { playerTable, raceTable, type VisualTable } from '../visuals/dataset'
import { buildSpec, chartRows, guideValue, DEFAULT_CHOICES, formatValue, labeledIds, normalizeChoices, switchDataset, type VisualChoices } from '../visuals/spec'
import { plateAppearances, sumBatting, sumPitching, wpblQualifiers } from '../stats'
import type { PlayerSeasonsView } from '../derive/playerSeasons'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

// The admin chart maker. A graphic leaves the site as a picture, so a wrong number in one cannot be
// corrected by a deploy: these pin the rules every board already follows (the bar is plate
// appearances, ERA follows the basis, the postseason stays out, a traded player is labeled with the
// team they played for) and the parts of the spec that decide what is drawn.

const A = { id: 'a', name: 'Ayami Sato', team_id: 'SF' } as WpblPlayer
const B = { id: 'b', name: 'Jaida Lee', team_id: 'LA' } as WpblPlayer
// Traded: the roster says LA now; the season was played for SF.
const C = { id: 'c', name: 'Emi Saiki', team_id: 'LA' } as WpblPlayer
const TEAMS = [
  { id: 'SF', city: 'San Francisco', name: 'Firebells', abbr: 'SF', sort_order: 4 },
  { id: 'LA', city: 'Los Angeles', name: 'Queens', abbr: 'LA', sort_order: 2 },
] as WpblTeam[]

const game = (o: Partial<WpblGame> = {}): WpblGame => ({
  id: 'g1', status: 'final', game_date: '2026-08-07', home_team_id: 'SF', away_team_id: 'LA',
  home_score: 3, away_score: 1, game_type: 'regular', counts_in_standings: true, ...o,
} as WpblGame)

const bat = (o: Partial<WpblBattingLine> = {}): WpblBattingLine => ({
  id: Math.random().toString(36).slice(2), game_id: 'g1', player_id: 'a', team_id: 'SF',
  ab: 0, r: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0,
  hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, ibb: 0, gdp: 0, tb: 0, lob: 0, ...o,
} as WpblBattingLine)

const pit = (o: Partial<WpblPitchingLine> = {}): WpblPitchingLine => ({
  id: Math.random().toString(36).slice(2), game_id: 'g1', player_id: 'a', team_id: 'SF',
  outs: 0, bf: 0, h: 0, r: 0, er: 0, bb: 0, so: 0, hr: 0, pitches: 0, decision: null,
  gs: 0, hbp: 0, ibb: 0, wp: 0, bk: 0, strikes: 0, doubles: 0, triples: 0, ...o,
} as WpblPitchingLine)

// Three finals, so every team has played enough for the qualifying bar to apply.
const SCHEDULE = [game({ id: 'g1' }), game({ id: 'g2', game_date: '2026-08-08' }), game({ id: 'g3', game_date: '2026-08-09' })]

function viewOf(batting: [WpblPlayer, WpblBattingLine[]][], pitching: [WpblPlayer, WpblPitchingLine[]][], clubs: [string, string][] = []): PlayerSeasonsView {
  return {
    batting: () => batting.map(([player, ls]) => ({ player, totals: sumBatting(ls, SCHEDULE) })),
    pitching: () => pitching.map(([player, ls]) => ({ player, totals: sumPitching(ls, SCHEDULE) })),
    league: () => ({ batting: sumBatting(batting.flatMap(b => b[1]), SCHEDULE), pitching: sumPitching(pitching.flatMap(p => p[1]), SCHEDULE) }),
    value: () => [], positions: new Map(), weights: { woba: null, fip: null }, clubs: new Map(clubs), teamDp: () => new Map(),
  } as unknown as PlayerSeasonsView
}

describe('the chart maker\'s tables', () => {
  it('gates the qualified on plate appearances, sacrifice bunts included, never at-bats', () => {
    const { minPa, active } = wpblQualifiers(TEAMS, SCHEDULE)
    expect(active).toBe(true)
    // One short of the bar in at-bats, at it once the bunt counts: a gate on `ab` would drop her.
    const onBar = [bat({ ab: minPa - 1, h: 3 }), bat({ game_id: 'g2', sh: 1 })]
    const under = [bat({ player_id: 'b', team_id: 'LA', ab: minPa - 1, h: 3 })]
    expect(plateAppearances(sumBatting(onBar, SCHEDULE))).toBe(minPa)
    const t = playerTable('hitting', { view: viewOf([[A, onBar], [B, under]], []), teams: TEAMS, schedule: SCHEDULE, season: 2026, basis: 7 })
    expect(t.rows.find(r => r.id === 'a')?.qualified).toBe(true)
    expect(t.rows.find(r => r.id === 'b')?.qualified).toBe(false)
  })

  it('labels a traded player with the team of the season, not the roster', () => {
    const t = playerTable('hitting', { view: viewOf([[C, [bat({ player_id: 'c', ab: 4 })]]], [], [['c', 'SF']]), teams: TEAMS, schedule: SCHEDULE, season: 2026, basis: 7 })
    expect(t.rows[0].team).toBe('SF')
  })

  it('shows ERA and the strikeout rate on the basis picked, and labels the rate with it', () => {
    const lines = [pit({ outs: 21, er: 2, so: 7 })]
    const seven = playerTable('pitching', { view: viewOf([], [[A, lines]]), teams: TEAMS, schedule: SCHEDULE, season: 2026, basis: 7 })
    const nine = playerTable('pitching', { view: viewOf([], [[A, lines]]), teams: TEAMS, schedule: SCHEDULE, season: 2026, basis: 9 })
    expect(seven.rows[0].values.era).toBeCloseTo(2)
    expect(nine.rows[0].values.era).toBeCloseTo(2 * 9 / 7)
    expect(seven.fields.find(f => f.key === 'k9')?.label).toBe('K/7')
    expect(nine.fields.find(f => f.key === 'k9')?.label).toBe('K/9')
  })

  it('runs a race from zero, keeps a doubleheader\'s last total, and leaves the postseason out', () => {
    const schedule = [
      game({ id: 'g0', game_date: '2026-08-01' }),
      game({ id: 'g1', game_date: '2026-08-07' }), game({ id: 'g2', game_date: '2026-08-07' }),
      game({ id: 'g3', game_date: '2026-08-09' }),
      game({ id: 'p1', game_date: '2026-09-10', game_type: 'postseason', counts_in_standings: false }),
    ]
    const lines = { batting: [
      bat({ game_id: 'g1', hr: 1 }), bat({ game_id: 'g2', hr: 2 }), bat({ game_id: 'g3', hr: 1 }),
      bat({ game_id: 'p1', hr: 5 }),
      bat({ game_id: 'g0', player_id: 'b', team_id: 'LA', hr: 0 }),
    ], pitching: [] }
    const t = raceTable('hitting', { lines, teams: TEAMS, players: [A, B], schedule, season: 2026, basis: 7, field: 'hr', count: 5, ids: [] })
    expect(t.rows.map(r => [r.id, r.date, r.values.hr])).toEqual([
      ['a', '2026-08-01', 0], ['a', '2026-08-07', 3], ['a', '2026-08-09', 4],
    ])
  })
})

const table: VisualTable = {
  fields: [{ key: 'hr', label: 'HR', format: 'int' }, { key: 'era', label: 'ERA', format: 'two', lowerBetter: true }, { key: 'obp', label: 'OBP', format: 'rate' }],
  league: { hr: 3, era: 4, obp: 0.35 },
  rows: [
    { id: 'a', name: 'Ayami Sato', short: 'A. Sato', team: 'SF', qualified: true, values: { hr: 9, era: 3.1, obp: 0.4 } },
    { id: 'b', name: 'Jaida Lee', short: 'J. Lee', team: 'LA', qualified: true, values: { hr: 4, era: 2.2, obp: 0.33 } },
    { id: 'c', name: 'Emi Saiki', short: 'E. Saiki', team: 'SF', qualified: false, values: { hr: 12, era: 1.0, obp: 0.5 } },
  ],
}
const pick = (o: Partial<VisualChoices>): VisualChoices => ({ ...DEFAULT_CHOICES, season: 2026, ...o })

describe('the chart maker\'s choices and spec', () => {
  it('makes any address into choices it can draw', () => {
    expect(normalizeChoices('nonsense', 7)).toEqual(DEFAULT_CHOICES)
    const c = normalizeChoices({ dataset: 'race-pitching', chart: 'scatter', y: 'avg', count: 999, highlight: ['x', 4] }, 7)
    expect(c.chart).toBe('line')
    expect(c.y).toBe('so')
    expect(c.count).toBe(DEFAULT_CHOICES.count)
    expect(c.highlight).toEqual(['x'])
  })

  it('starts a new dataset from its own fields', () => {
    const c = switchDataset(pick({ x: 'obp', y: 'slg', format: 'story' }), 'teams')
    expect([c.chart, c.x, c.y, c.format]).toEqual(['scatter', 'rs', 'ra', 'story'])
  })

  it('prints values as the boards do', () => {
    expect(formatValue('rate', 0.3124)).toBe('.312')
    expect(formatValue('rate', 1.05)).toBe('1.050')
    expect(formatValue('pct', 0.2414)).toBe('24.1%')
    expect(formatValue('int', -7)).toBe('−7')
    expect(formatValue('two', null)).toBe('—')
  })

  it('ranks a bar by the stat, lowest first where lower is better, qualified only when asked', () => {
    expect(chartRows(pick({ chart: 'bar', y: 'hr', count: 2 }), table).map(r => r.id)).toEqual(['a', 'b'])
    expect(chartRows(pick({ chart: 'bar', y: 'era', count: 3 }), table).map(r => r.id)).toEqual(['b', 'a'])
    expect(chartRows(pick({ chart: 'bar', y: 'era', count: 3, qualified: false }), table).map(r => r.id)).toEqual(['c', 'b', 'a'])
  })

  it('guides a counting stat at the mean of the rows drawn, never the league total that stretched the axis', () => {
    const big = { ...table, league: { ...table.league, hr: 57 } }
    const rows = chartRows(pick({ chart: 'scatter', x: 'obp', y: 'hr' }), big)
    expect(guideValue(big, rows, 'hr')).toBe(6.5)
    expect(guideValue(big, rows, 'obp')).toBe(0.35)
  })

  it('names the highlighted players on a scatter whatever their rank', () => {
    const c = pick({ chart: 'scatter', x: 'obp', y: 'hr', labels: 1, highlight: ['b'] })
    expect([...labeledIds(c, table, chartRows(c, table))].sort()).toEqual(['a', 'b'])
  })

  it('stacks race names that finish level instead of printing one over the other', () => {
    const race: VisualTable = {
      fields: [{ key: 'hr', label: 'HR', format: 'int' }], league: {},
      rows: [
        { id: 'a', name: 'Ayami Sato', short: 'A. Sato', team: 'SF', qualified: true, date: '2026-08-09', values: { hr: 11 } },
        { id: 'b', name: 'Jaida Lee', short: 'J. Lee', team: 'LA', qualified: true, date: '2026-08-09', values: { hr: 11 } },
      ],
    }
    const spec = buildSpec(pick({ dataset: 'race-hitting', chart: 'line', y: 'hr' }), race,
      { teams: [{ id: 'SF', label: 'San Francisco', color: '#b48af0' }, { id: 'LA', label: 'Los Angeles', color: '#d9ad4a' }], width: 900, height: 900, u: 1 })
    const ys = (spec as unknown as { data: { values: { labelY: number }[] } }).data.values.map(v => v.labelY)
    expect(ys[0]).toBe(11)
    expect(ys[1]).toBeLessThan(11)
  })
})
