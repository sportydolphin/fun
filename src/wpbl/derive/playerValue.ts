import { buildRunExpectancy, playRunValues, runValueLeaders, type RunValueGame } from './runExpectancy'
import { winProbModel, wpaLeaders } from './winProbability'
import { leverageLines, leverageModel, leverageOfPoint } from './leverage'
import { baserunningEvents, baserunningLeaders, runnerIds } from './baserunning'
import { catcherArmLeaders, catcherIndex } from './catching'
import { defenseIndex, fieldingLedger, type FieldPosition } from './fielding'
import { warSeason, type WarRates, type WarSeason } from './war'
import { inheritedRunners } from './inherited'
import { runsOnPlay } from './playByPlay'
import { countsInStandings, postseasonGameIds, type SeasonScope } from '../../league/season'
import { ERA_BASIS_CANONICAL } from '../stats'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay } from '../types'

/**
 * One row per player for the Overall side of the Stats tab: WAR and every part it is made of,
 * beside wins added.
 *
 * WHY ONE ROW AND NOT A BOARD PER SIDE. Every other side splits a player in half, so a two-way
 * player's season was never added up anywhere. WAR is the sum: what a player did at the plate, on
 * the bases, in the field and on the mound, in one unit (derive/war.ts, docs/WAR.md).
 *
 * WINS ADDED STAYS, AS A DIFFERENT QUESTION. WAR is context-neutral: a home run is worth the same
 * in a tie game and a rout. Wins added prices each play by the scoreboard, so it is the record of
 * who moved games when they were close. The two disagree exactly where clutch is argued about.
 *
 * NO ENGINE OF ITS OWN BEYOND WAR'S. Every input is a function the Run value board or the Stats
 * table already calls, so a number here and the same number there cannot disagree. The playoffs
 * are a slice of their own, priced at the regular season's rates (`playerValueSeasons`).
 */
export interface WpblValueTotals {
  /** Plate appearances, and outs pitched: the two samples, for the tiebreak and the sublabel. */
  pa: number
  outs: number
  /** Runs, in WAR's components (see `WarLine`). */
  bat: number
  bsr: number
  gdp: number
  rng: number
  err: number
  dp: number
  ofArm: number
  cArm: number
  cBlk: number
  fld: number
  pos: number
  lgAdj: number
  rep: number
  pit: number
  /** Wins. */
  batWar: number
  pitWar: number
  war: number
  /** Wins added, batting and pitching together. */
  wpa: number
  /** THE SAME PLAYS, ONE SIDE AT A TIME, for the Value view of Hitting and Pitching (Dec 2026):
   *  FanGraphs' Win Probability tab. Every one is a sum, so two slices add like the rest.
   *  Runs above average over the situations (RE24), with the pitcher's sign flipped so keeping
   *  runs off the board is positive, and the same in wins at the season's runs per win (REW). */
  re24Bat: number
  re24Pit: number
  rewBat: number
  rewPit: number
  /** Wins added on each side, and its two halves: the plays that helped and those that hurt. */
  wpaBat: number
  wpaPit: number
  wpaPlusBat: number
  wpaMinusBat: number
  wpaPlusPit: number
  wpaMinusPit: number
  /** Wins added with each play divided by its leverage (WPA/LI), on each side. */
  wpaLiBat: number
  wpaLiPit: number
  /** Leverage on each side, as sums, for pLI and Clutch per side. */
  liPaBat: number
  liSumBat: number
  liPaPit: number
  liSumPit: number
  /** Catching: steal attempts against and runners thrown out, for the arm's sample. */
  armAtt: number
  armCs: number
  /** Leverage, stored as sums so the row stays a count like every other stored figure: plate
   *  appearances batted or faced and their leverage summed (pLI is the ratio), and relief
   *  entries with the leverage at each (gmLI is the ratio). */
  liPa: number
  liSum: number
  reliefApps: number
  gmliSum: number
  /** Inherited runners, and how many of them scored on this pitcher's watch (derive/inherited.ts).
   *  Optional because stored rows written before version 6 do not carry them. */
  ir?: number
  irs?: number
  /** Outs the defense recorded with them at each position, from the fielding ledger: the playing
   *  time in the field, innings being a third of it. Optional because rows before version 8 lack it. */
  fieldOuts?: Partial<Record<FieldPosition, number>>
  /** Earned runs scored while they were catching, for CERA over their outs at c (`fieldOuts.c`).
   *  Optional because rows before version 10 lack it. */
  cEr?: number
}

