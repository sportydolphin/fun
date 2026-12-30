#!/usr/bin/env node
/**
 * layout-sweep.mjs: the two layout checks CLAUDE.md asks for, run instead of eyeballed.
 *
 * 1. OVERFLOW. Every page, at 375 / 760 / 960 / 1440 and at both text sizes, for:
 *    - the page scrolling sideways,
 *    - text cut off by a box that hides its overflow (a hard clip, not an intended ellipsis),
 *    - text spilling visibly out of its own box, which is what a px box around rem type does
 *      the day someone enlarges the text ("a box whose content is wider than it is"),
 *    - text pushed off the right edge of the screen with nothing that scrolls to reach it.
 *    The rem/px rules can only be checked this way: tsc and lint see none of it.
 *
 *    And every outline (a box bordered on all four sides) at under 3:1 against what is behind it,
 *    in both themes (probeBorders, CLAUDE.md "Borders").
 *
 *    And, below 768px, any chart text (SVG text in a chart-sized drawing) printed under 10px
 *    (probeChartText). A chart drawn into a fixed viewBox prints its type at the box's width over
 *    the viewBox's, so one laid out for a desktop column reads at 6px on a phone, and nothing but a
 *    rendered page can see it: the Oct 2026 chart audit found four charts doing it.
 *
 * 2. LOADING SHIFT (--shift), at the default text size only. Loads each page with ?devSlow,
 *    records where every piece of text sits while the skeleton is up, then again once the content
 *    lands, and reports what moved.
 *    The house rule is that a skeleton is the loaded page drawn empty, with the real titles in
 *    the real places, so a title that moves is a skeleton the wrong size. Compares rects rather
 *    than reading CLS alone, because the score does not say what moved or by how much.
 *
 *    And the score itself (Chrome only): over MAX_CLS fails. Two frames compared cannot see a thing
 *    that moves and comes back. On Stats a short spinner stood where a board would land, so the footer
 *    jumped up into view and down again: 0.76 on a real phone's load, and nothing here (Dec 26, 2026).
 *
 *    And, at every width, a scatter plot given names to draw that drew none (probeChartNames).
 *
 * Every session that did this by hand rebuilt the same throwaway script, three times in one day
 * on Oct 7, 2026, which is why it lives here now.
 *
 * Runs against the dev server, never production: ?devSlow exists only in dev builds, and the dev
 * server's data is the real data, so the pages have something in them. Analytics skips automated
 * browsers (navigator.webdriver, see src/lib/analytics.ts), so a sweep is not a traffic spike.
 * Uses your installed Chrome (playwright-core ships no browser); SWEEP_CHROME=<path> overrides.
 * `--browser firefox` uses your installed Firefox instead (SWEEP_FIREFOX=<path>), replaying the
 * recording Chrome made.
 *
 * 3. RECORD AND REPLAY, which is what lets CI run this. CI has no `.env` and must not read the
 *    production database, and a page with no data is an empty state, which checks nothing. So
 *    `--record` captures every response the pages fetch (Supabase, StatsAPI) and the size of every
 *    image they draw into FIXTURE, and `--replay` serves the pages from it with the network shut.
 *    FIXTURE is a directory, one gzipped file per response named by a hash of its request, plus
 *    `images.json` (one line per image) and `meta.json` (the clock). It was one .json.gz until
 *    Oct 2026, and any two pull requests that both re-recorded conflicted on it as a binary git
 *    cannot merge; now two branches that add different reads touch different files.
 *    Both run with the clock frozen at the moment of recording, because the queries carry dates
 *    (today's scoreboard, "games since"), and a query that differs by a millisecond is a miss.
 *    Images come back as blank SVGs of the recorded size: a layout check needs the box, not the
 *    picture, and the bytes would make the fixture tens of megabytes.
 *    A replay that asks for something the fixture lacks FAILS rather than drawing an empty board,
 *    since an empty board passes every check and a sweep that quietly checks less is the failure
 *    this file exists to remove. Change a query, re-record: `npm run sweep:record`.
 *
 * 4. EXPERIMENTS (--experiments). Turns the experiments flag on, which no other check does.
 *    CLAUDE.md ("a fixed px size") is why: the seeding race sat behind the flag through the whole
 *    desktop rebuild and carried four scale bugs into September.
 *
 * 5. BEHAVIOR (--behavior), in place of the checks above. On every stats board with filters, at
 *    desktop width: change the filters, reload, and check every one held; then go somewhere else
 *    inside the app and come Back, and leave the app and come Back, and check again. Until Nov 2026
 *    (sportydolphin/fun#201) WPBL's team, Playoffs and Qualified lived in component state only, so a
 *    reload or a shared link dropped them, and nothing but a person clicking through saw it. The
 *    boards and the clicks are BEHAVIOR_BOARDS; a board's state is every pressed control and every
 *    select's value (probeControls), so a filter added to a listed board is covered without a
 *    change here. Its reads are in the fixture like any page's, and every --record runs this pass
 *    too (on the boards among its routes), so re-recording keeps them.
 *    The same pass checks the tab bar on each section at a phone and a desktop width (NAV_CASES):
 *    a tap on the current tab or the logo goes to the top with no history entry, Teams leaves a
 *    team page, the current tab closes a desktop player panel, and Back closes the phone's More
 *    sheet (sportydolphin/fun#503).
 *
 * 6. SEARCH SPEED (--search-speed), in place of the checks above. Types real questions into the
 *    search box, a key at a time, and fails over SEARCH_BUDGET: the main-thread work each key costs,
 *    how long a key takes to reach the screen (the browser's Event Timing, input to next paint) and
 *    the longest task in between.
 *    In Firefox and WebKit too (--browser firefox | webkit, Dec 2, 2026): there it judges input to
 *    paint per key, from the browser's own Event Timing where it has one and from the frames where
 *    it has not, and prints work and long tasks as dashes, which only Chrome reports.
 *    Every reader added to the box adds to every keystroke, and nothing else measures it: on Nov 30,
 *    2026 a key cost 185 to 527ms of work at 4x CPU, through the shell re-rendering around the box
 *    and the page animating under it, and nobody had noticed. Run it on a PRODUCTION build (vite build,
 *    then vite preview): the dev build's React is many times slower and measures React, not the box.
 *
 * 7. THE SEARCH BOX'S STATES (--search-states), in place of the checks above. Opens the box on WPBL
 *    Home at 1440px and 375px and puts it in each state a reader meets: empty, answered, carried
 *    (an answer to the words before), the closest reading, and no match. Each is checked in both
 *    themes as a page is (overflow, outline contrast, axe), and fails if the list never reaches that
 *    state, which is how a state that stops being reachable is caught. With --shots every state is
 *    saved as a picture, for a person to look at.
 *
 * 8. THE PICK'S MOTION (--pick-motion), in place of the checks above. A player and a game picked from
 *    the box, tapped on a phone and clicked on a desktop: tap to the morph starting, and every frame of
 *    it (PICK_MOTION_CASES). Reported, never failed; the ruler for smoothing the morph.
 *
 * Usage:
 *   npm run dev                                   # in another terminal
 *   npm run sweep                                 # overflow, every page, every size
 *   npm run sweep -- --shift                      # plus the loading-shift check
 *   npm run sweep -- --routes /wpbl,/wpbl/stats --widths 375,1440 --text large
 *   npm run sweep -- --ellipsis                   # also list intended "…" truncations
 *   npm run sweep -- --json sweep.json            # machine-readable, for diffing two runs
 *   npm run sweep:record                          # refresh FIXTURE from the real data (.env)
 *   npm run sweep:record -- --merge --routes mlb/compare   # add one page's reads to FIXTURE
 *   npm run sweep -- --replay --shift --baseline  # what CI runs: no database, no network
 *   npm run sweep -- --replay --shift --update-baseline   # after fixing a known finding
 *   npm run sweep -- --experiments --routes wpbl/stats?board=runs
 *   npm run sweep -- --replay --shift --cpu 4      # CI's slower machine, to reproduce its timing
 *   npm run sweep -- --replay --shift --shots out  # save both frames of every case that shifts
 *   npm run sweep -- --replay --shift --shard 2/18 # the second of eighteen slices, as CI runs it
 *   npm run sweep -- --replay --shift --section wpbl --shard 2/12   # WPBL's routes only, as CI runs a WPBL-only change
 *   npm run sweep -- --replay --behavior          # filters survive a reload and Back (CI's `layout extras`)
 *   npm run sweep -- --replay --search-speed --cpu 2 --base http://localhost:4173   # vite preview; about CI's speed
 *   npm run sweep:record -- --merge --search-speed   # add the box's reads to FIXTURE (needs .env)
 *   npm run sweep -- --replay --search-speed --timing-advisory --speed-report over.md   # a pull request's run
 *   npm run sweep -- --pick-motion --base http://localhost:4173 --json motion.json   # vite preview, real data
 *
 * Exits 1 when anything is reported, except --search-speed timings under --timing-advisory. CI runs
 * it on every pull request (the `layout` job).
 */

import { chromium, firefox, webkit } from 'playwright-core'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import zlib from 'node:zlib'
import crypto from 'node:crypto'

// ─── Options ──────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback
}
const flag = name => argv.includes(`--${name}`)

const BASE = opt('base', 'http://localhost:5173').replace(/\/$/, '')
const WIDTHS = opt('widths', '375,760,960,1440').split(',').map(Number)
const TEXT = opt('text', 'default,large').split(',')
const SHIFT = flag('shift')
const ELLIPSIS = flag('ellipsis')
const JSON_OUT = opt('json', '')
const CONCURRENCY = Number(opt('concurrency', '4'))
// Long enough that every skeleton is still up when the first snapshot is taken, short of the 8s
// that trips the request timeout and renders "No teams" (CLAUDE.md, loading states).
const SLOW_MS = Number(opt('slow', '2500'))
const EXPERIMENTS = flag('experiments')
// CPU slowdown (Chrome's own throttling). A shift that depends on what is still loading when the
// first snapshot is taken can show on CI's runner and never on a fast desktop; this brings it home.
const CPU = Number(opt('cpu', '1'))
// WHICH BROWSER. Chrome alone until Nov 23, 2026, when the Find table drew only its first column in
// Firefox on production for a fixed-layout `min-width: max-content` Chrome measures and Firefox does
// not (sportydolphin/fun#349). Firefox is the INSTALLED one, driven over WebDriver BiDi (`moz-firefox`):
// Playwright's own Firefox build will not start on Windows here (a side-by-side error on mozglue),
// and GitHub's Ubuntu runners already carry Firefox, as they carry Chrome.
const BROWSER = opt('browser', 'chrome')
const FIREFOX = BROWSER === 'firefox'
// WEBKIT, for the search speed pass alone (Dec 2, 2026): Safari's engine, which every iPhone browser
// runs, typing into the box. Playwright's own build, which CI installs (`playwright-core install
// webkit`); nothing else in this sweep has been checked in it.
const WEBKIT = BROWSER === 'webkit'
/** Only Chrome speaks the DevTools protocol: main-thread work, long tasks, CPU throttling. */
const CHROME = !FIREFOX && !WEBKIT
// A DESKTOP ZOOMED IN, AND A DESKTOP WITH A LARGER DEFAULT FONT (--zoom). Neither is a phone, and
// both break layouts that take "narrow" to mean "touch": at 200% a 1280px window is 640 CSS px with a
// mouse and no touch, and at 400% it is 320, the width WCAG's reflow rule (1.4.10) asks for. The
// browser's own default font size (24px, "very large") multiplies every rem through the root's
// `100%`, half again past the site's own Large text, while the chrome stays put. Default text only:
// each is already a larger reader than the Large text case.
const ZOOM = flag('zoom')
const ZOOMS = {
  zoom200: { label: '200% zoom', width: 640, height: 450 },
  zoom400: { label: '400% zoom', width: 320, height: 225 },
  font24: { label: '24px browser font', width: 1440, height: 900, font: 24 },
}
const caseLabel = text => ZOOMS[text]?.label ?? `${text} text`
// Where to save the two frames of a case that shifted. CI uploads this directory when the job
// fails, because a shift that depends on timing may not happen again anywhere else, and a log
// line saying "2" moved 12px is not enough to tell a real move from the sweep misreading one.
const SHOTS = opt('shots', '')
const RECORD = flag('record')
const REPLAY = flag('replay')
// --record --merge: add to the fixture rather than replace it, with the clock frozen at ITS moment.
// For a new page or a new read on one page. A full re-record moves the clock and every page's data
// at once, so a pull request adding one route would also carry a day of unrelated data changes,
// and any finding they surface, under the same check.
const MERGE = flag('merge')
const FIXTURE = new URL('./fixtures/layout-sweep/', import.meta.url)
// THE FINDINGS ALREADY ON MAIN when CI started running this: 94 of them, mostly the footer sitting
// above the fold under a skeleton shorter than the page it stands in for. A gate that failed on
// those would have to be switched off on day one, so they are listed here, and CI fails only on
// a finding NOT in the list. It is a to-do list, not an allowance: fix one, then shrink the list
// with --update-baseline (which a replay asks for when it sees an entry stop happening).
const UPDATE_BASELINE = flag('update-baseline')
const BASELINE = flag('baseline') || UPDATE_BASELINE
const BASELINE_FILE = new URL('./fixtures/layout-sweep-baseline.json', import.meta.url)
function readBaseline() {
  try { return new Set(JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))) } catch { return new Set() }
}

const HEIGHT = { 375: 812, 760: 1024, 960: 900, 1440: 900 }

/** One player and one game page, taken from the sitemap so the sweep needs no database. */
function samplePages() {
  try {
    const xml = fs.readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
    const locs = [...xml.matchAll(/<loc>https?:\/\/[^/]+(\/[^<]*)<\/loc>/g)].map(m => m[1])
    return ['/wpbl/players/', '/wpbl/games/'].map(p => locs.find(l => l.startsWith(p) && l.length > p.length)).filter(Boolean)
  } catch { return [] }
}

