// THE SEARCH BAR'S CORPUS: how a question is typed, and the row it must lead with.
//
// Loosening the wording ("most walks game" for "most walks in a game") is where a parser quietly
// starts reading one question as another, and nothing fails: the box just offers a different row. So
// every phrasing here is pinned to the row the palette puts first, in the palette's own group order
// (CommandPalette.tsx), and the misses from the Nov 10, 2026 probe are among them. Add a phrasing when
// a reader's question comes back wrong; never loosen one of these to make a change pass.
//
// The player rows come from the section's roster in the app (useWpblSearch's resolvePlayerQuestion);
// here a fixed one stands in, with a two-way player who pitches more.

import { describe, expect, it } from 'vitest'
import { paRecordQuestion, playerQuestionRows } from '../finderSearch'
import { questionRows, type ReaderKind } from '../searchReaders'
import { groupOrder, type GroupSlot } from '../searchGroupOrder'

const ROSTER = [
  { id: 'kw', name: 'Kelsie Whitmore', hits: true, pitches: true, lean: 'pitching' as const },
  { id: 'as', name: 'Ayami Sato', hits: true, pitches: true, lean: 'pitching' as const },
  { id: 'jl', name: 'Jaida Lee', hits: true, pitches: false },
  { id: 'sc', name: 'Alli Schroder', hits: false, pitches: true },
]
const CLUB: Record<string, string> = { BOS: 'Hunters', LA: 'Queens', NY: 'Heights', SF: 'Firebells' }

/** Every row the palette offers for `t` from these sources, in its group order (searchGroupOrder.ts). */
function rows(t: string): string[] {
  const named = playerQuestionRows('wpbl', t, ROSTER, id => CLUB[id] ?? id)
  const pa = paRecordQuestion('wpbl', t)
  // A plate appearance's record silences the other readers, and Find is offered only when no
  // ranking of players answered, as in the box.
  const read = pa ? [] : questionRows('wpbl', t, {}, rd => rd.kind !== 'finder')
  const ranked = read.some(r => r.kind === 'leader' || r.kind === 'position_rank')
  const finder = !ranked && !pa ? questionRows('wpbl', t, {}, rd => rd.kind === 'finder') : []
  const of = (...kinds: ReaderKind[]) => read.filter(r => kinds.includes(r.kind)).map(r => `${LABEL[r.kind]}: ${r.title}`)
  const bySlot: Partial<Record<GroupSlot, string[]>> = {
    batter_vs_pitcher: named.filter(r => r.matchup).map(r => `matchup: ${r.title}`),
    records: [...(pa ? [`record: ${pa.title}`] : []), ...of('record')],
    team_stats: of('team_rank'),
    rankings: of('scoped_rank', 'position_rank', 'leader'),
    find: [
      ...named.filter(r => !r.matchup).map(r => `find: ${r.title} (${r.subtitle})`),
      ...(named.length ? finder.filter(f => !f.subtitle.includes('Ignored:')) : finder).map(r => `find: ${r.title} (${r.subtitle})`),
    ],
  }
  return groupOrder({ plateAppearanceRecord: !!pa }).flatMap(slot => bySlot[slot] ?? [])
}

const LABEL: Record<ReaderKind, string> = {
  record: 'record', team_rank: 'team', scoped_rank: 'leader', position_rank: 'leader', leader: 'leader', finder: 'find',
}

