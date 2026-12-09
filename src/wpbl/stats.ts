import type { WpblValueTotals } from './derive/playerValue'
import { avgOf, obpOf, opsOf, perInnings, slgOf, totalBasesOf, whipOf } from '../league/rates'
import type { WpblPlayer, WpblBattingLine, WpblPitchingLine, WpblFieldingLine, WpblGame, WpblTeam } from './types'
import { countsInStandings, scopedLines, isPostseasonGame,
  type WpblSeasonGame, type SeasonScope } from './season'
import { caughtIn } from './derive/catching'
import { rankTeamStats } from '../league/teamRanks'

// EVERY aggregate here takes the schedule, and it is not optional.
//
// A box-score line carries a `game_id` and nothing else about the game, so it cannot say for
// itself whether it belongs in a season total. Without a schedule to filter by, the first
// semifinal box score silently changes every season number on the site: the Stats tab, the
// home leaders, team and player pages, the draft-value model, the Discord /player card and the
// OG images on shared links. Unevenly, too, since a finalist's hitter gains up to eight extra
// games and a team swept in the semis gains two, so the leaderboards would reorder by how far a
// team went rather than by how anyone played.
//
// `games` is REQUIRED rather than defaulted for that reason: an optional argument makes
// forgetting it silent, and silence is the entire failure mode here. Pass the schedule you
// already hold. The filtering itself fails open (see season.ts), so a partial schedule
// over-counts rather than blanking the page.

// ─── The innings basis for ERA and K/9 ────────────────────────────────────────
//
// A WPBL game is seven innings, so the honest per-game rate is per 7, which is what every
// other seven-inning competition publishes: NCAA and NAIA softball, Athletes Unlimited, and
// high school baseball on MaxPreps all scale to their own game length, and Little League
// scales to 6.
//
// **The league publishes per 7 as well, and agreeing with the league is the rule.** A site
// showing 2.58 against an official 3.32 for the same arm looks broken rather than better, so
// what is stored follows womensprobaseballleague.com's own basis. Verified against its stat
// page on Sep 3, 2026 rather than assumed: all 38 pitchers and all 4 teams matched per 7, and
// only the two 0.00 lines were also consistent with per 9 (Kelsie Whitmore, 18 ER in 24.0 IP,
// printed as 5.25, which is only per 7; per 9 is 6.75).
//
// So: STORED PER 7, ALWAYS, everywhere, including the OG share cards and the Discord bot, which
// are read next to league numbers by people who did not choose anything. A reader who prefers
// per 9 flips one setting and the app rescales at DISPLAY time (`scaleToBasis`), because both
// stats are linear in the multiplier and nothing that sorts, ranks or compares can move when
// they are rescaled together. Do not reintroduce a second basis into an aggregate: the moment
// two functions each hold their own, a leaderboard and the player page it opens can disagree
// and neither is wrong. That hazard is unchanged by which number is canonical.
//
// THE ONE THING TO CHECK IF THIS EVER LOOKS WRONG is the league's own stat page, because
// nothing we run can see this. The drift checker compares plays against the feed, and the feed
// publishes WHIP but no ERA at all, so a change of denominator on their side is invisible to
// every check here.
export type EraBasis = 7 | 9

/** What `era` and `k9` are stored on, and what the league itself publishes. Not a setting:
 *  see above. Changing this one number changes both the computation (`summarisePitching`
 *  multiplies by it) and the rescale (`scaleToBasis` divides by it), which is why a change of
 *  basis is a single line rather than a sweep. */
export const ERA_BASIS_CANONICAL: EraBasis = 7

/** The heading a strikeout-rate column carries, which moves with the basis. ERA and WHIP
 *  keep their names: only this one spells its denominator out loud. */
export const kRateLabel = (basis: EraBasis): string => `K/${basis}`

/** Rescale a stored canonical-basis rate to what the reader asked to see. Null passes through. */
export function scaleToBasis(v: number | null, basis: EraBasis): number | null {
  return v == null ? null : (v * basis) / ERA_BASIS_CANONICAL
}

// Season stat aggregation from box-score lines. Rates are null when the denominator
// is zero (no AB / no IP) so the UI can show a dash instead of NaN.

export interface WpblBattingTotals {
  g: number; ab: number; r: number; h: number; doubles: number; triples: number; hr: number
  rbi: number; bb: number; so: number; sb: number; hbp: number; cs: number; sf: number
  /** Sac hits (bunts). Carried so `plateAppearances` can be right, and shown beside SF on the
   *  board. It is not in OBP's denominator and must not be added to one. */
  sh: number
  /** Grounded into a double play. */
  gdp: number
  tb: number
  /** Extra-base hits: doubles, triples and home runs. */
  xbh: number
  /** Intentional walks. Already counted inside `bb`; carried so the board can say how many. */
  ibb: number
  avg: number | null; obp: number | null; slg: number | null; ops: number | null
  /** Isolated power, SLG minus AVG: extra bases per at-bat, so a singles hitter reads near zero. */
  iso: number | null
  /** Batting average on balls in play. Mostly luck and speed over a season this short, which is
   *  the point of showing it: a .450 BABIP says the average above it will not hold. */
  babip: number | null
  /** Strikeouts and walks per PLATE APPEARANCE, via `plateAppearances`, the same denominator
   *  the percentile strip's K% uses so the two cannot disagree. */
  kPct: number | null
  bbPct: number | null
  /** Steals over attempts. Null with no attempt, rather than 0%, which would read as a failure. */
  sbPct: number | null
  /**
   * Runners left on base, **team rows only**, filled in by the caller from the game row.
   * Always null here; see the note in `sumBatting`.
   */
  lob: number | null
  /** How the balls in play left the bat (`BattedBalls`), and each kind's share of them. */
  batted?: BattedBalls
  /** The player's priced season (derive/playerValue.ts), joined on by the Players board for the
   *  Value view's columns. Absent everywhere else, where those columns dash. */
  value?: WpblValueTotals | null
  gbPct: number | null
  ldPct: number | null
  fbPct: number | null
  puPct: number | null
  /** What the batter saw, pitch by pitch (`PitchMix`), and the rates built on it. */
  mix?: PitchMix
  pPerPa: number | null
  swingPct: number | null
  whiffPct: number | null
  /** At the plate with runners on (`Situ`), and the columns on it. */
  situ?: Situ
  rispPa: number | null
  rispAvg: number | null
  rispOps: number | null
  r3: number | null
  r3s: number | null
  r3Pct: number | null
  rbi2: number | null
}

// ─── Batted balls ──────────────────────────────────────────────────────────────
// RETROWPBL'S, NOT THE BOX SCORE'S. No line carries how a ball left the bat; RetroWPBL's scorer
// called every ball in play from video (wpbl_play_details), so these are counted off the play log
// by the job that stores each season (derive/playerSeasons.ts) and ride on the stored counts.
// A total built from the lines alone has none, and its shares are null, which the board prints as
// a dash: a share it cannot back is never shown as 0%. The denominator is the balls RetroWPBL
// classified, so the four always add to 100%.

