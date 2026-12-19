// Search's two readings of the games being played: a whole day's games ("today", "live", "scores"),
// and where a player is in a game under way, for their row ("At bat · Bottom 6, 1-2").
//
// Pure, so both are tested without a schedule read; useWpblSearch hands in what it holds.

import { shortDay } from '../lib/gameRow'
import { battingStatline, pitchingStatline } from './derive/recap'
import { outsToIp } from './innings'
import { deriveSituation } from './derive/liveSituation'
import { matchFeedName } from './feedNames'
import { seasonOf } from './season'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTeam } from './types'

/** "7:05 PM" (the feed's own form) or "19:05", as minutes into the day; a game with no time goes last. */
function startMinutes(t: string | null | undefined): number {
  const m = t?.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i)
  if (!m) return 24 * 60
  const h = m[3] ? (parseInt(m[1], 10) % 12) + (/pm/i.test(m[3]) ? 12 : 0) : parseInt(m[1], 10)
  return h * 60 + parseInt(m[2], 10)
}

/** What a day with no games says instead, as a row of its own. */
export interface SlateNote { title: string; subtitle: string }

/**
 * Every game on `date`, live ones first and then by first pitch. With none, the note: past days are
 * simply empty; today and later name the next game day, or Opening Day when the next game is a new
 * season's, or say the date is not out yet when the schedule holds nothing ahead.
 */
export function slateGames(games: readonly WpblGame[], date: string, today: string, dayWord: string):
  { games: WpblGame[]; note: SlateNote | null } {
  if (dayWord === 'opening') return { games: [], note: openingNote(games, today) }
  // A game under way is today's whatever day it is listed on: one that started late in the league's
  // zone is still on after midnight in the reader's.
  // "last game": the latest day a game was played or is under way, not a fixed date.
  if (dayWord === 'last') {
    const played = games.filter(g => (g.status === 'final' || g.status === 'live') && g.game_date <= today)
    const latest = played.reduce<string | null>((m, g) => (m == null || g.game_date > m ? g.game_date : m), null)
    if (latest) date = latest
  }
  const on = games.filter(g => g.game_date === date || (date === today && g.status === 'live'))
  if (on.length) {
    const rank = (g: WpblGame) => (g.status === 'live' ? 0 : 1)
    return {
      games: [...on].sort((a, b) => rank(a) - rank(b) || startMinutes(a.start_time) - startMinutes(b.start_time)),
      note: null,
    }
  }
  const none = `No games ${dayWord === 'date' ? shortDay(date) : dayWord}`
  let next: WpblGame | null = null
  let last: WpblGame | null = null
  for (const g of games) {
    if (g.game_date > date && (!next || g.game_date < next.game_date)) next = g
    if (g.game_date <= date && (!last || g.game_date > last.game_date)) last = g
  }
  // A typed date that was an off day names the game days either side, so "aug 31" leads somewhere.
  if (date < today && dayWord === 'date') {
    const around = [last && `Previous ${shortDay(last.game_date)}`, next && next.game_date <= today && `Next ${shortDay(next.game_date)}`].filter(Boolean)
    return { games: [], note: { title: 'No games', subtitle: [shortDay(date), ...around].join(' · ') } }
  }
  if (date < today) return { games: [], note: { title: 'No games', subtitle: shortDay(date) } }
  const lastSeason = last ? seasonOf(last) : null
  if (next) {
    const opener = lastSeason == null || (seasonOf(next) ?? 0) > lastSeason
    return { games: [], note: { title: opener ? 'Opening Day' : 'Next games', subtitle: `${shortDay(next.game_date)} · ${none}` } }
  }
  return {
    games: [],
    note: lastSeason != null
      ? { title: `Opening Day ${lastSeason + 1}`, subtitle: `Date not announced · ${none}` }
      : { title: 'No games', subtitle: shortDay(date) },
  }
}

/**
 * "When does the season start": the first game of the season under way, or of the next one on the
 * schedule, or the year with no date when the next season's schedule is not out.
 */
