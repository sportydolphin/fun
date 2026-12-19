import { ipToOuts, outsToIp } from './innings'
import type { FieldingInningLine, InningPitchingLine, PitchTally, PitchTallyKey, PlateAppearanceLine, PlayTotals, TeamInningLine } from './inningLines'
import { ordinal, shortDate } from '../lib/format'
import { scopedLines, type SeasonScope } from './season'
import { cached } from '../lib/textMemo'
import type { BattingGameLine, FieldingGameLine, LeagueGame, LeaguePlayer, PitchingGameLine } from './types'

/**
 * The finder: every game line in the league that matches a set of conditions.
 *
 * WHAT IT IS FOR. The Stats boards answer questions somebody thought to put on a board. This
 * answers the ones nobody did: how many times did anyone strike out five in a game, who has
 * gone four for four more than once, has a pitcher ever walked nobody through five. Those are
 * the questions a fan asks out loud, and without this the only way to answer one is to read
 * thirty box scores.
 *
 * WHY IT IS TRACTABLE HERE AND NEEDS A DATA WAREHOUSE ELSEWHERE. Baseball Reference built
 * Stathead because MLB has millions of game lines and no browser can sort them. A WPBL
 * season is about 750: every batting and pitching line the WPBL has ever produced is
 * already in memory when the Stats tab opens, cached app-wide by `fetchWpblAllLines`, each one
 * carrying its own `game_id`. So the query engine is a `filter` and a `sort`, with no index, no
 * RPC, no new table and no new request. The hard part of this feature is not the searching.
 *
 * THE RESULT IS TWO ANSWERS, NOT ONE, and that is the design. A list of matching games answers
 * "when did this happen"; the tally beside it answers "who does this most", which is the more
 * interesting half and is free once the matching is done. Stathead charges for the second one.
 *
 * WHAT CHANGES FOR MLB IS THE SIZE, NOT THE ENGINE. A WPBL season is about 750 lines and an MLB
 * one about 80,000, which is still a filter a browser can run, but not a download it should make
 * on every visit: the MLB mirror (ROADMAP item 6, step 3) decides how the lines arrive. Nothing
 * below depends on the league, so it takes no `League`. The WPBL binding is `runWpblFinder` in
 * src/wpbl/derive/finder.ts.
 *
 * TWO GRAINS: A GAME, OR A SEASON. "Five home runs" in a game is a question about one night and
 * "five home runs" on the season is a question about a body of work, and a reader asks both in the
 * same breath. Season mode is the same engine over the same lines: each player's lines are summed
 * (after the team, opponent and venue cuts, so "at home" is a home split) and the conditions run on
 * the sums. It is the only place a RATE can be asked about, since a batting average over one night
 * is three at-bats, and a rate needs a qualifying bar or the answer to ".300 hitters" is a pinch
 * hitter who went 1-for-2. See `runFinder`.
 *
 * EVERY CONDITION IS AND. Nothing here builds an OR, and that is a deliberate stopping point
 * rather than an oversight: "five strikeouts AND no walks" is a question people actually ask,
 * "five strikeouts OR no walks" is not, and offering a boolean tree would cost the whole UI.
 */

export type FinderSide = 'hitting' | 'pitching'
/**
 * Every side the board can search: the two above, and the glove.
 *
 * A SEPARATE TYPE RATHER THAN A WIDER FinderSide, because the two are not the same question. Every
 * section has batting and pitching lines; only one that stores fielding lines has a Fielding side
 * (WPBL does, MLB's mirror does not yet), and everything keyed by `FinderSide` (the ranking,
 * all-time and Bests tables in finderSearch.ts) is about boards that have no Fielding side.
 * Widened, each of those would need a fielding entry that means nothing.
 */
export type FinderBoardSide = FinderSide | 'fielding'

/** The three comparisons, which is all a box-score number ever needs. */
export type FinderOp = 'gte' | 'lte' | 'eq'

export const FINDER_OPS: { op: FinderOp; label: string; symbol: string }[] = [
  { op: 'gte', label: 'at least', symbol: '≥' },
  { op: 'lte', label: 'at most', symbol: '≤' },
  { op: 'eq', label: 'exactly', symbol: '=' },
]

export interface FinderCondition {
  field: string
  op: FinderOp
  /** Already in the field's OWN unit: innings are stored as outs, so this is outs. */
  value: number
}

/** Which side of the game a line sits on, and where it was played. */
export type FinderVenue = 'any' | 'home' | 'away'

/** What one match is: a single game line, a player's lines summed over the season on screen, one
 *  pitcher's half-inning, or one plate appearance (both from the play log, src/league/inningLines.ts).
 *  The inning grain is pitching only: a batter's half-inning is one trip to the plate, rarely two,
 *  which is the plate-appearance grain, asked of either side. `club` is a team's whole game: its
 *  batting, pitching or fielding lines of one game summed ("most runs in a game by a team", shutouts,
 *  no-hitters), built from the same lines as a game, so it costs no read. */
export type FinderPer = 'game' | 'season' | 'inning' | 'pa' | 'club'

export interface FinderQuery {
  conditions: FinderCondition[]
  /** The team the player was playing FOR. Null is every team. */
  teamId: string | null
  /** The team being played AGAINST. Null is every team. */
  oppId: string | null
  venue: FinderVenue
  scope: SeasonScope
  per: FinderPer
  /** THE MATCHUP: one batter, one pitcher, or both, at the plate-appearance grain only. A trip to the
   *  plate is the one line that names both players, so it is the only grain where "against this
   *  pitcher" is a fact about the line rather than about the game (a box-score line knows only the
   *  team it faced). Either side can ask either: on Hitting a pitcher picks who batters faced, on
   *  Pitching a batter picks who pitchers faced, and with both set it is the head-to-head. Ignored at
   *  every other grain, and absent is everyone. */
  /** FILED UNDER THE TEAM rather than each player, where a grain has both. Fielding by the inning: a
   *  team's half-inning in the field, every charge counted whether or not the log let it be placed on
   *  a fielder (`clubinning` at the head of `q`). Hitting by the season: a team's season at the plate
   *  (`clubseason`), its two-out runs, and the same cut by a situation ("team avg with 2 outs").
   *  Pitching by the season: a team's staff, summed from the trips ("team era vs lefties").
   *  Ignored at every other grain. */
  byClub?: boolean
  batterId?: string | null
  pitcherId?: string | null
  /** A SPAN OF THE SEASON: the games from one date and up to another, each `MMDD` (any year on the
   *  board, which is one season) or `YYYYMMDD`. "Since August", "in September". Absent is the season. */
  from?: string | null
  to?: string | null
  /** The last N games of the team asked for, or of the one player, or the league's last N when
   *  neither is: "Queens last 10", "Whitmore last game". Cut after every other cut. */
  last?: number | null
  /** THE OTHER PLAYER'S HAND: the pitcher's throwing arm on Hitting, the side the batter stood in on
   *  Pitching (a switch hitter's is the one facing the pitcher's arm). Only a plate appearance names
   *  both players, so it asks that grain, and a hitter's season, which is then summed from those plate
   *  appearances ("avg vs lefties"). Ignored at every other grain. */
  hand?: 'L' | 'R' | null
  /** GAMES THAT WENT PAST THE LEAGUE'S REGULATION LENGTH (`FinderOptions.regulationInnings`): "home
   *  runs in extra inning games". The whole game, unlike "in extras" said of a play, which is the
   *  inning cut (`inn`). Absent is every game. */
  extra?: boolean | null
  /** GAMES OF A DOUBLEHEADER: two or more finals between the same two teams on one date, numbered in
   *  the order they were played. `any` is either game, 1 the opener, 2 the nightcap. */
  dh?: 'any' | 1 | 2 | null
  /** A STRETCH OF N STRAIGHT GAMES, at the season grain: each player's best run of N games in a row
   *  (of the games they played, after every other cut), by the question's first stat. "Most home
   *  runs in 5 games", "best avg over 10 games". Hitting and Pitching only. Absent is the season. */
  stretch?: number | null
  /** EVERY SEASON SUMMED INTO ONE ROW, at the season grain: a career. Without it, lines from more than
   *  one year make one row per player per year, so "most home runs in a season" over every season is a
   *  list of seasons and not of careers. Ignored at every other grain, and a no-op on one year's lines. */
  career?: boolean | null
  /** WHICH END OF THE FIRST STAT COMES FIRST, when the question asks for the other one: "lowest avg
   *  with RISP", "highest ERA vs LHP". Absent is the stat's good end, which is how every ranking read
   *  until Dec 6, 2026, so "worst" had no question to ask. A column the reader sorts still wins. */
  order?: 'asc' | 'desc' | null
  /** ONE PLAYER'S LINES: the player each match is filed under, at a game, a season or a pitcher's
   *  inning. Not at a plate appearance, where the matchup's batter (Hitting) or pitcher (Pitching) is
   *  the same thing and the board swaps one for the other with the grain (`finderPlayerAt`), and not
   *  at a team's half-inning, which is nobody's. Before it, a name in a typed question was dropped,
   *  since Find could not ask about one player. Absent is everyone. */
  playerId?: string | null
}

/** Whether a query names a matchup that its grain can ask. */
export function hasMatchup(q: Pick<FinderQuery, 'per' | 'batterId' | 'pitcherId'>): boolean {
  return q.per === 'pa' && !!(q.batterId || q.pitcherId)
}

// A HITTER'S SEASON SUMMED FROM PLATE APPEARANCES. No box-score line splits by the pitcher or by the
// situation a trip began in, so a season against one arm, against one pitcher ("avg off Whitmore") or
// in one situation ("avg with RISP") is summed from the plate appearances that fit, a game line per
// night. "avg with risp" and "hr off whitmore" offered nothing, or the plays with the average dropped,
// until Nov 10, 2026. Only the situation a trip began in cuts that way, not how it ended.
// The count's splits and the order (Dec 2026) are where a trip began too: "avg ahead in the count",
// "ops the 3rd time through", "hr after a walk".
export const SITUATION_KEYS: ReadonlySet<string> = new Set(['inn', 'paouts', 'on', 'risp', 'balls', 'scount',
  'ahead', 'even', 'behind', 'after10', 'after01', 'tto', 'afterbb', 'afterhr', 'afterh'])
/** Every flag a hitter's season can be cut by: where a trip began, and three things about the trip
 *  that are not its result, so "most leadoff home runs", "most walk-off hits" and "most grand slams"
 *  (a home run with the bases loaded) rank players by summing the trips that were one. Until Nov 2026
 *  those listed every such plate appearance, a list a reader then counted by hand. The parser's
 *  situations stay `SITUATION_KEYS`: a leadoff or a walk-off said beside a stat is an event, read as
 *  one, and only "most" turns it into a ranking (`finderAskReadings`). */
export const PA_CUT_KEYS: ReadonlySet<string> = new Set([...SITUATION_KEYS, 'leadoff', 'walkoff', 'ph'])
/** What such a season can count truthfully: a plate appearance carries no runs scored or steals. Its
 *  RBI are the scorer's own, off the narrative (`PlateAppearanceLine.rbi`), which is what lets "most
 *  two-out RBI" rank anyone: until Nov 2026 it listed the two-out plays a run scored on. */
export const PA_SEASON_KEYS: ReadonlySet<string> = new Set(['g', 'pa', 'ab', 'h', '1b', '2b', '3b', 'hr', 'xbh', 'tb', 'rbi', 'bb', 'so', 'hbp', 'sf', 'sh', 'avg', 'obp', 'slg', 'ops'])

// A PITCHER'S SEASON IS SUMMED THE SAME WAY (Dec 2026): against one side of the plate, in one inning
// or in one situation. Its runs are the ones charged to each trip (`PlateAppearanceLine.rc`), which
// reconcile with the box score's earned runs pitcher by pitcher (src/wpbl/__tests__/paCharges.test.ts).
// An ERA by the batter's side or by the inning holds, since a runner reaches and scores in one inning
// and against one batter. An ERA "with RISP" does not: the runs charged to a trip that began with a
// runner in scoring position are the runs of the batter who reached on it, not of the runner who was
// there, so no splits page prints one. There the season is its opponents' line (OPS against).
/** The situations a pitcher's ERA survives being cut by. */
const ERA_CUT_KEYS: ReadonlySet<string> = new Set(['inn'])
/** What a pitcher's season summed from plate appearances can count: what a trip says, and the runs
 *  and innings charged to it, which `pitchingEraCut` drops where they mean nothing. */
export const PIT_PA_SEASON_KEYS: ReadonlySet<string> = new Set(['g', 'ip', 'bf', 'h', 'hr', 'bb', 'so', 'hbp', 'r', 'er', 'era', 'whip',
  'pitches', 'strikes', 'baserunners', 'oavg', 'oobp', 'oslg', 'oops'])
const PIT_RUN_KEYS: ReadonlySet<string> = new Set(['ip', 'r', 'er', 'era', 'whip'])
/** Whether a pitcher's season in these cuts has an ERA: no situation but the inning. */
export function pitchingEraCut(conditions: readonly Pick<FinderCondition, 'field'>[]): boolean {
  return conditions.every(c => !PA_CUT_KEYS.has(c.field) || ERA_CUT_KEYS.has(c.field))
}
/** Whether a pitcher's season summed from plate appearances can say this in these cuts. */
export function pitchingPaSeasonKey(key: string, conditions: readonly Pick<FinderCondition, 'field'>[]): boolean {
  return PIT_PA_SEASON_KEYS.has(key) && (pitchingEraCut(conditions) || !PIT_RUN_KEYS.has(key))
}

/** Whether a question's season is summed from plate appearances (see SITUATION_KEYS). */
export function seasonFromPas(side: FinderBoardSide, q: Pick<FinderQuery, 'per' | 'conditions'> & { hand?: FinderQuery['hand']; pitcherId?: string | null; byClub?: boolean }): boolean {
  if (q.per !== 'season') return false
  // A team's staff too: no box line files a season under the team, and the trips each carry it.
  if (side === 'pitching') return !!q.hand || !!q.byClub || q.conditions.some(c => PA_CUT_KEYS.has(c.field) || PIT_OPP_KEYS.has(c.field))
  return side === 'hitting' && (!!q.hand || !!q.pitcherId || q.conditions.some(c => PA_CUT_KEYS.has(c.field)))
}

/** Whether the pitcher a query names can be asked at its grain: the matchup's plate appearance, and a
 *  hitter's season against one pitcher. */
export function finderPitcherApplies(side: FinderBoardSide, per: FinderPer): boolean {
  return per === 'pa' || (per === 'season' && side === 'hitting')
}

/** Whether one player can be asked about at this grain on this side (see `FinderQuery.playerId`). */
export function finderPlayerApplies(side: FinderBoardSide, per: FinderPer, byClub = false): boolean {
  return per === 'game' || (per === 'season' && !(side !== 'fielding' && byClub)) || (per === 'inning' && side !== 'hitting' && !(side === 'fielding' && byClub))
}

/**
 * The one player every row is about, or null: a plate appearance's batter on Hitting and pitcher on
 * Pitching, and the player picked at a grain that takes one. The matchup's other player does not
 * make the rows one player's (every batter Kelsie Whitmore faced is many rows of many names).
 */
export function finderOnePlayer(side: FinderBoardSide, q: Pick<FinderQuery, 'per' | 'batterId' | 'pitcherId' | 'playerId' | 'byClub'>): string | null {
  if (q.per === 'season') return null
  if (q.per === 'pa') return (side === 'pitching' ? q.pitcherId : side === 'hitting' ? q.batterId : null) ?? null
  return q.playerId && finderPlayerApplies(side, q.per, q.byClub) ? q.playerId : null
}

/** Whether a query asks about particular players at all: a matchup, or one player where it applies. */
export function hasPlayerFilter(side: FinderBoardSide, q: Pick<FinderQuery, 'per' | 'batterId' | 'pitcherId' | 'playerId' | 'byClub'>): boolean {
  return hasMatchup(q) || (!!q.playerId && finderPlayerApplies(side, q.per, q.byClub))
}

/**
 * The same players at another grain. A player picked for single games is the batter of a plate
 * appearance on Hitting and its pitcher on Pitching, and back again, so switching grain keeps the
 * question about them rather than dropping the name. The matchup's other player has no place at
 * the coarser grains, and goes.
 */
export function finderPlayerAt<Q extends Pick<FinderQuery, 'per' | 'batterId' | 'pitcherId' | 'playerId'>>(side: FinderBoardSide, q: Q, per: FinderPer): Q {
  const own = side === 'pitching' ? 'pitcherId' : 'batterId'
  if (per === 'pa') {
    const carried = q.per === 'pa' ? q[own] : q.playerId
    return { ...q, playerId: null, batterId: null, pitcherId: null, ...(side !== 'fielding' && carried ? { [own]: carried } : {}) }
  }
  const carried = q.per === 'pa' ? (side === 'fielding' ? null : q[own]) : q.playerId
  // The pitcher goes too, even to a hitter's season, which could be cut by one: switching grain is
  // asking about the batter's lines, and a cut the reader cannot see carried over would narrow them.
  return { ...q, batterId: null, pitcherId: null, playerId: carried ?? null }
}

export const EMPTY_FINDER_QUERY: FinderQuery = {
  conditions: [], teamId: null, oppId: null, venue: 'any', scope: 'regular', per: 'game',
}

interface Field<L> {
  key: string
  label: string
  /** The unit drawn beside the number, when this field is the headline. */
  unit: string
  value: (l: L) => number
  /** How the stored number is drawn. Innings are the only field where they differ. */
  display?: (v: number) => string
  /** Turn what the reader typed into the stored unit. Innings again: "4.2" is 14 outs. */
  parse?: (raw: string) => number
  /** Turn the stored unit back into what the reader would have typed, for the input box. */
  unparse?: (v: number) => string
  /** Only a season can be asked about this: games played, and every rate. */
  seasonOnly?: boolean
  /** Only an inning or a plate appearance can be asked about this (which inning it was, the count):
   *  never a game or a season. Which of the two is `INNING_KEYS` / the PA keys. */
  fineOnly?: boolean
  /** Only a team's whole game can be asked about this: whether it won, and by how much. */
  clubOnly?: boolean
  /** Only a player's single game: a streak, counted on the game that ends it, which a season or a
   *  team's game summing would turn into nonsense. */
  gameOnly?: boolean
  /** Below zero means something (a loss by five is a margin of -5), so a minus is read, not dropped. */
  signed?: boolean
  /** From the play log at every grain: a pitcher's pickoffs and a batter's pitches seen, which no
   *  box-score line carries, so a game or a season has them only where the section reads its plays
   *  (`FinderOptions.playTotals`, `finderFields`' `plays`). */
  playOnly?: boolean
  /** A rate, which needs a qualifying bar before it means anything (see `runFinder`). */
  rate?: boolean
  /** Lower is the better end (ERA, WHIP), so a list ordered by it starts at the bottom. */
  lowerBetter?: boolean
  /** Only a pitcher's season summed from plate appearances knows this: the opponents' rates, which
   *  need the at-bats and total bases no pitching box line carries. */
  paSeason?: boolean
  /** A whole season's figure the section stores rather than sums (`FinderOptions.stored`). */
  stored?: boolean
}

// ─── What can be asked about ──────────────────────────────────────────────────
//
// EVERY NUMBER ON THE FEED'S LINE, and nothing derived. A finder whose fields are a curated
// subset is a board with extra steps: the whole point is the question nobody anticipated, so
// the list is "what the box score records" rather than "what we think is interesting". The one
// exception in each direction is a sum the line does not carry but a reader plainly means:
// times on base for a hitter, and baserunners allowed for a pitcher.
const HIT_FIELDS: Field<BattingGameLine>[] = [
  { key: 'h', label: 'Hits', unit: 'H', value: l => l.h },
  { key: 'ab', label: 'At-bats', unit: 'AB', value: l => l.ab },
  { key: 'tb', label: 'Total bases', unit: 'TB', value: l => l.tb },
  { key: 'hr', label: 'Home runs', unit: 'HR', value: l => l.hr },
  { key: '2b', label: 'Doubles', unit: '2B', value: l => l.doubles },
  { key: '3b', label: 'Triples', unit: '3B', value: l => l.triples },
  // Two sums the line does not carry and a reader asks for by name: "4 singles", "most extra-base
  // hits in an inning". Read off the same four counts, so every grain that has them has these.
  { key: '1b', label: 'Singles', unit: '1B', value: l => l.h - l.doubles - l.triples - l.hr },
  { key: 'xbh', label: 'Extra-base hits', unit: 'XBH', value: l => l.doubles + l.triples + l.hr },
  { key: 'rbi', label: 'Runs batted in', unit: 'RBI', value: l => l.rbi },
  { key: 'r', label: 'Runs scored', unit: 'R', value: l => l.r },
  { key: 'bb', label: 'Walks', unit: 'BB', value: l => l.bb },
  { key: 'so', label: 'Strikeouts', unit: 'SO', value: l => l.so },
  { key: 'hbp', label: 'Hit by pitch', unit: 'HBP', value: l => l.hbp },
  { key: 'sb', label: 'Stolen bases', unit: 'SB', value: l => l.sb },
  { key: 'cs', label: 'Caught stealing', unit: 'CS', value: l => l.cs },
  { key: 'gdp', label: 'Grounded into DP', unit: 'GDP', value: l => l.gdp ?? 0 },
  { key: 'sf', label: 'Sacrifice flies', unit: 'SF', value: l => l.sf },
  { key: 'sh', label: 'Sacrifice bunts', unit: 'SH', value: l => l.sh },
  { key: 'ob', label: 'Times on base', unit: 'TOB', value: l => l.h + l.bb + l.hbp },
  // The trips to the plate, summed the way `plateAppearances` does it. Sac hits are in, which
  // is the half every hand-rolled copy of this has dropped: see stats.ts.
  { key: 'pa', label: 'Plate appearances', unit: 'PA', value: l => l.ab + l.bb + l.hbp + l.sf + l.sh },
]