const DEFAULT_ROUTES = [
  '/wpbl', '/wpbl/schedule', '/wpbl/standings', '/wpbl/stats', '/wpbl/stats?board=fielding', '/wpbl/stats?board=runs', '/wpbl/teams', '/wpbl/teams/hunters',
  // Fielding as a side of Leaders and Teams, and an Analysis board other than Run value (Oct 2026).
  '/wpbl/stats?side=fielding', '/wpbl/stats?board=teams&side=fielding', '/wpbl/stats?board=pitches',
  // The scatter plots, on the side that reads the play log and the one that reads FIP (Oct 2026).
  '/wpbl/stats?board=charts', '/wpbl/stats?board=charts&side=pitching',
  // The draft-pick scatter moved to /wpbl/season (Dec 2026), which this list already sweeps.
  '/wpbl/stats?board=umpires',
  // The radar's single events, Bests' Pitch and Batted ball grains, and the pitch-type table on Pitch by
  // pitch: the Tracked board's lists until it was retired (Dec 2026), and the reads it made.
  '/wpbl/stats?board=bests&side=pitching&cols=pitch', '/wpbl/stats?board=bests&cols=ball',
  '/wpbl/stats?board=pitches&side=pitching', '/wpbl/stats?board=players&side=pitching&cols=tracked',
  // Leaders' Tracked cards, the side with the most (eleven, Dec 2026), and Find asking one of them.
  '/wpbl/stats?side=pitching&cols=tracked', '/wpbl/stats?board=find&side=pitching&q=season~tempo.lte.140',
  // The Players board on a side with Qualified, its widest control row, which wrapped at every
  // desktop width once Overall joined it (Nov 9, 2026). Its [data-one-row] check runs here.
  '/wpbl/stats?board=players&side=hitting',
  '/wpbl/players', '/wpbl/league', '/wpbl/season', '/wpbl/matchups', '/wpbl/pitches', '/wpbl/awards', '/wpbl/compare',
  // A season series that went on to meet in the final, the longest shape the page takes.
  '/wpbl/series/firebells-vs-queens',
  // Answer pages: a league ranking with its qualifying bar, and a team's (Dec 7, 2026).
  '/wpbl/ask/highest-batting-average-2026', '/wpbl/ask/most-strikeouts-hunters-2026',
  '/wpbl/reading', '/wpbl/watch', '/wpbl/glossary', '/wpbl/data', '/wpbl/rosters', '/wpbl/draft', '/wpbl/draft/2026', ...samplePages(),
  // A video page in both shapes: a game's reel and a Short, which is its own viewer on a phone.
  '/wpbl/watch/m4GsxVjMhEY', '/wpbl/watch/dmPLhFEquWQ',
  // The one public replay (WPBL_REPLAYS in src/wpbl/routes.ts), without its broadcast.
  '/wpbl/replay/2026-08-30-heights-at-firebells',
  // Naming who is in a photo, on the dev queue (src/wpbl/dev/devPhotoTagging.ts): the real queue is
  // unpublished photos, which a recorded snapshot must never hold, so the page is swept on the
  // published ones the gallery already shows.
  '/wpbl/photos/tag?devTagQueue=1',
  // Submitting photos, signed out (the sweep has no account): the sign-in offer, which reads nothing.
  '/wpbl/photos/submit',
  '/mlb', '/mlb/scores', '/mlb/standings', '/mlb/leaders', '/mlb/stats', '/mlb/team-stats', '/mlb/fielding', '/mlb/bests', '/mlb/find', '/mlb/teams/mariners', '/mlb/glossary', '/mlb/compare', '/mlb/postseason/2026',
  '/mlb/charts', '/mlb/report-cards', '/mlb/leaders?lb=fielding', '/mlb/team-stats?lb=fielding',
  // Find with a question asked, in both sections: the rail, the table and the tally only exist once
  // there are matches, and the board switches between its layouts on its own width (Oct 2026).
  '/wpbl/stats?board=find&q=h.gte.3', '/mlb/find?q=h.gte.3',
  '/wpbl/stats?board=find&q=season~avg.gte.300', '/mlb/find?q=season~hr.gte.30',
  // The two play-log grains, which read the play log and draw a Result column of events.
  '/wpbl/stats?board=find&side=pitching&q=inning~so.gte.3', '/wpbl/stats?board=find&q=pa~hr.gte.1~on.eq.3',
  // One batter against one pitcher: the matchup as the title, each row led by its result, the line
  // summed under it and no tally card (roadmap 13g E).
  '/wpbl/stats?board=find&q=pa&bat=6d7b3ded-045e-4e4e-8028-5c52f68b4e7c&pit=4e6a118d-d3ab-485c-bedf-20c6446d7aa6',
  // Hitting's inning is a team's half-inning, whose rows are clubs: a badge where a portrait goes.
  '/wpbl/stats?board=find&q=inning~r.gte.4',
  // A run of plays: the widest unit on the board ("RET") in a column the standard PA line lacks.
  '/wpbl/stats?board=find&side=pitching&q=pa~retired.gte.7',
  // One slot filled, and a pair: two hitters, the shape the pair's skeleton reserves.
  '/mlb/compare/zack-wheeler-554430', '/mlb/compare/bobby-witt-jr-677951-vs-julio-rodriguez-677594',
  // A player page, one of each role. None was swept until Oct 20, 2026, when the field reports found
  // the page's spinner letting the contract draw first and then jump a screen down (0.39 on a phone).
  '/mlb/players/francisco-lindor-596019', '/mlb/players/tarik-skubal-669373',
  // WPBL's player page with stats: a two-way player (both role panes, clips, World Cup) and a
  // reliever with a batting cameo. The sitemap sample above is the first player listed, who has no
  // stats, so until Nov 21, 2026 the sweep only ever saw the "No stats" card.
  '/wpbl/players/kelsie-whitmore', '/wpbl/players/meggie-meidlinger',
  // A WPBL player with a National team table (regional events, read from wbsc_regional_lines and
  // drawn empty at its bundled shape first), batting and pitching rows both.
  '/wpbl/players/samaria-benitez',
  // A draft pool addition: no team, no WPBL line, World Cup and National team tables
  // (src/wpbl/api/pool.ts). Valcke over Pichardo since Dec 15, 2026: the same page with both.
  '/wpbl/players/mia-valcke',
  // The search box, opened by `?search=` with words in it: a name (its preview card at 1440), a
  // player's question, and MLB's network-answered rows. Nothing swept the box until Nov 30, 2026,
  // when its footer was found moving up to 596px as answers landed (it is a fixed height now).
  '/wpbl?search=whitmore', '/wpbl?search=whitmore%202%20hit%20games', '/mlb?search=ohtani',
  // The scouting hub, members only, so nothing swept it until Dec 17, 2026, when the dev server
  // learned to draw it signed out on made-up players (src/scouting/devFixtures.ts). Its reads never
  // leave the page, so the fixture holds only the shell's.
  '/scouting',
]
// THE BOARDS --behavior checks, and the filters it changes on each: a string clicks the pressable
// control with exactly that text, `{ select, value }` picks an option (by value or label) in the select
// of that label, and `{ tab }` clicks the underline tab of that name (the desktop table's View tabs).
// Every board here has filters a reader sets and expects to find again; the side tabs (Hitting,
// Pitching) are in the steps too, since a reload that lands on the wrong side loses the rest with it.
const BEHAVIOR_BOARDS = [
  // The slice, the team and the position are selects on every board and at every width since Dec 13,
  // 2026 (one form per control, docs/CONTROLS_PLAN.md); the view is a tab on the table.
  { route: '/wpbl/stats?board=players&side=hitting', steps: [{ select: 'Season slice', value: 'postseason' }, { select: 'Team', value: 'LA' }, '✓ Qualified', { tab: 'Advanced' }] },
  { route: '/wpbl/stats?board=players&side=fielding', steps: [{ select: 'Season slice', value: 'all' }, { select: 'Team', value: 'NY' }, { select: 'Position', value: 'SS' }, '✓ Qualified'] },
  { route: '/wpbl/stats?board=teams', steps: ['Pitching', { select: 'Season slice', value: 'postseason' }, { tab: 'Advanced' }] },
  { route: '/wpbl/stats?side=hitting', steps: ['Pitching', { select: 'Season slice', value: 'all' }] },
  { route: '/mlb/stats', steps: ['Pitching', '✓ Qualified', 'Advanced', { select: 'Season', value: '2025' }] },
  { route: '/wpbl/stats?board=charts', steps: ['Pitching', 'Qualified', 'BOS'] },
  { route: '/mlb/fielding', steps: ['SS', 'Both', '✓ Qualified'] },
  { route: '/mlb/leaders', steps: ['Pitching', 'Both', { select: 'Season', value: '2025' }] },
  { route: '/mlb/team-stats', steps: ['Pitching', 'Playoffs'] },
]
const BEHAVIOR = flag('behavior')
const SEARCH_SPEED = flag('search-speed')
// TIMING IS REPORTED, NOT FAILED, on a pull request (--timing-advisory, Dec 4, 2026). Of 47 red CI
// attempts on Dec 2 to 4, 25 were a search-speed step, 17 of them nothing else, on keys that came in
// at 16 to 24ms on the rerun of the same build; a pull request waited 20 minutes for each rerun. With
// the flag, keys over their budget on both tries exit 0 and land in the job summary and in
// --speed-report's file (which ci.yml posts on the pull request); a phrase with no rows, a pick never
// ready, an error or a fixture miss still exits 1, since none of those is the runner. The nightly
// run on `main` (search-speed.yml) leaves the flag off, so a real regression still goes red, within
// a day and without holding anyone's pull request.
const TIMING_ADVISORY = flag('timing-advisory')
const SPEED_REPORT = opt('speed-report', '')
// What readers type: names first, since they are most of the picks (ROADMAP-WPBL, "Search: what's
// next" item 13), one with a slip in it (the forgiving pass), then the question shapes that run the
// most readers: a ranking, a record, a player's question, a situation, a first.
const SEARCH_PHRASES = [
  'whitmore', 'sato', 'kelsie whitmor', 'hunters', 'whitmore avg',
  'most hr in a game', 'whitmore 2 hit games', 'hr with risp', 'first grand slam', 'most strikeouts in an inning',
]
// Per key. WORK is what fails: Chrome's own total of main-thread time (script, style, layout, paint)
// while a phrase is typed and its answers land, over the keys typed. It is the steady measure: the
// time a key takes to paint (P90, WORST) is rounded to 8ms frames and moves by a frame or two between
// runs. On CI's runner, the first run (Nov 30, 2026) did 9 to 25ms of work a key, so 50 is twice the
// worst with room for a slow day; the production build before that pull request did several times
// that and fails. The runner is about a fast desktop at 2x, not at 4x as first assumed: compare a
// local run at `--cpu 2`. WORST at 200ms is what Chrome calls a poor interaction.
const SEARCH_BUDGET = { work: 50, worst: 200, longTask: 250 }
const SEARCH_KEY_DELAY_MS = 70
// --seasons: the WPBL with a second season, from the dev fake 2027 (src/wpbl/dev/devSecondSeason.ts:
// every 2026 regular-season game moved a year on, the first 40% of them played). The league has one
// season until spring 2027, so every season menu, "All seasons" and each board's two-year shape
// (a Year column, years on dates, career totals) has never been on a swept page; this sweeps them
// before the first 2027 final puts them in front of readers. Each page is swept on the default year
// (2027), on 2026 and on every season, which the pages without that choice read as 2027.
const SEASONS = flag('seasons')
const SEASON_PICKS = ['', 'season=2026', 'season=all']
const withPick = (route, pick) => (pick ? `${route}${route.includes('?') ? '&' : '?'}${pick}` : route)
const SEASON_ROUTES = [
  // Every board on Stats that can show every season, and Overall, which cannot.
  '/wpbl/stats', '/wpbl/stats?board=players&side=hitting', '/wpbl/stats?board=players&side=pitching',
  '/wpbl/stats?board=players&side=fielding', '/wpbl/stats?board=players&side=overall',
  '/wpbl/stats?board=teams', '/wpbl/stats?board=bests', '/wpbl/stats?board=charts',
  // Find at each shape a second season changes: season rows (a Year column), a career, game rows
  // (a year on every date), a stretch (dates beside the year) and a play-log grain.
  '/wpbl/stats?board=find&q=season~hr.gte.1', '/wpbl/stats?board=find&q=season~career.1~avg.gte.300',
  '/wpbl/stats?board=find&q=hr.gte.2', '/wpbl/stats?board=find&q=season~stretch.5~hr.gte.1',
  '/wpbl/stats?board=find&side=pitching&q=inning~so.gte.3',
  // Every other page with a season menu.
  '/wpbl/standings', '/wpbl/teams', '/wpbl/teams/hunters', '/wpbl/series/firebells-vs-queens',
  // The season recap, which keeps to the last finished season whatever is picked.
  //
  // NOT HOME, NOR A PLAYER PAGE (which draws Home under it on a phone): Home picks its in-season or
  // offseason shape by the calendar, the fixture's clock is November 2026, and the fake 2027 has
  // games played in August 2027, so its loading frame is the offseason and its page the season, a
  // jump no reader can meet. Home in season is swept once the fixture is recorded during one.
  '/wpbl/season',
].flatMap(r => (r.startsWith('/wpbl/stats') || ['/wpbl/standings', '/wpbl/teams', '/wpbl/teams/hunters', '/wpbl/series/firebells-vs-queens'].includes(r)
  ? SEASON_PICKS.map(p => withPick(r, p)) : [r]))
// The fake 2027's map is built from the schedule and remembered in this key; a stub turns the
// overlay on, and a first load of a page that reads the schedule fills it in (runCase).
const SEASONS_KEY = 'sd:dev-second-season'
// --section wpbl|mlb: only that section's routes, from whichever list the pass sweeps. CI's
// `changes` job picks it (scripts/sweep-scope.mjs) when a pull request reaches one section's code
// alone, so a WPBL roster fix does not sweep MLB's 24 routes. The push to `main` sweeps all.
const SECTION = opt('section', 'all')
if (!['all', 'wpbl', 'mlb'].includes(SECTION)) {
  console.error(`--section is all, wpbl or mlb, not ${SECTION}.`)
  process.exit(2)
}
// The leading slash is optional because Git Bash rewrites an argument that starts with one into a
// Windows path (/wpbl becomes C:/Program Files/Git/wpbl) before node ever sees it.
const ALL_ROUTES = (opt('routes', '')
  ? opt('routes', '').split(',').map(r => (r.startsWith('/') ? r : `/${r}`))
  : BEHAVIOR ? BEHAVIOR_BOARDS.map(b => b.route) : SEASONS ? SEASON_ROUTES : DEFAULT_ROUTES
).filter(r => SECTION === 'all' || r === `/${SECTION}` || r.startsWith(`/${SECTION}/`) || r.startsWith(`/${SECTION}?`))
// Every record runs the behavior pass as well, on the boards among its routes (all of them on a
// full record). A full record replaces the fixture, and without this it would drop the reads only a
// changed filter makes; a merge of one board's route records what its filters read along with it,
// so the one command a failed replay prints covers both passes.
const RUN_BEHAVIOR = BEHAVIOR || RECORD
// --shard i/n: every n-th route from the i-th, so CI can split the sweep across parallel jobs. By
// ROUTE rather than by page load, so each job warms only the routes it sweeps: warming all of them
// took a minute and a half of a thirteen-minute job before it was split.
const SHARD = /^(\d+)\/(\d+)$/.exec(opt('shard', '1/1'))
if (!SHARD || +SHARD[1] < 1 || +SHARD[1] > +SHARD[2]) {
  console.error('--shard takes i/n, with 1 <= i <= n')
  process.exit(2)
}
// WCAG 1.4.11's floor for the edge of a component, and CLAUDE.md's "Borders" rule.
const BORDER_FLOOR = 3
// The smallest chart text a phone may print, in CSS px. Below it an axis number is guesswork.
const CHART_TEXT_FLOOR = 10
// axe-core, the accessibility engine behind Lighthouse and most browser audits, injected into each
// page after it settles. Its rules cover what only a rendered page can show: text
// contrast against what is really behind it, a control with no name, an image with no alt, an
// input with no label. axe has no rule for the contrast of a BORDER (1.4.11), which is why
// probeBorders above exists beside it.
const AXE_SOURCE = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
// The rules enforced, by name rather than by WCAG tag, so turning one on is a decision: each of
// these read clean on every page the day it was added. Text contrast, and every control, link,
// image and input carrying a name a screen reader can say.
const AXE_RULES = ['color-contrast', 'link-in-text-block', 'button-name', 'aria-command-name', 'link-name', 'image-alt', 'input-button-name', 'label', 'select-name']

const ROUTES = ALL_ROUTES.filter((_, k) => k % +SHARD[2] === +SHARD[1] - 1)
// A narrowed section can leave a pass nothing in this slice (MLB has no second-season pages, and
// the experiments route is WPBL's). That is a pass with nothing to do, not a mistake in the call.
if (SECTION !== 'all' && !ROUTES.length && !SEARCH_SPEED && !flag('search-states')) {
  console.log(`Nothing to sweep: no ${SECTION} routes in this pass's slice ${SHARD[1]}/${SHARD[2]}.`)
  process.exit(0)
}

// ─── In-page probes (run inside the browser, so plain DOM only) ──────────────

/**
 * Every piece of chart text printed smaller than `floor` px. The printed size is the font size in
 * the drawing's units times the drawing's scale on screen (its CTM), which is what a fixed viewBox
 * squeezed into a phone gets wrong. Only drawings at least 120px wide count: an icon is not a chart.
 */
function probeChartText(floor) {
  const out = []
  const seen = new Set()
  for (const el of document.querySelectorAll('svg text')) {
    const svg = el.ownerSVGElement
    if (!svg || svg.getBoundingClientRect().width < 120) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0 || !el.textContent.trim()) continue
    let opacity = 1
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n)
      if (cs.display === 'none' || cs.visibility === 'hidden') { opacity = 0; break }
      opacity *= parseFloat(cs.opacity)
    }
    if (opacity === 0) continue
    const m = el.getScreenCTM()
    if (!m) continue
    const px = parseFloat(getComputedStyle(el).fontSize) * Math.hypot(m.a, m.b)
    if (!(px < floor)) continue
    const text = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)
    const where = svg.getAttribute('aria-label') || svg.closest('[aria-label]')?.getAttribute('aria-label') || 'svg'
    const key = `${where}|${Math.round(px * 10)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ kind: 'chart-text', px: Number(px.toFixed(1)), text, where: `svg[${where.slice(0, 50)}]` })
  }
  return out
}

/**
 * Every scatter plot that was handed names to draw and drew none. A plot of players names its
 * standouts beside their dots; until Oct 2026 the only places offered were right and left of a dot,
 * and the league's best OPS, the top dot on the plot, went unnamed with nothing failing. A plot
 * marks itself (`data-scatter`, with `data-names` when it was given any) and each name it draws
 * (`data-name-label`), so this reads what the reader sees rather than re-deriving the placement.
 */
function probeChartNames() {
  const out = []
  for (const svg of document.querySelectorAll('svg[data-scatter][data-names]')) {
    if (svg.getBoundingClientRect().width < 120) continue
    if (svg.querySelectorAll('[data-pid]').length < 6) continue
    if (svg.querySelector('[data-name-label]')) continue
    out.push({ kind: 'chart-names', px: 0, text: 'no names drawn', where: `svg[${(svg.getAttribute('aria-label') || 'svg').slice(0, 50)}]` })
  }
  return out
}

/**
 * A row marked `data-one-row="<min width>"` whose children no longer share one line at or above
 * that viewport width. The stats control bar wrapped its team chips onto a second line at every
 * desktop width after Overall joined it (Nov 9, 2026), the latest of several times a control
 * added to that row did the same, and no other check sees a wrap: nothing overflows, it just
 * grows a line. At Large text the width scales by `scale`: every control is wider, and a second
 * line is the right fallback on a narrow desktop then (960px is 32px short at Large text).
 */
function probeOneRow(scale) {
  const out = []
  for (const row of document.querySelectorAll('[data-one-row]')) {
    if (window.innerWidth < Number(row.getAttribute('data-one-row')) * scale) continue
    const boxes = [...row.children].map(k => k.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0)
    // Two children on different lines: one starts at or below where another ends.
    const wrapped = boxes.some(a => boxes.some(b => b.top >= a.bottom - 1))
    if (wrapped) {
      out.push({
        kind: 'wrapped', px: Math.round(row.getBoundingClientRect().height),
        text: row.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), where: '[data-one-row]',
      })
    }
  }
  return out
}

/** Every visible element that holds text of its own, with what the checks need to know. */
function probeOverflow(includeEllipsis) {
  const de = document.documentElement
  const vw = de.clientWidth
  const out = { pageOverflow: Math.max(0, de.scrollWidth - vw), culprit: '', issues: [] }
  // WHAT WIDENS THE PAGE: the outermost box past the right edge whose parent is not, which is
  // usually the one to fix. A number alone sent every one of these to a throwaway script.
  if (out.pageOverflow) {
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.right <= vw + 1 || el.parentElement.getBoundingClientRect().right > vw + 1) continue
      const cls = [...el.classList].filter(c => !/^css-/.test(c)).slice(0, 2).join('.')
      out.culprit = `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''} ${Math.round(r.width)}px wide, ends at ${Math.round(r.right)} "${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      break
    }
  }
  const describe = el => {
    const text = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60)
    const chain = []
    for (let n = el; n && n !== document.body && chain.length < 3; n = n.parentElement) {
      chain.unshift(n.tagName.toLowerCase() + (n.getAttribute('aria-label') ? `[${n.getAttribute('aria-label')}]` : ''))
    }
    return { text, where: chain.join(' > ') }
  }
  const scrollsX = n => { const o = getComputedStyle(n).overflowX; return o === 'auto' || o === 'scroll' }
  // An ancestor that scrolls OR clips sideways owns what lies past the edge: a table that scrolls,
  // or a carousel track parking the next slide off-screen (overflow hidden, by design).
  // Only one narrower than the screen counts: a page-wide `overflow-x: hidden` wrapper would
  // otherwise excuse every real off-screen bug under it.
  const containsX = n => scrollsX(n) || (getComputedStyle(n).overflowX !== 'visible' && n.getBoundingClientRect().width < vw - 1)
  for (const el of document.body.querySelectorAll('*')) {
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
    const r = el.getBoundingClientRect()
    // A 1px box is the visually-hidden pattern (the SEO <h1> on every page): clipped by design.
    if (r.width <= 1 || r.height <= 1) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'inline') {
      // An inline box has no clientWidth to compare against; its block parent is checked instead.
      if (cs.display === 'inline' && r.right > vw + 1) {
        let n = el.parentElement, scrolled = false
        for (; n && n !== document.body; n = n.parentElement) if (containsX(n)) { scrolled = true; break }
        if (!scrolled) out.issues.push({ kind: 'offscreen', px: Math.round(r.right - vw), ...describe(el) })
      }
      continue
    }
    // SVG TEXT HAS NO BOX TO SPILL. A chart's <text> reports a scrollWidth and a clientWidth that
    // are the same meaningless number, and the label lies wherever the drawing puts it, so the box
    // checks below read every axis label on /mlb/charts as spilling (636 findings, none of them
    // real). Off the screen is still worth knowing, so that check alone runs for them.
    const svgText = el instanceof SVGElement
    const over = svgText ? 0 : el.scrollWidth - el.clientWidth
    // A single glyph (▸, a medal emoji) is often set in a box deliberately narrower than it, with
    // negative margins, so it can hang into the gutter. Words and numbers are what clip.
    // Counted as the reader sees it, by grapheme: ⚔️ and 🏖️ are two code points each (the emoji and a
    // variation selector), and counted by code point they read as a word that spills its box.
    const glyph = [...new Intl.Segmenter().segment(el.textContent.trim())].length === 1
    if (over > 1 && !(glyph && cs.overflowX === 'visible')) {
      if (cs.overflowX === 'visible') out.issues.push({ kind: 'spills', px: over, ...describe(el) })
      else if (cs.textOverflow === 'ellipsis') { if (includeEllipsis) out.issues.push({ kind: 'ellipsis', px: over, ...describe(el) }) }
      else if (!scrollsX(el)) out.issues.push({ kind: 'clipped', px: over, ...describe(el) })
    }
    if (r.right > vw + 1) {
      let n = el, scrolled = false
      for (; n && n !== document.body; n = n.parentElement) if (containsX(n)) { scrolled = true; break }
      if (!scrolled) out.issues.push({ kind: 'offscreen', px: Math.round(r.right - vw), ...describe(el) })
    }
  }
  return out
}

/**
 * Every drawn outline that is too faint to see: a box bordered on all four sides (a card, a chip,
 * a button, a series box) whose edge comes out under `floor` against what is behind it.
 * CLAUDE.md's "Borders" rule, at WCAG's 3:1 for the edge of a component.
 *
 * WHAT COUNTS AS THE EDGE. The border against the first opaque color behind the box, after
 * compositing every translucent layer between them, with the box's own opacity (and its
 * ancestors') applied. If the box's FILL already stands out from what is behind it, the fill is
 * the edge and the border is decoration, so the better of the two is what is measured: a team-
 * colored chip needs no outline. A row rule (one side only) is not an outline and is not checked,
 * nor is anything disabled, which WCAG exempts. Anything over a background image or gradient is
 * skipped, since there is no single color to measure against.
 */