function openingNote(games: readonly WpblGame[], today: string): SlateNote {
  let last: WpblGame | null = null
  for (const g of games) if (g.game_date <= today && (!last || g.game_date > last.game_date)) last = g
  const lastSeason = last ? seasonOf(last) : null
  // Under way when the latest season still has a game ahead: its own first game, already played.
  const underway = lastSeason != null && games.some(g => g.game_date > today && seasonOf(g) === lastSeason)
  const pool = games.filter(g => underway ? seasonOf(g) === lastSeason : g.game_date > today && (lastSeason == null || (seasonOf(g) ?? 0) > lastSeason))
  const first = pool.reduce<WpblGame | null>((m, g) => (!m || g.game_date < m.game_date ? g : m), null)
  if (first) return { title: `Opening Day ${seasonOf(first) ?? ''}`.trim(), subtitle: shortDay(first.game_date) }
  return lastSeason != null
    ? { title: `Opening Day ${lastSeason + 1}`, subtitle: 'Date not announced' }
    : { title: 'Opening Day', subtitle: 'Date not announced' }
}

/**
 * A player's line on one day ("Whitmore today"): "2-3, 1 HR · at NY" from the box score, the game
 * still to come ("7:05 PM vs NY"), "Did not play · at NY", or "No game today". The team is the one
 * on the player's line, a fact about the game; the roster's team only for a game not yet played.
 */
export function playerDayAnswer(
  player: Pick<WpblPlayer, 'id' | 'team_id'>,
  on: readonly WpblGame[],
  lines: { batting: readonly WpblBattingLine[]; pitching: readonly WpblPitchingLine[] },
  teamById: ReadonlyMap<string, WpblTeam>,
  dayWord: string,
  timeOf: (g: WpblGame) => string | null,
): string {
  const abbr = (id: string) => teamById.get(id)?.abbr ?? id
  const against = (g: WpblGame, club: string) => (club === g.home_team_id ? `vs ${abbr(g.away_team_id)}` : `at ${abbr(g.home_team_id)}`)
  for (const g of on) {
    const b = lines.batting.find(l => l.game_id === g.id && l.player_id === player.id)
    const p = lines.pitching.find(l => l.game_id === g.id && l.player_id === player.id)
    if (!b && !p) continue
    const club = (b ?? p)!.team_id ?? player.team_id ?? ''
    const said = [b && (b.ab || b.bb || !p) ? battingStatline(b) : null, p ? pitchingStatline(p) : null].filter(Boolean)
    return [...said, against(g, club)].join(' · ')
  }
  const own = on.find(g => player.team_id && (g.home_team_id === player.team_id || g.away_team_id === player.team_id))
  if (!own || !player.team_id) return `No game ${dayWord}`
  if (own.status === 'scheduled') return [timeOf(own), against(own, player.team_id)].filter(Boolean).join(' ')
  return `Did not play · ${against(own, player.team_id)}`
}

/**
 * A player's line in the game under way, for the search card: the figures a box score heads with,
 * hitting and pitching each where the player has a line. Empty when they have none yet.
 */
export function playerTodayLines(
  playerId: string,
  lines: { batting: readonly WpblBattingLine[]; pitching: readonly WpblPitchingLine[] },
): { label: string; stats: { label: string; value: string }[] }[] {
  const out: { label: string; stats: { label: string; value: string }[] }[] = []
  const b = lines.batting.find(l => l.player_id === playerId)
  const p = lines.pitching.find(l => l.player_id === playerId)
  // A pitcher's batting line with nothing in it is a row of zeros above the line that matters.
  if (b && (b.ab || b.bb || b.r || !p)) {
    out.push({ label: 'Today hitting', stats: [
      { label: 'AB', value: String(b.ab) }, { label: 'H', value: String(b.h) }, { label: 'R', value: String(b.r ?? 0) },
      { label: 'RBI', value: String(b.rbi ?? 0) }, { label: 'HR', value: String(b.hr ?? 0) }, { label: 'BB', value: String(b.bb ?? 0) },
    ] })
  }
  if (p) {
    out.push({ label: 'Today pitching', stats: [
      { label: 'IP', value: outsToIp(p.outs ?? 0) }, { label: 'H', value: String(p.h ?? 0) }, { label: 'ER', value: String(p.er ?? 0) },
      { label: 'K', value: String(p.so ?? 0) }, { label: 'BB', value: String(p.bb ?? 0) }, ...(p.pitches ? [{ label: 'P', value: String(p.pitches) }] : []),
    ] })
  }
  return out
}

