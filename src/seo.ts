// Per-route <title>, meta description, canonical, and Open Graph/Twitter tags.
//
// The app is client-rendered, so without this every route would inherit the single
// static <title>/description baked into index.html, meaning Google could never rank a
// distinct "WPBL stats" page because, as far as the markup was concerned, one didn't
// exist. Googlebot renders JS and reads what this hook sets on route change; index.html
// still carries sensible defaults for non-JS crawlers and social unfurlers.
import { useEffect, useState } from 'react'
import type { GlossaryRule } from './league/glossary'
import { newsStorySlugFromPath } from './wpbl/news/paths'
import { wpblWatchVideoIdFromPath, wpblPhotoIdFromPath, wpblAskSlugFromPath, wpblReplayFromPath, wpblReplayTags } from './wpbl/routes'
import { EDGE_JSONLD_ID } from './wpbl/edgePage'
import { MLB_CLUBS, MLB_TEAMS_BASE, MLB_VIEW_PATHS, MLB_GLOSSARY_PAGE, MLB_COMPARE_BASE, mlbGamePkFromPath, mlbSeriesFromPath, mlbPostseasonSeasonFromPath } from './mlb/routes'

const SITE = 'https://sportydolphin.fun'

interface Seo {
  title: string
  description: string
  /** Keep this route out of search results. See the `robots` note in `useSeo`. */
  noindex?: boolean
  /** A canonical PATH to declare instead of this route's own URL, so several URLs can
   *  consolidate to one indexed page. The comparison uses it: `a-vs-b` and `b-vs-a` are two
   *  real URLs preserving the reader's order, both pointing here at the alphabetical spelling,
   *  so a search engine treats them as one. Leading slash, no origin; `useSeo` adds the origin. */
  canonical?: string
  /** Route-level schema.org, injected as a second ld+json block beside the site-wide graph
   *  in index.html. Only worth setting where the page is genuinely a type Google renders
   *  differently: the rules page is a real FAQPage, and a list of questions nothing else on
   *  the web answers is the one thing here with a shot at a rich result. */
  jsonLd?: Record<string, unknown>
  /** The same, built from a module fetched when the route opens. The two rules pages build theirs
   *  from the glossaries, and imported here those (and league/glossary under them) rode in the
   *  JavaScript every page loads before it can draw, for two pages. */
  jsonLdLoad?: () => Promise<Record<string, unknown>>
}

/** A rules page's FAQ markup, from the rules the page itself shows. */
const faq = (rules: readonly GlossaryRule[]): Record<string, unknown> => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: rules.map(r => ({
    '@type': 'Question',
    name: r.question,
    acceptedAnswer: { '@type': 'Answer', text: r.note ? `${r.answer} ${r.note}` : r.answer },
  })),
})

const DEFAULT: Seo = {
  title: 'sportydolphin.fun: MLB & WPBL baseball stats',
  description:
    "A free baseball stats site for Major League Baseball and the Women's Pro Baseball League. Live scores, player and team stats, standings, and a predictions game. No sign-in required to browse.",
}

