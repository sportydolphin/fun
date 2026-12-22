// TrackMan in the search box: "fastest pitch", "hardest-hit ball 2026", "longest ball", "Hunters
// fastest pitch", "Whitmore hardest hit", "exit velocity leaders", "Whitmore exit velocity", "Hunters
// hard-hit rate", "fastball velocity", "spin rate leaders". Until Dec 13, 2026 none of these reached
// anything, though the league published every 2026 final's tracking on Dec 8-10.
//
// TWO KINDS OF ANSWER, EACH FROM WHAT ALREADY HOLDS IT:
//   RECORDS  one pitch or one ball, from the Tracked board's lists (`aggregateTracking`), which the
//            server keeps as each season's top 12 of each kind of game. A team's or a player's best is
//            that list filtered: anything faster than their best in the list would be in it too, so
//            what the filter finds is their true best, and an empty filter answers nothing rather
//            than a lesser pitch. A player off the list still has a top speed and a hardest-hit ball
//            in their stored season (`maxVelo`, `maxExit`), without the game.
//   HOME RUNS "longest home run", "Hunters longest homer", "Whitmore longest HR": the longest ball
//            that was a home run. The board's lists carry no play result, so these come from
//            `wpbl_tracked_balls`, where the tracked-seasons job tied each ball to its play
//            (wpbl_pitch_links) and its batter's team to the box-score line: the season's top few by
//            an index, never every pitch. "Longest ball" still means any fair ball.
//   ONE BALL "lowest-xBA hit", "highest-xBA out", "hardest-hit out", "shortest home run",
//            "lowest-xBA home run", "highest launch angle home run": the same stored balls, ranked by
//            the reading the record names (`BALL`), the batter's or the pitcher's side alike. There is
//            no "softest hit": the slowest readings on hits are chops read at -40 to -65 degrees that
//            went under 10 feet, the bounce rather than the bat (checked Dec 16, 2026).
//   ALLOWED  "hardest-hit ball off Sato", "longest home run allowed by the Hunters", "hardest-hit
//            home run": the same stored balls, which carry the pitcher and the team in the field since
//            Dec 15, 2026, so the pitcher's side reads a few rows by an index too. The board's lists
//            name no pitcher. A pitch has no "allowed" side, so "fastest pitch to Kladko" is not one.
//   LEADERS  "max exit velocity leaders", "max velo leaders": one row a player, from the stored
//            season's max, where the record would list one hitter's three hardest balls.
//   SEASONS  a player's or a team's season, from `wpbl_tracked_seasons`, ranked by the board's own
//            gates, so a row names what the Tracked view's first row shows. Shown only while current.
//            Every stored figure a reader can see answers ("xwOBA leaders", "Whitmore barrel rate",
//            "lowest xERA", "pop time"), from one list (`SEASON`). Until Dec 14, 2026 only four did,
//            out of the forty the stored seasons hold. Three stay out on purpose: whiff%, K% and BB%
//            are the Pitches board's and the stat boards' (searchPitchRates.ts), from the play log,
//            and a second figure beside theirs would disagree with it; outs above average is stored
//            but never shown (trackedSeasonRow.ts says why). A figure that ranks nobody (`ranked:
//            false`) answers for a named player or team, never as a leaders list: a list would rank
//            luck, the reason it carries no rank.
//
// REGULAR SEASON unless the question names the playoffs, the rule every record here follows.

import { fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblTrackedBoard, fetchWpblTrackingBoard } from './api'
import { fetchWpblTopBalls, type BallKind, type BallOwners } from './api/trackedBalls'
import { fetchWpblPitchPlaces } from './api/tracking'
import { requestPlay } from './entryUrl'
import { aggregateTracking, type BattedBall, type PitchHit } from './tracking'
import type { TrackedBallRow } from './derive/trackedBalls'
import { countsInStandings, currentSeason, inSeason, type SeasonScope } from './season'
import { STATS_PATH } from './stats/address'
import { wpblGamePath, wpblPlayerPath } from './routes'
import { rosterMatches } from './searchMoreAnswers'
import { wpblPitchTypeAnswers, WITH_POST } from './searchPitchTypes'
import { takeOwners } from './searchMore'
import { WPBL_FINDER_CLUBS } from './finderLink'
import { fmtDistance, fmtSpeed, distanceUnit, speedUnit } from '../lib/units'
import { ordinal } from '../lib/format'
import type { UnitSystem } from '../UnitsContext'
import type { AnswerGroup, PlayAnswer } from '../mlb/state/SearchBridgeContext'
import { ERA_BASIS_CANONICAL, fmtRate, scaleToBasis, type EraBasis } from './stats'
import { TEAM_ROLE, TRACKED_STATS, type TrackedRole, type TrackedStat, type TrackedStatDef } from './derive/trackedSeasonRow'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

type RecordStat = 'pitch' | 'exit' | 'distance' | 'homeRun' | 'homeRunExit'
  | 'xbaHit' | 'xbaOut' | 'exitOut' | 'shortHomeRun' | 'xbaHomeRun' | 'launchHomeRunHigh' | 'launchHomeRunLow'
/** Which end of a season figure a question asks for: the good end unless it names one. */
export type Order = 'best' | 'worst' | 'high' | 'low'

