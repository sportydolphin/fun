/**
 * FAN PHRASINGS: the same questions asked the ways readers ask them, so the scorecard keeps finding
 * something once the hand set passes. Written Dec 1, 2026 as a fan types (slang, abbreviations,
 * possessives, "who leads", typos), each reviewed against what the site can answer before it joined.
 * An expectation names the row a reader would want first; a failure is either a gap in the box or
 * a wrong expectation, and the review of the first run says which (ROADMAP-WPBL, "Search: the best on
 * any stats site", item 7). Never loosen one to pass.
 */

const L = (q, stat, tag = 'fan: leader') => ({ q, expect: new RegExp(`^leader \\| (Most|Highest|Lowest|Fewest) ${stat}`, 'i'), tag })
const P = (q, name, tag = 'fan: player') => ({ q, expect: new RegExp(`^result \\| ${name} \\| /wpbl/players/`), tag })
const T = (q, expect, tag) => ({ q, expect, tag })

export const PHRASINGS = [
  // Who leads, every way it is asked.
  L('who leads the league in home runs', 'home runs'),
  L('home run leader', 'home runs'),
  L('hr leaders', 'home runs'),
  L('most homers', 'home runs'),
  L('most dingers', 'home runs'),
  L('who has the most hrs', 'home runs'),
  L('most rbis', '(RBI|runs batted in)'),
  L('rbi leader', '(RBI|runs batted in)'),
  L('who has the most runs batted in', '(RBI|runs batted in)'),
  L('batting average leaders', '(batting average|AVG)'),
  L('best batting average', '(batting average|AVG)'),
  L('highest batting avg', '(batting average|AVG)'),
  L('top hitters by average', '(batting average|AVG)'),
  L('highest obp', '(on-base|OBP)'),
  L('best on base percentage', '(on-base|OBP)'),
  L('slugging leaders', '(slugging|SLG)'),
  L('highest slg', '(slugging|SLG)'),
  L('ops leaders', 'OPS'),
  L('most hits this season', 'hits'),
  L('hits leader', 'hits'),
  L('most doubles', 'doubles'),
  L('most triples', 'triples'),
  L('most walks drawn', 'walks'),
  L('most steals', 'stolen bases'),
  L('sb leaders', 'stolen bases'),
  L('most runs scored', 'runs'),
  L('era leaders', 'ERA'),
  L('lowest era', 'ERA'),
  L('best era 2026', 'ERA'),
  L('most strikeouts pitching', 'strikeouts'),
  L('most ks', 'strikeouts'),
  L('strikeout leaders', 'strikeouts'),
  L('k leaders', 'strikeouts'),
  L('most wins', 'wins'),
  L('most saves', 'saves'),
  L('lowest whip', 'WHIP'),
  L('most innings pitched', 'innings'),
  L('most war', 'WAR'),
  L('best war', 'WAR'),
  L('highest wrc+', 'wRC\\+'),
  L('best k/9', 'K rate'),

  // A player, the ways a fan types one.
  P('whitmore stats', 'Kelsie Whitmore'),
  P("whitmore's stats", 'Kelsie Whitmore'),
  P('kelsie whitmore profile', 'Kelsie Whitmore'),
  P('kelsie', 'Kelsie Whitmore'),
  P('sato pitching', 'Ayami Sato'),
  P('ayami sato', 'Ayami Sato'),
  P('benites batting', 'Denae Benites'),
  P('mo\'ne davis', "Mo'ne Davis"),
  P('mone davis', "Mo'ne Davis"),
  P('monet davis', "Mo'ne Davis", 'fan: player slip'),
  P('whitmoore', 'Kelsie Whitmore', 'fan: player slip'),
  P('kelsy whitmore', 'Kelsie Whitmore', 'fan: player slip'),
  P('ayami satoh', 'Ayami Sato', 'fan: player slip'),
  P('yonetanni', 'Natsuki Yonetani', 'fan: player slip'),
  P('mcullough', 'Arwen McCullough', 'fan: player slip'),
  P('o sullivan', "(Claire|Elodie) O'Sullivan"),
  P('osullivan', "(Claire|Elodie) O'Sullivan"),
  P('del castillo', 'Rosi del Castillo'),
  P('day bedard', 'Ela Day-Bédard'),
  P('espinoza molina', 'Bella Espinoza-Molina'),
  P('andreanne leblanc', 'Andréanne Leblanc'),

  // A player's stat.
  T('whitmore home runs', /\| Kelsie Whitmore \|/, 'fan: player stat'),
  T('whitmore era', /\| Kelsie Whitmore \|/, 'fan: player stat'),
  T('sato strikeouts', /\| Ayami Sato \|/, 'fan: player stat'),
  T('how many home runs does whitmore have', /\| Kelsie Whitmore \|/, 'fan: player stat'),
  T('whitmore batting average', /\| Kelsie Whitmore \|/, 'fan: player stat'),
  T('benites avg 2026', /\| Denae Benites \|/, 'fan: player stat'),

  // Teams and their pages.
  T('boston roster', /Boston Hunters|BOS/i, 'fan: team'),
  T('hunters roster', /Boston Hunters|BOS/i, 'fan: team'),
  T('queens schedule', /Los Angeles Queens|LA/i, 'fan: team'),
  // A team's record is the standings' (the team page's "record" part opens them).
  T('firebells record', /Firebells|SF|standings/i, 'fan: team'),
  T('ny heights', /\| New York Heights \|/, 'fan: team'),
  T('new york heights', /\| New York Heights \|/, 'fan: team'),
  T('sf', /\| San Francisco Firebells \|/, 'fan: team'),
  T('bos', /\| Boston Hunters \|/, 'fan: team'),
  T('la', /\| Los Angeles Queens \|/, 'fan: team'),
  T('team batting average', /^team_rank \| .*(batting average|AVG)/i, 'fan: team stat'),
  T('most home runs by a team', /^team_rank \| Most home runs/i, 'fan: team stat'),
  T('best team era', /^team_rank \| .*ERA/i, 'fan: team stat'),

  // Pages, by name and by typo.
  T('stanidngs', /standings/i, 'fan: page slip'),
  T('scheudle', /schedule|scores/i, 'fan: page slip'),
  T('stadings', /standings/i, 'fan: page slip'),
  T('the standings', /standings/i, 'fan: page'),
  T('league standings', /standings/i, 'fan: page'),
  T('scores', /scores|schedule|game/i, 'fan: page'),
  T('box scores', /scores|schedule|game/i, 'fan: page'),
  T('stat leaders', /leaders|stats/i, 'fan: page'),
  T('glosary', /glossary|rules/i, 'fan: page slip'),
  T('photos', /photos/i, 'fan: page'),
  T('videos', /watch|video/i, 'fan: page'),
  T('highlights', /watch|video|highlight/i, 'fan: page'),

  // Records of one game, as a fan says them.
  T('most hits in one game', /^(record|first) \| Most hits in a game/i, 'fan: record'),
  T('most home runs in a single game', /^(record|first) \| Most home runs in a game/i, 'fan: record'),
  T('most ks in a game', /^(record|first) \| Most strikeouts in a game/i, 'fan: record'),
  T('most strikeouts in a game by a pitcher', /^(record|first) \| Most strikeouts in a game/i, 'fan: record'),
  T('most rbis in a game', /^(record|first) \| Most RBI in a game/i, 'fan: record'),
  T('most runs in a game', /^(record|first) \| Most runs/i, 'fan: record'),
  T('longest game', /longest|innings|duration/i, 'fan: record'),

  // Stat words misspelled or abbreviated.
  L('home rnus', 'home runs', 'fan: stat slip'),
  L('most strikouts', 'strikeouts', 'fan: stat slip'),
  L('most stolen basses', 'stolen bases', 'fan: stat slip'),
  L('highest averge', '(batting average|AVG)', 'fan: stat slip'),
  L('most rbi\'s', '(RBI|runs batted in)', 'fan: stat slip'),

  // Plays and situations.
  T('grand slams', /^(finder|first) \| .*grand slam/i, 'fan: plays'),
  T('walk offs', /walk-off/i, 'fan: plays'),
  T('walkoff hits', /walk-off/i, 'fan: plays'),
  T('no hitters', /no-hitter/i, 'fan: plays'),
  T('shutouts', /shutout/i, 'fan: plays'),
  T('cycles', /cycle/i, 'fan: plays'),
  T('hit for the cycle', /cycle/i, 'fan: plays'),
  T('first home run in wpbl history', /first home run/i, 'fan: plays'),
  T('first hr', /first home run/i, 'fan: plays'),
  T('hr with risp', /^finder \| .*Home run/i, 'fan: plays'),
  T('hits with runners in scoring position', /^(finder|leader) \|/i, 'fan: plays'),
  T('2 out rbis', /^(finder|leader) \|/i, 'fan: plays'),
  T('3 hit games', /^finder \| Hits at least 3/i, 'fan: plays'),
  T('10 strikeout games', /^finder \| Strikeouts at least 10/i, 'fan: plays'),

  // Matchups and comparisons.
  T('whitmore vs ibarra', /Whitmore.*Ibarra|Ibarra.*Whitmore/i, 'fan: compare'),
  T('compare whitmore and sato', /Whitmore.*Sato|Sato.*Whitmore/i, 'fan: compare'),
  T('hunters vs queens', /Hunters|Queens|BOS|LA/i, 'fan: games'),
  T('boston vs la', /Hunters|Queens|BOS|LA/i, 'fan: games'),

  // Roster questions.
  T('lefties', /^result \| .* \| \/wpbl\/players\//, 'fan: roster'),
  T('youngest player', /^result \| .* \| \/wpbl\/players\//, 'fan: roster'),
  T('oldest player', /^result \| .* \| \/wpbl\/players\//, 'fan: roster'),
  T('players from japan', /^result \| .* \| \/wpbl\/players\//, 'fan: roster'),
  T('canadian players', /^result \| .* \| \/wpbl\/players\//, 'fan: roster'),
  T('first round picks', /^result \| .* \| \/wpbl\/players\//, 'fan: roster'),
  T('whitmore age', /\| Kelsie Whitmore \|/, 'fan: roster'),
  T('how old is sato', /\| Ayami Sato \|/, 'fan: roster'),
  T('whitmore hometown', /\| Kelsie Whitmore \|/, 'fan: roster'),
  T('whitmore jersey number', /\| Kelsie Whitmore \|/, 'fan: roster'),

  // Definitions.
  T('what is ops', /OPS/, 'fan: glossary'),
  T('what does whip mean', /WHIP/, 'fan: glossary'),
  T('what is war', /WAR/, 'fan: glossary'),
  T('babip', /BABIP/i, 'fan: glossary'),
]