// THE DECISION AS FOUR COUNTS. A line carries it as one letter (`decision`), which a season cannot
// sum, so each line is read once into a 0 or 1 per decision (`decided`) before anything filters or
// sums it. A night's "wins at least 1" is then the game a pitcher won, and a season's is the sum.
type DecidedPitching = PitchingGameLine & { w: number; l: number; sv: number; hld: number; cg: number }
const decided = (l: PitchingGameLine, solo?: ReadonlySet<string>): DecidedPitching => ({
  ...l,
  w: l.decision === 'W' ? 1 : 0, l: l.decision === 'L' ? 1 : 0,
  sv: l.decision === 'S' ? 1 : 0, hld: l.decision === 'H' ? 1 : 0,
  cg: solo?.has(l.id) ? 1 : 0,
})

/**
 * A COMPLETE GAME IS THE TEAM'S ONLY PITCHER THAT DAY, which no line says: the feed has no CG column,
 * so it is read off how many pitchers each team used in each game. Every line in, not the cut, so
 * "complete games vs Boston" is still the whole game. A line with no outs (a forfeit row) is none.
 */
function soloPitchers(pitching: readonly PitchingGameLine[]): Set<string> {
  const count = new Map<string, number>()
  for (const l of pitching) count.set(`${l.game_id}|${l.team_id}`, (count.get(`${l.game_id}|${l.team_id}`) ?? 0) + 1)
  return new Set(pitching.filter(l => l.outs > 0 && count.get(`${l.game_id}|${l.team_id}`) === 1).map(l => l.id))
}

const PIT_FIELDS: Field<DecidedPitching>[] = [
  // STORED IN OUTS AND ASKED FOR IN INNINGS, which is the one field where the two differ.
  // "4.2" is four and two thirds, not four point two, so the input is parsed with `ipToOuts`
  // rather than with Number: typed as a decimal, an innings threshold is wrong by a third of
  // an inning about two thirds of the time, and it reads perfectly either way.
  { key: 'ip', label: 'Innings pitched', unit: 'IP', value: l => l.outs,
    display: outsToIp, parse: ipToOuts, unparse: outsToIp },
  { key: 'w', label: 'Wins', unit: 'W', value: l => l.w },
  { key: 'l', label: 'Losses', unit: 'L', value: l => l.l },
  { key: 'sv', label: 'Saves', unit: 'SV', value: l => l.sv },
  { key: 'hld', label: 'Holds', unit: 'HLD', value: l => l.hld },
  { key: 'gs', label: 'Games started', unit: 'GS', value: l => l.gs ?? 0 },
  { key: 'cg', label: 'Complete games', unit: 'CG', value: l => l.cg },
  { key: 'so', label: 'Strikeouts', unit: 'K', value: l => l.so },
  { key: 'h', label: 'Hits allowed', unit: 'H', value: l => l.h },
  { key: 'r', label: 'Runs allowed', unit: 'R', value: l => l.r },
  { key: 'er', label: 'Earned runs', unit: 'ER', value: l => l.er },
  { key: 'bb', label: 'Walks allowed', unit: 'BB', value: l => l.bb },
  { key: 'hr', label: 'Home runs allowed', unit: 'HR', value: l => l.hr },
  { key: 'hbp', label: 'Hit batters', unit: 'HBP', value: l => l.hbp },
  { key: 'wp', label: 'Wild pitches', unit: 'WP', value: l => l.wp },
  { key: 'bk', label: 'Balks', unit: 'BK', value: l => l.bk },
  { key: 'bf', label: 'Batters faced', unit: 'BF', value: l => l.bf ?? 0 },
  { key: 'pitches', label: 'Pitches thrown', unit: 'P', value: l => l.pitches ?? 0 },
  { key: 'strikes', label: 'Strikes thrown', unit: 'STR', value: l => l.strikes ?? 0 },
  { key: 'baserunners', label: 'Baserunners allowed', unit: 'BR', value: l => l.h + l.bb + l.hbp },
]

// THE GLOVE: every number on the fielding line, and total chances, the sum a reader means by "how
// much fielding" and the denominator of fielding percentage. No position, because the line has none:
// "3 errors at shortstop" cannot be asked, only "3 errors".
const FLD_FIELDS: Field<FieldingGameLine>[] = [
  { key: 'tc', label: 'Total chances', unit: 'TC', value: l => l.po + l.a + l.e },
  { key: 'po', label: 'Putouts', unit: 'PO', value: l => l.po },
  { key: 'a', label: 'Assists', unit: 'A', value: l => l.a },
  { key: 'e', label: 'Errors', unit: 'E', value: l => l.e },
  { key: 'dp', label: 'Double plays turned', unit: 'DP', value: l => l.dp },
  { key: 'pb', label: 'Passed balls', unit: 'PB', value: l => l.pb },
  { key: 'sba', label: 'Stolen bases allowed', unit: 'SBA', value: l => l.sba },
  { key: 'ci', label: 'Catcher’s interference', unit: 'CI', value: l => l.ci },
]

// STREAKS ACROSS GAMES, each counted ONCE, on the game that ends the run, as the runs of plays are
// (`markRuns` in inningLines.ts): a twelve-game hitting streak is one row, dated its last game, and
// "longest hitting streak" is the first row of "at least 1", highest first. A game with no at-bat
// (walked every time) neither extends a hitting streak nor ends it, and a game with no plate appearance
// does neither to an on-base streak, the way the record books count them.
type StreakLine = BattingGameLine & { hstreak?: number; obstreak?: number }
const HIT_STREAK_FIELDS: Field<StreakLine>[] = [
  { key: 'hstreak', label: 'Hitting streak', unit: 'G', value: l => l.hstreak ?? 0, gameOnly: true },
  { key: 'obstreak', label: 'On-base streak', unit: 'G', value: l => l.obstreak ?? 0, gameOnly: true },
]

/** Each player's streaks over the lines handed in, in game order, set on the line that ends each. */
function markStreaks<G extends LeagueGame>(lines: BattingGameLine[], gameById: ReadonlyMap<string, G>): StreakLine[] {
  const when = (l: BattingGameLine) => {
    const g = gameById.get(l.game_id) as (G & { start_time?: string | null }) | undefined
    return `${g?.game_date ?? ''} ${g?.start_time ?? ''} ${l.game_id}`
  }
  const out: StreakLine[] = lines.map(l => ({ ...l, hstreak: 0, obstreak: 0 }))
  const byPlayer = new Map<string, StreakLine[]>()
  for (const l of out) byPlayer.set(l.player_id, [...(byPlayer.get(l.player_id) ?? []), l])
  const run = (list: StreakLine[], field: 'hstreak' | 'obstreak', counts: (l: StreakLine) => boolean, did: (l: StreakLine) => boolean) => {
    let n = 0, last: StreakLine | null = null
    const close = () => { if (last && n > 0) last[field] = n; n = 0; last = null }
    for (const l of list) {
      if (!counts(l)) continue
      if (did(l)) { n++; last = l } else close()
    }
    close()
  }
  for (const list of byPlayer.values()) {
    list.sort((a, b) => (when(a) < when(b) ? -1 : 1))
    run(list, 'hstreak', l => l.ab > 0 || l.h > 0, l => l.h > 0)
    run(list, 'obstreak', l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0, l => l.h + l.bb + l.hbp > 0)
  }
  return out
}

// ─── What only a season can be asked about ────────────────────────────────────
//
// A season line is the player's game lines summed, plus `g`, the games in it. Every counting field
// above reads a sum exactly as it reads one night, so these are only what a sum adds: games, and
// the rates.
//
// RATES ARE STORED AS INTEGERS IN THEIR LAST PRINTED DIGIT, the way innings are stored as outs: a
// .300 average is 300 and a 2.45 ERA is 245. That keeps every condition an integer, which is what
// the address grammar can carry (its separator is a dot), and it makes "over .300" exactly what a
// reader means, 301 and up, rather than a float comparison that 0.3 fails by a rounding error.
type SeasonBatting = BattingGameLine & { g: number }
type SeasonPitching = DecidedPitching & { g: number }

// NO DENOMINATOR IS NO VALUE, NOT ZERO: NaN, which passes no condition, sorts last either way
// (`missingLast`) and prints a dash. It was 0 until Nov 23, 2026, so a hitter with walks and no
// at-bats read AVG .000 and OPS 1.000 here while the Players board showed a dash, and "OPS at least
// 1.000" named them.
const ratio = (num: number, den: number) => (den > 0 ? num / den : NaN)
const thousandths = (v: number) => Math.round(v * 1000)
const showThousandths = (v: number) => (Number.isFinite(v) ? (v / 1000).toFixed(3).replace(/^0(?=\.)/, '') : '—')
/** ".300", "0.300" and "300" all mean the same average: nothing a reader types under 5 is thousandths. */
const parseThousandths = (raw: string) => { const n = Number(raw.trim()); return n < 5 ? Math.round(n * 1000) : Math.round(n) }
const hundredths = (v: number) => Math.round(v * 100)
const showHundredths = (v: number) => (Number.isFinite(v) ? (v / 100).toFixed(2) : '—')
/** "2.45" and "245" both mean a 2.45 ERA: nothing a reader types under 50 is hundredths. */
const parseHundredths = (raw: string) => { const n = Number(raw.trim()); return n < 50 ? Math.round(n * 100) : Math.round(n) }
const obp = (l: BattingGameLine) => ratio(l.h + l.bb + l.hbp, l.ab + l.bb + l.hbp + l.sf)
const slg = (l: BattingGameLine) => ratio(l.tb, l.ab)
const RATE3 = { rate: true, seasonOnly: true, display: showThousandths, parse: parseThousandths, unparse: showThousandths }
const RATE2 = { rate: true, seasonOnly: true, lowerBetter: true, display: showHundredths, parse: parseHundredths, unparse: showHundredths }

const HIT_SEASON_FIELDS: Field<SeasonBatting>[] = [
  { key: 'g', label: 'Games played', unit: 'G', value: l => l.g, seasonOnly: true },
  { key: 'avg', label: 'Batting average', unit: 'AVG', value: l => thousandths(ratio(l.h, l.ab)), ...RATE3 },
  { key: 'obp', label: 'On-base percentage', unit: 'OBP', value: l => thousandths(obp(l)), ...RATE3 },
  { key: 'slg', label: 'Slugging percentage', unit: 'SLG', value: l => thousandths(slg(l)), ...RATE3 },
  { key: 'ops', label: 'OPS', unit: 'OPS', value: l => thousandths(obp(l) + slg(l)), ...RATE3 },
]

/** The pitching rates, on the ERA basis the section reads in (seven or nine innings; see stats.ts).
 *  Runs or runners with no outs recorded is no finite rate: it sorts last and never passes. No outs
 *  and nothing allowed is no rate at all (NaN, a dash), as on the Players board, not a 0.00. */
const pitSeasonFields = (eraInnings: number): Field<SeasonPitching>[] => [
  { key: 'g', label: 'Games pitched', unit: 'G', value: l => l.g, seasonOnly: true },
  { key: 'era', label: 'ERA', unit: 'ERA', ...RATE2,
    value: l => (l.outs > 0 ? hundredths((l.er * eraInnings * 3) / l.outs) : l.er > 0 ? Infinity : NaN) },
  { key: 'whip', label: 'WHIP', unit: 'WHIP', ...RATE2,
    value: l => (l.outs > 0 ? hundredths(((l.h + l.bb) * 3) / l.outs) : l.h + l.bb > 0 ? Infinity : NaN) },
]
/** For labels and parsing, where the basis plays no part. */
const PIT_SEASON_FIELDS = pitSeasonFields(9)

/** A pitcher's night in a cut, summed from the trips (`seasonFromPas`): the box line's counts, and
 *  the batters' at-bats, total bases and sacrifices, for the opponents' rates. */
type PaPitching = SeasonPitching & { ab: number; tb: number; sf: number }
const oppObp = (l: PaPitching) => ratio(l.h + l.bb + l.hbp, l.ab + l.bb + l.hbp + l.sf)
const oppSlg = (l: PaPitching) => ratio(l.tb, l.ab)
const PIT_OPP_FIELDS: Field<PaPitching>[] = [
  { key: 'oavg', label: 'Batting average against', unit: 'AVG', value: l => thousandths(ratio(l.h, l.ab)), ...RATE3, lowerBetter: true, paSeason: true },
  { key: 'oobp', label: 'On-base percentage against', unit: 'OBP', value: l => thousandths(oppObp(l)), ...RATE3, lowerBetter: true, paSeason: true },
  { key: 'oslg', label: 'Slugging against', unit: 'SLG', value: l => thousandths(oppSlg(l)), ...RATE3, lowerBetter: true, paSeason: true },
  { key: 'oops', label: 'OPS against', unit: 'OPS', value: l => thousandths(oppObp(l) + oppSlg(l)), ...RATE3, lowerBetter: true, paSeason: true },
]
export const PIT_OPP_KEYS: ReadonlySet<string> = new Set(PIT_OPP_FIELDS.map(f => f.key))

// ─── What a stored season can be asked about ──────────────────────────────────
//
// A SEASON'S TRACKING FIGURES, STORED RATHER THAN SUMMED (Dec 2026): exit speed, xwOBA, tempo, pop
// time. A median or a model's expectation cannot be summed from box-score lines, so a section that
// stores them per season (WPBL's `wpbl_tracked_seasons`) hands them in as `FinderOptions.stored`, and
// a section that does not leaves them out of its pickers (`finderFields`' `stored`). Each is asked of
// a whole season only: a cut that recounts the season (an opponent, home or away, a span, a hand, a
// situation) has no stored figure, so `finderStoredCut` keeps them off such a question.
//
// A FIGURE BELOW ITS OWN GATE IS NO VALUE. Each stored figure carries the sample it was taken over and
// the gate that sample must reach to rank, the Players board's Tracked view's bar for the column
// (`qualifies` in trackedColumns.ts). Below it the figure is NaN here: it passes no condition and
// sorts last, so "xwOBA .400 or better" never names a hitter on six balls in play. The side's PA or
// outs bar does not apply on top (no `rate`): a gate in balls in play is already the right one.
//
// Keys are the Tracked view's column keys, so a link from either names the stat the same way.

