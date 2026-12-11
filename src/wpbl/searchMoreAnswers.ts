// The rows for searchMore.ts's four questions: the reads, and the words each row says. Split from
// the parsers so those stay pure and a test needs no database. Loaded on the first ask.

import { fetchWpblAllGameDetails, fetchWpblAllLines, fetchWpblAllRunValuePlays, fetchWpblVideoTags, fetchWpblVideos, fetchWpblCalledPitches, fetchWpblAllPlayers } from './api'
import { fmtRunValue } from './derive/runExpectancy'
import { STATS_PATH } from './stats/address'
import { fetchWpblPlayLog } from './api/plays'
import { plateAppearanceLines, type PlateAppearanceLine } from '../league/inningLines'
import { WPBL_LEAGUE } from './league'
import { WPBL_FINDER_CLUBS } from './finderLink'
import { plateAppearances } from './stats'
import { countsInStandings, currentSeason, inSeason, seasonGames, seasonOf, standingsFinals } from './season'
import { runsOnPlay } from './derive/playByPlay'
import { countsThrough, PITCH_EFFECT } from './derive/countValue'
import { regularSeasonLines } from '../league/season'
import { foldName } from '../lib/fuzzyName'
import { videoKindName } from './videoChannels'
import { WPBL_AWARDS_PATH, wpblGamePath, wpblPlayerPath, wpblTeamPath, wpblWatchVideoPath } from './routes'
import {
  clipsByPlay, clubRuns, firstPitchMinutes, gameMeasureLabel, parseAwardAsk, parseLeagueAwardAsk, gameRecord, matchClips, NIGHT_FROM_MINUTES, parseGameDetailAsk, parseGameRecord, parseStandingsAsk,
  parseStreakAsk, parseVideoAsk, playerRuns, type ClubRun, type GameDetailAsk, type StandingsAsk,
} from './searchMore'
import { pythagenpat } from './derive/seriesOdds'
import { AWARDS_SEASON, WPBL_AWARDS, awardResultPart } from './awards'
import { leagueAwardResults, LEAGUE_AWARDS_PART, LEAGUE_AWARDS_SEASON, leagueAwardsAnnounced, revealLabel } from './leagueAwards'
import { fetchWpblLeagueAwardWinners } from './api/leagueAwards'
import { requestSectionScroll } from '../lib/sectionScroll'
import type { AnswerGroup, PlayAnswer, SearchPreview } from '../mlb/state/SearchBridgeContext'
import type { RunValuePlay } from '../league/types'
import type { WpblGame, WpblGameDetails, WpblPlayer, WpblTeam, WpblVideo } from './types'
import type { UmpireLine } from './derive/umpires'

