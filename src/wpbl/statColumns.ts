import {
  fip, fipConstant, fmtPct, fmtRate, fmtTwo, kRateLabel, plateAppearances, scaleToBasis, sumBatting, sumPitching,
  type EraBasis, type FipWeights, type WpblBattingTotals, type WpblPitchingTotals,
} from './stats'
import { outsToIp } from './innings'
import { woba, wobaContext, wrcPlus, type WobaWeights } from './derive/linearWeights'
import { fmtRunValue } from './derive/runExpectancy'
import { fmtLeverage } from './derive/leverage'
import type { WpblValueTotals } from './derive/playerValue'
import type { SeasonScope, WpblSeasonGame } from './season'
import type { WpblBattingLine, WpblPitchingLine } from './types'
import { TRACKED_STATS, type TrackedStat } from './derive/trackedSeasonRow'
import { fmtSpeed } from '../lib/units'
import type { UnitSystem } from '../UnitsContext'

// The stats table's hitting and pitching columns: what each sorts on and how each cell prints.
// Out of StatsView.tsx so the search box can answer "Whitmore avg" and name a ranking's leader
// from the same definitions, and so cannot print a number the table a tap away disagrees with.
// The columns that need the league (OPS+, wOBA, wRC+, ERA+, FIP) or the reader (the ERA basis) are
// built by `hittingColumns` and `pitchingColumns` below, for the same reason.

export interface Col<T> {
  key: string
  label: string
  value: (t: T) => number | null      // sort value (null = sorts to the bottom)
  display?: (t: T) => string          // cell text (defaults to the value)
  rate?: boolean                      // rate stat → dash when null, eligible for the qualified filter
  lowerBetter?: boolean               // ERA/WHIP sort ascending by default
  /** The column's own sample bar, where it has one: Qualified follows it while this column is the
   *  sort, in place of the side's PA or innings bar (the Tracked view's). */
  qualifies?: (t: T) => boolean
  /** That bar in words for a row that carries it ("30 balls in play"), for the board's footer. */
  barOf?: (t: T) => string | null
}

// THE VALUE VIEW, on Hitting and Pitching (Dec 2026): FanGraphs' Win Probability tab, one side of
// the game at a time. Every figure is the player's priced season (`WpblValueTotals`), joined on by
// the Players board; anywhere it is absent they dash. RE24 and WPA were top-ten lists on Run value
// before this, which ranked ten players and no one else; here they sort like any other column.
// Clutch is FanGraphs' own: WPA over the player's pLI, less WPA/LI. Zero is a player who did as
// well in big moments as in small ones.
type ValueSide = 'bat' | 'pit'
type Valued = { value?: WpblValueTotals | null }
function valueCols<T extends Valued>(side: ValueSide): Col<T>[] {
  const on = (t: T) => (t.value && (side === 'bat' ? t.value.liPaBat : t.value.liPaPit) ? t.value : null)
  const pick = (t: T, bat: (v: WpblValueTotals) => number, pit: (v: WpblValueTotals) => number) => {
    const v = on(t)
    return v ? (side === 'bat' ? bat(v) : pit(v)) : null
  }
  const pli = (t: T) => pick(t, v => v.liSumBat / v.liPaBat, v => v.liSumPit / v.liPaPit)
  const wpa = (t: T) => pick(t, v => v.wpaBat, v => v.wpaPit)
  const wpaLi = (t: T) => pick(t, v => v.wpaLiBat, v => v.wpaLiPit)
  const clutch = (t: T) => {
    const p = pli(t), w = wpa(t), l = wpaLi(t)
    return p && w != null && l != null ? w / p - l : null
  }
  const two = (f: (t: T) => number | null) => (t: T) => fmtRunValue(f(t), 2)
  const re24 = (t: T) => pick(t, v => v.re24Bat, v => v.re24Pit)
  const rew = (t: T) => pick(t, v => v.rewBat, v => v.rewPit)
  const minus = (t: T) => pick(t, v => v.wpaMinusBat, v => v.wpaMinusPit)
  const plus = (t: T) => pick(t, v => v.wpaPlusBat, v => v.wpaPlusPit)
  return [
    { key: 're24', label: 'RE24', value: re24, display: t => fmtRunValue(re24(t)) },
    { key: 'rew', label: 'REW', value: rew, display: two(rew) },
    { key: 'wpa', label: 'WPA', value: wpa, display: two(wpa) },
    { key: 'wpaMinus', label: '−WPA', value: minus, display: two(minus) },
    { key: 'wpaPlus', label: '+WPA', value: plus, display: two(plus) },
    { key: 'pli', label: 'pLI', value: pli, display: t => fmtLeverage(pli(t)), rate: true },
    { key: 'wpaLi', label: 'WPA/LI', value: wpaLi, display: two(wpaLi) },
    { key: 'clutch', label: 'Clutch', value: clutch, display: two(clutch) },
  ]
}

