// The site changelog, newest first. Split out of ./version.ts so it stays out of the entry
// chunk. See the note there. Loaded on demand when the "What's New" dialog opens.
// Only the newest releases live here; older ones are archived under ./changelog/ by minor-version
// range and appended below, so a new entry is a small edit at the top of a small file. When this
// list passes 1.299.x, move 1.250 to 1.299 into its own archive file the same way.
//
// ONLY THE NEWEST ARCHIVE COMES WITH THE DIALOG. The dialog opens on five days, and this file
// alone cannot fill them, so 1.200 to 1.249 rides along; the older archives (about 230 KB and up
// of prose, most of the dialog's chunk) load when a reader asks for earlier updates. Until
// Oct 15, 2026 every archive was a static import here, and the dialog's chunk was 80 KB gzipped.
import type { ChangelogEntry } from './version'
import { ENTRIES as v1_200 } from './changelog/v1.200-1.249'

/** Every release older than CHANGELOG holds, newest first. */
export async function loadOlderChangelog(): Promise<ChangelogEntry[]> {
  const [v1_150, v1_100, v1_050, v1_000] = await Promise.all([
    import('./changelog/v1.150-1.199'),
    import('./changelog/v1.100-1.149'),
    import('./changelog/v1.050-1.099'),
    import('./changelog/v1.000-1.049'),
  ])
  return [...v1_150.ENTRIES, ...v1_100.ENTRIES, ...v1_050.ENTRIES, ...v1_000.ENTRIES]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.299.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Play-by-play: RetroWPBL’s video-checked account',
        full:  'Where RetroWPBL’s review of the game video differs from the league’s play-by-play, RetroWPBL’s account is shown: 291 pitch sequences, the batter or pitcher on 8 plays, and 3 plays the league scored differently. Changed plays carry a dagger and the source.',
      },
      {
        short: 'Foul tips',
        full:  'A foul tip is its own pitch, T, counted as a swinging strike on the pitch boards.',
      },
      {
        short: 'Game details for the 2026 postseason',
        full:  'First pitch, game length, umpires and weather for all ten playoff games.',
      },
    ],
  },
  {
    version: '1.298.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: a question’s opening finishes',
        full:  '"Who has the", "who leads the league in" and "top" offer the rankings asked most with them while the rest is typed, instead of a blank box.',
      },
      {
        short: 'Search: last games, extra innings, rookies',
        full:  '"Last game" opens the latest day games were played. "Extra-inning games" lists every game that went past seven innings, latest first. "Rookies" opens the 2027 rosters until the draft, then lists the picks and signings. An inside-the-park home run says the league’s data does not record one, and a month alone, such as "August", offers that month’s leaders.',
      },
    ],
  },
  {
    version: '1.297.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: fewer blank moments while typing',
        full:  'A question that answered a few words back keeps that answer up while the next words form, such as "hr" while "hr off whitmore" is typed. "Who won the championship" and "who is in first place" open their pages.',
      },
      {
        short: 'Search: none past the bar, not Never',
        full:  'A ranking with a minimum, such as the highest average with the bases loaded, says no one has reached it ("None with 10+ PA") instead of Never.',
      },
    ],
  },
  {
    version: '1.296.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: the way fans type it',
        full:  'Slang and slips find their answer: "most dingers", "walks drawn", "home rnus", "stanidngs", "the standings", "box scores", "o sullivan". A name and a stat, such as "Sato strikeouts", opens the player with the figure, a phrase the box answers whole, such as "immaculate innings" or "most consecutive hits", is offered from its first letters, and "most " offers the rankings asked most.',
      },
    ],
  },
  {
    version: '1.295.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: the answer stays while you type',
        full:  'Typing past a question the search box already answered keeps that answer up instead of going blank: "whitmore f" keeps Kelsie Whitmore while the rest of the question forms, and Enter opens it.',
      },
      {
        short: 'Search: steady answers, and a few more',
        full:  'The row that leads no longer depends on which lookup finishes first. A half-typed word leads with its likeliest finish ("stolen" is stolen bases), a swapped pair of letters finds the closer name, "la queens" is the team, "Yonetani stats" opens the player, "highest contact" is contact rate, "highest fielding percentage" opens the fielding table and "lob" ranks the teams. A play that never happened, such as a steal of home, says Never.',
      },
    ],
  },
  {
    version: '1.294.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Firefox: no sideways scroll on Stats, Home and Scores',
        full:  'The wide boards on Stats, Home and Scores no longer give the page a sideways scroll in Firefox.',
      },
      {
        short: 'Keyboard: focus stays in sight',
        full:  'Tabbing through a page no longer leaves the focused control under the pinned toolbar, a board’s control bar or the video on Watch. The date pickers, the game strip arrows, the award winners the Watch cards and the search box’s field show a focus ring, and the team search on Charts closes when focus leaves it. Closing a player opened from Players, a chart or the draft board puts focus back where it was.',
      },
      {
        short: 'Zoomed in: Teams, team pages and Open data fit',
        full:  'At 200% and 400% zoom and with a larger browser font, the Teams list, a team’s name, the division table on an MLB team page, the Open data tables and the playoff series on MLB Home fit their boxes.',
      },
    ],
  },
  {
    version: '1.293.1',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: a smoother miss',
        full:  'A search that finds nothing says “No match” over the same few examples as the empty box, and the card beside them shows the lit example. A search link opens the box at once, without a fade. “Pitch mix” for a two-way player opens on the Pitching tab on a phone.',
      },
    ],
  },
  {
    version: '1.293.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: tidier answers',
        full:  '“Clutch” reads as win probability added (“best clutch hitter”). One question asked several ways sits under one heading, each row naming only its grain, and its card names the game rather than repeating the player. A closest reading shows its ranking on the card.',
      },
    ],
  },
  {
    version: '1.292.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search: a team per game, and rare plays by name',
        full:  'Search answers a team’s count per game and where it ranks: “Hunters runs per game”, “Firebells HR per game”, “Hunters runs allowed per game”. A rare play typed alone opens the latest one: “walk-off”, “double play”, “pinch hit”.',
      },
    ],
  },
  {
    version: '1.291.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Faster opens from search',
        full:  'Picking a player or game in search closes the box at once, and a player’s card opens with their stats already in, without loading placeholders.',
      },
      {
        short: 'Team names in search',
        full:  'Typing a team’s name on a day it does not play leads with the team, not “No game”.',
      },
    ],
  },
  {
    version: '1.290.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'A link for every photo',
        full:  'Each WPBL photo has its own link, and the photo view has a Copy link button (Share on a phone). Opening a photo in the gallery puts its link in the address bar.',
      },
      {
        short: 'Home: the podcast, and a fuller Reading card',
        full:  'Watch on Home leads its rows with the newest podcast episode. Reading shows as many posts as fit beside it. Gallery photos with nobody tagged show only their credit, now labeled Credit.',
      },
    ],
  },
  {
    version: '1.287.1',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Teams, one word everywhere',
        full:  'Search, menus, filters, tooltips and every page say “team” in both WPBL and MLB, where the two sections used to differ.',
      },
    ],
  },
  {
    version: '1.287.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Postseason firsts in search',
        full:  'Search answers firsts, lasts and milestones from the postseason too, like “first playoff home run”, “first semifinal home run” or “last championship series hit”, and opens the play.',
      },
      {
        short: 'Playoff plays under a plain “last”',
        full:  'When a player’s or team’s last hit, home run or strikeout came in the postseason, “Whitmore last hit” shows that play first, labeled postseason, above the regular-season one.',
      },
    ],
  },
  {
    version: '1.286.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Closest match in search',
        full:  'When search cannot read a question as typed, it offers the closest one it can, with the word it ignored, like “Most triples · Ignored: zzq”, above the examples.',
      },
      {
        short: 'Live line on the search card',
        full:  'On WPBL, the search card for a player in a game under way leads with where they are and their line so far.',
      },
    ],
  },
  {
    version: '1.285.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Today’s games in search',
        full:  'Type “today”, “live”, “scores” or “yesterday” in search for that day’s games, live ones first, with first pitch for those still to come. With no games, it names the next game day or Opening Day.',
      },
      {
        short: 'Live games in the search box',
        full:  'While a game is on, the search box opens with it at the top, and a player in it says where they are: “At bat · Bottom 6, 1-2”, “Pitching · Top 3 · 41 pitches”, “On 2nd”.',
      },
      {
        short: 'A player or team today',
        full:  'On WPBL, “Whitmore today” or “Sato last night” shows that game’s line. A team name on a game day shows its game before, during and after it, and “Boston today” on an off day says there is no game.',
      },
      {
        short: 'Remove one recent search',
        full:  'Each recent search has an × to take it out of the list, and Shift+Delete removes the highlighted one.',
      },
    ],
  },
  {
    version: '1.284.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search previews on phones',
        full:  'On a phone, the top search result shows a preview inside its row: a player’s or team’s season figures, the top three of a ranking, or the words of a play. Tap it to open the page, as before.',
      },
    ],
  },
  {
    version: '1.283.0',
    date:    '2026-12-01',
    changes: [
      {
        short: 'Search finds new draft picks',
        full:  'A player drafted or signed for 2027 who has not played in the league yet now turns up in search by name, and opens the 2027 rosters page at their line on the team’s card.',
      },
      {
        short: 'Search card initials',
        full:  'On a computer, the search card for a player without a photo now shows their initials correctly.',
      },
    ],
  },
  {
    version: '1.282.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Faster search typing',
        full:  'Typing in the search box does about a quarter of the work it did per key, and each letter shows the moment it is typed, with the results following right behind. The page behind the box also stops moving while the box is open: the photo rail and loading shimmers pause and pick up where they were when it closes.',
      },
      {
        short: 'Search opens faster on phones',
        full:  'The search box comes up in about half the time after a tap, and the first question about a situation, like “hr with risp”, no longer stalls when you stop typing.',
      },
    ],
  },
  {
    version: '1.281.1',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Record cards show the record',
        full:  'In search, the card for a record like “most walks allowed in an inning” shows the record and the five best innings or games, not the latest ones that had a walk.',
      },
    ],
  },
  {
    version: '1.281.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Cards for every search result',
        full:  'On a computer, the card beside the search results now covers questions too: a ranking shows the top five, a team ranking all four teams with the one asked about marked, and a position ranking the top five at that position.',
      },
      {
        short: 'The latest matches for a Find question',
        full:  'A search like “2 hit games” or “5 run innings” shows how often it happened, when first and last, who did it most, and the five latest games or innings with the team faced.',
      },
      {
        short: 'The play for a first or a record',
        full:  'A first, a milestone or a record shows the play itself: the play-by-play line, the game, inning, outs, runners, the count and pitches, the score after the play, batter and pitcher, and the clip’s picture when there is one.',
      },
    ],
  },
  {
    version: '1.280.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'A card beside the search results',
        full:  'On a computer, the highlighted player or team in the search box has a card beside the list: the season in figures, bats and throws, hometown and draft pick for a player, and the record, place, last game and next game for a team.',
      },
      {
        short: 'Search results hold still as you type',
        full:  'Comparisons, a player’s questions, firsts and records stay in place while the next letter is read instead of disappearing and coming back. Enter on one of them opens the answer to what is in the box. A row that turns out to have never happened stays where it is once you have seen it.',
      },
      {
        short: 'Search on a phone',
        full:  'The search box keeps one height while answers arrive, no longer zooms the page on an iPhone, and has a larger close button.',
      },
      {
        short: 'A pitcher’s home runs',
        full:  'Searching a pitcher with a stat both sides keep, like “Sato hr”, answers with the pitching figure (home runs allowed) rather than a handful of plate appearances.',
      },
    ],
  },
  {
    version: '1.279.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Search a player’s fielding',
        full:  'Searching a name with “fielding” or a fielding stat (“Bryant fielding”, “Bryant errors”) shows the fielding line in the result and opens the player at the Fielding table, even with All stats folded. “Advanced” does the same on both sections.',
      },
      {
        short: 'A stat search opens at its section',
        full:  'A pitching stat (“Whitmore era”) opens a two-way player at Pitching, and a hitting stat at Batting, on the phone’s pages too.',
      },
      {
        short: 'Links to part of a player page',
        full:  'A player link ending in #fielding, #log, #pitching or another section opens the page at that section, and keeps it in the address. A player in the search results opens in a new tab with a middle click or Ctrl+click, at the section searched for.',
      },
      {
        short: 'Fielding and Advanced in a player’s search',
        full:  'Search opened from a player’s page lists Fielding and Advanced stats with the game log and the rest.',
      },
    ],
  },
  {
    version: '1.278.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Search from a player or game sheet',
        full:  'Player and game sheets have their own search button, so on a phone, where the sheet covers the toolbar, search is one tap away and opens on that page.',
      },
    ],
  },
  {
    version: '1.277.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Search the site from the address bar',
        full:  'Chrome, Edge and Firefox can add sportydolphin.fun as a search engine, and a search there opens the site’s search box with the words in it. A link ending in ?search=whitmore does the same.',
      },
    ],
  },
  {
    version: '1.275.1',
    date:    '2026-11-30',
    changes: [
      {
        short: 'MLB player pages load sooner',
        full:  'An MLB player’s season, game log and league row start loading with the career instead of after it, and stat tables on a phone settle in one step.',
      },
    ],
  },
  {
    version: '1.275.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'Search: the page you are on comes first',
        full:  'Opened on a player, team or game page, the search box leads with that page: Compare with…, the game log and the rest of a player’s card, a team’s next game, roster and schedule, or a game’s two teams and their season series.',
      },
    ],
  },
  {
    version: '1.274.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'WPBL search: the season on each player row',
        full:  'A name typed alone shows the first three players’ seasons on their rows: ".287 AVG · 3 HR · 12 RBI · 2026", or ERA, strikeouts and innings for a pitcher.',
      },
      {
        short: 'Search: typed letters in bold',
        full:  'The letters typed are bold in each player and team name found.',
      },
    ],
  },
  {
    version: '1.273.0',
    date:    '2026-11-30',
    changes: [
      {
        short: 'WPBL search: most searched players',
        full:  'The empty search box lists the players other readers have searched for most over the last 30 days, under Recent.',
      },
      {
        short: 'Search: fewer examples',
        full:  'The empty box shows eight example questions instead of 27. "?" still lists all of them.',
      },
    ],
  },
  {
    version: '1.272.0',
    date:    '2026-11-29',
    changes: [
      {
        short: 'WPBL search: fouls over the season',
        full:  'Search answers fouls from every pitch of the season: "fouls" names who has fouled off the most, "fouls allowed" the pitcher who has given up the most, and "Whitmore fouls" a player’s total and place. "Most fouls" also still shows the most in one plate appearance.',
      },
      {
        short: 'WPBL search: a country by name',
        full:  'A country typed alone lists the league’s players from there: "canada", "japan", "Team USA", "australia players".',
      },
    ],
  },
  {
    version: '1.271.0',
    date:    '2026-11-29',
    changes: [
      {
        short: 'Search: the glossary’s rules answer by name',
        full:  'Search answers the rules on each glossary page in the words a reader uses: "qualified" or "min PA" opens why a hitter is missing from the leaderboard, "how many innings" the game length, "winning pitcher", "playoff format", and on MLB "what counts as a save" and "ghost runner".',
      },
      {
        short: 'Search: firsts from their first letters',
        full:  '"first h" shows the first home run and the first hit before the word is typed out, and Tab writes the phrase.',
      },
      {
        short: 'Search: "most" no longer shows the WAR leaders',
        full:  'Typing "most" put Most WAR in the list until the stat after it was typed. It now waits for the stat.',
      },
    ],
  },
  {
    version: '1.270.0',
    date:    '2026-11-29',
    changes: [
      {
        short: 'Search: the finished phrase shows in the box',
        full:  'While a stat is half typed, the rest of the phrase shows in gray after the letters ("inh" then "erited runners"), and Tab writes it.',
      },
      {
        short: 'Search: one wrong letter in a stat',
        full:  'A stat with one wrong letter is still finished once the word has five letters: "basero" is baserunning, "slg pxt" is SLG. Names are left alone.',
      },
      {
        short: 'Search: a stat typed past is no longer read on its own',
        full:  '"walk-of" shows walk-offs instead of walks, and "steals of" shows steals of home instead of stolen bases.',
      },
    ],
  },
  {
    version: '1.269.0',
    date:    '2026-11-28',
    changes: [
      {
        short: 'Search: stats answer as you type',
        full:  'Search finishes a stat from its first letters, the way it already found names: "inh" shows the inherited runners leaders, "batting av" the batting average leaders, "sato lo" Ayami Sato’s LOB%, "what is in" the definitions, "most hits in a ga" the single-game record, in both leagues. Tab writes the whole phrase into the box. A player whose name matches the letters stays first.',
      },
    ],
  },
  {
    version: '1.268.0',
    date:    '2026-11-28',
    changes: [
      {
        short: 'WPBL Home: 2027 rosters count toward 20',
        full:  "With re-signing over, the 2027 Rosters card counts each team's roster toward its 20 players: kept, drafted and signed, with the draft picks each team holds. Below the teams is the league's next date, starting with the Dec 15 deadline for draft applications.",
      },
    ],
  },
  {
    version: '1.267.1',
    date:    '2026-11-28',
    changes: [
      {
        short: 'Experimental: gray portrait backgrounds',
        full:  'With experimental features on, WPBL player photos sit on a light gray background instead of the team color, on every page and on award share cards. Players without a photo keep their initials on the team color.',
      },
    ],
  },
  {
    version: '1.267.0',
    date:    '2026-11-28',
    changes: [
      {
        short: 'Search: every stat column by name',
        full:  'Search answers LOB% ("strand rate"), inherited runners and IR-S%, and every part of WAR: batting runs (wRAA), pitching runs, range, error and double play runs, outfield arm, catcher arm and blocking, the positional and league adjustments and replacement runs. "Best throwing catchers", "best outfield arms" and "best blocking catcher" rank those parts. "League IR-S%", "league gmLI" and "league LOB%" give the league figure, and "What is IR-S%" opens its definition, now listed on the glossary page.',
      },
      {
        short: 'Ties on IR-S% go to more inherited runners',
        full:  'Seven relievers stranded every runner they inherited in 2026. On the Players board, the Leaders cards and search, the one who inherited the most is listed first.',
      },
      {
        short: 'WPBL: league averages for leverage and inherited runners',
        full:  "The League avg row on the Overall side shows pLI (1.00), gmLI and IR-S%. Player pages show the league's pLI and gmLI, and a pitcher's Advanced table adds LOB% and, for a reliever who inherited runners, IR-S%, each with the league figure under it.",
      },
    ],
  },
  {
    version: '1.266.0',
    date:    '2026-11-28',
    changes: [
      {
        short: 'WPBL Stats: LOB%, IR and IR-S%',
        full:  'Pitching Advanced has LOB%, the share of runners a pitcher put on who did not score. Overall has IR and IR-S%: runners on base when a reliever came in, and the share of them who scored while that reliever was still pitching. All three are in the glossary.',
      },
    ],
  },
  {
    version: '1.265.2',
    date:    '2026-11-27',
    changes: [
      {
        short: 'Rules & glossary: plainer',
        full:  'Strike% and STR% are one row. "See the win rule" under W-L and DEC is a link to it. The ERA rule asks "Why is ERA per 7 innings?" and answers in two sentences, the win rule\'s evidence is dated 2026, and the section headings are Rules and Abbreviations, on both glossaries.',
      },
    ],
  },
  {
    version: '1.265.1',
    date:    '2026-11-27',
    changes: [
      {
        short: 'About the league: one season at a time',
        full:  "The team table is the current season's record, labeled with its year, and the season length counts the schedule. Country chips sort by the count shown, Curaçao is spelled right, and Windows shows country names without letter pairs.",
      },
    ],
  },
  {
    version: '1.265.0',
    date:    '2026-11-27',
    changes: [
      {
        short: 'About the league: Played filter',
        full:  'Where the players are from has an All / Played switch. Played keeps the 69 players who appeared in a game, and each country\'s count follows it.',
      },
    ],
  },
  {
    version: '1.264.2',
    date:    '2026-11-24',
    changes: [
      {
        short: 'Stats: positions by name',
        full:  'The position filter on both Stats boards lists each position by name: Catcher, First base, Shortstop, Outfield and the rest. Search suggests "Best first base players".',
      },
    ],
  },
  {
    version: '1.264.1',
    date:    '2026-11-24',
    changes: [
      {
        short: 'WPBL Stats: a cleaner 2027 menu',
        full:  'The 2027 roster menu lists plain names under its Team and Status headings. The chip still says "2027: Boston" once a choice is made.',
      },
    ],
  },
  {
    version: '1.264.0',
    date:    '2026-11-24',
    changes: [
      {
        short: 'WPBL Stats: filter by 2027 roster',
        full:  "The 2026 Players board has a 2027 filter: one team's 2027 roster, any team, or a status such as Re-signed, Traded or Draft eligible. New statuses and teams appear as the draft and free agency add them. Search answers it too: try \"draft eligible hr\" or \"Boston 2027 roster\".",
      },
    ],
  },
  {
    version: '1.263.1',
    date:    '2026-11-24',
    changes: [
      {
        short: 'Player pages: the right columns stay',
        full:  'A stat table too wide for the screen now gives up rare columns like HBP, SH and CS first, so H stays. A player with no league ranks no longer has an empty line under each season row.',
      },
    ],
  },
  {
    version: '1.263.0',
    date:    '2026-11-24',
    changes: [
      {
        short: 'Player pages: stat tables fit the screen',
        full:  'On a phone and in the desktop side panel, a stat table wider than the screen now drops its least used counts (3B, AB, 2B, R and so on) so AVG, OBP, SLG and OPS stay in view without scrolling sideways. Show more columns brings the rest back. Career, splits, World Cup and game log tables, in both leagues.',
      },
    ],
  },
  {
    version: '1.262.0',
    date:    '2026-11-23',
    changes: [
      {
        short: 'WPBL player pages: splits',
        full:  'A Splits table under each player’s matchups: against lefties and righties, bases empty, men on, RISP and two outs, by the count, by the inning and by lineup spot. Pitchers get the same, against left- and right-handed batters. It follows the season and the Regular / Playoffs choice.',
      },
    ],
  },
  {
    version: '1.261.0',
    date:    '2026-11-23',
    changes: [
      {
        short: 'Find: every column shows in Firefox',
        full:  'Firefox drew the Find results table with only the rank and the name; the game, result and stat columns sat far off to the right. They are back.',
      },
      {
        short: 'Find: a score column for team innings',
        full:  'A team\'s inning on Hitting shows the score before and after it, "2–6 → 9–6", and each team row leads with its mark. The Game column is wider, so "Aug 28 vs BOS" no longer runs into its result.',
      },
    ],
  },
  {
    version: '1.260.5',
    date:    '2026-11-23',
    changes: [
      {
        short: 'WPBL stats: each season under the team it was played for',
        full:  "A player traded since the season now reads under the team they played it for on the Stats boards, Charts, Home, the tracking leaders, team leaders and the fan awards. Alyssa Zettlemoyer's 2026 season is back under New York.",
      },
    ],
  },
  {
    version: '1.260.4',
    date:    '2026-11-23',
    changes: [
      {
        short: 'WPBL rosters: re-signings final',
        full:  'Every team has finished announcing re-signings. Boston kept 7, so its other 2026 players read Draft eligible in place of Not announced.',
      },
    ],
  },
  {
    version: '1.260.3',
    date:    '2026-11-23',
    changes: [
      {
        short: 'WPBL: pitcher BABIP leaves out sacrifice bunts',
        full:  "Pitcher BABIP no longer counts a sacrifice bunt as a ball in play, matching hitter BABIP. The 2026 league figure now reads the same from both sides.",
      },
      {
        short: 'Find: no rate without a denominator',
        full:  "A season with no at-bats, or no outs and nothing allowed, shows a dash for its rates in Find, as on the Players board, instead of .000 or 0.00. It no longer matches a question about that rate.",
      },
    ],
  },
  {
    version: '1.260.2',
    date:    '2026-11-23',
    changes: [
      {
        short: 'WPBL player cards: ranks match the boards',
        full:  "A rank on a player card now matches the Leaders cards and the Players board it opens. Counting stats are ranked against everyone who played, not only qualified players, and players tied on the printed figure share a place. Four 2026 cards read 5th in steals where the board has all four tied for 6th.",
      },
    ],
  },
  {
    version: '1.260.1',
    date:    '2026-11-22',
    changes: [
      {
        short: 'WPBL portraits: two recropped',
        full:  "Chloe Atkinson's and Luciana Moreno's portraits are framed like the rest of the roster. Atkinson's was small and low in the frame, and Moreno's was cut off at the chin.",
      },
    ],
  },
  {
    version: '1.260.0',
    date:    '2026-11-22',
    changes: [
      {
        short: 'WPBL portraits: 18 new team photos',
        full:  "Eighteen players have the league's newer photos in their team's cap and uniform, including Ayuri Shimano, whose photo was cut off at the chin. Their link preview cards have the new photos too.",
      },
    ],
  },
  {
    version: '1.259.0',
    date:    '2026-11-22',
    changes: [
      {
        short: 'Side panel: scrollbar at the screen edge',
        full:  'On a desktop, the scrollbar at the right edge of the screen scrolls the open player or game panel, where it scrolled the page behind it. The page still scrolls with the wheel.',
      },
    ],
  },
  {
    version: '1.258.0',
    date:    '2026-11-22',
    changes: [
      {
        short: 'WPBL rosters: shorter team cards',
        full:  'Draft eligible and Not announced start collapsed with a player count, and open on a tap. On a wide screen the cards stack in two columns with no gaps between them. A traded player is listed only by the team that got them, marked with the team they came from.',
      },
    ],
  },
  {
    version: '1.257.0',
    date:    '2026-11-22',
    changes: [
      {
        short: 'WPBL Home: 2026 leaders and award winners off',
        full:  'The offseason Home no longer shows the 2026 leaders and fan award winners while the 2027 rosters are built. Both are on the Stats and Awards pages.',
      },
    ],
  },
  {
    version: '1.256.0',
    date:    '2026-11-22',
    changes: [
      {
        short: 'WPBL rosters: Not announced',
        full:  'A 2026 player whose team has not finished announcing re-signings reads Not announced, on the rosters page and the player page. Draft eligible waits until the team has its 10 or announcements end. A team’s count of 10 reads kept, since it includes players traded for: Boston has 7, six re-signed and one by trade.',
      },
      {
        short: 'WPBL rosters: draft picks, signings and releases',
        full:  'The 2027 rosters and player pages show players drafted and not yet signed, signed or released, as the league announces them.',
      },
    ],
  },
  {
    version: '1.255.0',
    date:    '2026-11-21',
    changes: [
      {
        short: 'WPBL: traded picks and trade alerts',
        full:  'The 2027 draft card on the rosters page lists every pick that changed hands. Transactions on Home marks a trade with ⇄ and shows the team each traded pick came from. Trades can now include picks on their own and players new to the league. The Roster moves setting (formerly Re-signings) also sends a push for each trade.',
      },
      {
        short: 'WPBL: rosters page',
        full:  'The re-signing window line is gone from the rosters page, and the page keeps its shape while it loads on a return visit.',
      },
    ],
  },
  {
    version: '1.254.0',
    date:    '2026-11-21',
    changes: [
      {
        short: 'WPBL player page: clips under the game log',
        full:  'Clips now sit right under the game log on a phone and a desktop, where they were at the bottom of a phone card and above the log on a desktop. The line under a player\'s name no longer ends a row on a dot, a pitcher with a few at-bats shows "0-for-1" instead of a slash line, and a best game needs at least two of a stat (one home run or triple still counts).',
      },
    ],
  },
  {
    version: '1.253.0',
    date:    '2026-11-21',
    changes: [
      {
        short: 'WPBL: Transactions on Home',
        full:  'Home lists every 2027 roster move, newest first, in place of the season card. A trade shows each player and pick under the team that got it: Boston gets Alyssa Zettlemoyer, New York gets a 2027 6th-round pick. The rosters page and player page show the trade too.',
      },
    ],
  },
  {
    version: '1.252.0',
    date:    '2026-11-21',
    changes: [
      {
        short: 'Find: a plate appearance opens its play',
        full:  'On PAs and Innings, a tap anywhere on a row opens that play in Play-by-Play. The name still opens the player.',
      },
      {
        short: 'Find: add to the question',
        full:  'Under a question, the box adds what you type: "for BOS" or "2+ RBI" keeps the rest of the question instead of replacing it. A plate appearance’s outcome reads as the event: "Walk", "Home run", "Not a strikeout".',
      },
    ],
  },
  {
    version: '1.251.0',
    date:    '2026-11-21',
    changes: [
      {
        short: 'Notifications: read and dismissed sync',
        full:  'Signed in, a notification read or dismissed in one browser is read or dismissed in every other one, and two open tabs no longer bring back what the other dismissed. A push banner whose notification was already read here or elsewhere closes, and opening one from the lock screen marks it read.',
      },
      {
        short: 'Notifications: fixes',
        full:  'Tapping a WPBL push with the site open goes to that tab instead of opening a new window. A dismissed "photos to review" line comes back when a new photo arrives. Turning push off in one browser no longer turns it off on your other devices. Signing out clears the bell.',
      },
    ],
  },
  {
    version: '1.250.0',
    date:    '2026-11-20',
    changes: [
      {
        short: 'Find: the best stretch of games',
        full:  '"Most home runs in 5 games", "best avg over 10 games" and "8 hits in a 5-game span" rank each player’s best run of games in a row, with the dates of that run. On the board it is Stretch, under Seasons.',
      },
      {
        short: 'Find: extra innings and doubleheaders',
        full:  'Find and the search box can keep only extra-inning games ("home runs in extra inning games", "extra inning wins") or a doubleheader’s games: either one, the opener or the nightcap ("4 hits in the nightcap"). The board offers each where the season had one.',
      },
      {
        short: 'MLB Find: months from the search box',
        full:  'MLB Find takes a month and the last games from the search box too ("hr in august"), and keeps them after a refresh.',
      },
    ],
  },
  ...v1_200,
]