function probeBorders(floor) {
  const parse = c => {
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
    return [r, g, b, a]
  }
  const over = (fg, bg) => fg.slice(0, 3).map((c, i) => c * fg[3] + bg[i] * (1 - fg[3]))
  const lum = rgb => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
  }
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const pageBg = parse(getComputedStyle(document.body).backgroundColor) ?? [255, 255, 255, 1]
  /** The solid color behind `el`, or null over an image or a gradient. */
  const behind = el => {
    const layers = []
    for (let n = el.parentElement; n; n = n.parentElement) {
      const cs = getComputedStyle(n)
      if (cs.backgroundImage !== 'none') return null
      const c = parse(cs.backgroundColor)
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break }
    }
    let base = pageBg.slice(0, 3)
    for (const l of layers.reverse()) base = over(l, base)
    return base
  }
  const out = []
  const seen = new Set()
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    const w = ['Top', 'Right', 'Bottom', 'Left'].map(sd => parseFloat(cs[`border${sd}Width`]))
    if (w.some(v => !(v >= 1)) || cs.borderTopStyle === 'none' || cs.borderTopStyle === 'hidden') continue
    if (cs.visibility === 'hidden' || cs.display === 'none') continue
    const r = el.getBoundingClientRect()
    if (r.width < 12 || r.height < 12) continue
    if (el.matches(':disabled, [aria-disabled="true"]') || el.closest('[aria-hidden="true"]')) continue
    const border = parse(cs.borderTopColor)
    if (!border || border[3] === 0) continue
    const bg = behind(el)
    if (!bg) continue
    // OVER A PICTURE, NOT A PAGE: a rail's arrow or a play badge sits on a photo, which the
    // ancestors' backgrounds know nothing about, so there is no one color to measure against.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    if (document.elementsFromPoint(cx, cy).some(n => !el.contains(n) && !n.contains(el) && /^(IMG|VIDEO|CANVAS|PICTURE)$/.test(n.tagName))) continue
    let opacity = 1
    for (let n = el; n; n = n.parentElement) opacity *= parseFloat(getComputedStyle(n).opacity)
    // Faded on purpose (an eliminated team's row in the bracket, at 50%), which is the same signal
    // as a disabled control and is exempt for the same reason; or faded out entirely (a rail arrow
    // with nothing to scroll to), which is not on screen at all.
    if (opacity < 0.75) continue
    const edge = ratio(over([...border.slice(0, 3), border[3] * opacity], bg), bg)
    const fill = parse(cs.backgroundColor)
    const fillEdge = fill && fill[3] > 0 ? ratio(over([...fill.slice(0, 3), fill[3] * opacity], bg), bg) : 1
    const best = Math.max(edge, fillEdge)
    if (best >= floor) continue
    const text = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)
    const key = `${cs.borderTopColor}|${text}`
    if (seen.has(key)) continue
    seen.add(key)
    const chain = []
    for (let n = el; n && n !== document.body && chain.length < 3; n = n.parentElement) {
      chain.unshift(n.tagName.toLowerCase() + (n.getAttribute('aria-label') ? `[${n.getAttribute('aria-label')}]` : ''))
    }
    out.push({ kind: 'border', px: Number(best.toFixed(2)), text: `${cs.borderTopColor} ${text}`.trim(), where: chain.join(' > ') })
  }
  return out
}

/** Where every piece of text sits: for each tag and text, the boxes of every copy of it. */
function probeAnchors() {
  const out = {}
  // Whether an element rides in a fixed box (a dialog, the bottom bar), memoized up the tree.
  const fixed = new Map()
  const isFixed = el => {
    if (!el || el === document.body) return false
    if (!fixed.has(el)) fixed.set(el, getComputedStyle(el).position === 'fixed' || isFixed(el.parentElement))
    return fixed.get(el)
  }
  for (const el of document.body.querySelectorAll('*')) {
    const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim().replace(/\s+/g, ' ')
    if (!own || own.length > 80) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) continue
    // Text nobody can see cannot be seen to move. This is a skeleton's placeholder words: MUI's
    // Skeleton hides its children and draws its bar with `transform: scale(1, 0.6)`, which the
    // rect reports, so a stat label held open under a bar read as 40% shorter than the real one
    // (the awards sheet's "AVG", dh=5) when the box it reserves is exactly the loaded one.
    if (getComputedStyle(el).visibility === 'hidden') continue
    // Nor can text under an open modal, which MUI marks aria-hidden. /wpbl/awards is a dialog over
    // Home, and Home loading behind it is invisible; measured, its own "Fan awards" heading paired
    // with the dialog's title and failed CI on a slow runner.
    if (el.closest('[aria-hidden="true"]')) continue
    const key = `${el.tagName.toLowerCase()}|${own}`
    // A fixed box is measured against the screen and everything else against the document, so a
    // page that scrolls itself while loading (WPBL Home tucks the toolbar on a touch screen) does
    // not read as the dialog over it moving: /wpbl/awards' title "moved" 129px that way.
    const [ox, oy] = isFixed(el) ? [0, 0] : [scrollX, scrollY]
    ;(out[key] ??= []).push({ x: r.left + ox, y: r.top + oy, w: r.width, h: r.height })
  }
  return out
}

/** Lets a running transition finish (a dialog sliding in), capped, so a snapshot never measures
 *  something mid-flight. A skeleton's pulse repeats for ever and is not waited on. */
function settleAnimations() {
  const finite = document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity)
  return Promise.race([
    Promise.all(finite.map(a => a.finished.catch(() => {}))),
    new Promise(r => setTimeout(r, 2000)),
  ])
}

/**
 * Pairs each copy of a text with a copy of the same text in the loaded page, nearest first.
 * NOT BY DOCUMENT ORDER, which is what this did until Oct 2026: "the third 2" is a different
 * element once the loaded page has another "2" earlier in the DOM, and /wpbl/awards, whose ballot
 * ranks are a column of 2s and 3s, reported six shifts of about 1,500px that were nothing moving
 * at all. A real shift still shows, because every copy of the text moves with it; what this
 * cannot see is a copy that moves to exactly where another copy used to be.
 */
function pairAnchors(before, after) {
  const pairs = []
  for (const [key, as] of Object.entries(before)) {
    const bs = after[key]
    if (!bs) continue
    const cand = as.flatMap((a, i) => bs.map((b, j) => ({
      i, j, d: Math.abs(b.y - a.y) + Math.abs(b.x - a.x) + Math.abs(b.h - a.h) })))
    cand.sort((p, q) => p.d - q.d)
    const usedA = new Set(), usedB = new Set()
    for (const { i, j } of cand) {
      if (usedA.has(i) || usedB.has(j)) continue
      usedA.add(i); usedB.add(j)
      pairs.push({ text: key.slice(key.indexOf('|') + 1), a: as[i], b: bs[j] })
    }
  }
  return pairs
}

// ─── Record and replay ────────────────────────────────────────────────────────

/** What makes two requests the same request. Supabase is matched on path, not origin, because
 *  CI points the client at a placeholder URL (no `.env`); `prefer` and `range` change what
 *  PostgREST answers (a count, a page), and an RPC's arguments are its POST body. */
function requestKey(req) {
  const u = new URL(req.url())
  const supabase = /^\/(rest|functions|storage)\/v1\//.test(u.pathname)
  const h = req.headers()
  return [req.method(), supabase ? `supabase${u.pathname}${u.search}` : u.href,
    h.prefer ?? '', h.range ?? '', req.postData() ?? ''].join(' ')
}

/**
 * FIREFOX OVER BIDI HANDS OVER NO POST BODY, so an RPC's key ends where its arguments would be and
 * matches nothing Chrome recorded. Without the body, the one recording with the same method, address
 * and headers is the answer; two or more (one RPC asked with different arguments) is a miss, since
 * guessing between them would sweep a page with the wrong data.
 */
let byBodyless = null
function bodyless(req) {
  if (!FIREFOX || req.method() !== 'POST' || req.postData()) return undefined
  if (!byBodyless) {
    byBodyless = new Map()
    for (const k of Object.keys(fixture.responses)) {
      const head = k.split(' ').slice(0, 4).join(' ')
      byBodyless.set(head, byBodyless.has(head) ? null : k)
    }
  }
  const k = byBodyless.get(requestKey(req).split(' ').slice(0, 4).join(' '))
  return k ? fixture.responses[k] : undefined
}

/** The same idea for an image: one in Supabase storage is named by the client's URL, which CI changes. */
const imageKey = url => url.replace(/^https?:\/\/[^/]+(?=\/storage\/v1\/)/, 'supabase')

// misses: request -> the routes that asked for it, so the report can name the re-record to run.
const fixture = { recordedAt: 0, responses: {}, images: {}, misses: new Map(), loaded: new Set() }

/** One file per response, named by its request: a branch that adds a read adds a file, and only
 *  two branches re-recording the SAME read can conflict. The key is kept inside for reading. */
const responseFile = key => `${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}.json.gz`

// ROWS A JOB STORES CARRY THE VERSION OF THE CODE THAT WROTE THEM, and a page shows only its own
// version's: a stale one falls back or draws dashes, which is right on the site and wrong here. A
// branch that bumps a version cannot record rows at it, since the job that writes them runs after the
// merge, so from the bump until somebody recorded everything again the sweep passed boards of dashes:
// the Tracked view and team WAR had both been checked empty for weeks (Dec 30, 2026 audit). A replay
// therefore serves the recorded rows as the code's own version. A figure the old rows lack still
// dashes, and a shape the new code cannot read fails the page, which is the time to record again.
const STORED_VERSIONS = [
  { table: 'wpbl_tracked_seasons', name: 'TRACKED_SEASONS_VERSION', file: '../src/wpbl/derive/trackedSeasonsVersion.ts' },
  { table: 'wpbl_player_seasons', name: 'PLAYER_SEASONS_VERSION', file: '../src/wpbl/derive/playerSeasons.ts' },
].map(v => {
  const found = fs.readFileSync(new URL(v.file, import.meta.url), 'utf8').match(new RegExp(`export const ${v.name} = (\\d+)`))
  if (!found) throw new Error(`${v.name} is not in ${v.file}`)
  return { ...v, version: Number(found[1]) }
})
const restamped = new Map()

/** A recorded response with its stored rows on the code's version, or as it was. */
function onCodeVersion(key, res) {
  const v = STORED_VERSIONS.find(x => key.includes(`/rest/v1/${x.table}?`))
  if (!v || !res.text?.startsWith('[')) return res
  const rows = JSON.parse(res.text)
  if (!rows.some(r => 'version' in r && r.version !== v.version)) return res
  restamped.set(v.table, Math.min(restamped.get(v.table) ?? Infinity, ...rows.map(r => r.version)))
  return { ...res, text: JSON.stringify(rows.map(r => ({ ...r, version: v.version }))) }
}

function loadFixture() {
  try {
    const dir = fs.readdirSync(FIXTURE)
    fixture.recordedAt = JSON.parse(fs.readFileSync(new URL('meta.json', FIXTURE), 'utf8')).recordedAt
    fixture.images = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(new URL('images.json', FIXTURE), 'utf8')))
      .map(([k, v]) => [imageKey(k), v]))
    for (const f of dir.filter(f => f.endsWith('.json.gz'))) {
      const { key, ...res } = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(f, FIXTURE))).toString('utf8'))
      fixture.responses[key] = onCodeVersion(key, res)
      fixture.loaded.add(key)
    }
    for (const { table, version } of STORED_VERSIONS) {
      if (restamped.has(table)) console.log(`${table}: recorded at version ${restamped.get(table)}, served as ${version}.`)
    }
  } catch (err) {
    console.error(`No fixture to replay. Record one first: npm run sweep:record\n${err.message}`)
    process.exit(2)
  }
}

function saveFixture() {
  const { recordedAt, responses, images } = fixture
  fs.mkdirSync(FIXTURE, { recursive: true })
  // A full record replaces the fixture, so a read no page makes any more leaves with it. A merge
  // only adds, and rewrites nothing it did not record, which is what keeps its diff to its reads.
  const keep = new Set(Object.keys(responses).map(responseFile))
  if (!MERGE) for (const f of fs.readdirSync(FIXTURE)) if (f.endsWith('.json.gz') && !keep.has(f)) fs.rmSync(new URL(f, FIXTURE))
  for (const [key, res] of Object.entries(responses)) {
    const file = new URL(responseFile(key), FIXTURE)
    if (MERGE && fixture.loaded.has(key)) continue
    // mtime 0 in the gzip header, so recording the same answer twice writes the same bytes.
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ key, ...res }), { level: 9 }))
  }
  // Sorted, one image a line, so two branches' new images merge as text.
  const sorted = Object.keys(images).sort().map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(images[k])}`)
  fs.writeFileSync(new URL('images.json', FIXTURE), `{\n${sorted.join(',\n')}\n}\n`)
  fs.writeFileSync(new URL('meta.json', FIXTURE), `${JSON.stringify({ recordedAt }, null, 2)}\n`)
  console.log(`Recorded ${Object.keys(responses).length} responses and ${Object.keys(images).length} image sizes.`)
}

const isApp = url => url.startsWith(BASE)
const TEXTUAL = /json|text|javascript|xml|csv/

/** Pages drawn for the site owner alone while they are checked on production. The sweep signs in
 *  as nobody, so it opens these in the dev build's owner view (`sdForceOwner`, src/lib/admin.ts),
 *  or it would sweep "Not available" and the page itself would be checked by nothing. Take a route
 *  off when its gate comes off. */
const OWNER_ROUTES = new Set(['/wpbl/pitches'])

/** Wire a context for --record or --replay; a plain sweep leaves the network alone. */
async function wireContext(ctx, route) {
  if (OWNER_ROUTES.has(route)) {
    await ctx.addInitScript(() => { try { localStorage.setItem('sdForceOwner', '1') } catch { /* private mode */ } })
  }
  if (!RECORD && !REPLAY) return
  await ctx.clock.setFixedTime(fixture.recordedAt)
  // And seed the dice: MLB's home feed picks its featured teams and players at random, and a
  // different pick is a different request.
  await ctx.addInitScript(() => {
    let a = 0x5eed
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  })
  if (RECORD) {
    ctx.on('response', async res => {
      const req = res.request()
      if (isApp(req.url()) || !['fetch', 'xhr'].includes(req.resourceType())) return
      const key = requestKey(req)
      if (key in fixture.responses) return
      try {
        const body = await res.body()
        const type = res.headers()['content-type'] ?? ''
        const keep = ['content-type', 'content-range', 'preference-applied']
        fixture.responses[key] = {
          status: res.status(),
          headers: Object.fromEntries(Object.entries(res.headers()).filter(([k]) => keep.includes(k))),
          ...(TEXTUAL.test(type) ? { text: body.toString('utf8') } : { base64: body.toString('base64') }),
        }
      } catch { /* a redirect or an aborted poll has no body; the next copy of it will */ }
    })
    // A MERGE ANSWERS FROM THE FIXTURE what the fixture already holds, so the page draws what the
    // replay will draw and a click lands where the replay's will. Live, the tab bar pass clicked
    // MLB Home's first player link on today's data, recorded that player, and the replay, drawing
    // October's Home, clicked another one it had no reads for (Dec 2026).
    if (MERGE) {
      await ctx.route(url => !isApp(url.href), async handle => {
        const req = handle.request()
        const hit = ['fetch', 'xhr'].includes(req.resourceType()) && fixture.loaded.has(requestKey(req)) && fixture.responses[requestKey(req)]
        if (!hit) return handle.continue()
        return handle.fulfill({ status: hit.status, headers: hit.headers, body: hit.text ?? Buffer.from(hit.base64, 'base64') })
      })
    }
    return
  }
  await ctx.route(url => !isApp(url.href), async handle => {
    const req = handle.request()
    // The player's script and its embed: a frame the page reserves whatever loads in it, and not
    // ours to record. Refused, the player takes its plain-embed path, and the box does not move.
    if (/(^|\.)(youtube|youtube-nocookie)\.com$/.test(new URL(req.url()).hostname)) return handle.abort()
    if (req.resourceType() === 'image') {
      const [w, h] = fixture.images[imageKey(req.url())] ?? [1, 1]
      return handle.fulfill({ status: 200, contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8884"/></svg>` })
    }
    const hit = fixture.responses[requestKey(req)] ?? bodyless(req)
    // A NAME SEARCH FOR PART OF A TYPED PHRASE is the box's debounce firing in a pause between two
    // keys, so whether it happens is the runner's timing: on Dec 4, 2026 Firefox paused long enough
    // inside "first grand slam" to ask StatsAPI for "first grand", which no recording had, and the
    // run failed on a read the next key replaces anyway. It gets an empty answer and is not a miss.
    // A whole phrase still has to be in the fixture.
    const names = !hit && new URL(req.url()).searchParams.get('names')
    if (names && [...SEARCH_PHRASES, ...SEARCH_PICKS.map(p => p.q)].some(p => p !== names && p.startsWith(names))) {
      return handle.fulfill({ status: 200, contentType: 'application/json', body: '{"people":[]}' })
    }
    if (!hit) {
      const miss = `${req.method()} ${req.url()}`
      fixture.misses.set(miss, (fixture.misses.get(miss) ?? new Set()).add(route))
      return handle.abort()
    }
    return handle.fulfill({ status: hit.status, headers: hit.headers,
      body: hit.text ?? Buffer.from(hit.base64, 'base64') })
  })
}

/** The natural size of every picture on the page, so a replay can draw a box that size. */
function probeImages() {
  return [...document.images].filter(i => i.complete && i.naturalWidth)
    .map(i => [i.currentSrc, i.naturalWidth, i.naturalHeight])
}

async function recordImages(page) {
  if (!RECORD) return
  for (const [src, w, h] of await page.evaluate(probeImages)) {
    // A merge only adds, as it does responses: MLB serves a headshot 636px tall today that was 640
    // in October, and rewriting it put 33 unrelated lines in a one-page record's diff.
    if (!isApp(src) && !(MERGE && imageKey(src) in fixture.images)) fixture.images[imageKey(src)] = [w, h]
  }
}

// ─── Driver ───────────────────────────────────────────────────────────────────

const settle = async (page, ms) => {
  // The live poll can keep the network busy for ever, so idle is a hope, not a requirement.
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(ms)
}