// Since the Standard/Advanced split this order is only the Rank by sheet's; the table's
// left-to-right order is `VIEW_ORDER` below, and the column a side opens on is `HEADLINE`.
export const HIT_COLS: Col<WpblBattingTotals>[] = [
  { key: 'avg', label: 'AVG', value: t => t.avg, display: t => fmtRate(t.avg), rate: true },
  { key: 'obp', label: 'OBP', value: t => t.obp, display: t => fmtRate(t.obp), rate: true },
  { key: 'slg', label: 'SLG', value: t => t.slg, display: t => fmtRate(t.slg), rate: true },
  { key: 'ops', label: 'OPS', value: t => t.ops, display: t => fmtRate(t.ops), rate: true },
  // OPS+ is spliced in after OPS at render time, so these two land right behind it: power on
  // its own, then the luck check on the average.
  { key: 'iso', label: 'ISO', value: t => t.iso, display: t => fmtRate(t.iso), rate: true },
  { key: 'babip', label: 'BABIP', value: t => t.babip, display: t => fmtRate(t.babip), rate: true },
  // How the balls in play left the bat, RetroWPBL's call from video (`BattedBalls` in stats.ts), each
  // over the balls it classified. A dash wherever the counts are not on hand: a total built
  // from the box-score lines alone has none, and 0% would be a claim.
  { key: 'gbPct', label: 'GB%', value: t => t.gbPct, display: t => fmtPct(t.gbPct), rate: true },
  { key: 'ldPct', label: 'LD%', value: t => t.ldPct, display: t => fmtPct(t.ldPct), rate: true },
  { key: 'fbPct', label: 'FB%', value: t => t.fbPct, display: t => fmtPct(t.fbPct), rate: true },
  { key: 'puPct', label: 'PU%', value: t => t.puPct, display: t => fmtPct(t.puPct), rate: true },
  // What the hitter did with the pitches, off the play log's sequences (`PitchMix` in stats.ts), the
  // Pitch by pitch board's counts. Qualified hitters ran 2.88 to 4.52 pitches a trip and 2% to 24%
  // whiffs in the 2026 regular season, a spread the slash line cannot show. A dash where the plays are not on hand.
  { key: 'pPerPa', label: 'P/PA', value: t => t.pPerPa, display: t => fmtTwo(t.pPerPa), rate: true },
  { key: 'swingPct', label: 'Swing%', value: t => t.swingPct, display: t => fmtPct(t.swingPct), rate: true },
  { key: 'whiffPct', label: 'Whiff%', value: t => t.whiffPct, display: t => fmtPct(t.whiffPct), rate: true, lowerBetter: true },
  // With runners on, off the play log (`Situ` in stats.ts), for the Situational view. The rates are
  // thin: in 2026 the most plate appearances anyone had with a runner in scoring position was 34,
  // and with a runner on third and fewer than two out, 10. So the view carries the counts beside them.
  { key: 'rispPa', label: 'RISP PA', value: t => t.rispPa, display: t => count(t.rispPa) },
  { key: 'rispAvg', label: 'RISP AVG', value: t => t.rispAvg, display: t => fmtRate(t.rispAvg), rate: true },
  { key: 'rispOps', label: 'RISP OPS', value: t => t.rispOps, display: t => fmtRate(t.rispOps), rate: true },
  { key: 'r3', label: 'R3', value: t => t.r3, display: t => count(t.r3) },
  { key: 'r3s', label: 'R3 In', value: t => t.r3s, display: t => count(t.r3s) },
  { key: 'r3Pct', label: 'R3%', value: t => t.r3Pct, display: t => fmtPct(t.r3Pct), rate: true },
  { key: 'rbi2', label: '2-out RBI', value: t => t.rbi2, display: t => count(t.rbi2) },
  { key: 'hr',  label: 'HR',  value: t => t.hr },
  { key: 'rbi', label: 'RBI', value: t => t.rbi },
  { key: 'r',   label: 'R',   value: t => t.r },
  { key: 'h',   label: 'H',   value: t => t.h },
  { key: 'sb',  label: 'SB',  value: t => t.sb },
  // CS beside SB, because a steal total on its own cannot say whether the running was any
  // good, and this league runs constantly. Same reason the steal card on Run value prices it.
  { key: 'cs',  label: 'CS',  value: t => t.cs },
  { key: 'sbPct', label: 'SB%', value: t => t.sbPct, display: t => fmtPct(t.sbPct), rate: true },
  { key: '2b',  label: '2B',  value: t => t.doubles },
  { key: '3b',  label: '3B',  value: t => t.triples },
  { key: 'xbh', label: 'XBH', value: t => t.xbh },
  { key: 'tb',  label: 'TB',  value: t => t.tb },
  { key: 'bb',  label: 'BB',  value: t => t.bb },
  { key: 'so',  label: 'SO',  value: t => t.so },
  { key: 'bbPct', label: 'BB%', value: t => t.bbPct, display: t => fmtPct(t.bbPct), rate: true },
  { key: 'kPct', label: 'K%', value: t => t.kPct, display: t => fmtPct(t.kPct), rate: true, lowerBetter: true },
  { key: 'ibb', label: 'IBB', value: t => t.ibb },
  // The rest of the trips to the plate that AB does not count. All four arrive on every line
  // and were shown nowhere: HBP is 54 of them this season, GDP 28, and the two sacrifices
  // are how a bunt or a fly ball shows up at all.
  { key: 'hbp', label: 'HBP', value: t => t.hbp },
  { key: 'gdp', label: 'GDP', value: t => t.gdp },
  { key: 'sf',  label: 'SF',  value: t => t.sf },
  { key: 'sh',  label: 'SH',  value: t => t.sh },
  // Trips to the plate, and the unit the qualifier is set in. See `plateAppearances`.
  { key: 'pa',  label: 'PA',  value: t => plateAppearances(t) },
  { key: 'ab',  label: 'AB',  value: t => t.ab },
  { key: 'g',   label: 'G',   value: t => t.g },
  ...valueCols<WpblBattingTotals>('bat'),
]

