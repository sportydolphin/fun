// THE QUESTION AS CHIPS (Dec 2, 2026). When the lit row answers a stat question, the box shows how it
// read the words, piece by piece, under the field: "Kelsie Whitmore · HR · vs LHP · 7th+". Each piece
// is a menu of Find's own choices, and a pick REWRITES THE TEXT IN THE BOX rather than editing a
// question held apart from it. So the box answers the new words the way it answers typing: the same
// readers, the same rows, Recent, Related and the preview card, and no second path that could drift.
//
// NOTHING HERE PARSES. A chip is a piece of the reading the parser already made (ParsedLeader,
// ParsedFinder, a PlayerQuestion); a choice is that reading with one piece changed, written back as
// words. WORDS ARE ONLY OFFERED ONCE THE PARSER READS THEM BACK AS THAT READING: `settleOptions`
// writes a few phrasings of each choice and keeps the first whose top row opens the same link. A
// choice no phrasing reaches is left out of its menu rather than offered and then answered as
// something else; searchChips.test.ts holds the menus of a set of questions to losing none.

import {
  describeFinderConditions, describeFinderCuts, displayFinderValue, finderFields, finderFieldGroups, finderLowerBetter,
  SITUATION_KEYS, type FinderBoardSide, type FinderCondition, type FinderPer,
} from './league/finder'
import { rankField, rankLowerBetter, type ParsedLeader, type RankSide } from './league/finderParse'
import { ordinal } from './league/firsts'
import { boardFields, leaderHref, leaderTitle, paRecordQuestion, sectionClubs, type FinderSection } from './finderSearch'
import { questionRows } from './searchReaders'
import type { FindReading, PlayerQuestionRow } from './mlb/state/SearchBridgeContext'
import { mlbFinderHref } from './mlb/finderLink'
import { wpblFinderHref } from './wpbl/finderLink'
import { WPBL_TEAMS } from './wpbl/constants'
import { REGULATION_INNINGS } from './wpbl/innings'


/** What a lit row read, when it is a stat question the chips can say. */
export type { FindReading }
export type ChipReading = { kind: 'leader'; p: ParsedLeader } | { kind: 'find'; p: FindReading }

/** One choice in a chip's menu: the words it writes into the box and the link its row must open. */
export interface ChipOption {
  label: string
  group: string
  /** The question in words, phrasings to try in order; `settleOptions` keeps the one that reads back. */
  texts: string[]
  href: string
  /** The reading as it stands, drawn picked. Never rewrites the box. */
  on?: boolean
}

export interface QuestionChip {
  /** Stable within a reading: "stat-0", "season", "opp". */
  key: string
  /** What the piece is, for a screen reader and the menu's heading: "Stat", "Opponent". */
  name: string
  /** What it reads: "HR", "2026", "vs Hunters". Empty for the add chip, which draws a plus. */
  face: string
  /** Its menu, built when it opens: the same reading with this piece changed or dropped. */
  options: () => ChipOption[]
  /** The question without this piece, when it can be dropped. */
  remove: (() => ChipOption | null) | null
  /** Known before it opens to have no other reading and no way to drop it: drawn as words, not a
   *  button. "3-2 count" is only a plate appearance, so its grain chip opened a menu that said
   *  "No other reading" and looked like every chip that did something (Dec 5, 2026 audit). */
  fixed?: boolean
  /** How the question is counted (the side and the grain), as against what it asks. Drawn first and
   *  apart from the rest, the way Find's board puts its two switches over the question. */
  mode?: boolean
}

const teamName = (section: FinderSection, id: string): string =>
  section === 'wpbl' ? WPBL_TEAMS[id]?.name ?? id : sectionClubs(section).find(c => c.id === id)?.names[0] ?? id
const regulation = (section: FinderSection) => (section === 'wpbl' ? REGULATION_INNINGS : 9)
const plays = (section: FinderSection) => section === 'wpbl'

// ─── Words ──────────────────────────────────────────────────────────────────

/** A field's short name, "HR", or its label where it has none. */
function short(side: FinderBoardSide, per: FinderPer, key: string): string {
  const f = finderFields(side, per, true).find(x => x.key === key) ?? finderFields(side, 'season', true).find(x => x.key === key)
  return f?.unit && f.unit.length <= 5 ? f.unit : f?.label ?? key
}

