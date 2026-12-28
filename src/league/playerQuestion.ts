import { finderCutsOf, PA_SEASON_KEYS, PIT_PA_SEASON_KEYS, pitchingPaSeasonKey, SITUATION_KEYS, type FinderBoardSide, type FinderCondition, type FinderPer, type FinderVenue } from './finder'
import { handAskedBy, isQuestionWord, parseClubScope, parseFinderText, parseLeaderText, parseRecordQuestion, takeBareStat, type FinderClubAlias } from './finderParse'
import { editDistance, foldName } from '../lib/fuzzyName'

/**
 * A Find question that names players: "Sato vs hunters", "Whitmore off Schroder", "Whitmore 2-hit
 * games", "Sato strikeouts in an inning".
 *
 * WHY A SEPARATE READER. The Find parser (finderParse.ts) knows the grammar of a question and nothing
 * about either section's roster, which is what keeps it pure and shared. A name is the opposite: it
 * means something only against one league's players, and whether "Sato vs Whitmore" is a batter
 * against a pitcher depends on who hits and who pitches. So the names are found here, against the
 * roster the section hands in, taken out of the text, and what is left goes to the Find parser
 * unchanged, so the rest of the question means exactly what it means without a name in it.
 *
 * THREE SHAPES. Two players, a batter and a pitcher: their plate appearances (the matchup). One player
 * and a stat question: that question asked of their lines. One player and only a team or a place:
 * their games against that team, or at home, and their season against it.
 *
 * A NAME IS MATCHED WHOLE OR BY ITS SURNAME, never by a first name alone, which is far more often
 * shared, and never where the surname is itself a word questions are made of ("Home", a stat, a
 * team's name): only the full name finds that player.
 */

export interface RosterPlayer {
  id: string
  name: string
  /** Has come to the plate, so can be a batter or a hitter's subject. */
  hits: boolean
  /** Has pitched, so can be a pitcher or a pitcher's subject. */
  pitches: boolean
  /** The side a two-way player plays most (more plate appearances than batters faced, or fewer),
   *  which goes first. Absent reads as hitting. */
  lean?: 'hitting' | 'pitching'
}

export interface PlayerQuestion {
  /** A batter against a pitcher, one player's stat question, one player against a team, or every
   *  batter's season against one pitcher (`pitcherId`). */
  kind: 'matchup' | 'player' | 'club' | 'against'
  /** Against one pitcher with a stat and no number ("hr off Whitmore"): the batters ranked by it. */
  rank?: { field: string; rate: boolean }
  side: FinderBoardSide
  per: FinderPer
  conditions: FinderCondition[]
  teamId: string | null
  oppId: string | null
  venue: FinderVenue
  season: number | null
  /** One player, at a game, a season or a pitcher's inning. */
  playerId: string | null
  /** The matchup's two, at a plate appearance; one of them alone when one player is asked there. */
  batterId: string | null
  pitcherId: string | null
  /** The player's most of one stat at a grain ("most hr in a game by Whitmore"): the condition is
   *  at least one, and Find's order is the answer. */
  record?: boolean
  /** A span, the last N games or the other player's arm (`FinderQuery`), when said. */
  from?: string | null
  to?: string | null
  last?: number | null
  hand?: 'L' | 'R' | null
  /** Extra-inning games, a doubleheader's, or the best stretch of N games (`FinderQuery`). */
  extra?: boolean | null
  dh?: 'any' | 1 | 2 | null
  stretch?: number | null
  /** The one stat said beside who and where ("Lee avg vs LHP"): the figure of the line the row
   *  names and its answer leads with. The line itself is the same with or without it. */
  stat?: string | null
}

const cutsOf = finderCutsOf

const CONNECTORS = new Set(['vs', 'vs.', 'versus', 'v', 'v.', 'against', 'off', 'facing', 'faced', 'and', 'or', '&'])
// The words that make the one player named the pitcher being faced: "3 hits off Whitmore".
const AGAINST = new Set(['vs', 'vs.', 'versus', 'v', 'v.', 'against', 'off', 'facing', 'faced'])
const RATES = new Set(['avg', 'obp', 'slg', 'ops'])
const MAX_READINGS = 4