// WHAT STILL SAYS "LOADING", visible on the page: index.html's boot line (the app has not mounted),
// an MUI skeleton or spinner, or a box marked aria-busy (a card's own loading branch).
const LOADING_SELECTOR = '#sd-boot-status, .MuiSkeleton-root, .MuiCircularProgress-root, [aria-busy="true"]'
function probeLoading(selector) {
  return [...document.querySelectorAll(selector)].filter(el => {
    const r = el.getBoundingClientRect()
    if (!(r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden')) return false
    // A shimmer laid over a picture that has not loaded is not the page loading: its box is the
    // picture's, already reserved, and a lazy image below the fold never loads in a page nobody
    // scrolls (the fan-photo rail on a player page sat there for good).
    if (el.parentElement?.querySelector(':scope > img, :scope > picture')) return false
    // Nor is an infinite list's edge, which loads the next stretch only as the reader nears it
    // (the MLB scores timeline). It marks itself so this does not have to guess.
    return !el.closest('[data-load-edge]')
  }).map(el => {
    if (el.id) return `#${el.id}`
    // Named by the nearest thing a person would recognize: an aria-label on it or above it, else
    // the heading of the section it sits in, so a finding says WHICH skeleton is stuck.
    const kind = el.matches('.MuiSkeleton-root') ? 'skeleton' : el.matches('.MuiCircularProgress-root') ? 'spinner' : 'aria-busy'
    const labeled = el.closest('[aria-label]')?.getAttribute('aria-label')
    let heading = null
    for (let n = el; n && n !== document.body && !heading; n = n.parentElement) {
      heading = n.querySelector('h1, h2, h3, [role="heading"]')?.textContent.trim().slice(0, 40) || null
    }
    return `${kind} in ${labeled ? `[${labeled}]` : heading ? `"${heading}"` : 'page'}`
  })
}

/**
 * Waits until nothing on the page says it is loading, and returns what still does if it never
 * stops. NETWORK IDLE IS NOT "LOADED". Under four parallel pages Vite serves a lazy chunk or a
 * page's second read late, and the probe ran on whatever was there: on Nov 6, 2026 about half of
 * one slice's team-page cases measured a page with no heading yet, or its spec box still loading,
 * and passed. That hid "HUNTERS" spilling its fill for as long as the readout lost the race, and
 * a sweep that quietly checks less is the failure this file exists to remove. So a page still
 * loading after the wait is a finding, not a pass.
 *
 * THE WAIT IS FOR A STUCK PAGE, NOT A SLOW ONE. It was 10s until Nov 30, 2026, when MLB and WPBL
 * player pages at phone widths failed it at random on CI and on main alike. Profiled, they were
 * not stuck: under CI's CPU, React's development build (the sweep runs on Vite's dev server) took
 * 14 to 18s to draw them, where the production build drew the same pages, at the same 4x CPU
 * slowdown, 0.4 to 2.7s after load. A page that never finishes still fails; one the dev build is
 * slow to draw now waits for it, and the probes below still only ever run on a loaded page.
 */
async function waitForContent(page, ms = 30_000) {
  const until = Date.now() + ms
  for (;;) {
    const left = await page.evaluate(probeLoading, LOADING_SELECTOR)
    if (!left.length || Date.now() > until) return left
    await page.waitForTimeout(150)
  }
}

// FIREFOX OVER BIDI LOSES ITS WINDOWS after a few hundred contexts: every new tab then fails with
// "can't access property selectedTab" (twice in full runs, about 18 minutes in, Nov 23, 2026), and
// asking again asks the same broken browser. The case that met it gets a fresh Firefox, once, which
// every case after it shares; the one tab opened at launch keeps a window open between contexts.
// OVERLAY SCROLLBARS, as a phone, Windows 11 and macOS draw them. Linux Firefox on CI drew a 6px
// classic bar, so every 100vw strip at 375 read as a sideways scroll no phone has (Dec 1, 2026).
// Nothing moves while the sweep measures: transitions, animations, and a view transition's
// pseudo-elements, which `*` does not reach (a search pick's morph, src/ui/pickMorph.tsx).
const STILL_CSS = '*, *::before, *::after { transition: none !important; animation: none !important; } '
  + '::view-transition-group(*), ::view-transition-image-pair(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; }'

const firefoxOptions = (prefs = {}) => ({
  channel: 'moz-firefox', ...(process.env.SWEEP_FIREFOX ? { executablePath: process.env.SWEEP_FIREFOX } : {}),
  firefoxUserPrefs: { 'ui.useOverlayScrollbars': 1, 'widget.gtk.overlay-scrollbars.enabled': true, ...prefs },
})
async function launchFirefox(prefs) {
  const b = await firefox.launch(firefoxOptions(prefs))
  await b.newPage()
  return b
}
const lostFirefox = err => FIREFOX && /selectedTab|browsingContext\.create|Target closed|has been closed/.test(String(err?.message ?? err))
let relaunching = null
async function relaunchFirefox(old) {
  relaunching ??= (async () => {
    await old.close().catch(() => {})
    const fresh = await launchFirefox()
    relaunching = null
    return fresh
  })()
  return relaunching
}

// FIREFOX OVER BIDI SOMETIMES FAILS TO OPEN A TAB while others open and close around it ("can't
// access property selectedTab"), which ended a whole run. A tab that fails is asked for
// again; one that fails three times is a real failure.
async function openPage(ctx) {
  for (let i = 1; ; i++) {
    try { return await ctx.newPage() } catch (err) {
      if (!FIREFOX || i >= 3) throw err
      await new Promise(r => setTimeout(r, 500 * i))
    }
  }
}

// FIREFOX TAKES ITS DEFAULT FONT AS A PREFERENCE, which is fixed at launch, so the font case gets a
// browser of its own, launched once. Chrome sets it per page (Page.setFontSizes).
const fontBrowsers = new Map()
function fontBrowser(px) {
  if (!fontBrowsers.has(px)) {
    fontBrowsers.set(px, launchFirefox({ 'font.size.variable.x-western': px, 'font.size.monospace.x-western': Math.round(px * 13 / 16) }))
  }
  return fontBrowsers.get(px)
}

/** Google's line between a good layout shift score and one that needs work. */
const MAX_CLS = 0.1

async function runCase(browser, route, width, text, { warm = false } = {}) {
  const zoom = ZOOMS[text]
  const phone = width < 768 && !zoom
  const ctx = await (zoom?.font && FIREFOX ? await fontBrowser(zoom.font) : browser).newContext({
    viewport: { width, height: zoom?.height ?? HEIGHT[width] ?? 900 },
    // Below 768 the app is a phone: touch, no hover, the bottom nav (usePhoneLayout and the raw
    // device queries both read this).
    // Firefox has no mobile emulation (no meta viewport, no device UA), only touch.
    ...(FIREFOX ? {} : { isMobile: phone }), hasTouch: phone,
    // A service worker answers requests before page.route sees them, so a replay would leak.
    serviceWorkers: 'block',
  })
  await wireContext(ctx, route)
  await ctx.addInitScript(([scale, experiments]) => {
    try {
      localStorage.setItem('a11yTextScale', scale)
      if (experiments) localStorage.setItem('experimentalFeatures', '1')
      // The photo-tagging key is random per browser and rides in the queue call's POST body, which
      // is part of a recorded request's key: unpinned, every run asks a question the fixture lacks.
      localStorage.setItem('sd_photo_tag_key', 'layout-sweep-fixed-photo-tag-key')
    } catch { /* private mode */ }
  }, [text === 'large' ? 'large' : 'default', EXPERIMENTS])
  if (SEASONS) {
    await ctx.addInitScript(key => {
      try { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ source: {}, played: {} })) } catch { /* private mode */ }
    }, SEASONS_KEY)
  }
  const page = await openPage(ctx)
  if (CPU > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU })
  if (zoom?.font && !FIREFOX) await (await ctx.newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: zoom.font, fixed: Math.round(zoom.font * 13 / 16) } })
  const result = { route, width, text, pageOverflow: 0, issues: [], shifts: [], error: null }
  try {
    // THE FAKE 2027 NEEDS THE SCHEDULE FIRST: its clones are built from it, and the line reads of a
    // first load can land before it, leaving 2027 with games and no lines. One load of the schedule
    // page fills the map in, and every load after it starts with the whole second season.
    if (SEASONS) {
      await page.goto(`${BASE}/wpbl/schedule`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(key => {
        try { return Object.keys(JSON.parse(localStorage.getItem(key)).source).length > 0 } catch { return false }
      }, SEASONS_KEY, { timeout: 15_000 })
    }
    if (warm) {
      await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
      await settle(page, 300)
      return result
    }
    // ON THE DEFAULT TEXT SIZE ONLY. Large text is what breaks overflow, so that check keeps both
    // sizes; it almost never changes whether a skeleton is the size of the page it stands in for.
    // This pass is most of a case's fixed waits (devSlow, the first snapshot, the settle), so
    // running it at both sizes nearly doubled every CI slice to look again at the same skeletons.
    if (SHIFT && text === 'default') {
      const sep = route.includes('?') ? '&' : '?'
      await page.addInitScript(() => {
        window.__cls = []
        try {
          new PerformanceObserver(l => {
            for (const e of l.getEntries()) {
              if (e.hadRecentInput) continue
              const big = [...e.sources].sort((a, b) => b.currentRect.height * b.currentRect.width - a.currentRect.height * a.currentRect.width)[0]
              const el = big?.node?.nodeType === 1 ? big.node : big?.node?.parentElement
              window.__cls.push({ v: e.value, what: (el?.innerText || el?.tagName || '').trim().slice(0, 40).replace(/\s+/g, ' ') })
            }
          }).observe({ type: 'layout-shift', buffered: true })
        } catch { /* Firefox has no such entry */ }
      })
      await page.goto(`${BASE}${route}${sep}devSlow=${SLOW_MS}&devSlowBig=800`, { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(Math.min(1200, SLOW_MS / 2))
      await page.evaluate(settleAnimations)
      const before = await page.evaluate(probeAnchors)
      const beforeShot = SHOTS ? await page.screenshot() : null
      await page.waitForTimeout(SLOW_MS)
      await settle(page, 800)
      // A page that reads in turns (the teams, then their stat lines) is still loading here, and the
      // team page's chart landing after this line is what let its jump through.
      await waitForContent(page)
      await settle(page, 300)
      await recordImages(page)
      await page.evaluate(settleAnimations)
      const after = await page.evaluate(probeAnchors)
      // Only what was on screen while the skeleton was. Below the fold, a list of unknown length
      // (the schedule, Reading) must push the footer somewhere, and nobody sees it happen.
      const fold = HEIGHT[width] ?? 900
      for (const { text, a, b } of pairAnchors(before, after)) {
        if (a.y >= fold) continue
        const dy = Math.round(b.y - a.y), dx = Math.round(b.x - a.x), dh = Math.round(b.h - a.h)
        if (Math.abs(dy) > 1 || Math.abs(dx) > 1 || Math.abs(dh) > 1) {
          result.shifts.push({ text, y: Math.round(a.y), dy, dx, dh })
        }
      }
      result.shifts.sort((p, q) => p.y - q.y)
      const moves = await page.evaluate(() => window.__cls)
      const cls = moves.reduce((n, m) => n + m.v, 0)
      if (cls > MAX_CLS) result.cls = { score: cls, worst: moves.sort((a, b) => b.v - a.v)[0] }
      if (SHOTS && result.shifts.length) {
        const name = `${route.replace(/[^a-z0-9]+/gi, '_')}-${width}-${text}${EXPERIMENTS ? '-exp' : ''}`
        fs.mkdirSync(SHOTS, { recursive: true })
        fs.writeFileSync(`${SHOTS}/${name}-before.png`, beforeShot)
        await page.screenshot({ path: `${SHOTS}/${name}-after.png` })
      }
    }
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    const stillLoading = await waitForContent(page)
    await recordImages(page)
    const o = await page.evaluate(probeOverflow, ELLIPSIS)
    result.pageOverflow = o.pageOverflow
    result.culprit = o.culprit
    result.issues = o.issues
    result.issues.push(...await page.evaluate(probeOneRow, text === 'large' ? 1.25 : zoom?.font ? zoom.font / 16 : 1))
    if (stillLoading.length) result.issues.push({ kind: 'loading', px: 0, text: [...new Set(stillLoading)].join(', '), where: 'still loading after 30s' })
    // Both themes, on the same load: the theme follows the device until a reader picks one, so
    // flipping the emulated scheme re-renders the page in the other one without a second visit.
    // ON THE DEFAULT TEXT SIZE ONLY. A color, a contrast ratio or a control's name is the same at
    // Large text, and these two passes are the slowest part of a case, so running them at both
    // sizes doubled their cost in every CI slice and could never find anything new.
    if (text === 'default') {
      // Transitions off first: a border-color easing toward the new theme measures as a color that
      // is neither, and a probe that runs mid-fade reports outlines that do not exist.
      await page.addStyleTag({ content: STILL_CSS })
      for (const scheme of ['light', 'dark']) {
        await showScheme(page, scheme)
        for (const i of await page.evaluate(probeBorders, BORDER_FLOOR)) result.issues.push({ ...i, text: `${scheme}: ${i.text}` })
        if (scheme === 'light') await page.addScriptTag({ content: AXE_SOURCE })
        const violations = await page.evaluate(async tags => {
          const r = await window.axe.run(document, { runOnly: { type: 'rule', values: tags }, resultTypes: ['violations'] })
          return r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target.join(' '), html: n.html.slice(0, 80), summary: n.failureSummary?.split(String.fromCharCode(10)).slice(1).join(' ').slice(0, 120) })) }))
        }, AXE_RULES)
        for (const v of violations) for (const n of v.nodes) {
          result.issues.push({ kind: 'a11y', px: 0, text: `${scheme}: ${v.id} ${n.html}`, where: n.summary ?? n.target })
        }
      }
      // Chart text, on a phone only (Large text only makes it bigger). Last, after the passes above
      // have taken their seconds: a chart draws when its data lands, which on a slow read comes after
      // the network first goes quiet, and probed at the first settle it is not on the page yet.
      if (width < 768) result.issues.push(...await page.evaluate(probeChartText, CHART_TEXT_FLOOR))
      // A scatter plot's names, at every width: a desktop's half column drops names as readily as a
      // phone does. After the chart text for the same reason.
      result.issues.push(...await page.evaluate(probeChartNames))
    }
  } catch (err) {
    result.error = String(err?.message ?? err).split('\n')[0]
  } finally {
    await ctx.close()
  }
  return result
}

/**
 * The page in one scheme, measured only once the app has drawn it. A fixed 300ms was too short for
 * a heavy page on CI's runner: on `?season=all` at 375px the dark pass read the light theme's
 * bottom-bar border (rgba(0, 0, 0, 0.44), 1.06:1) and its #1565c0 link, outlines and contrast that
 * never exist (Dec 2026, on pull requests that touched neither). Measured there, the switch took
 * 570 to 930ms at 4x CPU and up to 2.7s at 8x, so most dark passes on a heavy page were the light
 * theme measured twice, and only a pass caught halfway failed. ThemeContext sets
 * `data-theme` in an effect, so once it reads the scheme the new theme is committed; two frames
 * then let it paint. A page without the attribute falls back to the old wait.
 */
async function showScheme(page, scheme) {
  await page.emulateMedia({ colorScheme: scheme })
  await page.waitForFunction(s => document.documentElement.dataset.theme === s, scheme, { timeout: 10_000 })
    .catch(() => page.waitForTimeout(300))
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
}

/** A board's state as a reader sees it: every pressed control and every select's value, in the
 *  page's main column (not the header's menus). Plain DOM, run in the page. */
function probeControls() {
  const shown = el => el.getBoundingClientRect().width > 0 && !el.closest('[aria-hidden="true"]')
  const name = el => (el.textContent ?? '').trim().replace(/\s+/g, ' ')
  const pressed = [...document.querySelectorAll('[aria-pressed="true"], [aria-current="page"]')].filter(shown).map(name)
  const selects = [...document.querySelectorAll('select')].filter(shown)
    .map(s => `${s.getAttribute('aria-label') ?? s.name ?? 'select'}=${s.value}`)
  return [...pressed, ...selects].sort()
}

/** Where a board goes for the Back checks: the section's first tab that is not this board. */
const AWAY = { wpbl: '/wpbl/schedule', mlb: '/mlb/scores' }

/**
 * One board: set its filters, then reload, then leave inside the app and come Back, then leave the
 * app and come Back, comparing the board's state with the one the reader set after each. Returns
 * the findings as lines; none is a pass.
 */
async function runBehavior(browser, { route, steps }) {
  const width = 1440
  const ctx = await browser.newContext({ viewport: { width, height: HEIGHT[width] }, serviceWorkers: 'block' })
  await wireContext(ctx, route)
  const page = await openPage(ctx)
  const lines = []
  // The address with its params sorted: the app writes them in the order the filters were set, and
  // a reload writes them in its own, which is the same address.
  const state = async () => {
    const u = new URL(page.url())
    u.searchParams.sort()
    return { url: `${u.pathname}${u.search}`, controls: await page.evaluate(probeControls) }
  }
  const away = AWAY[route.split('/')[1]]
  try {
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    const start = await state()
    for (const step of steps) {
      // Matched on the whole text, so "Playoffs" is not the "Playoffs" inside a longer label.
      const exact = t => new RegExp(`^\\s*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`)
      const target = typeof step === 'string'
        ? page.locator('[aria-pressed]').filter({ hasText: exact(step) }).first()
        : step.tab ? page.locator('[role="button"]').filter({ hasText: exact(step.tab) }).first()
          : page.locator(`select[aria-label="${step.select}"]`).first()
      // A board draws its filters once its data lands, which on a cold or slow run is well after
      // the network first goes quiet.
      if (!(await target.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false))) {
        lines.push(`  no control "${typeof step === 'string' ? step : step.tab ?? step.select}" to change; the board changed, so fix BEHAVIOR_BOARDS`)
        continue
      }
      if (typeof step === 'string' || step.tab) await target.click()
      else await target.selectOption(step.value).catch(() => target.selectOption({ label: step.value }))
      await settle(page, 400)
    }
    await recordImages(page)
    // The snapshot waits for the filters to hold still, as the compare below waits for them to
    // return: a board that rebuilds after its last filter (the Players board draws in steps) can
    // be read mid-draw with some selects missing, and every later read then "gains" them. That
    // failed this check on every run of one branch while nothing was lost (Dec 11, 2026).
    let set = await state()
    for (let t = 0; t < 20; t++) {
      await page.waitForTimeout(500)
      const again = await state()
      if (again.url === set.url && again.controls.join() === set.controls.join()) break
      set = again
    }
    if (set.controls.join() === start.controls.join()) lines.push('  the filters did not change the board, so nothing was checked')
    const same = now => now.url === set.url && now.controls.join() === set.controls.join()
    const compare = async label => {
      // Asked again for up to 10s, for the same reason as the wait above: a board whose filters
      // have not drawn yet has lost nothing.
      let now = await state()
      for (let t = 0; t < 20 && !same(now); t++) {
        await page.waitForTimeout(500)
        now = await state()
      }
      // A SELECT ON SCREEN IN ONE READ AND FOLDED AWAY IN THE OTHER is the row's fit, not the
      // board's state: at 1440 on CI's fonts the Players row sits at the edge of folding its Team
      // and Position selects into the Filters sheet, and a return by Back drew them inline after a
      // fresh load had folded them, at the same address with the same team (Dec 11, 2026). A
      // select on screen both times must agree, and any change of address is still a finding.
      const selectName = c => (c.includes('=') ? c.slice(0, c.indexOf('=')) : null)
      const namesIn = cs => new Set(cs.map(selectName).filter(n => n != null))
      const setNames = namesIn(set.controls), nowNames = namesIn(now.controls)
      const folded = (c, other) => now.url === set.url && selectName(c) != null && !other.has(selectName(c))
      const lost = set.controls.filter(c => !now.controls.includes(c) && !folded(c, nowNames))
      const gained = now.controls.filter(c => !set.controls.includes(c) && !folded(c, setNames))
      if (lost.length || gained.length) {
        lines.push(`  ${label}: lost ${lost.map(c => `"${c}"`).join(', ') || 'nothing'}; now ${gained.map(c => `"${c}"`).join(', ') || 'nothing new'}`)
        lines.push(`    address ${set.url} became ${now.url}`)
      } else if (now.url !== set.url) {
        lines.push(`  ${label}: the address ${set.url} became ${now.url}`)
      }
    }
    await page.reload({ waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    await compare('after a reload')
    // Inside the app: a real link, so the app's own router pushes the entry and Back is a popstate.
    const link = page.locator(`a[href="${away}"]`).first()
    if (await link.count()) {
      await link.click()
      await page.waitForURL(u => u.pathname === away, { timeout: 10_000 })
      await settle(page, 400)
      await page.goBack({ waitUntil: 'domcontentloaded' })
      await settle(page, 600)
      await compare(`after ${away} and Back`)
    } else {
      lines.push(`  no link to ${away} on the board, so Back inside the app was not checked`)
    }
    // Out of the app and back in: a fresh document from history, the way a reader comes back
    // from another site or a closed tab's restore.
    await page.goto(`${BASE}${away}`, { waitUntil: 'domcontentloaded' })
    await settle(page, 400)
    await page.goBack({ waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    await compare('after leaving the page and Back')
  } catch (err) {
    lines.push(`  ERROR ${String(err?.message ?? err).split('\n')[0]}`)
  } finally {
    await ctx.close()
  }
  return { route, steps, lines }
}

// THE TAB BAR, checked by --behavior beside the boards (Dec 2026). Until sportydolphin/fun#503 a tap
// on the tab already on screen did nothing on a phone, so a team page had no way back to the teams
// list and Home never went to its top; MLB ignored it at every width and left a desktop player
// panel open; a desktop tap or the logo stacked a history entry per tap; and Back left the page
// under the phone's open More sheet. Unit tests cover the bar and the sheet one at a time, and every
// one of these broke in the wiring between them, which only a page with real history shows.
// Each section at a phone and a desktop width; the team pages are the default sweep's, so their
// reads are already in the fixture.
const NAV_SECTIONS = [
  { section: 'wpbl', label: 'WPBL sections', team: '/wpbl/teams/hunters' },
  { section: 'mlb', label: 'MLB sections', team: '/mlb/teams/mariners' },
]
const NAV_WIDTHS = [{ width: 390, height: 844, phone: true }, { width: 1280, height: 900, phone: false }]
const NAV_CASES = NAV_SECTIONS.flatMap(s => NAV_WIDTHS.map(w => ({ ...s, ...w })))

/**
 * One section at one width: the five tab-bar cases, each on a fresh page so one's history cannot
 * pass or fail the next. Returns the findings as lines; none is a pass.
 */
async function runNav(browser, { section, label, team, width, height, phone }) {
  const home = `/${section}`
  const lines = []
  // A tab, by its name. On a phone the bottom bar's (its items take the pointer on a child, so a
  // plain click is refused as intercepted, and WPBL's are not anchors); above that the toolbar's
  // anchors, of which a hidden copy sits in the bar, so only the one on screen. A tab with news is
  // named "Home, updated".
  const tab = (page, name) => (phone
    ? page.locator(`nav[aria-label="${label}"] [role=tab][aria-label^="${name}"]`)
    : page.locator(`nav[aria-label="${label}"] a:visible`).filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })
  ).first()
  const tap = el => el.click({ force: phone })
  const path = page => new URL(page.url()).pathname
  const historyLength = page => page.evaluate(() => history.length)
  // A smooth scroll takes a few frames, so the top is asked for until it is reached or 3s pass.
  const atTop = async page => {
    for (let t = 0; t < 15; t++) {
      if ((await page.evaluate(() => scrollY)) === 0) return true
      await page.waitForTimeout(200)
    }
    return false
  }
  const open = async route => {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' })
    await wireContext(ctx, route)
    const page = await openPage(ctx)
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    return { ctx, page }
  }
  const loaded = async page => {
    await settle(page, 400)
    for (let t = 0; t < 20 && (await page.evaluate(probeLoading, LOADING_SELECTOR)).length; t++) await page.waitForTimeout(500)
    await settle(page, 400)
  }
  // Home drawn before the scroll, and the scroll asked again for up to 5s. Taken 600ms after the
  // load, MLB's Home was sometimes still a screen tall on a slow runner, so "did not scroll" failed
  // a different tab-bar case on each of three runs in a row (Dec 11, 2026) while the page, drawn,
  // is 2,400px.
  const scrollDown = async page => {
    await loaded(page)
    for (let t = 0; t < 10; t++) {
      await page.evaluate(() => window.scrollTo({ top: 1200, behavior: 'instant' }))
      await page.waitForTimeout(300)
      const y = await page.evaluate(() => scrollY)
      if (y > 0) return y
      await page.waitForTimeout(200)
    }
    return 0
  }
  const run = async (name, route, body) => {
    const { ctx, page } = await open(route)
    try { await body(page, msg => lines.push(`  ${name}: ${msg}`)) } catch (err) {
      lines.push(`  ${name}: ERROR ${String(err?.message ?? err).split('\n')[0]}`)
    } finally {
      await recordImages(page).catch(() => {})
      await ctx.close()
    }
  }
  // A tap on what is already on screen: to the top, the same address, and no new history entry.
  // Twice, the second straight after the first: the phone bar marks a tab it is traveling to as
  // pending and ignores a second tap on it for 2s, so a tap on the current tab that went through
  // that path instead of straight to the section would pass once and swallow the next.
  const toTop = (name, target) => run(name, home, async (page, fail) => {
    const before = await historyLength(page)
    for (const which of ['first', 'second']) {
      if (!(await scrollDown(page))) return fail('the page did not scroll, so nothing was checked')
      await tap(target(page))
      if (!(await atTop(page))) return fail(`the ${which} tap stayed at scrollY ${await page.evaluate(() => scrollY)}`)
      if (path(page) !== home) return fail(`the ${which} tap went to ${path(page)}`)
    }
    const after = await historyLength(page)
    if (after !== before) fail(`history grew from ${before} to ${after} over two taps`)
  })

  await toTop('current tab', page => tab(page, 'Home'))
  // The logo: on a phone the toolbar tucks away as the page scrolls, so it is the one on screen
  // that a reader scrolling up a little would reach; a forced click reaches it either way.
  await toTop('logo', page => page.locator(`header a[href="${home}"]:has(img)`).first())

  await run('Teams on a team page', team, async (page, fail) => {
    await tap(tab(page, 'Teams'))
    await page.waitForURL(u => u.pathname === `${home}/teams`, { timeout: 5_000 }).catch(() => {})
    if (path(page) !== `${home}/teams`) fail(`stayed on ${path(page)}`)
  })

  if (!phone) {
    // A player panel opened from Home, then Home: the panel closes and Home is what is left.
    await run('current tab under a player panel', home, async (page, fail) => {
      const player = page.locator(`a[href^="${home}/players/"]:visible`).first()
      if (!(await player.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false))) {
        return fail(`no player link on ${home} to open a panel from`)
      }
      // Home drawn in full before the pick, and the panel before the tap. Home's first player link
      // is a different player while its cards are still landing (4x CPU picked another), and a read
      // the panel makes late (MLB's pitch mix waits on the player's roles) would be in the fixture
      // or not by the timing of the run.
      await loaded(page)
      await player.click()
      await page.waitForURL(u => u.pathname.startsWith(`${home}/players/`), { timeout: 5_000 }).catch(() => {})
      if (!path(page).startsWith(`${home}/players/`)) return fail(`the player link went to ${path(page)}, not a player panel`)
      await loaded(page)
      await tap(tab(page, 'Home'))
      await page.waitForURL(u => u.pathname === home, { timeout: 5_000 }).catch(() => {})
      if (path(page) !== home) fail(`the panel stayed open at ${path(page)}`)
    })
  } else {
    const more = page => page.locator(`nav[aria-label="${label}"] [role=button][aria-haspopup]`).first()
    const sheet = page => page.locator('nav[aria-label="More pages"]')
    const openSheet = async (page, fail) => {
      await tap(more(page))
      if (await sheet(page).waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) return true
      fail('More did not open the sheet')
      return false
    }
    await run('Back with More open', home, async (page, fail) => {
      if (!(await openSheet(page, fail))) return
      await page.goBack({ waitUntil: 'commit' }).catch(() => {})
      // Waited for, not looked at after 600ms: the sheet takes 0.3s to close here, 0.75s at 4x CPU and
      // 1.7s at 8x, so a slow runner failed it twice running on a change that never touched it (Dec 26, 2026).
      if (!(await sheet(page).waitFor({ state: 'hidden', timeout: 5_000 }).then(() => true, () => false))) fail('the sheet stayed open')
      if (path(page) !== home) fail(`Back left the page for ${path(page)}`)
    })
    await run('a More row, then Back', home, async (page, fail) => {
      if (!(await openSheet(page, fail))) return
      const row = sheet(page).locator(`a[href^="/${section}/"]`).first()
      const href = await row.getAttribute('href')
      await row.click()
      await page.waitForURL(u => u.pathname === href, { timeout: 5_000 }).catch(() => {})
      if (path(page) !== href) return fail(`the row did not go to ${href}; on ${path(page)}`)
      await settle(page, 300)
      await page.goBack({ waitUntil: 'commit' }).catch(() => {})
      await page.waitForURL(u => u.pathname === home, { timeout: 5_000 }).catch(() => {})
      if (path(page) !== home) fail(`one Back from ${href} landed on ${path(page)}, not ${home}`)
    })
  }
  return { section, width, lines }
}