export type TrackingAsk =
  | { kind: 'record'; stat: RecordStat; teamId?: string; season: number | null; who?: string; post: boolean; all?: true; allowed?: true }
  | { kind: 'average'; stat: string; teams: boolean; order: Order; teamId?: string; season: number | null; who?: string; post: boolean; all?: true }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]s?(?=\s|$)/g, '').replace(/\s+/g, ' ').trim()
const VELO = String.raw`velo(?:city|cities)?`

const W = (body: string) => new RegExp(String.raw`(?<![a-z])(?:${body})(?![a-z])`)
const RATE = String.raw`\s*(?:rates?|%|pct|percentage)`

/** A season figure the box answers: the stat a stored row holds, the side it is on, the Players
 *  table's column that sorts it (none: the Tracked view has no column for it, so each row opens the
 *  player), and the words that ask for it. A stat on both sides is listed twice with the same words;
 *  `PITCHER` decides between them. */
interface SeasonDef { id: string; stored: string; side: TrackedRole; col?: string; words: RegExp }
const SEASON: readonly SeasonDef[] = [
  // Each before what its words contain: "expected catch" before catch%, "zone contact" before zone%.
  { id: 'hardHitPct', stored: 'hardHit', side: 'hitting', col: 'hardHitPct', words: W(String.raw`hard[\s-]*hit(?:${RATE})?`) },
  { id: 'ev', stored: 'exit', side: 'hitting', col: 'ev', words: W(String.raw`exit\s+(?:${VELO}|speeds?)|ev\s+leaders?|avg\s+ev|average\s+ev`) },
  { id: 'fbVelo', stored: 'fbVelo', side: 'pitching', col: 'fbVelo',
    words: W(String.raw`(?:fastball|fb)\s+(?:${VELO}|speeds?)|(?:pitch(?:ing)?\s+)?${VELO}|hardest\s+throw(?:ers?|ing)|throws?\s+(?:the\s+)?hardest`) },
  { id: 'spin', stored: 'spin', side: 'pitching', col: 'spin', words: W(String.raw`spin(?:\s+rates?)?|rpm`) },
  { id: 'xwoba', stored: 'xwoba', side: 'hitting', col: 'xwoba', words: W(String.raw`x[\s-]?woba|expected\s+woba`) },
  { id: 'xwobaAgainst', stored: 'xwoba', side: 'pitching', col: 'xwoba', words: W(String.raw`x[\s-]?woba|expected\s+woba`) },
  { id: 'xslg', stored: 'xslg', side: 'hitting', col: 'xslg', words: W(String.raw`x[\s-]?slg|expected\s+slug(?:ging)?(?:\s+percentage)?`) },
  { id: 'xslgAgainst', stored: 'xslg', side: 'pitching', col: 'xslg', words: W(String.raw`x[\s-]?slg|expected\s+slug(?:ging)?(?:\s+percentage)?`) },
  { id: 'xba', stored: 'xba', side: 'hitting', col: 'xba', words: W(String.raw`xba|expected\s+(?:batting\s+)?(?:average|avg|ba)`) },
  { id: 'xbaAgainst', stored: 'xba', side: 'pitching', col: 'xba', words: W(String.raw`xba|expected\s+(?:batting\s+)?(?:average|avg|ba)`) },
  { id: 'xera', stored: 'xera', side: 'pitching', words: W(String.raw`x[\s-]?era|expected\s+era`) },
  { id: 'barrel', stored: 'barrel', side: 'hitting', words: W(String.raw`barrels?(?:${RATE})?`) },
  { id: 'sweetSpot', stored: 'sweetSpot', side: 'hitting', words: W(String.raw`sweet[\s-]?spot(?:${RATE})?`) },
  { id: 'zoneContact', stored: 'zoneContact', side: 'hitting', col: 'zContactPct', words: W(String.raw`z[\s-]?contact(?:${RATE})?|zone\s+contact(?:${RATE})?`) },
  { id: 'chase', stored: 'chase', side: 'hitting', col: 'chasePct', words: W(String.raw`chase(?:${RATE})?|o[\s-]?swing(?:${RATE})?`) },
  { id: 'chaseInduced', stored: 'chase', side: 'pitching', col: 'chasePct', words: W(String.raw`chase(?:${RATE})?|o[\s-]?swing(?:${RATE})?`) },
  { id: 'zone', stored: 'zone', side: 'pitching', col: 'zonePct', words: W(String.raw`zone${RATE}|in[\s-]zone${RATE}|pitches\s+in\s+the\s+zone`) },
  { id: 'xWhiff', stored: 'xWhiff', side: 'pitching', col: 'xWhiffPct', words: W(String.raw`x[\s-]?whiff(?:${RATE})?|expected\s+whiff(?:${RATE})?`) },
  { id: 'extension', stored: 'extension', side: 'pitching', words: W(String.raw`(?:release\s+)?extension`) },
  { id: 'batRuns', stored: 'batRuns', side: 'hitting', words: W(String.raw`batting\s+run\s+values?`) },
  { id: 'bsrRuns', stored: 'bsrRuns', side: 'hitting', words: W(String.raw`base[\s-]?running\s+run\s+values?`) },
  { id: 'fbRuns', stored: 'fbRuns', side: 'pitching', words: W(String.raw`fastball\s+run\s+values?`) },
  { id: 'brRuns', stored: 'brRuns', side: 'pitching', words: W(String.raw`breaking(?:\s+balls?)?\s+run\s+values?`) },
  { id: 'osRuns', stored: 'osRuns', side: 'pitching', words: W(String.raw`off[\s-]?speed\s+run\s+values?`) },
  { id: 'pitRuns', stored: 'pitRuns', side: 'pitching', words: W(String.raw`pitching\s+run\s+values?`) },
  { id: 'fldRuns', stored: 'fldRuns', side: 'fielding', words: W(String.raw`fielding\s+run\s+values?`) },
  { id: 'xCatchPct', stored: 'xCatchPct', side: 'fielding', col: 'xCatchPct', words: W(String.raw`x[\s-]?catch(?:${RATE})?|expected\s+catch(?:${RATE})?`) },
  { id: 'catchPct', stored: 'catchPct', side: 'fielding', col: 'catchPct', words: W(String.raw`(?:outfield\s+)?catch${RATE}`) },
  { id: 'pop', stored: 'pop', side: 'fielding', col: 'pop', words: W(String.raw`pop[\s-]?times?`) },
  { id: 'exchange', stored: 'exchange', side: 'fielding', col: 'exchange', words: W(String.raw`exchange(?:\s+times?)?`) },
  // One per player, so no words of their own: a record question that asks for leaders becomes these
  // ("max exit velocity leaders"), since three balls can be one hitter's.
  { id: 'maxExit', stored: 'maxExit', side: 'hitting', col: 'maxEv', words: /(?!)/ },
  { id: 'maxVelo', stored: 'maxVelo', side: 'pitching', col: 'maxVelo', words: /(?!)/ },
]
const SEASON_BY_ID = new Map(SEASON.map(d => [d.id, d]))
/** The stored stat's definition: its label, its good end, how it prints and whether it ranks. */
const defOf = (d: SeasonDef): TrackedStatDef => TRACKED_STATS.find(s => s.role === d.side && s.key === d.stored)!

