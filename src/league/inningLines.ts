import type { League, LeagueGame, PlayDetails, RunValuePlay } from './types'
import { isBunt, isCatcherInterference, isSacBunt } from './sacrifice'

/**
 * One pitcher's work in one half-inning, built from the play log: the finder's third grain.
 *
 * WHY A LINE AND NOT A QUERY OVER PLAYS. The finder already knows how to filter, sort, tally and
 * cut lines by team, opponent, venue and season scope, and every one of those reads `game_id`,
 * `player_id` and `team_id` off a row. Folding the plays into rows of that shape once means "three
 * strikeouts in an inning" runs through the same engine as "five strikeouts in a game", tally and
 * all, instead of a second engine that has to be kept in step with it.
 *
 * ONE LINE PER PITCHER, NOT PER HALF-INNING. A reliever who comes in with two out and strikes out
 * the last batter did not strike out three in the inning, whatever the inning's total says. So a
 * half-inning with a pitching change is two lines, and each play is credited to the pitcher on it.
 *
 * WHAT IS COUNTED, AND FROM WHAT. The log names each play's event, not its outs, so every count but
 * one is a classification of `event_type`: strikeouts, walks, hit batters, hits and home runs. The
 * plate appearances are `League.isPlateAppearance`, the pitches and strikes are the league's own
 * pitch letters. On WPBL's 2026 log the strikeouts agree with the box scores to one (330 against 331).
 *
 * OUTS ARE READ OFF THE NEXT ROW, never classified. Each row carries the outs BEFORE it, so the outs
 * a row made are the next row's outs less its own: that catches a double play, a runner thrown out
 * stretching and a caught stealing, all of which a classification of the batter's event misses
 * (runExpectancy.ts, `halfInningEndings`, has the long version). The last row of a half-inning has
 * no next row, so it is taken to end the half with three out, unless the half is the game's last and
 * the home side batting won it: a walk-off stops on the run, not an out, and that row is credited
 * none. Clamped at zero, so a row whose outs go backwards (a correction that has not landed) costs
 * nothing rather than a negative inning.
 *
 * RUNS ARE THE RUNS THAT SCORED WHILE THE PITCHER WAS ON, not the runs charged. A box score charges
 * an inherited runner to the pitcher who put them on, and the log cannot say who that was once a
 * runner has moved. "Runs scored on the pitcher's watch" is the honest reading of the data, and
 * equals the charged runs whenever one pitcher threw the whole half, which is nearly always.
 *
 * NO CLAIM ABOUT WHETHER THE INNING IS OVER. Lines are built for every game handed in; the finder
 * keeps finals only, as it does for game lines.
 */
/** What the pitches were (`pitchTally`), optional so a line built by hand reads as none. */
export interface InningPitchingLine extends Partial<PitchTally> {
  /** `${game_id}|${inning}|${half}|${pitcher_id}`: unique, and stable across reads. */
  id: string
  game_id: string
  /** The pitcher. */
  player_id: string
  /** The team IN THE FIELD, which is the pitcher's that day. A play names only the batting side. */
  team_id: string | null
  inning: number
  half: 'top' | 'bottom'
  /** This pitcher's first plate appearance in the half (the first row, when there is none): where
   *  Game Center opens the play-by-play. */
  sequence: number
  /** Batters faced: the plate appearances this pitcher finished. */
  bf: number
  /** Outs recorded while this pitcher was on, read off the next row (see above). */
  outs: number
  so: number
  bb: number
  hbp: number
  h: number
  hr: number
  /** Runs that scored on this pitcher's plays (see above). */
  r: number
  pitches: number
  /** Every pitch that was not a ball or a hit batter: called, swinging, foul and in play. */
  strikes: number
  /** What the runners did while this pitcher was on (see `runnerEvents`): bases stolen, runners caught
   *  stealing and picked off, wild pitches, passed balls and balks. */
  sb: number
  cs: number
  pk: number
  wp: number
  pb: number
  bk: number
}

const HITS = new Set(['single', 'double', 'triple', 'home_run'])

/**
 * WHAT A SEQUENCE'S PITCHES WERE, AND THE COUNTS IT WENT THROUGH, off the league's own letters
 * (`League.pitchCodes`), never the letters by hand: the feed labels two of its codes wrong, and a foul
 * tip (`T`) is a swinging strike. "Most swinging strikes" read the pitch-rate board until Dec 2026 and
 * named the best SwStr%, not a count; these are the counts, at every grain the finder has.
 *
 * A swing is a swinging strike, a foul or a ball put in play. A strikeout is looking when its last pitch
 * was a called strike and swinging otherwise (a two-strike foul bunt is a swing). The counts are the
 * ones the at-bat REACHED, after each pitch, the foul rule applied (a foul is a strike only below two):
 * a full count, 3-0 and 0-2 are each a 0 or a 1, and a swing at 3-0 is a pitch swung at with the count
 * 3-0 before it. Two-strike fouls are every foul with two strikes on, which is what keeps an at-bat alive.
 */
export const PITCH_TALLY_KEYS = ['swstr', 'cstr', 'swings', 'fouls', 'klook', 'kswing', 'fullc', 'c30', 'c02', 'fps', 'fpk', 'sw30', 'foul2'] as const
export type PitchTallyKey = typeof PITCH_TALLY_KEYS[number]
export type PitchTally = Record<PitchTallyKey, number>
export const emptyPitchTally = (): PitchTally => Object.fromEntries(PITCH_TALLY_KEYS.map(k => [k, 0])) as PitchTally
export function addPitchTally(into: Partial<PitchTally>, from: PitchTally): void {
  for (const k of PITCH_TALLY_KEYS) into[k] = (into[k] ?? 0) + from[k]
}
export function pitchTally(league: League, seq: string, event: string | null): PitchTally {
  const t = emptyPitchTally()
  let balls = 0, strikes = 0
  let last: string | undefined
  for (let j = 0; j < seq.length; j++) {
    const kind = league.pitchCodes[seq[j]]
    last = kind
    const swung = kind === 'swinging' || kind === 'foul' || kind === 'inplay'
    if (j === 0) { t.fps = swung ? 1 : 0; t.fpk = kind && kind !== 'ball' && kind !== 'hbp' ? 1 : 0 }
    if (swung) t.swings++
    if (swung && balls === 3 && strikes === 0) t.sw30 = 1
    if (kind === 'swinging') t.swstr++
    else if (kind === 'called') t.cstr++
    else if (kind === 'foul') { t.fouls++; if (strikes === 2) t.foul2++ }
    if (kind === 'ball') balls++
    else if (kind === 'called' || kind === 'swinging' || (kind === 'foul' && strikes < 2)) strikes++
    if (balls === 3 && strikes === 2) t.fullc = 1
    if (balls === 3 && strikes === 0) t.c30 = 1
    if (balls === 0 && strikes === 2) t.c02 = 1
  }
  if (event === 'strikeout' && last) {
    if (last === 'called') t.klook = 1
    else t.kswing = 1
  }
  return t
}

/**
 * THE RUNNERS' PLAYS. A steal, a caught stealing, a pickoff, a wild pitch, a passed ball and a balk are
 * usually a row of their own with no pitches, which neither the box score's inning nor the plate
 * appearance sees, and sometimes a clause of a batter's row ("struck out; ... advanced to second on a
 * wild pitch"). So they are read off every row's narrative, never inferred from the bases: steals and
 * caught stealing by how many times the text says so, since a double steal is one row with two ("stole
 * second; ... stole third") and the box score credits both; a wild pitch, a passed ball and a balk once
 * per row, however many runners it moved. "Failed pickoff attempt" is a throw over and not a pickoff.
 * Against 2026's box scores: 115 of 116 steals, 21 of 22 caught, 93 of 93 wild pitches, 18 of 24 balks
 * (a balk with nobody moving leaves no row).
 */