/** A play-log count: a dash where the counts are not on hand, never a claimed zero. */
const count = (v: number | null) => (v == null ? '—' : String(v))

function lobPct(t: WpblPitchingTotals): number | null {
  const on = t.h + t.bb + t.hbp
  const denom = on - 1.4 * t.hr
  return denom > 0 ? Math.min(1, Math.max(0, (on - t.r) / denom)) : null
}

export const PIT_COLS: Col<WpblPitchingTotals>[] = [
  { key: 'era',  label: 'ERA',  value: t => t.era,  display: t => fmtTwo(t.era),  rate: true, lowerBetter: true },
  { key: 'whip', label: 'WHIP', value: t => t.whip, display: t => fmtTwo(t.whip), rate: true, lowerBetter: true },
  { key: 'w',    label: 'W',    value: t => t.w },
  { key: 'l',    label: 'L',    value: t => t.l },
  { key: 'sv',   label: 'SV',   value: t => t.s },
  { key: 'so',   label: 'SO',   value: t => t.so },
  { key: 'ip',   label: 'IP',   value: t => t.outs, display: t => outsToIp(t.outs) },
  { key: 'h',    label: 'H',    value: t => t.h },
  { key: 'r',    label: 'R',    value: t => t.r },
  { key: 'er',   label: 'ER',   value: t => t.er },
  { key: 'bb',   label: 'BB',   value: t => t.bb },
  { key: 'hr',   label: 'HR',   value: t => t.hr },
  { key: 'hbp',  label: 'HBP',  value: t => t.hbp },
  { key: 'wp',   label: 'WP',   value: t => t.wp },
  { key: 'bk',   label: 'BK',   value: t => t.bk },
  // How much work the outing WAS, as opposed to what it gave up. Every one of these is on the
  // feed's line, and without them the board could say a pitcher allowed two runs but not that they
  // faced nine batters or threw ninety pitches.
  { key: 'kbb',  label: 'K/BB', value: t => t.kbb, display: t => fmtTwo(t.kbb), rate: true },
  // Per batter faced rather than per inning; see `kPct` in stats.ts.
  { key: 'kPct', label: 'K%', value: t => t.kPct, display: t => fmtPct(t.kPct), rate: true },
  { key: 'bbPct', label: 'BB%', value: t => t.bbPct, display: t => fmtPct(t.bbPct), rate: true, lowerBetter: true },
  { key: 'kbbPct', label: 'K-BB%', value: t => t.kbbPct, display: t => fmtPct(t.kbbPct), rate: true },
  { key: 'strikePct', label: 'STR%', value: t => t.strikePct,
    display: t => (t.strikePct == null ? '—' : `${Math.round(t.strikePct * 100)}%`), rate: true },
  { key: 'babip', label: 'BABIP', value: t => t.babip, display: t => fmtRate(t.babip), rate: true, lowerBetter: true },
  // Strand rate, FanGraphs' estimate from the line alone: of the runners a pitcher put on, the share
  // who did not score, with home runs taken out since they strand nobody. The other half of the gap
  // between ERA and FIP, beside BABIP, which is the first. Runs, not earned runs, as FanGraphs.
  { key: 'lobPct', label: 'LOB%', value: lobPct, display: t => fmtPct(lobPct(t)), rate: true },
  // How the balls in play left the bat, RetroWPBL's call from video (`BattedBalls` in stats.ts), each
  // over the balls it classified against the pitcher. A dash wherever the counts are not on hand: a total built
  // from the box-score lines alone has none, and 0% would be a claim.
  { key: 'gbPct', label: 'GB%', value: t => t.gbPct, display: t => fmtPct(t.gbPct), rate: true },
  { key: 'ldPct', label: 'LD%', value: t => t.ldPct, display: t => fmtPct(t.ldPct), rate: true },
  { key: 'fbPct', label: 'FB%', value: t => t.fbPct, display: t => fmtPct(t.fbPct), rate: true },
  { key: 'puPct', label: 'PU%', value: t => t.puPct, display: t => fmtPct(t.puPct), rate: true },
  // Pitches per batter from the box score's own count. Whiff% and CSW% from the play log's
  // sequences, as on the hitting side: the misses a pitcher drew, and the strikes they took without a
  // ball in play (called plus swinging), the best single read of stuff and command together.
  { key: 'pPerBf', label: 'P/PA', value: t => t.pPerBf, display: t => fmtTwo(t.pPerBf), rate: true, lowerBetter: true },
  // Per inning too, which readers asked for by name ("pitches per innings pitched", Dec 2026 misses).
  { key: 'pPerIp', label: 'P/IP', value: t => t.pPerIp, display: t => fmtTwo(t.pPerIp), rate: true, lowerBetter: true },
  { key: 'whiffPct', label: 'Whiff%', value: t => t.whiffPct, display: t => fmtPct(t.whiffPct), rate: true },
  { key: 'cswPct', label: 'CSW%', value: t => t.cswPct, display: t => fmtPct(t.cswPct), rate: true },
  // Inherited runners, a reliever's half of the runs ERA charges to someone else (derive/inherited.ts).
  // Overall has them too; here they sit with the rest of a pitcher's line, where a reader looking at
  // relievers is, in a league that used 2.9 pitchers a team a game in 2026.
  { key: 'ir', label: 'IR', value: t => t.ir, display: t => (t.ir == null ? '—' : String(t.ir)) },
  { key: 'irsPct', label: 'IR-S%', value: t => t.irsPct, display: t => fmtPct(t.irsPct), rate: true, lowerBetter: true },
  // The pitch mix's per-plate-appearance counts (derive/pitchMix.ts), the Pitch by pitch board's own
  // F-Strike% and Putaway%, and the share of batters taken to three balls: 24% of plate appearances
  // with a sequence in 2026, which makes it the command column this league needs.
  { key: 'fStrikePct', label: 'F-Strike%', value: t => t.fStrikePct, display: t => fmtPct(t.fStrikePct), rate: true },
  { key: 'putAwayPct', label: 'Putaway%', value: t => t.putAwayPct, display: t => fmtPct(t.putAwayPct), rate: true },
  { key: 'threeBallPct', label: '3-ball%', value: t => t.threeBallPct, display: t => fmtPct(t.threeBallPct), rate: true, lowerBetter: true },
  // The mound counts (derive/mound.ts). Innings the pitcher began: 1-2-3 innings and the leadoff
  // batter's on-base rate. Then the running game with them on the mound, and the relief roles.
  { key: 'inn123', label: '1-2-3', value: t => t.inn123, display: t => count(t.inn123) },
  { key: 'cleanPct', label: '1-2-3%', value: t => t.cleanPct, display: t => fmtPct(t.cleanPct), rate: true },
  { key: 'loOnPct', label: 'LO OBP', value: t => t.loOnPct, display: t => fmtRate(t.loOnPct), rate: true, lowerBetter: true },
  { key: 'sbA', label: 'SB', value: t => t.sbA, display: t => count(t.sbA), lowerBetter: true },
  { key: 'csA', label: 'CS', value: t => t.csA, display: t => count(t.csA) },
  { key: 'sbPctA', label: 'SB%', value: t => t.sbPctA, display: t => fmtPct(t.sbPctA), rate: true, lowerBetter: true },
  { key: 'pko', label: 'PKT', value: t => t.pko, display: t => count(t.pko) },
  { key: 'po', label: 'PK', value: t => t.po, display: t => count(t.po) },
  { key: 'hld', label: 'HLD', value: t => t.hld, display: t => count(t.hld) },
  { key: 'bs', label: 'BS', value: t => t.bs, display: t => count(t.bs), lowerBetter: true },
  { key: 'sd', label: 'SD', value: t => t.sd, display: t => count(t.sd) },
  { key: 'md', label: 'MD', value: t => t.md, display: t => count(t.md), lowerBetter: true },
  { key: 'bf',   label: 'BF',   value: t => t.bf },
  { key: 'p',    label: 'P',    value: t => t.pitches },
  { key: 'gs',   label: 'GS',   value: t => t.gs },
  { key: 'g',    label: 'G',    value: t => t.g },
  ...valueCols<WpblPitchingTotals>('pit'),
]

