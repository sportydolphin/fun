// EVERY WAY OF NARROWING A RANKING, AGAINST EVERY OTHER. The corpus (searchCorpus.test.ts) pins the
// phrasings readers typed; the gaps it never found were combinations: "lowest" beside a situation,
// a team beside an arm with no stat. Each worked alone, and the pair fell between two readers, so
// the box answered a wider question than was asked, or led with the team's page (Dec 6, 2026).
//
// So the questions here are generated: a subject, a stat, a direction and a cut, every one against
// every other, and each must reach a row whose title (with its subtitle) says all of it. One that
// cannot says why in `unsupported`. A new reader that answers one takes it out of there; a change
// that loses one fails here, by name.

import { describe, expect, it } from 'vitest'
import {
  finderSuggestions, leaderSuggestions, positionRankSuggestions, recordSuggestions, scopedRankSuggestions, teamRankSuggestions,
} from '../finderSearch'
import { narrowingPhrases } from '../league/finderParse'

interface Part { typed: string; says: RegExp }

const SUBJECTS: Part[] = [
  { typed: '', says: /./ },
  { typed: 'hunters', says: /Hunters|BOS/ },
]
const STATS: (Part & { rate: boolean; pitching?: boolean })[] = [
  { typed: '', says: /./, rate: false },
  { typed: 'avg', says: /batting average/, rate: true },
  { typed: 'ops', says: /OPS/, rate: true },
  // A count in a situation is its plays ("Home run, runner in scoring position"), by design.
  { typed: 'hr', says: /home runs|Home run/, rate: false },
  { typed: 'era', says: /ERA/, rate: true, pitching: true },
]
const DIRECTIONS: (Part & { low: boolean })[] = [
  { typed: '', says: /./, low: false },
  { typed: 'highest', says: /Highest|Most/, low: false },
  { typed: 'lowest', says: /Lowest|Fewest/, low: true },
]
const CUTS: (Part & { kind: 'arm' | 'situation' | 'place' | 'span' })[] = [
  { typed: 'vs lhp', says: /vs LHP/, kind: 'arm' },
  { typed: 'with risp', says: /with RISP|runner in scoring position/, kind: 'situation' },
  { typed: 'with 2 outs', says: /with 2 outs|2 out/, kind: 'situation' },
  { typed: 'at home', says: /at home/, kind: 'place' },
  { typed: 'in august', says: /August/, kind: 'span' },
]

type Combo = { subject: Part; stat: (typeof STATS)[number]; dir: (typeof DIRECTIONS)[number]; cut: (typeof CUTS)[number] }

/** Why a combination has no row, or null when it must have one. */
function unsupported({ subject, stat, dir, cut }: Combo): string | null {
  if (!stat.typed && dir.typed) return 'a direction with no stat ranks nothing'
  if (!stat.typed && !subject.typed) return 'a cut alone is a Find question, not a ranking'
  // A team's place or month is its record ("Hunters at home"), which no stat narrows.
  if (!stat.typed && (cut.kind === 'place' || cut.kind === 'span')) return null
  if (stat.pitching && (cut.kind === 'arm' || cut.kind === 'situation')) return "a pitcher's season is not summed by the batter's side or a situation yet"
  if (dir.low && !stat.rate) return 'the fewest of a count is everyone who never did it, whom a season of at least one leaves out'
  return null
}

function titles(t: string): string[] {
  return [
    ...scopedRankSuggestions('wpbl', t), ...teamRankSuggestions('wpbl', t), ...leaderSuggestions('wpbl', t),
    ...recordSuggestions('wpbl', t), ...positionRankSuggestions('wpbl', t),
    ...finderSuggestions('wpbl', t).filter(r => !r.parsed.ignored.length),
  // A Find row may say the team under its title ("Home run, runner in scoring position" · "for BOS").
  ].map(r => [r.title, 'subtitle' in r ? r.subtitle : ''].filter(Boolean).join(' · '))
}

const combos: Combo[] = SUBJECTS.flatMap(subject => STATS.flatMap(stat => DIRECTIONS.flatMap(dir => CUTS.map(cut => ({ subject, stat, dir, cut })))))
const typed = ({ subject, stat, dir, cut }: Combo) => [dir.typed, subject.typed, stat.typed, cut.typed].filter(Boolean).join(' ')

describe('every narrowing against every other', () => {
  for (const c of combos) {
    const why = unsupported(c)
    const t = typed(c)
    if (why) continue
    it(`"${t}" has a row that says all of it`, () => {
      const said = [c.subject, c.stat, c.dir, c.cut].map(p => p.says)
      const found = titles(t)
      expect(found.some(title => said.every(re => re.test(title))), `${t}: ${JSON.stringify(found)}`).toBe(true)
    })
  }
})

describe('the narrowing words a name row can skip', () => {
  it('finds the arm, the situation, the place, the span and the position, as typed', () => {
    expect(narrowingPhrases('hunters vs lhp')).toEqual(['vs lhp'])
    expect(narrowingPhrases('sato avg with risp')).toEqual(['with risp'])
    expect(narrowingPhrases('whitmore at home in august')).toEqual(['at home', 'in august'])
    expect(narrowingPhrases('jaida lee last 10 games')).toEqual(['last 10 games'])
    expect(narrowingPhrases('hunters outfield')).toEqual(['outfield'])
  })

  it('leaves names, stats, years and the playoffs alone', () => {
    expect(narrowingPhrases('kelsie whitmore')).toEqual([])
    expect(narrowingPhrases('sato home runs 2026')).toEqual([])
    expect(narrowingPhrases('whitmore playoffs')).toEqual([])
    expect(narrowingPhrases("catcher's interference")).toEqual([])
  })
})
