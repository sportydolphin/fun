// The WPBL section's URL map: one path per tab.
//
// WHY THIS IS ITS OWN MODULE, AND WHY IT IMPORTS (ALMOST) NOTHING. Three eagerly-loaded places need
// to agree on these paths: the shell's router in src/App.tsx, the per-route tags in
// src/seo.ts, and WpblApp itself. WpblApp is a `lazy()` chunk, so importing the map from
// there would drag the whole WPBL bundle into the entry chunk and undo the code splitting.
// Keeping it dependency-free also keeps it usable from the Pages Functions and from build
// scripts (the sitemap), neither of which can load anything that touches Vite assets: the
// same reasoning that keeps constants.ts out of the recap engine.
//
// PATHS, NOT A QUERY STRING. A query string is one URL as far as a search engine is concerned,
// so `/wpbl?view=standings` would give the whole section a single title, description and
// canonical, and Google exactly one WPBL page it could rank. Paths give each tab its own. The
// legacy spelling still resolves: functions/wpbl/index.ts 301s it here, so old shared links and
// notification payloads keep working.

// The one exception to the no-imports rule. slug.ts is itself dependency-free, and it is
// deliberately the single definition of name-to-slug shared by the app and the Pages
// Function, so re-deriving it here is exactly the drift that file exists to prevent.
//
// THE `.ts` IS LOAD-BEARING. This module is reached from Deno inside `wpbl-ingest`
// (announce-final.ts builds a game's URL for the Discord recap), and Deno resolves a local
// specifier literally: extensionless, it simply does not find the file, and the ingest's
// announce step fails at import time. Vite and esbuild both accept the explicit extension,
// and tsconfig has `allowImportingTsExtensions`, so it costs the other two builds nothing.
import { slugifyName } from './slug.ts'
import { NEWS_PAGE, NEWS_DESK_PAGE, newsStorySlugFromPath } from './news/paths.ts'

export type WpblView = 'home' | 'schedule' | 'standings' | 'stats' | 'teams'

/** Tab order, which is also the order the mobile pager swipes through. */
export const WPBL_NAV: { key: WpblView; label: string }[] = [
  { key: 'home',      label: 'Home' },
  // "Scores", as MLB's is, over the same `schedule` key and path: the page is the season's games
  // with their results, and a reader looking for last night's score reads the tab bar for that
  // word. The path stays /wpbl/schedule, the URL the search engines have indexed.
  { key: 'schedule',  label: 'Scores' },
  { key: 'standings', label: 'Standings' },
  { key: 'stats',     label: 'Stats' },
  { key: 'teams',     label: 'Teams' },
]

export const WPBL_BASE = '/wpbl'

/** Home is the section root; every other tab hangs off it. */
export function wpblPathFor(view: WpblView): string {
  return view === 'home' ? WPBL_BASE : `${WPBL_BASE}/${view}`
}

export const isWpblView = (v: unknown): v is WpblView => WPBL_NAV.some(n => n.key === v)

// Tracking is a stat group inside Stats rather than a tab. Any old bookmark, shared link, or
// restored history snapshot still naming it lands on Stats instead of falling back to Home.
// `wasTracking` tells the caller to open Stats *on* that group.
export const WPBL_LEGACY_TRACKING = 'tracking'

export function normalizeWpblView(v: unknown): { view: WpblView; wasTracking: boolean } {
  if (v === WPBL_LEGACY_TRACKING) return { view: 'stats', wasTracking: true }
  return { view: isWpblView(v) ? v : 'home', wasTracking: false }
}

/**
 * The tab a pathname names, or null if the path is not a WPBL tab at all.
 *
 * Null rather than a fallback to 'home' on purpose: the caller in App.tsx uses it to decide
 * whether this path belongs to the section, and `/wpbl/api` is a sibling route with its own
 * page rather than a tab. Collapsing an unknown path to Home there would swallow the API
 * docs, and would also make every mistyped `/wpbl/anything` render the section instead of
 * the 404 it gets.
 */
export function wpblViewFromPath(pathname: string): WpblView | null {
  const p = pathname.replace(/\/+$/, '') || '/'
  if (p === WPBL_BASE) return 'home'
  if (!p.startsWith(`${WPBL_BASE}/`)) return null
  const rest = p.slice(WPBL_BASE.length + 1)
  return isWpblView(rest) ? rest : null
}

/**
 * The tab to light for an address opened cold: a tab's own, Scores for a game and Teams for a player,
 * whose page names its team over the band. Without this a shared link lit Home, which the reader was
 * never on. A page opened from a tab keeps that tab lit instead (WpblApp).
 */
export function wpblTabForPath(pathname: string): WpblView | null {
  return wpblViewFromPath(pathname)
    ?? (wpblGameSlugFromPath(pathname) ? 'schedule' : wpblPlayerSlugFromPath(pathname) ? 'teams' : null)
}

/** Every tab URL, for the sitemap and for tests that pin the two lists together. */
export const WPBL_VIEW_PATHS = WPBL_NAV.map(n => wpblPathFor(n.key))

// ─── Player pages ─────────────────────────────────────────────────────────────
//
// A player is a modal over whichever tab you opened it from, but it gets ONE canonical URL
// regardless: /wpbl/players/denae-benites, never /wpbl/stats?player=<uuid>. Two reasons.
// A uuid says nothing to a reader or to a search engine, and the same player reachable from
// five tabs under five URLs is five near-duplicate pages competing with each other.

export const WPBL_PLAYERS_BASE = '/wpbl/players'

/** The shape a player needs to have to get a URL. Structural so callers can pass a full
 *  WpblPlayer row, a search hit, or the two columns the edge function reads. */
export interface WpblSluggable { id: string; name: string }

/**
 * The canonical slug for a player, which is their name unless that is ambiguous.
 *
 * Today the roster is 118 names with no collisions at all, but "unique by name" is a
 * property of the current roster rather than a rule, and the failure it would cause is the
 * bad kind: two players silently sharing a URL, one of them unreachable, with nothing
 * logged. So when a name IS shared, EVERY player holding it takes the id-suffixed form and
 * the bare slug resolves to nobody (see findWpblPlayerBySlug). Serving a 404 for a genuinely
 * ambiguous URL is recoverable; quietly serving the wrong player is not.
 *
 * `roster` is required for that reason: uniqueness cannot be judged from one row.
 */