/** Ground balls, line drives, fly balls and pop-ups. */
export const BATTED_BALL_KEYS = ['gb', 'ld', 'fb', 'pu'] as const
export type BattedBalls = Record<typeof BATTED_BALL_KEYS[number], number>

/** Each kind's share of the classified balls in play; all null without the counts or with none. */
export function battedBallShares(b: BattedBalls | undefined): { gbPct: number | null; ldPct: number | null; fbPct: number | null; puPct: number | null } {
  const n = b ? b.gb + b.ld + b.fb + b.pu : 0
  if (!b || n === 0) return { gbPct: null, ldPct: null, fbPct: null, puPct: null }
  return { gbPct: b.gb / n, ldPct: b.ld / n, fbPct: b.fb / n, puPct: b.pu / n }
}

/** Two sets of counts added; either missing leaves the other (a player with no postseason row). */
export function addBattedBalls(a: BattedBalls | undefined, b: BattedBalls | undefined): BattedBalls | undefined {
  if (!a || !b) return a ?? b
  return { gb: a.gb + b.gb, ld: a.ld + b.ld, fb: a.fb + b.fb, pu: a.pu + b.pu }
}

// ─── Pitch mix ─────────────────────────────────────────────────────────────────
// OFF THE PLAY LOG'S PITCH SEQUENCES, the same letters the Pitch by pitch board reads
// (derive/pitchMix.ts counts them with that board's own decoder), so Whiff% in the Players table and
// on that board are one division of the same integers. No box-score line says how many pitches a
// batter saw, so like the batted balls these ride on the stored counts, and a total built from the
// lines alone has none and prints a dash.

/** Plate appearances with a sequence, pitches in them, swings, swings missed, and called strikes;
 *  then, per plate appearance, a first-pitch strike (`fps`), a two-strike count reached (`two`) and
 *  struck out from (`twoK`), and a three-ball count reached (`three`). The last four came in with
 *  PLAYER_SEASONS_VERSION 10; a mix stored before then has none and its rates print a dash. */
export const PITCH_MIX_KEYS = ['pa', 'n', 'swing', 'whiff', 'called', 'fps', 'two', 'twoK', 'three'] as const
export type PitchMix = Record<typeof PITCH_MIX_KEYS[number], number>

export interface PitchMixRates {
  pPerPa: number | null; swingPct: number | null; whiffPct: number | null; cswPct: number | null
  fStrikePct: number | null; putAwayPct: number | null; threeBallPct: number | null
}

/** The rates on a pitch mix; all null without one. CSW% is called plus swinging strikes over pitches.
 *  F-Strike% and Putaway% are the Pitch by pitch board's (`firstPitchStrike`, `reachedTwoStrikes` in
 *  league/pitches.ts): first-pitch strikes over plate appearances, and strikeouts over the plate
 *  appearances that reached two strikes. 3-ball% is the share that reached a three-ball count. */
export function pitchMixRates(m: PitchMix | undefined): PitchMixRates {
  if (!m) return { pPerPa: null, swingPct: null, whiffPct: null, cswPct: null, fStrikePct: null, putAwayPct: null, threeBallPct: null }
  // `fps` absent is a mix stored before the count existed: no figure, never 0%.
  const later = m.fps != null && m.pa > 0
  return {
    pPerPa: m.pa > 0 ? m.n / m.pa : null,
    swingPct: m.n > 0 ? m.swing / m.n : null,
    whiffPct: m.swing > 0 ? m.whiff / m.swing : null,
    cswPct: m.n > 0 ? (m.called + m.whiff) / m.n : null,
    fStrikePct: later ? m.fps / m.pa : null,
    putAwayPct: later && m.two > 0 ? m.twoK / m.two : null,
    threeBallPct: later ? m.three / m.pa : null,
  }
}

/** Runners on base when a reliever came in, and how many of them scored on the reliever's watch
 *  (derive/inherited.ts). Off the play log like the pitch mix, so it rides on the stored counts. */
export interface Inherited { ir: number; is: number }

export function addInherited(a: Inherited | undefined, b: Inherited | undefined): Inherited | undefined {
  if (!a || !b) return a ?? b
  return { ir: a.ir + b.ir, is: a.is + b.is }
}

/** IR, and the share who scored; null without the counts, and IR-S% null with none inherited. */
export function inheritedRates(i: Inherited | undefined): { ir: number | null; irsPct: number | null } {
  return { ir: i ? i.ir : null, irsPct: i && i.ir > 0 ? i.is / i.ir : null }
}

/** Two pitch mixes added; either missing leaves the other. */
export function addPitchMix(a: PitchMix | undefined, b: PitchMix | undefined): PitchMix | undefined {
  if (!a || !b) return a ?? b
  const out = {} as PitchMix
  for (const k of PITCH_MIX_KEYS) out[k] = (a[k] ?? 0) + (b[k] ?? 0)
  return out
}

// ─── The mound ─────────────────────────────────────────────────────────────────
// A pitcher's counts that only the play log can give, by inning and by appearance rather than by
// pitch (derive/mound.ts): how innings went, the running game against them, and the relief roles.
// Ride on the stored counts like the pitch mix, so a total built from the lines alone prints dashes.

/**
 * `inn` innings the pitcher began (faced the half's first batter), `clean` of those that went
 * three up, three down, `lo` / `loOn` leadoff batters faced and reached; `sb` / `cs` / `po` steals,
 * caught stealing and runners picked off with the pitcher on the mound, `pko` pickoff throws
 * (RetroWPBL's); `hld` / `bs` holds and blown saves, `sd` / `md` shutdowns and meltdowns.
 */
export const MOUND_KEYS = ['inn', 'clean', 'lo', 'loOn', 'sb', 'cs', 'po', 'pko', 'hld', 'bs', 'sd', 'md'] as const
export type Mound = Record<typeof MOUND_KEYS[number], number>
export const NO_MOUND: Mound = { inn: 0, clean: 0, lo: 0, loOn: 0, sb: 0, cs: 0, po: 0, pko: 0, hld: 0, bs: 0, sd: 0, md: 0 }

export function addMound(a: Mound | undefined, b: Mound | undefined): Mound | undefined {
  if (!a || !b) return a ?? b
  const out = {} as Mound
  for (const k of MOUND_KEYS) out[k] = a[k] + b[k]
  return out
}

export interface MoundRates {
  inn123: number | null; cleanPct: number | null; loOnPct: number | null
  sbA: number | null; csA: number | null; sbPctA: number | null; po: number | null; pko: number | null
  hld: number | null; bs: number | null; sd: number | null; md: number | null
}

