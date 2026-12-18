// A Find link's answer, for the search row that offers it: "7 times · last Sep 2 · most, Kelsie
// Whitmore (3)".
//
// READ OFF THE LINK, NOT THE PARSE. Every row that opens Find (a typed question, a player's question,
// a record no Bests card keeps, a stat against a team) already carries the whole question in its
// address, built by `wpblFinderHref`, and the board answers from that address alone. Reading the same
// address here means one resolver covers every such row, and the count in the row is the board's own
// count by construction: the same lines, cut to the same season, through the same engine and
// qualifying bar. A second reading of the typed words could drift from what the link opens.

import { decodeFinderByClub, decodeFinderCuts, displayFinderValue, finderColumns, finderRecord, decodeFinderPer, decodeFinderQuery, finderAnswerRow, finderAnswerText, finderAsksStored, finderNeedsPlays, runFinder, seasonFromPas, type FinderBoardSide, type FinderQuery } from '../league/finder'
import { clubFieldingInningLines, fieldingInningLines, inningPitchingLines, plateAppearanceLines, plateAppearanceLinesInSteps, playTotals, teamInningLines } from '../league/inningLines'
import type { SeasonScope } from '../league/season'
import { fetchWpblAllFielding, fetchWpblAllLines } from './api'
import { fetchWpblPlayLog, type WpblLogPlay } from './api/plays'
import { boxLineOf, boxScoreOf, requestBoxScore, requestPlay } from './entryUrl'
import { wpblGamePath } from './routes'
import type { FindAnswer, SearchPreview, SearchResultAvatar } from '../mlb/state/SearchBridgeContext'
import { WPBL_LEAGUE } from './league'
import { wpblFielderSource } from './fielders'
import { currentSeason, seasonCut, seasonGames, seasonsOnRecord } from './season'
import { wpblFinderQualify } from './finderQualify'
import { finderStoredLookup, readFinderStored } from './finderStored'
import type { WpblFieldingLine, WpblGame, WpblPlayer, WpblTeam } from './types'

export interface FindAsk {
  side: FinderBoardSide
  query: FinderQuery
  /** The year the link names, `'all'` for every season, or null for the board's own default. */
  season: number | 'all' | null
  /** The figure the link was asked for (`sort`), which a one-season answer leads with. */
  lead?: string | null
}

/** The question a WPBL Find link asks, or null when it is not one. The same params StatsView reads. */
export function findAskFromHref(href: string, teams: readonly Pick<WpblTeam, 'id'>[] = []): FindAsk | null {
  const url = new URL(href, 'https://sportydolphin.fun')
  if (url.pathname.replace(/\/+$/, '') !== '/wpbl/stats') return null
  const p = url.searchParams
  if (p.get('board') !== 'find') return null
  const s = p.get('side')
  const side: FinderBoardSide = s === 'pitching' || s === 'fielding' ? s : 'hitting'
  const raw = p.get('q')
  // A link's team is matched to the team the way the board does once the teams load, case aside.
  const club = (id: string | null) => (id ? teams.find(t => t.id.toLowerCase() === id.toLowerCase())?.id ?? id : null)
  const venue = p.get('venue')
  const games = p.get('games')
  const scope: SeasonScope = games === 'post' ? 'postseason' : games === 'all' ? 'all' : 'regular'
  const year = Number(p.get('season'))
  return {
    side,
    season: p.get('season') === 'all' ? 'all' : Number.isInteger(year) && year > 0 ? year : null,
    ...(p.get('sort') ? { lead: p.get('sort') } : {}),
    query: {
      conditions: decodeFinderQuery(raw, side),
      per: decodeFinderPer(raw),
      byClub: decodeFinderByClub(raw),
      ...decodeFinderCuts(raw),
      teamId: club(p.get('team')),
      oppId: club(p.get('opp')),
      venue: venue === 'home' || venue === 'away' ? venue : 'any',
      scope,
      batterId: p.get('bat'),
      pitcherId: p.get('pit'),
      playerId: p.get('by'),
    },
  }
}

/**
 * The answer to `href` in one line, or null when it is not a Find link or names a season the league
 * has not played. Reads what the board would: the season's lines, and the play log only for an inning
 * or a plate appearance (one season of it, often already in memory from the board or a first).
 * Uncapped, since a record's ties are counted over every match (`finderAnswerText`).
 */
export async function wpblFindAnswer(href: string, ctx: FindContext): Promise<string | null> {
  return (await wpblFindAnswerWithTarget(href, ctx))?.text ?? null
}

type FindContext = { schedule: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[]; eraInnings: number }

