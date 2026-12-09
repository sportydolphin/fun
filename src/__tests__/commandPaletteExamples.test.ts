// The empty box's Suggestions are the search's manual, and each one promises an answer. A parser
// change that stops one answering would leave the manual teaching a phrasing that finds nothing,
// which nobody would report. Each example is pinned to the row it is there to show; the plain names
// and the page are answered by the sections' own searches and the page list, not by a parser here.

import { describe, expect, it } from 'vitest'
import { PALETTE_EXAMPLES, exampleCard } from '../CommandPalette'
import { clubPageSuggestions, definitionSuggestions, finderSuggestions, leaderSuggestions, matchupSuggestions, playerQuestionRows, positionRankSuggestions, recordSuggestions, scopedRankSuggestions, sectionClubs, teamRankSuggestions } from '../finderSearch'
import { mightBeFinderQuestion } from '../finderGate'
import { parseCompareText, parseGameQuery, parseLeagueText, typedPart, typedStat } from '../league/finderParse'
import type { NavSection } from '../sectionNav'
import { parseFirstText } from '../league/firsts'
import { paRecordQuestion } from '../finderSearch'

type Shows = 'name' | 'stat' | 'part' | 'leader' | 'team' | 'game' | 'series' | 'compare' | 'find' | 'first' | 'pa_record' | 'club' | 'term' | 'page'
  | 'player' | 'matchup' | 'position' | 'scoped' | 'record' | 'league'

// The names a player question reads in the examples. The live box reads every player; this is the floor.
const ROSTER = [
  { id: 'kw', name: 'Kelsie Whitmore', hits: true, pitches: true, lean: 'pitching' as const },
  { id: 'jl', name: 'Jaida Lee', hits: true, pitches: false },
  { id: 'ah', name: 'Amira Hondras', hits: true, pitches: false },
  { id: 'db', name: 'Denae Benites', hits: true, pitches: false },
  { id: 'as', name: 'Ayami Sato', hits: false, pitches: true },
  { id: 'al', name: 'Ashton Lansdell', hits: true, pitches: false },
]

const answers: Record<Shows, (s: NavSection, q: string) => boolean> = {
  name: () => true,
  page: () => true,
  stat: (_s, q) => !!typedStat(q),
  part: (_s, q) => typedPart(q) != null,
  leader: (s, q) => leaderSuggestions(s, q, { seasonCount: 1 }).length > 0,
  team: (s, q) => teamRankSuggestions(s, q).length > 0,
  game: (s, q) => !!parseGameQuery(q, sectionClubs(s)),
  series: (s, q) => matchupSuggestions(s, q).length > 0,
  compare: (_s, q) => !!parseCompareText(q),
  find: (s, q) => mightBeFinderQuestion(q) && finderSuggestions(s, q).length > 0,
  // The row itself needs the play log; WPBL's resolver answers every kind the parser reads.
  first: (s, q) => s === 'wpbl' && !!parseFirstText(q, sectionClubs(s)),
  pa_record: (s, q) => !!paRecordQuestion(s, q),
  club: (s, q) => clubPageSuggestions(s, q).length > 0,
  term: (s, q) => definitionSuggestions(s, q).rows.length > 0,
  player: (s, q) => playerQuestionRows(s, q, ROSTER, id => id).some(r => !r.matchup),
  matchup: (s, q) => playerQuestionRows(s, q, ROSTER, id => id).some(r => r.matchup),
  position: (s, q) => positionRankSuggestions(s, q).length > 0,
  scoped: (s, q) => scopedRankSuggestions(s, q).length > 0,
  record: (s, q) => recordSuggestions(s, q).length > 0,
  league: (_s, q) => !!parseLeagueText(q),
}

const SHOWS: Record<NavSection, Shows[]> = {
  wpbl: ['name', 'stat', 'player', 'player', 'matchup', 'compare', 'leader', 'position', 'scoped', 'scoped', 'scoped', 'scoped', 'team', 'league',
    'record', 'find', 'pa_record', 'first', 'first', 'find', 'find', 'game', 'series', 'find', 'club', 'term', 'page', 'name'],
  mlb: ['name', 'stat', 'part', 'compare', 'leader', 'position', 'game', 'scoped', 'team', 'record', 'find', 'game', 'club', 'term', 'page', 'name'],
}

describe('the empty search box examples', () => {
  for (const section of ['wpbl', 'mlb'] as const) {
    it(`each ${section} example answers with the row it is there to show`, () => {
      const examples = PALETTE_EXAMPLES[section]
      expect(examples.map(e => e.q)).toHaveLength(SHOWS[section].length)
      examples.forEach((e, i) => expect(answers[SHOWS[section][i]](section, e.q), `${e.q} as ${SHOWS[section][i]}`).toBe(true))
    })
  }

  // A lit example shows the answer it gives (Dec 4, 2026). A parser change that stopped one reading
  // would quietly put the row's own words back in the card. WPBL only: MLB has no cards yet.
  for (const section of ['wpbl'] as const) {
    it(`each ${section} example with a card has one to read`, () => {
      const carded = PALETTE_EXAMPLES[section].filter(e => e.card)
      expect(carded.length).toBeGreaterThan(3)
      for (const e of carded) {
        const c = exampleCard(section, e, 1)
        expect(c.leaderAsk ?? c.previewOf, `${e.q} as ${e.card}`).toBeTruthy()
      }
    })
  }
})