interface Span { from: number; to: number; ids: string[]; whole: boolean }

/** Every name in the words, as spans of word positions, longest first, at most two that do not overlap. */
function findNames(words: string[], raw: string[], roster: readonly RosterPlayer[], clubWords: ReadonlySet<string>): Span[] {
  const found: Span[] = []
  for (const p of roster) {
    const parts = foldName(p.name).split(' ').filter(Boolean)
    if (!parts.length) continue
    const surname = parts[parts.length - 1]
    // "Whitmore's": the possessive goes, but only where it was typed with its apostrophe, or "Hunters"
    // would find a player called Hunter.
    const word = (i: number) => (/['’]s$/i.test(raw[i]) ? words[i].replace(/s$/, '') : words[i])
    for (let i = 0; i < words.length; i++) {
      if (parts.length > 1 && parts.every((w, j) => (j === parts.length - 1 ? word(i + j) : words[i + j]) === w)) {
        found.push({ from: i, to: i + parts.length, ids: [p.id], whole: true })
      } else if (word(i) === surname && surname.length >= 3 && !clubWords.has(surname) && !isQuestionWord(surname)) {
        found.push({ from: i, to: i + 1, ids: [p.id], whole: false })
      }
    }
  }
  // The same words naming several players (two Satos) are one span with each of them; a whole name
  // beats a surname that is part of it.
  const merged: Span[] = []
  for (const s of found) {
    const same = merged.find(m => m.from === s.from && m.to === s.to && m.whole === s.whole)
    if (same) { if (!same.ids.includes(s.ids[0])) same.ids.push(s.ids[0]) } else merged.push({ ...s, ids: [...s.ids] })
  }
  merged.sort((a, b) => (b.to - b.from) - (a.to - a.from) || Number(b.whole) - Number(a.whole) || a.from - b.from)
  const taken: Span[] = []
  for (const s of merged) {
    if (taken.length === 2) break
    if (taken.some(t => s.from < t.to && t.from < s.to)) continue
    taken.push(s)
  }
  return taken.sort((a, b) => a.from - b.from)
}

// WORDS AROUND A PLAYER'S QUESTION THAT ASK NOTHING (Dec 6, 2026 probe of the live box). "Whitmore
// stats vs RHP" dropped the split, "Whitmore stats at home" answered steals of home, and "how did
// Whitmore do vs Sato" found nothing, where each without the extra words answers. "Season high" and
// "career high" are the most in one game, as `normalize` reads them for the rankings.
const PLAYER_FILLER = /(?<![a-z])(?:stats?|statistics|numbers|stat\s+line|splits?)(?![a-z])/g
const HOW_DID = /^\s*how\s+(?:did|does|do|has|have|is|was)\s+(.+?)\s+(?:do|did|done|doing|hit|hitting|fare|fared|pitch|pitched)(?=\s|$)/
export function askedOfPlayer(text: string): string {
  let t = text.trim().replace(/\?+$/, '').replace(HOW_DID, '$1')
  const kept = t.replace(PLAYER_FILLER, ' ').replace(/\s+/g, ' ').trim()
  // The filler goes only from a longer question: "Whitmore stats" alone is the player's line.
  if (kept.split(' ').length >= 2) t = kept
  return t.replace(/(?<![a-z])(season|career)[\s-]+(?:highs?|bests?)\s+(?:in\s+|for\s+)?([a-z][a-z ]*?)\s*$/i,
    (_m: string, span: string, stat: string) => `most ${stat} in a game${span.toLowerCase() === 'career' ? ' ever' : ''}`)
}

/**
 * Every reading of `text` as a Find question about named players, best first, or an empty list when
 * it names none, or names one with nothing asked about them (a plain name is the name search's).
 */
export function parsePlayerQuestion(
  text: string, roster: readonly RosterPlayer[], clubs: readonly FinderClubAlias[],
  sides: readonly FinderBoardSide[], opts: { plays?: boolean; regulationInnings?: number } = {},
): PlayerQuestion[] {
  const raw = askedOfPlayer(text).split(/\s+/).filter(Boolean)
  const words = raw.map(w => foldName(w))
  const clubWords = new Set(clubs.flatMap(c => c.names.flatMap(n => foldName(n).split(' '))))
  const spans = findNames(words, raw, roster, clubWords)
  if (!spans.length) return []
  const byId = new Map(roster.map(p => [p.id, p]))
  const inSpan = (i: number) => spans.some(s => i >= s.from && i < s.to)
  const out: PlayerQuestion[] = []
  const blank = { teamId: null, oppId: null, venue: 'any' as FinderVenue, season: null, playerId: null, batterId: null, pitcherId: null }

  if (spans.length === 2) {
    // THE MATCHUP. Whatever joins the two ("vs", "off", "facing") says nothing the roles do not, so it
    // goes; which is the batter is who hits and who pitches, the first named when both could be either.
    const rest = raw.filter((w, i) => !inSpan(i) && !CONNECTORS.has(w.toLowerCase())).join(' ')
    let asked: { side: FinderBoardSide; conditions: FinderCondition[]; teamId: string | null; oppId: string | null; venue: FinderVenue; season: number | null }[]
    if (!rest.trim()) asked = [{ side: 'hitting', conditions: [], teamId: null, oppId: null, venue: 'any', season: null }]
    else {
      const read = parseFinderText(`${rest} in a plate appearance`, clubs, sides, opts).filter(p => p.per === 'pa' && !p.ignored.length)
      const scope = read.length ? null : parseClubScope(rest, clubs)
      asked = read.length ? read.slice(0, 1)
        : scope ? [{ side: 'hitting', conditions: [], teamId: scope.teamIds[0], oppId: scope.oppIds[0], venue: scope.venue, season: scope.season }]
        : []
    }
    for (const a of spans[0].ids) {
      for (const b of spans[1].ids) {
        const A = byId.get(a)!, B = byId.get(b)!
        // Both ways round possible (two two-way players): the one leaning to the plate bats, and the
        // first named when neither tells them apart.
        const ab = A.hits && B.pitches, ba = A.pitches && B.hits
        const pair = ab && ba ? (A.lean === 'pitching' && B.lean !== 'pitching' ? [B, A] : [A, B])
          : ab ? [A, B] : ba ? [B, A] : null
        if (!pair || pair[0].id === pair[1].id) continue
        for (const q of asked) {
          out.push({ ...blank, ...q, kind: 'matchup', per: 'pa', batterId: pair[0].id, pitcherId: pair[1].id })
        }
      }
    }
    return out.slice(0, MAX_READINGS)
  }

  const rest = raw.filter((_w, i) => !inSpan(i)).join(' ')
  if (!rest.trim()) return []
  const ids = spans[0].ids

  // AGAINST ONE PITCHER: "3 hits off Whitmore", "hr off Whitmore", "avg against Schroder". The word
  // before the name makes the named player the one being faced, so the question is every batter's
  // season against them, summed from the plate appearances (`seasonFromPas`), which only a section
  // reading its plays can sum. Until Nov 10, 2026 "off Whitmore" was a word left over, and no row came.
  const lead = spans[0].from > 0 ? raw[spans[0].from - 1].toLowerCase() : ''
  const pitchers = ids.filter(id => byId.get(id)!.pitches)
  if (opts.plays && sides.includes('hitting') && AGAINST.has(lead) && pitchers.length) {
    const asked = raw.filter((_w, i) => !inSpan(i) && i !== spans[0].from - 1).join(' ')
    // A count: the batters with at least that many off them over the season.
    const counted = parseFinderText(`${asked} on the season`, clubs, ['hitting'], opts)
      .filter(p => p.per === 'season' && !p.bare && !p.ignored.length && p.conditions.length && p.conditions.every(c => PA_SEASON_KEYS.has(c.field)))
      .slice(0, 1)
    // A stat alone: who has the most off them. A rate brings its own small bar, five trips.
    const ranked = counted.length ? [] : parseLeaderText(asked)
      .filter(p => p.side === 'hitting' && PA_SEASON_KEYS.has(p.field) && p.dir !== 'asc' && !p.career)
      .slice(0, 1)
    for (const id of pitchers) {
      for (const r of counted) {
        out.push({ ...blank, kind: 'against', side: 'hitting', per: 'season', conditions: r.conditions,
          teamId: r.teamId, oppId: r.oppId, venue: r.venue, season: r.season, ...cutsOf(r), pitcherId: id })
      }
      for (const r of ranked) {
        const rate = RATES.has(r.field)
        out.push({ ...blank, kind: 'against', side: 'hitting', per: 'season', season: r.season, pitcherId: id,
          conditions: [{ field: r.field, op: 'gte', value: 1 }, ...(rate ? [{ field: 'pa', op: 'gte' as const, value: 5 }] : [])],
          rank: { field: r.field, rate } })
      }
    }
    if (out.length) return out.slice(0, MAX_READINGS)
  }

  // A side the player has lines on: a pitcher's strikeouts, a hitter's hits. Fielding is anyone who plays.
  const plays = (p: RosterPlayer, side: FinderBoardSide) => (side === 'pitching' ? p.pitches : side === 'hitting' ? p.hits : p.hits || p.pitches)

  // Not a stat said with no number ("Lee hr"): the name search's row answers that with the player's
  // total, and the record, against and line-vs-team readings below own the rest of its phrasings.
  const read = parseFinderText(rest, clubs, sides, opts).filter(p => !p.ignored.length && !p.bare && !(p.per === 'inning' && p.side === 'hitting'))
  // A RATE IN A SPLIT: "Lee avg with RISP", "Lee ops in the 9th", "Sato era in the 7th". The rate is
  // the word the split's reading leaves over, so it is taken first, and the split is the season line
  // below with the rate named (`stat`). Until Dec 6, 2026 the rate made it no question at all. A
  // pitcher's ERA in a situation has no meaning (`pitchingEraCut`), so it names the OPS against.
  const rated = read.length || !opts.plays ? null : takeBareStat(rest)
  let splitRead = false
  for (const side of ['hitting', 'pitching'] as const) {
    const said = rated?.fields[side]
    if (!rated || !said || !sides.includes(side)) continue
    const split = parseFinderText(rated.rest, clubs, [side], opts).find(p => !p.ignored.length && !p.bare && p.per === 'pa'
      && p.conditions.length > 0 && p.conditions.every(c => SITUATION_KEYS.has(c.field)))
    if (!split) continue
    const stat = side === 'hitting' || pitchingPaSeasonKey(said, split.conditions) ? said
      : PIT_PA_SEASON_KEYS.has(said) ? 'oops' : null
    if (!stat) continue
    for (const id of ids.filter(id => plays(byId.get(id)!, side))) {
      splitRead = true
      out.push({ ...blank, kind: 'player', side, per: 'season', conditions: split.conditions, stat,
        teamId: split.teamId, oppId: split.oppId, venue: split.venue, season: split.season, ...cutsOf(split), playerId: id })
    }
  }
  if (splitRead) return out.slice(0, MAX_READINGS)
  if (read.length) {
    for (const id of ids) {
      const p = byId.get(id)!
      // The parser's own order, not the player's lean: the stat already says whose question it is
      // ("2-hit games" is a hitter's, even of a two-way player who pitches more).
      for (const r of read) {
        if (!plays(p, r.side)) continue
        // A SPLIT ALONE IS A SEASON LINE: "Lee ahead in the count", "Lee with RISP" ask how they hit
        // there, which the season summed from those trips answers (`seasonFromPas`), slash line and
        // all. Until Dec 2026 it listed the plate appearances, and the reader did the sums. The list
        // stays beside it. A pitcher's too, since Dec 2026: "Sato with RISP" is the line held to there.
        if (r.per === 'pa' && r.side !== 'fielding' && r.conditions.length && r.conditions.every(c => SITUATION_KEYS.has(c.field))) {
          out.push({ ...blank, kind: 'player', side: r.side, per: 'season', conditions: r.conditions,
            teamId: r.teamId, oppId: r.oppId, venue: r.venue, season: r.season, ...cutsOf(r), playerId: id })
        }
        const own = r.per === 'pa' ? (r.side === 'pitching' ? { pitcherId: id } : { batterId: id }) : { playerId: id }
        out.push({ ...blank, kind: 'player', side: r.side, per: r.per, conditions: r.conditions,
          teamId: r.teamId, oppId: r.oppId, venue: r.venue, season: r.season, ...cutsOf(r), ...own })
      }
    }
    return out.slice(0, MAX_READINGS)
  }

  // A RECORD OF THEIR OWN: "most hr in a game by Whitmore", "Sato's most strikeouts in an inning".
  // Their lines, ranked by the stat, so the first row is the answer.
  // WPBL's alone (see above), which reads its plays: the play-log counts are records too.
  const records = parseRecordQuestion(rest.replace(/(?<![a-z])by(?![a-z])/gi, ' '), clubs, { plays: true })
    .filter(r => sides.includes(r.side) && !(r.per === 'inning' && r.side === 'hitting') && (r.per !== 'inning' || opts.plays))
  if (records.length) {
    for (const id of ids) {
      const p = byId.get(id)!
      for (const r of records) {
        if (!plays(p, r.side)) continue
        out.push({ ...blank, kind: 'player', record: true, side: r.side, per: r.per,
          conditions: [{ field: r.field, op: 'gte', value: 1 }],
          teamId: r.teamId, oppId: r.oppId, venue: r.venue, season: r.season, playerId: id })
      }
    }
    return out.slice(0, MAX_READINGS)
  }

  // ONLY WHO AND WHERE: "Sato vs hunters", "Whitmore at home". The player's games there, and the
  // season there beside it, on each side the player has lines on, the side they play most first.
  // A stat said bare ("Sato ERA vs Queens") picks the side, and asks the season there first, since
  // that line is the one with the stat on it. Without this the stat was the leftover word that made it
  // no question at all.
  const bare = parseClubScope(rest, clubs) ? null : takeBareStat(rest)
  const scope = parseClubScope(bare ? bare.rest : rest, clubs)
  if (!scope) return []
  // THE HAND CAN SAY WHICH SIDE: only a hitter faces an LHP. "Jaida Lee stats vs LHP" led with the
  // line against left-handed batters, since a two-way player who pitches more reads as a pitcher
  // (Dec 28, 2026). A player with no lines on that side keeps their own.
  const asks = handAskedBy(rest)
  for (const id of ids) {
    const p = byId.get(id)!
    const lines: FinderBoardSide[] = bare ? bare.sides.filter(s => plays(p, s))
      : p.pitches && !p.hits ? ['pitching'] : p.hits && !p.pitches ? ['hitting']
      : p.lean === 'pitching' ? ['pitching', 'hitting'] : ['hitting', 'pitching']
    const own = asks && lines.includes(asks) ? [asks] : lines
    // A pitcher's season against one side is summed from the trips, which carry no decisions.
    const statFor = (side: FinderBoardSide): string | undefined => {
      const f = bare?.fields[side as 'hitting' | 'pitching']
      return f && (side !== 'pitching' || !scope.hand || pitchingPaSeasonKey(f, [])) ? f : undefined
    }
    for (const side of own.filter(s => sides.includes(s))) {
      // Against one arm, the season summed from the plate appearances, the grain that knows the arm
      // (FinderQuery.hand): the pitcher's arm for a hitter, the batter's side for a pitcher.
      const pers: FinderPer[] = scope.hand ? (side === 'hitting' ? ['season'] : opts.plays ? ['season'] : [])
        : scope.per ? [scope.per] : bare ? ['season', 'game']
        // One game ("Whitmore last game") is that game's line; a season of it is the same line again.
        : scope.last === 1 ? ['game'] : ['game', 'season']
      for (const per of pers) {
        for (const teamId of scope.teamIds) {
          for (const oppId of scope.oppIds) {
            if (teamId && teamId === oppId) continue
            const who = per === 'pa' ? (side === 'pitching' ? { pitcherId: id } : { batterId: id }) : { playerId: id }
            out.push({ ...blank, kind: 'club', side, per, conditions: [], teamId, oppId, venue: scope.venue, season: scope.season, ...cutsOf(scope), ...who,
              ...(statFor(side) ? { stat: statFor(side) } : {}) })
          }
        }
      }
    }
  }
  return out.slice(0, MAX_READINGS)
}

/** A name the typed words may mean, and the words with it written in full. */
export interface NameSuggestion { id: string; name: string; text: string }

/**
 * The players a typed question may be reaching for, so a name is picked rather than spelled. A
 * question reads a name only whole or by its exact surname (`findNames`), so "hond" and "hondra"
 * asked everyone and said nothing about why, and "Sato" picked one of two Satos with no way to say
 * which. Three shapes, at most `max`: the last word typed so far is the start of a name ("hond"); a
 * word is a slip from a surname ("hondars", by `editDistance`); a surname is shared, so each holder is
 * offered whole. A word that is part of a question ("hits", a team) is never read as a name, and a
 * name already typed whole and alone is left be.
 */
export function nameSuggestions(text: string, roster: readonly RosterPlayer[], clubs: readonly FinderClubAlias[], max = 3): NameSuggestion[] {
  const raw = text.trim().split(/\s+/).filter(Boolean)
  if (!raw.length) return []
  const words = raw.map(w => foldName(w))
  const clubWords = new Set(clubs.flatMap(c => c.names.flatMap(n => foldName(n).split(' '))))
  const spans = findNames(words, raw, roster, clubWords)
  const shared = new Set(spans.flatMap(s => (s.whole || s.ids.length === 1 ? [] : s.ids)))
  const taken = spans.filter(s => s.whole || s.ids.length === 1)
  const inTaken = (i: number) => taken.some(s => i >= s.from && i < s.to)
  const writeIn = (i: number, name: string) => [...raw.slice(0, i), name, ...raw.slice(i + 1)].join(' ')
  const out: NameSuggestion[] = []
  const add = (p: RosterPlayer, i: number) => {
    if (out.length < max && !out.some(o => o.id === p.id)) out.push({ id: p.id, name: p.name, text: writeIn(i, p.name) })
  }
  const last = raw.length - 1
  const open = /\s$/.test(text) ? -1 : last
  const surnameOf = (p: RosterPlayer) => { const parts = foldName(p.name).split(' '); return parts[parts.length - 1] }
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (inTaken(i) || w.length < 2 || clubWords.has(w)) continue
    // A surname two players share: each of them, whole.
    if (shared.size) { for (const p of roster) if (shared.has(p.id) && surnameOf(p) === w) add(p, i) }
    if (isQuestionWord(w)) continue
    // Still being typed: the start of a first name or a surname, three letters at least.
    if (i === open && w.length >= 3) {
      for (const p of roster) if (foldName(p.name).split(' ').some(part => part.startsWith(w) && part !== w)) add(p, i)
    }
    // A slip: one edit in a short surname, two in a long one, never under four letters.
    if (w.length >= 4) {
      const allow = w.length < 7 ? 1 : 2
      for (const p of roster) { const s = surnameOf(p); if (s !== w && editDistance(w, s, allow) <= allow) add(p, i) }
    }
  }
  return out
}
