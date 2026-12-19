// The Discord bot's /search: one box that finds a player, a team, a season series, a game or a page
// of the site, and links to it. Words that read as a ranking are /ask's, so the caller hands them
// there (`searchReadsAsRanking`).
//
// NOT THE SITE'S SEARCH. The header search (app/useWpblSearch.ts) is a browser hook, and many of its
// answers read every box score, which a Pages Function on a 10ms CPU budget cannot. This finds what
// the bot already holds in its cached roster (players, teams, the schedule) plus a fixed list of
// pages, and links to them. The player match is the site's own (`searchPlayers`), so a name finds
// the same person here as in /player.
//
// Pure, beside discordAsk.ts, for the same reason: the Pages Function cannot be imported by a test,
// and what is posted to a public channel is worth testing. Nothing here may reach ./api or
// ./constants.
import { searchPlayers } from './playerSearch'
import { WPBL_PLAYERS_BASE, wpblGamePath, wpblPlayerPath, wpblSeriesPath, wpblTeamPath } from './routes'
import { sanitize, type DiscordReply } from './discordPlayerCard'
import type { AskGame, AskPlayer } from './discordAsk'
import type { WpblTeam } from './types'

const SITE = 'https://sportydolphin.fun'

/** Discord's caps: 25 suggestions, 100 characters for a suggestion's label and its value. */
const MAX_CHOICES = 25
const MAX_CHOICE = 100
/** How many results a reply lists. */
const TOP_N = 5
/** How many games between two teams a search lists, newest first. */
const GAMES_N = 3

export type SearchKind = 'player' | 'team' | 'series' | 'game' | 'page'

export interface SearchHit {
  kind: SearchKind
  /** What a picked suggestion sends back: `p:<id>`, `t:<id>`, `s:<id>,<id>`, `g:<id>` or `u:<path>`. */
  key: string
  label: string
  detail: string
  path: string
  /** The team whose color the reply takes, when there is one. */
  teamId?: string
  /** A player whose name was plainly meant (`searchPlayers`' confident band). */
  confident?: boolean
}

/**
 * The pages a search finds by name. `words` are what a reader might type for the page besides its
 * label. Every path is pinned to `public/_redirects` by the tests, so a page that moves or goes
 * cannot leave a dead link here.
 */
export const SEARCH_PAGES: readonly { path: string; label: string; words: string }[] = [
  { path: '/wpbl', label: 'Home', words: 'home wpbl' },
  { path: '/wpbl/schedule', label: 'Scores', words: 'schedule games results calendar' },
  { path: '/wpbl/standings', label: 'Standings', words: 'table records' },
  { path: '/wpbl/stats', label: 'Stats', words: 'leaders leaderboard' },
  { path: '/wpbl/teams', label: 'Teams', words: '' },
  { path: WPBL_PLAYERS_BASE, label: 'Players', words: 'roster everyone' },
  { path: '/wpbl/rosters', label: '2027 rosters', words: 'roster resign re-sign signings' },
  { path: '/wpbl/draft', label: '2027 Draft', words: 'pool picks' },
  { path: '/wpbl/draft/2026', label: '2026 Draft', words: 'picks results' },
  { path: '/wpbl/season/2026', label: '2026 season review', words: 'recap year' },
  { path: '/wpbl/scorigami', label: 'Scorigami', words: 'final scores' },
  { path: '/wpbl/matchups', label: 'Batter vs pitcher', words: 'matchups head to head' },
  { path: '/wpbl/pitches', label: 'Pitch explorer', words: 'pitches tracking trackman locations' },
  { path: '/wpbl/photos', label: 'Photos', words: 'pictures' },
  { path: '/wpbl/watch', label: 'Highlights', words: 'videos video watch clips condensed' },
  { path: '/wpbl/news', label: 'WPBL NOW', words: 'news' },
  { path: '/wpbl/reading', label: 'Reading', words: 'articles writing' },
  { path: '/wpbl/glossary', label: 'Glossary', words: 'rules definitions' },
  { path: '/wpbl/compare', label: 'Compare players', words: 'versus' },
  { path: '/wpbl/awards', label: 'Awards', words: 'vote mvp ballot' },
  { path: '/wpbl/league', label: 'About the league', words: 'about league' },
  { path: '/wpbl/sources', label: 'Data sources', words: 'sources' },
  { path: '/wpbl/data', label: 'Data download', words: 'download csv json' },
  { path: '/wpbl/api', label: 'API', words: 'feed developers' },
]

/** What an empty box offers: the tabs, then the teams. */
const EMPTY_PAGES = ['/wpbl/schedule', '/wpbl/standings', '/wpbl/stats', '/wpbl/teams', WPBL_PLAYERS_BASE, '/wpbl/watch']

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

interface Data { players: readonly AskPlayer[]; teams: readonly WpblTeam[]; games: readonly AskGame[] }