export function wpblPlayerSlug(player: WpblSluggable, roster: readonly WpblSluggable[]): string {
  const base = slugifyName(player.name)
  if (!base) return player.id
  const shared = (slugCounts(roster).get(base) ?? 0) > 1
  return shared ? `${base}-${player.id.slice(0, 8)}` : base
}

// How many players on a roster hold each slug, counted once per roster array. A filter per link
// made every list of player links quadratic in the roster (and findWpblPlayerBySlug cubic). The
// length check covers a caller that pushes onto an array it already asked about.
const countsByRoster = new WeakMap<readonly WpblSluggable[], { n: number; counts: Map<string, number> }>()
function slugCounts(roster: readonly WpblSluggable[]): Map<string, number> {
  const hit = countsByRoster.get(roster)
  if (hit && hit.n === roster.length) return hit.counts
  const counts = new Map<string, number>()
  for (const p of roster) { const s = slugifyName(p.name); counts.set(s, (counts.get(s) ?? 0) + 1) }
  countsByRoster.set(roster, { n: roster.length, counts })
  return counts
}

export function wpblPlayerPath(player: WpblSluggable, roster: readonly WpblSluggable[]): string {
  return `${WPBL_PLAYERS_BASE}/${wpblPlayerSlug(player, roster)}`
}

/** The slug a pathname names, or null if it is not a player URL. */
export function wpblPlayerSlugFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_PLAYERS_BASE}/`)) return null
  const rest = p.slice(WPBL_PLAYERS_BASE.length + 1)
  // One segment only: /wpbl/players/a/b is not a player, it is a typo.
  return rest && !rest.includes('/') ? decodeURIComponent(rest) : null
}

/** Resolve a slug back to a player, or null. Null covers both "no such player" and "that
 *  name is shared, so the bare slug does not identify anyone". */
export function findWpblPlayerBySlug<T extends WpblSluggable>(
  slug: string,
  roster: readonly T[],
): T | null {
  const want = slug.toLowerCase()
  const hits = roster.filter(p => wpblPlayerSlug(p, roster) === want)
  return hits.length === 1 ? hits[0] : null
}

// ─── The fan awards ballot ────────────────────────────────────────────────────
//
// A MODAL WITH A URL, ON THE SAME TERMS AS A PLAYER OR A GAME. Without an address the only way to
// send somebody to the ballot would be "go to /wpbl, scroll to Fan awards, press Vote", and a poll
// has to be linkable, into a Discord message or a Bluesky post, by somebody who is not going to
// narrate three steps.
//
// NOT A SIXTH TAB, deliberately. WPBL_NAV is the section's nav and the mobile pager's swipe
// order, so a tab is a permanent cost paid by every reader on every visit for a card that Home
// already carries. This is the player-page pattern instead: the section owns the route, the
// route opens a modal over a tab, and Back closes it.
//
// NOT A SIBLING PAGE like /wpbl/api either, which is the other shape available. That one renders
// outside WpblApp, and the ballot needs the roster, the schedule, both stat tables, the fielding
// lines and the MVP race to build its shortlists: every one of those is already loaded and cached
// behind Home, and a standalone page would fetch the lot a second time to draw the same names.

export const WPBL_AWARDS_PATH = '/wpbl/awards'

/** Whether a pathname is the ballot. Trailing slash tolerated here the same way every other
 *  matcher in this file tolerates it; `_redirects` folds it with a 301 in production, but a
 *  popstate can still hand us either spelling. */
export const isWpblAwardsPage = (pathname: string): boolean =>
  (pathname.replace(/\/+$/, '') || '/') === WPBL_AWARDS_PATH

/**
 * Every path WpblApp itself renders: the tabs, plus a player page, which is a modal the
 * section opens over a tab and so is still the section's own route.
 *
 * It is exported because two places in two files have to agree on it. App.tsx uses it to decide
 * whether to MOUNT the section; WpblApp's popstate handler uses it to decide whether a Back or
 * Forward belongs to the section or is the shell swapping between MLB and WPBL.
 * `wpblViewFromPath` alone is null for /wpbl/players/<slug>, so a handler testing only that would
 * drop every pop that LANDS on a player page: the address bar would move to the player's URL and
 * the modals would stay as they were (reachable by Forward onto any player, and by Back out of a
 * game opened from a player's game log).
 *
 * The players INDEX is deliberately not here. It is a page of its own, not a tab with a modal
 * over it, and App.tsx routes it separately.
 */
export const wpblAppOwnsPath = (pathname: string): boolean =>
  wpblViewFromPath(pathname) !== null
  || wpblPlayerSlugFromPath(pathname) !== null
  || wpblGameSlugFromPath(pathname) !== null
  || wpblTeamSlugFromPath(pathname) !== null
  || isWpblAwardsPage(pathname)

// ─── Game pages ───────────────────────────────────────────────────────────────
//
// A `?game=<uuid>` deep link is not the same thing as having a page. seo.ts canonicalizes a query
// string back to the tab underneath on purpose (a hundred shared game links must not read as a
// hundred near-duplicates of Schedule), so a game reachable only by query would be unindexable
// and would give the schedule cards no href.
//
// So a game gets the same treatment a player got: one canonical path, readable, with the date and
// both teams in it, so a pasted link says what it is before anyone opens it. The recaps are also
// the section's most durable content once the feed stops.

export const WPBL_GAMES_BASE = '/wpbl/games'

/** What a game needs to have to get a URL. Structural, like WpblSluggable: a full row, a
 *  schedule entry, or the four columns the edge function reads all satisfy it. */
export interface WpblSluggableGame {
  id: string
  /** 'YYYY-MM-DD'. The date is the first thing in the slug because it is what sorts, what
   *  disambiguates a rematch, and what a reader scans for. */
  game_date: string
  home_team_id: string
  away_team_id: string
}

/** Just enough of a team to name it in a URL. */
export interface WpblSluggableTeam { id: string; name: string }

/** Team nickname, slugged: 'Hunters' → 'hunters'. Falls back to the team id (which IS the
 *  abbreviation) so a game whose team is missing from `teams` still gets a stable slug
 *  rather than a hole in the middle of one.
 *
 *  EXPORTED because it names two URL shapes rather than one: the team in a game slug
 *  ('...-heights-at-firebells') and the team's own page ('/wpbl/teams/firebells'). Two
 *  spellings of one team would be the shape of drift slug.ts exists to prevent, and would
 *  show up as a team page that a game link cannot agree with. */
export function teamSlug(teamId: string, teams: readonly WpblSluggableTeam[]): string {
  const t = teams.find(x => x.id === teamId)
  return slugifyName(t?.name ?? teamId) || teamId.toLowerCase()
}

/** The date-and-matchup part, before any disambiguation. Away first, the way a box score
 *  and every scoreboard on the site already read it. */
function gameSlugBase(game: WpblSluggableGame, teams: readonly WpblSluggableTeam[]): string {
  const date = String(game.game_date ?? '').slice(0, 10)
  return `${date}-${teamSlug(game.away_team_id, teams)}-at-${teamSlug(game.home_team_id, teams)}`
}

/**
 * The canonical slug for a game, which is its date and matchup unless that is ambiguous.
 *
 * Date plus an ordered pair of teams separates every game the league has scheduled,
 * including the postseason, where a best-of-five is five dates for one pairing. The one
 * shape it does NOT separate is a true doubleheader, which the league has not played and may
 * never; the rule is here because "unique by date and matchup" is a property of the current
 * schedule rather than something the format guarantees, and the failure it would cause is
 * the silent kind. So exactly as with a shared player name, when a base slug IS shared every
 * game holding it takes the id-suffixed form and the bare slug resolves to nobody. Serving a
 * 404 for a genuinely ambiguous URL is recoverable; quietly serving the wrong game, with the
 * wrong final score under a title naming the right one, is not.
 *
 * `schedule` is required for that reason: uniqueness cannot be judged from one row.
 */
export function wpblGameSlug(
  game: WpblSluggableGame,
  teams: readonly WpblSluggableTeam[],
  schedule: readonly WpblSluggableGame[],
): string {
  const base = gameSlugBase(game, teams)
  const shared = schedule.filter(g => gameSlugBase(g, teams) === base).length > 1
  return shared ? `${base}-${game.id.slice(0, 8)}` : base
}

export function wpblGamePath(
  game: WpblSluggableGame,
  teams: readonly WpblSluggableTeam[],
  schedule: readonly WpblSluggableGame[],
): string {
  return `${WPBL_GAMES_BASE}/${wpblGameSlug(game, teams, schedule)}`
}

/** The slug a pathname names, or null if it is not a game URL. One segment only, for the
 *  same reason as a player: /wpbl/games/a/b is a typo, not a game. */
export function wpblGameSlugFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_GAMES_BASE}/`)) return null
  const rest = p.slice(WPBL_GAMES_BASE.length + 1)
  return rest && !rest.includes('/') ? decodeURIComponent(rest) : null
}