// A YES-OR-NO OF ONE PLATE APPEARANCE, or a count with no number ("Hunters doubles"): the stat alone.
const isEvent = (p: FindReading, c: FinderCondition) => (c.op === 'gte' || c.op === 'eq') && c.value === 1 && (p.per === 'pa' || !!p.bare)
/** The events one plate appearance ends in. */
const PA_EVENTS = new Set(['h', '1b', '2b', '3b', 'hr', 'xbh', 'bb', 'so', 'hbp'])
const SITUATION = new Set(['inn', 'paouts', 'on', 'risp', 'balls', 'scount', 'walkoff', 'leadoff', 'ph', 'trail', 'tooklead',
  'ahead', 'even', 'behind', 'after10', 'after01', 'tto', 'afterbb', 'afterhr', 'afterh'])

// A SPLIT'S CHIP SWAPS IT FOR ITS SIBLINGS: ahead for behind, the 2nd time through for the 3rd, so the
// other side of a split is a pick rather than a retyped question (Dec 2026). The reading itself first.
const SPLIT_SIBLINGS: readonly string[][] = [['ahead', 'even', 'behind'], ['after10', 'after01'], ['afterbb', 'afterhr', 'afterh']]
function splitSwaps<Q extends { conditions: FinderCondition[] }>(p: Q, i: number): Q[] {
  const c = p.conditions[i]
  const with_ = (x: FinderCondition) => ({ ...p, conditions: p.conditions.map((y, j) => (j === i ? x : y)) })
  if (c.field === 'tto') return [p, ...[1, 2, 3].filter(v => !(c.op === 'eq' && c.value === v)).map(v => with_({ field: 'tto', op: 'eq', value: v }))]
  const group = SPLIT_SIBLINGS.find(g => g.includes(c.field))
  if (!group || c.op !== 'eq' || c.value !== 1) return []
  return [p, ...group.filter(f => f !== c.field && !p.conditions.some(x => x.field === f)).map(f => with_({ field: f, op: 'eq', value: 1 }))]
}

function splitSeason(q: FindReading): FindReading {
  const own = q.kind === 'player' && q.per === 'pa' && q.side === 'hitting' && q.batterId && !q.pitcherId
  return own && q.conditions.length && q.conditions.every(c => SITUATION_KEYS.has(c.field))
    ? { ...q, per: 'season', playerId: q.batterId, batterId: null } : q
}

/** The condition's chip face, in Find's own chip words: "Home runs ≥ 2", "Strikeout", "0-2 count".
 *  Which inning is its own chip. The box said "K" and "HR ≥ 3" while the row under it said "Strikeout"
 *  and the board it opened said "Strikeouts": one stat, three names (Dec 5, 2026 audit). A count asked
 *  with no number ("Hunters doubles") is the stat's name. */
function conditionFace(p: FindReading, indices: number[], text: string): string {
  const c = p.conditions[indices[0]]
  if (indices.length > 1 || SITUATION.has(c.field) || p.per === 'pa' || !isEvent(p, c)) return text
  return finderFields(p.side, p.per, true).find(f => f.key === c.field)?.label ?? text
}

/** Which inning, short: "7th", "7th+", "Thru 3rd", "Extras". */
function inningFace(c: FinderCondition, reg: number): string {
  if (c.op === 'gte' && c.value === reg + 1) return 'Extras'
  return c.op === 'gte' ? `${ordinal(c.value)}+` : c.op === 'lte' ? `Thru ${ordinal(c.value)}` : ordinal(c.value)
}

// FIND'S OWN SWITCH WORDS, IN ITS ORDER (finderBoard.tsx's GRAIN_SHORT and SIDE_LABEL). The box said
// "Batting" and "Plate appearances" for what the board it opens calls "Hitting" and "PAs", and its
// grain menu left out Team games (Dec 5, 2026 audit).
const GRAIN_FACE: Record<FinderPer, string> = { game: 'Games', club: 'Team games', inning: 'Innings', pa: 'PAs', season: 'Seasons' }
const GRAIN_ORDER: FinderPer[] = ['game', 'club', 'inning', 'pa', 'season']
const SIDE_FACE: Record<FinderBoardSide, string> = { hitting: 'Hitting', pitching: 'Pitching', fielding: 'Fielding' }
const sidesOf = (section: FinderSection): FinderBoardSide[] => (section === 'wpbl' ? ['hitting', 'pitching', 'fielding'] : ['hitting', 'pitching'])

/** The conditions in words the parser reads, in two orders: a batted ball reads before its event
 *  ("ground ball hit") but a count after it, and which order a reading needs is the parser's to say. */