// THE TRACKED VIEW, on Hitting and Pitching (Dec 2026): each player's TrackMan season from
// `wpbl_tracked_seasons`, joined on by the Players board the way the Win Prob view joins the priced
// season. Savant's leaderboards and FanGraphs' Statcast tab are the model. Every figure is stored
// with its own sample and gate, and QUALIFIED FOLLOWS THE SORTED COLUMN'S GATE (`qualifies`): the
// side's PA bar would rank hitters on six balls in play, and exit velocity is noise before thirty.
// A figure below its gate still prints; it is only kept off the qualified board.
export type TrackedOn = { tracked?: ReadonlyMap<string, TrackedStat> | null }
type TrackedSpec = { key: string; stored: string; label: string; kind: 'speed' | 'rate' | 'pct' | 'whole'; lowerBetter?: boolean }
const TRACKED_SPECS: Record<'hitting' | 'pitching', readonly TrackedSpec[]> = {
  hitting: [
    { key: 'ev', stored: 'exit', label: 'EV', kind: 'speed' },
    { key: 'maxEv', stored: 'maxExit', label: 'Max EV', kind: 'speed' },
    { key: 'hardHitPct', stored: 'hardHit', label: 'Hard-hit%', kind: 'pct' },
    { key: 'xba', stored: 'xba', label: 'xBA', kind: 'rate' },
    { key: 'xslg', stored: 'xslg', label: 'xSLG', kind: 'rate' },
    { key: 'xwoba', stored: 'xwoba', label: 'xwOBA', kind: 'rate' },
    { key: 'chasePct', stored: 'chase', label: 'Chase%', kind: 'pct', lowerBetter: true },
    { key: 'zContactPct', stored: 'zoneContact', label: 'Z-Contact%', kind: 'pct' },
  ],
  pitching: [
    { key: 'fbVelo', stored: 'fbVelo', label: 'FB Velo', kind: 'speed' },
    { key: 'maxVelo', stored: 'maxVelo', label: 'Max Velo', kind: 'speed' },
    { key: 'spin', stored: 'spin', label: 'Spin', kind: 'whole' },
    { key: 'xWhiffPct', stored: 'xWhiff', label: 'xWhiff%', kind: 'pct' },
    { key: 'zonePct', stored: 'zone', label: 'Zone%', kind: 'pct' },
    { key: 'chasePct', stored: 'chase', label: 'Chase%', kind: 'pct' },
    { key: 'xba', stored: 'xba', label: 'xBA', kind: 'rate', lowerBetter: true },
    { key: 'xslg', stored: 'xslg', label: 'xSLG', kind: 'rate', lowerBetter: true },
    { key: 'xwoba', stored: 'xwoba', label: 'xwOBA', kind: 'rate', lowerBetter: true },
  ],
}

