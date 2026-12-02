/**
 * MLB'S QUESTIONS, typed into MLB's own box (`section: 'mlb'`, Dec 2, 2026). Until then the scorecard
 * asked only WPBL's, so nothing measured the box a reader opens on /mlb.
 *
 * The same rule as gold.mjs: each expects the row that must lead, read as `kind | title | href`, and
 * an expectation is never loosened to pass. Every team is asked but one: the house rules keep one
 * team and its players out of every example and test, this list included.
 */

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const T = (q, expect, tag) => ({ q, expect, tag, section: 'mlb' })

// Players a reader looks up, by full name and by surname alone.
const PLAYERS = [
  ['Shohei Ohtani', 'ohtani'], ['Cal Raleigh', 'raleigh'], ['Mookie Betts', 'betts'], ['Paul Skenes', 'skenes'],
  ['Tarik Skubal', 'skubal'], ['Bobby Witt Jr.', 'witt'], ['Ronald Acuña Jr.', 'acuna'], ['Freddie Freeman', 'freeman'],
  ['Julio Rodríguez', null], ['Corbin Carroll', 'carroll'], ['Elly De La Cruz', null], ['José Ramírez', null],
  ['Pete Alonso', 'alonso'], ['Gunnar Henderson', 'henderson'], ['Vladimir Guerrero Jr.', 'guerrero'], ['Kyle Tucker', null],
]
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
function playerQuestions() {
  const out = []
  for (const [name, last] of PLAYERS) {
    const row = new RegExp(`^result \\| ${esc(name)} \\| /mlb/players/`)
    out.push(T(fold(name).replace(/\./g, ''), row, 'mlb: player'))
    if (last) out.push(T(last, row, 'mlb: player last name'))
  }
  return out
}

// Every team by its nickname, as a reader types one to find it.
const TEAMS = [
  ['Arizona Diamondbacks', 'diamondbacks'], ['Atlanta Braves', 'braves'], ['Baltimore Orioles', 'orioles'],
  ['Boston Red Sox', 'red sox'], ['Chicago Cubs', 'cubs'], ['Chicago White Sox', 'white sox'], ['Cincinnati Reds', 'reds'],
  ['Cleveland Guardians', 'guardians'], ['Colorado Rockies', 'rockies'], ['Detroit Tigers', 'tigers'], ['Houston Astros', 'astros'],
  ['Kansas City Royals', 'royals'], ['Los Angeles Angels', 'angels'], ['Los Angeles Dodgers', 'dodgers'], ['Miami Marlins', 'marlins'],
  ['Milwaukee Brewers', 'brewers'], ['Minnesota Twins', 'twins'], ['New York Mets', 'mets'], ['Athletics', 'athletics'],
  ['Philadelphia Phillies', 'phillies'], ['Pittsburgh Pirates', 'pirates'], ['San Diego Padres', 'padres'],
  ['San Francisco Giants', 'giants'], ['Seattle Mariners', 'mariners'], ['St. Louis Cardinals', 'cardinals'],
  ['Tampa Bay Rays', 'rays'], ['Texas Rangers', 'rangers'], ['Toronto Blue Jays', 'blue jays'], ['Washington Nationals', 'nationals'],
]
const teamQuestions = () => TEAMS.map(([name, nick]) => T(nick, new RegExp(`^result \\| ${esc(name)} \\|`), 'mlb: team'))

const REST = [
  T('most home runs', /^leader \| Most home runs \|/, 'mlb: leader'),
  T('best era', /^leader \| Lowest ERA \|/, 'mlb: leader'),
  T('who leads in stolen bases', /^leader \| Most stolen bases \|/, 'mlb: leader'),
  T('most strikeouts', /^leader \| Most strikeouts by a pitcher \|/, 'mlb: leader'),
  T('highest batting average', /^leader \| Highest batting average \|/, 'mlb: leader'),
  T('most saves', /^leader \| Most saves \|/, 'mlb: leader'),
  T('most rbi', /^leader \| Most (RBI|runs batted in) \|/, 'mlb: leader'),
  T('most wins', /^leader \| Most wins \|/, 'mlb: leader'),
  T('standings', /^page \| Standings \| \/mlb\/standings/, 'mlb: page'),
  T('world series', /^page \| Postseason bracket \|/, 'mlb: page'),
  T('playoff odds', /^page \| Playoff odds \|/, 'mlb: page'),
  T('ohtani hr', /^result \| Shohei Ohtani \| \/mlb\/players\//, 'mlb: player stat'),
  T('betts avg', /^result \| Mookie Betts \| \/mlb\/players\/.*#batting/, 'mlb: player stat'),
  T('5 strikeouts in a game', /^finder \| Strikeouts at least 5 by a pitcher \|/, 'mlb: find'),
]

export const MLB_QUESTIONS = [...playerQuestions(), ...teamQuestions(), ...REST]
