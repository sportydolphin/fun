// A stat question typed into the search, as a link to the section's Find board.
//
// The shell's half of src/league/finderParse.ts: the parser knows the grammar and nothing about
// either section, and each section's finderLink.ts knows its teams and where its Find board lives. The header
// search and the Ctrl+K palette both draw from here, so a question reads the same in both.
//
// THE RESULT IS AN ADDRESS, never a callback into the section. Both Find boards read their whole
// question off the URL (`?board=find&q=...` on WPBL, `/mlb/find?q=...` on MLB) and both re-read it
// on a navigation while mounted (StatsView's `applyAddress`, useMlbState's popstate), so the
// shell's own `navigate()` is the whole integration, and the row is a real link that opens in a new
// tab on a modified click like any other.

import { finderSpanMonth, describeFinderConditions, describeFinderCuts, describeFinderQuery, displayFinderValue, finderCutsOf, finderFields, hasFinderCut, SITUATION_KEYS, type FinderBoardSide, type FinderCondition, type FinderPer, type FinderSide } from './league/finder'
import { parseLineupSpot } from './league/lineupSpot'
import { bareStatText, parseClubPage, parseListAsk, parseTeamLeaderText, type ListAsk, parseClubRecord, parseFinderText, parseGameQuery, parseLeaderText, parsePositionRank, parseRecordQuestion, parseRecordText, parseScopedRank, parseTeamRankText, rankField, rankLowerBetter, takeFloor, type ClubPagePart, type ParsedFinder, type ParsedLeader } from './league/finderParse'
import { MLB_FINDER_CLUBS, mlbFinderHref } from './mlb/finderLink'
import { CURRENT_SEASON, HITTING_STAT_DEFS, PITCHING_STAT_DEFS, TEAM_ABBR } from './mlb/constants'
import { MLB_GLOSSARY_PAGE, mlbClubById, mlbTeamPath, mlbUrlFor } from './mlb/routes'
import { WPBL_FINDER_CLUBS, WPBL_FINDER_OPTS, WPBL_FINDER_SIDES, wpblFinderHref } from './wpbl/finderLink'
import { WPBL_TEAMS } from './wpbl/constants'
import { WPBL_GLOSSARY_PAGE, WPBL_SOURCES_PAGE, wpblSeriesPath, wpblTeamPath } from './wpbl/routes'
import { askedTerms, glossaryTermKey, ruleScrollKey } from './league/glossary'
import { asksForMost, inningRecord, paRankFinder, recordFinder, scopedRankFinder } from './league/finderAsk'
import { parsePaRecord, type PaRecordQuestion } from './league/paRecords'
import { parsePlayerQuestion, type RosterPlayer } from './league/playerQuestion'
import { positionFilterDef } from './league/positionFilter'
import { MLB_RULES, MLB_STAT_TERMS } from './mlb/statGlossary'
import { STAT_TERMS, WPBL_RULES } from './wpbl/glossary'
import type { GlossaryRule } from './league/glossary'
import type { LeaderAsk, LeaderPeek, PlayerQuestionRow } from './mlb/state/SearchBridgeContext'
import { BATTED_SHARES, boardColumn, boardFields, leaderTitle, type FinderSection } from './league/leaderBoard'
// Each group's reader the box runs on every key is kept per question (src/lib/textMemo.ts): an
// export answering `cached(...Fresh)` is its `...Fresh` twin, read once. Not `matchupSuggestions`,
// whose "last night" moves with the clock.
import { cached } from './lib/textMemo'

export type { FinderSection }
export { boardColumn, boardFields, leaderTitle }

export interface FinderSuggestion {
  key: string
  /** The question in words, as the board will state it: "Strikeouts at least 5 and Walks exactly 0". */
  title: string
  /** Which lines, and any team or venue: "Pitching lines · vs SF · at home". */
  subtitle: string
  href: string
  parsed: ParsedFinder
}

function clubLabel(section: FinderSection, id: string): string {
  return section === 'mlb' ? TEAM_ABBR[Number(id)] ?? id : id
}

/**
 * "longest at-bat", "most fouls in a PA", "longest strikeout with the bases loaded": a plate-appearance
 * record (src/league/paRecords.ts), or null. WPBL only, since MLB has no play log. The words beside the
 * measure are read by the Find parser as a plate-appearance question, so a record means what the same
 * words mean on the Find board, and a remainder it cannot place in full (a player's name) is no record.
 */
export function paRecordQuestion(...args: Parameters<typeof paRecordQuestionFresh>): ReturnType<typeof paRecordQuestionFresh> { return cached(paRecordQuestionFresh, ...args) }
function paRecordQuestionFresh(section: FinderSection, text: string): PaRecordQuestion | null {
  if (section !== 'wpbl') return null
  return parsePaRecord(text, (rest, side) => {
    if (!rest) return { conditions: [], teamId: null, oppId: null, venue: 'any' }
    const parse = (t: string) => parseFinderText(t, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS)
      .filter(p => p.per === 'pa' && !p.ignored.length && p.season == null)
    // A team or an opponent alone is no question to the Find parser, which wants a stat, so it is
    // asked beside a stand-in condition that every plate appearance meets, which is then dropped.
    let read = parse(`${rest} in a plate appearance`)
    if (!read.length) {
      read = parse(`1+ pitches ${rest} in a plate appearance`).map(p => ({
        ...p, conditions: p.conditions.filter(c => !(c.field === 'pitches' && c.op === 'gte' && c.value === 1)),
      }))
    }
    // The side the measure is filed under when the words allow it; an event leans its own way
    // ("strikeout" reads as the pitcher's first), and the plays are the same lines on either side.
    const p = read.find(r => r.side === side) ?? read[0]
    // A team alone ("Firebells") reads as no condition, which is fine: the record is theirs.
    return p ? { conditions: p.conditions, teamId: p.teamId, oppId: p.oppId, venue: p.venue } : null
  })
}

// ─── Titles in the reader's words ─────────────────────────────────────────────
//
// A QUESTION WITH A NAME IS TITLED BY ITS NAME. "grand slams" came back as "Home runs at least 1 and
// Bases loaded", "shutouts" as "Runs allowed exactly 0": right, and not what anybody calls them.
// Each named question is read by the parser itself, and a row whose question comes out the same
// (side, grain and every condition) takes the name, however it was typed: "bases loaded home runs"
// is a grand slam too. A question with anything more in it ("grand slams on 0-2") has no name and
// keeps the board's own statement. Teams, venue and year are the subtitle's, so they do not count.
type Side = FinderSide | 'fielding'
const NAMED_QUESTIONS: [phrase: string, label: Partial<Record<Side, string>>][] = [
  ['grand slams', { hitting: 'Grand slams', pitching: 'Grand slams allowed' }],
  ['solo home runs', { hitting: 'Solo home runs', pitching: 'Solo home runs allowed' }],
  ['2 run home runs', { hitting: 'Two-run home runs', pitching: 'Two-run home runs allowed' }],
  ['3 run home runs', { hitting: 'Three-run home runs', pitching: 'Three-run home runs allowed' }],
  ['first pitch home runs', { hitting: 'First-pitch home runs', pitching: 'First-pitch home runs allowed' }],
  ['one run games', { hitting: 'One-run games' }],
  ['one run wins', { hitting: 'One-run wins' }],
  ['one run losses', { hitting: 'One-run losses' }],
  ['golden sombreros', { hitting: 'Golden sombreros' }],
  ['maddux', { pitching: 'Madduxes' }],
  ['walk-offs', { hitting: 'Walk-offs', pitching: 'Walk-offs allowed' }],
  ['back-to-back-to-back home runs', { hitting: 'Back-to-back-to-back home runs', pitching: 'Back-to-back-to-back home runs allowed' }],
  ['back-to-back home runs', { hitting: 'Back-to-back home runs', pitching: 'Back-to-back home runs allowed' }],
  ['walk-off home runs', { hitting: 'Walk-off home runs', pitching: 'Walk-off home runs allowed' }],
  ['walk-off hits', { hitting: 'Walk-off hits', pitching: 'Walk-off hits allowed' }],
  ['two out rbi', { hitting: 'Two-out RBI' }],
  ['rbi with risp', { hitting: 'RBI with runners in scoring position' }],
  ['bases loaded walks', { hitting: 'Bases-loaded walks', pitching: 'Bases-loaded walks allowed' }],
  ['full count', { hitting: 'Full counts', pitching: 'Full counts' }],
  ['hits with risp', { hitting: 'Hits with runners in scoring position', pitching: 'Hits allowed with runners in scoring position' }],
  ['no-hitters', { pitching: 'No-hitters' }],
  ['one-hitters', { pitching: 'One-hitters' }],
  ['two-hitters', { pitching: 'Two-hitters' }],
  ['shutouts', { pitching: 'Shutouts' }],
  ['errorless games', { fielding: 'Errorless games' }],
  ['immaculate inning', { pitching: 'Immaculate innings' }],
  ['1-2-3 innings', { pitching: '1-2-3 innings' }],
  ['comebacks', { hitting: 'Comebacks' }],
  ['go-ahead innings', { hitting: 'Go-ahead innings' }],
  ['two-out rallies', { hitting: 'Two-out rallies' }],
  ['steals of home', { hitting: 'Steals of home' }],
  ['perfect games', { pitching: 'Perfect games' }],
  ['complete game shutouts', { pitching: 'Complete-game shutouts' }],
  ['complete games', { pitching: 'Complete games' }],
  ['quality starts', { pitching: 'Quality starts' }],
  ['cycles', { hitting: 'Cycles' }],
  ['hitting streaks', { hitting: 'Hitting streaks' }],
  ['on-base streaks', { hitting: 'On-base streaks' }],
  ['consecutive hits', { hitting: 'Hits in a row' }],
  ['leadoff home runs', { hitting: 'Leadoff home runs', pitching: 'Leadoff home runs allowed' }],
  ['leading off the game home runs', { hitting: 'Home runs leading off the game', pitching: 'Home runs allowed leading off the game' }],
  ['pinch hits', { hitting: 'Pinch hits', pitching: 'Pinch hits allowed' }],
  ['pinch hit home runs', { hitting: 'Pinch-hit home runs', pitching: 'Pinch-hit home runs allowed' }],
  ['pinch hitters', { hitting: 'Pinch hitters', pitching: 'Pinch hitters faced' }],
  ['bunt hits', { hitting: 'Bunt hits', pitching: 'Bunt hits allowed' }],
  ['bunts', { hitting: 'Bunts', pitching: 'Bunts' }],
  ['infield hits', { hitting: 'Infield hits', pitching: 'Infield hits allowed' }],
]