/** The tab bar's report. Returns the number of findings. */
function reportNav(results) {
  let problems = 0
  for (const r of results) {
    if (!r.lines.length) continue
    problems += r.lines.length
    console.log(`\n/${r.section}  ${r.width}px  tab bar`)
    for (const l of r.lines) console.log(l)
  }
  return problems
}

// A SWIPE LANDS ON THE PAGE IT SHOWED, checked by --behavior beside the tab bar (Dec 2026). A swipe draws
// the next tab before it is the one on screen, so anything that tab sizes off "am I on screen" slides
// in drawn one way and redraws itself on landing. Until src/ui/paneFooter.tsx the Stats table's
// footer flag was a page-wide attribute set only while Stats was on screen: Stats slid in with its
// footer showing and its table cut to 240px, then grew to 604 once it landed, and the tab beside it
// slid in with no footer, which popped in after. Unit tests cannot see it: it lives between the
// pager, the shell's footer and a measurement, and only a real touch on a phone-sized page draws it.
// Chrome only, since the swipe is driven over the DevTools protocol.
const SWIPE_CASES = [
  { section: 'wpbl', label: 'WPBL sections', route: '/wpbl/stats?board=players&side=hitting', neighbor: 'standings', fullTableKey: 'wpbl_stats_full_table' },
  { section: 'mlb', label: 'MLB sections', route: '/mlb/stats', neighbor: 'standings', fullTableKey: 'mlb_stats_full_table' },
]

/** Every footer, board foot and table's box on the page, by a mark that stays with the element,
 *  with where it sits and how tall it is. A table is measured by the box that caps it. */
function probeSwipeMarks() {
  window.__swipeMarks ??= 0
  const out = {}
  for (const el of document.querySelectorAll('footer, [data-board-foot], table')) {
    el.dataset.swipeMark ??= String(++window.__swipeMarks)
    let box = el
    if (el.tagName === 'TABLE') {
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        if (getComputedStyle(up).overflowY !== 'visible') { box = up; break }
      }
    }
    const r = box.getBoundingClientRect()
    const name = el.tagName === 'FOOTER' ? 'the site footer' : el.tagName === 'TABLE' ? "a table's box" : "the board's foot"
    out[el.dataset.swipeMark] = { name, shown: r.height > 0, top: Math.round(r.top), h: Math.round(r.height) }
  }
  return out
}

async function runSwipe(browser, { section, label, route, neighbor, fullTableKey }) {
  const lines = []
  const width = 390, height = 844
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
  await wireContext(ctx, route)
  // The phone's full table, the board that sizes itself off the footer. Each section keeps its own.
  await ctx.addInitScript(key => { try { localStorage.setItem(key, '1') } catch { /* private mode */ } }, fullTableKey)
  const page = await openPage(ctx)
  const cdp = await ctx.newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const tabOf = () => new URL(page.url()).pathname.split('/')[2] ?? ''
  // One finger across the page at a fifth of its height, which is the board on Stats and the
  // standings table beside it, clear of the standings chart that keeps a drag for itself. Read
  // halfway across, then once the slide has landed and the page has had a second to redraw.
  const swipe = async (dir, to) => {
    const y = height * 0.2
    const [x0, x1] = dir > 0 ? [width * 0.9, width * 0.1] : [width * 0.1, width * 0.9]
    await touch('touchStart', x0, y)
    let mid = null
    for (let i = 1; i <= 12; i++) {
      await touch('touchMove', x0 + (x1 - x0) * i / 12, y)
      await page.waitForTimeout(16)
      if (i === 6) mid = await page.evaluate(probeSwipeMarks)
    }
    await touch('touchEnd')
    await page.waitForTimeout(1500)
    const landed = await page.evaluate(probeSwipeMarks)
    const name = `swipe to ${to}`
    if (tabOf() !== to) { lines.push(`  ${name}: the swipe did not change the tab (still on ${tabOf() || 'Home'})`); return }
    // Everything the landed tab shows was on screen mid-swipe, in the same place, the same height.
    for (const [mark, now] of Object.entries(landed)) {
      if (!now.shown) continue
      const then = mid[mark]
      if (!then?.shown) lines.push(`  ${name}: ${now.name} (${now.h}px at ${now.top}) appeared only after the swipe landed`)
      else if (Math.abs(then.top - now.top) > 1 || Math.abs(then.h - now.h) > 1) {
        lines.push(`  ${name}: ${now.name} slid in ${then.h}px tall at ${then.top} and landed ${now.h}px at ${now.top}`)
      }
    }
  }
  try {
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    for (let t = 0; t < 20 && (await page.evaluate(probeLoading, LOADING_SELECTOR)).length; t++) await page.waitForTimeout(500)
    // A scroll first, as a reader's would be: the pager builds the tabs beside this one only once the
    // reader has touched or scrolled the page, and a swipe onto a tab not yet built draws it as it
    // loads, which is a cold start and not what this checks.
    await page.evaluate(() => { window.scrollTo(0, 40); window.scrollTo(0, 0) })
    await settle(page, 4000)
    await swipe(-1, neighbor)
    await settle(page, 1500)
    await swipe(1, 'stats')
  } catch (err) {
    lines.push(`  ERROR ${String(err?.message ?? err).split('\n')[0]}`)
  } finally {
    await ctx.close()
  }
  return { section, label, width, lines }
}

function reportSwipe(results) {
  let problems = 0
  for (const r of results) {
    if (!r.lines.length) continue
    problems += r.lines.length
    console.log(`\n/${r.section}  ${r.width}px  swipe between Stats and its neighbor`)
    for (const l of r.lines) console.log(l)
  }
  return problems
}

/** The --behavior report. Returns the number of findings. */
function reportBehavior(results) {
  let problems = 0
  for (const r of results) {
    if (!r.lines.length) continue
    problems += r.lines.filter(l => !l.startsWith('    ')).length
    const changed = r.steps.map(s => (typeof s === 'string' ? s : `${s.select} ${s.value}`)).join(', ')
    console.log(`\n${r.route}  (changed: ${changed})`)
    for (const l of r.lines) console.log(l)
  }
  return problems
}

/**
 * NOTHING OUTSIDE THE BOX RENDERS WHILE A READER TYPES (Dec 9, 2026). Runs in the page, before React:
 * it stands in for the React DevTools hook, which React's production build calls after every commit,
 * and notes each component that rendered whose output is not inside the box's dialog, by where it
 * sits on the page. The timing budget could not catch the hidden Scores tab being built under the
 * first letters (#498): GitHub's runners move a key's time by a factor of ten, so that gate only
 * reports. A render is a render on any machine, so this one fails a pull request. Undo it and a
 * change that makes the shell, a tab or Home re-render per key merges green again.
 *
 * A component rendered in a commit when it mounted or carries PerformedWork (flag 1), which React
 * clears on every fiber it reuses. A subtree React skipped keeps an earlier commit's fibers (its
 * child is the alternate's child), so the walk does not go into it. Names are minified in production,
 * so a component is named by its place: its first element.
 */
function countRendersOutsideTheBox() {
  const COMPONENT = new Set([0, 1, 11, 15]) // function, class, forwardRef, simple memo
  const HOST = new Set([5, 26, 27]) // element, hoistable, singleton
  const state = (window.__renders = { on: false, outside: {} })
  const firstElement = fiber => {
    const stack = [fiber.child]
    while (stack.length) {
      const f = stack.pop()
      if (!f) continue
      if (HOST.has(f.tag)) return f.stateNode
      if (f.tag === 6) return f.stateNode.parentElement
      stack.push(f.sibling, f.child)
    }
    return null
  }
  const name = el => {
    const parts = []
    for (let e = el; e && e !== document.body && parts.length < 3; e = e.parentElement) {
      const label = e.getAttribute('aria-label') || e.getAttribute('role') || e.id || [...e.classList].find(c => !/^(css-|Mui.*-root$)/.test(c))
      parts.unshift(label ? `${e.localName}[${label}]` : e.localName)
    }
    return parts.join(' > ') || el?.localName || '(nothing on the page)'
  }
  // The box is its Modal's root, which holds the backdrop beside the dialog, not the dialog alone.
  const inBox = el => !!el.closest('.MuiModal-root, [role="dialog"]')?.querySelector('input')
  const walk = root => {
    const stack = [root]
    while (stack.length) {
      const f = stack.pop()
      if (COMPONENT.has(f.tag) && (f.alternate === null || (f.flags & 1))) {
        const el = firstElement(f)
        // A component that draws no element is not judged: WpblSearch renders on every key by
        // design (it answers the query and returns null), and so does emotion's style Insertion.
        // Neither lays anything out; anything under one that draws is still walked and judged.
        if (el && !inBox(el)) { const k = name(el); state.outside[k] = (state.outside[k] ?? 0) + 1 }
      }
      if (f.alternate && f.alternate.child === f.child) continue
      for (let c = f.child; c; c = c.sibling) stack.push(c)
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(),
    supportsFiber: true,
    isDisabled: false,
    inject(renderer) { const id = this.renderers.size + 1; this.renderers.set(id, renderer); return id },
    onCommitFiberRoot(_id, root) { if (state.on) walk(root.current) },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
}

/** The --search-speed pass at one width: the box opened on WPBL Home, then every phrase typed into
 *  it. A phone opens it from the toolbar's icon with a tap, as a reader does. */
async function runSearchSpeed(browser, width, phrases = SEARCH_PHRASES) {
  const phone = width < 768
  const ctx = await browser.newContext({ viewport: { width, height: HEIGHT[width] }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' })
  await wireContext(ctx, '/wpbl')
  // NO BLUR BEHIND THE BOX. A desktop draws the box's backdrop blurred (CommandPalette.tsx), and CI's
  // runner has no graphics card, so it blurred in software on every frame: a letter took 104 to 184ms
  // to appear there on the first run (Nov 30, 2026), against 16ms on the phone pass, which has no
  // blur. A reader's GPU draws it for nothing, so the pass measures the box without it.
  if (!phone) {
    await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '.cmdk-backdrop { backdrop-filter: none !important; }'
      document.head.append(style)
    }))
  }
  // The browser's own measure of each key, input to the next paint, grouped by interaction (a key's
  // keydown, input and keyup are one), and every long task.
  await ctx.addInitScript(() => {
    window.__keys = []
    window.__long = []
    // WITHOUT EVENT TIMING (an older WebKit) a key is timed from its keydown to the frame after it:
    // the next animation frame, then a task, which runs once that frame has painted. Coarser than the
    // browser's own figure and never under it, so a slow key cannot pass for a fast one.
    if (!PerformanceObserver.supportedEntryTypes?.includes('event')) {
      let id = 0
      addEventListener('keydown', () => {
        const t0 = performance.now(), key = ++id
        requestAnimationFrame(() => setTimeout(() => {
          const d = performance.now() - t0
          if (d >= 16) window.__keys.push({ id: key, d })
        }))
      }, true)
      return
    }
    new PerformanceObserver(l => l.getEntries().forEach(e => e.interactionId && window.__keys.push({ id: e.interactionId, d: e.duration })))
      .observe({ type: 'event', durationThreshold: 16 })
    new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(e.duration))).observe({ type: 'longtask' })
  })
  await ctx.addInitScript(countRendersOutsideTheBox)
  const page = await ctx.newPage()
  const rows = []
  try {
    await page.goto(`${BASE}/wpbl`, { waitUntil: 'domcontentloaded' })
    await settle(page, 1500)
    await waitForContent(page)
    // After the shell's preload of the box (App.tsx, a few seconds after load), which is when most
    // readers open it: an open before that also waits on the download.
    // Its file landing is not enough (the modules it imports come after), and the shell warms the
    // other section a few seconds later still; an open in the middle of either measured those.
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => /CommandPalette/.test(e.name)), null, { timeout: 15_000 }).catch(() => {})
    await page.waitForTimeout(6000)
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
    // THE OPEN, from the tap to the field on screen, at the CPU given. Until Nov 30, 2026 React held
    // the box back about 300ms after the tap on every first open (App.tsx, `loadedPalette`).
    // FIREFOX AND WEBKIT HAVE NO DEVTOOLS PROTOCOL (and no CPU throttle, which the launch refuses),
    // so these Chrome-only calls are skipped there.
    const openCdp = CHROME ? await ctx.newCDPSession(page) : null
    if (CPU > 1) await openCdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
    await page.evaluate(() => {
      window.__openAt = performance.now()
      const mo = new MutationObserver(() => {
        if (document.querySelector('[role="dialog"] input')) { window.__opened = performance.now() - window.__openAt; mo.disconnect() }
      })
      mo.observe(document.body, { childList: true, subtree: true })
    })
    // Firefox emulates no touch (Playwright's `isMobile` and `hasTouch` are Chromium and WebKit's),
    // so its phone pass clicks the icon.
    if (phone) await page.locator('button[aria-label="Search"]').first()[FIREFOX ? 'click' : 'tap']()
    else await page.keyboard.press('/')
    const box = page.locator('[role="dialog"] input').first()
    await box.waitFor({ timeout: 15_000 })
    const opened = await page.evaluate(() => window.__opened)
    if (CPU > 1) await openCdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    // Renders are counted from here: the box is up, so whatever the open itself re-rendered is done,
    // and the first keys below are where the hidden Scores tab was built (#498).
    await page.waitForTimeout(500)
    const outside = () => page.evaluate(() => { const o = window.__renders.outside; window.__renders.outside = {}; return o })
    await outside()
    await page.evaluate(() => { window.__renders.on = true })
    // One untimed phrase first: the first keys load the box's lazy readers and the roster.
    await box.pressSequentially(SEARCH_PHRASES[0], { delay: SEARCH_KEY_DELAY_MS })
    await page.waitForTimeout(1500)
    await box.fill('')
    rows.push({ phrase: '(open the box)', width, open: opened, outside: await outside() })
    const cdp = CHROME ? await ctx.newCDPSession(page) : null
    if (cdp) await cdp.send('Performance.enable')
    if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
    // Chrome's running total of main-thread work, in seconds: everything the page did, scripts,
    // style and layout, whether or not a key was waiting on it. Firefox reports no such total, so
    // there the pass judges what a reader feels, input to paint per key, and prints the work as a dash.
    const busy = async () => (cdp ? (await cdp.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value : 0)
    for (const phrase of phrases) {
      await page.waitForTimeout(500)
      await page.evaluate(() => { window.__keys = []; window.__long = [] })
      await outside()
      const from = await busy()
      await box.pressSequentially(phrase, { delay: SEARCH_KEY_DELAY_MS })
      // The answers that wait for the typing to settle land in this, and their tasks count.
      await page.waitForTimeout(1500)
      const work = cdp ? ((await busy()) - from) * 1000 / phrase.length : null
      const { keys, long } = await page.evaluate(() => ({ keys: window.__keys, long: window.__long }))
      const perKey = {}
      for (const k of keys) perKey[k.id] = Math.max(perKey[k.id] ?? 0, k.d)
      // A key under the 16ms floor reports nothing, so the keys the observer missed were fast ones.
      const times = [...Object.values(perKey), ...Array(Math.max(0, phrase.length - Object.keys(perKey).length)).fill(0)]
        .sort((a, b) => a - b)
      rows.push({ phrase, width, work, p90: times[Math.min(times.length - 1, Math.floor(times.length * 0.9))], worst: times[times.length - 1] ?? 0,
        // Firefox and WebKit report no long tasks, so the column is a dash, not a 0 that reads as none.
        longTask: !CHROME ? null : Math.round(Math.max(0, ...long)), answered: await page.locator('[role="option"]').count(), outside: await outside() })
      await box.fill('')
    }
  } catch (err) {
    rows.push({ phrase: 'ERROR', error: String(err?.message ?? err).split('\n')[0] })
  } finally {
    await ctx.close()
  }
  return rows
}

