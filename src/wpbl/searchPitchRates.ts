// The Pitches board's rates in the search box: "best whiff rate", "lowest contact rate", "Whitmore
// first pitch strike rate", "pitches per plate appearance leaders".
//
// RANKED AS THE BOARD RANKS (`rankBy` over `aggregatePitchCodes`, the board's own pitch minimums), so
// the leader a row names is the first row of the card it opens. Every rate has a good end that
// depends on the side: a pitcher wants whiffs, a hitter does not. "Best" means the good end, "highest"
// the high one. Before Nov 20, 2026 none of these words reached anything: the rates lived on the
// Pitches board alone.

import { fetchWpblAllPitchPlays } from './api'
import { aggregatePitchCodes, fmtPct, pitchQualifiers, rankBy, type PitchBoard, type PitchRates } from './derive/pitches'
import { addPitchTally, emptyPitchTally, pitchTally, type PitchTally, type PitchTallyKey } from '../league/inningLines'
import type { PitchPlay } from '../league/types'
import { regularSeasonLines } from '../league/season'
import { WPBL_LEAGUE } from './league'
import { wpblQualifiers } from './stats'
import { currentSeason, gamesInSeason, inSeason } from './season'
import { wpblPlayerPath } from './routes'
import { foldName } from '../lib/fuzzyName'
import type { PlayAnswer } from '../mlb/state/SearchBridgeContext'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

type Side = 'hitting' | 'pitching'
type RateKey = keyof PitchRates

interface RateDef {
  key: RateKey
  /** How a row names it: a label, the way the board's cards do. */
  label: string
  words: RegExp
  /** The side a bare question means. */
  lean: Side
  /** Whether the high end is the good one, per side. */
  highGood: Record<Side, boolean>
}

const RATES: readonly RateDef[] = [
  { key: 'swStrPct', label: 'swinging strike rate', lean: 'pitching', highGood: { pitching: true, hitting: false },
    words: /(?<![a-z])(?:swinging[\s-]strikes?\s*(?:rate|%|pct|percentage)|swstr\s*%?|swstr\s+rate)(?![a-z])/ },
  { key: 'whiffPct', label: 'whiff rate', lean: 'pitching', highGood: { pitching: true, hitting: false },
    words: /(?<![a-z])(?:whiff\s*(?:rate|%|pct|percentage)|whiff|swing[\s-]and[\s-]miss(?:\s+rate)?|miss\s+rate)(?![a-z])/ },
  { key: 'contactPct', label: 'contact rate', lean: 'hitting', highGood: { pitching: false, hitting: true },
    // Bare after a ranking word or a name: "highest contact" led with Send feedback until Dec 1, 2026
    // (search scorecard). "contact" alone stays the feedback action's (parsePitchRateText).
    words: /(?<![a-z])contact(?:\s*(?:rate|%|pct|percentage))?(?![a-z])/ },
  { key: 'swingPct', label: 'swing rate', lean: 'hitting', highGood: { pitching: true, hitting: true },
    words: /(?<![a-z])swing\s*(?:rate|%|pct|percentage)(?![a-z])/ },
  { key: 'calledPct', label: 'called strike rate', lean: 'pitching', highGood: { pitching: true, hitting: false },
    words: /(?<![a-z])called[\s-]strikes?\s*(?:rate|%|pct|percentage)(?![a-z])/ },
  { key: 'firstStrikePct', label: 'first-pitch strike rate', lean: 'pitching', highGood: { pitching: true, hitting: false },
    words: /(?<![a-z])(?:first[\s-]pitch[\s-]strikes?\s*(?:rate|%|pct|percentage)|first[\s-]pitch[\s-]strike(?![a-z])|f[\s-]strike\s*%?|first[\s-]strike\s*(?:rate|%))(?![a-z])/ },
  { key: 'putawayPct', label: 'putaway rate', lean: 'pitching', highGood: { pitching: true, hitting: false },
    words: /(?<![a-z])(?:put[\s-]?away\s*(?:rate|%|pct|percentage)?|two[\s-]strike\s+(?:strikeout|k)\s+rate)(?![a-z])/ },
  { key: 'pitchesPerPa', label: 'pitches per plate appearance', lean: 'hitting', highGood: { pitching: false, hitting: true },
    words: /(?<![a-z])(?:pitches\s+(?:seen\s+)?per\s+(?:plate\s+appearance|pa|at[\s-]?bat)|p\/pa)(?![a-z])/ },
  { key: 'groundOutPct', label: 'groundout rate', lean: 'pitching', highGood: { pitching: true, hitting: false },
    words: /(?<![a-z])(?:ground[\s-]?outs?\s*(?:rate|%|pct|percentage)|go\s*%)(?![a-z])/ },
]