const TRACKED_SAMPLE = {
  hitting: { key: 'bip', stored: 'exit', label: 'BIP' }, pitching: { key: 'tPitches', stored: 'maxVelo', label: 'Pitches' },
} as const
/** Each Tracked column's sort direction (true = ascending), so a link can name one. */
export const trackedSorts = (side: 'hitting' | 'pitching'): Record<string, boolean> =>
  Object.fromEntries([[TRACKED_SAMPLE[side].key, false], ...TRACKED_SPECS[side].map(c => [c.key, !!c.lowerBetter])])

const unitOf = (side: 'hitting' | 'pitching', stored: string) =>
  TRACKED_STATS.find(d => d.role === side && d.key === stored)?.unit ?? ''

/** The Tracked view's columns for a side: its sample count, then each stored figure. Speeds print
 *  in the reader's units and sort in mph, as everywhere else. */
export function trackedColumns<T extends object>(side: 'hitting' | 'pitching', units: UnitSystem): Col<T>[] {
  const stat = (t: T, k: string) => (t as TrackedOn).tracked?.get(k) ?? null
  // The sample: balls in play behind the exit speeds, pitches behind the velocities. A dash, not a
  // zero, for a player with no stored row: no row is not "tracked and nothing happened".
  const sample = TRACKED_SAMPLE[side]
  const sampleCol: Col<T> = {
    key: sample.key, label: sample.label,
    value: t => stat(t, sample.stored)?.n ?? null,
    display: t => count(stat(t, sample.stored)?.n ?? null),
  }
  return [sampleCol, ...TRACKED_SPECS[side].map((c): Col<T> => {
    const value = (t: T) => stat(t, c.stored)?.value ?? null
    const display = (t: T) => {
      const v = value(t)
      if (v == null) return '—'
      if (c.kind === 'speed') return fmtSpeed(v, units)
      if (c.kind === 'pct') return fmtPct(v)
      if (c.kind === 'whole') return String(Math.round(v))
      return fmtRate(v)
    }
    return {
      key: c.key, label: c.label, value, display, rate: true, lowerBetter: c.lowerBetter,
      qualifies: t => { const s = stat(t, c.stored); return s != null && s.n >= s.gate },
      barOf: t => { const s = stat(t, c.stored); return s ? `${s.gate} ${unitOf(side, c.stored)}` : null },
    }
  })]
}