/** Words that put a stat both sides have on the pitcher's: "xwOBA against", "pitchers' chase rate". */
const PITCHER = /(?<![a-z])(?:against|allowed|pitchers?|pitching|opponents?|opp|induced)(?![a-z])/
const ORDER: { re: RegExp; order: Order }[] = [
  { re: /(?<![a-z])(?:worst|bottom|slowest)(?![a-z])/, order: 'worst' },
  { re: /(?<![a-z])(?:lowest|least|fewest|smallest|shortest)(?![a-z])/, order: 'low' },
  { re: /(?<![a-z])(?:highest|most|biggest|longest|largest)(?![a-z])/, order: 'high' },
]

const HR = String.raw`(?:home[\s-]*runs?|homers?|hrs?)`
const XBA = String.raw`(?:xba|expected\s+(?:batting\s+)?(?:average|avg|ba))`
const HIT = String.raw`(?:base\s+)?hits?`
const OUT = String.raw`outs?`
const LAUNCH = String.raw`launch(?:\s+angles?)?`
const R = (body: string) => new RegExp(String.raw`(?<![a-z])(?:${body})(?![a-z])`)

// Records first: "hardest-hit ball" is not the hard-hit rate, and "max exit velocity" not the average.
const WORDS: { re: RegExp; ask: { kind: 'record'; stat: RecordStat } | { kind: 'average'; stat: string } }[] = [
  // One ball by its expectation or its result, from the stored balls. Each names the kind of ball
  // ("hit", "out", "home run"), which keeps it apart from the season figure with the same stat:
  // "lowest xBA" is a hitter's season, "lowest-xBA hit" one ball. Before the hardest-hit ball and
  // the longest home run, whose words "hardest-hit out" and "shortest home run" do not reach but
  // "lowest xBA home run" would otherwise leave as a name.
  { re: R(String.raw`(?:lowest|smallest)[\s-]+${XBA}\s+${HR}|${HR}\s+with\s+the\s+lowest\s+${XBA}|(?:luckiest|cheapest)\s+${HR}`),
    ask: { kind: 'record', stat: 'xbaHomeRun' } },
  { re: R(String.raw`(?:lowest|smallest)[\s-]+${XBA}\s+${HIT}|${HIT}\s+with\s+the\s+lowest\s+${XBA}|luckiest\s+${HIT}`),
    ask: { kind: 'record', stat: 'xbaHit' } },
  { re: R(String.raw`(?:highest|biggest)[\s-]+${XBA}\s+${OUT}|${OUT}\s+with\s+the\s+highest\s+${XBA}|unluckiest\s+${OUT}`),
    ask: { kind: 'record', stat: 'xbaOut' } },
  { re: R(String.raw`hardest(?:[\s-]+hit)?\s+${OUT}|(?:max(?:imum)?|top|highest|fastest)\s+exit\s+(?:${VELO}|speeds?)\s+(?:on\s+an?\s+)?${OUT}`),
    ask: { kind: 'record', stat: 'exitOut' } },
  { re: R(String.raw`shortest\s+${HR}`), ask: { kind: 'record', stat: 'shortHomeRun' } },
  { re: R(String.raw`(?:highest|steepest)[\s-]+${LAUNCH}\s+${HR}`), ask: { kind: 'record', stat: 'launchHomeRunHigh' } },
  { re: R(String.raw`(?:lowest|flattest)[\s-]+${LAUNCH}\s+${HR}`), ask: { kind: 'record', stat: 'launchHomeRunLow' } },
  { re: new RegExp(String.raw`(?<![a-z])(?:(?:fastest|hardest|quickest)\s+(?:pitch(?:es)?|throws?)|(?:max(?:imum)?|top|highest|fastest)\s+(?:pitch\s+)?(?:${VELO}|speeds?)|pitch\s+speed\s+records?)(?![a-z])`),
    ask: { kind: 'record', stat: 'pitch' } },
  // Before the hardest-hit ball, whose words it starts with.
  { re: new RegExp(String.raw`(?<![a-z])(?:hardest[\s-]+hit\s+(?:home[\s-]*runs?|homers?|hrs?)|(?:max(?:imum)?|top|highest|fastest)\s+exit\s+(?:${VELO}|speeds?)\s+(?:on\s+an?\s+)?(?:home[\s-]*runs?|homers?|hrs?))(?![a-z])`),
    ask: { kind: 'record', stat: 'homeRunExit' } },
  { re: new RegExp(String.raw`(?<![a-z])(?:hardest[\s-]+hit(?:\s+balls?)?|hardest\s+(?:hits?|balls?)|(?:max(?:imum)?|top|highest|fastest)\s+exit\s+(?:${VELO}|speeds?)|max\s+ev)(?![a-z])`),
    ask: { kind: 'record', stat: 'exit' } },
  // Before the longest ball: "longest home run" is a home run, not any ball.
  { re: /(?<![a-z])(?:longest|farthest|furthest|deepest)\s+(?:home[\s-]*runs?|homers?|hrs?)(?![a-z])/,
    ask: { kind: 'record', stat: 'homeRun' } },
  { re: /(?<![a-z])(?:(?:longest|farthest|furthest)\s+(?:batted\s+balls?|fly\s*balls?|balls?|hits?|drives?)|(?:longest|farthest|furthest|max(?:imum)?)\s+(?:projected\s+)?distance)(?![a-z])/,
    ask: { kind: 'record', stat: 'distance' } },
  // Then every season figure, a stat on both sides once: `PITCHER` picks the side.
  ...SEASON.filter(d => !d.id.endsWith('Against') && d.id !== 'chaseInduced').map(d => ({ re: d.words, ask: { kind: 'average' as const, stat: d.id } })),
]