// A PICK, FROM ENTER TO THE PAGE IT OPENS, on a phone: what the reader feels after the box. Asked for
// on Nov 30, 2026, when a player picked from search left Home on screen, unchanged, for half a second,
// then rose as a card of skeletons that filled about 2s later, with the box frozen before it closed
// (all at 4x). PAINT is Enter to the next frame, as Chrome's event timing reports it (the box fading out
// is not a freeze, so it is not "the box gone"); READY is Enter to the sheet in place,
// its heading on screen, nothing loading in view, and still for a frame. Calibrated after #390 at
// `--cpu 2` on the replay (see `reportSearchPicks`).
const SEARCH_PICKS = [
  { q: 'whitmore', kind: 'player' },
  { q: 'firebells last game', kind: 'game' },
]
// PAINT at 200ms is what Chrome calls a poor interaction; after #390 it was 24 to 48ms at 2x. READY was
// 390 to 770ms on the replay at 2x (460 to 1,080ms on live reads); before #390 a player card stayed
// skeletons for seconds.
const PICK_BUDGET = { paint: 200, ready: 1500 }

async function runSearchPicks(browser, picks = SEARCH_PICKS) {
  const rows = []
  for (const pick of picks) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: HEIGHT[375] }, isMobile: true, hasTouch: true, serviceWorkers: 'block' })
    await wireContext(ctx, '/wpbl')
    const page = await ctx.newPage()
    try {
      await page.goto(`${BASE}/wpbl`, { waitUntil: 'domcontentloaded' })
      await settle(page, 1500)
      await waitForContent(page)
      // After the shell's preloads, as runSearchSpeed waits: the box's, then the sheets' (WpblApp's
      // usePreloadGameDetail), which is when a reader who opens search has them.
      await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => /CommandPalette/.test(e.name)), null, { timeout: 15_000 }).catch(() => {})
      await page.waitForTimeout(6000)
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
      await page.locator('button[aria-label="Search"]').first()[FIREFOX ? 'click' : 'tap']()
      const box = page.locator('[role="dialog"] input').first()
      await box.waitFor({ timeout: 15_000 })
      await box.pressSequentially(pick.q, { delay: SEARCH_KEY_DELAY_MS })
      // The answers and the lit row's preview land, which is where a reader's thumb comes down.
      await page.waitForTimeout(1500)
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
      const top = (await page.locator('[role="option"]').first().innerText().catch(() => '')).split('\n')[0]
      if (CPU > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU })
      await page.evaluate(() => {
        const t0 = performance.now()
        const m = window.__pick = { paint: null, ready: null }
        let gone = false
        // Every interaction from here on is the Enter: the observer starts just before it. Not filtered on
        // startTime, which for an input sent through DevTools lands before `t0`.
        // Without Event Timing, the Enter's keydown to the frame after it, as the keys are timed above.
        if (!PerformanceObserver.supportedEntryTypes?.includes('event')) {
          addEventListener('keydown', () => {
            const t = performance.now()
            requestAnimationFrame(() => setTimeout(() => { m.paint = Math.max(m.paint ?? 0, performance.now() - t) }))
          }, { capture: true, once: true })
        } else {
          new PerformanceObserver(l => l.getEntries().forEach(e => { if (e.interactionId) m.paint = Math.max(m.paint ?? 0, e.duration) }))
            .observe({ type: 'event', durationThreshold: 16, buffered: false })
        }
        let lastTop = null
        const frame = () => {
          const now = performance.now() - t0
          if (!gone && !document.querySelector('[role="dialog"] input')) gone = true
          // A player or a game opens as a sheet: the dialog without the search field.
          const sheet = !gone ? null : [...document.querySelectorAll('[role="dialog"]')].filter(d => !d.querySelector('input')).pop()
          if (sheet) {
            const h = sheet.querySelector('h1, h2, h3')?.getBoundingClientRect()
            const inView = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight }
            const loading = [...sheet.querySelectorAll('.MuiSkeleton-root')].some(inView)
            const sheetTop = sheet.getBoundingClientRect().top
            if (h && h.top >= 0 && h.bottom <= innerHeight && !loading && sheetTop === lastTop) { m.ready = now; return }
            lastTop = sheetTop
          }
          if (now < 15_000) requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => window.__pick.ready != null, null, { timeout: 20_000 }).catch(() => {})
      const m = await page.evaluate(() => window.__pick)
      // An Enter painted within 16ms reports no entry, so none is a fast one.
      rows.push({ ...pick, top, paint: m.paint ?? 0, ready: m.ready })
    } catch (err) {
      rows.push({ ...pick, error: String(err?.message ?? err).split('\n')[0] })
    } finally {
      await ctx.close()
    }
  }
  return rows
}

/** What a pick is over its budget on. */
function pickOver(r) {
  const b = PICK_BUDGET
  return [r.paint > b.paint ? 'paint' : null, r.ready == null || r.ready > b.ready ? 'ready' : null].filter(Boolean)
}

/**
 * WEBKIT'S DESKTOP TIMINGS ARE SHOWN, NOT JUDGED (Dec 5, 2026). The first nightly run failed on
 * "kelsie whitmor" at 1440px, 216ms of paint against 200, while that key painted in 16ms at 375px in
 * the same run. At 1440px WebKit on GitHub's runners sits at the budget on keys that cost nothing:
 * "sato" and "most hr in a game" came in at exactly 200ms, and Dec 2 to 4 saw 264 to 384ms on keys a
 * rerun measured at 16 to 24ms (retrySlow). WebKit reports no work or long tasks, so paint is all it
 * is judged on, and there paint measures the runner. Judged, the nightly would page the owner most
 * mornings and a real regression would read as one more. Its phone pass is still judged, and Chrome
 * and Firefox still judge 1440px, so a box that got slower still goes red. A phrase with no rows is
 * still a finding: that is not timing.
 */
const timingJudged = r => !(WEBKIT && r.width >= 768)

/** What a phrase's keys are over the budget on; "no rows" is not a timing, so a retry cannot clear it. */
function speedOver(r) {
  const b = SEARCH_BUDGET
  const over = !timingJudged(r) ? [] : [r.work != null && r.work > b.work && 'work', r.worst > b.worst && 'worst', r.longTask != null && r.longTask > b.longTask && 'long task'].filter(Boolean)
  // A phrase with no rows measured an empty box, which is fast and proves nothing.
  if (!r.answered) over.push('no rows')
  return over
}

/** The first try of a row a retry replaced, as the report prints it. */
function firstTry(r, fields) {
  if (!r.firstTry) return ''
  const ms = v => (v == null ? 'never' : `${Math.round(v)}ms`)
  // Work is Chrome's alone, so it is left out where it is null; a pick that was never ready says so.
  return `  first try: ${fields.filter(k => k === 'ready' || r.firstTry[k] != null).map(k => `${k} ${ms(r.firstTry[k])}`).join(', ')}`
}

/**
 * ONE MORE TRY FOR WHAT CAME IN OVER, and a finding only if it is over both times. GitHub's runners
 * are shared machines: on Dec 2 to 4, 2026 WebKit's desktop pass failed on one key a run, a
 * different key each time ("most hr in a game" 264ms, "whitmore 2 hit games" 304, 320 and 384ms),
 * and the rerun of the same build gave 16 to 24ms. Each of those failures cost a 20-minute rerun of
 * the whole job. A slow build is slow on every try, so the retry hides noise and not a regression;
 * the budgets stay where they are. The retry reloads the page for only the phrases that were over.
 */
async function retrySlow(browser, rows, picks) {
  const slow = rows.filter(r => r.open == null && !r.error && speedOver(r).some(o => o !== 'no rows'))
  for (const width of new Set(slow.map(r => r.width))) {
    const again = await runSearchSpeed(browser, width, slow.filter(r => r.width === width).map(r => r.phrase))
    for (const a of again) {
      if (a.open != null || a.error) continue
      const i = rows.findIndex(r => r.width === width && r.phrase === a.phrase)
      rows[i] = { ...a, firstTry: rows[i] }
    }
  }
  const slowPicks = picks.filter(p => !p.error && pickOver(p).length)
  if (slowPicks.length) {
    for (const a of await runSearchPicks(browser, slowPicks.map(({ q, kind }) => ({ q, kind })))) {
      if (a.error) continue
      const i = picks.findIndex(p => p.q === a.q)
      picks[i] = { ...a, firstTry: picks[i] }
    }
  }
}

/**
 * The pick half of --search-speed. Returns { timing, broken }: budgets over on both tries, and what
 * no runner explains (an error, a page never ready). `table` collects the summary's rows.
 */
function reportSearchPicks(rows, table) {
  const b = PICK_BUDGET
  console.log(`\nSearch picks at ${CPU}x CPU, phone (budget: Enter to paint ${b.paint}ms, page ready ${b.ready}ms)`)
  let timing = 0
  let broken = 0
  for (const r of rows) {
    if (r.error) { console.log(`  ERROR ${r.q}: ${r.error}`); broken++; table.push({ over: true, what: `pick "${r.q}"`, numbers: `error: ${r.error}` }); continue }
    const over = pickOver(r)
    if (r.ready == null) broken++
    timing += over.length - (r.ready == null ? 1 : 0)
    const msd = v => (v == null ? 'never' : `${Math.round(v)}ms`)
    table.push({ over: over.length > 0, what: `pick ${r.kind} "${r.q}"`, numbers: `paint ${msd(r.paint)}, ready ${msd(r.ready)}${r.firstTry ? ` (first try ${msd(r.firstTry.paint)}, ${msd(r.firstTry.ready)})` : ''}`, why: over.join(', ') })
    const ms = v => (v == null ? '   never' : `${String(Math.round(v)).padStart(5)}ms`)
    console.log(`  ${over.length ? 'OVER' : 'ok  '}  ${r.kind.padEnd(7)} "${r.q}" → ${r.top || '(no row)'}: paint ${ms(r.paint)}  ready ${ms(r.ready)}${over.length ? `  (${over.join(', ')})` : ''}${firstTry(r, ['paint', 'ready'])}`)
  }
  return { timing, broken }
}

// ─── The pick's motion (--pick-motion) ────────────────────────────────────────
//
// HOW A PICK MOVES, measured rather than watched (Dec 17, 2026). The pick pass above times the page a
// pick opens; this one times the morph that carries the row there (src/ui/pickMorph.tsx), which until
// now only a person squinting at a phone judged. A player and a game, tapped from the box at 375px
// (at --cpu, default 4x, the phone the morph's own numbers were taken on) and clicked at 1440px (1x),
// each RUNS times, the first a page's first pick.
//
// Per pick:
// - GHOST: tap to the copy of the row on screen (`.pick-ghost`), the first thing that answers.
// - MOTION: tap to the view transition's animations starting (its `ready`). Until then the screen
//   holds still: the ghost sits frozen while the sheet builds, and the browser paints nothing while it
//   captures the new page. This is the wait a reader feels as lag.
// - FADED: the ghost gave up (PICK_CARD_WAIT_MS) and the page landed with no morph at all.
// - FLIGHT: frames from `ready` to `finished`. The group's box animates width and height, which runs on
//   the main thread, so a frame the page spent building shows as a gap between animation frames. Late
//   is a gap over 1.5 frames; the worst gap and Chrome's longest animation frame (LoAF) beside it.
//
// REPORTED, NOT JUDGED: no budget yet, and not in CI. It is the ruler the smoothing work is measured
// with, before and after each change. Dev builds run unbundled and slower; for numbers that stand for
// production, sweep a production build (`npm run build && npx vite preview`, then --base).
const PICK_MOTION_CASES_ALL = [
  { width: 375, q: 'whitmore', kind: 'player' },
  { width: 375, q: 'firebells last game', kind: 'game' },
  { width: 1440, q: 'whitmore', kind: 'player' },
  { width: 1440, q: 'firebells last game', kind: 'game' },
]
/** --widths narrows it, as it does the layout pass: `--widths 375` for the phone alone. */
const PICK_MOTION_CASES = PICK_MOTION_CASES_ALL.filter(c => WIDTHS.includes(c.width))
const PICK_MOTION = flag('pick-motion')
const PICK_RUNS = Number(opt('runs', '3'))
// --profile <dir>: a CPU profile of each pick, tap to the morph's end, as <kind>-<width>-<run>.cpuprofile
// (DevTools' Performance panel opens it). A long frame's own report names only React's scheduler; the
// profile names the components. Build with `--sourcemap` to read them unminified.
const PICK_PROFILE = opt('profile', '')
/** A frame is late past 1.5 of a 60Hz display's: one dropped at least. */
const LATE_FRAME_MS = 25