export function runnerEvents(p: Pick<RunValuePlay, 'event_type' | 'narrative'>): { sb: number; sbh: number; cs: number; pk: number; wp: number; pb: number; bk: number } {
  const text = (p.narrative ?? '').toLowerCase()
  const count = (re: RegExp) => (text.match(re) ?? []).length
  return {
    sb: Math.max(p.event_type === 'stolen_base' ? 1 : 0, count(/\bstole\b/g)),
    sbh: count(/\bstole home\b/g),
    cs: Math.max(p.event_type === 'caught_stealing' ? 1 : 0, count(/caught stealing/g)),
    pk: count(/\bpicked off\b/g),
    wp: p.event_type === 'wild_pitch' || /wild pitch/.test(text) ? 1 : 0,
    pb: p.event_type === 'passed_ball' || /passed ball/.test(text) ? 1 : 0,
    bk: /\bbalk\b/.test(text) ? 1 : 0,
  }
}

/** The half-inning a row belongs to, as one string. */
const halfKey = (p: Pick<RunValuePlay, 'game_id' | 'inning' | 'half'>) => `${p.game_id}|${p.inning}|${p.half}`

/**
 * Every pitcher's half-innings in the plays handed in.
 *
 * `games` names the team in the field and says which half-inning ended a game and how. A play
 * whose game is missing is skipped: without it there is no team to file the line under, and the
 * finder would drop the line anyway, since it keeps only the games it holds.
 *
 * Order is not assumed: the rows are sorted by game and sequence on the way in, because every out
 * is a difference between neighbors.
 */
/** The plays of the games held, in game and sequence order. */
function inOrder(plays: RunValuePlay[], gameById: Map<string, LeagueGame>): RunValuePlay[] {
  return [...plays]
    .filter(p => gameById.has(p.game_id))
    .sort((a, b) => (a.game_id === b.game_id ? a.sequence - b.sequence : a.game_id < b.game_id ? -1 : 1))
}

/**
 * A ROW THAT IS THE START OF THE NEXT ONE IS NOT A PLATE APPEARANCE. A run scoring on a balk
 * mid-at-bat can arrive as its own row carrying the count so far ("BBFB"), followed by the same
 * batter's finished at-bat ("BBFBSB"). Counted as it stands, that is one batter faced twice and four
 * pitches thrown twice. Once in WPBL's 2026 log, and exact to catch.
 */
function partOfNext(p: RunValuePlay, next: RunValuePlay | undefined): boolean {
  const seq = p.pitch_sequence ?? ''
  return !!seq && next != null && halfKey(next) === halfKey(p) && next.batter_id === p.batter_id
    && (next.pitch_sequence ?? '').startsWith(seq)
}

/** Each game's last half-inning, the only one that can end on something other than a third out. */
function lastHalves(sorted: RunValuePlay[]): Map<string, string> {
  const lastHalf = new Map<string, string>()
  for (const p of sorted) lastHalf.set(p.game_id, halfKey(p))
  return lastHalf
}

/** The outs once row `i` was over: the next row's, or the end of the half (see the comment above). */
function outsAfterRow(sorted: RunValuePlay[], i: number, lastHalf: Map<string, string>, g: LeagueGame): number {
  const p = sorted[i]
  const next = sorted[i + 1]
  if (next != null && halfKey(next) === halfKey(p)) return next.outs
  if (halfKey(p) !== lastHalf.get(p.game_id)) return 3
  // The game's last half-inning. A top half, or a bottom half the home side did not win, ended on the
  // third out; a bottom half the home side won ended on the winning run.
  const walkOff = p.half === 'bottom' && g.home_score != null && g.away_score != null && g.home_score > g.away_score
  return walkOff ? p.outs : 3
}

function buildInningPitchingLines(league: League, plays: RunValuePlay[], games: LeagueGame[]): InningPitchingLine[] {
  const gameById = new Map(games.map(g => [g.id, g]))
  const sorted = inOrder(plays, gameById)
  const lastHalf = lastHalves(sorted)

  const lines = new Map<string, InningPitchingLine>()
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    const g = gameById.get(p.game_id)!
    const key = halfKey(p)
    const next = sorted[i + 1]
    const outsAfter = outsAfterRow(sorted, i, lastHalf, g)

    // A row with no pitcher still moves the outs (a pickoff with the name missing), but there is
    // nobody to credit it to.
    if (!p.pitcher_id) continue
    const id = `${key}|${p.pitcher_id}`
    let line = lines.get(id)
    if (!line) {
      line = {
        id, game_id: p.game_id, player_id: p.pitcher_id,
        team_id: p.half === 'top' ? g.home_team_id : g.away_team_id,
        inning: p.inning, half: p.half, sequence: p.sequence,
        bf: 0, outs: 0, so: 0, bb: 0, hbp: 0, h: 0, hr: 0, r: 0, pitches: 0, strikes: 0,
        sb: 0, cs: 0, pk: 0, wp: 0, pb: 0, bk: 0,
      }
      lines.set(id, line)
    }

    line.outs += Math.max(0, outsAfter - p.outs)
    line.r += league.runsOnPlay(p)
    const run = runnerEvents(p)
    line.sb += run.sb; line.cs += run.cs; line.pk += run.pk; line.wp += run.wp; line.pb += run.pb; line.bk += run.bk

    if (partOfNext(p, next)) continue
    const seq = p.pitch_sequence ?? ''
    if (league.isPlateAppearance(p)) {
      // The row Game Center opens on: the pitcher's first batter. Substitutions and other rows with
      // no at-bat are not drawn as rows there, so a link to one would scroll to nothing.
      if (line.bf === 0) line.sequence = p.sequence
      line.bf++
    }
    const ev = p.event_type
    if (ev === 'strikeout') line.so++
    else if (ev === 'walk') line.bb++
    else if (ev === 'hit_by_pitch') line.hbp++
    else if (ev && HITS.has(ev)) { line.h++; if (ev === 'home_run') line.hr++ }

    for (const ch of seq) {
      // A letter the league does not know is still a pitch thrown; it is just not counted a strike.
      const kind = league.pitchCodes[ch]
      line.pitches++
      if (kind && kind !== 'ball' && kind !== 'hbp') line.strikes++
    }
    addPitchTally(line, pitchTally(league, seq, ev))
  }
  return [...lines.values()]
}

/**
 * One trip to the plate, the finder's finest grain: "a home run on 0-2", "a 10-pitch at-bat", "a
 * bases-loaded walk". One line serves both sides; the finder files it under the batter on Hitting
 * and the pitcher on Pitching (`runFinder`).
 *
 * THE COUNT IS THE ONE BEFORE THE LAST PITCH, which is what "on 0-2" means: the pitch that ended it
 * is the result, and the count it was thrown in is the situation. Read off the league's own pitch
 * letters with the foul rule (a foul is a strike only below two), the way `readSequence` reads them.
 *
 * WHAT IT CARRIES is what the play log states for one plate appearance and nothing it would have to
 * guess: the event, the outs and runners it began with, the pitches, and the runs that scored on it
 * (`League.runsOnPlay`, never the column). The RBI are the scorer's, written into the narrative
 * ("2 RBI"), since the runs on a play include any an error or a double play let in (`rbiOnPlay`). No
 * earned runs.
 *
 * A WALK-OFF is the last run of a game the home side won, scored in the bottom of its last half.
 * The bottom of a game's last inning is only played while the home side is not ahead, so any home
 * win whose last run came there came on that play.
 */
