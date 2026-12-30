import { caughtStealingPct, fmtPct, fmtRate, fmtTwo, type WpblFieldingTotals,
} from '../stats'
import type { EraBasis } from '../stats'
import { pythagenpat } from '../derive/seriesOdds'
import type { TeamRecord } from '../derive/teamValue'
import type { Col } from '../statColumns'
import { outsToIp } from '../../league/innings'
import type { Side } from './axes'

// HIT_COLS and PIT_COLS live in statColumns.ts, where the search's answers read them too.

// Everything a fielding line carries except catcher's interference, which happened once all
// season. Fewer is better for the three a fielder is charged with (E, PB and SB), so "best first"
// on them is the fewest, which is what the qualified filter is there to make meaningful: among
// regulars, the fewest errors is a leaderboard, and among everyone it is a list of bench players.
// SB, as MLB.com and MLB's own board here head it, never SBA: on a stat table that reads as steals
// attempted, and beside CS it made 3 SBA and 1 CS look like two thrown past the catcher. The key stays
// `sba`, which links and stored rows carry.
//
// SB, CS AND CS% ARE A CATCHER'S, and read as a dash on anyone else: the feed also charges each steal
// to the pitcher (`catcherSteals`), and a center fielder's zero is not the fewest steals allowed. MLB's
// board offers the same three on catchers only.
const dash = (v: number | null | undefined) => (v == null ? '—' : String(v))
export const FLD_COLS: Col<WpblFieldingTotals>[] = [
  { key: 'fpct', label: 'FPCT', value: t => t.fpct, display: t => fmtRate(t.fpct), rate: true },
  { key: 'tc',  label: 'TC',  value: t => t.tc },
  { key: 'po',  label: 'PO',  value: t => t.po },
  { key: 'a',   label: 'A',   value: t => t.a },
  { key: 'e',   label: 'E',   value: t => t.e, lowerBetter: true },
  { key: 'dp',  label: 'DP',  value: t => t.dp },
  { key: 'pb',  label: 'PB',  value: t => t.pb, lowerBetter: true },
  { key: 'sba', label: 'SB',  value: t => t.catching?.sba ?? null, display: t => dash(t.catching?.sba), lowerBetter: true },
  { key: 'cs',  label: 'CS',  value: t => t.catching?.cs ?? null, display: t => dash(t.catching?.cs) },
  { key: 'csPct', label: 'CS%', value: t => caughtStealingPct(t.catching), display: t => fmtPct(caughtStealingPct(t.catching)), rate: true },
  // Catcher ERA, the earned runs of the innings they caught (derive/playerValue.ts). Stored on the
  // league's basis; the board swaps in the reader's (`withEraBasis`).
  { key: 'cera', label: 'CERA', value: t => t.catching?.cera ?? null, display: t => fmtTwo(t.catching?.cera ?? null), rate: true, lowerBetter: true },
  { key: 'g',   label: 'G',   value: t => t.g },
  // Innings in the field, a third of the outs played there. On the IP scale ("12.2"), the way MLB
  // prints a fielder's Inn, so a third of an inning never reads as a decimal.
  { key: 'inn', label: 'Inn', value: t => t.fieldOuts ?? null, display: t => (t.fieldOuts == null ? '—' : outsToIp(t.fieldOuts)) },
]