function conditionWords(p: FindReading): string[][] {
  if (!p.conditions.length) return [[]]
  // A count asked with no number is the stat's plural: "doubles", not "doubles at least 1".
  const said = describeFinderConditions(p.side, p).map(d => {
    const c = p.conditions[d.indices[0]]
    if (p.bare && d.indices.length === 1 && c.op === 'gte' && c.value === 1 && p.per !== 'pa') {
      return (finderFields(p.side, p.per, true).find(f => f.key === c.field)?.label ?? d.text).toLowerCase()
    }
    return d.text.toLowerCase()
  })
  const counted = describeFinderConditions(p.side, p).map((d, i) => {
    const c = p.conditions[d.indices[0]]
    const label = finderFields(p.side, p.per, true).find(f => f.key === c.field)?.label
    return d.indices.length === 1 && c.op === 'gte' && label && !isEvent(p, c) && !SITUATION.has(c.field)
      ? `${displayFinderValue(p.side, c.field, c.value)} ${label.toLowerCase()}` : said[i]
  })
  const orders = said.length > 1 ? [said, [...said].reverse()] : [said]
  // The way a reader types a count ("3 hits") is tried first; Find's own ("hits at least 3") after.
  return counted.some((w, i) => w !== said[i]) ? [counted, ...orders] : orders
}
// "ground ball hit" reads as one plate appearance, "strikeouts at least 5 and walks allowed exactly 0"
// as two conditions: which joins a reading is, again, the parser's to say.
const JOINERS = [' ', ' and ']

/** The grain in words: none where the conditions say it already. */
const GRAIN_WORDS: Record<FinderPer, string[]> = {
  game: ['', 'in a game'], season: ['', 'in a season'], inning: ['in an inning'], pa: ['', 'plate appearances'], club: ['team games', 'by a team'],
}
// A named player who both hits and pitches reads on the side they do more of, unless the words say.
// "Batting" says it beside a stat or an inning; with only a place or an arm, a stat said bare does
// ("Whitmore avg vs LHP" bats, playerQuestion.ts's `takeBareStat`), and it changes nothing else.
const WHO_SIDE_WORDS: Record<FinderBoardSide, string[]> = { hitting: ['', 'batting', 'avg'], pitching: ['', 'pitching', 'era'], fielding: ['', 'fielding'] }
const SIDE_WORDS: Record<FinderBoardSide, string[]> = { hitting: ['', 'by a batter'], pitching: ['', 'by a pitcher', 'allowed'], fielding: ['', 'by a fielder'] }

/** Everything after the stat: the team, place, arm, span and year, in a few phrasings. The arm is
 *  "vs LHP" alone and "off LHP" beside an opponent, since two "vs" in a row read as one team. */
function scopeWords(section: FinderSection, p: FindReading): string[] {
  const cuts = describeFinderCuts(p.side, p).filter(c => c.key !== 'hand').map(c => c.text.toLowerCase())
  const arm = p.hand ? (p.side === 'pitching' ? [`vs ${p.hand === 'L' ? 'left' : 'right'}-handed batters`, `vs ${p.hand.toLowerCase()}hb`]
    : [`vs ${p.hand.toLowerCase()}hp`, `off ${p.hand.toLowerCase()}hp`]) : ['']
  const rest = [p.venue === 'home' ? 'at home' : p.venue === 'away' ? 'on the road' : '', ...cuts, p.season ? String(p.season) : '', p.post ? 'playoffs' : '']
  const opp = p.oppId ? `vs ${teamName(section, p.oppId)}` : ''
  return arm.flatMap(a => [[opp, a, ...rest], [a, opp, ...rest]]).map(parts => parts.filter(Boolean).join(' '))
    .filter((s, i, all) => all.indexOf(s) === i)
}