/** The whole league's line over the slice the rows come from (one season, or every season for a
 *  career), which is the baseline the league-relative columns measure against: a playoff hitter's
 *  OPS+ is measured against the playoffs. Summed from the lines here, or rebuilt from the stored
 *  season rows' counts (derive/playerSeasons.ts), which come to the same totals. */
export interface WpblLeagueLine { batting: WpblBattingTotals; pitching: WpblPitchingTotals }

export function leagueLine(batting: WpblBattingLine[], pitching: WpblPitchingLine[], games: WpblSeasonGame[], scope: SeasonScope): WpblLeagueLine {
  return { batting: sumBatting(batting, games, scope), pitching: sumPitching(pitching, games, scope) }
}

/** What the league-relative columns are measured against, and how the reader wants ERA. */
export interface WpblColumnContext {
  league: WpblLeagueLine
  /** The league's own run values (derive/linearWeights.ts). Null until they land, when wOBA, wRC+
   *  and FIP read as a dash rather than borrowing MLB's. */
  wWeights: WobaWeights | null
  fWeights: FipWeights | null
  fmtEra: (v: number | null) => string
  eraBasis: EraBasis
}

// OPS+ normalizes a hitter's OBP+SLG to the league (100 = league average, 150 = 50% better), so
// it needs the league's rates, from every batting line in the slice (`ctx.league`) regardless of the
// table's team or qualified filters. No park factors: the classic formula includes them, but this league's
// unmeasured parks give no reliable adjustment, so it is omitted (implicitly 1.0). Sits after OPS.
export function hittingColumns(ctx: WpblColumnContext): Col<WpblBattingTotals>[] {
  const lg = ctx.league.batting
  const lgObp = lg.obp, lgSlg = lg.slg
  const opsPlus = (t: WpblBattingTotals): number | null =>
    t.obp != null && t.slg != null && lgObp != null && lgObp > 0 && lgSlg != null && lgSlg > 0
      ? 100 * (t.obp / lgObp + t.slg / lgSlg - 1)
      : null
  const w = ctx.wWeights
  const wCtx = wobaContext(lg, w)
  const cols = [...HIT_COLS]
  cols.splice(cols.findIndex(c => c.key === 'ops') + 1, 0, {
    key: 'opsPlus', label: 'OPS+',
    value: opsPlus,
    display: t => { const v = opsPlus(t); return v == null ? '—' : String(Math.round(v)) },
    rate: true,
  }, {
    // After OPS+ because they answer the same question better: OPS adds two rates with different
    // denominators and weighs a point of OBP the same as a point of SLG, which undersells walks.
    // Weighted by this league's own run values; see derive/woba.ts.
    key: 'woba', label: 'wOBA',
    value: t => woba(t, w, wCtx),
    display: t => fmtRate(woba(t, w, wCtx)),
    rate: true,
  }, {
    key: 'wrcPlus', label: 'wRC+',
    value: t => wrcPlus(t, w, wCtx),
    display: t => { const v = wrcPlus(t, w, wCtx); return v == null ? '—' : String(Math.round(v)) },
    rate: true,
  })
  return cols
}