/** What the pitches were and the counts it reached (`pitchTally`); optional, as below. */
export interface PlateAppearanceLine extends Partial<PitchTally> {
  /** `${game_id}|${sequence}`. */
  id: string
  game_id: string
  sequence: number
  inning: number
  half: 'top' | 'bottom'
  batter_id: string | null
  pitcher_id: string | null
  /** The batting team, and the team in the field. */
  batting_team: string | null
  fielding_team: string | null
  /** The feed's event, as a box score abbreviates it ("HR", "K", "BB"); null when it named none. */
  event: string | null
  /** Outs when the plate appearance began, and runners on base. */
  paouts: number
  on: number
  /** One with a runner on second or third (in scoring position), else zero. */
  risp: number
  /** The count before the last pitch. */
  balls: number
  scount: number
  pitches: number
  strikes: number
  fouls: number
  /** One when the play was this, else zero, so a condition reads "at least 1". */
  h: number
  doubles: number
  triples: number
  hr: number
  tb: number
  bb: number
  so: number
  hbp: number
  /** Runs that scored on the play. */
  runs: number
  /** The runs the batter drove in (`rbiOnPlay`): the runs on the play, less any the rules deny. */
  rbi: number
  walkoff: number
  /**
   * RUNS OF PLAYS, each counted ONCE, on the run's last plate appearance and zero everywhere else, so
   * "back-to-back home runs" matches a run of three once rather than twice, and the board's highest
   * first order lists the longest run first. `hrrow`: the batting team's home runs in a row within the
   * half-inning (a solo one is 1). `krow` and `retired`: the pitcher's strikeouts and batters retired
   * in a row within the game, across innings.
   */
  hrrow: number
  krow: number
  retired: number
  /** HOW THE TRIP BEGAN OR HOW THE BALL WAS PUT IN PLAY, from the log's own words. Optional, so a line
   *  built by hand (a test, an older reader) reads as none. `leadoff`: the half-inning's first plate
   *  appearance. `ph`: the batter came in to pinch hit for it ("X pinch hit for Y." is the row before).
   *  `bunt`: the narrative says bunt. `ifh`: a single to an infielder or the pitcher ("singled to
   *  shortstop"). `sf` / `sh`: a sacrifice fly (the feed's `sacrifice`) or a sacrifice bunt ("SAC" on
   *  the out, `isSacBunt`), which a season against one arm needs to count at-bats. */
  leadoff?: number
  ph?: number
  bunt?: number
  ifh?: number
  sf?: number
  sh?: number
  /** Catcher's interference (`isCatcherInterference`): a trip and not an at-bat, like a walk. */
  ci?: number
  /** The batter's own hits in a row, across games, on the last of the run (`markHitRuns`). A walk, a
   *  hit batter or a sacrifice neither extends the run nor ends it, the way the record book counts. */
  hitrow?: number
  /** RETROWPBL'S, off `RunValuePlay.details` (optional for the same reason). How the ball left the bat,
   *  one of the four as a 0 or a 1: ground ball, line drive, fly ball, pop-up. Foul tips in the plate
   *  appearance, from the pitch letters (`T`, which only a corrected sequence has). The pitcher's
   *  throws to a base, pitches with a runner going, and the balls and strikes called without a pitch. */
  gb?: number
  ld?: number
  fb?: number
  pu?: number
  ftip?: number
  pkt?: number
  going?: number
  autob?: number
  autos?: number
  /** Pulled, up the middle or the other way (`RunValuePlay.direction`), each a 0 or a 1. */
  pull?: number
  ctr?: number
  oppo?: number
  /**
   * THE COUNT'S SPLITS, the way splits pages group it, off the count before the last pitch: `ahead` the
   * hitter's counts (1-0, 2-0, 3-0, 2-1, 3-1), `even` (0-0, 1-1, 2-2), `behind` the pitcher's (0-1, 0-2,
   * 1-2). A full count is none of the three; it is its own split (`balls` 3 and `scount` 2). A plate
   * appearance with no pitch letters takes the count its narrative ends on, and none without one.
   * `after10` and `after01`: it went through 1-0 or 0-1, the first pitch a ball or a strike that did
   * not end it, the "after 1-0" split.
   */
  ahead?: number
  even?: number
  behind?: number
  after10?: number
  after01?: number
  /** THE ORDER (`markOrder`): which time this batter is facing this pitcher in the game (1, 2, 3), 0
   *  when either is unknown. Counted by the matchup rather than by batters faced, so a pinch hitter's
   *  first trip is a first look. `afterbb`, `afterhr`, `afterh`: the trip before, by the same pitcher in
   *  the same half-inning, was a walk, a home run or any hit. */
  tto?: number
  afterbb?: number
  afterhr?: number
  afterh?: number
  /**
   * WHAT THE TRIP COST THE PITCHER, for a pitcher's season cut by the batter's side or the inning
   * (`chargeRuns`). `outs`: the outs made while it was the trip in progress, a runner thrown out
   * stealing included, so a pitcher's trips sum to the innings the box score gives. `rc`: the runs
   * charged to it, the runners who reached on it and scored later in the half (and the batter, on a
   * home run), the way the rules charge a run to the pitcher who let that runner on. `erc`: those of
   * them the log does not call unearned.
   */
  outs?: number
  rc?: number
  erc?: number
}

/**
 * A BATTER IS RETIRED when the plate appearance made an out and the batter did not reach: no hit, walk,
 * hit batter or fielder's choice. Read off the outs rather than the event, because the event misleads
 * both ways: an infield fly arrives as `unknown`, a batter safe on an error is `unknown` too, and a
 * strikeout can reach on a dropped third strike. A double play counts once, as one batter.
 */
const reached = (l: PlateAppearanceLine) => l.h + l.bb + l.hbp > 0 || l.event === 'FC'

/** Sets `field` on the last line of each run of `hit` lines sharing a `group`, to the run's length. */
function markRuns(lines: PlateAppearanceLine[], group: (l: PlateAppearanceLine) => string | null,
  hit: (l: PlateAppearanceLine, i: number) => boolean, field: 'hrrow' | 'krow' | 'retired') {
  const run = new Map<string, { n: number; last: number }>()
  const close = (key: string) => {
    const r = run.get(key)
    if (r && r.n > 0) lines[r.last][field] = r.n
    run.delete(key)
  }
  lines.forEach((l, i) => {
    const key = group(l)
    if (key == null) return
    if (!hit(l, i)) { close(key); return }
    const r = run.get(key) ?? { n: 0, last: i }
    run.set(key, { n: r.n + 1, last: i })
  })
  for (const key of [...run.keys()]) close(key)
}

const EVENT_CODE: Record<string, string> = {
  single: '1B', double: '2B', triple: '3B', home_run: 'HR', walk: 'BB', strikeout: 'K', hit_by_pitch: 'HBP',
  groundout: 'GO', flyout: 'FO', lineout: 'LO', popup: 'PO', foul_out: 'FO', fielders_choice: 'FC',
  sacrifice: 'SAC', out: 'Out',
}
// THE FEED'S BARE "out" IS MOSTLY A DOUBLE PLAY: 89 rows in 2026, nearly all "grounded into double
// play" or "lined into double play", and the rest "out at first". Coded "Out", one row of a batter's
// plate appearances read "Out" between FO and GO, saying less than the narrative (owner, Dec 8, 2026).
const OUT_KINDS: [RegExp, string][] = [
  [/\bgrounded into (?:a )?(?:double|triple) play\b/i, 'GDP'], [/\blined into (?:a )?(?:double|triple) play\b/i, 'LDP'],
  [/\b(?:flied|popped) into (?:a )?(?:double|triple) play\b/i, 'FDP'], [/\bout at first\b/i, 'GO'],
]
function eventCode(ev: string, narrative: string | null | undefined): string | null {
  if (ev === 'out') return OUT_KINDS.find(([re]) => re.test(narrative ?? ''))?.[1] ?? EVENT_CODE.out
  return EVENT_CODE[ev] ?? null
}
const BASES: Record<string, number> = { single: 1, double: 2, triple: 3, home_run: 4 }
// "X pinch hit for Y." is a row of its own before the pinch hitter's plate appearance.
const PINCH_HIT = /^(.+?)\s+pinch[\s-]?hit\s+for\s/i
const INFIELD_SINGLE = /\bsingled\s+to\s+(?:the\s+)?(?:pitcher|catcher|first\s+base|second\s+base|third\s+base|shortstop|p|c|1b|2b|3b|ss)\b/i
const onBase = (v: string | null) => (v ? 1 : 0)

/** Which time each batter faces each pitcher in a game, and what the trip before was
 *  (`PlateAppearanceLine.tto`, `afterbb`). The lines are in game order. */