export interface PitchRateAsk {
  def: RateDef
  side: Side
  /** 'high' or 'low' end; null for the good end of the side. */
  end: 'high' | 'low' | 'good' | 'bad'
  season: number | null
  /** A player's or a team's name, as typed, or null for the board. */
  who: string | null
  /** A ranking word was typed ("highest whiff rate"), so a team beside it asks for the team's leader. */
  ranked: boolean
  /** Teams ranked rather than players ("team whiff rate"). */
  team: boolean
}

const FILLER = /(?<![a-z])(?:the|a|an|in|of|on|for|by|is|has|who|whos|who's|which|what|whats|what's|league|wpbl|leaders?|leaderboard|rank(?:ed|ing|s)?|board|this|season|year|stats?|rate|player|players|does|do|where|with)(?![a-z])/g

/** The pitch-rate question in `text`, or null. */
export function parsePitchRateText(text: string): PitchRateAsk | null {
  let t = ` ${text.toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' ')} `
  if (t.trim() === 'contact') return null
  const def = RATES.find(d => d.words.test(t))
  if (!def) return null
  t = t.replace(def.words, ' ')
  let season: number | null = null
  t = t.replace(/(?<![0-9])(20\d\d)(?![0-9])/, (_m, y: string) => { season = Number(y); return ' ' })
  const hitters = /(?<![a-z])(?:hitters?|batters?|hitting|batting|offense)(?![a-z])/.test(t)
  const pitchers = /(?<![a-z])(?:pitchers?|pitching|starters?|relievers?|staff)(?![a-z])/.test(t)
  if (hitters && pitchers) return null
  t = t.replace(/(?<![a-z])(?:hitters?|batters?|hitting|batting|offense|pitchers?|pitching|starters?|relievers?|staff|against|allowed|induced)(?![a-z])/g, ' ')
  const team = /(?<![a-z])teams?(?![a-z])/.test(t)
  t = t.replace(/(?<![a-z])teams?(?![a-z])/g, ' ')
  let ranked = /(?<![a-z])(?:leaders?|leaderboard)(?![a-z])/.test(t)
  let end: PitchRateAsk['end'] = 'good'
  t = t.replace(/(?<![a-z])(best|top|worst|bottom|highest|most|lowest|least|fewest)(?![a-z])/g, (_m, w: string) => {
    end = /best|top/.test(w) ? 'good' : /worst|bottom/.test(w) ? 'bad' : /highest|most/.test(w) ? 'high' : 'low'
    ranked = true
    return ' '
  })
  const who = t.replace(FILLER, ' ').replace(/['’]s\b/g, ' ').replace(/[^a-z .'-]/g, ' ').replace(/\s+/g, ' ').trim()
  return { def, side: hitters ? 'hitting' : pitchers ? 'pitching' : def.lean, end, season, who: who.length >= 2 ? who : null, ranked, team }
}

const valueText = (key: RateKey, v: number | null) => (key === 'pitchesPerPa' ? (v == null ? '—' : v.toFixed(2)) : fmtPct(v))