/** A Find reading's phrasings, most likely first. */
export function findTexts(section: FinderSection, p: FindReading): string[] {
  const name = (id: string | null | undefined) => (id ? p.names?.[id] ?? '' : '')
  const team = p.teamId ? teamName(section, p.teamId) : ''
  const scope = scopeWords(section, p)
  const scope0 = scope[0] ?? ''
  const out: string[] = []
  const join = (...parts: string[]) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  // A player's most of one stat ("most hr in a game by Whitmore") and every batter's best off one
  // pitcher ("most hr off Whitmore") are said as the ranking they are.
  if (p.record || p.rank) {
    const field = p.rank?.field ?? p.conditions[0]?.field
    const label = (finderFields(p.rank ? 'hitting' : p.side, p.rank ? 'season' : p.per, true).find(f => f.key === field)?.label ?? field ?? '').toLowerCase()
    const lead = p.rank?.rate ? 'highest' : 'most'
    if (p.rank) return scope.map(sc => join(`${lead} ${label} off ${name(p.pitcherId)}`, team, sc))
    const grain = p.per === 'inning' ? 'in an inning' : 'in a game'
    const who = name(p.playerId ?? p.batterId ?? p.pitcherId)
    return [join(`most ${label} ${grain} by ${who}`, team, scope0), join(who, `most ${label} ${grain}`, team, scope0)]
  }
  const who = p.kind === 'matchup' ? `${name(p.batterId)} vs ${name(p.pitcherId)}`
    : p.kind === 'against' ? '' : name(p.playerId ?? p.batterId ?? p.pitcherId)
  const off = p.kind === 'against' ? `off ${name(p.pitcherId)}` : ''
  for (const conds of conditionWords(p)) {
    for (const grain of GRAIN_WORDS[p.per]) {
      for (const side of who ? WHO_SIDE_WORDS[p.side] : SIDE_WORDS[p.side]) {
        for (const joiner of conds.length > 1 ? JOINERS : [' ']) {
          for (const sc of scope) {
            const stat = conds.join(joiner)
            out.push(join(who, who ? side : '', team, stat, grain, who ? '' : side, off, sc))
            if (team) out.push(join(who, who ? side : '', stat, grain, who ? '' : side, `for ${team}`, off, sc))
          }
        }
      }
    }
  }
  return [...new Set(out)]
}

/** A ranking's phrasings: "Most home runs by a pitcher 2026". */
export function leaderTexts(p: ParsedLeader): string[] {
  // "Most home runs" says an order; with none asked ("hr leaders") the board's own is "leaders".
  const title = leaderTitle(p).toLowerCase()
  const stat = title.replace(/^\S+\s+/, '')
  const side = p.side === 'pitching' ? 'by a pitcher' : p.side === 'hitting' ? 'by a batter' : ''
  const span = [p.career ? 'all time' : p.season ? String(p.season) : '', p.post ? 'playoffs' : ''].filter(Boolean).join(' ')
  const said = p.dir ? [`${title} ${span}`, `${title} ${side} ${span}`] : [`${stat} leaders ${span}`, `${stat} leaders ${side} ${span}`, `top ${stat} ${span}`]
  return [...new Set(said.map(t => t.replace(/\s+/g, ' ').trim()))]
}

export const findHref = (section: FinderSection, p: FindReading): string => (section === 'mlb'
  ? mlbFinderHref({ ...p, ignored: [] }) : wpblFinderHref(p))

// ─── Chips ──────────────────────────────────────────────────────────────────

export interface ChipContext {
  /** The seasons the section has on record, newest first. */
  seasons: readonly number[]
}

const option = (label: string, group: string, texts: string[], href: string | null, on = false): ChipOption[] =>
  (href ? [{ label, group, texts, href, on }] : [])

/** The chips of a reading, in the order the question reads. */
export function questionChips(section: FinderSection, reading: ChipReading, ctx: ChipContext): QuestionChip[] {
  return reading.kind === 'leader' ? leaderChips(section, reading.p, ctx) : findChips(section, reading.p, ctx)
}

function leaderChips(section: FinderSection, p: ParsedLeader, ctx: ChipContext): QuestionChip[] {
  const as = (q: ParsedLeader, label: string, group: string, on = false) => option(label, group, leaderTexts(q), leaderHref(section, q, { seasonCount: ctx.seasons.length }), on)
  const statLabel = (side: RankSide, field: string) => {
    const own = rankField(field, side)
    if (own) return own.label
    const s = side === 'overall' ? 'hitting' : side
    return finderFields(s, 'season', true).find(f => f.key === field)?.label ?? field
  }
  const chips: QuestionChip[] = [{
    key: 'stat', name: 'Stat', face: leaderTitle(p),
    options: () => boardFields(section, p.side).flatMap(field => {
      const q = { ...p, field, dir: p.dir && rankLowerBetter(p.side, field) === rankLowerBetter(p.side, p.field) ? p.dir : null }
      const advanced = !!rankField(field, p.side)
      return as(q, statLabel(p.side, field), advanced ? 'Advanced' : 'Box score', field === p.field)
    }),
    remove: null,
  }]
  // The other end of the same column: "Fewest" for "Most".
  const desc = p.dir ? p.dir === 'desc' : !rankLowerBetter(p.side, p.field)
  chips.push({
    key: 'order', name: 'Order', face: desc ? 'Highest first' : 'Lowest first',
    options: () => [...as({ ...p, dir: 'desc' }, 'Highest first', '', desc), ...as({ ...p, dir: 'asc' }, 'Lowest first', '', !desc)],
    remove: null,
  })
  if (p.season || p.career || ctx.seasons.length > 1) {
    chips.push({
      key: 'season', name: 'Season', face: p.career ? 'All time' : String(p.season ?? ctx.seasons[0] ?? 'This season'),
      options: () => [
        ...ctx.seasons.flatMap(y => as({ ...p, season: y, career: false }, String(y), '', !p.career && (p.season ?? ctx.seasons[0]) === y)),
        ...as({ ...p, season: null, career: true }, 'All time', '', p.career),
      ],
      remove: p.season || p.career ? () => as({ ...p, season: null, career: false }, '', '')[0] ?? null : null,
    })
  }
  if (p.post) chips.push({ key: 'post', name: 'Playoffs', face: 'Playoffs', options: () => [], remove: () => as({ ...p, post: false }, '', '')[0] ?? null })
  return chips
}