function markOrder(lines: PlateAppearanceLine[]) {
  const faced = new Map<string, number>()
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.batter_id && l.pitcher_id) {
      const key = `${l.game_id}|${l.pitcher_id}|${l.batter_id}`
      l.tto = (faced.get(key) ?? 0) + 1
      faced.set(key, l.tto)
    }
    const prev = lines[i - 1]
    if (prev && l.pitcher_id && prev.pitcher_id === l.pitcher_id && prev.game_id === l.game_id
      && prev.inning === l.inning && prev.half === l.half) {
      l.afterbb = prev.bb
      l.afterhr = prev.hr
      l.afterh = prev.h
    }
  }
}

const PINCH_RAN_FOR = /^(.+?)\s+pinch[\s-]?ran\s+for\s+(.+?)\.?$/i
const escapeName = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * EACH RUN ON THE TRIP THAT PUT ITS RUNNER ON (`PlateAppearanceLine.rc`, `erc`, `outs`).
 *
 * WHY. ERA against left-handed batters, or in the 7th, cannot come from the box score, which has one
 * line per pitcher per game. Splits pages charge a run to the batter who reached, not to the batter
 * up when it scored: a walk to a lefty who comes home on a righty's single is the lefty's run. So
 * the half-inning is walked with every runner on base tied to the trip that put them there.
 *
 * READ OFF THE BASES, NOT THE NARRATIVE'S VERBS. A row lists the runners by name as they stood
 * BEFORE it, so a name that was not on base the row before reached on the latest trip. A run is the
 * narrative's "<name> scored", and "scored, unearned" is the scorer's own call, which is what lets the
 * earned runs reconcile with the box score (checked by `paCharges` in src/wpbl/__tests__). A scorer
 * the bases never showed (the batter, on a home run or an error that brought them around) is charged
 * to the trip itself. A pinch runner takes over the runner's trip. The runner the league places on
 * second in extra innings reached on no trip, so that run is charged to none.
 *
 * The outs follow the trip in progress, so a runner caught stealing during a batter's turn counts
 * against that batter's side: the trip after the row, or the half's last trip when the row ends it.
 */
function chargeRuns(league: League, sorted: RunValuePlay[], lines: PlateAppearanceLine[],
  lastHalf: Map<string, string>, gameById: Map<string, LeagueGame>) {
  const byId = new Map(lines.map(l => [l.id, l]))
  for (const l of lines) { l.outs = 0; l.rc = 0; l.erc = 0 }
  let half = ''
  let owner = new Map<string, PlateAppearanceLine | null>()
  let last: PlateAppearanceLine | null = null
  let pending = 0
  const flush = () => { if (last) last.outs! += pending; pending = 0 }
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    if (halfKey(p) !== half) { flush(); half = halfKey(p); owner = new Map(); last = null }
    const on = [p.first_base, p.second_base, p.third_base].map(n => (n ?? '').trim()).filter(Boolean)
    for (const name of [...owner.keys()]) if (!on.includes(name)) owner.delete(name)
    for (const name of on) if (!owner.has(name)) owner.set(name, last)

    const pa = byId.get(`${p.game_id}|${p.sequence}`) ?? null
    const made = Math.max(0, outsAfterRow(sorted, i, lastHalf, gameById.get(p.game_id)!) - p.outs)
    if (pa) { pa.outs! += made + pending; pending = 0; last = pa } else pending += made

    const text = (p.narrative ?? '').trim()
    const ran = PINCH_RAN_FOR.exec(text)
    if (ran) {
      const was = ran[2].trim()
      if (owner.has(was)) owner.set(ran[1].trim(), owner.get(was)!)
      continue
    }
    const runs = league.runsOnPlay(p)
    if (!runs) continue
    // One clause per runner, after the batter's: "X scored", "X scored, unearned", and the longer
    // "X advanced to third, scored on a throwing error by 2b, unearned" and "X scored on a balk".
    const clauses = text.split(';').map(c => c.trim())
    let named = 0
    for (const [name, from] of [...owner]) {
      const said = new RegExp(`^${escapeName(name)}\\b.*\\bscored\\b`)
      // Every clause: a runner's row ("X scored on a balk") has no batter's clause in front. The
      // batter's own never names a runner on base, who is someone else.
      const clause = clauses.find(c => said.test(c))
      if (!clause) continue
      named++
      owner.delete(name)
      if (from) { from.rc!++; if (!/\bunearned\b/.test(clause)) from.erc!++ }
    }
    const batter = runs - named
    if (batter > 0 && pa) {
      pa.rc! += batter
      if (!/^[^;]*\bunearned\b/.test(text)) pa.erc! += batter
    }
  }
  flush()
}

/** Each batter's hits in a row across the plays handed in (`PlateAppearanceLine.hitrow`). */
function markHitRuns(lines: PlateAppearanceLine[], gameById: ReadonlyMap<string, LeagueGame>) {
  const order = (l: PlateAppearanceLine) => {
    const g = gameById.get(l.game_id) as (LeagueGame & { start_time?: string | null }) | undefined
    return `${g?.game_date ?? ''} ${g?.start_time ?? ''} ${l.game_id}`
  }
  const byBatter = new Map<string, PlateAppearanceLine[]>()
  for (const l of lines) if (l.batter_id) byBatter.set(l.batter_id, [...(byBatter.get(l.batter_id) ?? []), l])
  for (const list of byBatter.values()) {
    list.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : a.sequence - b.sequence))
    let n = 0, last: PlateAppearanceLine | null = null
    const close = () => { if (last && n > 0) last.hitrow = n; n = 0; last = null }
    for (const l of list) {
      if (l.h > 0) { n++; last = l; continue }
      if (l.bb + l.hbp + (l.sf ?? 0) + (l.sh ?? 0) + (l.ci ?? 0) > 0) continue
      close()
    }
    close()
  }
}

/** The plate appearance's RetroWPBL fields (`PlateAppearanceLine.gb` and on), all zero without them. */
function detailFlags(d: PlayDetails | null | undefined, ftip: number) {
  const bb = d?.battedBall ?? null
  return {
    gb: bb === 'G' ? 1 : 0, ld: bb === 'L' ? 1 : 0, fb: bb === 'F' ? 1 : 0, pu: bb === 'P' ? 1 : 0, ftip,
    pkt: d?.pickoffThrows ?? 0, going: d?.runnerGoing ?? 0, autob: d?.autoBalls ?? 0, autos: d?.autoStrikes ?? 0,
  }
}

// THE SCORER'S OWN WORD, read off the narrative: "singled to left field, 2 RBI", "walked, RBI".
// Not the runs on the play, which credit a batter with every run an error, a wild pitch or a double
// play let in: summed per batter that way, 2026 read 586 RBI against the box scores' 552.
const RBI_CLAUSE = /\b(?:(\d+)\s+)?RBI\b/
function rbiOnPlay(p: RunValuePlay, runs: number): number {
  const m = RBI_CLAUSE.exec(p.narrative ?? '')
  return m ? Math.min(Number(m[1] ?? 1), runs) : 0
}

/** Every plate appearance in the plays handed in. `games` says which team is in the field and how a
 *  game ended (for the walk-off); a play whose game is missing is skipped, as above. */
function buildPlateAppearanceLines(league: League, plays: RunValuePlay[], games: LeagueGame[]): PlateAppearanceLine[] {
  const gameById = new Map(games.map(g => [g.id, g]))
  const lines = gameLines(league, inOrder(plays, gameById), gameById)
  markHitRuns(lines, gameById)
  return lines
}

/**
 * The plate appearances of plays already in order, every pass but the hit streaks.
 *
 * ONE GAME AT A TIME GIVES THE SAME LINES. Everything here starts over at a game's end: the outs
 * and the runs charged go by half-inning, the times through the order and the rows in a row by game,
 * and a game's last row ends its last half. Only `hitrow` runs across games, so `markHitRuns` is left
 * to the caller, over every line at once. That is what lets the search box build a season's lines a
 * few games per idle moment (`plateAppearanceLinesInSteps`) instead of in one task a phone spends a
 * fifth of a second on, which landed on whatever key was typed next.
 */
