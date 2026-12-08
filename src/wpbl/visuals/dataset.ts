// THE VISUAL MAKER'S DATA: one table of rows per pick, built only from what the Stats boards
// already compute, so a chart can never show a figure the boards disagree with.
//
// Players come from the stored seasons (`viewPlayerSeasons`), the same rows the Stats tab and the
// search box read: they carry WAR, batted balls and the pitch mix, which the box-score lines alone
// cannot. Teams and the race come from the lines, cut to the year against the WHOLE schedule and
// summed with the schedule (src/wpbl/CLAUDE.md: postseason games never reach a season total).
//
// PURE ON PURPOSE. The admin tab fetches and this shapes, so the tests can pin every rule (the
// qualifying bar is plate appearances, ERA follows the basis, a traded player is labeled with the
// team they played for) without a network or a DOM.
import { nameStages } from '../../ui/names'
import { regularSeasonLines } from '../../league/season'
import { computeStandings } from '../api/games'
import { gamesInSeason, inSeason } from '../season'
import {
  kRateLabel, plateAppearances, scaleToBasis, sumBatting, sumPitching, wpblQualifiers,
  type EraBasis, type WpblBattingTotals, type WpblPitchingTotals,
} from '../stats'
import type { PlayerSeasonsView } from '../derive/playerSeasons'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from '../types'

export type VisualDataset = 'hitting' | 'pitching' | 'teams' | 'race-hitting' | 'race-pitching'

export const DATASETS: { value: VisualDataset; label: string }[] = [
  { value: 'hitting', label: 'Hitters' },
  { value: 'pitching', label: 'Pitchers' },
  { value: 'teams', label: 'Teams' },
  { value: 'race-hitting', label: 'Hitting race' },
  { value: 'race-pitching', label: 'Pitching race' },
]

/** A race is a running total by date; the other three are one row per player or team. */
export const isRace = (d: VisualDataset): boolean => d === 'race-hitting' || d === 'race-pitching'

/** How a field prints. `rate` is baseball's ".312"; `ip` is a number of innings as a decimal,
 *  since an axis cannot step in thirds. */
export type FieldFormat = 'int' | 'rate' | 'pct' | 'two' | 'one'

export interface VisualField {
  key: string
  label: string
  format: FieldFormat
  /** A smaller number is the better one (ERA, K% for a hitter): a ranked bar sorts it ascending. */
  lowerBetter?: boolean
}

/** One row: a player's or a team's season, or one date of a race. `values` holds every field. */
export interface VisualRow {
  id: string
  name: string
  /** The "F. Last" stage, for a label on a plot, which has no room for the full name. */
  short: string
  /** The team's id for the season (a traded player's team for the year, not the roster's now). */
  team: string | null
  qualified: boolean
  values: Record<string, number | null>
  /** Races only: the ISO date of the running total. */
  date?: string
}

export interface VisualTable {
  fields: VisualField[]
  rows: VisualRow[]
  /** The league's rate, per field, for the dashed guide lines. Absent on a race. A counting
   *  field's entry here is the league's TOTAL and is never drawn: see `isCounting`. */
  league: Record<string, number | null>
}

/** Fields that add up over a season rather than divide: an `int`, and the three decimals that are
 *  sums too (innings, WAR, WPA). */
const COUNTING_DECIMALS = new Set(['ip', 'war', 'wpa'])

/**
 * Whether a field's guide line is the average of the rows drawn rather than the league's figure.
 *
 * WHY. The league's line for a counting stat is its season total (57 home runs), not a typical
 * player's, and Vega stretches the axis to take the guide in: with League avg on, every hitter's
 * HR sat in the bottom sixth of an axis running to 60, and each stat picked after looked as if
 * the scale had not moved (Dec 7, 2026). A rate is the same for the league as for an average
 * player, so it keeps the league's own.
 */
export const isCounting = (f: VisualField): boolean => f.format === 'int' || COUNTING_DECIMALS.has(f.key)

const f = (key: string, label: string, format: FieldFormat, lowerBetter = false): VisualField =>
  ({ key, label, format, ...(lowerBetter ? { lowerBetter } : {}) })

/** Every field a dataset offers, in the order the pickers list them. Built per basis because the
 *  strikeout and home run rates are labeled on it (`kRateLabel`), as every board labels them. */