type Question = Pick<ParsedFinder, 'side' | 'per' | 'conditions' | 'byClub'>
const signature = (q: Question) => [q.side, q.per, q.byClub ? 'club' : '',
  ...q.conditions.map(c => `${c.field}:${c.op}:${c.value}`).sort()].join('|')

const namedBySection = new Map<FinderSection, Map<string, string>>()
function namedQuestions(section: FinderSection): Map<string, string> {
  let named = namedBySection.get(section)
  if (!named) {
    named = new Map()
    for (const [phrase, labels] of NAMED_QUESTIONS) {
      const read = section === 'mlb' ? parseFinderText(phrase, MLB_FINDER_CLUBS) : parseFinderText(phrase, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS)
      for (const p of read) {
        const label = labels[p.side]
        if (label && !p.ignored.length && !named.has(signature(p))) named.set(signature(p), label)
      }
    }
    namedBySection.set(section, named)
  }
  return named
}

/** The question's own name ("Grand slams"), or the statement of it a row says. */
function questionTitle(section: FinderSection, q: Question): string {
  return namedQuestions(section).get(signature(q)) ?? rowStatement(q.side, q)
}

/**
 * THE QUESTION AS A ROW SAYS IT: "3+ home runs", "Strikeout, 3-2 count", "Errors at shortstop",
 * "Ground ball single". The board's statement ("Home runs at least 3", "3-2 count and Strikeout",
 * "Errors at least 1 and Position exactly SS") put the number last and the event after the count it
 * came on, in typed order, so three rows for "3 home runs" read alike until their last words (Dec 5,
 * 2026 audit). A count leads with its number ("0 walks allowed"), or is its name alone where the
 * number is one; a position is where it happened; how a ball was hit is said of the event; what
 * happened comes before when; and only the first word keeps its capital, unless it is an acronym.
 */
function rowStatement(side: FinderBoardSide, q: Pick<Question, 'conditions'> & { per?: FinderPer }): string {
  const fields = finderFields(side, q.per ?? 'game', true)
  const pa = q.per === 'pa'
  const parts = describeFinderConditions(side, q).map(d => {
    const c = q.conditions[d.indices[0]]
    const one = d.indices.length === 1
    const f = fields.find(x => x.key === c.field)
    const said = (op: string) => !!f && d.text === `${f.label} ${op} ${c.value}`
    const when = d.indices.some(i => SITUATION_KEYS.has(q.conditions[i].field))
    if (one && c.field === 'pos' && c.op === 'eq') {
      const at = displayFinderValue(side, 'pos', c.value)
      return { text: `at ${POSITION_WORDS[at] ?? at}`, when, at: true }
    }
    // How the ball was hit, said of the event: "Pulled", "Ground ball", then "up the middle" after.
    if (pa && one && c.op === 'eq' && c.value === 1 && (BALL_BEFORE[c.field] || c.field === 'ctr')) {
      return { text: d.text, when, before: BALL_BEFORE[c.field] ? c.field : undefined, after: c.field === 'ctr' }
    }
    if (!one || !f || f.key === 'ip' || !Number.isInteger(c.value)) return { text: d.text, when }
    if (c.op === 'gte' && c.value === 1 && said('at least')) return { text: f.label, when }
    if ((c.op === 'gte' && said('at least')) || (c.op === 'eq' && said('exactly'))) {
      return { text: `${c.value}${c.op === 'gte' ? '+' : ''} ${lower(f.label)}`, when }
    }
    return { text: d.text, when }
  })
  if (!parts.length) return describeFinderQuery(side, q)
  // THE BALL IN PLAY: its direction, then its kind, before the event ("Pulled line drive home run");
  // with no event the kind is the thing ("Pulled fly ball").
  const before = parts.filter(x => x.before).sort((a, b) => BALL_ORDER.indexOf(a.before!) - BALL_ORDER.indexOf(b.before!))
  const after = parts.filter(x => x.after)
  const rest = parts.filter(x => !x.before && !x.after)
  const events = rest.filter(x => !x.when && !x.at)
  if (before.length || after.length) {
    const words = [...before.map(x => x.text), ...events.slice(0, 1).map(x => x.text), ...after.map(x => x.text)]
    const ball = { text: words.map((t, i) => (i ? lower(t) : t)).join(' '), when: false }
    events.splice(0, 1, ball)
  }
  const what = events.map((x, i) => (i ? lower(x.text) : x.text)).join(' and ')
  const at = rest.filter(x => x.at).map(x => x.text)
  const when = rest.filter(x => x.when && !x.at).map(x => lower(x.text))
  const head = [what, ...at].filter(Boolean).join(' ')
  const out = [head, ...when].filter(Boolean).join(', ')
  return `${out.charAt(0).toUpperCase()}${out.slice(1)}`
}
const POSITION_WORDS: Record<string, string> = {
  P: 'pitcher', C: 'catcher', '1B': 'first base', '2B': 'second base', '3B': 'third base', SS: 'shortstop',
  LF: 'left field', CF: 'center field', RF: 'right field',
}
const BALL_BEFORE: Record<string, true> = { pull: true, oppo: true, gb: true, ld: true, fb: true, pu: true }
const BALL_ORDER = ['pull', 'oppo', 'gb', 'ld', 'fb', 'pu']
const lower = (t: string) => (/^[A-Z]{2}/.test(t) ? t : `${t.charAt(0).toLowerCase()}${t.slice(1)}`)

/** "Hunters doubles", "Home runs allowed": a count asked with no number is the stat's name, said for
 *  the team when there is one, since "Doubles at least 1" reads as a threshold nobody typed. */
function bareTitle(section: FinderSection, p: ParsedFinder): string {
  // A plate appearance names its event in the singular ("Double"); a title for all of them is the
  // stat's plural name, read off the conditions with no grain.
  const stat = (p.per === 'pa' ? rowStatement(p.side, { conditions: p.conditions }) : questionTitle(section, p)).replace(/ at least 1(?![0-9])/, '')
  const name = (id: string) => (section === 'wpbl' ? WPBL_TEAMS[id]?.name ?? id : clubLabel(section, id))
  const vs = p.oppId ? ` vs ${name(p.oppId)}` : ''
  if (!p.teamId) return `${stat}${vs}`
  return `${name(p.teamId)} ${stat.charAt(0).toLowerCase()}${stat.slice(1)}${vs}`
}

// TWO ROWS NEVER SHARE A TITLE. "3 strikeouts in an inning" offered "Strikeouts at least 3" twice (a
// pitcher's inning, a team's half at the plate), "Sato vs Hunters" "Ayami Sato vs BOS" four times,
// and the difference sat at the end of a subtitle a phone cuts off. Rows that collide take the first
// qualifier that tells them all apart: who the line belongs to, then the grain, then both.
const GRAIN_PHRASE: Record<ParsedFinder['per'], string> = {
  game: 'in a game', club: 'in a game', inning: 'in an inning', season: 'in a season', pa: 'in a plate appearance',
}
const GRAIN_NOUN: Record<ParsedFinder['per'], string> = {
  game: 'games', club: 'team games', inning: 'innings', season: 'seasons', pa: 'plate appearances',
}
/** Whose line a question counts: a team's for a team's game or half-inning, and for a run of plays
 *  at the plate (back-to-back home runs are two batters'), else the side's player. */
function whose(q: Pick<ParsedFinder, 'side' | 'per' | 'byClub'> & { conditions?: ParsedFinder['conditions'] }): string {
  if (q.per === 'club' || q.byClub || (q.per === 'inning' && q.side === 'hitting')) return 'by a team'
  if (q.side === 'hitting' && q.conditions?.some(c => RUN_FIELDS.has(c.field))) return 'by a team'
  return q.side === 'pitching' ? 'by a pitcher' : q.side === 'fielding' ? 'by a fielder' : 'by a batter'
}
const sideWord = (side: Side) => (side === 'pitching' ? 'pitching' : side === 'fielding' ? 'fielding' : 'batting')

/** `rows` with every shared title told apart, by the first of `qualifiers(row)` that separates the
 *  rows sharing it (or all of them joined), added by `add`. Rows with a title of their own are left. */
export function distinctTitles<T extends { title: string }>(
  rows: T[], qualifiers: (row: T) => string[], add: (title: string, qualifier: string) => string = (t, q) => `${t} ${q}`,
): T[] {
  const byTitle = new Map<string, T[]>()
  for (const r of rows) byTitle.set(r.title, [...(byTitle.get(r.title) ?? []), r])
  const renamed = new Map<T, string>()
  for (const [title, same] of byTitle) {
    if (same.length < 2) continue
    const quals = same.map(qualifiers)
    const width = Math.max(...quals.map(q => q.length))
    let pick: (q: string[]) => string = q => q.join(' ')
    for (let i = 0; i < width; i++) {
      if (new Set(quals.map(q => q[i] ?? '')).size === same.length) { pick = q => q[i] ?? ''; break }
    }
    same.forEach((r, i) => { const q = pick(quals[i]); if (q) renamed.set(r, add(title, q)) })
  }
  return rows.map(r => (renamed.has(r) ? { ...r, title: renamed.get(r)! } : r))
}

