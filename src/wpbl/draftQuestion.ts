// Questions about the 2027 rosters and the drafts, answered with players: "is Whitmore re-signed",
// "where is Whitmore playing in 2027", "who did the Hunters keep", "who got traded", "round 1 picks",
// "Hunters 2026 draft picks", "draft pool catchers". And the ones a team's count answers: "Hunters
// needs", "Hunters open spots" (`draftQuestionLinks`).
//
// WHY A READER OF ITS OWN. A probe of the live box on Dec 27, 2026 found the site holding every one of
// these answers while the box gave home run leaders, infield hits and pickoffs: each reader took the
// word it knew ("picks" is pickoffs, "playing in" is infield) and left the rest. This one answers only
// when it has a use for every word, so the box can put its rows first (`leads`).
//
// NOTHING IS DECIDED HERE ABOUT A PLAYER. Who is held, eligible or traded is offseason2027.ts's to
// say, a pick is draftBoard.ts's and a position the league's pool post, so the box, the rosters page
// and the draft page cannot disagree.
//
// Loaded on the first search (useWpblSearch), since a reader who never opens the box never needs it.
// No lookbehind: iPhones before iOS 16.4 cannot parse one (oldSafari.test.ts).

import { fuzzyMatches } from '../lib/fuzzyName'
import type { PlayAnswer } from '../mlb/state/SearchBridgeContext'
import { requestSectionScroll } from '../lib/sectionScroll'
import { draftBoard, pastDraft } from './draftBoard'
import { NEED_GROUPS, positionParts, teamNeeds } from './draftNeeds'
import {
  CLUB_CITIES, CLUB_NAMES_2026, DRAFT_ORDER_2027, DRAFT_POOL_RETURNING, ROSTERS_2026, ROSTER_SEASON, ROSTER_SIZE,
  club2026, heldPlayers, isPickRow, moveKey, openPicks, pickLabel, rosterBoards, rosterMakeup, rosterStatuses, transactions,
  UNPLACED_LABELS, type BoardPlayer, type RosterStatus,
} from './offseason2027'
import { joinMoves } from './rosterMoveNames'
import { WPBL_DRAFT_PAGE, WPBL_ROSTERS_PAGE, wpblDraftPath } from './routes'
import type { WpblPlayer, WpblRosterMove } from './types'

export type MoveAsk = 'kept' | 're-signed' | 'signed' | 'traded' | 'released' | 'lost' | 'roster'

export type DraftQuestion =
  /** `bare`: a name and the year alone ("whitmore 2027"), so the name has to be one as typed.
   *  `drafted`: asked about being drafted with no year, which means 2026 until 2027 has a pick. */
  | { kind: 'status'; name: string; bare: boolean; drafted: boolean }
  | { kind: 'moves'; which: MoveAsk; teamId: string | null }
  /** `year` null when none was typed; `overall` counts from the draft's first pick. */
  | { kind: 'picks'; year: number | null; teamId: string | null; round: number | null; overall: number | null }
  | { kind: 'pool'; position: PoolPosition | null }
  | { kind: 'spots'; teamId: string | null }

export interface TeamNames { id: string; names: readonly string[] }

// ─── Reading the words ─────────────────────────────────────────────────────────────────────────