// Keyword-forward titles: the primary term leads, the brand trails. /wpbl targets
// "WPBL stats" / "Women's Pro Baseball League", a new-in-2026, low-competition term.
const ROUTES: Record<string, Seo> = {
  '/wpbl': {
    title: "WPBL Stats: Women's Pro Baseball League | sportydolphin.fun",
    description:
      "Live WPBL scores, standings, and player and team stats for the Women's Pro Baseball League. Free and no sign-in required to browse.",
  },
  // The section's four other tabs. Each is a real path as of Aug 21, 2026 (see
  // wpbl/routes.ts); before that they were `?view=` on /wpbl, which meant one title and one
  // canonical for the whole section and so exactly one page Google could rank. Titles lead
  // with the term someone would actually type, since that is the half a result list shows.
  '/wpbl/schedule': {
    // Both words: the tab reads "Scores", and "WPBL schedule" is what people search.
    title: "WPBL Scores & Schedule 2026: Women's Pro Baseball League | sportydolphin.fun",
    description:
      "The full 2026 Women's Pro Baseball League schedule: every WPBL game, date, and first pitch time, with final scores as they land.",
  },
  '/wpbl/standings': {
    title: "WPBL Standings 2026: Women's Pro Baseball League | sportydolphin.fun",
    description:
      "Current WPBL standings: wins, losses, run differential and games back for all four Women's Pro Baseball League teams.",
  },
  '/wpbl/stats': {
    title: "WPBL Stat Leaders 2026: batting, pitching & fielding | sportydolphin.fun",
    description:
      "WPBL batting, pitching and fielding leaders for 2026: OPS, home runs, RBI, ERA, strikeouts, fielding percentage and TrackMan pitch data for the Women's Pro Baseball League.",
  },
  '/wpbl/teams': {
    title: "WPBL Teams & Rosters: Women's Pro Baseball League | sportydolphin.fun",
    description:
      "All four Women's Pro Baseball League clubs: rosters, team stats, and results for the Firebells, Queens, Hunters and Heights.",
  },
  // ONE PAGE PER TEAM, WRITTEN OUT RATHER THAN REGISTERED AT RUNTIME. A player page gets its
  // tags through setDynamicSeo because there are 118 of them and their names arrive with a
  // fetch; there are four teams, they are not going to change mid-season, and a static entry
  // needs no JavaScript to have run. Each targets the query a team can actually win, which is
  // its own name plus what a reader wants under it, rather than "WPBL stats", where these
  // would only compete with /wpbl/stats and with each other.
  '/wpbl/teams/firebells': {
    title: "San Francisco Firebells: 2026 roster, stats & results | sportydolphin.fun",
    description:
      "The San Francisco Firebells in the 2026 Women's Pro Baseball League: full roster, team batting and pitching, every result, and how they have fared against each rival.",
  },
  '/wpbl/teams/queens': {
    title: "Los Angeles Queens: 2026 roster, stats & results | sportydolphin.fun",
    description:
      "The Los Angeles Queens in the 2026 Women's Pro Baseball League: full roster, team batting and pitching, every result, and how they have fared against each rival.",
  },
  '/wpbl/teams/heights': {
    title: "New York Heights: 2026 roster, stats & results | sportydolphin.fun",
    description:
      "The New York Heights in the 2026 Women's Pro Baseball League: full roster, team batting and pitching, every result, and how they have fared against each rival.",
  },
  '/wpbl/teams/hunters': {
    title: "Boston Hunters: 2026 roster, stats & results | sportydolphin.fun",
    description:
      "The Boston Hunters in the 2026 Women's Pro Baseball League: full roster, team batting and pitching, every result, and how they have fared against each rival.",
  },
  // The six season series, one per pairing of teams, written out for the reason the four team
  // pages are: six fixed pages need no fetch to describe. Each targets "<team> vs <team>", the
  // query a rivalry can win; the page registers the same tags again once the teams are read, so
  // the wording here and in SeriesPage.tsx should move together.
  '/wpbl/series/firebells-vs-heights': {
    title: "Firebells vs Heights: the 2026 WPBL season series | sportydolphin.fun",
    description:
      "The San Francisco Firebells against the New York Heights in the 2026 Women's Pro Baseball League: the season series, every meeting, the leaders in those games and the batter vs pitcher matchups between them.",
  },
  '/wpbl/series/firebells-vs-hunters': {
    title: "Firebells vs Hunters: the 2026 WPBL season series | sportydolphin.fun",
    description:
      "The San Francisco Firebells against the Boston Hunters in the 2026 Women's Pro Baseball League: the season series, every meeting, the leaders in those games and the batter vs pitcher matchups between them.",
  },
  '/wpbl/series/firebells-vs-queens': {
    title: "Firebells vs Queens: the 2026 WPBL season series | sportydolphin.fun",
    description:
      "The San Francisco Firebells against the Los Angeles Queens in the 2026 Women's Pro Baseball League: the season series, every meeting, the leaders in those games and the batter vs pitcher matchups between them.",
  },
  '/wpbl/series/heights-vs-hunters': {
    title: "Heights vs Hunters: the 2026 WPBL season series | sportydolphin.fun",
    description:
      "The New York Heights against the Boston Hunters in the 2026 Women's Pro Baseball League: the season series, every meeting, the leaders in those games and the batter vs pitcher matchups between them.",
  },
  '/wpbl/series/heights-vs-queens': {
    title: "Heights vs Queens: the 2026 WPBL season series | sportydolphin.fun",
    description:
      "The New York Heights against the Los Angeles Queens in the 2026 Women's Pro Baseball League: the season series, every meeting, the leaders in those games and the batter vs pitcher matchups between them.",
  },
  '/wpbl/series/hunters-vs-queens': {
    title: "Hunters vs Queens: the 2026 WPBL season series | sportydolphin.fun",
    description:
      "The Boston Hunters against the Los Angeles Queens in the 2026 Women's Pro Baseball League: the season series, every meeting, the leaders in those games and the batter vs pitcher matchups between them.",
  },
  // The flat roster. Its own page mostly so the 118 player pages have something linking to
  // them, but it is a real destination too, and "WPBL players" is a term people type.
  '/wpbl/players': {
    title: "WPBL Players 2026: full rosters | sportydolphin.fun",
    description:
      "Every player in the 2026 Women's Pro Baseball League, by team, with a stats page for each: the Firebells, Queens, Hunters and Heights rosters in one list.",
  },
  // The league as a subject rather than as a set of games: what it is, its teams, and where the
  // players are from. The hometowns stay in the description because that is the query it can
  // plausibly win, a question no other site covering this league answers at all.
  '/wpbl/league': {
    title: "About the WPBL: the league, its teams and its players | sportydolphin.fun",
    description:
      "What the Women's Pro Baseball League is and how it works: four teams, seven-inning games, the postseason format, and hometowns for all 118 players of the 2026 season, by country.",
  },
  // The rules, and the only page in the section written for a question the WPBL itself does
  // not answer anywhere public: how a pitcher earns a win. Searched for, and currently
  // unanswerable: the title leads with "rules" rather than "glossary" because that is the
  // half people type. Durable, too: it is as true in February as in September.
  // Provenance, and the one page here whose job is to be LINKED rather than found: it is what
  // an independent writer or transcriber is handed when asked to link back. Indexable all the
  // same, because "where does sportydolphin.fun get its data" is a fair question to type and
  // this is the answer. Durable like the glossary: true in February.
  '/wpbl/sources': {
    title: "Where the WPBL data comes from | sportydolphin.fun",
    description:
      "Every source behind this site's Women's Pro Baseball League coverage: the league's own feed and calendar, the independent writers and transcribers it links to, and what was used from each.",
  },
  // The open-data download (DataPage.tsx): written for "WPBL stats CSV" and "WPBL dataset", the
  // queries someone who wants the numbers themselves types.
  '/wpbl/data': {
    title: "WPBL data download: CSV and JSON | sportydolphin.fun",
    description:
      "Every Women's Pro Baseball League game, batting, pitching and fielding line, play and pitch from the 2026 season, free to download as CSV for a spreadsheet or JSON for code.",
  },
  // The road to the 2027 rosters (RostersPage.tsx): written for "WPBL re-signings" and "WPBL 2027
  // roster", what a reader types while the window is open.
  '/wpbl/rosters': {
    title: "WPBL 2027 rosters: re-signings and the draft | sportydolphin.fun",
    description:
      "Who each Women's Pro Baseball League team has re-signed for 2027, out of the 10 each may keep from its 2026 roster, and who is headed for the 2027 WPBL Draft.",
  },
  // The 2027 draft (DraftPage.tsx): written for "WPBL draft" and "WPBL draft pool".
  '/wpbl/draft': {
    title: "2027 WPBL Draft: picks and draft pool | sportydolphin.fun",
    description:
      "Every pick of the 2027 Women's Pro Baseball League Draft, 10 rounds and 40 picks, and every player in the league's draft pool with position, stats and the league's announcement.",
  },
  // A finished draft (WPBL_DRAFT_YEARS), written for "WPBL draft 2026" and "WPBL draft results".
  '/wpbl/draft/2026': {
    title: "2026 WPBL Draft results: all 120 picks | sportydolphin.fun",
    description:
      "Every pick of the first Women's Pro Baseball League Draft, held Nov 20, 2025: six rounds of 20, each pick with its team, position and 2026 season.",
  },
  // The season as a finished thing: leaders, the numbers that make this league its own, and the
  // plays that turned its games. Written for the query it can win in November, which is "WPBL
  // 2026 season" rather than "WPBL stats", where /wpbl/stats and every team page already compete.
  //
  // One entry per finished season (WPBL_RECAP_YEARS). The bare /wpbl/season is the latest of them,
  // so it declares that year's URL as canonical; the page itself re-declares it once the schedule
  // says which year is the latest, which is what keeps this from going stale in a second season.
  '/wpbl/season': {
    title: "The 2026 WPBL season in review | sportydolphin.fun",
    description:
      "The inaugural Women's Pro Baseball League season, in one page: batting and pitching leaders, the numbers that set this league apart, its biggest plays and its most improbable win.",
    canonical: '/wpbl/season/2026',
  },
  '/wpbl/season/2026': {
    title: "The 2026 WPBL season in review | sportydolphin.fun",
    description:
      "The inaugural Women's Pro Baseball League season, in one page: batting and pitching leaders, the numbers that set this league apart, its biggest plays and its most improbable win.",
  },
  // Every final score the league has produced, as a grid. Written for the term a fan of the format
  // types ("scorigami"), which no other site covering this league answers, rather than for "WPBL
  // scores", where the schedule and every game page already compete.
  '/wpbl/scorigami': {
    title: "WPBL Scorigami: every final score | sportydolphin.fun",
    description:
      "A grid of every final score the Women's Pro Baseball League has produced, winning runs down the side and losing runs across the top. Each lit square opens the game it came from.",
  },
  // Every batter-versus-pitcher matchup in the league. Written for "WPBL batter vs pitcher", which
  // no other site covering this league answers; the per-pair compare
  // pages stay out of the sitemap and are reached from here.
  '/wpbl/matchups': {
    title: "WPBL batter vs pitcher matchups | sportydolphin.fun",
    description:
      "Every Women's Pro Baseball League batter's record against each pitcher faced at least three times, with the most lopsided matchups for batters and for pitchers.",
  },
  // Every tracked pitch a pitcher threw or a batter saw, on the strike zone. The filters live in the
  // query string, so this one entry covers every view of it. Owner only for now (PitchExplorerPage),
  // so noindex and out of the sitemap until it opens.
  '/wpbl/pitches': {
    title: "WPBL pitch locations and pitch tracking explorer | sportydolphin.fun",
    description:
      "Where every Women's Pro Baseball League pitcher's pitches crossed the plate, from TrackMan: by pitch type, count, result, batter hand and speed, with whiff, chase and zone rates.",
    noindex: true,
  },
  // Fan photographs of this season's players, tagged by who is in them. Written for the reader
  // who wants to see the league, not read about it: photos, not a stat line. Every one carries
  // the photographer's credit, and the same photos also sit on each player's own page.
  '/wpbl/photos': {
    title: "WPBL photos: the 2026 season and the archive | sportydolphin.fun",
    description:
      "Photographs from the Women's Pro Baseball League's first season, the players, the fans and their signs, plus freely licensed photos of women's baseball history. Every one credited.",
  },
  // The public tagging queue (docs/PHOTO_TAGGING.md). A work queue of unpublished photos, not
  // content: noindex and out of the sitemap, so search never sends anyone to an empty to-do list.
  '/wpbl/photos/tag': {
    title: "Who's in this photo? Help tag the WPBL fan photos | sportydolphin.fun",
    description:
      "Help put names to fan photographs from the Women's Pro Baseball League's first season. Pick who is in each photo; every name is checked before it goes up.",
    noindex: true,
  },
  // A fan sending their own photos (docs/FAN_UPLOADS.md). A form behind sign-in, not content:
  // noindex and out of the sitemap.
  '/wpbl/photos/submit': {
    title: "Submit WPBL photos | sportydolphin.fun",
    description:
      "Send your own photographs from Women's Pro Baseball League games. Each one is reviewed before it goes up, and every photo carries your credit.",
    noindex: true,
  },

  // One independent writer's coverage of the league, every post. Titled for the writer and the
  // league together, since a reader searching for either should land here, and plain that the
  // writing is theirs: the posts open on their Substack, not here.
  '/wpbl/reading': {
    title: "WPBL reading: mary mustard and D.A. Espinoza on the league | sportydolphin.fun",
    description:
      "Everything two independent writers have published about the Women's Pro Baseball League: mary mustard's towards a more perfect game and D.A. Espinoza's The Rising Fastball, newest first and filterable by writer and team.",
  },
  // WPBL NOW, the site's news desk (docs/NEWS_DESK.md). A tester preview until launch, so noindex
  // and out of the sitemap; launch gives it a real title, a description and NewsArticle JSON-LD.
  '/wpbl/news': {
    title: "WPBL NOW | sportydolphin.fun",
    description: "WPBL news: transactions, the draft, free agency and stories from the Women's Pro Baseball League.",
    noindex: true,
  },
  '/wpbl/news/desk': {
    title: "WPBL NOW desk | sportydolphin.fun",
    description: "Where WPBL NOW's writers write.",
    noindex: true,
  },
  // Every video of the league in one place. Titled for what a reader searches ("WPBL highlights")
  // rather than for the page's own name, and it says plainly that the condensed games are a fan's.
  '/wpbl/watch': {
    title: "WPBL highlights, condensed games and clips | sportydolphin.fun",
    description:
      "Every Women's Pro Baseball League game on video: the league's highlights, condensed games and season compilations by WPBL from Day 1, every clip the league has posted, and the podcast.",
  },
  '/wpbl/glossary': {
    title: "WPBL Rules & Stats Glossary | sportydolphin.fun",
    description:
      "How the Women's Pro Baseball League works: seven-inning games, how a pitcher qualifies for a win, why ERA is per 7, and what every stat on a WPBL box score means.",
    // Built from WPBL_RULES rather than restated, so the markup a crawler reads and the
    // page a reader sees cannot drift apart. The note goes in the answer because that is
    // where the honesty lives: two of these are not the league's own words.
    jsonLdLoad: () => import('./wpbl/glossary').then(m => faq(m.WPBL_RULES)),
  },
  // The comparison picker. The PAIR pages are titled from the two names and registered
  // through setDynamicSeo, since a static map keyed on the path cannot describe 6,903 of
  // them; this is the one URL here that is knowable in advance, and the only one in the
  // sitemap. See WPBL_COMPARE_BASE in wpbl/routes.ts for why the rest stay out of it.
  '/wpbl/compare': {
    title: "Compare WPBL players 2026 | sportydolphin.fun",
    description:
      "Put any two Women's Pro Baseball League players side by side: batting, pitching, playing time, and what happened the times they faced each other.",
  },
  '/wpbl/api': {
    title: "WPBL API: Women's Pro Baseball League data feed | sportydolphin.fun",
    description:
      "A reference for reading the Women's Pro Baseball League (WPBL) data feed: games, boxscores, and live game activity.",
  },
  // The ballot is a modal over Home, but it is a page as far as a link, a crawler and a
  // canonical tag are concerned, which is the whole reason it was given an address.
  //
  // OPEN TO EVERYBODY SINCE SEP 10, 2026, so it is an ordinary page again: indexable, in the
  // sitemap, and titled like something worth opening. It spent its first day with `/admin`'s
  // treatment (noindex, disallowed, out of the sitemap, a title that named the route without
  // selling it), which is what kept a ballot no fan could open out of the index. All three
  // came off together, and routes.test.ts inverted with them.
  '/wpbl/awards': {
    // Results, not "Vote": voting closed Sep 16, 2026 and the address has opened the closed
    // ballot since. A title asking for a vote the page can no longer take is a broken promise.
    // The league's own awards lead the page since Dec 6, 2026 (leagueAwards.ts), so the title
    // names them first and the fan vote second.
    title: 'WPBL Awards 2026: league awards and fan vote | sportydolphin.fun',
    description:
      'The 2026 Women\'s Pro Baseball League awards: Defensive Player of the Year, Pitcher of the Year, the Legacy Award, Offensive Player of the Year and MVP, with the fan vote results.',
  },
  '/mlb': {
    title: 'MLB Stats: Live scores, player & team stats | sportydolphin.fun',
    description:
      'Free MLB stats: live scores, player and team statistics, standings, and a daily predictions game. No sign-in required to browse.',
  },
  // MLB's tabs, real paths since Oct 2026 (see mlb/routes.ts) for the reason WPBL's became paths:
  // under `?view=` the whole section had this one title above. Each leads with the term somebody
  // would type, and none says "2026": the section runs year round and these pages roll over.
  [MLB_VIEW_PATHS.scores]: {
    title: 'MLB Scores: today\'s games and final scores | sportydolphin.fun',
    description:
      'Every MLB game today: live scores, line scores and final results, with box scores and a Game Center for each one.',
  },
  [MLB_VIEW_PATHS.standings]: {
    title: 'MLB Standings, playoff odds and postseason bracket | sportydolphin.fun',
    description:
      'Current MLB standings for all six divisions and the wild card races, with nightly simulated playoff odds and the postseason bracket.',
  },
  [MLB_VIEW_PATHS.leaderboard]: {
    title: 'MLB Stat Leaders: batting, pitching and fielding | sportydolphin.fun',
    description:
      'MLB batting, pitching and fielding leaders: home runs, batting average, OPS, ERA, strikeouts, fielding percentage and more, for this season or any past one.',
  },
  [MLB_VIEW_PATHS.stats]: {
    title: 'MLB Player Stats table: sortable, every qualifier | sportydolphin.fun',
    description:
      'Sort every qualified MLB hitter or pitcher by any stat, for one season or across careers.',
  },
  [MLB_VIEW_PATHS.teamStats]: {
    title: 'MLB Team Stats: batting, pitching and fielding for all 30 teams | sportydolphin.fun',
    description:
      'Every MLB team’s batting, pitching and fielding, side by side and sortable by any stat, for this season or any past one.',
  },
  [MLB_VIEW_PATHS.bests]: {
    title: 'MLB Single-Game Bests: the best games of the season | sportydolphin.fun',
    description:
      'The best single games of the MLB season: most total bases, hits, home runs and RBI in a game, most strikeouts, longest scoreless outings.',
  },
  [MLB_VIEW_PATHS.find]: {
    title: 'MLB Game Finder: search every box score | sportydolphin.fun',
    description:
      'Search every MLB box-score line of the season: every game with ten strikeouts and no walks, every four-hit night, and who did it most.',
  },
  [MLB_VIEW_PATHS.fielding]: {
    title: 'MLB Fielding Stats: by player and position | sportydolphin.fun',
    description:
      'MLB fielding by player and position: fielding percentage, errors, assists, putouts, double plays and range factor, sortable.',
  },
  [MLB_VIEW_PATHS.viz]: {
    title: 'MLB Charts: run differential, ERA vs OPS and payroll vs wins | sportydolphin.fun',
    description:
      'MLB in charts: every team\'s run differential against its record, ERA against OPS, and payroll against wins.',
  },
  [MLB_VIEW_PATHS.reportCards]: {
    title: 'MLB Report Cards: streaks, wins above expected and roster ages | sportydolphin.fun',
    description:
      'MLB report cards: the longest active hitting and scoreless streaks, the teams winning more than their scoring says, the hardest schedules, the oldest rosters and the biggest payrolls.',
  },
  [MLB_VIEW_PATHS.teams]: {
    title: 'MLB Teams: all 30 teams, rosters and stats | sportydolphin.fun',
    description:
      'All 30 Major League Baseball teams by division: rosters, team batting and pitching, standings and leaders.',
  },
  // The rules and the abbreviations, as WPBL's glossary is. The title leads with the questions
  // people type ("how does a pitcher get a win"), and the FAQ markup is built from MLB_RULES for
  // the reason WPBL's is built from WPBL_RULES: the claim a crawler reads must be the page.
  [MLB_GLOSSARY_PAGE]: {
    title: 'MLB Rules & Stats Glossary: wins, saves, qualifying, WAR | sportydolphin.fun',
    description:
      'How an MLB pitcher earns a win or a save, who qualifies for a batting title, extra innings and the postseason format, and what every stat means, from AVG and OPS to WAR, wRC+ and xwOBA.',
    jsonLdLoad: () => import('./mlb/statGlossary').then(m => faq(m.MLB_RULES)),
  },
  // The picker, as WPBL's is: the one compare URL knowable in advance and the only one in the
  // sitemap. A pair is titled from two names through setDynamicSeo (ComparePage.tsx).
  [MLB_COMPARE_BASE]: {
    title: 'Compare MLB players: stats side by side, head to head | sportydolphin.fun',
    description:
      'Put any two MLB players side by side: the season line, WAR, wRC+ and FIP, and every time the two have faced each other, this season, over their careers and in October.',
  },
  // One per team, written from the routes table rather than registered at runtime, for the reason
  // the WPBL teams are: thirty fixed pages need no fetch to describe. A player page has thousands
  // of possible addresses and a name that arrives with a fetch, so it goes through setDynamicSeo.
  ...Object.fromEntries(MLB_CLUBS.map(c => [`${MLB_TEAMS_BASE}/${c.slug}`, {
    title: `${c.name}: stats, roster and standings | sportydolphin.fun`,
    description:
      `The ${c.name}: team batting and pitching, the roster, team leaders, where they stand in the division, and how the season has gone.`,
  }])),
  // Owner-only. `noindex` is belt to robots.txt's braces: robots.txt asks a crawler not to
  // fetch the URL, this tells one that fetched it anyway not to index it. Neither is a
  // security control; the RPC guards are (see docs/ADMIN_ANALYTICS.md).
  '/admin': {
    title: 'Admin | sportydolphin.fun',
    description: 'Site analytics and admin tools.',
    noindex: true,
  },
  // Members only (docs/SCOUTING_HUB.md). Hidden from search for the same reason as /admin; the
  // lock is the membership check in every scouting RPC, not this.
  '/scouting': {
    title: 'Scouting | sportydolphin.fun',
    description: 'Prospect stats for members.',
    noindex: true,
  },
  '/privacy': {
    title: 'Privacy Policy | sportydolphin.fun',
    description: 'How sportydolphin.fun handles your data and account information.',
  },
  '/terms': {
    title: 'Terms of Service | sportydolphin.fun',
    description: 'The terms for using sportydolphin.fun.',
  },
  // The URL handed to Google Play's Data safety form as the data deletion request link. It
  // is indexable on purpose: a deletion page nobody can find is the failure mode this route
  // exists to avoid.
  '/delete-account': {
    title: 'Delete your account and data | sportydolphin.fun',
    description: 'How to delete your sportydolphin.fun account, what deleting removes, and what is kept.',
  },
}