const FIRST: [string, string][] = [
  // Records of one game, for any stat, with the grain said in full or bare.
  ['most walks in a game', 'record: Most walks in a game'],
  ['most walks game', 'record: Most walks in a game'],
  ['most bb in a game', 'record: Most walks in a game'],
  ['most walks issued in a game', 'record: Most walks allowed in a game'],
  ['most walks allowed game', 'record: Most walks allowed in a game'],
  ['most hr in a game', 'record: Most home runs in a game'],
  ['hr game', 'record: Most home runs in a game'],
  ['most home runs in one game', 'record: Most home runs in a game'],
  ['most hits game', 'record: Most hits in a game'],
  ['most rbi in one game', 'record: Most RBI in a game'],
  ['most stolen bases game', 'record: Most stolen bases in a game'],
  ['most strikeouts in a game', 'record: Most strikeouts in a game by a pitcher'],
  ['most strikeouts game', 'record: Most strikeouts in a game by a pitcher'],
  ['most hits in a game vs boston', 'record: Most hits in a game vs BOS'],
  ['longest scoreless outing', 'record: Longest scoreless outing'],
  ['most innings pitched in a game', 'record: Longest outing'],
  // Records of one inning.
  ['most strikeouts in an inning', 'find: Most strikeouts in an inning by a pitcher (Pitching, single innings)'],
  ['most strikeouts inning', 'record: Most strikeouts in an inning by a pitcher'],
  ['strikeouts inning', 'record: Most strikeouts in an inning by a pitcher'],
  ['most runs in an inning', 'find: Most runs scored in an inning (Hitting, single innings)'],
  ['most runs inning', 'record: Most runs scored in an inning'],
  ['biggest innings', 'find: Most runs scored in an inning (Hitting, single innings)'],
  ['most strikeouts in an inning 2026', 'record: Most strikeouts in an inning by a pitcher 2026'],
  // Records of one plate appearance.
  ['longest at-bat', 'record: Longest at-bat'],
  ['longest at bat', 'record: Longest at-bat'],
  ['most pitches at bat', 'record: Most pitches in a plate appearance'],
  ['most pitches in an at-bat', 'record: Most pitches in a plate appearance'],
  ['most fouls at bat', 'record: Most fouls in a plate appearance'],
  ['most runs on one play', 'record: Most runs on one play'],
  ['most strikeouts in a row', 'record: Most strikeouts in a row'],
  // The runners' rows and the sums of the hit types, at every grain that has them (Nov 10, 2026 probe:
  // "most stolen bases in an inning" offered nothing).
  ['most stolen bases in an inning', 'find: Most stolen bases in an inning (Hitting, single innings)'],
  ['most steals inning', 'record: Most stolen bases in an inning'],
  ['3 steals in an inning', 'find: 3+ stolen bases (Hitting, single innings)'],
  ['most wild pitches in an inning', 'find: Most wild pitches in an inning (Pitching, single innings)'],
  ['most pickoffs in an inning', 'find: Most pickoffs in an inning (Pitching, single innings)'],
  ['most balks in an inning', 'find: Most balks in an inning (Pitching, single innings)'],
  ['most singles in a game', 'record: Most singles in a game'],
  ['most extra base hits in an inning', 'find: Most extra-base hits in an inning (Hitting, single innings)'],
  ['most sacrifice flies in a game', 'record: Most sacrifice flies in a game'],
  // The glove's records, and a season the stats tables have no column for.
  ['most errors in a game', 'record: Most errors in a game'],
  ['most putouts game', 'record: Most putouts in a game'],
  ['most errors', 'record: Most errors'],
  ['most singles in a season', 'record: Most singles'],
  ['most baserunners allowed', 'record: Most baserunners allowed'],
  // A team's whole game, said with "by a team" or a named game; the team totals keep the season.
  ['most runs in a game by a team', 'record: Most runs scored in a game by a team'],
  ['most strikeouts in a game by a team', 'record: Most strikeouts in a game by a team'],
  ['most runs by a team', 'team: Most runs scored by a team'],
  ['teams with 15 hits', 'find: 15+ hits (Hitting, team games)'],
  ['teams that scored 10 runs', 'find: 10+ runs scored (Hitting, team games)'],
  ['shutouts', 'find: Shutouts (Pitching, team games)'],
  ['no-hitters', 'find: No-hitters (Pitching, team games)'],
  ['won by 10', 'find: Run margin at least +10 (Hitting, team games)'],
  ['lost by 8', 'find: Run margin at most -8 (Hitting, team games)'],
  ['errorless games', 'find: Errorless games (Fielding, team games)'],
  // The team in the field by the inning, and the play log's counts over a game or a season.
  ['most errors in an inning', 'find: Most errors in an inning (Fielding, single innings)'],
  ['2 errors in an inning', 'find: 2+ errors (Fielding, single innings)'],
  ['2 errors in an inning by a team', 'find: 2+ errors (Fielding, team innings)'],
  ['most errors in an inning by a team', 'record: Most errors in an inning by a team'],
  // A position is where a fielder's inning was played.
  ['errors at shortstop', 'find: Errors at shortstop (Fielding, single innings)'],
  ['2 errors by a catcher in an inning', 'find: 2+ errors at catcher (Fielding, single innings)'],
  ['putouts at 1b', 'find: Putouts at first base (Fielding, single innings)'],
  ['assists by shortstops', 'find: Assists at shortstop (Fielding, single innings)'],
  ['most pickoffs in a game', 'record: Most pickoffs in a game'],
  ['most pickoffs', 'record: Most pickoffs'],
  ['most pitches seen in a game', 'record: Most pitches seen in a game'],
  ['100 pitches', 'find: 100+ pitches thrown (Pitching, single games)'],
  // A runner, named in the clause and matched to the batter it is.
  ['most times picked off', 'record: Most picked off'],
  ['picked off in a game', 'record: Most picked off in a game'],
  ['steals of home', 'find: Steals of home (Hitting, single games)'],
  ['most steals of home', 'record: Most steals of home'],
  // A player and a team or a place.
  ['Sato vs hunters', 'find: Ayami Sato vs Hunters (pitching games) (Pitching, single games)'],
  ['sato vs boston', 'find: Ayami Sato vs Hunters (pitching games) (Pitching, single games)'],
  ['sato at boston', 'find: Ayami Sato vs Hunters, on the road (pitching games) (Pitching, single games)'],
  ['jaida lee at home', 'find: Jaida Lee at home (games) (Hitting, single games)'],
  // A batter and a pitcher.
  ['lee vs schroder', 'matchup: Jaida Lee vs Alli Schroder'],
  ['lee off schroder', 'matchup: Jaida Lee vs Alli Schroder'],
  ['schroder vs lee', 'matchup: Jaida Lee vs Alli Schroder'],
  ['whitmore facing schroder', 'matchup: Kelsie Whitmore vs Alli Schroder'],
  ['lee home runs off schroder', 'matchup: Jaida Lee vs Alli Schroder: Home run'],
  // One player's question.
  ['jaida lee 3 hit games', 'find: Jaida Lee: 3+ hits (Hitting, single games)'],
  ['lee 2 hr games', 'find: Jaida Lee: 2+ home runs (Hitting, single games)'],
  ['schroder 3 strikeouts in an inning', 'find: Alli Schroder: 3+ strikeouts (Pitching, single innings)'],
  ['schroder strikeouts inning', 'find: Alli Schroder: most strikeouts in an inning (Pitching, single innings)'],
  ['lee home runs on 0-2', 'find: Jaida Lee: Home run, 0-2 count (Hitting, plate appearances)'],
  ['most hr in a game by jaida lee', 'find: Jaida Lee: most home runs in a game (Hitting, single games)'],
  ['most walks in a game by lee', 'find: Jaida Lee: most walks in a game (Hitting, single games)'],
  // A stat against a team or at a place, with no number.
  ['home runs off boston', 'leader: Most home runs vs BOS'],
  ['hr at home', 'leader: Most home runs at home'],
  ['hr off boston at home', 'leader: Most home runs vs BOS at home'],
  ['most strikeouts at home 2026', 'leader: Most strikeouts at home 2026'],
  ['avg vs boston', 'team: Boston Hunters team batting average'],
  ['boston hr', 'team: Boston Hunters team home runs'],
  // Season rankings stay rankings.
  ['most hr', 'leader: Most home runs'],
  ['era leaders', 'leader: Lowest ERA'],
  ['top 10 ops', 'leader: Highest OPS'],
  ['fewest walks allowed', 'leader: Fewest walks allowed'],
  ['most games played', 'leader: Most games played'],
  // Counts in one game, with or without the filler words.
  ['3 hr game', 'find: 3+ home runs (Hitting, single games)'],
  ['3 hr in game', 'find: 3+ home runs (Hitting, single games)'],
  ['5 k game', 'find: 5+ strikeouts by a pitcher (Pitching, single games)'],
  ['5 strikeouts no walks', 'find: 5+ strikeouts and 0 walks allowed (Pitching, single games)'],
  ['5 k 0 bb', 'find: 5+ strikeouts and 0 walks allowed (Pitching, single games)'],
  ['4-for-4', 'find: 4 hits and 4 at-bats (Hitting, single games)'],
  ['2 hits vs sf at home', 'find: 2+ hits (Hitting, single games · vs SF · at home)'],
  ['5 innings no walks', 'find: Innings pitched at least 5.0 and 0 walks allowed (Pitching, single games)'],
  // Innings and plate appearances.
  ['3 strikeouts in an inning', 'find: 3+ strikeouts by a pitcher (Pitching, single innings)'],
  ['3 strikeouts inning', 'find: 3+ strikeouts by a pitcher (Pitching, single innings)'],
  ['immaculate inning', 'find: Immaculate innings (Pitching, single innings)'],
  ['comebacks', 'find: Comebacks (Hitting, single innings)'],
  ['two-out rallies', 'find: Two-out rallies (Hitting, single innings)'],
  ['hr on 0-2', 'find: Home run, 0-2 count (Hitting, plate appearances)'],
  ['home run 0-2 count', 'find: Home run, 0-2 count (Hitting, plate appearances)'],
  ['walks bases loaded', 'find: Bases-loaded walks (Hitting, plate appearances)'],
  ['bases loaded walks', 'find: Bases-loaded walks (Hitting, plate appearances)'],
  ['grand slams 2026', 'find: Grand slams (Hitting, plate appearances · 2026)'],
  ['hits risp', 'find: Hits with runners in scoring position (Hitting, plate appearances)'],
  ['walk-offs', 'find: Walk-offs (Hitting, plate appearances)'],
  ['back-to-back home runs', 'find: Back-to-back home runs (Hitting, plate appearances)'],
  ['5 strikeouts in a row', 'find: 5+ strikeouts in a row (Pitching, plate appearances)'],
  ['10 pitch at bats', 'find: 10+ pitches seen (Hitting, plate appearances)'],
  ['hr at bat', 'find: Home run (Hitting, plate appearances)'],
  ['walks plate appearance', 'find: Walk (Hitting, plate appearances)'],
  // Seasons.
  ['300 hitters', 'find: Batting average at least .300 (Hitting, season totals)'],
  ['era between 2 and 3', 'find: ERA at least 2.00 and ERA at most 3.00 (Pitching, season totals)'],
  ['100 at bats', 'find: 100+ at-bats (Hitting, season totals)'],
  // Wrong answers from the Nov 10, 2026 replay of logged misses. A double play in one game is the
  // fielders' (the season ranking's GIDP stays beside it); "era" is no earned run ("er" then "a"); a
  // half-typed tail stays out of a record's title.
  ['most double plays in a game', 'record: Most double plays turned in a game'],
  ['most dp in a game', 'record: Most double plays turned in a game'],
  ['most grounded into double plays in a game', 'record: Most grounded into dp in a game'],
  ['sato era vs hunters', 'find: Ayami Sato ERA vs Hunters (seasons) (Pitching, season totals)'],
  ['jaida lee hr at home', 'find: Jaida Lee home runs at home (seasons) (Hitting, season totals)'],
  ['most fouls in a', 'record: Most fouls in a plate appearance'],
  ['most fouls on', 'record: Most fouls in a plate appearance'],
  // Named games, the plays the log names, and the streaks (Nov 10, 2026).
  ['cycle', 'find: Cycles (Hitting, single games)'],
  ['hit for the cycle', 'find: Cycles (Hitting, single games)'],
  ['complete games', 'find: Complete games (Pitching, single games)'],
  ['complete game shutouts', 'find: Complete-game shutouts (Pitching, single games)'],
  ['5 complete games', 'find: 5+ complete games (Pitching, season totals)'],
  ['quality starts', 'find: Quality starts (Pitching, single games)'],
  ['perfect games', 'find: Perfect games (Pitching, team games)'],
  ['leadoff home runs', 'find: Leadoff home runs (Hitting, plate appearances)'],
  ['home runs leading off the game', 'find: Home runs leading off the game (Hitting, plate appearances)'],
  ['pinch hits', 'find: Pinch hits (Hitting, plate appearances)'],
  ['pinch hit home runs', 'find: Pinch-hit home runs (Hitting, plate appearances)'],
  ['bunt hits', 'find: Bunt hits (Hitting, plate appearances)'],
  ['infield hits', 'find: Infield hits (Hitting, plate appearances)'],
  ['longest hitting streak', 'find: Hitting streaks (Hitting, single games)'],
  ['10 game hitting streaks', 'find: 10+ hitting streak (Hitting, single games)'],
  ['on base streak', 'find: On-base streaks (Hitting, single games)'],
  ['most consecutive hits', 'find: Hits in a row (Hitting, plate appearances)'],
  // The cuts: an arm, a span, the last N games, and a team's record.
  ['avg vs lefties', 'leader: Highest batting average vs LHP'],
  ['home runs off lhp', 'leader: Most home runs vs LHP'],
  ['ops vs righties', 'leader: Highest OPS vs RHP'],
  ['hr since august', 'leader: Most home runs since Aug 1'],
  ['era in august', 'leader: Lowest ERA in August'],
  // The other end of a rate, asked for (Dec 6, 2026): "lowest" was read and thrown away.
  ['lowest avg with risp', 'leader: Lowest batting average with RISP'],
  ['worst avg vs lefties', 'leader: Lowest batting average vs LHP'],
  ['lowest ops at home', 'leader: Lowest OPS at home'],
  ['lowest team avg with risp', 'leader: Lowest batting average with RISP by a team'],
  ['highest era at home', 'leader: Highest ERA at home'],
  // A team and an arm or a situation with no stat: the team's own line, then its hitters (Dec 6,
  // 2026). It opened the team's page and dropped the cut. A place or a span is the team's record.
  ['hunters vs lhp', 'leader: Boston Hunters vs LHP'],
  ['hunters with risp', 'leader: Boston Hunters with RISP'],
  ['hunters in august', 'find: Hunters record August (Team games)'],
  ['2 hits in september', 'find: 2+ hits (Hitting, single games · September)'],
  ['3 strikeouts last 5 games', 'find: 3+ strikeouts by a pitcher (Pitching, single games · last 5 games)'],
  ['whitmore last game', 'find: Kelsie Whitmore last game (pitching games) (Pitching, single games)'],
  ['jaida lee in september', 'find: Jaida Lee September (games) (Hitting, single games)'],
  ['jaida lee avg vs lefties', 'find: Jaida Lee batting average vs LHP (Hitting, season totals)'],
  // A rate in a split is the split's season line with the rate named (Dec 6, 2026).
  ['jaida lee avg with risp', 'find: Jaida Lee batting average with RISP (Hitting, season totals)'],
  // A pitcher's season by the batter's side or the inning, and the OPS held to where an ERA means
  // nothing (Dec 2026).
  ['era vs lefties', 'leader: Lowest ERA vs left-handed batters'],
  ['lowest era vs lhb', 'leader: Lowest ERA vs left-handed batters'],
  ['era in the 7th', 'leader: Lowest ERA in the 7th'],
  ['era with risp', 'leader: Lowest OPS against with RISP'],
  ['baa vs righties', 'leader: Lowest batting average against vs right-handed batters'],
  ['schroder era vs lefties', 'find: Alli Schroder ERA vs left-handed batters (Pitching, season totals)'],
  ['sato era in the 7th', 'find: Ayami Sato ERA in the 7th (Pitching, season totals)'],
  // What hitters did against a pitcher with no split, which no Stats board column holds; "ops" alone
  // stays the hitters'.
  ['lowest ops against', 'leader: Lowest OPS against'],
  ['baa leaders', 'leader: Lowest batting average against'],
  ['ops against 2026', 'leader: Lowest OPS against 2026'],
  ['ops', 'leader: Highest OPS'],
  // A team's staff in a split: one team's own line, else every team ranked.
  ['hunters era vs lefties', 'leader: Boston Hunters ERA vs left-handed batters'],
  ['team era vs lefties', 'leader: Lowest ERA vs left-handed batters by a team'],
  ['team ops against with risp', 'leader: Lowest OPS against with RISP by a team'],
  ['team era with risp', 'leader: Lowest OPS against with RISP by a team'],
  ['hunters home record', 'find: Hunters record at home (Team games)'],
  ['queens last 10', 'find: Queens record last 10 games (Team games)'],
  ['heights record vs queens', 'find: Heights record vs Queens (Team games)'],
  // The verbs a line is told in, the homers by who was on, and the named lines (Nov 10, 2026 probe:
  // "hit 2 home runs" was two hits, "2 run homer" two runs scored, "one run games" a run scored).
  ['hit 2 home runs', 'find: 2+ home runs (Hitting, single games)'],
  ['drove in 5 runs', 'find: 5+ runs batted in (Hitting, single games)'],
  ['gave up 3 home runs', 'find: 3+ home runs allowed (Pitching, single games)'],
  ['struck out 10 batters', 'find: 10+ strikeouts (Pitching, single games)'],
  ['walked 5 batters', 'find: 5+ walks allowed (Pitching, single games)'],
  ['stole 2 bases', 'find: 2+ stolen bases (Hitting, single games)'],
  ['caught stealing twice', 'find: 2+ caught stealing in a game (Hitting, single games)'],
  ['most k\'s', 'leader: Most strikeouts by a pitcher'],
  ['hr and a triple', 'find: Home runs and triples (Hitting, single games)'],
  ['2 run homer', 'find: Two-run home runs (Hitting, plate appearances)'],
  ['solo home runs', 'find: Solo home runs (Hitting, plate appearances)'],
  ['first pitch home runs', 'find: First-pitch home runs (Hitting, plate appearances)'],
  ['two out rbi', 'find: Two-out RBI (Hitting, plate appearances)'],
  ['walk off wins', 'find: Walk-offs (Hitting, plate appearances)'],
  ['one run games', 'find: One-run games (Hitting, team games)'],
  ['one run losses', 'find: One-run losses (Hitting, team games)'],
  ['golden sombrero', 'find: Golden sombreros (Hitting, single games)'],
  ['maddux', 'find: Madduxes (Pitching, single games)'],
  ['relievers with 3 ks', 'find: 3+ strikeouts and 0 games started (Pitching, single games)'],
  ['road avg', 'leader: Highest batting average on the road'],
  ['home era', 'leader: Lowest ERA at home'],
  // A hitter's season against one pitcher or in one situation, summed from the plate appearances.
  ['hr off whitmore', 'find: Most home runs off Kelsie Whitmore (Hitting, season totals)'],
  ['3 hits off whitmore', 'find: 3+ hits off Kelsie Whitmore (Hitting, season totals)'],
  ['avg against schroder', 'find: Highest batting average off Alli Schroder (Hitting, season totals)'],
  ['risp avg', 'leader: Highest batting average with RISP'],
  ['avg with runners in scoring position', 'leader: Highest batting average with RISP'],
  ['ops with 2 outs', 'leader: Highest OPS with 2 outs'],
  ['avg with the bases loaded', 'leader: Highest batting average with the bases loaded'],
  ['avg on 0-2', 'leader: Highest batting average on 0-2'],
  ['lee hr off whitmore', 'matchup: Jaida Lee vs Kelsie Whitmore: Home run'],
  // A RUN WITH TWO OUT IS THE TEAM'S, and "team" ranks the teams (Nov 10, 2026: "two out runs team"
  // listed every two-out plate appearance with both "runs" and "team" unused). The rules it showed:
  // a stat and a situation in either order are one question ("two out runs", "runs with 2 outs");
  // a word the reading would drop means the reading is wrong, not the word; and a team word turns a
  // ranking into the teams' one, a count in a situation included.
  ['two out runs team', 'leader: Most two-out runs by a team'],
  ['two out runs', 'leader: Most two-out runs by a team'],
  ['2-out runs', 'leader: Most two-out runs by a team'],
  ['runs with 2 outs', 'leader: Most two-out runs by a team'],
  ['team runs with two outs', 'leader: Most two-out runs by a team'],
  ['runs scored with two outs by team', 'leader: Most two-out runs by a team'],
  ['two out runs vs boston', 'leader: Most two-out runs vs BOS by a team'],
  ['boston two out runs', 'leader: Most two-out runs for BOS'],
  ['innings with two out runs', 'find: Two-out runs (Hitting, single innings)'],
  ['team avg with 2 outs', 'leader: Highest batting average with 2 outs by a team'],
  ['team hits with risp', 'leader: Most hits with RISP by a team'],
  ['team ops with runners on', 'leader: Highest OPS with runners on by a team'],
  // A batter's runs driven in with two out stay the plays, and a rally stays the innings.
  ['two out rbi', 'find: Two-out RBI (Hitting, plate appearances)'],
  // "MOST" OF A KIND OF PLATE APPEARANCE RANKS THE HITTERS (Nov 20, 2026): the RBI are the scorer's,
  // read off each play, so a season of them can be cut by the situation, and "most grand slams" sums
  // each hitter's bases-loaded home runs. Before, each listed the plays and left the counting to you.
  ['most 2 out rbi', 'leader: Most runs batted in with 2 outs'],
  ['two out rbi leaders', 'leader: Most two-out RBI'],
  ['most rbi with risp', 'leader: Most runs batted in with RISP'],
  ['most rbi with the bases loaded', 'leader: Most runs batted in with the bases loaded'],
  ['most rbi vs rhp', 'leader: Most runs batted in vs RHP'],
  ['most grand slams', 'leader: Most grand slams'],
  ['most two run homers', 'leader: Most two-run home runs'],
  ['most leadoff home runs', 'leader: Most leadoff home runs'],
  ['most walk-off hits', 'leader: Most walk-off hits'],
  ['most pinch hit home runs', 'leader: Most pinch-hit home runs'],
  ['grand slams', 'find: Grand slams (Hitting, plate appearances)'],
  ['two out rally', 'find: Two-out rallies (Hitting, single innings)'],
  // The count's splits and the order (Dec 2026): a ranking cut by each, a list of the trips, and a
  // player's own split as the season line there.
  ['avg ahead in the count', 'leader: Highest batting average ahead in the count'],
  ['ops when the pitcher is ahead', 'leader: Highest OPS behind in the count'],
  ['obp in even counts', 'leader: Highest on-base percentage in even counts'],
  ['slg after 1-0', 'leader: Highest slugging percentage after 1-0'],
  ['ops 3rd time through the order', 'leader: Highest OPS the 3rd time through'],
  ['avg second time facing the pitcher', 'leader: Highest batting average the 2nd time through'],
  ['most hr after a walk', 'leader: Most home runs after a walk'],
  ['hr ahead in the count', 'find: Home run, hitter ahead (Hitting, plate appearances)'],
  ['walks after a home run', 'find: Walk, after a home run (Hitting, plate appearances)'],
  ['jaida lee ahead in the count', 'find: Jaida Lee: Hitter ahead (seasons) (Hitting, season totals)'],
  ['jaida lee 3rd time through', 'find: Jaida Lee: 3rd time through (seasons) (Hitting, season totals)'],
  // The Dec 6, 2026 probe's wrong answers. A team's leader answered the team's total, two teams
  // compared answered one of them, and a verb or a split word changed the stat.
  ['who leads the hunters in hr', 'leader: Most home runs, Boston Hunters'],
  ['heights era leader', 'leader: Lowest ERA, New York Heights'],
  ['best hitter on the hunters', 'leader: Highest wRC+, Boston Hunters'],
  ['firebells best pitcher', 'leader: Most pitching WAR, San Francisco Firebells'],
  ['hunters or queens more hr', 'team: Boston Hunters or Los Angeles Queens: home runs'],
  ['queens or heights better era', 'team: Los Angeles Queens or New York Heights: ERA'],
  ['which team scores the most', 'team: Most runs scored by a team'],
  ['which team allows the most runs', 'team: Most runs allowed by a team'],
  ['who strikes out the most', 'leader: Most strikeouts'],
  ['most strikeouts as a pitcher', 'leader: Most strikeouts'],
  ['best hitter vs lefties', 'leader: Highest OPS vs LHP'],
  ['best hitter with risp', 'leader: Highest OPS with RISP'],
  ['best pitcher vs lefties', 'leader: Lowest OPS against vs left-handed batters'],
  ['best hitter in the league', 'leader: Highest wRC+'],
  ['fastest player', 'leader: Most baserunning runs'],
  ['jaida lee season high hits', 'find: Jaida Lee: most hits in a game (Hitting, single games)'],
  ['jaida lee stats vs lhp', 'find: Jaida Lee vs LHP (Hitting, season totals)'],
  // The hand picks the side of a two-way player who pitches more (Dec 28, 2026).
  ['whitmore stats vs lhp', 'find: Kelsie Whitmore vs LHP (Hitting, season totals)'],
  ['whitmore vs left-handed pitching', 'find: Kelsie Whitmore vs LHP (Hitting, season totals)'],
  ['whitmore vs lhb', 'find: Kelsie Whitmore vs left-handed batters (Pitching, season totals)'],
  ['whitmore vs right-handed hitting', 'find: Kelsie Whitmore vs right-handed batters (Pitching, season totals)'],
  ['whitmore vs lefties', 'find: Kelsie Whitmore vs left-handed batters (Pitching, season totals)'],
  ['most hits in any games played', 'record: Most hits in a game ever'],
  ['most hits in any game', 'record: Most hits in a game ever'],
  ['most hits in any one game', 'record: Most hits in a game ever'],
  // A team's leaders for any lead word, and both sides of a game's record (Dec 8, 2026 owner notes).
  ['highest average firebells', 'leader: Highest batting average, San Francisco Firebells'],
  ['lowest era hunters', 'leader: Lowest ERA, Boston Hunters'],
  ['most hits firebells', 'leader: Most hits, San Francisco Firebells'],
  ['fewest walks queens', 'leader: Fewest walks, Los Angeles Queens'],
  ['who leads the heights', 'leader: Most WAR, New York Heights'],
  ['highest war firebells', 'leader: Most WAR, San Francisco Firebells'],
  ['most ground balls in a game', 'record: Most ground balls in a game by a batter'],
  ['most fly balls in a game', 'record: Most fly balls in a game by a batter'],
  ['most line drives in a game', 'record: Most line drives in a game by a batter'],
  ['most ground balls induced in a game', 'record: Most ground balls in a game'],
]