const POOL_POSITIONS = {
  LHP: { re: /\b(?:left ?hand(?:ed)? pitchers?|lefty pitchers?|lefties|southpaws?|lhps?)\b/, fits: ['LHP'] },
  RHP: { re: /\b(?:right ?hand(?:ed)? pitchers?|righty pitchers?|righties|rhps?)\b/, fits: ['RHP'] },
  P: { re: /\b(?:pitchers?|pitching|arms)\b/, fits: ['P', 'LHP', 'RHP'] },
  C: { re: /\bcatchers?\b/, fits: ['C'] },
  '1B': { re: /\b(?:first base(?:m[ae]n)?|1b)\b/, fits: ['1B'] },
  '2B': { re: /\b(?:second base(?:m[ae]n)?|2b)\b/, fits: ['2B'] },
  '3B': { re: /\b(?:third base(?:m[ae]n)?|3b)\b/, fits: ['3B'] },
  SS: { re: /\b(?:shortstops?|ss)\b/, fits: ['SS'] },
  IF: { re: /\binfield(?:ers?)?\b/, fits: ['1B', '2B', '3B', 'SS', 'IF'] },
  LF: { re: /\bleft field(?:ers?)?\b/, fits: ['LF'] },
  CF: { re: /\bcenter field(?:ers?)?\b/, fits: ['CF'] },
  RF: { re: /\bright field(?:ers?)?\b/, fits: ['RF'] },
  OF: { re: /\boutfield(?:ers?)?\b/, fits: ['LF', 'CF', 'RF', 'OF'] },
} as const
export type PoolPosition = keyof typeof POOL_POSITIONS
// "draft pool ca" is the catchers on the way.
const POSITION_WORDS: readonly [string, PoolPosition][] = [
  ['pitchers', 'P'], ['catchers', 'C'], ['shortstops', 'SS'], ['infielders', 'IF'], ['outfielders', 'OF'],
]

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const NTH = `(${ORDINALS.join('|')}|\\d{1,3}(?:st|nd|rd|th))`
const NUM = `(${NUMBERS.join('|')}|\\d{1,3})`
function count(w: string): number {
  const i = ORDINALS.indexOf(w), j = NUMBERS.indexOf(w)
  return i >= 0 ? i + 1 : j >= 0 ? j + 1 : parseInt(w, 10)
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]/g, '').replace(/[^a-z0-9#]+/g, ' ').trim()

/** The text with its team as "@", its season taken out and "re-sign" in one spelling. Null when it
 *  names a season no question here is about. */
function reduce(text: string, teams: readonly TeamNames[]): { s: string; teamId: string | null; year: number | null } | null {
  let s = plain(text).replace(/\bre ?sign(?:ed|ing|ings|s)?\b/g, 'resign').replace(/^(?:(?:show me|list|all|so|hey|the) )+/, '')
  const said = s.match(/\b(20\d\d)\b/)?.[1]
  const next = /\bnext (?:season|year)\b/.test(s)
  const year = said ? Number(said) : next ? ROSTER_SEASON : null
  if (year != null && year !== ROSTER_SEASON && year !== ROSTER_SEASON - 1) return null
  s = s.replace(/(?:\b(?:in|for|from|of) )?(?:\bthe )?\b(?:20\d\d|next season|next year)\b(?: season\b)?/, ' ')
  let teamId: string | null = null
  const names = teams.flatMap(t => t.names.map(n => ({ id: t.id, n: plain(n) }))).sort((a, b) => b.n.length - a.n.length)
  for (const { id, n } of names) {
    const re = new RegExp(`(^| )(?:the )?${n}s?(?= |$)`)
    if (!n || !re.test(s)) continue
    s = s.replace(re, '$1@')
    teamId = id
    break
  }
  return { s: s.replace(/\s+/g, ' ').trim(), teamId, year }
}

/** Whether every word left is one a question of this kind is asked with. */
const onlyWords = (s: string, words: ReadonlySet<string>) => s.split(' ').filter(Boolean).every(w => words.has(w))
const wordSet = (s: string) => new Set(s.split(' '))

const SPOT_WORDS = wordSet('@ how many do does have has are is there the on for open empty available remaining left roster rosters still spot spots what who a which need needs biggest draft team teams positions position positional to fill of')
const POOL_WORDS = wordSet('who whos is are the in of for draft pool eligible available unsigned remaining left still players player best all signed not free agent agents can be drafted a')
const PICK_WORDS = wordSet('@ who whos did do was were went got get gets the in of by from for with is are taken selected select take took draft drafted drafts pick picks picked player players class result results list order overall wpbl on a')

function readSpots(s: string, teamId: string | null): DraftQuestion | null {
  const asked = /\b(?:open|empty|available|remaining|roster) (?:roster )?spots?\b|\bspots? (?:left|open|available|remaining)\b|\bneeds?\b/.test(s)
  // "need" alone is half a word of something else; "@ need", "draft needs" and "what do @ need" are it.
  if (!asked || !onlyWords(s, SPOT_WORDS) || (!teamId && !s.includes(' ') && s !== 'needs')) return null
  return { kind: 'spots', teamId }
}

function readPool(s: string): DraftQuestion | null {
  let rest = s
  let position: PoolPosition | null = null
  for (const [key, { re }] of Object.entries(POOL_POSITIONS) as [PoolPosition, { re: RegExp }][]) {
    if (!re.test(rest)) continue
    position = key
    rest = rest.replace(re, ' ').replace(/\s+/g, ' ').trim()
    break
  }
  if (!/\b(?:draft pool|pool|draft eligible|in the draft|available|unsigned|free agents?|left|remaining)\b/.test(rest)) return null
  if (!position) {
    const last = rest.match(/^(?:the )?draft pool ([a-z]{2,})$/)?.[1]
    position = last ? POSITION_WORDS.find(([w]) => w.startsWith(last))?.[1] ?? null : null
    if (position) return { kind: 'pool', position }
    // "Draft pool" and "free agents" alone name a page, which the box already leads with.
    if (!/\b(?:who|whos|players?)\b/.test(rest) || /\bdrafted\b/.test(rest) && !/\bcan be\b/.test(rest)) return null
  }
  return onlyWords(rest, POOL_WORDS) ? { kind: 'pool', position } : null
}

function readPicks(s: string, teamId: string | null, year: number | null): DraftQuestion | null {
  let rest = s, round: number | null = null, overall: number | null = null
  const roundRe = new RegExp(`\\b(?:${NTH} round(?:ers?)?|round ${NUM})\\b`)
  const inRound = rest.match(roundRe)
  if (inRound) { round = count(inRound[1] ?? inRound[2]); rest = rest.replace(roundRe, ' ') }
  const overallRe = new RegExp(`\\b${NTH} (?:overall(?: draft)?(?: pick)?|(?:draft )?pick)\\b|(?:#|\\b(?:number|no) )${NUM} (?:overall )?(?:draft )?pick\\b|\\b(?:went|drafted|picked|taken|selected) ${NTH}(?: overall)?\\b|\\btop (?:draft )?pick\\b`)
  const at = rest.match(overallRe)
  if (at) {
    // A team's first pick is the first of its own, which its list leads with.
    if (!teamId && !round) overall = count(at[1] ?? at[2] ?? at[3] ?? 'first')
    rest = rest.replace(overallRe, ' pick ')
  }
  rest = rest.replace(/\s+/g, ' ').trim()
  if (!onlyWords(rest, PICK_WORDS)) return null
  const asked = round != null || overall != null || /\bdraft(?:ed)? picks?\b|\bdrafted\b|\bdraft (?:class|results?|list|order|picks?)\b/.test(rest)
    || (teamId != null && /\b(?:draft|picks?|picked|took|take|select|selected)\b/.test(rest))
    || (year != null && /\bpicks\b/.test(rest))
    // "2026 draft" is that draft. "2027 draft" is the page, which the box leads with by its name.
    || (year === ROSTER_SEASON - 1 && /\bdraft\b/.test(rest))
  return asked ? { kind: 'picks', year, teamId, round, overall } : null
}

const VERBS: readonly [RegExp, MoveAsk][] = [
  [/^(?:keep|kept|keeping|keepers?|retain(?:ed)?|bring(?:ing)? back|brought back|returning|coming back)$/, 'kept'],
  [/^resign$/, 're-signed'],
  [/^(?:sign|signed|signings?|add(?:ed)?|additions?)$/, 'signed'],
  [/^(?:trade|traded|trades|trade away|traded away|trade for|traded for|acquired?|get|got)$/, 'traded'],
  [/^(?:released?|cut|let go|waived?)$/, 'released'],
  [/^(?:lose|lost|losing|not keep|not bring back|leaving)$/, 'lost'],
  [/^(?:on|have|has)$/, 'roster'],
]
const verbOf = (v: string): MoveAsk | null => VERBS.find(([re]) => re.test(v))?.[1] ?? null
// What a verb's first letters are finished as, most asked first.
const VERBS_TYPED: readonly [string, MoveAsk][] = [
  ['keep', 'kept'], ['resign', 're-signed'], ['re sign', 're-signed'], ['sign', 'signed'], ['trade', 'traded'],
  ['release', 'released'], ['lose', 'lost'], ['bring back', 'kept'],
]
const TAIL = /(?: (?:so far|yet|this (?:offseason|winter)|in free agency|players?|back|again))+$/

function readMoves(s: string, teamId: string | null, year: number | null): DraftQuestion | null {
  const t = s.replace(TAIL, '')
  if (!teamId) {
    const who = t.match(/^(?:who|whos|which players|what players|players?|everyone)(?: (?:has|have|was|were|got|gets|get|is|been|all))* (resign|traded|released|signed)$/)?.[1]
      ?? t.match(/^(?:any )?(traded|trades|resign|released)(?: players?)?$/)?.[1]
    const which = who ? verbOf(who) : null
    // "Released" and "trades" typed bare are asked of the rosters page's own words and its filter.
    return which ? { kind: 'moves', which, teamId: null } : null
  }
  const asked = t.match(/^(?:who|whos|which players|what players|players?)(?: all)?(?: (?:did|do|does|have|has|are|is|will|didnt))? @(?: (.*))?$/)
  if (asked) {
    const verb = asked[1] ?? ''
    const which = / didnt @/.test(t) && verbOf(verb) === 'kept' ? 'lost' : verbOf(verb)
    if (which) return { kind: 'moves', which, teamId }
    // THE VERB ON ITS WAY: "who did the hunters", "who did the hunters ke". Nothing else reads it, so
    // the box fell back to whatever "who" alone had offered, the home run leaders.
    if (/^(?:who|which players|what players) did @/.test(t)) {
      const typed = VERBS_TYPED.find(([w]) => w.startsWith(verb))
      if (typed) return { kind: 'moves', which: typed[1], teamId }
    }
  }
  const after = t.match(/^@ (keepers|kept|returning|resign|signed|signings?|additions?|traded?|trades|released)$/)?.[1]
    ?? t.match(/^(?:(?:who|whos|players?|everyone)(?: (?:was|were|got|is|has|been))* )?(kept|resign|signed|traded|released)(?: players?)? (?:by|with|to|from) @$/)?.[1]
  const which = after ? verbOf(after) : null
  if (which) return { kind: 'moves', which, teamId }
  if (year === ROSTER_SEASON && /^(?:(?:who|whos)(?: is| are| will be)? on @(?: roster| team)?|@(?: (?:roster|team|players?|lineup))?|(?:roster|team|players) (?:for|of|on) @)$/.test(t || s)) {
    return { kind: 'moves', which: 'roster', teamId }
  }
  return null
}

const STATUS_TYPED = ['re signed', 'resign', 'signed', 'traded', 'released', 'drafted', 'draft eligible', 'available', 'unsigned', 'returning', 'back', 'playing', 'going', 'a free agent', 'in the draft']
const DRAFT_VERB = /^(?:drafted|picked)$/
const BY_TEAM = '(?: (?:with|by|to|from|on|for) @)?'
// Words no player is called, so a question of another kind never reads as a name.
const NOT_A_NAME = /\b(?:who|what|when|where|which|how|most|least|best|worst|top|highest|lowest|players?|team|teams|pitchers?|hitters?|draft|season|schedule|stats?|leaders?|games?|roster|rosters|the)\b/

function readStatus(s: string, year: number | null): DraftQuestion | null {
  const next = year === ROSTER_SEASON
  const status = (name: string | undefined, verb = '', bare = false): DraftQuestion | null =>
    name && /^[a-z][a-z ]+$/.test(name) && !NOT_A_NAME.test(name)
      ? { kind: 'status', name, bare, drafted: DRAFT_VERB.test(verb) && !next } : null

  const yesNo = s.match(new RegExp(`^(?:is|was|has|will|did|does) (.+?)(?: (?:been|be|being|get|getting|got|going to|still|already|officially|a|an|in|the))* (resign|signed|sign|signing|traded|drafted|released|kept|back|returning|return|coming back|free agent|draft eligible|draft pool|draft|staying|stay|leaving|leave|eligible|unsigned|available)(?: yet)?${BY_TEAM}$`))
  if (yesNo) return status(yesNo[1], yesNo[2])
  // On its way: "is whitmore", "is whitmore re-s". Every letter of it was a blank box. The name as typed,
  // no slips, since half a question is no one's name.
  const started = s.match(/^(?:is|was|has|did|will) (.+)$/)?.[1].split(' ')
  if (started) {
    for (let k = 1; k < started.length; k++) {
      const rest = started.slice(k).join(' ')
      if (STATUS_TYPED.some(w => w.startsWith(rest))) return status(started.slice(0, k).join(' '), '', true)
    }
    return status(started.join(' '), '', true)
  }
  const where = s.match(/^where(?:s| is| will| did| does| do)? (.+?) (playing|play|going|go|sign|signing|end up|land)(?: for)?(?: now| next)?$/)
  // "Where does Whitmore play" with no season is a position; going and signing are always next.
  if (where) return next || !/^play/.test(where[2]) ? status(where[1]) : null
  const forWhom = s.match(/^(?:who|whom|what team|which team)(?: is| does| did| will)? (.+?) (resign|sign|signing|signed|get traded|traded|playing|play|going|on)(?: (?:for|with|to))?$/)
  if (forWhom && (next || /sign|trade/.test(forWhom[2]))) return status(forWhom[1])
  const byWhom = s.match(/^(?:who|what team|which team) (signed|resign|drafted|kept|picked|released|traded for) (.+)$/)
  if (byWhom) return status(byWhom[2], byWhom[1])
  const plays = next ? s.match(/^(?:is|does|will) (.+?) (?:play|playing|back|in)$/) : null
  if (plays) return status(plays[1])
  const after = s.match(/^(.+?) (?:resign|signed|signing|traded|trade|free agent|free agency|draft eligible|unsigned|contract|roster status|status)$/)
  if (after) return status(after[1])
  return next ? status(s.replace(/ team$/, ''), '', true) : null
}

/** The question in `text`, or null when some word of it is not one this reader knows. */
export function parseDraftQuestion(text: string, teams: readonly TeamNames[]): DraftQuestion | null {
  const r = reduce(text, teams)
  if (!r || r.s.length < 2 && r.s !== '@') return null
  const past = r.year === ROSTER_SEASON - 1
  return (past ? null : readSpots(r.s, r.teamId))
    ?? (past || r.teamId ? null : readPool(r.s))
    ?? readPicks(r.s, r.teamId, r.year)
    ?? (past ? null : readMoves(r.s, r.teamId, r.year) ?? readStatus(r.s, r.year))
}

// ─── Answering ─────────────────────────────────────────────────────────────────────────────────

export interface DraftAnswerContext {
  moves: readonly WpblRosterMove[]
  /** Everyone with a page: the league's players and its draft pool additions. */
  players: readonly WpblPlayer[]
  now: number
  /** The 2027 rosters are still the question (`rosterFilterOffered`): once 2027 has games, "Whitmore
   *  2027" is a season. The 2026 draft is a fact and answers either way. */
  offered: boolean
}

export interface DraftAnswerRow {
  key: string
  playerId: string | null
  name: string
  teamId: string | null
  /** What the row says first: "Re-signed Nov 13". */
  note: string
  /** Where a player with no page is named: the draft or the rosters page. */
  page: string
}

/** `leads`: the rows are the answer, so they go first. Not a whole draft, whose page is. */
export interface DraftAnswer { heading: string; rows: DraftAnswerRow[]; leads: boolean }

/** The most rows a list shows: a team's whole kept list, which the league caps at 10. */
export const DRAFT_ROWS = 10

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const city = (id: string) => CLUB_CITIES[id] ?? id

/** The players a typed name is: every word a whole word of the name, else the start of one, else
 *  (`slips`) a misspelling. */
function named(name: string, players: readonly WpblPlayer[], slips: boolean): WpblPlayer[] {
  const typed = name.split(' ')
  const wordsOf = (p: WpblPlayer) => plain(p.name).split(' ')
  const whole = players.filter(p => typed.every(w => wordsOf(p).includes(w)))
  if (whole.length) return whole
  const started = players.filter(p => typed.every(w => w.length >= 3 && wordsOf(p).some(x => x.startsWith(w))))
  return started.length || !slips || name.length < 4 ? started : fuzzyMatches(players, name, p => [p.name])
}

/** What came back for a traded player, off the other rows of the trade: "a 6th-round pick". */
function tradeReturn(move: WpblRosterMove, moves: readonly WpblRosterMove[], nameOf: (id: string) => string | undefined): string | null {
  if (!move.trade_id) return null
  const back = moves.filter(m => m.trade_id === move.trade_id && m.team_id === move.from_team_id)
    .map(m => (isPickRow(m) ? `a ${pickLabel(m.draft_round!)}` : m.player_id ? nameOf(m.player_id) : m.player_name?.trim()))
    .filter((x): x is string => !!x)
  return back.length ? back.join(' and ') : null
}

/** `team` is the one the row already prints, which the note then leaves out: with it, every row of a
 *  team's list wrapped on a phone to say Boston twice. */
function statusNote(s: RosterStatus, moves: readonly WpblRosterMove[], nameOf: (id: string) => string | undefined, team: string | null = null): string {
  switch (s.kind) {
    case 're-signed': return `Re-signed ${s.teamId === team ? '' : `with ${city(s.teamId)} `}${shortDate(s.move.announced_on)}`
    case 'signed': return `Signed ${s.teamId === team ? '' : `with ${city(s.teamId)} `}${shortDate(s.move.announced_on)}`
    case 'released': return `Released by ${city(s.teamId)} ${shortDate(s.move.announced_on)}`
    case 'drafted': return `Drafted by ${city(s.teamId)}${s.move.draft_round ? `, ${slot(s.move.draft_round, s.move.draft_pick).toLowerCase()}` : ''}`
    case 'traded': {
      const back = tradeReturn(s.move, moves, nameOf)
      return `Traded to ${city(s.teamId)} ${back ? `for ${back}` : `from ${city(s.from)}`}`
    }
    default: return UNPLACED_LABELS[s.kind]
  }
}

const slot = (round: number, pick: number | null) => `Round ${round}${pick ? `, pick ${pick}` : ''}`

/** The players that answer, or null when the question has none here. */
export function answerDraftQuestion(q: DraftQuestion, ctx: DraftAnswerContext): DraftAnswer | null {
  if (q.kind === 'spots' || (q.kind !== 'picks' && !(q.kind === 'status' && q.drafted) && !ctx.offered)) return null
  const { players, now } = ctx
  const moves = joinMoves(ctx.moves, players)
  const byId = new Map(players.map(p => [p.id, p]))
  const nameOf = (id: string) => byId.get(id)?.name
  const statuses = rosterStatuses(moves, now)
  const noteOf = (id: string) => {
    const s = statuses.get(id)
    return s ? statusNote(s, moves, nameOf, byId.get(id)?.team_id) : byId.get(id)?.pool ? 'In the draft pool' : `Not on a ${ROSTER_SEASON} roster`
  }
  const row = (id: string, note = noteOf(id)): DraftAnswerRow[] => {
    const p = byId.get(id)
    return p ? [{ key: id, playerId: id, name: p.name, teamId: p.team_id, note, page: WPBL_ROSTERS_PAGE }] : []
  }
  // A pick or signing known only by the name on the move.
  const placed = (b: BoardPlayer, teamId: string): DraftAnswerRow[] => b.playerId ? row(b.playerId) : b.name
    ? [{
      key: b.key, playerId: null, name: b.name, teamId, page: WPBL_ROSTERS_PAGE,
      note: statusNote({ kind: b.move.kind === 'traded' ? 'signed' : b.move.kind, teamId, move: b.move }, moves, nameOf),
    }] : []
  const answer = (heading: string, rows: DraftAnswerRow[], leads = true): DraftAnswer | null => (rows.length ? { heading, rows, leads } : null)

  switch (q.kind) {
    case 'status': {
      if (q.drafted) {
        // The pick itself, from the latest draft that took the player: 2027's once it has, else 2026's.
        const ids = new Set(named(q.name, players, true).map(p => p.id))
        for (const year of [ROSTER_SEASON, ROSTER_SEASON - 1]) {
          const { rows } = pickRows({ kind: 'picks', year, teamId: null, round: null, overall: null }, moves, players)
          const own = rows.filter(r => r.playerId && ids.has(r.playerId))
          if (own.length) return answer(`${year} draft`, own.slice(0, 4))
        }
        return null
      }
      const found = named(q.name, players, !q.bare)
      if (found.length) return answer(`${ROSTER_SEASON} status`, found.slice(0, 4).flatMap(p => row(p.id)))
      const typed = q.name.split(' ')
      return answer(`${ROSTER_SEASON} status`, rosterBoards(moves).flatMap(b => [...b.kept, ...b.drafted, ...b.signed, ...b.released]
        .filter(x => !x.playerId && x.name && typed.every(w => plain(x.name!).split(' ').includes(w)))
        .flatMap(x => placed(x, b.teamId))))
    }
    case 'moves': return answer(`${ROSTER_SEASON} roster moves`, moveRows(q.which, q.teamId))
    case 'pool': {
      const fits: readonly string[] | null = q.position ? POOL_POSITIONS[q.position].fits : null
      // Every player in it is a list for the draft page, which `draftQuestionLinks` opens.
      if (!fits) return null
      return answer('Draft pool', poolLeft(moves, players)
        .filter(p => positionParts(p.pos).some(x => fits.includes(x)))
        .flatMap(p => row(p.id, p.pos ? `Draft pool, ${p.pos}` : 'Draft pool')))
    }
    case 'picks': {
      const { year, rows } = pickRows(q, moves, players)
      return answer(`${year} draft`, rows, !wholeDraft(q))
    }
  }

  function moveRows(which: MoveAsk, teamId: string | null): DraftAnswerRow[] {
    const boards = rosterBoards(moves).filter(b => !teamId || b.teamId === teamId)
    const season = moves.filter(m => m.season === ROSTER_SEASON)
    switch (which) {
      case 'kept': return boards.flatMap(b => b.kept.filter(p => !p.from).flatMap(p => placed(p, b.teamId)))
      case 'roster': return boards.flatMap(b => [...b.kept, ...b.drafted, ...b.signed].flatMap(p => placed(p, b.teamId)))
      case 'released': return boards.flatMap(b => b.released.flatMap(p => placed(p, b.teamId)))
      case 're-signed': {
        // The moves, not the board: a team did re-sign a player it has since traded, and the row's note
        // says where that player is now. Those still with the team go first.
        const ids = [...new Set(season.filter(m => m.kind === 're-signed' && m.player_id && (!teamId || m.team_id === teamId)
          && club2026(m.player_id) === m.team_id).map(m => m.player_id!))]
        const still = (id: string) => Number(statuses.get(id)?.kind !== 're-signed')
        return ids.sort((a, b) => still(a) - still(b)).flatMap(id => row(id))
      }
      case 'signed': return [...boards.flatMap(b => b.signed.flatMap(p => placed(p, b.teamId))), ...(teamId ? moveRows('re-signed', teamId) : [])]
      case 'traded': {
        const legs = transactions(moves).filter(t => t.trade).flatMap(t => t.legs)
        const seen = new Set<string>()
        return legs.flatMap(l => {
          const key = moveKey(l.move)
          if (l.kind !== 'player' || !key || seen.has(key) || (teamId && l.move.team_id !== teamId && l.move.from_team_id !== teamId)) return []
          seen.add(key)
          const note = statusNote({ kind: 'traded', teamId: l.move.team_id, from: l.move.from_team_id ?? '', move: l.move }, moves, nameOf)
          return l.move.player_id ? row(l.move.player_id, note)
            : [{ key, playerId: null, name: l.move.player_name!.trim(), teamId: l.move.team_id, note, page: WPBL_ROSTERS_PAGE }]
        })
      }
      case 'lost': {
        const held = heldPlayers(moves)
        return (teamId ? ROSTERS_2026[teamId] ?? [] : []).filter(id => held.get(id) !== teamId).flatMap(id => row(id))
      }
    }
  }
}

/** The league's pool less everyone a team holds: on draft night, who is left. */
function poolLeft(moves: readonly WpblRosterMove[], players: readonly WpblPlayer[]): { id: string; pos: string }[] {
  const held = heldPlayers(moves)
  return [...DRAFT_POOL_RETURNING.map(p => ({ id: p.id, pos: p.pos })),
    ...players.filter(p => p.pool).map(p => ({ id: p.id, pos: p.position ?? '' }))].filter(p => !held.has(p.id))
}

/** The draft itself was asked for, which its page answers better than its first ten picks. */
const wholeDraft = (q: Extract<DraftQuestion, { kind: 'picks' }>) => !q.teamId && !q.round && !q.overall

/** The picks asked for. WITH NO YEAR, THE LATEST DRAFT THAT HAS A PICK: 2026's until the first 2027
 *  pick is recorded, and 2027's from that minute on. */
function pickRows(q: Extract<DraftQuestion, { kind: 'picks' }>, moves: readonly WpblRosterMove[], players: readonly WpblPlayer[]): { year: number; rows: DraftAnswerRow[] } {
  const next = draftBoard(moves, players).cells.filter(c => c.taken)
  const year = q.year ?? (next.length ? ROSTER_SEASON : ROSTER_SEASON - 1)
  const teamOf = new Map(players.map(p => [p.id, p.team_id]))
  const picks = year === ROSTER_SEASON
    ? next.map(c => ({ round: c.round, pick: c.pick, overall: c.overall, teamId: c.taken!.teamId, playerId: c.taken!.playerId, name: c.taken!.name }))
    : pastDraft(players).flatMap(p => (p.player || p.named
      ? [{ round: p.round, pick: p.pick, overall: p.overall, teamId: p.teamId, playerId: p.player?.id ?? null, name: p.player?.name ?? p.named!.name }] : []))
  const rows = picks
    .filter(p => (!q.teamId || p.teamId === q.teamId) && (!q.round || p.round === q.round) && (!q.overall || p.overall === q.overall))
    .map((p): DraftAnswerRow => ({
      key: `pick-${year}-${p.overall}`, playerId: p.playerId, name: p.name, teamId: p.teamId,
      // The row prints the player's team now, so the drafting team is said when it is another.
      note: `${slot(p.round, p.pick)}${p.playerId && teamOf.get(p.playerId) === p.teamId ? '' : `, ${city(p.teamId)}`}`,
      page: year === ROSTER_SEASON ? WPBL_DRAFT_PAGE : wpblDraftPath(year),
    }))
  return { year, rows }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The rows that open a page: a team's count, the pool, and the rest of a list the box cut short. */
export function draftQuestionLinks(q: DraftQuestion, ctx: DraftAnswerContext): PlayAnswer[] {
  const { players } = ctx
  const moves = joinMoves(ctx.moves, players)
  const link = (key: string, title: string, detail: string, href: string, open: () => void = () => {}): PlayAnswer =>
    ({ key: `draftq-${key}`, title, detail, href, open })
  if (q.kind === 'picks') {
    const { year, rows } = pickRows(q, moves, players)
    if (year === ROSTER_SEASON && ctx.offered && q.teamId && !q.round) {
      const left = openPicks(moves, q.teamId)
      if (left.length) {
        return [link(`picks-${q.teamId}`, `${CLUB_NAMES_2026[q.teamId]} ${year} picks`,
          `${plural(left.length, 'pick')} left · next ${slot(left[0].round, left[0].pick).toLowerCase()}`, WPBL_DRAFT_PAGE)]
      }
    }
    return rows.length > DRAFT_ROWS || (rows.length && wholeDraft(q))
      ? [link(`draft-${year}`, `${year} draft`, plural(rows.length, 'pick'), year === ROSTER_SEASON ? WPBL_DRAFT_PAGE : wpblDraftPath(year))] : []
  }
  if (!ctx.offered || q.kind === 'status') return []
  if (q.kind === 'pool') {
    const fits: readonly string[] | null = q.position ? POOL_POSITIONS[q.position].fits : null
    const n = poolLeft(moves, players).filter(p => !fits || positionParts(p.pos).some(x => fits.includes(x))).length
    if (!n || (fits && n <= DRAFT_ROWS)) return []
    return [link('pool', `${ROSTER_SEASON} draft pool`, plural(n, 'player'), WPBL_DRAFT_PAGE, () => requestSectionScroll('pool'))]
  }
  const teams = DRAFT_ORDER_2027.filter(id => !q.teamId || id === q.teamId)
  if (q.kind === 'spots') {
    const needs = teamNeeds(moves, players).filter(t => (teams as readonly string[]).includes(t.teamId))
    return needs.flatMap(t => [
      link(`spots-${t.teamId}`, `${CLUB_NAMES_2026[t.teamId]} roster spots`,
        `${t.open} open · ${t.roster} of ${ROSTER_SIZE} · ${plural(t.picks, 'pick')}`, WPBL_ROSTERS_PAGE),
      ...(q.teamId ? [link(`needs-${t.teamId}`, `${CLUB_NAMES_2026[t.teamId]} by position`,
        NEED_GROUPS.map(g => {
          const n = t.groups[g.key].length
          return `${n} ${n === 1 ? g.label.slice(0, -1).toLowerCase() : g.label.toLowerCase()}`
        }).join(' · '), WPBL_ROSTERS_PAGE)] : []),
    ])
  }
  if (!q.teamId) {
    const n = answerDraftQuestion(q, ctx)?.rows.length ?? 0
    return n > DRAFT_ROWS ? [link('rosters', `${ROSTER_SEASON} rosters`, plural(n, 'player'), WPBL_ROSTERS_PAGE)] : []
  }
  const board = rosterBoards(moves).find(b => b.teamId === q.teamId)
  return board ? [link(`roster-${q.teamId}`, `${CLUB_NAMES_2026[q.teamId]} ${ROSTER_SEASON} roster`,
    rosterMakeup(board, openPicks(moves, q.teamId).length), WPBL_ROSTERS_PAGE)] : []
}
