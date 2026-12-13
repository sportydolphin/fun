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
//   AVERAGES a player's or a team's season, from `wpbl_tracked_seasons`, ranked by the board's own
//            gates, so a row names what the Tracked view's first row shows. Shown only while current.
//
// REGULAR SEASON unless the question names the playoffs, the rule every record here follows.

import { fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblTrackedBoard, fetchWpblTrackingBoard } from './api'
import { fetchWpblLongestHomeRuns } from './api/trackedBalls'
import { aggregateTracking, type BattedBall, type PitchHit } from './tracking'
import { currentSeason, inSeason, type SeasonScope } from './season'
import { STATS_PATH } from './stats/address'
import { wpblGamePath, wpblPlayerPath } from './routes'
import { rosterMatches } from './searchMoreAnswers'
import { takeOwners } from './searchMore'
import { WPBL_FINDER_CLUBS } from './finderLink'
import { fmtDistance, fmtSpeed, distanceUnit, speedUnit } from '../lib/units'
import { ordinal } from '../lib/format'
import type { UnitSystem } from '../UnitsContext'
import type { AnswerGroup, PlayAnswer } from '../mlb/state/SearchBridgeContext'
import type { TrackedStat } from './derive/trackedSeasonRow'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

type RecordStat = 'pitch' | 'exit' | 'distance' | 'homeRun'
type AverageStat = 'ev' | 'hardHitPct' | 'fbVelo' | 'spin'

export type TrackingAsk =
  | { kind: 'record'; stat: RecordStat; teamId?: string; season: number | null; who?: string; post: boolean }
  | { kind: 'average'; stat: AverageStat; teamId?: string; teams: boolean; season: number | null; who?: string; post: boolean }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’]s?(?=\s|$)/g, '').replace(/\s+/g, ' ').trim()
const VELO = String.raw`velo(?:city|cities)?`

// Records first: "hardest-hit ball" is not the hard-hit rate, and "max exit velocity" not the average.
const WORDS: { re: RegExp; ask: { kind: 'record'; stat: RecordStat } | { kind: 'average'; stat: AverageStat } }[] = [
  { re: new RegExp(String.raw`(?<![a-z])(?:(?:fastest|hardest|quickest)\s+(?:pitch(?:es)?|throws?)|(?:max(?:imum)?|top|highest|fastest)\s+(?:pitch\s+)?(?:${VELO}|speeds?)|pitch\s+speed\s+records?)(?![a-z])`),
    ask: { kind: 'record', stat: 'pitch' } },
  { re: new RegExp(String.raw`(?<![a-z])(?:hardest[\s-]+hit(?:\s+balls?)?|hardest\s+(?:hits?|balls?)|(?:max(?:imum)?|top|highest|fastest)\s+exit\s+(?:${VELO}|speeds?)|max\s+ev)(?![a-z])`),
    ask: { kind: 'record', stat: 'exit' } },
  // Before the longest ball: "longest home run" is a home run, not any ball.
  { re: /(?<![a-z])(?:longest|farthest|furthest|deepest)\s+(?:home[\s-]*runs?|homers?|hrs?)(?![a-z])/,
    ask: { kind: 'record', stat: 'homeRun' } },
  { re: /(?<![a-z])(?:(?:longest|farthest|furthest)\s+(?:batted\s+balls?|fly\s*balls?|balls?|hits?|drives?)|(?:longest|farthest|furthest|max(?:imum)?)\s+(?:projected\s+)?distance)(?![a-z])/,
    ask: { kind: 'record', stat: 'distance' } },
  { re: /(?<![a-z])hard[\s-]*hit\s*(?:rate|%|pct|percentage)?(?![a-z])/, ask: { kind: 'average', stat: 'hardHitPct' } },
  { re: new RegExp(String.raw`(?<![a-z])(?:exit\s+(?:${VELO}|speeds?)|ev\s+leaders?)(?![a-z])`), ask: { kind: 'average', stat: 'ev' } },
  { re: new RegExp(String.raw`(?<![a-z])(?:(?:fastball|fb)\s+(?:${VELO}|speeds?)|(?:pitch(?:ing)?\s+)?${VELO}|hardest\s+throw(?:ers?|ing)|throws?\s+(?:the\s+)?hardest)(?![a-z])`),
    ask: { kind: 'average', stat: 'fbVelo' } },
  { re: /(?<![a-z])(?:spin(?:\s+rates?)?|rpm)(?![a-z])/, ask: { kind: 'average', stat: 'spin' } },
]

