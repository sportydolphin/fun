/**
 * THE SEARCH SCORECARD'S QUESTIONS, each with the row that must lead.
 *
 * `expect` is matched against the top row, read as `kind | title | href` (the row's `data-kind`, its
 * title and its link), so a regex can pin any of the three. `expect: null` means the box must offer
 * no answer at all ("zzqx"). `tag` groups the report.
 *
 * Questions come from four places, and a new one goes in the place it came from:
 *   - the roster, generated (a name typed in full, without its accents, by its last name alone and
 *     with one slip), so every player is found the ways readers type them;
 *   - `src/__tests__/searchCorpus.test.ts`, read at run time, so the corpus pinned in unit tests is
 *     also checked against the real box and the real data;
 *   - what readers typed and left with nothing (the `events` misses, Dec 1, 2026), with the row that
 *     should have answered: these are expected to fail until the box learns them. Since Dec 2 every
 *     run also types the last twelve weeks of misses live (misses.mjs), unreviewed and apart; one is
 *     copied here, with its row, once that row is decided;
 *   - the hand-written rest: teams, pages, games, the glossary;
 *   - fan phrasings (`phrasings.mjs`): the same questions in slang, abbreviations and typos;
 *   - MLB's (`mlb.mjs`), asked in MLB's box.
 *
 * Never loosen an expectation to make a run pass. A wrong expectation is fixed with a note why.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PHRASINGS } from './phrasings.mjs'
import { MLB_QUESTIONS } from './mlb.mjs'

const here = dirname(fileURLToPath(import.meta.url))

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '')

// Active WPBL players on Dec 1, 2026 (`wpbl_players where active`). A name a 2027 signing adds is
// found by the roster pass in the box; add it here when it joins the table.
const ROSTER = `Abigail Moore|Addisyn Baird|Adelaide Frank|Adelaide Ziebart|Alexia Jorge|Alli Schroder|Allie Bebbere|Allie Lacey|Alyssa Zettlemoyer|Amanda Gianelloni|Amira Hondras|Andréanne Leblanc|Angela Valenzuela|Angelis Rivera|Arwen McCullough|Ashton Lansdell|Ayaka Yamamoto|Ayami Sato|Ayuri Shimano|Bella Espinoza-Molina|Beth Greenwood|Braidy Birdsall|Brittany Apgar|Brittany Womack|Caitlin Eynon|Celicia Wilken|Chloe Atkinson|Claire Eccles|Claire O'Sullivan|Clara Rice|Denae Benites|Denver Bryant|Diana Ibarra|Edith De Leija|Ela Day-Bédard|Elodie Ciamarro|Elodie O'Sullivan|Emi Saiki|Emily Baxter|Esthela Segovia|Flor Elena Valerio Montoya|Gabrielle Haas|Genevieve Hastings|Gigi Schiano|Hinano Beppu|Hyeonah Kim|Isabella Villarreal|Jacqui Reynolds|Jaida Lee|Jamie Mackay|Jill Albayati|Joely Leguizamon|Jordan Eyster|Jua Park|Juliette Kladko|Kaelei Kajitani|Kaija Bazzano|Kailyn Bearpaw|Kate Blunt|Katherine Murphy|Katie Reynolds|Keira Izumi|Kelsie Whitmore|Kiley Ingram|Kylee Lahners|Laura Hirai|Leah Cornish|Lexi Hastings|Liz Gilder|London Studer|Luciana Moreno|Luisa Hernandez|Maddison Erwin|Madison Willan|Maggie Foxx|Maïka Dumais|Maria José Valenzuela|Mary Grace O'Neill|McKenna Huff|Meaghan Houk|Meggie Meidlinger|Melissa Mayeux|Micaela Minner|Michelle Roche|Milanyela Cortez|Minseo Park|Mo'ne Davis|Molly Paddison|Nadia Diaz|Natsuki Yonetani|Nicole Rivera-Moats|Niki Eckert|Nylah Ramirez|Olivia Bricker|Paloma Benach|Peyton Coria|Raine Padgham|Rakyung Kim|Rio Obitsu|Rocio Barajas|Rosi del Castillo|Sabrina Robinson|Sadie Zion|Samantha Gutierrez|Samaria Benítez|Sarah Beaulieu|Sarah Edwards|Scrappy Hopkins|Skylar Kaplan|Stephanie Everett|Suzu Narasaki|Suzuka Yamamoto|Sydney Barry|Thaima Maximiliana|Ticara Geldenhuis|Trinity Curtis|Valerie Perez|Zoe Falardeau`.split('|')

const lastOf = n => n.split(' ').slice(-1)[0]
const lastCount = new Map()
for (const n of ROSTER) lastCount.set(fold(lastOf(n)).toLowerCase(), (lastCount.get(fold(lastOf(n)).toLowerCase()) ?? 0) + 1)

/** One slip a reader makes: two middle letters swapped ("Whitmroe"). Deterministic, so runs compare. */
const slip = w => {
  const i = Math.floor(w.length / 2)
  return w.slice(0, i - 1) + w[i] + w[i - 1] + w.slice(i + 1)
}