export function datasetFields(d: VisualDataset, basis: EraBasis): VisualField[] {
  switch (d) {
    case 'hitting': return [
      f('war', 'WAR', 'one'), f('wpa', 'WPA', 'two'),
      f('g', 'G', 'int'), f('pa', 'PA', 'int'), f('ab', 'AB', 'int'), f('r', 'R', 'int'), f('h', 'H', 'int'),
      f('doubles', '2B', 'int'), f('triples', '3B', 'int'), f('hr', 'HR', 'int'), f('rbi', 'RBI', 'int'),
      f('bb', 'BB', 'int'), f('so', 'SO', 'int', true), f('sb', 'SB', 'int'), f('tb', 'TB', 'int'), f('xbh', 'XBH', 'int'),
      f('avg', 'AVG', 'rate'), f('obp', 'OBP', 'rate'), f('slg', 'SLG', 'rate'), f('ops', 'OPS', 'rate'),
      f('iso', 'ISO', 'rate'), f('babip', 'BABIP', 'rate'),
      f('kPct', 'K%', 'pct', true), f('bbPct', 'BB%', 'pct'),
      f('gbPct', 'GB%', 'pct'), f('ldPct', 'LD%', 'pct'), f('fbPct', 'FB%', 'pct'),
      f('swingPct', 'Swing%', 'pct'), f('whiffPct', 'Whiff%', 'pct', true), f('pPerPa', 'P/PA', 'two'),
      f('rispAvg', 'AVG w/ RISP', 'rate'),
    ]
    case 'pitching': return [
      f('war', 'WAR', 'one'), f('wpa', 'WPA', 'two'),
      f('g', 'G', 'int'), f('gs', 'GS', 'int'), f('ip', 'IP', 'one'), f('w', 'W', 'int'), f('l', 'L', 'int', true),
      f('s', 'SV', 'int'), f('so', 'SO', 'int'), f('bb', 'BB', 'int', true), f('h', 'H', 'int', true),
      f('hr', 'HR', 'int', true), f('er', 'ER', 'int', true), f('pitches', 'Pitches', 'int'),
      f('era', 'ERA', 'two', true), f('whip', 'WHIP', 'two', true),
      f('k9', kRateLabel(basis), 'two'), f('hr9', `HR/${basis}`, 'two', true),
      f('kPct', 'K%', 'pct'), f('bbPct', 'BB%', 'pct', true), f('kbbPct', 'K−BB%', 'pct'),
      f('babip', 'BABIP', 'rate', true), f('strikePct', 'Strike%', 'pct'), f('whiffPct', 'Whiff%', 'pct'),
      f('cswPct', 'CSW%', 'pct'), f('fStrikePct', 'F-Strike%', 'pct'), f('gbPct', 'GB%', 'pct'),
      f('pPerIp', 'P/IP', 'two', true),
    ]
    case 'teams': return [
      f('w', 'W', 'int'), f('l', 'L', 'int', true), f('pct', 'Win%', 'rate'),
      f('rs', 'RS', 'int'), f('ra', 'RA', 'int', true), f('rd', 'Run diff', 'int'),
      f('avg', 'AVG', 'rate'), f('obp', 'OBP', 'rate'), f('slg', 'SLG', 'rate'), f('ops', 'OPS', 'rate'),
      f('hr', 'HR', 'int'), f('sb', 'SB', 'int'), f('kPct', 'K%', 'pct', true), f('bbPct', 'BB%', 'pct'),
      f('era', 'ERA', 'two', true), f('whip', 'WHIP', 'two', true),
      f('pKPct', 'Pitching K%', 'pct'), f('pBbPct', 'Pitching BB%', 'pct', true), f('hrA', 'HR allowed', 'int', true),
    ]
    case 'race-hitting': return [
      f('h', 'H', 'int'), f('hr', 'HR', 'int'), f('rbi', 'RBI', 'int'), f('r', 'R', 'int'), f('bb', 'BB', 'int'),
      f('so', 'SO', 'int'), f('sb', 'SB', 'int'), f('tb', 'TB', 'int'), f('xbh', 'XBH', 'int'),
    ]
    case 'race-pitching': return [
      f('so', 'SO', 'int'), f('ip', 'IP', 'one'), f('w', 'W', 'int'), f('s', 'SV', 'int'), f('g', 'G', 'int'),
    ]
  }
}