/** The year the WPBL entries above are written for. Their titles name a season ("WPBL Standings
 *  2026") because that is what a reader searches for; `wpblSeasonSeo` swaps it for the year on
 *  screen, so the table does not have to be rewritten each spring. */
export const WPBL_ROUTES_SEASON = 2026

/**
 * A season-summing WPBL page's tags for the year on screen: the entry above with its year swapped,
 * and, for a past year, `?season=` kept in the canonical. A past season is its own page (its own
 * table, its own leaders), and canonicalized back to the bare tab it would be folded into the
 * current year's and never found. Null for a path with no entry.
 */
export function wpblSeasonSeo(path: string, season: number, current: boolean): Seo | null {
  const base = ROUTES[path]
  if (!base) return null
  const yr = (s: string) => s.split(String(WPBL_ROUTES_SEASON)).join(String(season))
  return {
    ...base,
    title: yr(base.title),
    description: yr(base.description),
    ...(current ? {} : { canonical: `${path}?season=${season}` }),
  }
}

// ─── Routes whose tags are not knowable from the path alone ───────────────────
//
// A player page is titled with the player's name, and the name arrives with the roster
// fetch, several hundred milliseconds after the route does. ROUTES is a static map keyed on
// the path, so the section registers the tags here once it can and clears them when the
// player closes.
//
// Why a subscription rather than a prop: `useSeo` is called by src/App.tsx, which is the
// PARENT of the lazy WPBL chunk and knows nothing about players. React runs child effects
// before parent ones, so a child writing the tags directly would simply be overwritten by
// the parent's `useSeo` on the same commit. Registering the value and waking `useSeo` puts
// the last write back in one place.
const subscribers = new Set<() => void>()
let dynamicSeo: { path: string; seo: Seo } | null = null