/** Words a question can carry around its own without naming anyone. */
const FILLER = /^(?:leaders?|leaderboards?|best|top|highest|most|who|whos|has|had|have|is|was|were|the|ball|balls|pitch|pitches|average|avg|mean|rate|records?|list|ranking|rankings|rank|ranked|players?|hitters?|batters?|pitchers?|regular|season|playoffs?|postseason|post|mph|what|which|on|at|to|did|does|do|throw|threw|thrown|hit|wpbl|in|of|by|lowest|least|fewest|smallest|shortest|biggest|largest|longest|worst|bottom|slowest|fastest|quickest|against|allowed|pitching|opponents?|opp|induced|fielders?|catchers?|outfielders?|value|stat|stats)$/
const POST = /(?<![a-z])(?:playoffs?|postseason|post[\s-]season)(?![a-z])/
const TEAMS = /(?<![a-z])teams?(?![a-z])/
/** A run of games ("longest home run streak") is Find's, whatever record words it shares. */
const STREAK = /(?<![a-z])streaks?(?![a-z])/
/** A ball from the pitcher's side: "hardest-hit ball off Sato", "longest home run allowed by the Hunters". */
const ALLOWED = /(?<![a-z])(?:off(?:\s+of)?|allowed(?:\s+by)?|against|given\s+up(?:\s+by)?|surrendered(?:\s+by)?|served\s+up(?:\s+by)?)(?![a-z])/
/** A record asked as a list of players: one row each, from the stored season's max. */
const LEADERS = /(?<![a-z])(?:leaders?|leaderboards?)(?![a-z])/

/** The pitcher's twin of a stat both sides have, when the words put it on the pitcher. */
const sideOf = (id: string, t: string) => {
  if (!PITCHER.test(t)) return id
  const def = SEASON_BY_ID.get(id)!
  return SEASON.find(d => d.side === 'pitching' && d.stored === def.stored && d.words.source === def.words.source)?.id ?? id
}