function battingValues(t: WpblBattingTotals): Record<string, number | null> {
  return {
    g: t.g, pa: plateAppearances(t), ab: t.ab, r: t.r, h: t.h, doubles: t.doubles, triples: t.triples, hr: t.hr,
    rbi: t.rbi, bb: t.bb, so: t.so, sb: t.sb, tb: t.tb, xbh: t.xbh,
    avg: t.avg, obp: t.obp, slg: t.slg, ops: t.ops, iso: t.iso, babip: t.babip, kPct: t.kPct, bbPct: t.bbPct,
    gbPct: t.gbPct, ldPct: t.ldPct, fbPct: t.fbPct, swingPct: t.swingPct, whiffPct: t.whiffPct, pPerPa: t.pPerPa,
    rispAvg: t.rispAvg,
  }
}

function pitchingValues(t: WpblPitchingTotals, basis: EraBasis): Record<string, number | null> {
  return {
    g: t.g, gs: t.gs, ip: t.outs / 3, w: t.w, l: t.l, s: t.s, so: t.so, bb: t.bb, h: t.h, hr: t.hr, er: t.er,
    pitches: t.pitches,
    // Stored on the league's basis and shown on the reader's, as every board does (scaleToBasis).
    era: scaleToBasis(t.era, basis), whip: t.whip, k9: scaleToBasis(t.k9, basis), hr9: scaleToBasis(t.hr9, basis),
    kPct: t.kPct, bbPct: t.bbPct, kbbPct: t.kbbPct, babip: t.babip, strikePct: t.strikePct, whiffPct: t.whiffPct,
    cswPct: t.cswPct, fStrikePct: t.fStrikePct, gbPct: t.gbPct, pPerIp: t.pPerIp,
  }
}

const shortName = (name: string): string => { const s = nameStages(name); return s[s.length - 1] }

export interface PlayerTableInput {
  view: PlayerSeasonsView
  teams: WpblTeam[]
  /** The WHOLE schedule: the year's games are taken from it here. */
  schedule: WpblGame[]
  season: number
  basis: EraBasis
}

/** Every hitter's or pitcher's regular season, from the stored rows. */
export function playerTable(side: 'hitting' | 'pitching', i: PlayerTableInput): VisualTable {
  const qual = wpblQualifiers(i.teams, gamesInSeason(i.schedule, i.season))
  const value = new Map(i.view.value('regular').map(v => [v.player.id, v.totals]))
  const league = i.view.league('regular')
  const row = (p: WpblPlayer, values: Record<string, number | null>, qualified: boolean): VisualRow => {
    const v = value.get(p.id)
    return {
      id: p.id, name: p.name, short: shortName(p.name),
      team: i.view.clubs.get(p.id) ?? p.team_id ?? null,
      // Only enforced once every team has played enough to make the bar mean something.
      qualified: !qual.active || qualified,
      values: { ...values, war: v ? (side === 'hitting' ? v.batWar : v.pitWar) : null, wpa: v ? v.wpa : null },
    }
  }
  if (side === 'hitting') {
    return {
      fields: datasetFields('hitting', i.basis),
      rows: i.view.batting('regular').map(s => row(s.player, battingValues(s.totals), plateAppearances(s.totals) >= qual.minPa)),
      league: battingValues(league.batting),
    }
  }
  return {
    fields: datasetFields('pitching', i.basis),
    rows: i.view.pitching('regular').map(s => row(s.player, pitchingValues(s.totals, i.basis), s.totals.outs >= qual.minOuts)),
    league: pitchingValues(league.pitching, i.basis),
  }
}

export interface LinesInput {
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] }
  teams: WpblTeam[]
  players: WpblPlayer[]
  schedule: WpblGame[]
  season: number
  basis: EraBasis
}

/** Each team's regular season: the record off the standings, the rest summed from its lines. */
export function teamTable(i: LinesInput): VisualTable {
  const games = gamesInSeason(i.schedule, i.season)
  const batting = inSeason(i.lines.batting, i.schedule, i.season)
  const pitching = inSeason(i.lines.pitching, i.schedule, i.season)
  const standings = new Map(computeStandings(i.teams, games).map(s => [s.team.id, s]))
  const teamValues = (bat: WpblBattingTotals, pit: WpblPitchingTotals) => ({
    avg: bat.avg, obp: bat.obp, slg: bat.slg, ops: bat.ops, hr: bat.hr, sb: bat.sb, kPct: bat.kPct, bbPct: bat.bbPct,
    era: scaleToBasis(pit.era, i.basis), whip: pit.whip, pKPct: pit.kPct, pBbPct: pit.bbPct, hrA: pit.hr,
  })
  const rows: VisualRow[] = []
  for (const t of i.teams) {
    const s = standings.get(t.id)
    if (!s || s.wins + s.losses === 0) continue
    const bat = sumBatting(batting.filter(l => l.team_id === t.id), games)
    const pit = sumPitching(pitching.filter(l => l.team_id === t.id), games)
    rows.push({
      id: t.id, name: `${t.city} ${t.name}`, short: t.abbr, team: t.id, qualified: true,
      values: {
        w: s.wins, l: s.losses, pct: s.pct, rs: s.runsFor, ra: s.runsAgainst, rd: s.runsFor - s.runsAgainst,
        ...teamValues(bat, pit),
      },
    })
  }
  const lgBat = sumBatting(batting, games)
  const lgPit = sumPitching(pitching, games)
  return {
    fields: datasetFields('teams', i.basis),
    rows,
    // The counting fields' means come from the rows drawn, in the spec (isCounting).
    league: { pct: 0.5, ...teamValues(lgBat, lgPit) },
  }
}

