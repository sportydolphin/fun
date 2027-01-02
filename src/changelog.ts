// The site changelog, newest first. Split out of ./version.ts so it stays out of the entry
// chunk. See the note there. Loaded on demand when the "What's New" dialog opens.
// Only the newest releases live here; older ones are archived under ./changelog/ by minor-version
// range and appended below, so a new entry is a small edit at the top of a small file. When this
// list passes 1.449.x, move 1.400 to 1.449 into its own archive file the same way.
//
// ONLY THE NEWEST ARCHIVE COMES WITH THE DIALOG. The dialog opens on five days, and this file
// alone cannot fill them, so 1.350 to 1.399 rides along; the older archives (about 230 KB and up
// of prose, most of the dialog's chunk) load when a reader asks for earlier updates. Until
// Oct 15, 2026 every archive was a static import here, and the dialog's chunk was 80 KB gzipped.
import type { ChangelogEntry } from './version'
import { ENTRIES as v1_350 } from './changelog/v1.350-1.399'

/** Every release older than CHANGELOG holds, newest first. */
export async function loadOlderChangelog(): Promise<ChangelogEntry[]> {
  const [v1_300, v1_250, v1_200, v1_150, v1_100, v1_050, v1_000] = await Promise.all([
    import('./changelog/v1.300-1.349'),
    import('./changelog/v1.250-1.299'),
    import('./changelog/v1.200-1.249'),
    import('./changelog/v1.150-1.199'),
    import('./changelog/v1.100-1.149'),
    import('./changelog/v1.050-1.099'),
    import('./changelog/v1.000-1.049'),
  ])
  return [...v1_300.ENTRIES, ...v1_250.ENTRIES, ...v1_200.ENTRIES, ...v1_150.ENTRIES, ...v1_100.ENTRIES, ...v1_050.ENTRIES, ...v1_000.ENTRIES]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.431.1',
    date:    '2027-01-02',
    changes: [
      {
        short: 'WPBL standings: ties between three or more teams',
        full:  'Three or more teams level on winning percentage are ordered by their combined record against each other, then run differential. Two teams are still ordered by head-to-head record. Clinched seeds account for both, and for teams that play different numbers of games.',
      },
    ],
  },
  {
    version: '1.431.0',
    date:    '2026-12-30',
    changes: [
      {
        short: 'WPBL pitcher pages: every tracked pitch, with its speed and spin',
        full:  'A pitcher\'s page has a Pitch by pitch table: the count, pitch type, speed, spin rate and result of each tracked pitch, grouped by at-bat. It filters by pitch type and balls in play, and sorts by speed, spin or exit velocity.',
      },
      {
        short: 'WPBL batter pages: All pitches grouped by at-bat, with the count',
        full:  'All pitches in a batter\'s Pitch by pitch table is grouped by at-bat, in the order thrown. Each pitch has its count and its type\'s color. Exit velocity is on In play.',
      },
    ],
  },
  {
    version: '1.430.0',
    date:    '2026-12-30',
    changes: [
      {
        short: 'WPBL Stats: league averages on Leaders, Tracked and Win Prob',
        full:  'Leaders has a League avg line under each rate, and the Tracked and Win Prob tables have their league figures. A stat with no league average, such as Max EV or Tempo, is blank.',
      },
      {
        short: 'WPBL Batter vs Pitcher: +H against the whole league\'s average',
        full:  '+H was measured against .353, the average of only the matchups with three or more plate appearances. It is now .342, from every at-bat. The edge boards\' order changes with it.',
      },
      {
        short: 'WPBL Fielding: SBA is now SB',
        full:  'Steals allowed read SB on the Fielding table, player pages and Find.',
      },
      {
        short: 'WPBL Stats: pinned table header',
        full:  'Rows no longer show through the pinned header while scrolling.',
      },
    ],
  },
  {
    version: '1.428.0',
    date:    '2026-12-29',
    changes: [
      {
        short: 'WPBL player pages: the speed of every tracked pitch and ball in play',
        full:  'A batter\'s page has a Pitch by pitch table under Hit locations: the date, pitcher, pitch speed, exit velocity, pitch type and result of each tracked pitch. It opens on balls in play, and All pitches adds takes, whiffs and fouls. The date and both speeds sort.',
      },
    ],
  },
  {
    version: '1.427.0',
    date:    '2026-12-28',
    changes: [
      {
        short: 'WPBL Scores: subscribe to a schedule in your calendar',
        full:  'Calendar, on Scores and on a team\'s full schedule, adds the league\'s or one team\'s games to Apple Calendar, Google Calendar or Outlook, or copies the link. On a phone, Google Calendar and Outlook send the link to a computer, the only place they add it. New and moved games update by themselves, including the 2027 schedule once the league publishes it.',
      },
    ],
  },
  {
    version: '1.426.0',
    date:    '2026-12-28',
    changes: [
      {
        short: 'Search: answers hold their order',
        full:  'A search row answered "Never" no longer moves down the list and back up. A player record, such as "most hr in a game by Jaida Lee", stays first when its answer is "Never".',
      },
      {
        short: 'Search: vs LHP and vs LHB for two-way players',
        full:  'A two-way player "vs LHP" answers with their batting line, and "vs LHB" with their pitching line. "Most hits in any games played" answers with the most hits in a game.',
      },
    ],
  },
  {
    version: '1.425.0',
    date:    '2026-12-27',
    changes: [
      {
        short: 'Small team logos and player photos',
        full:  'Thinner rings on small team logos and player photos, and a larger Boston Hunters logo at small sizes.',
      },
    ],
  },
  {
    version: '1.424.0',
    date:    '2026-12-27',
    changes: [
      {
        short: 'Search: 2027 roster status and team moves',
        full:  'WPBL search answers "is Whitmore re-signed", "where is Whitmore playing in 2027", "who did the Hunters keep", "who got traded" and "Hunters needs".',
      },
      {
        short: 'Search: draft picks by round, team and year, and the pool by position',
        full:  '"Round 1 picks", "Hunters 2026 draft picks", "2026 draft" and "draft pool catchers" list the players. A 2026 pick is listed under the team that made it. 2027 picks lead once the first is made.',
      },
    ],
  },
  {
    version: '1.423.0',
    date:    '2026-12-27',
    changes: [
      {
        short: 'Four more players a day on WPBL Home',
        full:  'Player Spotlight on WPBL Home names four more players under the player of the day, new each day (eight on a desktop until January 1), each linked to their page. On a desktop the card no longer lists hometown, birth date and draft pick, which are on the player page.',
      },
      {
        short: 'WPBL Home order from January 1',
        full:  'When the 2026 WPBL Awards card leaves Home on January 1, Player Spotlight moves up beside the 2027 Rosters, and Search follows with six answers on a desktop.',
      },
    ],
  },
  {
    version: '1.422.0',
    date:    '2026-12-27',
    changes: [
      {
        short: 'Draft start alert on WPBL Home and Rosters',
        full:  'The notification for the start of the 2027 WPBL Draft can be turned on from the Rosters card on Home and from the Rosters page, as well as the Draft page.',
      },
      {
        short: 'Stats, team and league pages hold still while they load',
        full:  'WPBL Stats boards on a phone, team pages and About the League no longer move the page as their numbers arrive.',
      },
      {
        short: 'Pages open on iPhones older than iOS 16.4',
        full:  'WPBL and MLB pages open on iPhones and iPads older than iOS 16.4, where some ended on an error screen. Search still needs a newer version.',
      },
      {
        short: 'Link previews name the page',
        full:  'A shared link to a WPBL or MLB tab or team page shows that page\'s own title and description.',
      },
    ],
  },
  {
    version: '1.421.1',
    date:    '2026-12-27',
    changes: [
      {
        short: 'Faster first load on a slow connection',
        full:  'WPBL Home and team pages show about a second sooner on a slow phone connection. Pages load about a third as many files, which also lets Google read team, player and game pages.',
      },
    ],
  },
  {
    version: '1.421.0',
    date:    '2026-12-26',
    changes: [
      {
        short: 'WPBL player pages: links to social accounts',
        full:  'WPBL player pages link to the player\'s Instagram, X, TikTok and YouTube accounts at the top, and to the league page, Baseball-Reference Bullpen page and Wikipedia article in Bio, where there is one.',
      },
      {
        short: 'WPBL player pages: Bio section, shorter top on a phone',
        full:  'Bio, under the stats, has the hometown, bats and throws, 2026 draft pick and listed position. On a phone, the top of the page has the number, position, height, age, hometown and 2027 status.',
      },
    ],
  },
  {
    version: '1.420.0',
    date:    '2026-12-25',
    changes: [
      {
        short: 'WPBL Draft: picks first during the draft',
        full:  'While the WPBL Draft is live, the picks are above the rosters and the draft pool. On a phone, a finished round stays in the list until the next round has a pick.',
      },
    ],
  },
  {
    version: '1.419.0',
    date:    '2026-12-24',
    changes: [
      {
        short: 'WPBL: Firebells and Hunters logos in color',
        full:  'The bell in the San Francisco Firebells logo is red, as in the team\'s own color logo. The S and F are white. The Boston Hunters logo is cream with an orange outline. The Queens, Heights and Firebells logos are larger in their badges.',
      },
    ],
  },
  {
    version: '1.418.0',
    date:    '2026-12-24',
    changes: [
      {
        short: 'WPBL draft: start notification',
        full:  'One notification when the 2027 draft starts. Turn it on from the draft page, or under Draft start in Settings.',
      },
    ],
  },
  {
    version: '1.417.0',
    date:    '2026-12-24',
    changes: [
      {
        short: 'WPBL player pages: percentiles beside their charts',
        full:  'On a desktop, a hitter\'s percentiles sit beside Hit locations and a pitcher\'s beside pitch types and movement. Vs pitchers, RBI and Quality of contact sit beside Strike zone, and Vs batters beside K% vs BB%, so the page is shorter.',
      },
    ],
  },
  {
    version: '1.416.0',
    date:    '2026-12-24',
    changes: [
      {
        short: 'WPBL games: pitch locations',
        full:  'Pitch Data on a finished game charts where each pitcher\'s pitches crossed the plate, colored by call, and lists one at-bat pitch by pitch with type and speed. It takes the place of the last 24 pitches, which stay on a live game.',
      },
    ],
  },
  {
    version: '1.415.0',
    date:    '2026-12-24',
    changes: [
      {
        short: 'WPBL Scores: team, month and playoff filters',
        full:  'The Scores page can show one team, one month, or only the regular season or the playoffs. The address keeps the choice, so a link opens the same list.',
      },
    ],
  },
  {
    version: '1.413.0',
    date:    '2026-12-23',
    changes: [
      {
        short: 'WPBL draft: live picks',
        full:  'During the 2027 draft the draft page updates on its own, about every 15 seconds, with each pick and the team on the clock.',
      },
    ],
  },
  {
    version: '1.412.1',
    date:    '2026-12-23',
    changes: [
      {
        short: 'WPBL draft: new players keep their pick',
        full:  'A new player picked in the 2027 draft shows the team, round and pick on their page, and their name links to it from the 2027 rosters page and Transactions.',
      },
    ],
  },
  {
    version: '1.412.0',
    date:    '2026-12-22',
    changes: [
      {
        short: 'WPBL draft: order and dates',
        full:  'The draft page opens with the order, the number of rounds and the dates the league has published.',
      },
      {
        short: 'WPBL draft: rosters by position',
        full:  'Each team\'s open roster spots, picks held and players by position, on the draft page and the 2027 rosters page, with the fewest at each position outlined. On the draft page a Pool column counts the players available and filters the pool. A player counts at every position they fill.',
      },
      {
        short: 'WPBL draft pool: photos, stats, sorting, position and team filters',
        full:  'Every player has a photo and their 2026 numbers in columns, pitching or hitting by position, with fastball, spin, whiff rate and exit velocity where there are enough tracked pitches or balls in play. Averages from under 20 PA or 5 IP are gray and sort last. New players are listed first, with their national-team events combined.',
      },
      {
        short: '2026 draft: team filter',
        full:  'The 2026 draft page can show one team\'s picks.',
      },
      {
        short: 'WPBL draft picks: photo and position on a made pick',
        full:  'A pick on the 40-pick board shows the player\'s photo, number and position once it is made.',
      },
    ],
  },
  {
    version: '1.411.0',
    date:    '2026-12-22',
    changes: [
      {
        short: 'WPBL pages: one width on a desktop',
        full:  'Every page starts at the same left edge, so the title stays put between tabs. Standings and the season page have the table beside Standings by Date, Teams has Team Profiles beside Head to Head, and Batter vs Pitcher has its definitions beside the table.',
      },
      {
        short: 'WPBL pages: one card and one set of controls',
        full:  'Cards share one color, outline and corner. Watch and Photos have tabs, Reading has Writer and Team menus, Batter vs Pitcher has a Team menu, and the players page has a Sort menu. Runs by Inning has Regular, Playoffs and Both.',
      },
      {
        short: 'Fixed: the font on Home, player and game pages',
        full:  'Those pages could open in the system font instead of Inter. A player or game opened from a link now has Teams or Scores lit in the menu, not Home.',
      },
    ],
  },
  {
    version: '1.410.0',
    date:    '2026-12-22',
    changes: [
      {
        short: 'WPBL play-by-play: fielders and ball type',
        full:  "In a finished game, a groundout names every fielder (\"grounded out, shortstop to first\") and a hit names its type (\"singled to left on a line drive\"). Both come from RetroWPBL. Fixed: 38 plays with a foul tip showed the pitch letters in the sentence and no count.",
      },
    ],
  },
  {
    version: '1.409.0',
    date:    '2026-12-22',
    changes: [
      {
        short: 'WPBL player pages: counts in the Strike zone chart',
        full:  "Each zone shows the hitter's actual rate with its count, like 75% over 3/4. Exit velocity shows the average over balls in play. The colors are still the smoothed comparison with the league.",
      },
    ],
  },
  {
    version: '1.408.0',
    date:    '2026-12-21',
    changes: [
      {
        short: 'WPBL search: pitch stats by team',
        full:  "Whiff, contact, swing and other pitch rates take a team: \"highest whiff rate Firebells\", \"Hunters contact rate\", \"best team whiff rate\". So do fastest pitch, highest exit velo and pop time.",
      },
      {
        short: 'WPBL search: Pitch explorer and percentiles',
        full:  "\"Pitch location\" and \"heat map\" find the Pitch explorer. A player's name with \"percentiles\" or \"pitch location\" opens that part of the page. \"Most efficient pitcher\" ranks pitches per inning, and a name with \"pitching\" or \"batting\" finds the player.",
      },
    ],
  },
  {
    version: '1.407.0',
    date:    '2026-12-20',
    changes: [
      {
        short: 'WPBL team pages: WAR, run differential and DER',
        full:  "Team stats on a team page add a Value row: team WAR, run differential, Pyth W-L and DER. A player traded during the season counts for each team by playing time.",
      },
    ],
  },
  {
    version: '1.406.0',
    date:    '2026-12-20',
    changes: [
      {
        short: 'WPBL Home: Search card',
        full:  "From Jan 1, Home has a Search card beside 2027 Rosters: the search field, three stat leaders that change each day, and three example questions.",
      },
    ],
  },
  {
    version: '1.405.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL Watch: Next card',
        full:  "With Autoplay on, a finished video shows what plays next with a 5-second countdown, Play now and Cancel.",
      },
      {
        short: 'WPBL Watch: Players on game videos',
        full:  "A game's highlights, condensed game and broadcast link the winning and losing pitchers and the game's top hitters.",
      },
      {
        short: 'WPBL Watch: Place in the list',
        full:  "Up next and This game show where the video sits in the list, such as 4 of 41.",
      },
    ],
  },
  {
    version: '1.404.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL Watch: This game',
        full:  "A video's page has a This game list beside Up next: every version of the game, from highlights to the full broadcast, then its plays in order.",
      },
      {
        short: 'WPBL Watch: Next goes to the next game',
        full:  "After a game's highlights, Next and autoplay go to another game's highlights instead of the same game's condensed cut and full broadcast.",
      },
      {
        short: 'WPBL Watch: the video stays on screen on a phone',
        full:  'On a phone the video stays pinned at the top while you scroll the list under it. It scrolled away with the page.',
      },
    ],
  },
  {
    version: '1.403.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL Standings: playoffs first',
        full:  'Once the postseason starts, the playoff bracket leads the Standings page, above the regular season table under its own heading.',
      },
    ],
  },
  {
    version: '1.402.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL Standings: playoffs and seeds',
        full:  'Standings now shows the playoff bracket under the table once the postseason starts, and numbers each team by seed. When two teams share a record, an info button gives the tiebreakers.',
      },
      {
        short: 'WPBL: Expand opens the full page',
        full:  "Expanding a player or a game opened from Rosters, Scorigami or another standalone page opens its full page. A player went to Home instead, and a game opened as a side panel without the board you were on.",
      },
      {
        short: 'Search: tracked records open the play',
        full:  'A search result for one ball or one pitch, such as "lowest xba hit", "hardest-hit out" or "fastest pitch", opens the game on that play. Before, it opened on the Recap.',
      },
      {
        short: 'Search: "incl playoffs"',
        full:  'Adding "incl playoffs" (or "including the postseason") to a tracked record, a season figure or a pitch-type question counts the regular season and the playoffs together. Before, it read as the playoffs alone and found nobody.',
      },
      {
        short: 'WPBL players: Strike zone beside Hit locations',
        full:  "On a player's full page the Strike zone chart sits beside Hit locations, with Quality of contact under the spray chart. In the side panel and on a phone the chart and its key are centered.",
      },
    ],
  },
  {
    version: '1.401.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL: Strike zone chart on player pages',
        full:  "A hitter's player page has a Strike zone chart: Hard-hit%, exit velocity or Swing% across the plate, against the league for batters on the same side or against the hitter's own average. Each spot is pulled toward the league where the hitter saw few pitches, and faded there. Shown for hitters with 26 balls in play or 150 pitches from one side.",
      },
    ],
  },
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
  ...v1_350,
]