/** The teams the words name, by nickname, city or "city nickname", each once, in the words' order. */
function teamsNamed(words: string, teams: readonly WpblTeam[]): WpblTeam[] {
  const padded = ` ${words} `
  return teams
    .map(t => {
      const names = [fold(`${t.city} ${t.name}`), fold(t.name), fold(t.city), fold(t.abbr)].filter(Boolean)
      const at = Math.min(...names.map(n => { const i = padded.indexOf(` ${n} `); return i < 0 ? Infinity : i }))
      return { t, at }
    })
    .filter(x => x.at !== Infinity)
    .sort((a, b) => a.at - b.at)
    .map(x => x.t)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function dayLabel(date: string): string {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number)
  return y && m && d ? `${MONTHS[m - 1]} ${d}, ${y}` : date
}

function gameDetail(g: AskGame, teams: readonly WpblTeam[]): string {
  const name = (id: string) => teams.find(t => t.id === id)?.name ?? id
  if (g.status === 'final' && g.home_score != null && g.away_score != null) {
    return `${name(g.away_team_id)} ${g.away_score}, ${name(g.home_team_id)} ${g.home_score}`
  }
  return g.status === 'live' ? 'Live' : 'Scheduled'
}

function gameHit(g: AskGame, data: Data): SearchHit {
  const name = (id: string) => data.teams.find(t => t.id === id)?.name ?? id
  return {
    kind: 'game', key: `g:${g.id}`,
    label: `${name(g.away_team_id)} at ${name(g.home_team_id)}, ${dayLabel(g.game_date)}`,
    detail: gameDetail(g, data.teams),
    path: wpblGamePath(g, data.teams, data.games),
  }
}

function teamHit(t: WpblTeam, teams: readonly WpblTeam[]): SearchHit {
  return { kind: 'team', key: `t:${t.id}`, label: `${t.city} ${t.name}`, detail: 'Team', path: wpblTeamPath(t, teams), teamId: t.id }
}

function seriesHit(a: WpblTeam, b: WpblTeam, teams: readonly WpblTeam[]): SearchHit {
  const [x, y] = fold(a.name) <= fold(b.name) ? [a, b] : [b, a]
  return { kind: 'series', key: `s:${x.id},${y.id}`, label: `${x.name} vs ${y.name}`, detail: 'Season series', path: wpblSeriesPath(x, y, teams) }
}

function playerHit(p: AskPlayer, data: Data, confident: boolean): SearchHit {
  const team = data.teams.find(t => t.id === p.team_id)
  return {
    kind: 'player', key: `p:${p.id}`, label: p.name, detail: team ? `Player, ${team.name}` : 'Player',
    path: wpblPlayerPath(p, data.players), teamId: team?.id, confident,
  }
}

function pageHit(p: (typeof SEARCH_PAGES)[number]): SearchHit {
  return { kind: 'page', key: `u:${p.path}`, label: p.label, detail: 'Page', path: p.path }
}

/** Pages every typed word starts a word of (label or `words`). */
function pagesMatching(tokens: readonly string[]): SearchHit[] {
  if (tokens.length === 0) return []
  return SEARCH_PAGES
    .filter(p => {
      const hay = fold(`${p.label} ${p.words}`).split(' ')
      return tokens.every(t => hay.some(w => w.startsWith(t)))
    })
    .map(pageHit)
}

/**
 * Everything the words find, best first: a player plainly meant, the teams named, their season
 * series and latest games when two are named, the pages, then players only partly matched.
 */
export function searchSite(text: string, data: Data): SearchHit[] {
  const words = fold(text)
  if (!words) return []
  const tokens = words.split(' ')
  const out: SearchHit[] = []

  const playerHits = searchPlayers(text, data.players as AskPlayer[])
  const sure = playerHits.filter(h => h.confident)
  for (const h of sure) out.push(playerHit(h.player, data, true))

  const named = teamsNamed(words, data.teams)
  for (const t of named) out.push(teamHit(t, data.teams))
  if (named.length >= 2) {
    const [a, b] = named
    out.push(seriesHit(a, b, data.teams))
    const between = data.games
      .filter(g => (g.home_team_id === a.id && g.away_team_id === b.id) || (g.home_team_id === b.id && g.away_team_id === a.id))
      .filter(g => g.status !== 'scheduled')
      // A plain comparison, never localeCompare: its first call builds an ICU collator, 6.6ms of a
      // cold isolate's 10ms CPU budget (measured Dec 19, 2026). ISO dates order as strings anyway.
      .sort((x, y) => (x.game_date < y.game_date ? 1 : x.game_date > y.game_date ? -1 : 0))
      .slice(0, GAMES_N)
    for (const g of between) out.push(gameHit(g, data))
  }

  // A page is found by its own words, so a team's name does not also list every page.
  const rest = named.length ? tokens.filter(t => !named.some(n => fold(`${n.city} ${n.name} ${n.abbr}`).split(' ').includes(t))) : tokens
  if (rest.length === tokens.length) out.push(...pagesMatching(tokens))

  if (sure.length === 0) for (const h of playerHits) out.push(playerHit(h.player, data, false))

  const seen = new Set<string>()
  return out.filter(h => !seen.has(h.key) && !!seen.add(h.key))
}