/** Resolve a slug back to a game, or null. Null covers both "no such game" and "that date
 *  and matchup is shared, so the bare slug does not identify one". */
export function findWpblGameBySlug<T extends WpblSluggableGame>(
  slug: string,
  schedule: readonly T[],
  teams: readonly WpblSluggableTeam[],
): T | null {
  const want = slug.toLowerCase()
  const hits = schedule.filter(g => wpblGameSlug(g, teams, schedule) === want)
  return hits.length === 1 ? hits[0] : null
}

// ─── Short share links ────────────────────────────────────────────────────────
//
// `/p/<code>` and `/g/<code>`, resolved at the edge (functions/p, functions/g) and 30x'd to the
// canonical player/game page. For pasting into a DM or a post where the readable
// /wpbl/players/<slug> form is longer than the sentence around it.
//
// THE CODE IS THE FIRST 8 HEX OF THE ROW'S UUID, so it needs no storage and no new write path: it
// is derived from the id every surface already holds, which makes a short link just a shorter
// spelling of the legacy ?player=/?game= deep link the edge has always resolved. 32 bits is
// unique across the 118-row roster and the season's ~40 games by a wide margin; the resolver
// (findByShortCode) refuses an ambiguous prefix rather than guess, exactly as the slug resolvers
// refuse a shared name. Lives in this dependency-free module so the Pages Functions can import it.
//
// The unfurl survives because the 30x lands on the canonical path, which functions/wpbl/index.ts
// still OG-rewrites: every major unfurler follows the redirect. See ARCHITECTURE.md §share links.
export const WPBL_SHORT_PLAYER_BASE = '/p'
export const WPBL_SHORT_GAME_BASE = '/g'
const SHORT_CODE_LEN = 8

/** The query marker the edge adds to the redirect target so the landed SPA can count a
 *  short-link open through the ordinary browser analytics path (functions → WpblApp), rather
 *  than the edge taking on a database write of its own. It rides only to the client: the OG
 *  rewrite still sets og:url to the clean canonical, and WpblApp strips it on the first history
 *  rewrite, so it never becomes the page's indexed identity nor gets shared onward. */
export const WPBL_SHORT_REF_PARAM = 'ref'
export const WPBL_SHORT_REF_VALUE = 'short'

/** The share code for a row: the first 8 hex of its uuid, lower-cased and dash-stripped. */
export function wpblShortCode(id: string): string {
  return id.replace(/-/g, '').slice(0, SHORT_CODE_LEN).toLowerCase()
}

export function wpblPlayerShortPath(player: { id: string }): string {
  return `${WPBL_SHORT_PLAYER_BASE}/${wpblShortCode(player.id)}`
}
export function wpblGameShortPath(game: { id: string }): string {
  return `${WPBL_SHORT_GAME_BASE}/${wpblShortCode(game.id)}`
}

/** The code a short pathname names, or null. One segment of hex only: /p/a/b is a typo and /p/xyz
 *  is not a code, and the edge 404s both rather than serve the app shell (Cloudflare's `*` matches
 *  across slashes, the guard every routed subtree here carries). */