// ONE PLATE APPEARANCE IS ONE LINE ON EACH SIDE, so "grand slams" read for the batters and for the
// pitchers is one set of plays, counted twice under two rows with the same count. With no team or
// venue to cut it (both of which mean something different on each side), the second reading goes.
// Not the runs of plays: back-to-back home runs by a team and allowed by one pitcher are different
// runs once the pitcher changes in the middle of one.
const RUN_FIELDS = new Set(['hrrow', 'krow', 'retired'])
function dropPaTwins<T extends { parsed: ParsedFinder }>(rows: T[]): T[] {
  const kept: T[] = []
  for (const r of rows) {
    const p = r.parsed
    const plain = p.per === 'pa' && !p.teamId && !p.oppId && p.venue === 'any' && !p.ignored.length
      && !p.conditions.some(c => RUN_FIELDS.has(c.field))
    const twin = plain && kept.some(k => k.parsed.per === 'pa' && k.parsed.side !== p.side && k.parsed.season === p.season
      && !k.parsed.teamId && !k.parsed.oppId && k.parsed.venue === 'any' && !k.parsed.ignored.length
      && signature({ ...k.parsed, side: p.side }) === signature(p))
    if (!twin) kept.push(r)
  }
  return kept
}

/** The cuts in words for a subtitle: "since Aug 1", "last 10 games", "vs LHP". */
function cutBits(side: FinderBoardSide, p: Pick<ParsedFinder, 'from' | 'to' | 'last' | 'hand' | 'post' | 'extra' | 'dh' | 'stretch'> & { per?: FinderPer }, inTitle = false): string[] {
  // "Since Aug 1" reads "since Aug 1" mid-line; a month keeps its capital, and so does LHP. A kind of
  // game and a stretch read after a stat: "Most home runs in a 5-game stretch", "in extra innings".
  // A whole month reads "in August" in a title, after a stat ("Lowest ERA in August", which read
  // "Lowest ERA August" until Dec 6, 2026); a subtitle lists it bare ("single games · August").
  return [...describeFinderCuts(side, p).map(c => (c.key === 'stretch' ? `in a ${c.text}`
    : c.key === 'extra' || c.key === 'dh' ? `in ${c.text.toLowerCase()}`
    : inTitle && c.key === 'span' && finderSpanMonth(p) != null ? `in ${c.text}`
    : c.text.replace(/^(Since|Through|Last|Vs)\b/, w => w.toLowerCase()))),
    ...(p.post ? ['playoffs'] : [])]
}

/** Which lines a question searches, and any team, venue and year: "Pitching lines · vs SF · 2026". */
function scopeBits(section: FinderSection, p: Pick<ParsedFinder, 'side' | 'per' | 'teamId' | 'oppId' | 'venue' | 'season' | 'byClub' | 'from' | 'to' | 'last' | 'hand' | 'post' | 'extra' | 'dh' | 'stretch'>): string[] {
  // FIND'S SWITCHES IN FIND'S WORDS, the same shape at every grain: "Batting lines" sat over "Batting,
  // season totals" for one tool, and the board it opens says Hitting (Dec 5, 2026 audit).
  const sideWord = p.side === 'pitching' ? 'Pitching' : p.side === 'fielding' ? 'Fielding' : 'Hitting'
  const bits = [p.per === 'season' ? `${sideWord}, season totals` : p.per === 'inning' ? `${sideWord}, ${p.byClub ? 'team innings' : 'single innings'}`
    : p.per === 'pa' ? `${sideWord}, plate appearances` : p.per === 'club' ? `${sideWord}, team games` : `${sideWord}, single games`]
  if (p.teamId) bits.push(`for ${clubLabel(section, p.teamId)}`)
  if (p.oppId) bits.push(`vs ${clubLabel(section, p.oppId)}`)
  if (p.venue === 'home') bits.push('at home')
  if (p.venue === 'away') bits.push('on the road')
  bits.push(...cutBits(p.side, p))
  if (p.season) bits.push(String(p.season))
  return bits
}

/**
 * "Sato vs hunters", "Whitmore off Schroder", "Whitmore 2-hit games": a Find question naming players,
 * read against the roster the section hands in (src/league/playerQuestion.ts), as rows. WPBL only,
 * since MLB's Find has no play log for a matchup and its search has no roster in the browser.
 * `name` turns a player id into the name the row says; `club` a team id into its name.
 */
export function playerQuestionRows(
  section: FinderSection, text: string, roster: readonly RosterPlayer[], club: (id: string) => string,
): PlayerQuestionRow[] {
  if (section !== 'wpbl') return []
  const name = (id: string | null) => roster.find(p => p.id === id)?.name ?? ''
  const rows = parsePlayerQuestion(text, roster, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS).map(q => {
    const href = wpblFinderHref(q)
    const field = q.record ? finderFields(q.side, q.per).find(f => f.key === q.conditions[0]?.field) : null
    const asked = field ? `most ${field.label.toLowerCase()} in ${q.per === 'inning' ? 'an inning' : 'a game'}`
      : q.conditions.length ? questionTitle(section, q) : ''
    const where = [q.oppId && `vs ${club(q.oppId)}`, q.teamId && `for ${club(q.teamId)}`,
      q.venue === 'home' ? 'at home' : q.venue === 'away' ? 'on the road' : null, ...cutBits(q.side, q)].filter(Boolean).join(', ')
    const who = q.kind === 'matchup' ? `${name(q.batterId)} vs ${name(q.pitcherId)}` : name(q.playerId ?? q.batterId ?? q.pitcherId)
    // Against one pitcher, the batters' row names the pitcher last: "Most home runs off Kelsie Whitmore".
    const ranked = q.rank ? finderFields('hitting', 'season').find(f => f.key === q.rank!.field) : null
    const off = q.kind === 'against'
      ? `${ranked ? `${q.rank!.rate ? 'Highest' : 'Most'} ${/^[A-Z]{2}/.test(ranked.label) ? ranked.label : ranked.label.toLowerCase()}` : questionTitle(section, q)} off ${who}`
      : null
    // The stat said beside who and where ("Lee avg vs LHP") is named, as the line's figure the answer
    // leads with: the row read "Jaida Lee vs LHP" and dropped it (combination test, Dec 6, 2026).
    // A split's season line says its split as a ranking does ("with RISP").
    const stat = q.stat ? (finderFields(q.side, q.per).find(f => f.key === q.stat) ?? finderFields(q.side, 'season').find(f => f.key === q.stat))?.label : null
    const said = stat && (/^[A-Z]{2}/.test(stat) ? stat : stat.toLowerCase())
    const title = off ?? (q.kind === 'club' ? [who, said, where].filter(Boolean).join(' ')
      : said ? [who, said, ...situationWords(q.conditions), where].filter(Boolean).join(' ')
      : asked ? `${who}: ${asked}` : who)
    // The team already said in a team row's title is not said again under it.
    const bits = scopeBits(section, q.kind === 'club' ? { ...q, teamId: null, oppId: null, venue: 'any', ...finderCutsOf({}) } : q)
    return { key: `player-q-${href}`, title, subtitle: bits.join(' · '), href, matchup: q.kind === 'matchup', q }
  })
  // One player's question read at two grains, or on both sides: the grain, or the side and the grain.
  // The reading rides along with its players' names, for the box's chips (src/searchChips.ts).
  return distinctTitles(rows, r => [GRAIN_NOUN[r.q.per], `${sideWord(r.q.side)} ${GRAIN_NOUN[r.q.per]}`], (t, q) => `${t} (${q})`)
    .map(({ q, ...row }) => {
      const ids = [q.playerId, q.batterId, q.pitcherId].filter((x): x is string => !!x)
      return { ...row, reading: { ...q, names: Object.fromEntries(ids.map(id => [id, name(id)])) } }
    })
}

/** Every reading of `text` as a question for this section's Find board, best first. */
export function finderSuggestions(...args: Parameters<typeof finderSuggestionsFresh>): ReturnType<typeof finderSuggestionsFresh> { return cached(finderSuggestionsFresh, ...args) }
function finderSuggestionsFresh(section: FinderSection, text: string): FinderSuggestion[] {
  // "Batting 9th" is the lineup's 9th spot, not the 9th inning (src/league/lineupSpot.ts).
  if (parseLineupSpot(text)) return []
  const record = section === 'wpbl' ? inningRecord(text) : null
  let floorRank: boolean | null = null
  const ranksWithFloor = () => (floorRank ??= !!takeFloor(` ${text.toLowerCase()} `).floor && scopedRankSuggestions(section, text).length > 0)
  const parsed = section === 'mlb'
    ? parseFinderText(text, MLB_FINDER_CLUBS)
    : parseFinderText(record?.text ?? text, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS)
      .filter(p => !record || (p.per === 'inning' && p.conditions.length === 1))
  const rows = parsed
    // MLB has no play log to cut by the arm, and its Playoffs slice is the section's, not the link's.
    .filter(p => section === 'wpbl' || !(p.hand || p.post))
    // A stat with no number ("Hunters doubles") wants a team, a place or a year beside it. Alone,
    // "doubles" is a word to define and a board to rank, which the rows above answer, and a name
    // beside it ("Whitmore doubles") is the player question's (playerQuestionRows).
    .filter(p => !p.bare || (!p.ignored.length && !!(p.teamId || p.oppId || p.venue !== 'any' || p.season || hasFinderCut(p))))
    // A RANKING WITH A FLOOR ("highest avg 5+ pa") is the ranking's (`scopedRankSuggestions`). The
    // floor alone, with the ranked stat ignored, is a list of everyone past it nobody asked for.
    .filter(p => !p.ignored.length || !ranksWithFloor())
    .map(p => {
    const field = record ? finderFields(p.side, 'inning').find(f => f.key === p.conditions[0].field) : null
    const title = field ? `Most ${field.label.toLowerCase()} in an inning` : p.bare ? bareTitle(section, p) : questionTitle(section, p)
    // A team the title already names is not said again under it.
    const bits = scopeBits(section, p.bare ? { ...p, teamId: null, oppId: null } : p)
    // Said, not dropped: Find cannot ask about a named player, so "Whitmore 2 hr" is everyone's
    // two-homer games, and the row has to admit the name went unused.
    if (p.ignored.length) bits.push(`Ignored: ${p.ignored.join(' ')}`)
    const href = section === 'mlb' ? mlbFinderHref(p) : wpblFinderHref(p)
    return { key: `finder-${href}`, title, subtitle: bits.join(' · '), href, parsed: p }
  })
  return [...clubRecordRows(section, text), ...distinctTitles(dropPaTwins(rows), r => [whose(r.parsed), GRAIN_PHRASE[r.parsed.per]])]
}