/** The question, or null for text that is not one of these. Words left over are a player's name. */
export function parseTrackingAsk(text: string): TrackingAsk | null {
  const t = fold(text.replace(/\?\s*$/, ''))
  if (STREAK.test(t)) return null
  for (const { re, ask } of WORDS) {
    if (!re.test(t)) continue
    // "incl playoffs" is every game, and holds the playoffs' own word, so it is read first.
    const all = WITH_POST.test(t)
    const post = !all && POST.test(t)
    const teams = ask.kind === 'average' && TEAMS.test(t)
    // A pitch has no pitcher's side to ask from, so only a ball reads "off" or "allowed".
    const allowed = ask.kind === 'record' && ask.stat !== 'pitch' && ALLOWED.test(t)
    const rest = t.replace(re, ' ').replace(WITH_POST, ' ').replace(POST, ' ').replace(TEAMS, ' ')
    const owners = takeOwners(allowed ? rest.replace(ALLOWED, ' ') : rest, WPBL_FINDER_CLUBS)
    if (!owners || owners.oppId) return null
    const words = owners.words.filter(w => !FILLER.test(w))
    // A name beside a team is two subjects; "Hunters" alone or a name alone is one.
    if (words.length && owners.teamId) return null
    const who = words.length ? words.join(' ') : undefined
    const base = { ...(owners.teamId ? { teamId: owners.teamId } : {}), season: owners.season, ...(who ? { who } : {}), post, ...(all ? { all: true as const } : {}) }
    if (ask.kind === 'record') {
      if (!allowed && !who && !owners.teamId && LEADERS.test(t) && (ask.stat === 'pitch' || ask.stat === 'exit')) {
        return { kind: 'average', stat: ask.stat === 'pitch' ? 'maxVelo' : 'maxExit', teams: false, order: 'best', ...base }
      }
      return { kind: 'record', stat: ask.stat, ...base, ...(allowed ? { allowed: true as const } : {}) }
    }
    const order = ORDER.find(o => o.re.test(t))?.order ?? 'best'
    return { kind: 'average', stat: sideOf(ask.stat, t), teams, order, ...base }
  }
  return null
}

export interface TrackingContext { games: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[]; units: UnitSystem; eraBasis?: EraBasis }

const noop = () => {}
const day = (iso: string | null) => (iso
  ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null)

const RECORD_LABEL: Record<RecordStat, { one: string; many: string }> = {
  pitch: { one: 'Fastest pitch', many: 'Fastest pitches' },
  exit: { one: 'Hardest-hit ball', many: 'Hardest-hit balls' },
  distance: { one: 'Longest ball', many: 'Longest balls' },
  homeRun: { one: 'Longest home run', many: 'Longest home runs' },
  homeRunExit: { one: 'Hardest-hit home run', many: 'Hardest-hit home runs' },
  xbaHit: { one: 'Lowest-xBA hit', many: 'Lowest-xBA hits' },
  xbaOut: { one: 'Highest-xBA out', many: 'Highest-xBA outs' },
  exitOut: { one: 'Hardest-hit out', many: 'Hardest-hit outs' },
  shortHomeRun: { one: 'Shortest home run', many: 'Shortest home runs' },
  xbaHomeRun: { one: 'Lowest-xBA home run', many: 'Lowest-xBA home runs' },
  launchHomeRunHigh: { one: 'Highest launch angle home run', many: 'Highest launch angle home runs' },
  launchHomeRunLow: { one: 'Lowest launch angle home run', many: 'Lowest launch angle home runs' },
}

/** How a record reads the stored balls: the reading it ranks, which end, and which balls count.
 *  `pitch` is absent: a pitch is not a ball in play. `exit` and `distance` come from the Tracked
 *  board's lists unless asked from the pitcher's side (recordRows). */
const BALL: Record<Exclude<RecordStat, 'pitch'>, { by: 'distance' | 'exit' | 'xba' | 'launch'; ascending?: true; kind?: BallKind }> = {
  exit: { by: 'exit' },
  distance: { by: 'distance' },
  homeRun: { by: 'distance', kind: 'hr' },
  homeRunExit: { by: 'exit', kind: 'hr' },
  xbaHit: { by: 'xba', ascending: true, kind: 'hit' },
  xbaOut: { by: 'xba', kind: 'out' },
  exitOut: { by: 'exit', kind: 'out' },
  shortHomeRun: { by: 'distance', ascending: true, kind: 'hr' },
  xbaHomeRun: { by: 'xba', ascending: true, kind: 'hr' },
  launchHomeRunHigh: { by: 'launch', kind: 'hr' },
  launchHomeRunLow: { by: 'launch', ascending: true, kind: 'hr' },
}
/** The records the Tracked board's lists hold; every other ball record reads the stored balls. */
const BOARD_RECORDS = new Set<RecordStat>(['pitch', 'exit', 'distance'])

/** The answer groups for `text`, or none. Reads nothing for text that is not one of these. */
export async function wpblTrackingAnswers(text: string, ctx: TrackingContext): Promise<AnswerGroup[]> {
  // A pitch type first (searchPitchTypes.ts): "slider spin" is a slider's, where the season figures
  // below would read spin with "slider" left over as a name and find nobody.
  const typed = await wpblPitchTypeAnswers(text, ctx)
  if (typed.length) return typed
  const ask = parseTrackingAsk(text)
  if (!ask) return []
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const scope: SeasonScope = ask.all ? 'all' : ask.post ? 'postseason' : 'regular'
  const who = ask.who ? rosterMatches(ask.who, ctx.players) : null
  if (who && who.length === 0) return []
  const rows = ask.kind === 'record'
    ? await recordRows(ask, season, scope, who, ctx)
    : await averageRows(ask, season, scope, who, ctx)
  if (!rows.length) return []
  const label = ask.kind === 'record'
    ? `${RECORD_LABEL[ask.stat][rows.length === 1 ? 'one' : 'many']}${ask.allowed ? ' allowed' : ''}`
    : defOf(SEASON_BY_ID.get(ask.stat)!).label
  return [{ label, icon: 'tracked', rows, whole: true }]
}