function shortCodeFromPath(pathname: string, base: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${base}/`)) return null
  const rest = p.slice(base.length + 1)
  return rest && !rest.includes('/') && /^[0-9a-f]{1,32}$/i.test(rest) ? rest.toLowerCase() : null
}
export const wpblShortPlayerCodeFromPath = (pathname: string): string | null =>
  shortCodeFromPath(pathname, WPBL_SHORT_PLAYER_BASE)
export const wpblShortGameCodeFromPath = (pathname: string): string | null =>
  shortCodeFromPath(pathname, WPBL_SHORT_GAME_BASE)

/** Resolve a code to the one row whose uuid starts with it, or null if none match or MORE than
 *  one does. Ambiguity is a 404, never a guess: two rows sharing an 8-hex prefix will not happen
 *  at this scale, but a hand-shortened code might, and serving the wrong player is the one
 *  outcome worse than serving none. */
export function findByShortCode<T extends { id: string }>(code: string, rows: readonly T[]): T | null {
  const c = code.toLowerCase()
  let hit: T | null = null
  for (const r of rows) {
    if (r.id.replace(/-/g, '').toLowerCase().startsWith(c)) {
      if (hit) return null
      hit = r
    }
  }
  return hit
}

/** The players index, which exists mainly so every player page has something linking to it.
 *  @alias of WPBL_PLAYERS_BASE, named for what a link to it means. */
export const WPBL_PLAYERS_INDEX = WPBL_PLAYERS_BASE

export const isWpblPlayersIndex = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_PLAYERS_BASE

// ─── Team pages ───────────────────────────────────────────────────────────────
//
// Selecting a team on the Teams tab opens a whole page of content: results, team stats, lineup
// history, pitching usage, both leader boards and the full roster. Without a URL it could not be
// indexed, linked from a recap or the Discord bot, or sent to anyone as "the Firebells page", and
// its cards would have no href to give.
//
// Four teams is four more indexable pages, and each one is a hub: a roster of ~18 names is a
// crawl path to the player pages that are the section's retention event, which Googlebot can
// otherwise only reach from a handful of links on Home and the players index.
//
// The slug is the nickname, the same one `teamSlug` already puts in every game URL, so
// /wpbl/games/2026-08-30-heights-at-firebells and /wpbl/teams/firebells name the team the
// same way. Unlike players and games there is no ambiguity rule here: there are four teams,
// their nicknames differ, and if the league ever adds a team that collides the fix belongs in
// slugifyName rather than in a disambiguation suffix nobody would ever see.

export const WPBL_TEAMS_BASE = '/wpbl/teams'

export function wpblTeamPath(team: WpblSluggableTeam, teams: readonly WpblSluggableTeam[]): string {
  return `${WPBL_TEAMS_BASE}/${teamSlug(team.id, teams)}`
}

/** The slug a pathname names, or null if it is not a team URL. `/wpbl/teams` itself is the
 *  tab and returns null, the same way the players index is not a player. */
export function wpblTeamSlugFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_TEAMS_BASE}/`)) return null
  const rest = p.slice(WPBL_TEAMS_BASE.length + 1)
  // One segment only: /wpbl/teams/a/b is a typo, not a team. Cloudflare's `*` matches across
  // slashes, so without this the wildcard in _redirects would make every such typo an
  // indexable page, which is the hole /wpbl/players/* was patched for.
  return rest && !rest.includes('/') ? decodeURIComponent(rest) : null
}

/** Resolve a slug back to a team, or null when it names none. */
export function findWpblTeamBySlug<T extends WpblSluggableTeam>(
  slug: string,
  teams: readonly T[],
): T | null {
  const want = slug.toLowerCase()
  return teams.find(t => teamSlug(t.id, teams) === want) ?? null
}

// ─── Season series pages ──────────────────────────────────────────────────────
//
// One page per pairing of teams, at /wpbl/series/firebells-vs-hunters: the record, every meeting,
// the leaders in those games and the batter-vs-pitcher matchups between the two. Four teams make
// six pairings, so unlike a player comparison these ARE in the sitemap: six durable pages a reader
// can search for by name, not a doorway's worth of machine-made pairs.
//
// ONE URL PER PAIR, the two slugs in alphabetical order. The reversed spelling is a 301 in
// _redirects rather than a second page, the same rule a comparison follows through its Function;
// here the pairs can be written out, so no Function stands behind them, as with the team pages.

export const WPBL_SERIES_BASE = `${WPBL_BASE}/series`

/** The canonical path for a pairing, whichever order the teams are passed in. */
export function wpblSeriesPath(a: WpblSluggableTeam, b: WpblSluggableTeam, teams: readonly WpblSluggableTeam[]): string {
  const slugs = [teamSlug(a.id, teams), teamSlug(b.id, teams)].sort()
  return `${WPBL_SERIES_BASE}/${slugs[0]}${WPBL_COMPARE_JOIN}${slugs[1]}`
}

/** Every pairing's canonical path, for the sitemap, _redirects and the tests. */
export function wpblSeriesPaths(teams: readonly WpblSluggableTeam[]): string[] {
  const out: string[] = []
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) out.push(wpblSeriesPath(teams[i], teams[j], teams))
  }
  return out.sort()
}

/** The slug a pathname names, or null if it is not a series URL. One segment only, for the
 *  reason `wpblTeamSlugFromPath` gives. */