/** Words a question can carry around its own without naming anyone. */
const FILLER = /^(?:leaders?|leaderboards?|best|top|highest|most|who|whos|has|had|have|is|was|were|the|ball|balls|pitch|pitches|average|avg|mean|rate|records?|list|ranking|rankings|rank|ranked|players?|hitters?|batters?|pitchers?|regular|season|playoffs?|postseason|post|mph|what|which|on|at|to|did|does|do|throw|threw|thrown|hit|wpbl)$/
const POST = /(?<![a-z])(?:playoffs?|postseason|post[\s-]season)(?![a-z])/
const TEAMS = /(?<![a-z])teams?(?![a-z])/
/** A run of games ("longest home run streak") is Find's, whatever record words it shares. */
const STREAK = /(?<![a-z])streaks?(?![a-z])/

/** The question, or null for text that is not one of these. Words left over are a player's name. */
export function parseTrackingAsk(text: string): TrackingAsk | null {
  const t = fold(text.replace(/\?\s*$/, ''))
  if (STREAK.test(t)) return null
  for (const { re, ask } of WORDS) {
    if (!re.test(t)) continue
    const post = POST.test(t)
    const teams = ask.kind === 'average' && TEAMS.test(t)
    const owners = takeOwners(t.replace(re, ' ').replace(POST, ' ').replace(TEAMS, ' '), WPBL_FINDER_CLUBS)
    if (!owners || owners.oppId) return null
    const words = owners.words.filter(w => !FILLER.test(w))
    // A name beside a team is two subjects; "Hunters" alone or a name alone is one.
    if (words.length && owners.teamId) return null
    const who = words.length ? words.join(' ') : undefined
    const base = { ...(owners.teamId ? { teamId: owners.teamId } : {}), season: owners.season, ...(who ? { who } : {}), post }
    return ask.kind === 'record' ? { kind: 'record', stat: ask.stat, ...base } : { kind: 'average', stat: ask.stat, teams, ...base }
  }
  return null
}

export interface TrackingContext { games: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[]; units: UnitSystem }

const noop = () => {}
const day = (iso: string | null) => (iso
  ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null)

const RECORD_LABEL: Record<RecordStat, { one: string; many: string }> = {
  pitch: { one: 'Fastest pitch', many: 'Fastest pitches' },
  exit: { one: 'Hardest-hit ball', many: 'Hardest-hit balls' },
  distance: { one: 'Longest ball', many: 'Longest balls' },
  homeRun: { one: 'Longest home run', many: 'Longest home runs' },
}

/** Each average's stored figure, the Players table's column it sorts and how it prints. */
const AVERAGE: Record<AverageStat, { stored: string; side: 'hitting' | 'pitching'; col: string; label: string; unit: string }> = {
  ev: { stored: 'exit', side: 'hitting', col: 'ev', label: 'Exit velocity', unit: 'balls in play' },
  hardHitPct: { stored: 'hardHit', side: 'hitting', col: 'hardHitPct', label: 'Hard-hit%', unit: 'balls in play' },
  fbVelo: { stored: 'fbVelo', side: 'pitching', col: 'fbVelo', label: 'Fastball velocity', unit: 'fastballs' },
  spin: { stored: 'spin', side: 'pitching', col: 'spin', label: 'Spin', unit: 'pitches' },
}

/** The answer groups for `text`, or none. Reads nothing for text that is not one of these. */
export async function wpblTrackingAnswers(text: string, ctx: TrackingContext): Promise<AnswerGroup[]> {
  const ask = parseTrackingAsk(text)
  if (!ask) return []
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const scope: SeasonScope = ask.post ? 'postseason' : 'regular'
  const who = ask.who ? rosterMatches(ask.who, ctx.players) : null
  if (who && who.length === 0) return []
  const rows = ask.kind === 'record'
    ? await recordRows(ask, season, scope, who, ctx)
    : await averageRows(ask, season, scope, who, ctx)
  if (!rows.length) return []
  const label = ask.kind === 'record' ? RECORD_LABEL[ask.stat][rows.length === 1 ? 'one' : 'many'] : AVERAGE[ask.stat].label
  return [{ label, icon: 'tracked', rows, whole: true }]
}

const speed = (mph: number, u: UnitSystem) => `${fmtSpeed(mph, u)} ${speedUnit(u)}`