/** The columns on the mound counts; all null without them, so a line-only total prints dashes. */
export function moundRates(m: Mound | undefined): MoundRates {
  if (!m) return { inn123: null, cleanPct: null, loOnPct: null, sbA: null, csA: null, sbPctA: null, po: null, pko: null, hld: null, bs: null, sd: null, md: null }
  return {
    inn123: m.clean, cleanPct: m.inn > 0 ? m.clean / m.inn : null, loOnPct: m.lo > 0 ? m.loOn / m.lo : null,
    sbA: m.sb, csA: m.cs, sbPctA: m.sb + m.cs > 0 ? m.sb / (m.sb + m.cs) : null, po: m.po, pko: m.pko,
    hld: m.hld, bs: m.bs, sd: m.sd, md: m.md,
  }
}

// ─── With runners on ──────────────────────────────────────────────────────────
// A batter's (and a team's) plate appearances in the spots that score runs, off the play log
// (derive/situational.ts). Counts, so they add across games and ride on the stored seasons.

/**
 * `rpa` plate appearances with a runner on second or third, and the line in them (`rab`, `rh`,
 * `rtb`, `rbb`, `rhbp`, `rsf`); `r3` plate appearances with a runner on third and fewer than two
 * out, `r3s` those on which that runner scored; `rbi2` runs driven in with two out.
 */
export const SITU_KEYS = ['rpa', 'rab', 'rh', 'rtb', 'rbb', 'rhbp', 'rsf', 'r3', 'r3s', 'rbi2'] as const
export type Situ = Record<typeof SITU_KEYS[number], number>
export const NO_SITU: Situ = { rpa: 0, rab: 0, rh: 0, rtb: 0, rbb: 0, rhbp: 0, rsf: 0, r3: 0, r3s: 0, rbi2: 0 }

export function addSitu(a: Situ | undefined, b: Situ | undefined): Situ | undefined {
  if (!a || !b) return a ?? b
  const out = {} as Situ
  for (const k of SITU_KEYS) out[k] = a[k] + b[k]
  return out
}

export interface SituRates {
  rispPa: number | null; rispAvg: number | null; rispOps: number | null
  r3: number | null; r3s: number | null; r3Pct: number | null; rbi2: number | null
}

/** The columns on the counts; all null without them, so a line-only total prints dashes. AVG, OBP
 *  and SLG by the site's own definitions (src/league/rates.ts), so .300 with RISP means what .300 does. */
export function situRates(c: Situ | undefined): SituRates {
  if (!c) return { rispPa: null, rispAvg: null, rispOps: null, r3: null, r3s: null, r3Pct: null, rbi2: null }
  const line = { ab: c.rab, h: c.rh, bb: c.rbb, hbp: c.rhbp, sf: c.rsf }
  const obp = obpOf(line), slg = slgOf({ tb: c.rtb, ab: c.rab })
  return {
    rispPa: c.rpa, rispAvg: avgOf(line), rispOps: obp != null && slg != null ? obp + slg : null,
    r3: c.r3, r3s: c.r3s, r3Pct: c.r3 > 0 ? c.r3s / c.r3 : null, rbi2: c.rbi2,
  }
}

export function sumBatting(lines: WpblBattingLine[], games: WpblSeasonGame[], scope: SeasonScope = 'regular'): WpblBattingTotals {
  return sumBattingRaw(scopedLines(lines, games, scope))
}

/** The counting half of a batting line, the part that adds. Everything else in
 *  `WpblBattingTotals` is derived from these by `battingFromCounts`, which is what lets the
 *  stored season rows (derive/playerSeasons.ts) keep only these and still print the same rates:
 *  the same function builds the rates on both paths. */
export const BATTING_COUNT_KEYS = ['g', 'ab', 'r', 'h', 'doubles', 'triples', 'hr', 'rbi', 'bb', 'so', 'sb', 'hbp', 'cs', 'sf', 'sh', 'gdp', 'ibb'] as const
export type WpblBattingCounts = Pick<WpblBattingTotals, typeof BATTING_COUNT_KEYS[number]> & { batted?: BattedBalls; mix?: PitchMix; situ?: Situ }

/** The arithmetic alone, on lines already known to be in scope. Internal, so the grouping
 *  helpers below can filter once for the whole league instead of once per player. */
function sumBattingRaw(lines: WpblBattingLine[]): WpblBattingTotals {
  const t = { g: lines.length, ab: 0, r: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0, sb: 0, hbp: 0, cs: 0, sf: 0, sh: 0, gdp: 0, ibb: 0 }
  for (const l of lines) {
    t.ab += l.ab; t.r += l.r; t.h += l.h; t.doubles += l.doubles; t.triples += l.triples; t.hr += l.hr
    t.rbi += l.rbi; t.bb += l.bb; t.so += l.so; t.sb += l.sb; t.hbp += l.hbp; t.cs += l.cs
    t.sf += l.sf; t.sh += l.sh; t.gdp += l.gdp ?? 0; t.ibb += l.ibb ?? 0
  }
  return battingFromCounts(t)
}

/** A batter's pitch-mix rates. CSW% is a pitcher's stat and stays off the batting total. */
function battingMix(m: PitchMix | undefined): { pPerPa: number | null; swingPct: number | null; whiffPct: number | null } {
  const { pPerPa, swingPct, whiffPct } = pitchMixRates(m)
  return { pPerPa, swingPct, whiffPct }
}

/** The rates from the counts. Every batting total on the site is built here. */
export function battingFromCounts(c: WpblBattingCounts): WpblBattingTotals {
  const t = { ...c }
  // The site's one definition of each (src/league/rates.ts), shared with MLB and the World Cup.
  const tb = totalBasesOf(t)
  const avg = avgOf(t)
  const obp = obpOf(t)
  const slg = slgOf({ tb, ab: t.ab })
  const ops = opsOf({ ...t, tb })
  const iso = avg != null && slg != null ? slg - avg : null
  // SF stays in the denominator (a fly ball caught is a ball in play) and SH stays out, the
  // standard definition; a bunt is a sacrifice rather than an attempt to reach.
  const bip = t.ab - t.so - t.hr + t.sf
  const babip = bip > 0 ? (t.h - t.hr) / bip : null
  const pa = plateAppearances(t)
  const kPct = pa > 0 ? t.so / pa : null
  const bbPct = pa > 0 ? t.bb / pa : null
  const sbPct = t.sb + t.cs > 0 ? t.sb / (t.sb + t.cs) : null
  // LOB is deliberately null and never summed from the lines. Two reasons: the feed sends a
  // per-player `lob` but has never populated it (every row in the table is 0), and even a
  // populated one wouldn't add up to the team's LOB: individual LOB charges the same stranded
  // runner to every batter who came up while that runner was aboard, so the sum overcounts.
  // The team number lives on wpbl_games (home_lob/away_lob); StatsView fills it in there.
  return { ...t, tb, xbh: t.doubles + t.triples + t.hr, avg, obp, slg, ops, iso, babip, kPct, bbPct, sbPct, lob: null, ...battedBallShares(t.batted), ...battingMix(t.mix), ...situRates(t.situ) }
}