/** In the page, before it loads: every view transition, the ghost's life and every frame, from the tap. */
function watchPickMotion() {
  // Armed by the sweep just before the row's tap, so the tap that opened the box is not the start.
  const m = window.__motion = { armed: false, t0: null, ghost: null, faded: null, vts: [], frames: [], loaf: [] }
  const now = () => (m.t0 == null ? null : performance.now() - m.t0)
  // The default 250 is spent before the pick on a page this size, and every read after it went unrecorded.
  performance.setResourceTimingBufferSize?.(5000)
  addEventListener('pointerdown', () => { if (m.armed && m.t0 == null) m.t0 = performance.now() }, true)
  const start = document.startViewTransition?.bind(document)
  if (start) {
    document.startViewTransition = arg => {
      const vt = start(arg)
      const rec = { types: [...(arg?.types ?? [])], start: now(), ready: null, finished: null, skipped: false }
      m.vts.push(rec)
      vt.ready.then(() => { rec.ready = now() }, () => { rec.skipped = true })
      vt.finished.then(() => { rec.finished = now() })
      return vt
    }
  }
  // What each render adds after the tap (in --json): a frame lost mid-flight to content arriving shows here.
  m.adds = []
  new MutationObserver(records => {
    if (m.t0 == null) return
    let n = 0
    const where = new Set()
    for (const r of records) for (const a of r.addedNodes) {
      if (a.nodeType !== 1) continue
      n += 1 + a.querySelectorAll('*').length
      where.add(a.closest('[role="dialog"]') ? (a.getAttribute('data-testid') || a.querySelector('h2,h3')?.textContent || a.className?.toString().split(' ')[0] || a.tagName).slice(0, 40) : 'page')
    }
    if (n) m.adds.push({ at: now(), n, where: [...where].slice(0, 6) })
  }).observe(document, { subtree: true, childList: true })
  new MutationObserver(() => {
    const g = document.querySelector('.pick-ghost')
    if (g && m.ghost == null && m.t0 != null) m.ghost = now()
    if (g?.hasAttribute('data-fading') && m.faded == null) m.faded = now()
  // On the document: an init script runs before <html> exists.
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-fading'] })
  const frame = t => {
    if (m.t0 != null) m.frames.push(t - m.t0)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  if (PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
    // With what ran in each (in --json), which is how a long frame is traced to its code.
    new PerformanceObserver(l => l.getEntries().forEach(e => m.t0 != null && m.loaf.push({
      at: e.startTime - m.t0, d: e.duration, render: e.renderStart ? e.startTime + e.duration - e.renderStart : null,
      style: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : null,
      scripts: e.scripts.map(x => ({ d: x.duration, invoker: x.invoker, fn: x.sourceFunctionName, src: x.sourceURL.split('/').pop(), pos: x.sourceCharPosition, layout: x.forcedStyleAndLayoutDuration })),
    })))
      .observe({ type: 'long-animation-frame' })
  }
}

/** One --pick-motion case: RUNS picks, each on a fresh load of WPBL Home in one context (its caches warm after the first). */
async function runPickMotion(browser, { width, q, kind }) {
  const phone = width < 768
  const cpu = phone ? (CPU > 1 ? CPU : 4) : CPU
  const ctx = await browser.newContext({ viewport: { width, height: HEIGHT[width] }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', reducedMotion: 'no-preference' })
  await wireContext(ctx, '/wpbl')
  await ctx.addInitScript(watchPickMotion)
  const page = await ctx.newPage()
  const runs = []
  try {
    for (let i = 0; i < PICK_RUNS; i++) {
      await page.goto(`${BASE}/wpbl`, { waitUntil: 'domcontentloaded' })
      await settle(page, 1500)
      await waitForContent(page)
      // The shell's preloads first (the box, then the sheets), as a reader who opens search has them.
      await page.waitForFunction(() => performance.getEntriesByType('resource').some(e => /CommandPalette/.test(e.name)), null, { timeout: 15_000 }).catch(() => {})
      await page.waitForTimeout(3000)
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
      await page.locator('button[aria-label="Search"]').first()[phone ? 'tap' : 'click']()
      const box = page.locator('[role="dialog"] input').first()
      await box.waitFor({ timeout: 15_000 })
      await box.pressSequentially(q, { delay: SEARCH_KEY_DELAY_MS })
      await page.waitForTimeout(1500)
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
      const row = page.locator('[role="option"]').first()
      const top = (await row.innerText().catch(() => '')).split('\n')[0]
      // A desktop grows the lit row's preview card, which a pointer lights on its way to the click.
      if (!phone) {
        await row.hover()
        await page.locator('[data-pick-card]').first().waitFor({ timeout: 5000 }).catch(() => {})
        await page.waitForTimeout(500)
      }
      const cdp = CHROME ? await ctx.newCDPSession(page) : null
      if (cdp && cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
      if (cdp && PICK_PROFILE) {
        await cdp.send('Profiler.enable')
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
        await cdp.send('Profiler.start')
      }
      await page.evaluate(() => { window.__motion.armed = true })
      await row[phone ? 'tap' : 'click']()
      // The morph, or the ghost giving up, and a beat after it for the last frames.
      await page.waitForFunction(() => {
        const m = window.__motion
        const vt = m.vts.find(v => v.types.some(t => t.startsWith('search-pick')))
        return (vt && (vt.finished != null || vt.skipped)) || (m.faded != null && performance.now() - m.t0 > 2000)
      }, null, { timeout: 20_000 }).catch(() => {})
      await page.waitForTimeout(200)
      if (cdp && PICK_PROFILE) {
        const { profile } = await cdp.send('Profiler.stop')
        fs.mkdirSync(PICK_PROFILE, { recursive: true })
        fs.writeFileSync(`${PICK_PROFILE}/${kind}-${width}-${i + 1}.cpuprofile`, JSON.stringify(profile))
      }
      if (cdp && cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      // Every response after the tap, by when it ended, since a render mid-flight is often one landing.
      const m = await page.evaluate(() => ({ ...window.__motion, responses: performance.getEntriesByType('resource')
        .filter(e => e.responseEnd > window.__motion.t0)
        .map(e => ({ start: e.startTime - window.__motion.t0, end: e.responseEnd - window.__motion.t0, url: e.name.replace(/^https?:\/\/[^/]+/, '').slice(0, 160) })) }))
      // What the page saw goes into --json too, to read a number the table cannot explain.
      runs.push({ top, ...pickMotionOf(m), seen: m })
    }
  } catch (err) {
    runs.push({ error: String(err?.message ?? err).split('\n')[0] })
  } finally {
    await ctx.close()
  }
  return { width, q, kind, cpu, runs }
}

/** The numbers of one pick, from what watchPickMotion saw. */
function pickMotionOf(m) {
  const vt = m.vts.find(v => v.types.some(t => t.startsWith('search-pick')))
  const out = { ghost: m.ghost, faded: m.faded != null, motion: vt?.ready ?? null, finished: vt?.finished ?? null, skipped: !!vt?.skipped, type: vt?.types.join(',') ?? null }
  if (vt?.ready != null && vt.finished != null) {
    const f = m.frames.filter(t => t >= vt.ready && t <= vt.finished)
    const gaps = f.slice(1).map((t, i) => t - f[i])
    out.frames = f.length
    out.late = gaps.filter(g => g > LATE_FRAME_MS).length
    out.worstGap = gaps.length ? Math.max(...gaps) : null
    out.flight = vt.finished - vt.ready
    const loaf = m.loaf.filter(l => l.at + l.d >= vt.ready && l.at <= vt.finished).map(l => l.d)
    out.loaf = loaf.length ? Math.max(...loaf) : 0
  }
  // The frames between the tap and the motion: how long the screen held still, and its longest gap.
  const before = m.frames.filter(t => t >= 0 && t <= (vt?.ready ?? m.faded ?? 0))
  const pre = [0, ...before]
  out.stillGap = pre.length > 1 ? Math.max(...pre.slice(1).map((t, i) => t - pre[i])) : null
  return out
}

function reportPickMotion(cases) {
  const ms = v => (v == null ? '    —' : `${String(Math.round(v)).padStart(4)}ms`)
  console.log(`\nPick motion in ${BROWSER} (late frame: a gap over ${LATE_FRAME_MS}ms)`)
  console.log('               run  ghost   motion  flight  frames  late  worst gap  LoAF   still gap')
  let errors = 0
  for (const c of cases) {
    console.log(`\n${c.kind} "${c.q}" at ${c.width}px, ${c.cpu}x CPU`)
    c.runs.forEach((r, i) => {
      if (r.error) { errors++; console.log(`  ERROR: ${r.error}`); return }
      const label = i === 0 ? 'first' : `again ${i}`
      const how = r.motion == null ? (r.faded ? '  NO MORPH (ghost gave up)' : r.skipped ? '  NO MORPH (skipped)' : '  NO MORPH') : ''
      console.log(`  ${label.padEnd(12)}  ${ms(r.ghost)}  ${ms(r.motion)}  ${ms(r.flight)}  ${String(r.frames ?? '—').padStart(6)}  ${String(r.late ?? '—').padStart(4)}  ${ms(r.worstGap)}    ${ms(r.loaf)}  ${ms(r.stillGap)}${how}`)
    })
  }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(cases, null, 2))
  return errors
}

/** The --search-speed report, as reportSearchPicks: { timing, broken }, rows into `table`. */
function reportSearchSpeed(rows, table) {
  const b = SEARCH_BUDGET
  console.log(`\nSearch speed in ${BROWSER} at ${CPU}x CPU, per key (budget: work ${b.work}ms, worst paint ${b.worst}ms, longest task ${b.longTask}ms)`)
  let timing = 0
  let broken = 0
  let width = null
  for (const r of rows) {
    if (r.error) { console.log(`  ERROR ${r.error}`); broken++; table.push({ over: true, what: `${r.width}px`, numbers: `error: ${r.error}` }); continue }
    if (r.width !== width) { width = r.width; console.log(`\n  ${width < 768 ? 'Phone' : 'Desktop'}, ${width}px${timingJudged(r) ? '' : ` (${BROWSER}: shown, not judged)`}`) }
    // Not timing, so it fails under --timing-advisory too, and a retry does not clear it.
    const outside = Object.entries(r.outside ?? {}).sort((a, b) => b[1] - a[1])
    if (outside.length) {
      broken++
      const list = outside.map(([where, n]) => `${where} ×${n}`).join('; ')
      console.log(`  OUTSIDE  "${r.phrase}" rendered outside the box: ${list}`)
      table.push({ over: true, what: `"${r.phrase}" at ${r.width}px`, numbers: list, why: 'rendered outside the box' })
    }
    // OPEN: "/" or the tap to the field on screen, after the preload. Shown, not judged: on live data
    // it is steady (146 to 154ms on a desktop, 265 to 364ms on a phone at 4x, Nov 30, 2026), but on
    // the replay CI runs it moved from 184 to 367ms and from 502 to 1,925ms between runs of one build.
    // Before that day it was 600 to 650ms on a phone, most of it React holding a lazy box (App.tsx).
    if (r.open != null) {
      console.log(`  ${'    '}  ${r.phrase.padEnd(30)} ${String(Math.round(r.open)).padStart(4)}ms to the field (shown, not judged)`)
      continue
    }
    const over = speedOver(r)
    const noRows = over.includes('no rows')
    if (noRows) broken++
    timing += over.length - (noRows ? 1 : 0)
    const key = v => (v == null ? '—' : `${Math.round(v)}ms`)
    const was = r.firstTry ? ` (first try: worst ${key(r.firstTry.worst)}, work ${key(r.firstTry.work)})` : ''
    table.push({ over: over.length > 0, what: `"${r.phrase}" at ${r.width}px`, numbers: `work ${key(r.work)}, p90 ${key(r.p90)}, worst ${key(r.worst)}, longest task ${key(r.longTask)}, ${r.answered} rows${was}`, why: over.join(', ') })
    console.log(`  ${over.length ? 'OVER' : 'ok  '}  ${r.phrase.padEnd(30)} work ${r.work == null ? '   —  ' : `${String(Math.round(r.work)).padStart(4)}ms`}  p90 ${String(Math.round(r.p90)).padStart(4)}ms  worst ${String(Math.round(r.worst)).padStart(4)}ms  longest task ${r.longTask == null ? '   —  ' : `${String(r.longTask).padStart(4)}ms`}  ${r.answered} rows${over.length ? `  (${over.join(', ')})` : ''}${firstTry(r, ['worst', 'work'])}`)
  }
  return { timing, broken }
}

/**
 * The --search-speed table as Markdown: every key into the job summary (GITHUB_STEP_SUMMARY, on CI),
 * and the ones over budget into --speed-report's file, which ci.yml posts on the pull request. A
 * clean engine adds nothing to that file, so an empty file means every engine was within budget.
 */
function writeSpeedMarkdown(table, { timing, broken }) {
  const cell = t => String(t ?? '').replace(/\|/g, '\\|')
  const head = `### Search speed in ${BROWSER} at ${CPU}x CPU`
  const state = broken ? `${broken} finding(s) that are not timing, and ${timing} over budget` : timing ? `${timing} over budget on both tries` : 'every key within budget'
  const rows = list => ['| | Key | Measured | Over on |', '|---|---|---|---|', ...list.map(r => `| ${r.over ? 'OVER' : 'ok'} | ${cell(r.what)} | ${cell(r.numbers)} | ${cell(r.why)} |`)].join('\n')
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${head}\n\n${state}.\n\n${rows(table)}\n\n`)
  const over = table.filter(r => r.over)
  if (SPEED_REPORT && over.length) fs.appendFileSync(SPEED_REPORT, `${head}: ${state}\n\n${rows(over)}\n\n`)
}

// ─── Keyboard ─────────────────────────────────────────────────────────────────

/**
 * KEYBOARD ONLY (--keyboard), in place of the layout checks. Tabs through each page, as someone with
 * no mouse does, and at every stop checks what they would see:
 *  - focus landed on something (not lost to the page) and not inside content hidden from them
 *    (`aria-hidden`, `inert`, invisible or zero-sized);
 *  - the focused control is on screen and not under the pinned toolbar or the phone's bottom bar,
 *    which is where a sticky header leaves a focused row;
 *  - it shows a focus ring: the stop is drawn twice, focused and blurred, and must differ;
 *  - focus never cycles among a few controls outside a modal dialog (a trap).
 * Then the first control that opens a dialog (a player or a game, a picker) is opened with Enter:
 * focus must move into the dialog, and Escape must close it and hand focus back to that control.
 * axe already checks every control has a name, and the lint that a click handler has a key handler
 * (`pressable`), so neither is repeated here. At 1440 and at 640, a desktop at 200% zoom.
 */
const KEYBOARD = flag('keyboard')
const SEARCH_STATES = flag('search-states')
/** One text per state the box can be in, each checked to reach that state (`data-state`). */
const BOX_STATES = [
  { name: 'empty', q: '', state: 'idle' },
  { name: 'answered', q: 'whitmore', state: 'answered' },
  // A player's stat: the figure, its place of how many, the season as a line, and the link button.
  { name: 'stat answer', q: 'whitmore hr', state: 'answered' },
  // `after` is answered before the rest is typed. The box drops an unfinished read when the next key
  // lands (`deferred` in CommandPalette.tsx), so at this typing speed a busy CI machine never drew the
  // answer to "standings", there was nothing to carry, and the state ended a miss (Dec 2026).
  { name: 'carried', after: 'standings', q: 'standings qq', state: 'carried' },
  { name: 'closest', q: 'hr whip', state: 'closest' },
  { name: 'miss', q: 'zzqx', state: 'miss' },
  // The question as chips (src/searchChips.ts), and one chip's menu open over the box: a popover on a
  // desktop, a sheet on a phone. Last, since the menu is left open.
  { name: 'chips', q: 'whitmore hr vs lhp 7th inning or later', state: 'answered', chips: true },
  { name: 'chip menu', q: 'whitmore hr vs lhp 7th inning or later', state: 'answered', chips: true, menu: 'inning' },
]

/** --search-states at one width. Returns one result per state, as a page case reports. */
async function runSearchStates(browser, width) {
  const phone = width < 768
  const ctx = await browser.newContext({ viewport: { width, height: HEIGHT[width] }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' })
  await wireContext(ctx, '/wpbl')
  const page = await ctx.newPage()
  const out = []
  try {
    await page.goto(`${BASE}/wpbl`, { waitUntil: 'domcontentloaded' })
    await settle(page, 1500)
    await waitForContent(page)
    if (phone) await page.locator('button[aria-label="Search"]').first().tap()
    else await page.keyboard.press('/')
    const box = page.locator('[role="dialog"] input').first()
    await box.waitFor({ timeout: 15_000 })
    await page.addStyleTag({ content: STILL_CSS })
    await page.addScriptTag({ content: AXE_SOURCE })
    for (const st of BOX_STATES) {
      const result = { route: `search box: ${st.name}`, width, text: 'default', issues: [], shifts: [] }
      const reaches = state => page.waitForFunction(want => {
        const ul = document.getElementById('cmdk-list')
        return ul && ul.getAttribute('aria-busy') !== 'true' && (ul.dataset.state ?? 'idle') === want
      }, state, { timeout: 12_000 }).then(() => true, () => false)
      await box.fill('')
      if (st.after) {
        // Set whole, from an idle box: typed a key at a time, "answered" could be the answer to "stand".
        await reaches('idle')
        await box.fill(st.after)
        if (!(await reaches('answered'))) result.issues.push({ kind: 'state', px: 0, text: `"${st.after}" was not answered`, where: 'search box' })
      }
      const rest = st.q.slice(st.after?.length ?? 0)
      if (rest) await box.pressSequentially(rest, { delay: 20 })
      // Final: nothing busy, and the state this text should reach, or a finding saying which it reached.
      const reached = await reaches(st.state)
      if (!reached) {
        const got = await page.evaluate(() => document.getElementById('cmdk-list')?.dataset.state ?? 'none')
        result.issues.push({ kind: 'state', px: 0, text: `"${st.q}" ended ${got}, not ${st.state}`, where: 'search box' })
      }
      // The chips come a pause after the list settles (CHIPS_AFTER_MS in CommandPalette.tsx).
      if (st.chips && !(await page.locator('[data-testid="cmdk-chips"]').waitFor({ timeout: 3000 }).then(() => true, () => false))) {
        result.issues.push({ kind: 'state', px: 0, text: `"${st.q}" showed no chips`, where: 'search box' })
      }
      if (st.menu) {
        await page.locator(`[data-chip="${st.menu}"]`).click()
        const shown = await page.locator('.MuiPopover-paper, .MuiDrawer-paper').first().waitFor({ timeout: 5000 }).then(() => true, () => false)
        if (!shown) result.issues.push({ kind: 'state', px: 0, text: `the ${st.menu} chip opened no menu`, where: 'search box' })
      }
      await page.waitForTimeout(600)
      for (const scheme of ['light', 'dark']) {
        await showScheme(page, scheme)
        const o = await page.evaluate(probeOverflow, false)
        for (const i of o.issues) result.issues.push({ ...i, text: `${scheme}: ${i.text}` })
        for (const i of await page.evaluate(probeBorders, BORDER_FLOOR)) result.issues.push({ ...i, text: `${scheme}: ${i.text}` })
        const violations = await page.evaluate(async ([tags, menu]) => {
          // A chip's menu is portaled out of the box, so it is checked on its own.
          const root = (menu && document.querySelector('.MuiPopover-root, .MuiDrawer-root')) || document.querySelector('.cmdk-root') || document
          const r = await window.axe.run(root, { runOnly: { type: 'rule', values: tags }, resultTypes: ['violations'] })
          return r.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ html: n.html.slice(0, 80), summary: n.failureSummary?.split(String.fromCharCode(10)).slice(1).join(' ').slice(0, 120), target: n.target.join(' ') })) }))
        }, [AXE_RULES, !!st.menu])
        for (const v of violations) for (const n of v.nodes) result.issues.push({ kind: 'a11y', px: 0, text: `${scheme}: ${v.id} ${n.html}`, where: n.summary ?? n.target })
        if (SHOTS) {
          fs.mkdirSync(SHOTS, { recursive: true })
          await page.screenshot({ path: `${SHOTS}/search-${st.name.replace(/ /g, '-')}-${width}-${scheme}.png` })
        }
      }
      await page.emulateMedia({ colorScheme: 'light' })
      out.push(result)
    }
  } catch (err) {
    out.push({ route: 'search box', width, text: 'default', issues: [], shifts: [], error: String(err?.message ?? err).split('\n')[0] })
  } finally {
    await ctx.close()
  }
  return out
}
const KEY_WIDTHS = [1440, 640]
const KEY_STOPS = Number(opt('stops', '150'))

function probeFocus() {
  const el = document.activeElement
  if (!el || el === document.body || el === document.documentElement) return { lost: true }
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  const label = `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''} "${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
  const hiddenBy = el.closest('[aria-hidden="true"], [inert]')
  const hidden = !!hiddenBy || cs.visibility === 'hidden' || r.width === 0 || r.height === 0
  const vw = document.documentElement.clientWidth, vh = window.innerHeight
  const onScreen = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw
  // What is drawn at the control's middle: the control, something inside it, or a box over it.
  const x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(vh - 1, Math.max(0, r.top + r.height / 2))
  // COVERED BY PINNED CHROME ONLY: a fixed or sticky box (the toolbar, a control bar, a sticky
  // header row, the phone's bottom bar) over the focused control is WCAG's "focus not obscured"
  // (2.4.11). Anything else drawn over it is the page's own content, a neighbor dot on a dense
  // scatter plot, and the ring still shows around it.
  const top = document.elementFromPoint(x, y)
  let pin = null
  if (onScreen && top && !el.contains(top) && !top.contains(el)) {
    for (let n = top; n && n !== document.body; n = n.parentElement) {
      if (n.contains(el)) break
      const pos = getComputedStyle(n).position
      if (pos === 'fixed' || pos === 'sticky') { pin = n; break }
    }
  }
  // Named well enough to find: a bare "div (fixed)" over the whole header on CI could not be traced
  // (Dec 1, 2026), so its first classes and its size go with it.
  const pinBox = pin?.getBoundingClientRect()
  const covered = pin ? `${pin.tagName.toLowerCase()}${pin.getAttribute('aria-label') ? ` "${pin.getAttribute('aria-label')}"` : ''}${pin.classList.length ? `.${[...pin.classList].slice(0, 2).join('.')}` : ''} (${getComputedStyle(pin).position}, ${Math.round(pinBox.width)}x${Math.round(pinBox.height)})` : null
  const dialog = el.closest('[role="dialog"], [role="alertdialog"], dialog')
  return {
    lost: false, label, hidden, onScreen, covered,
    inModal: !!dialog && (dialog.getAttribute('aria-modal') === 'true' || dialog.tagName === 'DIALOG'),
    rect: { x: r.left, y: r.top, width: r.width, height: r.height },
    // THE ELEMENT ITSELF, tagged on its first visit: by position, the moving photo strip on /wpbl
    // brought a later tile to where an earlier one had been, and read as focus going round in a loop.
    // A RUNNING COUNT, not the number of keyed elements: a stop that leaves the page (a team in the
    // Charts search list, closed as focus moved on) took its number with it, the next stop was given
    // the same one, and the sweep read a repeat as focus trapped in a loop.
    key: el.dataset.sweepStop ??= String(window.__sweepStops = (window.__sweepStops ?? 0) + 1),
    // A dialog's own box takes focus as its trap wraps around, and a date input steps through its
    // own fields on Tab: neither is a control missing a ring or a loop.
    container: /^(dialog|alertdialog)$/.test(el.getAttribute('role') || '') || el.tagName === 'DIALOG',
    segmented: el.tagName === 'INPUT' && /^(date|time|datetime-local|month|week)$/.test(el.type),
    // A player or a game first, the page's own dialog; else a picker, which on most pages is the
    // toolbar's Search and so the same dialog everywhere.
    opens: /\/(players|games|player|game)\//.test(el.getAttribute('href') || '') ? 2 : el.getAttribute('aria-haspopup') === 'dialog' ? 1 : 0,
  }
}

/** The stop drawn twice, focused and then blurred: identical means no visible focus ring. */
async function hasRing(page, rect) {
  const vp = page.viewportSize()
  const pad = 6
  const clip = {
    x: Math.max(0, rect.x - pad), y: Math.max(0, rect.y - pad),
    width: Math.min(vp.width, rect.x + rect.width + pad) - Math.max(0, rect.x - pad),
    height: Math.min(vp.height, rect.y + rect.height + pad) - Math.max(0, rect.y - pad),
  }
  if (clip.width < 2 || clip.height < 2) return true
  const handle = await page.evaluateHandle(() => document.activeElement)
  // Asked twice before it is a finding. A frame shot before the ring painted matches the blurred
  // one: the toolbar's Search and Account buttons "lost" their rings on one CI run at 640px and
  // had them on every other (Dec 11, 2026). A ring that is really missing is missing both times.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await page.waitForTimeout(250)
    const focused = await page.screenshot({ clip, animations: 'disabled' })
    await page.evaluate(el => el.blur(), handle)
    const blurred = await page.screenshot({ clip, animations: 'disabled' })
    // Back to where it was, as a keyboard focus, so :focus-visible and the next Tab start from it.
    await page.evaluate(el => el.focus({ focusVisible: true, preventScroll: true }), handle)
    if (!focused.equals(blurred)) return true
  }
  return false
}

async function runKeyboard(browser, route, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 450 : HEIGHT[width] ?? 900 }, serviceWorkers: 'block' })
  await wireContext(ctx, route)
  const page = await openPage(ctx)
  const lines = []
  const say = (stop, f, what) => lines.push(`  ${what}  (stop ${stop}: ${f.label})`)
  // Chrome's focus emulation from before the page loads, on a session kept for the whole case.
  const cdp = FIREFOX ? null : await ctx.newCDPSession(page)
  const emulateFocus = () => cdp?.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  try {
    await emulateFocus()
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await settle(page, 600)
    const stillLoading = await waitForContent(page)
    if (stillLoading.length) lines.push(`  still loading after 10s: ${[...new Set(stillLoading)].join(', ')}`)
    await page.evaluate(settleAnimations)
    // A PAGE THAT IS NOT IN FRONT HAS NO FOCUS, and Tab then moves nothing: every stop read as lost.
    // Chrome can pretend each page is focused, so the pages still run side by side; Firefox cannot,
    // and brings each one forward instead.
    // NOT CHROME: on CI's Linux Chrome, bringing one page forward took focus from the three beside it
    // in spite of the emulation, and about one page in ten tabbed with no focus at all
    // (`document.hasFocus()` false, Dec 1, 2026). Windows never showed it.
    if (FIREFOX) await page.bringToFront()
    // AND AGAIN WHERE IT DID NOT HOLD: with the emulation on from the start, a heavy page on CI's
    // Linux Chrome still began unfocused now and then (Dec 1, 2026). Asked once more, then brought
    // forward as a last resort, so what the pass reports is the page and not the runner.
    for (let i = 0; !FIREFOX && i < 3 && !(await page.evaluate(() => document.hasFocus())); i++) {
      if (i === 2) await page.bringToFront()
      await emulateFocus()
      await page.waitForTimeout(100)
    }
    // --cpu reaches the keyboard pass too, to try a loss that only a slower machine shows.
    if (CPU > 1) await cdp?.send('Emulation.setCPUThrottlingRate', { rate: CPU })
    const seen = new Map()
    let opener = null
    let lostOnce = false
    let lastKey = null
    let runnerLosses = 0
    for (let stop = 1; stop <= KEY_STOPS; stop++) {
      await page.keyboard.press('Tab')
      await page.waitForTimeout(60)
      const f = await page.evaluate(probeFocus)
      // A LOSS WITH THE PAGE UNFOCUSED IS THE RUNNER'S. The checks before the first Tab cannot hold
      // the focus for the whole pass: on CI's Linux Chrome a page lost it after a Tab or two, one
      // case in a few dozen, on a different page every run, and main went red on its first run with
      // this pass (Dec 1, 2026: /wpbl/schedule, the fielding and run value boards, each `hasFocus`
      // false at stop 2). A page cannot take focus from itself, so that stop is asked again from the
      // control before it, focus restored, and only a loss in a focused page is reported. Bounded,
      // so a page that really does drop focus still fails.
      if (f.lost && runnerLosses < 4 && !(await page.evaluate(() => document.hasFocus()))) {
        runnerLosses += 1
        if (runnerLosses > 1 && !FIREFOX) await page.bringToFront()
        await emulateFocus()
        await page.evaluate(key => {
          const el = key && document.querySelector(`[data-sweep-stop="${key}"]`)
          if (el) el.focus({ focusVisible: true, preventScroll: true })
          else document.activeElement?.blur?.()
        }, lastKey)
        await page.waitForTimeout(100)
        stop -= 1
        continue
      }
      if (!f.lost) lastKey = f.key
      if (f.lost) {
        // Once past the end of the page focus goes to the browser's own chrome and back to the
        // document: one loss is the end of the page, two in a row before any repeat is a hole.
        if (lostOnce) {
          // WHY, since a loss on CI's Linux Chrome did not happen on Windows (Dec 1, 2026): whether
          // the page has focus at all, where the address is, and what is open.
          const why = await page.evaluate(() => ({
            hasFocus: document.hasFocus(), url: location.pathname + location.search,
            active: document.activeElement?.tagName.toLowerCase() ?? 'none',
            dialogs: document.querySelectorAll('[role="dialog"], [aria-modal="true"]').length,
            ready: document.readyState,
          })).catch(err => ({ error: String(err.message ?? err).split('\n')[0] }))
          lines.push(`  focus lost to the page at stop ${stop}  ${JSON.stringify(why)}`)
          break
        }
        lostOnce = true
        continue
      }
      lostOnce = false
      if (f.segmented && seen.get(f.key) === stop - 1) { seen.set(f.key, stop); continue }
      if (seen.has(f.key)) {
        const loop = stop - seen.get(f.key)
        if (!f.inModal && seen.size > loop && loop < 6) say(stop, f, `focus trapped in a loop of ${loop} outside a dialog`)
        break
      }
      seen.set(f.key, stop)
      if (f.hidden) { say(stop, f, 'focus inside hidden content'); continue }
      if (!f.onScreen) { say(stop, f, 'focused control off screen'); continue }
      // Covered twice, 300ms apart: a backdrop still fading out or a sheet still sliding away passes
      // over the header for a frame or two, and on CI's runner that read as every header control
      // under a fixed box (Dec 1, 2026). Chrome that stays over a focused control is still reported.
      if (f.covered) {
        await page.waitForTimeout(300)
        const again = await page.evaluate(probeFocus)
        if (again.covered) say(stop, again, `focused control under ${again.covered}`)
      }
      else if (!f.container && !(await hasRing(page, f.rect))) say(stop, f, 'no visible focus ring')
      if (f.opens > (opener?.f.opens ?? 0)) opener = { stop, f }
    }
    if (opener) {
      // Back to the opener by Tab from the top, so Enter lands on it as a keyboard user's would.
      const handle = await page.evaluateHandle(key => document.querySelector(`[data-sweep-stop="${key}"]`), opener.f.key)
      if (await handle.evaluate(el => !!el)) {
        // BY COUNT: a page can be a dialog itself (the awards results), so "one is open" proves nothing.
        const DIALOGS = '[role="dialog"], [role="alertdialog"], dialog[open]'
        const before = await page.evaluate(sel => document.querySelectorAll(sel).length, DIALOGS)
        await handle.evaluate(el => el.focus({ focusVisible: true }))
        await page.keyboard.press('Enter')
        const opened = await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length > n, [DIALOGS, before], { timeout: 4000 }).then(() => true, () => false)
        if (opened) {
          await page.waitForTimeout(400)
          const inside = await page.evaluate(sel => { const all = document.querySelectorAll(sel); return !!all.length && all[all.length - 1].contains(document.activeElement) }, DIALOGS)
          if (!inside) say(opener.stop, opener.f, 'Enter opened a dialog but focus stayed behind it')
          await page.keyboard.press('Escape')
          const closed = await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length <= n, [DIALOGS, before], { timeout: 4000 }).then(() => true, () => false)
          if (!closed) say(opener.stop, opener.f, 'Escape did not close the dialog')
          else {
            await page.waitForTimeout(300)
            const back = await handle.evaluate(el => el.isConnected && document.activeElement === el)
            if (!back) say(opener.stop, opener.f, 'closing the dialog did not return focus to what opened it')
          }
        }
      }
    }
  } catch (err) {
    lines.push(`  error: ${String(err.message ?? err).split('\n')[0]}`)
  } finally {
    await ctx.close()
  }
  return { route, width, lines }
}

