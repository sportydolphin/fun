// The site changelog, newest first. Split out of ./version.ts so it stays out of the entry
// chunk. See the note there. Loaded on demand when the "What's New" dialog opens.
// Only the newest releases live here; older ones are archived under ./changelog/ by minor-version
// range and appended below, so a new entry is a small edit at the top of a small file. When this
// list passes 1.399.x, move 1.350 to 1.399 into its own archive file the same way.
//
// ONLY THE NEWEST ARCHIVE COMES WITH THE DIALOG. The dialog opens on five days, and this file
// alone cannot fill them, so 1.300 to 1.349 rides along; the older archives (about 230 KB and up
// of prose, most of the dialog's chunk) load when a reader asks for earlier updates. Until
// Oct 15, 2026 every archive was a static import here, and the dialog's chunk was 80 KB gzipped.
import type { ChangelogEntry } from './version'
import { ENTRIES as v1_300 } from './changelog/v1.300-1.349'

/** Every release older than CHANGELOG holds, newest first. */
export async function loadOlderChangelog(): Promise<ChangelogEntry[]> {
  const [v1_250, v1_200, v1_150, v1_100, v1_050, v1_000] = await Promise.all([
    import('./changelog/v1.250-1.299'),
    import('./changelog/v1.200-1.249'),
    import('./changelog/v1.150-1.199'),
    import('./changelog/v1.100-1.149'),
    import('./changelog/v1.050-1.099'),
    import('./changelog/v1.000-1.049'),
  ])
  return [...v1_250.ENTRIES, ...v1_200.ENTRIES, ...v1_150.ENTRIES, ...v1_100.ENTRIES, ...v1_050.ENTRIES, ...v1_000.ENTRIES]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.400.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'Search: games by date',
        full:  'Type a date, such as "aug 30", "8/30" or "games on August 30th", and search lists that day\'s games. On a day with no games it names the game days before and after. A player\'s name with a date, such as "Whitmore aug 30", shows that player\'s line from the game.',
      },
    ],
  },
  {
    version: '1.399.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL: Draft moves to the season page',
        full:  'The draft-pick chart, OPS and ERA against where each player was taken, is now a section of the season recap, with hitters and pitchers side by side. Analysis on Stats has four boards: Run value, Charts, Pitch by pitch and Umpires. Pitch by pitch drops its strike rate, contact rate and pitches per plate appearance boards, which are columns in the Advanced view.',
      },
    ],
  },
  {
    version: '1.398.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'Discord: /search finds anything',
        full:  'Typing /search in the WPBL fan Discord finds a player, a team, a page of the site, or two teams\' season series and latest games, and links to it. A player comes back as the same card /player shows, and a ranking such as "Hunters home runs" is answered as /ask answers it. It suggests results as you type.',
      },
    ],
  },
  {
    version: '1.397.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'Discord: /ask answers a ranking',
        full:  'Typing /ask in the WPBL fan Discord, followed by a ranking such as "most home runs", "lowest ERA Hunters" or "most strikeouts playoffs", replies with the top five and a link to the full answer. It suggests rankings as you type, and a question with no year means this season. The numbers are the Stats board\'s, qualifying bar included.',
      },
    ],
  },
  {
    version: '1.396.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL: pitch and batted-ball records on Bests',
        full:  'Bests has a Pitch grain on Pitching and a Batted ball grain on Hitting, beside Game: the fastest and quickest pitches, the hardest-hit and longest balls, and the highest-xBA outs and lowest-xBA hits. They were on the Tracked board, which is retired; an old link to it opens the Players board\'s Tracked view.',
      },
      {
        short: 'WPBL: wOBA − xwOBA',
        full:  'The Tracked view, Leaders and Find have wOBA − xwOBA, for hitters and against pitchers: how far a season\'s results ran ahead of or behind its contact.',
      },
      {
        short: 'WPBL: pitch types on Pitch by pitch',
        full:  'The league\'s pitch-type table, with each pitch\'s stuff grade, is on Pitch by pitch\'s Pitching side.',
      },
    ],
  },
  {
    version: '1.395.3',
    date:    '2026-12-18',
    changes: [
      {
        short: 'Phone: the page scrolls again after a player from search closes',
        full:  'Closing a player opened from search on a phone could leave the page stuck: taps still worked, but it would not scroll until a reload. It scrolls again.',
      },
    ],
  },
  {
    version: '1.395.2',
    date:    '2026-12-18',
    changes: [
      {
        short: 'Stats: one width for every table, and easier to scan',
        full:  'On a computer the Players and Teams tables on Stats now share one frame, so switching between Overall, Hitting, Pitching and Fielding no longer moves the right edge. Columns are narrower, so hitting and pitching fit without scrolling sideways. Figures are right-aligned so decimals line up, zeros are dimmed, and a thin rule sets off AVG, OBP, SLG and OPS from the counts.',
      },
    ],
  },
  {
    version: '1.395.1',
    date:    '2026-12-18',
    changes: [
      {
        short: 'Search: no blink between the box and the player',
        full:  'A player or game picked from search no longer blinks on the way in: the page stays dimmed from the search box until the player opens over it.',
      },
    ],
  },
  {
    version: '1.395.0',
    date:    '2026-12-18',
    changes: [
      {
        short: 'Search: a picked player opens as one motion',
        full:  "A player picked from search now opens as one motion: the card's team color grows into the player's band, the line under the name moves with it, and the stats come in one block after another once it lands.",
      },
    ],
  },
  {
    version: '1.394.2',
    date:    '2026-12-18',
    changes: [
      {
        short: 'Search: no more stalls picking a player on a phone',
        full:  'A player picked from search no longer stalls partway through growing into its card on a phone. The splits, Drove in and the WPA and BsR figures are worked out once the card has landed.',
      },
    ],
  },
  {
    version: '1.394.1',
    date:    '2026-12-18',
    changes: [
      {
        short: 'Search: smoother player and game picks',
        full:  'A player or a game picked from search grows into its sheet or panel more smoothly: the card is laid out before it grows, so its tables and names no longer rearrange during the growth.',
      },
    ],
  },
  {
    version: '1.394.0',
    date:    '2026-12-17',
    changes: [
      {
        short: 'WPBL: tracked leaders',
        full:  'Leaders has a Tracked view on Hitting, Pitching and Fielding: a card for each ranked column of the Tracked view, from xwOBA and exit velocity to Tempo, quickest first, and pop time. Each card ranks by its column\'s own sample, as the table does.',
      },
      {
        short: 'WPBL: tracked stats in Find',
        full:  'Find can ask a season about its tracked stats, under a Tracked heading: exit velocity, xwOBA, chase rate, fastball velocity, tempo, pop time and the rest. They are whole-season figures, so a cut such as home games or a date span takes them off the question.',
      },
    ],
  },
  {
    version: '1.393.0',
    date:    '2026-12-17',
    changes: [
      {
        short: 'WPBL: pitcher tempo',
        full:  "The Tracked view on Pitching has Tempo and Tempo On: the median seconds between a pitcher's pitches to one batter, with the bases empty and with runners on, timed by TrackMan. On Players and Teams.",
      },
    ],
  },
  {
    version: '1.392.0',
    date:    '2026-12-17',
    changes: [
      {
        short: 'Scouting hub: internal use only',
        full:  "The scouting hub has no CSV export, and its heading and every player page carry an Internal use only label.",
      },
    ],
  },
  {
    version: '1.391.0',
    date:    '2026-12-17',
    changes: [
      {
        short: 'Scouting hub: stats on screen',
        full:  "The scouting hub's players table shows every stat on a laptop: a player's country, sources and years sit under the name, and the header stays in view as the list scrolls. The sorted column has an arrow. A line above the table counts the players, names the filters in use with a Reset, and holds the CSV export. A note icon with a count marks players with notes.",
      },
      {
        short: 'Scouting hub: Sources',
        full:  "A Sources tab lists every source the hub reads: what it takes, how, what the publisher's terms say, and every event loaded, each linked.",
      },
      {
        short: 'Scouting hub: player popup',
        full:  "A player's popup names each source they have lines in, adds a Source column, and totals the batting and pitching tables.",
      },
      {
        short: 'Scouting hub: WPBL teams and countries',
        full:  "A WPBL season shows the team the player played for that season, not their team today: a player traded over the winter kept her new team on last season's line. WPBL players with no country now take it from their hometown.",
      },
    ],
  },
  {
    version: '1.390.0',
    date:    '2026-12-16',
    changes: [
      {
        short: 'Search: one ball by xBA, launch angle or result',
        full:  "WPBL search answers lowest-xBA hit, highest-xBA out, hardest-hit out, shortest home run, lowest-xBA home run, and highest or lowest launch angle home run. Each works for a player, a team, the playoffs, or from the pitcher's side (lowest-xBA hit off Sato). Each row shows the ball's exit speed and launch angle and opens the play.",
      },
    ],
  },
  {
    version: '1.389.1',
    date:    '2026-12-16',
    changes: [
      {
        short: 'Team pages: roster moves up',
        full:  "On a computer the roster now comes right after Results and Team stats, ahead of the lineup and pitching grids. On a phone it stays at the bottom.",
      },
      {
        short: 'Team pages: championship games say Title',
        full:  "Results and the lineup and pitching grids mark a championship game \"Title\" instead of \"Final\", which read like a game's status beside the score.",
      },
      {
        short: 'Names that do not fit shorten instead of cutting off',
        full:  "A WPBL name that was less than a pixel too wide, or that widened when the site's font finished loading, showed as \"Paloma Bena…\". It now shortens to \"P. Benach\".",
      },
    ],
  },
  {
    version: '1.389.0',
    date:    '2026-12-16',
    changes: [
      {
        short: 'MLB moves to the More menu',
        full:  "The header no longer has an MLB and WPBL switch on WPBL pages. MLB is the last row of WPBL's More menu, and the footer still links it. On MLB pages the switch stays, as the way back to the WPBL. The logo leads to WPBL from every page outside MLB.",
      },
      {
        short: 'The rainbow moves to the tabs',
        full:  "On WPBL pages the current tab is underlined in the rainbow the switch used to carry, and on a phone the bottom bar's current tab has a rainbow ring. The rainbow stays still and spans the whole row, so each tab has its own color and the colors run past as the underline slides to the next tab.",
      },
      {
        short: 'The site name on phones',
        full:  "The top bar shows the full sportydolphin.fun name beside the logo, now on phones and tablets too outside MLB, with the letters set a little tighter.",
      },
    ],
  },
  {
    version: '1.388.1',
    date:    '2026-12-16',
    changes: [
      {
        short: 'WPBL: the 2026 draft board has all 120 picks',
        full:  "The three 2026 draft picks that were blank on the board are filled in from the league's round-by-round draft releases: Zoe Hicks (#13, Boston), Autumn Mills (#58, Los Angeles) and Hanna Miura (#73, San Francisco). None played a WPBL game, so their names do not link to a player page.",
      },
    ],
  },
  {
    version: '1.388.0',
    date:    '2026-12-16',
    changes: [
      {
        short: 'WPBL: the 2026 draft, all 120 picks',
        full:  "The first WPBL Draft has a page at /wpbl/draft/2026, with a year switch beside the 2027 draft. Every pick is listed in order with the team that made it, the player's position and their 2026 season, and the four who played the season for another team are marked. A player page's draft line now links to it.",
      },
    ],
  },
  {
    version: '1.387.0',
    date:    '2026-12-16',
    changes: [
      {
        short: 'WPBL: a 2027 draft page with the board and the pool',
        full:  "The 2027 WPBL Draft has its own page, with all 40 picks and the draft pool. Each pick is numbered 1 to 40, a traded pick shows its new team and the team it came from, and the next pick is outlined. On a phone the picks are a list showing the current round, with the other rounds a tap away, so the pool is on the first screen. Rosters, Home's 2027 rosters card and the pages of pool players link to it, and searching \"draft\" opens it.",
      },
    ],
  },
  {
    version: '1.386.1',
    date:    '2026-12-16',
    changes: [
      {
        short: 'WPBL: headshots for Pichardo and Valcke',
        full:  "Olivia Pichardo and Mia Valcke, the first two players added to the 2027 draft pool, have headshots on their player pages, in search and wherever else their names appear, on the same light gray as the other headshots since they have no team yet.",
      },
    ],
  },
  {
    version: '1.386.0',
    date:    '2026-12-16',
    changes: [
      {
        short: 'WPBL: national team stats on player pages',
        full:  "Twenty WPBL players' pages now have the National team table the draft pool pages got yesterday: their Pan American championships, the 2026 Qualifying Series, the Asia Cups and the European championships, beside their World Cups. Samaria Benítez's has both of Mexico's Pan American championships, at the plate and on the mound.",
      },
    ],
  },
  {
    version: '1.385.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'WPBL: national team stats on draft pool pages',
        full:  "A draft pool player's page now has a National team table beside the World Cup one, for the regional women's events: the Americas qualifiers and Pan American championships, the Asia Cups and the European championships. Mia Valcke's shows a 5-for-5 at the 2026 Qualifying Series.",
      },
    ],
  },
  {
    version: '1.384.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'WPBL: pages for the new draft pool players',
        full:  "Each player the league adds to the 2027 draft pool has a player page, with their Women's Baseball World Cup stats when they played in one. Olivia Pichardo and Mia Valcke are the first two. They are listed under New on the Rosters page's Draft pool card, and search finds them. A player added later gets a page within minutes of the league's post.",
      },
    ],
  },
  {
    version: '1.383.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Scouting hub: notes',
        full:  "Members can write notes on any player in the scouting hub. Every member sees them in the player's page, with who wrote each and when. A note's author, or the owner, can delete it. A note written on a Japanese player who is later matched to a hub player moves with the match.",
      },
    ],
  },
  {
    version: '1.382.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Scouting hub: Matches',
        full:  "Members with matcher access get a Matches view on the scouting hub: for each player the hub knows by a romanized name, the Japanese players born the same day or year, with their teams and numbers. Match one, or choose None of these, and the hub shows one player with every line at once. Undo and Reopen take an answer back. The owner gives matcher access per member in the admin panel.",
      },
    ],
  },
  {
    version: '1.381.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Scouting hub: Japan',
        full:  "The scouting hub adds Japan: the 2026 All-Japan Women's Championship, the 2025 and 2026 All-Japan Women's Adult Team Championships, and the 2025 and 2026 Premier Venus League. That is 1,008 more players, with names in kanji and full birthdays, so ages are exact. Japanese names are never cut short.",
      },
    ],
  },
  {
    version: '1.380.1',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Percentiles no longer vanish when signed out',
        full:  "After the tracked figures were recomputed, a signed-out reader could get a player's old figures from the site's cache alongside news of the update, and the Percentiles panel hid itself as out of date. The page now checks with the database before hiding it. The same goes for the Players table's Tracked view, pitch-type search and xBA on the play-by-play, and the Stats boards no longer fall back to a slower read for the same reason.",
      },
    ],
  },
  {
    version: '1.380.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Scouting hub: Asian, Americas, European and Venezuelan events',
        full:  "The scouting hub adds 16 more WBSC events: the 2023 and 2025 Asian Cups and the 2025 qualifier, the 2022 Americas qualifier, the 2025 Pan American championship and the 2026 qualifying series, the 2022 and 2025 European championships, and Venezuela's league, national championships, national games and youth championship from 2022 to 2026. That is 975 more players, each event a source in the filter. Players already in the hub keep one page with every event, and ages come from each event's roster where the WPBL has none.",
      },
    ],
  },
  {
    version: '1.379.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Fastball labels checked against each pitcher\'s own pitches',
        full:  "A pitch TrackMan called a fastball that came in 3+ mph under the pitcher's usual fastball and moved more like one of that pitcher's own changeups, sliders or curveballs now counts as an unknown pitch. This catches changeups that break arm side like a sinker, which the glove-side test missed.",
      },
    ],
  },
  {
    version: '1.378.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Max velocity on player percentiles',
        full:  "A pitcher's percentile panel now ranks max velocity beside fastball velocity.",
      },
      {
        short: 'Fastball labels checked against movement',
        full:  'A pitch TrackMan called a fastball that broke well to the glove side, 2+ mph under the pitcher\'s usual fastball, now counts as an unknown pitch, and an unlabeled pitch at the fastball\'s speed and movement counts as a fastball. Fastball velocity, pitch mix and every fastball figure use the checked labels.',
      },
    ],
  },
  {
    version: '1.377.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Scouting hub for members',
        full:  "A private page at /scouting with the stats of every player off a 2027 WPBL roster: WPBL 2026 and every Women's Baseball World Cup since 2004, in one table of hitters or pitchers with search, filters, sorting and a CSV export, and a page per player with every line. Members only, and every read is logged.",
      },
    ],
  },
  {
    version: '1.376.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Player percentiles: share as an image',
        full:  "The share button beside a player's percentiles makes a picture of them, in the reader's light or dark theme: the player's photo, team, position, season line and every percentile, with sportydolphin.fun at the foot. It is 1080 by 1350, the shape Instagram and X show whole. On a phone, Share opens the share sheet with the picture and a link to the player; elsewhere it copies or saves. During a season the picture says the date it runs through.",
      },
    ],
  },
  {
    version: '1.375.1',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Swiping to and from Stats no longer jumps',
        full:  "On a phone with the full stats table, swiping to Stats showed the table a few rows tall with the footer under it, and it grew once the swipe landed. Swiping away from Stats showed the next tab without its footer, which appeared after. Each tab now shows mid-swipe exactly what it shows once it lands, in WPBL and MLB.",
      },
    ],
  },
  {
    version: '1.375.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'Player percentiles: credit footer',
        full:  "The percentile panel on a player page ends in a footer with the site's mark, the player's name, the season and sportydolphin.fun, so a screenshot of it says whose it is. A pitcher's panel has a Pitching row like a hitter's Value and Hitting, and the faded-bar key sits beside the info button when a bar is faded.",
      },
    ],
  },
  {
    version: '1.374.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'WPBL search: pitch types',
        full:  "The search box answers each pitcher's pitch types from the Tracked board's pitch-type table: a pitcher's arsenal (\"Sato arsenal\"), one pitch (\"Sato slider spin\", \"Sato curveball\") and the league's best of a type by velocity, spin, break, usage, Whiff% or xWhiff% (\"fastest curveball\", \"best slider\", \"changeup whiff rate\").",
      },
    ],
  },
  {
    version: '1.373.0',
    date:    '2026-12-15',
    changes: [
      {
        short: 'WPBL search: tracked records from the pitcher\'s side',
        full:  "The search box answers the hardest-hit and longest balls a pitcher or a team allowed (\"hardest hit ball off Sato\", \"longest home run allowed by the Hunters\"), the hardest-hit home runs, and max exit velocity and max velocity leaders with one row a player. Each ball opens its play in Game Center.",
      },
    ],
  },
  {
    version: '1.372.0',
    date:    '2026-12-14',
    changes: [
      {
        short: 'WPBL search: every tracked stat',
        full:  "The search box answers every TrackMan figure on the Tracked view and the player percentiles: xwOBA, xBA, xSLG and xERA, barrel%, sweet-spot%, chase%, Z-contact%, zone%, xWhiff%, extension, the run values, catch%, pop time and exchange. Ask for leaders (\"xwoba leaders\", \"lowest xera\"), a player (\"Sato extension\") or a team (\"Hunters xwoba\"). \"Against\" or \"pitchers\" asks for the pitching side, and \"lowest\", \"highest\" and \"worst\" pick the end of the list.",
      },
    ],
  },
  {
    version: '1.371.0',
    date:    '2026-12-14',
    changes: [
      {
        short: 'WPBL 2027 rosters: the draft pool',
        full:  "The 31 returning players in the league's 2027 draft pool, by position as the league lists them, with 2026 playing time and a link to the league's post. Maria José Valenzuela and Keira Izumi, left out of the pool, read \"Not in draft pool\" here, on their player pages and in the Stats board's 2027 filter. The team cards no longer list players their teams did not keep.",
      },
    ],
  },
  {
    version: '1.370.1',
    date:    '2026-12-14',
    changes: [
      {
        short: 'Dropped foul balls are no longer plate appearances',
        full:  "A dropped foul ball counted as a plate appearance and an at-bat of its own in Find, a batter's splits and the run values built on them. Game Center's play-by-play also lost a word from 146 plays: \"Failed\" from every failed pickoff attempt, \"Dropped\" from every dropped foul ball, and the runner's name from four extra-inning runners.",
      },
      {
        short: "Catcher's interference is not an at-bat",
        full:  "The season's one catcher's interference counts as a plate appearance and not an at-bat, in Find and batter vs pitcher alike. A sacrifice bunt no longer counts as an at-bat in Find's line over a list of plate appearances.",
      },
    ],
  },
  {
    version: '1.370.0',
    date:    '2026-12-14',
    changes: [
      {
        short: 'Player pages: percentiles first',
        full:  "On a WPBL player's page the percentiles now sit right under the season line, narrower on a desktop, with Poor, Average and Great on the first group's row and Average over the middle tick. Quality of contact drops exit velocity and hard-hit where the percentiles show them, Pitch locations is an open section like the rest of the page, and the Hit locations source moves into its info dot.",
      },
    ],
  },
  {
    version: '1.369.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Player pages: no Pitch mix',
        full:  "A WPBL player's page drops the Pitch mix block of pitch outcomes under the percentiles. Whiff%, Zone% and Chase% in the percentiles already cover it, and a pitcher's pitch types are in Pitch locations, where a search for a pitch mix now lands.",
      },
    ],
  },
  {
    version: '1.368.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Player pages: percentiles',
        full:  "A WPBL player's page ranks each tracked stat against the league on a blue-to-red scale, with the percentile in a circle and the figure beside it: Value and Hitting for a hitter (Fielding for a catcher), Pitching for a pitcher. A stat the player hasn't qualified for shows a faded bar to where the figure would rank, with no percentile. It adds batting run value, xBA, xSLG, Barrel%, Whiff% and K% for hitters, and xERA, xBA, extension, Whiff%, K% and BB% for pitchers. It replaces the Tracked strip.",
      },
      {
        short: 'Pitch mix: bars from the league',
        full:  "A player's Pitch mix draws each outcome as a bar from the league's share, right for more and left for less, red where that is better and blue where it is worse. Whiff reads Swinging strike.",
      },
      {
        short: 'Pitch locations: no colored edge',
        full:  "The Pitch locations block on a pitcher's page drops the team-colored stripe down its left edge.",
      },
    ],
  },
  {
    version: '1.367.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Play-by-play: xBA on every tracked ball',
        full:  "A WPBL game's play-by-play shows each tracked ball in play's xBA beside its exit speed, launch angle and distance, the same figure the Tracked board prices it at.",
      },
      {
        short: 'Recap: hardest-hit and unluckiest outs',
        full:  "A tracked WPBL game's recap names its hardest-hit out and its unluckiest out, the out with the highest xBA.",
      },
      {
        short: 'Search: longest home run',
        full:  'The WPBL search box answers "longest home run" for the league, a team or a player, in the regular season or the playoffs, and opens the play. "Longest ball" still means any fair ball.',
      },
    ],
  },
  {
    version: '1.366.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Stats: a Tracked view for Teams',
        full:  "WPBL Stats Teams gets the Tracked view on Hitting and Pitching: each team's EV, Max EV, Hard-hit%, xBA, xSLG, xwOBA, Chase% and Z-Contact% at the plate, and FB Velo, Max Velo, Spin, xWhiff%, Zone%, Chase% and xBA, xSLG and xwOBA against on the mound.",
      },
      {
        short: 'Search: TrackMan answers',
        full:  "The WPBL search box answers TrackMan questions: fastest pitch, hardest-hit ball and longest ball, for the league, a team or a player, and exit velocity, hard-hit rate, fastball velocity and spin rate leaders, with a team's or a player's own figure and rank.",
      },
    ],
  },
  {
    version: '1.365.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Stats: a Tracked view for Fielding',
        full:  "WPBL Stats Fielding gets a Tracked view from TrackMan. Outfielders: Chances, Catch% and xCatch% (the share the average outfielder catches, from where each ball landed and how long it hung), unranked. Catchers: Throws, Pop and Exch on steals of second, ranked from 5 throws.",
      },
    ],
  },
  {
    version: '1.364.1',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Stats: the Tracked view stays filled',
        full:  'The Players table’s Tracked view no longer shows "No qualified players" for hours at a time between updates.',
      },
    ],
  },
  {
    version: '1.364.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Stats: shorter Sort and Filters sheets',
        full:  "On a phone, the WPBL Stats Sort sheet puts Best first and Worst first at the top and groups the stats by view (Standard, Advanced and the rest), with the view on screen open and the others folded. The Filters sheet leads with Qualified and Everyone and lays every choice out two to a row, about half its old height. Each filter that is on shows as a chip above the board, and a tap on the chip clears it. Sort and Filters each open their own sheet.",
      },
    ],
  },
  {
    version: '1.363.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Stats: more columns on a phone',
        full:  "On a phone, the WPBL Stats Players and Teams tables run edge to edge, with narrower stat columns and row rules only, so about five columns show beside the sorted one instead of three. Hitting's Standard view leads with PA, R and H there, with G and AB at the end. Names get a little more room and shorten less often.",
      },
    ],
  },
  {
    version: '1.362.0',
    date:    '2026-12-13',
    changes: [
      {
        short: 'Stats: view and filters at the top',
        full:  "On a phone, the WPBL Stats boards keep every control above the board: the side of the game on its own row, then a View menu (Ranked list, Standard, Advanced and the rest), Sort and Filters. The view switch and the Full table button at the bottom of the board are gone. On a desktop, the column sets are tabs on the table itself, and the season slice, team, position and 2027 roster filters are menus on every board.",
      },
    ],
  },
  {
    version: '1.361.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Tracked board: Pitch types table',
        full:  "The WPBL Tracked board's pitching side has a Pitch types table: one row per pitcher and pitch type with pitches, usage, velocity, spin, horizontal and vertical break, xWhiff% and Whiff%, sortable by any column. It replaces the one-type-at-a-time velocity and expected whiff rate cards. The per-player lists (average fastball velocity, spin, exit velocity, hard-hit rate, xwOBA and plate discipline) are gone from the board; those figures are in the Players table's Tracked view. Fastest pitches, hardest-hit and longest balls, wOBA minus xwOBA and the xBA lists stay.",
      },
    ],
  },
  {
    version: '1.360.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Players: Tracked view',
        full:  "The WPBL Players table has a Tracked view on Hitting and Pitching, beside Win Prob. Hitting: BIP, EV, Max EV, Hard-hit%, xBA, xSLG, xwOBA, Chase% and Z-Contact%. Pitching: tracked pitches, FB Velo, Max Velo, Spin, xWhiff%, Zone%, Chase%, xBA, xSLG and xwOBA. Qualified follows the sorted column's own minimum, such as 30 balls in play for EV, not the PA or innings bar. One season at a time: the view is off for All seasons and the last-games cuts.",
      },
    ],
  },
  {
    version: '1.359.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Umpires: one table, graded on location',
        full:  "The WPBL Umpires board is one table per umpire: Correct%, strikes outside and balls inside, and Above, now called strikes against what the other umpires called on pitches in the same place rather than in the same count. The count-based table is gone, along with its K%, BB% and R/G. By team and a game's umpire rows use the same figures.",
      },
    ],
  },
  {
    version: '1.358.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Player pages: Tracked percentiles and pitch types',
        full:  "New on WPBL player pages: Tracked, with each hitter's exit velocity, hard-hit%, xwOBA, Chase% and Z-Contact%, and each pitcher's fastball velocity, spin, xwOBA against, Zone%, Chase% and expected whiff rate, each with its percentile among the players past the Tracked board's minimum. Below the minimum, the figure and its sample. Hitters also get their season by pitch type: fastballs, breaking balls and offspeed.",
      },
    ],
  },
  {
    version: '1.357.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Tracked: expected whiff rate',
        full:  "New on the Tracked board's Pitching side: expected whiff rate by pitch type. Each pitch is graded by how often the league missed pitches with the same velocity, spin, break and extension, wherever it was thrown. Shown beside each pitcher's actual whiffs on swings.",
      },
    ],
  },
  {
    version: '1.356.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Tracked: plate discipline',
        full:  "The Tracked board reads where each pitch crossed the plate against the batter's own strike zone. New on Hitting: Chase% and Z-Contact%. On Pitching: Zone% and Chase%. Intentional balls are left out of Zone% and Chase% here and on the pitch explorer.",
      },
    ],
  },
  {
    version: '1.355.0',
    date:    '2026-12-12',
    changes: [
      {
        short: 'Tracked: expected stats',
        full:  "The Tracked board prices every tracked ball in play by its exit velocity and launch angle, from the league's own balls hit like it. New on Hitting: xwOBA, wOBA − xwOBA, the highest-xBA outs and the lowest-xBA hits. On Pitching: xwOBA against and wOBA − xwOBA against.",
      },
    ],
  },
  {
    version: '1.354.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Tracked: playoffs',
        full:  'The Tracked board takes the Regular season, Playoffs and Both filter. The radar covered all 10 playoff games of 2026.',
      },
    ],
  },
  {
    version: '1.353.0',
    date:    '2026-12-11',
    changes: [
      {
        short: "Each batter's own strike zone",
        full:  "Pitch location charts draw each batter's own strike zone, from the knee to midway up the torso by their height, as the umpire board grades calls. On a pitcher's chart every pitch is placed relative to the zone of the batter it was thrown to; on a game's at-bat, the box is that batter's.",
      },
    ],
  },
  {
    version: '1.352.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Pitch locations on a desktop',
        full:  "On a desktop, a pitcher's pitch locations take the full width, with the zone beside the movement and the pitch types beside their results, and K% vs BB% follows.",
      },
    ],
  },
  {
    version: '1.351.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Player tables on a phone',
        full:  "A player's season, game log and splits tables have room between their figures on a phone, and the columns that do not fit sit behind \"Show more columns\" instead of squeezing in.",
      },
      {
        short: 'Video after the stats',
        full:  "A player's clips and videos are one Video section after the stats, so the game log, matchups and splits read together.",
      },
      {
        short: 'League row',
        full:  "The row under a player's season line is labeled League.",
      },
    ],
  },
  {
    version: '1.350.1',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Pitch popup contrast',
        full:  "In the play-by-play, each at-bat's pitch popup sits on a solid dark panel with lighter call colors and dark numbers on the zone's dots, and the pitch letters beside each play read clearly in both themes.",
      },
    ],
  },
  {
    version: '1.350.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Play-by-play in plain words',
        full:  "Plays read as plain sentences: fielders by position (\"grounded out to third\"), runners who scored listed together, \"sacrifice fly\" and \"ground-rule double\" in the sentence, grand slams and walk-offs named, RBI left to the box score, and unearned runs noted once per play.",
      },
    ],
  },
  ...v1_300,
]