/** Catcher ERA on the league's basis: earned runs while catching per `ERA_BASIS_CANONICAL` innings
 *  caught. Null without innings behind the plate, or on a row written before the count existed. */
export function catcherEra(t: Pick<WpblValueTotals, 'cEr' | 'fieldOuts'>): number | null {
  const outs = t.fieldOuts?.c ?? 0
  return outs > 0 && t.cEr != null ? (t.cEr * 3 * ERA_BASIS_CANONICAL) / outs : null
}

/** A runner the play log scores as unearned, one per runner: "Ann Lee scored, unearned." */
const UNEARNED = /scored[^;]*\bunearned\b/g

export interface PlayerValueSeason<P> { player: P; totals: WpblValueTotals }

const empty = (): WpblValueTotals => ({
  pa: 0, outs: 0, bat: 0, bsr: 0, gdp: 0, rng: 0, err: 0, dp: 0, ofArm: 0, cArm: 0, cBlk: 0, fld: 0,
  pos: 0, lgAdj: 0, rep: 0, pit: 0, batWar: 0, pitWar: 0, war: 0, wpa: 0, armAtt: 0, armCs: 0,
  liPa: 0, liSum: 0, reliefApps: 0, gmliSum: 0, ir: 0, irs: 0, cEr: 0,
  re24Bat: 0, re24Pit: 0, rewBat: 0, rewPit: 0, wpaBat: 0, wpaPit: 0,
  wpaPlusBat: 0, wpaMinusBat: 0, wpaPlusPit: 0, wpaMinusPit: 0, wpaLiBat: 0, wpaLiPit: 0,
  liPaBat: 0, liSumBat: 0, liPaPit: 0, liSumPit: 0,
})

/** The zero row, for a league line the Overall side has no rates to put in. */
export const EMPTY_VALUE_TOTALS: WpblValueTotals = Object.freeze(empty())

/**
 * The league's line on the Overall side: its playing time, the sums behind its rates (pLI, gmLI,
 * IR-S%), and zero for every run figure, since each of those is measured against the average and
 * so sums to it. Before Nov 2026 the league row was all zeros, so the three rate columns had a dash
 * where a reader looks for the baseline. pLI comes out at 1.00, which is what makes it worth
 * printing: it says what the scale is.
 */
export function leagueValueTotals(rows: Iterable<WpblValueTotals>): WpblValueTotals {
  const lg = empty()
  for (const t of rows) {
    lg.pa += t.pa; lg.outs += t.outs
    lg.liPa += t.liPa; lg.liSum += t.liSum; lg.reliefApps += t.reliefApps; lg.gmliSum += t.gmliSum
    lg.liPaBat += t.liPaBat; lg.liSumBat += t.liSumBat; lg.liPaPit += t.liPaPit; lg.liSumPit += t.liSumPit
    lg.ir! += t.ir ?? 0; lg.irs! += t.irs ?? 0
    lg.cEr! += t.cEr ?? 0
    if (t.fieldOuts?.c) lg.fieldOuts = { c: (lg.fieldOuts?.c ?? 0) + t.fieldOuts.c }
  }
  return lg
}

export interface PlayerValueResult {
  seasons: PlayerValueSeason<WpblPlayer>[]
  /** The constants the season was measured with, null before there is a season to measure. */
  context: WarSeason['context'] | null
  /** Every rate the regular season was priced at, for the Run value tab's constants card. */
  rates?: WarRates | null
}

/**
 * Every player's WAR and the rest, over one slice of the season.
 *
 * THE PLAYOFFS ARE PRICED AT THE REGULAR SEASON'S RATES. Each part of WAR is measured against a
 * league average (wOBA's weights, a position's error rate, the steal break-even, replacement), and
 * a playoff league is eight games among four teams, so it is fit to the regular season and the
 * playoff plays are priced against it (`WarRates`). That keeps a playoff WAR in the same units as
 * the season's, which is how FanGraphs prints a postseason WAR, and makes "Both" the two added. The
 * win and leverage models are the regular season's for the same reason.
 */