export function wpblSeriesSlugFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_SERIES_BASE}/`)) return null
  const rest = p.slice(WPBL_SERIES_BASE.length + 1)
  return rest && !rest.includes('/') ? decodeURIComponent(rest) : null
}

export const isWpblSeriesPage = (pathname: string) => wpblSeriesSlugFromPath(pathname) !== null

/** The two teams a slug names, in the slug's order, or null unless it names two different teams. */
export function findWpblSeriesPair<T extends WpblSluggableTeam>(slug: string, teams: readonly T[]): [T, T] | null {
  const want = slug.toLowerCase()
  const i = want.indexOf(WPBL_COMPARE_JOIN)
  if (i === -1) return null
  const a = findWpblTeamBySlug(want.slice(0, i), teams)
  const b = findWpblTeamBySlug(want.slice(i + WPBL_COMPARE_JOIN.length), teams)
  return a && b && a.id !== b.id ? [a, b] : null
}

// ─── Comparison pages ─────────────────────────────────────────────────────────
//
// Two players side by side, at /wpbl/compare/denae-benites-vs-molly-paddison. The pair is in
// the path rather than in a query string for the same reason the tabs stopped being `?view=`:
// a query string is one URL to a search engine, so every pair would have been one page.
//
// NOTHING HERE GOES IN THE SITEMAP, and that is a decision rather than an omission. 118
// players is 6,903 pairs, which would bury the section's ~125 real URLs under machine-made
// pages a reader never asked for; that is what a doorway page is, and Google treats it as one.
// These pages are indexable and are discovered the way a page should be, by somebody linking
// to one. See scripts/build-sitemap.ts, which lists the picker and nothing under it.

export const WPBL_COMPARE_BASE = `${WPBL_BASE}/compare`

/** The join between the two slugs. A word rather than a character because it has to survive
 *  being read: "benites-vs-paddison" says what the page is, "benites--paddison" does not. */
export const WPBL_COMPARE_JOIN = '-vs-'

export const isWpblComparePicker = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_COMPARE_BASE

/** Every path the compare page renders: the picker, a half-made choice, and a pair. The slug
 *  is NOT resolved here, deliberately: this decides which component mounts, and the roster it
 *  would need to resolve against arrives several hundred milliseconds later. A slug naming
 *  nobody has already been answered 404 at the edge; reaching here means a client-side push,
 *  and the picker is the right thing to show for one. */
export const isWpblComparePage = (pathname: string) =>
  isWpblComparePicker(pathname) || wpblCompareSlugFromPath(pathname) !== null

/**
 * The URL for a pair, in the ORDER IT WAS BUILT: `a` on the left, `b` on the right.
 *
 * Not forced into alphabetical order, which would cost the reader the one thing they
 * expressed: start from Zoe's page, add Ada, and a sorted pair moves the player you started
 * from to the right. The order the reader built survives into the URL and the columns.
 *
 * A pair still has ONE canonical spelling for a search engine, and it is alphabetical:
 * `wpblCompareCanonicalPath` below, published as the page's rel=canonical, collapses both orders
 * to a single indexed page. That gives the near-duplicate protection by declaring the canonical
 * rather than by refusing to serve the other order, so the edge does not 301 one spelling onto
 * the other.
 */
export function wpblComparePath(
  a: WpblSluggable,
  b: WpblSluggable,
  roster: readonly WpblSluggable[],
): string {
  return `${WPBL_COMPARE_BASE}/${wpblPlayerSlug(a, roster)}${WPBL_COMPARE_JOIN}${wpblPlayerSlug(b, roster)}`
}

/**
 * The ONE canonical spelling of a pair, alphabetical, whichever way round it was asked for.
 *
 * The rel=canonical target, so `/wpbl/compare/zoe-vs-ada` and `/wpbl/compare/ada-vs-zoe` are one
 * page to Google and share their links. Kept separate from `wpblComparePath` on purpose: the
 * link a reader follows and the link a crawler consolidates to are different jobs, and one
 * function cannot be both without reintroducing the flip described above.
 */
export function wpblCompareCanonicalPath(
  a: WpblSluggable,
  b: WpblSluggable,
  roster: readonly WpblSluggable[],
): string {
  const slugs = [wpblPlayerSlug(a, roster), wpblPlayerSlug(b, roster)].sort()
  return `${WPBL_COMPARE_BASE}/${slugs[0]}${WPBL_COMPARE_JOIN}${slugs[1]}`
}

/** Where "compare this player with somebody" goes: one slug, no pair yet. A real path rather
 *  than a query string, so the half-finished state is still a URL the Back button understands,
 *  and it renders the picker with one slot already filled. `noindex`, since it is a state
 *  rather than a page. */
export function wpblCompareStartPath(player: WpblSluggable, roster: readonly WpblSluggable[]): string {
  return `${WPBL_COMPARE_BASE}/${wpblPlayerSlug(player, roster)}`
}

/** The slug a compare URL names, or null when the path is not one. One segment only, for the
 *  same reason as a player and a game: Cloudflare's `*` matches across slashes, so without
 *  this every /wpbl/compare/a/b typo is an indexable page again. */
export function wpblCompareSlugFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_COMPARE_BASE}/`)) return null
  const rest = p.slice(WPBL_COMPARE_BASE.length + 1)
  return rest && !rest.includes('/') ? decodeURIComponent(rest) : null
}

/**
 * Resolve a compare slug to the two players it names, in the slug's own order.
 *
 * EVERY SPLIT IS TRIED, not just the first, because the join is a word and a word can in
 * principle occur inside a name ("de-vs-something" is not a name on this roster, and that is a
 * fact about today's roster rather than a rule). Exactly one split resolving is the only
 * accepted outcome: zero means the URL names nobody, and two would mean it names two different
 * pairs, and serving one of those is the guess this file refuses to make everywhere else.
 *
 * A player compared with themselves resolves to null. It is not a comparison, and left alone it
 * would be a second URL for every player rendering a page of identical columns.
 */
export function findWpblComparePair<T extends WpblSluggable>(
  slug: string,
  roster: readonly T[],
): [T, T] | null {
  const want = slug.toLowerCase()
  const hits: [T, T][] = []
  for (let i = want.indexOf(WPBL_COMPARE_JOIN); i !== -1; i = want.indexOf(WPBL_COMPARE_JOIN, i + 1)) {
    const a = findWpblPlayerBySlug(want.slice(0, i), roster)
    const b = findWpblPlayerBySlug(want.slice(i + WPBL_COMPARE_JOIN.length), roster)
    if (a && b && a.id !== b.id) hits.push([a, b])
  }
  return hits.length === 1 ? hits[0] : null
}

/** Is this compare URL the canonical (alphabetical) spelling of the pair it names? False for the
 *  reversed order, which is now served as its own URL with this one declared as its rel=canonical
 *  rather than 301'd away. This is what tells a surface which spelling to point that tag at. */