// ERA+ mirrors OPS+ for pitchers: league ERA over the pitcher's ERA, x100 (100 = league average,
// higher is better; it inverts ERA, so unlike ERA it sorts descending). No park factor, same
// reasoning as OPS+. A 0.00 ERA has no finite ratio, so it reads "∞" and sorts to the top rather
// than dashing to the bottom. Sits right after ERA.
export function pitchingColumns(ctx: WpblColumnContext): Col<WpblPitchingTotals>[] {
  const { fmtEra, eraBasis, fWeights } = ctx
  const lgTotals = ctx.league.pitching
  const lgEra = lgTotals.era
  const fipC = fipConstant(lgTotals, fWeights)
  const eraPlus = (t: WpblPitchingTotals): number | null => {
    if (t.era == null || lgEra == null || lgEra <= 0) return null
    return t.era === 0 ? Infinity : 100 * lgEra / t.era
  }
  const cols = [...PIT_COLS]
  const eraIdx = cols.findIndex(c => c.key === 'era')
  // ERA is stored on the league's own basis (`ERA_BASIS_CANONICAL` in stats.ts) and shown on
  // whatever the reader chose. Swapped in here rather than in PIT_COLS because that list is a
  // module constant with no reader to ask. `value` is left on the stored number on purpose: the
  // sort is identical either way, and leaving it alone keeps ERA+ below reading the same figure
  // the league does.
  cols[eraIdx] = { ...cols[eraIdx], display: t => fmtEra(t.era) }
  // The strikeout rate belongs beside ERA for the same reason ERA is swapped in here: it is
  // stored on the canonical basis and shown on whatever the reader chose, so even its LABEL
  // is not knowable in a module constant, which is why `kRateLabel` builds it. Do not write
  // 'K/9' or 'K/7' anywhere: the heading follows the league's basis. `value` stays on the stored
  // number, which sorts identically.
  const soIdx = cols.findIndex(c => c.key === 'so')
  cols.splice(soIdx + 1, 0, {
    key: 'k9', label: kRateLabel(eraBasis),
    value: t => t.k9,
    display: t => fmtTwo(scaleToBasis(t.k9, eraBasis)),
    rate: true,
  }, {
    // Same arrangement as the K rate: stored on the canonical basis, labeled and scaled for
    // the reader's.
    key: 'hr9', label: `HR/${eraBasis}`,
    value: t => t.hr9,
    display: t => fmtTwo(scaleToBasis(t.hr9, eraBasis)),
    rate: true, lowerBetter: true,
  })
  cols.splice(eraIdx + 1, 0, {
    key: 'eraPlus', label: 'ERA+',
    value: eraPlus,
    display: t => { const v = eraPlus(t); return v == null ? '—' : !isFinite(v) ? '∞' : String(Math.round(v)) },
    rate: true,
  }, {
    // Beside ERA+ so the gap between what a pitcher allowed and what they controlled reads in
    // one glance. Centered on the same slice's ERA, so the league line reads the same in both.
    // `fmtEra` rescales it with ERA, which is correct because FIP is linear in the basis.
    key: 'fip', label: 'FIP',
    value: t => fip(t, fWeights, fipC),
    display: t => fmtEra(fip(t, fWeights, fipC)),
    rate: true, lowerBetter: true,
  })
  return cols
}