/**
 * "Hunters home record", "Queens last 10", "Dodgers vs Mets": the team's games there, whose answer is
 * the record. MLB's Find has team games too, with whether each was won, so MLB asks
 * the same; until Dec 6, 2026 "dodgers at home" offered nothing there (combination test).
 */
function clubRecordRows(section: FinderSection, text: string): FinderSuggestion[] {
  const mlb = section === 'mlb'
  const r = parseClubRecord(text, sectionClubs(section))
  if (!r) return []
  const parsed: ParsedFinder = { side: 'hitting', per: 'club', conditions: [], teamId: r.teamId, oppId: r.oppId, venue: r.venue,
    ignored: [], season: r.season, ...finderCutsOf(r), ...((r as { post?: boolean }).post ? { post: true } : {}) }
  const name = mlb ? mlbClubById(Number(r.teamId))?.name ?? clubLabel(section, r.teamId) : WPBL_TEAMS[r.teamId]?.name ?? r.teamId
  const opp = r.oppId && (mlb ? clubLabel(section, r.oppId) : WPBL_TEAMS[r.oppId]?.name ?? r.oppId)
  const where = [opp && `vs ${opp}`, r.venue === 'home' ? 'at home' : r.venue === 'away' ? 'on the road' : null,
    ...cutBits('hitting', parsed)].filter(Boolean)
  const href = mlb ? mlbFinderHref(parsed) : wpblFinderHref(parsed)
  return [{ key: `finder-${href}`, title: `${name} record ${where.join(', ')}`.trim(), subtitle: ['Team games', r.season && String(r.season)].filter(Boolean).join(' · '), href, parsed }]
}

export interface LeaderSuggestion {
  key: string
  /** "Most home runs", "Lowest ERA". */
  title: string
  /** "Hitting · 2026", for Recent. */
  subtitle: string
  /** The two halves of it, which the palette lays out around the leader. */
  side: string
  span: string
  href: string
  parsed: ParsedLeader
  /** What the row's link ranks, in the stats table's terms, for the section to name the leader. */
  ask: LeaderAsk
}


/** A list of players past a figure ("Hunters players over .300"): its row, and what the section
 *  answers it from, the board's column and the team. WPBL's alone: its board filters a team. */
export interface ListSuggestion {
  key: string
  title: string
  subtitle: string
  href: string
  ask: { side: FinderSide; sort: string; op: ListAsk['op']; value: string; teamId: string | null; noun: string; season: number | null }
}

const LIST_SYMBOL: Record<ListAsk['op'], string> = { gt: '>', gte: '≥', lt: '<', lte: '≤' }

/** "Hunters players over .300": the board for the team sorted on the stat, the passing rows first. */
export function listSuggestions(...args: Parameters<typeof listSuggestionsFresh>): ReturnType<typeof listSuggestionsFresh> { return cached(listSuggestionsFresh, ...args) }
function listSuggestionsFresh(section: FinderSection, text: string): ListSuggestion[] {
  if (section !== 'wpbl') return []
  const p = parseListAsk(text, WPBL_FINDER_CLUBS)
  const sort = p ? boardColumn(section, p.side, p.field) : null
  if (!p || !sort) return []
  const params = new URLSearchParams({ board: 'players', side: p.side, sort, dir: p.op === 'lt' || p.op === 'lte' ? 'asc' : 'desc' })
  if (p.teamId) params.set('team', p.teamId.toLowerCase())
  if (p.season) params.set('season', String(p.season))
  const href = `/wpbl/stats?${params}`
  const label = rankField(p.field, p.side)?.label ?? finderFields(p.side, 'season').find(f => f.key === p.field)?.unit ?? p.field
  const who = `${p.teamId ? `${WPBL_TEAMS[p.teamId]?.name ?? p.teamId} ` : ''}${p.noun}`
  return [{
    key: `list-${href}-${p.op}-${p.value}`,
    title: `${who.charAt(0).toUpperCase()}${who.slice(1)}, ${label} ${LIST_SYMBOL[p.op]} ${p.value}`,
    subtitle: [p.side === 'pitching' ? 'Pitching stats' : 'Hitting stats', p.season ? String(p.season) : 'This season'].join(' · '),
    href, ask: { side: p.side, sort, op: p.op, value: p.value, teamId: p.teamId, noun: p.noun, season: p.season },
  }]
}

/** WPBL's columns the stats table fills from the play log, which it never reads over every season:
 *  wOBA, wRC+ and FIP need one season's run values, and the batted-ball shares RetroWPBL's plays. */
const PLAY_LOG_COLUMNS = new Set(['woba', 'wrcPlus', 'fip', ...BATTED_SHARES.split(' ')])

/** Whether WPBL's "All seasons" table can rank this column (a hitting or pitching one). */
export function wpblCareerRankable(sort: string): boolean {
  return !PLAY_LOG_COLUMNS.has(sort)
}


/**
 * What MLB's all-time board can rank honestly, by finder field and the order asked for. That board
 * is not every player who ever played: it is the union of StatsAPI's top 100 on each of a fixed set
 * of career sorts (`CAREER_SORTS` in mlb/api.ts), so sorting it on anything else, or the other way
 * on a counting stat, ranks a hundred-odd players picked for some other reason. "Fewest home runs
 * all time" would come out as the fewest among the home run leaders. Pinned against CAREER_SORTS in
 * leaderSearch.test.ts, since the two lists must not drift apart.
 */
export const MLB_CAREER_RANKABLE: Record<FinderSide, Record<string, { stat: string; orders: ('asc' | 'desc')[] }>> = {
  hitting: {
    h: { stat: 'hits', orders: ['desc'] }, hr: { stat: 'homeRuns', orders: ['desc'] },
    rbi: { stat: 'rbi', orders: ['desc'] }, '2b': { stat: 'doubles', orders: ['desc'] },
    '3b': { stat: 'triples', orders: ['desc'] }, sb: { stat: 'stolenBases', orders: ['desc'] },
    bb: { stat: 'baseOnBalls', orders: ['desc'] }, so: { stat: 'strikeOuts', orders: ['desc'] },
    avg: { stat: 'avg', orders: ['desc', 'asc'] }, obp: { stat: 'obp', orders: ['desc', 'asc'] },
    slg: { stat: 'slg', orders: ['desc', 'asc'] }, ops: { stat: 'ops', orders: ['desc', 'asc'] },
  },
  pitching: {
    w: { stat: 'wins', orders: ['desc'] }, ip: { stat: 'inningsPitched', orders: ['desc'] },
    so: { stat: 'strikeOuts', orders: ['desc'] }, sv: { stat: 'saves', orders: ['desc'] },
    era: { stat: 'era', orders: ['asc', 'desc'] }, whip: { stat: 'whip', orders: ['asc', 'desc'] },
  },
}

export interface LeaderOptions {
  /** How many seasons the section has on record (the search bridge's `seasonCount`). */
  seasonCount?: number | null
}


/** A ranking typed as words, as rows linking to the section's stats table sorted on that stat. */
/** The stats table a ranking opens, or null where the section has no honest board for it. */
export function leaderHref(section: FinderSection, p: ParsedLeader, opts: LeaderOptions = {}): string | null {
  const sort = boardColumn(section, p.side, p.field)
  if (!sort) return null
  // MLB's tables read no postseason slice off the address, so a playoff ranking there is no row.
  if (p.post && section === 'mlb') return null
  if (p.career && section === 'mlb') {
    const order = p.dir ?? (rankLowerBetter(p.side, p.field) ? 'asc' : 'desc')
    if (p.side === 'overall' || !MLB_CAREER_RANKABLE[p.side][p.field]?.orders.includes(order)) return null
    return mlbUrlFor({ view: 'stats', lb: p.side as FinderSide, sort, dir: p.dir, allTime: true }, CURRENT_SEASON)
  }
  if (p.career) {
    if (!opts.seasonCount) return null
    const params = new URLSearchParams({ board: 'players', side: p.side, sort })
    if (p.dir) params.set('dir', p.dir)
    // FROM THE SECOND SEASON, THE TABLE'S "ALL SEASONS" (`season=all`), which sums the box-score lines
    // and so has no Overall board and dashes every column it fills from the play log (StatsView's
    // `boardTakesAll` and `needPlays`). Those offer no row, rather than a figure the board it opens
    // shows as a dash. With one season the season's own table is the whole history.
    if (opts.seasonCount > 1) {
      if (p.side === 'overall' || !wpblCareerRankable(sort)) return null
      params.set('season', 'all')
    }
    if (p.post) params.set('games', 'post')
    return `/wpbl/stats?${params}`
  }
  if (section === 'mlb') return mlbUrlFor({ view: 'stats', lb: p.side as FinderSide, sort, dir: p.dir, season: p.season }, CURRENT_SEASON)
  const params = new URLSearchParams({ board: 'players', side: p.side, sort })
  if (p.dir) params.set('dir', p.dir)
  if (p.season) params.set('season', String(p.season))
  if (p.post) params.set('games', 'post')
  return `/wpbl/stats?${params}`
}