// The Leaders board's Range Runs card on the Fielding side: the WAR engine's range figure, which
// StatsView puts on each fielder's leader row (`rngRuns`). Not a column of the Players table, where
// it is on Overall's Advanced view.
export const FLD_RANGE_COL: Col<WpblFieldingTotals> = {
  key: 'rngRuns', label: 'Range Runs',
  value: t => (t as { rngRuns?: number | null }).rngRuns ?? null,
  display: t => { const v = (t as { rngRuns?: number | null }).rngRuns; return v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}` },
}

// A team's row. DP is what the team turned rather than its fielders' credits added up. CS, CS% and CERA go:
// they come per catcher from the stored seasons, and a catcher's team is a fact about a date.
// DER is a team's alone: a ball in play is the defense's as a whole, and no fielder's line says which
// of them it got past. 2026 ran from .529 to .575.
export const FLD_TEAM_COLS: Col<WpblFieldingTotals>[] = [
  ...FLD_COLS
    .filter(c => c.key !== 'cs' && c.key !== 'csPct' && c.key !== 'cera')
    .map(c => (c.key === 'dp' ? { ...c, value: t => t.dpTurned ?? null, display: t => dash(t.dpTurned) } : c)),
  { key: 'der', label: 'DER', value: t => t.der ?? null, display: t => fmtRate(t.der ?? null), rate: true },
]

/** The fielding columns with CERA shown on the reader's ERA basis. */
export const withEraBasis = (cols: Col<WpblFieldingTotals>[], fmtEra: (v: number | null) => string): Col<WpblFieldingTotals>[] =>
  cols.map(c => (c.key === 'cera' ? { ...c, display: t => fmtEra(t.catching?.cera ?? null) } : c))

// The Overall side's columns (OVR_COLS) live in statColumns.ts too.

// What each abbreviation stands for, for the stat picker. A sheet that offers "SLG, OPS, OPS+"
// and nothing else is a vocabulary test, and this section's audience is new to the league: the
// point of the picker is that a reader who knows what an RBI is can find their way around it.
//
// Per side, because the same three letters are two different stats depending on who is being
// measured. SO is a batter's failure and a pitcher's work; H, R and HR are things a hitter
// does and things a pitcher allows. Writing "Strikeouts" for both would be the sort of nearly
// right that reads as carelessness to anyone who follows the sport.
const HIT_NAMES: Record<string, string> = {
  avg: 'Batting average', obp: 'On-base percentage', slg: 'Slugging percentage', ops: 'On-base plus slugging',
  opsPlus: 'OPS vs the league', woba: 'Weighted on-base average',
  wrcPlus: 'Runs created vs the league', iso: 'Isolated power', babip: 'Average on balls in play',
  gbPct: 'Ground balls per ball in play', ldPct: 'Line drives per ball in play',
  fbPct: 'Fly balls per ball in play', puPct: 'Pop-ups per ball in play',
  sbPct: 'Stolen base success rate', bbPct: 'Walks per plate appearance',
  kPct: 'Strikeouts per plate appearance', ibb: 'Intentional walks', hr: 'Home runs', rbi: 'Runs batted in', r: 'Runs', h: 'Hits',
  sb: 'Stolen bases', cs: 'Caught stealing', '2b': 'Doubles', '3b': 'Triples', xbh: 'Extra-base hits',
  tb: 'Total bases', bb: 'Walks', so: 'Strikeouts', hbp: 'Hit by pitch',
  gdp: 'Grounded into a double play', sf: 'Sacrifice flies', sh: 'Sacrifice bunts',
  pa: 'Plate appearances', ab: 'At-bats', g: 'Games', lob: 'Runners left on base',
  pPerPa: 'Pitches seen per plate appearance', swingPct: 'Share of pitches swung at',
  whiffPct: 'Share of swings missed',
  rispPa: 'Plate appearances with a runner in scoring position', rispAvg: 'Batting average with runners in scoring position',
  rispOps: 'OPS with runners in scoring position', r3: 'Runner on third, fewer than two out',
  r3s: 'Runner on third, fewer than two out: scored', r3Pct: 'Runner on third, fewer than two out: share scored',
  rbi2: 'RBI with two out',
  re24: 'Run value: runs added at the plate against the average, counting the runners on and the outs',
  rew: 'RE24 in wins', wpa: 'Win probability added: each play priced by the score, the inning, the outs and the runners',
  wpaMinus: 'Win probability lost on the plays that hurt', wpaPlus: 'Win probability added on the plays that helped',
  pli: 'Average leverage index of the plate appearances: 1.00 is average stakes',
  wpaLi: 'Win probability added with every moment counted as an average one',
  clutch: 'WPA over pLI, less WPA/LI: better or worse in big moments than in small ones',
  bip: 'Balls in play tracked by TrackMan', ev: 'Average exit velocity on balls in play',
  maxEv: 'Hardest-hit ball in play', hardHitPct: 'Share of balls in play hit 85 mph or harder',
  xba: 'Expected batting average from exit velocity and launch angle', xslg: 'Expected slugging from exit velocity and launch angle',
  xwoba: 'Expected wOBA from exit velocity and launch angle, with walks and strikeouts as they happened',
  chasePct: 'Share of pitches out of the zone swung at', zContactPct: 'Share of swings in the zone that made contact',
}
const PIT_NAMES: Record<string, string> = {
  era: 'Earned run average', whip: 'Walks + hits per inning', eraPlus: 'ERA vs the league',
  w: 'Wins', l: 'Losses', sv: 'Saves', so: 'Strikeouts', ip: 'Innings pitched',
  h: 'Hits allowed', r: 'Runs allowed', er: 'Earned runs', bb: 'Walks',
  hr: 'Home runs allowed', hbp: 'Batters hit by a pitch', wp: 'Wild pitches', bk: 'Balks',
  kbb: 'Strikeouts per walk', kPct: 'Strikeouts per batter faced', bbPct: 'Walks per batter faced',
  kbbPct: 'Strikeout rate minus walk rate', babip: 'Average allowed on balls in play',
  gbPct: 'Ground balls per ball in play', ldPct: 'Line drives per ball in play',
  fbPct: 'Fly balls per ball in play', puPct: 'Pop-ups per ball in play',
  lobPct: 'Share of runners stranded', fip: 'Fielding independent pitching', strikePct: 'Share of pitches thrown for strikes',
  bf: 'Batters faced', p: 'Pitches thrown', gs: 'Games started', g: 'Games',
  pPerBf: 'Pitches per batter faced', pPerIp: 'Pitches per inning', whiffPct: 'Share of swings missed',
  cswPct: 'Called and swinging strikes per pitch',
  ir: 'Inherited runners: on base when entering in relief', irsPct: 'Share of inherited runners who scored',
  fStrikePct: 'Share of first pitches thrown for strikes', putAwayPct: 'Share of two-strike counts that ended in a strikeout',
  threeBallPct: 'Share of batters taken to a three-ball count',
  inn123: 'Innings begun that went three up, three down', cleanPct: 'Share of innings begun that went three up, three down',
  loOnPct: 'On-base percentage of the leadoff batters faced',
  sbA: 'Stolen bases with this pitcher on the mound', csA: 'Caught stealing with this pitcher on the mound, pickoffs included',
  sbPctA: 'Stolen base success rate against', pko: 'Pickoff throws', po: 'Runners picked off',
  hld: 'Holds: entered with a save chance, got an out, left with the lead, did not finish',
  bs: 'Blown saves: entered with a save chance and the lead was lost',
  sd: 'Shutdowns: relief outings that added 0.06 wins or more', md: 'Meltdowns: relief outings that cost 0.06 wins or more',
  re24: 'Run value: runs kept off the board against the average, counting the runners on and the outs',
  rew: 'RE24 in wins', wpa: 'Win probability added: each plate appearance faced priced by the score, the inning, the outs and the runners',
  wpaMinus: 'Win probability lost on the plate appearances that hurt', wpaPlus: 'Win probability added on the plate appearances that helped',
  pli: 'Average leverage index of the batters faced: 1.00 is average stakes',
  wpaLi: 'Win probability added with every moment counted as an average one',
  clutch: 'WPA over pLI, less WPA/LI: better or worse in big moments than in small ones',
  tPitches: 'Pitches tracked by TrackMan', fbVelo: 'Average fastball velocity', maxVelo: 'Fastest pitch',
  spin: 'Average spin rate, rpm', xWhiffPct: 'Expected whiff rate: the league\'s whiff rate on swings at pitches with the same speed, spin, break and extension',
  zonePct: 'Share of located pitches in the zone', chasePct: 'Share of pitches out of the zone that drew a swing',
  xba: 'Expected batting average allowed, from exit velocity and launch angle', xslg: 'Expected slugging allowed, from exit velocity and launch angle',
  xwoba: 'Expected wOBA allowed, from exit velocity and launch angle, with walks and strikeouts as they happened',
  tempo: 'Tempo, bases empty: median seconds from one pitch\'s release to the next, to the same batter. Not after a foul',
  tempoOn: 'Tempo, runners on: median seconds from one pitch\'s release to the next, to the same batter. Not after a foul',
}
const FLD_NAMES: Record<string, string> = {
  fpct: 'Fielding percentage', tc: 'Total chances', po: 'Putouts', a: 'Assists', e: 'Errors',
  dp: 'Double plays turned', pb: 'Passed balls', sba: 'Stolen bases allowed while catching',
  cs: 'Runners caught stealing while catching', csPct: 'Caught stealing rate', der: 'Defensive efficiency: balls in play turned into outs',
  g: 'Games played, in any role',
  inn: 'Innings in the field, at the position filtered to',
  cera: 'Catcher ERA: the ERA of the innings caught',
  ofChances: 'Fly balls and liners tracked by TrackMan landing in this fielder\'s part of the outfield',
  catchPct: 'Share of outfield chances caught', xCatchPct: 'Share of outfield chances the average outfielder catches',
  popThrows: 'Throws to second on steal attempts timed by TrackMan',
  pop: 'Pop time: seconds from the pitch reaching the glove to the throw reaching second',
  exchange: 'Exchange: seconds from catching the pitch to releasing the throw',
}

const OVR_NAMES: Record<string, string> = {
  war: 'Wins above replacement, everything together', batWar: 'WAR at the plate, on the bases and in the field',
  pitWar: 'WAR on the mound', bat: 'Batting runs against an average hitter (wRAA)',
  bsr: 'Baserunning runs, double plays hit into included', fld: 'Fielding runs against an average fielder at the position',
  pos: 'Positional adjustment: harder positions earn runs, easier ones give them', pit: 'Pitching runs against an average pitcher, from FIP with infield flies counted as strikeouts',
  wpa: 'Win probability added: each play priced by the score, which WAR ignores, so it records who swung close games',
  pli: 'Average leverage index of every plate appearance batted or faced: 1.00 is average stakes',
  gmli: 'Leverage index when entering in relief, averaged over relief appearances',
  ir: 'Inherited runners: on base when entering in relief', irsPct: 'Share of inherited runners who scored', rng: 'Range: outs made on balls hit to the zone, against the average',
  err: 'Errors, against the average at the position', dp: 'Double plays turned, against the average at the position',
  ofArm: 'Outfield arm: extra bases runners did not take', cArm: 'Catcher\u2019s arm: base stealers thrown out',
  cBlk: 'Catcher blocking: wild pitches and passed balls kept in front', gdp: 'Double plays hit into, against the average',
  lgAdj: 'League adjustment, so the league sums to zero', rep: 'Replacement runs: what a freely available player would have cost',
  pa: 'Plate appearances', ip: 'Innings pitched',
}

/** What each column stands for on one side, with the basis-dependent ones spelled out. Shared by
 *  the Rank by sheet and the table's headings, so the two explain a column the same way. */
// ─── A team's record, on the Teams board ───────────────────────────────────────
// Four rows of batting lines with no record beside them answered every question about a team but
// "how good is it" (Nov 7, 2026 audit). Leading, on every side and both views, since the record is
// what a reader checks a team's numbers against. Keys that cannot collide with a pitcher's W and L.

/** A team's decided games in the slice the board shows, added to a team row's totals. */
export type { TeamRecord }
const recordOf = (t: unknown): TeamRecord | undefined => (t as { record?: TeamRecord }).record
/** A true minus, as the board's other signed figures draw it. */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** The expected record in whole games, as Baseball-Reference prints it: "9–6". */
export function fmtPythWl(r: TeamRecord | undefined): string {
  const x = expectedWins(r)
  if (!r || x == null) return '—'
  const w = Math.round(x)
  return `${w}–${r.w + r.l - w}`
}

/** The wins a team's runs scored and allowed are worth over its decided games, by Pythagenpat, the
 *  same expectation the series odds start from (derive/seriesOdds.ts). Pythagenpat rather than a
 *  fixed exponent because this league scores about 15 runs a game, close to twice MLB. Null before a decided game. */
export function expectedWins(r: TeamRecord | undefined): number | null {
  const g = r ? r.w + r.l : 0
  return r && g > 0 ? pythagenpat(r.rs, r.ra, g) * g : null
}

export const TEAM_RECORD_COLS: Col<unknown>[] = [
  {
    key: 'teamWl', label: 'W-L',
    // Sorted by winning percentage, so 10-5 sits above 9-4 only when it is the better record.
    value: t => { const r = recordOf(t); return r && r.w + r.l > 0 ? r.w / (r.w + r.l) : null },
    display: t => { const r = recordOf(t); return r ? `${r.w}–${r.l}` : '—' },
  },
  { key: 'teamRs', label: 'RS', value: t => recordOf(t)?.rs ?? null },
  { key: 'teamRa', label: 'RA', value: t => recordOf(t)?.ra ?? null, lowerBetter: true },
  {
    key: 'teamDiff', label: 'Diff',
    value: t => { const r = recordOf(t); return r ? r.rs - r.ra : null },
    display: t => { const r = recordOf(t); return r ? signed(r.rs - r.ra) : '—' },
  },
  // The record the runs say the team earned, and how far the real one is from it. In 2026 LA went
  // 8–7 while outscored 112–122, runs worth 6.8 wins: the record and the run differential
  // disagree, and these say by how much. Whole games on W-L, as Baseball-Reference prints it.
  {
    key: 'teamPyth', label: 'Pyth W-L',
    value: t => { const r = recordOf(t), x = expectedWins(r); return r && x != null ? x / (r.w + r.l) : null },
    display: t => fmtPythWl(recordOf(t)),
  },
  {
    key: 'teamLuck', label: 'W − Pyth',
    value: t => { const r = recordOf(t), x = expectedWins(r); return r && x != null ? r.w - x : null },
    display: t => {
      const r = recordOf(t), x = expectedWins(r)
      if (!r || x == null) return '—'
      const d = Math.round((r.w - x) * 10) / 10
      return d > 0 ? `+${d.toFixed(1)}` : d < 0 ? `−${(-d).toFixed(1)}` : '0.0'
    },
  },
]
export const TEAM_RECORD_KEYS = new Set(TEAM_RECORD_COLS.map(c => c.key))
const TEAM_RECORD_NAMES: Record<string, string> = {
  teamWl: 'Wins and losses', teamRs: 'Runs scored', teamRa: 'Runs allowed', teamDiff: 'Run differential',
  teamPyth: 'Expected record from runs scored and allowed (Pythagenpat)', teamLuck: 'Wins above the expected record',
}

export function statNames(side: Side, eraBasis: EraBasis): Record<string, string> {
  if (side === 'hitting') return { ...HIT_NAMES, ...TEAM_RECORD_NAMES }
  if (side === 'fielding') return { ...FLD_NAMES, ...TEAM_RECORD_NAMES }
  if (side === 'overall') return OVR_NAMES
  return {
    ...PIT_NAMES,
    ...TEAM_RECORD_NAMES,
    era: `Earned run average, per ${eraBasis}`,
    // The strikeout RATE. Its key is `k9` and its label is built at render time, so a static
    // entry in PIT_NAMES could not carry the denominator and a lookup on the key would find
    // nothing, leaving "K/7" unexplained in the one place a reader is asking what a column means.
    k9: `Strikeouts per ${eraBasis} innings`,
    hr9: `Home runs allowed per ${eraBasis} innings`,
  }
}

/** A column's text for one row. Was written out three times: the pinned cell, the scrolling
 *  cell and now the list, which have to agree or the same number reads differently depending
 *  on where you are looking at it from. */
export function cellText<T>(c: Col<T>, t: T): string {
  const v = c.value(t)
  return c.display ? c.display(t) : (c.rate ? fmtRate(v) : String(v ?? 0))
}


// The stats a list row carries under the name, in preference order, minus whichever one is
// already the big number on the right. Three of them fit a 375px row.
//
// TWO LISTS, PICKED BY WHAT THE BOARD IS RANKED ON, because the question the line has to answer
// changes with it. Ranked by a RATE, the first thing missing is how much of a season it was
// measured over: .500 off nine trips to the plate and .500 off ninety are not the same claim,
// so the line leads with PA (or innings, for a pitcher) and follows with what they did with
// them. Ranked by a COUNTING stat, volume is already the big number on the right and repeating
// it teaches nobody anything, so the line spends itself on the rates instead: eight home runs
// beside a .658 average and a 1.998 OPS is a season in one row.
//
// They are the stats a fan would ask for unprompted, not the ones the table happens to start
// with: a row that says "12 HR" is worth more than one that says ".412 OBP", even though OBP
// is the better stat, because this line is here to identify a season rather than to rank it.
/** The runs WAR is made of, which Overall's list picks its context pair from (StatsView). */
export const OVERALL_PARTS = ['bat', 'bsr', 'fld', 'pos', 'pit']
export const CONTEXT_KEYS: Record<Side, { rate: string[]; counting: string[] }> = {
  // Unused: Overall picks one pair for the whole board (StatsView, `contextCols`).
  overall: { rate: [], counting: [] },
  hitting: {
    rate: ['pa', 'hr', 'rbi', 'ops', 'avg'],
    counting: ['avg', 'rbi', 'ops', 'hr', 'pa'],
  },
  pitching: {
    rate: ['ip', 'w', 'so', 'era', 'whip'],
    counting: ['era', 'whip', 'ip', 'so'],
  },
  fielding: {
    rate: ['tc', 'e', 'g', 'fpct'],
    counting: ['fpct', 'tc', 'e', 'g'],
  },
}