/** Register (or clear, with null) the tags for a route ROUTES cannot describe. `path` is
 *  matched against the current pathname, so a stale registration cannot leak onto another
 *  page even if a caller forgets to clear it. */
export function setDynamicSeo(next: { path: string; seo: Seo } | null) {
  dynamicSeo = next
  subscribers.forEach(fn => fn())
}

/** What is registered now, so a sheet titling itself over a page can put the page's tags back. */
export const getDynamicSeo = (): { path: string; seo: Seo } | null => dynamicSeo

// A video before its row has landed (WatchVideoPage registers the real title), and for a crawler
// that reads the tags before the fetch.
const WPBL_VIDEO_SEO: Seo = {
  title: 'WPBL video | sportydolphin.fun',
  description: "A video from the Women's Pro Baseball League.",
}

// A photo before the gallery has its row (PhotosGalleryPage registers the caption).
const WPBL_PHOTO_SEO: Seo = {
  title: 'WPBL photo | sportydolphin.fun',
  description: "A photo from the Women's Pro Baseball League.",
}

// An answer page before its question is read (AskPage registers the ranking's own title). Noindex
// until then: only the curated set is indexed (`askIndexed` in wpbl/ask.ts), and AskPage lifts it
// for those once it knows the page is one of them.
const WPBL_ASK_SEO: Seo = {
  title: 'WPBL leaders | sportydolphin.fun',
  description: "A ranking from the Women's Pro Baseball League's stats.",
  noindex: true,
}