export function leaderSuggestions(...args: Parameters<typeof leaderSuggestionsFresh>): ReturnType<typeof leaderSuggestionsFresh> { return cached(leaderSuggestionsFresh, ...args) }
function leaderSuggestionsFresh(section: FinderSection, text: string, opts: LeaderOptions = {}): LeaderSuggestion[] {
  const rows = parseLeaderText(text).flatMap(p => {
    const sort = boardColumn(section, p.side, p.field)
    const href = leaderHref(section, p, opts)
    if (!href || !sort) return []
    // The year by number wherever the shell knows it: MLB's is the calendar's, and WPBL's arrives
    // with the leader (LeaderPeek.season), which is the newest season with a final.
    const span = p.career ? (section === 'mlb' || (opts.seasonCount ?? 0) > 1 ? 'All time' : 'All time, one season so far')
      : `${p.season ?? (section === 'mlb' ? CURRENT_SEASON : 'This season')}${p.post ? ' playoffs' : ''}`
    const sideLabel = p.side === 'pitching' ? 'Pitching' : p.side === 'overall' ? 'Overall' : 'Hitting'
    const subtitle = [sideLabel, span].join(' · ')
    const ask = { side: p.side, sort, dir: p.dir, season: p.season, career: p.career, ...(p.post ? { post: true } : {}) }
    return [{ key: `leader-${href}`, title: leaderTitle(p), subtitle, side: sideLabel, span, href, parsed: p, ask }]
  })
  // "most strikeouts" ranks the pitchers and the batters: "Most strikeouts by a pitcher", "by a batter".
  return distinctTitles([...rows, ...teamLeaderRows(section, text, opts)],
    r => [r.parsed.side === 'pitching' ? 'by a pitcher' : r.parsed.side === 'hitting' ? 'by a batter' : ''])
}

/** "Who leads the Hunters in hr", "Heights ERA leader", "Queens top hitter": the players board cut to
 *  one team (`team=`, as the lists read it) and sorted on the stat. WPBL's alone: MLB's board has no
 *  team in its address. */
function teamLeaderRows(section: FinderSection, text: string, opts: LeaderOptions): LeaderSuggestion[] {
  if (section !== 'wpbl') return []
  return parseTeamLeaderText(text, WPBL_FINDER_CLUBS).flatMap(({ leader: p, teamId }) => {
    const sort = boardColumn(section, p.side, p.field)
    const base = leaderHref(section, p, opts)
    if (!base || !sort) return []
    const url = new URL(base, 'https://x')
    url.searchParams.set('team', teamId.toLowerCase())
    const href = `${url.pathname}?${url.searchParams}`
    const span = `${p.season ?? 'This season'}${p.post ? ' playoffs' : ''}`
    const sideLabel = p.side === 'pitching' ? 'Pitching' : p.side === 'overall' ? 'Overall' : 'Hitting'
    const ask = { side: p.side, sort, dir: p.dir, season: p.season, career: p.career, teamId, ...(p.post ? { post: true } : {}) }
    return [{ key: `leader-${href}`, title: `${leaderTitle(p)}, ${clubFullName(section, teamId) ?? teamId}`, subtitle: [sideLabel, span].join(' · '), side: sideLabel, span, href, parsed: p, ask }]
  })
}

export interface TeamRankSuggestion {
  key: string
  /** "Lowest ERA by a team", or "San Francisco Firebells team ERA" when a team was named. */
  title: string
  subtitle: string
  href: string
}

// MLB's Teams board has the plain columns only (SeasonGridView takes HITTING_STAT_DEFS and
// PITCHING_STAT_DEFS), so an advanced figure there would open the board on its default sort while
// the row promised another: no row instead. WPBL's builds from the same columns as its players.
const MLB_TEAM_SORTS: Record<FinderSide, Set<string>> = {
  hitting: new Set(HITTING_STAT_DEFS.map(d => d.key)),
  pitching: new Set(PITCHING_STAT_DEFS.map(d => d.key)),
}

function clubFullName(section: FinderSection, id: string): string | null {
  if (section === 'mlb') return mlbClubById(Number(id))?.name ?? null
  const t = WPBL_TEAMS[id]
  return t ? `${t.city} ${t.name}` : null
}

/** "SF team ERA", "most runs by a team": the section's team stats board, sorted on the stat. */
// RUNNERS LEFT ON BASE ARE A TEAM'S. The feed fills a game's `home_lob` and `away_lob` and leaves
// each player's `lob` empty (StatsView's team-only LOB column), so "lob", "stranded" and "most
// stranded runners", which found nothing until Dec 1, 2026 (search scorecard), rank the teams. A
// pitcher's strand rate keeps its own words (LOB%, "strand rate").
const LOB_WORDS = /^(?:(?:most|fewest|least|highest|lowest)\s+)?(?:lob|stranded(?:\s+runners)?|runners\s+(?:stranded|left\s+on(?:\s+base)?)|left\s+on\s+base|men\s+left\s+on(?:\s+base)?)(?:\s+by\s+(?:a\s+)?teams?)?$/

function teamLobRow(section: FinderSection, text: string): TeamRankSuggestion | null {
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim()
  if (section !== 'wpbl' || !LOB_WORDS.test(t)) return null
  const fewest = /^(?:fewest|least|lowest) /.test(t)
  const params = new URLSearchParams({ board: 'teams', side: 'hitting', sort: 'lob', dir: fewest ? 'asc' : 'desc' })
  const href = `/wpbl/stats?${params}`
  return { key: `team-rank-${href}-`, title: `${fewest ? 'Fewest' : 'Most'} runners left on base by a team`, subtitle: 'Team stats · Hitting · This season', href }
}

export function teamRankSuggestions(...args: Parameters<typeof teamRankSuggestionsFresh>): ReturnType<typeof teamRankSuggestionsFresh> { return cached(teamRankSuggestionsFresh, ...args) }
function teamRankSuggestionsFresh(section: FinderSection, text: string): TeamRankSuggestion[] {
  const lob = teamLobRow(section, text)
  if (lob) return [lob]
  const rows = parseTeamRankText(text, sectionClubs(section)).flatMap(({ leader: p, clubIds, pair }) => {
    const side = p.side as FinderSide
    const sort = boardColumn(section, side, p.field)
    if (!sort || (section === 'mlb' && !MLB_TEAM_SORTS[side].has(sort))) return []
    let href: string
    if (section === 'mlb') {
      href = mlbUrlFor({ view: 'teamStats', lb: side, sort, dir: p.dir, season: p.season }, CURRENT_SEASON)
    } else {
      const params = new URLSearchParams({ board: 'teams', side, sort })
      if (p.dir) params.set('dir', p.dir)
      if (p.season) params.set('season', String(p.season))
      href = `/wpbl/stats?${params}`
    }
    const span = String(p.season ?? (section === 'mlb' ? CURRENT_SEASON : 'This season'))
    const subtitle = ['Team stats', side === 'pitching' ? 'Pitching' : 'Hitting', span].join(' · ')
    const club = clubIds.length === 1 ? clubFullName(section, clubIds[0]) : null
    const ranked = leaderTitle(p)
    // "Lowest ERA" names the ranking; with a team named, the stat alone is the question.
    const stat = ranked.replace(/^(Most|Fewest|Highest|Lowest) /, '')
    // Two teams compared: the board ranks all of them, with the two asked about in it.
    const both = pair ? clubIds.map(id => clubFullName(section, id) ?? id) : null
    const title = both ? `${both[0]} or ${both[1]}: ${stat}` : club ? `${club} team ${stat}` : `${ranked} by a team`
    return [{ key: `team-rank-${href}-${both ? both.join('-') : club ?? ''}`, title, subtitle, href, side }]
  })
  return distinctTitles(rows, r => [r.side === 'pitching' ? 'pitching' : 'hitting'], (t, q) => `${t} (${q})`)
    .map(({ side: _side, ...row }) => row)
}

/** "best catcher", "most hr by a shortstop", "top relievers": the players board, narrowed to the
 *  position or role (`pos=`, src/league/positionFilter.ts) and sorted on the stat when one was
 *  named. The same shape as a ranking row, so the palette draws it as one. */
// FIELDING PERCENTAGE, RANKED. The rankings read the hitting, pitching and Overall tables, and
// fielding is a side of its own on WPBL's Players board, so "highest fielding percentage" offered
// only the glossary's definition (search scorecard, Dec 1, 2026). The other fielding counts already
// answer as records ("most errors", "most putouts").
const FPCT_WORDS = /(?<![a-z])(?:fielding\s+(?:percentage|pct|average|%)|fpct|fld%)(?![a-z])/
const FPCT_LOW = /(?<![a-z])(?:lowest|worst|fewest|bottom)(?![a-z])/

/** "highest fielding percentage", "fpct leaders", "worst fpct": WPBL's fielding table on FPCT. */
function fieldingRankRow(section: FinderSection, text: string): Omit<LeaderSuggestion, 'parsed' | 'ask' | 'side' | 'span'> | null {
  const t = text.toLowerCase()
  if (section !== 'wpbl' || !FPCT_WORDS.test(t)) return null
  // A name or a position beside it is another question: the player's row, or a position's ranking.
  const rest = t.replace(FPCT_WORDS, ' ').replace(/(?<![a-z])(?:highest|best|top|lowest|worst|fewest|bottom|leaders?|league|wpbl|the|who|has|is|in|rank(?:ing|ings)?|by|players?)(?![a-z])/g, ' ').trim()
  if (rest) return null
  const low = FPCT_LOW.test(t)
  const params = new URLSearchParams({ board: 'players', side: 'fielding', sort: 'fpct', dir: low ? 'asc' : 'desc' })
  const href = `/wpbl/stats?${params}`
  return { key: `fld-rank-${href}`, title: `${low ? 'Lowest' : 'Highest'} fielding percentage`, subtitle: 'Fielding · This season', href }
}

export function positionRankSuggestions(...args: Parameters<typeof positionRankSuggestionsFresh>): ReturnType<typeof positionRankSuggestionsFresh> { return cached(positionRankSuggestionsFresh, ...args) }
function positionRankSuggestionsFresh(section: FinderSection, text: string): Omit<LeaderSuggestion, 'parsed' | 'ask' | 'side' | 'span'>[] {
  const fpct = fieldingRankRow(section, text)
  if (fpct) return [fpct]
  return parsePositionRank(text).flatMap(({ pos, leader: p }) => {
    const def = positionFilterDef(pos)
    const side = def.side
    const sort = p ? boardColumn(section, side, p.field) : null
    if (p && !sort) return []
    let href: string
    if (section === 'mlb') {
      href = mlbUrlFor({ view: 'stats', lb: side, sort, dir: p?.dir ?? null, season: p?.season ?? null, who: pos }, CURRENT_SEASON)
    } else {
      const params = new URLSearchParams({ board: 'players', side })
      if (sort) params.set('sort', sort)
      if (p?.dir) params.set('dir', p.dir)
      if (p?.season) params.set('season', String(p.season))
      params.set('pos', pos)
      href = `/wpbl/stats?${params}`
    }
    const who = def.plural.toLowerCase()
    const title = p ? `${leaderTitle(p)} among ${who}` : `Best ${who}`
    const span = String(p?.season ?? (section === 'mlb' ? CURRENT_SEASON : 'This season'))
    const subtitle = [side === 'pitching' ? 'Pitching stats' : 'Hitting stats', span, `${def.label} only`].join(' · ')
    return [{ key: `pos-rank-${href}`, title, subtitle, href }]
  })
}