export function isCanonicalComparePath<T extends WpblSluggable>(
  pathname: string,
  roster: readonly T[],
): boolean {
  const slug = wpblCompareSlugFromPath(pathname)
  if (!slug) return false
  const pair = findWpblComparePair(slug, roster)
  return pair != null && wpblCompareCanonicalPath(pair[0], pair[1], roster) === `${WPBL_COMPARE_BASE}/${slug}`
}

// ─── Answer pages ─────────────────────────────────────────────────────────────
//
// A search answer as a page of its own, at /wpbl/ask/most-home-runs-2026, so an answer can be
// linked, shared and found by a search engine rather than vanishing when the box closes (Dec 7,
// 2026). THE SLUG IS THE QUESTION IN WORDS, written from the parser's reading and never from what
// was typed, so every way of asking one question is one address: src/wpbl/ask.ts writes it and
// reads it back, and only a slug that reads back to itself is the page's canonical. The words
// themselves are checked there and in functions/wpbl/index.ts, which answers a real 404 for a
// slug that reads as no question before the wildcard in _redirects is reached.
export const WPBL_ASK_BASE = `${WPBL_BASE}/ask`

const ASK_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** The slug of an answer page's path, or null for any other path (and for a malformed slug). */
export function wpblAskSlugFromPath(pathname: string): string | null {
  const prefix = `${WPBL_ASK_BASE}/`
  if (!pathname.startsWith(prefix)) return null
  const slug = pathname.slice(prefix.length).replace(/\/+$/, '')
  return ASK_SLUG.test(slug) ? slug : null
}

export const isWpblAskPage = (pathname: string) => wpblAskSlugFromPath(pathname) !== null

export const wpblAskPath = (slug: string) => `${WPBL_ASK_BASE}/${slug}`

// ─── The league page ──────────────────────────────────────────────────────────
//
// A real path and NOT a tab, which is a deliberate middle state rather than an oversight: it
// is spelled in _redirects, seo.ts and the sitemap like every other page, and it is absent
// from WPBL_NAV, so the tabs and the mobile pager never grow a sixth destination. It earns
// one from the events or it does not get one. Reached from the footer, which is the link
// Google actually followed to /privacy and /terms.
export const WPBL_LEAGUE_PAGE = `${WPBL_BASE}/league`

export const isWpblLeaguePage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_LEAGUE_PAGE

// ─── The rules & glossary page ────────────────────────────────────────────────
//
// A sibling like the league page and not a tenant of it, which is a call worth writing down
// because LeaguePage.tsx explicitly claims to be where "the primer, the glossary, the archive"
// belong. That is right about the shape of the section and wrong about this one thing, for a
// reason that is entirely about search: /wpbl/league is titled and described for where players
// come from, and one URL cannot rank for both that and "WPBL rules". The rules are also the
// only page here answering a question nothing else on the web does (the league does not
// publish how a pitcher earns a win, and this page does), so burying them under someone else's
// title spends the one thing they have going for them.
//
// No tab of its own, same as the league page and for the same reasons: the footer is the proven
// crawl path, and a sixth pill has to be earned from the events.
export const WPBL_GLOSSARY_PAGE = `${WPBL_BASE}/glossary`

export const isWpblGlossaryPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_GLOSSARY_PAGE

// ─── The sources page ─────────────────────────────────────────────────────────
//
// A third sibling, on the same reasoning as the glossary one above. Credit already sits beside
// the content that uses it, which is what stops a reader mistaking somebody else's work for
// ours; what did not exist was a URL answering "where does this come from" for all of it at
// once, and the only place naming any of it together was the Terms page.
//
// ITS OWN PATH BECAUSE ITS JOB IS TO BE CITED. This is the page to hand an independent writer
// or transcriber when asking them to link back (docs/BACKLINKS.md: inbound links are the site's
// remaining constraint), and an anchor inside somebody else's page is not a thing you send.
//
// No tab of its own, same as the other two: the footer is the crawl path that has actually worked.
export const WPBL_SOURCES_PAGE = `${WPBL_BASE}/sources`

export const isWpblSourcesPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_SOURCES_PAGE

// ─── The open-data page ──────────────────────────────────────────────────────────
//
// The season as CSV and JSON (DataPage.tsx), beside the sources page it credits. Its own path for
// the reason the sources page has one: a dataset is cited and linked by URL. No tab; the footer is
// the crawl path, and the sources page links it.
export const WPBL_DATA_PAGE = `${WPBL_BASE}/data`

export const isWpblDataPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_DATA_PAGE

// ─── The next season's rosters ─────────────────────────────────────────────────
//
// Each team's re-signings against its 2026 roster (RostersPage.tsx, offseason2027.ts), then the
// draft and free agency as the league runs them. A page and not a tab: it matters for a few weeks a
// year, and the More menu and footer reach it. One path for every offseason, so a link shared now
// still lands next November; the year is on the page.
export const WPBL_ROSTERS_PAGE = `${WPBL_BASE}/rosters`

export const isWpblRostersPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_ROSTERS_PAGE

// The draft itself (DraftPage.tsx): its 40 picks and the league's pool. Rosters answers "what does
// each team have"; this answers "who is left and who went where", which is a different reader on
// draft day. One path for every draft, like rosters: the year is on the page.
export const WPBL_DRAFT_PAGE = `${WPBL_BASE}/draft`

/**
 * The finished drafts with a page of their own, `/wpbl/draft/2026`. The bare path is the draft being
 * built or held, not the latest finished one: until draft day that is what a reader comes for. A
 * year goes here once its draft is done, with two lines in `_redirects`, an entry in seo.ts and the
 * sitemap; routes.test.ts pins all of them to this list, as it does WPBL_RECAP_YEARS.
 */
export const WPBL_DRAFT_YEARS: readonly number[] = [2026]

export const wpblDraftPath = (year: number) => `${WPBL_DRAFT_PAGE}/${year}`

/** The finished draft a path names, or null for the bare `/wpbl/draft` (and for anything else). */
export function wpblDraftYearFromPath(pathname: string): number | null {
  const m = /^\/wpbl\/draft\/(\d{4})$/.exec(pathname.replace(/\/+$/, ''))
  return m && WPBL_DRAFT_YEARS.includes(Number(m[1])) ? Number(m[1]) : null
}