// An MLB game before its sheet has the teams to title it with (mlb/state/gameSeo.ts), and for a
// crawler that reads the tags before the fetch lands. Better than the site default, which is about
// both leagues and names neither game nor team.
const MLB_GAME_SEO: Seo = {
  title: 'MLB Game Center: box score, play-by-play and win probability | sportydolphin.fun',
  description: 'An MLB game: the box score, every play, the line score and the win probability, live or final.',
}

// Until the bracket arrives and the sheet names the teams (useSeriesSeo in SeriesSheet.tsx).
const MLB_SERIES_SEO: Seo = {
  title: 'MLB postseason series: every game, starters and leaders | sportydolphin.fun',
  description: 'An MLB postseason series: every game, the next starters, the series leaders and how the two teams compare.',
}

// One page a season, so the season is the title: "2025 MLB postseason" is what a reader searches.
function mlbPostseasonSeo(season: number): Seo {
  return {
    title: `${season} MLB postseason: bracket, every series and leaders | sportydolphin.fun`,
    description: `The ${season} MLB postseason: the champion, the World Series MVP, the bracket, every series and the postseason leaders.`,
  }
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (!el) {
    el = document.createElement('link')
    el.setAttribute('rel', rel)
    document.head.appendChild(el)
  }
  el.setAttribute('href', href)
}