export function playerValueSeasons(
  plays: WpblRunValuePlay[],
  games: WpblGame[],
  players: WpblPlayer[],
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] },
  scope: SeasonScope = 'regular',
): PlayerValueResult {
  if (plays.length === 0) return { seasons: [], context: null }
  const regular = valueSlice(plays, games, players, lines, null)
  if (scope === 'regular' || !regular.rates) return regular
  const post = valueSlice(plays, games, players, lines, regular.rates)
  if (scope === 'postseason') return post
  const byId = new Map(regular.seasons.map(s => [s.player.id, s]))
  for (const s of post.seasons) {
    const r = byId.get(s.player.id)
    byId.set(s.player.id, r ? { player: r.player, totals: addValueTotals(r.totals, s.totals) } : s)
  }
  return { seasons: [...byId.values()], context: regular.context, rates: regular.rates }
}

/** Two slices' totals as one: every figure is runs, wins or a count at the same rates, so they add. */
export function addValueTotals(a: WpblValueTotals, b: WpblValueTotals): WpblValueTotals {
  const out = empty()
  for (const k of Object.keys(out) as (keyof WpblValueTotals)[]) {
    if (k === 'fieldOuts') continue
    ;(out[k] as number) = ((a[k] as number | undefined) ?? 0) + ((b[k] as number | undefined) ?? 0)
  }
  if (a.fieldOuts || b.fieldOuts) {
    const f: Partial<Record<FieldPosition, number>> = { ...a.fieldOuts }
    for (const [pos, n] of Object.entries(b.fieldOuts ?? {}) as [FieldPosition, number][]) f[pos] = (f[pos] ?? 0) + n
    out.fieldOuts = f
  }
  return out
}

/** A game as the engines read one that counts, for a slice that counts the playoffs: every engine
 *  keeps the regular season by asking `countsInStandings`, and the slice says itself which games it
 *  counts and which set the averages. */
const counting = (g: WpblGame): WpblGame => ({ ...g, counts_in_standings: true, game_type: 'regular' })