export interface RecordSuggestion {
  key: string
  /** "Most home runs in a game", "Longest scoreless outing". */
  title: string
  subtitle: string
  href: string
  /** The Bests card to scroll to (lib/sectionScroll.ts), `best-<board key>`. Absent on a record the
   *  Find board answers, which has no card. */
  scrollTo?: string
}

// The finder's fields as the Bests boards key them (league/bests.ts, shared by both sections). Only
// the measures a board exists for: a record nobody keeps (batter strikeouts, walks) offers no row.
const BEST_BOARDS: Record<FinderSide, Record<string, { key: string; label: string }>> = {
  hitting: {
    tb: { key: 'tb', label: 'Most total bases in a game' }, rbi: { key: 'rbi', label: 'Most RBI in a game' },
    h: { key: 'h', label: 'Most hits in a game' }, hr: { key: 'hr', label: 'Most home runs in a game' },
    ob: { key: 'ob', label: 'Most times on base in a game' }, sb: { key: 'sb', label: 'Most stolen bases in a game' },
  },
  pitching: {
    so: { key: 'so', label: 'Most strikeouts in a game' }, ip: { key: 'outs', label: 'Longest outing' },
    outs: { key: 'outs', label: 'Longest outing' }, scoreless: { key: 'scoreless', label: 'Longest scoreless outing' },
    pitches: { key: 'pitches', label: 'Most pitches in a game' },
  },
}

/**
 * "most hr in a game", "longest scoreless outing", "most walks in a game", "most strikeouts in an
 * inning vs Boston": a record. The Bests board at that record's card where one keeps it and nothing
 * narrows it; otherwise the Find board at that grain, asking for at least one and ranked highest
 * first, so the record is its first row. Before the Find half, a record no card keeps ("most walks
 * in a game") offered nothing at all (Nov 10, 2026 probe).
 */
/** The fields that are 0 or 1 in any one game, so a one-game record of them is everyone tied at 1. */
const ONCE_A_GAME: ReadonlySet<string> = new Set(['g', 'gs', 'gp', 'gf', 'cg', 'sho', 'w', 'l', 'sv', 'hld', 'bs', 'qs'])

export function recordSuggestions(...args: Parameters<typeof recordSuggestionsFresh>): ReturnType<typeof recordSuggestionsFresh> { return cached(recordSuggestionsFresh, ...args) }
function recordSuggestionsFresh(section: FinderSection, text: string): RecordSuggestion[] {
  // A stat typed bare is the season's most only when Find has no reading of its own.
  if (bareStatText(text) && finderSuggestions(section, text).length) return []
  const seen = new Set<string>()
  const bestsRow = (s: FinderSide, board: { key: string; label: string }): RecordSuggestion[] => {
    if (seen.has(board.key)) return []
    seen.add(board.key)
    const href = section === 'mlb'
      ? mlbUrlFor({ view: 'bests', lb: s }, CURRENT_SEASON)
      : `/wpbl/stats?${new URLSearchParams({ board: 'bests', side: s })}`
    return [{
      key: `record-${href}-${board.key}`, title: board.label,
      subtitle: `Bests · the single-game record, ${s === 'pitching' ? 'pitching' : 'hitting'}`,
      href, scrollTo: `best-${board.key}`,
    }]
  }
  // The outing records, which are the Bests board's own measures and no Find field.
  const outings = parseRecordText(text).flatMap(({ side, field }) => {
    const board = BEST_BOARDS[side as FinderSide][field]
    return board && (field === 'outs' || field === 'scoreless') ? bestsRow(side as FinderSide, board) : []
  })
  // "Most X in an inning" said bare is already the Find reading's (inningRecord), which also knows
  // "biggest innings"; this takes the inning records that reading cannot, with a team or a year.
  const innings = section === 'wpbl' && !inningRecord(text)
  // A SEASON is the stats tables' to rank. Find answers only the counts they have no column for
  // ("most singles", "most errors", "most baserunners allowed"), and only when no ranking row does.
  const seasons = !leaderSuggestions(section, text).length && !scopedRankSuggestions(section, text).length
  const all = parseRecordQuestion(text, sectionClubs(section), { season: seasons, plays: section === 'wpbl' })
    .filter(r => r.per !== 'inning' || innings)
    // MLB stores no fielding lines, so its Find has no Fielding side.
    .filter(r => r.side !== 'fielding' || section === 'wpbl')
    // MLB's Find and Bests are one season at a time, so a record ever is no row there.
    .filter(r => !r.every || section === 'wpbl')
    // A game counts once in a game: "most games started" offered "in a game, Record 1 · 60 tied".
    .filter(r => r.per !== 'game' || !ONCE_A_GAME.has(r.field))
  // MLB answers a record with its Bests card alone, one side's: the other side of a game is WPBL's.
  const read = section === 'mlb' ? all.filter(r => r.side === all[0]?.side) : all
  const found: (RecordSuggestion & { who?: string })[] = [...outings, ...read.flatMap(r => {
    // FIND BEFORE BESTS. A record asked for is a night, and the Find reading answers in the row
    // ("Record 3 · Kelsie Whitmore, Aug 3") and opens that night's box score when one game holds it
    // (finderAnswerRow), where the Bests card was one more page to read before the game. Bests keeps
    // the measures Find has no field for, and MLB keeps it whole: its search has no Find answers.
    const field = finderFields(r.side, r.per).find(f => f.key === r.field)
    const board = r.per === 'game' && r.side !== 'fielding' ? BEST_BOARDS[r.side][r.field] : undefined
    const bests = board && r.side !== 'fielding' && !r.teamId && !r.oppId && r.venue === 'any' && r.season == null
    if (bests && (!field || section === 'mlb')) return bestsRow(r.side as FinderSide, board)
    if (!field) return []
    const parsed = recordFinder(r)
    // Every season on Find (`season=all`), each game or season still its own row. With one season on
    // record the board shows that season, which is the whole history.
    const href = section === 'mlb' ? mlbFinderHref({ ...parsed, side: r.side === 'pitching' ? 'pitching' : 'hitting' })
      : wpblFinderHref({ ...parsed, season: r.every ? 'all' : parsed.season })
    if (seen.has(href)) return []
    seen.add(href)
    const where = [r.teamId && `for ${clubLabel(section, r.teamId)}`, r.oppId && `vs ${clubLabel(section, r.oppId)}`,
      r.venue === 'home' ? 'at home' : r.venue === 'away' ? 'on the road' : null, r.season && String(r.season), r.every && 'ever'].filter(Boolean)
    const club = r.per === 'club' || (r.per === 'inning' && (r.side === 'hitting' || !!r.byClub))
    return [{
      who: whose(r),
      key: `record-${href}`,
      // The record book's own name for it where Bests keeps one ("Most RBI in a game", "Longest outing").
      title: bests ? `${board!.label}${r.every ? ' ever' : ''}` : [`Most ${field.label.toLowerCase()}${r.per === 'season' ? (r.every ? ' in a season' : '') : ` in ${r.per === 'inning' ? 'an inning' : 'a game'}`}${r.per === 'club' || r.byClub ? ' by a team' : ''}`, ...where].join(' '),
      subtitle: `Find · ${r.side === 'pitching' ? 'Pitching' : r.side === 'fielding' ? 'Fielding' : club ? 'Teams' : 'Hitting'}, ${r.per === 'inning' ? 'single innings' : r.per === 'season' ? 'season totals' : r.per === 'club' ? 'team games' : 'single games'}`,
      href,
    }]
  })]
  // "most strikeouts in an inning": a pitcher's inning and a team's half at the plate, told apart.
  // The side goes beside the grain, before a team or a year: "Most ground balls in a game by a pitcher
  // 2026", not "... 2026 by a pitcher".
  return distinctTitles(found, r => [r.who ?? ''], (t, q) => {
    if (t.includes(q)) return t
    const grain = t.match(/ in (?:a game|an inning|a season)/)
    return grain ? t.replace(grain[0], `${grain[0]} ${q}`) : `${t} ${q}`
  })
    .map(({ who: _who, ...row }) => row)
}

const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

const COUNT_SPLIT_WORDS: Record<string, string> = {
  ahead: 'ahead in the count', even: 'in even counts', behind: 'behind in the count', after10: 'after 1-0', after01: 'after 0-1',
  afterbb: 'after a walk', afterhr: 'after a home run', afterh: 'after a hit',
}