// ─── Fielding ──────────────────────────────────────────────────────────────────
export interface WpblFieldingTotals {
  g: number; po: number; a: number; e: number; pb: number; sba: number; dp: number
  /** Total chances, PO + A + E: the denominator of FPCT, and how much fielding a line holds. */
  tc: number
  fpct: number | null   // fielding %: (PO + A) / (PO + A + E)
  /** The running game, on a row that caught. Null on anyone else, so a shortstop reads as a dash
   *  rather than as the fewest steals allowed. Only the Fielding board fills it in. */
  catching?: CatcherRunningGame | null
  /** Double plays a TEAM turned, on a team row. `dp` there would count each fielder on the play. */
  dpTurned?: number | null
  /** Defensive efficiency on a TEAM row: the share of balls in play the defense turned into outs,
   *  1 − (H − HR + E) / (BF − BB − SO − HBP − HR), Baseball Prospectus' form with errors charged. */
  der?: number | null
  /** Outs played in the field, from the WAR engine's fielding ledger: at the position the board's
   *  filter names, or everywhere without one. Regular season only, like that engine; null where it
   *  is not to hand. Only the Fielding board fills it in. */
  fieldOuts?: number | null
}

export interface CatcherRunningGame {
  /** Steals allowed while catching, off `sba` on the lines where they caught. */
  sba: number
  /** Runners thrown out, from the play log. Null where it is not to hand or not measured. */
  cs: number | null
  /** Catcher ERA (`catcherEra` in derive/playerValue.ts), regular season only like the throw-outs. */
  cera?: number | null
}

/** Caught-stealing rate over steals allowed plus throw-outs. Null before an attempt or a play log. */
export function caughtStealingPct(c: CatcherRunningGame | null | undefined): number | null {
  if (!c || c.cs == null || c.sba + c.cs === 0) return null
  return c.cs / (c.sba + c.cs)
}

/**
 * Steals allowed per catcher and per team, counting only the lines of whoever caught that game.
 *
 * THE FEED CHARGES EVERY STEAL TWICE. In all 80 team-games of 2026 a team's `sba` is exactly double
 * the steals against it: once on the catcher, once on the pitcher. Summed straight, a team reads
 * twice what it allowed, and a board ranks pitchers beside catchers on a catcher's stat. A player
 * who never caught is not in `byPlayer`; one who caught and allowed nothing is, at zero.
 */
export function catcherSteals(
  fielding: WpblFieldingLine[], batting: WpblBattingLine[], games: WpblSeasonGame[], scope: SeasonScope = 'regular',
): { byPlayer: Map<string, number>; byTeam: Map<string, number> } {
  const byPlayer = new Map<string, number>(), byTeam = new Map<string, number>()
  const caught = new Set<string>()
  for (const l of scopedLines(batting, games, scope)) {
    if (!caughtIn(l.position)) continue
    caught.add(`${l.game_id}|${l.player_id}`)
    if (!byPlayer.has(l.player_id)) byPlayer.set(l.player_id, 0)
  }
  for (const l of scopedLines(fielding, games, scope)) {
    if (!caught.has(`${l.game_id}|${l.player_id}`)) continue
    byPlayer.set(l.player_id, (byPlayer.get(l.player_id) ?? 0) + l.sba)
    if (l.team_id) byTeam.set(l.team_id, (byTeam.get(l.team_id) ?? 0) + l.sba)
  }
  return { byPlayer, byTeam }
}

// Scoped like `sumBatting` / `sumPitching`, and for the same reason: a fielding line carries a
// `game_id` and nothing else about the game, so without the schedule a semifinal's putouts and
// errors fold straight into the season line. This was the one summary left unscoped, so a
// finalist's fielding on her player page counted her postseason while her batting and pitching
// beside it did not. `games` is REQUIRED to keep forgetting it from being silent.
export function sumFielding(lines: WpblFieldingLine[], games: WpblSeasonGame[], scope: SeasonScope = 'regular'): WpblFieldingTotals {
  return sumFieldingRaw(scopedLines(lines, games, scope))
}

function sumFieldingRaw(lines: WpblFieldingLine[]): WpblFieldingTotals {
  const t = { g: lines.length, po: 0, a: 0, e: 0, pb: 0, sba: 0, dp: 0 }
  for (const l of lines) {
    t.po += l.po; t.a += l.a; t.e += l.e; t.pb += l.pb; t.sba += l.sba; t.dp += l.dp
  }
  const tc = t.po + t.a + t.e
  const fpct = tc > 0 ? (t.po + t.a) / tc : null
  return { ...t, tc, fpct }
}

/** The games each player appeared in, off every kind of box-score line, scoped.
 *
 *  THIS, AND NEVER A COUNT OF FIELDING LINES, IS A FIELDER'S G. The feed writes a fielding line
 *  only for a game in which the player recorded something: of 752 lines in 2026 not one is all
 *  zeros. So `sumFielding`'s own `g` is "games with a chance", and a shortstop who handled
 *  nothing on three nights reads three games short. Batting and pitching lines are written for
 *  every appearance, so the union of all three is the games actually played. */
export function gamesAppeared(
  lines: readonly { game_id: string; player_id: string }[][],
  games: WpblSeasonGame[], scope: SeasonScope = 'regular',
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const set of lines) {
    for (const l of scopedLines(set as { game_id: string; player_id: string }[], games, scope)) {
      let s = out.get(l.player_id)
      if (!s) { s = new Set(); out.set(l.player_id, s) }
      s.add(l.game_id)
    }
  }
  return out
}

