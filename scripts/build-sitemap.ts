/**
 * Regenerate public/sitemap.xml, including a URL for every WPBL player and every game
 * that has been played.
 *
 * The file used to be written by hand, which was fine for five URLs and is not fine for a
 * hundred and twenty. It was also quietly lying: every entry claimed `changefreq: hourly`
 * and a `lastmod` of the day the file was created, for pages that had not changed since.
 *
 * The tab paths come from src/wpbl/routes.ts rather than being restated here, so a new tab
 * cannot be added to the app and forgotten in the sitemap. That is also what
 * src/wpbl/__tests__/routes.test.ts pins.
 *
 *   npm run sitemap
 *
 * Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (both public, both already in the
 * client bundle). Reads only; writes nothing but the file.
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  WPBL_VIEW_PATHS, WPBL_PLAYERS_BASE, wpblPlayerSlug, type WpblSluggable,
  wpblGameSlug, type WpblSluggableGame, type WpblSluggableTeam,
  WPBL_TEAMS_BASE, teamSlug, wpblSeriesPaths, WPBL_RECAP_YEARS, wpblSeasonPath, wpblAskPath,
} from '../src/wpbl/routes'
import { askClubs, askIndexedPages, type AskTeam } from '../src/wpbl/ask'
import { currentSeason } from '../src/wpbl/season'
import { slugifyName } from '../src/wpbl/slug'
import { poolOffRoster } from '../src/wpbl/shareEdge'
import { MLB_VIEW_PATHS, MLB_CLUBS, MLB_TEAMS_BASE, MLB_GLOSSARY_PAGE, MLB_COMPARE_BASE, MLB_SERIES_SLUGS, MLB_FIRST_BRACKET_SEASON, MLB_POSTSEASON_BASE, mlbSeriesPath, mlbPostseasonPath, type MlbSeriesId } from '../src/mlb/routes'

const SITE = 'https://sportydolphin.fun'
// Relative to the repo root, NOT to this file: `npm run sitemap` bundles it into
// node_modules/.cache first, so import.meta.url points somewhere useless by the time it runs.
const OUT = resolve(process.cwd(), 'public', 'sitemap.xml')

interface Entry { loc: string; changefreq: string; priority: string }

// The pages that exist regardless of what is in the database. Priorities are relative to
// each other and to nothing else: WPBL is the section the site leads with, the legal pages
// are here only so they are not orphaned.
const STATIC: Entry[] = [
  { loc: '/wpbl', changefreq: 'hourly', priority: '1.0' },
  { loc: '/wpbl/standings', changefreq: 'daily', priority: '0.9' },
  { loc: '/wpbl/stats', changefreq: 'daily', priority: '0.9' },
  { loc: '/wpbl/schedule', changefreq: 'daily', priority: '0.8' },
  { loc: '/wpbl/teams', changefreq: 'weekly', priority: '0.8' },
  { loc: `${WPBL_PLAYERS_BASE}`, changefreq: 'weekly', priority: '0.8' },
  { loc: '/mlb', changefreq: 'hourly', priority: '0.8' },
  // Durable rather than daily: it changes when the roster does, and it is the one page here
  // that still says something after the feed stops.
  { loc: '/wpbl/league', changefreq: 'monthly', priority: '0.7' },
  // The season in review. Monthly rather than daily: its leaders and totals are frozen once
  // the season is final, and a scoring correction is the only thing that moves them after that.
  // High priority because it is the page written to be found cold after the feed stops.
  // One per finished season; the bare /wpbl/season is the latest of them under another URL and
  // declares that year as its canonical, so it is not listed.
  ...WPBL_RECAP_YEARS.map(y => ({ loc: wpblSeasonPath(y), changefreq: 'monthly', priority: '0.8' })),
  // The scorigami grid. Weekly while games are still going final (each new final can light a new
  // square), and durable after: it is a season-over-season artifact that only grows.
  { loc: '/wpbl/scorigami', changefreq: 'weekly', priority: '0.7' },
  // The batter-vs-pitcher board. Weekly while games are played (every game adds to the duels),
  // durable after. The pair pages under /wpbl/compare stay out: see the note there.
  { loc: '/wpbl/matchups', changefreq: 'weekly', priority: '0.7' },
  // Fan photos. Weekly: the gallery grows as photos are sent in and approved.
  { loc: '/wpbl/photos', changefreq: 'weekly', priority: '0.6' },
  // Reading. Weekly: the writer files about twice a week in season.
  { loc: '/wpbl/reading', changefreq: 'weekly', priority: '0.6' },
  // Watch. Weekly: the league posts clips most days in season, and the offseason adds a few.
  { loc: '/wpbl/watch', changefreq: 'weekly', priority: '0.6' },
  // Yearly, and that is the point of it: the rules do not move with the season, so this is
  // one of the two pages here still worth serving in February.
  { loc: '/wpbl/glossary', changefreq: 'yearly', priority: '0.7' },
  // Yearly for the same reason as the glossary, and low priority on purpose: this page is not
  // trying to rank, it is trying to be citable. It changes when a source is added.
  { loc: '/wpbl/sources', changefreq: 'yearly', priority: '0.4' },
  // Weekly: the archive commit that refreshes the files is weekly.
  { loc: '/wpbl/data', changefreq: 'weekly', priority: '0.5' },
  { loc: '/wpbl/rosters', changefreq: 'daily', priority: '0.7' },
  { loc: '/wpbl/draft', changefreq: 'daily', priority: '0.7' },
  { loc: '/wpbl/draft/2026', changefreq: 'monthly', priority: '0.5' },
  // THE PICKER ONLY, and every pair page under it deliberately absent. 118 players is 6,903
  // comparisons; submitting them would bury the ~125 URLs on this site that somebody actually
  // wrote, under machine-made pages nobody asked for, which is the definition of a doorway
  // page. The pairs are indexable and are found the way a page should be, by being linked.
  { loc: '/wpbl/compare', changefreq: 'weekly', priority: '0.6' },
  { loc: '/wpbl/api', changefreq: 'weekly', priority: '0.5' },
  // DAILY WHILE THE BALLOT IS OPEN. It was deliberately absent for its first day, when the page
  // rendered for one signed-in account and telling Google about it would have indexed an empty
  // Home under a title about voting. The gate came off on Sep 10, 2026 and this went back with
  // the robots line and the noindex, all three together.
  { loc: '/wpbl/awards', changefreq: 'daily', priority: '0.8' },
  { loc: '/privacy', changefreq: 'yearly', priority: '0.2' },
  { loc: '/terms', changefreq: 'yearly', priority: '0.2' },
  { loc: '/delete-account', changefreq: 'yearly', priority: '0.2' },
]

async function readRoster(): Promise<WpblSluggable[]> {
  const base = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!base || !key) {
    throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are required (try: node --env-file=.env)')
  }
  const read = async (query: string): Promise<WpblSluggable[]> => {
    const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
    })
    if (!res.ok) throw new Error(`postgrest ${res.status}`)
    return (await res.json()) as WpblSluggable[]
  }
  // The draft pool's additions have pages too (src/wpbl/api/pool.ts), less any the roster names.
  const [roster, pool] = await Promise.all([
    read('wpbl_players?select=id,name&order=name.asc'),
    read('wpbl_draft_pool_additions?select=id,name&order=name.asc'),
  ])
  return [...roster, ...poolOffRoster(pool, roster)]
}

/**
 * The schedule and the teams, for the game URLs.
 *
 * FINALS ONLY. A scheduled game's page is a preview with no box score and no play-by-play,
 * which is a thin page by anyone's definition and there are never more than a handful of
 * them at once; submitting one only to have it become a different page a week later is
 * churn for no gain. A game earns its entry by having been played, and the daily cron picks
 * it up the morning after.
 */