/** One slice: the regular season when `league` is null, else the playoffs priced at its rates. */
function valueSlice(
  plays: WpblRunValuePlay[],
  games: WpblGame[],
  players: WpblPlayer[],
  lines: { batting: WpblBattingLine[]; pitching: WpblPitchingLine[] },
  league: WarRates | null,
): PlayerValueResult & { rates: WarRates | null } {
  const post = league ? postseasonGameIds(games) : null
  const pool = post ? (id: string) => !post.has(id) : undefined
  const count = post ? (id: string) => post.has(id) : undefined
  // The slice's engines read every game as one that counts, and `pool` and `count` sort them.
  const every = post ? games.map(counting) : games
  const rvEvery = every as RunValueGame[]
  const counted = post ? plays.filter(p => post.has(p.game_id)) : plays

  // The models are fit to the regular season whatever the slice.
  const table = buildRunExpectancy(plays, games as RunValueGame[])
  const model = winProbModel(plays, games)
  const lev = leverageModel(model, plays, games as RunValueGame[])

  const values = playRunValues(plays, rvEvery, table)
  const idOf = runnerIds(plays, players)
  const runner = baserunningEvents(plays, rvEvery, table, idOf, pool)
  const arm = catcherArmLeaders(runner, every, catcherIndex(lines.batting, plays, players), players, { pool, count })
  const fielderAt = defenseIndex(lines.batting, plays, players)
  const ledger = fieldingLedger(values, table, fielderAt, runner, { pool, count })
  const baserunning = baserunningLeaders(count ? runner.filter(e => count(e.game_id)) : runner, players)

  const war = warSeason({
    values: count ? values.filter(v => count(v.play.game_id)) : values,
    table, games, players, batting: lines.batting, pitching: lines.pitching, baserunning, ledger, arm,
    slice: league ? { scope: 'postseason', league } : undefined,
  })

  const byId = new Map(players.map(p => [p.id, p]))
  const rows = new Map<string, WpblValueTotals>()
  // A line the play log could not resolve to a roster row has no page to open and no team to file
  // under, so it is left off rather than shown as a name nobody can tap.
  const row = (id: string | undefined | null) => {
    if (!id || !byId.has(id)) return null
    let r = rows.get(id)
    if (!r) rows.set(id, r = empty())
    return r
  }

  for (const l of war?.lines.values() ?? []) {
    const r = row(l.playerId)
    if (!r) continue
    r.pa = l.pa; r.outs = l.outs
    r.bat = l.bat; r.bsr = l.bsr; r.gdp = l.gdp
    r.rng = l.rng; r.err = l.err; r.dp = l.dp; r.ofArm = l.ofArm; r.cArm = l.cArm; r.cBlk = l.cBlk; r.fld = l.fld
    r.pos = l.pos; r.lgAdj = l.lgAdj; r.rep = l.repBat + l.repPit; r.pit = l.pit
    r.batWar = l.batWar; r.pitWar = l.pitWar; r.war = l.war
  }
  const liOf = (pt: Parameters<typeof leverageOfPoint>[1]) => leverageOfPoint(lev, pt)
  for (const l of wpaLeaders(model, counted, rvEvery, players, 'hitting', idOf, liOf)) {
    const r = row(l.player?.id); if (!r) continue
    r.wpa += l.wpa; r.wpaBat += l.wpa; r.wpaPlusBat += l.plus; r.wpaMinusBat += l.minus; r.wpaLiBat += l.wpaLi
  }
  for (const l of wpaLeaders(model, counted, rvEvery, players, 'pitching', undefined, liOf)) {
    const r = row(l.player?.id); if (!r) continue
    r.wpa += l.wpa; r.wpaPit += l.wpa; r.wpaPlusPit += l.plus; r.wpaMinusPit += l.minus; r.wpaLiPit += l.wpaLi
  }
  // RE24: the Run value board's own sum, plate appearances only, at the slice's games.
  const rpw = war?.rates.rpw ?? 0
  const pas = count ? values.filter(v => count(v.play.game_id)) : values
  for (const side of ['hitting', 'pitching'] as const) {
    for (const l of runValueLeaders(pas, players, side)) {
      const r = row(l.player?.id); if (!r) continue
      if (side === 'hitting') { r.re24Bat += l.value; r.rewBat += rpw ? l.value / rpw : 0 }
      else { r.re24Pit += l.value; r.rewPit += rpw ? l.value / rpw : 0 }
    }
  }
  // Batting and pitching together for pLI, like WPA beside it: a two-way player's pLI is every plate
  // appearance they were in. Each side apart as well, for the Value view.
  for (const side of ['hitting', 'pitching'] as const) {
    for (const [id, l] of leverageLines(lev, counted, rvEvery, side)) {
      const r = row(id); if (!r) continue
      r.liPa += l.pa; r.liSum += l.pli * l.pa
      if (side === 'hitting') { r.liPaBat += l.pa; r.liSumBat += l.pli * l.pa }
      else { r.liPaPit += l.pa; r.liSumPit += l.pli * l.pa }
      if (l.gmli != null) { r.reliefApps += l.reliefApps; r.gmliSum += l.gmli * l.reliefApps }
    }
  }
  for (const [id, l] of inheritedRunners(plays, games, post ? 'postseason' : 'regular')) {
    const r = row(id); if (r) { r.ir = l.ir; r.irs = l.is }
  }
  for (const a of arm) {
    const r = row(a.playerId); if (r) { r.armAtt += a.attempts; r.armCs += a.cs }
  }
  for (const c of ledger.cells) {
    if (c.outs <= 0) continue
    const r = row(c.playerId); if (!r) continue
    const f = (r.fieldOuts ??= {})
    f[c.pos] = (f[c.pos] ?? 0) + c.outs
  }

  // Catcher ERA: the earned runs of every play, to whoever the defense index puts behind the plate,
  // the same index that gives them their innings there, so the two halves of the ratio agree. A run
  // is earned unless the play log tags its runner "unearned": over 2026's finals that comes to 491
  // earned runs against the box scores' 485.
  const gameById = new Map(games.map(g => [g.id, g]))
  for (const p of plays) {
    const g = gameById.get(p.game_id)
    if (!g || g.status !== 'final' || !p.team_id) continue
    if (post ? !post.has(g.id) : !countsInStandings(g)) continue
    const er = runsOnPlay(p) - (p.narrative?.match(UNEARNED) ?? []).length
    if (er <= 0) continue
    const c = fielderAt(g.id, p.team_id === g.home_team_id ? g.away_team_id : g.home_team_id, 'c', p.sequence)
    const r = row(c)
    if (r) r.cEr = (r.cEr ?? 0) + er
  }

  return {
    seasons: [...rows].map(([id, totals]) => ({ player: byId.get(id)!, totals })),
    context: war?.context ?? null,
    rates: war?.rates ?? null,
  }
}