function findChips(section: FinderSection, p: FindReading, ctx: ChipContext): QuestionChip[] {
  const reg = regulation(section)
  const as = (q: FindReading, label: string, group = '', on = false) => option(label, group, findTexts(section, q), findHref(section, q), on)
  // A player's plate appearances left with only a split are read as their season there
  // (playerQuestion.ts), so a chip that takes the event away goes to that season line.
  const drop = (q: FindReading) => () => as(splitSeason(q), '')[0] ?? null
  const chips: QuestionChip[] = []

  // WHO: the players a named question asks about. Dropped, the question is everyone's.
  const ids = [p.kind === 'against' ? null : p.playerId ?? p.batterId, p.kind === 'matchup' || p.kind === 'against' ? p.pitcherId : null].filter((x): x is string => !!x)
  if (ids.length) {
    chips.push({
      key: 'who', name: 'Player', face: ids.map(id => p.names?.[id] ?? id).join(' vs '), options: () => [], fixed: !!(p.record || p.rank),
      // A record or a ranking without its player is another question entirely.
      remove: p.record || p.rank ? null : drop({ ...p, kind: undefined, playerId: null, batterId: null, pitcherId: null, names: undefined }),
    })
  }
  if (p.teamId) {
    chips.push({
      key: 'team', name: 'Team', face: teamName(section, p.teamId),
      options: () => sectionClubs(section).flatMap(c => as({ ...p, teamId: c.id, oppId: p.oppId === c.id ? null : p.oppId }, teamName(section, c.id), '', c.id === p.teamId)),
      remove: drop({ ...p, teamId: null }),
    })
  }

  // THE STAT: each condition but which inning, one chip a phrase ("0-2 count" is two conditions).
  const inn = p.conditions.findIndex(c => c.field === 'inn')
  describeFinderConditions(p.side, p, true).forEach((d, n) => {
    if (d.indices.includes(inn)) return
    const without = p.conditions.filter((_, i) => !d.indices.includes(i))
    const c = p.conditions[d.indices[0]]
    const swappable = d.indices.length === 1 && !SITUATION.has(c.field) && !p.record && !p.rank
    const ranked = p.record || p.rank
    chips.push({
      key: `stat-${n}`, name: SITUATION.has(c.field) ? 'Situation' : 'Stat',
      face: ranked ? `${p.rank?.rate ? 'Highest' : 'Most'} ${short(p.rank ? 'hitting' : p.side, p.rank ? 'season' : p.per, p.rank?.field ?? c.field)}` : conditionFace(p, d.indices, d.text),
      options: () => (swappable ? statGroupsFor(p).flatMap(g => g.fields.flatMap(f => {
        if (f.key === c.field) return as(p, f.label, g.label, true)
        // WHAT HAPPENED stays an event: "walk-off hit" becomes a walk-off home run or walk, never a
        // walk-off "pulled", which is a thing about the hit and is added beside it, not swapped in.
        if (p.per === 'pa' && isEvent(p, c) && !PA_EVENTS.has(f.key)) return []
        if (p.conditions.some(x => x.field === f.key) || SITUATION.has(f.key)) return []
        return as({ ...p, conditions: p.conditions.map((x, i) => (i === d.indices[0] ? swapField(p, x, f.key) : x)) }, f.label, g.label)
      })) : d.indices.length === 1 ? splitSwaps(p, d.indices[0]).flatMap(q => as(q, describeFinderConditions(q.side, { per: q.per, conditions: [q.conditions[d.indices[0]]] }, true)[0]?.text ?? '', '', q === p)) : []),
      remove: ranked ? null : without.length || ids.length || p.teamId ? drop({ ...p, conditions: without, bare: without.length ? p.bare : undefined }) : null,
    })
  })

  // THE GRAIN, and the side, where the same words read another way. Which others can ask every
  // condition is known without writing a word, so a chip with none is drawn as words (`fixed`).
  if (!p.record && !p.rank) {
    const asks = (side: FinderBoardSide, per: FinderPer) => {
      const keys = new Set(finderFields(side, per, plays(section)).map(f => f.key))
      return p.conditions.every(c => keys.has(c.field))
    }
    // A team's game has no player in it and no arm to face, so a question with either is never one.
    const pers = GRAIN_ORDER.filter(per => per !== p.per && asks(p.side, per) && (per !== 'club' || (!ids.length && !p.hand)))
    chips.push({
      key: 'grain', name: 'Search by', face: GRAIN_FACE[p.per], mode: true, fixed: !pers.length,
      options: () => GRAIN_ORDER.flatMap(per => {
        if (per === p.per) return as(p, GRAIN_FACE[per], '', true)
        if (!pers.includes(per)) return []
        return as({ ...p, per, conditions: p.conditions.map(c => regrain(p, c, per)) }, GRAIN_FACE[per])
      }),
      remove: null,
    })
    if (!ids.length) {
      const sides = sidesOf(section).filter(side => side !== p.side && asks(side, p.per))
      chips.push({
        key: 'side', name: 'Side', face: SIDE_FACE[p.side], mode: true, fixed: !sides.length,
        options: () => sidesOf(section).flatMap(side => {
          if (side === p.side) return as(p, SIDE_FACE[side], '', true)
          return sides.includes(side) ? as({ ...p, side, teamId: p.teamId }, SIDE_FACE[side]) : []
        }),
        remove: null,
      })
    }
  }

  // WHERE AND WHEN.
  const teamOptions = (key: 'oppId', none: string) => [
    ...sectionClubs(section).filter(c => c.id !== p.teamId).flatMap(c => as({ ...p, [key]: c.id }, teamName(section, c.id), '', p[key] === c.id)),
    ...(p[key] ? as({ ...p, [key]: null }, none) : []),
  ]
  if (p.oppId) chips.push({ key: 'opp', name: 'Opponent', face: `vs ${teamName(section, p.oppId)}`, options: () => teamOptions('oppId', 'Any opponent'), remove: drop({ ...p, oppId: null }) })
  if (p.venue !== 'any') {
    chips.push({
      key: 'venue', name: 'Where', face: p.venue === 'home' ? 'At home' : 'On the road',
      options: () => [...as({ ...p, venue: 'home' }, 'At home', '', p.venue === 'home'), ...as({ ...p, venue: 'away' }, 'On the road', '', p.venue === 'away')],
      remove: drop({ ...p, venue: 'any' }),
    })
  }
  const handFace = (h: 'L' | 'R') => (p.side === 'pitching' ? `vs ${h}HB` : `vs ${h}HP`)
  const handOk = plays(section) && (p.per === 'pa' || (p.per === 'season' && p.side === 'hitting'))
  if (p.hand) {
    chips.push({
      key: 'hand', name: p.side === 'pitching' ? "Batter's side" : "Pitcher's hand", face: handFace(p.hand),
      options: () => [...as({ ...p, hand: 'L' }, handFace('L'), '', p.hand === 'L'), ...as({ ...p, hand: 'R' }, handFace('R'), '', p.hand === 'R')],
      remove: drop({ ...p, hand: null }),
    })
  }
  const innOk = plays(section) && (p.per === 'pa' || p.per === 'inning' || (p.per === 'season' && p.side === 'hitting'))
  if (inn >= 0) {
    const c = p.conditions[inn]
    chips.push({
      key: 'inning', name: 'Inning', face: inningFace(c, reg),
      options: () => inningOptions(p, inn, reg).flatMap(o => as(o.q, o.label, o.group, o.on)),
      remove: drop({ ...p, conditions: p.conditions.filter((_, i) => i !== inn) }),
    })
  }
  for (const cut of describeFinderCuts(p.side, p)) {
    if (cut.key === 'hand') continue
    const cleared: Partial<FindReading> = cut.key === 'span' ? { from: null, to: null } : { [cut.key]: null }
    chips.push({ key: `cut-${cut.key}`, name: 'When', face: cut.text, options: () => [], remove: drop({ ...p, ...cleared }) })
  }
  if (p.season || ctx.seasons.length > 1) {
    chips.push({
      key: 'season', name: 'Season', face: String(p.season ?? ctx.seasons[0] ?? 'This season'),
      options: () => ctx.seasons.flatMap(y => as({ ...p, season: y }, String(y), '', (p.season ?? ctx.seasons[0]) === y)),
      remove: p.season ? drop({ ...p, season: null }) : null,
    })
  }
  if (p.post) chips.push({ key: 'post', name: 'Playoffs', face: 'Playoffs', options: () => [], remove: drop({ ...p, post: false }) })

  // THE PIECES NOT SAID YET, in one menu: an opponent, the other player's arm, an inning.
  chips.push({
    key: 'add', name: 'Add', face: '',
    options: () => [
      ...(p.oppId ? [] : sectionClubs(section).filter(c => c.id !== p.teamId).flatMap(c => as({ ...p, oppId: c.id }, `vs ${teamName(section, c.id)}`, 'Opponent'))),
      ...(p.hand || !handOk ? [] : (['L', 'R'] as const).flatMap(h => as({ ...p, hand: h }, handFace(h), p.side === 'pitching' ? "Batter's side" : "Pitcher's hand"))),
      // A HITTER'S SEASON WITH AN INNING has no words of its own ("hr vs lhp 7th inning or later" is
      // the plate appearances), so each inning is offered at both grains and the first that reads
      // back is kept (`settleOptions`); the chips then say the grain it became.
      ...(inn >= 0 || !innOk ? [] : inningOptions(p, -1, reg).flatMap(o => [
        ...as(o.q, o.label, 'Inning'),
        ...(p.per === 'season' && !p.conditions.some(c => !Number.isInteger(c.value) || c.value > 1) ? as(atPlate(o.q), o.label, 'Inning') : []),
      ])),
      ...(p.venue !== 'any' ? [] : [...as({ ...p, venue: 'home' }, 'At home', 'Where'), ...as({ ...p, venue: 'away' }, 'On the road', 'Where')]),
    ],
    remove: null,
  })
  // HOW IT IS COUNTED FIRST, as Find's board puts its switches over the question ("Hitting · Games"),
  // then the question in the order it reads ("Kelsie Whitmore · Home runs · 2026 · vs LHP · 7th+"),
  // and the plus last. At the end, the side and the grain read as two more pieces of the question.
  const rank = (k: string) => CHIP_ORDER.findIndex(p => k === p || k.startsWith(`${p}-`))
  return chips.map((c, i) => ({ c, i })).sort((x, y) => rank(x.c.key) - rank(y.c.key) || x.i - y.i).map(x => x.c)
}
const CHIP_ORDER = ['side', 'grain', 'who', 'team', 'stat', 'season', 'opp', 'venue', 'hand', 'inning', 'cut', 'post', 'add']