const speed = (mph: number, u: UnitSystem) => `${fmtSpeed(mph, u)} ${speedUnit(u)}`

async function recordRows(
  ask: Extract<TrackingAsk, { kind: 'record' }>, season: number, scope: SeasonScope, who: WpblPlayer[] | null, ctx: TrackingContext,
): Promise<PlayAnswer[]> {
  // From the stored balls: home runs (the board's lists carry no result) and anything asked from the
  // pitcher's side (the lists carry no pitcher).
  if (!BOARD_RECORDS.has(ask.stat) || ask.allowed) return ballRows(ask, season, who, ctx)
  const [track, lines, players] = await Promise.all([fetchWpblTrackingBoard(season), fetchWpblAllLines(), fetchWpblAllPlayers()])
  const cut = <T extends { game_id: string }>(r: T[]) => inSeason(r, ctx.games, season)
  const board = aggregateTracking(
    { games: cut(track.games), pitchers: cut(track.pitchers), batters: cut(track.batters), highlights: cut(track.highlights) },
    players, cut(lines.pitching), ctx.games, scope)
  // The team a pitch or a ball was for is the box-score line's for that game, never the roster's now.
  const teamAt = new Map<string, string>()
  for (const l of [...lines.batting, ...lines.pitching]) if (l.team_id) teamAt.set(`${l.player_id}|${l.game_id}`, l.team_id)
  const gameById = new Map(ctx.games.map(g => [g.id, g]))
  const ids = who ? new Set(who.map(p => p.id)) : null
  type Event = PitchHit | BattedBall
  const list: Event[] = ask.stat === 'pitch' ? board.fastestPitches : ask.stat === 'exit' ? board.hardestHits : board.longestHits
  const mine = list.filter(e => {
    if (ids && !(e.player && ids.has(e.player.id))) return false
    if (ask.teamId && !(e.player && teamAt.get(`${e.player.id}|${e.gameId}`) === ask.teamId)) return false
    return true
  })
  const figure = (e: Event) => ('velo' in e
    ? `${speed(e.velo, ctx.units)}${e.pitchType ? ` ${e.pitchType.toLowerCase()}` : ''}`
    : ask.stat === 'exit' ? speed(e.exit ?? 0, ctx.units) : `${fmtDistance(e.distance ?? 0, ctx.units)} ${distanceUnit(ctx.units)}`)
  const shown = mine.slice(0, who ? 1 : 3)
  // The play each pitch or ball belongs to, so a row opens on the at-bat rather than the game's Recap.
  // A pitch the linker could not place opens the game.
  const places = await fetchWpblPitchPlaces(shown.map(e => e.activityId))
  const rows = shown.map((e, i): PlayAnswer => {
    const g = gameById.get(e.gameId)
    const at = places.get(e.activityId)
    return {
      key: `tracking-${ask.stat}-${e.gameId}-${i}`,
      title: figure(e),
      detail: [e.name, day(g?.game_date ?? null), ask.post || (ask.all && g && !countsInStandings(g)) ? 'Playoffs' : null].filter(Boolean).join(' · '),
      ...(g ? toPlay(g, at?.game_id === g.id ? at.play_sequence : null, ctx) : { href: `${STATS_PATH}?board=tracked`, open: noop }),
    }
  })
  // A team with nothing in the league's top 12 of a game: its hardest or longest ball is a row by an
  // index, and its fastest pitch is the most any of its stored season holds. "Highest exit velo
  // hunters" and "Firebells fastest pitch" offered nothing until Dec 21, 2026.
  if (!rows.length && ask.teamId && !who) {
    return ask.stat === 'pitch' ? teamTopVelo(ask.teamId, season, scope, ctx) : ballRows(ask, season, who, ctx)
  }
  if (rows.length || !who || ask.stat === 'distance') return rows
  // Off the list: the player's top speed or hardest ball from the stored season, without its game.
  const read = await fetchWpblTrackedBoard(season, scope)
  if (!read.current) return []
  const role = ask.stat === 'pitch' ? 'pitching' : 'hitting'
  const key = ask.stat === 'pitch' ? 'maxVelo' : 'maxExit'
  return who.flatMap(p => {
    const s = read.rows.find(r => r.role === role && r.player_id === p.id)?.stats.find(x => x.key === key)
    return s ? [{ key: `tracking-${ask.stat}-${p.id}`, title: speed(s.value, ctx.units), detail: `${p.name} · ${season}`, href: wpblPlayerPath(p, ctx.players), open: noop }] : []
  }).slice(0, 1)
}

/** A team's fastest pitch from its stored season, with the pitcher when exactly one holds that speed.
 *  The stored season keeps no game, so the row opens the Teams table. */
async function teamTopVelo(teamId: string, season: number, scope: SeasonScope, ctx: TrackingContext): Promise<PlayAnswer[]> {
  const read = await fetchWpblTrackedBoard(season, scope)
  const team = ctx.teams.find(t => t.id === teamId)
  if (!read.current || !team) return []
  const max = (r: { stats: TrackedStat[] }) => r.stats.find(x => x.key === 'maxVelo')?.value
  const top = read.rows.find(r => r.role === TEAM_ROLE.pitching && r.player_id === teamId)
  const v = top && max(top)
  if (v == null) return []
  const ids = read.rows.filter(r => r.role === 'pitching' && max(r) === v).map(r => r.player_id)
  const pitcher = ids.length === 1 ? ctx.players.find(p => p.id === ids[0]) : undefined
  return [{
    key: `tracking-pitch-team-${teamId}`, title: speed(v, ctx.units), detail: [pitcher?.name, team.name, String(season)].filter(Boolean).join(' · '),
    href: `${STATS_PATH}?board=teams&side=pitching&sort=maxVelo&dir=desc&season=${season}`, open: noop,
  }]
}