async function readSchedule(): Promise<{ games: (WpblSluggableGame & { status: string | null })[]; teams: (WpblSluggableTeam & AskTeam)[] }> {
  const base = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!base || !key) {
    throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are required (try: node --env-file=.env)')
  }
  const read = async <T>(query: string): Promise<T[]> => {
    const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/json' },
    })
    if (!res.ok) throw new Error(`postgrest ${res.status}`)
    return (await res.json()) as T[]
  }
  const [games, teams] = await Promise.all([
    // The WHOLE schedule, not just the finals: wpblGameSlug decides whether a slug needs
    // disambiguating by looking at every game, so filtering first could hand a bare slug to
    // a game that shares its date and matchup with one that has not been played yet.
    read<WpblSluggableGame & { status: string | null }>(
      'wpbl_games?select=id,game_date,home_team_id,away_team_id,status&order=game_date.asc',
    ),
    // `city` for the answer pages, whose addresses read a team by any of its names.
    read<WpblSluggableTeam & AskTeam>('wpbl_teams?select=id,city,name'),
  ])
  return { games, teams }
}

function xml(entries: Entry[], lastmod: string): string {
  const urls = entries.map(e => `  <url>
    <loc>${SITE}${e.loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${e.changefreq}</changefreq>
    <priority>${e.priority}</priority>
  </url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by scripts/build-sitemap.ts (npm run sitemap). Do not hand-edit: the player
     URLs come from the roster, and a hand edit is lost on the next run. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`
}

const roster = await readRoster()
const schedule = await readSchedule()

// Loud on purpose. A shared name is the one case where a player's URL is not simply their
// name, and it is otherwise invisible: both players still get a working page, but at
// suffixed URLs, and anyone who linked the bare slug now has a dead link.
const byBase = new Map<string, string[]>()
for (const p of roster) {
  const b = slugifyName(p.name)
  byBase.set(b, [...(byBase.get(b) ?? []), p.name])
}
const collisions = [...byBase.entries()].filter(([, names]) => names.length > 1)
if (collisions.length) {
  console.warn(`\n  ${collisions.length} shared name(s); these players get id-suffixed URLs:`)
  for (const [base, names] of collisions) console.warn(`    ${base}: ${names.join(', ')}`)
  console.warn('')
}

const players: Entry[] = roster.map(p => ({
  loc: `${WPBL_PLAYERS_BASE}/${wpblPlayerSlug(p, roster)}`,
  changefreq: 'daily',
  priority: '0.7',
}))

// One entry per team, derived from the schedule's own team list rather than a literal, so the
// sitemap cannot name a team the game URLs do not. High priority and weekly: a team page is a
// season-long destination whose numbers move every day, and it is the hub that gives a crawler
// a path to eighteen player pages it would otherwise reach only from the flat index.
const teamEntries: Entry[] = (schedule.teams as WpblSluggableTeam[]).map(t => ({
  loc: `${WPBL_TEAMS_BASE}/${teamSlug(t.id, schedule.teams)}`,
  changefreq: 'daily',
  priority: '0.8',
}))

// The six season series, one per pairing of teams, from the same team list. Weekly, like a team
// page in season: each one's record moves with every meeting.
const wpblSeriesEntries: Entry[] = wpblSeriesPaths(schedule.teams as WpblSluggableTeam[]).map(loc => ({
  loc,
  changefreq: 'weekly',
  priority: '0.7',
}))

const played = (schedule.games as (WpblSluggableGame & { status: string | null })[])
  .filter(g => g.status === 'final')
const gameEntries: Entry[] = played.map(g => ({
  loc: `/wpbl/games/${wpblGameSlug(g, schedule.teams, schedule.games)}`,
  // A final never changes again, bar a scoring correction. Monthly is the honest claim, and
  // it is the difference between a crawler re-fetching 41 settled pages every day and not.
  changefreq: 'monthly',
  priority: '0.6',
}))

// The answer pages in the indexed set (src/wpbl/ask.ts, `askIndexed`), the same rule that takes
// `noindex` off the page and fills its preview at the edge, so the three cannot disagree. Daily: a
// ranking moves with every game in season.
const askSeason = currentSeason(schedule.games)
const askEntries: Entry[] = askSeason == null ? [] : askIndexedPages(askClubs(schedule.teams), askSeason).map(({ slug }) => ({
  loc: wpblAskPath(slug),
  changefreq: 'daily',
  priority: '0.5',
}))

// Guard against the tab list and this file drifting apart. The test pins the sitemap's
// CONTENTS, but only this can catch a tab that exists and was never given an entry.
const missing = WPBL_VIEW_PATHS.filter(p => !STATIC.some(e => e.loc === p))
if (missing.length) throw new Error(`WPBL tabs missing from STATIC: ${missing.join(', ')}`)

// MLB's tabs and its thirty teams, from src/mlb/routes.ts like the WPBL tabs. The section root is
// already in STATIC. NO PLAYER PAGES: they are every player in StatsAPI, thousands of pages built
// from a public feed that MLB.com and Baseball Savant both serve better, which would bury this
// site's own ~125 written URLs exactly the way the comparison pairs would. They are indexable,
// and found by being linked from a team page or a leaderboard.
const mlbEntries: Entry[] = [
  ...Object.values(MLB_VIEW_PATHS).filter(p => !STATIC.some(e => e.loc === p))
    .map(loc => ({ loc, changefreq: 'daily', priority: '0.6' })),
  ...MLB_CLUBS.map(c => ({ loc: `${MLB_TEAMS_BASE}/${c.slug}`, changefreq: 'daily', priority: '0.5' })),
  // Yearly, as WPBL's glossary is: the rules move about once a decade.
  { loc: MLB_GLOSSARY_PAGE, changefreq: 'yearly', priority: '0.6' },
  // The picker only. Every pair of players in the majors would be millions of doorway pages; a pair
  // is found by somebody linking to it, as WPBL's are.
  { loc: MLB_COMPARE_BASE, changefreq: 'weekly', priority: '0.5' },
]

/**
 * Every MLB postseason series that has been PLAYED, one URL each, from 2022 (the first 12-team
 * bracket) to now. Unlike a player or a game, a series is a page people search for by name
 * ("2025 ALDS") and there are only eleven a year, so it earns an entry the way a WPBL final does:
 * once its first game is final. A slot whose teams are not decided yet is a page of stand-ins.
 *
 * StatsAPI down must not cost the WPBL half of the file its daily rebuild, nor quietly drop every
 * series from it: a failed season keeps whatever series URLs the current file already lists.
 */
async function readMlbSeries(existingXml: string): Promise<Entry[]> {
  const thisYear = new Date().getUTCFullYear()
  const out: Entry[] = []
  for (let season = MLB_FIRST_BRACKET_SEASON; season <= thisYear; season++) {
    const entry = (id: MlbSeriesId): Entry => ({
      loc: mlbSeriesPath(season, id),
      // A finished October does not change again.
      changefreq: season < thisYear ? 'yearly' : 'daily',
      priority: '0.6',
    })
    try {
      const res = await fetch(`https://statsapi.mlb.com/api/v1/schedule/postseason/series?season=${season}&sportId=1&fields=series,id,games,status,abstractGameState`)
      if (!res.ok) throw new Error(`statsapi ${res.status}`)
      const body = await res.json() as { series?: { series?: { id?: string }; games?: { status?: { abstractGameState?: string } }[] }[] }
      const played = new Set((body.series ?? [])
        .filter(s => (s.games ?? []).some(g => g.status?.abstractGameState === 'Final'))
        .map(s => s.series?.id))
      for (const id of Object.keys(MLB_SERIES_SLUGS) as MlbSeriesId[]) if (played.has(id)) out.push(entry(id))
      // The season's recap, once the first of those is in.
      if (played.size) out.push({ ...entry('W_1'), loc: mlbPostseasonPath(season) })
    } catch (e) {
      const prefix = `${SITE}${MLB_POSTSEASON_BASE}/${season}`
      const kept = [...existingXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).filter(l => l === prefix || l.startsWith(`${prefix}/`))
      console.warn(`sitemap: could not read the ${season} postseason (${(e as Error).message}); keeping ${kept.length} listed series`)
      out.push(...kept.map(l => ({ ...entry('W_1'), loc: l.slice(SITE.length) })))
    }
  }
  return out
}

const existingXml = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
const seriesEntries = await readMlbSeries(existingXml)

const entries = [...STATIC, ...teamEntries, ...wpblSeriesEntries, ...players, ...gameEntries, ...askEntries, ...mlbEntries, ...seriesEntries]

// Rewrite ONLY when the set of URLs actually changed.
//
// This runs on a daily cron, and `lastmod` is stamped with the run date, so regenerating
// unconditionally would produce a diff every single day: a commit that says nothing, and a
// Cloudflare deploy behind it, for a file whose contents are identical. Worse, a sitemap
// that claims every page changed today, every day, is a signal Google learns to distrust.
//
// So lastmod here means "when this URL set last changed", which is a claim the file can
// actually keep. A new player, or a retired one, moves it; a quiet Tuesday does not.
const existing = existingXml
const locsIn = (xmlText: string) => [...xmlText.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).join('\n')
const wanted = entries.map(e => `${SITE}${e.loc}`).join('\n')

if (existing && locsIn(existing) === wanted) {
  console.log(`sitemap: unchanged (${entries.length} URLs), not rewritten`)
} else {
  const lastmod = new Date().toISOString().slice(0, 10)
  writeFileSync(OUT, xml(entries, lastmod), 'utf8')
  console.log(`sitemap: ${entries.length} URLs (${teamEntries.length} teams, ${wpblSeriesEntries.length} team series, ${players.length} players, ${gameEntries.length} games, ${askEntries.length} answers, ${seriesEntries.length} MLB series) -> public/sitemap.xml`)
}