/** The stats a reading's condition can become, under the picker's headings. Not the stored tracked
 *  figures (Find's own picker offers them): the search has no words for them yet, so a chip that
 *  wrote one would write a question the search box could not read back. */
function statGroupsFor(p: FindReading) {
  return finderFieldGroups(p.side, p.per, true, !!p.byClub, false)
}

// A COUNT KEEPS ITS NUMBER when it becomes another count ("2 hr games" to "2 hit games"); a rate, a
// yes-or-no or anything else starts where Find's own picker starts it.
const RATE_STARTS: Record<string, number> = { avg: 300, obp: 400, slg: 500, ops: 900, era: 300, whip: 120, fpct: 980 }
function swapField(p: FindReading, c: FinderCondition, field: string): FinderCondition {
  const counts = (k: string) => !(k in RATE_STARTS) && k !== 'ip'
  if (counts(c.field) && counts(field) && Number.isInteger(c.value)) {
    // The low end of a "fewer is better" stat is asked as at most.
    const op = c.op === 'eq' ? 'eq' : finderLowerBetter(p.side, field) === finderLowerBetter(p.side, c.field) ? c.op : c.op === 'gte' ? 'lte' : 'gte'
    return { field, op, value: c.value }
  }
  const lower = finderLowerBetter(p.side, field)
  return { field, op: lower ? 'lte' : 'gte', value: RATE_STARTS[field] ?? (field === 'ip' ? 15 : 1) }
}