// A game's replay: sent to people, not searched for yet, so noindex and out of the sitemap.
function wpblReplaySeo(path: string): Seo | null {
  const replay = wpblReplayFromPath(path)
  if (!replay) return null
  const { title, description } = wpblReplayTags(replay)
  return { title, description, noindex: true }
}

/** Set document title + meta/canonical/OG tags for the current route path. */
export function useSeo(path: string) {
  // Bumped when a section registers dynamic tags, so the effect below re-runs on a route
  // whose path did not change (the roster landing under an already-open player page).
  const [dynamicVersion, setDynamicVersion] = useState(0)
  useEffect(() => {
    const wake = () => setDynamicVersion(v => v + 1)
    subscribers.add(wake)
    return () => { subscribers.delete(wake) }
  }, [])

  useEffect(() => {
    const base = path.split('?')[0].replace(/\/+$/, '') || '/'
    const recapSeason = mlbPostseasonSeasonFromPath(base)
    const seo = (dynamicSeo?.path === base ? dynamicSeo.seo : null) ?? ROUTES[base]
      ?? wpblReplaySeo(base)
      ?? (wpblWatchVideoIdFromPath(base) ? WPBL_VIDEO_SEO : null)
      ?? (wpblPhotoIdFromPath(base) ? WPBL_PHOTO_SEO : null)
      ?? (wpblAskSlugFromPath(base) ? WPBL_ASK_SEO : null)
      // A story before it has loaded (StoryView registers its headline).
      ?? (newsStorySlugFromPath(base) ? ROUTES['/wpbl/news'] : null)
      ?? (mlbGamePkFromPath(base) ? MLB_GAME_SEO : null) ?? (mlbSeriesFromPath(base) ? MLB_SERIES_SEO : null)
      ?? (recapSeason ? mlbPostseasonSeo(recapSeason) : null) ?? DEFAULT
    const url = `${SITE}${base === '/' ? '/wpbl' : base}`
    // The canonical is the route's own URL unless it names another to consolidate onto (the
    // comparison's alphabetical spelling). og:url follows the canonical, which is the whole point
    // of declaring one: an unfurl and a search result should agree on which URL the page IS.
    const canonicalUrl = seo.canonical ? `${SITE}${seo.canonical}` : url

    document.title = seo.title
    upsertMeta('name', 'description', seo.description)
    upsertLink('canonical', canonicalUrl)

    // Written on EVERY route change, never only when noindex is set. The app is a SPA, so
    // a tag left behind by a previous route persists in <head>: set this conditionally and
    // one visit to /admin would deindex whatever public page the user navigated to next.
    upsertMeta('name', 'robots', seo.noindex ? 'noindex, nofollow' : 'index, follow')

    upsertMeta('property', 'og:title', seo.title)
    upsertMeta('property', 'og:description', seo.description)
    upsertMeta('property', 'og:url', canonicalUrl)
    upsertMeta('name', 'twitter:title', seo.title)
    upsertMeta('name', 'twitter:description', seo.description)

    // REMOVED WHEN THE ROUTE HAS NONE, for exactly the reason the `robots` note above gives:
    // this is a SPA, so a block left in <head> by a previous route outlives it. Without the
    // else branch, one visit to the rules page would have every page navigated to afterwards
    // claiming to be an FAQ about the WPBL's rules. Its own id keeps it clear of the site-wide
    // graph baked into index.html, which must survive every navigation untouched.
    const LD_ID = 'sd-route-jsonld'
    const write = (ld: Record<string, unknown>) => {
      const existing = document.getElementById(LD_ID)
      const el = existing ?? Object.assign(document.createElement('script'), { id: LD_ID, type: 'application/ld+json' })
      el.textContent = JSON.stringify(ld)
      if (!existing) document.head.appendChild(el)
    }
    document.getElementById(LD_ID)?.remove()
    // The player page's Person markup comes from the edge (src/wpbl/edgePage.ts), in its own block
    // so the line above leaves it alone while the reader stays on that page. Once they move
    // anywhere else it describes the wrong page.
    const edgeLd = document.getElementById(EDGE_JSONLD_ID)
    if (edgeLd && edgeLd.dataset.path !== base) edgeLd.remove()
    if (seo.jsonLd) write(seo.jsonLd)
    // A route left before its markup arrives must not have it written over the next one.
    let current = true
    seo.jsonLdLoad?.().then(ld => { if (current) write(ld) }, () => { /* the page stands without it */ })
    return () => { current = false }
  }, [path, dynamicVersion])
}