export const isWpblDraftPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_DRAFT_PAGE || wpblDraftYearFromPath(pathname) != null

// ─── The season recap page ─────────────────────────────────────────────────────
//
// A fourth sibling, on the same footing as the league, glossary and sources pages: a real path
// linked from the footer and absent from WPBL_NAV, so the tabs never grow a destination it has
// not earned from the events. It is the one page here whose whole subject is the season as a
// finished thing rather than as a set of live games, which is why it wants its own URL rather
// than a card on Home: once the feed stops it is the READ of the record the archive keeps, and a
// reader arriving cold in the offseason wants "what happened", not a frozen scoreboard.
//
// ONE PAGE PER YEAR, `/wpbl/season/2026`, and that is the canonical URL of each recap. The bare
// `/wpbl/season` draws the latest finished season and declares that year's URL as its canonical,
// so the one link the footer and the More menu carry never has to change while each year keeps an
// address of its own. No redirect: `_redirects` is static, and "the latest year" is not.
export const WPBL_SEASON_PAGE = `${WPBL_BASE}/season`

/**
 * The years with a recap page. A year goes here when its season is over, with two lines in
 * `_redirects` and an entry in seo.ts; routes.test.ts pins all three to this list. Listed rather than
 * matched as a wildcard because a wildcard needs a Pages Function in front of it to 404 a year that
 * names nothing (see CLAUDE.md), and a list of finished seasons grows once a year.
 */
export const WPBL_RECAP_YEARS: readonly number[] = [2026]

export const wpblSeasonPath = (year: number) => `${WPBL_SEASON_PAGE}/${year}`

/** The year a recap path names, or null for the bare `/wpbl/season` (and for anything else). */
export function wpblSeasonYearFromPath(pathname: string): number | null {
  const m = /^\/wpbl\/season\/(\d{4})$/.exec(pathname.replace(/\/+$/, ''))
  return m ? Number(m[1]) : null
}

export const isWpblSeasonPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_SEASON_PAGE || wpblSeasonYearFromPath(pathname) != null

// ─── The scorigami page ─────────────────────────────────────────────────────────
//
// A fifth sibling, on the same footing as the league, glossary, sources and season pages: a real
// path linked from the footer and absent from WPBL_NAV, so the tabs never grow a destination they
// have not earned. It is a single durable visual (every final score the league has produced) and a
// share image, which is what earns a URL of its own rather than a card that scrolls away under Home.
// Indexable because "WPBL scorigami" is a term a fan of the format types, and no other site covering
// this league has one.
export const WPBL_SCORIGAMI_PAGE = `${WPBL_BASE}/scorigami`

export const isWpblScorigamiPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_SCORIGAMI_PAGE

// ─── A game's replay ────────────────────────────────────────────────────────────
//
// /wpbl/replay/<the game's own slug>, for the games on this list and no other (docs/GAME_REPLAY_PLAN.md).
// Linked from nowhere yet, noindex and out of the sitemap: it is sent to people. A LIST AND NOT A
// WILDCARD, so public/_redirects names each address and any other game's is a real 404 with nothing to
// look up. A game added here needs its two lines there.
export const WPBL_REPLAY_BASE = `${WPBL_BASE}/replay`

export const WPBL_REPLAYS: Record<string, { gameId: string; title: string; date: string }> = {
  '2026-08-30-heights-at-firebells': {
    gameId: '42a5249c-0307-46e4-8783-214a67988e14', title: 'New York Heights at San Francisco Firebells', date: 'August 30, 2026',
  },
}

/** The replay a pathname names, or null. */
export function wpblReplayFromPath(pathname: string) {
  const p = pathname.replace(/\/+$/, '')
  const slug = p.startsWith(`${WPBL_REPLAY_BASE}/`) ? p.slice(WPBL_REPLAY_BASE.length + 1) : ''
  return Object.prototype.hasOwnProperty.call(WPBL_REPLAYS, slug) ? { slug, ...WPBL_REPLAYS[slug] } : null
}

/** What the page's tags say, here and at the edge. Never the score: the replay does not give it away. */
export const wpblReplayTags = (r: { title: string; date: string }) => ({
  title: `${r.title}, ${r.date}: game replay | sportydolphin.fun`,
  ogTitle: `${r.title}: game replay`,
  description: `The ${r.date} WPBL game, pitch by pitch.`,
})

// ─── The batter-vs-pitcher board ────────────────────────────────────────────────
//
// A sibling on the same footing as scorigami: a real path in the More menu and the footer, absent
// from WPBL_NAV. ONE URL for the whole league's duels, indexable, which is the honest way to put
// this data in front of search: the per-pair pages under /wpbl/compare stay out of the sitemap as
// machine-made near-duplicates, and are reached from here by link. See MatchupsPage.tsx.
export const WPBL_MATCHUPS_PAGE = `${WPBL_BASE}/matchups`

export const isWpblMatchupsPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_MATCHUPS_PAGE

// ─── The pitch explorer ─────────────────────────────────────────────────────────
//
// Every tracked pitch a chosen pitcher threw or batter saw, on the zone, filtered by type, count,
// result, hand and speed. One indexable URL; who is in it and every filter ride the query string
// (pitchExplorerUrl.ts), never the path, since each combination is a view of the page rather than
// a page of its own. See PitchExplorerPage.tsx.
export const WPBL_PITCHES_PAGE = `${WPBL_BASE}/pitches`

export const isWpblPitchesPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_PITCHES_PAGE

// ─── The fan photos gallery ─────────────────────────────────────────────────────
//
// A sixth sibling, on the same footing as the league, glossary, sources, season and scorigami
// pages: a real path linked from the footer and absent from WPBL_NAV, so the tabs never grow a
// destination this has not earned from the events (docs/FAN_PHOTOS.md settles that the player
// page is where the photos matter and a rail has the archive's near-zero numbers as its prior).
// Its own URL because it is a browse-all surface with a subject filter, indexable and shareable,
// rather than a card that scrolls away under Home.
export const WPBL_PHOTOS_PAGE = `${WPBL_BASE}/photos`

export const isWpblPhotosPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_PHOTOS_PAGE