/** The same question at the plate appearance: one player's is the batter's or the pitcher's there. */
function atPlate(p: FindReading): FindReading {
  if (!p.playerId) return { ...p, per: 'pa' }
  return { ...p, per: 'pa', playerId: null, ...(p.side === 'pitching' ? { pitcherId: p.playerId } : { batterId: p.playerId }) }
}

/** One plate appearance's event is one; a count over a game is at least the number asked. */
function regrain(p: FindReading, c: FinderCondition, per: FinderPer): FinderCondition {
  if (SITUATION.has(c.field)) return c
  if (per === 'pa') return c.op === 'gte' && c.value > 1 ? { ...c, value: 1 } : c
  return c
}

/** Which inning: each one, each from there on, and extras. */
function inningOptions(p: FindReading, at: number, reg: number): { q: FindReading; label: string; group: string; on: boolean }[] {
  const now = at >= 0 ? p.conditions[at] : null
  const set = (c: FinderCondition) => ({ ...p, conditions: at >= 0 ? p.conditions.map((x, i) => (i === at ? c : x)) : [...p.conditions, c] })
  const out: { q: FindReading; label: string; group: string; on: boolean }[] = []
  const same = (c: FinderCondition) => !!now && now.op === c.op && now.value === c.value
  for (let n = 1; n <= reg; n++) { const c: FinderCondition = { field: 'inn', op: 'eq', value: n }; out.push({ q: set(c), label: ordinal(n), group: 'One inning', on: same(c) }) }
  for (let n = 2; n <= reg; n++) { const c: FinderCondition = { field: 'inn', op: 'gte', value: n }; out.push({ q: set(c), label: `${ordinal(n)} or later`, group: 'From there on', on: same(c) }) }
  const x: FinderCondition = { field: 'inn', op: 'gte', value: reg + 1 }
  out.push({ q: set(x), label: 'Extra innings', group: 'From there on', on: same(x) })
  return out
}