const SPEEDS = new Set(['exit', 'maxExit', 'fbVelo', 'maxVelo'])
const FT_TO_M = 0.3048

/** A stored figure as the player page's percentile panel prints it (player/Tracked.tsx), with the
 *  reader's units on a speed or a length and their ERA basis on xERA. */
function figure(def: TrackedStatDef, v: number, ctx: TrackingContext): string {
  if (SPEEDS.has(def.key)) return speed(v, ctx.units)
  if (def.percent) return `${(100 * v).toFixed(def.places)}%`
  if (def.eraBasis) return (scaleToBasis(v, ctx.eraBasis ?? ERA_BASIS_CANONICAL) ?? v).toFixed(def.places)
  if (def.places === 3) return fmtRate(v)
  if (def.key === 'spin') return `${Math.round(v).toLocaleString('en-US')} rpm`
  if (def.key === 'extension') return ctx.units === 'metric' ? `${(v * FT_TO_M).toFixed(2)} m` : `${v.toFixed(1)} ft`
  if (def.key === 'pop' || def.key === 'exchange') return `${v.toFixed(2)} s`
  const text = Math.abs(v).toFixed(def.places)
  return def.signed && v > 0 ? `+${text}` : v < 0 ? `\u2212${text}` : text
}

/** Everyone with a box-score line for the team in the season: the line's team, never the roster's now. */
async function seasonRoster(teamId: string, season: number, ctx: TrackingContext): Promise<Set<string>> {
  const lines = await fetchWpblAllLines()
  return new Set(inSeason([...lines.batting, ...lines.pitching], ctx.games, season).filter(l => l.team_id === teamId).map(l => l.player_id))
}

async function averageRows(
  ask: Extract<TrackingAsk, { kind: 'average' }>, season: number, scope: SeasonScope, who: WpblPlayer[] | null, ctx: TrackingContext,
): Promise<PlayAnswer[]> {
  const read = await fetchWpblTrackedBoard(season, scope)
  if (!read.current) return []
  const want = SEASON_BY_ID.get(ask.stat)!
  const def = defOf(want)
  const stat = (role: string, id: string): TrackedStat | null =>
    read.rows.find(r => r.role === role && r.player_id === id)?.stats.find(x => x.key === want.stored) ?? null
  // Which way the list runs: the good end unless the words name one.
  const high = ask.order === 'high' || (ask.order === 'best' && def.better === 'high') || (ask.order === 'worst' && def.better === 'low')
  const byValue = (a: TrackedStat, b: TrackedStat) => (high ? b.value - a.value : a.value - b.value)
  const games = ask.all ? '&games=all' : ask.post ? '&games=post' : ''
  const seasonParam = ask.season != null ? `&season=${season}` : ''
  const board = (b: 'players' | 'teams') => (want.col
    ? `${STATS_PATH}?board=${b}&side=${want.side}&sort=${want.col}&dir=${high ? 'desc' : 'asc'}${games}${seasonParam}`
    : `${STATS_PATH}?board=${b}&side=${want.side}${games}${seasonParam}`)
  const tail = (s: TrackedStat) => [s.rank != null ? `${ordinal(s.rank)} of ${s.of}` : null, `${s.n} ${def.unit}`, String(season), ask.all ? 'Incl. playoffs' : null].filter(Boolean).join(' · ')
  const detail = (s: TrackedStat) => `${figure(def, s.value, ctx)} · ${tail(s)}`

  // No team row is stored for the field, so a team's catchers or outfielders are ranked instead: the
  // players with a box-score line for the team that season ("fastest pop time hunters").
  const fielders = want.side === 'fielding' && ask.teamId ? await seasonRoster(ask.teamId, season, ctx) : null
  if (!fielders && (ask.teamId || ask.teams)) {
    if (want.side === 'fielding') return []
    const teamRole = TEAM_ROLE[want.side]
    const teams = ctx.teams.filter(t => !ask.teamId || t.id === ask.teamId)
    return teams.flatMap(t => { const s = stat(teamRole, t.id); return s ? [{ t, s }] : [] })
      .sort((a, b) => byValue(a.s, b.s))
      .map(({ t, s }) => ({ key: `tracking-${ask.stat}-${t.id}`, title: t.name, detail: detail(s), href: board('teams'), open: noop }))
  }
  if (who) {
    return who.flatMap(p => {
      const s = stat(want.side, p.id)
      return s ? [{ key: `tracking-${ask.stat}-${p.id}`, title: p.name, detail: detail(s), href: wpblPlayerPath(p, ctx.players), open: noop }] : []
    })
  }
  // A leaders list ranks only the qualified, and only a figure that ranks anyone at all.
  if (def.ranked === false) return []
  const byId = new Map(ctx.players.map(p => [p.id, p]))
  return read.rows
    .filter(r => r.role === want.side && (!fielders || fielders.has(r.player_id)))
    .flatMap(r => { const s = r.stats.find(x => x.key === want.stored); const p = byId.get(r.player_id); return s?.rank != null && p ? [{ p, s }] : [] })
    .sort((a, b) => byValue(a.s, b.s))
    .slice(0, 3)
    // No column for it on the Players table: each row opens the player, whose panel shows it.
    .map(({ p, s }) => ({ key: `tracking-${ask.stat}-${p.id}`, title: p.name, detail: detail(s),
      href: want.col ? `${board('players')}${fielders ? `&team=${ask.teamId!.toLowerCase()}` : ''}` : wpblPlayerPath(p, ctx.players), open: noop }))
}