function gameLines(league: League, sorted: RunValuePlay[], gameById: Map<string, LeagueGame>): PlateAppearanceLine[] {
  // Each game's last run-scoring row, and its last half-inning.
  const lastRun = new Map<string, number>()
  const lastHalf = lastHalves(sorted)
  for (const p of sorted) if (league.runsOnPlay(p) > 0) lastRun.set(p.game_id, p.sequence)

  const out: PlateAppearanceLine[] = []
  // The outs each plate appearance made, beside `out`, for who was retired.
  const outsMade: number[] = []
  // The pinch hitters announced and not yet up, by game and half, and the halves already led off.
  const pinch = new Map<string, Set<string>>()
  const ledOff = new Set<string>()
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    const named = (p.narrative ?? '').match(PINCH_HIT)
    if (named) {
      const key = halfKey(p)
      pinch.set(key, new Set([...(pinch.get(key) ?? []), named[1].trim().toLowerCase()]))
    }
    if (!league.isPlateAppearance(p) || partOfNext(p, sorted[i + 1])) continue
    const text = p.narrative ?? ''
    const waiting = pinch.get(halfKey(p))
    const pinchName = waiting && [...waiting].find(n => text.toLowerCase().startsWith(n))
    if (pinchName) waiting!.delete(pinchName)
    const first = !ledOff.has(halfKey(p))
    ledOff.add(halfKey(p))
    const g = gameById.get(p.game_id)!
    const seq = p.pitch_sequence ?? ''
    let balls = 0, scount = 0, strikes = 0, fouls = 0, ftip = 0
    for (let j = 0; j < seq.length; j++) {
      // A foul tip is a swinging strike to the count (`PITCH_CODES`); its own letter is the only
      // place it can still be told apart.
      if (seq[j] === 'T') ftip++
      const kind = league.pitchCodes[seq[j]]
      if (kind === 'foul') fouls++
      if (kind && kind !== 'ball' && kind !== 'hbp') strikes++
      if (j === seq.length - 1) break
      if (kind === 'ball') balls++
      else if (kind === 'called' || kind === 'swinging' || (kind === 'foul' && scount < 2)) scount++
    }
    // The first pitch, when another followed it: the count it made is one the trip went through.
    const opener = seq.length > 1 ? league.pitchCodes[seq[0]] : undefined
    // A trip the feed left without letters (every intentional walk, some first-pitch hits) still ends
    // its narrative on the count, "(0-0)", which is the count the split is read from then.
    const told = seq ? null : /\((\d)-(\d)(?: [A-Z]+)?\)/.exec(p.narrative ?? '')
    const cb = told ? Number(told[1]) : balls, cs = told ? Number(told[2]) : scount
    const counted = (seq.length > 0 || !!told) && !(cb === 3 && cs === 2)
    const ev = p.event_type ?? ''
    const tally = pitchTally(league, seq, p.event_type)
    const runs = league.runsOnPlay(p)
    const homeWon = g.home_score != null && g.away_score != null && g.home_score > g.away_score
    outsMade.push(Math.max(0, outsAfterRow(sorted, i, lastHalf, g) - p.outs))
    out.push({
      id: `${p.game_id}|${p.sequence}`, game_id: p.game_id, sequence: p.sequence, inning: p.inning, half: p.half,
      batter_id: p.batter_id, pitcher_id: p.pitcher_id,
      batting_team: p.half === 'top' ? g.away_team_id : g.home_team_id,
      fielding_team: p.half === 'top' ? g.home_team_id : g.away_team_id,
      event: eventCode(ev, p.narrative),
      paouts: p.outs, on: onBase(p.first_base) + onBase(p.second_base) + onBase(p.third_base),
      risp: onBase(p.second_base) || onBase(p.third_base),
      ...tally,
      balls: Math.min(balls, 3), scount: Math.min(scount, 2), pitches: seq.length, strikes, fouls,
      h: HITS.has(ev) ? 1 : 0, doubles: ev === 'double' ? 1 : 0, triples: ev === 'triple' ? 1 : 0,
      hr: ev === 'home_run' ? 1 : 0, tb: BASES[ev] ?? 0,
      bb: ev === 'walk' ? 1 : 0, so: ev === 'strikeout' ? 1 : 0, hbp: ev === 'hit_by_pitch' ? 1 : 0,
      runs, rbi: rbiOnPlay(p, runs),
      walkoff: homeWon && runs > 0 && p.half === 'bottom' && halfKey(p) === lastHalf.get(p.game_id)
        && lastRun.get(p.game_id) === p.sequence ? 1 : 0,
      hrrow: 0, krow: 0, retired: 0,
      leadoff: first ? 1 : 0, ph: pinchName ? 1 : 0, bunt: isBunt(p) ? 1 : 0,
      ifh: ev === 'single' && (INFIELD_SINGLE.test(text) || isBunt(p)) ? 1 : 0,
      sf: ev === 'sacrifice' ? 1 : 0, sh: isSacBunt(p) ? 1 : 0, ci: isCatcherInterference(p) ? 1 : 0,
      hitrow: 0,
      ...detailFlags(p.details, ftip),
      pull: p.direction === 'pull' ? 1 : 0, ctr: p.direction === 'center' ? 1 : 0, oppo: p.direction === 'oppo' ? 1 : 0,
      ahead: counted && cb > cs ? 1 : 0, even: counted && cb === cs ? 1 : 0, behind: counted && cb < cs ? 1 : 0,
      after10: opener === 'ball' ? 1 : 0,
      after01: opener === 'called' || opener === 'swinging' || opener === 'foul' ? 1 : 0,
      tto: 0, afterbb: 0, afterhr: 0, afterh: 0,
    })
  }
  chargeRuns(league, sorted, out, lastHalf, gameById)
  markOrder(out)
  markRuns(out, l => `${l.game_id}|${l.inning}|${l.half}`, l => l.hr > 0, 'hrrow')
  const byPitcher = (l: PlateAppearanceLine) => (l.pitcher_id ? `${l.game_id}|${l.pitcher_id}` : null)
  markRuns(out, byPitcher, l => l.so > 0, 'krow')
  markRuns(out, byPitcher, (l, i) => outsMade[i] > 0 && !reached(l), 'retired')
  return out
}

/**
 * One team's half-inning at the plate: "innings with 5+ runs", "two-out rallies", comebacks.
 *
 * THE BATTING SIDE'S INNING, where `InningPitchingLine` is the fielding side's pitcher's. One line per
 * half-inning, whoever pitched it, filed under the team batting. It carries the batting line's own
 * property names (`r`, `h`, `hr`, `bb`, `so`, and `ab`/`sh` so a plate-appearance sum reads as on a
 * box-score line), so the finder's Hitting fields read it unchanged.
 *
 * THE SCORE IS THE LOG'S OWN RUNNING SUM, from the first play of the game. `trail` is how far the team
 * was behind as the half began, and `tooklead` whether it ended the half in front having started it
 * level or behind: a comeback is both. A game whose log is missing runs (runExpectancy.ts says how
 * that happens) runs its sum short from that point, so a lead read off it can be wrong there; the line
 * score cannot fix it, since it says how many runs an inning scored but not when.
 */
export interface TeamInningLine {
  /** `${game_id}|${inning}|${half}`. */
  id: string
  game_id: string
  /** The team batting. */
  team_id: string
  inning: number
  half: 'top' | 'bottom'
  /** The half's first plate appearance (its first row, when there is none): where Game Center opens. */
  sequence: number
  r: number
  h: number
  doubles: number
  triples: number
  hr: number
  tb: number
  bb: number
  so: number
  hbp: number
  /** Plate appearances less walks, hit batters and sacrifices, and the sacrifices, so `ab + bb + hbp +
   *  sf + sh` is the plate appearances the half sent up, as the finder sums them on a batting line. */
  ab: number
  sh: number
  sf: number
  /** Runs that scored on plays begun with two out. */
  r2: number
  /** Runs behind as the half began; zero when level or ahead. */
  trail: number
  /** One when the team started the half level or behind and ended it in front. */
  tooklead: number
  /** The score as the half began, the team's runs and its opponent's, off the same running sum as
   *  `trail`; the score after is `start.us + r` to `start.them`, since only one side bats in a half. */
  start?: { us: number; them: number }
  /** The team's runners: bases stolen (home among them), caught stealing and picked off (`runnerEvents`). */
  sb: number
  sbh: number
  cs: number
  pk: number
}

