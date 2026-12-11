// The site changelog, newest first. Split out of ./version.ts so it stays out of the entry
// chunk. See the note there. Loaded on demand when the "What's New" dialog opens.
// Only the newest releases live here; older ones are archived under ./changelog/ by minor-version
// range and appended below, so a new entry is a small edit at the top of a small file. When this
// list passes 1.349.x, move 1.300 to 1.349 into its own archive file the same way.
//
// ONLY THE NEWEST ARCHIVE COMES WITH THE DIALOG. The dialog opens on five days, and this file
// alone cannot fill them, so 1.250 to 1.299 rides along; the older archives (about 230 KB and up
// of prose, most of the dialog's chunk) load when a reader asks for earlier updates. Until
// Oct 15, 2026 every archive was a static import here, and the dialog's chunk was 80 KB gzipped.
import type { ChangelogEntry } from './version'
import { ENTRIES as v1_250 } from './changelog/v1.250-1.299'

/** Every release older than CHANGELOG holds, newest first. */
export async function loadOlderChangelog(): Promise<ChangelogEntry[]> {
  const [v1_200, v1_150, v1_100, v1_050, v1_000] = await Promise.all([
    import('./changelog/v1.200-1.249'),
    import('./changelog/v1.150-1.199'),
    import('./changelog/v1.100-1.149'),
    import('./changelog/v1.050-1.099'),
    import('./changelog/v1.000-1.049'),
  ])
  return [...v1_200.ENTRIES, ...v1_150.ENTRIES, ...v1_100.ENTRIES, ...v1_050.ENTRIES, ...v1_000.ENTRIES]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.349.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Umpire calls by location',
        full:  "The Umpires board grades each plate umpire's balls and called strikes against the batter's own strike zone, sized to the batter's height, with strikes outside the zone split into wide, high and low.",
      },
      {
        short: 'Calls on the game page',
        full:  "A final's game info shows how many of the plate umpire's calls were correct, and search answers \"most accurate umpire\" and \"missed calls\".",
      },
    ],
  },
  {
    version: '1.348.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Player heights',
        full:  "A WPBL player's page shows the player's height where a roster lists one, for 35 players so far.",
      },
      {
        short: 'Player facts in a grid',
        full:  "On a wide screen a WPBL player's height and age sit with the hometown and draft as labeled facts, in a grid of up to three columns, so the name and position keep their room.",
      },
    ],
  },
  {
    version: '1.347.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Results by pitch type',
        full:  "A pitcher's page shows what each pitch type did: whiff rate, at-bats, batting average and slugging against, and strikeouts, from every tracked pitch tied to its play.",
      },
      {
        short: 'Batted-ball results',
        full:  "The Tracking board's hardest-hit and longest batted balls name each play's result, such as Flyout, Double play or Home run, in place of the radar's line drive or fly ball.",
      },
    ],
  },
  {
    version: '1.346.2',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Stat labels',
        full:  'More WPBL boards are named for what they rank: Pitches per plate appearance, Lowest putaway rate and Run value on takes and swings. A game\'s pitch data shows Fastest pitch and Max speed, and the stat picker names rate stats as shares, such as Share of swings missed.',
      },
    ],
  },
  {
    version: '1.346.1',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Tracking board labels',
        full:  'The Tracking board names each list by what it ranks: Fastest pitches, Average fastball velocity, Highest average spin rate, Average velocity by pitch type and Longest batted balls. The league-best tiles above the lists are gone, since each repeated the top of a list.',
      },
    ],
  },
  {
    version: '1.346.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Pitch tracking in the play-by-play',
        full:  "Every pitch in a tracked game's play-by-play carries its type and speed, and an at-bat's pitches are plotted over the strike zone, numbered in order. A ball in play shows its exit velocity, launch angle and distance under the play.",
      },
    ],
  },
  {
    version: '1.345.0',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Quality of contact on batter pages',
        full:  "A batter's page sets average exit velocity, hard-hit rate, launch angle and mix of ground balls, line drives, fly balls and popups against the league's, from the radar's fair balls. Hit locations gains a Radar view of where each tracked ball landed, and the OBP vs SLG chart leaves the batter's page.",
      },
      {
        short: 'Pitch movement on pitcher pages',
        full:  "A pitcher's page plots each pitch by its sideways and up-and-down movement, with gravity's drop taken out, so each pitch type shows as its own cluster. Pitches the radar left without a type take the type of the same pitcher's most similar typed pitches, marked as estimated.",
      },
      {
        short: 'Tracking: hard-hit rate and pitch types',
        full:  "The Tracking board ranks batters by hard-hit rate, the share of fair balls hit 85 mph or harder, and compares every pitcher's fastballs, sliders, curveballs and changeups by velocity, spin and break. It is now the first board under Analysis, and where the tab opens.",
      },
      {
        short: 'Tracking: foul balls left out',
        full:  "Exit velocity averages and the hardest and longest hit lists now count fair balls only. The radar reads fouls too, and a third of its readings were fouls.",
      },
    ],
  },
  {
    version: '1.344.3',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Tracking: season averages',
        full:  "The Tracking board ranks pitchers by average fastball velocity and batters by average exit velocity, each over a minimum of tracked pitches or balls in play, beside the single fastest pitches and hardest hits. Once every game is tracked, the board's coverage note is a plain line.",
      },
      {
        short: 'Pitch types on pitcher pages',
        full:  "A pitcher's page lists each pitch type with how often it was thrown, its average velocity and spin, and its sideways break toward the arm or glove side.",
      },
      {
        short: 'Pitch locations: a clearer chart',
        full:  "The pitch location chart on a pitcher's page keeps true proportions, with the strike zone at this league's height. Pitches far off the plate are counted under the chart instead of piled on its edge, pitch names are written in full, the colors can be told apart by colorblind readers, and a pitch type needs 10 pitches for its own small chart.",
      },
      {
        short: 'Pitch data: first hit, last pitches',
        full:  "On a game's Pitch Data tab the first hit shows its inning with the batter's full name under it, and a finished game's pitch list is labeled as its last pitches rather than recent ones.",
      },
    ],
  },
  {
    version: '1.344.2',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Tracking: every 2026 game',
        full:  "The league published its pitch tracking for every 2026 game, and the Tracking board now covers all 30 regular-season games instead of the first two. Two kinds of radar misreading are left out: a spin rate read at about twice its true rate, and a ball driven into the ground read as the hardest hit of the year. Most spin now needs a minimum number of tracked pitches, which grows with the games tracked.",
      },
    ],
  },
  {
    version: '1.344.1',
    date:    '2026-12-11',
    changes: [
      {
        short: 'Pitch tracking for three playoff games',
        full:  "The league sent pitch tracking for the Sep 14, 16 and 17 playoff games without the batter or pitcher, so none of those 750 pitches were counted. Each pitch is now matched to its at-bat in the play by play, using its timing and whether the ball was hit. On games where the league did name them, the match gets the batter right 99% of the time.",
      },
    ],
  },
  {
    version: '1.344.0',
    date:    '2026-12-10',
    changes: [
      {
        short: 'Tabs: tap again to go to the top',
        full:  "Tapping the tab you are on takes the page back to its top, on a phone as well as a desktop, and the logo does the same on Home. On a team page, tapping Teams returns to all four teams; with a player or game open beside the page, it closes. These taps no longer add steps to Back, and on a phone Back now closes the More sheet instead of leaving the page.",
      },
    ],
  },
  {
    version: '1.343.2',
    date:    '2026-12-10',
    changes: [
      {
        short: 'Search: a picked player or game opens sooner',
        full:  "The row lit in the search box starts loading its page before it is picked: a game's box score and win probability chart, and a player's pitches, awards and the wOBA, wRC+ and WAR on their card. On a phone a picked player's card is ready in about half the time.",
      },
    ],
  },
  {
    version: '1.343.1',
    date:    '2026-12-09',
    changes: [
      {
        short: 'Player cards: steadier while the season updates',
        full:  "Between a game going final and the hourly season totals catching up, a player card and a stat asked of search build the season from the play log. That build now shares the plate appearances the card's splits already read, and runs in shorter pieces, so the page no longer freezes for half a second while a card opens.",
      },
    ],
  },
  {
    version: '1.343.0',
    date:    '2026-12-09',
    changes: [
      {
        short: 'Search: steadier while typing',
        full:  "The search box does about a third less work per key. Each question is read once, not dozens of times a key; a hidden tab no longer builds under the open box; and the season's plate appearances behind firsts and Find answers build a few games at a time between keys, so typing no longer stalls on a phone. A player or game picked from search opens faster too.",
      },
    ],
  },
  {
    version: '1.342.0',
    date:    '2026-12-09',
    changes: [
      {
        short: 'Stats: Win Prob columns, and the season constants',
        full:  "Players has a Win Prob view on Hitting and Pitching: RE24, REW, WPA, −WPA, +WPA, pLI, WPA/LI and Clutch, sortable like any other column, for every player. They replace the Best run value, Most wins added and Best on the bases lists on Run value; BsR stays on Overall. Run value now leads with Constants: the wOBA weights and scale, runs per game, plate appearance, out and win, the FIP weights and constant, what a steal and a caught stealing are worth, the replacement level and the positional adjustments. Run value by play lists wild pitches and steals apart from plate appearances. Leaders calls wins added WPA.",
      },
    ],
  },
  {
    version: '1.341.0',
    date:    '2026-12-09',
    changes: [
      {
        short: 'Search: a picked player or game grows into its card',
        full:  "Pick a WPBL player or game in the search box and the result grows into the card it opens, with the photo and name moving into place. On a phone the row grows into the sheet, which used to rise from the bottom. On a computer the preview beside the results grows into the side panel. The motion is a little longer and easier to see. Nothing moves with reduced motion on.",
      },
    ],
  },
  {
    version: '1.340.0',
    date:    '2026-12-09',
    changes: [
      {
        short: 'Run value: steadier situations',
        full:  "The table of what each situation is worth no longer rates a runner on 3rd with nobody out above runners on 1st and 3rd with nobody out, or a runner on 1st with two out above a runner on 2nd. A situation that came up only a handful of times now also leans on the situations it leads to, and adding a runner, moving one up or taking away an out never lowers a value. Everything priced from the table moves a little, mostly walks and singles worth slightly more: run value, wins added, wOBA, wRC+, FIP and WAR. The common situations are unchanged.",
      },
    ],
  },
  {
    version: '1.339.2',
    date:    '2026-12-09',
    changes: [
      {
        short: 'Stats fixes from an audit',
        full:  "The Teams board opens on each team's record again, instead of scrolled past it to OPS. On a phone, the Plate umpires table ranks by Per G, the column it shows. Run value writes PA and BF like the other boards, dates its best games the way Bests does (Aug 9 at BOS), and shows extra bases taken as XBT, so its lines fit a phone at Large text. On Bests and Find, a stat like 6 RBI no longer breaks across two lines.",
      },
    ],
  },
  {
    version: '1.339.1',
    date:    '2026-12-08',
    changes: [
      {
        short: 'Striped tables run edge to edge',
        full:  "The shaded rows in the Umpires tables now run to the card's border, with the names lined up under the card's title. Every striped table on the site now draws its shading one way. On a phone, the first figure in a player's Splits table no longer sits apart from its column header.",
      },
    ],
  },
  {
    version: '1.339.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL search: players to compare with',
        full:  "Type a player's name and \"vs\" in the WPBL search, or pick Compare with… on a player page, and the box offers the three players closest to them on OPS, or ERA for a pitcher, each with both figures. The search's example comparisons are now two players worth weighing: Benites vs Lansdell, and Benites against Sato at bat.",
      },
    ],
  },
  {
    version: '1.338.1',
    date:    '2026-12-08',
    changes: [
      {
        short: 'Player pages: even spacing and one label style',
        full:  "On WPBL player pages every block sits the same distance apart, the photos and articles get their own break below the World Cup, and in both sections the season tables keep each figure beside its neighbors. Labels share one size, and the RBI table's names and the extra-awards chip match the type around them.",
      },
    ],
  },
  {
    version: '1.338.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL answer pages: in search results, with the top three in shared links',
        full:  "This season's league leaders in every stat, at their /wpbl/ask address, are listed for search engines, and a shared link names the top three.",
      },
    ],
  },
  {
    version: '1.337.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL Stats: WAR, CS and the rest of Overall for the playoffs',
        full:  "Playoff WAR, wins added, CS, CERA and fielding runs, priced at the regular season's rates. Both adds the two.",
      },
      {
        short: 'WPBL Stats: CS counts the way MLB counts it',
        full:  'A runner the pitcher catches stealing is a CS for the catcher too, and a steal written into a walk or strikeout now counts.',
      },
    ],
  },
  {
    version: '1.336.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL Teams: each team card names its OPS and ERA leaders',
        full:  "The cards show the team's best hitter and pitcher, its streak, the last or next game and its run differential.",
      },
      {
        short: 'WPBL Teams: team profiles as a table',
        full:  'Power, Contact, Eye, Speed, Arms and Glove for all four teams beside the league average, shaded green or red against it.',
      },
      {
        short: 'WPBL Teams: head to head spans the card',
        full:  'Team names on both sides of the grid, and a wider margin reads as a stronger color.',
      },
    ],
  },
  {
    version: '1.335.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL Stats: Find asks from a panel on a phone',
        full:  "A tap on Find's box opens the question at the top of the screen, above the keyboard, with its reading, the names it matches and the top three as you type. Ask closes it and scrolls to the answer.",
      },
      {
        short: 'WPBL Stats: one way to change a Find question',
        full:  'Once a question is asked, its chips are the question: tap one to edit it, or "+ Add" for the box, a stat, a player, the season or the playoffs. Clear and the link sit together under the chips.',
      },
      {
        short: "WPBL Stats: Find's number editor leaves the answer in view",
        full:  'On a phone the editor is a short sheet with the numeric keypad, and playing time has presets: 5, 10, 25, 50, 100 and Qualified.',
      },
      {
        short: "WPBL Stats: one player's Find answer",
        full:  'A question about one batter or pitcher is titled with the name or the matchup, leads each row with its result and sums the line, such as 6 PA · 0-for-4 · 2 BB. A bare out in the play log reads as GDP, LDP or GO.',
      },
      {
        short: 'Search: a playing-time floor keeps the ranking',
        full:  '"Highest avg 5+ pa" ranks batting average among hitters with 5 or more plate appearances, and so do "lowest era 20+ ip" and "most hr 10+ g". Words a question could not use show as "Ignored", and a season answer no longer names the leader twice.',
      },
      {
        short: 'WPBL Stats: Find on a desktop',
        full:  'The live answer drops down under the box, the arrow keys move through the readings, and / jumps to the box.',
      },
    ],
  },
  {
    version: '1.334.0',
    date:    '2026-12-08',
    changes: [
      {
        short: "Search: a team's leaders for any stat",
        full:  "\"Highest average Firebells\", \"lowest ERA Hunters\" and \"most hits Firebells\" list the team's leaders, with the team's own total under Related. \"Who leads the Firebells\" lists the team's leaders in WAR, OPS and ERA.",
      },
      {
        short: "Search: a game's record from both sides",
        full:  "\"Most ground balls in a game\" lists the batter's record and the pitcher's, and so do fly balls, line drives, pop-ups, walks, strikeouts, hits and home runs. \"Ground balls induced\" asks for the pitcher's.",
      },
      {
        short: 'WPBL Stats: Find answers fit a phone',
        full:  "On a phone, Find's answers are a ranked list like the Stats table's, with the full table one tap away. Picking the full table on either one keeps it on both.",
      },
      {
        short: 'WPBL Stats: a search keeps its team',
        full:  "A search opened while the Stats page is up now shows the team it names. \"Queens WHIP leaders\" showed the team the page already had.",
      },
    ],
  },
  {
    version: '1.333.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL Watch: player and team pages show their videos',
        full:  "A player's page now lists their podcast episodes, season compilations and features beside their clips, and a team's page lists its clips and videos. The Players shelf on Watch counts both. More clips are matched to the player in them, from the video's description when the title names nobody.",
      },
      {
        short: 'WPBL Watch: extended highlights get their own label',
        full:  "The league's weekly extended highlights are labeled as such on their game, no longer take the top of the Watch page as if they were the newest game, and are no longer posted to Discord as new. Videos YouTube no longer plays are removed, the podcast shelf holds only full episodes, and a highlight reel filed as a full game is fixed.",
      },
    ],
  },
  {
    version: '1.332.0',
    date:    '2026-12-08',
    changes: [
      {
        short: 'WPBL: league award winners go up the morning they are revealed',
        full:  "The winners of the league's 2026 awards are now recorded the moment the league names them, so Home, the awards page, each winner's player page and search show a winner the same morning.",
      },
      {
        short: 'Admin charts: the axes fit the stat you pick',
        full:  "In the admin chart maker, a counting stat such as home runs no longer stretches its axis to the league's season total when League avg is on. The dashed line is the average of the players drawn.",
      },
    ],
  },
  {
    version: '1.331.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'Search: a picked player or game opens from its row',
        full:  'On a computer, pick a WPBL player in the search box and the photo and name move from the row into the top of the side panel. A game moves its line into the score. On a phone the card still rises from the bottom as before. Nothing moves with reduced motion on.',
      },
    ],
  },
  {
    version: '1.330.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'Search: a picked team opens from its row',
        full:  'Pick a WPBL team in the search box and its badge and name move from the row into the top of the team page. A question, a Stats board or Find fades the page in. Nothing moves with reduced motion on, in a browser without view transitions, or when the page is slow to load.',
      },
    ],
  },
  {
    version: '1.329.1',
    date:    '2026-12-07',
    changes: [
      {
        short: 'Search: smoother as answers arrive',
        full:  'The question chips slide open under the search field instead of pushing the results down all at once. An answer fades in where its line was held, and a season line draws from left to right. While answers are still on their way after you stop typing, the line under the field runs. All of it stays still with reduced motion on.',
      },
    ],
  },
  {
    version: '1.329.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'WPBL Stats: Regular season, Playoffs and Both work on Charts, Pitch by pitch and Umpires',
        full:  'Charts, Pitch by pitch and Umpires take the Regular season, Playoffs and Both chips, as the tables do. Run value, Draft and Tracked count the regular season and say so where the chips were, instead of showing chips that did nothing. On Umpires, expected strikes still come from every game, so a game’s figure adds up to its umpire’s line under any slice. The phone’s Filters sheet now matches the desktop bar on every board.',
      },
    ],
  },
  {
    version: '1.328.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'WPBL: the plate umpire on every game, and umpires in search',
        full:  'A final’s Game info shows its plate umpire’s called strikes against expected for that game, and their season line, which links to the Umpires board. The board adds By team: strikes above expected on each team’s pitches and on its hitters, and the runs those calls were worth to the team. Search answers “biggest strike zone”, “smallest strike zone”, “umpire scorecards”, a team’s strike zone and an umpire by name.',
      },
    ],
  },
  {
    version: '1.327.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'WPBL: an Umpires board in Stats',
        full:  'Stats → Analysis → Umpires: each plate umpire’s called strike rate against the rate expected on the same pitches, from the count, the pitcher and the batter. Above is called strikes minus expected, and Runs prices those strikes by the count. There are no pitch locations, so it measures how the zone played, not whether a call was right. Crews from RetroWPBL.',
      },
    ],
  },
  {
    version: '1.326.2',
    date:    '2026-12-07',
    changes: [
      {
        short: 'WPBL: league awards without the fan vote share',
        full:  'The league awards on Home and the awards page no longer show the fan vote share beside each winner. The fan vote is a separate contest, and its categories do not match the league’s.',
      },
    ],
  },
  {
    version: '1.326.1',
    date:    '2026-12-07',
    changes: [
      {
        short: 'WPBL: Ashton Lansdell is Defensive Player of the Year',
        full:  'The league named Ashton Lansdell of the Los Angeles Queens its 2026 Defensive Player of the Year. Home, the awards page and the player page show it.',
      },
    ],
  },
  {
    version: '1.326.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'Answer pages for rankings',
        full:  'A ranking from search has a page of its own, such as /wpbl/ask/most-home-runs-2026: the top ten and the qualifying bar. Copy link on a ranking in search copies that page. A team’s ranking works the same way (/wpbl/ask/lowest-era-hunters-2026).',
      },
      {
        short: 'A team’s leaders by that season’s team',
        full:  'A team’s ranking in search lists the players who played for that team that season. A player moved in the offseason was listed under the new team.',
      },
    ],
  },
  {
    version: '1.325.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'Search: a team’s leaders',
        full:  '"Who leads the Hunters in HR", "Heights ERA leader" and "Queens top hitter" rank that team’s players. They answered with the team’s total before.',
      },
      {
        short: 'Search: two teams compared',
        full:  '"Hunters or Queens more HR" and "Queens or Heights better ERA" rank the two teams side by side.',
      },
      {
        short: 'Search: Opening Day, records and games back',
        full:  '"When does the season start" names Opening Day, or says the date is not out. "Queens record", "Hunters games back" and "best team" answer from the standings.',
      },
      {
        short: 'Search: fewer wrong answers',
        full:  'A whole word at the end of a question is no longer read as the start of a stat, so "what team is Whitmore on" no longer asks for OBP and "Sato best start" no longer counts starts. "Best hitter vs lefties" ranks OPS vs LHP, "Whitmore stats vs RHP" keeps the split, and "Whitmore longest hitting streak" leads with the longest.',
      },
      {
        short: 'Search: what the league does not record',
        full:  'Injuries, coaches and salaries say they are not in the league’s data, and "finals", "playoff bracket" and "combine" open the season recap and the 2027 rosters page.',
      },
    ],
  },
  {
    version: '1.324.0',
    date:    '2026-12-07',
    changes: [
      {
        short: 'Search: ERA vs lefties and by inning',
        full:  '"ERA vs lefties", "lowest ERA in the 7th" and "Schroder ERA vs righties" rank pitchers or answer for one. Each run counts against the batter who reached base, and the earned runs match the box scores.',
      },
      {
        short: 'Search: OPS against in a situation',
        full:  '"ERA with RISP" and "OPS against with 2 outs" rank pitchers by the OPS they allowed there, since runs charged in a situation belong to whoever reached base earlier.',
      },
      {
        short: 'Find: opponents’ AVG, OBP, SLG and OPS',
        full:  'A pitcher’s season in Find can show batting average, on-base, slugging and OPS against. "Lowest OPS against" and "BAA leaders" rank pitchers by them over the whole season.',
      },
      {
        short: 'Search: a team’s pitching in a split',
        full:  '"Hunters ERA vs lefties" gives the team’s staff line, and "team ERA vs lefties" or "team OPS against with RISP" ranks every team. Find’s Pitching seasons can be by team.',
      },
      {
        short: 'Find: ERA by side and inning, defined',
        full:  'The column key on a pitcher’s ERA vs left- or right-handed batters, or by inning, says which plate appearance each run counts against.',
      },
    ],
  },
  {
    version: '1.323.1',
    date:    '2026-12-07',
    changes: [
      {
        short: 'WPBL: play-by-play fixes in five games',
        full:  'Sep 4 and Aug 1 have every run back in the play-by-play and the live field, Sep 11 and Sep 12 charge each batter to the right pitcher, and Aug 27 has Mo’ne Davis, not Ayami Sato, at the plate and on the bases.',
      },
    ],
  },
  {
    version: '1.323.0',
    date:    '2026-12-06',
    changes: [
      {
        short: 'Search: rankings against one team',
        full:  '"avg vs Queens" and "lowest ERA vs Hunters" rank players against that team, beside the team’s own figure.',
      },
      {
        short: "Search: a player's stat in a split",
        full:  '"Jaida Lee avg vs LHP", "Lee hr at home" and "Lee OPS with RISP" name the stat, and the answer leads with it.',
      },
      {
        short: 'Pitching: P/IP',
        full:  'Pitches per inning, on the Pitching board’s Advanced view and in search ("pitches per inning", "p/ip").',
      },
      {
        short: "Search: an MLB team's record",
        full:  '"Dodgers at home", "Dodgers in August" and "Dodgers last 10 games" open that team’s games there.',
      },
      {
        short: 'Search: a question typed twice',
        full:  'Text typed twice in the box reads as one question, and "plus" lists OPS+, ERA+ and wRC+.',
      },
    ],
  },
  {
    version: '1.322.1',
    date:    '2026-12-06',
    changes: [
      {
        short: 'Search: a team at home or on the road',
        full:  "\"Hunters at home\", \"Queens on the road\" and \"Heights away\" open that team's record there.",
      },
      {
        short: 'Search: closer guesses on a miss',
        full:  'A question one word off a ranking against a team or by position now offers that ranking as the closest reading.',
      },
    ],
  },
  {
    version: '1.322.0',
    date:    '2026-12-06',
    changes: [
      {
        short: 'Search: a team against an arm or in a situation',
        full:  "\"Hunters vs LHP\" and \"Hunters with RISP\" open the team's line in that split, then its hitters by OPS, instead of the team's page.",
      },
      {
        short: "Search: a team's players at a position",
        full:  "\"Hunters outfield\", \"catchers on the Firebells\" and \"Boston lefties\" list those players. \"Outfielders\" and \"catchers\" alone list the league's.",
      },
      {
        short: 'Search: the lowest in a split',
        full:  '"Lowest avg with RISP", "worst avg vs lefties" and "highest ERA at home" rank from that end, hitters with no hit included. Find shows it as a "Lowest first" filter you can remove.',
      },
      {
        short: 'Search: words a row did not use',
        full:  'A player or team row found by name says which words it ignored ("Ignored: vs lhp") when the rest of the question asked for more.',
      },
    ],
  },
  {
    version: '1.321.0',
    date:    '2026-12-06',
    changes: [
      {
        short: 'WPBL: the 2026 league awards',
        full:  "Home lists the five 2026 WPBL Awards the league reveals from Dec 7 to Dec 11, each with its date, and names each winner as it is announced. The awards page leads with them, and a winner's player page carries the award.",
      },
      {
        short: 'WPBL: the fan vote beside each league award',
        full:  "For MVP, Pitcher of the Year and Defensive Player of the Year, the league winner's share of the fan vote sits beside the award and opens that result.",
      },
      {
        short: 'Search: the league awards',
        full:  `"Who won MVP", "DPOY", "Legacy Award" and "Offensive Player of the Year" open the league's award first and the fan vote under it.`,
      },
      {
        short: 'WPBL: no voter count on the fan awards results',
        full:  'The fan awards results no longer print how many fans voted.',
      },
    ],
  },
  {
    version: '1.320.0',
    date:    '2026-12-06',
    changes: [
      {
        short: 'Search: game times, weather, umpires and the ballpark',
        full:  '"Longest game by time", "game times", "weather", "hottest game", "night games", "umpires" and "ballpark" answer from the games RetroWPBL has written up, and each answer says how many games that is. "Extra innings" lists the games.',
      },
      {
        short: 'Search: the fan awards by name',
        full:  `"MVP", "who won MVP", "Rookie of the Year", "Gold Glove" and "Cy Young" open that award's result.`,
      },
      {
        short: 'Search: more ways to ask',
        full:  `"Compare Whitmore Sato" and "who is better, Whitmore or Sato" open Compare. "Hunters 22" finds the Hunters' number 22, "Hunters season series" lists each series, "team pitching" ranks team ERA, "first pitch strike" ranks first-pitch strike rate and "run expectancy" opens Run value. "Attendance", "tallest player" and "college players" say the league's data does not have them.`,
      },
    ],
  },
  {
    version: '1.319.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'Search: answers from the first letter of a stat',
        full:  `"Whitmore h" shows Whitmore's hits and "Firebells l" the last game, where both said No match until the word was longer. Roster, schedule and stats finish after a team's name the same way.`,
      },
      {
        short: 'Search: one letter keeps your recents',
        full:  'The first letter keeps Recent, Most searched and the suggestions on screen rather than saying No match. A letter inside a name counts from three letters, so two letters list only the names that start with them.',
      },
      {
        short: 'Search: "most" offers five rankings',
        full:  `Home runs, hits, strikeouts, stolen bases and RBI, one row each. A player's own figure now leads over a question about them that never happened, and the page list no longer matches one letter in a page's description.`,
      },
    ],
  },
  {
    version: '1.318.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'Search: clearer chips over a stat question',
        full:  'The side and grain chips come first, filled and set apart from the question, and use Find\'s words (Hitting, PAs) and its full grain list, Team games included. A stat chip says what Find\'s chip says ("Home runs ≥ 3", "Strikeout"). A chip with nothing to switch to is plain text, and a tapped chip shows it is working.',
      },
      {
        short: 'Search: stat questions read with the number first',
        full:  'Rows say "3+ home runs in a game" and "Strikeout, 3-2 count" rather than "Home runs at least 3" and "3-2 count and Strikeout", and every row names its side and grain the same way ("Hitting, single games").',
      },
      {
        short: 'Find: Undo when a grain switch drops part of a question',
        full:  'Switching grain says which pieces it dropped ("Dropped: 3-2 count") with an Undo. The ask box\'s example fits the side and grain on screen, and on a phone the side and grain menus are as wide as their choice.',
      },
    ],
  },
  {
    version: '1.317.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'WPBL search: ahead and behind in the count, and times through the order',
        full:  'Search and Find split a plate appearance by the count: the hitter ahead (1-0, 2-0, 3-0, 2-1, 3-1), even (0-0, 1-1, 2-2) or behind (0-1, 0-2, 1-2), with a full count its own split, and after 1-0 or 0-1 ("avg ahead in the count", "ops in pitchers counts", "slg after 1-0"). Also by the time a batter is facing the pitcher in the game ("ops 3rd time through the order") and by the trip before ("hr after a walk", "walks after a home run"). Each ranks the hitters, lists the plate appearances and is a chip that swaps to its other sides.',
      },
      {
        short: 'Search: a player in a split is their season line there',
        full:  '"Whitmore ahead in the count", "Lee with RISP" and "Lee 2nd time through" now lead with the season line in that split (AVG, OPS and plate appearances), with the list of plate appearances under it.',
      },
    ],
  },
  {
    version: '1.316.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'WPBL search: strikeouts looking and swinging, and the counts an at-bat reached',
        full:  'Search and Find count strikeouts looking and swinging, full counts, 3-0 and 0-2 counts, first-pitch swings and strikes, 3-0 swings and two-strike fouls ("most strikeouts looking", "Whitmore full counts", "most 3-0 swings by a team"). "On a full count" still finds the at-bats that ended there.',
      },
      {
        short: 'WPBL search: swinging strikes, called strikes, swings and fouls',
        full:  'Search counts swinging strikes, called strikes, swings and fouls for a season, a game, an inning or one at-bat, by a player or by a team ("most swinging strikes", "most whiffs in a game", "Whitmore called strikes", "most swinging strikes by a team", "Queens fouls"). A pitcher leads unless a word says batter. Find has the four as fields at every grain, a team\'s game included. The rates ("swinging strike rate", "whiff rate") still open the Pitches board.',
      },
    ],
  },
  {
    version: '1.315.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'WPBL: a player link opens as a page on a phone',
        full:  "A shared or bookmarked player link opens the player's own page rather than a sheet over Home. A player opened from a list on the site is still a sheet over that list.",
      },
      {
        short: 'Player pages: a row of sections',
        full:  'On a desktop, a row under the header lists the sections of a WPBL or MLB player page and jumps to the one picked. Every section title is a heading for screen readers.',
      },
      {
        short: 'WPBL player pages: charts side by side',
        full:  'On a desktop, Hit locations sits beside OBP vs SLG and the gallery beside the reading list, so the page is shorter.',
      },
    ],
  },
  {
    version: '1.314.1',
    date:    '2026-12-05',
    changes: [
      {
        short: 'WPBL: a darker Live label in light mode',
        full:  "The Live label on Scores and in a team page's Results is the theme's red, which is easier to read on white.",
      },
      {
        short: 'WPBL Teams: full team names on a phone',
        full:  'A long team name wraps onto a second line at large text sizes rather than being cut off.',
      },
    ],
  },
  {
    version: '1.314.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'WPBL team pages: the right stats on the roster',
        full:  "A two-way player's roster row shows the side of the game their position label says. Kelsie Whitmore, listed CF, shows a batting line rather than an ERA.",
      },
      {
        short: 'WPBL team pages: the postseason',
        full:  "The header names how the postseason ended (Lost championship 2–3). Postseason games are tagged Semi or Final in Results, in the Lineup history and Pitching usage columns, and in their own section of the full schedule.",
      },
      {
        short: 'WPBL team pages: home and away in the grids',
        full:  "Lineup history and Pitching usage columns read @ for road games, and each column's header opens its game.",
      },
      {
        short: 'WPBL team pages: ties on the leader lists',
        full:  "A player level with third place is listed, up to five, and tied players share a rank.",
      },
      {
        short: 'WPBL team pages: no spinner',
        full:  "The page draws its cards empty while it loads, so nothing moves when the numbers arrive.",
      },
    ],
  },
  {
    version: '1.313.0',
    date:    '2026-12-05',
    changes: [
      {
        short: 'WPBL Stats: Situational hitting',
        full:  "Hitting has a Situational view: RISP PA, RISP AVG and RISP OPS, R3 and R3 In (a runner on third with less than two outs, and how often that runner scored), 2-out RBI and LOB. The Teams board has it too.",
      },
      {
        short: 'WPBL Stats: DER',
        full:  "The Teams board's Fielding side has DER, the share of balls in play each defense turned into outs.",
      },
      {
        short: 'WPBL player pages: RBI',
        full:  "A hitter's page lists who they drove in and who drove them in, under Splits. The Splits row for runners on base reads Runners on.",
      },
    ],
  },
  {
    version: '1.312.0',
    date:    '2026-12-04',
    changes: [
      {
        short: 'WPBL Stats: Relief and Situational views',
        full:  'Pitching has two more views beside Standard and Advanced. Relief: holds, blown saves, shutdowns and meltdowns. Situational: 1-2-3 innings, leadoff OBP, first-pitch strikes, putaways, three-ball counts, and steals, pickoffs and pickoff throws against.',
      },
      {
        short: 'WPBL Stats: catcher ERA',
        full:  'The Fielding board has CERA, the ERA of the innings each catcher caught.',
      },
      {
        short: 'WPBL Run value: Best games',
        full:  'The Run value board ranks single games by wins added, for hitters and pitchers.',
      },
      {
        short: 'WPBL players: more pitching splits',
        full:  "A pitcher's splits add Times through the order, Pitch count, and Catcher.",
      },
    ],
  },
  {
    version: '1.311.0',
    date:    '2026-12-04',
    changes: [
      {
        short: 'WPBL Stats: pitch-by-pitch columns',
        full:  'Advanced has P/PA, Swing% and Whiff% for hitters, and P/PA, Whiff% and CSW% for pitchers, all from the play-by-play. CSW% is called strikes and whiffs over pitches.',
      },
      {
        short: 'WPBL Stats: inherited runners',
        full:  'Pitching Advanced has IR and IRS%: runners on base when a reliever came in, and the share of them who scored.',
      },
      {
        short: 'WPBL Stats: last 5 and last 10 games',
        full:  'The season menu on Players and Leaders has Last 5 games and Last 10 games: each player\'s own latest games, with the rate-title bar scaled to match.',
      },
      {
        short: 'WPBL Stats: expected record',
        full:  'The Teams board has Pyth W-L, the record a team\'s runs scored and allowed predict, and W − Pyth, how far the real record is from it.',
      },
      {
        short: 'WPBL Charts: Strike% vs Whiff%',
        full:  'A new pitcher chart: strikes over pitches against swings and misses over swings.',
      },
      {
        short: 'WPBL players: against the league',
        full:  'Each player page has a chart with the player in color and the qualified regulars in gray: OBP vs SLG for hitters, K% vs BB% for pitchers.',
      },
    ],
  },
  {
    version: '1.310.0',
    date:    '2026-12-04',
    changes: [
      {
        short: 'WPBL Stats: innings in the field',
        full:  'The Fielding table has Inn, each player\'s innings in the field. With a position picked, it is the innings at that position, so Catcher sorted by Inn ranks who caught the most.',
      },
      {
        short: 'WPBL fielding: who stood where, more often right',
        full:  'Substitutions spelled differently in the play-by-play than in the box score ("Val Perez", "Emi Saki") are now followed, and RetroWPBL\'s lineups settle the rest where they have the game. Fielding runs and WAR move a little for the players this touched.',
      },
    ],
  },
  {
    version: '1.309.0',
    date:    '2026-12-04',
    changes: [
      {
        short: 'Search: no false miss on a first visit',
        full:  'On a first visit, a player typed in the first second or so no longer shows "No match" while the roster loads. The box waits for it, then answers.',
      },
      {
        short: 'Search: examples show their answer',
        full:  'Lit on a desktop, a ranking or Find example shows the board or answer it gives beside the list. "?" lists every example under headings: players, rankings, records, games and plays, teams, terms and pages.',
      },
      {
        short: 'Search: steadier box',
        full:  'The box opens at its full width on a desktop rather than widening on the first answer. On a phone it ends at its last row.',
      },
    ],
  },
  {
    version: '1.308.0',
    date:    '2026-12-03',
    changes: [
      {
        short: 'Search: records ever',
        full:  '"Most hr in a game ever", "most strikeouts in a game all time" and "most hr in any season" open Find over every season, with each game or season its own row. "Ever" used to be a word the box ignored.',
      },
      {
        short: 'Search: all time from the second season',
        full:  'Once a second season is played, "most hr all time" and "career era leaders" open the stats table on All seasons, and a career figure in the box is counted the same way. Overall, wOBA, wRC+, FIP and the batted-ball rates, which that table leaves blank, offer no row.',
      },
    ],
  },
  {
    version: '1.307.0',
    date:    '2026-12-03',
    changes: [
      {
        short: 'Search: two players on one stat',
        full:  '"Whitmore or Sato more HR" answers with both figures from the stats board, side by side, on the same side for both. It used to read as Whitmore batting against Sato.',
      },
      {
        short: 'Search: players past a figure',
        full:  '"Hunters players over .300", "pitchers under 3.00 ERA" and "Queens hitters with 10+ HR" say how many of the qualified players pass and who leads them, and open the stats board for that team, sorted on the stat.',
      },
    ],
  },
  {
    version: '1.306.0',
    date:    '2026-12-03',
    changes: [
      {
        short: 'Search: the answer, ranked and drawn',
        full:  'A player\'s stat in the search box says where it ranks and of how many ("11 HR · 2026 · T-1st of 31"), the same board the stats table ranks, and draws the season beside it game by game.',
      },
      {
        short: 'Search: copy a result\'s link',
        full:  'The highlighted result in the search box has a link button, and Ctrl+C with nothing selected copies the same link.',
      },
    ],
  },
  {
    version: '1.305.0',
    date:    '2026-12-02',
    changes: [
      {
        short: 'Search: the question as chips',
        full:  'A stat question typed into the search box shows how it was read, piece by piece, under the field: the player, the stat, the year, the opponent, the pitcher\'s hand, the inning. Tap one to change it from a list, or tap + to add one, and the box asks the new question with no retyping.',
      },
      {
        short: 'Search: extra-base hits in a situation',
        full:  '"Extra base hits with risp" and "xbh with risp" now ask for extra-base hits. The first asked for every hit, and the second for every plate appearance with a runner in scoring position.',
      },
      {
        short: 'Search: the pitcher\'s hand with an inning or a count',
        full:  '"Home runs vs LHP in the 7th or later" and "hits vs RHP on a 0-2 count" now find those plate appearances. Before, a hand beside an inning or a count found nothing.',
      },
    ],
  },
  {
    version: '1.304.0',
    date:    '2026-12-02',
    changes: [
      {
        short: 'Search: related questions',
        full:  'Under a stat answer, the search box offers the same question for one game and for a team: "most home runs" offers the single-game record and the team ranking, each with its answer.',
      },
    ],
  },
  {
    version: '1.303.3',
    date:    '2026-12-02',
    changes: [
      {
        short: 'MLB search: a team by its nickname',
        full:  '"Dodgers", "Cubs", "Reds" and the rest open the team first, not a player whose name starts the same way.',
      },
    ],
  },
  {
    version: '1.303.2',
    date:    '2026-12-02',
    changes: [
      {
        short: 'Search: the result count, read aloud',
        full:  'With a screen reader, the search box says how many results there are once the list settles, or that there are none.',
      },
    ],
  },
  {
    version: '1.303.1',
    date:    '2026-12-02',
    changes: [
      {
        short: 'Search: "extrabase", "atbats" and "salami"',
        full:  'Words typed run together ("extrabase", "most atbats") read as the stat, and finish as they are typed. "Salami" finds the grand slams.',
      },
    ],
  },
  {
    version: '1.303.0',
    date:    '2026-12-02',
    changes: [
      {
        short: 'WPBL Find: pulled, up the middle, opposite field',
        full:  'Find can ask which way a batted ball went from the side the batter stood on, for a plate appearance, a game or a season. Switch hitters are left out, since the side they batted from is not recorded.',
      },
      {
        short: 'Search: pulled fly balls',
        full:  '"Pulled fly balls", "opposite field home runs", "up the middle hits" and "most balls pulled" each read as asked.',
      },
    ],
  },
  {
    version: '1.302.0',
    date:    '2026-12-02',
    changes: [
      {
        short: 'WPBL Stats: GB%, LD%, FB% and PU%',
        full:  'The Advanced view on Hitting and Pitching shows each player’s share of ground balls, line drives, fly balls and pop-ups, from RetroWPBL’s video-checked scoring of every ball in play.',
      },
      {
        short: 'Search: ground ball rate and the rest',
        full:  '"Highest ground ball rate", "gb%", "lowest line drive rate allowed" and "highest fly ball rate" rank the new columns, for batters and pitchers.',
      },
    ],
  },
  {
    version: '1.301.0',
    date:    '2026-12-02',
    changes: [
      {
        short: 'WPBL Find: ground balls, line drives, fly balls and pop-ups',
        full:  'How each ball left the bat, from RetroWPBL’s video-checked scoring, can be asked on Find for a plate appearance, a game or a season. So can foul tips, a pitcher’s pickoff throws, pitches with a runner going, and automatic balls and strikes.',
      },
      {
        short: 'Search: batted balls and pickoff throws',
        full:  '"Most ground balls", "most line drives", "pitchers with the most fly balls", "most foul tips" and "most pickoff attempts" rank the season. "Line drive home runs" and "ground ball singles" find the plate appearances. "Pitchers with the most" offers finished questions as it is typed.',
      },
    ],
  },
  {
    version: '1.300.2',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: every Stats column by name',
        full:  '"On-base plus slugging", "extra-base hits", "at-bats" and "double plays grounded into" rank their columns. "Most GDP" is titled as the count it ranks, not double play runs.',
      },
      {
        short: 'Search: Find questions',
        full:  '"Most complete games" ranks pitchers by the season. "HR with 2 strikes", "batted around", "10 batters in an inning" and "catcher’s interference" each read as asked.',
      },
    ],
  },
  {
    version: '1.300.1',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: names after "off", and slips in a word being typed',
        full:  '"Hr off whit" offers home runs off Kelsie Whitmore, and "hr off bost" home runs against Boston, before the name is typed in full. "Mcul" finds Arwen McCullough, and "stanid", "scheu" and "glosa" find their pages.',
      },
    ],
  },
  {
    version: '1.300.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: clauses finish',
        full:  '"Drove in", "walked 5", "relievers with", "100" and "4-for" offer the Find question they lead to. "Comeb", "leado", "two-o", "road a", "hr since augu", "younges", "switch h", "austr" and "inside the p" finish too.',
      },
    ],
  },
  ...v1_250,
]