/**
 * The current season's plate-appearance lines, built in an idle moment ahead of the first question
 * that reads them. Built on demand, they were one task of about 110ms at phone speed, landing the
 * moment the reader stopped typing "hr with risp" (Nov 30, 2026). The same calls readFind makes, on
 * the same arrays, so `plateAppearanceLines` hands readFind this copy rather than building its own.
 * Once a session; a failed read tries again on the next question.
 *
 * IN STEPS, A FEW GAMES PER IDLE MOMENT (`plateAppearanceLinesInSteps`). Built whole in an idle
 * callback, the task still could not be cut short, and the reader was still typing: the keys after
 * "hr w" waited on it, a 230ms task at 4x CPU in the search-speed sweep (Dec 9, 2026).
 */
let warming: WpblGame[] | null = null
export function warmWpblFindAnswers(schedule: WpblGame[]): void {
  if (warming === schedule) return
  const season = currentSeason(schedule)
  if (season == null) return
  warming = schedule
  fetchWpblPlayLog(season)
    .then(plays => {
      if (warming !== schedule) return
      return plateAppearanceLinesInSteps(WPBL_LEAGUE, seasonCut(plays, schedule, season), seasonGames(schedule, season),
        () => new Promise<void>(resolve => whenIdle(resolve)))
    })
    .catch(() => { if (warming === schedule) warming = null })
}

/** `requestIdleCallback` where there is one (not Safari), a short timeout otherwise. */
function whenIdle(run: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (ric) ric(run, { timeout: 2000 })
  else setTimeout(run, 200)
}

/**
 * The answer, and the night or play it names when it names one (`finderAnswerRow`): that game's box
 * score on the line's team, or the play-by-play at the play for an inning or a plate appearance.
 */
export async function wpblFindAnswerWithTarget(href: string, ctx: FindContext): Promise<FindAnswer | null> {
  const read = await readFind(href, ctx)
  if (!read) return null
  const { result, side, query, ask } = read
  const row = finderAnswerRow(result, query)
  const game = row?.game ?? null
  let target: FindAnswer['target'] = null
  if (row && game) {
    const path = wpblGamePath(game, ctx.teams, ctx.schedule)
    const at = row.inning?.sequence
    if (at != null) {
      target = { href: `${path}#play-${at}`, play: true, open: () => requestPlay(game.id, at) }
    } else {
      const line = boxLineOf(row.player, side)
      const box = boxScoreOf(game, row.teamId, line)
      target = { href: `${path}${box.query}`, play: false, open: () => requestBoxScore(game.id, box.side, line) }
    }
  }
  return { text: finderAnswerText(result, side, query, ask.lead), target }
}

/**
 * The search box's preview card for a Find row: how often, then the latest five matches with the
 * team faced and the line, and who did it most. A season question ("most hr vs lefties") is a ranking
 * rather than a list of nights, so its rows are the board's top five in the board's order, and a record
 * ("most walks in an inning") is its figure and the top five by it (`finderRecord`). Read off the
 * same link and through the same engine as the row's count (`readFind`), so the two cannot disagree.
 * Null for a question that never happened: the row's "Never" is the whole answer.
 */