/** "Bottom 6", or the break's own name ("Middle of the 4th") while the sides change. */
function whereNow(s: ReturnType<typeof deriveSituation>): string {
  return s.breakLabel ?? `${s.half === 'top' ? 'Top' : 'Bottom'} ${s.inning}`
}

const BASE_NAMES = [['firstName', '1st'], ['secondName', '2nd'], ['thirdName', '3rd']] as const

/**
 * Where each player in a game under way is, by player id. One line per player, the most telling:
 * at bat, then pitching, then on base, then the line so far ("1-for-2", or the pitch count of a
 * pitcher whose side is batting). A player with no line in the game is not in it yet.
 *
 * THE BATTER AND THE RUNNERS ARE NAMES, matched against the batting side's lineup first (a player's
 * team is a fact about the game, not the roster: see src/wpbl/CLAUDE.md) and the team's roster only
 * when the lineup cannot tell. The pitcher is the box score's: each side's last pitching line to
 * appear, which `LiveGameView` found the feed leaves blank at times (Sep 17, 2026).
 */
export function playerLiveNotes(
  games: readonly WpblGame[],
  lines: { batting: readonly WpblBattingLine[]; pitching: readonly WpblPitchingLine[] },
  players: readonly WpblPlayer[],
  teamById: ReadonlyMap<string, WpblTeam>,
): Map<string, string> {
  const out = new Map<string, string>()
  const byId = new Map(players.map(p => [p.id, p]))
  for (const g of games) {
    if (g.status !== 'live' || !g.live_state) continue
    const away = teamById.get(g.away_team_id), home = teamById.get(g.home_team_id)
    if (!away || !home) continue
    const s = deriveSituation(g.live_state, away, home, { away: g.away_line, home: g.home_line })
    const where = whereNow(s)
    const batting = lines.batting.filter(l => l.game_id === g.id)
    const pitching = lines.pitching.filter(l => l.game_id === g.id)
    const fieldingId = s.battingTeam.id === away.id ? home.id : away.id
    const named = (raw: string | null): string | null => {
      if (!raw) return null
      const lineup = batting.filter(l => l.team_id === s.battingTeam.id).map(l => byId.get(l.player_id)).filter((p): p is WpblPlayer => !!p)
      const hits = matchFeedName(raw, lineup)
      if (hits.length === 1) return hits[0].id
      const club = matchFeedName(raw, players.filter(p => p.team_id === s.battingTeam.id))
      return club.length === 1 ? club[0].id : null
    }
    const set = (id: string | null, note: string) => { if (id && !out.has(id)) out.set(id, note) }
    // A count only while an at-bat is on: in the break the feed's batter is the one who made the out.
    if (!s.between) set(named(s.batterName), `At bat · ${where}, ${s.balls}-${s.strikes}`)
    const pitchers = new Map<string, WpblPitchingLine>()
    for (const l of pitching) if (l.team_id) pitchers.set(l.team_id, l)
    const pitches = (l: WpblPitchingLine) => (l.pitches ? ` · ${l.pitches} pitches` : '')
    const onMound = pitchers.get(fieldingId)
    if (onMound) set(onMound.player_id, `Pitching · ${where}${pitches(onMound)}`)
    if (!s.between) {
      for (const [key, base] of BASE_NAMES) set(named(s[key]), `On ${base} · ${where}`)
    }
    for (const l of batting) set(l.player_id, `Live · ${where}${l.ab ? ` · ${l.h}-for-${l.ab}` : ''}`)
    for (const l of pitching) set(l.player_id, `Live · ${where}${pitches(l)}`)
  }
  return out
}
