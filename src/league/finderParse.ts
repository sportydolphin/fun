import { FINDER_STRETCH_MAX, finderFields, finderStretchBar, finderLowerBetter, parseFinderValue, PA_CUT_KEYS, PA_SEASON_KEYS, PIT_OPP_KEYS, PIT_PA_SEASON_KEYS, pitchingEraCut, pitchingPaSeasonKey, SITUATION_KEYS } from './finder'
import type { FinderBoardSide, FinderCondition, FinderOp, FinderPer, FinderQuery, FinderSide, FinderVenue } from './finder'
import { editDistance } from '../lib/fuzzyName'
import type { PlayerPart } from '../lib/playerParts'
import { positionFilterDef, type PositionFilter } from './positionFilter'
// THE READERS THE SEARCH BOX RUNS ON EVERY KEY ARE KEPT PER TEXT (src/lib/textMemo.ts): each export below
// that answers `cached(...Fresh)` is its `...Fresh` twin, read once per question. Not the readers of a
// day (`parseGameQuery`, `parseSlateQuery`, `typedDay`), whose answer moves with the clock.
import { cached } from '../lib/textMemo'

/**
 * A finder question typed as words: "5 strikeouts no walks", "3+ hits vs SF", "4-for-4 at home".
 *
 * WHY A PARSER AND NOT A SMARTER BOARD. The Find board answers any of these, but only after the
 * reader has found the board, picked a side, added a row per condition and chosen a field, an
 * operator and a number in each. The question was a sentence in their head the whole time. This
 * turns the sentence into the board's own query, and the board does the rest: the result is a
 * link to `?board=find&q=...`, so what the reader lands on is the ordinary, editable board with
 * the conditions filled in, never a second results view that has to be kept in step with it.
 *
 * IT ONLY EVER SUGGESTS. Its output is a row in the search list that says in words what it
 * understood ("Strikeouts at least 5 and Walks allowed exactly 0, pitching"), so a misreading is
 * visible before anyone acts on it, and the cost of one is a row the reader does not pick. That is
 * what licenses the loose grammar below, and also why it gives up rather than guessing when a
 * number has no stat beside it: nothing is suggested, and the search falls back to names.
 *
 * TWO SIDES, BECAUSE "5 STRIKEOUTS" IS TWO QUESTIONS (three where the section has a Fielding side:
 * "2 double plays" is a batter's or a fielder's). A pitcher who struck five out and a batter
 * who struck out five times are both lines the finder can find. So it returns every side the
 * words can be read on, best first: a stat only one side records (innings, RBI) or a word like
 * "allowed" settles it, and otherwise each stat leans the way a fan usually means it (strikeouts
 * toward the pitcher, home runs toward the hitter).
 *
 * AND TWO GRAINS, A GAME OR A SEASON, decided the same way. "5 home runs on the season" says so,
 * and so does a rate (".300 hitters", "ERA under 3"), which one game cannot have. Unsaid, the number
 * decides: nobody has hit five home runs in a game, so "5 home runs" is a season question, while "3
 * home runs" could be either and is offered both ways, the night first. A count no bigger than a
 * good night ("3 hits") is offered as a game alone, since a season of three hits is everybody.
 *
 * LEAGUE-NEUTRAL like the engine, so the teams come in as data: WPBL's four and MLB's thirty
 * differ only in their names.
 */

export interface FinderClubAlias {
  /** The id the finder query takes for this team (`teamId` / `oppId`). */
  id: string
  /** Every way a reader might write it, any case: "SF", "San Francisco", "Firebells". */
  names: string[]
}

/** A span of the season, the last N games, the other player's hand, extra-inning games, a
 *  doubleheader's, or a stretch of N straight games, when said: the query's own fields, so the parse
 *  and the engine cannot disagree about their shape. */
type ParsedCuts = Pick<FinderQuery, 'from' | 'to' | 'last' | 'hand' | 'extra' | 'dh' | 'stretch'>

export interface ParsedFinder extends ParsedCuts {
  side: FinderBoardSide
  per: FinderPer
  conditions: FinderCondition[]
  /** Fielding by the inning, filed under the team ("most errors in an inning by a team"). */
  byClub?: boolean
  teamId: string | null
  oppId: string | null
  venue: FinderVenue
  /** Words the parser could not place, in the order typed. The board has no way to ask about a
   *  player by name, so "Whitmore 2 hr" is a question about everyone's two-homer games, and the
   *  suggestion has to say it dropped the name rather than answer a different question quietly. */
  ignored: string[]
  /** A year typed with the question ("3 hr games 2025"), or null for the board's own season. */
  season: number | null
  /** The stat was said with no number ("Hunters doubles"), and read as at least one. */
  bare?: boolean
  /** The postseason was asked for ("triples in the playoffs"): the board's Playoffs slice. */
  post?: boolean
}

/** One word or phrase for a stat, and the field it means on each side that records it. Whether a
 *  field needs a season (a rate, games played) is the engine's to say, not the alias's. */
export interface StatAlias { hitting?: string; pitching?: string; fielding?: string; overall?: string; lean?: FinderSide }

/** A side a stats table ranks on: the bat, the arm, or a player's whole game (WPBL's WAR). */
export type RankSide = FinderSide | 'overall'

// Phrases a reader uses for each box-score number, keyed by the finder's own field keys
// (src/league/finder.ts). A phrase that names a stat on one side only, "runs batted in" or "earned
// runs", is what decides the side on its own. "allowed" phrases are spelled out rather than
// stripped, because "hits" and "hits allowed" mean different lines.
const STAT_ALIASES: Record<string, StatAlias> = {}
const both = (h: string, p: string, lean?: FinderSide): StatAlias => ({ hitting: h, pitching: p, lean })
const add = (alias: StatAlias, ...phrases: string[]) => { for (const p of phrases) STAT_ALIASES[p] = alias }

add(both('h', 'h'), 'hits', 'hit', 'h')
add(both('r', 'r'), 'runs', 'run', 'r')
add(both('bb', 'bb'), 'walks', 'walk', 'bb', 'bases on balls', 'base on balls', 'walks drawn')
add(both('so', 'so', 'pitching'), 'strikeouts', 'strikeout', 'strike outs', 'k', 'ks', 'so', 'punchouts')
add(both('hr', 'hr', 'hitting'), 'home runs', 'home run', 'homers', 'homer', 'hr', 'hrs', 'homeruns', 'homerun',
  // How fans say it ("most dingers" found nothing, search scorecard, Dec 1, 2026).
  'dingers', 'dinger', 'bombs', 'taters', 'long balls')
add(both('hbp', 'hbp'), 'hbp', 'hit by pitch', 'hit by pitches')
add({ hitting: 'ab' }, 'at bats', 'at bat', 'ab', 'abs')
add({ hitting: 'tb' }, 'total bases', 'tb')
add({ hitting: '2b' }, 'doubles', 'double', '2b')
add({ hitting: '3b' }, 'triples', 'triple', '3b')
add({ hitting: 'rbi' }, 'rbi', 'rbis', 'runs batted in', 'ribbies')
add({ hitting: 'r' }, 'runs scored')
add({ hitting: 'sb' }, 'stolen bases', 'stolen base', 'steals', 'steal', 'sb', 'sbs', 'swipes')
add(both('cs', 'cs', 'hitting'), 'caught stealing', 'cs')
// A runner picked off, or a pitcher's pickoffs: the play log's, so an inning's only.
add(both('pk', 'pk', 'pitching'), 'pickoffs', 'pickoff', 'pick offs', 'pick off')
add({ hitting: 'pk' }, 'picked off', 'times picked off')
add({ hitting: 'sbh' }, 'steals of home', 'steal of home', 'stole home', 'stolen bases of home', 'home steals')
// Sums of the hit types. Not "1b", "sf" or "sh": first base, San Francisco and a typo come first.
add({ hitting: '1b' }, 'singles')
add({ hitting: 'xbh' }, 'extra base hits', 'extra base hit', 'xbh', 'xbhs', 'extra bases hits')
add({ hitting: 'sf' }, 'sacrifice flies', 'sacrifice fly', 'sac flies', 'sac fly')
add({ hitting: 'sh' }, 'sacrifice bunts', 'sacrifice bunt', 'sac bunts', 'sac bunt', 'sacrifice hits', 'sacrifices')
// A batter's bunts and the kinds of hit no box score splits out, counted off the play log for a game
// or a season ("most bunts", "most infield hits"). A plate appearance has these as yes-or-no flags,
// read by PA_PHRASES before any alias. Not the singular "bunt", one letter from Kate Blunt.
add({ hitting: 'bunts' }, 'bunts', 'bunt attempts', 'times bunted')
add({ hitting: 'bunth' }, 'bunt hits', 'bunt hit', 'bunt singles')
add({ hitting: 'ifhs' }, 'infield hits', 'infield hit', 'infield singles')
add({ hitting: 'phh' }, 'pinch hits', 'pinch-hits')
// RetroWPBL's (PlayDetails): how the ball left the bat and the foul tips, a batter's own or those
// against a pitcher, counted off the plate appearances. The singulars are PA_PHRASES' flags.
add(both('gbs', 'gbs', 'hitting'), 'ground balls', 'groundballs', 'grounders')
add(both('lds', 'lds', 'hitting'), 'line drives', 'linedrives', 'liners')
add(both('fbs', 'fbs', 'hitting'), 'fly balls', 'flyballs')
add(both('pus', 'pus', 'hitting'), 'pop ups', 'pop-ups', 'popups', 'pop flies')
add(both('ftips', 'ftips', 'hitting'), 'foul tips')
// A pitcher's own words for them: "most ground balls induced in a game" read as nothing until Dec 8, 2026.
add({ pitching: 'gbs' }, 'ground balls induced', 'grounders induced', 'ground balls generated', 'ground balls against')
add({ pitching: 'lds' }, 'line drives induced', 'line drives against')
add({ pitching: 'fbs' }, 'fly balls induced', 'fly balls generated', 'fly balls against')
add({ pitching: 'pus' }, 'pop ups induced', 'pop-ups induced', 'popups induced', 'pop ups against', 'pop-ups against')
// What the pitches were, a batter's own or those against a pitcher (`pitchOutcomes`), at every grain.
// The strikes lean to the pitcher, who is credited with them ("most swinging strikes" is the pitcher
// who got the most); swings and fouls to the batter, who made them. A rate word ("swinging strike
// rate", "whiff rate") still reaches the Pitches board (searchPitchRates.ts).
add(both('swstr', 'swstr', 'pitching'), 'swinging strikes', 'swinging strike', 'whiffs', 'swings and misses', 'swing and misses',
  'swinging strikes induced', 'whiffs induced')
add(both('cstr', 'cstr', 'pitching'), 'called strikes', 'called strike', 'strikes looking', 'taken strikes')
add(both('swings', 'swings', 'hitting'), 'swings', 'swings taken')
add({ pitching: 'swings' }, 'swings against', 'swings induced')
add(both('fouls', 'fouls', 'hitting'), 'fouls', 'foul balls', 'pitches fouled off')
add({ pitching: 'fouls' }, 'fouls allowed', 'fouls against')
// How a strikeout ended, the pitcher's first, and the counts an at-bat reached. The ones with a number
// in them arrive as one token (normalizeText).
add(both('klook', 'klook', 'pitching'), 'strikeouts looking', 'strikeout looking', 'called strikeouts',
  'called third strikes', 'ks looking', 'backwards ks', 'backward ks', 'struck out looking')
add(both('kswing', 'kswing', 'pitching'), 'strikeouts swinging', 'strikeout swinging', 'swinging strikeouts', 'ks swinging',
  'struck out swinging')
add(both('fullc', 'fullc', 'hitting'), 'full counts')
add(both('c30', 'c30', 'hitting'), 'threeohcounts')
add(both('c02', 'c02', 'pitching'), 'ohtwocounts')
add(both('fps', 'fps', 'hitting'), 'firstpitchswings')
add(both('fpk', 'fpk', 'pitching'), 'firstpitchstrikes')
add(both('sw30', 'sw30', 'hitting'), 'threeohswings')
add(both('foul2', 'foul2', 'hitting'), 'twostrikefouls')
// Every throw to a base, made or not, where "pickoffs" are the runners out.
// Where a batter's balls went, by the side they batted on (`withDirections`).
add({ hitting: 'pulls' }, 'balls pulled', 'pulled balls', 'pull hits')
add({ hitting: 'oppos' }, 'opposite field balls', 'balls to the opposite field', 'oppo balls')
add({ pitching: 'pkt' }, 'pickoff throws', 'pickoff attempts', 'pickoff moves', 'pick off attempts', 'throws over')
add({ hitting: 'gdp' }, 'gdp', 'gidp', 'grounded into double plays', 'grounded into a double play', 'grounded into double play',
  'double plays grounded into')
// A batter grounds into one and a fielder turns one: the batter's by default, the fielder's on a
// Fielding side when a word says so ("turned", "fielders").
add({ hitting: 'gdp', fielding: 'dp', lean: 'hitting' }, 'double plays', 'double play', 'dp', 'dps')
add({ hitting: 'ob' }, 'times on base', 'tob')
add({ hitting: 'pa' }, 'plate appearances', 'plate appearance', 'pa', 'pas')
add({ hitting: 'so' }, 'struck out', 'times struck out')
add({ pitching: 'ip' }, 'innings pitched', 'innings', 'inning', 'ip')
add({ pitching: 'er' }, 'earned runs', 'earned run', 'er')
add({ pitching: 'r' }, 'runs allowed', 'runs given up')
add({ pitching: 'h' }, 'hits allowed', 'hits given up')
add({ pitching: 'bb' }, 'walks allowed', 'walks issued')
add({ pitching: 'hr' }, 'home runs allowed', 'homers allowed', 'hr allowed', 'home runs given up')
add({ pitching: 'hbp' }, 'hit batters', 'hit batter', 'batters hit')
add({ pitching: 'wp' }, 'wild pitches', 'wild pitch', 'wp')
add({ pitching: 'sb' }, 'stolen bases off', 'steals off')
add({ pitching: 'bk' }, 'balks', 'balk', 'bk')
add({ pitching: 'bf' }, 'batters faced', 'bf')
// A batter's pitches exist only on a plate appearance ("at-bats of 10 pitches"); a grain that has no
// such field drops the reading (see WHICH GRAINS), so "100 pitches" stays the pitcher's.
add({ hitting: 'pitches', pitching: 'pitches', lean: 'pitching' }, 'pitches', 'pitch count')
add({ pitching: 'pitches' }, 'pitches thrown')
add({ hitting: 'pitches' }, 'pitches seen')
add({ pitching: 'strikes' }, 'strikes', 'strikes thrown')
add({ pitching: 'baserunners' }, 'baserunners', 'base runners', 'baserunners allowed')
// What only a season has.
add({ hitting: 'avg' }, 'avg', 'average', 'batting average', 'ba', 'batting avg')
add({ hitting: 'obp' }, 'obp', 'on base percentage', 'on base pct')
add({ hitting: 'ob' }, 'on base')
add({ hitting: 'slg' }, 'slg', 'slugging', 'slugging percentage', 'slugging pct', 'slg pct')
// 'on base plus slugging': the glossary's name for it, which ranked nothing (Stats audit, Dec 1, 2026).
add({ hitting: 'ops' }, 'ops', 'on base plus slugging')
add({ pitching: 'era' }, 'era', 'earned run average')
add({ pitching: 'whip' }, 'whip')
add({ pitching: 'w' }, 'wins', 'win', 'victories', 'victory')
add({ pitching: 'l' }, 'losses', 'loss')
add({ pitching: 'sv' }, 'saves', 'save', 'sv', 'svs')
add({ pitching: 'hld' }, 'holds', 'hold', 'hld')
add({ pitching: 'cg' }, 'complete games', 'complete game', 'cg', 'cgs')
// Games played before games started: "most games" finishes in the order declared, and led with starts
// (Stats audit, Dec 1, 2026), where a pitcher's games are "appearances".
add({ hitting: 'g' }, 'games played', 'gp')
add({ pitching: 'gs' }, 'games started', 'starts', 'start', 'gs')
add({ pitching: 'g' }, 'appearances', 'games pitched', 'outings pitched')
// The glove. No bare "a" or "e", which are words and initials before they are stats.
add({ fielding: 'tc' }, 'total chances', 'chances', 'tc')
add({ fielding: 'po' }, 'putouts', 'putout', 'put outs', 'po')
add({ fielding: 'a' }, 'assists', 'assist')
add({ fielding: 'e' }, 'errors', 'error')
add({ fielding: 'dp' }, 'double plays turned', 'turned double plays')
add({ fielding: 'pb' }, 'passed balls', 'passed ball', 'pb')
add({ fielding: 'sba' }, 'stolen bases allowed', 'steals allowed', 'sba')
add({ fielding: 'ci' }, 'catchers interference', 'catcher interference', 'ci')
add({ fielding: 'fpct' }, 'fielding percentage', 'fielding pct', 'fielding average', 'fpct')
// What hitters did against a pitcher, which only a season summed from the trips can say (`PIT_OPP_FIELDS`
// in finder.ts): "ops against with risp", "baa vs lefties".
add({ pitching: 'oavg' }, 'batting average against', 'average against', 'avg against', 'baa', 'opponent average', 'opponents average', 'opp avg', 'oavg')
add({ pitching: 'oobp' }, 'on base percentage against', 'obp against', 'opponent obp', 'opponents obp', 'opp obp')
add({ pitching: 'oslg' }, 'slugging against', 'slugging percentage against', 'slg against', 'opponent slg', 'opponents slg', 'opp slg')
add({ pitching: 'oops' }, 'ops against', 'ops allowed', 'opponent ops', 'opponents ops', 'opp ops')

// Longest first, so "runs batted in" is read before "runs" and "hit by pitch" before "hit".
const STAT_PHRASES = Object.keys(STAT_ALIASES).sort((a, b) => b.length - a.length)

// FIGURES ONLY A SEASON HAS, AND NO BOX SCORE: "highest wrc+", "most war", "Whitmore fip". A board
// ranks them and a player row can answer them, but a line question cannot ask one ("2 war" is not a
// game), so they are kept apart from STAT_ALIASES, which the finder reads: only the ranking reader,
// the name reader and `typedStat` see these. Keyed by the stats tables' own column keys, which both
// sections share for every one of these.
const RANK_ALIASES: Record<string, StatAlias> = {}
const addRank = (alias: StatAlias, ...phrases: string[]) => { for (const p of phrases) RANK_ALIASES[p] = alias }
addRank({ hitting: 'opsPlus' }, 'ops+', 'ops plus')
addRank({ hitting: 'wrcPlus' }, 'wrc+', 'wrc plus', 'wrc')
addRank({ hitting: 'woba' }, 'woba', 'weighted on base average')
addRank({ hitting: 'iso' }, 'iso', 'isolated power')
addRank(both('babip', 'babip'), 'babip')
addRank(both('kPct', 'kPct', 'pitching'), 'k%', 'k pct', 'k rate', 'strikeout rate', 'strikeout percentage')
addRank(both('bbPct', 'bbPct'), 'bb%', 'bb pct', 'walk rate', 'walk percentage')
addRank({ pitching: 'eraPlus' }, 'era+', 'era plus')
addRank({ pitching: 'fip' }, 'fip', 'fielding independent pitching')
// Pitches per batter and per inning (Dec 2026): a reader typed "pitches per innings pitched" and the
// box offered nothing. "Per inning" is the rate; "in an inning" stays the record.
addRank(both('pPerPa', 'pPerBf'), 'p/pa', 'pitches per pa', 'pitches per plate appearance', 'pitches per batter', 'pitches per batter faced')
addRank({ pitching: 'pPerIp' }, 'p/ip', 'pitches/ip', 'pitches per ip', 'pitches per inning', 'pitches per innings', 'pitches per inning pitched', 'pitches per innings pitched')
addRank({ pitching: 'kbb' }, 'k/bb', 'k bb', 'strikeout to walk', 'strikeout to walk ratio')
addRank({ overall: 'war' }, 'war', 'wins above replacement')
addRank({ overall: 'wpa' }, 'wpa', 'win probability added')
// Columns the tables already had that no word reached (the Nov 20, 2026 probe: "stolen base
// percentage", "strike percentage", "k/9", "leverage" and the rest offered nothing or a definition).
// K/9 and HR/9 are the table's per-basis columns whatever the basis is called (normalize writes every
// spelling as one word); BB/9 is BB%, which the table keeps in its place on purpose (stats.ts, `hr9`).
addRank({ hitting: 'sbPct' }, 'sb%', 'sb pct', 'stolen base percentage', 'stolen base pct', 'stolen base success rate', 'sb success rate', 'steal success rate', 'steal percentage', 'success rate stealing')
addRank({ pitching: 'strikePct' }, 'strike%', 'str%', 'strike pct', 'strike percentage', 'strike rate', 'strikes thrown percentage')
// CSW% (Dec 2026), a Pitching table column the Pitch by pitch board does not have, so its words rank
// the table. Whiff%, Swing% and P/PA keep reaching that board (searchPitchRates.ts).
addRank({ pitching: 'cswPct' }, 'csw%', 'csw', 'csw pct', 'csw rate', 'called strikes plus whiffs', 'called plus swinging strike rate')
addRank({ pitching: 'kbbPct' }, 'k-bb%', 'k bb%', 'k minus bb', 'k-bb')
addRank({ pitching: 'k9' }, 'kpernine', 'strikeouts per inning')
addRank({ pitching: 'hr9' }, 'hrpernine')
addRank({ pitching: 'bbPct' }, 'bbpernine')
addRank({ hitting: 'ibb' }, 'ibb', 'intentional walks', 'intentional walk', 'intentional bases on balls')
addRank({ overall: 'pli' }, 'pli', 'leverage', 'leverage index', 'average leverage')
addRank({ overall: 'gmli' }, 'gmli', 'reliever leverage', 'leverage when entering', 'entering leverage')
addRank({ overall: 'bsr' }, 'bsr', 'baserunning', 'base running', 'baserunning runs', 'base running runs')
addRank({ overall: 'fld' }, 'fld', 'fielding runs', 'defensive runs', 'defensive value', 'glove runs')
addRank({ overall: 'batWar' }, 'pos war', 'position war', 'position player war', 'batting war', 'offensive war')
addRank({ overall: 'pitWar' }, 'pit war', 'pitching war', 'pitcher war')
// The columns added since (LOB%, IR, IR-S%, Nov 2026) and WAR's parts, which the Overall table
// shows and no word reached (the Nov 28, 2026 audit of every column against this list). No bare
// "ir", "is", "rep" or "lg", which are words, initials or the start of a name, and no bare "range",
// which a question about dates uses.
// RetroWPBL's batted-ball shares (Dec 2, 2026). "Ground ball rate" and "gb%", never the bare plural,
// which is the count ("most ground balls", STAT_ALIASES).
addRank(both('gbPct', 'gbPct'), 'gb%', 'gb pct', 'ground ball rate', 'ground ball percentage', 'ground ball pct', 'groundball rate', 'groundball percentage')
addRank(both('ldPct', 'ldPct'), 'ld%', 'ld pct', 'line drive rate', 'line drive percentage', 'line drive pct')
addRank(both('fbPct', 'fbPct'), 'fb%', 'fb pct', 'fly ball rate', 'fly ball percentage', 'fly ball pct', 'flyball rate', 'flyball percentage')
addRank(both('puPct', 'puPct'), 'pu%', 'pu pct', 'pop up rate', 'pop up percentage', 'popup rate', 'popup percentage', 'infield fly rate', 'iffb%')
addRank({ pitching: 'lobPct' }, 'lob%', 'lob pct', 'lob percentage', 'strand rate', 'strand percentage', 'left on base percentage', 'left on base pct')
addRank({ overall: 'ir' }, 'inherited runners', 'inherited runner', 'ir total')
addRank({ overall: 'irsPct' }, 'ir-s%', 'irs%', 'ir s%', 'is%', 'inherited runners scored', 'inherited runner scored', 'inherited runners scoring', 'inherited runs scored', 'inherited runners scored percentage', 'inherited score rate')
// The Pitching table's Relief and Situational views (Dec 2026). "1-2-3 innings", "pickoffs" and
// "pickoff throws" already count plays in Find, and "first pitch strike rate" and "putaway rate"
// reach the Pitch by pitch board, so only the figures nothing else answered get words here.
addRank({ pitching: 'bs' }, 'blown saves', 'blown save')
addRank({ pitching: 'sd' }, 'shutdowns', 'shutdown appearances')
addRank({ pitching: 'md' }, 'meltdowns', 'meltdown appearances')
addRank({ pitching: 'cleanPct' }, 'clean inning rate')
addRank({ pitching: 'loOnPct' }, 'leadoff obp', 'lo obp', 'leadoff on base percentage', 'leadoff on base rate')
addRank({ pitching: 'threeBallPct' }, 'three ball rate', 'three ball count rate')
addRank({ pitching: 'sbPctA' }, 'sb% against', 'stolen base percentage against', 'steal success against')
// The Hitting table's Situational view (Dec 2026). "Risp ops" and "two out rbi" already reach Find,
// which reads the same plate appearances, so only R3% gets a word here.
addRank({ hitting: 'r3Pct' }, 'rthreepct')
addRank({ overall: 'bat' }, 'batting runs', 'bat runs', 'wraa', 'runs above average batting')
addRank({ overall: 'pit' }, 'pitching runs', 'pit runs')
addRank({ overall: 'pos' }, 'positional adjustment', 'position adjustment', 'pos adj', 'positional runs')
addRank({ overall: 'rng' }, 'range runs', 'rng', 'zone rating')
addRank({ overall: 'err' }, 'error runs', 'err runs')
addRank({ overall: 'dp' }, 'double play runs', 'dp runs', 'turning double plays')
addRank({ overall: 'ofArm' }, 'outfield arm', 'outfield arms', 'of arm', 'outfield arm runs')
addRank({ overall: 'cArm' }, 'catcher arm', 'catcher arms', 'catchers arm', 'c arm', 'catcher arm runs', 'catcher throwing')
addRank({ overall: 'cBlk' }, 'catcher blocking', 'blocking', 'c blk', 'blocking runs', 'catcher blocking runs')
addRank({ overall: 'gdp' }, 'wgdp', 'double play avoidance', 'gdp runs')
addRank({ overall: 'lgAdj' }, 'league adjustment')
addRank({ overall: 'rep' }, 'replacement runs', 'replacement level runs')

/** How a season figure is named and which end is the good one, where the finder does not know it. */
// `sides`: the only sides whose column the label names. Overall's GDP is the double play runs WAR
// gives a batter; the Hitting column of that key counts them, and "most gdp" was titled "Most double
// play runs (batting)" over a board of counts (Stats audit, Dec 1, 2026).
const RANK_FIELDS: Record<string, { label: string; rate: boolean; lowerBetter?: RankSide[]; sides?: RankSide[] }> = {
  opsPlus: { label: 'OPS+', rate: true }, wrcPlus: { label: 'wRC+', rate: true }, woba: { label: 'wOBA', rate: true },
  iso: { label: 'ISO', rate: true }, babip: { label: 'BABIP', rate: true, lowerBetter: ['pitching'] },
  kPct: { label: 'K%', rate: true, lowerBetter: ['hitting'] }, bbPct: { label: 'BB%', rate: true, lowerBetter: ['pitching'] },
  eraPlus: { label: 'ERA+', rate: true }, fip: { label: 'FIP', rate: true, lowerBetter: ['pitching'] },
  kbb: { label: 'K/BB', rate: true }, war: { label: 'WAR', rate: false }, wpa: { label: 'WPA', rate: false },
  sbPct: { label: 'SB%', rate: true }, strikePct: { label: 'strike rate', rate: true }, kbbPct: { label: 'K-BB%', rate: true },
  // The basis (per 7 or per 9) is the reader's, which a title here cannot know, so these say what
  // the figure is measured over instead.
  k9: { label: 'K rate by innings', rate: true }, hr9: { label: 'HR rate by innings', rate: true, lowerBetter: ['pitching'] },
  ibb: { label: 'intentional walks', rate: false }, pli: { label: 'leverage (pLI)', rate: true }, gmli: { label: 'gmLI', rate: true },
  bsr: { label: 'baserunning runs', rate: false }, fld: { label: 'fielding runs', rate: false },
  batWar: { label: 'position player WAR', rate: false }, pitWar: { label: 'pitching WAR', rate: false },
  lobPct: { label: 'LOB%', rate: true }, cswPct: { label: 'CSW%', rate: true },
  pPerPa: { label: 'pitches per PA', rate: true, lowerBetter: ['pitching'], sides: ['hitting'] },
  pPerBf: { label: 'pitches per batter', rate: true, lowerBetter: ['pitching'] },
  pPerIp: { label: 'pitches per inning', rate: true, lowerBetter: ['pitching'] },
  gbPct: { label: 'GB%', rate: true }, ldPct: { label: 'LD%', rate: true }, fbPct: { label: 'FB%', rate: true }, puPct: { label: 'PU%', rate: true }, ir: { label: 'inherited runners', rate: false },
  irsPct: { label: 'IR-S%', rate: true, lowerBetter: ['overall'] },
  bs: { label: 'blown saves', rate: false, lowerBetter: ['pitching'] }, sd: { label: 'shutdowns', rate: false },
  md: { label: 'meltdowns', rate: false, lowerBetter: ['pitching'] }, cleanPct: { label: 'clean inning rate', rate: true },
  loOnPct: { label: 'leadoff OBP', rate: true, lowerBetter: ['pitching'] },
  threeBallPct: { label: 'three ball rate', rate: true, lowerBetter: ['pitching'] },
  sbPctA: { label: 'SB% against', rate: true, lowerBetter: ['pitching'] },
  r3Pct: { label: 'R3%', rate: true },
  bat: { label: 'batting runs', rate: false }, pit: { label: 'pitching runs', rate: false },
  pos: { label: 'positional adjustment', rate: false }, rng: { label: 'range runs', rate: false },
  err: { label: 'error runs', rate: false }, dp: { label: 'double play runs', rate: false },
  ofArm: { label: 'outfield arm runs', rate: false }, cArm: { label: 'catcher arm runs', rate: false },
  cBlk: { label: 'catcher blocking runs', rate: false }, gdp: { label: 'double play runs (batting)', rate: false, sides: ['overall'] },
  lgAdj: { label: 'league adjustment', rate: false }, rep: { label: 'replacement runs', rate: false },
}

/** Whether a ranked column's good end is the low one, for the box-score stats and these alike. */
export function rankLowerBetter(side: RankSide, field: string): boolean {
  const meta = rankField(field, side) && RANK_FIELDS[field]
  if (meta) return !!meta.lowerBetter?.includes(side)
  return side === 'overall' ? false : finderLowerBetter(side, field)
}

/** A season figure's own name and whether it is a rate ("wRC+", not "Wrc+"), or null for a stat the
 *  finder already names. */
export function rankField(field: string, side?: RankSide): { label: string; rate: boolean } | null {
  const meta = RANK_FIELDS[field]
  return meta && (!side || !meta.sides || meta.sides.includes(side)) ? meta : null
}

const aliasOf = (phrase: string): StatAlias => STAT_ALIASES[phrase] ?? RANK_ALIASES[phrase]
const RANK_PHRASES = [...new Set([...STAT_PHRASES, ...Object.keys(RANK_ALIASES)])].sort((a, b) => b.length - a.length)

export const NUMBER_WORDS: Record<string, number> = {
  zero: 0, no: 0, none: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
}

/** The words before a number, and what each does to it. `shift` turns a strict comparison into
 *  the finder's inclusive one: "more than 3" is at least 4, "under 3" is at most 2. */