export interface WpblPitchingTotals {
  g: number; outs: number; h: number; r: number; er: number; bb: number; so: number; hr: number
  w: number; l: number; s: number
  /** As on the batting totals: the priced season, for the Value view. */
  value?: WpblValueTotals | null
  /** All five arrive on every pitching line and are summed so the boards can say how much work
   *  an outing was, not only what it gave up. `gs` separates a starter from a reliever, which
   *  nothing else here does. */
  bf: number; pitches: number; strikes: number; gs: number; hbp: number; wp: number; bk: number
  /** Sacrifice bunts against: not a ball in play, so out of `babip`. 0 on a line written before
   *  the column existed (migration 20261123090000), which is the old arithmetic. */
  sh: number
  /** Share of pitches thrown for strikes. The one rate the pitch counts make possible, and
   *  the closest thing to a command number the box score can give. Null before a pitch. */
  strikePct: number | null
  /** Earned runs per `ERA_BASIS_CANONICAL` innings, always, whatever the reader has the site set to. See
   *  `ERA_BASIS_CANONICAL`: everything downstream scales this one number, so there is exactly
   *  one place a per-7 figure can come from and no way for two surfaces to disagree. */
  era: number | null
  whip: number | null
  /** Strikeouts per `ERA_BASIS_CANONICAL` innings, canonical for the same reason `era` is.
   *  The field name is historical and does not mean per 9. Renaming it would touch the stats
   *  board, the percentile strip, the share cards and the Discord card for no gain, since every
   *  label a reader sees comes from `kRateLabel(basis)` and already moves on its own. */
  k9: number | null
  /** Strikeout-to-walk ratio. Null when nobody has walked, since the ratio has no value. */
  kbb: number | null
  /** Per batter faced, not per inning: a pitcher behind a poor defense faces more batters per
   *  inning, which inflates K/7 without the pitcher doing anything better. */
  kPct: number | null
  bbPct: number | null
  kbbPct: number | null
  /** Home runs per `ERA_BASIS_CANONICAL` innings, stored like `k9` and for the same reason: the
   *  display scales it to the reader's basis. There is deliberately no walks-per-inning twin:
   *  `bbPct` measures the same thing without charging a pitcher for the extra batters that hits
   *  allowed bring to the plate. */
  hr9: number | null
  /** BABIP against, on the batting side's definition: sacrifice flies are balls in play and
   *  sacrifice bunts are not. Until Nov 23, 2026 the line had no `sh`, every bunt counted, and the
   *  league read .368 here against .371 on Hitting for the same balls. */
  babip: number | null
  /** Batted balls against (`BattedBalls`, RetroWPBL's), and each kind's share. */
  batted?: BattedBalls
  gbPct: number | null
  ldPct: number | null
  fbPct: number | null
  puPct: number | null
  /** Pitches per batter faced, from the box score's own pitch count, so it needs no play log. */
  pPerBf: number | null
  /** Pitches per inning, from the same count over the outs: the box score's alone. */
  pPerIp: number | null
  /** What batters did against these pitches (`PitchMix`), and the rates built on it. */
  mix?: PitchMix
  whiffPct: number | null
  cswPct: number | null
  fStrikePct: number | null
  putAwayPct: number | null
  threeBallPct: number | null
  /** Inherited runners (`Inherited`), and the rates built on them. */
  inherited?: Inherited
  ir: number | null
  irsPct: number | null
  /** Innings, the running game and relief roles off the play log (`Mound`), and the columns on them. */
  mound?: Mound
  inn123: number | null
  cleanPct: number | null
  loOnPct: number | null
  sbA: number | null
  csA: number | null
  sbPctA: number | null
  po: number | null
  pko: number | null
  hld: number | null
  bs: number | null
  sd: number | null
  md: number | null
}

export function sumPitching(lines: WpblPitchingLine[], games: WpblSeasonGame[], scope: SeasonScope = 'regular'): WpblPitchingTotals {
  return sumPitchingRaw(scopedLines(lines, games, scope))
}

/** The counting half of a pitching line; see `BATTING_COUNT_KEYS`. */
export const PITCHING_COUNT_KEYS = ['g', 'outs', 'h', 'r', 'er', 'bb', 'so', 'hr', 'w', 'l', 's', 'bf', 'pitches', 'strikes', 'gs', 'hbp', 'wp', 'bk', 'sh'] as const
export type WpblPitchingCounts = Pick<WpblPitchingTotals, typeof PITCHING_COUNT_KEYS[number]> & { batted?: BattedBalls; mix?: PitchMix; inherited?: Inherited; mound?: Mound }

/** The arithmetic alone; see `sumBattingRaw`. */
function sumPitchingRaw(lines: WpblPitchingLine[]): WpblPitchingTotals {
  const t = { g: lines.length, outs: 0, h: 0, r: 0, er: 0, bb: 0, so: 0, hr: 0, w: 0, l: 0, s: 0, bf: 0, pitches: 0, strikes: 0, gs: 0, hbp: 0, wp: 0, bk: 0, sh: 0 }
  for (const l of lines) {
    t.outs += l.outs; t.h += l.h; t.r += l.r; t.er += l.er; t.bb += l.bb; t.so += l.so; t.hr += l.hr
    // Nullish-coalesced, unlike the fields above: these are newer columns on the feed's line
    // and an older mirrored row can carry null where a fresh one carries 0.
    t.bf += l.bf ?? 0; t.pitches += l.pitches ?? 0; t.strikes += l.strikes ?? 0
    t.gs += l.gs ?? 0; t.hbp += l.hbp ?? 0; t.wp += l.wp ?? 0; t.bk += l.bk ?? 0; t.sh += l.sh ?? 0
    if (l.decision === 'W') t.w++
    else if (l.decision === 'L') t.l++
    else if (l.decision === 'S') t.s++
  }
  return pitchingFromCounts(t)
}

/** The rates from the counts; see `battingFromCounts`. */
export function pitchingFromCounts(c: WpblPitchingCounts): WpblPitchingTotals {
  // `sh` defaults for a stored season row written before it was a count (PLAYER_SEASONS_VERSION 3).
  const t = { ...c, sh: c.sh ?? 0 }
  // On ERA_BASIS_CANONICAL, the league's own basis; see there for why it is not a setting.
  const era = perInnings(t.er, t.outs, ERA_BASIS_CANONICAL)
  const whip = whipOf(t)
  const k9 = perInnings(t.so, t.outs, ERA_BASIS_CANONICAL)
  // Null, not Infinity, on a staff that hasn't issued a walk: the ratio genuinely doesn't
  // exist, and fmtTwo renders null as the no-value dash rather than a nonsense number.
  const kbb = t.bb > 0 ? t.so / t.bb : null
  const strikePct = t.pitches > 0 ? t.strikes / t.pitches : null
  const kPct = t.bf > 0 ? t.so / t.bf : null
  const bbPct = t.bf > 0 ? t.bb / t.bf : null
  const kbbPct = kPct != null && bbPct != null ? kPct - bbPct : null
  const hr9 = perInnings(t.hr, t.outs, ERA_BASIS_CANONICAL)
  const bip = t.bf - t.bb - t.hbp - t.so - t.hr - t.sh
  const babip = bip > 0 ? (t.h - t.hr) / bip : null
  const pPerBf = t.bf > 0 && t.pitches > 0 ? t.pitches / t.bf : null
  const pPerIp = t.outs > 0 && t.pitches > 0 ? t.pitches / (t.outs / 3) : null
  const { whiffPct, cswPct, fStrikePct, putAwayPct, threeBallPct } = pitchMixRates(t.mix)
  return {
    ...t, era, whip, k9, kbb, strikePct, kPct, bbPct, kbbPct, hr9, babip, pPerBf, pPerIp, whiffPct, cswPct, fStrikePct, putAwayPct, threeBallPct,
    ...inheritedRates(t.inherited), ...moundRates(t.mound), ...battedBallShares(t.batted),
  }
}

// ─── FIP ───────────────────────────────────────────────────────────────────────
// Fielding independent pitching: ERA rebuilt from the three outcomes no fielder touches, so it
// separates a pitcher from the defense and the luck behind them.

/** Runs each fielding-independent outcome is worth against an average ball in play. Weighted
 *  in RUNS PER EVENT, not the familiar 13/3/2: those are MLB's run values multiplied by nine
 *  so the formula reads per nine innings, which is both the wrong run environment and the
 *  wrong basis here. `fipWeights` in derive/linearWeights.ts measures these from the league's
 *  own plays. MLB's, for comparison, are 13/9, 3/9 and -2/9. */