describe('the search bar corpus', () => {
  it.each(FIRST)('"%s" leads with %s', (text, first) => {
    expect(rows(text)[0]).toBe(first)
  })

  // The difference between two rows was at the end of a subtitle a phone cuts off (Nov 10, 2026 audit).
  it('never offers two rows with the same title', () => {
    for (const [text] of FIRST) {
      const titles = rows(text).map(r => r.replace(/ \([^()]*\)$/, ''))
      expect(titles.filter((t, i) => titles.indexOf(t) !== i), text).toEqual([])
    }
  })

  // One plate appearance is one line on each side, so the pitchers' reading is the same plays.
  it('offers one row for a plate-appearance event, and both sides once a team cuts it', () => {
    expect(rows('grand slams')).toEqual(['find: Grand slams (Hitting, plate appearances)'])
    expect(rows('full count')).toEqual(['find: Full counts (Hitting, plate appearances)'])
    expect(rows('grand slams vs boston')).toHaveLength(2)
  })

  it("offers a team's line in a cut, then its hitters", () => {
    expect(rows('hunters vs lhp')).toEqual(['leader: Boston Hunters vs LHP', 'leader: Boston Hunters hitters vs LHP'])
  })

  // Words that could mean either: both readings, the team's own total first.
  it('offers both readings of a stat against a team', () => {
    expect(rows('hr vs boston')).toEqual(expect.arrayContaining(['team: Boston Hunters team home runs', 'leader: Most home runs vs BOS']))
    expect(rows('hits against hunters')).toEqual(expect.arrayContaining(['team: Boston Hunters team hits', 'leader: Most hits vs BOS']))
  })

  // A record is one side: a pitcher's is asked with a pitcher's word.
  // A TEAM'S LEADERS for any lead word (Dec 8, 2026): "highest average firebells" listed one team
  // line, and "who leads the firebells" nothing. The team's total stays with "team" said.
  it("reads a superlative and a team as the team's leaders", () => {
    const F = 'San Francisco Firebells'
    expect(rows('highest average firebells')[0]).toBe(`leader: Highest batting average, ${F}`)
    expect(rows('firebells highest average')[0]).toBe(`leader: Highest batting average, ${F}`)
    expect(rows('who has the highest average on the firebells')[0]).toBe(`leader: Highest batting average, ${F}`)
    expect(rows('lowest era firebells')[0]).toBe(`leader: Lowest ERA, ${F}`)
    expect(rows('most hits firebells')[0]).toBe(`leader: Most hits, ${F}`)
    expect(rows('highest war firebells')[0]).toBe(`leader: Most WAR, ${F}`)
    expect(rows('who leads the firebells')).toEqual([`leader: Most WAR, ${F}`, `leader: Highest OPS, ${F}`, `leader: Lowest ERA, ${F}`])
    expect(rows('highest team avg firebells')[0]).toBe(`team: ${F} team batting average`)
    expect(rows('firebells team avg')[0]).toBe(`team: ${F} team batting average`)
    // An opponent is the ranking against it, and one game is a record.
    expect(rows('most hr vs firebells')).not.toContain(`leader: Most home runs, ${F}`)
    expect(rows('most hits in a game firebells')[0]).toBe('record: Most hits in a game for SF')
    // No stats-table column: Find's season record.
    expect(rows('most singles firebells')[0]).toBe('record: Most singles for SF')
  })

  // A game's record on both sides, the stat's own lean first (Dec 8, 2026), and one side once a word
  // names it.
  it('offers both sides of a game record, and keeps to the side its words name', () => {
    expect(rows('most hr in a game').slice(0, 2)).toEqual(['record: Most home runs in a game', 'record: Most home runs allowed in a game'])
    expect(rows('most ground balls in a game').slice(0, 2))
      .toEqual(['record: Most ground balls in a game by a batter', 'record: Most ground balls in a game by a pitcher'])
    expect(rows('most strikeouts in a game').slice(0, 2))
      .toEqual(['record: Most strikeouts in a game by a pitcher', 'record: Most strikeouts in a game by a batter'])
    expect(rows('most home runs allowed in a game')).not.toContain('record: Most home runs in a game')
    expect(rows('most ground balls induced in a game')[0]).toBe('record: Most ground balls in a game')
    expect(rows('most strikeouts by a batter in a game')).toEqual(['record: Most strikeouts in a game'])
    // A team's night and a season stay one side.
    expect(rows('most strikeouts in a game by a team').filter(r => r.startsWith('record'))).toHaveLength(1)
    expect(rows('most line drives in a game').some(r => /batted in/i.test(r))).toBe(false)
  })

  // Nothing at all for a plain name, a name and a bare stat (the player row answers those), or a
  // team alone (the team row does).
  // The fewest of something in one game is no record, whichever reader takes the words.
  it('reads no record for the fewest', () => {
    expect(rows('fewest errors in a game')).not.toContain('record: Most errors in a game')
  })

  // A count with no number is every one of them once a team, a place or a year is beside it, each
  // its own plate appearance where the log can list them (Nov 11, 2026). The team's total leads.
  it('reads a team\'s count with no number as every one of them', () => {
    expect(rows('hunters doubles')).toEqual(['team: Boston Hunters team doubles', 'find: Hunters doubles (Hitting, plate appearances)'])
    expect(rows('home runs vs sf')).toContain('find: Home runs vs Firebells (Hitting, plate appearances)')
    expect(rows('hunters stolen bases')).toContain('find: Hunters stolen bases (Hitting, single games)')
    expect(rows('hunters strikeouts')).toContain('find: Hunters strikeouts by a pitcher (Pitching, plate appearances)')
    // Alone, it is a word to define and a board to rank; beside a name, the player row's.
    for (const t of ['doubles', 'home runs', 'lee doubles']) expect(rows(t).filter(r => r.startsWith('find:')), t).toEqual([])
  })

  it('leaves names and teams to the name search', () => {
    for (const t of ['jaida lee', 'lee hr', 'boston hunters']) expect(rows(t), t).toEqual([])
  })
})