async function main() {
  try {
    const res = await fetch(BASE)
    if (!res.ok) throw new Error(String(res.status))
  } catch {
    console.error(`Nothing answering at ${BASE}. Start the dev server first: npm run dev`)
    process.exit(2)
  }

  if (RECORD && REPLAY) {
    console.error('--record and --replay are opposites; pick one.')
    process.exit(2)
  }
  if (REPLAY || (RECORD && MERGE)) loadFixture()
  if (RECORD && !MERGE) fixture.recordedAt = Date.now()

  if (!['chrome', 'firefox', 'webkit'].includes(BROWSER)) {
    console.error(`--browser is chrome, firefox or webkit, not ${BROWSER}.`)
    process.exit(2)
  }
  if (WEBKIT && !SEARCH_SPEED) {
    console.error('--browser webkit runs the search speed pass only: add --search-speed.')
    process.exit(2)
  }
  // A RECORDING IS CHROME'S: one fixture for both, so a Firefox replay asks exactly what Chrome
  // recorded, and CPU throttling is a Chrome DevTools call Firefox has no answer to.
  if (!CHROME && (RECORD || CPU > 1)) {
    console.error('Record and --cpu run in Chrome only; replay the recording with --browser firefox.')
    process.exit(2)
  }
  let browser = WEBKIT ? await webkit.launch() : FIREFOX
    ? await launchFirefox()
    : await chromium.launch(process.env.SWEEP_CHROME ? { executablePath: process.env.SWEEP_CHROME } : { channel: 'chrome' })

  if (SEARCH_STATES) {
    const results = [...await runSearchStates(browser, 1440), ...await runSearchStates(browser, 375)]
    await browser.close()
    let problems = 0
    for (const r of results) {
      const n = r.issues.length + (r.error ? 1 : 0)
      problems += n
      console.log(`${n ? 'FAIL' : 'ok  '}  ${r.route.padEnd(28)} ${r.width}px${r.error ? `  ERROR ${r.error}` : ''}`)
      for (const i of r.issues) console.log(`        ${i.kind}: ${i.text}${i.where ? ` (${i.where})` : ''}`)
    }
    console.log(problems ? `\n${problems} finding(s).` : `\nClean: ${results.length} box states, both themes.`)
    process.exit(problems ? 1 : 0)
  }

  if (PICK_MOTION) {
    const cases = []
    for (const c of PICK_MOTION_CASES) cases.push(await runPickMotion(browser, c))
    await browser.close()
    const errors = reportPickMotion(cases) + reportMisses()
    process.exit(errors ? 1 : 0)
  }

  if (SEARCH_SPEED) {
    const rows = [...await runSearchSpeed(browser, 1440), ...await runSearchSpeed(browser, 375)]
    const picks = await runSearchPicks(browser)
    await retrySlow(browser, rows, picks)
    await browser.close()
    if (RECORD) saveFixture()
    const table = []
    const keys = reportSearchSpeed(rows, table)
    const pickFound = reportSearchPicks(picks, table)
    const found = { timing: keys.timing + pickFound.timing, broken: keys.broken + pickFound.broken }
    const misses = reportMisses()
    if (misses) table.push({ over: true, what: 'fixture', numbers: `${misses} read(s) not in the fixture` })
    found.broken += misses
    writeSpeedMarkdown(table, found)
    const problems = found.timing + found.broken
    console.log(problems ? `\n${problems} finding(s).` : '\nClean: every key within the budget.')
    if (!found.broken && found.timing && TIMING_ADVISORY) {
      // A GitHub annotation, so the run's page says so without opening the log.
      console.log(`::warning title=Search speed in ${BROWSER}::${found.timing} key(s) over budget on both tries; reported, not failed (--timing-advisory). The nightly run on main is the one that fails.`)
      process.exit(0)
    }
    process.exit(problems ? 1 : 0)
  }

  // WARM THE DEV SERVER FIRST. Vite compiles each module on its first request and, when it meets a
  // dependency it has not pre-bundled, re-optimizes and RELOADS every open page. On a cold server
  // (CI, always) that lands inside the first cases: a skeleton snapshot taken before anything has
  // rendered, or a page reloaded between the two snapshots, reads as a layout shift.
  for (const r of ROUTES) await runCase(browser, r, WIDTHS[WIDTHS.length - 1], 'default', { warm: true })

  if (KEYBOARD) {
    const jobs = ROUTES.flatMap(r => KEY_WIDTHS.map(w => [r, w]))
    const results = []
    let n = 0
    // A CHROME OF ITS OWN FOR EACH WORKER, its one page the only one there to have focus. Four pages
    // in one Chrome on CI's Linux runner kept taking focus from each other whatever the emulation was
    // told: 9 of 134 loads tabbed with `document.hasFocus()` false, and never on Windows (Dec 1, 2026).
    const launchChrome = () => chromium.launch(process.env.SWEEP_CHROME ? { executablePath: process.env.SWEEP_CHROME } : { channel: 'chrome' })
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      const own = FIREFOX ? browser : await launchChrome()
      while (n < jobs.length) { const [r, w] = jobs[n++]; results.push(await runKeyboard(own, r, w)) }
      if (own !== browser) await own.close()
    }))
    await browser.close()
    results.sort((a, b) => ROUTES.indexOf(a.route) - ROUTES.indexOf(b.route) || b.width - a.width)
    let problems = 0
    for (const r of results) {
      if (!r.lines.length) continue
      problems += r.lines.length
      console.log(`\n${r.route}  ${r.width}px  keyboard`)
      for (const l of r.lines) console.log(l)
    }
    // NO MISS REPORT: focusing a link prefetches what it opens, which no recording holds and no page
    // needs to draw; the layout passes already fail a page whose own reads are missing.
    console.log(problems ? `\n${problems} finding(s) across ${results.length} page loads.` : `\nClean: ${results.length} page loads by keyboard.`)
    process.exit(problems ? 1 : 0)
  }

  const boards = BEHAVIOR || opt('routes', '') ? BEHAVIOR_BOARDS.filter(b => ROUTES.includes(b.route)) : BEHAVIOR_BOARDS
  // The tab bar's cases, by the routes they start on: all of them under a plain --behavior, and on a
  // record or a narrowed --behavior those whose Home or team page is among the routes, so the record
  // command a replay prints for one of them records what the taps read.
  const navCases = NAV_CASES.filter(c => (SECTION === 'all' || c.section === SECTION)
    && ((BEHAVIOR && !opt('routes', '')) || ROUTES.includes(`/${c.section}`) || ROUTES.includes(c.team)))
  if (BEHAVIOR && !boards.length && !navCases.length) {
    console.error(`--behavior checks only these boards: ${BEHAVIOR_BOARDS.map(b => b.route).join(', ')}, and the tab bar from ${NAV_SECTIONS.flatMap(s => [`/${s.section}`, s.team]).join(', ')}`)
    process.exit(2)
  }
  // The swipe cases start on a Stats board, so they run where that board's route does.
  const swipeCases = CHROME ? SWIPE_CASES.filter(c => (SECTION === 'all' || c.section === SECTION)
    && ((BEHAVIOR && !opt('routes', '')) || ROUTES.includes(c.route))) : []
  const behavior = []
  const nav = []
  const swipes = []
  if (RUN_BEHAVIOR) {
    const jobs = [...boards.map(b => () => runBehavior(browser, b).then(r => behavior.push(r))),
      ...navCases.map(c => () => runNav(browser, c).then(r => nav.push(r))),
      ...swipeCases.map(c => () => runSwipe(browser, c).then(r => swipes.push(r)))]
    let next = 0
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (next < jobs.length) await jobs[next++]()
    }))
    const at = r => boards.findIndex(b => b.route === r.route)
    behavior.sort((a, b) => at(a) - at(b))
    const navAt = r => navCases.findIndex(c => c.section === r.section && c.width === r.width)
    nav.sort((a, b) => navAt(a) - navAt(b))
  }
  if (BEHAVIOR) {
    await browser.close()
    if (RECORD) saveFixture()
    const problems = reportBehavior(behavior) + reportNav(nav) + reportSwipe(swipes) + reportMisses()
    console.log(problems
      ? `\n${problems} finding(s) across ${behavior.length} board(s), ${nav.length} tab bar(s) and ${swipes.length} swipe(s).`
      : `\nClean: ${behavior.length} board(s) kept their filters, ${nav.length} tab bar(s) went where they should, ${swipes.length} swipe(s) landed as drawn.`)
    process.exit(problems ? 1 : 0)
  }

  const cases = ZOOM
    ? ROUTES.flatMap(r => Object.entries(ZOOMS).map(([t, z]) => [r, z.width, t]))
    : ROUTES.flatMap(r => WIDTHS.flatMap(w => TEXT.map(t => [r, w, t])))
  const results = []
  let next = 0
  const worker = async () => {
    while (next < cases.length) {
      const [r, w, t] = cases[next++]
      // A case on a Firefox that died, either here or under another worker's case, runs again on the
      // fresh one; the worker that saw it first relaunches, and the rest wait for that.
      let res
      for (let attempt = 1; ; attempt++) {
        const on = browser
        try { res = await runCase(on, r, w, t) } catch (err) {
          if (!lostFirefox(err) || attempt >= 3) throw err
          res = { error: String(err?.message ?? err) }
        }
        if (!(res.error && lostFirefox(res.error)) || attempt >= 3) break
        browser = on === browser ? await relaunchFirefox(on) : browser
      }
      results.push(res)
      // A terminal only: piped (CI, an agent's shell) each \r is one more line of a log nobody reads.
      if (process.stderr.isTTY) process.stderr.write(`\r${results.length}/${cases.length}`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  await browser.close()
  for (const b of fontBrowsers.values()) await (await b).close()
  process.stderr.write('\n')
  if (RECORD) saveFixture()

  results.sort((a, b) => ROUTES.indexOf(a.route) - ROUTES.indexOf(b.route) || a.width - b.width || a.text.localeCompare(b.text))
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 2))

  const baseline = BASELINE ? readBaseline() : new Set()
  const found = new Set()
  let problems = 0, known = 0
  for (const r of results) {
    const lines = []
    // Each line carries the key it is known by in the baseline. A shift is keyed on the page and
    // size alone: which piece of text moves first varies from run to run, the fact that the
    // skeleton is the wrong size does not.
    const caseKey = `${r.route}${EXPERIMENTS ? ' +experiments' : ''}${SEASONS ? ' +seasons' : ''}|${r.width}|${r.text}`
    if (r.error) lines.push([null, `  ERROR ${r.error}`])
    if (r.pageOverflow > 0) lines.push([`${caseKey}|page`, `  page scrolls sideways by ${r.pageOverflow}px${r.culprit ? `: ${r.culprit}` : ''}`])
    // One line per distinct thing: a repeated row would otherwise print once per row.
    const seen = new Set()
    for (const i of r.issues) {
      const k = `${i.kind}|${i.text}`
      if (seen.has(k)) continue
      seen.add(k)
      const measure = i.kind === 'border' ? `${i.px.toFixed(2)}:1` : i.kind === 'a11y' || i.kind === 'loading' ? '' : `${String(i.px).padStart(4)}px`
      lines.push([`${caseKey}|${k}`, `  ${i.kind.padEnd(9)} ${measure}  "${i.text}"  (${i.where})`])
    }
    if (r.cls) lines.push([`${caseKey}|cls`, `  shift     ${r.cls.score.toFixed(2)} of layout shift while loading; the most in one move, ${r.cls.worst.v.toFixed(2)}: "${r.cls.worst.what}"`])
    if (r.shifts.length) {
      // The topmost thing that moved is where to look; everything under it usually moved with it.
      const top = r.shifts[0]
      lines.push([`${caseKey}|shift`, `  shift     ${r.shifts.length} moved while loading; first at y=${top.y}: "${top.text}" dy=${top.dy} dx=${top.dx} dh=${top.dh}`])
    }
    const fresh = lines.filter(([k]) => !(k && baseline.has(k)))
    for (const [k] of lines) if (k) found.add(k)
    known += lines.length - fresh.length
    if (fresh.length) {
      problems += fresh.length
      console.log(`\n${r.route}  ${r.width}px  ${caseLabel(r.text)}`)
      for (const [, l] of fresh) console.log(l)
    }
  }
  if (BASELINE) {
    const covered = new Set(results.map(r => `${r.route}${EXPERIMENTS ? ' +experiments' : ''}${SEASONS ? ' +seasons' : ''}|${r.width}|${r.text}`))
    const caseOf = k => k.split('|').slice(0, 3).join('|')
    // A shift key at Large text names a check runCase no longer makes, so this run neither clears
    // it nor calls it fixed. The keys still carry the text size, so an entry made before then reads.
    const checked = k => covered.has(caseOf(k)) && !(k.endsWith('|shift') && k.split('|')[2] !== 'default')
    if (UPDATE_BASELINE && !fixture.misses.size) {
      // Only the cases this run looked at are replaced, so a narrowed run (--routes) or the
      // experiments pass cannot wipe what the other run recorded.
      const merged = [...[...baseline].filter(k => !checked(k)), ...found].sort()
      fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(merged, null, 2)}\n`)
      console.log(`\nBaseline now holds ${merged.length} known finding(s).`)
      process.exit(0)
    }
    const gone = [...baseline].filter(k => checked(k) && !found.has(k))
    if (known) console.log(`\n${known} known finding(s) in the baseline, not repeated here.`)
    if (gone.length) {
      console.log(`${gone.length} baseline finding(s) no longer happen. Fixed? Then: npm run sweep -- --replay --shift --update-baseline`)
      for (const g of gone) console.log(`  ${g}`)
    }
  }
  problems += reportMisses()
  console.log(problems ? `\n${problems} finding(s) across ${results.length} page loads.` : `\nClean: ${results.length} page loads.`)
  process.exit(problems ? 1 : 0)
}

/** What a replay asked for and the fixture lacked, with the command that records it. */
function reportMisses() {
  if (!fixture.misses.size) return 0
  console.log(`\n${fixture.misses.size} request(s) not in the fixture, so those pages were swept with less on them`)
  console.log('than they draw. A query changed, so record what is missing (needs .env), and commit the fixture:')
  // Without the leading slash, which Git Bash would rewrite into a Windows path.
  const routes = [...new Set([...fixture.misses.values()].flatMap(r => [...r]))].map(r => r.replace(/^\//, ''))
  console.log(`\n  npm run sweep:record -- --merge --routes ${routes.join(',')}\n`)
  console.log('or run the "Sweep: record" workflow on the branch (docs/CI.md). The reads:')
  for (const m of [...fixture.misses.keys()].sort()) console.log(`  ${m.length > 200 ? `${m.slice(0, 200)}…` : m}`)
  return fixture.misses.size
}

main().catch(err => { console.error(err); process.exit(2) })