/** The nine positions as the log writes them, in scorer's order, so a position's number is its index + 1. */
export const FIELD_POSITIONS = ['p', 'c', '1b', '2b', '3b', 'ss', 'lf', 'cf', 'rf'] as const

/** What a section knows that the plays do not: where each starter played, and who a name is. */
export interface FielderSource {
  /** Each game's lineups: the position a player started at (`started`), written as the lineup card
   *  writes it, the first of "lf/p" being where she began. */
  starts: { game_id: string; team_id: string | null; player_id: string; position: string | null; started: boolean }[]
  /** The player a name is, or null. Names are unique in the league (checked Nov 7, 2026). */
  byName: (name: string) => string | null
  /** The team a player played for in a game, off that game's lines. */
  teamOf: (gameId: string, playerId: string) => string | null
}

/**
 * ONE FIELDER'S HALF-INNING: Fielding's inning grain, a fielder's as a pitcher's inning is a pitcher's.
 *
 * THE LOG CHARGES A POSITION, NOT A PLAYER ("throwing error by ss"), so the fielder is whoever held
 * that position at that play: the lineup card's starters, then every change the log writes as a row
 * of its own ("Jua Park to 2b for Amanda Gianelloni", "Kelsie Whitmore to cf"), and the pitcher always
 * the play's own pitcher, since in a game with a designated hitter the pitcher is on no lineup card.
 * An error is counted where the text charges one ("error by", "dropped fly by", "muffed throw by"),
 * never where it only mentions one: "advanced to second on the error" is the same error again. Every
 * fielder in a double play's chain ("double play ss to 2b to 1b") turned it, as the box score credits
 * each. The putouts and assists are read off the same clauses (`outsIn`). The catcher's passed balls
 * and the steals against her go to whoever was catching.
 *
 * A position nobody can be placed at (a card that does not list it, a change the log does not write)
 * leaves that play uncredited rather than guessed. Against 2026's box scores: see the tests.
 */
export interface FieldingInningLine {
  /** `${game_id}|${inning}|${half}|${player_id}`, or without the player for a team's. */
  id: string
  game_id: string
  /** The fielder. On a team's line, unset: the engine files it under the team. */
  player_id?: string
  /** The team in the field. */
  team_id: string
  inning: number
  half: 'top' | 'bottom'
  /** The fielder's first play in the half: where Game Center opens. */
  sequence: number
  /** Where the fielder was playing at their first play of the half, as the position's number (1 to 9).
   *  Zero on a team's line, which is every position. */
  pos: number
  po: number
  a: number
  e: number
  dp: number
  pb: number
  /** Steals against the fielder, when catching. */
  sba: number
}

/**
 * THE OUTS IN A CLAUSE, as the box score credits them. A catch is the catcher's putout ("flied out to
 * cf", "popped up to ss", "fouled out to 1b"). A ground ball to one fielder is that fielder's assist and
 * the first baseman's putout ("grounded out to ss"), unless it was to first, which is her own. A throw
 * written as a chain ("out at second ss to 2b", "c to 2b, caught stealing") is an assist for every
 * fielder but the last and a putout for the last; a double play's chain is two putouts, the middle
 * fielder's force and the last ("2b to ss to 1b"), or both of two ("ss to 1b", "p to ss" on a liner).
 * "unassisted" is a putout alone. A strikeout is the catcher's putout.
 */
function outsIn(clause: string): { po: string[]; a: string[] } {
  const po: string[] = [], a: string[] = []
  const P = '(p|c|1b|2b|3b|ss|lf|cf|rf)'
  const chain = clause.match(new RegExp(`\\b${P}((?: to ${P})+)`))
  const dp = /\b(?:double|triple) play\b/.test(clause)
  if (chain && (dp || /\bout at\b|caught stealing|picked off|sacrifice|bunt/.test(clause))) {
    const list = [chain[1], ...chain[2].trim().split(/\s*to\s+/).filter(Boolean)]
    a.push(...new Set(list.slice(0, -1)))
    if (dp) po.push(...new Set(list.length >= 3 ? list.slice(1) : list))
    else po.push(list[list.length - 1])
    return { po, a }
  }
  const unassisted = clause.match(new RegExp(`\\b${P} unassisted\\b`))
  if (unassisted) return { po: [unassisted[1]], a }
  const caught = clause.match(new RegExp(`\\b(?:flied|lined|fouled|popped) (?:out|up) to ${P}\\b`))
  if (caught) return { po: [caught[1]], a }
  const ground = clause.match(new RegExp(`\\bgrounded out to ${P}\\b`))
  if (ground) return ground[1] === '1b' ? { po: ['1b'], a } : { po: ['1b'], a: [ground[1]] }
  if (/\bstruck out\b/.test(clause)) return { po: ['c'], a }
  return { po, a }
}

/** One pass over the plays: every fielder's half-innings, and every team's in the field. */
function buildFieldingPass(plays: RunValuePlay[], games: LeagueGame[], src: FielderSource): { fielders: FieldingInningLine[]; clubs: FieldingInningLine[] } {
  const gameById = new Map(games.map(g => [g.id, g]))
  // Who is at each position, per team in each game, as of the play being read.
  const align = new Map<string, Map<string, string>>()
  const at = (game: string, team: string) => {
    const key = `${game}|${team}`
    let m = align.get(key)
    if (!m) { m = new Map(); align.set(key, m) }
    return m
  }
  for (const r of src.starts) {
    const first = r.position?.split('/')[0] ?? ''
    if (!r.started || !r.team_id || !gameById.has(r.game_id) || first === 'p' || !(FIELD_POSITIONS as readonly string[]).includes(first)) continue
    at(r.game_id, r.team_id).set(first, r.player_id)
  }
  const blank = (p: RunValuePlay, id: string, team: string, pos: number): FieldingInningLine => ({
    id, game_id: p.game_id, team_id: team, inning: p.inning, half: p.half, sequence: p.sequence, pos,
    po: 0, a: 0, e: 0, dp: 0, pb: 0, sba: 0,
  })
  const fielders = new Map<string, FieldingInningLine>()
  const clubs = new Map<string, FieldingInningLine>()
  const credit = (p: RunValuePlay, team: string, pos: string, playerId: string | null | undefined): FieldingInningLine | null => {
    if (!playerId) return null
    const id = `${halfKey(p)}|${playerId}`
    let line = fielders.get(id)
    if (!line) {
      line = { ...blank(p, id, team, FIELD_POSITIONS.indexOf(pos as typeof FIELD_POSITIONS[number]) + 1), player_id: playerId }
      fielders.set(id, line)
    }
    return line
  }
  const P = '(p|c|1b|2b|3b|ss|lf|cf|rf)'
  const sub = new RegExp(`^\\s*(.+?) to (p|c|1b|2b|3b|ss|lf|cf|rf|dh)(?: for (.+?))?\\.?\\s*$`, 'i')
  for (const p of inOrder(plays, gameById)) {
    const g = gameById.get(p.game_id)!
    const fielding = p.half === 'top' ? g.home_team_id : g.away_team_id
    const raw = p.narrative ?? ''
    // A CHANGE IN THE FIELD: the named player takes the position, and leaves the one she held.
    const change = !p.pitch_sequence ? raw.match(sub) : null
    if (change) {
      const playerId = src.byName(change[1])
      const pos = change[2].toLowerCase()
      const team = playerId ? src.teamOf(p.game_id, playerId) : null
      if (playerId && team && pos !== 'dh') {
        const m = at(p.game_id, team)
        for (const [k, v] of m) if (v === playerId) m.delete(k)
        // To the mound, the position she held is open until a change fills it; the pitcher is the play's.
        if (pos !== 'p') m.set(pos, playerId)
      }
      continue
    }
    const key = halfKey(p)
    let club = clubs.get(key)
    if (!club) { club = blank(p, key, fielding, 0); clubs.set(key, club) }
    const text = raw.toLowerCase()
    const who = (pos: string) => (pos === 'p' ? p.pitcher_id : at(p.game_id, fielding).get(pos))
    for (const m of text.matchAll(new RegExp(`(?:error|dropped \\w+|muffed \\w+) by ${P}\\b`, 'g'))) {
      club.e++
      const line = credit(p, fielding, m[1], who(m[1]))
      if (line) line.e++
    }
    for (const m of text.matchAll(new RegExp(`double play ((?:${P}(?: to )?)+)`, 'g'))) {
      club.dp++
      for (const pos of new Set(m[1].trim().split(/\s+to\s+/))) {
        const line = credit(p, fielding, pos, who(pos))
        if (line) line.dp++
      }
    }
    for (const clause of text.split(';')) {
      const { po, a } = outsIn(clause)
      for (const pos of po) { club.po++; const line = credit(p, fielding, pos, who(pos)); if (line) line.po++ }
      for (const pos of a) { club.a++; const line = credit(p, fielding, pos, who(pos)); if (line) line.a++ }
    }
    const run = runnerEvents(p)
    club.pb += run.pb
    club.sba += run.sb
    if (run.pb || run.sb) {
      const line = credit(p, fielding, 'c', who('c'))
      if (line) { line.pb += run.pb; line.sba += run.sb }
    }
  }
  return { fielders: [...fielders.values()], clubs: [...clubs.values()] }
}