async function recordRows(
  ask: Extract<TrackingAsk, { kind: 'record' }>, season: number, scope: SeasonScope, who: WpblPlayer[] | null, ctx: TrackingContext,
): Promise<PlayAnswer[]> {
  if (ask.stat === 'homeRun') return homeRunRows(ask, season, who, ctx)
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
  const rows = mine.slice(0, who ? 1 : 3).map((e, i): PlayAnswer => {
    const g = gameById.get(e.gameId)
    return {
      key: `tracking-${ask.stat}-${e.gameId}-${i}`,
      title: figure(e),
      detail: [e.name, day(g?.game_date ?? null), ask.post ? 'Playoffs' : null].filter(Boolean).join(' · '),
      href: g ? wpblGamePath(g, ctx.teams, ctx.games) : `${STATS_PATH}?board=tracked`,
      open: noop,
    }
  })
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

async function averageRows(
  ask: Extract<TrackingAsk, { kind: 'average' }>, season: number, scope: SeasonScope, who: WpblPlayer[] | null, ctx: TrackingContext,
): Promise<PlayAnswer[]> {
  const read = await fetchWpblTrackedBoard(season, scope)
  if (!read.current) return []
  const def = AVERAGE[ask.stat]
  const fmt = (v: number) => (ask.stat === 'hardHitPct' ? `${(100 * v).toFixed(1)}%` : ask.stat === 'spin' ? `${Math.round(v)} rpm` : speed(v, ctx.units))
  const stat = (role: string, id: string): TrackedStat | null =>
    read.rows.find(r => r.role === role && r.player_id === id)?.stats.find(x => x.key === def.stored) ?? null
  const games = ask.post ? '&games=post' : ''
  const seasonParam = ask.season != null ? `&season=${season}` : ''
  const board = (b: 'players' | 'teams') => `${STATS_PATH}?board=${b}&side=${def.side}&sort=${def.col}${games}${seasonParam}`
  const tail = (s: TrackedStat) => [s.rank != null ? `${ordinal(s.rank)} of ${s.of}` : null, `${s.n} ${def.unit}`, String(season)].filter(Boolean).join(' · ')

  const teamRole = def.side === 'hitting' ? 'team_hitting' : 'team_pitching'
  if (ask.teamId || ask.teams) {
    const teams = ctx.teams.filter(t => !ask.teamId || t.id === ask.teamId)
    return teams.flatMap(t => { const s = stat(teamRole, t.id); return s ? [{ t, s }] : [] })
      .sort((a, b) => (a.s.rank ?? 99) - (b.s.rank ?? 99))
      .map(({ t, s }) => ({ key: `tracking-${ask.stat}-${t.id}`, title: t.name, detail: `${fmt(s.value)} · ${tail(s)}`, href: board('teams'), open: noop }))
  }
  if (who) {
    return who.flatMap(p => {
      const s = stat(def.side, p.id)
      return s ? [{ key: `tracking-${ask.stat}-${p.id}`, title: p.name, detail: `${fmt(s.value)} · ${tail(s)}`, href: wpblPlayerPath(p, ctx.players), open: noop }] : []
    })
  }
  const byId = new Map(ctx.players.map(p => [p.id, p]))
  return read.rows
    .filter(r => r.role === def.side)
    .flatMap(r => { const s = r.stats.find(x => x.key === def.stored); const p = byId.get(r.player_id); return s?.rank != null && p ? [{ p, s }] : [] })
    .sort((a, b) => a.s.rank! - b.s.rank!)
    .slice(0, 3)
    .map(({ p, s }) => ({ key: `tracking-${ask.stat}-${p.id}`, title: p.name, detail: `${fmt(s.value)} · ${tail(s)}`, href: board('players'), open: noop }))
}

/** The season's longest home runs, from the stored balls: the team is the box-score line's for that
 *  game, and a player's are found by their id on the play. Empty while the stored rows are not current. */
async function homeRunRows(
  ask: Extract<TrackingAsk, { kind: 'record' }>, season: number, who: WpblPlayer[] | null, ctx: TrackingContext,
): Promise<PlayAnswer[]> {
  const balls = await fetchWpblLongestHomeRuns(season, ask.post,
    { ...(ask.teamId ? { teamId: ask.teamId } : {}), ...(who ? { batterIds: who.map(p => p.id) } : {}) }, who ? 1 : 3)
  const gameById = new Map(ctx.games.map(g => [g.id, g]))
  const byId = new Map(ctx.players.map(p => [p.id, p]))
  return balls.map((b, i): PlayAnswer => {
    const g = gameById.get(b.game_id)
    return {
      key: `tracking-homeRun-${b.game_id}-${b.play_sequence}-${i}`,
      title: `${fmtDistance(b.distance ?? 0, ctx.units)} ${distanceUnit(ctx.units)}`,
      detail: [b.batter_id ? byId.get(b.batter_id)?.name : null, day(g?.game_date ?? null), ask.post ? 'Playoffs' : null].filter(Boolean).join(' · '),
      // To the play itself: a home run is one at-bat, and the log opens on it.
      href: g ? `${wpblGamePath(g, ctx.teams, ctx.games)}#play-${b.play_sequence}` : `${STATS_PATH}?board=tracked`,
      open: noop,
    }
  })
}