function ordinal(n: number): string {
  const ten = n % 100
  return `${n}${ten >= 11 && ten <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

/** The rows for one question over a season's board: the leader of the board, or one player's line. */
export function pitchRateRows(ask: PitchRateAsk, board: PitchBoard, mins: { minPitcher: number; minBatter: number },
  season: number, players: readonly WpblPlayer[]): PlayAnswer[] {
  const { def, side } = ask
  const highFirst = ask.end === 'high' || (ask.end === 'good' && def.highGood[side]) || (ask.end === 'bad' && !def.highGood[side])
  const pool = side === 'pitching' ? board.pitchers : board.batters
  const min = side === 'pitching' ? mins.minPitcher : mins.minBatter
  const ranked = rankBy(pool, def.key, min, !highFirst, board.league)
  const league = valueText(def.key, board.league[def.key])
  const href = `/wpbl/stats?board=pitches&side=${side}&season=${season}`
  const noun = side === 'pitching' ? 'pitchers' : 'hitters'
  if (ask.who) {
    const w = foldName(ask.who)
    const mine = pool.filter(p => p.player && (foldName(p.player.name) === w || foldName(p.player.name).split(' ').pop() === w
      || foldName(p.player.name).includes(w)))
    // A name nobody on the board has: not this question's to answer.
    if (!mine.length && !players.some(p => foldName(p.name).includes(w))) return []
    return mine.slice(0, 3).flatMap(p => {
      const v = p[def.key]
      if (v == null) return []
      const at = ranked.indexOf(p)
      const place = at >= 0 ? `${ordinal(at + 1)} of ${ranked.length} ${noun}` : null
      return [{
        key: `pitch-rate-${def.key}-${side}-${p.player!.id}-${season}`,
        title: `${p.name} ${def.label}`,
        detail: [valueText(def.key, v), String(season), place, `league ${league}`].filter(Boolean).join(' · '),
        href, open: () => {},
      }]
    })
  }
  const top = ranked[0]
  if (!top) return []
  const shown = valueText(def.key, top[def.key])
  const tied = ranked.slice(1).filter(p => valueText(def.key, p[def.key]) === shown).length
  const word = highFirst ? 'Highest' : 'Lowest'
  const who = tied ? `${top.name} and ${tied} more lead with` : `${top.name} leads with`
  return [{
    key: `pitch-rate-${def.key}-${side}-${highFirst ? 'high' : 'low'}-${season}`,
    title: `${word} ${def.label}${side === 'hitting' && def.lean === 'pitching' ? ' by a hitter' : side === 'pitching' && def.lean === 'hitting' ? ' by a pitcher' : ''}`,
    detail: `${who} ${shown} · ${season} · league ${league}`,
    href, open: () => {},
  }]
}

// ─── Counts from the same pitches ─────────────────────────────────────────────
//
// FOULS HAD ONE READING: the most in one plate appearance (paRecords.ts). "fouls" alone offered
// nothing, and "Whitmore fouls" or the season's most were unanswerable, though the Pitches board
// counts every foul (Nov 29, 2026). A count needs no qualifying bar: the most is the most.
// SWINGING AND CALLED STRIKES AND SWINGS joined it in Dec 2026: "most swinging strikes" named the best
// SwStr% until then, so the rates above now need a rate word, and a bare count lands here (the season)
// and in Find (a game, an inning, a plate appearance: finderParse.ts).
// A TEAM'S SEASON is here too ("most swinging strikes by a team", "Queens fouls"): Find has a team's
// game but no team's season on the pitching side. Summed from the plays with each game's own two
// teams, never the board's player rows, whose team is the player's current one: a player traded in
// November would carry a season of pitches to the team that got her.
// HOW A STRIKEOUT ENDED AND THE COUNTS AN AT-BAT REACHED followed ("most strikeouts looking", "Whitmore
// full counts", "most 3-0 swings by a team"), so every count here is read the one way Find reads it
// (`pitchTally`), off the same rows the Pitches board reads.

interface CountDef {
  id: PitchTallyKey
  label: string
  words: RegExp
  lean: Side
  /** How a pitcher's row names it, since a pitcher's fouls are the batters'. */
  pitchingLabel: string
}

const count = (id: PitchTallyKey, label: string, lean: Side, words: RegExp, pitchingLabel = label): CountDef => ({ id, label, lean, words, pitchingLabel })

// The narrower words first: "two-strike fouls" before "fouls", "3-0 swings" before "swings". The
// strikes and the strikeouts are the pitcher's by default ("most swinging strikes" is who got the most),
// the counts a batter works the batter's.
const COUNTS: readonly CountDef[] = [
  count('foul2', 'two-strike fouls', 'hitting', /(?<![a-z0-9])(?:(?:two|2)[\s-]+strike\s+fouls|fouls\s+with\s+(?:two|2)\s+strikes)(?![a-z])/),
  count('klook', 'strikeouts looking', 'pitching',
    /(?<![a-z])(?:strikeouts?\s+looking|looking\s+strikeouts|called\s+(?:third\s+strikes|strikeouts)|backwards?\s+ks|ks\s+looking|struck\s+out\s+looking)(?![a-z])/),
  count('kswing', 'strikeouts swinging', 'pitching',
    /(?<![a-z])(?:strikeouts?\s+swinging|swinging\s+strikeouts|ks\s+swinging|struck\s+out\s+swinging)(?![a-z])/),
  count('sw30', '3-0 swings', 'hitting', /(?<![a-z0-9])(?:3-0\s+swings|swung\s+(?:on\s+)?3-0|swings\s+(?:on|at)\s+3-0)(?![a-z0-9-])/),
  count('c30', '3-0 counts', 'hitting', /(?<![a-z0-9])3-0\s+counts(?![a-z])/),
  count('c02', '0-2 counts', 'pitching', /(?<![a-z0-9])0-2\s+counts(?![a-z])/),
  count('fullc', 'full counts', 'hitting', /(?<![a-z])full\s+counts(?![a-z])/),
  count('fps', 'first-pitch swings', 'hitting', /(?<![a-z])first[\s-]+pitch\s+swings(?![a-z])/),
  count('fpk', 'first-pitch strikes', 'pitching', /(?<![a-z])first[\s-]+pitch\s+strikes(?![a-z])/),
  count('fouls', 'fouls', 'hitting', /(?<![a-z])(?:foul\s*balls?(?:\s+hit)?|foul[\s-]?offs|fouls?)(?![a-z])/, 'fouls allowed'),
  count('swstr', 'swinging strikes', 'pitching', /(?<![a-z])(?:swinging[\s-]strikes?|whiffs|swings?[\s-]and[\s-]miss(?:es)?)(?![a-z])/),
  count('cstr', 'called strikes', 'pitching', /(?<![a-z])(?:called[\s-]strikes?|looking[\s-]strikes|strikes[\s-]looking|taken[\s-]strikes?)(?![a-z])/),
  count('swings', 'swings', 'hitting', /(?<![a-z])swings(?:\s+taken)?(?![a-z])/, 'swings against'),
]

export interface PitchCountAsk {
  def: CountDef
  side: Side
  season: number | null
  who: string | null
  /** A ranking word was typed ("most fouls"), which Find's season record answers with the whole list. */
  most: boolean
  /** Teams ranked rather than players ("by a team", "team", "staff"). */
  team: boolean
  /** Whether a word said the side; otherwise it is the count's lean, and a player found only on the
   *  other side is answered there ("Whitmore strikeouts looking" is a batter's). */
  sided: boolean
}

/** The pitch-count question in `text` ("fouls", "most foul balls 2026", "Whitmore fouls"), or null.
 *  Never a plate appearance's ("most fouls in a PA"), which is a record of its own. */
export function parsePitchCountText(text: string): PitchCountAsk | null {
  let t = ` ${text.toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' ')} `
  if (/(?<![a-z])(?:pa|pas|at[\s-]?bats?|plate\s+appearances?|game|games|inning|innings)(?![a-z])/.test(t)) return null
  const def = COUNTS.find(d => d.words.test(t))
  if (!def) return null
  t = t.replace(def.words, ' ')
  let season: number | null = null
  t = t.replace(/(?<![0-9])(20\d\d)(?![0-9])/, (_m, y: string) => { season = Number(y); return ' ' })
  const pitchers = /(?<![a-z])(?:pitchers?|pitching|allowed|induced|against)(?![a-z])/.test(t)
  const hitters = /(?<![a-z])(?:hitters?|batters?|hitting|batting)(?![a-z])/.test(t)
  if (pitchers && hitters) return null
  t = t.replace(/(?<![a-z])(?:hitters?|batters?|hitting|batting|pitchers?|pitching|allowed|induced|against|hit)(?![a-z])/g, ' ')
  // The fewest is everyone who batted once: no question worth a row.
  if (/(?<![a-z])(?:least|fewest|lowest)(?![a-z])/.test(t)) return null
  // "Staff" is a team's pitchers, so it says the side as well.
  const staff = /(?<![a-z])staffs?(?![a-z])/.test(t)
  const team = staff || /(?<![a-z])teams?(?![a-z])/.test(t)
  t = t.replace(/(?<![a-z])(?:teams?|staffs?)(?![a-z])/g, ' ')
  const most = /(?<![a-z])(?:most|top|highest|leaders?)(?![a-z])/.test(t)
  t = t.replace(/(?<![a-z])(?:most|top|highest)(?![a-z])/g, ' ')
  const who = t.replace(FILLER, ' ').replace(/['’]s\b/g, ' ').replace(/[^a-z .'-]/g, ' ').replace(/\s+/g, ' ').trim()
  return { def, side: pitchers || staff ? 'pitching' : hitters ? 'hitting' : def.lean, season, who: who.length >= 2 ? who : null, most, team,
    sided: pitchers || staff || hitters }
}

/** One player's season of one side: their plate appearances and what the pitches in them were. */
export interface PlayerTally { id: string; name: string; pa: number; tally: PitchTally }

/** Every batter's and pitcher's tally over the plays handed in, each play's own sequence and event. */
export function playerPitchTallies(plays: readonly PitchPlay[], players: readonly WpblPlayer[]): Record<Side, PlayerTally[]> {
  const byId = new Map(players.map(p => [p.id, p]))
  const sides: Record<Side, Map<string, PlayerTally>> = { hitting: new Map(), pitching: new Map() }
  for (const p of plays) {
    if (!p.pitch_sequence) continue
    const tally = pitchTally(WPBL_LEAGUE, p.pitch_sequence, p.event_type)
    for (const [side, id, name] of [['hitting', p.batter_id, p.batter_name], ['pitching', p.pitcher_id, p.pitcher_name]] as const) {
      if (!id) continue
      let t = sides[side].get(id)
      if (!t) { t = { id, name: byId.get(id)?.name ?? name ?? 'Unknown', pa: 0, tally: emptyPitchTally() }; sides[side].set(id, t) }
      t.pa++
      addPitchTally(t.tally, tally)
    }
  }
  return { hitting: [...sides.hitting.values()], pitching: [...sides.pitching.values()] }
}

/** The rows for one count: the season's leader, or one player's total and place. */
export function pitchCountRows(ask: PitchCountAsk, tallies: Record<Side, readonly PlayerTally[]>, season: number, players: readonly WpblPlayer[]): PlayAnswer[] {
  const { def } = ask
  const named = (p: PlayerTally, w: string) => foldName(p.name) === w || foldName(p.name).split(' ').pop() === w || foldName(p.name).includes(w)
  const other: Side = ask.side === 'pitching' ? 'hitting' : 'pitching'
  const side = ask.who && !ask.sided && !tallies[ask.side].some(p => p.pa > 0 && named(p, foldName(ask.who!)))
    && tallies[other].some(p => p.pa > 0 && named(p, foldName(ask.who!))) ? other : ask.side
  const pool = tallies[side].filter(p => p.pa > 0)
  // Most first; a tie goes to the fewer plate appearances, the more per trip.
  const value = (p: PlayerTally) => p.tally[def.id]
  const ranked = [...pool].sort((a, b) => value(b) - value(a) || a.pa - b.pa)
  const label = side === 'pitching' ? def.pitchingLabel : def.label
  const href = `/wpbl/stats?board=pitches&side=${side}&season=${season}`
  const noun = side === 'pitching' ? 'pitchers' : 'hitters'
  if (ask.who) {
    const w = foldName(ask.who)
    const mine = pool.filter(p => named(p, w))
    if (!mine.length && !players.some(p => foldName(p.name).includes(w))) return []
    return mine.slice(0, 3).map(p => ({
      key: `pitch-count-${def.id}-${side}-${p.id}-${season}`,
      title: `${p.name} ${label}`,
      detail: [String(value(p)), String(season), `${ordinal(ranked.indexOf(p) + 1)} of ${ranked.length} ${noun}`, `${p.pa} PA`].join(' · '),
      href, open: () => {},
    }))
  }
  const top = ranked[0]
  if (!top) return []
  const tied = ranked.slice(1).filter(p => value(p) === value(top)).length
  const who = tied ? `${top.name} and ${tied} more lead with` : `${top.name} leads with`
  return [{
    key: `pitch-count-${def.id}-${side}-${season}`,
    // A side the label does not already say ("fouls allowed" does) is named.
    title: `Most ${label}${side === def.lean || def.label !== def.pitchingLabel ? '' : side === 'hitting' ? ' by a hitter' : ' by a pitcher'}`,
    detail: `${who} ${value(top)} · ${season}`,
    href, open: () => {},
  }]
}

/** Each team's tally over the plays handed in: at the plate (`hitting`) and on the mound (`pitching`).
 *  A play names only the batting team; the team in the field is the game's other one. */
export function teamPitchTallies(plays: readonly Pick<PitchPlay, 'game_id' | 'team_id' | 'pitch_sequence' | 'event_type'>[],
  games: readonly WpblGame[]): Map<string, Record<Side, PitchTally>> {
  const gameById = new Map(games.map(g => [g.id, g]))
  const out = new Map<string, Record<Side, PitchTally>>()
  for (const p of plays) {
    const g = gameById.get(p.game_id)
    if (!p.pitch_sequence || !p.team_id || !g) continue
    const field = p.team_id === g.home_team_id ? g.away_team_id : p.team_id === g.away_team_id ? g.home_team_id : null
    const tally = pitchTally(WPBL_LEAGUE, p.pitch_sequence, p.event_type)
    for (const [id, side] of [[p.team_id, 'hitting'], [field, 'pitching']] as const) {
      if (!id) continue
      let t = out.get(id)
      if (!t) { t = { hitting: emptyPitchTally(), pitching: emptyPitchTally() }; out.set(id, t) }
      addPitchTally(t[side], tally)
    }
  }
  return out
}

const teamFold = (t: WpblTeam) => [`${t.city} ${t.name}`, t.name, t.city, t.abbr, t.id].map(foldName)
const teamName = (t: WpblTeam) => `${t.city} ${t.name}`

/** The team a typed name is ("Queens", "LA", "Los Angeles Queens"), or null. */
export function teamNamed(who: string, teams: readonly WpblTeam[]): WpblTeam | null {
  const w = foldName(who)
  return teams.find(t => teamFold(t).includes(w)) ?? null
}

/** Each team's plays, at the plate and in the field. */
function playsByTeam(plays: readonly PitchPlay[], games: readonly WpblGame[], side: Side): Map<string, PitchPlay[]> {
  const gameById = new Map(games.map(g => [g.id, g]))
  const out = new Map<string, PitchPlay[]>()
  for (const p of plays) {
    const g = gameById.get(p.game_id)
    if (!g || !p.team_id) continue
    const field = p.team_id === g.home_team_id ? g.away_team_id : p.team_id === g.away_team_id ? g.home_team_id : null
    const id = side === 'hitting' ? p.team_id : field
    if (!id) continue
    const list = out.get(id)
    if (list) list.push(p)
    else out.set(id, [p])
  }
  return out
}

/**
 * A rate by team: "highest whiff rate firebells" is the team's leader and then the team's own rate,
 * "firebells whiff rate" the team's alone, "best team whiff rate" the team that leads. Until Dec 21,
 * 2026 a team here was read as a player's name, found nobody, and the box offered nothing.
 * The leader's row opens the player: the board ranks the whole league and cannot be cut to a team.
 */
export function teamPitchRateRows(ask: PitchRateAsk, plays: PitchPlay[], ctx: { games: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[] },
  mins: { minPitcher: number; minBatter: number }, season: number, only: WpblTeam | null): PlayAnswer[] {
  const { def, side } = ask
  const byTeam = playsByTeam(plays, ctx.games, side)
  const boards = ctx.teams.flatMap(t => {
    const board = aggregatePitchCodes(byTeam.get(t.id) ?? [], ctx.players, ctx.games)
    const v = board.league[def.key]
    return board.pitches && v != null ? [{ team: t, board, v }] : []
  })
  const highGood = def.highGood[side]
  const highFirst = ask.end === 'high' || (ask.end === 'good' && highGood) || (ask.end === 'bad' && !highGood)
  // A team's place counts from the end asked for, as the league's rows do.
  boards.sort((a, b) => (highFirst ? b.v - a.v : a.v - b.v) || a.team.sort_order - b.team.sort_order)
  const whose = side === 'hitting' ? 'hitters' : 'pitchers'
  // The Teams table draws these columns but fills them for players only, so a team's row opens the
  // rates' own board, as the counts by team do.
  const href = `/wpbl/stats?board=pitches&side=${side}&season=${season}`
  const word = highFirst ? 'Highest' : 'Lowest'
  if (!only) {
    const top = boards[0]
    if (!top) return []
    return [{
      key: `pitch-rate-${def.key}-${side}-teams-${highFirst ? 'high' : 'low'}-${season}`,
      title: `${word} ${def.label} by a team’s ${whose}`,
      detail: `${teamName(top.team)} lead with ${valueText(def.key, top.v)} · ${season}`,
      href, open: () => {},
    }]
  }
  const at = boards.findIndex(b => b.team.id === only.id)
  if (at < 0) return []
  const { board, v } = boards[at]
  const rows: PlayAnswer[] = []
  const lead = ask.ranked
    ? rankBy(side === 'pitching' ? board.pitchers : board.batters, def.key, side === 'pitching' ? mins.minPitcher : mins.minBatter, !highFirst, board.league)[0]
    : undefined
  if (lead?.player) {
    rows.push({
      key: `pitch-rate-${def.key}-${side}-${only.id}-leader-${highFirst ? 'high' : 'low'}-${season}`,
      title: `${word} ${def.label}, ${teamName(only)} ${whose}`,
      detail: `${lead.name} leads with ${valueText(def.key, lead[def.key])} · ${season}`,
      href: wpblPlayerPath(lead.player, ctx.players), open: () => {},
    })
  }
  rows.push({
    key: `pitch-rate-${def.key}-${side}-team-${only.id}-${season}`,
    title: `${teamName(only)} ${def.label} (${whose})`,
    detail: [valueText(def.key, v), String(season), `${ordinal(at + 1)} of ${boards.length} teams`].join(' · '),
    href, open: () => {},
  })
  return rows
}

/** The rows for one count by team: the season's most, or one team's total and place. */
export function teamPitchCountRows(ask: PitchCountAsk, counts: ReadonlyMap<string, Record<Side, PitchTally>>,
  teams: readonly WpblTeam[], season: number, only: WpblTeam | null): PlayAnswer[] {
  const { def, side } = ask
  const ranked = teams.flatMap(t => {
    const c = counts.get(t.id)
    return c ? [{ team: t, n: c[side][def.id] }] : []
  }).sort((a, b) => b.n - a.n || a.team.sort_order - b.team.sort_order)
  if (!ranked.length) return []
  const label = side === 'pitching' ? def.pitchingLabel : def.label
  // A side the label does not already say ("fouls allowed" does) is named: a team's swinging strikes
  // are its pitchers' unless asked of its hitters.
  const whose = side === def.lean || def.label !== def.pitchingLabel ? '' : side === 'hitting' ? 'hitters' : 'pitchers'
  const href = `/wpbl/stats?board=pitches&side=${side}&season=${season}`
  if (only) {
    const at = ranked.findIndex(r => r.team.id === only.id)
    if (at < 0) return []
    return [{
      key: `pitch-count-${def.id}-${side}-team-${only.id}-${season}`,
      title: `${teamName(only)} ${label}${whose ? ` (${whose})` : ''}`,
      detail: [String(ranked[at].n), String(season), `${ordinal(at + 1)} of ${ranked.length} teams`].join(' · '),
      href, open: () => {},
    }]
  }
  const top = ranked[0]
  const tied = ranked.slice(1).filter(r => r.n === top.n).length
  return [{
    key: `pitch-count-${def.id}-${side}-teams-${season}`,
    title: `Most ${label} by a team${whose ? `\u2019s ${whose}` : ''}`,
    detail: `${tied ? `${teamName(top.team)} and ${tied} more lead with` : `${teamName(top.team)} lead with`} ${top.n} · ${season}`,
    href, open: () => {},
  }]
}

/** Reads the season's plays and answers, or nothing when the text is no such question. */
export async function wpblPitchRateAnswers(text: string, ctx: { games: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[] }): Promise<PlayAnswer[]> {
  const counted = parsePitchCountText(text)
  // "Most swinging strikes" is Find's season record, the same leader with the list under it: a row here
  // too said it twice (Dec 2026). A player's total and place, and a bare "fouls", are this file's alone.
  const team = counted?.who ? teamNamed(counted.who, ctx.teams) : null
  if (counted?.most && !counted.who && !counted.team) return []
  if (counted) {
    const season = counted.season ?? currentSeason(ctx.games)
    if (season == null) return []
    // The regular season, as every other season total (the Pitches board's own filter).
    const plays = regularSeasonLines(inSeason(await fetchWpblAllPitchPlays(season), ctx.games, season), ctx.games)
    if (team || (counted.team && !counted.who)) return teamPitchCountRows(counted, teamPitchTallies(plays, ctx.games), ctx.teams, season, team)
    return pitchCountRows(counted, playerPitchTallies(plays, ctx.players), season, ctx.players)
  }
  const ask = parsePitchRateText(text)
  if (!ask) return []
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const plays = inSeason(await fetchWpblAllPitchPlays(season), ctx.games, season)
  const board: PitchBoard = aggregatePitchCodes(plays, ctx.players, ctx.games)
  if (!board.pitches) return []
  // The board's own bar, restated in pitches (PitchView): measured in the season's games.
  const qual = wpblQualifiers(ctx.teams, gamesInSeason(ctx.games, season))
  const mins = pitchQualifiers(qual.active ? qual.teamGames : 0)
  const rateTeam = ask.who ? teamNamed(ask.who, ctx.teams) : null
  if (rateTeam || (ask.team && !ask.who)) return teamPitchRateRows(ask, plays, ctx, mins, season, rateTeam)
  return pitchRateRows(ask, board, mins, season, ctx.players)
}