export function fieldingInningLines(plays: RunValuePlay[], games: LeagueGame[], src: FielderSource): FieldingInningLine[] {
  return fieldingPass(plays, games, src).fielders
}

/** Every team's half-innings in the field: each charge counted, placed on a fielder or not. */
export function clubFieldingInningLines(plays: RunValuePlay[], games: LeagueGame[], src: FielderSource): FieldingInningLine[] {
  return fieldingPass(plays, games, src).clubs
}

/** A name as it is compared: no accents, no case, single spaces. */
const foldName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * WHO A RUNNER'S CLAUSE IS ABOUT. The log names a runner only by name ("Hyeonah Kim out at second c to
 * ss, picked off"), never by id. But every runner reached base as a batter, and the log gives each
 * batter's name AND id, so the names a team sent to the plate in a game are the runners it can have,
 * and a clause is the runner whose name it starts with (the longest, so "Kim" never beats "Hyeonah
 * Kim"). A pinch runner who never batted is not among them and stays unnamed, which costs that one
 * play rather than guessing. On 2026's log every pickoff resolves (6 of 6).
 */
export function runnerResolver(plays: RunValuePlay[]): (p: RunValuePlay) => { id: string; clause: string }[] {
  const byClub = new Map<string, { name: string; id: string }[]>()
  for (const p of plays) {
    if (!p.batter_id || !p.batter_name || !p.team_id) continue
    const key = `${p.game_id}|${p.team_id}`
    const list = byClub.get(key) ?? []
    const name = foldName(p.batter_name)
    if (!list.some(x => x.id === p.batter_id)) list.push({ name, id: p.batter_id })
    byClub.set(key, list)
  }
  for (const list of byClub.values()) list.sort((a, b) => b.name.length - a.name.length)
  return p => {
    const names = byClub.get(`${p.game_id}|${p.team_id}`) ?? []
    return (p.narrative ?? '').split(';').flatMap(raw => {
      const clause = foldName(raw)
      const who = names.find(n => clause.startsWith(`${n.name} `))
      return who ? [{ id: who.id, clause }] : []
    })
  }
}

/** One player's play-log counts in one game (`playTotals`). */
export interface PlayTotals {
  /** A pitcher's pickoffs. */
  pk: number
  /** A batter's pitches seen. */
  pitches: number
  /** A runner's times picked off. */
  pko: number
  /** A runner's steals of home. */
  sbh: number
  /** A batter's bunts (every one the text calls a bunt, a sacrifice or a hit or an out), bunt hits,
   *  infield hits and hits as a pinch hitter: the plate appearance's own flags, summed. */
  bunts: number
  bunth: number
  ifh: number
  phh: number
  /** RetroWPBL's, summed off the plate appearances (`PlateAppearanceLine.gb` and on): a batter's ground
   *  balls, line drives, fly balls, pop-ups and foul tips, and the same against a pitcher (`gba` and
   *  on), with the pitcher's throws to a base. Two sets, because a player can bat and pitch in one game. */
  gbs: number
  lds: number
  fbs: number
  pus: number
  ftips: number
  gba: number
  lda: number
  fba: number
  pua: number
  ftipa: number
  pkt: number
  /** A batter's balls pulled, up the middle and the other way (`PlateAppearanceLine.pull`). */
  pulls: number
  ctrs: number
  oppos: number
  /** What the pitches were and the counts reached (`pitchTally`): a batter's own, and against a pitcher. */
  tally: PitchTally
  tallyA: PitchTally
}

/**
 * Each player's play-log counts in each game, for a game or a season of the counts no box score
 * carries: a pitcher's pickoffs (`runnerEvents`, credited to the pitcher on the row), a batter's
 * pitches seen (the plate appearances' own pitch counts, so a row that was the start of the next one
 * is not counted twice), and a runner's pickoffs and steals of home (`runnerResolver`). Keyed
 * `${game_id}|${player_id}`.
 */
const paTally = (l: PlateAppearanceLine): PitchTally =>
  Object.fromEntries(PITCH_TALLY_KEYS.map(k => [k, l[k] ?? 0])) as PitchTally

function buildPlayTotals(league: League, plays: RunValuePlay[], games: LeagueGame[]): Map<string, PlayTotals> {
  const out = new Map<string, PlayTotals>()
  const at = (game: string, player: string) => {
    const key = `${game}|${player}`
    let t = out.get(key)
    if (!t) {
      t = { pk: 0, pitches: 0, pko: 0, sbh: 0, bunts: 0, bunth: 0, ifh: 0, phh: 0,
        gbs: 0, lds: 0, fbs: 0, pus: 0, ftips: 0, gba: 0, lda: 0, fba: 0, pua: 0, ftipa: 0, pkt: 0, pulls: 0, ctrs: 0, oppos: 0,
        tally: emptyPitchTally(), tallyA: emptyPitchTally() }
      out.set(key, t)
    }
    return t
  }
  const gameIds = new Set(games.map(g => g.id))
  const runners = runnerResolver(plays)
  for (const p of plays) {
    if (!gameIds.has(p.game_id)) continue
    const pk = runnerEvents(p).pk
    if (pk && p.pitcher_id) at(p.game_id, p.pitcher_id).pk += pk
    if (!/picked off|stole home/i.test(p.narrative ?? '')) continue
    for (const { id, clause } of runners(p)) {
      if (/\bpicked off\b/.test(clause)) at(p.game_id, id).pko++
      if (/\bstole home\b/.test(clause)) at(p.game_id, id).sbh++
    }
  }
  for (const l of plateAppearanceLines(league, plays, games)) {
    if (l.pitcher_id) {
      const t = at(l.game_id, l.pitcher_id)
      t.gba += l.gb ?? 0
      t.lda += l.ld ?? 0
      t.fba += l.fb ?? 0
      t.pua += l.pu ?? 0
      t.ftipa += l.ftip ?? 0
      t.pkt += l.pkt ?? 0
      addPitchTally(t.tallyA, paTally(l))
    }
    if (!l.batter_id) continue
    const t = at(l.game_id, l.batter_id)
    t.gbs += l.gb ?? 0
    t.lds += l.ld ?? 0
    t.fbs += l.fb ?? 0
    t.pus += l.pu ?? 0
    t.ftips += l.ftip ?? 0
    t.pulls += l.pull ?? 0
    t.ctrs += l.ctr ?? 0
    t.oppos += l.oppo ?? 0
    t.pitches += l.pitches
    addPitchTally(t.tally, paTally(l))
    const bunt = l.bunt ?? 0, hit = l.h > 0 ? 1 : 0
    t.bunts += bunt
    t.bunth += bunt && hit
    t.ifh += l.ifh ?? 0
    t.phh += (l.ph ?? 0) && hit
  }
  return out
}

function buildTeamInningLines(league: League, plays: RunValuePlay[], games: LeagueGame[]): TeamInningLine[] {
  const gameById = new Map(games.map(g => [g.id, g]))
  const sorted = inOrder(plays, gameById)
  const out: TeamInningLine[] = []
  let gameId = ''
  let score = { top: 0, bottom: 0 }
  let line: TeamInningLine | null = null
  let before = { us: 0, them: 0 }
  const close = () => {
    if (!line) return
    const us = score[line.half], them = score[line.half === 'top' ? 'bottom' : 'top']
    line.tooklead = before.us <= before.them && us > them ? 1 : 0
    out.push(line)
    line = null
  }
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    if (p.game_id !== gameId) { close(); gameId = p.game_id; score = { top: 0, bottom: 0 } }
    const g = gameById.get(p.game_id)!
    const id = halfKey(p)
    if (line?.id !== id) {
      close()
      const us = score[p.half], them = score[p.half === 'top' ? 'bottom' : 'top']
      before = { us, them }
      line = {
        id, game_id: p.game_id, team_id: p.half === 'top' ? g.away_team_id : g.home_team_id,
        inning: p.inning, half: p.half, sequence: p.sequence,
        r: 0, h: 0, doubles: 0, triples: 0, hr: 0, tb: 0, bb: 0, so: 0, hbp: 0, ab: 0, sh: 0, sf: 0, r2: 0,
        trail: Math.max(0, them - us), tooklead: 0, start: { us, them }, sb: 0, sbh: 0, cs: 0, pk: 0,
      }
    }
    const l = line!
    const run = runnerEvents(p)
    l.sb += run.sb; l.sbh += run.sbh; l.cs += run.cs; l.pk += run.pk
    const runs = league.runsOnPlay(p)
    l.r += runs
    if (p.outs === 2) l.r2 += runs
    score[p.half] += runs
    if (!league.isPlateAppearance(p) || partOfNext(p, sorted[i + 1])) continue
    if (l.ab + l.bb + l.hbp + l.sh === 0) l.sequence = p.sequence
    const ev = p.event_type ?? ''
    if (ev === 'walk') l.bb++
    else if (ev === 'hit_by_pitch') l.hbp++
    // `sacrifice` is the sac fly; the bunt is "SAC" on its out (sacrifice.ts). Until Nov 2026 this
    // filed every sac fly as a bunt and every bunt as an at-bat.
    else if (ev === 'sacrifice') l.sf++
    else if (isSacBunt(p)) l.sh++
    // Not an at-bat, and in no column of a box score's batting line either, so the half's
    // `ab + bb + hbp + sf + sh` leaves it out the way the box score's own sum does.
    else if (!isCatcherInterference(p)) l.ab++
    if (ev === 'strikeout') l.so++
    if (HITS.has(ev)) {
      l.h++; l.tb += BASES[ev]
      if (ev === 'double') l.doubles++
      else if (ev === 'triple') l.triples++
      else if (ev === 'home_run') l.hr++
    }
  }
  close()
  return out
}