const PREFIX_OPS: { words: string; op: FinderOp; shift: number }[] = [
  { words: 'at least', op: 'gte', shift: 0 },
  { words: 'at most', op: 'lte', shift: 0 },
  { words: 'no more than', op: 'lte', shift: 0 },
  { words: 'exactly', op: 'eq', shift: 0 },
  { words: 'more than', op: 'gte', shift: 1 },
  { words: 'over', op: 'gte', shift: 1 },
  { words: 'above', op: 'gte', shift: 1 },
  { words: 'below', op: 'lte', shift: -1 },
  { words: 'sub', op: 'lte', shift: -1 },
  { words: 'fewer than', op: 'lte', shift: -1 },
  { words: 'less than', op: 'lte', shift: -1 },
  { words: 'under', op: 'lte', shift: -1 },
  { words: '>=', op: 'gte', shift: 0 },
  { words: '<=', op: 'lte', shift: 0 },
  { words: '>', op: 'gte', shift: 1 },
  { words: '<', op: 'lte', shift: -1 },
  { words: '=', op: 'eq', shift: 0 },
]
const SUFFIX_OPS: { words: string; op: FinderOp }[] = [
  { words: 'or more', op: 'gte' },
  { words: 'or fewer', op: 'lte' },
  { words: 'or less', op: 'lte' },
  { words: '+', op: 'gte' },
  { words: 'plus', op: 'gte' },
]

// Words a question is made of that carry nothing the finder reads. Anything else left over is
// reported as ignored (see `ParsedFinder.ignored`).
const FILLER = new Set([
  'a', 'an', 'the', 'and', 'or', 'with', 'of', 'in', 'on', 'game', 'games', 'line', 'lines', 'who', 'had',
  'has', 'have', 'did', 'got', 'any', 'anyone', 'anybody', 'player', 'players', 'times', 'time', 'find',
  'show', 'me', 'all', 'every', 'how', 'many', 'most', 'when', 'where', 'what', 'which', 'were', 'was',
  'is', 'are', 'least', 'than', 'more', 'fewer', 'less', 'only', 'single', 'one', 'that', 'scored',
  // A team's lead word with no team after it: the team itself is what gets reported.
  'vs', 'v', 'versus', 'against', 'facing', 'at', 'for', 'by',
  // "Most strikeouts as a pitcher" (Dec 6, 2026 probe).
  'as',
])

const PITCHING_HINTS = ['pitcher', 'pitchers', 'pitching', 'pitched', 'thrown', 'threw', 'allowed', 'start', 'starts', 'starter', 'starters', 'outing', 'outings']

// The grain, said in words. Phrases first, so "in a season" is taken whole rather than leaving "in a".
const SEASON_WORDS = /(?<![a-z])(on the season|this season|in a season|in the season|on the year|this year|in a year|for the season|for the year|season totals?|seasons?|totals?|year)(?![a-z])/g
const GAME_WORDS = /(?<![a-z])(in a game|in one game|in a single game|single game|one game|a game|games?|nights?|outings?|starts?)(?![a-z])/
// An inning, said in a way no count of innings pitched is: always with its article or "same",
// "single", "per". "Inning" alone is innings pitched (STAT_ALIASES), so it is never read here bare.
// "One inning" alone could be a reliever's one inning pitched, so "one" and "1" count only after "in".
const INNING_WORDS = /(?<![a-z0-9])(?:(?:in|during)\s+(?:an|one|1|a single|a|the same)|an|a single|single|the same|per)\s+(?:inning|frame)(?![a-z])/g
// A number written right before "inning", which makes it innings pitched ("5 innings", "6.1 inning").
const BARE_INNING_COUNT = new RegExp(`(?<![a-z0-9.])(?:\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})\\+?[\\s-]*(?:in\\s+)?$`)
// TWO-OUT RUNS ARE A TEAM'S, said any way round: "two out runs", "2-out runs scored", "runs with two
// outs". Read as one stat before the situations, which would take the "two out" as a cut on each trip
// and leave the runs unasked, since a trip carries no runs scored: "two out runs team" listed every
// two-out plate appearance until Nov 10, 2026. The team's half-innings count every run that scored
// with two out, a wild pitch's too (`TeamInningLine.r2`).
const TWO_OUT_RUNS = /(?<![a-z0-9])(?:(?:two|2)[\s-]+outs?[\s-]+runs?(?:\s+scored)?|runs?(?:\s+scored)?\s+(?:with\s+)?(?:two|2)[\s-]+outs?)(?![a-z])/g
// A TEAM'S HALF-INNING, said the way a broadcast says it: "5-run innings", "innings with 3+ runs",
// "two-out rallies", "comebacks", "go-ahead innings". Taken before the plate-appearance phrases, which
// would read the "2 out" of a two-out rally as the outs of one at-bat. A count of runs reads on either
// side (a team's big inning is a pitcher's bad one); a comeback or a rally is the team's alone.
/** "10 batters", "sent 10 to the plate": the plate appearances of a half, read only once an inning is
 *  said, since alone they are a pitcher's batters faced. */