export interface FipWeights { hr: number; bb: number; k: number }

// Multiplying by the canonical basis puts FIP on the same basis as the stored ERA and keeps it
// linear in the basis, which is what lets `scaleToBasis` rescale it for display exactly as it
// does ERA.
function fipCore(t: Pick<WpblPitchingTotals, 'hr' | 'bb' | 'hbp' | 'so' | 'outs'>, w: FipWeights): number | null {
  const ip = t.outs / 3
  return ip > 0 ? ((w.hr * t.hr + w.bb * (t.bb + t.hbp) + w.k * t.so) / ip) * ERA_BASIS_CANONICAL : null
}

/** The constant that makes the league's FIP equal the league's ERA. Built from the same slice
 *  as the rows it is applied to, or a playoff FIP is centered on a regular season it is not
 *  being compared with. Null before an inning is pitched or before the weights exist. */
export function fipConstant(league: WpblPitchingTotals, w: FipWeights | null): number | null {
  const core = w ? fipCore(league, w) : null
  return core != null && league.era != null ? league.era - core : null
}

/** FIP on the canonical basis. Null without innings, weights, or a league to center it on. */
export function fip(t: WpblPitchingTotals, w: FipWeights | null, constant: number | null): number | null {
  const core = w ? fipCore(t, w) : null
  return core != null && constant != null ? core + constant : null
}

/** Trips to the plate: the honest measure of how much someone has played, and the unit
 *  every rate qualifier below is set in. AB throws away walks, and G counts a pinch-hitter's
 *  one swing as a full day.
 *
 *  Summed the way OBP's denominator is (see `sumBatting`) plus sac hits, which OBP leaves
 *  out on purpose and playing time does not. Exported so no call site derives its own copy:
 *  a copy taken from OBP's denominator drops `sh`, which the feed does report. */
export function plateAppearances(t: Pick<WpblBattingTotals, 'ab' | 'bb' | 'hbp' | 'sf' | 'sh'>): number {
  return t.ab + t.bb + t.hbp + t.sf + t.sh
}

/** Is this batting line a game the player played as a batter or fielder?
 *
 *  Every line with a plate appearance, plus a defensive sub or a pinch runner who never came up.
 *  Only a pitcher's empty line is left out: the box score lists a pitcher in every game they pitch,
 *  and those 136 rows (Nov 2026) are pitching games, not batting ones.
 *
 *  A plate-appearance filter alone was the player page's filter until Nov 2, 2026, and it dropped the
 *  other 22 empty lines with them: three runs scored by pinch runners and defensive subs, and the
 *  games themselves, so a page read 7 G where Home and the Stats table read 9. */
export function isBattingGame(l: Pick<WpblBattingLine, 'ab' | 'bb' | 'hbp' | 'sf' | 'sh' | 'position'>): boolean {
  if (plateAppearances(l) > 0) return true
  const parts = String(l.position ?? '').toLowerCase().split('/').map(s => s.trim()).filter(Boolean)
  return parts.length > 0 && !parts.every(p => p === 'p')
}

// ─── Rate-stat qualifiers ──────────────────────────────────────────────────────
// A fixed threshold (a flat 5 AB / 3 IP, say) stops meaning anything the moment the
// season moves past its first week: five games in, 5 AB is one game's work, so the OPS
// board fills with 4-for-5 cameos and the ERA board with three relievers tied at 0.00.
// So the bar SCALES with how far the season has actually gone, the way a real rate title
// does: MLB requires 3.1 PA per team game and 1 IP per team game.
//
// Both of ours are that rule with the one honest adjustment applied, 7 innings instead of 9.
// 3.1 x 7/9 = 2.41 PA, and 1.0 x 7/9 = 0.78 IP, rounded to 0.8. The check on the batting
// number is that it is the same share of full-time play MLB's is: a team gets roughly 30
// plate appearances in a 7-inning game, so one lineup slot is worth about 3.3 a game, and
// 2.4 is 73% of that, which is what 3.1 is of a nine-inning slot's 4.2.
//
// THE BATTING BAR IS PLATE APPEARANCES, NOT AT-BATS, and the unit is the whole point. AB
// discards every walk, so gating OPS (half of which is OBP) on it charges a patient hitter
// for the thing the stat exists to reward: 40 AB with 18 BB is more playing time than 55 AB
// with none, and an AB bar would qualify only the second. Both bars are in MLB's own units.
//
// The floors keep the opening days sane, and we scale off the LEAST-played team so a team
// with a game in hand can't push its own players below the line.
export const QUALIFY_MIN_GAMES = 2      // every team must have played this many before the bar applies
// The two 2.4s below are a coincidence and must not be folded into one constant: one is
// plate appearances per team game, the other is OUTS per team game (0.8 IP).
export const QUALIFY_PA_PER_GAME = 2.4  // MLB's 3.1 per team game, scaled to a 7-inning game
export const QUALIFY_OUTS_PER_GAME = 2.4 // 0.8 IP per team game (MLB's 1.0, scaled the same way)
export const QUALIFY_FLOOR_PA = 6
export const QUALIFY_FLOOR_OUTS = 9     // 3 IP
// MLB's fielding bar is two thirds of the team's games AT THE POSITION. A fielding line carries no
// position (see `positionsPlayed`), so this is two thirds of the team's games played in ANY role,
// which lets a regular DH qualify. That costs nothing: with no chances their FPCT is a dash, and
// a dash sinks to the bottom of every sort.
export const QUALIFY_FIELD_G_SHARE = 2 / 3

export interface WpblQualifiers {
  active: boolean    // whether to apply the bar at all
  teamGames: number  // games played by the least-played team
  minPa: number      // plate appearances needed for a batting rate title
  minOuts: number    // outs recorded needed for a pitching rate title
  minG: number       // games played needed for a fielding title
}

/** Regular-season games played (finals only) per team id.
 *
 *  Postseason games come out here too, and not just for tidiness: the qualifier thresholds
 *  scale off this number, so counting playoff games would raise the bar for a rate title in
 *  the middle of the postseason and quietly drop players off leaderboards they had already
 *  qualified for. */
function gamesPlayed(games: WpblGame[], scope: SeasonScope = 'regular'): Map<string, number> {
  const played = new Map<string, number>()
  for (const g of games) {
    if (g.status !== 'final') continue
    // THE DENOMINATOR HAS TO MOVE WITH THE NUMERATOR. On the postseason slice the bar has to
    // scale off postseason games, or a hitter needs a regular season's worth of plate
    // appearances to qualify for a rate title in a three-game series and the board is empty.
    if (scope === 'regular' && !countsInStandings(g)) continue
    if (scope === 'postseason' && !isPostseasonGame(g)) continue
    played.set(g.home_team_id, (played.get(g.home_team_id) ?? 0) + 1)
    played.set(g.away_team_id, (played.get(g.away_team_id) ?? 0) + 1)
  }
  return played
}