// ─── Built once per log ───────────────────────────────────────────────────────
//
// EACH OF THESE IS A WALK OF A WHOLE SEASON'S LOG, about 16ms on a desktop for 3,707 plays and five
// times that on a phone, and the same season was being walked again and again: the search box asked
// it once for every Find row it counted (up to four a pause), once a keystroke for a plate-appearance
// record or a first, and the Find board a row opens built it once more. Keyed on the identity of the
// log and the games handed in, so a reader holding the same arrays gets the same lines back, and a
// fresh read of the log (a new array) builds fresh lines while the old ones are collected. A caller
// that cuts the log or the schedule must hand the same cut back each time to share it (`seasonGames`
// and the identity-keeping `cut` in src/wpbl), or it builds its own copy, which is only slower.
//
// THE LINES ARE SHARED, SO NOTHING MAY CHANGE THEM. Every reader maps or filters into arrays of its
// own (runFinder copies a line before it relabels one); sorting or editing one of these in place
// would change what every other surface sees.
type Built = Map<unknown, unknown>
const built = new WeakMap<readonly unknown[], WeakMap<readonly unknown[], Built>>()
function slot<R>(build: unknown, plays: readonly unknown[], games: readonly unknown[]): WeakMap<object, R> {
  let byGames = built.get(plays)
  if (!byGames) { byGames = new WeakMap(); built.set(plays, byGames) }
  let byBuild = byGames.get(games)
  if (!byBuild) { byBuild = new Map(); byGames.set(games, byBuild) }
  let byExtra = byBuild.get(build) as WeakMap<object, R> | undefined
  if (!byExtra) { byExtra = new WeakMap(); byBuild.set(build, byExtra) }
  return byExtra
}
function remembered<R>(build: unknown, extra: object, plays: readonly unknown[], games: readonly unknown[], make: () => R): R {
  const byExtra = slot<R>(build, plays, games)
  if (byExtra.has(extra)) return byExtra.get(extra)!
  const out = make()
  byExtra.set(extra, out)
  return out
}

export function inningPitchingLines(league: League, plays: RunValuePlay[], games: LeagueGame[]): InningPitchingLine[] {
  return remembered(buildInningPitchingLines, league, plays, games, () => buildInningPitchingLines(league, plays, games))
}

export function plateAppearanceLines(league: League, plays: RunValuePlay[], games: LeagueGame[]): PlateAppearanceLine[] {
  return remembered(buildPlateAppearanceLines, league, plays, games, () => buildPlateAppearanceLines(league, plays, games))
}

/**
 * `plateAppearanceLines`, built a few games at a time with `pause()` between, into the same store:
 * a reader asking for the same plays and games afterward gets these lines and builds nothing.
 *
 * FOR WARMING, WHERE NOBODY IS WAITING. A season's lines are one long task, about a fifth of a second
 * at a phone's speed (Dec 9, 2026), and the search box warms them as a question starts to look like
 * one, so that task landed on the next key typed. In steps of `STEP_MS` the keys get in between. A
 * reader that needs the lines before the steps finish builds them whole as before, and the steps then
 * hand back that copy rather than keep a second one.
 */
export async function plateAppearanceLinesInSteps(league: League, plays: RunValuePlay[], games: LeagueGame[],
  pause: () => Promise<void>): Promise<PlateAppearanceLine[]> {
  const store = slot<PlateAppearanceLine[]>(buildPlateAppearanceLines, plays, games)
  const done = store.get(league)
  if (done) return done
  const gameById = new Map(games.map(g => [g.id, g]))
  const sorted = inOrder(plays, gameById)
  const lines: PlateAppearanceLine[] = []
  let from = 0
  while (from < sorted.length) {
    // Whole games only (`gameLines`), at least one and as many as fit in a step.
    const started = performance.now()
    do {
      const end = endOfGame(sorted, from)
      for (const l of gameLines(league, sorted.slice(from, end), gameById)) lines.push(l)
      from = end
    } while (from < sorted.length && performance.now() - started < STEP_MS)
    if (from < sorted.length) {
      await pause()
      const meanwhile = store.get(league)
      if (meanwhile) return meanwhile
    }
  }
  markHitRuns(lines, gameById)
  const meanwhile = store.get(league)
  if (meanwhile) return meanwhile
  store.set(league, lines)
  return lines
}
const STEP_MS = 8
/** The index just past the last row of `sorted[i]`'s game. */
function endOfGame(sorted: RunValuePlay[], i: number): number {
  let j = i + 1
  while (j < sorted.length && sorted[j].game_id === sorted[i].game_id) j++
  return j
}

export function playTotals(league: League, plays: RunValuePlay[], games: LeagueGame[]): Map<string, PlayTotals> {
  return remembered(buildPlayTotals, league, plays, games, () => buildPlayTotals(league, plays, games))
}

export function teamInningLines(league: League, plays: RunValuePlay[], games: LeagueGame[]): TeamInningLine[] {
  return remembered(buildTeamInningLines, league, plays, games, () => buildTeamInningLines(league, plays, games))
}

function fieldingPass(plays: RunValuePlay[], games: LeagueGame[], src: FielderSource): { fielders: FieldingInningLine[]; clubs: FieldingInningLine[] } {
  return remembered(buildFieldingPass, src, plays, games, () => buildFieldingPass(plays, games, src))
}