/** One counting stat a race can follow, off a single game line. */
type LineCount<L> = (l: L) => number
const HIT_COUNTS: Record<string, LineCount<WpblBattingLine>> = {
  h: l => l.h, hr: l => l.hr, rbi: l => l.rbi, r: l => l.r, bb: l => l.bb, so: l => l.so, sb: l => l.sb, tb: l => l.tb,
  xbh: l => l.doubles + l.triples + l.hr,
}
const PIT_COUNTS: Record<string, LineCount<WpblPitchingLine>> = {
  so: l => l.so, ip: l => l.outs / 3, w: l => (l.decision === 'W' ? 1 : 0), s: l => (l.decision === 'S' ? 1 : 0), g: () => 1,
}

export interface RaceInput extends LinesInput {
  field: string
  /** How many of the leaders to draw, when `ids` is empty. */
  count: number
  /** Draw exactly these players instead of the leaders. */
  ids: readonly string[]
}

/**
 * A running total through the season, one row per player per date they played, plus a zero at the
 * season's first date so every line starts from the floor rather than wherever it first appears.
 * The team on each row is the line's, so a player traded mid-season changes color at the trade.
 */
export function raceTable(side: 'hitting' | 'pitching', i: RaceInput): VisualTable {
  const games = gamesInSeason(i.schedule, i.season)
  const dateOf = new Map(games.map(g => [g.id, g.game_date]))
  const name = new Map(i.players.map(p => [p.id, p.name]))
  const fields = datasetFields(side === 'hitting' ? 'race-hitting' : 'race-pitching', i.basis)
  const pick = (side === 'hitting' ? HIT_COUNTS : PIT_COUNTS)[i.field]
  if (!pick) return { fields, rows: [], league: {} }
  const lines = regularSeasonLines(inSeason<WpblBattingLine | WpblPitchingLine>(
    side === 'hitting' ? i.lines.batting : i.lines.pitching, i.schedule, i.season), games)

  // Each player's games in date order, then the running sum.
  const byPlayer = new Map<string, { date: string; add: number; team: string | null }[]>()
  for (const l of lines) {
    const date = dateOf.get(l.game_id)
    if (!date) continue
    const arr = byPlayer.get(l.player_id) ?? []
    arr.push({ date, add: (pick as LineCount<typeof l>)(l), team: l.team_id })
    byPlayer.set(l.player_id, arr)
  }
  const totals = [...byPlayer].map(([id, ls]) => ({ id, total: ls.reduce((a, x) => a + x.add, 0) }))
  const chosen = i.ids.length
    ? i.ids.filter(id => byPlayer.has(id))
    : totals.filter(t => t.total > 0).sort((a, b) => b.total - a.total || a.id.localeCompare(b.id)).slice(0, i.count).map(t => t.id)
  const first = [...dateOf.values()].sort()[0]

  const rows: VisualRow[] = []
  for (const id of chosen) {
    const full = name.get(id) ?? id
    const ls = byPlayer.get(id)!.sort((a, b) => a.date.localeCompare(b.date))
    const base = { id, name: full, short: shortName(full), qualified: true }
    if (first && first < ls[0].date) rows.push({ ...base, team: ls[0].team, date: first, values: { [i.field]: 0 } })
    let run = 0
    for (let k = 0; k < ls.length; k++) {
      run += ls[k].add
      // A doubleheader is two lines on one date: keep the day's last total.
      if (k + 1 < ls.length && ls[k + 1].date === ls[k].date) continue
      rows.push({ ...base, team: ls[k].team, date: ls[k].date, values: { [i.field]: run } })
    }
  }
  return { fields, rows, league: {} }
}
