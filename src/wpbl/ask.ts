// AN ANSWER PAGE'S QUESTION, as words in its address and back (Dec 7, 2026). See WPBL_ASK_BASE in
// routes.ts for why answers have pages at all.
//
// ONE ADDRESS PER QUESTION. The slug is written from the parser's reading, never from what a reader
// typed, so "most hr", "home run leaders" and "who leads in homers" all link to
// /wpbl/ask/most-home-runs-2026. `askSlugFor` tries a few phrasings of a reading and keeps the
// first whose words the parser reads back as that same reading, the way the search chips settle
// their choices (src/searchChips.ts): a phrasing the parser cannot read back is never an address.
// A slug that reads as a question but is not that question's own spelling still answers, with the
// canonical slug as its rel=canonical. One that reads as nothing is a 404.
//
// THE SEASON IS ALWAYS IN THE ADDRESS, so "Most home runs, 2026" stays true after 2027 starts and a
// shared link never changes meaning under the reader.
//
// RUNS IN A PAGES FUNCTION TOO (functions/wpbl/index.ts checks a slug before the page loads), so it
// imports nothing that reaches a Vite asset: the parser, the stats table's columns
// (league/leaderBoard.ts) and type-only imports. Team names come in as an argument for that reason;
// wpbl/constants.ts would bring the logos.
//
// LEADER RANKINGS ONLY, for now: a league-wide or one-team ranking of one stat in one season or its
// playoffs. Find questions and a player's stat in a split are the next kinds, and every-season
// rankings wait for a second season (with one, "all time" would be a copy of 2026).

import { parseLeaderText, parseTeamLeaderText, rankLowerBetter, type FinderClubAlias, type ParsedLeader, type RankSide } from '../league/finderParse'
import { boardColumn, boardFields, leaderTitle } from '../league/leaderBoard'
import type { LeaderAsk } from '../mlb/state/SearchBridgeContext'

/** A ranking an answer page shows: one stat, one season (or its playoffs), the league or one team. */
export interface WpblAskLeader {
  side: RankSide
  /** The finder field ("hr", "wrcPlus"). */
  field: string
  /** The stats table's column for it, which is what the answer is read from. */
  sort: string
  /** Null for the column's own order (best first); otherwise the order asked, when it is the other. */
  dir: 'asc' | 'desc' | null
  season: number
  post: boolean
  teamId: string | null
}

/** A team as the reader writes it: its id and every name for it (`WPBL_FINDER_CLUBS`'s shape). */
export interface AskTeam { id: string; city: string; name: string }

/** The aliases the parser matches a team by, the same four `WPBL_FINDER_CLUBS` builds. */
export const askClubs = (teams: readonly AskTeam[]): FinderClubAlias[] =>
  teams.map(t => ({ id: t.id, names: [t.id, t.city, t.name, `${t.city} ${t.name}`] }))

/** The board's own order for a stat is best first, so only the other order is worth keeping. */
function ownDir(side: RankSide, field: string, dir: 'asc' | 'desc' | null): 'asc' | 'desc' | null {
  if (!dir) return null
  const bestFirst = rankLowerBetter(side, field) ? 'asc' : 'desc'
  return dir === bestFirst ? null : dir
}

