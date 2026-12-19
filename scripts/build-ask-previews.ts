/**
 * Write public/wpbl-ask.json: the top three of every indexed answer page (src/wpbl/ask.ts,
 * `askIndexedPages`), for the edge to put in the page's preview tags and first-pass HTML.
 *
 * WHY A FILE AND NOT A READ AT THE EDGE. The ranking comes from the stats board, which is built by
 * the browser's own code over the browser's own reads (`loadWpblBoard`, `wpblLeaderTop`). The edge
 * cannot run that: it reaches the Supabase client, and building it per request would spend the
 * function's CPU on a number that changes once a game day. So this runs that code here, on the
 * daily sitemap job, and the edge reads the result from the build. A preview a day behind the page
 * in season is fine; the page itself is always current.
 *
 *   npm run ask-previews
 *
 * Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Reads only; writes nothing but the file, and
 * only when its contents change, so a quiet day is no commit.
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fetchWpblAllPlayers, fetchWpblSchedule, fetchWpblTeams } from '../src/wpbl/api'
import { askClubs, askIndexedPages, askLeaderAsk, askTitle, type AskPreviews } from '../src/wpbl/ask'
import { loadWpblBoard, wpblLeaderTop } from '../src/wpbl/searchAnswers'
import { currentSeason } from '../src/wpbl/season'
import { fmtTwo, ERA_BASIS_CANONICAL } from '../src/wpbl/stats'
import { wpblPlayerPath } from '../src/wpbl/routes'

// Relative to the repo root: run-ts bundles this into node_modules/.cache first.
const OUT = resolve(process.cwd(), 'public', 'wpbl-ask.json')

const [games, teams, players] = await Promise.all([fetchWpblSchedule(), fetchWpblTeams(), fetchWpblAllPlayers()])
// The app's reads answer an empty list rather than throw, so an empty one here is a failed read,
// and writing it would empty every preview until the next run.
if (games.length === 0 || teams.length === 0 || players.length === 0) {
  throw new Error(`ask-previews: empty read (${games.length} games, ${teams.length} teams, ${players.length} players); file left as it is`)
}
const season = currentSeason(games)
if (season == null) throw new Error('ask-previews: no season on record')

// One board for every page: the season's stored rows when they are current, else the lines and the
// plays, exactly as the page reads it. The canonical ERA basis, which is what the league publishes
// and what a reader who has not changed the setting sees.
const board = await loadWpblBoard(
  { season, schedule: games, players, teams, fmtEra: fmtTwo, eraBasis: ERA_BASIS_CANONICAL, scope: 'regular' },
  { weights: true, plays: true },
)
const byId = new Map(players.map(p => [p.id, p]))
const out: AskPreviews = { season, pages: {} }
for (const { slug, ask } of askIndexedPages(askClubs(teams), season)) {
  const top = wpblLeaderTop(askLeaderAsk(ask), players, board, 3)
  if (!top || top.rows.length === 0) continue
  out.pages[slug] = {
    // No team on an indexed page, so the title names none.
    title: askTitle(ask, () => null),
    column: top.column,
    top: top.rows.map(r => {
      const p = byId.get(r.id)
      return { place: r.place, name: r.name, value: r.value, path: p ? wpblPlayerPath(p, players) : null }
    }),
  }
}

// One page per line: small, and a day's change reads as the pages that moved.
const rows = Object.entries(out.pages).map(([slug, page]) => `${JSON.stringify(slug)}:${JSON.stringify(page)}`)
const text = `{"season":${out.season},"pages":{\n${rows.join(',\n')}\n}}\n`
if (existsSync(OUT) && readFileSync(OUT, 'utf8') === text) {
  console.log(`ask-previews: unchanged (${Object.keys(out.pages).length} pages), not rewritten`)
} else {
  writeFileSync(OUT, text, 'utf8')
  console.log(`ask-previews: ${Object.keys(out.pages).length} pages for ${season} -> public/wpbl-ask.json`)
}