export interface MoreContext { games: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[] }

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const noop = () => {}
const games_ = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`

/** A name as typed, on the roster: the whole name, else the surname, at most three who share it. */
export function rosterMatches(who: string, players: readonly WpblPlayer[]): WpblPlayer[] {
  const w = foldName(who)
  const whole = players.filter(p => foldName(p.name) === w)
  return (whole.length ? whole : players.filter(p => foldName(p.name).split(' ').pop() === w)).slice(0, 3)
}

/** "BOS 5, LA 4": the winner first, as a score line reads. */
function scoreLine(g: WpblGame, teams: readonly WpblTeam[]): string {
  const abbr = (id: string) => teams.find(t => t.id === id)?.abbr ?? id
  const home = [abbr(g.home_team_id), g.home_score ?? 0] as const
  const away = [abbr(g.away_team_id), g.away_score ?? 0] as const
  const [a, b] = (g.home_score ?? 0) >= (g.away_score ?? 0) ? [home, away] : [away, home]
  return `${a[0]} ${a[1]}, ${b[0]} ${b[1]}`
}

/** Every answer group for `text`, or none. Each question is read first, so text that is none of
 *  them costs no read at all. */
export async function wpblMoreAnswers(text: string, ctx: MoreContext): Promise<AnswerGroup[]> {
  const out: AnswerGroup[] = []
  const video = parseVideoAsk(text, WPBL_FINDER_CLUBS)
  if (video) {
    const rows = await videoRows(video, ctx)
    if (rows.length) out.push({ label: 'Video', icon: 'video', rows })
  }
  // The league's award first, once it has announced them: it is the official answer, and the fan
  // vote on the same question reads as the comparison under it, as on the results sheet.
  const leagueId = leagueAwardsAnnounced() ? parseLeagueAwardAsk(text) : null
  const la = leagueId ? leagueAwardResults(await fetchWpblLeagueAwardWinners()).find(x => x.id === leagueId) : null
  if (la) {
    const winner = la.winner ? ctx.players.find(p => p.id === la.winner) : null
    out.push({ label: `${LEAGUE_AWARDS_SEASON} WPBL Awards`, icon: 'league', whole: true, rows: [{
      key: `league-award-${la.id}`, title: la.title,
      detail: winner ? winner.name : la.winner ? `${LEAGUE_AWARDS_SEASON} WPBL Awards` : revealLabel(la.revealOn),
      href: WPBL_AWARDS_PATH, open: () => requestSectionScroll(LEAGUE_AWARDS_PART),
    }] })
  }
  const award = parseAwardAsk(text)
  const a = award ? WPBL_AWARDS.find(x => x.id === award) : null
  if (a) out.push({ label: 'Fan awards', icon: 'league', whole: true, rows: [{
    key: `award-${a.id}`, title: a.title, detail: `Fan awards · ${AWARDS_SEASON}`, href: WPBL_AWARDS_PATH,
    open: () => requestSectionScroll(awardResultPart(a.id)),
  }] })
  // Read first: "longest game by time" is also the innings record's words, and the time is what it asks.
  const detail = parseGameDetailAsk(text, WPBL_FINDER_CLUBS)
  if (detail) {
    const rows = await detailRows(detail, ctx)
    // The zone's rows open the Umpires board, not a game, and say so.
    if (rows.length) out.push(detail.kind === 'zone' || detail.kind === 'calls'
      ? { label: 'Umpires', icon: 'umpires', rows, whole: true }
      : { label: 'Game details', icon: 'game', rows, whole: true })
  }
  const umpire = detail ? [] : await umpireNameRows(text, ctx)
  if (umpire.length) out.push({ label: 'Umpires', icon: 'umpires', rows: umpire, whole: true })
  const record = detail ? null : parseGameRecord(text, WPBL_FINDER_CLUBS)
  if (record) {
    const rows = gameRows(record, ctx)
    if (rows.length) out.push({ label: 'Game records', icon: 'game', rows })
  }
  const streak = parseStreakAsk(text, WPBL_FINDER_CLUBS)
  if (streak) {
    const rows = streak.kind === 'club' ? clubStreakRows(streak, ctx) : await playerStreakRows(streak, ctx)
    if (rows.length) out.push({ label: 'Streaks', icon: 'streak', rows })
  }
  const twoWay = text.toLowerCase().trim().match(/^(?:the\s+)?(?:two[\s-]?way|2[\s-]way)(?:\s+(?:players?|stars?))?(?:\s+(20\d\d))?$/)
  if (twoWay) {
    const rows = await twoWayRows(twoWay[1] ? Number(twoWay[1]) : null, ctx)
    if (rows.length) out.push({ label: 'Two-way players', icon: 'roster', rows })
  }
  const standings = parseStandingsAsk(text, WPBL_FINDER_CLUBS)
  if (standings) {
    const rows = standingsRows(standings, ctx)
    if (rows.length) out.push({ label: 'Standings', icon: 'standings', rows })
  }
  return out
}

// ─── Two-way players ───────────────────────────────────────────────────────────

/** "Two-way players": everyone who batted and pitched in the season's regular-season games, the most
 *  of both first, off the box-score lines, the same lines the boards sum. Offered nothing until Nov
 *  20, 2026, though two-way players are common in this league. */
async function twoWayRows(asked: number | null, ctx: MoreContext): Promise<PlayAnswer[]> {
  const season = asked ?? currentSeason(ctx.games)
  if (season == null) return []
  const lines = await fetchWpblAllLines()
  const games = ctx.games
  const bat = regularSeasonLines(inSeason(lines.batting, games, season), games)
  const pit = regularSeasonLines(inSeason(lines.pitching, games, season), games)
  const pa = new Map<string, number>()
  for (const l of bat) pa.set(l.player_id, (pa.get(l.player_id) ?? 0) + plateAppearances(l))
  const outs = new Map<string, number>()
  for (const l of pit) outs.set(l.player_id, (outs.get(l.player_id) ?? 0) + (l.outs ?? 0))
  const byId = new Map(ctx.players.map(p => [p.id, p]))
  return [...outs].filter(([id, o]) => o > 0 && (pa.get(id) ?? 0) > 0 && byId.has(id))
    .map(([id, o]) => ({ player: byId.get(id)!, pa: pa.get(id)!, outs: o }))
    .sort((a, b) => Math.min(b.pa, b.outs) - Math.min(a.pa, a.outs) || a.player.name.localeCompare(b.player.name))
    .slice(0, 6)
    .map(({ player, pa: n, outs: o }) => ({
      key: `two-way-${player.id}-${season}`,
      title: player.name,
      detail: `${n} PA · ${Math.floor(o / 3)}${o % 3 ? `.${o % 3}` : ''} IP · ${season}`,
      href: wpblPlayerPath(player, ctx.players),
      open: noop,
    }))
}

// ─── Standings ─────────────────────────────────────────────────────────────────

interface ClubLine { teamId: string; w: number; l: number; homeW: number; homeL: number; roadW: number; roadL: number; rf: number; ra: number; left: number }

/** Each team's season off the same finals the standings count, plus what is still to play. */
function clubLines(games: readonly WpblGame[], teams: readonly WpblTeam[], season: number): ClubLine[] {
  const year = games.filter(g => g.game_date.startsWith(String(season)))
  const finals = standingsFinals(year)
  const done = new Set(finals.map(g => g.id))
  const by = new Map(teams.map(t => [t.id, { teamId: t.id, w: 0, l: 0, homeW: 0, homeL: 0, roadW: 0, roadL: 0, rf: 0, ra: 0, left: 0 }]))
  for (const g of finals) {
    const homeWon = g.home_score! > g.away_score!
    const home = by.get(g.home_team_id), away = by.get(g.away_team_id)
    if (home) { home.rf += g.home_score!; home.ra += g.away_score!; if (homeWon) { home.w++; home.homeW++ } else { home.l++; home.homeL++ } }
    if (away) { away.rf += g.away_score!; away.ra += g.home_score!; if (homeWon) { away.l++; away.roadL++ } else { away.w++; away.roadW++ } }
  }
  for (const g of year) {
    if (done.has(g.id) || g.status === 'final' || !countsInStandings(g) || /cancel|postpon|suspend/i.test(g.status ?? '')) continue
    for (const id of [g.home_team_id, g.away_team_id]) { const c = by.get(id); if (c) c.left++ }
  }
  return [...by.values()].filter(c => c.w + c.l + c.left > 0)
}

const pctText = (w: number, l: number) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '.000')
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))

/** "best record", "road records", "Hunters run differential": a row per team, best first, or the one
 *  team asked about. Best or worst alone is the top of that order, ties listed. */
function standingsRows(ask: StandingsAsk, ctx: MoreContext): PlayAnswer[] {
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const lines = clubLines(ctx.games, ctx.teams, season)
  if (!lines.some(c => c.w + c.l > 0)) return []
  const team = (id: string) => ctx.teams.find(t => t.id === id)
  // Games behind the team with the best record, in halves: (wins behind + losses ahead) / 2.
  const top = lines.reduce((a, b) => (b.w - b.l > a.w - a.l ? b : a))
  const gamesBack = (c: ClubLine) => ((top.w - c.w) + (c.l - top.l)) / 2
  const of = ask.season ? ` · ${ask.season}` : ''
  const m = ask.measure
  // What the teams are ordered by, highest first, and what each row says.
  const value = (c: ClubLine): number => m === 'home' ? (c.homeW + c.homeL ? c.homeW / (c.homeW + c.homeL) : 0)
    : m === 'road' ? (c.roadW + c.roadL ? c.roadW / (c.roadW + c.roadL) : 0)
    : m === 'rundiff' ? c.rf - c.ra
    : m === 'pythag' ? pythagenpat(c.rf, c.ra, c.w + c.l)
    : m === 'remaining' ? c.left
    : m === 'gb' ? -gamesBack(c)
    : c.w + c.l ? c.w / (c.w + c.l) : 0
  const say = (c: ClubLine): string => {
    const g = c.w + c.l
    if (m === 'home') return `${c.homeW}–${c.homeL} at home · ${pctText(c.homeW, c.homeL)}`
    if (m === 'road') return `${c.roadW}–${c.roadL} on the road · ${pctText(c.roadW, c.roadL)}`
    if (m === 'rundiff') return `${signed(c.rf - c.ra)} · ${c.rf} scored, ${c.ra} allowed`
    if (m === 'pythag') {
      const xw = Math.round(pythagenpat(c.rf, c.ra, g) * g)
      return `${xw}–${g - xw} expected · ${c.w}–${c.l} actual`
    }
    if (m === 'gb') { const gb = gamesBack(c); return `${gb ? `${gb} back` : 'First'} · ${c.w}–${c.l}` }
    if (m === 'remaining') return c.left ? `${c.left} ${c.left === 1 ? 'game' : 'games'} left` : 'No games left'
    return `${c.w}–${c.l} · ${pctText(c.w, c.l)}`
  }
  const label: Record<typeof m, string> = {
    record: 'record', pct: 'win percentage', home: 'home record', road: 'road record', rundiff: 'run differential',
    pythag: 'Pythagorean record', remaining: 'games left', gb: 'games back',
  }
  // After the last game every team reads "No games left": one row says it.
  if (m === 'remaining' && !ask.teamId && lines.every(c => !c.left)) {
    return [{ key: `standings-remaining-${season}`, title: 'Games left', detail: `None · ${season} regular season complete`, href: '/wpbl/standings', open: noop }]
  }
  let ranked = [...lines].sort((a, b) => value(b) - value(a) || (team(a.teamId)?.name ?? '').localeCompare(team(b.teamId)?.name ?? ''))
  if (ask.pick === 'worst') ranked.reverse()
  if (ask.teamId) ranked = ranked.filter(c => c.teamId === ask.teamId)
  else if (ask.pick) ranked = ranked.filter(c => value(c) === value(ranked[0])).slice(0, MAX_TIED)
  const standingsHref = '/wpbl/standings'
  return ranked.slice(0, 4).map(c => {
    const t = team(c.teamId)
    const name = t?.name ?? c.teamId
    const title = ask.pick ? `${ask.pick === 'best' ? 'Best' : 'Worst'} ${label[m]}` : `${name} ${label[m]}`
    return {
      key: `standings-${m}-${ask.pick ?? 'all'}-${c.teamId}-${season}`,
      title,
      detail: `${ask.pick ? `${name} · ` : ''}${say(c)}${of}`,
      href: ask.teamId && t ? wpblTeamPath(t, ctx.teams) : standingsHref,
      open: noop,
    }
  })
}

// ─── Video ─────────────────────────────────────────────────────────────────────

const MAX_CLIPS = 5

async function videoRows(ask: NonNullable<ReturnType<typeof parseVideoAsk>>, ctx: MoreContext): Promise<PlayAnswer[]> {
  const ids = ask.who ? rosterMatches(ask.who, ctx.players).map(p => p.id) : null
  if (ids && !ids.length) return []
  const [videos, tags] = await Promise.all([fetchWpblVideos(), fetchWpblVideoTags()])
  // The play a clip is pinned to, read off the log only when a kind is asked that its event alone
  // cannot settle (a grand slam, a walk-off); the log of each season a pinned clip falls in.
  let playAt: Parameters<typeof matchClips>[5] = null
  if (ask.kind && !['hr', 'double', 'triple', 'single', 'hit', 'walk', 'so', 'hbp'].includes(ask.kind)) {
    const years = new Set<number>()
    const gameById = new Map(ctx.games.map(g => [g.id, g]))
    for (const t of tags.values()) { const g = gameById.get(t.game_id ?? ''); if (g && t.play_sequence != null) years.add(Number(g.game_date.slice(0, 4))) }
    const lines = new Map<string, PlateAppearanceLine>()
    const rows = new Map<string, RunValuePlay>()
    for (const y of years) {
      const plays = await fetchWpblPlayLog(y)
      for (const p of plays) rows.set(`${p.game_id}|${p.sequence}`, p)
      for (const l of plateAppearanceLines(WPBL_LEAGUE, plays, seasonGames(ctx.games, y))) lines.set(`${l.game_id}|${l.sequence}`, l)
    }
    playAt = (gameId, sequence) => ({ line: lines.get(`${gameId}|${sequence}`), play: rows.get(`${gameId}|${sequence}`) })
  }
  return matchClips(ask, videos, tags, ctx.games, ids, playAt).slice(0, MAX_CLIPS).map(({ video, game }) => ({
    key: `video-${video.video_id}`,
    title: video.title,
    detail: [videoKindName(video), day(game?.game_date ?? video.published_at)].join(' · '),
    href: wpblWatchVideoPath(video.video_id),
    open: noop,
  }))
}

/** The clip pinned to each play, for the first, last, Nth and record rows to offer under the play. */
export async function wpblPlayClips(): Promise<Map<string, WpblVideo>> {
  const [videos, tags] = await Promise.all([fetchWpblVideos(), fetchWpblVideoTags()])
  return clipsByPlay(videos, tags)
}

/** A play's line without the feed's count and pitch letters: "homered to center (2-2 KBFB)." is
 *  "homered to center." Every such group, since a line can carry one per runner's play. */
export function stripPitchCodes(narrative: string): string {
  return narrative.replace(/\s*\(\d-\d(?:\s+[A-Za-z]+)?\)/g, '').trim()
}

const ORDINAL = (n: number) => {
  const ten = n % 100
  return `${n}${ten >= 11 && ten <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

/**
 * The search box's card for a row that opens one play (a first, a record, a milestone): the play-by-play
 * line, the game and the moment (inning, outs, runners, the score once the play was over), batter
 * against pitcher, and the clip's picture when a clip is pinned to the play. Off the season's play
 * log, the one a first and Find read, so it is usually in memory already. Runs through `runsOnPlay`:
 * the feed's runs_scored leaves the batter out of a home run (src/wpbl/CLAUDE.md).
 */
export async function wpblPlayPreview(gameId: string, sequence: number, ctx: { games: WpblGame[]; teams: WpblTeam[] }): Promise<SearchPreview | null> {
  const game = ctx.games.find(g => g.id === gameId)
  const year = game ? seasonOf(game) : null
  if (!game || year == null) return null
  const [log, clips] = await Promise.all([fetchWpblPlayLog(year), wpblPlayClips().catch(() => new Map<string, WpblVideo>())])
  const plays = log.filter(p => p.game_id === gameId).sort((a, b) => a.sequence - b.sequence)
  const play = plays.find(p => p.sequence === sequence)
  if (!play) return null
  const abbr = (id: string) => ctx.teams.find(t => t.id === id)?.abbr ?? id
  let away = 0, home = 0
  for (const p of plays) {
    if (p.sequence > sequence) break
    if (p.half === 'top') away += runsOnPlay(p); else home += runsOnPlay(p)
  }
  const on = [play.first_base && '1st', play.second_base && '2nd', play.third_base && '3rd'].filter(Boolean)
  const date = new Date(`${game.game_date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  const clip = clips.get(`${gameId}|${sequence}`)
  // The count and the pitches, off `pitch_sequence` as the count boards read it (`countsThrough`),
  // and taken out of the line: "(3-2 KFBBFFFFBFK)" is the feed's shorthand, which few readers can
  // decode, in the middle of the one sentence on the card (Nov 30, 2026).
  const seq = play.pitch_sequence ?? ''
  const pitches = [...seq].filter(ch => PITCH_EFFECT[ch]).length
  const counts = countsThrough(seq)
  const final = counts[counts.length - 1]
  const quote = stripPitchCodes(play.narrative)
  return {
    lines: [],
    quote: quote || undefined,
    ...(clip ? { image: { src: `https://i.ytimg.com/vi/${clip.video_id}/hqdefault.jpg`, label: clip.title } } : {}),
    facts: [
      { label: 'Game', value: `${abbr(game.away_team_id)} at ${abbr(game.home_team_id)} · ${date}` },
      { label: 'Inning', value: `${play.half === 'top' ? 'Top' : 'Bottom'} ${ORDINAL(play.inning)}, ${play.outs} out` },
      { label: 'On base', value: on.length === 3 ? 'Loaded' : on.length ? on.join(', ') : 'Empty' },
      ...(pitches && final ? [{ label: 'Count', value: `${final.balls}-${final.strikes}, ${pitches} pitch${pitches === 1 ? '' : 'es'}` }] : []),
      { label: 'Score', value: `${abbr(game.away_team_id)} ${away}, ${abbr(game.home_team_id)} ${home}` },
      ...(play.batter_name ? [{ label: 'Batter', value: play.batter_name }] : []),
      ...(play.pitcher_name ? [{ label: 'Pitcher', value: play.pitcher_name }] : []),
    ],
  }
}

/** The clip row under a play row, when the play has one. */
export function clipRow(clip: WpblVideo | undefined, of: string): PlayAnswer | null {
  if (!clip) return null
  return { key: `clip-${of}`, title: clip.title, detail: videoKindName(clip), href: wpblWatchVideoPath(clip.video_id), open: noop }
}

// ─── A game's records ──────────────────────────────────────────────────────────

const MAX_TIED = 3

function gameRows(ask: NonNullable<ReturnType<typeof parseGameRecord>>, ctx: MoreContext): PlayAnswer[] {
  const found = gameRecord(ask, ctx.games)
  if (!found) return []
  const name = (id?: string) => (id ? ctx.teams.find(t => t.id === id)?.name ?? id : '')
  const label = gameMeasureLabel(ask.measure)
  const title = [ask.teamId ? `${name(ask.teamId)} ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label,
    ask.oppId && `vs ${name(ask.oppId)}`, ask.season && `of ${ask.season}`].filter(Boolean).join(' ')
  const tied = found.games.length
  // Extra innings is every such game, latest first: each row its own innings, the first the count.
  if (ask.measure === 'extra') {
    return found.games.slice(0, MAX_TIED).map((g, i) => ({
      key: `game-extra-${g.id}`,
      title,
      detail: [scoreLine(g, ctx.teams), `${g.innings ?? (g.home_line?.length || g.away_line?.length)} innings`, day(g.game_date),
        i === 0 ? `${tied} game${tied === 1 ? '' : 's'}` : null].filter(Boolean).join(' · '),
      href: wpblGamePath(g, ctx.teams, ctx.games),
      open: noop,
    }))
  }
  return found.games.slice(0, MAX_TIED).map((g, i) => {
    const what = ask.measure === 'longest' || ask.measure === 'shortest' ? `${found.value} innings`
      : ask.measure === 'highest' || ask.measure === 'lowest' ? `${found.value} runs` : `by ${found.value}`
    return {
      key: `game-${ask.measure}-${g.id}`,
      title,
      detail: [scoreLine(g, ctx.teams), what, day(g.game_date), i === 0 && tied > 1 ? `${tied} tied` : null].filter(Boolean).join(' · '),
      href: wpblGamePath(g, ctx.teams, ctx.games),
      open: noop,
    }
  })
}

// ─── Game details ──────────────────────────────────────────────────────────────

const clock = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * The rows for a question RetroWPBL's transcriptions answer. They cover only the games it has written
 * up, which trails the schedule, so each answer says how many games it is drawn from: "of 40 timed
 * games" is the truth, where a bare "longest game" would claim the season.
 */
async function detailRows(ask: GameDetailAsk, ctx: MoreContext): Promise<PlayAnswer[]> {
  if (ask.kind === 'zone') return zoneRows(ask, ctx)
  if (ask.kind === 'calls') return callRows(ask, ctx)
  const all = await fetchWpblAllGameDetails()
  const byId = new Map(ctx.games.map(g => [g.id, g]))
  const has = (g: WpblGame) => !ask.teamId || g.home_team_id === ask.teamId || g.away_team_id === ask.teamId
  // Single games are records, so every season unless one is typed; day and night is a record summed
  // from them, so one season and the regular season's games only (`countsInStandings`).
  const season = ask.kind === 'daynight' ? ask.season ?? currentSeason(ctx.games) : ask.season
  const rows = all.flatMap(d => {
    const g = byId.get(d.game_id)
    return g && has(g) && (season == null || seasonOf(g) === season) ? [{ d, g }] : []
  })
  if (!rows.length) return []
  const team = ask.teamId ? ctx.teams.find(t => t.id === ask.teamId)?.name ?? null : null
  const scope = [team, ask.season].filter(Boolean).join(' ')
  const gamePath = (g: WpblGame) => wpblGamePath(g, ctx.teams, ctx.games)
  const row = (key: string, title: string, g: WpblGame, figure: string, of: string): PlayAnswer => ({
    key, title, detail: [figure, scoreLine(g, ctx.teams), day(g.game_date), of].filter(Boolean).join(' · '), href: gamePath(g), open: noop,
  })
  const ends = <T,>(list: T[], value: (x: T) => number) => {
    const sorted = [...list].sort((a, b) => value(b) - value(a))
    return { high: sorted[0], low: sorted[sorted.length - 1] }
  }
  const named = (what: string) => (scope ? `${scope} ${what.charAt(0).toLowerCase()}${what.slice(1)}` : what)

  if (ask.kind === 'duration') {
    const timed = rows.filter(r => r.d.duration_minutes != null)
    if (!timed.length) return []
    const of = `of ${plural(timed.length, 'timed game')}`
    const { high, low } = ends(timed, r => r.d.duration_minutes!)
    const long = row('detail-long', named('Longest game by time'), high.g, clock(high.d.duration_minutes!), of)
    const short = row('detail-short', named('Shortest game by time'), low.g, clock(low.d.duration_minutes!), of)
    if (ask.pick === 'long') return [long]
    if (ask.pick === 'short') return [short]
    const avg = Math.round(timed.reduce((n, r) => n + r.d.duration_minutes!, 0) / timed.length)
    return [{ key: 'detail-avg-time', title: named('Average game time'), detail: `${clock(avg)} · ${of}`, href: '/wpbl/schedule', open: noop }, long, short]
  }
  if (ask.kind === 'temp') {
    const read = rows.filter(r => r.d.temp_f != null)
    if (!read.length) return []
    const of = `of ${plural(read.length, 'game')} with weather`
    const sky = (d: WpblGameDetails) => [`${d.temp_f}°F`, d.sky].filter(Boolean).join(', ')
    const { high, low } = ends(read, r => r.d.temp_f!)
    const hot = row('detail-hot', named('Hottest game'), high.g, sky(high.d), of)
    const cold = row('detail-cold', named('Coldest game'), low.g, sky(low.d), of)
    return ask.pick === 'hot' ? [hot] : ask.pick === 'cold' ? [cold] : [hot, cold]
  }
  if (ask.kind === 'daynight') {
    const night = ask.pick === 'night'
    const finals = new Set(standingsFinals(ctx.games).map(g => g.id))
    const picked = rows.filter(r => finals.has(r.g.id))
      .filter(r => { const m = firstPitchMinutes(r.d.first_pitch_local); return m != null && (m >= NIGHT_FROM_MINUTES) === night })
    if (!picked.length) return []
    const word = night ? 'night games' : 'day games'
    const of = `of ${plural(picked.length, night ? 'night game' : 'day game')} written up`
    const teams = ask.teamId ? ctx.teams.filter(t => t.id === ask.teamId) : ctx.teams
    return teams.map(t => {
      let w = 0, l = 0
      for (const { g } of picked) {
        if (g.home_team_id !== t.id && g.away_team_id !== t.id) continue
        const mine = g.home_team_id === t.id ? g.home_score! : g.away_score!
        const theirs = g.home_team_id === t.id ? g.away_score! : g.home_score!
        if (mine > theirs) w++; else l++
      }
      return { t, w, l }
    }).filter(x => x.w + x.l > 0)
      .sort((a, b) => b.w / (b.w + b.l) - a.w / (a.w + a.l) || b.w - a.w)
      .map(({ t, w, l }) => ({
        key: `detail-${ask.pick}-${t.id}`, title: `${t.name} in ${word}${season ? `, ${season}` : ''}`,
        detail: `${w}–${l} · ${of}`, href: wpblTeamPath(t, ctx.teams), open: noop,
      }))
  }
  if (ask.kind === 'umpires') {
    const worked = new Map<string, { games: number; plate: number; last: WpblGame }>()
    for (const { d, g } of rows) {
      const crew = new Set([d.ump_home, d.ump_first, d.ump_second, d.ump_third, ...(d.umpire_crew ?? [])].filter((u): u is string => !!u?.trim()))
      for (const u of crew) {
        const w = worked.get(u) ?? { games: 0, plate: 0, last: g }
        w.games++
        if (u === d.ump_home) w.plate++
        if (g.game_date > w.last.game_date) w.last = g
        worked.set(u, w)
      }
    }
    const of = `of ${plural(rows.length, 'game')} written up`
    // The zone of the season asked, or the current one, for whoever has the board's two games in it.
    const zoneSeason = season ?? currentSeason(ctx.games)
    const zone = zoneSeason == null ? null : await umpireZone(zoneSeason, ctx).catch(() => null)
    const zoneOf = (name: string) => {
      const l = zone?.lines.find(x => x.umpire === name)
      return l && zone && l.games >= zone.min ? `${fmtRunValue(l.aboveExpected)} strikes above expected` : null
    }
    return [...worked].sort((a, b) => b[1].games - a[1].games || b[1].plate - a[1].plate || a[0].localeCompare(b[0])).slice(0, 6)
      .map(([name, w]) => ({
        key: `detail-ump-${name}`, title: name,
        detail: [plural(w.games, 'game'), w.plate ? `${w.plate} behind the plate` : null, zoneOf(name), of].filter(Boolean).join(' · '),
        href: gamePath(w.last), open: noop,
      }))
  }
  const parks = new Map<string, { games: number; last: WpblGame }>()
  for (const { d, g } of rows) {
    if (!d.park_name) continue
    const p = parks.get(d.park_name) ?? { games: 0, last: g }
    p.games++
    if (g.game_date > p.last.game_date) p.last = g
    parks.set(d.park_name, p)
  }
  const total = rows.filter(r => r.d.park_name).length
  return [...parks].sort((a, b) => b[1].games - a[1].games).map(([name, p]) => ({
    key: `detail-park-${name}`, title: name,
    detail: p.games === total ? `Every game written up · ${plural(total, 'game')}` : `${plural(p.games, 'game')} of ${total} written up`,
    href: gamePath(p.last), open: noop,
  }))
}

// ─── Umpires: the zone ──────────────────────────────────────────────────────────────

const UMPIRES_BOARD = `${STATS_PATH}?board=umpires`

/** The Umpires board's season, read the way the board opens: the regular season, which is what
 *  the link below lands on (derive/umpires.ts). */
async function umpireZone(season: number, ctx: MoreContext) {
  const [plays, crews, engine] = await Promise.all([
    fetchWpblAllRunValuePlays(season), fetchWpblAllGameDetails(), import('./derive/umpires'),
  ])
  const ids = new Set(seasonGames(ctx.games, season).map(g => g.id))
  const umps = engine.plateUmpireMap(crews.filter(d => ids.has(d.game_id)))
  return { ...engine.umpireSeason(inSeason(plays, ctx.games, season), ctx.games, umps, 'regular'), min: engine.UMPIRE_MIN_GAMES }
}

/** Each plate umpire's calls graded on location (derive/umpireCalls.ts), over the regular season's
 *  located calls, as the board opens. Only the umpires the board lists. */
async function umpireCalls(season: number, ctx: MoreContext) {
  const finals = seasonGames(ctx.games, season).filter(g => g.status === 'final')
  const [crews, called, players, engine, grader] = await Promise.all([
    fetchWpblAllGameDetails(), fetchWpblCalledPitches(finals.map(g => g.id)), fetchWpblAllPlayers(),
    import('./derive/umpires'), import('./derive/umpireCalls'),
  ])
  const ids = new Set(finals.map(g => g.id))
  const umps = engine.plateUmpiresIn(engine.plateUmpireMap(crews.filter(d => ids.has(d.game_id))), ctx.games, 'regular')
  return {
    lines: grader.umpireCallLines(called, umps, grader.heightsByFeedId(players)).filter(l => l.games >= engine.UMPIRE_MIN_GAMES),
    fmt: grader.fmtCorrect,
  }
}

/** "most accurate umpire", "worst umpire", "missed calls", "umpire accuracy". */
async function callRows(ask: Extract<GameDetailAsk, { kind: 'calls' }>, ctx: MoreContext): Promise<PlayAnswer[]> {
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const got = await umpireCalls(season, ctx).catch(() => null)
  if (!got?.lines.length) return []
  const { lines, fmt } = got
  const row = (l: (typeof lines)[number], title = l.umpire): PlayAnswer => ({
    key: `calls-${title}`, title,
    detail: `${fmt(l)}% correct · ${l.strikesOutside} strikes outside · ${l.ballsInside} balls inside · ${l.games} G · ${season}`,
    href: UMPIRES_BOARD, open: noop,
  })
  if (ask.pick === 'best') return lines.slice(0, 3).map(l => row(l))
  if (ask.pick === 'worst') return lines.slice(-3).reverse().map(l => row(l))
  const best = lines[0], worst = lines[lines.length - 1]
  return [
    row(best, `Most correct calls, ${season}`),
    ...(worst !== best ? [row(worst, `Fewest correct calls, ${season}`)] : []),
  ]
}

/** "biggest strike zone", "smallest strike zone", "umpire scorecards", "Hunters strike zone". The
 *  board's figures, for the umpires it lists: one game behind the plate is not a zone. */
async function zoneRows(ask: Extract<GameDetailAsk, { kind: 'zone' }>, ctx: MoreContext): Promise<PlayAnswer[]> {
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const zone = await umpireZone(season, ctx).catch(() => null)
  if (!zone) return []
  const row = (key: string, title: string, detail: string): PlayAnswer => ({ key, title, detail, href: UMPIRES_BOARD, open: noop })
  if (ask.teamId) {
    const f = zone.favor.find(x => x.teamId === ask.teamId)
    const team = ctx.teams.find(t => t.id === ask.teamId)
    if (!f || !team) return []
    return [row(`zone-team-${f.teamId}`, `${team.name} strike zone, ${season}`,
      `Net runs ${fmtRunValue(f.net)} · Pitching ${fmtRunValue(f.pitching.aboveExpected)} · Batting ${fmtRunValue(f.batting.aboveExpected)}`)]
  }
  const listed = zone.lines.filter(l => l.games >= zone.min)
  if (!listed.length) return []
  const figure = (l: UmpireLine) => `${fmtRunValue(l.aboveExpected)} strikes above expected · ${l.games} G · ${season}`
  if (ask.pick === 'big') return listed.slice(0, 3).map(l => row(`zone-${l.umpire}`, l.umpire, figure(l)))
  if (ask.pick === 'small') return listed.slice(-3).reverse().map(l => row(`zone-${l.umpire}`, l.umpire, figure(l)))
  const big = listed[0]
  const small = listed[listed.length - 1]
  return [
    row(`zone-big-${big.umpire}`, `Biggest strike zone, ${season}`, `${big.umpire} · ${fmtRunValue(big.aboveExpected)} in ${big.games} G`),
    ...(small !== big ? [row(`zone-small-${small.umpire}`, `Smallest strike zone, ${season}`, `${small.umpire} · ${fmtRunValue(small.aboveExpected)} in ${small.games} G`)] : []),
  ]
}

/** A name typed alone: letters only, up to four words. */
const NAME_ONLY = /^[a-z][a-z'.-]*(?:\s+[a-z][a-z'.-]*){0,4}$/
const UMPIRE_WORD = /^(?:umpires?|umps?)$/

/**
 * An umpire typed by name: "Kelly Dine", or "umpire Dine". The whole name alone, or the surname
 * beside the word umpire; a surname alone is a player's as often as not.
 *
 * THE ONE READ BEFORE A MATCH. Every other question here is read from its words before anything is
 * fetched; an umpire's name has no words of its own, so text shaped like a name reads the crews
 * (about 40 small rows, once a session, cached app-wide) to find out. The season's plays are read
 * only once a name matches.
 */
export async function umpireNameRows(text: string, ctx: MoreContext): Promise<PlayAnswer[]> {
  const t = foldName(text.replace(/\?\s*$/, ''))
  if (!NAME_ONLY.test(t)) return []
  const words = t.split(' ')
  const named = words.filter(w => !UMPIRE_WORD.test(w))
  const asked = named.length < words.length
  if (!named.length || named.length > 3 || (!asked && named.length < 2)) return []
  const want = named.join(' ')
  // A player's whole name is the player's: no umpire shares one, and the crews are not worth a read.
  if (!asked && ctx.players.some(p => foldName(p.name) === want)) return []

  const crews = await fetchWpblAllGameDetails().catch(() => [] as WpblGameDetails[])
  const byId = new Map(ctx.games.map(g => [g.id, g]))
  const worked = new Map<string, { games: number; last: WpblGame | null }>()
  for (const d of crews) {
    const g = byId.get(d.game_id) ?? null
    const crew = new Set([d.ump_home, d.ump_first, d.ump_second, d.ump_third, ...(d.umpire_crew ?? [])]
      .map(u => u?.trim()).filter((u): u is string => !!u))
    for (const name of crew) {
      const f = foldName(name)
      if (f !== want && !(asked && f.split(' ').pop() === want)) continue
      const w = worked.get(name) ?? { games: 0, last: null }
      w.games++
      if (g && (!w.last || g.game_date > w.last.game_date)) w.last = g
      worked.set(name, w)
    }
  }
  if (!worked.size) return []

  const season = currentSeason(ctx.games)
  const [zone, calls] = season == null ? [null, null] : await Promise.all([
    umpireZone(season, ctx).catch(() => null), umpireCalls(season, ctx).catch(() => null),
  ])
  return [...worked].slice(0, 3).map(([name, w]) => {
    const l = zone?.lines.find(x => x.umpire === name)
    const c = calls?.lines.find(x => x.umpire === name)
    const listed = !!(l && zone && l.games >= zone.min)
    return {
      key: `umpire-${name}`, title: name,
      detail: [
        c ? `${calls!.fmt(c)}% correct` : null,
        l ? `${fmtRunValue(l.aboveExpected)} strikes above expected · ${l.games} G · ${season}` : null,
        `${plural(w.games, 'game')} worked`,
      ].filter(Boolean).join(' · '),
      href: listed || !w.last ? UMPIRES_BOARD : wpblGamePath(w.last, ctx.teams, ctx.games), open: noop,
    }
  })
}

// ─── Streaks ───────────────────────────────────────────────────────────────────

const runText = (r: ClubRun) => `${r.type}${r.count} · ${r.count === 1 ? shortDay(r.from.game_date) : `${shortDay(r.from.game_date)} to ${shortDay(r.to.game_date)}`}`

function clubStreakRows(ask: Extract<NonNullable<ReturnType<typeof parseStreakAsk>>, { kind: 'club' }>, ctx: MoreContext): PlayAnswer[] {
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const { current, all } = clubRuns(ctx.games, season)
  const team = (id: string) => ctx.teams.find(t => t.id === id)
  const href = (id: string) => { const t = team(id); return t ? wpblTeamPath(t, ctx.teams) : '/wpbl/standings' }
  const of = ask.season ? ` of ${ask.season}` : ''
  const longestOf = (type: 'W' | 'L', id?: string) => {
    const runs = all.filter(r => r.type === type && (!id || r.teamId === id))
    const top = Math.max(0, ...runs.map(r => r.count))
    return runs.filter(r => r.count === top && top > 0).slice(0, MAX_TIED)
  }
  const label = (type: 'W' | 'L') => (type === 'W' ? 'winning' : 'losing')
  const rows: PlayAnswer[] = []
  const types: ('W' | 'L')[] = ask.type ? [ask.type] : ['W', 'L']
  if (ask.teamId) {
    const name = team(ask.teamId)?.name ?? ask.teamId
    const now = current.get(ask.teamId)
    if (!ask.longest && now && (!ask.type || now.type === ask.type)) {
      rows.push({ key: `streak-now-${ask.teamId}`, title: `${name} streak${of}`, detail: runText(now), href: href(ask.teamId), open: noop })
    }
    for (const type of types) {
      for (const r of longestOf(type, ask.teamId)) {
        rows.push({ key: `streak-${type}-${r.teamId}-${r.from.id}`, title: `${name} longest ${label(type)} streak${of}`, detail: runText(r), href: href(r.teamId), open: noop })
      }
    }
    return rows
  }
  // The league: every team's streak now, unless the longest was asked.
  if (!ask.longest && !ask.type) {
    // The hottest first: the longest winning streaks, then the shortest losing ones.
    const rank = (r: ClubRun) => (r.type === 'W' ? r.count : -r.count)
    for (const t of ctx.teams.filter(t => current.has(t.id)).sort((a, b) => rank(current.get(b.id)!) - rank(current.get(a.id)!))) {
      rows.push({ key: `streak-now-${t.id}`, title: `${t.name} streak${of}`, detail: runText(current.get(t.id)!), href: href(t.id), open: noop })
    }
    return rows
  }
  for (const type of types) {
    for (const r of longestOf(type)) {
      rows.push({ key: `streak-${type}-${r.teamId}-${r.from.id}`, title: `Longest ${label(type)} streak${of}`, detail: `${team(r.teamId)?.name ?? r.teamId} · ${runText(r)}`, href: href(r.teamId), open: noop })
    }
  }
  return rows
}

async function playerStreakRows(ask: Extract<NonNullable<ReturnType<typeof parseStreakAsk>>, { kind: 'player' }>, ctx: MoreContext): Promise<PlayAnswer[]> {
  const season = ask.season ?? currentSeason(ctx.games)
  if (season == null) return []
  const owners = ask.who ? rosterMatches(ask.who, ctx.players) : null
  if (owners && !owners.length) return []
  const all = await fetchWpblAllLines()
  // Cut to the year against the WHOLE schedule, then to the regular season.
  const lines = regularSeasonLines(inSeason(all.batting, ctx.games, season), ctx.games)
  const gameById = new Map(ctx.games.map(g => [g.id, g]))
  const when = (l: { game_id: string }) => { const g = gameById.get(l.game_id); return `${g?.game_date ?? ''} ${g?.start_time ?? ''} ${l.game_id}` }
  const byPlayer = new Map<string, typeof lines>()
  for (const l of lines) byPlayer.set(l.player_id, [...(byPlayer.get(l.player_id) ?? []), l])
  const types: ('hit' | 'ob')[] = ask.type ? [ask.type] : ['hit', 'ob']
  const noun = (type: 'hit' | 'ob') => (type === 'hit' ? 'hitting streak' : 'on-base streak')
  const span = (r: { count: number; from: string | null; to: string | null }) =>
    r.count === 1 || r.from === r.to ? shortDay(r.from!) : `${shortDay(r.from!)} to ${shortDay(r.to!)}`
  const of = ask.season ? ` of ${ask.season}` : ''
  const rows: PlayAnswer[] = []
  if (owners) {
    for (const p of owners) {
      const mine = byPlayer.get(p.id)
      if (!mine?.length) continue
      const href = wpblPlayerPath(p, ctx.players)
      for (const type of types) {
        const { current, longest, last } = playerRuns(mine, when, type)
        const now: PlayAnswer = {
          key: `pstreak-now-${type}-${p.id}`, title: `${p.name} ${noun(type)}${of}`,
          detail: current.count ? `${games_(current.count)} · ${span(current)}` : `None · last game ${last ? shortDay(last) : '—'}`,
          href, open: noop,
        }
        const best: PlayAnswer | null = longest.count && (ask.longest || longest.count > current.count)
          ? { key: `pstreak-long-${type}-${p.id}`, title: `${p.name} longest ${noun(type)}${of}`, detail: `${games_(longest.count)} · ${span(longest)}`, href, open: noop }
          : null
        // The one asked for leads: the longest when "longest" was said, else the one going.
        rows.push(...(ask.longest ? [best, longest.count > current.count ? now : null] : [now, best]).filter((r): r is PlayAnswer => !!r))
      }
    }
    return rows
  }
  // "Active hitting streaks": the longest going, as of each player's last game.
  const type = types[0]
  const going = [...byPlayer].map(([id, mine]) => ({ id, run: playerRuns(mine, when, type).current }))
    .filter(x => x.run.count >= 2).sort((a, b) => b.run.count - a.run.count).slice(0, MAX_TIED + 2)
  for (const { id, run } of going) {
    const p = ctx.players.find(x => x.id === id)
    if (!p) continue
    rows.push({ key: `pstreak-now-${type}-${id}`, title: `${p.name} ${noun(type)}${of}`, detail: `${games_(run.count)} · ${span(run)}`, href: wpblPlayerPath(p, ctx.players), open: noop })
  }
  return rows
}