function reading(p: ParsedLeader, teamId: string | null): WpblAskLeader | null {
  if (p.season == null || p.career) return null
  const sort = boardColumn('wpbl', p.side, p.field)
  if (!sort) return null
  return { side: p.side, field: p.field, sort, dir: ownDir(p.side, p.field, p.dir), season: p.season, post: !!p.post, teamId }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The one team the words name, and the words without it; null when they name none or two. */
function teamIn(words: string, clubs: readonly FinderClubAlias[]): { teamId: string; rest: string } | null {
  let found: { teamId: string; rest: string } | null = null
  for (const c of clubs) {
    // Longest name first, so "Los Angeles Queens" goes whole rather than leaving "Queens" behind.
    for (const name of [...c.names].sort((a, b) => b.length - a.length)) {
      const re = new RegExp(`(?<![a-z0-9])${escape(name.toLowerCase())}(?![a-z0-9])`)
      if (!re.test(words)) continue
      if (found && found.teamId !== c.id) return null
      found = { teamId: c.id, rest: words.replace(re, ' ').replace(/\s+/g, ' ').trim() }
      break
    }
  }
  return found
}

/**
 * What a page's words ask, or null when they ask no ranking with a year. A team named makes it that
 * team's ranking ("most home runs hunters 2026"): the team comes off the words and the rest is read
 * as a league ranking, which the search's own team reader (`parseTeamLeaderText`) also accepts with
 * "leader" in it. Otherwise the first reading, which is the search box's first row for the words.
 */
export function readAskWords(words: string, clubs: readonly FinderClubAlias[]): WpblAskLeader | null {
  const text = words.toLowerCase()
  const team = teamIn(text, clubs)
  if (team) {
    const first = parseLeaderText(team.rest)[0]
    if (first) return reading(first, team.teamId)
    for (const { leader, teamId } of parseTeamLeaderText(text, clubs)) {
      const r = reading(leader, teamId)
      if (r) return r
    }
    return null
  }
  const first = parseLeaderText(text)[0]
  return first ? reading(first, null) : null
}

/** The words a slug spells ("most-home-runs-2026" is "most home runs 2026"). */
export const askWords = (slug: string): string => slug.replace(/-/g, ' ')

/** A slug's reading, or null. */
export const readAskSlug = (slug: string, clubs: readonly FinderClubAlias[]): WpblAskLeader | null =>
  readAskWords(askWords(slug), clubs)

/** "wRC+" is "wrc-plus", "K%" is "k-pct": every character the parser reads, in an address's alphabet. */
export function slugify(text: string): string {
  return text.toLowerCase()
    .replace(/\+/g, ' plus ').replace(/%/g, ' pct ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

export const sameAsk = (a: WpblAskLeader, b: WpblAskLeader): boolean =>
  a.side === b.side && a.field === b.field && a.dir === b.dir && a.season === b.season
  && a.post === b.post && a.teamId === b.teamId

/** "Most home runs", "Lowest ERA": the ranking's name without its season or team. */
export const askStatTitle = (r: WpblAskLeader): string =>
  leaderTitle({ side: r.side, field: r.field, dir: r.dir, season: r.season, career: false })

/** The page's heading: "Most home runs, 2026", "Lowest ERA, Hunters, 2026 playoffs". */
export function askTitle(r: WpblAskLeader, teamName: (id: string) => string | null): string {
  const team = r.teamId ? teamName(r.teamId) : null
  return [askStatTitle(r), team, `${r.season}${r.post ? ' playoffs' : ''}`].filter(Boolean).join(', ')
}

/**
 * The canonical slug for a reading, or null when no phrasing tried reads back as it (that ranking
 * gets no page, and search keeps linking its Stats board). The first phrasing is the plain name; the
 * others say which side a stat both sides have is on ("most strikeouts by a batter").
 */
export function askSlugFor(r: WpblAskLeader, clubs: readonly FinderClubAlias[]): string | null {
  const title = askStatTitle(r)
  const span = `${r.post ? 'playoffs ' : ''}${r.season}`
  const team = r.teamId ? clubs.find(c => c.id === r.teamId)?.names[2] ?? null : null
  if (r.teamId && !team) return null
  // The field's own key after the title's word ("Most gdp", "Highest k9"), for a label the parser
  // does not read back ("grounded into DP").
  const names = [title, `${title.split(' ')[0]} ${r.field}`]
  const sides = ['', ' by a pitcher', ' by a batter', ' pitching', ' hitting', ' overall']
  const stats = sides.flatMap(q => names.map(n => `${n}${q}`))
  const texts = stats.map(s => (team ? `${s} ${team} ${span}` : `${s} ${span}`))
  for (const text of texts) {
    const slug = slugify(text)
    const back = readAskSlug(slug, clubs)
    if (back && sameAsk(back, r)) return slug
  }
  return null
}

/** What the search's answers take: the stats table's column, order, season and team. */
export const askLeaderAsk = (r: WpblAskLeader): LeaderAsk => ({
  side: r.side, sort: r.sort, dir: r.dir, season: r.season, career: false,
  ...(r.post ? { post: true } : {}), ...(r.teamId ? { teamId: r.teamId } : {}),
})

// ── The indexed set ─────────────────────────────────────────────────────────────
//
// ONE RULE FOR THE PAGE, THE EDGE AND THE SITEMAP, so a page in the sitemap never says noindex and a
// noindex page is never submitted. Decided with the owner on Dec 7, 2026: the current season's
// league-wide ranking of each stat on the stats table, in the board's own order, about a hundred
// pages. A team's ranking, the playoffs and the reversed order still work and share, unindexed: each
// is a slice of an indexed page, and four teams times two orders times two scopes would be eight
// near-copies of every one. The sitemap lists the canonical spelling; a variant ("most-hr-2026")
// names it as canonical rather than saying noindex, which beside a canonical reads as a conflict.
// "Current" is the newest season with a final (`currentSeason`), so 2026's pages leave the set when
// 2027's first game goes final, which is when "most home runs 2026" stops being the question asked.
// The most-picked search rows (`command_palette_picked`) were in the plan too, but they live behind
// the owner's analytics, which the public sitemap job cannot read.

/** Whether a reading's page is in the indexed set for the season on record now. */
export const askIndexed = (r: WpblAskLeader, current: number | null): boolean =>
  current != null && r.season === current && !r.post && r.dir == null && r.teamId == null

/** Every page in the indexed set for a season, as canonical slug and reading. */
export function askIndexedPages(clubs: readonly FinderClubAlias[], season: number): { slug: string; ask: WpblAskLeader }[] {
  const out = new Map<string, WpblAskLeader>()
  for (const side of ['hitting', 'pitching', 'overall'] as const) {
    for (const field of boardFields('wpbl', side)) {
      const sort = boardColumn('wpbl', side, field)
      if (!sort) continue
      const r: WpblAskLeader = { side, field, sort, dir: null, season, post: false, teamId: null }
      const slug = askSlugFor(r, clubs)
      if (slug && !out.has(slug)) out.set(slug, r)
    }
  }
  return [...out].map(([slug, ask]) => ({ slug, ask }))
}

// ── Previews ────────────────────────────────────────────────────────────────────
//
// An unfurl and a search result show the top three without running the page. The edge cannot
// build a board (the engine reads through the browser's client and is too much work for a request),
// so `npm run ask-previews` builds each indexed page's top three with the page's own code
// (`wpblLeaderTop`) and publishes them as one small file that the edge reads from the build.

/** Where the previews are published, and read by functions/wpbl/index.ts. */
export const WPBL_ASK_PREVIEWS_PATH = '/wpbl-ask.json'

export interface AskPreviewRow { place: string; name: string; value: string; path: string | null }
export interface AskPreviews {
  season: number
  /** By canonical slug: the page's title, the column's label and the top three as the page ranks
   *  them. The title is here for the Discord bot's /ask suggestions, which would otherwise have to
   *  run askIndexedPages, about a hundred parses and over a Pages Function's CPU budget cold. */
  pages: Record<string, { title: string; column: string; top: AskPreviewRow[] }>
}

/** "Most home runs, 2026: 1. A 9, 2. B 7, T-3. C 6. …": the page's
 *  description, at the edge and on the page, or the plain title's when there are no rows yet. */
export function askDescription(title: string, top: readonly Pick<AskPreviewRow, 'place' | 'name' | 'value'>[]): string {
  if (top.length === 0) return `${title}. Women's Pro Baseball League leaders.`
  return `${title}: ${top.slice(0, 3).map(r => `${r.place}. ${r.name} ${r.value}`).join(', ')}. Women's Pro Baseball League leaders.`
}

/** A search row's ranking as a page's reading, once the row's season is known. */
export function askFromLeader(ask: LeaderAsk, field: string, season: number): WpblAskLeader | null {
  if (ask.career) return null
  return {
    side: ask.side, field, sort: ask.sort, dir: ownDir(ask.side, field, ask.dir),
    season: ask.season ?? season, post: !!ask.post, teamId: ask.teamId ?? null,
  }
}