/** One stored figure: the value, the sample it was taken over and the gate that sample must reach. */
export interface FinderStoredFigure { value: number; n: number; gate: number }
/** A season line with its stored figures on, by the stored stat's key. */
type StoredLine = { stored?: ReadonlyMap<string, FinderStoredFigure> | null }
const storedField = (key: string, stat: string, label: string, unit: string, places: number,
  opts: { percent?: boolean; lowerBetter?: boolean } = {}): Field<StoredLine> => {
  const scale = 10 ** places * (opts.percent ? 100 : 1)
  const show = (v: number) => (Number.isFinite(v) ? (v / 10 ** places).toFixed(places) : '—')
  return {
    key, label, unit, stored: true, seasonOnly: true, lowerBetter: opts.lowerBetter,
    value: l => {
      const s = l.stored?.get(stat)
      return s && s.n >= s.gate && Number.isFinite(s.value) ? Math.round(s.value * scale) : NaN
    },
    display: show,
    // "32.1", "32.1%" and ".321" for a share all read as 32.1%: a share under 1 was typed as a fraction.
    parse: raw => {
      const n = Number(raw.trim().replace(/%$/, ''))
      return Math.round((opts.percent && n > 0 && n < 1 ? n * 100 : n) * 10 ** places)
    },
    unparse: show,
  }
}
/** Three places, typed and printed as an average is (`RATE3`), for the expected rates. */
const storedRate = (key: string, stat: string, label: string, unit: string, lowerBetter = false): Field<StoredLine> => ({
  ...storedField(key, stat, label, unit, 3, { lowerBetter }),
  display: showThousandths, parse: parseThousandths, unparse: showThousandths,
})
/** A signed gap in thousandths (wOBA less xwOBA): "+.087", "\u2212.042", and a typed "-.042" or "\u2212.042" read alike. */
const showGap = (v: number) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '\u2212'}${showThousandths(Math.abs(v))}` : '—')
const storedGap = (key: string, stat: string, label: string, unit: string, lowerBetter = false): Field<StoredLine> => ({
  ...storedField(key, stat, label, unit, 3, { lowerBetter }),
  display: showGap, unparse: showGap,
  parse: raw => { const t = raw.trim().replace(/^\u2212/, '-'); return Math.sign(Number(t) || 0) * parseThousandths(t.replace(/^[+-]/, '')) },
})
const HIT_STORED_FIELDS: Field<StoredLine>[] = [
  storedField('ev', 'exit', 'Exit velocity', 'EV', 1),
  storedField('maxEv', 'maxExit', 'Max exit velocity', 'Max EV', 1),
  storedField('hardHitPct', 'hardHit', 'Hard-hit%', 'Hard-hit%', 1, { percent: true }),
  storedRate('xba', 'xba', 'xBA', 'xBA'),
  storedRate('xslg', 'xslg', 'xSLG', 'xSLG'),
  storedRate('xwoba', 'xwoba', 'xwOBA', 'xwOBA'),
  storedGap('wobaGap', 'wobaGap', 'wOBA \u2212 xwOBA', 'wOBA Diff'),
  storedField('chasePct', 'chase', 'Chase%', 'Chase%', 1, { percent: true, lowerBetter: true }),
  storedField('zContactPct', 'zoneContact', 'Z-Contact%', 'Z-Contact%', 1, { percent: true }),
]
const PIT_STORED_FIELDS: Field<StoredLine>[] = [
  storedField('fbVelo', 'fbVelo', 'Fastball velocity', 'FB Velo', 1),
  storedField('maxVelo', 'maxVelo', 'Max velocity', 'Max Velo', 1),
  storedField('spin', 'spin', 'Spin', 'Spin', 0),
  storedField('xWhiffPct', 'xWhiff', 'xWhiff%', 'xWhiff%', 1, { percent: true }),
  storedField('zonePct', 'zone', 'Zone%', 'Zone%', 1, { percent: true }),
  storedField('chasePct', 'chase', 'Chase%', 'Chase%', 1, { percent: true }),
  storedRate('xba', 'xba', 'xBA against', 'xBA', true),
  storedRate('xslg', 'xslg', 'xSLG against', 'xSLG', true),
  storedRate('xwoba', 'xwoba', 'xwOBA against', 'xwOBA', true),
  storedGap('wobaGap', 'wobaGap', 'wOBA \u2212 xwOBA against', 'wOBA Diff', true),
  // Seconds between pitches, quickest first: the order a tempo board reads in.
  storedField('tempo', 'tempo', 'Tempo, bases empty', 'Tempo', 1, { lowerBetter: true }),
  storedField('tempoOn', 'tempoOn', 'Tempo, runners on', 'Tempo On', 1, { lowerBetter: true }),
]
const FLD_STORED_FIELDS: Field<StoredLine>[] = [
  storedField('pop', 'pop', 'Pop time', 'Pop', 2, { lowerBetter: true }),
  storedField('exchange', 'exchange', 'Exchange', 'Exch', 2, { lowerBetter: true }),
]
const STORED_KEYS: Record<FinderBoardSide, readonly string[]> = {
  hitting: HIT_STORED_FIELDS.map(f => f.key), pitching: PIT_STORED_FIELDS.map(f => f.key), fielding: FLD_STORED_FIELDS.map(f => f.key),
}

/** Whether a question asks (or is ordered by) a stored season figure, so the section reads its stored rows. */
export function finderAsksStored(side: FinderBoardSide, q: Pick<FinderQuery, 'per' | 'conditions'>, sort: FinderSort | null = null): boolean {
  if (q.per !== 'season') return false
  const keys = STORED_KEYS[side]
  return q.conditions.some(c => keys.includes(c.field)) || (!!sort && keys.includes(sort.key))
}

/** What keeps a question's season from being the stored one, as the chip that set it would say it, or
 *  null where nothing does. Each of these recounts the season from its lines, and a stored figure is
 *  the whole season's. The team stays: it picks whose rows, it does not recount them. */
export function finderStoredCut(side: FinderBoardSide, q: FinderQuery): string | null {
  if (q.per !== 'season') return null
  if (q.byClub) return 'By team'
  if (q.oppId) return 'Opponent'
  if (q.venue !== 'any') return q.venue === 'home' ? 'At home' : 'On the road'
  if (q.from || q.to) return 'Dates'
  if (q.last) return 'Last games'
  if (q.hand) return 'Hand'
  if (q.pitcherId && side === 'hitting') return 'Pitcher'
  if (q.extra) return 'Extra innings'
  if (q.dh) return 'Doubleheaders'
  if (q.stretch) return 'Stretch'
  if (q.career) return 'Career'
  if (q.conditions.some(c => PA_CUT_KEYS.has(c.field))) return 'Situation'
  return null
}

/** The question with its stored conditions taken off, for a cut that leaves them nothing to ask. */
export function withoutStored(side: FinderBoardSide, q: FinderQuery): FinderQuery {
  const keys = STORED_KEYS[side]
  return q.conditions.some(c => keys.includes(c.field)) ? { ...q, conditions: q.conditions.filter(c => !keys.includes(c.field)) } : q
}

// ─── What an inning can be asked about ────────────────────────────────────────
//
// A PITCHER'S HALF-INNING READS THE GAME LINE'S OWN FIELDS where the two mean the same thing, so
// "strikeouts" is one key at every grain and a question keeps its conditions when the grain changes.
// The inning line carries the same property names (`so`, `bb`, `h`, `pitches`), which is what lets the
// game fields read it unchanged. What it lacks is innings pitched (an inning is its outs, asked as
// outs), the decisions, and the box score's earned runs, wild pitches and balks, none of which the
// play log credits to one half-inning. Two fields are its own: the outs, and which inning it was, so
// "three strikeouts in the 7th or later" can be asked.
const INNING_KEYS = new Set(['inn', 'outs', 'bf', 'so', 'bb', 'hbp', 'h', 'hr', 'r', 'pitches', 'strikes', 'baserunners',
  'swstr', 'cstr', 'swings', 'fouls', 'klook', 'kswing', 'fullc', 'c30', 'c02', 'fps', 'fpk', 'sw30', 'foul2',
  // The runners' rows, which only the play log sees (`runnerEvents` in inningLines.ts).
  'sb', 'cs', 'pk', 'wp', 'pb', 'bk'])
// A TEAM'S HALF-INNING AT THE PLATE is Hitting's inning (src/league/inningLines.ts, `teamInningLines`): the
// batting line's counts, plus the two-out runs and the score it began in, which is what a rally or a
// comeback is.
const HIT_INNING_KEYS = new Set(['inn', 'pa', 'ob', 'r', 'h', '1b', '2b', '3b', 'hr', 'xbh', 'tb', 'bb', 'so', 'hbp', 'sf', 'sh', 'r2', 'trail', 'tooklead',
  'sb', 'sbh', 'cs', 'pk'])

// A FIELDER'S HALF-INNING (`fieldingInningLines`): the errors and double plays the log charges to the
// position she held, and the passed balls and steals against her when catching, with the position.
const FLD_INNING_KEYS = new Set(['inn', 'pos', 'tc', 'po', 'a', 'e', 'dp', 'pb', 'sba'])
const POSITION_LABELS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']
// Only the fielding inning knows where a play was made; a game line has no position (FLD_FIELDS).
const POS_FIELD: Field<{ pos: number }> = { key: 'pos', label: 'Position', unit: 'POS', value: l => l.pos, fineOnly: true,
  display: v => POSITION_LABELS[v - 1] ?? '—',
  parse: raw => { const i = POSITION_LABELS.indexOf(raw.trim().toUpperCase()); return i >= 0 ? i + 1 : Number(raw) },
  unparse: v => POSITION_LABELS[v - 1] ?? String(v) }

// ─── What a plate appearance can be asked about ───────────────────────────────
//
// THE SAME RULE ONE STEP FINER. The plate-appearance line carries the game line's property names for
// what it shares (`h`, `hr`, `bb`, `so`, `doubles`, `tb`, `pitches`), each a 0 or a 1 where a game has
// a count, so "home runs at least 1" is the same condition at every grain. What only a trip to the
// plate has is the situation it began in and how it got there: the count before the last pitch, the
// outs, the runners on, the fouls, the runs the play scored, and whether it ended the game.
// And the runs of plays a plate appearance ends (`hrrow`, `krow`, `retired`): a team's home runs in a
// row on either side, and the pitcher's own two only on Pitching, since a batter has no streak in them.
// And what the log says of how the trip began or how the ball was hit: leading off the half, a pinch
// hitter's, a bunt, an infield hit. `hitrow` is the batter's own hits in a row, across games.
const HIT_PA_KEYS = new Set(['inn', 'paouts', 'on', 'risp', 'walkoff', 'balls', 'scount', 'pitches', 'fouls', 'swstr', 'cstr', 'swings', 'runs', 'rbi',
  'klook', 'kswing', 'fullc', 'c30', 'c02', 'fps', 'fpk', 'sw30', 'foul2',
  'ahead', 'even', 'behind', 'after10', 'after01', 'tto', 'afterbb', 'afterhr', 'afterh',
  'h', '1b', '2b', '3b', 'hr', 'xbh', 'tb', 'bb', 'so', 'hbp', 'hrrow', 'leadoff', 'ph', 'bunt', 'ifh', 'hitrow',
  'gb', 'ld', 'fb', 'pu', 'ftip', 'going', 'autob', 'autos', 'pull', 'ctr', 'oppo'])
const PIT_PA_KEYS = new Set(['inn', 'paouts', 'on', 'risp', 'walkoff', 'balls', 'scount', 'pitches', 'strikes', 'fouls', 'swstr', 'cstr', 'swings', 'runs',
  'klook', 'kswing', 'fullc', 'c30', 'c02', 'fps', 'fpk', 'sw30', 'foul2',
  'ahead', 'even', 'behind', 'after10', 'after01', 'tto', 'afterbb', 'afterhr', 'afterh',
  'h', 'hr', 'bb', 'so', 'hbp', 'hrrow', 'krow', 'retired', 'leadoff', 'ph', 'bunt', 'ifh',
  'gb', 'ld', 'fb', 'pu', 'ftip', 'going', 'autob', 'autos', 'pull', 'ctr', 'oppo', 'pkt'])

type FineLine = InningPitchingLine & PlateAppearanceLine & TeamInningLine
const INN_FIELD: Field<FineLine> = { key: 'inn', label: 'Inning', unit: 'INN', value: l => l.inning, fineOnly: true, display: ordinal }
const PA_FIELDS: Field<FineLine>[] = [
  { key: 'paouts', label: 'Outs', unit: 'OUT', value: l => l.paouts, fineOnly: true },
  { key: 'on', label: 'Runners on', unit: 'ON', value: l => l.on, fineOnly: true },
  { key: 'risp', label: 'Runner in scoring position', unit: 'RISP', value: l => l.risp, fineOnly: true },
  { key: 'balls', label: 'Balls in the count', unit: 'B', value: l => l.balls, fineOnly: true },
  { key: 'scount', label: 'Strikes in the count', unit: 'S', value: l => l.scount, fineOnly: true },
  { key: 'ahead', label: 'Hitter ahead in the count', unit: 'AHEAD', value: l => l.ahead ?? 0, fineOnly: true },
  { key: 'even', label: 'Even count', unit: 'EVEN', value: l => l.even ?? 0, fineOnly: true },
  { key: 'behind', label: 'Hitter behind in the count', unit: 'BEHIND', value: l => l.behind ?? 0, fineOnly: true },
  { key: 'after10', label: 'After 1-0', unit: 'A1-0', value: l => l.after10 ?? 0, fineOnly: true },
  { key: 'after01', label: 'After 0-1', unit: 'A0-1', value: l => l.after01 ?? 0, fineOnly: true },
  { key: 'tto', label: 'Time facing the pitcher', unit: 'TTO', value: l => l.tto ?? 0, fineOnly: true },
  { key: 'afterbb', label: 'After a walk', unit: 'A-BB', value: l => l.afterbb ?? 0, fineOnly: true },
  { key: 'afterhr', label: 'After a home run', unit: 'A-HR', value: l => l.afterhr ?? 0, fineOnly: true },
  { key: 'afterh', label: 'After a hit', unit: 'A-H', value: l => l.afterh ?? 0, fineOnly: true },
  { key: 'runs', label: 'Runs on the play', unit: 'RS', value: l => l.runs, fineOnly: true },
  { key: 'walkoff', label: 'Walk-off', unit: 'WO', value: l => l.walkoff, fineOnly: true },
  { key: 'hrrow', label: 'Home runs in a row', unit: 'HR ROW', value: l => l.hrrow, fineOnly: true },
  { key: 'krow', label: 'Strikeouts in a row', unit: 'K ROW', value: l => l.krow, fineOnly: true },
  { key: 'retired', label: 'Batters retired in a row', unit: 'RET', value: l => l.retired, fineOnly: true },
  { key: 'leadoff', label: 'Leading off', unit: 'LO', value: l => l.leadoff ?? 0, fineOnly: true },
  { key: 'ph', label: 'Pinch hitter', unit: 'PH', value: l => l.ph ?? 0, fineOnly: true },
  { key: 'bunt', label: 'Bunt', unit: 'BUNT', value: l => l.bunt ?? 0, fineOnly: true },
  { key: 'ifh', label: 'Infield hit', unit: 'IFH', value: l => l.ifh ?? 0, fineOnly: true },
  { key: 'hitrow', label: 'Hits in a row', unit: 'H ROW', value: l => l.hitrow ?? 0, fineOnly: true },
  // RetroWPBL's, from the video (`PlayDetails`): how the ball left the bat, the foul tips, a runner
  // going, and the balls and strikes called without a pitch. A plate appearance it did not cover
  // reads 0, so "not a ground ball" also matches those few (under 1% in 2026).
  { key: 'gb', label: 'Ground ball', unit: 'GB', value: l => l.gb ?? 0, fineOnly: true },
  { key: 'ld', label: 'Line drive', unit: 'LD', value: l => l.ld ?? 0, fineOnly: true },
  { key: 'fb', label: 'Fly ball', unit: 'FB', value: l => l.fb ?? 0, fineOnly: true },
  { key: 'pu', label: 'Pop-up', unit: 'PU', value: l => l.pu ?? 0, fineOnly: true },
  { key: 'ftip', label: 'Foul tips', unit: 'FT', value: l => l.ftip ?? 0, fineOnly: true },
  { key: 'going', label: 'Pitches with a runner going', unit: 'GO', value: l => l.going ?? 0, fineOnly: true },
  { key: 'autob', label: 'Automatic balls', unit: 'AB', value: l => l.autob ?? 0, fineOnly: true },
  { key: 'autos', label: 'Automatic strikes', unit: 'AS', value: l => l.autos ?? 0, fineOnly: true },
  // Where the ball went from the side the batter stood on (`withDirections`). A switch hitter's
  // reads 0 on all three: the side is not recorded, and "not pulled" is the only honest no.
  { key: 'pull', label: 'Pulled', unit: 'PULL', value: l => l.pull ?? 0, fineOnly: true },
  { key: 'ctr', label: 'Up the middle', unit: 'CTR', value: l => l.ctr ?? 0, fineOnly: true },
  { key: 'oppo', label: 'Opposite field', unit: 'OPPO', value: l => l.oppo ?? 0, fineOnly: true },
]
// The same four kinds of batted ball and the foul tips counted over a game or a season, off the
// plate appearances (`PlayTotals`): a batter's own, or those against a pitcher.
type BattedBallTotals = { gbs?: number; lds?: number; fbs?: number; pus?: number; ftips?: number }
const BATTED_BALL_TOTALS: Field<FineLine>[] = [
  { key: 'gbs', label: 'Ground balls', unit: 'GB', value: l => (l as BattedBallTotals).gbs ?? 0, playOnly: true },
  { key: 'lds', label: 'Line drives', unit: 'LD', value: l => (l as BattedBallTotals).lds ?? 0, playOnly: true },
  { key: 'fbs', label: 'Fly balls', unit: 'FB', value: l => (l as BattedBallTotals).fbs ?? 0, playOnly: true },
  { key: 'pus', label: 'Pop-ups', unit: 'PU', value: l => (l as BattedBallTotals).pus ?? 0, playOnly: true },
  { key: 'ftips', label: 'Foul tips', unit: 'FT', value: l => (l as BattedBallTotals).ftips ?? 0, playOnly: true },
]
// WHAT THE PITCHES WERE, at every grain (`pitchOutcomes`): one key, since the plate appearance, the
// pitcher's inning and a game's or a season's totals all carry the same property names. A batter's
// own, or those against a pitcher. "Most swinging strikes" asked for a count and got the best SwStr%
// until Dec 2026; the rates stay on the Pitches board (searchPitchRates.ts).
// And the counts an at-bat reached and how a strikeout ended. On a plate appearance each but the fouls
// is a 0 or a 1 (PA_MAX); over a game or a season, how many.
// A list of its own rather than read off inningLines.ts, which this module only takes types from;
// `satisfies` keeps the two in step.
const PITCH_TALLY_FIELDS = ([
  ['swstr', 'Swinging strikes', 'SWSTR'], ['cstr', 'Called strikes', 'CSTR'], ['swings', 'Swings', 'SW'], ['fouls', 'Fouls', 'F'],
  ['klook', 'Strikeouts looking', 'KL'], ['kswing', 'Strikeouts swinging', 'KS'],
  ['fullc', 'Full counts', 'FULL'], ['c30', '3-0 counts', '3-0'], ['c02', '0-2 counts', '0-2'],
  ['fps', 'First-pitch swings', 'FPS'], ['fpk', 'First-pitch strikes', 'F-STR'], ['sw30', '3-0 swings', 'SW 3-0'], ['foul2', 'Two-strike fouls', 'F 2S'],
] as const satisfies readonly (readonly [PitchTallyKey, string, string])[]).map(([key, label, unit]): Field<FineLine> =>
  ({ key, label, unit, value: l => (l as Partial<PitchTally>)[key] ?? 0, playOnly: true }))
// A batter's balls by direction over a game or a season. A batter's only: a pitcher's "pulled
// against" mixes every batter's side, which is a different question.
type DirectionTotals = { pulls?: number; ctrs?: number; oppos?: number }
const DIRECTION_TOTALS: Field<FineLine>[] = [
  { key: 'pulls', label: 'Balls pulled', unit: 'PULL', value: l => (l as DirectionTotals).pulls ?? 0, playOnly: true },
  { key: 'ctrs', label: 'Balls up the middle', unit: 'CTR', value: l => (l as DirectionTotals).ctrs ?? 0, playOnly: true },
  { key: 'oppos', label: 'Balls to the opposite field', unit: 'OPPO', value: l => (l as DirectionTotals).oppos ?? 0, playOnly: true },
]
const PIT_FINE_FIELDS: Field<FineLine>[] = [
  INN_FIELD,
  { key: 'outs', label: 'Outs recorded', unit: 'OUTS', value: l => l.outs, fineOnly: true },
  // The runners against the pitcher on the mound, an inning at a time: no box-score line carries them
  // for a pitcher (stolen bases allowed is the catcher's), so they are inning-only.
  { key: 'sb', label: 'Stolen bases allowed', unit: 'SB', value: l => l.sb, fineOnly: true },
  { key: 'cs', label: 'Caught stealing', unit: 'CS', value: l => l.cs, fineOnly: true },
  { key: 'pk', label: 'Pickoffs', unit: 'PK', value: l => l.pk ?? 0, playOnly: true },
  // RetroWPBL's: every throw to a base, made or not, where `pk` is the runners actually out.
  { key: 'pkt', label: 'Pickoff throws', unit: 'PKT', value: l => (l as { pkt?: number }).pkt ?? 0, playOnly: true },
  ...BATTED_BALL_TOTALS,
  ...PITCH_TALLY_FIELDS,
  { key: 'pb', label: 'Passed balls', unit: 'PB', value: l => l.pb, fineOnly: true },
  ...PA_FIELDS,
]
// A pitcher's pitch count is already a box-score field; a batter's is only a plate appearance's.
const HIT_FINE_FIELDS: Field<FineLine>[] = [
  INN_FIELD,
  { key: 'pitches', label: 'Pitches seen', unit: 'P', value: l => l.pitches ?? 0, playOnly: true },
  // A runner's, resolved from the name in the clause (`runnerResolver`): a team's inning has them off
  // `runnerEvents`, a player's game and season off the play totals.
  { key: 'pk', label: 'Picked off', unit: 'PK', value: l => l.pk ?? 0, playOnly: true },
  { key: 'sbh', label: 'Steals of home', unit: 'SBH', value: l => l.sbh ?? 0, playOnly: true },
  // "Most bunts" asked for a hitter's season and found nothing (Nov 2026): a bunt was a yes-or-no on
  // one plate appearance, and no box score counts them. Each is that flag summed over a game, keyed
  // apart from the plate appearance's own `bunt` / `ifh`, which mean "this one was".
  { key: 'bunts', label: 'Bunts', unit: 'BUNT', value: l => (l as { bunts?: number }).bunts ?? 0, playOnly: true },
  { key: 'bunth', label: 'Bunt hits', unit: 'BH', value: l => (l as { bunth?: number }).bunth ?? 0, playOnly: true },
  { key: 'ifhs', label: 'Infield hits', unit: 'IFH', value: l => (l as { ifhs?: number }).ifhs ?? 0, playOnly: true },
  { key: 'phh', label: 'Pinch hits', unit: 'PH', value: l => (l as { phh?: number }).phh ?? 0, playOnly: true },
  ...BATTED_BALL_TOTALS,
  ...PITCH_TALLY_FIELDS,
  ...DIRECTION_TOTALS,
  { key: 'r2', label: 'Two-out runs', unit: 'R2', value: l => l.r2, fineOnly: true },
  { key: 'trail', label: 'Trailing by', unit: 'DN', value: l => l.trail, fineOnly: true },
  { key: 'tooklead', label: 'Took the lead', unit: 'LEAD', value: l => l.tooklead, fineOnly: true },
  ...PA_FIELDS,
]

// A FIELDER'S GAMES ARE GAMES PLAYED, not lines summed: a fielding line exists only for a night with
// a play to make, so `g` here is replaced by the games appeared in on any line (see `fieldingGames`),
// which is what the Stats tab's Fielding table counts and qualifies on. No chances is no percentage:
// it reads 0, which no "at least" passes, and the qualifier keeps it off the list anyway.
type SeasonFielding = FieldingGameLine & { g: number }
const FLD_SEASON_FIELDS: Field<SeasonFielding>[] = [
  { key: 'g', label: 'Games played', unit: 'G', value: l => l.g, seasonOnly: true },
  { key: 'fpct', label: 'Fielding percentage', unit: 'FPCT', ...RATE3,
    value: l => thousandths(ratio(l.po + l.a, l.po + l.a + l.e)) },
]

// A TEAM'S WHOLE GAME: the result, which no player's line can carry. The margin is the team's runs
// less the other team's, so a loss is negative: "won by 10+" is at least 10, "lost by 5+" at most -5.
type ClubGame = { won: number; margin: number }
const CLUB_FIELDS: Field<ClubGame>[] = [
  { key: 'won', label: 'Won', unit: 'W', value: l => l.won, clubOnly: true },
  { key: 'margin', label: 'Run margin', unit: '+/-', value: l => l.margin, clubOnly: true, signed: true,
    display: v => (v > 0 ? `+${v}` : String(v)) },
]
// What a team's game sums: everything on the side's line but what belongs to one pitcher (the
// decisions and the start), which a team's game has one of each of by definition.
// And what the pitches were (`PITCH_TALLY_FIELDS`), the players' play totals summed: "most swinging
// strikes by a team in a game" (Dec 2026).
const PITCH_OUTCOME_KEYS = PITCH_TALLY_FIELDS.map(f => f.key)
const CLUB_KEYS: Record<FinderBoardSide, Set<string>> = {
  hitting: new Set([...HIT_FIELDS.map(f => f.key), 'won', 'margin', ...PITCH_OUTCOME_KEYS]),
  pitching: new Set([...PIT_FIELDS.map(f => f.key).filter(k => !['w', 'l', 'sv', 'hld', 'gs', 'cg'].includes(k)), 'won', 'margin', ...PITCH_OUTCOME_KEYS]),
  fielding: new Set([...FLD_FIELDS.map(f => f.key), 'won', 'margin']),
}

function allFields(side: FinderBoardSide): Field<never>[] {
  return (side === 'pitching' ? [...PIT_FINE_FIELDS, ...PIT_FIELDS, ...PIT_SEASON_FIELDS, ...PIT_OPP_FIELDS, ...PIT_STORED_FIELDS, ...CLUB_FIELDS]
    : side === 'fielding' ? [INN_FIELD, POS_FIELD, ...FLD_FIELDS, ...FLD_SEASON_FIELDS, ...FLD_STORED_FIELDS, ...CLUB_FIELDS]
    : [...HIT_FINE_FIELDS, ...HIT_FIELDS, ...HIT_STREAK_FIELDS, ...HIT_SEASON_FIELDS, ...HIT_STORED_FIELDS, ...CLUB_FIELDS]) as Field<never>[]
}

/** The keys a side can ask at one of the play-log grains; none on a side that has no such grain. */
function fineKeys(side: FinderBoardSide, per: 'inning' | 'pa'): Set<string> {
  if (per === 'inning') return side === 'pitching' ? INNING_KEYS : side === 'hitting' ? HIT_INNING_KEYS : FLD_INNING_KEYS
  return side === 'pitching' ? PIT_PA_KEYS : side === 'hitting' ? HIT_PA_KEYS : new Set()
}

// A TEAM'S SEASON AT THE PLATE: its box-score lines summed, its games, the rates, and the two-out runs
// its half-innings scored (`TeamInningLine.r2`, every play, so a run home on a wild pitch counts),
// which no player's season can carry: a run with two out belongs to the team. "Two out runs team"
// asked for this and got every two-out plate appearance until Nov 10, 2026. No streaks and no
// play-log counts per player (pitches seen, bunts), which are a batter's.
const CLUB_SEASON_KEYS = new Set([...['pa', 'ab', 'r', 'h', '1b', '2b', '3b', 'hr', 'xbh', 'tb', 'rbi', 'bb', 'so', 'hbp', 'sb', 'cs', 'gdp', 'sf', 'sh', 'ob'],
  'g', 'avg', 'obp', 'slg', 'ops', 'r2'])

/** Whether a field can be asked at a grain. An inning is pitching only and a plate appearance has no
 *  fielding side, so those sides have no field there and the board offers them no such grain. */
function askable(side: FinderBoardSide, f: Field<never>, per: FinderPer, plays = true, byClub = false, stored = true): boolean {
  // A player's whole season, where the section stores one.
  if (f.stored) return per === 'season' && !byClub && stored
  if (f.paSeason) return per === 'season' && plays
  // A team's staff in a cut is summed from the trips (`seasonFromPas`), so it holds only what they say.
  if (per === 'season' && byClub && side === 'pitching') return plays && (PIT_PA_SEASON_KEYS.has(f.key) || PA_CUT_KEYS.has(f.key))
  if (per === 'inning' || per === 'pa') return fineKeys(side, per).has(f.key)
  if (per === 'club') return CLUB_KEYS[side].has(f.key) && (plays || !f.playOnly)
  if (per === 'season' && byClub && side === 'hitting') return (CLUB_SEASON_KEYS.has(f.key) && (plays || f.key !== 'r2')) || (plays && SITUATION_KEYS.has(f.key))
  if (per === 'season' && side !== 'fielding' && PA_CUT_KEYS.has(f.key)) return plays
  return !f.fineOnly && !f.clubOnly && (plays || !f.playOnly) && (per === 'season' || !f.seasonOnly) && (per === 'game' || !f.gameOnly)
}

/** The fields one side can be asked about, in the order the pickers list them. A season can be
 *  asked everything a game can, and then its games and its rates.
 *
 *  KEPT PER ARGUMENTS: the readers ask for the same list to label each row, about 80 times a key in
 *  the search box, and building it ran `askable` 7,600 times a key (Dec 9, 2026). The fields are
 *  constants, so the list for a side and grain never changes. */
export function finderFields(...args: Parameters<typeof finderFieldsFresh>): ReturnType<typeof finderFieldsFresh> { return cached(finderFieldsFresh, ...args) }
function finderFieldsFresh(side: FinderBoardSide, per: FinderPer = 'game', plays = true, byClub = false, stored = true): { key: string; label: string; unit: string }[] {
  return allFields(side)
    .filter(f => askable(side, f, per, plays, byClub, stored))
    .map(f => ({ key: f.key, label: f.label, unit: f.unit }))
}

// THE STAT PICKER'S HEADINGS. Nineteen stats in the feed's own order read as a list nobody sorted:
// "Wins, Losses, Saves" sat between innings and strikeouts, and the rates came after "Baserunners
// allowed". Grouped, a reader looking for walks scans one heading rather than the whole list. Every
// field must sit in exactly one group, or the picker silently cannot offer it: pinned in
// src/league/__tests__/finderGroups.test.ts.
const FIELD_GROUPS: Record<FinderBoardSide, [string, string[]][]> = {
  hitting: [
    ['Situation', ['inn', 'paouts', 'on', 'risp', 'walkoff', 'trail', 'tooklead', 'leadoff', 'ph', 'phh']],
    ['Order', ['tto', 'afterbb', 'afterhr', 'afterh']],
    ['Batted ball', ['gb', 'ld', 'fb', 'pu', 'pull', 'ctr', 'oppo', 'gbs', 'lds', 'fbs', 'pus', 'pulls', 'ctrs', 'oppos', 'bunt', 'ifh', 'bunts', 'bunth', 'ifhs']],
    ['Count', ['balls', 'scount', 'ahead', 'even', 'behind', 'after10', 'after01', 'pitches', 'swings', 'swstr', 'cstr', 'fouls', 'foul2', 'ftip', 'ftips', 'fps', 'fpk', 'sw30', 'fullc', 'c30', 'c02', 'autob', 'autos']],
    ['Hits', ['h', 'tb', 'hr', '1b', '2b', '3b', 'xbh']],
    ['Runs', ['rbi', 'r', 'runs', 'r2']],
    ['On base', ['ob', 'bb', 'hbp', 'so', 'klook', 'kswing']],
    ['Running', ['sb', 'sbh', 'cs', 'pk', 'gdp', 'going']],
    ['Sacrifices', ['sf', 'sh']],
    ['Playing time', ['g', 'pa', 'ab']],
    ['Rates', ['avg', 'obp', 'slg', 'ops']],
    ['Tracked', ['ev', 'maxEv', 'hardHitPct', 'xba', 'xslg', 'xwoba', 'wobaGap', 'chasePct', 'zContactPct']],
    ['In a row', ['hstreak', 'obstreak', 'hitrow', 'hrrow']],
    ['Result', ['won', 'margin']],
  ],
  pitching: [
    ['Situation', ['inn', 'paouts', 'on', 'risp', 'walkoff', 'leadoff', 'ph']],
    ['Order', ['tto', 'afterbb', 'afterhr', 'afterh']],
    ['Batted ball', ['gb', 'ld', 'fb', 'pu', 'pull', 'ctr', 'oppo', 'gbs', 'lds', 'fbs', 'pus', 'bunt', 'ifh']],
    ['Count', ['balls', 'scount', 'ahead', 'even', 'behind', 'after10', 'after01', 'swstr', 'cstr', 'swings', 'fouls', 'foul2', 'ftip', 'ftips', 'fps', 'fpk', 'sw30', 'fullc', 'c30', 'c02', 'autob', 'autos']],
    ['Workload', ['ip', 'outs', 'g', 'gs', 'cg', 'bf', 'pitches', 'strikes']],
    ['Decisions', ['w', 'l', 'sv', 'hld']],
    ['Strikeouts and walks', ['so', 'klook', 'kswing', 'bb', 'hbp', 'wp', 'bk']],
    ['Allowed', ['h', 'r', 'er', 'hr', 'baserunners', 'runs']],
    ['Rates', ['era', 'whip', 'oavg', 'oobp', 'oslg', 'oops']],
    ['Tracked', ['fbVelo', 'maxVelo', 'spin', 'xWhiffPct', 'zonePct', 'chasePct', 'xba', 'xslg', 'xwoba', 'wobaGap', 'tempo', 'tempoOn']],
    ['Runners', ['sb', 'cs', 'pk', 'pkt', 'pb', 'going']],
    ['In a row', ['krow', 'retired', 'hrrow']],
    ['Result', ['won', 'margin']],
  ],
  fielding: [
    ['Situation', ['inn', 'pos']],
    ['Chances', ['tc', 'po', 'a', 'e', 'dp']],
    ['Catching', ['pb', 'sba', 'ci']],
    ['Playing time', ['g']],
    ['Rates', ['fpct']],
    ['Tracked', ['pop', 'exchange']],
    ['Result', ['won', 'margin']],
  ],
}

/** The same fields as `finderFields`, under the picker's headings. A group with nothing askable at
 *  this grain (the rates, for one game) is left out. */
export function finderFieldGroups(side: FinderBoardSide, per: FinderPer = 'game', plays = true, byClub = false, stored = true): { label: string; fields: { key: string; label: string }[] }[] {
  const byKey = new Map(finderFields(side, per, plays, byClub, stored).map(f => [f.key, f]))
  return FIELD_GROUPS[side]
    .map(([label, keys]) => ({ label, fields: keys.flatMap(k => byKey.get(k) ?? []) }))
    .filter(g => g.fields.length > 0)
}

function fieldFor(side: FinderBoardSide, key: string): Field<never> | null {
  return allFields(side).find(f => f.key === key) ?? null
}

/** Whether this field prints as a plain count ("12") rather than a formatted figure (".300", "45.1",
 *  "+3", "SS"), which is what sizes its column. */
export function finderPlainCount(side: FinderBoardSide, key: string): boolean {
  const f = fieldFor(side, key)
  return !!f && !f.rate && !f.display
}

/** Whether the low end of this field is the good end (ERA, WHIP), so a list ordered by it starts there. */
export function finderLowerBetter(side: FinderBoardSide, key: string): boolean {
  return !!fieldFor(side, key)?.lowerBetter
}

// THE MOST ONE PLATE APPEARANCE CAN HOLD of a field it shares with a game: one of any event, four
// total bases, four runs. "Strikeouts at least 5" carried from single games to plate appearances
// matched nothing and showed 0, which read as an answer (Nov 10, 2026).
const PA_MAX: Record<string, number> = { h: 1, '2b': 1, '3b': 1, hr: 1, bb: 1, so: 1, hbp: 1, tb: 4, runs: 4, rbi: 4, leadoff: 1, ph: 1, bunt: 1, ifh: 1, gb: 1, ld: 1, fb: 1, pu: 1, pull: 1, ctr: 1, oppo: 1,
  klook: 1, kswing: 1, fullc: 1, c30: 1, c02: 1, fps: 1, fpk: 1, sw30: 1 }

/** The conditions another grain can still ask: going back to single games drops every rate, and a
 *  plate appearance drops a floor no single trip to the plate can reach. */
export function conditionsForPer(side: FinderBoardSide, per: FinderPer, conditions: FinderCondition[], plays = true, byClub = false, stored = true): FinderCondition[] {
  const known = new Set(finderFields(side, per, plays, byClub, stored).map(f => f.key))
  return conditions.filter(c => known.has(c.field)
    && !(per === 'pa' && c.op !== 'lte' && c.value > (PA_MAX[c.field] ?? Infinity)))
}

/** The condition a freshly added row carries. A game asks for the side's headline count, and a
 *  season for its headline rate: what a season question is usually about, and the one default that
 *  means the same thing in a thirty-game season and a 162-game one. */
export function defaultCondition(side: FinderBoardSide, per: FinderPer = 'game', taken: FinderCondition[] = []): FinderCondition {
  // A SECOND ROW MUST NOT REPEAT THE FIRST. Always the headline, a second press of Add read "Hits at
  // least 3 and Hits at least 3", which narrows nothing and looks like the button misfired. The next
  // pick is a stat that is a natural second clause, then any stat not yet asked.
  const used = new Set(taken.map(c => c.field))
  const preset = (per === 'club'
    ? side === 'pitching'
      ? [{ field: 'r', op: 'eq', value: 0 }, { field: 'h', op: 'lte', value: 3 }, { field: 'so', op: 'gte', value: 12 }]
      : side === 'fielding'
      ? [{ field: 'e', op: 'gte', value: 3 }, { field: 'dp', op: 'gte', value: 2 }, { field: 'won', op: 'eq', value: 1 }]
      : [{ field: 'r', op: 'gte', value: 10 }, { field: 'h', op: 'gte', value: 15 }, { field: 'margin', op: 'gte', value: 10 }]
    : per === 'inning' && side === 'fielding'
    ? [{ field: 'e', op: 'gte', value: 2 }, { field: 'dp', op: 'gte', value: 1 }, { field: 'sba', op: 'gte', value: 2 }]
    : per === 'inning' && side === 'hitting'
    ? [{ field: 'r', op: 'gte', value: 4 }, { field: 'r2', op: 'gte', value: 2 }, { field: 'tooklead', op: 'eq', value: 1 }]
    : per === 'inning'
    ? [{ field: 'so', op: 'gte', value: 3 }, { field: 'baserunners', op: 'eq', value: 0 }, { field: 'pitches', op: 'lte', value: 12 }]
    : per === 'pa'
    ? [{ field: 'pitches', op: 'gte', value: 10 }, { field: side === 'pitching' ? 'so' : 'hr', op: 'gte', value: 1 }, { field: 'on', op: 'eq', value: 3 }]
    : side === 'fielding'
    ? per === 'season'
      ? [{ field: 'fpct', op: 'gte', value: 980 }, { field: 'e', op: 'lte', value: 2 }, { field: 'dp', op: 'gte', value: 5 }]
      : [{ field: 'e', op: 'gte', value: 2 }, { field: 'po', op: 'gte', value: 10 }, { field: 'a', op: 'gte', value: 5 }]
    : per === 'season'
    ? side === 'pitching'
      ? [{ field: 'era', op: 'lte', value: 300 }, { field: 'so', op: 'gte', value: 30 }, { field: 'whip', op: 'lte', value: 120 }]
      : [{ field: 'avg', op: 'gte', value: 300 }, { field: 'hr', op: 'gte', value: 3 }, { field: 'ops', op: 'gte', value: 800 }]
    : side === 'pitching'
      ? [{ field: 'so', op: 'gte', value: 5 }, { field: 'bb', op: 'eq', value: 0 }, { field: 'ip', op: 'gte', value: 15 }]
      : [{ field: 'h', op: 'gte', value: 3 }, { field: 'hr', op: 'gte', value: 1 }, { field: 'rbi', op: 'gte', value: 2 }]
  ) as FinderCondition[]
  const next = preset.find(c => !used.has(c.field))
  if (next) return next
  const free = finderFields(side, per).find(f => !used.has(f.key))
  return { field: free?.key ?? preset[0].field, op: 'gte', value: 1 }
}

/** What the reader typed, in the field's own unit. NaN and negatives clamp to 0. */
export function parseFinderValue(side: FinderBoardSide, fieldKey: string, raw: string): number {
  const f = fieldFor(side, fieldKey)
  const n = f?.parse ? f.parse(raw) : Number(raw)
  return Number.isFinite(n) && (n > 0 || (f?.signed && n < 0)) ? n : 0
}

/** Whether a field's value can be below zero (`Field.signed`), for the board's input. */
export function finderSigned(side: FinderBoardSide, fieldKey: string): boolean {
  return !!fieldFor(side, fieldKey)?.signed
}

/** The stored number as the reader would have typed it, for the input box. */
export function unparseFinderValue(side: FinderBoardSide, fieldKey: string, v: number): string {
  const f = fieldFor(side, fieldKey)
  return f?.unparse ? f.unparse(v) : String(v)
}

/** How far one step moves a value, in its stored unit: one out of an inning, a hundredth of a rate
 *  (.010 of an average, 0.10 of an ERA), one of any count. The board's − and +, and how a question
 *  that found nothing is eased (finderNearMiss.ts). */
export function finderStep(side: FinderBoardSide, fieldKey: string): number {
  if (fieldKey === 'ip') return 1
  return unparseFinderValue(side, fieldKey, 1).includes('.') ? 10 : 1
}

/** A stored number as it should be drawn. */
export function displayFinderValue(side: FinderBoardSide, fieldKey: string, v: number): string {
  const f = fieldFor(side, fieldKey)
  return f?.display ? f.display(v) : String(v)
}

// The box-score columns the desktop table always draws, in box-score order. Not every field: a
// table of sixteen numbers is the raw feed, and the point of the line is its shape. Any field the
// question asks about joins them (`finderColumns`), so "2+ balks" shows the balks.
const HIT_COLUMNS = ['ab', 'h', 'r', 'hr', 'rbi', 'bb', 'so', 'sb']
const PIT_COLUMNS = ['ip', 'h', 'r', 'er', 'bb', 'so', 'hr']
// A season's line is the back of a baseball card rather than a box score: games, the counts that
// make the rates, and the rates.
const HIT_SEASON_COLUMNS = ['g', 'pa', 'h', 'hr', 'rbi', 'sb', 'avg', 'obp', 'slg', 'ops']
const PIT_SEASON_COLUMNS = ['g', 'gs', 'w', 'l', 'sv', 'ip', 'er', 'bb', 'so', 'era', 'whip']
// The catcher's three join only when asked about: on every other fielder's line they are zeros.
const FLD_COLUMNS = ['tc', 'po', 'a', 'e', 'dp']
const FLD_SEASON_COLUMNS = ['g', 'tc', 'po', 'a', 'e', 'dp', 'fpct']
// An inning's line leads with which inning it was, which the game column beside it cannot say.
const PIT_INNING_COLUMNS = ['inn', 'bf', 'h', 'r', 'bb', 'so', 'pitches']
// A team's half-inning: who came up, what they did, and the two-out runs a rally is made of.
const HIT_INNING_COLUMNS = ['inn', 'pa', 'h', 'r', 'hr', 'bb', 'so', 'r2']
// A plate appearance's line is its situation: when, the outs, who was on, the count it ended in, and
// what it cost. What happened is the row's result, drawn where a game row draws its score.
const PA_COLUMNS = ['inn', 'paouts', 'on', 'balls', 'scount', 'pitches', 'runs']
// Only pitching has an inning grain and fielding no plate-appearance one; those keep their game line
// so the record is total.
// A team's game: the line score's three and what made them, and the margin, which is the result.
const HIT_CLUB_COLUMNS = ['pa', 'h', 'r', 'hr', 'bb', 'so', 'sb', 'margin']
const PIT_CLUB_COLUMNS = ['ip', 'h', 'r', 'er', 'bb', 'so', 'pitches', 'margin']
const FLD_CLUB_COLUMNS = ['tc', 'po', 'a', 'e', 'dp', 'margin']
const FLD_INNING_COLUMNS = ['inn', 'pos', 'po', 'a', 'e', 'dp']
const HAND_SEASON_COLUMNS = ['g', 'pa', 'h', 'hr', 'rbi', 'bb', 'so', 'avg', 'obp', 'slg', 'ops']
// A pitcher's season in a cut: the innings and the ERA where they hold (the batter's side, the
// inning), and the opponents' line where they do not (`pitchingEraCut`).
const PIT_HAND_SEASON_COLUMNS = ['g', 'ip', 'bf', 'h', 'hr', 'bb', 'so', 'er', 'era', 'whip', 'oops']
const PIT_SITUATION_SEASON_COLUMNS = ['g', 'bf', 'h', 'hr', 'bb', 'so', 'oavg', 'oobp', 'oslg', 'oops']
// A team's season: the runs and the two-out runs first, which is what a team's season is asked for.
const CLUB_SEASON_COLUMNS = ['g', 'r', 'r2', 'h', 'hr', 'bb', 'so', 'sb', 'avg', 'ops']
const COLUMNS: Record<FinderBoardSide, Record<FinderPer, string[]>> = {
  hitting: { game: HIT_COLUMNS, season: HIT_SEASON_COLUMNS, inning: HIT_INNING_COLUMNS, pa: PA_COLUMNS, club: HIT_CLUB_COLUMNS },
  pitching: { game: PIT_COLUMNS, season: PIT_SEASON_COLUMNS, inning: PIT_INNING_COLUMNS, pa: PA_COLUMNS, club: PIT_CLUB_COLUMNS },
  fielding: { game: FLD_COLUMNS, season: FLD_SEASON_COLUMNS, inning: FLD_INNING_COLUMNS, pa: FLD_COLUMNS, club: FLD_CLUB_COLUMNS },
}

/** The stat columns for the table: the side's standard line, then every field a condition names
 *  that the line lacks, in the order asked. */
export function finderColumns(side: FinderBoardSide, query: Pick<FinderQuery, 'conditions'> & { per?: FinderPer; byClub?: boolean; hand?: FinderQuery['hand']; pitcherId?: string | null }): { key: string; unit: string; label: string }[] {
  // A team's half-inning in the field is every position, so it has no position column. A season
  // summed from plate appearances carries no runs scored or steals, and its situation is a cut on the
  // trips rather than a number on the season, so it has no column either.
  const fromPas = seasonFromPas(side, { per: query.per ?? 'game', conditions: query.conditions, hand: query.hand, pitcherId: query.pitcherId, byClub: query.byClub })
  const clubSeason = query.per === 'season' && !!query.byClub && side === 'hitting'
  const paColumns = side === 'pitching' ? (pitchingEraCut(query.conditions) ? PIT_HAND_SEASON_COLUMNS : PIT_SITUATION_SEASON_COLUMNS) : HAND_SEASON_COLUMNS
  const keys = (fromPas ? paColumns : clubSeason ? CLUB_SEASON_COLUMNS : COLUMNS[side][query.per ?? 'game'])
    .filter(k => !(query.byClub && k === 'pos'))
  for (const c of query.conditions) if (!keys.includes(c.field) && fieldFor(side, c.field) && !(fromPas && PA_CUT_KEYS.has(c.field))) keys.push(c.field)
  return keys.map(k => { const f = fieldFor(side, k)!; return { key: k, unit: f.unit, label: f.label } })
}

/** What the result list is ordered by. Null is the question's own order: its first stat, highest
 *  first, earliest game breaking a tie. `date` is the game's date. */
export interface FinderSort { key: string; desc: boolean }

/** The sort, or null once it names a column the table no longer draws: a sort on a condition's own
 *  column outlives the condition otherwise, ordering the list by a number nobody can see. */
export function validFinderSort(side: FinderBoardSide, query: Pick<FinderQuery, 'conditions'> & { per?: FinderPer }, sort: FinderSort | null): FinderSort | null {
  if (!sort) return null
  if (sort.key === 'date') return query.per === 'season' ? null : sort
  return finderColumns(side, query).some(c => c.key === sort.key) ? sort : null
}

/** A team's half-inning's score, its own runs first, as the half began and as it ended. */
export interface FinderInningScore { before: [number, number]; after: [number, number] }

/** "2–5 → 10–5". */
export const finderScoreText = (s: FinderInningScore): string => `${s.before[0]}–${s.before[1]} → ${s.after[0]}–${s.after[1]}`

export interface FinderRow<P extends LeaguePlayer = LeaguePlayer, G extends LeagueGame = LeagueGame> {
  key: string
  player: P | null
  name: string
  /** The team played for THAT DAY, off the line. Never the roster's, which means "now". A season
   *  row's is the team its lines were played for most often. */
  teamId: string | null
  /** The night. Null on a season row, which is many. */
  game: G | null
  /** Where in the game, on an inning or plate-appearance row: the half-inning, and the play Game
   *  Center opens on (the pitcher's first batter, or the plate appearance itself). On a plate
   *  appearance, `event` is what happened ("HR", "K"). Null on the other grains. */
  inning: { inning: number; half: 'top' | 'bottom'; sequence: number; event?: string | null; score?: FinderInningScore } | null
  /** The first and last game of a stretch row's run (`FinderQuery.stretch`). Absent on every other. */
  stretch?: { first: G; last: G }
  /** The year of a season row, when the lines searched held more than one (a career row has none).
   *  Absent on one year's lines, where the board already names the year, and on every other grain,
   *  whose game carries its date. */
  season?: number
  /** The value of the first condition's field, which is what the row is measured by. */
  headline: number
  headlineDisplay: string
  /** The rest of the line, so the number has a shape. */
  detail: string
  /** Every field on the line in its stored unit, for the desktop table's columns. */
  values: Record<string, number>
}

export interface FinderTally<P extends LeaguePlayer = LeaguePlayer> {
  player: P | null
  name: string
  teamId: string | null
  games: number
  /** The player's appearances among the lines searched, so "2" can read as 2 of 3 or 2 of 40. */
  played: number
}

export interface FinderResult<P extends LeaguePlayer = LeaguePlayer, G extends LeagueGame = LeagueGame> {
  rows: FinderRow<P, G>[]
  /** How many lines matched, before any cap on `rows`. */
  total: number
  /** How many lines were considered, so a zero result can say what it searched. */
  searched: number
  /** Who did it most often. The second answer, free once the matching is done. */
  tally: FinderTally<P>[]
  /** The field `headline` is measured in, for the unit beside each number. */
  headlineField: string
  /** The bar a season question about a rate applied, so the board can say who was left out and
   *  why. Null when none was: a game question, no rate asked, or the reader set their own. */
  qualifier: { field: 'pa' | 'ip' | 'g'; min: number } | null
  /** Every match has the same value of the question's first stat, so the rows are in date order
   *  and `headlineField` is the next stat that tells them apart (FLAT_LEAD). False on a season. */
  flat: boolean
  /** The first and the latest game with a match, across every match rather than the rows returned,
   *  which are capped and ordered by the stat: "last did it" is the half of "has anyone ever" that a
   *  ranked list of fifty cannot show. Null on a season, which has no one night, and on no match. */
  span: { first: G; last: G } | null
  /** The counting stats summed over every match, not just the rows returned: one player's line for
   *  the question (`finderSumsText`). Absent on a season and on the grains that do not build it. */
  sums?: Record<string, number>
}

/** The counts `FinderResult.sums` carries: what a one-player line says. */
const SUM_KEYS = ['pa', 'ab', 'h', 'hr', 'bb', 'so', 'ip', 'er'] as const

/**
 * One player's line for the question, off `FinderResult.sums`: "6 PA · 0-for-4 · 2 BB" for a batter
 * or a matchup, "3 G · 12.1 IP · 2 ER · 9 K" for a pitcher's games. A zero walk or home run is left
 * out, as a box-score line does; the count of matches leads where the grain has no PA.
 */
export function finderSumsText(side: FinderBoardSide, per: FinderPer, total: number, sums: Record<string, number> | undefined): string | null {
  if (!sums || per === 'season') return null
  const has = (k: string) => sums[k] != null
  const n = (k: string) => sums[k] ?? 0
  const parts: string[] = []
  if (side === 'pitching' && per !== 'pa') {
    parts.push(`${total.toLocaleString()} ${per === 'inning' ? (total === 1 ? 'inning' : 'innings') : 'G'}`)
    if (has('ip') && per !== 'inning') parts.push(`${displayFinderValue(side, 'ip', n('ip'))} IP`)
    if (has('er')) parts.push(`${n('er')} ER`)
    if (has('so')) parts.push(`${n('so')} K`)
    if (n('bb')) parts.push(`${n('bb')} BB`)
    return parts.join(' · ')
  }
  if (!has('ab') || !has('h')) return null
  if (per === 'game') parts.push(`${total.toLocaleString()} G`)
  if (per === 'pa') parts.push(`${total.toLocaleString()} PA`)
  else if (has('pa')) parts.push(`${n('pa').toLocaleString()} PA`)
  parts.push(`${n('h')}-for-${n('ab')}`)
  if (n('hr')) parts.push(`${n('hr')} HR`)
  if (n('bb')) parts.push(`${n('bb')} BB`)
  if (n('so')) parts.push(`${n('so')} K`)
  return parts.join(' · ')
}

/** What the section knows that the engine cannot: the innings an ERA is quoted per, and the
 *  league's qualifying bar for a rate, both from that section's own rules. */
export interface FinderOptions {
  /** Seven in WPBL (or the reader's choice; see EraBasisContext), nine in MLB. */
  eraInnings?: number
  /** The league's regulation length (`League.regulationInnings`), for `FinderQuery.extra`. Nine if absent. */
  regulationInnings?: number
  /** The season's bar for a rate title, in plate appearances, outs and (for a fielder) games.
   *  Absent applies none. */
  qualify?: { minPa: number; minOuts: number; minG?: number } | null
  /** EACH YEAR'S OWN BAR, for season rows split by year: a season of 2026 is held to 2026's bar,
   *  not to `qualify`, which over every season is a career's and which no single season could
   *  reach. Used wherever `qualify` would be, on a row that carries its year. */
  qualifyFor?: (year: number) => { minPa: number; minOuts: number; minG?: number } | null
  /** The fielding lines, for the Fielding side. Here rather than beside the other two because only a
   *  section that stores them has that side; asked without them, it searches nothing. */
  fielding?: FieldingGameLine[]
  /** A player's stored season figures (`FinderStoredFigure`), by the stored stat's key: `year` is the
   *  row's own where the lines span several, null on one season's. Absent, or under a cut a stored
   *  season cannot answer (`finderStoredCut`), every stored field is no value. */
  stored?: (playerId: string, year: number | null) => ReadonlyMap<string, FinderStoredFigure> | null
  /** Every pitcher's half-innings (`inningPitchingLines`), for the inning grain. Built from the play
   *  log, which a section reads only once the grain is asked for; without them it searches nothing. */
  innings?: InningPitchingLine[]
  /** Every team's half-innings at the plate (`teamInningLines`), for Hitting's inning grain. */
  teamInnings?: TeamInningLine[]
  /** A team's name, for a row that is a team rather than a player (Hitting's inning grain). */
  clubName?: (teamId: string) => string
  /** Every plate appearance (`plateAppearanceLines`), for that grain, read the same way. */
  plateAppearances?: PlateAppearanceLine[]
  /** Every fielder's half-innings (`fieldingInningLines`), for Fielding's inning grain. */
  fieldInnings?: FieldingInningLine[]
  /** Every team's half-innings in the field (`clubFieldingInningLines`), for that grain by the team. */
  clubFieldInnings?: FieldingInningLine[]
  /** A player's play-log counts in each game (`playTotals`), keyed `${game_id}|${player_id}`: what a
   *  game or a season knows of pickoffs and pitches seen. Without them those fields match nothing. */
  playTotals?: Map<string, { pk: number; pitches: number; pko: number; sbh: number; bunts?: number; bunth?: number; ifh?: number; phh?: number }
    & Partial<Pick<PlayTotals, 'gbs' | 'lds' | 'fbs' | 'pus' | 'ftips' | 'gba' | 'lda' | 'fba' | 'pua' | 'ftipa' | 'pkt' | 'pulls' | 'ctrs' | 'oppos'
      | 'tally' | 'tallyA'>>>
}

/** The play-only fields of a side, for a game or a season that has the play totals. */
const playFields = (side: FinderBoardSide): Field<never>[] => allFields(side).filter(f => f.playOnly)

/**
 * Whether a question needs the play log read: an inning or a plate appearance always, and a game or a
 * season once it asks about (or is sorted by) a count only the plays hold. A section reads its plays
 * only on this, since a game question otherwise costs no read at all.
 */
export function finderNeedsPlays(side: FinderBoardSide, q: Pick<FinderQuery, 'per' | 'conditions'> & { byClub?: boolean } & { hand?: FinderQuery['hand']; pitcherId?: string | null }, sort: FinderSort | null = null): boolean {
  if (q.per === 'inning' || q.per === 'pa') return true
  // A hitter's season against one arm, one pitcher or in a situation is summed from the plate appearances.
  if (seasonFromPas(side, q)) return true
  // A team's season carries its two-out runs, which only the plays hold.
  if (q.per === 'season' && q.byClub && side === 'hitting') return true
  const keys = new Set(playFields(side).map(f => f.key))
  return q.conditions.some(c => keys.has(c.field)) || (!!sort && keys.has(sort.key))
}

// A YES-OR-NO QUESTION HAS NOTHING TO RANK. "Home runs on 0-2" is HR at least 1 on a plate
// appearance, so every match reads 1: fifty-seven rows tied at T-1 under a column of 1s, the row's
// one big number saying nothing (Nov 9, 2026 audit). Once every match has the same first stat, the
// list is a log in date order (the order the tie-break already gives) and each row leads with the
// first of these that differs between matches: the runs a home run brought in, the pitches an inning
// took. In box-score order of interest, per side and grain; a key the grain lacks is skipped.
const FLAT_LEAD: Record<FinderBoardSide, Partial<Record<FinderPer, string[]>>> = {
  hitting: { game: ['h', 'rbi', 'r'], inning: ['r', 'h', 'pa'], pa: ['runs', 'pitches'], club: ['r', 'h', 'margin'] },
  pitching: { game: ['so', 'ip', 'pitches'], inning: ['so', 'pitches', 'bf'], pa: ['runs', 'pitches'], club: ['so', 'h', 'margin'] },
  fielding: { game: ['tc', 'po', 'a'], inning: ['e', 'dp'], club: ['e', 'tc'] },
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "Bottom 4th, 2 out, bases loaded, 3-2: BB, 2 runs, 9 pitches". The situation leads, since the
 *  result is the row's result column on a desktop, and on a phone this line is all there is. */
/** "Bottom 4th: 5 R, 4 H, 2 BB, 3 with two out, from 2 down, took the lead". */
const teamInningDetail = (l: TeamInningLine): string => [
  `${l.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(l.inning)}: ${l.r} R`, `${l.h} H`,
  l.hr > 0 && plural(l.hr, 'HR', 'HR'),
  l.bb > 0 && plural(l.bb, 'BB', 'BB'),
  l.r2 > 0 && `${l.r2} with two out`,
  l.trail > 0 && `from ${l.trail} down`,
  l.tooklead > 0 && 'took the lead',
].filter(Boolean).join(', ')

/** "Top 4th at SS: 2 PO, 1 A, 1 E, 1 DP", or a team's without the position. */
const fieldInningDetail = (l: FieldingInningLine): string => [
  `${l.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(l.inning)}${l.pos ? ` at ${POSITION_LABELS[l.pos - 1] ?? '?'}` : ''}: ${l.po} PO`,
  l.a > 0 && `${l.a} A`,
  l.e > 0 && plural(l.e, 'E', 'E'),
  l.dp > 0 && plural(l.dp, 'DP', 'DP'),
  l.pb > 0 && plural(l.pb, 'PB', 'PB'),
  l.sba > 0 && plural(l.sba, 'SB', 'SB'),
].filter(Boolean).join(', ')

/** The id a team's row is filed under on Hitting's inning grain, apart from every player's. */
const CLUB_KEY = 'club:'

const RUNNERS = ['bases empty', '1 on', '2 on', 'bases loaded']
const paDetail = (l: PlateAppearanceLine): string => [
  `${l.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(l.inning)}`,
  `${l.paouts} out`, RUNNERS[l.on] ?? `${l.on} on`,
  `${l.balls}-${l.scount}: ${l.event ?? 'Play'}`,
  l.walkoff > 0 && 'walk-off',
  l.runs > 0 && plural(l.runs, 'run'),
  plural(l.pitches, 'pitch', 'pitches'),
  l.hrrow > 1 && `${l.hrrow} HR in a row`,
].filter(Boolean).join(', ')

const hitDetail = (l: BattingGameLine): string => [
  `${l.h}-for-${l.ab}`,
  l.hr > 0 && plural(l.hr, 'HR', 'HR'),
  l.doubles > 0 && plural(l.doubles, '2B', '2B'),
  l.rbi > 0 && plural(l.rbi, 'RBI', 'RBI'),
  l.bb > 0 && plural(l.bb, 'walk'),
  l.sb > 0 && plural(l.sb, 'SB', 'SB'),
  ((l as { pk?: number }).pk ?? 0) > 0 && `picked off ${(l as { pk?: number }).pk === 1 ? 'once' : `${(l as { pk?: number }).pk} times`}`,
  ((l as { sbh?: number }).sbh ?? 0) > 0 && 'stole home',
].filter(Boolean).join(', ')

const DECISION_WORD: Record<string, string> = { W: 'Win', L: 'Loss', S: 'Save', H: 'Hold' }
// A pickoff joins the line only where the play totals put one there, so a list of them says so.
const pitDetail = (l: PitchingGameLine): string => {
  const pk = (l as { pk?: number }).pk ?? 0
  return `${l.decision && DECISION_WORD[l.decision] ? `${DECISION_WORD[l.decision]}, ` : ''}${outsToIp(l.outs)} IP, ${l.h} H, ${l.r} R, ${l.bb} BB, ${l.so} K${pk > 0 ? `, ${plural(pk, 'pickoff')}` : ''}`
}

// A season row's detail says the games first, since "12 HR" means one thing in 20 games and another
// in 160, and then the line's shape. The rates are columns on a desktop; on a phone this is the only
// place they appear, so it carries the slash line.
const hitSeasonDetail = (l: SeasonBatting): string => [
  plural(l.g, 'G', 'G'),
  `${l.h}-for-${l.ab}`,
  l.hr > 0 && plural(l.hr, 'HR', 'HR'),
  l.rbi > 0 && plural(l.rbi, 'RBI', 'RBI'),
  l.ab > 0 && [ratio(l.h, l.ab), obp(l), slg(l)].map(v => showThousandths(thousandths(v))).join('/'),
].filter(Boolean).join(', ')

const pitSeasonDetail = (era: Field<SeasonPitching>) => (l: SeasonPitching): string =>
  [
    plural(l.g, 'G', 'G'),
    (l.w > 0 || l.l > 0) && `${l.w}–${l.l}`,
    l.sv > 0 && plural(l.sv, 'SV', 'SV'),
    `${outsToIp(l.outs)} IP`, `${showHundredths(era.value(l))} ERA`, `${l.so} K`,
  ].filter(Boolean).join(', ')

// A pitcher's season in a cut has no decisions; it says its innings and ERA where they hold, and the
// OPS it held hitters to.
const paPitDetail = (era: Field<PaPitching> | null, ops: Field<PaPitching>) => (l: PaPitching): string =>
  [
    plural(l.g, 'G', 'G'),
    era ? `${outsToIp(l.outs)} IP` : plural(l.bf ?? 0, 'BF', 'BF'),
    era && `${showHundredths(era.value(l))} ERA`,
    `${showThousandths(ops.value(l))} OPS against`, `${l.so} K`,
  ].filter(Boolean).join(', ')

const fldDetail = (l: FieldingGameLine): string => [
  `${l.po} PO`, `${l.a} A`,
  l.e > 0 && `${l.e} E`,
  l.dp > 0 && `${l.dp} DP`,
  l.pb > 0 && `${l.pb} PB`,
  l.sba > 0 && `${l.sba} SBA`,
  l.ci > 0 && `${l.ci} CI`,
].filter(Boolean).join(', ')

const fldSeasonDetail = (l: SeasonFielding): string => {
  const tc = l.po + l.a + l.e
  return [
    plural(l.g, 'G', 'G'), `${tc} TC`, `${l.e} E`,
    l.dp > 0 && `${l.dp} DP`,
    tc > 0 && `${showThousandths(thousandths(ratio(l.po + l.a, tc)))} FPCT`,
  ].filter(Boolean).join(', ')
}

/** "Top 4th: 3 BF, 0 H, 0 R, 3 K, 11 pitches". The half leads, since the row's game label cannot
 *  say it and "the 4th" is two different half-innings. */
const inningDetail = (l: InningPitchingLine): string => [
  `${l.half === 'top' ? 'Top' : 'Bottom'} ${ordinal(l.inning)}: ${plural(l.bf, 'BF', 'BF')}`,
  `${l.h} H`, `${l.r} R`,
  l.bb > 0 && plural(l.bb, 'BB', 'BB'),
  l.hbp > 0 && plural(l.hbp, 'HBP', 'HBP'),
  `${l.so} K`,
  l.pitches > 0 && plural(l.pitches, 'pitch', 'pitches'),
].filter(Boolean).join(', ')

/** Whether a game's date falls in a span (`FinderQuery.from`/`to`): `MMDD` compares within any year,
 *  `YYYYMMDD` the whole date. */
function inSpan(gameDate: string, from: string | null | undefined, to: string | null | undefined): boolean {
  if (!from && !to) return true
  const full = gameDate.replace(/-/g, '')
  const at = (bound: string) => (bound.length === 4 ? full.slice(4) : full)
  return (!from || at(from) >= from) && (!to || at(to) <= to)
}

/** A game's place in the season, for the last N: its date, then its first pitch. */
const gameOrder = (g: LeagueGame & { start_time?: string | null }): string => `${g.game_date} ${g.start_time ?? ''} ${g.id}`

/**
 * WHICH FINALS WENT TO EXTRAS AND WHICH WERE PART OF A DOUBLEHEADER, for `FinderQuery.extra` and `dh`.
 *
 * A game's length is its line score's when it has one (WPBL's `innings` column is never filled, and
 * MLB's mirrored games carry no line score at all). Without one it is read off the pitching lines:
 * a team whose pitchers got more than the regulation's outs was in the field past the last
 * regulation inning, which only happens in extras, whoever won. A shortened game (WPBL's six-inning
 * Aug 19, 2026) is neither.
 *
 * A doubleheader is the same two teams twice on one date, in the order `gameOrder` gives: the first
 * pitch, then the id, which for MLB's game pks is the order StatsAPI scheduled them.
 */
export function finderGameKinds(
  games: readonly LeagueGame[], pitching: readonly PitchingGameLine[], regulationInnings = 9,
): { extra: Set<string>; dh: Map<string, number> } {
  const finals = games.filter(g => g.status === 'final')
  const outs = new Map<string, number>()
  for (const l of pitching) {
    if (!l.team_id) continue
    const k = `${l.game_id}|${l.team_id}`
    outs.set(k, (outs.get(k) ?? 0) + l.outs)
  }
  const extra = new Set<string>()
  const pairs = new Map<string, LeagueGame[]>()
  for (const g of finals) {
    const lined = Math.max(g.home_line?.length ?? 0, g.away_line?.length ?? 0)
    const pitched = Math.max(outs.get(`${g.id}|${g.home_team_id}`) ?? 0, outs.get(`${g.id}|${g.away_team_id}`) ?? 0)
    if (lined ? lined > regulationInnings : pitched > regulationInnings * 3) extra.add(g.id)
    const k = `${g.game_date}|${[g.home_team_id, g.away_team_id].sort().join('|')}`
    const list = pairs.get(k)
    if (list) list.push(g)
    else pairs.set(k, [g])
  }
  const dh = new Map<string, number>()
  for (const list of pairs.values()) {
    if (list.length < 2) continue
    list.sort((a, b) => gameOrder(a).localeCompare(gameOrder(b))).forEach((g, i) => dh.set(g.id, i + 1))
  }
  return { extra, dh }
}

// A RATE OVER A STRETCH needs a bar of its own: the season's rate-title bar is for a whole season,
// and with none, the best average over five games is a pinch hitter's 2-for-2. Two plate
// appearances a game, or an inning a game for a pitcher, is a regular's stretch and not a cameo's.
// A plate appearances or innings condition replaces it, as it replaces the season's.
const STRETCH_PA_PER_GAME = 2
const STRETCH_OUTS_PER_GAME = 3
/** The longest stretch a question may ask, which also keeps the window sums cheap. */
export const FINDER_STRETCH_MAX = 30

/** A rate's bar over a stretch of `n` games, as the condition a ranking typed in words carries, so
 *  the board shows it as a chip the reader can change. Innings are in outs, as the engine keeps them. */
export function finderStretchBar(side: FinderSide, n: number): { field: 'pa' | 'ip'; value: number } {
  return side === 'pitching' ? { field: 'ip', value: STRETCH_OUTS_PER_GAME * n } : { field: 'pa', value: STRETCH_PA_PER_GAME * n }
}

const passes = (v: number, c: FinderCondition): boolean =>
  c.op === 'gte' ? v >= c.value : c.op === 'lte' ? v <= c.value : v === c.value

type AnyLine = { id: string; player_id: string; team_id: string | null; game_id: string }

/** The key a season line is filed under: the player, and the year when the lines hold several. */
const seasonKey = (playerId: string, year: number | null): string => (year == null ? playerId : `${playerId}@${year}`)

/** Each player's lines summed into one, with `g` the lines in it and the team the most of them were
 *  played for. Every number on the line is summed, so a column added to the line type is summed too
 *  without anyone remembering to add it here; a null (a night the feed did not count pitches) adds
 *  nothing.
 *
 *  ONE LINE PER PLAYER PER YEAR when `yearOf` is given, since every bulk read holds every season and a
 *  "season" summed across two of them is a number no season ever had. The id is the player's alone on
 *  one year's lines, which keeps every row key from before there was a second season. */
function seasonLines<L extends AnyLine>(lines: L[], yearOf: ((l: L) => number | null) | null = null): (L & { g: number; season?: number })[] {
  const years = yearOf ? new Set(lines.map(yearOf)) : null
  const split = !!years && years.size > 1
  const byPlayer = new Map<string, { year: number | null; list: L[] }>()
  for (const l of lines) {
    const year = split ? yearOf!(l) : null
    const key = seasonKey(l.player_id, year)
    const group = byPlayer.get(key)
    if (group) group.list.push(l)
    else byPlayer.set(key, { year, list: [l] })
  }
  return [...byPlayer.entries()].map(([key, { year, list }]) => {
    const rows = list as unknown as Record<string, unknown>[]
    const sum: Record<string, unknown> = { ...rows[0], id: key, game_id: '' }
    for (const key of Object.keys(rows[0])) {
      if (key === 'id' || key === 'game_id' || key === 'player_id' || key === 'team_id') continue
      if (!rows.some(r => typeof r[key] === 'number')) continue
      sum[key] = rows.reduce((t, r) => t + (typeof r[key] === 'number' ? (r[key] as number) : 0), 0)
    }
    const clubs = new Map<string | null, number>()
    for (const l of list) clubs.set(l.team_id, (clubs.get(l.team_id) ?? 0) + 1)
    // Ties broken on the team id, so the badge is deterministic rather than insertion-ordered.
    sum.team_id = [...clubs.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0][0]
    sum.g = list.length
    if (year != null) sum.season = year
    return sum as L & { g: number; season?: number }
  })
}

/**
 * Run a query over every stored line.
 *
 * FINALS ONLY, and the schedule is REQUIRED, both for the reasons written out on
 * `bestGames`: a line carries a `game_id` and nothing else, so it cannot say for itself
 * whether it belongs to the slice being asked about, and a half-finished line is not a
 * performance yet.
 *
 * A SEASON IS ONE YEAR OF WHATEVER LINES IT IS HANDED. Both sections cut their boards to one year
 * (CLAUDE.md, "every WPBL bulk read is every season"), but a board over every season hands them all
 * in, and a season row summed across two years would be a total no season ever had: so a season
 * row is one player's one year (`season` on the row once there are several), and `query.career`
 * is the one question that sums them. The rate bar in `opts.qualify` is the caller's to scale.
 *
 * A RATE IS QUALIFIED unless the reader set their own bar. A season question with an average, an
 * OPS, an ERA or a WHIP in it keeps only the players over the league's rate-title bar
 * (`opts.qualify`), because otherwise every list of ".400 hitters" is led by a 2-for-4 and every
 * "ERA under 1.00" by a reliever's two clean innings. A condition on plate appearances, at-bats or
 * innings is the reader setting a bar of their own, and replaces it: "who hit .400 in at least 10
 * PA" is a real question, and the board would otherwise refuse to ask it. A fielding percentage is
 * barred on games played (`qualify.minG`, the Stats tab's fielding bar), and a condition on games or
 * total chances replaces that one.
 */
export function runFinder<P extends LeaguePlayer, G extends LeagueGame>(
  side: FinderBoardSide,
  batting: BattingGameLine[],
  pitching: PitchingGameLine[],
  players: P[],
  games: G[],
  query: FinderQuery,
  limit = 50,
  sort: FinderSort | null = null,
  opts: FinderOptions = {},
): FinderResult<P, G> {
  const finals = games.filter(g => g.status === 'final')
  const gameById = new Map(finals.map(g => [g.id, g]))
  const playerById = new Map(players.map(p => [p.id, p]))
  const clubNamed = (id: string): string | null =>
    (id.startsWith(CLUB_KEY) && opts.clubName ? opts.clubName(id.slice(CLUB_KEY.length)) : null)
  const season = query.per === 'season'
  // The stored figures a season row carries, only where the question is a whole season's.
  const storedOf = season && opts.stored && !finderStoredCut(side, query) ? opts.stored : null
  // The year a line was played in, off its game, which splits a season row by year; null on a career,
  // which is every year in one row.
  const yearOfGame = (gameId: string): number | null => {
    const y = Number(gameById.get(gameId)?.game_date.slice(0, 4))
    return y > 0 ? y : null
  }
  const yearOf = season && !query.career ? (l: AnyLine) => yearOfGame(l.game_id) : null
  const yearOfRow = (l: AnyLine): number => (l as { season?: number }).season ?? 0
  const headlineField = query.conditions[0]?.field ?? (side === 'pitching' ? 'so' : side === 'fielding' ? 'tc' : 'h')
  // Read only when asked: it walks every pitching line.
  const kinds = query.extra || query.dh ? finderGameKinds(finals, pitching, opts.regulationInnings) : null

  // Every filter that is about the GAME rather than the line, applied once per line because a
  // line's team is its own and not the roster's. `oppId` and `venue` both need the game row,
  // which is why neither can be pushed into the line filter above.
  const gameOk = (g: G | undefined, teamId: string | null): boolean => {
    if (!g) return false
    const home = teamId != null && g.home_team_id === teamId
    const opp = home ? g.away_team_id : g.home_team_id
    if (query.oppId && opp !== query.oppId) return false
    if (query.venue === 'home' && !home) return false
    if (query.venue === 'away' && home) return false
    if (!inSpan(g.game_date, query.from, query.to)) return false
    if (kinds && query.extra && !kinds.extra.has(g.id)) return false
    if (kinds && query.dh) {
      const n = kinds.dh.get(g.id)
      if (!n || (query.dh !== 'any' && n !== query.dh)) return false
    }
    return true
  }

  // The lines a question looks at: finals, the season slice, then the team, opponent and venue. The
  // team, opponent and venue cut BEFORE a season is summed, which is what makes a season question
  // "at home" a home split.
  // One player, where the grain files lines under one (a team's half-inning is filed under the team).
  const subject = query.playerId && finderPlayerApplies(side, query.per, query.byClub) ? query.playerId : null
  const cutLines = <L extends AnyLine>(lines: L[]): L[] => {
    const cut = scopedLines(lines.filter(l => gameById.has(l.game_id)), finals, query.scope)
      .filter(l => (!query.teamId || l.team_id === query.teamId) && (!subject || l.player_id === subject)
        && gameOk(gameById.get(l.game_id), l.team_id))
    // THE LAST N GAMES among what is left, which is the team's games when a team was asked, the
    // player's when one was, and the league's otherwise: the cut is the question's own subject.
    if (!query.last || query.last <= 0) return cut
    const latest = new Set([...new Set(cut.map(l => l.game_id))]
      .sort((a, b) => gameOrder(gameById.get(b)!).localeCompare(gameOrder(gameById.get(a)!)))
      .slice(0, query.last))
    return cut.filter(l => latest.has(l.game_id))
  }

  // THE OTHER PLAYER'S HAND (`FinderQuery.hand`), off the roster: the pitcher's arm on Hitting, the
  // batter's side on Pitching, a switch hitter standing opposite the pitcher's arm. A plate appearance
  // with either hand unknown is in no split.
  const handOf = (id: string | null, key: 'bats' | 'throws'): string | null => {
    const p = id ? playerById.get(id) as (P & { bats?: string | null; throws?: string | null }) | undefined : undefined
    return p?.[key] ?? null
  }
  const byHand = (pas: PlateAppearanceLine[]): PlateAppearanceLine[] => {
    if (!query.hand || side === 'fielding') return pas
    return pas.filter(l => {
      const arm = handOf(l.pitcher_id, 'throws')
      if (side === 'hitting') return arm === query.hand
      const bats = handOf(l.batter_id, 'bats')
      const stood = bats === 'S' ? (arm === 'L' ? 'R' : arm === 'R' ? 'L' : null) : bats
      return stood === query.hand
    })
  }

  const collect = <L extends AnyLine>(
    lines: L[], fields: Field<L>[], detail: (l: L) => string, played: (l: L) => boolean,
    bar: { field: 'pa' | 'ip' | 'g'; own: string[]; min: number | undefined },
    gamesPlayed?: Map<string, number>,
    // The same games played for a season line, keyed as it is filed (`seasonKey`): a fielder's games
    // in each year, which `gamesPlayed` (every year, for the tally) cannot give a row of one year.
    seasonPlayed?: Map<string, number>,
    // The conditions asked of each line, which a season summed from plate appearances hands in
    // without its situation (already spent cutting the trips).
    conds: FinderCondition[] = query.conditions,
    // Whether this path's season can be asked as a stretch (`FinderQuery.stretch`): a player's own
    // box-score lines, Hitting's or Pitching's.
    stretchable = false,
  ): FinderResult<P, G> => {
    // A side with no field at this grain (Hitting by the inning) can ask nothing, and finds nothing.
    if (!fields.length) return { rows: [], total: 0, searched: 0, tally: [], headlineField, qualifier: null, flat: false, span: null }
    const byKey = new Map(fields.map(f => [f.key, f]))
    const head = byKey.get(headlineField) ?? fields[0]
    // THE SEARCHED COUNT EXCLUDES LINES THAT ARE NOT APPEARANCES. Ninety-seven of the season's
    // batting lines are a pitcher's all-zero row, and telling a reader who found nothing that we
    // looked through 610 lines when 97 of them could never match anything is a worse answer than
    // the number they would have guessed.
    const cut = cutLines(lines)
    const pool = cut.filter(played)
    // Appearances per player in the games the question looks at, the denominator for the tally's
    // "2 of 11". A fielder's are handed in, since the fielding lines alone are only the nights with
    // a play to make.
    const appearances = gamesPlayed ?? new Map<string, number>()
    if (!gamesPlayed) for (const line of pool) appearances.set(line.player_id, (appearances.get(line.player_id) ?? 0) + 1)
    // A season sums every line, a night in the field without a trip to the plate included, so its
    // games played agree with the Players table's; a season that never came to the plate is dropped
    // after the sum, for the reason above. A fielder's games are the games played, as above.
    const stretchN = season && stretchable && query.stretch && query.stretch > 1 ? Math.min(query.stretch, FINDER_STRETCH_MAX) : 0
    const asksRate = season && conds.some(c => byKey.get(c.field)?.rate)
    const ownBar = conds.some(c => bar.own.includes(c.field))
    const stretchBar = bar.field === 'pa' ? STRETCH_PA_PER_GAME * stretchN : bar.field === 'ip' ? STRETCH_OUTS_PER_GAME * stretchN : 0
    const qualifier = stretchN
      ? (asksRate && !ownBar && stretchBar ? { field: bar.field, min: stretchBar } : null)
      : asksRate && !ownBar && bar.min ? { field: bar.field, min: bar.min } : null
    const barField = byKey.get(bar.field)!
    // A row of one year among several is held to that year's bar, where the section gives one.
    const minFor = (line: L): number => {
      const year = (line as { season?: number }).season
      if (!qualifier || stretchN || year == null || !opts.qualifyFor) return qualifier?.min ?? 0
      const q = opts.qualifyFor(year)
      const min = bar.field === 'pa' ? q?.minPa : bar.field === 'ip' ? q?.minOuts : q?.minG
      return min ?? 0
    }
    const fits = (line: L): boolean => {
      if (qualifier && barField.value(line) < minFor(line)) return false
      for (const c of conds) {
        const f = byKey.get(c.field)
        // An unknown field is a hand-edited link, and dropping the condition would answer a
        // different question than the one the URL asks. Match nothing instead. A rate on a game
        // question is the same thing.
        if (!f || (f.seasonOnly && !season) || !passes(f.value(line), c)) return false
      }
      return true
    }

    // A STRETCH: each player's games in the order played, every run of N in a row summed the way a
    // season is, and the best run that fits kept, by the question's first stat (the latest on a tie).
    // Over the games played, after every cut: "best 5 games at home" is five home games in a row of
    // the player's home games. A player with fewer than N games has no stretch.
    // A stretch is the best run within one season, unless the question is a career's, where five
    // games in a row may run from one September into the next May: they are five games in a row.
    const runs = new Map<string, { first: G; last: G }>()
    const stretches = (): L[] => {
      const byPlayer = new Map<string, L[]>()
      const split = !!yearOf && new Set(pool.map(yearOf)).size > 1
      for (const l of pool) {
        const key = seasonKey(l.player_id, split ? yearOf!(l) : null)
        const list = byPlayer.get(key)
        if (list) list.push(l)
        else byPlayer.set(key, [l])
      }
      const out: L[] = []
      for (const [id, list] of byPlayer) {
        if (list.length < stretchN) continue
        list.sort((a, b) => gameOrder(gameById.get(a.game_id)!).localeCompare(gameOrder(gameById.get(b.game_id)!)))
        let best: { line: L; v: number; at: number } | null = null
        for (let i = 0; i + stretchN <= list.length; i++) {
          const line = { ...seasonLines(list.slice(i, i + stretchN))[0], id, ...(split ? { season: yearOf!(list[0]) } : {}) } as unknown as L
          if (!fits(line)) continue
          const v = head.value(line)
          if (!best || (head.lowerBetter ? v <= best.v : v >= best.v)) best = { line, v, at: i }
        }
        if (!best) continue
        runs.set(id, { first: gameById.get(list[best.at].game_id)!, last: gameById.get(list[best.at + stretchN - 1].game_id)! })
        out.push(best.line)
      }
      return out
    }

    const candidates = stretchN ? stretches()
      : season
        ? seasonLines<L>(cut, yearOf).filter(played).map(l => {
          const g = seasonPlayed?.get(l.id) ?? gamesPlayed?.get(l.player_id)
          const withG = g != null ? { ...l, g } : l
          return storedOf ? { ...withG, stored: storedOf(l.player_id, l.season ?? null) } : withG
        })
        : pool

    // A MATCHUP OR ONE PLAYER WITH NOTHING ELSE ASKED IS A LOG: every trip to the plate between the
    // two, or every game the player played, in the order they happened, the way a player page lists a
    // game log. Ranked by the side's default stat, it put every hit first and read as an answer to a
    // question nobody asked. A season has one row per player, so nothing to order.
    const log = !season && conds.length === 0 && (hasMatchup(query) || !!subject)
    const matched: { line: L; head: number }[] = []
    for (const line of candidates) {
      if (fits(line)) matched.push({ line, head: head.value(line) })
    }

    // SORTED BEFORE THE CAP, so a table re-sorted by another column shows the top fifty BY THAT
    // column across every match, not the first fifty by the question's stat shuffled. `desc` is
    // "highest first" whatever the stat, so an ERA column turned round is the best ERA first; the
    // question's own order starts at the good end of its first stat.
    const dateOf = (m: { line: L }) => gameById.get(m.line.game_id)?.game_date ?? ''
    const nameOf = (m: { line: L }) => playerById.get(m.line.player_id)?.name ?? ''
    const sortField = sort && sort.key !== 'date' ? byKey.get(sort.key) ?? null : null
    const dir = sort?.desc === false ? -1 : 1
    const highFirst = (av: number, bv: number) => (av === bv ? 0 : av < bv ? 1 : -1)
    // A rate with no denominator (NaN) goes last whichever way the board is sorted, so it is
    // decided before the direction multiplies in. NaN compares unequal to itself, which would
    // otherwise make the comparator disagree with itself.
    // The question's own order: the good end of its first stat, or the end it asked for.
    const lowFirst = query.order ? query.order === 'asc' : !!head.lowerBetter
    const missingLast = (av: number, bv: number) => Number.isNaN(av) === Number.isNaN(bv) ? 0 : Number.isNaN(av) ? 1 : -1
    matched.sort((a, b) => {
      if (sort?.key === 'date' && !season) {
        const ad = dateOf(a), bd = dateOf(b)
        if (ad !== bd) return (ad < bd ? 1 : -1) * dir
      } else if (sortField) {
        const av = sortField.value(a.line), bv = sortField.value(b.line)
        const m = missingLast(av, bv)
        if (m) return m
        const c = Number.isNaN(av) ? 0 : highFirst(av, bv)
        if (c) return c * dir
      }
      if (!log && missingLast(a.head, b.head)) return missingLast(a.head, b.head)
      if (!log && a.head !== b.head && !Number.isNaN(a.head)) return highFirst(a.head, b.head) * (lowFirst ? -1 : 1)
      if (season) return nameOf(a).localeCompare(nameOf(b)) || yearOfRow(b.line) - yearOfRow(a.line)
      const ad = dateOf(a), bd = dateOf(b)
      if (ad !== bd) return ad < bd ? -1 : 1
      // Two plays or innings in one game go in the order they happened, which a yes-or-no answer's
      // date-ordered log needs; the id alone put a game's 6th-inning homer before its 3rd's.
      const as = (a.line as { sequence?: number }).sequence, bs = (b.line as { sequence?: number }).sequence
      if (as != null && bs != null && as !== bs) return as - bs
      return a.line.id < b.line.id ? -1 : 1
    })

    // Flat only with a question asked: the unasked board is every line, ordered by its default stat.
    const flat = !season && matched.length > 1 && (log || (conds.length > 0 && matched.every(m => m.head === matched[0].head)))
    const differs = (f: Field<L>) => { const v = f.value(matched[0].line); return matched.some(m => f.value(m.line) !== v) }
    const lead = flat
      ? (FLAT_LEAD[side][query.per] ?? []).map(k => byKey.get(k)).find((f): f is Field<L> => !!f && f !== head && differs(f)) ?? head
      : head

    let span: { first: G; last: G } | null = null
    for (const m of season ? [] : matched) {
      const g = gameById.get(m.line.game_id)
      if (!g) continue
      if (!span) { span = { first: g, last: g }; continue }
      if (g.game_date < span.first.game_date) span.first = g
      if (g.game_date > span.last.game_date) span.last = g
    }

    // A SEASON HAS NO TALLY: each player is one row already, so "who did it most" is the list.
    const counts = new Map<string, number>()
    // The team a player matched for MOST OFTEN, so a traded player's tally is one row filed
    // under the team it mostly belongs to rather than the roster's "now", which would put
    // earlier games under a team not yet joined. Tallied here in the same pass as the counts.
    const clubs = new Map<string, Map<string | null, number>>()
    for (const m of season ? [] : matched) {
      counts.set(m.line.player_id, (counts.get(m.line.player_id) ?? 0) + 1)
      let byClub = clubs.get(m.line.player_id)
      if (!byClub) { byClub = new Map(); clubs.set(m.line.player_id, byClub) }
      byClub.set(m.line.team_id, (byClub.get(m.line.team_id) ?? 0) + 1)
    }
    const topClub = (id: string): string | null => {
      const byClub = clubs.get(id)
      if (!byClub) return null
      // Ties broken on the team id, so the badge is deterministic rather than insertion-ordered.
      return [...byClub.entries()]
        .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]?.[0] ?? null
    }
    const tally: FinderTally<P>[] = [...counts.entries()]
      .map(([id, n]) => {
        const p = playerById.get(id) ?? null
        return { player: p, name: p?.name ?? clubNamed(id) ?? '—', teamId: topClub(id), games: n, played: appearances.get(id) ?? n }
      })
      // A tie on games goes to whoever needed fewer appearances for them.
      .sort((a, b) => b.games - a.games || a.played - b.played || a.name.localeCompare(b.name))

    // ONE PLAYER'S LINE FOR THE QUESTION, over every match: "6 PA · 0-for-4 · 2 BB" is what a matchup
    // asks, and the fifty rows returned cannot sum to it once there are more.
    const sums: Record<string, number> = {}
    if (!season) for (const k of SUM_KEYS) {
      const f = byKey.get(k)
      if (f) sums[k] = matched.reduce((n, m) => n + (Number(f.value(m.line)) || 0), 0)
    }
    // A plate appearance has no at-bat field: it is one unless it was a walk, a hit batter, a sacrifice
    // or catcher's interference. Read off the line's own flags, as the season sums below are: the event
    // abbreviation alone missed every sacrifice bunt, which the feed files as the out it was.
    if (query.per === 'pa' && sums.ab == null) {
      sums.ab = matched.filter(m => {
        const l = m.line as unknown as FineLine
        return !l.bb && !l.hbp && !l.sf && !l.sh && !l.ci
      }).length
    }

    return {
      sums,
      rows: matched.slice(0, limit).map(({ line, head: h }) => {
        const v = lead === head ? h : lead.value(line)
        const p = playerById.get(line.player_id) ?? null
        const run = stretchN ? runs.get(line.id) : undefined
        const year = season ? (line as { season?: number }).season : undefined
        return {
          ...(run ? { stretch: run } : {}),
          ...(year != null ? { season: year } : {}),
          key: line.id,
          player: p,
          name: p?.name ?? clubNamed(line.player_id) ?? '—',
          teamId: line.team_id,
          game: season ? null : gameById.get(line.game_id) ?? null,
          inning: query.per === 'inning' || query.per === 'pa'
            ? (({ inning, half, sequence, event, start, r }: FineLine) => ({
              inning, half, sequence, ...(query.per === 'pa' ? { event } : {}),
              // A TEAM'S HALF AT THE PLATE carries the score it changed; a pitcher's or a fielder's half has none.
              ...(start ? { score: { before: [start.us, start.them], after: [start.us + r, start.them] } as FinderInningScore } : {}),
            }))(line as unknown as FineLine)
            : null,
          headline: v,
          headlineDisplay: lead.display ? lead.display(v) : String(v),
          // A stretch says which games: "Aug 8 to Aug 16 · 9 for 20, 3 HR".
          detail: run ? `${finderSpanText(run)} · ${detail(line)}` : detail(line),
          values: Object.fromEntries(fields.map(f => [f.key, f.value(line)])),
        }
      }),
      total: matched.length,
      // A season search looked through players rather than lines, and is counted that way.
      searched: candidates.length,
      tally,
      headlineField: lead.key,
      qualifier,
      flat,
      span,
    }
  }

  const qualify = opts.qualify ?? null
  // A TEAM'S WHOLE GAME, filed under the team as its half-innings are: the side's lines of one game
  // summed, then the result off the game row. Summed from the lines rather than read off the line
  // score, so every field a player's line has is a team's too, and a team's game agrees with its
  // players' lines by construction. The lines are cut (finals, the slice, the team, the opponent,
  // the venue) before they are summed, inside `collect`, which sees the summed line's own team and
  // game exactly as it sees a player's. A team's season is these summed again.
  type Club = { id: string; game_id: string; player_id: string; team_id: string | null } & ClubGame
  const sum = <L extends AnyLine>(lines: L[]): (L & Club)[] => {
    const byClub = new Map<string, L[]>()
    for (const l of lines) {
      if (!l.team_id || !gameById.has(l.game_id)) continue
      const key = `${l.game_id}|${l.team_id}`
      const list = byClub.get(key)
      if (list) list.push(l)
      else byClub.set(key, [l])
    }
    return [...byClub.entries()].map(([key, list]) => {
      const rows = list as unknown as Record<string, unknown>[]
      const out: Record<string, unknown> = { ...rows[0], id: key, player_id: `${CLUB_KEY}${list[0].team_id}` }
      for (const k of Object.keys(rows[0])) {
        if (k === 'id' || k === 'game_id' || k === 'player_id' || k === 'team_id' || k === 'decision') continue
        if (!rows.some(r => typeof r[k] === 'number')) continue
        out[k] = rows.reduce((t, r) => t + (typeof r[k] === 'number' ? (r[k] as number) : 0), 0)
      }
      const g = gameById.get(list[0].game_id)!
      const home = g.home_team_id === list[0].team_id
      const us = (home ? g.home_score : g.away_score) ?? 0
      const them = (home ? g.away_score : g.home_score) ?? 0
      out.won = us > them ? 1 : 0
      out.margin = us - them
      return out as L & Club
    })
  }

  if (query.per === 'club') {
    const fields = allFields(side).filter(f => askable(side, f, 'club'))
    const none = { field: 'pa' as const, own: [], min: undefined }
    // Each player's pitch kinds, a batter's own or against a pitcher, put on the line before it is summed.
    const outcomes = (l: AnyLine, own: boolean) => {
      const t = opts.playTotals?.get(`${l.game_id}|${l.player_id}`)
      return (own ? t?.tally : t?.tallyA) ?? {}
    }
    if (side === 'pitching') {
      return collect(sum(pitching.map(l => ({ ...decided(l), ...outcomes(l, false) }))), fields as unknown as Field<DecidedPitching & Club>[], pitDetail, () => true, none)
    }
    if (side === 'fielding') {
      return collect(sum(opts.fielding ?? []), fields as unknown as Field<FieldingGameLine & Club>[], fldDetail, () => true, none)
    }
    return collect(sum(batting.map(l => ({ ...l, ...outcomes(l, true) }))), fields as unknown as Field<BattingGameLine & Club>[], hitDetail, () => true, none)
  }
  if (query.per === 'inning' && side === 'fielding') {
    // A FIELDER'S HALF-INNING, a player's as a pitcher's inning is, or the team's when asked by the team.
    // "Played" in the tally is the innings the fielder had a play charged in, as a fielding line exists
    // only for a night with one.
    type Filed = FieldingInningLine & { player_id: string }
    const lines: Filed[] = query.byClub
      ? (opts.clubFieldInnings ?? []).map(l => ({ ...l, player_id: `${CLUB_KEY}${l.team_id}` }))
      : (opts.fieldInnings ?? []).filter((l): l is Filed => !!l.player_id)
    const fields = allFields(side).filter(f => askable(side, f, 'inning')) as unknown as Field<Filed>[]
    return collect<Filed>(lines, fields, fieldInningDetail, () => true, { field: 'pa', own: [], min: undefined })
  }
  if (query.per === 'inning' && side === 'hitting') {
    // A TEAM'S HALF-INNING, filed under the club: its row has no player, and its tally is teams. The
    // line is keyed `club:<id>` so it can never collide with a player's id, and named through
    // `opts.clubName`. "Played" in the tally is the team's half-innings at the plate.
    type FiledInning = TeamInningLine & { player_id: string }
    const lines = (opts.teamInnings ?? []).map((l): FiledInning => ({ ...l, player_id: `${CLUB_KEY}${l.team_id}` }))
    const fields = allFields(side).filter(f => askable(side, f, 'inning')) as unknown as Field<FiledInning>[]
    return collect<FiledInning>(lines, fields, teamInningDetail, () => true, { field: 'pa', own: [], min: undefined })
  }
  if (query.per === 'inning') {
    // A PITCHER'S HALF-INNING on Pitching, and nothing on Fielding rather than the game lines,
    // which would answer "in an inning" with whole nights. The inning fields are the game line's
    // own where they mean the same (see INNING_KEYS) plus the two only an inning has; a condition
    // on any other field is an unknown key, which matches nothing, as a hand-edited link should.
    // "Played" in the tally is innings pitched in, so "2 of 40" reads as two innings in forty.
    const lines = side === 'pitching' ? opts.innings ?? [] : []
    const fields = allFields(side).filter(f => askable(side, f, 'inning')) as unknown as Field<InningPitchingLine>[]
    return collect(lines, fields, inningDetail, l => l.bf > 0 || l.outs > 0,
      { field: 'ip', own: [], min: undefined })
  }
  if (query.per === 'pa') {
    // ONE LINE, FILED UNDER WHICHEVER SIDE IS ASKING: the batter and the team batting on Hitting, the
    // pitcher and the team in the field on Pitching. A plate appearance with nobody to file it under
    // (a name the feed did not resolve) is left out of that side, as a box-score line with no player
    // would be. No fielding side. "Played" in the tally is plate appearances.
    const pas = side === 'fielding' ? [] : opts.plateAppearances ?? []
    type FiledPa = PlateAppearanceLine & { player_id: string; team_id: string | null }
    // The matchup cuts before anything is counted, so the tally's "of 7" is the trips to the plate
    // against that pitcher (or by that batter), not every one of the season.
    const lines = byHand(pas).flatMap((l): FiledPa[] => {
      if (query.batterId && l.batter_id !== query.batterId) return []
      if (query.pitcherId && l.pitcher_id !== query.pitcherId) return []
      const playerId = side === 'pitching' ? l.pitcher_id : l.batter_id
      return playerId ? [{ ...l, player_id: playerId, team_id: side === 'pitching' ? l.fielding_team : l.batting_team }] : []
    })
    const fields = allFields(side).filter(f => askable(side, f, 'pa')) as unknown as Field<FiledPa>[]
    return collect<FiledPa>(lines, fields, paDetail, () => true, { field: 'pa', own: [], min: undefined })
  }
  if (side === 'fielding') {
    // GAMES PLAYED off every kind of line, in the same cut: the batting and pitching lines are
    // written for every appearance, the fielding lines only for a night with a play to make. The
    // same rule as `gamesAppeared` in src/wpbl/stats.ts, which the Stats tab's Fielding table counts.
    const fielding = opts.fielding ?? []
    const nights = new Map<string, Set<string>>()
    for (const l of [...cutLines(batting), ...cutLines(pitching), ...cutLines(fielding)]) {
      const set = nights.get(l.player_id)
      if (set) set.add(l.game_id)
      else nights.set(l.player_id, new Set([l.game_id]))
    }
    const played = new Map([...nights].map(([id, set]) => [id, set.size]))
    // Each year's games too, filed as a season line split by year is; on one year's lines the line is
    // filed under the player alone, finds nothing here, and takes `played`, which is that year.
    const byYear = new Map<string, number>()
    if (yearOf) {
      for (const [id, set] of nights) {
        for (const gameId of set) {
          const k = seasonKey(id, yearOfGame(gameId))
          byYear.set(k, (byYear.get(k) ?? 0) + 1)
        }
      }
    }
    return collect(fielding, [...FLD_FIELDS, ...FLD_SEASON_FIELDS, ...(season ? FLD_STORED_FIELDS : [])] as Field<FieldingGameLine>[],
      season ? fldSeasonDetail as (l: FieldingGameLine) => string : fldDetail,
      l => l.po + l.a + l.e + l.dp + l.pb + l.sba + l.ci > 0,
      { field: 'g', own: ['g', 'tc'], min: qualify?.minG }, played, byYear)
  }
  if (side === 'pitching' && seasonFromPas(side, query)) {
    // A PITCHER'S SEASON IN A CUT, summed from the trips that fit, a night per game. The runs are the
    // ones charged to each trip (`chargeRuns`), and only where they mean something (`pitchingEraCut`):
    // elsewhere they are NaN, so an ERA there is a dash rather than a number nobody should read.
    const situation = query.conditions.filter(c => PA_CUT_KEYS.has(c.field))
    const situationFields = situation.map(c => ({ c, f: fieldFor(side, c.field) as unknown as Field<PlateAppearanceLine> | null }))
    const runs = pitchingEraCut(situation)
    const nights = new Map<string, PaPitching>()
    for (const l of byHand(opts.plateAppearances ?? [])) {
      if (!l.pitcher_id) continue
      if (query.batterId && l.batter_id !== query.batterId) continue
      if (!situationFields.every(({ c, f }) => !!f && passes(f.value(l), c))) continue
      const who = query.byClub ? (l.fielding_team ? `${CLUB_KEY}${l.fielding_team}` : null) : l.pitcher_id
      if (!who) continue
      const key = `${l.game_id}|${who}`
      const n = nights.get(key) ?? { id: key, game_id: l.game_id, player_id: who, team_id: l.fielding_team,
        outs: 0, bf: 0, h: 0, r: runs ? 0 : NaN, er: runs ? 0 : NaN, bb: 0, so: 0, hr: 0, pitches: 0, strikes: 0, hbp: 0, wp: 0, bk: 0,
        gs: 0, decision: null, w: 0, l: 0, sv: 0, hld: 0, cg: 0, g: 1, ab: 0, tb: 0, sf: 0 }
      const sf = l.sf ?? 0, sh = l.sh ?? 0
      n.outs += l.outs ?? 0; n.bf! += 1
      n.ab += 1 - l.bb - l.hbp - sf - sh - (l.ci ?? 0) > 0 ? 1 : 0
      n.h += l.h; n.hr += l.hr; n.tb += l.tb; n.bb += l.bb; n.so += l.so; n.hbp += l.hbp; n.sf += sf
      n.pitches! += l.pitches; n.strikes! += l.strikes
      n.r += l.rc ?? 0; n.er += l.erc ?? 0
      nights.set(key, n)
    }
    // The opponents' rates over a whole season keep the stored figures beside them.
    const fields = [...[...PIT_FIELDS, ...pitSeasonFields(opts.eraInnings ?? 9), ...PIT_OPP_FIELDS]
      .filter(f => pitchingPaSeasonKey(f.key, situation)), ...PIT_STORED_FIELDS] as Field<PaPitching>[]
    return collect([...nights.values()], fields,
      paPitDetail(fields.find(f => f.key === 'era') ?? null, fields.find(f => f.key === 'oops')!),
      l => (l.bf ?? 0) > 0,
      // The season's bar is for a whole season; the search's rows bring a smaller one of their own.
      { field: 'ip', own: ['ip', 'bf'], min: query.hand && !situation.length && !query.byClub ? qualify?.minOuts : undefined },
      undefined, undefined, query.conditions.filter(c => !PA_CUT_KEYS.has(c.field)))
  }
  if (side === 'pitching') {
    const seasonFields = pitSeasonFields(opts.eraInnings ?? 9)
    const era = seasonFields.find(f => f.key === 'era')!
    const totals = opts.playTotals
    const solo = soloPitchers(pitching)
    const lines = totals
      ? pitching.map(l => {
        const t = totals.get(`${l.game_id}|${l.player_id}`)
        return { ...decided(l, solo), pk: t?.pk ?? 0, pkt: t?.pkt ?? 0,
          gbs: t?.gba ?? 0, lds: t?.lda ?? 0, fbs: t?.fba ?? 0, pus: t?.pua ?? 0, ftips: t?.ftipa ?? 0,
          ...t?.tallyA }
      })
      : pitching.map(l => decided(l, solo))
    return collect(lines, [...PIT_FIELDS, ...seasonFields, ...(season ? PIT_STORED_FIELDS : []), ...(totals ? playFields(side) : [])] as Field<DecidedPitching>[],
      season ? pitSeasonDetail(era) as (l: DecidedPitching) => string : pitDetail,
      l => l.outs > 0 || (l.bf ?? 0) > 0,
      { field: 'ip', own: ['ip', 'bf'], min: qualify?.minOuts }, undefined, undefined, query.conditions, true)
  }
  // A HITTER'S SEASON AGAINST ONE ARM, ONE PITCHER OR IN ONE SITUATION is summed from the plate
  // appearances that fit (SITUATION_KEYS), a game line per night, since no box-score line splits by
  // any of them. Only what a plate appearance says: no runs scored or steals, which the board's columns
  // for it leave out (`finderColumns`).
  if (seasonFromPas(side, query)) {
    const situation = query.conditions.filter(c => PA_CUT_KEYS.has(c.field))
    const situationFields = situation.map(c => ({ c, f: fieldFor(side, c.field) as unknown as Field<PlateAppearanceLine> | null }))
    const nights = new Map<string, BattingGameLine>()
    for (const l of byHand(opts.plateAppearances ?? [])) {
      if (!l.batter_id) continue
      if (query.pitcherId && l.pitcher_id !== query.pitcherId) continue
      if (!situationFields.every(({ c, f }) => !!f && passes(f.value(l), c))) continue
      // A team's season in the situation is its batters' trips, filed under the team.
      const who = query.byClub ? (l.batting_team ? `${CLUB_KEY}${l.batting_team}` : null) : l.batter_id
      if (!who) continue
      const key = `${l.game_id}|${who}`
      const n = nights.get(key) ?? { id: key, game_id: l.game_id, player_id: who, team_id: l.batting_team,
        ab: 0, r: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0, hbp: 0, sb: 0, cs: 0, sf: 0, sh: 0, tb: 0 }
      const sf = l.sf ?? 0, sh = l.sh ?? 0
      n.ab += 1 - l.bb - l.hbp - sf - sh - (l.ci ?? 0) > 0 ? 1 : 0
      n.h += l.h; n.doubles += l.doubles; n.triples += l.triples; n.hr += l.hr; n.tb += l.tb
      n.bb += l.bb; n.so += l.so; n.hbp += l.hbp; n.sf += sf; n.sh += sh; n.rbi += l.rbi
      nights.set(key, n)
    }
    return collect([...nights.values()], [...HIT_FIELDS, ...HIT_SEASON_FIELDS] as Field<BattingGameLine>[],
      hitSeasonDetail as (l: BattingGameLine) => string,
      l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0,
      // The season's bar is for a whole season; a cut this narrow brings its own (the search's rows
      // ask for a few plate appearances), so the board's is not put on top of it.
      { field: 'pa', own: ['pa', 'ab'], min: query.hand && !query.pitcherId && !situation.length && !query.byClub ? qualify?.minPa : undefined },
      undefined, undefined, query.conditions.filter(c => !PA_CUT_KEYS.has(c.field)))
  }
  if (season && query.byClub) {
    // A TEAM'S SEASON: its games (`sum`), each with the two-out runs its half-innings scored, summed
    // again by the team. No qualifier: every team has played its whole schedule.
    const r2 = new Map<string, number>()
    for (const l of opts.teamInnings ?? []) r2.set(`${l.game_id}|${l.team_id}`, (r2.get(`${l.game_id}|${l.team_id}`) ?? 0) + l.r2)
    const clubGames = sum(batting).map(l => ({ ...l, r2: r2.get(l.id) ?? 0 }))
    const fields = allFields(side).filter(f => askable(side, f, 'season', true, true))
    return collect(clubGames, fields as unknown as Field<typeof clubGames[number]>[], hitSeasonDetail as unknown as (l: typeof clubGames[number]) => string,
      l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0, { field: 'pa', own: [], min: undefined })
  }
  const totals = opts.playTotals
  const withTotals = totals
    ? batting.map(l => {
      const t = totals.get(`${l.game_id}|${l.player_id}`)
      return { ...l, pitches: t?.pitches ?? 0, pk: t?.pko ?? 0, sbh: t?.sbh ?? 0, bunts: t?.bunts ?? 0, bunth: t?.bunth ?? 0, ifhs: t?.ifh ?? 0, phh: t?.phh ?? 0,
        gbs: t?.gbs ?? 0, lds: t?.lds ?? 0, fbs: t?.fbs ?? 0, pus: t?.pus ?? 0, ftips: t?.ftips ?? 0,
        pulls: t?.pulls ?? 0, ctrs: t?.ctrs ?? 0, oppos: t?.oppos ?? 0,
        ...t?.tally }
    })
    : batting
  // The streaks run over every line handed in, before any cut: a streak through a game against
  // another team is still one streak.
  const lines = season ? withTotals : markStreaks(withTotals, new Map(finals.map(g => [g.id, g])))
  return collect(lines, [...HIT_FIELDS, ...(season ? HIT_STORED_FIELDS : HIT_STREAK_FIELDS), ...HIT_SEASON_FIELDS, ...(totals ? playFields(side) : [])] as Field<BattingGameLine>[],
    season ? hitSeasonDetail as (l: BattingGameLine) => string : hitDetail,
    l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0,
    { field: 'pa', own: ['pa', 'ab'], min: qualify?.minPa }, undefined, undefined, query.conditions, true)
}

/** Whether a query's stretch can be asked: a player's season on Hitting or Pitching, from the box
 *  scores (not one summed from plate appearances, and not a team's). */
export function finderStretchApplies(side: FinderBoardSide, q: Pick<FinderQuery, 'per' | 'conditions' | 'byClub' | 'hand' | 'pitcherId'>): boolean {
  return q.per === 'season' && side !== 'fielding' && !q.byClub && !seasonFromPas(side, q)
}

// ─── The query in the address bar ─────────────────────────────────────────────
//
// ONE PARAM, NOT SEVEN. A finder has as many controls as it has ideas, and giving each one its
// own query key would mean every new control is also an edit to the list a section carries across
// a navigation (WPBL's is STATS_URL_PARAMS in StatsView) and a fresh chance to forget one. So the
// whole query encodes into `q`, and this module owns the grammar.
//
// READABLE ON PURPOSE, rather than base64 or JSON. `q=so.gte.5~bb.lte.0&team=NY` is a thing a
// person can read in a status bar, edit by hand, and paste into a chat message without it
// looking like a tracking parameter. Every character in it is URL-safe unencoded, which is the
// other half: `>=` would come out as %3E%3D and make the link look broken.

//
// A SEASON QUESTION LEADS WITH THE WORD: `q=season~hr.gte.5`. In `q` rather than a param of its
// own for the reason above, and because the grain decides which fields the rest of `q` may name:
// read on its own, `avg.gte.300` is a field a game question does not have, and the decoder would
// drop it.

const COND_SEP = '~'
const PART_SEP = '.'
const SEASON_TOKEN = 'season'
// An inning question leads with its word the same way: `q=inning~so.gte.3`.
const INNING_TOKEN = 'inning'
// And a plate appearance: `q=pa~hr.gte.1~balls.eq.0~scount.eq.2`. Never confused with the `pa` field,
// whose part always carries an operator after it.
const PA_TOKEN = 'pa'
/** A team's whole game: `q=club~r.gte.10`. */
const CLUB_TOKEN = 'club'
/** Fielding by the inning, filed under the club: `q=clubinning~e.gte.2`. */
const CLUB_INNING_TOKEN = 'clubinning'
/** Hitting by the season, filed under the club: `q=clubseason~r2.gte.1`. */
const CLUB_SEASON_TOKEN = 'clubseason'

// THE CUTS RIDE IN `q` TOO, each a word and a value (`from.0801~last.10~hand.l`), for the reason the
// grain does: one param the board, the search and every carried link already handle. The decoder
// below skips them, as it skips any part that names no field, so an older reader drops the cut and
// keeps the question.
const FROM_TOKEN = 'from'
const TO_TOKEN = 'to'
const LAST_TOKEN = 'last'
const HAND_TOKEN = 'hand'
/** `extra.1`: extra-inning games. */
const EXTRA_TOKEN = 'extra'
/** `dh.a`, `dh.1`, `dh.2`: a doubleheader's games, either, the opener, the nightcap. */
const DH_TOKEN = 'dh'
/** `stretch.5`: the best five games in a row. */
const STRETCH_TOKEN = 'stretch'
/** `career.1`: every season summed into one row. */
const CAREER_TOKEN = 'career'
/** `order.asc`, `order.desc`: the first stat's other end first ("lowest avg with RISP"). */
const ORDER_TOKEN = 'order'

/** The cuts a query carries in `q`. */
export type FinderCuts = Pick<FinderQuery, 'from' | 'to' | 'last' | 'hand' | 'extra' | 'dh' | 'stretch' | 'career' | 'order'>

/** The cuts of anything that carries them, each null when absent: what a parsed question hands a query. */
export function finderCutsOf(c: FinderCuts): Required<{ [K in keyof FinderCuts]: FinderCuts[K] | null }> {
  return { from: c.from ?? null, to: c.to ?? null, last: c.last ?? null, hand: c.hand ?? null,
    extra: c.extra ?? null, dh: c.dh ?? null, stretch: c.stretch ?? null, career: c.career ?? null, order: c.order ?? null }
}

/** Whether anything carries a cut at all. */
export const hasFinderCut = (c: FinderCuts): boolean =>
  !!(c.from || c.to || c.last || c.hand || c.extra || c.dh || c.stretch || c.career)

/** The query as a `q` value, or '' when it is asking for everything. */
export function encodeFinderQuery(q: Pick<FinderQuery, 'conditions'> & { per?: FinderPer; byClub?: boolean } & FinderCuts): string {
  const parts = q.conditions.map(c => `${c.field}${PART_SEP}${c.op}${PART_SEP}${c.value}`)
  const lead = q.per === 'season' ? [q.byClub ? CLUB_SEASON_TOKEN : SEASON_TOKEN] : q.per === 'inning' ? [q.byClub ? CLUB_INNING_TOKEN : INNING_TOKEN] : q.per === 'pa' ? [PA_TOKEN]
    : q.per === 'club' ? [CLUB_TOKEN] : []
  const cuts = [
    q.from && `${FROM_TOKEN}${PART_SEP}${q.from}`, q.to && `${TO_TOKEN}${PART_SEP}${q.to}`,
    q.last && q.last > 0 && `${LAST_TOKEN}${PART_SEP}${q.last}`, q.hand && `${HAND_TOKEN}${PART_SEP}${q.hand.toLowerCase()}`,
    q.extra && `${EXTRA_TOKEN}${PART_SEP}1`, q.dh && `${DH_TOKEN}${PART_SEP}${q.dh === 'any' ? 'a' : q.dh}`,
    q.stretch && q.stretch > 1 && `${STRETCH_TOKEN}${PART_SEP}${q.stretch}`,
    q.career && `${CAREER_TOKEN}${PART_SEP}1`,
    q.order && `${ORDER_TOKEN}${PART_SEP}${q.order}`,
  ].filter((x): x is string => !!x)
  return [...lead, ...cuts, ...parts].join(COND_SEP)
}

/** The cuts a `q` value carries, each absent when it does not (a malformed one is dropped). */
export function decodeFinderCuts(raw: string | null): FinderCuts {
  const out: FinderCuts = {}
  for (const part of raw?.split(COND_SEP) ?? []) {
    const [word, value, extra] = part.split(PART_SEP)
    if (extra != null || value == null) continue
    if ((word === FROM_TOKEN || word === TO_TOKEN) && /^(\d{4}|\d{8})$/.test(value)) out[word] = value
    else if (word === LAST_TOKEN && /^\d{1,3}$/.test(value) && Number(value) > 0) out.last = Number(value)
    else if (word === HAND_TOKEN && (value === 'l' || value === 'r')) out.hand = value === 'l' ? 'L' : 'R'
    else if (word === EXTRA_TOKEN && value === '1') out.extra = true
    else if (word === DH_TOKEN && (value === 'a' || value === '1' || value === '2')) out.dh = value === 'a' ? 'any' : Number(value) as 1 | 2
    else if (word === CAREER_TOKEN && value === '1') out.career = true
    else if (word === ORDER_TOKEN && (value === 'asc' || value === 'desc')) out.order = value
    else if (word === STRETCH_TOKEN && /^\d{1,2}$/.test(value) && Number(value) > 1 && Number(value) <= FINDER_STRETCH_MAX) out.stretch = Number(value)
  }
  return out
}

/** A doubleheader cut in words: "Doubleheaders", "Doubleheader openers", "Doubleheader nightcaps". */
export const finderDhText = (dh: NonNullable<FinderQuery['dh']>): string =>
  dh === 'any' ? 'Doubleheaders' : dh === 1 ? 'Doubleheader openers' : 'Doubleheader nightcaps'

/** A stretch in words: "5-game stretch". */
export const finderStretchText = (n: number): string => `${n}-game stretch`

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const spanDay = (d: string) => {
  const md = d.length === 8 ? d.slice(4) : d
  const day = `${MONTH_SHORT[Number(md.slice(0, 2)) - 1] ?? '?'} ${Number(md.slice(2))}`
  return d.length === 8 ? `${day}, ${d.slice(0, 4)}` : day
}

export type FinderCutKey = 'span' | 'last' | 'hand' | 'extra' | 'dh' | 'stretch' | 'career'

/**
 * Each cut in words, for a chip with its own remove: "Aug 1 to Aug 31", "Since Aug 1", "Last 10
 * games", "Vs LHP" (or "Vs left-handed batters" on Pitching). A whole month reads as the month.
 */
export function describeFinderCuts(side: FinderBoardSide, q: FinderCuts & { per?: FinderPer }): { key: FinderCutKey; text: string }[] {
  const out: { key: FinderCutKey; text: string }[] = []
  if (q.from || q.to) {
    const month = q.from && q.to && q.from.length === q.to.length && q.from.slice(0, -2) === q.to.slice(0, -2)
      && q.from.endsWith('01') && Number(q.to.slice(-2)) >= 28
    const name = (d: string) => { const md = d.length === 8 ? d.slice(4) : d; return MONTH_FULL[Number(md.slice(0, 2)) - 1] ?? '?' }
    out.push({ key: 'span', text: month ? `${name(q.from!)}${q.from!.length === 8 ? ` ${q.from!.slice(0, 4)}` : ''}`
      : q.from && q.to ? `${spanDay(q.from)} to ${spanDay(q.to)}` : q.from ? `Since ${spanDay(q.from)}` : `Through ${spanDay(q.to!)}` })
  }
  if (q.last) out.push({ key: 'last', text: q.last === 1 ? 'Last game' : `Last ${q.last} games` })
  if (q.extra) out.push({ key: 'extra', text: 'Extra innings' })
  if (q.dh) out.push({ key: 'dh', text: finderDhText(q.dh) })
  // Only where the grain reads it: a season.
  if (q.career && q.per === 'season') out.push({ key: 'career', text: 'Career' })
  if (q.stretch && q.per === 'season' && side !== 'fielding') out.push({ key: 'stretch', text: finderStretchText(q.stretch) })
  // Only where the grain reads it: a plate appearance, or a season (summed from those).
  if (q.hand && (q.per === 'pa' || (q.per === 'season' && side !== 'fielding'))) {
    out.push({ key: 'hand', text: side === 'pitching' ? `Vs ${q.hand === 'L' ? 'left' : 'right'}-handed batters` : `Vs ${q.hand}HP` })
  }
  return out
}
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const FINDER_MONTH_NAMES = MONTH_FULL

/** The month a span is, whole (1 to 12), or null when it is no span or not one whole month. The
 *  board's month picker shows this; any other span is the chip's alone. */
export function finderSpanMonth(q: Pick<FinderQuery, 'from' | 'to'>): number | null {
  const { from, to } = q
  if (!from || !to || from.length !== to.length || from.slice(0, -2) !== to.slice(0, -2)) return null
  if (!from.endsWith('01') || Number(to.slice(-2)) < 28) return null
  const m = Number(from.slice(-4, -2))
  return m >= 1 && m <= 12 ? m : null
}

/** One whole month as a span, in `MMDD`: the board is one season, so no year. February ends on the
 *  29th, which compares the same as the 28th in a year without one. */
export function finderMonthSpan(month: number): Pick<FinderQuery, 'from' | 'to'> {
  const end = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  const mm = String(month).padStart(2, '0')
  return { from: `${mm}01`, to: `${mm}${end}` }
}

/** The months the games were played in, in order, from `YYYY-MM-DD` dates. */
export function finderMonths(games: Iterable<{ game_date: string }>): number[] {
  const seen = new Set<number>()
  for (const g of games) {
    const m = Number(g.game_date.slice(5, 7))
    if (m >= 1 && m <= 12) seen.add(m)
  }
  return [...seen].sort((a, b) => a - b)
}

/** Whether a `q` value asks fielding by the inning, or hitting by the season, filed under the team
 *  (`FinderQuery.byClub`). */
export function decodeFinderByClub(raw: string | null): boolean {
  const lead = raw?.split(COND_SEP)[0]
  return lead === CLUB_INNING_TOKEN || lead === CLUB_SEASON_TOKEN
}

/** The grain a `q` value asks at. */
export function decodeFinderPer(raw: string | null): FinderPer {
  const lead = raw?.split(COND_SEP)[0]
  return lead === SEASON_TOKEN || lead === CLUB_SEASON_TOKEN ? 'season' : lead === INNING_TOKEN || lead === CLUB_INNING_TOKEN ? 'inning' : lead === PA_TOKEN ? 'pa'
    : lead === CLUB_TOKEN ? 'club' : 'game'
}

/**
 * Read a `q` value's conditions back.
 *
 * FAILS TOWARD THE CONDITION IT CAN READ, and drops the rest. A hand-edited or truncated link
 * should show something rather than an error, and a dropped condition widens the result, which
 * is visible in the count. The opposite, keeping a condition whose field is nonsense, is what
 * `runFinder` refuses: there it would silently answer a question nobody asked.
 */
export function decodeFinderQuery(raw: string | null, side: FinderBoardSide): FinderCondition[] {
  if (!raw) return []
  const known = new Set(finderFields(side, decodeFinderPer(raw), true, decodeFinderByClub(raw)).map(f => f.key))
  const ops = new Set(FINDER_OPS.map(o => o.op as string))
  const out: FinderCondition[] = []
  for (const part of raw.split(COND_SEP)) {
    const [field, op, value] = part.split(PART_SEP)
    const n = Number(value)
    if (!known.has(field) || !ops.has(op) || !Number.isFinite(n) || (n < 0 && !finderSigned(side, field))) continue
    out.push({ field, op: op as FinderOp, value: n })
    if (out.length >= 6) break
  }
  return out
}

/** A plate appearance's outcomes, each a 0 or a 1 on its line, as the event and as its absence. */
const PA_EVENT_SAID: Record<string, [string, string]> = {
  h: ['Hit', 'No hit'], '1b': ['Single', 'Not a single'], '2b': ['Double', 'Not a double'], '3b': ['Triple', 'Not a triple'],
  hr: ['Home run', 'Not a home run'], xbh: ['Extra-base hit', 'Not an extra-base hit'], bb: ['Walk', 'Not a walk'],
  so: ['Strikeout', 'Not a strikeout'], hbp: ['Hit by pitch', 'Not hit by pitch'],
}

const RUN_WORDS: Record<string, (v: number) => string> = {
  hrrow: v => (v === 2 ? 'Back-to-back home runs' : v === 3 ? 'Back-to-back-to-back home runs' : `${v}+ home runs in a row`),
  krow: v => `${v}+ strikeouts in a row`,
  retired: v => `${v}+ batters retired in a row`,
}

/**
 * Each condition in words, with the positions in `q.conditions` it stands for: one phrase can be two
 * conditions ("0-2 count" is the balls and the strikes), so removing the phrase removes both. The
 * search card's chips are these; the line above the results joins them. `symbols` writes the
 * comparison as "≥" rather than "at least", for a chip.
 */
export function describeFinderConditions(
  side: FinderBoardSide, q: Pick<FinderQuery, 'conditions'> & { per?: FinderPer }, symbols = false,
): { text: string; indices: number[] }[] {
  const labels = new Map(allFields(side).map(f => [f.key, f]))
  // A PLATE APPEARANCE'S SITUATION READS THE WAY IT IS SAID. "Balls in the count exactly 0 and Strikes
  // in the count exactly 2" is "0-2 count", and the runners, outs and walk-off have the same short
  // names, so a search row states "Home run, 0-2 count" rather than a paragraph. Only the
  // exact forms: a range of counts still reads field by field.
  // A hitter's season cut by a situation (`seasonFromPas`) says it the same way: "Batting average,
  // runner in scoring position".
  const fine = q.per === 'pa' || q.per === 'season'
  const exact = (field: string) => q.conditions.find(c => c.field === field && c.op === 'eq')
  const balls = fine ? exact('balls') : undefined
  const strikes = fine ? exact('scount') : undefined
  const said: Record<string, (v: number) => string> = fine ? {
    on: v => (v === 3 ? 'Bases loaded' : v === 0 ? 'Bases empty' : `${v} on`),
    risp: v => (v === 1 ? 'Runner in scoring position' : 'Nobody in scoring position'),
    paouts: v => `${v} out`,
    walkoff: v => (v === 1 ? 'Walk-off' : 'Not a walk-off'),
    leadoff: v => (v === 1 ? 'Leading off' : 'Not leading off'),
    ahead: v => (v === 1 ? 'Hitter ahead' : 'Hitter not ahead'),
    even: v => (v === 1 ? 'Even count' : 'Not an even count'),
    behind: v => (v === 1 ? 'Hitter behind' : 'Hitter not behind'),
    after10: v => (v === 1 ? 'After 1-0' : 'Not after 1-0'),
    after01: v => (v === 1 ? 'After 0-1' : 'Not after 0-1'),
    tto: v => `${ordinal(v)} time through`,
    afterbb: v => (v === 1 ? 'After a walk' : 'Not after a walk'),
    afterhr: v => (v === 1 ? 'After a home run' : 'Not after a home run'),
    afterh: v => (v === 1 ? 'After a hit' : 'Not after a hit'),
    ph: v => (v === 1 ? 'Pinch hitter' : 'Not a pinch hitter'),
    bunt: v => (v === 1 ? 'Bunt' : 'Not a bunt'),
    ifh: v => (v === 1 ? 'Infield hit' : 'Not an infield hit'),
    gb: v => (v === 1 ? 'Ground ball' : 'Not a ground ball'),
    ld: v => (v === 1 ? 'Line drive' : 'Not a line drive'),
    fb: v => (v === 1 ? 'Fly ball' : 'Not a fly ball'),
    pu: v => (v === 1 ? 'Pop-up' : 'Not a pop-up'),
    pull: v => (v === 1 ? 'Pulled' : 'Not pulled'),
    ctr: v => (v === 1 ? 'Up the middle' : 'Not up the middle'),
    oppo: v => (v === 1 ? 'Opposite field' : 'Not to the opposite field'),
  } : {}
  // Which inning, at either play-log grain: "7th inning", "7th inning or later", "Through the 3rd".
  const innWords: Record<FinderOp, (v: number) => string> = {
    eq: v => `${ordinal(v)} inning`, gte: v => `${ordinal(v)} inning or later`, lte: v => `Through the ${ordinal(v)}`,
  }
  // A team's half-inning says its score the same way: "Took the lead", "Down 2 or more".
  if (q.per === 'inning' && side === 'hitting') said.tooklead = v => (v === 1 ? 'Took the lead' : 'Did not take the lead')
  const pair = balls && strikes ? [q.conditions.indexOf(balls), q.conditions.indexOf(strikes)] : []
  return q.conditions.flatMap((c, i) => {
    const one = (text: string) => [{ text, indices: [i] }]
    if (balls && strikes && (c === balls || c === strikes)) return c === balls ? [{ text: `${balls.value}-${strikes.value} count`, indices: pair }] : []
    if (c.field === 'trail' && q.per === 'inning' && c.op === 'gte') return one(`Down ${c.value} or more`)
    // A run of plays reads as the run: "Back-to-back home runs", "5+ strikeouts in a row".
    if (q.per === 'pa' && c.op === 'gte' && RUN_WORDS[c.field]) return one(RUN_WORDS[c.field](c.value))
    if (c.field === 'inn' && (fine || q.per === 'inning')) return one(innWords[c.op](c.value))
    if (c.field === 'tto' && fine && c.op !== 'eq' && c.value > 1) return one(`${ordinal(c.value)} time through ${c.op === 'gte' ? 'or later' : 'or earlier'}`)
    // A PLATE APPEARANCE IS ONE EVENT, so its yes-or-no fields read as the event: "Walk", not "Walks
    // ≥ 1", which asked a count of something that happens once (Nov 20, 2026).
    const yes = (c.op === 'gte' || c.op === 'eq') && c.value === 1
    const no = (c.op === 'eq' || c.op === 'lte') && c.value === 0
    if (q.per === 'pa' && PA_EVENT_SAID[c.field] && (yes || no)) return one(PA_EVENT_SAID[c.field][yes ? 0 : 1])
    if (q.per === 'pa' && said[c.field] && c.op === 'gte' && c.value === 1) return one(said[c.field](1))
    if (c.op === 'eq' && said[c.field]) return one(said[c.field](c.value))
    const f = labels.get(c.field)
    const op = FINDER_OPS.find(o => o.op === c.op)
    return one(`${f?.label ?? c.field} ${(symbols ? op?.symbol : op?.label) ?? ''} ${displayFinderValue(side, c.field, c.value)}`)
  })
}

/** The query in words, for the line above the results. */
export function describeFinderQuery(side: FinderBoardSide, q: Pick<FinderQuery, 'conditions'> & { per?: FinderPer }): string {
  const parts = describeFinderConditions(side, q).map(p => p.text)
  return parts.length ? parts.join(' and ')
    : q.per === 'season' ? 'every season line' : q.per === 'inning' ? 'every inning'
    : q.per === 'pa' ? 'every plate appearance' : q.per === 'club' ? 'every team game' : 'every game line'
}

/** When the matches happened: "Sep 2" for one night, "Jun 5 to Sep 2" for more, each with its year
 *  once the two ends fall in different seasons. Empty on a season, which has no night. */
export function finderSpanText(span: FinderResult['span']): string {
  if (!span) return ''
  const a = span.first.game_date, b = span.last.game_date
  if (a === b) return shortDate(b)
  const years = a.slice(0, 4) !== b.slice(0, 4)
  const day = (iso: string) => (years ? `${shortDate(iso)}, ${iso.slice(0, 4)}` : shortDate(iso))
  return `${day(a)} to ${day(b)}`
}

/**
 * A Find question's answer in one line, for the search row: "7 times · last Sep 2 · most, Kelsie
 * Whitmore (3)". "Has anyone ever" is answered by the count and the date before the row is opened,
 * and "Never" is an answer too, which a link alone could not give. The leader only when someone did
 * it more than once and somebody else did it too: a tally of ones names nobody in particular, and a
 * tally of one is a player's own question ("Whitmore 2-hit games") naming them back.
 *
 * A RECORD IS ITS TOP NUMBER, not its count. "Most stolen bases in an inning" asks Find for at least
 * one, ranked, and "72 times" is how many innings had a steal, an answer to nothing asked; the record
 * is the first row: "Record 3 · Heights, Aug 5", or "Record 3 · 4 tied". A season's is the leader.
 * Ties are counted over every match, so `result` must be uncapped for a record.
 */
/**
 * The one row `finderAnswerText` names, when it names one: the only match ("Once · Aug 22"), or the
 * record held alone ("Record 3 · Kelsie Whitmore, Aug 3"). That night, or that play, IS the answer,
 * so the search row opens it rather than a board listing one row. Null for a season (a player, not a
 * night), a team's record, a tie, and a streak, whose row is only the game the run ended in.
 */
export function finderAnswerRow<P extends LeaguePlayer, G extends LeagueGame>(
  result: FinderResult<P, G>, query: Pick<FinderQuery, 'per' | 'conditions'>,
): FinderRow<P, G> | null {
  if (query.per === 'season' || result.total === 0 || !result.rows.length) return null
  if (query.conditions.some(c => STREAK_FIELDS.has(c.field))) return null
  if (result.total === 1) return result.rows[0].game ? result.rows[0] : null
  const best = finderRecord(result, query)?.best
  return best?.length === 1 && best[0].game ? best[0] : null
}
/**
 * The record a question asks for, when it asks for one: a single stat at least 1, which is how "most
 * walks in an inning" reaches Find. The search row and its card both read it from here, so the row's
 * "Record 5" and the card under it cannot disagree; the card once listed the 196 innings with a walk.
 * Null for any other question, and for a plate appearance whose top is 1: one PA holds one double, so
 * "Hunters doubles" has no record in it, only every one ("Record 1 · 22 tied" otherwise).
 */
export function finderRecord<R extends FinderRow>(result: { rows: R[] }, query: Pick<FinderQuery, 'per' | 'conditions'>): { field: string; top: number; best: R[] } | null {
  const [only] = query.conditions
  if (query.conditions.length !== 1 || only.op !== 'gte' || only.value !== 1 || !result.rows.length) return null
  const top = result.rows.reduce((m, r) => Math.max(m, r.values[only.field] ?? 0), 0)
  if (query.per === 'pa' && top <= 1) return null
  return { field: only.field, top, best: result.rows.filter(r => (r.values[only.field] ?? 0) === top) }
}

/** A run over games or plays, whose row is where the run ended rather than what it was. */
const STREAK_FIELDS = new Set(['hstreak', 'obstreak', 'hitrow'])

export function finderAnswerText(result: FinderResult, side: FinderBoardSide, query: Pick<FinderQuery, 'per' | 'conditions'>,
  lead: string | null = null): string {
  if (result.total === 0) {
    // NOBODY PAST THE BAR IS NOT "NEVER". A ranking's link carries a plate-appearance bar ("highest
    // average with the bases loaded" needs 10), and with no hitter past it the row read Never, as if
    // the bases had never been loaded: they were, 146 times (search scorecard, Dec 1, 2026).
    const bar = query.conditions.find(c => (c.field === 'pa' || c.field === 'ip' || c.field === 'bf') && c.op === 'gte' && c.value > 1)
    if (bar && query.conditions.length > 1) return `None with ${bar.field === 'ip' ? `${Math.floor(bar.value / 3)}+ IP` : `${bar.value}+ ${bar.field.toUpperCase()}`}`
    return 'Never'
  }
  // ACROSS SEASONS A DATE SAYS ITS YEAR, and a season says which one: "Sep 2" of which year.
  const day = answerDay(result)
  const whose = (r: FinderRow) => (r.season != null ? `${r.name}, ${r.season}` : r.name)
  // A TEAM'S GAMES WITH NOTHING ASKED ARE ITS RECORD: "Hunters at home", "Queens last 10" read "6–4".
  // Every match is counted, so `result` must be uncapped here too.
  if (query.per === 'club' && query.conditions.length === 0) {
    const won = result.rows.filter(r => (r.values.won ?? 0) > 0).length
    return `${won}–${result.rows.length - won}`
  }
  const [only] = query.conditions
  const record = finderRecord(result, query)
  if (record) {
    const first = record.best[0]
    const who = record.best.length > 1 ? `${record.best.length} tied`
      : [whose(first), first.game && day(first.game.game_date)].filter(Boolean).join(', ')
    return `${query.per === 'season' ? 'Leader' : 'Record'} ${displayFinderValue(side, record.field, record.top)} · ${who}`
  }
  if (query.conditions.length === 1 && only.op === 'gte' && only.value === 1 && result.rows.length) return finderCountText(result)
  // A batter's hits in a row are asked as two or more ("consecutive hits"), and the answer is the longest.
  if (query.conditions.length === 1 && only.field === 'hitrow' && only.op === 'gte' && result.rows.length) {
    const top = result.rows[0]
    return `Record ${top.values.hitrow} · ${[top.name, top.game && day(top.game.game_date)].filter(Boolean).join(', ')}`
  }
  // A RANKED SEASON WITH A BAR BESIDE IT ("avg vs lefties" asks avg and at least 10 PA): the first row is
  // the leader, in the order the board ranks it.
  if (query.per === 'season' && only?.op === 'gte' && only.value <= 1 && result.rows.length) {
    const top = result.rows[0]
    return `Leader ${displayFinderValue(side, only.field, top.values[only.field] ?? 0)} · ${whose(top)}`
  }
  // ONE SEASON IS ITS LINE. "Hondras vs RHP" read "1 season · first, Amira Hondras", which said whose
  // season it was and nothing of how it went.
  if (query.per === 'season' && result.total === 1 && result.rows.length === 1 && side !== 'fielding') {
    const v = result.rows[0].values
    // A pitcher's season in a situation has no ERA (`pitchingEraCut`); it is the line held to there.
    const usual: [string, string][] = side === 'pitching'
      ? (v.era != null ? [['era', 'ERA'], ['ip', 'IP'], ['so', 'K']] : [['oops', 'OPS against'], ['bf', 'BF'], ['so', 'K']])
      : [['avg', 'AVG'], ['ops', 'OPS'], ['pa', 'PA']]
    // The figure asked for first ("Lee hr at home" leads with the home runs), then the usual line
    // without it, three in all.
    const asked = lead && v[lead] != null ? finderFields(side, 'season', true).find(f => f.key === lead) : null
    const bits: [string, string][] = asked ? [usual.find(([k]) => k === lead) ?? [lead!, asked.unit] as [string, string], ...usual.filter(([k]) => k !== lead)].slice(0, 3) : usual
    const line = bits.filter(([k]) => v[k] != null).map(([k, unit]) => `${displayFinderValue(side, k, v[k])} ${unit}`)
    if (line.length) return line.join(' · ')
  }
  // A COUNT OF SEASONS, without the first of them: the list under it starts with that name, so the card
  // said the leader twice ("31 seasons · first, Denae Benites", owner's phone, Dec 8, 2026).
  if (query.per === 'season') return `${result.total.toLocaleString()} ${result.total === 1 ? 'season' : 'seasons'}`
  return finderCountText(result)
}

/** "Sep 2", or "Sep 2, 2026" when the matches span more than one season. */
function answerDay(result: FinderResult): (iso: string) => string {
  const span = result.span
  const years = (!!span && span.first.game_date.slice(0, 4) !== span.last.game_date.slice(0, 4)) || result.rows.some(r => r.season != null)
  return iso => (years ? `${shortDate(iso)}, ${iso.slice(0, 4)}` : shortDate(iso))
}

/** "7 times · last Sep 2 · most, Kelsie Whitmore (3)": how often, when last, and who most. */
function finderCountText(result: FinderResult): string {
  const when = result.span ? answerDay(result)(result.span.last.game_date) : ''
  const count = result.total === 1 ? 'Once' : `${result.total.toLocaleString()} times`
  const top = result.tally[0]
  const most = top && top.games > 1 && result.tally.length > 1 && result.tally[1].games !== top.games ? `most, ${top.name} (${top.games})` : ''
  return [count, when && (result.total === 1 ? when : `last ${when}`), most].filter(Boolean).join(' · ')
}