export async function wpblFindPreview(href: string, ctx: FindContext,
  avatarOf?: (playerId: string | null, name: string, teamId: string | null) => SearchResultAvatar | undefined): Promise<SearchPreview | null> {
  const read = await readFind(href, ctx)
  if (!read || !read.result.total) return null
  const { result, side, query, every } = read
  const abbr = (id: string | null) => (id ? ctx.teams.find(t => t.id === id)?.abbr ?? id : '')
  const col = finderColumns(side, query).find(c => c.key === result.headlineField)
  const nights = result.rows.filter(r => r.game)
  const dated = nights.length === result.rows.length && nights.length > 0
  // A RECORD IS RANKED, NOT DATED. "Most walks allowed in an inning" reaches Find as "BB at least 1",
  // and listed newest first the card showed five innings of one walk each under "Record 5" beside it.
  // A season's record is already the board's ranking, so only the dated lists change order.
  const record = query.per === 'season' ? null : finderRecord(result, query)
  const newest = (a: (typeof nights)[number], b: (typeof nights)[number]) =>
    b.game!.game_date.localeCompare(a.game!.game_date) || (b.inning?.sequence ?? 0) - (a.inning?.sequence ?? 0)
  const shown = dated
    ? [...nights].sort(record
      ? (a, b) => (b.values[record.field] ?? 0) - (a.values[record.field] ?? 0) || newest(a, b)
      : newest).slice(0, 5)
    : result.rows.slice(0, 5)
  const day = (iso: string) => {
    const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`)
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(every ? { year: '2-digit' } : {}), timeZone: 'UTC' })
  }
  const versus = (r: (typeof shown)[number]) => {
    const g = r.game
    if (!g) return null
    const home = r.teamId === g.home_team_id
    const opp = abbr(home ? g.away_team_id : g.home_team_id)
    return opp ? `${home ? 'vs' : 'at'} ${opp}` : null
  }
  const what = (r: (typeof shown)[number]) => (r.inning ? shortInning(r.detail) : r.detail || null)
  const where = (r: (typeof shown)[number]) => {
    if (!r.game) return r.season != null ? String(r.season) : undefined
    return [versus(r), what(r)].filter(Boolean).join(' · ')
  }
  // ONE PLAYER'S OWN NIGHTS name the game, not the player. "Whitmore vs Hunters" printed her name on
  // every line of its card, and the opponent, the part that differs, in small type under it (Dec 2026).
  // Only when the question named the player: a record one player happens to hold every row of still
  // names its holder, which is the answer.
  const asked = query.playerId ?? (side === 'pitching' ? query.pitcherId : query.batterId) ?? null
  const onePlayer = dated && !!asked && shown.every(r => r.player?.id === asked)
  // Who did it most, once there is more than one name to rank: a player's own question is all theirs.
  // A season's place, "T-2" when another row prints the same figure, as the ranking card marks it.
  const shownValues = result.rows.map(r => r.headlineDisplay)
  const place = (i: number) => {
    const first = shownValues.indexOf(shownValues[i])
    return `${shownValues.filter(v => v === shownValues[i]).length > 1 ? 'T-' : ''}${first + 1}`
  }
  const most = result.tally.length > 1 ? result.tally.slice(0, 3).filter(t => t.games > 1) : []
  const clubs = result.rows.every(r => !r.player)
  // EVERY MATCH TIES ON THE STAT ASKED ("grand slams", each one a home run), so the board orders by
  // the next stat that tells them apart (`flat`), pitches here. On a card with no heads to sort by,
  // a column of pitch counts under "P" read as the answer; the detail line says it instead.
  const figure = !result.flat || !!record
  // The column a record is ranked by, which the board's headline need not be.
  const recordCol = record && finderColumns(side, query).find(c => c.key === record.field)
  const shownCol = recordCol || col
  const valueOf = (r: (typeof shown)[number]) => (record ? displayFinderValue(side, record.field, r.values[record.field] ?? 0) : r.headlineDisplay)
  // A RECORD'S FACTS ARE THE RECORD. How often, first and last are of the bar ("at least 1"), so they
  // counted innings with a walk, and "Most" named whoever had the most innings with one.
  const facts = record
    ? [
        { label: 'Record', value: displayFinderValue(side, record.field, record.top) },
        ...(record.best.length > 1 ? [{ label: 'Tied', value: String(record.best.length) }] : []),
      ]
    : [
        { label: dated ? 'Times' : clubs ? 'Teams' : 'Players', value: String(result.total) },
        ...(result.span ? [{ label: 'Last', value: day(result.span.last.game_date) }, { label: 'First', value: day(result.span.first.game_date) }] : []),
        ...(most.length ? [{ label: 'Most', value: most.map(t => `${t.name} ${t.games}`).join(' · ') }] : []),
      ]
  return {
    lines: [],
    facts,
    table: {
      lead: dated ? 'Date' : '#', name: onePlayer ? 'Game' : clubs ? 'Team' : 'Player', column: figure ? shownCol?.unit ?? shownCol?.label ?? '' : '',
      rows: shown.map((r, i) => ({
        place: dated ? day(r.game!.game_date) : place(i),
        ...(onePlayer
          ? { title: versus(r) ?? r.name, subtitle: what(r) ?? undefined }
          : { title: r.name, subtitle: where(r), avatar: avatarOf?.(r.player?.id ?? null, r.name, r.teamId) }),
        value: figure ? valueOf(r) : '',
      })),
    },
  }
}

/**
 * "Bottom 4th · 7 R, 5 H" from an inning's or a plate appearance's full detail ("Bottom 4th: 7 R, 5 H,
 * 2 BB, 5 with two out, from 2 down, took the lead"): the half and the first two figures. The whole
 * line wrapped to three lines under each name on the card's narrow column and made it scroll.
 */
export function shortInning(detail: string): string | null {
  if (!detail) return null
  const at = detail.indexOf(': ')
  if (at < 0) return detail
  const half = detail.slice(0, at).split(',')[0].trim()
  const figures = detail.slice(at + 2).split(',').map(x => x.trim()).filter(Boolean).slice(0, 2).join(', ')
  return [half, figures].filter(Boolean).join(' · ')
}

interface FindRead { ask: FindAsk; side: FinderBoardSide; query: FinderQuery; every: boolean; result: ReturnType<typeof runFinder> }

/** The board's own answer to `href`: its lines, cut to its season, through its engine. */
async function readFind(href: string, ctx: FindContext): Promise<FindRead | null> {
  const ask = findAskFromHref(href, ctx.teams)
  if (!ask) return null
  const { side, query } = ask
  const seasons = seasonsOnRecord(ctx.schedule)
  // EVERY SEASON, as the board reads it (SeasonContext): only once there are two, and every row kept.
  const every = ask.season === 'all' && seasons.length > 1
  const season = every ? null : typeof ask.season === 'number' ? ask.season : currentSeason(ctx.schedule)
  if (!every && (season == null || !seasons.includes(season))) return null
  // Cut against the WHOLE schedule, never one season's games (src/wpbl/CLAUDE.md). Both keep their
  // identity from one call to the next, so the play-log lines are built once a season, not once a row.
  const cut = <T extends { game_id: string }>(rows: T[]): T[] => (season == null ? rows : seasonCut(rows, ctx.schedule, season))
  const games = season == null ? ctx.schedule : seasonGames(ctx.schedule, season)
  const fine = finderNeedsPlays(side, query)
  const [lines, fielding, plays, stored] = await Promise.all([
    fetchWpblAllLines(),
    side === 'fielding' ? fetchWpblAllFielding() : Promise.resolve<WpblFieldingLine[]>([]),
    // Null reads every season's log.
    fine ? fetchWpblPlayLog(season) : Promise.resolve<WpblLogPlay[] | null>(null),
    // The tracked stats, from the stored rows the board reads (finderStored.ts).
    finderAsksStored(side, query) ? readFinderStored(season == null ? seasons : [season], query.scope) : Promise.resolve(null),
  ])
  const log = plays ? cut(plays) : null
  // THE PLATE APPEARANCES IN STEPS, between the reader's keys, when this question reads them (both
  // directly and through `playTotals`). A row's answer is read while the reader is still typing, and
  // nothing warms these for a plain name: "whitmore" built them in one task of 345ms at 4x CPU on a
  // phone, with the totals on top (Dec 9, 2026). Built here, the store hands the same lines below.
  const pas = !!log && (query.per === 'pa' || seasonFromPas(side, query) || query.per === 'game' || query.per === 'season' || query.per === 'club')
  if (log && pas) await plateAppearanceLinesInSteps(WPBL_LEAGUE, log, games, () => new Promise<void>(resolve => setTimeout(resolve, 0)))
  const fielders = log && query.per === 'inning' && side === 'fielding'
    ? await wpblFielderSource(ctx.teams, ctx.players, [lines.batting, lines.pitching, fielding]) : null
  const result = runFinder(side, cut(lines.batting), cut(lines.pitching), ctx.players, games, query, Infinity, null, {
    eraInnings: ctx.eraInnings,
    regulationInnings: WPBL_LEAGUE.regulationInnings,
    ...wpblFinderQualify(ctx.teams, every ? ctx.schedule : games, every ? 'all' : null, query.scope, !!query.career),
    fielding: cut(fielding),
    innings: log && query.per === 'inning' && side === 'pitching' ? inningPitchingLines(WPBL_LEAGUE, log, games) : undefined,
    // A team's season carries its two-out runs, off its half-innings.
    teamInnings: log && (query.per === 'inning' || (query.per === 'season' && !!query.byClub)) && side === 'hitting' ? teamInningLines(WPBL_LEAGUE, log, games) : undefined,
    // A hitter's season against one arm, one pitcher or in a situation is summed from the plate
    // appearances too; left out, "hr off Whitmore" answered "Never" over a board listing four.
    plateAppearances: log && (query.per === 'pa' || seasonFromPas(side, query)) ? plateAppearanceLines(WPBL_LEAGUE, log, games) : undefined,
    fieldInnings: log && fielders && !query.byClub ? fieldingInningLines(log, games, fielders) : undefined,
    clubFieldInnings: log && fielders && query.byClub ? clubFieldingInningLines(log, games, fielders) : undefined,
    playTotals: log && (query.per === 'game' || query.per === 'season' || query.per === 'club') ? playTotals(WPBL_LEAGUE, log, games) : undefined,
    clubName: id => ctx.teams.find(t => t.id === id)?.name ?? id,
    stored: stored ? finderStoredLookup(side, stored) : undefined,
  })
  return { ask, side, query, every, result }
}