export function wpblQualifiers(teams: WpblTeam[], games: WpblGame[], scope: SeasonScope = 'regular'): WpblQualifiers {
  const inactive = { active: false, teamGames: 0, minPa: 0, minOuts: 0, minG: 0 }
  if (teams.length === 0) return inactive
  const played = gamesPlayed(games, scope)
  const teamGames = Math.min(...teams.map(t => played.get(t.id) ?? 0))
  if (teamGames < QUALIFY_MIN_GAMES) return inactive
  return {
    active: true,
    teamGames,
    minPa: Math.max(QUALIFY_FLOOR_PA, Math.round(QUALIFY_PA_PER_GAME * teamGames)),
    minOuts: Math.max(QUALIFY_FLOOR_OUTS, Math.round(QUALIFY_OUTS_PER_GAME * teamGames)),
    minG: Math.round(QUALIFY_FIELD_G_SHARE * teamGames),
  }
}

// ".278" (leading zero stripped) for AVG/OBP/SLG/OPS; dash when null.
export const fmtRate = (v: number | null): string => (v == null ? '—' : v.toFixed(3).replace(/^0(?=\.)/, ''))
// "3.24" for ERA/WHIP; dash when null. Rounded by hand because `toFixed` reads the binary value:
// 4.725 is stored a hair under, so it printed 4.72 beside the league's 4.73. toPrecision takes off
// that noise before the round, and nothing here has twelve real digits for it to disturb.
export const fmtTwo = (v: number | null): string =>
  (v == null ? '—' : (Math.round(Number((v * 100).toPrecision(12))) / 100).toFixed(2))
/** A share as a percent to one place, the precision K% and BB% are conventionally quoted at. */
export const fmtPct = (v: number | null): string =>
  // A true minus, as `fmtSigned` uses: K-BB% goes negative for a pitcher who walks more than they strike out.
  v == null ? '—' : `${(v * 100).toFixed(1)}%`.replace(/^-/, '−')

/** A signed run differential: "+26", "\u221217", "0".
 *
 *  The sign is a true minus (U+2212), not a hyphen. Measured, the two have the identical
 *  advance here. The difference is the GLYPH inside it: a hyphen is a short dash centered in
 *  a digit-width slot, so it leaves air on both sides and reads as "- 17" where the plus,
 *  drawn to fill its slot, reads as "+26". U+2212 is the minus built to match the plus. */
export const fmtSigned = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : '0')

// ─── League leaders ─────────────────────────────────────────────────────────────
// Group every box-score line by player and total it, attaching the player. One entry
// per player who has logged at least one line; the home view ranks these per stat.

/** Each player's team over the lines handed in: the one they played the most games for.
 *
 *  A roster row's `team_id` is where a player is NOW, and the offseason moves it. In November
 *  2026 Alyssa Zettlemoyer was traded to Boston, and the 2026 Players board filed her whole New
 *  York season under Boston, a team she has never played a game for. Every board that names a
 *  team for a season's figures takes it from here; the roster stays the answer for "now".
 *
 *  One team per player, not a row per club: the stored season rows hold one total per player,
 *  so a split line would exist on one read path and not the other. A tie goes to the team the
 *  roster holds now, when it is one of them (a traded player's newer team), then to the id, so
 *  the answer never depends on the order the lines arrived in. Both slices count: the team is a
 *  fact about the season, not about the scope chips. */
export function seasonClubs(
  batting: readonly Pick<WpblBattingLine, 'player_id' | 'team_id' | 'game_id'>[],
  pitching: readonly Pick<WpblPitchingLine, 'player_id' | 'team_id' | 'game_id'>[],
  players: readonly Pick<WpblPlayer, 'id' | 'team_id'>[],
): Map<string, string> {
  const gamesBy = new Map<string, Map<string, Set<string>>>()
  for (const l of [...batting, ...pitching]) {
    if (!l.team_id) continue
    let clubs = gamesBy.get(l.player_id)
    if (!clubs) gamesBy.set(l.player_id, clubs = new Map())
    let ids = clubs.get(l.team_id)
    if (!ids) clubs.set(l.team_id, ids = new Set())
    ids.add(l.game_id)
  }
  const now = new Map(players.map(p => [p.id, p.team_id]))
  const out = new Map<string, string>()
  for (const [pid, clubs] of gamesBy) {
    const isNow = (club: string) => Number(club === now.get(pid))
    const ranked = [...clubs].map(([club, ids]) => ({ club, n: ids.size }))
      .sort((a, b) => b.n - a.n || isNow(b.club) - isNow(a.club) || (a.club < b.club ? -1 : a.club > b.club ? 1 : 0))
    out.set(pid, ranked[0].club)
  }
  return out
}

/** The players as a season's boards should label them: `team_id` replaced by `seasonClubs`'s
 *  answer, the same object where it already agrees or the player has no line. A board handed
 *  these must open the roster's own record when a row is clicked: the player page is about now. */
export function withSeasonClubs<P extends Pick<WpblPlayer, 'id' | 'team_id'>>(players: P[], clubs: ReadonlyMap<string, string>): P[] {
  return players.map(p => {
    const club = clubs.get(p.id)
    return club && club !== p.team_id ? { ...p, team_id: club } : p
  })
}

export interface WpblBatSeason { player: WpblPlayer; totals: WpblBattingTotals }
export interface WpblPitSeason { player: WpblPlayer; totals: WpblPitchingTotals }
export interface WpblFldSeason { player: WpblPlayer; totals: WpblFieldingTotals }

export function aggregateBatting(players: WpblPlayer[], lines: WpblBattingLine[], games: WpblSeasonGame[], scope: SeasonScope = 'regular'): WpblBatSeason[] {
  const pmap = new Map(players.map(p => [p.id, p]))
  const byPlayer = new Map<string, WpblBattingLine[]>()
  for (const l of scopedLines(lines, games, scope)) {
    const arr = byPlayer.get(l.player_id) ?? []
    arr.push(l); byPlayer.set(l.player_id, arr)
  }
  const out: WpblBatSeason[] = []
  for (const [pid, ls] of byPlayer) {
    const player = pmap.get(pid)
    if (player) out.push({ player, totals: sumBattingRaw(ls) })
  }
  return out
}

export function aggregatePitching(players: WpblPlayer[], lines: WpblPitchingLine[], games: WpblSeasonGame[], scope: SeasonScope = 'regular'): WpblPitSeason[] {
  const pmap = new Map(players.map(p => [p.id, p]))
  const byPlayer = new Map<string, WpblPitchingLine[]>()
  for (const l of scopedLines(lines, games, scope)) {
    const arr = byPlayer.get(l.player_id) ?? []
    arr.push(l); byPlayer.set(l.player_id, arr)
  }
  const out: WpblPitSeason[] = []
  for (const [pid, ls] of byPlayer) {
    const player = pmap.get(pid)
    if (player) out.push({ player, totals: sumPitchingRaw(ls) })
  }
  return out
}