/** A situation as a ranking's title says it: "with RISP", "with 2 outs", "on 0-2", "in the 9th". */
function situationWords(situation: FinderCondition[]): string[] {
  const eq = (f: string) => situation.find(c => c.field === f && c.op === 'eq')
  const balls = eq('balls'), strikes = eq('scount')
  const out: string[] = []
  if (balls && strikes) out.push(balls.value + strikes.value === 0 ? 'on the first pitch' : `on ${balls.value}-${strikes.value}`)
  for (const c of situation) {
    if ((c === balls || c === strikes) && balls && strikes) continue
    if (c.field === 'risp' && c.op === 'eq') out.push(c.value ? 'with RISP' : 'with nobody in scoring position')
    else if (c.field === 'paouts' && c.op === 'eq') out.push(c.value === 0 ? 'with no outs' : `with ${c.value} out${c.value === 1 ? '' : 's'}`)
    else if (c.field === 'on' && c.op === 'eq') out.push(c.value === 3 ? 'with the bases loaded' : c.value === 0 ? 'with the bases empty' : `with ${c.value} on`)
    else if (c.field === 'on' && c.op === 'gte' && c.value === 1) out.push('with runners on')
    else if (c.field in COUNT_SPLIT_WORDS && c.op === 'eq' && c.value === 1) out.push(COUNT_SPLIT_WORDS[c.field])
    else if (c.field === 'tto') out.push(`the ${ORD(c.value)} time through${c.op === 'gte' && c.value > 1 ? ' or later' : c.op === 'lte' ? ' or earlier' : ''}`)
    else if (c.field === 'inn') out.push(c.op === 'eq' ? `in the ${ORD(c.value)}` : c.op === 'gte' ? `in the ${ORD(c.value)} or later` : `through the ${ORD(c.value)}`)
    else out.push(describeFinderConditions('hitting', { conditions: [c], per: 'season' })[0]?.text.toLowerCase() ?? '')
  }
  return out.filter(Boolean)
}

/**
 * "hr vs boston", "hits against the hunters", "strikeouts at home": who has the most against one team
 * or at one place, as the Find board's season grain asking for at least one, ranked highest first.
 * Beside the team-total row the same words also read as ("Boston Hunters team home runs"), since
 * either could be meant.
 */
export function scopedRankSuggestions(...args: Parameters<typeof scopedRankSuggestionsFresh>): ReturnType<typeof scopedRankSuggestionsFresh> { return cached(scopedRankSuggestionsFresh, ...args) }
function scopedRankSuggestionsFresh(section: FinderSection, text: string): RecordSuggestion[] {
  const rows = parseScopedRank(text, sectionClubs(section), section === 'wpbl' ? WPBL_FINDER_OPTS : {}).flatMap(r => {
    const field = finderFields(r.side, 'season', true, !!r.byClub).find(f => f.key === r.field)
    const parsed = scopedRankFinder(r)
    if (!field || !parsed) return []
    // MLB has no play log to cut by the arm or sum a team's season from.
    if (section === 'mlb' && (r.hand || r.byClub)) return []
    const situation = r.situation ?? []
    const href = section === 'mlb' ? mlbFinderHref(parsed) : wpblFinderHref(parsed)
    const where = [...situationWords(situation), r.oppId && `vs ${clubLabel(section, r.oppId)}`, r.teamId && `for ${clubLabel(section, r.teamId)}`,
      r.venue === 'home' ? 'at home' : r.venue === 'away' ? 'on the road' : null, ...cutBits(r.side, { ...r, per: 'season' }, true),
      r.season && String(r.season), r.byClub && !r.teamId && 'by a team'].filter(Boolean)
    // A typed floor closes the title, as a stat table's footnote would: "Highest batting average, 5+ PA".
    const floor = r.floor && r.bar ? `, ${floorLabel(r.bar)}` : ''
    const lead = parsed.rank!.lead
    // NO STAT WAS SAID ("Hunters vs LHP"): the question is the team in the cut, at two grains, so the
    // title is the words typed, and "hitters" for the team's players.
    if (r.bare && r.teamId) {
      const cut = where.filter(w => w !== `for ${clubLabel(section, r.teamId!)}`)
      return [{
        key: `scoped-${href}`, title: `${clubFullName(section, r.teamId) ?? clubLabel(section, r.teamId)}${r.byClub ? '' : ' hitters'} ${cut.join(' ')}`,
        subtitle: `Find · ${r.byClub ? 'Teams' : 'Hitting'}, season totals`, href,
      }]
    }
    // "Highest batting average", "Highest OPS": an initialism keeps its capitals.
    const stat = /^[A-Z]{2}/.test(field.label) ? field.label : field.label.toLowerCase()
    // ONE TEAM'S STAFF ("Hunters era vs lefties") is one row, its own figure, so it is said the way a
    // pitcher's is ("Alli Schroder ERA vs left-handed batters") rather than ranked.
    if (r.side === 'pitching' && r.byClub && r.teamId) {
      const cut = where.filter(w => w !== `for ${clubLabel(section, r.teamId!)}`)
      return [{
        key: `scoped-${href}`, title: [`${clubFullName(section, r.teamId) ?? clubLabel(section, r.teamId)} ${stat}`, ...cut].join(' '),
        subtitle: 'Find · Teams, season totals', href,
      }]
    }
    return [{
      key: `scoped-${href}`, title: [`${lead} ${stat}`, ...where].join(' ') + floor,
      subtitle: `Find · ${r.byClub ? 'Teams' : r.side === 'pitching' ? 'Pitching' : 'Hitting'}, season totals`, href,
    }]
  })
  return [...rows, ...paRankSuggestions(section, text).filter(p => !rows.some(r => r.href === p.href))]
}

/** "5+ PA", "20+ IP" (innings are stored as outs), "10+ G". */
export function floorLabel(bar: { field: string; value: number }): string {
  return bar.field === 'ip' ? `${Math.floor(bar.value / 3)}+ IP` : `${bar.value}+ ${bar.field.toUpperCase()}`
}

/**
 * "most grand slams", "most walk-off hits", "two out rbi leaders": who has the most of a kind of plate
 * appearance, as the hitters' season summed from those trips (`paRankFinder`). Titled by the kind's
 * own name where it has one ("Most grand slams"), else by the stat and where the trips began. WPBL
 * only, since MLB has no play log.
 */
function paRankSuggestions(section: FinderSection, text: string): RecordSuggestion[] {
  if (section !== 'wpbl' || !asksForMost(text)) return []
  return parseFinderText(text, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS).flatMap(p => {
    const parsed = paRankFinder(p)
    // The ranking word itself is the one word the plain reading may leave ("two out rbi leaders").
    if (!parsed || !p.ignored.every(w => /^(?:most|leaders?|leading|top)$/.test(w))) return []
    const field = finderFields('hitting', 'season').find(f => f.key === parsed.rank!.field)
    if (!field) return []
    const named = namedQuestions(section).get(signature(p))
    const where = [p.oppId && `vs ${clubLabel(section, p.oppId)}`, p.teamId && `for ${clubLabel(section, p.teamId)}`,
      p.venue === 'home' ? 'at home' : p.venue === 'away' ? 'on the road' : null, p.season && String(p.season)].filter(Boolean)
    const what = named
      ? named.charAt(0).toLowerCase() + named.slice(1)
      : [field.label.toLowerCase(), ...situationWords(parsed.conditions.slice(1))].join(' ')
    const href = wpblFinderHref(parsed)
    return [{ key: `scoped-${href}`, title: [`Most ${what}`, ...where].join(' '), subtitle: 'Find · Hitting, season totals', href }]
  })
}

/** A ranking row's leader in words: "Kelsie Whitmore leads with 9", "Kelsie Whitmore and 1 more lead
 *  with 9", or "4 tied at 9" once the lead is shared by more than two and one name would mislead. */
export function peekText(p: LeaderPeek): string {
  if (p.others >= 2) return `${p.others + 1} tied at ${p.value}`
  return p.others ? `${p.name} and 1 more lead with ${p.value}` : `${p.name} leads with ${p.value}`
}

export interface ClubPageSuggestion {
  key: string
  /** "Los Angeles Dodgers roster". */
  title: string
  href: string
  /** The part of the page to scroll to once it opens (lib/sectionScroll.ts), or null for a page
   *  that is the answer whole. */
  scrollTo: ClubPagePart | null
}

const PART_LABEL: Record<ClubPagePart, string> = {
  roster: 'roster', schedule: 'schedule', stats: 'team stats', leaders: 'team leaders', standings: 'standings',
}

/** "SF schedule", "Dodgers roster": the team's page, opened at that part of it. */
export function clubPageSuggestions(...args: Parameters<typeof clubPageSuggestionsFresh>): ReturnType<typeof clubPageSuggestionsFresh> { return cached(clubPageSuggestionsFresh, ...args) }
function clubPageSuggestionsFresh(section: FinderSection, text: string): ClubPageSuggestion[] {
  const clubs = section === 'mlb' ? MLB_FINDER_CLUBS : WPBL_FINDER_CLUBS
  return parseClubPage(text, clubs).flatMap<ClubPageSuggestion>(({ clubId, part }) => {
    if (section === 'mlb') {
      const club = mlbClubById(Number(clubId))
      if (!club) return []
      // MLB's team page has leaders and its division but no team-stats card, so "stats" is the
      // leaders, the nearest thing on it.
      const to: ClubPagePart = part === 'stats' ? 'leaders' : part
      const label = to === 'standings' ? 'division standings' : PART_LABEL[to]
      return [{ key: `club-${clubId}-${to}`, title: `${club.name} ${label}`, href: mlbTeamPath(club.id), scrollTo: to }]
    }
    const team = WPBL_TEAMS[clubId]
    if (!team) return []
    const name = `${team.city} ${team.name}`
    // A WPBL team's page has no standings of its own: four teams are one table, on its own tab.
    if (part === 'standings') return [{ key: `club-${clubId}-standings`, title: 'WPBL standings', href: '/wpbl/standings', scrollTo: null }]
    return [{
      key: `club-${clubId}-${part}`, title: `${name} ${PART_LABEL[part]}`,
      href: wpblTeamPath(team, Object.values(WPBL_TEAMS)), scrollTo: part,
    }]
  })
}

/** The teams each section's questions can name, for the shell's own readers. */
export const sectionClubs = (section: FinderSection) => section === 'mlb' ? MLB_FINDER_CLUBS : WPBL_FINDER_CLUBS

/**
 * "Firebells vs Hunters" with no day: the pairing's season-series page, every meeting and the
 * leaders in them. WPBL only: MLB's series pages are the postseason bracket's slots, and a
 * regular-season pairing has no page there, so its two teams get their latest and next game instead.
 */