// One photo, at /wpbl/photos/<uuid>: the gallery with that photo open. Before this a photo had no
// address, so the one a fan was in could not be sent to them. The row's id rather than a slug,
// since a caption is optional and a tag can change. A wildcard in _redirects, so
// functions/wpbl/index.ts stands in front and 404s an id naming no published photo. Its exact
// shape also keeps /tag and /submit, the gallery's two siblings, from ever reading as a photo.
const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export const wpblPhotoPath = (photoId: string) => `${WPBL_PHOTOS_PAGE}/${photoId}`

/** The photo a pathname names, or null. One segment of a lowercase uuid, nothing else. */
export function wpblPhotoIdFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_PHOTOS_PAGE}/`)) return null
  const rest = p.slice(WPBL_PHOTOS_PAGE.length + 1)
  return PHOTO_ID.test(rest) ? rest : null
}

export const isWpblPhotoPage = (pathname: string) => wpblPhotoIdFromPath(pathname) !== null

// ─── Naming who is in a photo ───────────────────────────────────────────────────
//
// The public tagging queue (docs/PHOTO_TAGGING.md): unpublished fan photos the owner has opened, one
// at a time, for anyone to say who is in them. A work queue, not content: noindex, out of the
// sitemap, reached from the gallery while the queue holds anything.
export const WPBL_PHOTO_TAG_PAGE = `${WPBL_PHOTOS_PAGE}/tag`

export const isWpblPhotoTagPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_PHOTO_TAG_PAGE

// ─── Submitting photos ──────────────────────────────────────────────────────────
//
// A signed-in fan sends their own photos for review (docs/FAN_UPLOADS.md). A form, not content:
// noindex and out of the sitemap, reached from the gallery's Your photos panel.
export const WPBL_PHOTO_SUBMIT_PAGE = `${WPBL_PHOTOS_PAGE}/submit`

export const isWpblPhotoSubmitPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_PHOTO_SUBMIT_PAGE

// ─── The Reading page ──────────────────────────────────────────────────────────
//
// A seventh sibling: one writer's coverage of the league, every post, with a team filter. Its own
// URL because the writing used to be a segment of a card on the league page with a modal archive
// that had no address at all, which made it unshareable and invisible to search. See ReadingPage.tsx.
export const WPBL_READING_PAGE = `${WPBL_BASE}/reading`

export const isWpblReadingPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_READING_PAGE

// ─── WPBL NOW ───────────────────────────────────────────────────────────────────
//
// The site's own news desk (docs/NEWS_DESK.md): the feed, a story at `/wpbl/news/<slug>`, and
// the writers' desk. A TESTER PREVIEW: noindex, out of the sitemap and the More menu until launch.
export const WPBL_NEWS_PAGE = NEWS_PAGE
export const WPBL_NEWS_DESK_PAGE = NEWS_DESK_PAGE
/** The feed or one story: one page draws both. */
export const isWpblNewsPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_NEWS_PAGE || newsStorySlugFromPath(pathname) !== null
export const isWpblNewsDeskPage = (pathname: string) => pathname.replace(/\/+$/, '') === WPBL_NEWS_DESK_PAGE

// ─── The Watch page ────────────────────────────────────────────────────────────
//
// Reading's sibling for video: every game's highlights, condensed game and broadcast, the league's
// Shorts, and the rest of both channels. Its own URL for the reason Reading has one: the highlights
// used to be a twelve-card rail on the season recap, which showed a quarter of the reels, none of
// the 291 Shorts, and had no address. The shelf is a hash (#games, #plays, #clips...), not a path, so
// this stays one route with one rewrite. See WatchPage.tsx.
export const WPBL_WATCH_PAGE = `${WPBL_BASE}/watch`

export const isWpblWatchPage = (pathname: string) =>
  pathname.replace(/\/+$/, '') === WPBL_WATCH_PAGE

// One video, at /wpbl/watch/<YouTube id>. Before this, playing a video left the address where it was,
// so no video on the site could be sent to anyone or found in a search. The id rather than a slug of
// the title, because the league renames uploads and a clip's title is often only "Keep flying".
// A wildcard in _redirects, so functions/wpbl/index.ts stands in front and 404s an id naming nothing.
const WATCH_VIDEO_ID = /^[\w-]{11}$/

export const wpblWatchVideoPath = (videoId: string) => `${WPBL_WATCH_PAGE}/${videoId}`

/** The video a pathname names, or null. One segment of the id's exact shape, so /wpbl/watch/a/b and
 *  every typo are not a video. */
export function wpblWatchVideoIdFromPath(pathname: string): string | null {
  const p = pathname.replace(/\/+$/, '')
  if (!p.startsWith(`${WPBL_WATCH_PAGE}/`)) return null
  const rest = p.slice(WPBL_WATCH_PAGE.length + 1)
  return WATCH_VIDEO_ID.test(rest) ? rest : null
}

export const isWpblWatchVideoPage = (pathname: string) => wpblWatchVideoIdFromPath(pathname) !== null

/**
 * Fired by WpblApp after it pushes a history entry, so the shell can re-read the path.
 *
 * The section owns its own history: it pushes a snapshot (`history.state.wpbl`) rather than
 * going through the shell's `navigate()`, because Back has to unwind tab → team → modal one
 * step at a time. The shell holds the `path` that feeds `useSeo`, so without this the title,
 * description and canonical would stay on whichever tab the reader first landed on while the
 * address bar moved underneath them.
 *
 * A plain Event rather than re-dispatching `popstate`: WpblApp listens for popstate itself
 * and would re-apply a structured-clone of the snapshot it just pushed, handing every
 * consumer new object identities for team/game/player and re-firing effects keyed on them.
 */
export const WPBL_PATH_EVENT = 'sd:wpbl-path'

/**
 * Set on the history entry an overlay's Expand pushes (`navigate(path, { [WPBL_EXPAND_STATE]: true })`)
 * from a standalone page. WpblApp, still mounted from an earlier visit, otherwise sees a player's or a
 * game's address with no snapshot, which is also what a search row pushes, and a search row opens the
 * panel. This says the reader asked for the full page.
 */
export const WPBL_EXPAND_STATE = 'wpblExpand'