const BATTERS_IN_INNING = /(?<![a-z0-9])(?:sent\s+)?(\d+)\+?\s+(?:batters|hitters)(?:\s+to\s+the\s+plate)?(?![a-z])(?!\s+faced)/g
const TEAM_INNING_PHRASES: { re: RegExp; conditions: (m: string[]) => FinderCondition[] }[] = [
  // "Two out runs" asked of one half-inning is the innings a team scored in with two out.
  { re: TWO_OUT_RUNS, conditions: () => [{ field: 'r2', op: 'gte', value: 1 }] },
  { re: /(?<![a-z0-9])(?:two|2)[\s-]+outs?\s+rall(?:y|ies)(?![a-z])/g,
    conditions: () => [{ field: 'r2', op: 'gte', value: 2 }] },
  { re: /(?<![a-z0-9])(?:comebacks?|come[\s-]+from[\s-]+behind)(?:\s+(?:innings?|rall(?:y|ies)))?(?![a-z])/g,
    conditions: () => [{ field: 'trail', op: 'gte', value: 1 }, { field: 'tooklead', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:go[\s-]+ahead|lead[\s-]+changing)\s+(?:innings?|rall(?:y|ies))(?![a-z])/g,
    conditions: () => [{ field: 'tooklead', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(\d+)\+?[\s-]+runs?\s+(?:innings?|frames?)(?![a-z])/g,
    conditions: m => [{ field: 'r', op: 'gte', value: Number(m[1]) }] },
  // "Batted around" is the whole order up in one half, nine or more; "10 batters in an inning" and "sent
  // 10 to the plate" count them. Each offered nothing (Find audit, Dec 1, 2026).
  { re: /(?<![a-z0-9])bat(?:ted|ting|s)?\s+around(?![a-z])/g,
    conditions: () => [{ field: 'pa', op: 'gte', value: 9 }] },
  { re: /(?<![a-z0-9])(?:innings?|frames?)\s+(?:with|of|where)(?![a-z])/g,
    conditions: () => [] },
]

// The innings with names, each a whole question. Immaculate: three strikeouts on nine pitches, which
// "nine or fewer" says exactly, since a strikeout takes three. 1-2-3: three up, three down, nobody on.
// The numbers need "inning" after them, or any "1 2 3" typed would be read as one.
const INNING_FEATS = /(?<![a-z0-9])(?:an?\s+)?(immaculate(?:\s+(?:innings?|frames?))?|(?:1-2-3|one[\s-]two[\s-]three)\s+(?:innings?|frames?))(?![a-z0-9])/g
const ONE_TWO_THREE: FinderCondition[] = [
  { field: 'bf', op: 'eq', value: 3 }, { field: 'outs', op: 'eq', value: 3 }, { field: 'baserunners', op: 'eq', value: 0 },
]
const featConditions = (feat: string): FinderCondition[] => (feat.startsWith('immaculate')
  ? [{ field: 'so', op: 'gte', value: 3 }, { field: 'pitches', op: 'lte', value: 9 }]
  : ONE_TWO_THREE)

// ─── A team's whole game, said in words ───────────────────────────────────────
//
// "BY A TEAM" IS THE GRAIN: "most runs in a game by a team", "teams with 15 hits", "team games with 3
// errors". Without it the same words are a player's line, which is the commoner question, so the team
// is read only when it is said. The named feats are a team's game by definition (a no-hitter is the
// staff's, a blowout the score's) and carry their own side and conditions.
const CLUB_WORDS = /(?<![a-z])(?:(?:by|for|from)\s+(?:a|one|the|either|any)\s+(?:team|club)|as\s+a\s+(?:team|club)|(?:teams?|clubs?)(?:\s+games?)?)(?![a-z])/g
const CLUB_FEATS: { re: RegExp; side: FinderBoardSide; conditions: (m: string[]) => FinderCondition[] }[] = [
  // Nobody reached on a hit, a walk or a hit batter. A runner on an error alone would still pass, which
  // the pitching line cannot see; the league has had no perfect game for that to matter yet.
  { re: /(?<![a-z])perfect\s+games?(?![a-z])/g, side: 'pitching', conditions: () => [{ field: 'baserunners', op: 'eq', value: 0 }] },
  { re: /(?<![a-z])(?:combined\s+)?no[\s-]?hitters?|no[\s-]hit\s+games?(?![a-z])/g, side: 'pitching', conditions: () => [{ field: 'h', op: 'eq', value: 0 }] },
  { re: /(?<![a-z0-9])(one|two|1|2)[\s-]hitters?(?![a-z])/g, side: 'pitching',
    conditions: m => [{ field: 'h', op: 'eq', value: m[1] === 'one' || m[1] === '1' ? 1 : 2 }] },
  { re: /(?<![a-z])shut[\s-]?outs?(?![a-z])/g, side: 'pitching', conditions: () => [{ field: 'r', op: 'eq', value: 0 }] },
  { re: /(?<![a-z])blow[\s-]?outs?(?![a-z])/g, side: 'hitting', conditions: () => [{ field: 'margin', op: 'gte', value: 10 }] },
  { re: /(?<![a-z])(?:won|wins?|winning|victories)\s+by\s+(?:at\s+least\s+)?(\d+)\+?(?:\s+or\s+more)?(?:\s+runs?)?(?![a-z0-9])/g, side: 'hitting',
    conditions: m => [{ field: 'margin', op: 'gte', value: Number(m[1]) }] },
  { re: /(?<![a-z])(?:lost|loss(?:es)?|losing)\s+by\s+(?:at\s+least\s+)?(\d+)\+?(?:\s+or\s+more)?(?:\s+runs?)?(?![a-z0-9])/g, side: 'hitting',
    conditions: m => [{ field: 'margin', op: 'lte', value: -Number(m[1]) }] },
  { re: /(?<![a-z])errorless\s+(?:games?|wins?)(?![a-z])/g, side: 'fielding', conditions: () => [{ field: 'e', op: 'eq', value: 0 }] },
  // "One-run games" were a run scored (Nov 10, 2026). A win or a loss by N is the margin; a game of
  // either is a margin of one each way, which is every one-run game since a final cannot be tied.
  { re: /(?<![a-z0-9])(one|two|three|1|2|3)[\s-]+runs?\s+(wins?|victories|loss(?:es)?|defeats?|games?)(?![a-z])/g, side: 'hitting',
    conditions: m => {
      const n = m[1] in NUMBER_WORDS ? NUMBER_WORDS[m[1]] : Number(m[1])
      if (/^(?:win|vic)/.test(m[2])) return [{ field: 'margin', op: 'eq', value: n }]
      if (/^(?:los|def)/.test(m[2])) return [{ field: 'margin', op: 'eq', value: -n }]
      return n === 1 ? [{ field: 'margin', op: 'gte', value: -1 }, { field: 'margin', op: 'lte', value: 1 }] : []
    } },
]

// ─── A player's game with a name ──────────────────────────────────────────────
//
// THE NAMED GAMES A BOX SCORE CAN SAY, each a whole question in words and a player's single game by
// definition: a cycle, a complete game, a quality start, and the streaks that end on a game (finder.ts,
// `markStreaks`). Read before the stats, which would take "games" or "hitting" for something else, and
// before the team's feats, so a complete-game shutout is the pitcher's and not the staff's. A count in
// front of "complete games" is a season's ("5 complete games"), left to the stats.
const NUM_WORD = `(?:\\d+|${Object.keys(NUMBER_WORDS).join('|')})`
const GAME_FEATS: { re: RegExp; side: FinderBoardSide; conditions: (m: string[]) => FinderCondition[] }[] = [
  { re: /(?<![a-z])(?:complete[\s-]+games?|cg)\s+shut[\s-]?outs?(?![a-z])/g, side: 'pitching',
    conditions: () => [{ field: 'cg', op: 'gte', value: 1 }, { field: 'r', op: 'eq', value: 0 }] },
  { re: new RegExp(`(?<![a-z0-9])(?<!${NUM_WORD}\\s)(?:complete[\\s-]+games?|cgs?)(?![a-z])`, 'g'), side: 'pitching',
    conditions: () => [{ field: 'cg', op: 'gte', value: 1 }] },
  // Six innings and three earned runs at most, the definition every league prints.
  { re: /(?<![a-z])(?:quality[\s-]+starts?|qs)(?![a-z])/g, side: 'pitching',
    conditions: () => [{ field: 'gs', op: 'gte', value: 1 }, { field: 'ip', op: 'gte', value: 18 }, { field: 'er', op: 'lte', value: 3 }] },
  // A Maddux: a complete-game shutout on fewer than 100 pitches.
  { re: /(?<![a-z])maddux(?:es|s)?(?![a-z])/g, side: 'pitching',
    conditions: () => [{ field: 'cg', op: 'gte', value: 1 }, { field: 'r', op: 'eq', value: 0 }, { field: 'pitches', op: 'lte', value: 99 }] },
  // Four strikeouts in a game is a golden sombrero, five a platinum one.
  { re: /(?<![a-z])(golden|platinum)\s+sombreros?(?![a-z])/g, side: 'hitting',
    conditions: m => [{ field: 'so', op: 'gte', value: m[1] === 'golden' ? 4 : 5 }] },
  { re: /(?<![a-z])(?:hit\s+for\s+the\s+cycle|(?:hitting\s+for\s+)?(?:the\s+)?cycles?)(?![a-z])/g, side: 'hitting',
    conditions: () => [{ field: '1b', op: 'gte', value: 1 }, { field: '2b', op: 'gte', value: 1 }, { field: '3b', op: 'gte', value: 1 }, { field: 'hr', op: 'gte', value: 1 }] },
  { re: new RegExp(`(?<![a-z0-9])(${NUM_WORD})\\+?[\\s-]+games?\\s+(hitting|on[\\s-]+base)\\s+streaks?(?![a-z])`, 'g'), side: 'hitting',
    conditions: m => [{ field: /^hit/.test(m[2]) ? 'hstreak' : 'obstreak', op: 'gte', value: m[1] in NUMBER_WORDS ? NUMBER_WORDS[m[1]] : Number(m[1]) }] },
  { re: /(?<![a-z])(?:(?:longest|best)\s+)?(hitting|on[\s-]+base)\s+streaks?(?![a-z])/g, side: 'hitting',
    conditions: m => [{ field: /^hit/.test(m[1]) ? 'hstreak' : 'obstreak', op: 'gte', value: 1 }] },
]

// ─── Cuts: when, how recently, and against which arm ──────────────────────────
//
// A SPAN, THE LAST N GAMES AND THE OTHER PLAYER'S HAND are cuts on the lines rather than conditions on
// one (`FinderQuery.from` and the rest), so they are taken out of the words first, whatever else is
// asked. A month is the board's own season ("in September"); a year beside it is the season's, read
// as every question reads one.
const MONTH_WORD = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const monthOf = (w: string) => MONTH_KEYS.indexOf(w.slice(0, 3)) + 1
const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const mmdd = (m: number, d: number) => `${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`
const DAY_NUM = '(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?)?'
// The far end of a range: a month with or without a day ("sep 5", "september"), or a day alone that
// borrows the first end's month ("aug 1-15").
const RANGE_END = `(?:${MONTH_WORD}${DAY_NUM}|(\\d{1,2})(?:st|nd|rd|th)?)`
// A month on its own beside a stat ("august hr", "avg september"). Whole names only, and never "may"
// or "march", which are words before they are months; the short forms need their "in".
const BARE_MONTH = /(?<![a-z0-9])(january|february|april|june|july|august|september|october|november|december)(?!\s*\d)(?![a-z])/g
const SPAN_PHRASES: { re: RegExp; cut: (m: string[]) => { from?: string; to?: string } }[] = [
  // A RANGE, both ends said: "aug 1 to aug 15", "between aug 1 and 15", "aug 1-15", "from august to
  // september". First, so "from aug 1" does not take the start and leave "to aug 15" as a "through".
  { re: new RegExp(`(?<![a-z])(?:(?:between|from)\\s+)?${MONTH_WORD}${DAY_NUM}\\s*(?:and|to|through|thru|until|-|–)\\s*${RANGE_END}(?![a-z0-9])`, 'g'),
    cut: m => {
      const a = monthOf(m[1])
      const b = m[3] ? monthOf(m[3]) : a
      const endDay = m[4] ? Number(m[4]) : m[5] ? Number(m[5]) : m[3] ? DAYS_IN[b - 1] : null
      // "aug to" with nothing after is no range; neither is an end before the start ("aug 15-3").
      if (endDay == null || endDay > 31) return {}
      const from = mmdd(a, m[2] ? Number(m[2]) : 1), to = mmdd(b, endDay)
      return to < from ? {} : { from, to }
    } },
  { re: new RegExp(`(?<![a-z])(?:since|from|starting)\\s+${MONTH_WORD}${DAY_NUM}(?![a-z0-9])`, 'g'),
    cut: m => ({ from: mmdd(monthOf(m[1]), m[2] ? Number(m[2]) : 1) }) },
  { re: new RegExp(`(?<![a-z])after\\s+${MONTH_WORD}${DAY_NUM}(?![a-z0-9])`, 'g'),
    cut: m => {
      const mo = monthOf(m[1])
      if (!m[2]) return { from: mmdd(mo % 12 + 1, 1) }
      const d = Number(m[2])
      return { from: d >= DAYS_IN[mo - 1] ? mmdd(mo % 12 + 1, 1) : mmdd(mo, d + 1) }
    } },
  { re: new RegExp(`(?<![a-z])(?:through|thru|until|till|up\\s+to)\\s+${MONTH_WORD}${DAY_NUM}(?![a-z0-9])`, 'g'),
    cut: m => ({ to: mmdd(monthOf(m[1]), m[2] ? Number(m[2]) : DAYS_IN[monthOf(m[1]) - 1]) }) },
  { re: new RegExp(`(?<![a-z])before\\s+${MONTH_WORD}${DAY_NUM}(?![a-z0-9])`, 'g'),
    cut: m => {
      const mo = monthOf(m[1])
      const d = m[2] ? Number(m[2]) : 1
      return { to: d > 1 ? mmdd(mo, d - 1) : mmdd(mo === 1 ? 12 : mo - 1, DAYS_IN[(mo + 10) % 12]) }
    } },
  { re: new RegExp(`(?<![a-z])(?:in|during|for|throughout)\\s+(?:the\\s+month\\s+of\\s+)?${MONTH_WORD}(?!\\s*\\d)(?![a-z])`, 'g'),
    cut: m => ({ from: mmdd(monthOf(m[1]), 1), to: mmdd(monthOf(m[1]), DAYS_IN[monthOf(m[1]) - 1]) }) },
  // Last, after every phrase with a preposition has taken its month.
  { re: BARE_MONTH, cut: m => ({ from: mmdd(monthOf(m[1]), 1), to: mmdd(monthOf(m[1]), DAYS_IN[monthOf(m[1]) - 1]) }) },
]
const LAST_GAMES = new RegExp(`(?<![a-z])(?:in\\s+)?(?:(?:the|their|her|his)\\s+)?(?:last|past|previous)\\s+(?:(${NUM_WORD})\\s+)?(?:games?|outings?|starts?)(?![a-z])`, 'g')
const LAST_BARE = /(?<![a-z])(?:last|past)\s+(\d{1,2})(?![a-z0-9])/g
// "vs lefties", "against left-handed pitching", "off LHP", "vs left-handed batters". Batters make it
// a pitcher's question.
const HAND_PHRASE = /(?<![a-z])(?:vs|versus|against|off|facing|from|of)\s+(?:(?:a|the)\s+)?(?:(left|right)[\s-]?hand(?:ed|ers?)?(?:\s+(pitchers?|pitching|throwers?|starters?|batters?|hitters?|hitting))?|(lefties|lefty|lefthanders?|southpaws?|lhps?|righties|righty|righthanders?|rhps?|(?:l|r)hbs?))(?![a-z])/g

// A GAME THAT WENT TO EXTRAS, as against a play made in extras. "Extra inning games", "games that went
// to extras" and "extra inning wins" are the whole game (`FinderQuery.extra`); "in extras" beside a play
// is still the inning cut (INN_PHRASES), which reads only what is left after these.
const EXTRA_GAMES = /(?<![a-z])(?:in\s+)?(?:extra[\s-]+innings?|extras)[\s-]+(?:games?|contests?)(?![a-z])|(?<![a-z])(?:(?:in\s+)?games?\s+(?:that\s+)?)?went\s+(?:to\s+)?(?:extra(?:[\s-]+innings?)?|extras)(?![a-z])/g
const EXTRA_DECISIONS = /(?<![a-z])extra[\s-]+innings?(?=\s+(?:wins?|loss(?:es)?|saves?|decisions?)(?![a-z]))/g
// A DOUBLEHEADER'S GAMES: the nightcap, the opener, or either. In that order, so "game 2 of a
// doubleheader" is not read as any doubleheader with a 2 left over.
const DH_WORD = '(?:double[\\s-]?headers?|twin[\\s-]?bills?)'
const DH_PHRASES: { re: RegExp; dh: 'any' | 1 | 2 }[] = [
  { re: new RegExp(`(?<![a-z])(?:in\\s+)?(?:the\\s+)?(?:nightcaps?|(?:second|2nd)\\s+games?\\s+of\\s+(?:an?\\s+|the\\s+)?${DH_WORD}|games?\\s+(?:2|two)\\s+of\\s+(?:an?\\s+|the\\s+)?${DH_WORD}|${DH_WORD}\\s+nightcaps?)(?![a-z0-9])`, 'g'), dh: 2 },
  { re: new RegExp(`(?<![a-z])(?:in\\s+)?(?:the\\s+)?(?:(?:first|1st)\\s+games?\\s+of\\s+(?:an?\\s+|the\\s+)?${DH_WORD}|games?\\s+(?:1|one)\\s+of\\s+(?:an?\\s+|the\\s+)?${DH_WORD}|${DH_WORD}\\s+openers?)(?![a-z0-9])`, 'g'), dh: 1 },
  { re: new RegExp(`(?<![a-z])(?:in\\s+)?(?:an?\\s+|the\\s+)?${DH_WORD}(?:\\s+games?)?(?![a-z])`, 'g'), dh: 'any' },
]
// A STRETCH OF N GAMES IN A ROW: "in 5 games", "over a 10 game span", "5-game stretch", "in any 7
// straight games". Read after the last N games, so "in the last 5 games" is that cut. Two games at
// least, and no more than the engine sums (FINDER_STRETCH_MAX).
const STRETCH_PHRASES = [
  new RegExp(`(?<![a-z0-9])(?:(?:in|over|across|during|within)\\s+)?(?:an?\\s+|any\\s+)?(${NUM_WORD})[\\s-]+(?:straight[\\s-]+|consecutive[\\s-]+)?games?[\\s-]+(?:span|stretch|window|run)s?(?![a-z])`, 'g'),
  new RegExp(`(?<![a-z0-9])(?:in|over|across|during|within)\\s+(?:any\\s+)?(${NUM_WORD})[\\s-]+(?:straight[\\s-]+|consecutive[\\s-]+)?games?(?![a-z])`, 'g'),
]

type Cuts = { from?: string; to?: string; last?: number; hand?: 'L' | 'R'; post?: boolean; extra?: boolean; dh?: 'any' | 1 | 2; stretch?: number }

// "in the playoffs", "postseason", "playoff games": the postseason slice, which every board and the
// Find answers already read from the address (`games=post`). Asked for in the Nov 20, 2026 probe
// ("triples in playoffs" was a logged miss on Nov 13).
const PLAYOFF_WORDS = /(?<![a-z])(?:(?:in|during|of|for)\s+(?:the\s+)?)?(?:playoffs?|post[\s-]?season)(?:\s+(?:games?|stats?|totals?|play))?(?![a-z])/g

/** Whether `text` asks about the postseason. */
export function typedPostseason(text: string): boolean {
  return new RegExp(PLAYOFF_WORDS.source).test(` ${normalize(text)} `)
}

/** The cuts said in `rest`, and `rest` without them. `batters`: the hand was a batter's. */
function takeCuts(rest: string): { rest: string; cuts: Cuts; batters: boolean } {
  const cuts: Cuts = {}
  let batters = false
  const blank = (m: string) => ' '.repeat(m.length)
  rest = rest.replace(HAND_PHRASE, (m: string, side?: string, who?: string, word?: string) => {
    const left = side ? side === 'left' : /^(?:left|lh|south)/.test(word ?? '')
    cuts.hand = left ? 'L' : 'R'
    if ((who && /^(?:batter|hitter)/.test(who)) || /^[lr]hb/.test(word ?? '')) batters = true
    return blank(m)
  })
  for (const { re, cut } of SPAN_PHRASES) {
    rest = rest.replace(re, (...args: unknown[]) => {
      Object.assign(cuts, cut(args.slice(0, -2) as string[]))
      return blank(args[0] as string)
    })
  }
  rest = rest.replace(LAST_GAMES, (m: string, n?: string) => {
    cuts.last = n == null ? 1 : n in NUMBER_WORDS ? NUMBER_WORDS[n] : Number(n)
    return blank(m)
  })
  rest = rest.replace(LAST_BARE, (m: string, n: string) => { cuts.last = Number(n); return blank(m) })
  for (const re of STRETCH_PHRASES) {
    rest = rest.replace(re, (m: string, n: string) => {
      const v = n in NUMBER_WORDS ? NUMBER_WORDS[n] : Number(n)
      if (!(v > 1 && v <= FINDER_STRETCH_MAX)) return m
      cuts.stretch = v
      return blank(m)
    })
  }
  rest = rest.replace(EXTRA_GAMES, m => { cuts.extra = true; return blank(m) })
  rest = rest.replace(EXTRA_DECISIONS, m => { cuts.extra = true; return blank(m) })
  for (const { re, dh } of DH_PHRASES) rest = rest.replace(re, m => { cuts.dh ??= dh; return blank(m) })
  rest = rest.replace(PLAYOFF_WORDS, m => { cuts.post = true; return blank(m) })
  return { rest, cuts, batters }
}

// A FLOOR ON PLAYING TIME: "5+ pa", "min 20 ip", "at least 10 games", "50 ab minimum". Always that
// stat's own floor, never a value for the stat beside it: read with the other stats, "highest avg 5+
// pa" paired the 5 with the average and asked for .005 or better, and Find sorted by plate
// appearances with no average column (owner's phone, Dec 8, 2026). Taken before any other number.
const FLOOR_STATS: { re: string; alias: StatAlias }[] = [
  { re: 'pas?|plate\\s+appearances?', alias: { hitting: 'pa' } },
  { re: 'abs?|at\\s+bats?', alias: { hitting: 'ab' } },
  { re: 'ip|innings(?:\\s+pitched)?|inn', alias: { pitching: 'ip' } },
  { re: 'bf|batters\\s+faced', alias: { pitching: 'bf' } },
  { re: 'gs|starts|games\\s+started', alias: { pitching: 'gs' } },
  { re: 'appearances|apps', alias: { pitching: 'g' } },
  { re: 'g|gp|games(?:\\s+played)?', alias: { hitting: 'g', pitching: 'g' } },
]
const FLOOR_NUM = '(\\d+(?:\\.[0-2])?)'
const FLOOR_STAT = `(${FLOOR_STATS.map(s => s.re).join('|')})`
const FLOOR_PHRASE = new RegExp('(?<![a-z0-9.])(?:with\\s+)?(?:'
  + `(?:min(?:imum)?|at\\s+least)\\s+(?:of\\s+)?${FLOOR_NUM}\\s*${FLOOR_STAT}`
  + `|${FLOOR_NUM}\\s*(?:\\+|\\s+or\\s+more|\\s+plus)\\s*${FLOOR_STAT}`
  + `|${FLOOR_NUM}\\s*${FLOOR_STAT}\\s+(?:min(?:imum)?|or\\s+more)`
  + ')(?![a-z0-9])', 'g')

/** The playing-time floor written in `rest` (padded, normalized), taken out: which stat, and the number
 *  as typed. Null when none was. A second one replaces the first, as a corrected question means. */
export function takeFloor(rest: string): { rest: string; floor: { alias: StatAlias; raw: string } | null } {
  let floor: { alias: StatAlias; raw: string } | null = null
  const out = rest.replace(FLOOR_PHRASE, (m: string, n1?: string, s1?: string, n2?: string, s2?: string, n3?: string, s3?: string) => {
    const raw = n1 ?? n2 ?? n3
    const said = s1 ?? s2 ?? s3
    const stat = FLOOR_STATS.find(s => new RegExp(`^(?:${s.re})$`).test(said ?? ''))
    if (!raw || !stat) return m
    floor = { alias: stat.alias, raw }
    return ' '.repeat(m.length)
  })
  return { rest: out, floor }
}

// The positions a question can narrow to, as words: "Hunters outfield", "best catcher".
// Not the catcher of "catcher's interference", a stat of its own.
const POSITION_PHRASE = /(?<![a-z])(?:catchers?|shortstops?|outfield(?:ers?)?|infield(?:ers?)?|(?:first|second|third)\s+base(?:m[ae]n)?)(?![a-z])(?!\s+interference)/g

/**
 * THE WORDS THAT NARROW A QUESTION, as typed: "vs lhp", "with risp", "at home", "in august", "last 10
 * games", "outfield". A row that answers without one of them answers a wider question than was asked,
 * and says so (`Ignored: vs lhp`) rather than passing for the answer: "Hunters vs LHP" led with the
 * team's page and dropped the arm without a word until Dec 6, 2026. Not the playoffs, which a
 * player's row reads, and not a year, which every row reads.
 */
export function narrowingPhrases(text: string, regulationInnings = 9): string[] {
  const typed = ` ${normalize(text)} `
  const steps: ((rest: string) => string)[] = [
    rest => takeCuts(rest).rest,
    rest => takeSituation(rest, regulationInnings).rest,
    rest => takeVenue(rest, 'any').rest,
    rest => rest.replace(POSITION_PHRASE, m => ' '.repeat(m.length)),
  ]
  // What each reader blanked, a run at a time, joined across the spaces inside it ("vs" and "lhp").
  // Reader by reader, so "at home in august" is two phrases and not one.
  const found: { at: number; phrase: string }[] = []
  let before = typed
  for (const step of steps) {
    const after = step(before)
    let start = -1
    let end = -1
    const flush = () => {
      if (start >= 0) found.push({ at: start, phrase: typed.slice(start, end + 1) })
      start = -1
    }
    for (let i = 0; i < before.length; i++) {
      if (before[i] !== ' ' && after[i] === ' ') { if (start < 0) start = i; end = i }
      else if (before[i] !== ' ') flush()
    }
    flush()
    before = after
  }
  const playoffs = new RegExp(`^(?:${PLAYOFF_WORDS.source})$`)
  return found.sort((a, b) => a.at - b.at).map(f => f.phrase.trim()).filter(p => p && !playoffs.test(p))
}

/** Whether `text` says a cut (a span, the last N games, a hand, a kind of game, a stretch). */
export function saysCut(text: string): boolean {
  const c = takeCuts(` ${normalize(text)} `).cuts
  return !!(c.from || c.to || c.last || c.hand || c.post || c.extra || c.dh || c.stretch)
}

// Not the catcher of "catcher interference", a stat of its own, which read as every inning at catcher
// (Find audit, Dec 1, 2026).
const FIELD_POSITION_WORDS = /(?<![a-z0-9])(?:(?:at|playing|by\s+(?:a|an|the)|from\s+(?:a|the)|among)\s+)?(catchers?|first\s+base(?:m[ae]n)?|second\s+base(?:m[ae]n)?|third\s+base(?:m[ae]n)?|shortstops?|left\s+field(?:ers?)?|center\s+field(?:ers?)?|right\s+field(?:ers?)?|(?<=(?:at|playing)\s+)(?:c|1b|2b|3b|ss|lf|cf|rf))(?![a-z0-9])(?!(?:'s|’s)?\s+interference)/g
const fieldPositionNumber = (word: string): number => {
  const w = word.replace(/\s+/g, ' ')
  const table: [RegExp, number][] = [[/^(catcher|c$)/, 2], [/^(first|1b)/, 3], [/^(second|2b)/, 4], [/^(third|3b)/, 5],
    [/^(shortstop|ss)/, 6], [/^(left|lf)/, 7], [/^(center|cf)/, 8], [/^(right|rf)/, 9]]
  return table.find(([re]) => re.test(w))?.[1] ?? 0
}
const STEALS_OF_HOME = /(?<![a-z0-9])(?:(\d+|one|two|three)\s+)?(?:steals?\s+of\s+home|stole\s+home|home\s+steals?)(?![a-z])/g

// ─── The plate-appearance grain, said in words ────────────────────────────────
//
// EACH PHRASE IS A SITUATION OR A SHAPE NO GAME LINE HAS, so saying it settles the grain: a count
// ("on 0-2", "full count"), the bases loaded, the outs, a walk-off, a pitch count on one at-bat
// ("10-pitch at-bat", "8-pitch walk"). Taken before the stats for the inning words' reason, and
// because "0-2" left in would be read as a number. The event a question is about ("home run",
// "walk") needs no number then, since a plate appearance holds one of it or none: read after the
// stats, from what is left, so "2 home runs on 0-2" keeps its 2 and asks nothing sensible rather than
// asking something else.
const PA_WORDS_TO_N: Record<string, number> = { no: 0, none: 0, zero: 0, one: 1, two: 2 }
const outsCount = (raw: string) => (raw in PA_WORDS_TO_N ? PA_WORDS_TO_N[raw] : Number(raw))
const BATTED_BALL_FLAG: Record<string, string> = { groundball: 'gb', grounder: 'gb', linedrive: 'ld', liner: 'ld', flyball: 'fb', popup: 'pu' }
const PA_EVENTS = '(?:walks?|strikeouts?|ks?|home runs?|homers?|hrs?|hits?|singles?|doubles?|triples?)'
// RUNS OF PLAYS: "back-to-back home runs", "5 straight strikeouts", "retired 10 in a row". Each is a
// field on the plate appearance that ends the run (inningLines.ts, `markRuns`), so saying one settles
// that grain. First in the list, so "3 home runs in a row" is never three home runs in a game, and
// with no number a run is two. Retired needs its number: "retired in a row" names no run worth asking.
const RUN_N = `(\\d+|${Object.keys(NUMBER_WORDS).filter(w => NUMBER_WORDS[w] >= 2).join('|')})`
const IN_A_ROW = '(?:straight|consecutive|successive)'
const ROW_TAIL = '\\s+in\\s+a\\s+row'
const HR_WORDS = '(?:home\\s+runs?|homers?|hrs?|jacks?|dingers?)'
const K_WORDS = '(?:strikeouts?|strike\\s+outs?|ks?|punchouts?)'
const BATTERS = '(?:batters?|hitters?|outs)'
const runCount = (raw: string | undefined, fallback: number) => (raw == null ? fallback : raw in NUMBER_WORDS ? NUMBER_WORDS[raw] : Number(raw))
const runPhrases = (words: string, field: string): { re: RegExp; conditions: (m: RegExpExecArray) => FinderCondition[] }[] => [
  // "3 straight strikeouts", "straight strikeouts".
  { re: new RegExp(`(?<![a-z0-9])(?:${RUN_N}\\s+)?${IN_A_ROW}\\s+${words}(?![a-z])`, 'g'),
    conditions: m => [{ field, op: 'gte', value: runCount(m[1], 2) }] },
  // "3 strikeouts in a row", "strikeouts in a row".
  { re: new RegExp(`(?<![a-z0-9])(?:${RUN_N}\\s+)?${words}${ROW_TAIL}(?![a-z])`, 'g'),
    conditions: m => [{ field, op: 'gte', value: runCount(m[1], 2) }] },
]
const RUN_PHRASES: { re: RegExp; conditions: (m: RegExpExecArray) => FinderCondition[] }[] = [
  { re: new RegExp(`(?<![a-z0-9])back[\\s-]+to[\\s-]+back[\\s-]+to[\\s-]+back\\s+${HR_WORDS}(?![a-z])`, 'g'),
    conditions: () => [{ field: 'hrrow', op: 'gte', value: 3 }] },
  { re: new RegExp(`(?<![a-z0-9])(?:back[\\s-]+to[\\s-]+back|b2b)\\s+${HR_WORDS}(?![a-z])`, 'g'),
    conditions: () => [{ field: 'hrrow', op: 'gte', value: 2 }] },
  ...runPhrases(HR_WORDS, 'hrrow'),
  ...runPhrases(K_WORDS, 'krow'),
  // A batter's own hits in a row, across games ("most consecutive hits", "5 straight hits").
  ...runPhrases('(?:base\\s+)?hits?', 'hitrow'),
  // "retired 10 straight", "retired the next 9 in a row", "10 straight batters retired", "10 straight outs".
  { re: new RegExp(`(?<![a-z0-9])retir(?:ed|es|ing)\\s+(?:the\\s+)?(?:last\\s+|next\\s+)?${RUN_N}\\s+(?:${IN_A_ROW}|in\\s+a\\s+row)(?:\\s+${BATTERS})?(?![a-z])`, 'g'),
    conditions: m => [{ field: 'retired', op: 'gte', value: runCount(m[1], 2) }] },
  { re: new RegExp(`(?<![a-z0-9])(?:retir(?:ed|es|ing)\\s+)?${RUN_N}\\s+${IN_A_ROW}\\s+${BATTERS}(?:\\s+retired)?(?![a-z])`, 'g'),
    conditions: m => [{ field: 'retired', op: 'gte', value: runCount(m[1], 2) }] },
  { re: new RegExp(`(?<![a-z0-9])${RUN_N}\\s+${BATTERS}\\s+retired${ROW_TAIL}(?![a-z])`, 'g'),
    conditions: m => [{ field: 'retired', op: 'gte', value: runCount(m[1], 2) }] },
]

const PA_PHRASES: { re: RegExp; conditions: (m: RegExpExecArray) => FinderCondition[] }[] = [
  ...RUN_PHRASES,
  // THE COUNT'S SPLITS, said from the hitter's side as splits pages say them: a pitcher's count is the
  // hitter behind. "Ahead in the count" on its own is the hitter's (Dec 2026).
  { re: /(?<![a-z0-9])(?:(?:when|with\s+the|with)\s+)?(?:(?:the\s+)?pitchers?\s+(?:is\s+)?ahead(?:\s+in\s+the\s+count)?|(?:in\s+(?:an?\s+)?)?pitcher['’]?s\s+counts?|(?:the\s+)?(?:hitters?|batters?)\s+(?:is\s+)?behind(?:\s+in\s+the\s+count)?|behind\s+in\s+the\s+count)(?![a-z])/g,
    conditions: () => [{ field: 'behind', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:(?:when|with\s+the|with)\s+)?(?:(?:the\s+)?pitchers?\s+(?:is\s+)?behind(?:\s+in\s+the\s+count)?|(?:in\s+(?:an?\s+)?)?(?:hitter|batter)['’]?s\s+counts?|(?:the\s+)?(?:hitters?|batters?)\s+(?:is\s+)?ahead(?:\s+in\s+the\s+count)?|ahead\s+in\s+the\s+count)(?![a-z])/g,
    conditions: () => [{ field: 'ahead', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:(?:in|with|on)\s+(?:an?\s+)?)?(?:even\s+counts?|even\s+in\s+the\s+count|(?:the\s+)?count\s+even)(?![a-z])/g,
    conditions: () => [{ field: 'even', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])afteroneoh(?![a-z])/g, conditions: () => [{ field: 'after10', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])afterohone(?![a-z])/g, conditions: () => [{ field: 'after01', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])tto(one|two|three|four)(plus)?(?![a-z])/g,
    conditions: m => [{ field: 'tto', op: m[2] ? 'gte' : 'eq', value: ['one', 'two', 'three', 'four'].indexOf(m[1]) + 1 }] },
  // What the trip before was, by the same pitcher in the same half-inning.
  { re: /(?<![a-z0-9])(?:right\s+)?(?:after|following)\s+(?:an?\s+)?(walk|bb|base\s+on\s+balls|home\s+run|homer|hr|hit)s?(?![a-z])/g,
    conditions: m => [{ field: /^(?:walk|bb|base)/.test(m[1]) ? 'afterbb' : /^(?:home|homer|hr)/.test(m[1]) ? 'afterhr' : 'afterh', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:a\s+)?(\d+)\+?\s+pitch\s+(?:at[\s-]?bats?|plate appearances?|pas?)(?![a-z])/g,
    conditions: m => [{ field: 'pitches', op: 'gte', value: Number(m[1]) }] },
  // "An 8-pitch walk": the count is taken and the event is left for the event words.
  { re: new RegExp(`(?<![a-z0-9])(?:an?\\s+)?(\\d+)\\+?\\s+pitch(?=\\s+${PA_EVENTS}(?![a-z]))`, 'g'),
    conditions: m => [{ field: 'pitches', op: 'gte', value: Number(m[1]) }] },
  // The bare plural is the count an at-bat reached ("most full counts"), the stat alias's.
  { re: /(?<![a-z0-9])(?:(?:on|in|with)\s+(?:an?\s+)?full\s+counts?|full\s+count)(?![a-z])/g,
    conditions: () => [{ field: 'balls', op: 'eq', value: 3 }, { field: 'scount', op: 'eq', value: 2 }] },
  { re: /(?<![a-z0-9.])(?:(?:on|in|with)\s+(?:an?\s+)?)?([0-3])-([0-2])(?:\s+counts?)?(?![a-z0-9.-])/g,
    conditions: m => [{ field: 'balls', op: 'eq', value: Number(m[1]) }, { field: 'scount', op: 'eq', value: Number(m[2]) }] },
  // "With 2 strikes", "two-strike hits": the strikes alone, any balls. Left to the stats, "hr with 2
  // strikes" was a pitcher's game with 2 strikes thrown (Find audit, Dec 1, 2026).
  { re: new RegExp(`(?<![a-z0-9])(?:with\\s+(two|2)\\s+strikes|(two|2)[\\s-]+strike(?=\\s+${PA_EVENTS}(?![a-z])))(?![a-z])`, 'g'),
    conditions: () => [{ field: 'scount', op: 'eq', value: 2 }] },
  // HOW THE TRIP BEGAN OR HOW THE BALL WAS HIT, each a flag on the plate appearance from the log's
  // words (inningLines.ts). Leading off the game is the first inning's; a leadoff anything else is any
  // half's. The plural "pinch hits" and "bunt hits" are hits; "pinch hitters" and "bunts" are every one.
  // Not after a number: "2 bunts in a game" is a count, the stat aliases' (`bunts`), not one trip.
  { re: /(?<![a-z0-9])(?:leading\s+off\s+(?:the\s+|a\s+)?game|game[\s-]+opening)(?![a-z])/g,
    conditions: () => [{ field: 'leadoff', op: 'eq', value: 1 }, { field: 'inn', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:lead[\s-]?off|leading\s+off(?:\s+(?:the|an?)\s+(?:inning|frame))?)(?![a-z])/g,
    conditions: () => [{ field: 'leadoff', op: 'eq', value: 1 }] },
  { re: /(?<![0-9]\s?)(?<![0-9]\+\s?)(?<![a-z0-9])pinch[\s-]?hits(?![a-z])/g,
    conditions: () => [{ field: 'ph', op: 'eq', value: 1 }, { field: 'h', op: 'gte', value: 1 }] },
  { re: /(?<![a-z0-9])pinch[\s-]?hit(?:ters?|ting)?(?![a-z])/g,
    conditions: () => [{ field: 'ph', op: 'eq', value: 1 }] },
  { re: /(?<![0-9]\s?)(?<![0-9]\+\s?)(?<![a-z0-9])(?<!sac\s)(?<!sacrifice\s)bunt\s+(?:hits?|singles?)(?![a-z])/g,
    conditions: () => [{ field: 'bunt', op: 'eq', value: 1 }, { field: 'h', op: 'gte', value: 1 }] },
  { re: /(?<![0-9]\s?)(?<![0-9]\+\s?)(?<![a-z0-9])infield\s+(?:hits?|singles?)(?![a-z])/g,
    conditions: () => [{ field: 'ifh', op: 'eq', value: 1 }] },
  { re: /(?<![0-9]\s?)(?<![0-9]\+\s?)(?<![a-z0-9])(?<!sac\s)(?<!sacrifice\s)bunts?(?![a-z])/g,
    conditions: () => [{ field: 'bunt', op: 'eq', value: 1 }] },
  // How the ball left the bat, RetroWPBL's call, said of an event: "line drive home runs", "ground
  // ball singles". Only before an event, so "most ground balls" stays the count.
  { re: new RegExp(`(?<![a-z0-9])(ground[\\s-]?ball|grounder|line[\\s-]?drive|liner|fly[\\s-]?ball|pop[\\s-]?up)(?=\\s+${PA_EVENTS}(?![a-z]))`, 'g'),
    conditions: m => [{ field: BATTED_BALL_FLAG[m[1].replace(/[\s-]/g, '')], op: 'eq', value: 1 }] },
  // Which way, said of a batted ball or an event: "pulled fly balls", "opposite field home runs",
  // "oppo singles". The kind of batted ball after it is its flag, so "pulled fly balls" is one trip.
  { re: new RegExp(`(?<![a-z0-9])(pulled|opposite[\\s-]+field|oppo|up[\\s-]+the[\\s-]+middle)(?:[\\s-]+(ground[\\s-]?balls?|grounders?|line[\\s-]?drives?|liners?|fly[\\s-]?balls?|pop[\\s-]?ups?))?(?=$|\\s)`, 'g'),
    conditions: m => [
      { field: m[1] === 'pulled' ? 'pull' : /middle/.test(m[1]) ? 'ctr' : 'oppo', op: 'eq', value: 1 },
      ...(m[2] ? [{ field: BATTED_BALL_FLAG[m[2].replace(/[\s-]/g, '').replace(/s$/, '')], op: 'eq' as const, value: 1 }] : []),
    ] },
  // "2-run homers", "solo shots": the runners on when it left, as a grand slam is the bases loaded.
  // Left to the stats, "2 run homer" was two runs scored and the homer went unused (Nov 10, 2026).
  { re: new RegExp(`(?<![a-z0-9])(?:(solo)|(one|two|three|four|[1-4])[\\s-]+runs?)\\s+(?:${HR_WORDS}|shots?|blasts?)(?![a-z])`, 'g'),
    conditions: m => [{ field: 'hr', op: 'gte', value: 1 },
      { field: 'on', op: 'eq', value: m[1] ? 0 : (m[2] in NUMBER_WORDS ? NUMBER_WORDS[m[2]] : Number(m[2])) - 1 }] },
  // A first-pitch swing is an 0-0 count, said either way ("first pitch home runs", "on the first pitch").
  { re: new RegExp(`(?<![a-z0-9])(?:on\\s+(?:the\\s+)?first[\\s-]+pitch|first[\\s-]+pitch(?=\\s+${PA_EVENTS}(?![a-z])))(?![a-z])`, 'g'),
    conditions: () => [{ field: 'balls', op: 'eq', value: 0 }, { field: 'scount', op: 'eq', value: 0 }] },
  // "Salami", "grand salami": the slang a reader typed and found nothing for (Dec 2, 2026).
  { re: /(?<![a-z0-9])(?:grand\s+slams?|(?:grand\s+)?salamis?)(?![a-z])/g,
    conditions: () => [{ field: 'hr', op: 'gte', value: 1 }, { field: 'on', op: 'eq', value: 3 }] },
  { re: /(?<![a-z0-9])(?:with\s+(?:the\s+)?)?bases[\s-]+(?:loaded|full)(?![a-z])/g,
    conditions: () => [{ field: 'on', op: 'eq', value: 3 }] },
  // "Walk-off wins" are the walk-offs: the win is what a walk-off is.
  { re: /(?<![a-z0-9])walk[\s-]?offs?(?:\s+(?:wins?|victories|games?))?(?![a-z])/g,
    conditions: () => [{ field: 'walkoff', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:with\s+)?([0-2]|no|none|zero|one|two)[\s-]+outs?(?![a-z])/g,
    conditions: m => [{ field: 'paouts', op: 'eq', value: outsCount(m[1]) }] },
  { re: /(?<![a-z0-9])(?:with\s+)?(?:(?:runners?|men|someone|somebody)\s+in\s+scoring\s+position|risp)(?![a-z])/g,
    conditions: () => [{ field: 'risp', op: 'eq', value: 1 }] },
  { re: /(?<![a-z0-9])(?:with\s+(?:the\s+)?bases\s+empty|with\s+nobody\s+on|bases\s+empty)(?![a-z])/g,
    conditions: () => [{ field: 'on', op: 'eq', value: 0 }] },
  { re: /(?<![a-z0-9])with\s+(?:runners?|men|someone|somebody)\s+on(?:\s+base)?(?![a-z])/g,
    conditions: () => [{ field: 'on', op: 'gte', value: 1 }] },
  { re: /(?<![a-z0-9])(?:(?:in|during)\s+(?:an?|one|1|a single|the same)|per)\s+(?:at[\s-]?bat|plate appearance)(?![a-z])/g,
    conditions: () => [] },
  // The grain word alone, as a search box is typed ("hr at bat", "walks plate appearance"). Not after
  // a number, which makes it a count of at-bats ("100 at bats").
  { re: /(?<![0-9]\s?)(?<![a-z0-9])(?:in\s+)?(?:at[\s-]?bats?|plate appearances?)(?![a-z])/g,
    conditions: () => [] },
]

// WHICH INNING, in words: "in the 7th", "7th inning or later", "after the 5th", "in extra innings".
// Either play-log grain can ask it, so it settles neither on its own: a count beside it ("3
// strikeouts in the 7th") is a pitcher's inning, an event with no number ("a home run in the 7th")
// is a plate appearance. Extra innings are the league's own, past its regulation length, which is
// why the parser is told that length rather than assuming nine.
const ORDINAL_WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
}
const ORD = `(\\d{1,2})(?:st|nd|rd|th)`
const ORD_WORD = `(${Object.keys(ORDINAL_WORDS).join('|')})`
const INN_PHRASES: { re: RegExp; condition: (m: string[], regulation: number) => FinderCondition }[] = [
  { re: /(?<![a-z0-9])(?:in\s+)?(?:extra\s+(?:innings?|frames?)|extras)(?![a-z])/g,
    condition: (_m, regulation) => ({ field: 'inn', op: 'gte', value: regulation + 1 }) },
  { re: new RegExp(`(?<![a-z0-9])(after|before)\\s+the\\s+(?:${ORD}|${ORD_WORD})(?:\\s+(?:inning|frame))?(?![a-z])`, 'g'),
    condition: m => {
      const v = m[2] ? Number(m[2]) : ORDINAL_WORDS[m[3]]
      return m[1] === 'after' ? { field: 'inn', op: 'gte', value: v + 1 } : { field: 'inn', op: 'lte', value: v - 1 }
    } },
  // A bare ordinal is an inning only up to the 12th: "Whitmore 50th hit" offered "Hit, 50th inning ·
  // Never" under her milestone (Dec 6, 2026 probe). Past it the word "inning" has to be typed.
  { re: new RegExp(`(?<![a-z0-9])(?:(?:in|during|through)\\s+(?:the\\s+)?)?(?:${ORD}\\s+(?:inning|frame)|([1-9]|1[0-2])(?:st|nd|rd|th)|${ORD_WORD}\\s+(?:inning|frame))(?:\\s+or\\s+(later|after|beyond|earlier|before))?(?![a-z])`, 'g'),
    condition: m => {
      const v = m[1] ? Number(m[1]) : m[2] ? Number(m[2]) : ORDINAL_WORDS[m[3]]
      const later = m[4] === 'later' || m[4] === 'after' || m[4] === 'beyond'
      const earlier = m[4] === 'earlier' || m[4] === 'before' || /^through/.test(m[0])
      return { field: 'inn', op: later ? 'gte' : earlier ? 'lte' : 'eq', value: v }
    } },
]
const EVENT_LEAN: Record<string, FinderBoardSide> = { so: 'pitching', hr: 'hitting', hrrow: 'hitting', h: 'hitting', '2b': 'hitting', '3b': 'hitting', xbh: 'hitting', bb: 'hitting', hbp: 'hitting',
  leadoff: 'hitting', ph: 'hitting', bunt: 'hitting', ifh: 'hitting', hitrow: 'hitting', '1b': 'hitting', runs: 'hitting', rbi: 'hitting' }
// The events a plate appearance can be, as words with no number beside them.
const PA_EVENT_WORDS: { re: RegExp; field: string }[] = [
  { re: /(?<![a-z])(?:hit by pitch(?:es)?|hbps?)(?![a-z])/g, field: 'hbp' },
  { re: /(?<![a-z])(?:home runs?|homers?|hrs?|dingers?)(?![a-z])/g, field: 'hr' },
  { re: /(?<![a-z])(?:walks?|walked|bbs?)(?![a-z])/g, field: 'bb' },
  { re: /(?<![a-z])(?:strikeouts?|strike outs?|struck out|ks?|punchouts?)(?![a-z])/g, field: 'so' },
  { re: /(?<![a-z])doubles?(?![a-z])/g, field: '2b' },
  { re: /(?<![a-z])triples?(?![a-z])/g, field: '3b' },
  { re: /(?<![a-z])singles?(?![a-z])/g, field: '1b' },
  // BEFORE "hit": "extra base hits with risp" was every hit with a runner in scoring position, and
  // "xbh with risp" every plate appearance with one, both answered as if asked (Dec 2, 2026).
  { re: /(?<![a-z])(?:extra[\s-]?base hits?|xbhs?)(?![a-z])/g, field: 'xbh' },
  { re: /(?<![a-z])hits?(?![a-z])/g, field: 'h' },
  // A plate appearance's RBI are the scorer's ("two-out rbi"), never the runs on the play: an error or a
  // double play scores runs nobody drove in (`PlateAppearanceLine.rbi`).
  { re: /(?<![a-z])(?:rbis?|runs batted in)(?![a-z])/g, field: 'rbi' },
]

// HOW BIG A NUMBER ONE GAME CAN HOLD, per stat in its own unit (innings in outs). Above `max` nobody
// has done it in a game, so the question can only be about a season; above `typical` it is a rare
// night and a plausible season both, so both readings are offered. Generous on purpose: a max set
// too low drops a real game question, where one set too high only offers a season reading second.
const GAME_LIMITS: Record<FinderBoardSide, Record<string, { typical: number; max: number }>> = {
  hitting: {
    h: { typical: 4, max: 7 }, ab: { typical: 6, max: 11 }, pa: { typical: 6, max: 12 }, r: { typical: 4, max: 6 },
    hr: { typical: 2, max: 4 }, '2b': { typical: 2, max: 4 }, '3b': { typical: 1, max: 3 }, rbi: { typical: 6, max: 12 },
    bb: { typical: 3, max: 6 }, so: { typical: 4, max: 6 }, hbp: { typical: 2, max: 3 }, sb: { typical: 3, max: 6 },
    cs: { typical: 1, max: 3 }, gdp: { typical: 2, max: 4 }, tb: { typical: 10, max: 19 }, ob: { typical: 5, max: 9 },
  },
  pitching: {
    ip: { typical: 27, max: 45 }, so: { typical: 12, max: 21 }, h: { typical: 12, max: 20 }, r: { typical: 9, max: 20 },
    er: { typical: 8, max: 20 }, bb: { typical: 7, max: 17 }, hr: { typical: 4, max: 6 }, hbp: { typical: 3, max: 6 },
    wp: { typical: 3, max: 6 }, bk: { typical: 2, max: 4 }, bf: { typical: 40, max: 60 },
    pitches: { typical: 125, max: 175 }, strikes: { typical: 85, max: 125 }, baserunners: { typical: 14, max: 30 },
    // A decision or a start is once a game at most.
    w: { typical: 1, max: 1 }, l: { typical: 1, max: 1 }, sv: { typical: 1, max: 1 }, hld: { typical: 1, max: 1 },
    gs: { typical: 1, max: 1 }, cg: { typical: 1, max: 1 },
  },
  fielding: {
    tc: { typical: 12, max: 22 }, po: { typical: 12, max: 21 }, a: { typical: 6, max: 12 }, e: { typical: 2, max: 4 },
    dp: { typical: 2, max: 5 }, pb: { typical: 2, max: 4 }, sba: { typical: 3, max: 8 }, ci: { typical: 1, max: 2 },
  },
}
const HITTING_HINTS = ['hitter', 'hitters', 'hitting', 'batter', 'batters', 'batting']
const FIELDING_HINTS = ['fielder', 'fielders', 'fielding', 'defense', 'defence', 'defensive', 'glove', 'turned']

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const alt = (xs: string[]) => xs.map(esc).join('|')

// A number word must be followed by a space, or "a" would read "ab" as one of something, and preceded
// by one, or "era" reads as one earned run ("er" then "a"), which is how "Sato ERA vs Queens" became
// "Earned runs at least 1" (Nov 10, 2026). A decimal is any length, and may drop its leading zero
// (".300"): `valueFor` decides which stats take one.
const NUM = `(\\d+(?:\\.\\d+)?|\\.\\d+|(?<![a-z])(?:${alt(Object.keys(NUMBER_WORDS))})(?=\\s))`
const RATE = '(\\.\\d+|0\\.\\d+)'
const PREFIX = `(?:(${alt(PREFIX_OPS.map(p => p.words))})\\s*)?`
const SUFFIX = `(?:\\s*(${alt(SUFFIX_OPS.map(p => p.words))}))?`
const STAT = `(${alt(STAT_PHRASES)})`
// The boundary is a lookaround rather than \b, because a few phrases end in "+" or start with ">".
const B_START = '(?<![a-z0-9])'
const B_END = '(?![a-z0-9])'

// "5 strikeouts", "at least 5 k", "3+ hits", "two or more homers", "no walks".
const NUMBER_FIRST = new RegExp(`${B_START}${PREFIX}${NUM}${SUFFIX}\\s*${STAT}${SUFFIX}${B_END}`, 'g')
// "k >= 5", "hits 3+", "innings at least 7".
const STAT_FIRST = new RegExp(`${B_START}${STAT}\\s*(${alt(PREFIX_OPS.map(p => p.words))})?\\s*${NUM}${SUFFIX}${B_END}`, 'g')
// "without a walk", "without walking anyone" is a stretch too far; "without a walk" is not.
const WITHOUT = new RegExp(`${B_START}without\\s+(?:a\\s+|an\\s+|any\\s+)?${STAT}${B_END}`, 'g')
// "hitting .300", "batting over .350", "a .300 hitter": a batting average with no stat named, which
// is how it is usually said. Only a decimal, so "hitting 3 home runs" is left for the passes below.
const HITTING_RATE = new RegExp(`${B_START}(?:hitting|batting|hit)\\s+${PREFIX}${RATE}${B_END}`, 'g')
const RATE_HITTER = new RegExp(`${B_START}${PREFIX}${RATE}\\s*(?:hitters?|batters?)${B_END}`, 'g')
// "4-for-4", "3 for 5": hits and at-bats, both exact, because "3-for-5" means exactly that.
// A threshold said the way people say it rather than the way the finder writes it. Rewritten to the
// finder's own phrasing before the passes run, so each reading reuses the operators above.
//   "300 hitters", "hitting 300": batting average, which is spoken without its point.
//   "era between 2 and 3", "between 20 and 30 hr": both ends, inclusive.
const BARE_AVERAGE_HITTER = /(?<![\d.])([1-4]\d\d)(?=\s+(?:hitters?|batters?)(?![a-z]))/g
const BARE_AVERAGE_HITTING = /(?<![a-z])(hitting|batting)\s+((?:over|above|under|below|at least|at most)\s+)?([1-4]\d\d)(?![\d.])/g
const RANGE_NUM = '(\\d+(?:\\.\\d+)?|\\.\\d+)'

function wordedThresholds(rest: string): string {
  const between = new RegExp(`${B_START}between\\s+${RANGE_NUM}\\s+(?:and|to|-)\\s+${RANGE_NUM}\\s+${STAT}${B_END}`, 'g')
  const statBetween = new RegExp(`${B_START}${STAT}\\s+between\\s+${RANGE_NUM}\\s+(?:and|to|-)\\s+${RANGE_NUM}${B_END}`, 'g')
  return rest
    .replace(BARE_AVERAGE_HITTER, '.$1')
    .replace(BARE_AVERAGE_HITTING, (_m: string, verb: string, op: string | undefined, n: string) => `${verb} ${op ?? ''}.${n}`)
    .replace(between, (_m: string, lo: string, hi: string, stat: string) => `at least ${lo} ${stat} and at most ${hi} ${stat}`)
    .replace(statBetween, (_m: string, stat: string, lo: string, hi: string) => `${stat} at least ${lo} and ${stat} at most ${hi}`)
}

const AND_BARE = new RegExp(`${B_START}(?:${STAT}(?=\\s+and\\s)|(?<=\\sand\\s+)${STAT})${B_END}`, 'g')
const FOR_LINE = /(?<![a-z0-9])(\d+)\s*(?:-|\s)\s*for\s*(?:-|\s)\s*(\d+)(?![a-z0-9])/g

// THE VERBS A LINE IS TOLD IN, rewritten to the stat they mean before any pass reads them. Left in,
// "hit 2 home runs" was two hits (the verb is also the stat), "drove in 5 runs" five runs scored and
// "gave up 3 home runs" the batters' home runs first (Nov 10, 2026 probe).
const VERB_NUM = `(\\d+|${Object.keys(NUMBER_WORDS).join('|')})`
const NOT_HITS = new RegExp(`${B_START}hit\\s+(?=(?:${alt(PREFIX_OPS.map(p => p.words))}\\s*)?${VERB_NUM}\\+?\\s+(?!hits?${B_END}|h${B_END}|times?${B_END})(?:${alt(STAT_PHRASES)})${B_END})`, 'g')
function spokenVerbs(rest: string): string {
  return rest
    .replace(NOT_HITS, ' ')
    // Never a line drive: "most line drives in a game" read "a" as one run driven in (Dec 8, 2026).
    .replace(new RegExp(`${B_START}(?<!line[\\s-]?)(?:drove|drives?|driving)\\s+in\\s+${VERB_NUM}(?:\\s+(?:runs?|rbis?))?${B_END}`, 'g'), ' $1 rbi ')
    .replace(/(?<![a-z])(?:(?:gave|gives?|giving)\s+up|surrender(?:ed|s)?|yield(?:ed|s)?)(?![a-z])/g, ' allowed ')
    .replace(new RegExp(`${B_START}(?:stole|steals?|swiped)\\s+${VERB_NUM}\\s+(?:bases|bags)${B_END}`, 'g'), ' $1 stolen bases ')
    .replace(new RegExp(`${B_START}walked\\s+${VERB_NUM}\\s+(?:batters|hitters)${B_END}`, 'g'), ' $1 walks allowed ')
    .replace(new RegExp(`${B_START}walked\\s+${VERB_NUM}\\s+times?${B_END}`, 'g'), ' $1 walks ')
    // A pitcher strikes batters out; a batter strikes out N times, which STAT_FIRST already reads.
    .replace(new RegExp(`${B_START}(?:struck|strikes?|striking)\\s+out\\s+${VERB_NUM}\\s+(?:batters|hitters)${B_END}`, 'g'), ' $1 strikeouts pitcher ')
    .replace(new RegExp(`${B_START}(?:struck|strikes?|striking)\\s+out\\s+${VERB_NUM}(?!\\s+times?${B_END})${B_END}`, 'g'), ' $1 strikeouts ')
}

/** Lowercase, accents folded, the comparison glyphs spelled the ASCII way, and the hyphenated
 *  forms a box score is talked about in taken apart: "3-hit game" is "3 hit game", "multi-homer" is
 *  "2 homer", "sub-3" is "sub 3". */
function normalize(text: string): string {
  // THE SAME TEXT, MANY TIMES A KEYSTROKE. Some 30 readers each normalize what was typed, and the
  // search box runs them all on every key, so this chain of regexes ran dozens of times per letter:
  // a quarter of a second of a profiled phrase at a phone's speed (Nov 30, 2026). Pure, so kept.
  const hit = NORMALIZED.get(text)
  if (hit !== undefined) return hit
  if (NORMALIZED.size >= MEMO_CAP) NORMALIZED.clear()
  const out = normalizeText(text)
  NORMALIZED.set(text, out)
  return out
}

/** Enough for every reader's text of the last few keystrokes; cleared whole rather than aged, which
 *  costs one keystroke's recompute and keeps the map from growing over a long session. */
const MEMO_CAP = 256
const NORMALIZED = new Map<string, string>()

const TTO_WORD: Record<string, string> = {
  '1st': 'one', first: 'one', '2nd': 'two', second: 'two', '3rd': 'three', third: 'three', '4th': 'four', fourth: 'four',
}
function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/≥/g, '>=').replace(/≤/g, '<=')
    .replace(/[,;!?]/g, ' ')
    .replace(/on-base/g, 'on base')
    // "Catcher's interference", the Find field's own name, read as a catcher (Find audit, Dec 1, 2026).
    .replace(/catcher['’]s interference/g, 'catchers interference')
    // "at-bats" and "extra-base hits", spelled as the glossary spells them, ranked nothing (Stats audit, Dec 1, 2026).
    // Run together too ("atbats", "extrabase"): two readers' misses (Dec 2, 2026).
    .replace(/(?<![a-z])(at|extra)-?(?=bats?(?![a-z])|base(?![a-z]))/g, '$1 ')
    .replace(/(?<![a-z0-9])multi[- ]?(?=hit|homer|hr|home run|rbi|steal|sb|strikeout|k|walk|double|run)/g, '2 ')
    // "double digit hr", "triple-digit strikeouts": the floor the phrase names.
    .replace(/(?<![a-z0-9])double[- ]?digits?(?![a-z])/g, '10+')
    .replace(/(?<![a-z0-9])triple[- ]?digits?(?![a-z])/g, '100+')
    .replace(/(?<![a-z0-9])sub-(?=[\d.])/g, 'sub ')
    // The counts an at-bat reached and the pitches thrown in them, made one token each (Dec 2026): a
    // digit or "two" left in is a number to the count reader, and "3-0" or "two strike" a situation to
    // the plate-appearance reader, so "most 3-0 counts" listed at-bats that ended 3-0.
    // The count's "after" splits and which time through the order, one token each for the same reason:
    // "after 1-0" left in was a 1-0 count, and "2nd time through" the 2nd inning (Dec 2026).
    .replace(/(?<![a-z0-9])after\s+(?:an?\s+)?(1-0|0-1)(?:\s+counts?)?(?![a-z0-9-])/g, (_m, c: string) => (c === '1-0' ? ' afteroneoh ' : ' afterohone '))
    .replace(/(?<![a-z0-9])(?:the\s+)?(1st|first|2nd|second|3rd|third|4th|fourth)(\+)?\s+time(?:\s+(?:(?:through|thru)(?:\s+(?:the\s+)?(?:order|lineup))?|facing(?:\s+(?:the|a)\s+(?:pitcher|starter))?|seeing\s+(?:the|a)\s+(?:pitcher|starter)))(?:\s+or\s+(later|more|after))?(?![a-z])/g,
      (_m, n: string, plus?: string, later?: string) => ` tto${TTO_WORD[n]}${plus || later ? 'plus' : ''} `)
    .replace(/(?<![a-z0-9])(?:3-0\s+swings|swung\s+(?:on\s+)?3-0|swings\s+(?:on|at)\s+3-0)(?![a-z0-9-])/g, ' threeohswings ')
    .replace(/(?<![a-z0-9])3-0\s+counts(?![a-z])/g, ' threeohcounts ')
    .replace(/(?<![a-z0-9])0-2\s+counts(?![a-z])/g, ' ohtwocounts ')
    .replace(/(?<![a-z0-9])(?:(?:two|2)[\s-]+strike\s+fouls|fouls\s+with\s+(?:two|2)\s+strikes)(?![a-z])/g, ' twostrikefouls ')
    .replace(/(?<![a-z0-9])first[\s-]+pitch\s+(swings|strikes)(?![a-z])/g, ' firstpitch$1 ')
    // "Team pitching" missed where "team batting" finished to its average (Dec 6, 2026 probe): each
    // side's headline rate, the one Team stats sorts on first.
    .replace(/^(\s*)team\s+pitching(?:\s+stats)?(\s*)$/, '$1team era$2')
    .replace(/^(\s*)team\s+(?:hitting|offense)(?:\s+stats)?(\s*)$/, '$1team batting average$2')
    // THE VERBS A RANKING IS ASKED IN (Dec 6, 2026 probe of the live box). "Who strikes out the most"
    // read "strikes" as a pitcher's strikes thrown, "which team scores the most" finished to home runs
    // and "which team allows the most runs" dropped "allows" and ranked runs scored. A batter strikes
    // out (a count after it is a line, which `spokenVerbs` reads); a team scores runs; "allows" is
    // "allowed", as "gives up" already was.
    .replace(/(?<![a-z])(?:strikes|striking)\s+out(?=\s+(?:the\s+)?most(?![a-z])|\s*$)/g, 'struck out')
    .replace(/(?<![a-z])(?<!runs\s)(?:scores|scored|scoring)(?=\s+(?:the\s+)?(?:most|fewest|least)\s*$)/g, 'runs scored')
    .replace(/(?<![a-z])(?:allows|allowing)(?![a-z])/g, 'allowed')
    // A PLAYER'S HIGH. "Benites season high hits" answered her season's hits and "career high" her
    // career average (Dec 6, 2026 probe): a high is the most in one game.
    .replace(/(?<![a-z])(season|career)[\s-]+(?:highs?|bests?)\s+(?:in\s+|for\s+)?([a-z][a-z ]*?)\s*$/,
      (_m: string, span: string, stat: string) => ` most ${stat} in a game${span === 'career' ? ' ever' : ''}`)
    // A PLAYER'S BEST GAME is no count: "Sato best start" answered her games started (Dec 6, 2026
    // probe). Until a reader ranks a player's games, the name alone answers with the season line.
    .replace(BEST_GAME_ASKED, ' ')
    // THE BEST IN A SPLIT. "best hitter" is the wRC+ board, which has no splits, so "best hitter vs
    // lefties" dropped the split and "best hitter with risp" listed every RISP plate appearance (Dec 6,
    // 2026 probe). In a split the measure is OPS, the one rate every split carries; a pitcher's is OPS
    // against. "best hitter on the hunters" is a team's leader, so "on" is not a split word here.
    .replace(/(?<![a-z])(?:the\s+)?best\s+(hitters?|batters?|pitchers?)(?=\s+(?:vs|versus|against|facing|with|at\s+home|on\s+the\s+road|in\s+the\s+\d)(?![a-z]))/g,
      (_m: string, who: string) => (/^p/.test(who) ? 'lowest ops against' : 'highest ops'))
    // "Two strike hitting" read as hitting streaks (Dec 6, 2026 probe): it is batting average with two
    // strikes, which "avg with 2 strikes" already answers.
    .replace(/(?<![a-z0-9])(?:two|2)[\s-]+strikes?\s+(?:hitting|batting|hitters|average|avg)(?![a-z])/g, ' avg with 2 strikes ')
    // Column labels with a digit in them ("r3%", "3-ball%", "1-2-3%"), rewritten to the words their
    // columns answer to, for the reason "k/9" is below: a digit makes the ranking reader stand down.
    // "Third" is a number word to the count reader, so the spelled-out form becomes one token too.
    .replace(/(?<![a-z0-9])(?:r3|runners?\s+on\s+third)\s*(?:%|pct|percentage|rate)(?![a-z0-9])/g, ' rthreepct ')
    .replace(/(?<![a-z0-9])3[- ]?ball\s*(?:%|pct|percentage|rate)(?![a-z0-9])/g, ' three ball rate ')
    .replace(/(?<![a-z0-9])1-2-3\s*(?:%|pct|(?:inning\s+)?(?:rate|percentage))(?![a-z0-9])/g, ' clean inning rate ')
    .replace(/(\d)-(?=[a-z])/g, '$1 ')
    // "most k's" found nothing (Nov 10, 2026): the apostrophe left "k" and "s" apart. Only after a
    // stat's letters, so a name keeps its own ("O'Neil").
    .replace(/(?<![a-z])(k|hr|rbi|sb|bb|so|hbp|2b|3b|xbh|cg|dp|ip|ab|pa|gs|qs)['’]s(?![a-z])/g, '$1s')
    // "k/9", "hr per 7", "bb/9": a per-innings rate, written with a number that is no count. Rewritten
    // to a word, since a digit anywhere makes the ranking reader stand down ("5 k" is a game line).
    .replace(/(?<![a-z0-9])(k|so|strikeouts?|hr|home\s*runs?|bb|walks?)\s*(?:\/|per)\s*(?:9|7|nine|seven)(?:\s+innings?)?(?![a-z0-9])/g,
      (_m: string, w: string) => (/^(?:k|so|s)/.test(w) ? ' kpernine ' : /^h/.test(w) ? ' hrpernine ' : ' bbpernine '))
    .replace(/(?<![a-z0-9])(k|hr|bb)[79](?![a-z0-9])/g, (_m: string, w: string) => ` ${w === 'k' ? 'k' : w}pernine `)
    // "caught stealing twice": a count like any other.
    .replace(/(?<![a-z])twice(?![a-z])/g, '2 times')
    .replace(/\s+/g, ' ')
    .trim()
}

// A SLIP IN A STAT WORD ("5 strikeuots", "2 homres") made the whole question unreadable: the stat
// was not found, so the number had nothing beside it and nothing was suggested. Each word is put
// right when it is one slip from exactly one word the questions are made of. Only words of six
// letters or more, because shorter ones collide with real names and teams ("twins" is one letter
// from "wins"), and never a word that is itself a team's, which the caller passes in. The corrected
// question is what the row then states in words, so a wrong guess shows before anyone acts on it.
//
// NOT THE FIELDING WORDS. The name search runs its text through this too (`nameWords`), so a stat
// word one slip from a common name rewrites the name: "chances" would turn Chance into a stat and
// "turned" would turn Turner into a hint, and the player would go unfound. A slip in "erorrs" just
// goes unread, which costs a row nobody gets rather than a player nobody can find.
const STAT_VOCAB: string[] = (() => {
  const words = new Set<string>()
  const phrases = Object.keys(STAT_ALIASES).filter(p => {
    const a = STAT_ALIASES[p]
    return a.hitting || a.pitching
  })
  for (const p of [...phrases, ...PITCHING_HINTS, ...HITTING_HINTS]) {
    for (const w of p.split(' ')) if (w.length >= 4) words.add(w)
  }
  return [...words]
})()
const STAT_WORDS = new Set(STAT_VOCAB)

// Words one slip from a stat word that are words of their own: "extras" is extra innings, not a
// misspelled "extra" (base hits), and "around" ("batted around") is not "ground" (balls).
const NOT_TYPOS = new Set(['extras', 'around'])

function fixStatTypos(text: string, keep: ReadonlySet<string> = new Set()): string {
  const fixed = text.replace(/[a-z]{6,}/g, w => (keep.has(w) ? w : statWordFor(w)))
  // A SHORT WORD AFTER THE START OF A TWO-WORD STAT: "home rnus" is home runs. Short words are left
  // alone above because they collide with names; after "home" the only question is which stat, so
  // one slip (a swap counts as one) is read as the stat's second word (Dec 1, 2026).
  if (!/[a-z]{4,} [a-z]{3,5}(?![a-z])/.test(fixed)) return fixed
  const words = fixed.split(' ')
  for (let i = 1; i < words.length; i++) {
    const second = PAIR_SECONDS.get(words[i - 1])
    const b = words[i]
    if (!second || b.length < 3 || b.length > 5 || !/^[a-z]+$/.test(b) || second.includes(b)) continue
    const fix = second.find(w => w.length === b.length && editDistance(b, w, 1) <= 1)
    if (fix) words[i] = fix
  }
  return words.join(' ')
}

/** The second words of the two-word stat phrases, by their first ("home" to "runs" and "run"). */
const PAIR_SECONDS: Map<string, string[]> = (() => {
  const m = new Map<string, string[]>()
  for (const p of Object.keys(STAT_ALIASES)) {
    const w = p.split(' ')
    if (w.length !== 2 || w[0].length < 4 || w[1].length < 3) continue
    m.set(w[0], [...new Set([...(m.get(w[0]) ?? []), w[1]])])
  }
  return m
})()

/** The stat word `w` is a slip of, or `w`. Kept per word: every reader passes the question through
 *  here, and each pass measured every long word against the whole vocabulary, so a name typed into
 *  the box ("whitmore") was compared with every stat word dozens of times per keystroke. */
const STAT_WORD_FOR = new Map<string, string>()
function statWordFor(w: string): string {
  const hit = STAT_WORD_FOR.get(w)
  if (hit !== undefined) return hit
  let out = w
  if (!STAT_WORDS.has(w) && !FILLER.has(w) && !NOT_TYPOS.has(w)) {
    const max = w.length >= 9 ? 2 : 1
    let best: string | null = null, bestD = max + 1, tie = false
    for (const v of STAT_VOCAB) {
      const d = editDistance(w, v, max)
      if (d < bestD) { best = v; bestD = d; tie = false } else if (d === bestD) tie = true
    }
    if (best && bestD <= max && !tie) out = best
  }
  if (STAT_WORD_FOR.size >= MEMO_CAP) STAT_WORD_FOR.clear()
  STAT_WORD_FOR.set(w, out)
  return out
}

const RATE_FIELDS = new Set(['avg', 'obp', 'slg', 'ops', 'era', 'whip', 'fpct', 'oavg', 'oobp', 'oslg', 'oops'])

/** The number a match carried, in the field's own unit once the side is known: innings in outs
 *  ("6.2" is 20), a rate in its last printed digit (".300" is 300), which is why the raw text is
 *  kept. The finder's own parser does the converting, so a typed question and a typed box agree. */
function valueFor(side: FinderBoardSide, field: string, raw: string, shift: number): number | null {
  const text = raw in NUMBER_WORDS ? String(NUMBER_WORDS[raw]) : raw
  const n = Number(text)
  if (!Number.isFinite(n)) return null
  // A decimal anywhere but innings and a rate is not a count of anything, and an innings decimal
  // is thirds: "6.5 innings" is not a figure that exists.
  if (!Number.isInteger(n) && !RATE_FIELDS.has(field) && !(field === 'ip' && /^\d+\.[0-2]$/.test(text))) return null
  return Math.max(0, parseFinderValue(side, field, text) + shift)
}

// A YEAR IS A SEASON TO ASK ABOUT, never a count: "most hr 2026" read as "at least 2026 home runs"
// answers nothing. The one exception is a figure only pitches and strikes reach in a season, so
// "2500 pitches" stays a count. Any year baseball has been played in, so a typo of a number is not
// taken for one.
const YEAR = /(?<![a-z0-9.])(?:(?:in|during|for)\s+)?(18[7-9]\d|19\d\d|20\d\d)(?![a-z0-9.])/g
const COUNT_OF_PITCHES = new RegExp(`^\\s*(?:\\+|or more|plus)?\\s*(${alt(STAT_PHRASES.filter(p => {
  const f = STAT_ALIASES[p].pitching
  return f === 'pitches' || f === 'strikes'
}))})${B_END}`)

// A WHOLE CAREER, or every season there has been: "most hr all time", "Whitmore career". Taken
// before the season words, since "of all time" would otherwise leave "all time" for nothing to read.
const CAREER_WORDS = /(?<![a-z])(of all time|all time|all-time|alltime|ever|in history|history|career|careers|lifetime)(?![a-z])/g

// A PART OF A PLAYER'S CARD: "Ohtani splits", "Whitmore game log". Phrases first, as everywhere.
// Not "games" alone, which is how a Find question is asked ("3 hit games"), and not "war", which
// is a stat before it is a section.
const PLAYER_PART_WORDS: { re: RegExp; part: PlayerPart }[] = [
  { re: /(?<![a-z])(game logs?|gamelogs?|logs?|recent games|last games)(?![a-z])/g, part: 'log' },
  { re: /(?<![a-z])(splits?|vs lefties|vs righties|vs lhp|vs rhp|home and away|home away|home road)(?![a-z])/g, part: 'splits' },
  { re: /(?<![a-z])(pitch mix|pitch profile|pitch locations?|heat ?maps?|plate discipline|arsenal|repertoire)(?![a-z])/g, part: 'pitches' },
  { re: /(?<![a-z])(percentiles?(?:\s+rank(?:ing)?s?)?)(?![a-z])/g, part: 'percentiles' },
  { re: /(?<![a-z])(advanced stats|advanced|sabermetrics|statcast)(?![a-z])/g, part: 'advanced' },
  // Not the first word of a stat's name. The box completes "Bryant fielding" to "bryant fielding
  // percentage", and taking "fielding" out of that left "percentage" to be read as a name: the
  // search looked for a player called "bryant percentage" and found nobody (Nov 30, 2026).
  { re: /(?<![a-z])(fielding(?!\s+(?:percentage|pct|average|avg|runs?|independent))|defen[cs]e)(?![a-z])/g, part: 'fielding' },
  { re: /(?<![a-z])(contract|salary)(?![a-z])/g, part: 'contract' },
  { re: /(?<![a-z])(spray charts?|spray|hit locations?|hit chart)(?![a-z])/g, part: 'spray' },
  { re: /(?<![a-z])(matchups?|vs pitchers|vs batters)(?![a-z])/g, part: 'matchups' },
]

/** `rest` with any word for a part of the card blanked out (same length), and the last part named. */
function takePart(rest: string): { rest: string; part: PlayerPart | null } {
  let part: PlayerPart | null = null
  for (const w of PLAYER_PART_WORDS) rest = rest.replace(w.re, m => { part = w.part; return ' '.repeat(m.length) })
  return { rest, part }
}

/** `rest` with any word for a whole career blanked out (same length), and whether there was one. */
function takeCareer(rest: string): { rest: string; career: boolean } {
  let career = false
  const out = rest.replace(CAREER_WORDS, m => { career = true; return ' '.repeat(m.length) })
  return { rest: out, career }
}

/** `rest` with any year blanked out (same length, so offsets still line up), and the year. The
 *  last one wins, as with a stat named twice. */
function takeYear(rest: string): { rest: string; season: number | null } {
  let season: number | null = null
  const out = rest.replace(YEAR, (m: string, y: string, at: number) => {
    if (COUNT_OF_PITCHES.test(rest.slice(at + m.length))) return m
    season = Number(y)
    return ' '.repeat(m.length)
  })
  return { rest: out, season }
}

/**
 * The teams in `rest`, each in its ROLE, and every team the name could mean: a city two teams share
 * ("Chicago") is every one of them, and each becomes a reading of its own rather than a guess. A
 * name that means one team is the ordinary case of the same thing. "vs", "against" and "facing" name
 * the opponent; "at Boston" is a road game in Boston, the opponent and the venue with it; any other
 * mention is the team played for. Each match is blanked to spaces of its own length.
 */
function takeClubs(rest: string, clubs: readonly FinderClubAlias[], venue: FinderVenue):
  { rest: string; teamIds: (string | null)[]; oppIds: (string | null)[]; venue: FinderVenue } {
  let teamIds: (string | null)[] = [null]
  let oppIds: (string | null)[] = [null]
  const byName = new Map<string, string[]>()
  for (const c of clubs) {
    for (const raw of c.names) {
      const name = normalize(raw)
      if (!name) continue
      const ids = byName.get(name) ?? []
      if (!ids.includes(c.id)) ids.push(c.id)
      byName.set(name, ids)
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length)
  if (names.length) {
    const clubRe = new RegExp(`(?<![a-z0-9])(?:(vs\\.?|versus|against|v\\.?|facing|faced|off|at|for|by|with)\\s+)?(?:the\\s+)?(${alt(names)})(?![a-z0-9])`, 'g')
    rest = rest.replace(clubRe, (m: string, lead: string | undefined, name: string) => {
      const ids = byName.get(name)!
      if (lead && /^(vs|versus|against|v|facing|faced|off)/.test(lead)) oppIds = ids
      else if (lead === 'at') { oppIds = ids; if (venue === 'any') venue = 'away' }
      else teamIds = ids
      return ' '.repeat(m.length)
    })
  }
  return { rest, teamIds, oppIds, venue }
}

/** The venue words in `rest`, blanked, and the venue they name. */
function takeVenue(rest: string, venue: FinderVenue): { rest: string; venue: FinderVenue } {
  // Never the "home" of a home run or home plate, which a reader who has not taken the stats out
  // first would read as "at home": "home runs off Boston" was the runs scored at home (Nov 10, 2026).
  // Nor the base stolen: "steals of home" is a count, not a split.
  // Blanked letter for letter, so what is left lines up with what was typed (`narrowingPhrases`).
  rest = rest.replace(/(?<![a-z])(at home|home games?|(?<!(?:of|stole|steals?|stealing)\s+)home(?![\s-]*(?:runs?|rs?|plate|team)(?![a-z])))(?![a-z])/g, m => { venue = 'home'; return ' '.repeat(m.length) })
  rest = rest.replace(/(?<![a-z])(on the road|road games?|road|away games?|away)(?![a-z])/g, m => { venue = 'away'; return ' '.repeat(m.length) })
  return { rest, venue }
}

/**
 * A question that is only WHO AND WHERE: "vs Boston", "at the Firebells", "for LA at home 2026". What
 * is left once a player's name is taken out of "Sato vs hunters", which the Find parser reads as no
 * question since it names no stat. Null when anything else is left, or when no team or venue is named.
 */
export function parseClubScope(...args: Parameters<typeof parseClubScopeFresh>): ReturnType<typeof parseClubScopeFresh> { return cached(parseClubScopeFresh, ...args) }
function parseClubScopeFresh(text: string, clubs: readonly FinderClubAlias[]):
  { teamIds: (string | null)[]; oppIds: (string | null)[]; venue: FinderVenue; season: number | null; per: FinderPer | null } & Cuts | null {
  const year = takeYear(` ${normalize(text)} `)
  // A span, the last N games or an arm is a scope too: "Whitmore in September", "Whitmore last game".
  const cut = takeCuts(year.rest)
  const v = takeVenue(cut.rest, 'any')
  const c = takeClubs(v.rest, clubs, v.venue)
  let rest = c.rest
  let per: FinderPer | null = null
  rest = rest.replace(SEASON_WORDS, m => { per = 'season'; return ' '.repeat(m.length) })
  if (GAME_WORDS.test(rest)) per ??= 'game'
  const cuts = cut.cuts
  // A stretch needs a stat to be the best of.
  if (cuts.stretch) return null
  const named = c.teamIds[0] != null || c.oppIds[0] != null || c.venue !== 'any' || !!(cuts.from || cuts.to || cuts.last || cuts.hand || cuts.extra || cuts.dh)
  const left = rest.split(/[^a-z0-9]+/).filter(w => w && !FILLER.has(w) && !['off', 'faced', 'log', 'logs'].includes(w))
  return named && !left.length ? { teamIds: c.teamIds, oppIds: c.oppIds, venue: c.venue, season: year.season, per, ...cuts } : null
}

/**
 * A TEAM'S RECORD in some of its games: "Hunters home record", "Queens last 10", "Firebells in August",
 * "Heights record vs Queens". Find's team games with nothing asked, whose answer is the won-lost record
 * (`finderAnswerText`). Needs one team and something that narrows its games, since the team alone is
 * its page and "Firebells last game" is the game itself.
 */
export function parseClubRecord(...args: Parameters<typeof parseClubRecordFresh>): ReturnType<typeof parseClubRecordFresh> { return cached(parseClubRecordFresh, ...args) }
function parseClubRecordFresh(text: string, clubs: readonly FinderClubAlias[]):
  { teamId: string; oppId: string | null; venue: FinderVenue; season: number | null } & Cuts | null {
  const year = takeYear(` ${normalize(text)} `)
  const cut = takeCuts(year.rest)
  if (cut.cuts.hand || cut.cuts.stretch) return null
  const v = takeVenue(cut.rest, 'any')
  const c = takeClubs(v.rest, clubs, v.venue)
  let rest = c.rest
  let said = false
  rest = rest.replace(/(?<![a-z])(?:records?|w\s*l|won\s+lost|results?|wins\s+and\s+losses)(?![a-z])/g, m => { said = true; return ' '.repeat(m.length) })
  const teamId = c.teamIds.length === 1 ? c.teamIds[0] : null
  const oppId = c.oppIds.length === 1 ? c.oppIds[0] : null
  if (!teamId || teamId === oppId) return null
  const { from, to, last, post, extra, dh } = cut.cuts
  const narrowed = !!(from || to || (last && last > 1) || post || extra || dh) || c.venue !== 'any' || (said && !!oppId)
  const left = rest.split(/[^a-z0-9]+/).filter(w => w && !FILLER.has(w) && !SEASON_WORDS_SET.has(w))
  return narrowed && !left.length ? { teamId, oppId, venue: c.venue, season: year.season, ...cut.cuts } : null
}
const SEASON_WORDS_SET = new Set(['season', 'year', 'this', 'games', 'game'])

/**
 * Whether a word is one a question is made of rather than part of a name: a stat, a filler word, a
 * side or a grain, a lead word, a number. A player's surname that is one of these ("Walker" is not,
 * "Home" would be) is never matched alone, only with the first name, so a question word is never
 * taken for a player.
 */
export function isQuestionWord(word: string): boolean {
  const w = normalize(word)
  if (!w || /\d/.test(w)) return true
  if (FILLER.has(w) || LEADER_FILLER.has(w) || PITCHING_HINTS.includes(w) || HITTING_HINTS.includes(w) || FIELDING_HINTS.includes(w)) return true
  if (/^(innings?|frames?|seasons?|year|career|home|road|away|first|last|off|faced|versus|records?|longest|shortest|straight|row|consecutive|retired|count|full|bases|loaded|empty|outs?|walk|offs?|runners?|scoring|position|extra|grand|slams?|back|immaculate|comebacks?|rall(?:y|ies)|highest|lowest|fewest|top|best|worst|leaders?|least)$/.test(w)) return true
  STAT_ANY.lastIndex = 0
  return STAT_ANY.test(` ${w} `)
}

/**
 * Every reading of `text` as a finder question, best first, or an empty list when it is not one.
 *
 * One reading per side, and per team when a name could mean more than one (two Chicagos, two
 * Los Angeleses), capped at four. A condition the text names twice ("3 hits 4 hits") keeps the
 * last, which is what a reader who corrected themselves meant.
 *
 * `sides` are the ones the section's Find board has. Fielding is WPBL's alone until MLB stores
 * fielding lines, so it is asked for rather than assumed: offered to MLB, "2 errors" would be a
 * link to a board that cannot answer it. `innings` is the same kind of fact: only a section that
 * reads its plays has the inning grain, and asked of one that does not, an inning question reads as
 * nothing rather than as the game question it is not.
 */
export function parseFinderText(...args: Parameters<typeof parseFinderTextFresh>): ReturnType<typeof parseFinderTextFresh> { return cached(parseFinderTextFresh, ...args) }
function parseFinderTextFresh(
  text: string, clubs: readonly FinderClubAlias[] = [],
  sides: readonly FinderBoardSide[] = ['hitting', 'pitching'],
  { plays = false, regulationInnings = 9 }: { plays?: boolean; regulationInnings?: number } = {},
): ParsedFinder[] {
  const clubWords = new Set(clubs.flatMap(c => c.names.flatMap(n => normalize(n).split(' '))))
  let rest = ` ${wordedThresholds(spokenVerbs(fixStatTypos(normalize(text), clubWords)))} `
  if (!rest.trim()) return []
  const year = takeYear(rest)
  rest = year.rest
  const season = year.season
  const cut = takeCuts(rest)
  rest = cut.rest
  const { cuts } = cut

  // THE INNING GRAIN, taken before the stats because "inning" is also innings pitched ("5 innings, no
  // walks"): left in, "in an inning" would read as nothing or as a stat. Only a phrase that cannot be
  // a count of innings says it, so "5 innings" stays a start. The named feats are a whole question
  // in a word and carry their own conditions, which is why they can stand with no number.
  let inningHint = false
  const feats: FinderCondition[] = []
  rest = rest.replace(INNING_FEATS, (m: string, feat: string) => {
    inningHint = true
    feats.push(...featConditions(feat))
    return ' '.repeat(m.length)
  })
  rest = rest.replace(INNING_WORDS, m => { inningHint = true; return ' '.repeat(m.length) })
  for (const { re, conditions } of TEAM_INNING_PHRASES) {
    rest = rest.replace(re, (...args: unknown[]) => {
      inningHint = true
      feats.push(...conditions(args.slice(0, -2) as string[]))
      return ' '.repeat((args[0] as string).length)
    })
  }
  if (inningHint) {
    rest = rest.replace(BATTERS_IN_INNING, (m: string, n: string) => {
      feats.push({ field: 'pa', op: 'gte', value: Number(n) })
      return ' '.repeat(m.length)
    })
  }
  let paHint = false
  for (const { re, conditions } of PA_PHRASES) {
    rest = rest.replace(re, (...args: unknown[]) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray
      paHint = true
      feats.push(...conditions(m))
      return ' '.repeat((args[0] as string).length)
    })
  }
  // A TEAM'S GAME: its named feats first (they hold numbers "won by 10" would otherwise give a stat),
  // then the words that say the team. Not with an inning, which on Hitting is a team's already.
  let clubHint = false
  let featSide: FinderBoardSide | null = cut.batters ? 'pitching' : null
  // A PLAYER'S NAMED GAME first (see GAME_FEATS), which settles the grain at a single game.
  let gameFeat = false
  for (const { re, side, conditions } of GAME_FEATS) {
    rest = rest.replace(re, (...args: unknown[]) => {
      gameFeat = true
      featSide = side
      feats.push(...conditions(args.slice(0, -2) as string[]))
      return ' '.repeat((args[0] as string).length)
    })
  }
  for (const { re, side, conditions } of CLUB_FEATS) {
    rest = rest.replace(re, (...args: unknown[]) => {
      clubHint = true
      featSide = side
      feats.push(...conditions(args.slice(0, -2) as string[]))
      return ' '.repeat((args[0] as string).length)
    })
  }
  rest = rest.replace(CLUB_WORDS, m => { clubHint = true; return ' '.repeat(m.length) })
  // A RELIEVER is a pitcher who did not start: "relievers with 3 ks" said "not used: relievers".
  let reliever = false
  rest = rest.replace(/(?<![a-z])(?:relief\s+pitchers?|relievers?|bullpen|closers?)(?![a-z])/g, m => { reliever = true; return ' '.repeat(m.length) })
  // A FIELDING POSITION ("errors at shortstop", "by a catcher", "at 2b"): only a fielder's inning knows
  // where a play was made, so naming one asks Fielding by the inning. The abbreviations only after
  // "at" or "playing", since a bare "2b" is a double and "ss" could start a name.
  let posCond: FinderCondition | null = null
  rest = rest.replace(FIELD_POSITION_WORDS, (m: string, word: string) => {
    const n = fieldPositionNumber(word)
    if (!n) return m
    posCond = { field: 'pos', op: 'eq', value: n }
    featSide = 'fielding'
    inningHint = true
    return ' '.repeat(m.length)
  })
  // A STEAL OF HOME needs no number ("steals of home" is any), and is read whole before the stats,
  // which would take "steals" alone and leave "home" for the venue.
  rest = rest.replace(STEALS_OF_HOME, (m: string, n: string | undefined) => {
    feats.push({ field: 'sbh', op: 'gte', value: n ? Number(NUMBER_WORDS[n] ?? n) : 1 })
    return ' '.repeat(m.length)
  })
  let innSaid = false
  for (const { re, condition } of INN_PHRASES) {
    rest = rest.replace(re, (...args: unknown[]) => {
      innSaid = true
      feats.push(condition(args.slice(0, -2) as string[], regulationInnings))
      return ' '.repeat((args[0] as string).length)
    })
  }
  // A BARE "INNING" AFTER A COUNT IS THE GRAIN TOO: "3 strikeouts inning", "3 strikeout innings", "2 hr
  // inning", the way a search box is typed. Read as innings pitched only with its own number right
  // before it ("5 innings, no walks") or "pitched" after it. Missed, the question fell back to a game
  // and said "not used: inning". After the named innings above, which take "7th inning" whole.
  rest = rest.replace(/(?<![a-z0-9])(?:in\s+)?(?:innings?|frames?)(?![a-z])/g, (m: string, at: number, all: string) => {
    if (BARE_INNING_COUNT.test(all.slice(0, at)) || /^\s+pitched/.test(all.slice(at + m.length))) return m
    inningHint = true
    return ' '.repeat(m.length)
  })
  // Both at once ("on 0-2 in an inning") is no one question, and a section that does not read its
  // plays has neither grain: nothing, rather than the game question it is not.
  if ((inningHint || paHint || innSaid) && (!plays || (inningHint && paHint))) return []

  // `at` is where in the text it was written, so the conditions keep the reader's order: the first
  // one is the board's headline. Every match is blanked to spaces of its own length, which is what
  // keeps those offsets comparable across the passes.
  // `bare` is a number with no comparison word, which reads as "at least", except on a stat whose
  // good end is the low one: "a 2.50 ERA" is a ceiling, not a floor.
  type Pending = { alias: StatAlias; op: FinderOp; raw: string; shift: number; at: number; bare: boolean }
  const pending: Pending[] = []
  const forLine = { h: 0, ab: 0, seen: false }

  rest = rest.replace(FOR_LINE, (m: string, h: string, ab: string) => {
    forLine.h = Number(h); forLine.ab = Number(ab); forLine.seen = true
    return ' '.repeat(m.length)
  })
  const rateWords = (m: string, pre: string | undefined, num: string, at: number) => {
    const p = PREFIX_OPS.find(o => o.words === pre)
    pending.push({ alias: STAT_ALIASES.avg, op: p?.op ?? 'gte', raw: num, shift: p?.shift ?? 0, at, bare: !p })
    return ' '.repeat(m.length)
  }
  rest = rest.replace(HITTING_RATE, rateWords).replace(RATE_HITTER, rateWords)
  const numberFirst = (m: string, pre: string | undefined, num: string, suf1: string | undefined, stat: string, suf2: string | undefined, at: number) => {
    const p = PREFIX_OPS.find(o => o.words === pre)
    const s = SUFFIX_OPS.find(o => o.words === (suf1 ?? suf2))
    const zero = num in NUMBER_WORDS ? NUMBER_WORDS[num] === 0 : Number(num) === 0
    // A bare count means "at least", the way every stat search reads "5 strikeouts". A bare zero
    // cannot: "at least 0 walks" is every line in the league, and "0 walks" plainly means none.
    const op: FinderOp = p?.op ?? s?.op ?? (zero ? 'eq' : 'gte')
    pending.push({ alias: STAT_ALIASES[stat], op, raw: num, shift: p?.shift ?? 0, at, bare: !p && !s && !zero })
    return ' '.repeat(m.length)
  }
  const statFirst = (m: string, stat: string, opWords: string | undefined, num: string, suf: string | undefined, at: number) => {
    const p = PREFIX_OPS.find(o => o.words === opWords)
    const s = SUFFIX_OPS.find(o => o.words === suf)
    const zero = num in NUMBER_WORDS ? NUMBER_WORDS[num] === 0 : Number(num) === 0
    pending.push({ alias: STAT_ALIASES[stat], op: p?.op ?? s?.op ?? (zero ? 'eq' : 'gte'), raw: num, shift: p?.shift ?? 0, at, bare: !p && !s && !zero })
    return ' '.repeat(m.length)
  }
  // A playing-time floor ("5+ pa") before any stat can take its number (`takeFloor`). Placed last,
  // wherever it was typed, so the stat it qualifies stays the board's headline.
  const floored = takeFloor(rest)
  if (floored.floor) {
    pending.push({ alias: floored.floor.alias, op: 'gte', raw: floored.floor.raw, shift: 0, at: rest.length, bare: false })
    rest = floored.rest
  }
  // Before the counts, or "without a walk" reads as one walk.
  rest = rest.replace(WITHOUT, (m: string, stat: string, at: number) => {
    pending.push({ alias: STAT_ALIASES[stat], op: 'eq', raw: '0', shift: 0, at, bare: false })
    return ' '.repeat(m.length)
  })
  // Whichever order the reader wrote in goes first. Run the other way round, "hits 3 walks 0"
  // would pair the 3 with the walks.
  const firstAt = (re: RegExp) => { re.lastIndex = 0; const i = rest.search(re); return i < 0 ? Infinity : i }
  if (firstAt(STAT_FIRST) < firstAt(NUMBER_FIRST)) {
    rest = rest.replace(STAT_FIRST, statFirst).replace(NUMBER_FIRST, numberFirst)
  } else {
    rest = rest.replace(NUMBER_FIRST, numberFirst).replace(STAT_FIRST, statFirst)
  }
  // "hr and a triple": a count stat with no number of its own, joined by "and" to one that has, is
  // one of it. Left, the home run went unused and the row asked for triples alone (Nov 10, 2026).
  if (pending.length) {
    rest = rest.replace(AND_BARE, (m: string, a: string | undefined, b: string | undefined, at: number) => {
      const alias = STAT_ALIASES[a ?? b ?? '']
      if (!alias || Object.values(alias).some(f => RATE_FIELDS.has(f) || f === 'ip')) return m
      pending.push({ alias, op: 'gte', raw: '1', shift: 0, at, bare: false })
      return ' '.repeat(m.length)
    })
  }
  // An inning named with nothing else to say which grain: a count is a pitcher's inning ("3
  // strikeouts in the 7th"), anything else a plate appearance ("a home run in the 7th").
  if (innSaid && !inningHint && !paHint) {
    if (pending.length) inningHint = true
    else paHint = true
  }
  // A plate appearance's event, named with no number: "a home run on 0-2" is one home run. After the
  // stats, whose numbered events have gone, and before the venue, which would take the "home" of a
  // home run for "at home".
  if (paHint) {
    for (const { re, field } of PA_EVENT_WORDS) {
      rest = rest.replace(re, m => {
        if (!feats.some(c => c.field === field)) feats.push({ field, op: 'gte', value: 1 })
        return ' '.repeat(m.length)
      })
    }
  }
  if (reliever && pending.length) featSide = 'pitching'
  // "Errors at shortstop": a fielding stat said with no number beside a position is any of it.
  if (posCond && !pending.length) {
    rest = rest.replace(STAT_ONLY, (m: string, p: string) => {
      const alias = STAT_ALIASES[p]
      if (!alias?.fielding) return m
      feats.push({ field: alias.fielding, op: 'gte', value: 1 })
      return ' '.repeat(m.length)
    })
  }
  // A COUNT SAID WITH NO NUMBER: "Hunters doubles", "Whitmore home runs", "home runs vs SF". Every one
  // of them, so at least one. Until Nov 11, 2026 a stat with no number beside it was no question, and
  // "Hunters doubles" offered nothing. Exactly one counting stat: a rate has no "any of it", and two
  // ("doubles and triples") could mean either or both. `bare` tells the search to want a who or a where
  // with it, since a lone "doubles" is the definition's and the leaders' to answer.
  let bare = false
  if (!pending.length && !forLine.seen && !feats.length && !posCond && !inningHint && !paHint && !innSaid) {
    const found: { alias: StatAlias; at: number; len: number }[] = []
    rest.replace(STAT_ONLY, (m: string, p: string, at: number) => {
      const alias = STAT_ALIASES[p]
      if (alias && p.length > 1) found.push({ alias, at, len: m.length })
      return m
    })
    const a = found.length === 1 ? found[0].alias : null
    const fields = a ? [a.hitting, a.pitching, a.fielding, a.overall].filter((f): f is string => !!f) : []
    if (fields.length && !fields.some(f => RATE_FIELDS.has(f) || f === 'ip' || f === 'pitches')) {
      const { alias, at, len } = found[0]
      pending.push({ alias, op: 'gte', raw: '1', shift: 0, at, bare: false })
      rest = rest.slice(0, at) + ' '.repeat(len) + rest.slice(at + len)
      bare = true
    }
  }
  if (!pending.length && !forLine.seen && !feats.length && !posCond) return []
  pending.sort((x, y) => x.at - y.at)

  // Where, and against whom. Read after the stats, so "home runs" has already gone and cannot be
  // taken for "at home".
  const placed = takeVenue(rest, 'any')
  rest = placed.rest
  let venue: FinderVenue = placed.venue

  const clubbed = takeClubs(rest, clubs, venue)
  rest = clubbed.rest
  venue = clubbed.venue
  const { teamIds, oppIds } = clubbed

  // The grain, from what is left: the stats and teams are gone, so "home runs" cannot be "runs" here
  // and "games played" has already been read as a stat.
  let seasonHint = false
  rest = rest.replace(SEASON_WORDS, m => { seasonHint = true; return ' '.repeat(m.length) })
  const gameHint = GAME_WORDS.test(rest)

  const leftover = rest.split(/[^a-z0-9]+/).filter(Boolean)
  const words = new Set(leftover)
  const hinted: Record<FinderBoardSide, boolean> = {
    hitting: HITTING_HINTS.some(w => words.has(w)),
    pitching: PITCHING_HINTS.some(w => words.has(w)),
    fielding: FIELDING_HINTS.some(w => words.has(w)),
  }
  const hints = new Set([...PITCHING_HINTS, ...HITTING_HINTS, ...FIELDING_HINTS])
  const ignored = leftover.filter((w, i) => !FILLER.has(w) && !hints.has(w) && leftover.indexOf(w) === i)

  const readings: { parsed: ParsedFinder; score: number }[] = []
  for (const side of sides) {
    // An inning is a pitcher's on Pitching and a team's turn at the plate on Hitting, and Fielding has
    // none: the grain check below drops a side whose fields cannot ask it.
    if (paHint && side === 'fielding') continue
    if (featSide && side !== featSide) continue
    const byField = new Map<string, FinderCondition>()
    for (const c of feats) byField.set(c.op === 'eq' ? c.field : `${c.field}:${c.op}`, c)
    let ok = true
    let score = 0
    if (forLine.seen) {
      if (side !== 'hitting') ok = false
      else {
        byField.set('h', { field: 'h', op: 'eq', value: forLine.h })
        byField.set('ab', { field: 'ab', op: 'eq', value: forLine.ab })
        score += 2
      }
    }
    for (const p of pending) {
      const field = p.alias[side]
      if (!field) { ok = false; break }
      const value = valueFor(side, field, p.raw, p.shift)
      if (value == null) { ok = false; break }
      // A floor and a ceiling on one stat are a RANGE ("era between 2 and 3") and both stay; a second
      // of the same kind replaces the first, as before. An exact value replaces either, and either
      // replaces it.
      const op: FinderOp = p.bare && finderLowerBetter(side, field) ? 'lte' : p.op
      if (op === 'eq') { byField.delete(`${field}:gte`); byField.delete(`${field}:lte`) }
      else byField.delete(field)
      byField.set(op === 'eq' ? field : `${field}:${op}`, { field, op, value })
      // A phrase only this side records is decisive; a lean is a tiebreak.
      if (!sides.some(o => o !== side && p.alias[o])) score += 2
      else if (p.alias.lean === side) score += 1
    }
    // The position goes after the stats, so the stat leads the list rather than a column of SS.
    if (posCond) byField.set('pos', posCond)
    if (reliever && pending.length) byField.set('gs', { field: 'gs', op: 'eq', value: 0 })
    if (!ok) continue
    if (hinted[side]) score += 3
    // The engine reads at most six conditions off a link (decodeFinderQuery).
    const conditions = [...byField.values()].slice(0, 6)

    // WHICH GRAINS. A field only a season has settles it; so does a word for either. Otherwise the
    // biggest number decides, against what one game can hold (GAME_LIMITS).
    const gameKeys = new Set(finderFields(side, 'game', plays).map(f => f.key))
    const seasonOnly = conditions.some(c => !gameKeys.has(c.field))
    const limits = GAME_LIMITS[side]
    const floors = conditions.filter(c => c.op !== 'lte' && limits[c.field])
    const pastMax = floors.some(c => c.value > limits[c.field].max)
    const pastTypical = floors.some(c => c.value > limits[c.field].typical)
    // Exactly none of something is a night's line ("no walks"), almost never a season's.
    const none = conditions.some(c => c.op === 'eq' && c.value === 0)
    // "3 hits this season" is far more often "3-hit games this season" than a season of three hits,
    // since the board is already one season: a number that small keeps the game reading, offered first.
    const small = !pastTypical
    let grains: { per: FinderPer; bonus: number }[] = []
    if (gameFeat && !clubHint && !inningHint && !paHint) {
      grains.push({ per: 'game', bonus: 1 })
    } else if (clubHint && !inningHint && !paHint) {
      const keys = new Set(finderFields(side, 'club').map(f => f.key))
      if (conditions.length && conditions.every(c => keys.has(c.field))) grains.push({ per: 'club', bonus: 1 })
    } else if (inningHint || paHint) {
      // Said in words, so it is the only reading; a stat that grain cannot have ("an ERA in an
      // inning", "a double for a pitcher") leaves none rather than a game question nobody asked.
      const per: FinderPer = inningHint ? 'inning' : 'pa'
      const keys = new Set(finderFields(side, per).map(f => f.key))
      // The event leans the way a fan means it: a strikeout is the pitcher's, a home run the batter's.
      const lean = conditions.some(c => EVENT_LEAN[c.field] === side) ? 1 : 0
      if (conditions.length && conditions.every(c => keys.has(c.field))) grains.push({ per, bonus: 1 + lean })
    } else if (bare && !gameHint && !seasonHint) {
      // EACH ONE, where the log can list them: every Hunters double is a plate appearance, and a game
      // with two would be one row. A stat no plate appearance records (a steal, a pitcher's win) is
      // the games it happened in.
      const paKeys = new Set(finderFields(side, 'pa', plays).map(f => f.key))
      grains.push({ per: plays && conditions.every(c => paKeys.has(c.field)) ? 'pa' : 'game', bonus: 1 })
    } else {
      if (!seasonOnly && (gameHint || (seasonHint ? small : !pastMax))) grains.push({ per: 'game', bonus: 1 })
      if (seasonOnly || (!gameHint && !forLine.seen && (seasonHint || (pastTypical && !none)))) grains.push({ per: 'season', bonus: 0 })
    }

    // AGAINST ONE ARM, only a plate appearance knows who threw (FinderQuery.hand): a hitter's season,
    // summed from those, and the plate appearances themselves, where each condition is one a single
    // trip to the plate can meet. A game or an inning mixes arms, so it is no reading.
    if (cuts.hand) {
      // Where the trip began is no count: "hr vs lhp in the 7th or later" is an inning of 7, not seven
      // home runs. Counted, it ruled the plate appearance out and left the question no reading at all,
      // which the search chips found on Dec 2, 2026 adding an inning to "hr vs lhp".
      const paOk = plays && conditions.every(c => SITUATION_KEYS.has(c.field) || c.op === 'lte' || c.value <= 1)
      grains = [
        ...(side === 'hitting' && !paHint && !inningHint && !clubHint ? [{ per: 'season' as FinderPer, bonus: 1 }] : []),
        ...(paOk && !inningHint && !clubHint ? [{ per: 'pa' as FinderPer, bonus: paHint ? 2 : 0 }] : []),
      ]
    }
    // A STRETCH OF N GAMES is a player's season cut to its best run (FinderQuery.stretch), so the season
    // grain alone, and never with a cut only plate appearances can make (an arm, a situation).
    if (cuts.stretch) {
      grains = side !== 'fielding' && !cuts.hand && !conditions.some(c => PA_CUT_KEYS.has(c.field)) && !paHint && !inningHint && !clubHint && !gameFeat && !innSaid ? [{ per: 'season', bonus: 1 }] : []
    }
    // A BATTER'S PITCHES OVER A GAME OR A SEASON are asked as "pitches seen": "100 pitches" bare is a
    // pitcher's count, and a batter's season of it would only crowd that reading.
    const barePitches = side === 'hitting' && pending.some(p => p.alias.hitting === 'pitches' && p.alias.pitching)
    for (const { per, bonus } of grains) {
      if (barePitches && (per === 'game' || per === 'season')) continue
      // Every condition must be one this grain can ask, or the link would match nothing.
      const askable = new Set(finderFields(side, per, plays).map(f => f.key))
      if (!conditions.every(c => askable.has(c.field))) continue
      for (const teamId of teamIds) {
        for (const oppId of oppIds) {
          // A team cannot play itself, which is what "Chicago vs Chicago" would otherwise offer.
          if (teamId && teamId === oppId) continue
          // "By a team" with an inning on Fielding is the team's half in the field.
          const byClub = side === 'fielding' && per === 'inning' && clubHint && !posCond
          readings.push({ parsed: { side, per, conditions, teamId, oppId, venue, ignored, season, ...(byClub ? { byClub } : {}), ...(bare ? { bare } : {}), ...cuts }, score: score + bonus })
        }
      }
    }
  }

  // A hint word rules the other sides out: "pitchers with 2 hits" is not a question about batters.
  const named = sides.filter(s => hinted[s])
  const filtered = named.length === 1 ? readings.filter(r => r.parsed.side === named[0]) : readings
  const order: FinderBoardSide[] = ['hitting', 'pitching', 'fielding']
  return (filtered.length ? filtered : readings)
    // Hitting, then pitching, then fielding on a tie, and a side's game before its season; within
    // those, the teams in the order they were listed.
    .sort((a, b) => b.score - a.score
      || order.indexOf(a.parsed.side) - order.indexOf(b.parsed.side)
      || (a.parsed.per === b.parsed.per ? 0 : a.parsed.per === 'game' ? -1 : 1))
    .slice(0, 4)
    .map(r => r.parsed)
}

// ─── Leader questions ─────────────────────────────────────────────────────────

/**
 * "most hr 2026", "era leaders", "fewest walks allowed", "top 10 ops": a stat to RANK, which the
 * Find board cannot answer (it filters lines; it has no "the most"). The answer is the section's
 * stats table sorted on that column, so like a finder question the result is only an address.
 *
 * A count anywhere makes it the finder's question instead ("most 3 hr games" is not a ranking), and
 * so does any word this cannot place: "whitmore hr" is a player, which the name search answers.
 */
export interface ParsedLeader {
  side: RankSide
  field: string
  /** The order asked for, or null for the board's own (best first). Literal, not "reversed":
   *  "most walks allowed" is descending whichever end of that column is the good one. */
  dir: 'asc' | 'desc' | null
  /** Null for the board's own season, and always null with `career`. */
  season: number | null
  /** Every season summed ("all time", "career"): the board across a whole history, not one year.
   *  Beats a year typed beside it, since "career hr 2024" can only mean the career. */
  career: boolean
  /** The postseason's board ("playoff hr leaders"). */
  post?: boolean
}

// "top" and "best" mean the board's own order; "most" and "fewest" mean the numbers' order, which
// differs on a stat whose good end is the low one (ERA, walks allowed).
const LEAD_WORDS: { re: RegExp; want: 'best' | 'worst' | 'more' | 'less' }[] = [
  { re: /(?<![a-z])(most|highest|high|greatest)(?![a-z])/g, want: 'more' },
  { re: /(?<![a-z])(fewest|least|lowest|low)(?![a-z])/g, want: 'less' },
  { re: /(?<![a-z])(top|best|leaders?|leading|leads?|led|tops)(?![a-z])/g, want: 'best' },
  { re: /(?<![a-z])(worst|bottom)(?![a-z])/g, want: 'worst' },
]
// "top 10": how many is the board's business, not a count to search for.
const TOP_N = /(?<![a-z0-9])(top|bottom)\s+(?:\d+|five|ten|twenty)(?![a-z0-9])/g
// Words a ranking is asked in that say nothing more.
const LEADER_FILLER = new Set(['league', 'leaderboard', 'leaderboards', 'board', 'rank', 'ranked', 'ranking', 'rankings', 'stat', 'stats', 'mlb', 'wpbl'])
// Every stat a ranking or a name can carry: the box-score ones and the season figures above.
const STAT_ANY = new RegExp(`${B_START}(${alt(RANK_PHRASES)})${B_END}`, 'g')

// A count in words is a count too: "one run games" was ranked as the most runs in a game, since
// "one" is filler everywhere else (Nov 10, 2026).
const COUNTED_STAT = new RegExp(`${B_START}(?:${Object.keys(NUMBER_WORDS).filter(w => !['a', 'an'].includes(w)).join('|')})[\\s-]+(?:${alt(STAT_PHRASES)})${B_END}`)

// "Best baserunner", "best hitter", "best fielder", "best pitcher", "most valuable player": a kind of
// player rather than a stat, each the column that measures it (FanGraphs' choices: wRC+ for a hitter,
// the run columns for the bases and the glove, WAR for the whole player). All offered nothing before
// Nov 20, 2026. Whole phrases only, so "most hr by hitters" keeps its hint.
const PLAYER_KINDS: { re: RegExp; side: RankSide; field: string }[] = [
  // "fastest player" too: no sprint speed is recorded, and baserunning runs are what speed earns.
  { re: /^(?:the\s+)?(?:best|top|fastest)\s+(?:base\s*runners?|runners?\s+on\s+the\s+bases|base\s*stealers?)$|^(?:the\s+|who\s+is\s+the\s+)?fastest(?:\s+(?:players?|runners?|hitters?))?$/, side: 'overall', field: 'bsr' },
  { re: /^(?:the\s+)?(?:best|top)\s+(?:fielders?|defenders?|defensive\s+players?|gloves?)$/, side: 'overall', field: 'fld' },
  { re: /^(?:the\s+)?(?:best|top)\s+(?:hitters?|batters?|bats?)$/, side: 'hitting', field: 'wrcPlus' },
  { re: /^(?:the\s+)?(?:best|top)\s+(?:pitchers?|arms?)$/, side: 'overall', field: 'pitWar' },
  // Efficiency on the mound is pitches per inning, fewest first (a reader's miss, Dec 20, 2026).
  { re: /^(?:the\s+|who\s+is\s+the\s+)?most\s+(?:pitch[\s-]+)?efficient\s+(?:pitchers?|starters?|arms?)$/, side: 'pitching', field: 'pPerIp' },
  // The glove's parts, each its column (Nov 28, 2026). "Best arm" stays the pitcher's, above.
  { re: /^(?:the\s+)?(?:best|top|strongest)\s+(?:outfield(?:er)?s?\s+arms?|arms?\s+in\s+the\s+outfield)$/, side: 'overall', field: 'ofArm' },
  { re: /^(?:the\s+)?(?:best|top)\s+(?:throwing\s+catchers?|catchers?\s+arms?|catchers?\s+throwing)$/, side: 'overall', field: 'cArm' },
  { re: /^(?:the\s+)?(?:best|top)\s+(?:blocking\s+catchers?|catchers?\s+blocking)$/, side: 'overall', field: 'cBlk' },
  { re: /^(?:the\s+)?(?:best|top|most)\s+(?:range|fielders?\s+by\s+range)$/, side: 'overall', field: 'rng' },
  // "Clutch" is win probability added: the runs that changed who was likely to win, which is what a
  // reader means by it. Before Dec 2026 "best clutch hitter" dropped the word and offered wRC+.
  { re: /^(?:the\s+)?(?:(?:best|top|most)\s+)?clutch(?:est)?(?:\s+(?:hitters?|batters?|players?|performers?|pitchers?|arms?))?$/, side: 'overall', field: 'wpa' },
  { re: /^(?:the\s+)?(?:best|top)\s+(?:players?|position\s+players?)$|^(?:the\s+)?most\s+valuable(?:\s+players?)?$|^mvp(?:\s+race)?$/, side: 'overall', field: 'war' },
]

export function parseLeaderText(...args: Parameters<typeof parseLeaderTextFresh>): ReturnType<typeof parseLeaderTextFresh> { return cached(parseLeaderTextFresh, ...args) }
function parseLeaderTextFresh(text: string): ParsedLeader[] {
  let rest = ` ${fixStatTypos(normalize(text))} `
  if (!rest.trim()) return []
  {
    // The kind of player, with a year or the playoffs beside it.
    const y = takeYear(rest)
    let post = false
    const bare = y.rest.replace(PLAYOFF_WORDS, () => { post = true; return ' ' })
      // "best hitter in the league" is the board itself; the words found nothing (Dec 6, 2026 probe).
      .replace(/\s(?:in|of)\s+(?:the\s+)?(?:league|wpbl|mlb|majors|world)\s*$/, ' ')
      .replace(/\s+/g, ' ').trim()
    const kind = PLAYER_KINDS.find(k => k.re.test(bare))
    if (kind && !(post && kind.side === 'overall')) {
      return [{ side: kind.side, field: kind.field, dir: null, season: y.season, career: false, ...(post ? { post } : {}) }]
    }
  }
  // "league batting average" is the league's figure (parseLeagueText), not the leaders'.
  if (parseLeagueText(text)) return []
  // "Most hr in a game" is a single-game record (parseRecordText), not the season board: answering
  // it with the season's home run leaders reads as a right answer to a question nobody asked.
  if (SINGLE_GAME.test(rest)) return []
  // "In any season" and "in a season ever" are the best single season over every year, a record
  // (parseRecordQuestion), not the career totals "ever" alone asks for.
  if (/(?<![a-z])any\s+(?:season|year|game|inning)(?![a-z])/.test(rest)) return []
  const span = takeCareer(rest)
  if (span.career && /(?<![a-z])(?:in\s+(?:a|one)\s+(?:single\s+)?season|single[\s-]+season)(?![a-z])/.test(span.rest)) return []
  const year = takeYear(span.rest)
  rest = year.rest
  let post = false
  rest = rest.replace(PLAYOFF_WORDS, () => { post = true; return ' ' })
  const career = span.career
  const season = career ? null : year.season
  rest = rest.replace(TOP_N, (_m: string, w: string) => ` ${w} `)
  let want: 'best' | 'worst' | 'more' | 'less' | null = null
  for (const w of LEAD_WORDS) rest = rest.replace(w.re, () => { want ??= w.want; return ' ' })
  if (/\d/.test(rest) || COUNTED_STAT.test(rest)) return []

  const phrases = new Set<string>()
  rest = rest.replace(STAT_ANY, (_m: string, p: string) => { phrases.add(p); return ' ' })
  // "most walks game" is the record of one game (parseRecordQuestion), not the season board, for the
  // reason "in a game" is above. The word alone counts once the stat has been read, so "games played"
  // stays the ranking it is.
  if (phrases.size && /(?<![a-z])(games?|outings?|nights?)(?![a-z])/.test(rest)) return []
  const aliases = [...new Set([...phrases].map(aliasOf))]
  if (aliases.length !== 1) return []
  const alias = aliases[0]
  // A stat alone is a ranking only when it cannot be the start of a name: "h" or "k" typed on the
  // way to a player's name must not jump to a board.
  if (!want && season == null && !career && [...phrases].every(p => p.length < 2)) return []

  rest = rest.replace(SEASON_WORDS, ' ')
  const words = rest.split(/[^a-z0-9]+/).filter(Boolean)
  const hintP = PITCHING_HINTS.some(w => words.includes(w))
  const hintH = HITTING_HINTS.some(w => words.includes(w))
  const extra = words.filter(w => !FILLER.has(w) && !LEADER_FILLER.has(w) && !PITCHING_HINTS.includes(w) && !HITTING_HINTS.includes(w))
  if (extra.length) return []

  // A player's whole game (WAR) has one board whichever half the reader mentioned.
  const sides: RankSide[] = alias.overall ? ['overall']
    : hintP !== hintH ? [hintP ? 'pitching' : 'hitting']
    : alias.lean === 'pitching' ? ['pitching', 'hitting'] : ['hitting', 'pitching']
  return sides.filter(side => alias[side]).map(side => {
    const field = alias[side]!
    const lowerBetter = rankLowerBetter(side, field)
    const dir = want === 'more' ? 'desc'
      : want === 'less' ? 'asc'
      : want === 'worst' ? (lowerBetter ? 'desc' : 'asc')
      : null
    return { side, field, dir, season, career, ...(post ? { post } : {}) }
  })
}

/**
 * The name in a question about a player: "whitmore hr" is Whitmore, "ohtani 2023" and "ohtani
 * career" are Ohtani. Null when the text names no stat, year or career, so a plain name search goes out exactly as typed. Only a
 * stat of two letters or more counts, since "R.J." and "K." are initials before they are stats.
 */
export function nameWords(text: string): string | null {
  const part = takePart(` ${fixStatTypos(normalize(text))} `)
  const span = takeCareer(part.rest)
  const year = takeYear(span.rest)
  let rest = year.rest
  // normalize drops "best start" after a name (no reader ranks a player's games yet), so the name is
  // what is left, and it is still a name asked about rather than the whole text searched as one.
  let found = year.season != null || span.career || part.part != null || BEST_GAME_ASKED.test(text.toLowerCase())
  rest = rest.replace(PLAYOFF_WORDS, () => { found = true; return ' ' })
  // "Whitmore rank", "where does Sato rank": the name, asked where it stands (typedStat reads WAR).
  rest = rest.replace(RANK_ASKED, () => { found = true; return ' ' })
  // "Whitmore today", "Sato last night": the name, asked about one day's game (typedDay).
  rest = rest.replace(DAY_ASKED, () => { found = true; return ' ' })
  // "Whitmore aug 30", "Sato 8/30": the same, on a date typed out. The year went with takeYear.
  if (!DATE_IN_SPAN.test(rest)) {
    rest = rest.replace(MONTH_RE, () => { found = true; return ' ' }).replace(SLASH_DATE, () => { found = true; return ' ' })
  }
  // "Sato pitching stats", "Benites this season": the name, asked for the line (Dec 6, 2026 probe:
  // both searched the whole text as a name and found no one).
  rest = rest.replace(LINE_ASKED, () => { found = true; return ' ' })
  // "what position does Whitmore play", "Sato position": the name, asked for what its row says.
  rest = rest.replace(PROFILE_QUESTION, (_m: string, a?: string, b?: string) => { found = true; return ` ${a ?? b ?? ''} ` })
    .replace(PROFILE_ASKED, () => { found = true; return ' ' })
  rest = rest.replace(STAT_ANY, (m: string, p: string) => {
    if (p.length < 2) return m
    found = true
    return ' '
  })
  if (!found) return null
  for (const w of LEAD_WORDS) rest = rest.replace(w.re, ' ')
  rest = rest.replace(SEASON_WORDS, ' ')
  const words = rest.split(/\s+/).filter(w => w && !/^[\d.+]+$/.test(w) && !FILLER.has(w) && !LEADER_FILLER.has(w) && !NOT_NAMES.test(w))
  return words.length ? words.join(' ') : null
}

// Baseball words no stat phrase takes, left beside a stat. Searched as a name they reached a player
// through the typo pass: "bunt hits" was Kate Blunt's hits, "late innings" Kate Blunt's innings and
// "average runs per game" Valerie Perez (Nov 10, 2026). The Nov 20 probe found more of the same, all
// through the World Cup's typo pass: "triple play" and "highest wpa play" were Kamila Plata, "triple
// crown" Bailey Brown, "home runs by month" a Montoya, "most hits in a week" Maud Werkman, and "team
// ops" Team USA, and "where does Whitmore rank in hr" asked for a player called "does whitmore". No
// WPBL player's name holds one of these words.
// "last triple play" left "last", which the typo pass took for Hastings and del Castillo (search
// scorecard, Dec 1, 2026): the words that order the plays go too. Not "first", which "first round
// picks" needs, to reach the draft round reading.
// "hr off whit" searched "off whit", which no name holds, so the box had no row to finish the name
// from (search scorecard, Dec 1, 2026): the words before the other side of a question go too.
// "As" found Ashton Lansdell in "most strikeouts as a pitcher", and "bracket" Olivia Bricker in
// "playoff bracket" (Dec 6, 2026 probe).
const NOT_NAMES = /^(?:as|bracket|off|facing|against|versus|vs|per|bunts?|late|early|infield|pinch|blown|quality|leadoff|plays?|crown|months?|weeks?|teams?|clubs?|record|extra|defense|does|do|stand|stands|place|wide|hitters?|batters?|pitchers?|last|latest|next|recent)$/

// ─── Two players ──────────────────────────────────────────────────────────────

// "whitmore vs ibarra", "judge or ohtani", "compare judge and ohtani 2024". "and" and "with" only
// after "compare", since plenty of questions have an "and" in them that joins no players.
const COMPARE_JOIN = /\s(?:vs\.?|versus|v\.?|or|compared (?:to|with)|against)\s/
const COMPARE_JOIN_AFTER_VERB = /\s(?:and|with|to)\s/
const STAT_ONE = new RegExp(`${B_START}${STAT}${B_END}`, 'g')

/**
 * Two names to put side by side, and a year if one was typed, or null. Only names: a count or a
 * stat on either side makes it a line question against a team ("3 hits vs SF"), which is the
 * finder's. Whether each half is really a player is the section's to say, against its own roster.
 */
export function parseCompareText(text: string): { a: string; b: string; season: number | null } | null {
  const year = takeYear(` ${normalize(text)} `)
  // "who is better whitmore or sato" kept the asking words in the first name and missed (Dec 6,
  // 2026 probe): they ask for the comparison, so they go like "compare".
  let rest = year.rest.replace(/^\s*(?:who(?:'s| is| was)\s+(?:the\s+)?better(?:\s+(?:player|hitter|batter|pitcher))?|which\s+is\s+better)\s*[,:]?\s/, ' compare ')
  const verb = /^\s*compare\s/.test(rest)
  if (verb) rest = rest.replace(/^\s*compare\s/, ' ')
  let parts = rest.split(COMPARE_JOIN)
  if (parts.length !== 2 && verb) parts = rest.split(COMPARE_JOIN_AFTER_VERB)
  // "compare whitmore sato": two words after the verb are two surnames. Only two, since with more
  // there is no telling where the first full name ends.
  if (parts.length !== 2 && verb) {
    const words = rest.trim().split(/\s+/)
    if (words.length === 2) parts = words
  }
  if (parts.length !== 2) return null
  const [a, b] = parts.map(p => p.trim().replace(/\s+/g, ' '))
  if (a.length < 2 || b.length < 2 || /\d/.test(`${a} ${b}`)) return null
  // Initials ("r.j.") are not stats, as in nameWords.
  const hasStat = (t: string) => [...` ${t} `.matchAll(STAT_ONE)].some(m => m[1].length >= 2)
  if (hasStat(a) || hasStat(b)) return null
  return { a, b, season: year.season }
}

/** Words typed beside a name that ask about it, which `parseBarePair` never takes for a second name. */
const NOT_A_SURNAME: ReadonlySet<string> = new Set(['today', 'tonight', 'yesterday', 'tomorrow', 'career', 'playoffs', 'playoff',
  'postseason', 'splits', 'fielding', 'roster', 'schedule', 'home', 'road', 'away', 'last', 'next', 'first', 'versus', 'compare',
  'rookie', 'stats', 'profile', 'page', 'card', 'bio', 'news', 'photos', 'videos', 'highlights', 'awards'])

/**
 * "whitmore sato": two words and nothing joining them, which readers type for a comparison (a miss
 * they left twice in the 60 days to Dec 8, 2026). Only a guess at two surnames: the section takes it
 * as a pair only when each word is a whole word of a different player's name and no one player's name
 * holds both, so "kelsie whitmore" stays one player. Null for anything else: a stat, a number, a
 * word too short to be a name.
 */
export function parseBarePair(text: string): { a: string; b: string; season: number | null } | null {
  const year = takeYear(` ${normalize(text)} `)
  const words = year.rest.trim().split(/\s+/)
  if (words.length !== 2 || words.some(w => w.length < 3 || /[^a-z'-]/.test(w))) return null
  if (words.some(w => [...` ${w} `.matchAll(STAT_ONE)].some(s => s[1].length >= 2))) return null
  // A word the box reads as part of a question is no surname: "sato pitching" asks about Sato, and a
  // pair lookup for it would only hold the list a beat for nothing.
  if (words.some(w => WHOLE_WORDS.has(w) || NOT_A_SURNAME.has(w)) || typedPart(text) != null || typedDay(text) != null) return null
  return { a: words[0], b: words[1], season: year.season }
}

/**
 * "Benites vs", "compare sato with": one name and the word that asks for a second, which the box
 * answers with the players to set beside it. "sato vs" was a miss readers left twice in the 60 days
 * to Dec 8, 2026. Only "vs" and the comparing words: "off" and "against" ask for an opponent at bat
 * ("hr off"), not a comparison. Null for a stat ("hr vs", which is a split on its way) or a number.
 */
export function parseCompareOpen(text: string): { a: string; season: number | null } | null {
  const year = takeYear(` ${normalize(text)} `)
  const m = /^\s*(?:compare\s+)?(.+?)\s+(?:vs\.?|versus|v\.|compared\s+(?:to|with)|with|to)\s*$/.exec(year.rest)
  if (!m) return null
  const verb = /^\s*compare\s/.test(year.rest)
  // "with" and "to" ask for a second name only after "compare": "sato with" is no question.
  if (!verb && /\s(?:with|to)\s*$/.test(year.rest) && !/compared\s+(?:to|with)\s*$/.test(year.rest)) return null
  const a = m[1].trim().replace(/\s+/g, ' ')
  if (a.length < 2 || /\d/.test(a)) return null
  if ([...` ${a} `.matchAll(STAT_ONE)].some(s => s[1].length >= 2)) return null
  return { a, season: year.season }
}

// "Who has more", "fewer", "higher": which way the comparison asks. "Who has" alone is filler.
const COMPARATIVE = /(?<![a-z])(?:who(?:'s| has| had| have)?\s+(?:got\s+)?)?(more|most|fewer|less|least|higher|highest|lower|lowest|better|best|worse|worst)(?![a-z])/g
const WHO_HAS = /(?<![a-z])who(?:'s| has| had| have)?(?:\s+got)?(?![a-z])/g

/**
 * TWO PLAYERS AND ONE STAT, compared: "Whitmore or Sato more HR", "who has more hr whitmore or sato",
 * "Whitmore vs Sato avg 2026". The answer is both figures from the stats board, side by side. Until
 * Dec 3, 2026 "whitmore or sato more hr" read as a matchup, Whitmore's home runs batting against Sato,
 * which answered a question nobody asked. "Or", or a word that compares ("more", "higher"), says it;
 * "Whitmore vs Schroder hr" with neither stays the matchup it reads as. One stat, of two letters or
 * more; the names are the section's to find, as in `parseCompareText`.
 */
export function parseStatCompare(text: string): { a: string; b: string; stat: StatAlias; season: number | null; order: 'more' | 'fewer' | null } | null {
  const year = takeYear(` ${fixStatTypos(normalize(text))} `)
  let rest = year.rest
  let order: 'more' | 'fewer' | null = null
  rest = rest.replace(COMPARATIVE, (_m: string, w: string) => {
    order = /^(?:fewer|less|least|lower|lowest)$/.test(w) ? 'fewer' : /^(?:worse|worst)$/.test(w) ? null : 'more'
    return ' '
  }).replace(WHO_HAS, ' ')
  const compares = order != null || / or /.test(rest)
  const stats: string[] = []
  rest = rest.replace(STAT_ANY, (m: string, p: string) => {
    if (p.length < 2) return m
    stats.push(p)
    return ' '
  })
  if (stats.length !== 1 || !compares) return null
  const parts = rest.split(/\s(?:or|vs\.?|versus|v\.?|and)\s/)
  if (parts.length !== 2) return null
  const [a, b] = parts.map(p => p.trim().replace(/\s+/g, ' '))
  if (a.length < 2 || b.length < 2 || /\d/.test(`${a} ${b}`)) return null
  return { a, b, stat: aliasOf(stats[0]), season: year.season, order }
}

/** Every player over or under a figure on one stat, for a team or the league ("Hunters players over
 *  .300"): the board's own pool, filtered. */
export interface ListAsk {
  teamId: string | null
  side: FinderSide
  /** The stat's field, as `ParsedLeader.field`. */
  field: string
  op: 'gt' | 'gte' | 'lt' | 'lte'
  /** As typed, ".300", "10", "3.00": compared with the figure as the board prints it. */
  value: string
  /** "players", "hitters", "pitchers": the word the reader used, for the row's title. */
  noun: string
  season: number | null
}

const LIST_NOUN = /(?<![a-z])(players?|hitters?|batters?|pitchers?|starters?|relievers?)(?![a-z])/
const LIST_VALUE = '(\\.\\d{3}|\\d+(?:\\.\\d+)?)'
const LIST_OPS: { re: RegExp; op: ListAsk['op'] }[] = [
  { re: new RegExp(`(?<![a-z])(?:over|above|more than|better than|greater than|higher than)\\s+${LIST_VALUE}(?![\\d.])`), op: 'gt' },
  { re: new RegExp(`(?<![a-z])(?:under|below|less than|fewer than|lower than)\\s+${LIST_VALUE}(?![\\d.])`), op: 'lt' },
  { re: new RegExp(`(?<![a-z])at least\\s+${LIST_VALUE}(?![\\d.])`), op: 'gte' },
  { re: new RegExp(`(?<![a-z])at most\\s+${LIST_VALUE}(?![\\d.])`), op: 'lte' },
  { re: new RegExp(`(?<![\\w.])${LIST_VALUE}(?:\\s*\\+|\\s+or\\s+(?:better|more|higher|above))(?![a-z])`), op: 'gte' },
  { re: new RegExp(`(?<![\\w.])${LIST_VALUE}\\s+or\\s+(?:fewer|less|lower|under|below)(?![a-z])`), op: 'lte' },
]
const LIST_FILLER = new Set(['with', 'who', 'that', 'have', 'has', 'had', 'are', 'is', 'were', 'was', 'hitting', 'batting', 'an', 'a', 'the', 'in', 'on', 'of', 'all', 'every', 'any', 'which', 'season', 'this', 'year', 'and', 'for'])

/**
 * "Hunters players over .300", "pitchers under 3.00 era", "hitters with 10+ hr 2026": every player on
 * the stats board past a figure on one stat, for one team or the league. A bare three-place decimal
 * (".300") is a batting average, the one stat people say that way without naming it. Needs a team or
 * a word for the players, so "over .300" alone, or a name ("Whitmore over .300"), is not read: any
 * word left over makes it no list. Which players are in the pool, and on what team, is the board's.
 */
export function parseListAsk(...args: Parameters<typeof parseListAskFresh>): ReturnType<typeof parseListAskFresh> { return cached(parseListAskFresh, ...args) }
function parseListAskFresh(text: string, clubs: readonly FinderClubAlias[] = []): ListAsk | null {
  const year = takeYear(` ${normalize(text)} `)
  let rest = year.rest
  let teamId: string | null = null
  // One team, and every name it goes by: "la queens" is the team twice.
  for (const c of clubs) {
    const names = [...c.names].sort((x, y) => y.length - x.length)
      .map(n => new RegExp(`(?<![a-z])${normalize(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`, 'g'))
    if (teamId || !names.some(re => re.test(rest))) continue
    teamId = c.id
    for (const re of names) rest = rest.replace(re, ' ')
  }
  const nounM = rest.match(LIST_NOUN)
  const noun = nounM?.[1] ?? null
  if (noun) rest = rest.replace(LIST_NOUN, ' ')
  if (!teamId && !noun) return null
  let op: ListAsk['op'] | null = null
  let value: string | null = null
  for (const o of LIST_OPS) {
    const m = rest.match(o.re)
    if (m) { op = o.op; value = m[1]; rest = rest.replace(o.re, ' '); break }
  }
  if (!op || !value) return null
  const stats: string[] = []
  rest = rest.replace(STAT_ANY, (m: string, p: string) => { if (p.length < 2) return m; stats.push(p); return ' ' })
  if (stats.length > 1 || rest.split(/\s+/).some(w => w && !LIST_FILLER.has(w))) return null
  const pitchers = !!noun && /^(?:pitchers?|starters?|relievers?)$/.test(noun)
  const alias: StatAlias | null = stats.length ? aliasOf(stats[0]) : /^\.\d{3}$/.test(value) && !pitchers ? { hitting: 'avg' } : null
  if (!alias) return null
  const side: FinderSide = pitchers ? 'pitching' : noun && /^(?:hitters?|batters?)$/.test(noun) ? 'hitting'
    : alias.hitting && alias.pitching ? alias.lean ?? 'hitting' : alias.pitching ? 'pitching' : 'hitting'
  const field = alias[side]
  if (!field) return null
  return { teamId, side, field, op, value, noun: noun ? (noun.endsWith('s') ? noun : `${noun}s`) : 'players', season: year.season }
}

/** The part of the card a player row should open at ("Ohtani splits"), or null. Only beside a
 *  name: a part word alone is not a player to open. A stat only the field records ("Bryant
 *  errors", "Bryant fielding percentage") is the fielding part too: the number the reader asked
 *  for is in that table, and the top of the card does not show it. */
export function typedPart(text: string): PlayerPart | null {
  const { part } = takePart(` ${normalize(text)} `)
  if (!nameWords(text)) return null
  if (part) return part
  const alias = typedStat(text)
  if (!alias || alias.overall) return null
  // One side only: a word both record ("strikeouts", "hr") is read on the side the player plays,
  // which only the section knows, so it opens at the top, where the player's first role is.
  const sides = (['hitting', 'pitching', 'fielding'] as const).filter(s => alias[s])
  if (sides.length !== 1) return null
  return sides[0] === 'hitting' ? 'batting' : sides[0]
}

/**
 * The stat asked about beside a name ("whitmore avg", "ohtani era 2023"), as the field it means on
 * each side that records it, or null. The player row answers it in its subtitle, so a quick question
 * needs no click. Only beside a name, and only one stat: "whitmore hr rbi" is two questions, and the
 * row has room for one answer. Two letters or more, as in nameWords, so initials are never a stat.
 */
export function typedStat(text: string): StatAlias | null {
  if (!nameWords(text)) return null
  const { rest } = takePart(` ${fixStatTypos(normalize(text))} `)
  const aliases = new Set<StatAlias>()
  for (const m of rest.matchAll(STAT_ANY)) if (m[1].length >= 2) aliases.add(aliasOf(m[1]))
  // A rank asked with no stat is the whole player's: WAR, where a section has it.
  if (!aliases.size && new RegExp(RANK_ASKED.source).test(rest)) return RANK_ALIASES.war
  return aliases.size === 1 ? [...aliases][0] : null
}

// "rank", "ranking", "where does X stand": a place on the board, asked for.
const RANK_ASKED = /(?<![a-z])(?:ranks?|ranked|rankings?|standing|stands?)(?![a-z])/g
const LINE_ASKED = /(?<![a-z])(?:(?:(?:pitching|batting|hitting|fielding|season|career)\s+)?(?:stats?|statistics|numbers|stat\s+line)|this\s+(?:season|year)|so\s+far)(?![a-z])/g
/** A question whose answer is on the player's row: position, team, number. "what team is whitmore on"
 *  and "what position does whitmore play" missed or answered OBP (Dec 6, 2026 probe). */
/** "Sato best start", "Whitmore best game": a player's best game, which nothing ranks yet. */
const BEST_GAME_ASKED = /(?<=[a-z]\s+)(?:best|worst|top)\s+(?:games?|starts?|outings?|performances?)\s*\??\s*$/
const PROFILE_QUESTION = /^\s*(?:(?:what|which)\s+(?:position|team|number)\s+(?:does|is|do)\s+(.+?)(?:\s+(?:play|plays|play\s+for|on|wear|wears))?|is\s+(.+?)\s+an?\s+(?:pitcher|hitter|batter|catcher|infielder|outfielder|two[\s-]way\s+player|position\s+player))\s*$/
const PROFILE_ASKED = /(?<![a-z])(?:positions?|jersey\s+number|hometown|bio|profile)(?![a-z])/g

/** A figure for the whole league rather than a ranking of its players: "league batting average",
 *  "total home runs", "how many home runs were hit", "runs per game", "average OPS". */
export interface LeagueStatAsk {
  /** One stat, or null for the league's line as a whole ("league averages", "league stats"). */
  alias: StatAlias | null
  /** The league's figure, or a count per team per game. */
  kind: 'league' | 'perGame'
  season: number | null
  /** The playoffs' line ("league era in the playoffs"). */
  post?: boolean
  /** One team's count per game ("Hunters runs per game"); absent for the league's. */
  teamId?: string
}

// What makes a stat the league's: the word itself, a total, a count asked for, a per-game rate, or an
// average put in front of a stat that is not one already ("average ERA", not "batting average").
const LEAGUE_CUE = /(?<![a-z])(league[\s-]?wide|league|total|totals|combined|altogether|in all|all teams|how many|overall)(?![a-z])/
const PER_GAME = /(?<![a-z])(?:per|a|each|every)\s+(?:team\s+)?game(?![a-z])|(?<![a-z])(?:r|hr|k|so|h|bb)\/g(?![a-z])/
const SOFT_PHRASES = new Set(['average', 'avg', 'hit', 'hits'])
const AVERAGE_FIRST = /^\s*(?:the\s+)?(?:avg|average)\s+(?!$)/
const LEAGUE_FILLER = /(?<![a-z])(?:the|a|an|of|in|on|by|for|what|whats|what's|is|was|were|are|did|do|does|has|have|been|there|hit|thrown|struck|out|stolen|scored|allowed|issued|drawn|so|far|this|season|year|game|games|team|teams|player|players|wpbl|mlb|stats?|averages?|avg|numbers?|line|rate|leaguewide)(?![a-z])/g

/**
 * The league figure in `text`, or null. Never with a ranking word ("league leaders", "most hr" are the
 * board's), a number or a name. Before Nov 20, 2026 "league batting average" and "total home runs 2026"
 * opened the batting-average and home-run leaders, a right answer to a question nobody asked.
 */
const LEAGUE_OVERALL = new Set(['pli', 'gmli', 'ir', 'irsPct'])

export function parseLeagueText(...args: Parameters<typeof parseLeagueTextFresh>): ReturnType<typeof parseLeagueTextFresh> { return cached(parseLeagueTextFresh, ...args) }
function parseLeagueTextFresh(text: string, clubs: readonly FinderClubAlias[] = []): LeagueStatAsk | null {
  let rest = ` ${fixStatTypos(normalize(text))} `
  // "Hunters runs per game": one team's count over its own games. Only per game: a team's total
  // ("Hunters runs") is the Team stats board's (parseTeamRankText), which ranks it among the teams.
  const club = clubs.length ? takeClubName(rest, clubs) : null
  const teamId = club?.clubIds.length === 1 ? club.clubIds[0] : undefined
  if (club?.clubIds.length) {
    if (!teamId || !PER_GAME.test(rest)) return null
    rest = club.rest
  }
  const perGame = PER_GAME.test(rest)
  const cue = LEAGUE_CUE.test(rest) || perGame || AVERAGE_FIRST.test(rest)
  if (!cue) return null
  if (LEAD_WORDS.some(w => new RegExp(w.re.source).test(rest))) return null
  const year = takeYear(rest)
  let post = false
  rest = year.rest.replace(PLAYOFF_WORDS, () => { post = true; return ' ' }).replace(PER_GAME, ' ').replace(LEAGUE_CUE, ' ').replace(new RegExp(LEAGUE_CUE.source, 'g'), ' ')
  // "batting average" is a stat; a leading "average" is the word asking for the league's.
  const phrases = new Set<string>()
  rest = rest.replace(STAT_ANY, (_m: string, p: string) => { phrases.add(p); return ' ' })
  rest = rest.replace(AVERAGE_FIRST, ' ').replace(LEAGUE_FILLER, ' ')
  if (/[a-z0-9]/.test(rest)) return null
  // Words that are a stat alone and only the question's grammar beside another: "average" in "average
  // ERA" and "hit" in "home runs were hit". "Average" alone is the league's whole line, not its AVG.
  const soft = [...phrases].filter(p => SOFT_PHRASES.has(p))
  if (soft.length < phrases.size || soft.every(p => p === 'average')) for (const p of soft) phrases.delete(p)
  const aliases = [...new Set([...phrases].map(aliasOf))]
  if (aliases.length > 1) return null
  const alias = aliases[0] ?? null
  // A line with no stat is the league's averages; it needs the word "league" or "averages".
  if (!alias && (perGame || !/(?<![a-z])(?:league|averages?)(?![a-z])/.test(text.toLowerCase()))) return null
  // The Overall side's figures are runs against the average, which the league sums to zero, so only
  // the ones that are not answer "league ...": the leverage rates and inherited runners (Nov 2026).
  if (alias?.overall && !alias.hitting && !alias.pitching && !LEAGUE_OVERALL.has(alias.overall)) return null
  if (teamId && !alias) return null
  return { alias, kind: perGame ? 'perGame' : 'league', season: year.season, ...(post ? { post } : {}), ...(teamId ? { teamId } : {}) }
}

/**
 * One stat said bare beside who and where ("era vs queens", "avg at home"): the text without it, the
 * sides it is kept on, its lean first, and its field on each. Null for no stat or more than one. A
 * player's line against a team shows every stat, so the stat says which side to open and which of
 * the line's figures the row names.
 */
export function takeBareStat(text: string): { rest: string; sides: FinderSide[]; fields: Partial<Record<FinderSide, string>> } | null {
  const aliases = new Set<StatAlias>()
  const rest = ` ${fixStatTypos(normalize(text))} `.replace(STAT_ANY, (m: string, p: string) => {
    if (p.length < 2) return m
    aliases.add(aliasOf(p))
    return ' '
  })
  if (aliases.size !== 1) return null
  const alias = [...aliases][0]
  const order: FinderSide[] = alias.lean === 'pitching' ? ['pitching', 'hitting'] : ['hitting', 'pitching']
  const sides = order.filter(s => alias[s])
  return sides.length ? { rest, sides, fields: Object.fromEntries(sides.map(s => [s, alias[s]!])) } : null
}

/** The span a player row should open on: the year typed anywhere in `text` ("ohtani 2023"), read
 *  as `parseFinderText` reads one, or 'career' for "Whitmore career", which beats a year beside it. */
export function typedSeason(text: string): number | 'career' | null {
  const span = takeCareer(` ${normalize(text)} `)
  return span.career ? 'career' : takeYear(span.rest).season
}

// ─── A team and one of its pages ──────────────────────────────────────────────

/** The parts of a team's page a reader asks for by name. Standings has no part of its own on a
 *  WPBL team's page, so that section sends it to the Standings tab instead. */
export type ClubPagePart = 'roster' | 'schedule' | 'stats' | 'leaders' | 'standings'

const CLUB_PAGE_WORDS: { re: RegExp; part: ClubPagePart }[] = [
  { re: /(?<![a-z])(roster|players|lineup|depth chart|squad)(?![a-z])/, part: 'roster' },
  { re: /(?<![a-z])(schedule|results|scores|games|fixtures|calendar)(?![a-z])/, part: 'schedule' },
  { re: /(?<![a-z])(team stats|stats|statistics|numbers)(?![a-z])/, part: 'stats' },
  { re: /(?<![a-z])(leaders|top players|best players)(?![a-z])/, part: 'leaders' },
  { re: /(?<![a-z])(standings|standing|division|record|place)(?![a-z])/, part: 'standings' },
]

/**
 * "SF schedule", "Dodgers roster", "the Cubs standings": one team and one part of its page, or null.
 * A team name alone is the ordinary name search's, and any other word makes it a question for one
 * of the other readers ("3 hits vs SF" is the finder's), so nothing else may be left over. A name
 * two teams share ("Chicago") yields one reading per team, as in the finder.
 */
export function parseClubPage(...args: Parameters<typeof parseClubPageFresh>): ReturnType<typeof parseClubPageFresh> { return cached(parseClubPageFresh, ...args) }
function parseClubPageFresh(text: string, clubs: readonly FinderClubAlias[]): { clubId: string; part: ClubPagePart }[] {
  let rest = ` ${normalize(text)} `
  let part: ClubPagePart | null = null
  for (const w of CLUB_PAGE_WORDS) {
    if (part) break
    rest = rest.replace(w.re, () => { part = w.part; return ' ' })
  }
  if (!part) return []
  const byName = new Map<string, string[]>()
  for (const c of clubs) {
    for (const raw of c.names) {
      const name = normalize(raw)
      if (name) byName.set(name, [...new Set([...(byName.get(name) ?? []), c.id])])
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length)
  if (!names.length) return []
  let ids: string[] = []
  rest = rest.replace(new RegExp(`(?<![a-z0-9])(?:the\\s+)?(${alt(names)})(?![a-z0-9])`),(_m: string, name: string) => {
    ids = byName.get(name)!
    return ' '
  })
  if (!ids.length) return []
  const left = rest.split(/[^a-z0-9]+/).filter(w => w && !FILLER.has(w) && !['team', 'club', 'page', 's'].includes(w))
  if (left.length) return []
  return ids.map(clubId => ({ clubId, part: part! }))
}

// ─── A single-game record ─────────────────────────────────────────────────────

/** The words that make a ranking about ONE game rather than a season. Not a bare "game", which is
 *  filler in a Find question ("5 strikeout games"), and not "record" alone, which is as often a
 *  season record as a game's. Exported so parseLeaderText can step aside for it. */
const SINGLE_GAME = /(?<![a-z])(in (?:a|one) (?:single )?game|in (?:a|one) start|in (?:an|one) outing|single[- ]game(?: records?| highs?| bests?)?|one[- ]game|game (?:records?|highs?|bests?)|in a day)(?![a-z])/
const SINGLE_GAME_G = new RegExp(SINGLE_GAME.source, 'g')
const LONGEST_OUTING = /(?<![a-z])longest\s+(scoreless\s+)?(?:outings?|starts?|appearances?)(?![a-z])/

/**
 * "most hr in a game", "single game strikeout record", "longest scoreless outing": the best single
 * game by a measure, for the section's Bests board. The measure is read by the ranking parser, so
 * every stat word it knows works here too; which measures have a board is the caller's question.
 * `field` is the finder's, plus two the Bests board has and the finder does not: `outs` for the
 * longest outing and `scoreless` for the longest scoreless one.
 */
export function parseRecordText(...args: Parameters<typeof parseRecordTextFresh>): ReturnType<typeof parseRecordTextFresh> { return cached(parseRecordTextFresh, ...args) }
function parseRecordTextFresh(text: string): { side: RankSide; field: string }[] {
  const rest = ` ${fixStatTypos(normalize(text))} `
  const longest = rest.match(LONGEST_OUTING)
  if (longest) return [{ side: 'pitching', field: longest[1] ? 'scoreless' : 'outs' }]
  if (!SINGLE_GAME.test(rest)) return []
  // A record is the most of something: "fewest" or "lowest" in one game is not a record anyone keeps.
  return parseLeaderText(rest.replace(SINGLE_GAME_G, ' ').replace(/(?<![a-z])(records?|highs?|bests?)(?![a-z])/g, ' '))
    .filter(p => !p.career && p.side !== 'overall' && p.dir !== 'asc')
    .map(p => ({ side: p.side, field: p.field }))
}

// An inning said as a record's span: "in an inning", "in one frame", "in a half inning", "per inning".
const INNING_SPAN = /(?<![a-z])(?:in\s+(?:an|one|a single|a)\s+(?:half[\s-]+)?(?:inning|frame)|per\s+inning)(?![a-z])/g
// Except where "per inning" is a rate's own name ("pitches per inning", "strikeouts per inning"):
// those led with the most in one inning, above P/IP and the K rate (Dec 6, 2026).
const PER_INNING_RATES = new RegExp(`(?<![a-z])(?:${Object.keys(RANK_ALIASES).filter(p => / per innings?(?: pitched)?$/.test(p)).sort((a, b) => b.length - a.length).join('|')})(?![a-z])`)
const BARE_INNING_SPAN = /(?<![0-9.]\s?)(?<![a-z])(?:in\s+)?(?:innings?|frames?)(?!\s+pitched)(?![a-z])/g
// Not the "games" of "complete games", a count of its own: "most complete games" read as the most in
// one game, which Find has no field for, and offered no ranking (Stats audit, Dec 1, 2026).
const BARE_GAME_SPAN = /(?<![a-z])(?<!complete )(?:in\s+)?(?:games?|outings?|nights?)(?!\s+(?:played|started|log))(?![a-z])/g

/** A record asked of any stat, at a grain, narrowed by team, place and year (`parseRecordQuestion`). */
export interface ParsedRecord {
  side: FinderBoardSide
  field: string
  /** A season only where the caller asked for one (`season: true`): the stats tables rank a season,
   *  so this is for the stats they have no column for ("most singles", "most errors"). */
  per: 'game' | 'inning' | 'season' | 'club'
  /** Fielding by the inning, the team's half rather than a fielder's. */
  byClub?: boolean
  teamId: string | null
  oppId: string | null
  venue: FinderVenue
  season: number | null
  /** "Ever", "all time", "in any season": every season on record, each game or season its own row. */
  every?: boolean
}

// "In any season", "in any game": the grain, over every season. Read as "in a season" plus "ever".
const ANY_GRAIN = /(?<![a-z])(in\s+)?any\s+(season|year|game|inning)(?![a-z])/g

/**
 * "most walks in a game", "most strikeouts in an inning vs Boston", "most hits in a game at home
 * 2026": the most of any stat in one game or one inning. Unlike `parseRecordText`, which answers only
 * the records a Bests card keeps, any stat the Find board can rank at that grain is a record here,
 * since Find ranks highest first and its first row is the record. The team, place and year are read
 * off first, so they narrow the record rather than making the words unreadable. Most only: the
 * fewest of something in one game is nearly always zero, which is no record anybody keeps.
 */
const isBare = (rest: string) => rest.trim().length >= 6 && !rest.replace(STAT_ANY, ' ').replace(/(?<![a-z])(?:the|all)(?![a-z])/g, ' ').trim()

/** Whether `text` is a stat and nothing else ("pickoffs"), which the season record reads only when
 *  nothing else does: "pinch hits" and "bunt hits" are Find's plate appearances first. */
export function bareStatText(text: string): boolean {
  return isBare(` ${fixStatTypos(normalize(text))} `)
}

export function parseRecordQuestion(...args: Parameters<typeof parseRecordQuestionFresh>): ReturnType<typeof parseRecordQuestionFresh> { return cached(parseRecordQuestionFresh, ...args) }
function parseRecordQuestionFresh(text: string, clubs: readonly FinderClubAlias[], { season: seasons = false, plays = false }: { season?: boolean; plays?: boolean } = {}): ParsedRecord[] {
  const clubWords = new Set(clubs.flatMap(c => c.names.flatMap(n => normalize(n).split(' '))))
  // A RECORD EVER is the same record over every season: "most hr in a game ever" read "ever" as a
  // word too many, and answered only from the box's Closest group (Dec 3, 2026). A year beside it
  // is the narrower ask, and wins.
  let anyGrain = false
  const typed = fixStatTypos(normalize(text), clubWords).replace(ANY_GRAIN, (_m, _in, g: string) => { anyGrain = true; return `in a ${g}` })
  const span = takeCareer(` ${typed} `)
  const year = takeYear(span.rest)
  const every = (span.career || anyGrain) && year.season == null
  // A stretch of games or a kind of game is a cut a record carries no room for: "most hr in 5 games"
  // read here was "most hr in a game" with a 5 left over. The ranking reads them (`parseScopedRank`).
  const kind = takeCuts(year.rest).cuts
  if (kind.stretch || kind.extra || kind.dh) return []
  const placed = takeVenue(year.rest, 'any')
  const clubbed = takeClubs(placed.rest, clubs, placed.venue)
  let rest = clubbed.rest
  if (PER_INNING_RATES.test(rest)) return []
  let per: 'game' | 'inning' | 'season' | 'club' | null = null
  rest = rest.replace(INNING_SPAN, m => { per = 'inning'; return ' '.repeat(m.length) })
  rest = rest.replace(SINGLE_GAME_G, m => { per ??= 'game'; return ' '.repeat(m.length) })
  // THE GRAIN WORD ALONE, the way a search box is typed: "most walks game", "strikeouts inning". Not
  // innings pitched ("innings pitched", "5 innings"), and not "starts", which is a count of its own.
  rest = rest.replace(BARE_INNING_SPAN, m => { per ??= 'inning'; return ' '.repeat(m.length) })
  rest = rest.replace(BARE_GAME_SPAN, m => { per ??= 'game'; return ' '.repeat(m.length) })
  // A SEASON, said or (with a lead word) left unsaid: "most singles in a season", "most errors". Only
  // when the caller asks, since a season the stats tables can rank belongs to them.
  // "By a team" makes a game record a team's ("most runs in a game by a team"). With no grain said it
  // is the team's season, which the team stats table ranks ("most runs by a team"), so nothing here.
  let byClub = false
  rest = rest.replace(CLUB_WORDS, m => { byClub = true; return ' '.repeat(m.length) })
  if (byClub && per === 'game') per = 'club'
  if (byClub && !per) return []
  if (seasons && !per) {
    rest = rest.replace(SEASON_SPAN, m => { per = 'season'; return ' '.repeat(m.length) })
    // Not with "ever" and no season said: "most hr ever" is the career ranking's, not a season's best.
    if (!per && !every && /(?<![a-z])(most|highest|greatest|top|leaders?|leading)(?![a-z])/.test(rest)) per = 'season'
    // A stat typed bare, as a ranking is ("pickoffs", "double plays turned"): the season's most, which
    // is how a bare stat with a column already reads. Long phrases only, so a stat's letters on the
    // way to a name ("so", "ab") are never one. Both offered nothing until Nov 20, 2026.
    // The whole text, so a team or a year beside it ("hunters doubles") stays the readers' who know them.
    if (!per && !every && bareStatText(text)) per = 'season'
  }
  if (!per) return []
  const grain: 'game' | 'inning' | 'season' | 'club' = per
  rest = rest.replace(/(?<![a-z])(records?|highs?|bests?)(?![a-z])/g, ' ')
  const read: { side: FinderBoardSide; field: string }[] = parseLeaderText(rest)
    .filter(p => !p.career && p.season == null && p.side !== 'overall' && p.dir !== 'asc')
    .map(p => ({ side: p.side as FinderSide, field: p.field }))
  // THE GLOVE, which no ranking reads (the stats tables rank no fielding count by a word): "most errors
  // in a game", "most putouts". One fielding stat and nothing else, so "errors" in a longer question is
  // left to the readers that know it.
  if (!read.length) read.push(...fieldingStat(rest))
  // BOTH SIDES, the stat's own lean first: "most ground balls in a game" is a batter's night and a
  // pitcher's, and the ranking reads both wherever no word named one ("allowed", "by a batter").
  // Until Dec 8, 2026 only the first side was kept, so the pitcher who got twelve ground balls in a
  // game was found only by typing "allowed".
  // A season stays one side: its ranking is the stats tables' and Find's season grain, where the
  // other side is asked in its own words ("most ground balls allowed").
  // So does a team's game, where both sides are the same team's night under one title.
  const sided = grain === 'season' || grain === 'club' ? read.filter(p => p.side === read[0].side) : read
  // EXCEPT A DOUBLE PLAY, which the rankings lean to the batter (a season of "double plays" is the
  // GIDP column) but a record of one game or inning means the ones turned: "most double plays in a
  // game" offered only grounded-into (Nov 10, 2026). The fielders' first, the batter's beside it.
  const turned = sided[0]?.field === 'gdp' && grain !== 'season'
    && !/(?<![a-z])(?:grounded|grounds?|hit\s+into|gidp|gdp)(?![a-z])/.test(rest)
  return (turned ? [{ side: 'fielding' as FinderBoardSide, field: 'dp' }, ...sided] : sided)
    .filter(p => grain !== 'season' || !RATE_FIELDS.has(p.field))
    .filter(p => finderFields(p.side, grain, plays).some(f => f.key === p.field && f.key !== 'g'))
    .flatMap(p => clubbed.teamIds.flatMap(teamId => clubbed.oppIds.flatMap(oppId => (teamId && teamId === oppId ? [] : [{
      side: p.side, field: p.field, per: grain, teamId, oppId, venue: clubbed.venue, season: year.season,
      ...(byClub && grain === 'inning' && p.side === 'fielding' ? { byClub: true } : {}),
      ...(every ? { every: true } : {}),
    }]))))
}

const SEASON_SPAN = /(?<![a-z])(?:in\s+(?:a|one)\s+(?:single\s+)?season|single[\s-]+season|on\s+the\s+season|in\s+a\s+year|seasons?)(?![a-z])/g
const STAT_ONLY = new RegExp(`${B_START}(${alt(STAT_PHRASES)})${B_END}`, 'g')

/** One fielding stat, with nothing but lead words and filler around it. */
function fieldingStat(rest: string): { side: FinderBoardSide; field: string }[] {
  // The fewest is no record (see above), and "worst" is the ranking's to read.
  if (/(?<![a-z])(fewest|least|lowest|low|worst|bottom)(?![a-z])/.test(rest)) return []
  const phrases: string[] = []
  let left = rest.replace(STAT_ONLY, (_m: string, p: string) => { phrases.push(p); return ' ' })
  for (const w of LEAD_WORDS) left = left.replace(w.re, ' ')
  const words = left.split(/[^a-z0-9]+/).filter(w => w && !FILLER.has(w) && !LEADER_FILLER.has(w) && !FIELDING_HINTS.includes(w))
  const fields = [...new Set(phrases.map(p => STAT_ALIASES[p]?.fielding).filter((f): f is string => !!f))]
  return words.length || phrases.length !== 1 || fields.length !== 1 ? [] : [{ side: 'fielding', field: fields[0] }]
}

// A SITUATION A RANKING IS CUT BY: "avg with risp", "ops with 2 outs", "hr on 0-2", "avg in the 9th".
// The plate-appearance phrases whose every condition is where a trip began (SITUATION_KEYS), so a
// hitter's season is summed from those trips. Anything else they read ("grand slams", a walk-off) is
// an event, not a cut, and stays in the words.
function takeSituation(rest: string, regulationInnings: number): { rest: string; conditions: FinderCondition[] } {
  const conditions: FinderCondition[] = []
  for (const { re, conditions: read } of PA_PHRASES) {
    rest = rest.replace(re, (...args: unknown[]) => {
      const got = read(args.slice(0, -2) as unknown as RegExpExecArray)
      if (!got.length || !got.every(c => SITUATION_KEYS.has(c.field))) return args[0] as string
      conditions.push(...got)
      return ' '.repeat((args[0] as string).length)
    })
  }
  for (const { re, condition } of INN_PHRASES) {
    rest = rest.replace(re, (...args: unknown[]) => {
      conditions.push(condition(args.slice(0, -2) as string[], regulationInnings))
      return ' '.repeat((args[0] as string).length)
    })
  }
  return { rest, conditions }
}

/** A season ranking against one team or at one place (`parseScopedRank`). */
export interface ParsedScopedRank {
  side: FinderSide
  field: string
  teamId: string | null
  oppId: string | null
  venue: FinderVenue
  season: number | null
  /** A span, the last N games or an arm (`FinderQuery`), when said. */
  from?: string
  to?: string
  last?: number
  hand?: 'L' | 'R'
  /** Extra-inning games, a doubleheader's, or the best stretch of N games (`FinderQuery`), when said. */
  extra?: boolean
  dh?: 'any' | 1 | 2
  stretch?: number
  /** Where each trip began ("with RISP", "2 out"), which sums the season from those plate
   *  appearances (`seasonFromPas`). Only where the caller reads its plays. */
  situation?: FinderCondition[]
  /** A rate over a cut is a few dozen plate appearances at most, so the season's bar would leave
   *  almost nobody; a smaller one of its own goes beside it, as a condition the board shows. */
  bar?: { field: string; value: number }
  /** The bar was typed ("highest avg 5+ pa", `takeFloor`) rather than chosen for a rate over a cut. */
  floor?: boolean
  /** Teams ranked rather than players ("team avg with 2 outs", "two out runs"): `FinderQuery.byClub`. */
  byClub?: boolean
  /** The end of the stat asked for when it is not the good one: "lowest avg with RISP" is `asc`. */
  order?: 'asc' | 'desc'
  /** No stat was said: "Hunters vs LHP" is the team's own line in the cut, and its hitters by OPS. */
  bare?: boolean
}


/**
 * "hr vs boston", "hits against the hunters", "most strikeouts at home 2026": who has the most of a
 * stat against one team, or at home or on the road, which no stats table can say (it has no split by
 * opponent) and which the Find board's season grain is, since it sums each player's lines after the
 * team, opponent and venue cut. A rate takes a bar of its own (`bar`). Against one team it was left
 * out until Dec 6, 2026, as a few dozen plate appearances; in a four-team league an opponent is a
 * third of the season, more than the month a rate was already asked over, so "avg vs queens" led with
 * the Queens' own team average and no player. Needs an opponent or a place; the team alone ("Boston
 * hr") is the team's total, which `parseTeamRankText` answers.
 */
export function parseScopedRank(...args: Parameters<typeof parseScopedRankFresh>): ReturnType<typeof parseScopedRankFresh> { return cached(parseScopedRankFresh, ...args) }
function parseScopedRankFresh(text: string, clubs: readonly FinderClubAlias[],
  { plays = false, regulationInnings = 9 }: { plays?: boolean; regulationInnings?: number } = {}): ParsedScopedRank[] {
  const clubWords = new Set(clubs.flatMap(c => c.names.flatMap(n => normalize(n).split(' '))))
  const year = takeYear(` ${fixStatTypos(normalize(text), clubWords)} `)
  // "avg vs lefties", "hr since August", "era in September": a cut narrows the season as a team does.
  const cut = takeCuts(year.rest)
  const { cuts } = cut
  // A TYPED FLOOR ("highest avg 5+ pa", "lowest era min 20 ip") is a bar no stats table has: it
  // filters on Qualified or nothing. So the ranking is Find's season grain with that floor beside it.
  const floored = takeFloor(cut.rest)
  const floor = floored.floor
  cut.rest = floored.rest
  // "team", "by a team", "teams": the teams ranked. Only where the plays are read, since a team's
  // season beside its two-out runs is the Find board's, and only Hitting has one.
  let byClub = false
  let twoOut = false
  let rest = cut.rest
  if (plays) {
    rest = rest.replace(TWO_OUT_RUNS, m => { twoOut = true; return ' '.repeat(m.length) })
    rest = rest.replace(CLUB_WORDS, m => { byClub = true; return ' '.repeat(m.length) })
  }
  // A run with two out is the team's: no player's season can carry one, so the words alone rank teams.
  if (twoOut) byClub = true
  const sit = plays ? takeSituation(rest, regulationInnings) : { rest, conditions: [] }
  const situated = sit.conditions.length > 0
  const narrowed = !!(cuts.from || cuts.to || cuts.last || cuts.hand || cuts.extra || cuts.dh || cuts.stretch) || situated || !!floor
  // A stretch is summed from the box scores, which no arm or situation cuts (`finderStretchApplies`).
  if (cuts.stretch && (cuts.hand || situated || byClub)) return []
  const placed = takeVenue(sit.rest, 'any')
  const clubbed = takeClubs(placed.rest, clubs, placed.venue)
  const left = clubbed.rest.replace(SEASON_WORDS, ' ')
  // OPS AGAINST AND ITS KIN need no cut ("lowest ops against", "baa leaders"): only a pitcher's season
  // summed from the trips can say them (`PIT_OPP_FIELDS`), so the Stats board has no column for them.
  const against = plays && !byClub && parseLeaderText(left).some(p => p.side === 'pitching' && PIT_OPP_KEYS.has(p.field))
  // A team's whole season with no cut is the Team stats board's (`parseTeamRankText`), all but its
  // two-out runs, which no box score has.
  if (clubbed.oppIds[0] == null && clubbed.venue === 'any' && !narrowed && !twoOut && !against) return []
  if (twoOut) {
    // Nothing else may be asked beside it: "two out runs and hits" is some other question.
    // The fewest is a ranking the board's order cannot give from "at least one".
    if (LEAD_WORDS.some(w => (w.want === 'less' || w.want === 'worst') && new RegExp(w.re.source).test(left))) return []
    let words = left
    for (const w of LEAD_WORDS) words = words.replace(w.re, ' ')
    if (words.split(/[^a-z0-9]+/).some(w => w && !FILLER.has(w) && !LEADER_FILLER.has(w) && !HITTING_HINTS.includes(w))) return []
    if (situated || cuts.hand) return []
    return clubbed.teamIds.flatMap(teamId => clubbed.oppIds.flatMap(oppId => (teamId && teamId === oppId ? [] : [{
      side: 'hitting' as const, field: 'r2', teamId, oppId, venue: clubbed.venue, season: year.season, ...cuts, byClub: true,
    }])))
  }
  // NO STAT, ONE TEAM AND AN ARM OR A SITUATION ("Hunters vs LHP", "Hunters with RISP"): the team's
  // hitting in it, read two ways below. Before Dec 6, 2026 these words named no stat, so the team's
  // page led and the cut was dropped without a word. Only when nothing else is left, and not a place,
  // a span or the last N games, which are the team's record ("Hunters at home", "Queens last 10").
  const named = clubbed.teamIds.filter((t): t is string => t != null)
  const bare = named.length > 0 && clubbed.oppIds[0] == null && (!!cuts.hand || situated)
    && !left.split(/[^a-z0-9]+/).some(w => w && !FILLER.has(w) && !LEADER_FILLER.has(w) && !HITTING_HINTS.includes(w))
  // A pitcher's runs in a situation are the batter's who reached, not the runner's who was there, so
  // "era with risp" is answered by the line pitchers held hitters to (`pitchingEraCut`).
  const noRuns = situated && !pitchingEraCut(sit.conditions)
  const leaders: ParsedLeader[] = (bare ? [{ side: 'hitting', field: 'ops', dir: null, season: null, career: false } as ParsedLeader] : parseLeaderText(left))
    .map(p => (p.side === 'pitching' && noRuns && !pitchingPaSeasonKey(p.field, sit.conditions) && PIT_PA_SEASON_KEYS.has(p.field)
      ? { ...p, field: 'oops' } : p))
  const read = leaders
    // The other end of a count is everyone who never did it, whom a season of at least one leaves
    // out, so only a rate is asked lowest first ("lowest avg with RISP", "highest ERA vs LHP").
    .filter(p => !p.career && p.season == null && p.side !== 'overall'
      && (p.dir == null || p.dir === naturalOrder(p.side as FinderSide, p.field) || RATE_FIELDS.has(p.field)))
    // A season cut by the arm or the situation is summed from the plate appearances (`seasonFromPas`),
    // and holds only what a trip says: a hitter's no runs scored or steals, which would come out zero
    // for everyone, and a pitcher's no decisions. "vs left-handed batters" is only ever a pitcher's.
    .filter(p => (!cuts.hand && !situated)
      || (p.side === 'hitting' && !cut.batters && PA_SEASON_KEYS.has(p.field))
      || (p.side === 'pitching' && pitchingPaSeasonKey(p.field, sit.conditions)))
    // A count in a situation with no word for a ranking is its plays ("hits with risp", "bases loaded
    // walks"), which the plate-appearance reading answers; a rate there, or "most", is the leaders.
    // A team's count is a ranking either way: "team hits with risp" asks which team has the most.
    .filter(p => !situated || byClub || RATE_FIELDS.has(p.field) || p.dir != null)
    // A team's staff is summed from the trips too (`seasonFromPas`), in an arm or a situation only:
    // its whole season, at home or against one team is the Team stats board's.
    .filter(p => !byClub || p.side === 'hitting' || ((!!cuts.hand || situated) && pitchingPaSeasonKey(p.field, sit.conditions)))
    .filter(p => finderFields(p.side as FinderSide, 'season', true, byClub).some(f => f.key === p.field && f.key !== 'g'))
    // A floor is one side's ("5+ pa" is a batter's), on a stat other than the one ranked.
    .filter(p => !floor || (!byClub && !!floor.alias[p.side as FinderSide] && floor.alias[p.side as FinderSide] !== p.field))
  // A team's own line in the cut, beside its hitters, where the plays are read to sum it. A team's
  // pitching stat in an arm or a situation ("Hunters era vs lefties") is its staff's first, then its
  // pitchers ranked.
  const staff = plays && !byClub && named.length > 0 && clubbed.oppIds[0] == null && (!!cuts.hand || situated)
  const grainsOf = (p: ParsedLeader) => (bare && plays) || (staff && p.side === 'pitching') ? [true, false] : [byClub]
  return read.filter(p => p.side === read[0].side).flatMap(p => grainsOf(p).flatMap(byClub => clubbed.teamIds.flatMap(teamId => clubbed.oppIds.flatMap(oppId =>
    (teamId && teamId === oppId ? [] : [{
      side: p.side as FinderSide, field: p.field, teamId, oppId, venue: clubbed.venue, season: year.season, ...cuts,
      ...(situated ? { situation: sit.conditions } : {}),
      ...(byClub ? { byClub: true } : {}),
      ...(p.dir && p.dir !== naturalOrder(p.side as FinderSide, p.field) ? { order: p.dir } : {}),
      ...(bare ? { bare: true } : {}),
      // Ten plate appearances, or five innings (stored as fifteen outs). A team comes up hundreds of
      // times in any cut, so its rate needs no bar.
      // A stretch's is the engine's own, so many a game of it (`finderStretchBar`).
      ...(floor ? floorBar(p.side as FinderSide, floor) : RATE_FIELDS.has(p.field) && !byClub ? { bar: cuts.stretch ? finderStretchBar(p.side as FinderSide, cuts.stretch)
        : p.side === 'pitching' ? (noRuns ? { field: 'bf' as const, value: 10 } : { field: 'ip' as const, value: 15 }) : { field: 'pa' as const, value: 10 } } : {}),
    }])))))
}

/** A typed floor as the ranking's bar, in the field's own unit (innings in outs). */
function floorBar(side: FinderSide, floor: { alias: StatAlias; raw: string }): { bar: { field: string; value: number }; floor: true } | Record<string, never> {
  const field = floor.alias[side]
  const value = field ? valueFor(side, field, floor.raw, 0) : null
  return field && value != null ? { bar: { field, value }, floor: true } : {}
}

/** The order a stat ranks in when nothing else is said: its good end first. */
function naturalOrder(side: FinderSide, field: string): 'asc' | 'desc' {
  return finderLowerBetter(side, field) ? 'asc' : 'desc'
}

// ─── A ranking among one position or role ─────────────────────────────────────

// The words for a position or a pitching role, each with the filter it sets. Words only, and the
// two-letter forms nobody confuses with a stat: "2b" and "3b" are doubles and triples here, and a
// bare "c" is the start of a name. "pitchers" is not here: it already says which SIDE, and the
// whole pitching board is that side.
const POSITION_WORDS: { re: RegExp; pos: PositionFilter }[] = [
  { re: /catchers?|backstops?/, pos: 'C' },
  { re: /first base(?:m[ae]n)?|first sackers?/, pos: '1B' },
  { re: /second base(?:m[ae]n)?/, pos: '2B' },
  { re: /third base(?:m[ae]n)?|hot corner/, pos: '3B' },
  { re: /shortstops?|ss/, pos: 'SS' },
  { re: /infielders?/, pos: 'IF' },
  { re: /outfielders?|(?:left|center|centre|right) fielders?/, pos: 'OF' },
  { re: /designated hitters?|dhs?/, pos: 'DH' },
  { re: /starting pitchers?|starters?|sps?/, pos: 'SP' },
  { re: /relief pitchers?|relievers?|bullpen|closers?|rps?/, pos: 'RP' },
]
// "by a shortstop", "among catchers", "for relievers": the joining words go with the position.
const POSITION_JOIN = '(?:(?:by|among|for|from|at)\\s+)?(?:(?:a|an|the)\\s+)?'
const RANK_ONLY = /^(?:the\s+)?(?:best|top(?:\s+(?:\d+|five|ten|twenty))?|leading|leaders?|good|greatest)?$/

/**
 * "best catcher", "most hr by a shortstop", "top relievers", "era leaders among starters": the
 * players board narrowed to that position or role. A stat is optional ("best catcher" is the
 * board's own headline column); a word saying it is a ranking is not, since "catchers" alone is as
 * likely a roster question. One position per question: "catchers and shortstops" offers nothing.
 */
export function parsePositionRank(...args: Parameters<typeof parsePositionRankFresh>): ReturnType<typeof parsePositionRankFresh> { return cached(parsePositionRankFresh, ...args) }
function parsePositionRankFresh(text: string): { pos: PositionFilter; leader: ParsedLeader | null }[] {
  let rest = ` ${fixStatTypos(normalize(text))} `
  const found: PositionFilter[] = []
  for (const w of POSITION_WORDS) {
    rest = rest.replace(new RegExp(`(?<![a-z0-9])${POSITION_JOIN}(?:${w.re.source})(?![a-z0-9])`, 'g'), () => {
      if (!found.includes(w.pos)) found.push(w.pos)
      return ' '
    })
  }
  if (found.length !== 1) return []
  const pos = found[0]
  const side = positionFilterDef(pos).side
  const leaders = parseLeaderText(rest).filter(p => !p.career && p.side === side)
  if (leaders.length) return leaders.map(leader => ({ pos, leader }))
  // No stat: the board's own order, but only when what is left says "rank them".
  const left = rest.replace(SEASON_WORDS, ' ').trim().replace(/\s+/g, ' ')
  if (!left || !RANK_ONLY.test(left)) return []
  return [{ pos, leader: null }]
}

// ─── A ranking of teams ───────────────────────────────────────────────────────

const TEAM_SUBJECT = /(?<![a-z])(?:by|as|for|of)?\s*(?:a|the)?\s*(?:teams?|clubs?)(?![a-z])/g

/** The first team named in `rest` (padded, normalized), taken out: its ids (two when a name is
 *  shared), or none. A possessive and a leading "the" go with it. */
function takeClubName(rest: string, clubs: readonly FinderClubAlias[]): { rest: string; clubIds: string[] } {
  let clubIds: string[] = []
  const byName = new Map<string, string[]>()
  for (const c of clubs) {
    for (const raw of c.names) {
      const name = normalize(raw)
      if (name) byName.set(name, [...new Set([...(byName.get(name) ?? []), c.id])])
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length)
  if (names.length) {
    rest = rest.replace(new RegExp(`(?<![a-z0-9])(?:the\\s+)?(${alt(names)})(?:'?s)?(?![a-z0-9])`), (_m: string, name: string) => {
      clubIds = byName.get(name)!
      return ' '
    })
  }
  return { rest, clubIds }
}

/**
 * "SF team ERA", "most runs by a team", "Dodgers hr": a ranking whose subject is the teams, for the
 * section's team stats board. Needs a word saying so ("team", or `club`, which a search still
 * reads) or a team's name, since a stat alone is a PLAYER ranking (parseLeaderText) and must stay one. The team, when named, is who
 * the reader is asking about; the board still ranks every team, which is how "SF team ERA" is
 * answered: by where SF sits. Never career, which no team board has.
 */
export function parseTeamRankText(...args: Parameters<typeof parseTeamRankTextFresh>): ReturnType<typeof parseTeamRankTextFresh> { return cached(parseTeamRankTextFresh, ...args) }
function parseTeamRankTextFresh(text: string, clubs: readonly FinderClubAlias[]): { leader: ParsedLeader; clubIds: string[]; pair?: true }[] {
  let rest = ` ${normalize(text)} `
  // A TEAM'S OWN LEADER is a ranking of its players ("who leads the Hunters in hr"), not its total.
  if (parseTeamLeaderText(text, clubs).length) return []
  const pair = teamPair(rest, clubs)
  if (pair) return pair
  let said = false
  rest = rest.replace(TEAM_SUBJECT, () => { said = true; return ' ' })
  const took = takeClubName(rest, clubs)
  rest = took.rest
  const { clubIds } = took
  if (!said && !clubIds.length) return []
  return parseLeaderText(rest)
    .filter(p => !p.career && p.side !== 'overall')
    .map(leader => ({ leader, clubIds }))
}

// TWO TEAMS AND ONE STAT, compared: "Hunters or Queens more hr", "which team has more runs Hunters
// or Firebells", "Queens or Heights better ERA". Until Dec 6, 2026 the Find reader took the last team
// it read and answered that team's home runs alone. The comparison needs a word that compares ("or",
// "more", "better", "compare"): "Hunters vs Queens hr" stays the Hunters' hitters against the Queens.
const PAIR_COMPARES = /(?<![a-z])(?:or|more|fewer|less|better|worse|higher|lower|compare[ds]?|which)(?![a-z])/
const PAIR_JOINS = /(?<![a-z])(?:or|and|vs\.?|versus|v|compared|compare[ds]?|to|with|who|which|team|teams|has|have|had|does|do|is|are)(?![a-z])/g

function teamPair(rest: string, clubs: readonly FinderClubAlias[]): { leader: ParsedLeader; clubIds: string[]; pair: true }[] | null {
  if (!PAIR_COMPARES.test(rest)) return null
  const { rest: left, mentions } = clubMentions(rest, clubs)
  if (mentions.length !== 2 || mentions.some(m => m.length !== 1) || mentions[0][0] === mentions[1][0]) return null
  const asked = left.replace(PAIR_JOINS, ' ')
    .replace(/(?<![a-z])better(?![a-z])/g, 'best').replace(/(?<![a-z])worse(?![a-z])/g, 'worst')
  const read = parseLeaderText(asked).filter(p => !p.career && p.side !== 'overall')
  return read.length ? read.map(leader => ({ leader, clubIds: [mentions[0][0], mentions[1][0]], pair: true as const })) : null
}

// A TEAM'S LEADER: "who leads the Hunters in hr", "Heights ERA leader", "Queens top hitter", "best
// pitcher on the Firebells". Each answered with the team's TOTAL until Dec 6, 2026 (the team ranking
// read the team and the stat and dropped "leader"). It is the players board, cut to that team.
const TEAM_LEADER_ASKED = /(?<![a-z])(?:leads?|leaders?|leading|led|top|best|worst)(?![a-z])/
// THE SUPERLATIVES ask for a team's leader too: "highest average firebells", "lowest era hunters",
// "most hits firebells". Until Dec 8, 2026 these read as the team's own total (`parseTeamRankText`),
// so "best avg firebells" listed Skylar Kaplan and "highest average firebells" one team line. Not
// with "team" said ("highest team avg firebells"), which asks for the total in so many words.
const TEAM_LEADER_SUPERLATIVE = /(?<![a-z])(?:highest|lowest|most|fewest|least|who\s+(?:has|had|have))(?![a-z])/
const TEAM_LEADER_TIES = /(?<![a-z])(?:who|whos|is|on|for|of|in|the|team|has|had|have|by|with|player|players)(?![a-z])/g

export function parseTeamLeaderText(...args: Parameters<typeof parseTeamLeaderTextFresh>): ReturnType<typeof parseTeamLeaderTextFresh> { return cached(parseTeamLeaderTextFresh, ...args) }
function parseTeamLeaderTextFresh(text: string, clubs: readonly FinderClubAlias[]): { leader: ParsedLeader; teamId: string }[] {
  const t = ` ${normalize(text)} `
  const teamSaid = /(?<![a-z])(?:teams?|clubs?)(?![a-z])/.test(t)
  if (!TEAM_LEADER_ASKED.test(t) && (teamSaid || !TEAM_LEADER_SUPERLATIVE.test(t))) return []
  // "Hunters team leaders" is the team page's part, and two teams are a comparison or a meeting.
  if (/(?<![a-z])team\s+leaders(?![a-z])/.test(t)) return []
  // One game or one inning is a record (`parseRecordQuestion`): "most hits in a game for SF".
  if (SINGLE_GAME.test(t) || new RegExp(INNING_SPAN.source).test(t)) return []
  // A team named as the opponent is the ranking against it (`parseScopedRank`): "most hr vs
  // firebells" is who hit the most off San Francisco, never the Firebells' own leaders.
  if (/(?<![a-z])(?:vs|versus|v|against|facing|off)\.?\s+(?:the\s+)?[a-z]/.test(t)) return []
  const { rest, mentions } = clubMentions(t, clubs)
  if (mentions.length !== 1 || mentions[0].length !== 1) return []
  const asked = rest.replace(TEAM_LEADER_TIES, ' ')
  const read = parseLeaderText(asked).filter(p => !p.career)
  // NO STAT, ONLY THE LEAD WORD: "who leads the firebells", "firebells leaders", "hunters best
  // players". The team's leaders in the three headline figures, WAR first. Nothing answered these.
  const bare = !read.length && !asked.replace(/(?<![a-z])(?:leads?|leaders?|leading|led|top|best)(?![a-z])/g, ' ').trim()
  const leaders = bare && TEAM_LEADER_ASKED.test(t) ? TEAM_HEADLINES.flatMap(s => parseLeaderText(s).slice(0, 1)) : read
  return leaders.map(leader => ({ leader, teamId: mentions[0][0] }))
}
const TEAM_HEADLINES = ['most war', 'highest ops', 'lowest era']

// ─── A game, or two teams' meetings ───────────────────────────────────────────

/** When a game was asked for: a day, the latest one played, or the next one. */
export type GameWhen = { date: string } | 'last' | 'next'

export interface GameQuery {
  /** Each team named, as every team the name could mean ("Chicago" is two). One or two of them. */
  clubs: string[][]
  /** Null when no day was said: two teams alone ask for their meetings, latest and next. */
  when: GameWhen | null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_RE = /(?<![a-z])(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?![a-z0-9])/
const SLASH_DATE = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d/])/
const ISO_DATE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/
const GAME_ASK_WORDS = /(?<![a-z])(box score|boxscore|game|score|final|recap|matchup|series|head to head|h2h)(?![a-z])/g

const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** A month and day with no year is the most recent one: "sep 9" typed in October is last month,
 *  typed in June it is last September, since nobody searches for a game months ahead by date. */
function dayFor(month: number, day: number, year: number | null, now: Date): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  let y = year ?? now.getFullYear()
  if (year == null && isoDay(new Date(y, month - 1, day)) > isoDay(now)) y -= 1
  const d = new Date(y, month - 1, day)
  return d.getMonth() === month - 1 ? isoDay(d) : null
}

/** Each mention of a team in `rest`, blanked out, as every team the name could mean. */
function clubMentions(rest: string, clubs: readonly FinderClubAlias[]): { rest: string; mentions: string[][] } {
  const byName = new Map<string, string[]>()
  for (const c of clubs) {
    for (const raw of c.names) {
      const name = normalize(raw)
      if (name) byName.set(name, [...new Set([...(byName.get(name) ?? []), c.id])])
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length)
  const mentions: string[][] = []
  if (!names.length) return { rest, mentions }
  const out = rest.replace(new RegExp(`(?<![a-z0-9])(?:the\\s+)?(${alt(names)})(?![a-z0-9])`, 'g'),(_m: string, name: string) => {
    mentions.push(byName.get(name)!)
    return ' '
  })
  return { rest: out, mentions }
}

/**
 * "SF vs NY sep 9", "Dodgers last night", "Cubs next game", "Firebells Hunters": a game to open, or
 * two teams' meetings, or null. One team needs a day or a word like "game" ("Dodgers" alone is the
 * team); two teams need nothing more. Any word it cannot place makes it some other question. `now`
 * is a parameter so "yesterday" can be tested.
 */
export function parseGameQuery(text: string, clubs: readonly FinderClubAlias[], now: Date = new Date()): GameQuery | null {
  let rest = ` ${normalize(text)} `
  let when: GameWhen | null = null
  const setDay = (d: string | null) => { if (d) when = { date: d } }

  rest = rest.replace(ISO_DATE, (_m: string, y: string, mo: string, d: string) => { setDay(dayFor(+mo, +d, +y, now)); return ' ' })
  rest = rest.replace(SLASH_DATE, (_m: string, mo: string, d: string, y?: string) => {
    setDay(dayFor(+mo, +d, y ? (y.length === 2 ? 2000 + +y : +y) : null, now)); return ' '
  })
  // A year on its own, or beside a month name ("sep 9 2025"), taken after the numeric dates, which
  // carry their own, and before the month, so it can apply to it.
  const year = takeYear(rest)
  rest = year.rest.replace(MONTH_RE, (_m: string, mo: string, d: string) => {
    setDay(dayFor(MONTHS.indexOf(mo.slice(0, 3)) + 1, +d, year.season, now)); return ' '
  })
  const shift = (days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); return isoDay(d) }
  rest = rest.replace(/(?<![a-z])(today|tonight|tonights)(?![a-z])/, () => { setDay(shift(0)); return ' ' })
  rest = rest.replace(/(?<![a-z])(yesterday|last night)(?![a-z])/, () => { setDay(shift(-1)); return ' ' })
  rest = rest.replace(/(?<![a-z])tomorrow(?![a-z])/, () => { setDay(shift(1)); return ' ' })
  rest = rest.replace(/(?<![a-z])(last|latest|most recent|previous)(?![a-z])/, () => { when ??= 'last'; return ' ' })
  rest = rest.replace(/(?<![a-z])(next|upcoming)(?![a-z])/, () => { when ??= 'next'; return ' ' })
  let gameWord = false
  rest = rest.replace(GAME_ASK_WORDS, () => { gameWord = true; return ' ' })

  const found = clubMentions(rest, clubs)
  // Two names of one team ("la queens", "sf firebells") are the team said in full, not a game between
  // it and itself, which opened the team's last game (search scorecard, Dec 1, 2026).
  const sameTeam = found.mentions.length === 2 && found.mentions.every(m => m.length === 1 && m[0] === found.mentions[0][0])
  const mentions = sameTeam ? found.mentions.slice(0, 1) : found.mentions
  if (!mentions.length || mentions.length > 2) return null
  if (mentions.length === 1 && !when && !gameWord) return null
  const left = found.rest.split(/[^a-z0-9]+/).filter(w => w && !FILLER.has(w) && !['@', 'and', 'v', 's'].includes(w))
  if (left.length) return null
  return { clubs: mentions, when }
}

/** The games a `GameWhen` asks for, out of one pairing's or one team's games: every game on a day
 *  (a doubleheader is two), the latest played, the next to come, or with no day said, one of each.
 *  Played means started, so a game under way answers "last" as well as "today". */
export function pickGames<G>(games: readonly G[], when: GameWhen | null, today: string,
  dateOf: (g: G) => string, played: (g: G) => boolean): G[] {
  const sorted = [...games].sort((a, b) => dateOf(a).localeCompare(dateOf(b)))
  if (when && typeof when === 'object') return sorted.filter(g => dateOf(g) === when.date)
  const last = [...sorted].reverse().find(g => played(g) && dateOf(g) <= today)
  const next = sorted.find(g => !played(g) && dateOf(g) >= today)
  if (when === 'last') return last ? [last] : []
  if (when === 'next') return next ? [next] : []
  return [last, next].filter((g): g is G => g != null)
}

/** Today in the reader's own zone, as the schedules spell a day. */
export const todayIso = (now: Date = new Date()): string => isoDay(now)

// ─── A day's games, with no team named ───────────────────────────────────────

/** A day said in words, anywhere in the text: "Whitmore today", "Sato last night". */
const DAY_ASKED = /(?<![a-z])(?:today|tonight|yesterday|tomorrow|last night)(?:['’]?s)?(?![a-z])/g

/**
 * A calendar day said outright, and the text with it blanked: "aug 30", "August 30th", "8/30",
 * "2026-08-30", "aug 30 2026". `date` is null for a day no calendar has ("feb 30"). With no year it
 * is the most recent such day (`dayFor`), so "aug 30" asked in the spring is last season's.
 */
function saidDate(text: string, now: Date): { date: string | null; rest: string } | null {
  let rest = ` ${normalize(text)} `
  let date: string | null = null
  let found = false
  rest = rest.replace(ISO_DATE, (_m: string, y: string, mo: string, d: string) => { found = true; date = dayFor(+mo, +d, +y, now); return ' ' })
  if (!found) {
    rest = rest.replace(SLASH_DATE, (_m: string, mo: string, d: string, y?: string) => {
      found = true; date = dayFor(+mo, +d, y ? (y.length === 2 ? 2000 + +y : +y) : null, now); return ' '
    })
  }
  if (!found) {
    // The year only counts beside a month: "2026" alone is a season, not a day.
    const year = takeYear(rest)
    const out = year.rest.replace(MONTH_RE, (_m: string, mo: string, d: string) => {
      found = true; date = dayFor(MONTHS.indexOf(mo.slice(0, 3)) + 1, +d, year.season, now); return ' '
    })
    if (found) rest = out
  }
  return found ? { date, rest } : null
}

/**
 * A date that ends a span rather than naming a day: "since aug 15", "aug 1-15", "from aug 1 to aug
 * 15". Those are the stat readers' (`DATE_CUTS`), and "Whitmore avg since aug 15" is not her line on
 * one day.
 */
const SPAN_DAY = String.raw`(?:[a-z]{3,9}\.?\s+\d{1,2}|\d{1,2}\/\d{1,2})`
const DATE_IN_SPAN = new RegExp(String.raw`(?<![a-z])(?:since|from|through|thru|until|till|before|after|between|to|and)\s+${SPAN_DAY}(?![0-9])|${SPAN_DAY}(?:st|nd|rd|th)?\s*(?:[-–]|to|through|thru|and)\s*(?:[a-z]+\.?\s+)?\d`)

/** The day a question beside a name asks about ("Whitmore tonight", "Sato aug 30"), or null with none said. */
export function typedDay(text: string, now: Date = new Date()): SlateQuery | null {
  const said = DATE_IN_SPAN.test(normalize(text)) ? null : saidDate(text, now)
  if (said) return said.date ? { date: said.date, day: 'date' } : null
  const m = normalize(text).match(DAY_ASKED)
  if (!m) return null
  const w = m[0].replace(/['’]/g, '').replace(/^last nights?$/, 'yesterday')
  const d = SLATE_DAYS[w]
  if (!d) return null
  const when = new Date(now)
  when.setDate(when.getDate() + d.shift)
  return { date: isoDay(when), day: d.day }
}

/** A day's whole slate: "today", "live", "scores", "yesterday's games". */
export interface SlateQuery {
  /** 'YYYY-MM-DD' in the reader's zone. */
  date: string
  /** How the day was said, which is what the group is called. `date` is a calendar day typed out. */
  day: 'today' | 'yesterday' | 'tomorrow' | 'last' | 'opening' | 'date'
}

/** What a slate's group is called: the day word, or the date itself when one was typed. */
export function slateLabel(q: SlateQuery): string {
  if (q.day === 'date') {
    const [y, m, d] = q.date.split('-').map(Number)
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }
  return { today: 'Today', yesterday: 'Yesterday', tomorrow: 'Tomorrow', last: 'Latest', opening: 'Schedule' }[q.day]
}

const SLATE_DAYS: Record<string, { day: SlateQuery['day']; shift: number }> = {
  today: { day: 'today', shift: 0 }, todays: { day: 'today', shift: 0 },
  tonight: { day: 'today', shift: 0 }, tonights: { day: 'today', shift: 0 },
  yesterday: { day: 'yesterday', shift: -1 }, yesterdays: { day: 'yesterday', shift: -1 },
  tomorrow: { day: 'tomorrow', shift: 1 }, tomorrows: { day: 'tomorrow', shift: 1 },
  // The latest day games were played, whatever day that was: "last game" and "latest scores" with no
  // team found nothing in the winter (search scorecard, Dec 1, 2026). The date is yesterday's for a
  // league that plays every day; a section with a schedule in hand finds the real one.
  last: { day: 'last', shift: -1 }, latest: { day: 'last', shift: -1 }, recent: { day: 'last', shift: -1 },
}
/** The words that make the text a question about the day's games, any one of them enough. */
const SLATE_ASK = new Set(['live', 'scores', 'score', 'scoreboard', 'games', 'game', 'results', 'playing', 'now'])
/** Words a question about the day is said with, which say nothing on their own. */
const SLATE_FILLER = new Set(['the', 'whats', 'what', 'is', 'are', 'who', 'whos', 'on', 'any', 'there', 'right', 'all', 'of'])
/** More words a date is asked with: "what happened on aug 30", "who played 8/30", "wpbl aug 30". */
const DATE_FILLER = new Set(['happened', 'played', 'was', 'were', 'did', 'from', 'for', 'wpbl', 'box', 'boxscore', 'boxscores', 'final', 'finals', 'recap', 'recaps'])

/**
 * When the next season starts: "opening day", "when does the season start", "when is the wpbl back".
 * The most asked question all winter, and the box finished its last word into a stat ("start" to 8+
 * strikeout starts) until Dec 6, 2026. A subject is required, so "start" or "back" alone stays a stat.
 */
const OPENING_SUBJECT = String.raw`(?:the\s+)?(?:(?:next|new|20\d\d)\s+)?(?:(?:wpbl|mlb)\s+)?(?:season|baseball|wpbl|mlb|games)`
const OPENING_ASKED = new RegExp(String.raw`^(?:when\s+(?:is|does|do|will|are)\s+)?(?:` + [
  String.raw`(?:the\s+)?(?:next\s+)?opening\s+day(?:\s+20\d\d)?(?:\s+date)?`,
  String.raw`${OPENING_SUBJECT}\s+(?:start|starts|begin|begins|open|opens|return|returns|come\s+back|back)(?:\s+date)?(?:\s+20\d\d)?`,
  String.raw`(?:start|first\s+game)\s+of\s+(?:the\s+)?(?:next\s+|20\d\d\s+)?season`,
  String.raw`(?:the\s+)?next\s+season(?:\s+start)?`,
  String.raw`(?:20\d\d\s+)?season\s+start\s+date`,
].join('|') + ')$')

/**
 * "today", "live", "scores", "what's on tonight", "yesterday's scores": every game of one day, with
 * no team named (a team and a day is `parseGameQuery`'s). A day word or a game word alone is enough;
 * any other word makes it some other question, so "live" is this and "live ab" is not, and "last
 * game" stays the team reader's. `now` is a parameter so "yesterday" can be tested.
 */
export function parseSlateQuery(text: string, now: Date = new Date()): SlateQuery | null {
  if (OPENING_ASKED.test(text.toLowerCase().replace(/[?!.'’]/g, '').replace(/\s+/g, ' ').trim())) return { date: isoDay(now), day: 'opening' }
  // "aug 30", "games on 8/30", "what happened aug 30": a date alone is that day's games. Readers typed
  // "aug 30" and found nothing (search log, Dec 2026). Any word left that is not about the games makes
  // it some other question, so "hr aug 30" and "aug 1-15" stay the stat readers'.
  const said = saidDate(text, now)
  if (said) {
    if (!said.date) return null
    const left = said.rest.replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean)
    return left.every(w => SLATE_ASK.has(w) || SLATE_FILLER.has(w) || DATE_FILLER.has(w)) ? { date: said.date, day: 'date' } : null
  }
  const words = normalize(text).replace(/['’]/g, '').replace(/\blast nights?\b/g, 'yesterday').split(/[^a-z]+/).filter(Boolean)
  if (!words.length || words.length > 5) return null
  let day: (typeof SLATE_DAYS)[string] | null = null
  let asked = false
  for (const w of words) {
    const d = SLATE_DAYS[w]
    if (d) {
      if (day && day.day !== d.day) return null
      day = d
    } else if (SLATE_ASK.has(w)) asked = true
    else if (!SLATE_FILLER.has(w)) return null
  }
  if (!day && !asked) return null
  const when = day ?? SLATE_DAYS.today
  const d = new Date(now)
  d.setDate(d.getDate() + when.shift)
  return { date: isoDay(d), day: when.day }
}

// ─── Completing a question as it is typed ─────────────────────────────────────────────────────────
//
// EVERY READER ABOVE WANTS A WHOLE PHRASE. "inherited runners" answered and "inherited run" offered
// nothing, so the box showed its examples until the last letter (Nov 28, 2026: inh, stra, slug,
// stolen, basero, batting av and what is in all missed). Names were matched from the third letter;
// stats were not. `completeQuestion` closes that: it finishes the phrase being typed, and the box asks
// its ordinary readers about each finished text, so every kind of question gets it at once.
//
// IT ONLY FINISHES THE LAST WORDS. The words before them stay as typed ("sato lo" is "sato lob%",
// "most inherited r" is "most inherited runners"), and the finished part must start at a word, so a
// name is never rewritten. The longest tail that starts a phrase wins, since it carries the most of
// what was typed.
//
// THREE LETTERS ALONE, TWO AFTER OTHER WORDS. Two letters alone would turn every initial into a stat;
// after a name or a lead word they are the start of the question. A bare abbreviation ("wr" for
// wRC+) completes from two, since that is how it is typed. Never a phrase of one or two letters:
// "h" and "r" are only ever read whole.

/** The named lines and runs of plays, each answered whole by the Find reader, and the commonest
 *  rankings a lead word other than "most" starts. Each was a run of blank boxes on the way to being
 *  typed ("imm" to "immaculat", "most con" to "most consecutive", "highes"; search scorecard, Dec 1,
 *  2026). A test holds every phrase here to a row (searchPhrasings.test.ts). */
export const NAMED_QUESTIONS = [
  'immaculate innings', 'errorless games', 'perfect games', 'quality starts', 'complete games', 'no-hitters',
  'shutouts', 'back-to-back home runs', 'consecutive hits', 'biggest innings', 'hitting streaks',
  'highest batting average', 'highest ops', 'lowest era', 'fewest walks allowed', 'fewest strikeouts',
  'golden sombrero',
] as const

/** The months a season is played in, for a month typed alone. */
const MONTH_NAMES = ['april', 'may', 'june', 'july', 'august', 'september', 'october'] as const
const MONTHS_PLAYED: readonly string[] = MONTH_NAMES

/** Words the questions are made of beyond the stats: where a record is set, and the kinds of
 *  player the ranking reader knows by name (`PLAYER_KINDS`). Each finishes to itself. */
const QUESTION_WORDS = [
  'in a game', 'in an inning', 'in a season', 'in the playoffs', 'playoffs', 'postseason', 'career', 'all time',
  'at home', 'on the road', 'walk-offs', 'walk-off home runs', 'grand slams', 'leaders', 'league',
  'best baserunner', 'best fielder', 'best hitter', 'best pitcher', 'best throwing catchers',
  'best blocking catcher', 'best outfield arms', 'most valuable player',
  // The firsts the league's list keeps (`listed` in src/league/firsts.ts), each a question its own
  // reader answers with the play. "first" alone offered only the examples (Nov 29, 2026).
  'first home run', 'first hit', 'first grand slam', 'first double', 'first triple', 'first walk',
  'first strikeout', 'first walk-off', 'first stolen base', 'first double play', 'first playoff home run',
  // Each a run of blank boxes on the way to a question the readers answer whole (search scorecard,
  // Dec 1, 2026): "comeb", "leado", "two-o", "2-ou", "road a". The months finish after a word that
  // starts a span ("hr since augu"), where only the three-letter "aug" was read.
  'comebacks', 'leadoff home runs', 'pulled fly balls', 'pulled home runs', 'opposite field hits',
  'opposite field home runs', 'up the middle hits', 'line drive home runs', 'ground ball singles',
  'two-out rallies', '2-out runs', 'road batting average', 'road avg',
  // The count's splits and the order (Dec 2026): "ahead in the c" and "2nd time" read as nothing, or
  // as the 2nd inning, until the phrase was whole.
  'ahead in the count', 'behind in the count', 'even counts', 'after 1-0', 'after 0-1',
  'first time through the order', '2nd time through the order', '3rd time through the order',
  'after a walk', 'after a home run', 'after a hit',
  ...MONTHS_PLAYED,
  ...NAMED_QUESTIONS,
]

// A CLAUSE STILL FORMING. "drove in", "walked 5", "relievers with" and "100" read as nothing until
// the number and its noun arrive, and each was a run of blank boxes on the way to a Find question
// the box answers whole (search scorecard, Dec 1, 2026: "relievers with 3 ks" was blank for eight
// keys). Each clause finishes with the number typed, or before one is typed, with `n`, a count worth
// asking about. A clause that starts with its number fits only numbers in its range, so a season
// ("2026") or a jersey is never read as a count of pitches.
const CLAUSES: readonly { text: string; n?: number; min?: number; max?: number }[] = [
  { text: 'drove in # runs', n: 4 },
  { text: 'walked # batters', n: 4 },
  { text: 'struck out # batters', n: 8 },
  { text: 'relievers with # strikeouts', n: 3 },
  { text: 'starters with # strikeouts', n: 8 },
  { text: 'allowed # runs', n: 5 },
  { text: 'stole # bases', n: 2 },
  { text: '#-for-#', min: 1, max: 6 },
  // ".300 hitters" typed without its point: a batting average, read as one by the Find parser.
  { text: '# hitters', min: 150, max: 450 },
  { text: '# pitches', min: 50, max: 200 },
  { text: '# at bats', min: 20, max: 600 },
  { text: '# plate appearances', min: 20, max: 700 },
]

/** The clauses `tail` is on the way to, finished. Four letters at least before a number is typed:
 *  "dro" is too little to say which. */
function clauseFinishes(tail: string): string[] {
  const out: string[] = []
  for (const c of CLAUSES) {
    const slot = c.text.indexOf('#')
    const before = c.text.slice(0, slot)
    let num: string
    if (tail.length <= before.length) {
      if (c.n == null || tail.replace(/ /g, '').length < 4 || !before.startsWith(tail)) continue
      num = String(c.n)
    } else {
      if (!tail.startsWith(before)) continue
      const m = tail.slice(before.length).match(/^\d+/)
      if (!m) continue
      const v = Number(m[0])
      if ((c.min != null && v < c.min) || (c.max != null && v > c.max)) continue
      num = m[0]
    }
    const full = c.text.replace(/#/g, num)
    if (full.startsWith(tail) && full !== tail.trim() && tail.trim().length >= 3) out.push(full)
  }
  return out
}

// A LEAD WORD IS NOT A QUESTION YET. "most" is followed by a stat nine times in ten, so finishing it to
// "most valuable player" put the WAR leaders under every "most" being typed (Nov 29, 2026: "most",
// "most f", "most 2" all showed Most WAR). A question word that starts with one finishes only once a
// letter past it is typed ("most v"), and not while the word itself is ("mos").
const LEAD_ONLY = ['most']


/** The openings a ranking is asked with, longest first so "who has the" finds "who has the most",
 *  each with the stats it is asked about most. */
const OPENERS: readonly { text: string; stats: readonly string[] }[] = [
  { text: 'who has the most', stats: ['home runs', 'hits', 'strikeouts'] },
  { text: 'who has the highest', stats: ['batting average', 'ops', 'obp'] },
  { text: 'who has the best', stats: ['era', 'batting average', 'ops'] },
  { text: 'who leads the league in', stats: ['home runs', 'hits', 'batting average'] },
  { text: 'who leads in', stats: ['home runs', 'hits', 'batting average'] },
  { text: 'top', stats: ['home runs', 'hits', 'strikeouts'] },
  // A role first: every prefix of "pitchers with the most ground balls" showed no match (Dec 2, 2026).
  { text: 'pitchers with the most', stats: ['strikeouts', 'wins', 'saves'] },
  { text: 'hitters with the most', stats: ['home runs', 'hits', 'rbi'] },
]

/** Whole words a question ends on that also start a stat's name (`finishTail`). */
const WHOLE_WORDS: ReadonlySet<string> = new Set([
  'on', 'game', 'start', 'star', 'back', 'position', 'pitcher', 'pitching', 'hitting', 'batting', 'team', 'high', 'low',
  'play', 'plays', 'out', 'season', 'year', 'stats', 'leader', 'leaders', 'player', 'hitter', 'batter',
])

/** The stats each ranking word is asked with most, in that order, for "most " and its kin. */
const LEAD_FINISHES: Record<string, readonly string[]> = {
  most: ['home runs', 'hits', 'strikeouts', 'stolen bases', 'rbi'],
  highest: ['batting average', 'ops', 'obp'],
  lowest: ['era', 'whip', 'batting average'],
  fewest: ['walks allowed', 'strikeouts', 'errors'],
  best: ['era', 'batting average', 'ops'],
  longest: ['hitting streak', 'at-bat', 'scoreless outing'],
}

/** Every phrase a question can end on, in the order declared, with what it stands for: phrases
 *  that stand for one stat share a key, so a stat is offered once, under its first-declared name. */
let VOCAB: { phrase: string; key: string }[] | null = null
function vocab(): { phrase: string; key: string }[] {
  if (VOCAB) return VOCAB
  const out: { phrase: string; key: string }[] = []
  const seen = new Set<string>()
  const push = (phrase: string, key: string) => {
    // The rewritten spellings ("kpernine", "rthreepct", "threeohcounts") are normalize's, never typed, and a phrase that ends on a
    // preposition ("stolen bases off") is the start of a split, which reads as a finish nobody wants.
    if (phrase.length < 3 || /pernine|rthreepct|threeoh|ohtwo|twostrikefouls|firstpitchs/.test(phrase) || / (?:off|of|by|vs|against|to|for|with)$/.test(phrase) || seen.has(phrase)) return
    seen.add(phrase)
    out.push({ phrase, key })
  }
  // The box score's stats first, in the order declared, which is roughly how often each is asked
  // ("ho" is home runs before holds); the season figures after them.
  for (const [p, a] of Object.entries(STAT_ALIASES)) push(p, JSON.stringify(a))
  for (const [p, a] of Object.entries(RANK_ALIASES)) push(p, JSON.stringify(a))
  for (const p of QUESTION_WORDS) push(p, `q:${p}`)
  VOCAB = out
  return out
}

/** One wrong letter, never a word's first: "basero" starts "baserunning". Only on a tail of five letters
 *  or more, where one slip still leaves the word plain, and never a space for a letter, which would
 *  join or split words rather than fix one. A tail as long as the phrase is a whole stat misspelled
 *  ("slg pxt"), which takes six letters, the bar `fixStatTypos` sets: at five, "hamer" is a name. */
function oneSlipPrefix(phrase: string, tail: string): boolean {
  const letters = tail.replace(/ /g, '').length
  if (letters < 5 || phrase.length < tail.length || (phrase.length === tail.length && letters < 6)) return false
  let slips = 0
  for (let i = 0; i < tail.length; i++) {
    const a = tail[i], b = phrase[i]
    if (a === b) continue
    // Never a word's first letter, nor in a word of two letters: "hr in range au" is no misspelled
    // "range runs", and a short word has too little left to say what it was meant to be.
    const word = tail.slice(tail.lastIndexOf(' ', i) + 1).split(' ')[0]
    if (i === 0 || tail[i - 1] === ' ' || a === ' ' || b === ' ' || word.length < 3 || ++slips > 1) return false
  }
  return slips === 1
}

/** The finishes for `text` and the typed tail they finish, or null: the work behind
 *  `completeQuestion` and `typedPastStat`. */
function finishTail(text: string, limit: number, letter = false): { phrases: string[]; tail: string } | null {
  const lower = text.toLowerCase().replace(/\s+/g, ' ').replace(/^ /, '')
  const trailing = lower.endsWith(' ')
  const words = lower.trim().split(' ').filter(Boolean)
  if (!words.length) return null
  const list = vocab()
  // A RANKING WORD AND A SPACE asks which stat: "most " and "who has the most " were blank boxes,
  // a few keys from an answer (search scorecard, Dec 1, 2026). They finish to the stats asked most
  // with that word, which is what the box would lead with a letter later anyway.
  // A QUESTION'S OPENING, BEFORE ITS STAT: "who", "who has the", "who leads the le", "top". Each was a
  // run of blank boxes on the way to a ranking the box answers (search scorecard, Dec 1, 2026: the most
  // common dead keys left), so the opening is finished to the rankings asked most with it. From three
  // letters, and only while the text is still on the way to one opening's words.
  const typedAll = lower.replace(/\s+$/, trailing ? ' ' : '')
  if (typedAll.trim().length >= 3) {
    const opener = OPENERS.find(o => o.text.startsWith(typedAll) && o.text !== typedAll.trim())
      ?? OPENERS.find(o => o.text === typedAll.trim())
    if (opener) return { phrases: opener.stats.slice(0, limit).map(st => `${opener.text} ${st}`), tail: '' }
  }
  // A MONTH ALONE asks for that month's leaders: "august" found only an MLB player named Augusto
  // (search scorecard, Dec 1, 2026). From four letters, or the whole of a short name ("may").
  const month = lower.trim()
  const monthName = month.length >= 3 && !month.includes(' ')
    ? MONTH_NAMES.find(m => (month.length >= 4 && m.startsWith(month)) || m === month) : undefined
  if (monthName) return { phrases: ['home runs', 'hits', 'strikeouts'].slice(0, limit).map(st => `most ${st} in ${monthName}`), tail: '' }
  // The word alone too, typed in full: "most" is on the way to every ranking, and showed a player
  // whose name it is a slip of until Dec 1, 2026, then nothing. Not "mos", which may be a name.
  const leadWord = words[words.length - 1]
  // A WHOLE WORD THAT ENDS A QUESTION is not the start of a longer one. "What team is Whitmore on"
  // finished to "on base percentage" and answered her OBP, "Whitmore best game" to games played,
  // "Hunters games back" to backwards strikeouts and "when does the season start" to starters with 8
  // strikeouts (Dec 6, 2026 probe of the live box). Each word is whole and common, so a reader who
  // stops on it has asked with it. Not after a ranking word ("most game" still finishes), and not
  // alone, where the letters may be a stat on its way.
  if (!trailing && words.length > 1 && WHOLE_WORDS.has(leadWord) && !(words.length === 2 && LEAD_FINISHES[words[0]])) return null
  // Nor a place said whole: "Whitmore stats at home" finished "home" to steals of home.
  if (!trailing && / at home$/.test(` ${words.join(' ')}`) && words.length > 2) return null
  if (LEAD_FINISHES[leadWord]) {
    const head = words.join(' ')
    return { phrases: LEAD_FINISHES[leadWord].slice(0, limit).map(p => `${head} ${p}`), tail: '' }
  }
  // EXACT FIRST, THEN ONE SLIP. A slip is a guess, so it is tried only once no tail of any length
  // starts a phrase as typed, and only against the stats: a question word ("in a game") is short
  // and common enough that a slip toward it is more often a different word. The tail is the stat
  // part of the text, so a name before it is never what gets corrected.
  // The longest clause the text is on the way to. It leads a stat finished from fewer of the typed
  // words ("whitmore drove in" is RBI before "drove infield hits"; "relievers wi" is relievers with
  // strikeouts before their wild pitches, which stay beside it), follows one read from as many, and
  // comes before any slip, which is a guess where a clause is the words as typed.
  let clause: { k: number; phrases: string[] } | null = null
  for (let k = Math.min(5, words.length); k >= 1 && !clause; k--) {
    const head = words.slice(0, -k).join(' ')
    const found = clauseFinishes(words.slice(-k).join(' ') + (trailing ? ' ' : ''))
    if (found.length) clause = { k, phrases: found.map(p => (head ? `${head} ${p}` : p)) }
  }
  for (const slip of [false, true]) {
    if (slip && clause) return { phrases: clause.phrases.slice(0, limit), tail: '' }
    for (let k = Math.min(4, words.length); k >= 1; k--) {
      const head = words.slice(0, -k).join(' ')
      const tail = words.slice(-k).join(' ') + (trailing ? ' ' : '')
      const last = trailing ? '' : words[words.length - 1]
      // A tail of whole words with nothing after it is the reader between words: only a phrase that
      // goes on from there ("inherited " to "inherited runners") finishes it.
      // One word: three letters alone, two after other words, and two alone for an abbreviation (checked
      // per phrase below). A word typed whole with a space after it needs three letters too.
      const word = words[words.length - 1]
      // One letter after a ranking word finishes too: "most s" is most strikeouts, stolen bases, saves.
      const afterLead = !trailing && words.length > 1 && !!LEAD_FINISHES[words[words.length - 2]]
      // And after a name, when the caller has ruled out a name still being typed (`letter`): "whitmore h"
      // is her hits on the way, and was No match until Dec 5, 2026, though "whitmore av" finished.
      const afterName = letter && !trailing && words.length > 1
      if (k === 1 && ((word.length < 2 && !afterLead && !afterName) || (trailing && word.length < 3))) continue
      const byKey = new Map<string, string>()
      for (const { phrase, key } of list) {
        if (phrase === tail.trim()) continue
        if (slip ? key.startsWith('q:') || !oneSlipPrefix(phrase, tail) : !phrase.startsWith(tail)) continue
        if (key.startsWith('q:') && LEAD_ONLY.some(w => w.startsWith(tail.trim()))) continue
        // A question phrase from three letters of its own: "valerie pe" is Perez on the way, not
        // perfect games (scorecard, Dec 1, 2026). Stat words keep two, which their abbreviations need.
        if (key.startsWith('q:') && k === 1 && head && word.length < 3) continue
        // Two letters alone only for an abbreviation: one word of five letters or fewer.
        if (k === 1 && !head && !trailing && last.length === 2 && (phrase.includes(' ') || phrase.length > 5)) continue
        if (!byKey.has(key)) byKey.set(key, phrase)
      }
      if (!byKey.size) continue
      // A stat before the question words ("what is in" is a stat being asked about, not "in a game"),
      // then the order declared. Not the shortest finish: that put "holds" before "home runs".
      const phrases = [...byKey.entries()]
        .map(([key, p], i) => ({ p, i, word: key.startsWith('q:') ? 1 : 0 }))
        .sort((a, b) => a.word - b.word || a.i - b.i)
        .slice(0, limit)
        .map(x => x.p)
      const finished = phrases.map(p => (head ? `${head} ${p}` : p))
      if (clause && !slip) {
        const merged = clause.k > k ? [...clause.phrases, ...finished] : [...finished, ...clause.phrases]
        return { phrases: [...new Set(merged)].slice(0, limit), tail }
      }
      return { phrases: finished, tail: slip ? '' : tail }
    }
  }
  return null
}

/**
 * The typed text with its last words finished as each phrase they start, most asked first, at most
 * `limit`, one per stat: "inher" is ["inherited runners", "inherited runners scored"]. Empty when
 * nothing starts with them, or when they already are a whole phrase and nothing longer is wanted
 * (the readers answer the text as it is). One wrong letter is forgiven once nothing matches as
 * typed, on five letters or more: "basero" is "baserunning". `letter` finishes one letter after other
 * words ("whitmore h"), for a caller that knows the words before it are a whole name, not one being
 * typed ("kelsie w" is Whitmore on the way, never her walks).
 */
export function completeQuestion(text: string, limit = 3, { letter = false }: { letter?: boolean } = {}): string[] {
  const out = finishTail(text, limit, letter)?.phrases
  if (out?.length) return out
  // "extrabase", "atbat", "extra-base": the words run together or hyphenated, as `normalize` reads
  // them. A reader stopping at "extrabase" saw a blank box (readers' misses, Dec 2, 2026).
  // On the way there too: "extrab" is "extra b", which finishes as "extra base hits".
  const spaced = text
    .replace(/(?<![a-z])extra-?(?=b(?:a(?:se?)?)?(?:\s|$))/g, 'extra ')
    .replace(/(?<![a-z])at-?(?=b(?:a(?:ts?)?)?(?:\s|$))/g, 'at ')
  return spaced !== text ? finishTail(spaced, limit, letter)?.phrases ?? [] : []
}

// A STAT TYPED PAST. "walk-of" is "walk-offs" on the way, and every reader saw "walk" first and
// answered walks, since a hyphen ends a stat as a space does; "steals of" is "steals of home" and
// read as steals (Nov 29, 2026). The readers match whole phrases anywhere in the text, so they cannot
// tell a stat that ends the question from one the reader is still typing through.

/**
 * Whether the text ends partway into a longer phrase that begins with a whole stat: "walk-of",
 * "steals of", "runs batted". Then the rows for the shorter stat answer a question nobody is
 * asking, and the box goes by the finish instead. Not between words ("steals " still asks steals),
 * and not when the tail is one word that only starts a stat ("inh"), where nothing was misread.
 */
export function typedPastStat(text: string): boolean {
  const tail = finishTail(text, 1)?.tail.trim()
  if (!tail) return false
  const cut = Math.max(tail.lastIndexOf(' '), tail.lastIndexOf('-'))
  if (cut <= 0 || cut === tail.length - 1) return false
  const before = tail.slice(0, cut)
  return before in STAT_ALIASES || before in RANK_ALIASES
}