/** Every player with a fielding line in scope, their fielding summed and `g` replaced by the games
 *  they appeared in (see `gamesAppeared`), so it takes the batting and pitching lines as well. */
export function aggregateFielding(
  players: WpblPlayer[], fielding: WpblFieldingLine[],
  batting: WpblBattingLine[], pitching: WpblPitchingLine[],
  games: WpblSeasonGame[], scope: SeasonScope = 'regular',
): WpblFldSeason[] {
  const pmap = new Map(players.map(p => [p.id, p]))
  const appeared = gamesAppeared([fielding, batting, pitching], games, scope)
  const byPlayer = new Map<string, WpblFieldingLine[]>()
  for (const l of scopedLines(fielding, games, scope)) {
    const arr = byPlayer.get(l.player_id) ?? []
    arr.push(l); byPlayer.set(l.player_id, arr)
  }
  const out: WpblFldSeason[] = []
  for (const [pid, ls] of byPlayer) {
    const player = pmap.get(pid)
    if (!player) continue
    const totals = sumFieldingRaw(ls)
    totals.g = appeared.get(pid)?.size ?? totals.g
    out.push({ player, totals })
  }
  return out
}

// ─── Team season comparison (game-preview matchup bars) ──────────────────────────
// The WPBL analogue of the MLB app's fetchTeamSeasonStats: each team's season totals,
// ranked against the rest of the league so the game-preview card can draw a diverging
// bar per stat (bar length = position in the league range, always growing toward
// "better", including ERA/WHIP where the lower number wins). Computed client-side from
// the same box-score lines the leaders read, so it needs no extra fetch beyond what Home
// already caches.

export type WpblTeamStatKey = 'avg' | 'obp' | 'slg' | 'ops' | 'rpg' | 'hr' | 'era' | 'whip' | 'k9'

export interface WpblTeamStatValue {
  display: string
  rank: number          // 1 = best in the league; ties share the better rank
  pct: number           // 0 = worst, 1 = best (already direction-aware)
}

export type WpblTeamSeasonStats = Partial<Record<WpblTeamStatKey, WpblTeamStatValue>>

export interface WpblTeamStatDef {
  key: WpblTeamStatKey
  label: string
  group: 'hitting' | 'pitching'
  better: 'high' | 'low'
}

// Render order for the comparison table. The K label below is a PLACEHOLDER and never
// reaches a screen: every consumer swaps it for `kRateLabel(basis)` at render, because the
// denominator moves with the reader's setting.
export const WPBL_TEAM_STAT_DEFS: WpblTeamStatDef[] = [
  { key: 'avg',  label: 'AVG',  group: 'hitting',  better: 'high' },
  { key: 'obp',  label: 'OBP',  group: 'hitting',  better: 'high' },
  { key: 'slg',  label: 'SLG',  group: 'hitting',  better: 'high' },
  { key: 'ops',  label: 'OPS',  group: 'hitting',  better: 'high' },
  { key: 'hr',   label: 'HR',   group: 'hitting',  better: 'high' },
  { key: 'rpg',  label: 'R/G',  group: 'hitting',  better: 'high' },
  { key: 'era',  label: 'ERA',  group: 'pitching', better: 'low'  },
  { key: 'whip', label: 'WHIP', group: 'pitching', better: 'low'  },
  { key: 'k9',   label: 'K/9',  group: 'pitching', better: 'high' },
]

// Per-team, per-stat ranked values for every team that has logged box-score lines. A team
// with no lines yet (opening days) simply isn't in the map, so the preview shows a dash on
// that side. Ranks and bar scales are over the teams that HAVE played, so early in the
// season the comparison is still meaningful between two teams that have both taken the field.
export function computeWpblTeamStats(
  teams: WpblTeam[],
  games: WpblGame[],
  batting: WpblBattingLine[],
  pitching: WpblPitchingLine[],
  /** What ERA and K/9 are shown on. Defaults to the league's basis, so a caller that has no
   *  reader to ask (a share card, a bot) gets the league's numbers without opting in. */
  basis: EraBasis = ERA_BASIS_CANONICAL,
  /** Which slice of the season. Defaults to regular, so every existing caller is unchanged. */
  scope: SeasonScope = 'regular',
): Map<string, WpblTeamSeasonStats> {
  // Games each team has played IN THIS SLICE, the denominator for R/G. It has to move in step
  // with the numerator, or a finalist's playoff runs end up divided by a regular-season count.
  // Shares the helper above so the two counts cannot drift apart.
  const played = gamesPlayed(games, scope)

  const batByTeam = new Map<string, WpblBattingLine[]>()
  for (const l of scopedLines(batting, games, scope)) {
    if (!l.team_id) continue
    const a = batByTeam.get(l.team_id) ?? []; a.push(l); batByTeam.set(l.team_id, a)
  }
  const pitByTeam = new Map<string, WpblPitchingLine[]>()
  for (const l of scopedLines(pitching, games, scope)) {
    if (!l.team_id) continue
    const a = pitByTeam.get(l.team_id) ?? []; a.push(l); pitByTeam.set(l.team_id, a)
  }

  // Raw numeric value per stat per team; null values are simply left out (dash in the UI).
  const raw = new Map<WpblTeamStatKey, Map<string, number>>()
  const put = (key: WpblTeamStatKey, teamId: string, value: number | null) => {
    if (value == null || !Number.isFinite(value)) return
    if (!raw.has(key)) raw.set(key, new Map())
    raw.get(key)!.set(teamId, value)
  }

  for (const t of teams) {
    const bt = sumBattingRaw(batByTeam.get(t.id) ?? [])
    put('avg', t.id, bt.avg)
    put('obp', t.id, bt.obp)
    put('slg', t.id, bt.slg)
    put('ops', t.id, bt.ops)
    if (bt.ab > 0 || bt.h > 0) put('hr', t.id, bt.hr)
    const gp = played.get(t.id) ?? 0
    if (gp > 0) put('rpg', t.id, bt.r / gp)

    const pt = sumPitchingRaw(pitByTeam.get(t.id) ?? [])
    // Rescaled here rather than at the render site because this map holds FORMATTED strings
    // as well as numbers, and formatting a per-9 value under a K/7 heading is the exact
    // mismatch the setting exists to avoid.
    put('era', t.id, scaleToBasis(pt.era, basis))
    put('whip', t.id, pt.whip)
    put('k9', t.id, scaleToBasis(pt.k9, basis))
  }

  const fmt: Record<WpblTeamStatKey, (n: number) => string> = {
    avg: fmtRate, obp: fmtRate, slg: fmtRate, ops: fmtRate,
    rpg: n => n.toFixed(1),
    hr: n => String(Math.round(n)),
    era: n => n.toFixed(2),
    whip: n => n.toFixed(2),
    k9: n => n.toFixed(1),
  }

  return rankTeamStats(raw, WPBL_TEAM_STAT_DEFS, fmt)
}