/** A season's top stored balls by the record's reading (`BALL`): the longest, the hardest-hit, the
 *  lowest-xBA hit, for a batter or a team at the plate or, with `allowed`, a pitcher or a team in the
 *  field. Empty while the stored rows are not current. */
async function ballRows(
  ask: Extract<TrackingAsk, { kind: 'record' }>, season: number, who: WpblPlayer[] | null, ctx: TrackingContext,
): Promise<PlayAnswer[]> {
  if (ask.stat === 'pitch') return []
  const { by, ascending, kind } = BALL[ask.stat]
  const ids = who?.map(p => p.id)
  const owners: BallOwners = ask.allowed
    ? { ...(ask.teamId ? { pitchingTeamId: ask.teamId } : {}), ...(ids ? { pitcherIds: ids } : {}) }
    : { ...(ask.teamId ? { teamId: ask.teamId } : {}), ...(ids ? { batterIds: ids } : {}) }
  const balls = await fetchWpblTopBalls(season, ask.all ? null : ask.post, by, { ...owners, ...(kind ? { kind } : {}), ...(ascending ? { ascending } : {}) },
    who && !ask.allowed ? 1 : 3)
  const gameById = new Map(ctx.games.map(g => [g.id, g]))
  const byId = new Map(ctx.players.map(p => [p.id, p]))
  const dist = (ft: number) => `${fmtDistance(ft, ctx.units)} ${distanceUnit(ctx.units)}`
  const deg = (a: number) => `${Math.round(a)}\u00b0`
  // The four records the box answered before Dec 16, 2026 print as they did: the figure and no more.
  const plain = ask.stat === 'exit' || ask.stat === 'distance' || ask.stat === 'homeRun' || ask.stat === 'homeRunExit'
  return balls.map((b, i): PlayAnswer => {
    const g = gameById.get(b.game_id)
    const v = by === 'exit' ? speed(b.exit ?? 0, ctx.units)
      : by === 'distance' ? dist(b.distance ?? 0)
      : by === 'xba' ? `${fmtRate(b.xba)} xBA`
      : deg(b.launch ?? 0)
    // What the ranked reading leaves out: a hit's result, then the ball's speed and angle, so a
    // .038 xBA double reads as the 80 mph pop-up it was. The figure in the title is not repeated.
    const ball = plain ? null : [
      kind === 'hit' ? RESULT_WORD[b.result] : null,
      by !== 'exit' && b.exit != null ? speed(b.exit, ctx.units) : null,
      by !== 'launch' && b.launch != null ? deg(b.launch) : null,
      kind === 'hr' && by !== 'distance' && b.distance != null ? dist(b.distance) : null,
    ].filter(Boolean).join(', ')
    // Off a named pitcher the batter is the news; asked league-wide, both names.
    const pitcher = ask.allowed && !who && b.pitcher_id ? byId.get(b.pitcher_id)?.name : null
    const batter = b.batter_id ? byId.get(b.batter_id)?.name : null
    return {
      key: `tracking-${ask.stat}-${b.game_id}-${b.play_sequence}-${i}`,
      title: v,
      detail: [ball || null, batter && pitcher ? `${batter} off ${pitcher}` : batter, day(g?.game_date ?? null), b.postseason ? 'Playoffs' : null].filter(Boolean).join(' · '),
      // To the play itself: one ball is one at-bat, and the log opens on it.
      ...(g ? toPlay(g, b.play_sequence, ctx) : { href: `${STATS_PATH}?board=tracked`, open: noop }),
    }
  })
}

/**
 * A row's way to one play: `#play-N` on the href, for a new tab, and `requestPlay` on the open, for a
 * click. An in-app open rewrites the address without its fragment (entryUrl.ts), so the href alone
 * opened the game on its Recap: "lowest xba hit" did until Dec 2026. `play` also pins the play's clip
 * under the row. With no sequence, the game.
 */
function toPlay(g: WpblGame, sequence: number | null, ctx: TrackingContext): Pick<PlayAnswer, 'href' | 'open' | 'play'> {
  const path = wpblGamePath(g, ctx.teams, ctx.games)
  return sequence == null
    ? { href: path, open: noop }
    : { href: `${path}#play-${sequence}`, open: () => requestPlay(g.id, sequence), play: { gameId: g.id, sequence } }
}

const RESULT_WORD: Record<TrackedBallRow['result'], string> = { out: 'Out', single: 'Single', double: 'Double', triple: 'Triple', hr: 'Home run' }