export function matchupSuggestions(section: FinderSection, text: string): { key: string; title: string; href: string }[] {
  if (section !== 'wpbl') return []
  const teams = Object.values(WPBL_TEAMS)
  const out: { key: string; title: string; href: string }[] = []
  // One team and "season series" is its series with each of the others: "hunters season series" missed
  // (Dec 6, 2026 probe), since the game reader needs a second team.
  const one = text.toLowerCase().trim().match(/^(.+?)\s+(?:season\s+)?series(?:\s+records?)?$|^(?:season\s+)?series\s+(?:records?\s+)?(?:for\s+)?(?:the\s+)?(.+)$/)
  const solo = one ? WPBL_FINDER_CLUBS.find(c => c.names.some(n => n.toLowerCase() === (one[1] ?? one[2]).replace(/^the\s+/, '').trim())) : undefined
  if (solo) {
    const ta = WPBL_TEAMS[solo.id]
    for (const tb of teams) {
      if (!ta || tb.id === ta.id) continue
      const href = wpblSeriesPath(ta, tb, teams)
      out.push({ key: `matchup-${href}`, title: `${ta.name} vs ${tb.name}`, href })
    }
    return out
  }
  const q = parseGameQuery(text, WPBL_FINDER_CLUBS)
  if (!q || q.when || q.clubs.length !== 2) return []
  for (const a of q.clubs[0]) {
    for (const b of q.clubs[1]) {
      const ta = WPBL_TEAMS[a], tb = WPBL_TEAMS[b]
      if (!ta || !tb || a === b) continue
      const href = wpblSeriesPath(ta, tb, teams)
      out.push({ key: `matchup-${href}`, title: `${ta.name} vs ${tb.name}`, href })
    }
  }
  return out
}

export interface DefinitionSuggestion {
  key: string
  /** "OPS: On-base plus slugging". */
  title: string
  /** The plain-English half, or where it opens when the expansion is all there is. */
  subtitle: string
  href: string
  /** The scroll request that opens the page at the term (lib/sectionScroll.ts). */
  scrollTo: string
}

/**
 * "what is OPS+", "FIP", "wRC+ meaning": the term on the section's glossary page. `asked` says the
 * text was put as a question, which puts these rows first; a bare term goes after the rankings.
 */
export function definitionSuggestions(section: FinderSection, text: string): { rows: DefinitionSuggestion[]; asked: boolean } {
  // Kept per text: the search box asks this twice a render, and each ask tests the text against
  // every glossary term (Nov 30, 2026). Read-only to callers, who spread it.
  const key = `${section}${text}`
  const hit = DEFINED.get(key)
  if (hit) return hit
  if (DEFINED.size >= 128) DEFINED.clear()
  const out = defineFrom(section, text)
  DEFINED.set(key, out)
  return out
}
const DEFINED = new Map<string, { rows: DefinitionSuggestion[]; asked: boolean }>()

function defineFrom(section: FinderSection, text: string): { rows: DefinitionSuggestion[]; asked: boolean } {
  const terms = section === 'mlb' ? MLB_STAT_TERMS : STAT_TERMS
  const page = section === 'mlb' ? MLB_GLOSSARY_PAGE : WPBL_GLOSSARY_PAGE
  const { keys, asked } = askedTerms(text, terms)
  return {
    asked,
    rows: keys.map(k => ({
      key: `term-${k}`, title: `${k}: ${terms[k].full}`,
      subtitle: terms[k].plain ?? 'Rules & glossary', href: page, scrollTo: glossaryTermKey(k),
    })),
  }
}

// ─── The glossary's rules ─────────────────────────────────────────────────────
//
// THE RULES WERE UNSEARCHABLE. Each glossary page opens on the questions a reader asks about the
// league ("Why is a .500 hitter missing from the leaderboard?"), and the box answered none of them:
// "qualified" offered only the examples (Nov 29, 2026). Each rule is found by the words a reader
// would use for it. A word that is also a stat ("wins", "saves", "playoffs") counts only inside a
// question about the rule, or "saves" would answer with the save rule instead of the saves leaders.

/** The words for each rule, by its id, in both sections: an id a section lacks reads nothing. */
const RULE_WORDS: Record<string, RegExp> = {
  'qualifying': /(?<![a-z])(?:qualif(?:y|ies|ied|ying|ier|iers|ication)|rate\s+titles?|min(?:imum)?\s+(?:plate\s+appearances|pa|innings|ip)|(?:pa|ip|plate\s+appearances|innings)\s+(?:minimum|needed|required|to\s+qualify))(?![a-z])/,
  'winning-pitcher': /(?<![a-z])(?:winning\s+pitcher|who\s+gets\s+(?:the\s+)?(?:win|loss)|(?:get|earn|qualify\s+for)\s+(?:a|the)\s+win|win\s+rule|pitcher\s+wins?\s+rule|decisions?\s+rule)(?![a-z])/,
  'save': /(?<![a-z])(?:save\s+(?:rule|situation|criteria)|what\s+(?:counts\s+as|is)\s+a\s+save|how\s+(?:do\s+you\s+get|does\s+a\s+pitcher\s+get)\s+a\s+save)(?![a-z])/,
  'game-length': /(?<![a-z])(?:how\s+(?:many|long)\s+(?:innings|is\s+a\s+game|are\s+games)|game\s+length|length\s+of\s+a\s+game)(?![a-z])|^\s*(?:seven|7)[\s-]+innings?(?:\s+games?)?\s*$/,
  'era-basis': /(?<![a-z])(?:era\s+(?:per|over|on)\s+(?:7|9|seven|nine)|era\s+(?:basis|scale)|why\s+(?:is\s+)?era\s+(?:7|seven))(?![a-z])/,
  'extra-innings': /(?<![a-z])(?:extra[\s-]innings?\s+rules?|what\s+happens\s+in\s+extra|(?:ghost|automatic|placed|zombie|manfred)\s+runner|runner\s+(?:on|at)\s+second\s+in\s+extras?)(?![a-z])/,
  'postseason': /(?<![a-z])(?:(?:playoffs?|postseason)\s+(?:format|rules|structure|work)|how\s+(?:do|does)\s+(?:the\s+)?(?:playoffs?|postseason)\s+work|how\s+many\s+teams\s+make\s+(?:the\s+)?(?:playoffs|postseason))(?![a-z])/,
}

/** The section's rules the text asks about, as rows that open the glossary at the rule. */
// WHAT THE LEAGUE'S DATA NEVER SAYS, said as such rather than missed or guessed: an inside-the-park
// home run is a home run in the feed with nothing to tell it apart (search scorecard, Dec 1, 2026:
// the question offered nothing). The row opens Data sources, which says what the feed holds.
// ON THE WAY: the whole text a prefix of `typed`, from four letters, answers too. "insi" to "inside the
// par" were ten blank boxes in a row (search scorecard, Dec 1, 2026), the most of any question.
const UNRECORDED: readonly { key: string; title: string; re: RegExp; typed: string }[] = [
  { key: 'itp-hr', title: 'Inside-the-park home runs', re: /(?<![a-z])inside[\s-]+the[\s-]+park(?:[\s-]+(?:home\s*runs?|homers?|hrs?))?(?![a-z])/, typed: 'inside the park home run' },
  // Nor a crowd, a height or a school (Dec 6, 2026 probe): "tallest player" missed, and "ucla" found
  // Claire Eccles by her letters. The roster holds age, hometown and number, which the box answers.
  // Never "heights" alone: that is New York's team.
  { key: 'attendance', title: 'Attendance', re: /(?<![a-z])(?:attendance|crowds?(?:\s+sizes?)?|(?:how\s+many\s+)?fans\s+(?:came|attended|at\s+(?:the\s+)?games?))(?![a-z])/, typed: 'attendance' },
  { key: 'height', title: 'Player heights', re: /(?<![a-z])(?:tallest|how\s+tall|player\s+heights?|heights?\s+of\s+(?:the\s+)?players)(?![a-z])/, typed: 'tallest player' },
  // Nor the people around the players (Dec 6, 2026 probe): "injuries" opened MLB's Roster moves, and
  // "hunters coach" and "whitmore salary" missed or answered the player's stat line.
  { key: 'injuries', title: 'Injuries', re: /(?<![a-z])(?:injur(?:y|ies|ed)|injured\s+list)(?![a-z])/, typed: 'injuries' },
  { key: 'staff', title: 'Coaches and managers', re: /(?<![a-z])(?:coach(?:es|ing)?(?:\s+staff)?|managers?|manager\s+of)(?![a-z])/, typed: 'coaches' },
  { key: 'pay', title: 'Salaries and contracts', re: /(?<![a-z])(?:salar(?:y|ies)|contracts?|paid|pay|wages?)(?![a-z])/, typed: 'salaries' },
  { key: 'college', title: 'Colleges', re: /(?<![a-z])(?:colleges?|universit(?:y|ies)|went\s+to\s+school|alma\s+maters?|ncaa)(?![a-z])/, typed: 'college players' },
]

/** A question about something the WPBL's feed never records, as a row that says so. */
export function unrecordedSuggestions(section: FinderSection, text: string): { key: string; title: string; href: string }[] {
  if (section !== 'wpbl') return []
  const t = text.toLowerCase()
  const lead = t.replace(/\s+/g, ' ').replace(/^ /, '')
  return UNRECORDED.filter(u => u.re.test(t) || (lead.trim().length >= 4 && u.typed.startsWith(lead)))
    .map(u => ({ key: `unrecorded-${u.key}`, title: u.title, href: WPBL_SOURCES_PAGE }))
}

export function ruleSuggestions(section: FinderSection, text: string): DefinitionSuggestion[] {
  const t = ` ${text.toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ')} `
  if (t.trim().length < 4) return []
  const rules: readonly GlossaryRule[] = section === 'mlb' ? MLB_RULES : WPBL_RULES
  const page = section === 'mlb' ? MLB_GLOSSARY_PAGE : WPBL_GLOSSARY_PAGE
  return rules.filter(r => RULE_WORDS[r.id]?.test(t)).map(r => ({
    key: `rule-${r.id}`, title: r.question, subtitle: 'Rules & glossary', href: page, scrollTo: ruleScrollKey(r.id),
  }))
}