function playerQuestions() {
  const out = []
  for (const name of ROSTER) {
    const row = new RegExp(`^result \\| ${esc(name)} \\| /wpbl/players/`)
    const plain = fold(name).toLowerCase()
    out.push({ q: plain, expect: row, tag: 'player: full name' })
    const last = fold(lastOf(name)).toLowerCase().replace(/^o'/, "o'")
    if (lastCount.get(last) === 1 && last.length >= 3) {
      out.push({ q: last, expect: row, tag: 'player: last name' })
      if (last.length >= 6 && !/[-' ]/.test(last)) out.push({ q: slip(last), expect: row, tag: 'player: one slip' })
    }
  }
  return out
}

/** The unit corpus's pairs, `['text', 'kind: Title (subtitle)']`, as the real box should lead. */
function corpusQuestions() {
  const src = readFileSync(join(here, '../../src/__tests__/searchCorpus.test.ts'), 'utf8')
  const body = src.slice(src.indexOf('const FIRST'), src.indexOf("describe('the search bar corpus'"))
  const out = []
  for (const m of body.matchAll(/\[\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'\s*\]/g)) {
    const q = m[1].replace(/\\'/g, "'")
    const want = m[2].replace(/\\'/g, "'")
    const [, kind, rest] = want.match(/^(\w+): (.*)$/) ?? []
    if (!kind) continue
    // Every bracket at the end: the corpus adds the board's side, the box writes its own words there.
    const title = rest.replace(/(?: \([^()]*\))+$/, '')
    // The corpus's kinds are its own groups; the box's rows carry the palette's PickKind.
    const pick = { record: '(record|first)', team: 'team_rank', leader: 'leader', find: '(finder|record|first|leader)', matchup: '(matchup|finder)' }[kind] ?? '\\w+'
    out.push({ q, expect: new RegExp(`^${pick} \\| ${esc(title)}`, 'i'), tag: `corpus: ${kind}` })
  }
  return out
}

const T = (q, expect, tag) => ({ q, expect, tag })

const HAND = [
  // Teams, by any of their names.
  T('hunters', /\| Boston Hunters \|/, 'team'),
  T('boston', /\| Boston Hunters \|/, 'team'),
  T('boston hunters', /\| Boston Hunters \|/, 'team'),
  T('queens', /\| Los Angeles Queens \|/, 'team'),
  T('la queens', /\| Los Angeles Queens \|/, 'team'),
  T('los angeles', /\| Los Angeles Queens \|/, 'team'),
  T('heights', /\| New York Heights \|/, 'team'),
  T('new york', /\| New York Heights \|/, 'team'),
  T('firebells', /\| San Francisco Firebells \|/, 'team'),
  T('san francisco', /\| San Francisco Firebells \|/, 'team'),
  T('firebels', /\| San Francisco Firebells \|/, 'team'),

  // Pages by name.
  T('standings', /standings/i, 'page'),
  T('schedule', /schedule/i, 'page'),
  T('leaders', /leaders/i, 'page'),
  T('glossary', /glossary|rules/i, 'page'),
  T('rules', /rules/i, 'page'),
  T('stats', /stats/i, 'page'),
  T('players', /players/i, 'page'),
  T('draft', /draft/i, 'page'),
  // The postseason is told on the season recap; there is no playoffs page of its own.
  T('playoffs', /playoff|postseason|Season recap/i, 'page'),

  // Two players on one stat, and lists past a figure (Phase 2, Dec 3, 2026). "Whitmore or Sato more
  // hr" read as a batter against a pitcher before; the compare row with both figures leads now.
  T('whitmore or sato more hr', /^compare \| Kelsie Whitmore vs Ayami Sato \|/, 'compare: a stat'),
  T('who has more hr whitmore or sato', /^compare \| Kelsie Whitmore vs Ayami Sato \|/, 'compare: a stat'),
  T('benites or whitmore higher ops', /^compare \| Denae Benites vs Kelsie Whitmore \|/, 'compare: a stat'),
  T('hunters players over .300', /^leader \| Hunters players, AVG > \.300 \|/, 'list'),
  T('pitchers under 3.00 era', /^leader \| Pitchers, ERA < 3\.00 \|/, 'list'),
  T('queens hitters with 10+ hr', /^leader \| Queens hitters, HR ≥ 10 \|/, 'list'),
  T('firebells pitchers with at least 20 strikeouts', /^leader \| Firebells pitchers, (SO|K) ≥ 20 \|/, 'list'),

  // Leaders, the questions the nightly answer check opens too.
  T('most hr', /^leader \| Most home runs/i, 'leader'),
  T('most rbi', /^leader \| Most (RBI|runs batted in)/i, 'leader'),
  T('highest avg', /^leader \| .*(batting average|AVG)/i, 'leader'),
  T('highest ops', /^leader \| .*OPS/i, 'leader'),
  T('most stolen bases', /^leader \| Most stolen bases/i, 'leader'),
  T('best era', /^leader \| .*ERA/i, 'leader'),
  T('most strikeouts by a pitcher', /^leader \| Most strikeouts/i, 'leader'),
  T('home run leaders', /^leader \| Most home runs/i, 'leader'),
  T('who has the most hits', /^leader \| Most hits/i, 'leader'),
  T('batting average leaders', /^leader \| .*(batting average|AVG)/i, 'leader'),
  T('most wins', /^leader \| Most wins/i, 'leader'),
  T('most saves', /^leader \| Most saves/i, 'leader'),
  T('whip', /^leader \| .*WHIP/i, 'leader'),

  // A player's own stat.
  T('whitmore avg', /\| Kelsie Whitmore \|/, 'player stat'),
  T('whitmore hr', /\| Kelsie Whitmore \|/, 'player stat'),
  T('benites ops', /\| Denae Benites \|/, 'player stat'),
  T('sato era', /\| Ayami Sato \|/, 'player stat'),
  T('yonetani stats', /\| Natsuki Yonetani \|/, 'player stat'),
  // The real data overrides the unit corpus's stand-in roster here. Caught stealing twice in a game
  // never happened, so that row answers Never and goes under the season one; Schroder and Lee both
  // pitch, so either order is a real meeting.
  T('caught stealing twice', /^finder \| 2\+ caught stealing/i, 'corpus: find'),
  T('schroder vs lee', /^(matchup|finder) \| (Jaida Lee vs Alli Schroder|Alli Schroder vs Jaida Lee)/i, 'corpus: matchup'),
  T('whitmore vs sato', /^(compare|matchup|finder) \| .*Whitmore vs .*Sato/i, 'compare'),
  // One name and "vs" offers the players nearest on the name's main figure (Dec 8, 2026): "sato vs"
  // was a miss readers left twice.
  T('benites vs', /^compare \| Denae Benites vs /, 'compare: peers'),
  T('sato vs', /^compare \| Ayami Sato vs /, 'compare: peers'),
  T('compare lansdell with', /^compare \| Ashton Lansdell vs /, 'compare: peers'),

  // What readers typed and left with nothing (events, Oct 17 to Dec 1, 2026). Expected to fail until
  // the box learns them; each says which row should have led.
  T('inherited', /inherited/i, 'miss: stat word'),
  T('inherited runners', /inherited/i, 'miss: stat word'),
  T('inh', /inherited|innings/i, 'miss: half typed'),
  T('lob', /left on base|stranded|LOB/i, 'miss: stat word'),
  T('most stranded runners', /left on base|stranded|LOB/i, 'miss: stat word'),
  T('strand', /left on base|stranded|LOB/i, 'miss: half typed'),
  T('longest atbat', /Longest at-bat/i, 'miss: spelling'),
  // Readers' misses reviewed Dec 2, 2026 (misses.mjs): run-together words and slang.
  T('extrabase', /extra-base hits/i, 'miss: spelling'),
  T('most atbats', /^leader \| Most at-bats/i, 'miss: spelling'),
  T('salami', /^finder \| Grand slams/i, 'miss: slang'),
  T('best clutch hitter', /WPA|win probability|clutch/i, 'miss: concept'),
  T('highest contact', /contact/i, 'miss: stat word'),
  T('highest fielding percentage', /fielding/i, 'miss: stat word'),
  T('whiff', /whiff/i, 'miss: half typed'),
  T('best whiff rate', /whiff/i, 'miss: stat word'),
  // A country lists the players from it, a player row each (rosterQuery.ts), so a player leads.
  T('canada', /^result \| .* \| \/wpbl\/players\//, 'country'),
  T('japan', /^result \| .* \| \/wpbl\/players\//, 'country'),
  T('usa', /^result \| .* \| \/wpbl\/players\//, 'country'),
  T('australia', /^result \| .* \| \/wpbl\/players\//, 'country'),
  T('championship', /championship|final|playoff|postseason|Season recap/i, 'miss: concept'),
  // That month's leaders. /Aug/ alone passed on MLB's Augusto Mendieta until Dec 1, 2026.
  T('august', /^leader \| .*August/i, 'miss: date'),
  T('team era', /^team_rank \| .*ERA/i, 'miss: team stat'),
  T('most walks in an inning', /walks.*inning/i, 'miss: record'),
  T('most pitches in an inning', /pitches.*inning/i, 'miss: record'),
  T('slug', /slugging|SLG/i, 'miss: half typed'),
  T('stolen', /stolen/i, 'miss: half typed'),
  T('batting av', /batting average|AVG/i, 'miss: half typed'),
  T('strike', /strikeout/i, 'miss: half typed'),
  T('basero', /baserunn/i, 'miss: half typed'),
  T('most fouls', /fouls/i, 'miss: stat word'),
  // Readers' misses reviewed Dec 6, 2026 (misses.mjs), the last twelve weeks: most answered by readers
  // built since, a few by this review (a question typed twice, P/IP, "plus").
  T('expectancy', /^page \| Run value/i, 'miss: stat word'),
  T('ru', /^leader \| Most runs scored/i, 'miss: half typed'),
  T('whitmore a', /\| Kelsie Whitmore \|/, 'miss: half typed'),
  T('whitmore h', /\| Kelsie Whitmore \|/, 'miss: half typed'),
  T('andreanne', /\| Andréanne Leblanc \|/, 'miss: first name'),
  T('benid', /\| Samaria Benítez \|/, 'miss: spelling'),
  T('bepou', /\| Hinano Beppu \|/, 'miss: spelling'),
  T('gel', /\| Ticara Geldenhuis \|/, 'miss: half typed'),
  T('hastings most e', /\| (Lexi|Genevieve) Hastings \|/, 'miss: half typed'),
  T('catch', /catch/i, 'miss: half typed'),
  T('countries', /^page \| About the league/i, 'miss: concept'),
  T('fielding', /^page \| Fielding/i, 'miss: stat word'),
  T('first', /^first \|/i, 'miss: concept'),
  T('wpbl draft', /^page \| Draft/i, 'miss: page'),
  T('firebells last game', /^game \| (?:.* at SF \d+|SF \d+ at .*) \| \/wpbl\/games\//, 'miss: games'),
  T('aug 30', /^game \| .* \| \/wpbl\/games\//, 'miss: games'),
  T('8/30', /^game \| .* \| \/wpbl\/games\//, 'miss: games'),
  T('games on august 30th', /^game \| .* \| \/wpbl\/games\//, 'miss: games'),
  T('hunters players over 300', /\.30[01].*team=BOS/i, 'miss: list'),
  T('most total strikeouts in a game', /^record \| Most strikeouts in a game/i, 'miss: record'),
  T('whitmore sato', /^(compare|matchup|finder) \| .*Whitmore vs .*Sato/i, 'miss: matchup'),
  T('most hits in any games played', /^record \| Most hits in a game/i, 'miss: record'),
  T('whitmorewhitmore', /\| Kelsie Whitmore \|/, 'miss: typed twice'),
  T('alexia jorge alexia jorge', /\| Alexia Jorge \|/, 'miss: typed twice'),
  T('most double plays grounded into double p', /^leader \| Most grounded into DP/i, 'miss: typed twice'),
  T('highest whiff rate firebells', /^first \| Highest whiff rate, San Francisco Firebells/i, 'miss: team rate'),
  T('hunters contact rate', /^first \| Boston Hunters contact rate/i, 'miss: team rate'),
  T('firebells fastest pitch', /^first \| [\d.]+ mph/i, 'miss: team rate'),
  T('highest exit velo hunters', /^first \| [\d.]+ mph/i, 'miss: team rate'),
  T('fastest pop time hunters', /^first \| .*sort=pop/i, 'miss: team rate'),
  T('most efficient pitcher', /^leader \| Lowest pitches per inning/i, 'miss: stat word'),
  T('pitch location', /^page \| Pitch explorer/i, 'miss: page'),
  T('heat map', /^page \| Pitch explorer/i, 'miss: page'),
  T('percentile rankings', /^page \| All players/i, 'miss: page'),
  T('whitmore percentiles', /^result \| Kelsie Whitmore/i, 'miss: page'),
  T('pitches per innings pitched', /^leader \| Lowest pitches per inning/i, 'miss: stat word'),
  T('plus', /^definition \| (OPS|ERA|wRC)\+/, 'miss: stat word'),
  T('zzzz', null, 'nonsense'),
  T('lbprc', null, 'nonsense'),

  // A pitcher's season by the batter's side or the inning, and the OPS held to in a situation (Dec 2026).
  T('era vs lefties', /Lowest ERA vs left-handed batters/, 'split: pitcher'),
  T('era in the 7th', /Lowest ERA in the 7th/, 'split: pitcher'),
  T('era with risp', /Lowest OPS against with RISP/, 'split: pitcher'),
  T('schroder era vs lefties', /Alli Schroder ERA vs left-handed batters/, 'split: pitcher'),
  T('whitmore era vs righties', /Kelsie Whitmore ERA vs right-handed batters/, 'split: pitcher'),
  T('lowest ops against', /Lowest OPS against/, 'split: pitcher'),
  T('baa leaders', /Lowest batting average against/, 'split: pitcher'),
  T('ops against 2026', /Lowest OPS against 2026/, 'split: pitcher'),
  T('hunters era vs lefties', /Boston Hunters ERA vs left-handed batters/, 'split: team pitching'),
  T('team era vs lefties', /Lowest ERA vs left-handed batters by a team/, 'split: team pitching'),
  T('team ops against with risp', /Lowest OPS against with RISP by a team/, 'split: team pitching'),

  // The Dec 6, 2026 probe of 258 phrasings: words that opened a player whose name held them, the
  // innings record for a question about time, or nothing, though the site holds the answer.
  T('compare whitmore sato', /^compare \| Kelsie Whitmore vs Ayami Sato/i, 'probe: compare'),
  T('who is better whitmore or sato', /^compare \| Kelsie Whitmore vs Ayami Sato/i, 'probe: compare'),
  T('extra innings', /^first \| Extra-inning games/i, 'probe: games'),
  T('longest game by time', /^first \| Longest game by time/i, 'probe: game details'),
  T('game times', /^first \| Average game time/i, 'probe: game details'),
  T('weather', /^first \| Hottest game/i, 'probe: game details'),
  T('day games', /^first \| \w+ in day games/i, 'probe: game details'),
  T('night games', /^first \| \w+ in night games/i, 'probe: game details'),
  T('umpires', /^first \| .* \| \/wpbl\/games\//i, 'probe: game details'),
  T('ballpark', /^first \| Lanphier Park/i, 'probe: game details'),
  T('mvp', /^first \| Most Valuable Player \| \/wpbl\/awards/i, 'probe: awards'),
  T('who won mvp', /^first \| Most Valuable Player/i, 'probe: awards'),
  // The league's Defensive Player of the Year leads since its awards were announced (Dec 6, 2026);
  // the fan ballot's Defensive Wizard follows it.
  T('gold glove', /^first \| Defensive Player of the Year/i, 'probe: awards'),
  T('dpoy', /^first \| Defensive Player of the Year \| \/wpbl\/awards/i, 'league awards'),
  T('legacy award', /^first \| Legacy Award \| \/wpbl\/awards/i, 'league awards'),
  T('offensive player of the year', /^first \| Offensive Player of the Year/i, 'league awards'),
  T('rookie of the year', /^first \| Rookie of the Year/i, 'probe: awards'),
  T('attendance', /^definition \| Attendance/i, 'probe: unrecorded'),
  T('tallest player', /^definition \| Player heights/i, 'probe: unrecorded'),
  T('hunters 22', /^result \| Sabrina Robinson/i, 'probe: number'),
  T('team pitching', /^team_rank \| Lowest ERA by a team/i, 'probe: team stat'),
  T('hunters season series', /^matchup \| Hunters vs /i, 'probe: games'),
  T('2027 draft', /^page \| 2027 rosters/i, 'probe: page'),
  T('run expectancy', /^page \| Run value/i, 'probe: page'),
  T('first pitch strike', /first-pitch strike rate/i, 'probe: stat word'),

  // Plays that never happened in 2026 answer Never, not a closest reading or a player whose name
  // looks like "last" (Dec 1, 2026).
  T('triple play', /^first \| (First|Last) triple play/i, 'never'),
  T('first triple play', /^first \| First triple play/i, 'never'),
  T('last triple play', /^first \| Last triple play/i, 'never'),
  T('first steal of home', /\| Steals of home/i, 'never'),
  T('last steal of home', /\| Steals of home/i, 'never'),

  // Nothing to answer: the box must say so rather than guess.
  T('zzqx', null, 'nonsense'),
  T('asdfgh', null, 'nonsense'),
]

/** Every question, de-duplicated by text (the first expectation wins). */
export function goldQuestions() {
  const seen = new Set()
  return [...HAND, ...corpusQuestions(), ...playerQuestions(), ...PHRASINGS, ...MLB_QUESTIONS].filter(g => {
    const k = `${g.section ?? 'wpbl'}|${g.q.toLowerCase()}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