/**
 * Whether the words go to /ask instead: they read as a ranking (the caller's `readAsk`), and they
 * name no player plainly and no page by its label. "Hunters home runs" is a ranking; "Stats" and
 * "Kelsie Whitmore" are not, whatever the ranking reader makes of them.
 */
export function searchReadsAsRanking(text: string, hits: readonly SearchHit[], readsAsRanking: boolean): boolean {
  if (!readsAsRanking) return false
  const words = fold(text)
  return !hits.some(h => h.confident || (h.kind === 'page' && fold(h.label) === words))
}

/** The hit a picked suggestion names, or null when the value is typed words rather than a pick. */
export function searchPicked(value: string, data: Data): SearchHit | null {
  const m = /^([ptsgu]):(.+)$/.exec(value.trim())
  if (!m) return null
  const [, kind, id] = m
  if (kind === 'p') { const p = data.players.find(x => x.id === id); return p ? playerHit(p, data, true) : null }
  if (kind === 't') { const t = data.teams.find(x => x.id === id); return t ? teamHit(t, data.teams) : null }
  if (kind === 's') {
    const [a, b] = id.split(',').map(x => data.teams.find(t => t.id === x))
    return a && b ? seriesHit(a, b, data.teams) : null
  }
  if (kind === 'g') { const g = data.games.find(x => x.id === id); return g ? gameHit(g, data) : null }
  const page = SEARCH_PAGES.find(p => p.path === id)
  return page ? pageHit(page) : null
}

function embedColor(team: WpblTeam | undefined): number | undefined {
  const hex = (team?.color ?? '').replace('#', '').trim()
  return /^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : undefined
}

/** One result: its name, linked, and what it is. A player picked goes to the /player card instead. */
export function buildSearchHitReply(hit: SearchHit, teams: readonly WpblTeam[]): DiscordReply {
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: hit.label,
      url: `${SITE}${hit.path}`,
      color: embedColor(teams.find(t => t.id === hit.teamId)),
      description: hit.detail,
      footer: { text: 'WPBL · sportydolphin.fun' },
    }],
  }
}

/** Several results, each linked, best first. */
export function buildSearchListReply(text: string, hits: readonly SearchHit[]): DiscordReply {
  return {
    allowed_mentions: { parse: [] },
    embeds: [{
      title: `Search: ${sanitize(text)}`,
      description: hits.slice(0, TOP_N).map(h => `[${h.label}](${SITE}${h.path}) · ${h.detail}`).join('\n'),
      footer: { text: 'WPBL · sportydolphin.fun' },
    }],
  }
}

/** Read by the tests, so an example that stops finding anything fails there rather than in a channel. */
export const SEARCH_EXAMPLES = ['Hunters', 'Firebells vs Queens', 'standings', 'most home runs']

/** Nothing found. Ephemeral: a miss is between the reader and the bot. */
export function buildSearchMissReply(text: string): DiscordReply {
  return {
    allowed_mentions: { parse: [] },
    flags: 64,
    content: [`Nothing matched **${sanitize(text)}**.`, '', 'Try:', ...SEARCH_EXAMPLES.map(e => `• ${e}`)].join('\n'),
  }
}

/**
 * Suggestions while typing: the ranking the words read as first (`ranking`, from the caller's
 * readAsk, valued as the words so a pick reads back the same way), then what the words find. An
 * empty box offers the tabs and the teams.
 */
export function searchChoices(
  text: string,
  data: Data,
  ranking: string | null,
): { name: string; value: string }[] {
  const words = text.trim()
  const out: { name: string; value: string }[] = []
  if (!words) {
    for (const path of EMPTY_PAGES) {
      const p = SEARCH_PAGES.find(x => x.path === path)
      if (p) out.push({ name: `${p.label} · Page`, value: `u:${p.path}` })
    }
    for (const t of data.teams) out.push({ name: `${t.city} ${t.name} · Team`, value: `t:${t.id}` })
  } else {
    if (ranking) out.push({ name: `${ranking} · Ranking`, value: words })
    for (const h of searchSite(words, data)) out.push({ name: `${h.label} · ${h.detail}`, value: h.key })
  }
  return out.slice(0, MAX_CHOICES).map(o => ({ name: o.name.slice(0, MAX_CHOICE), value: o.value.slice(0, MAX_CHOICE) }))
}