// The Overall side's columns: WAR and every part it is made of (derive/war.ts, docs/WAR.md), then
// wins added. Runs are signed, because each is measured against an average player and below
// average is a real answer; runs to one place, and wins to two. FanGraphs prints WAR to one, on a
// scale where a season is worth 1,000 of them; this league's is worth about 12, so one place would
// tie half the board.
//
// A half of the game a player never played reads as a dash, not a zero: "0.0" under Pitching Runs
// for a hitter claims a measurement. The fielding columns are numbers for everyone who fielded.
const wpaText = (v: number | null) => fmtRunValue(v, 2)
const runs = (v: number | null) => fmtRunValue(v)
const warText = (v: number | null) => (v == null ? '—' : (Math.round(v * 100) / 100 || 0).toFixed(2).replace('-', '\u2212'))
const batting = (t: WpblValueTotals, v: number) => (t.pa ? v : null)
const pitching = (t: WpblValueTotals, v: number) => (t.outs ? v : null)
const irsPct = (t: WpblValueTotals) => (t.ir ? (t.irs ?? 0) / t.ir : null)
const catching = (t: WpblValueTotals, v: number) => (t.armAtt || t.cBlk ? v : null)
export const OVR_COLS: Col<WpblValueTotals>[] = [
  { key: 'war',    label: 'WAR',    value: t => t.war,    display: t => warText(t.war) },
  // A pure pitcher has none: their fielding counts toward pitching WAR (war.ts, `fldP`).
  { key: 'batWar', label: 'Pos WAR', value: t => (t.pa ? t.batWar : null), display: t => warText(t.pa ? t.batWar : null) },
  { key: 'pitWar', label: 'Pit WAR', value: t => pitching(t, t.pitWar), display: t => warText(pitching(t, t.pitWar)) },
  { key: 'bat',    label: 'Bat',    value: t => batting(t, t.bat), display: t => runs(batting(t, t.bat)) },
  { key: 'bsr',    label: 'BsR',    value: t => batting(t, t.bsr), display: t => runs(batting(t, t.bsr)) },
  { key: 'fld',    label: 'Fld',    value: t => t.fld,    display: t => runs(t.fld) },
  // "Pos adj", not "Pos": the line under each name on this board is the position itself.
  { key: 'pos',    label: 'Pos adj', value: t => t.pos,   display: t => runs(t.pos) },
  { key: 'pit',    label: 'Pit',    value: t => pitching(t, t.pit), display: t => runs(pitching(t, t.pit)) },
  { key: 'wpa',    label: 'WPA',    value: t => t.wpa,    display: t => wpaText(t.wpa) },
  // The stakes behind WPA: a big WPA at a high pLI is a player trusted with big spots who came
  // through, at a low one a player who piled it up anyway. Stored rows older than these fields
  // read as a dash rather than a zero.
  { key: 'pli',    label: 'pLI',    value: t => (t.liPa ? t.liSum / t.liPa : null), display: t => fmtLeverage(t.liPa ? t.liSum / t.liPa : null), rate: true },
  // Inherited runners, and the share of them who scored while this pitcher was still in
  // (derive/inherited.ts). Beside gmLI: one says how big the spots were, this what came of them.
  { key: 'ir',     label: 'IR',     value: t => (t.outs ? t.ir ?? null : null), display: t => (t.outs && t.ir != null ? String(t.ir) : '—') },
  { key: 'irsPct', label: 'IR-S%',  value: irsPct, display: t => fmtPct(irsPct(t)), rate: true, lowerBetter: true },
  { key: 'gmli',   label: 'gmLI',   value: t => (t.reliefApps ? t.gmliSum / t.reliefApps : null), display: t => fmtLeverage(t.reliefApps ? t.gmliSum / t.reliefApps : null), rate: true },
  // The glove, part by part, for the Advanced view.
  { key: 'rng',    label: 'Rng',    value: t => t.rng,    display: t => runs(t.rng) },
  { key: 'err',    label: 'Err',    value: t => t.err,    display: t => runs(t.err) },
  { key: 'dp',     label: 'DP',     value: t => t.dp,     display: t => runs(t.dp) },
  { key: 'ofArm',  label: 'OF Arm', value: t => t.ofArm,  display: t => runs(t.ofArm) },
  { key: 'cArm',   label: 'C Arm',  value: t => catching(t, t.cArm), display: t => runs(catching(t, t.cArm)) },
  { key: 'cBlk',   label: 'C Blk',  value: t => catching(t, t.cBlk), display: t => runs(catching(t, t.cBlk)) },
  { key: 'gdp',    label: 'GDP',    value: t => batting(t, t.gdp), display: t => runs(batting(t, t.gdp)) },
  { key: 'lgAdj',  label: 'Lg',     value: t => batting(t, t.lgAdj), display: t => runs(batting(t, t.lgAdj)) },
  { key: 'rep',    label: 'Rep',    value: t => t.rep,    display: t => runs(t.rep) },
  { key: 'pa',     label: 'PA',     value: t => t.pa },
  { key: 'ip',     label: 'IP',     value: t => t.outs,   display: t => (t.outs ? outsToIp(t.outs) : '—') },
]