// ─── Checking ───────────────────────────────────────────────────────────────

/**
 * The link of the row the box would put first for `text`, among the readers a chip's words can
 * reach, in the box's own group order (searchReaders.ts): a batter against a pitcher, a play's
 * record, then the question readers but Find, a named player's question, then a Find question. `named` is
 * the section's player questions for the text, which only it can read (it holds the roster).
 */
export function boxTopHref(section: FinderSection, text: string, named: readonly PlayerQuestionRow[] = [], seasonCount?: number): string | null {
  const matchup = named.find(r => r.matchup)
  if (matchup) return matchup.href
  if (section === 'wpbl' && paRecordQuestion(section, text)) return null
  const ahead = questionRows(section, text, { seasonCount }, rd => rd.kind !== 'finder')[0]
  if (ahead) return ahead.href
  const own = named.find(r => !r.matchup)
  if (own) return own.href
  return questionRows(section, text, {}, rd => rd.kind === 'finder')[0]?.href ?? null
}

/** The link the box's top row would open for `text` under the reader in question, or null. */
export type TopHref = (text: string) => string | null | Promise<string | null>

/**
 * A menu's options with the words that reach each one, and without those no words reach. The
 * phrasing that read back for the last option is tried first for the next, since a menu's options
 * are one question with one piece changed and nearly always read the same way.
 */
/**
 * Whether two links ask the same question. A Find link keeps its conditions in the order they were
 * typed, since the first is the board's headline ("bases loaded home run" and "home run bases loaded"
 * are one question with two headlines), so the parts of `q` are compared as a set.
 */
export function sameQuestion(a: string | null, b: string | null): boolean {
  if (!a || !b) return false
  const norm = (href: string) => {
    const [path, query = ''] = href.split('?')
    // A Find link's `sort` is the figure its answer leads with ("Lee hr vs LHP"), not part of the
    // question: the same split asked with an inning added is the same line. On a table it is the stat.
    const find = new URLSearchParams(query).get('board') === 'find'
    const params = [...new URLSearchParams(query)].filter(([k]) => !(find && k === 'sort'))
      .map(([k, v]) => (k === 'q' ? [k, v.split('~').sort().join('~')] : [k, v]))
    return `${path}?${params.sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => `${k}=${v}`).join('&')}`
  }
  return a === b || norm(a) === norm(b)
}

const MAX_TRIES = 16

export async function settleOptions(options: ChipOption[], top: TopHref): Promise<(ChipOption & { text: string })[]> {
  const out: (ChipOption & { text: string })[] = []
  let lead = 0
  for (const o of options) {
    if (o.on) { out.push({ ...o, text: '' }); continue }
    // One choice offered two ways (an inning at a season and at a plate appearance): the first kept.
    if (out.some(x => x.group === o.group && x.label === o.label)) continue
    // A FEW TRIES A CHOICE. A question with a team, an arm and two conditions has a couple of hundred
    // phrasings, and a choice no words reach would try every one of them: a menu with many of those
    // took seconds on a slow phone. The phrasing that reads is nearly always the first or the one the
    // last choice used.
    const order = [o.texts[lead], ...o.texts.filter((_, i) => i !== lead)].filter((t): t is string => !!t).slice(0, MAX_TRIES)
    for (const t of order) {
      if (sameQuestion(await top(t), o.href)) {
        out.push({ ...o, text: t })
        lead = Math.max(0, o.texts.indexOf(t))
        break
      }
    }
  }
  return out
}
