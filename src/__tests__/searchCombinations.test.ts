// EVERY WAY OF NARROWING A RANKING, AGAINST EVERY OTHER. The corpus (searchCorpus.test.ts) pins the
// phrasings readers typed; the gaps it never found were combinations: "lowest" beside a situation,
// a team beside an arm with no stat. Each worked alone, and the pair fell between two readers, so
// the box answered a wider question than was asked, or led with the team's page (Dec 6, 2026).
//
// So the questions here are generated: a section, a subject, a stat, a direction and a cut, every
// one against every other, and each must reach a row whose title (with its subtitle) says all of
// it. One that cannot says why in `unsupported`. A new reader that answers one takes it out of
// there; a change that loses one fails here, by name.
//
// The subject is nobody (a ranking), a team or a player; a player is read against a fixed roster,
// as the app reads the section's own (useWpblSearch), with a hitter for hitting stats and a pitcher
// for ERA, since asking a pitcher's batting average is a question nobody types.

import { describe, expect, it } from 'vitest'
import { matchupSuggestions, playerQuestionRows, type FinderSection } from '../finderSearch'
import { questionRows } from '../searchReaders'
import { narrowingPhrases } from '../league/finderParse'

interface Part { typed: string; says: RegExp }

const ROSTER = [
  { id: 'jl', name: 'Jaida Lee', hits: true, pitches: false },
  { id: 'sc', name: 'Alli Schroder', hits: false, pitches: true },
]
const CLUB: Record<string, string> = { BOS: 'Hunters', LA: 'Queens', NY: 'Heights', SF: 'Firebells' }

type Subject = Part & { kind: 'none' | 'team' | 'player'; pitcher?: Part }
const SUBJECTS: Record<FinderSection, Subject[]> = {
  wpbl: [
    { typed: '', says: /./, kind: 'none' },
    { typed: 'hunters', says: /Hunters|BOS/, kind: 'team' },
    { typed: 'jaida lee', says: /Jaida Lee/, kind: 'player', pitcher: { typed: 'schroder', says: /Alli Schroder/ } },
  ],
  mlb: [
    { typed: '', says: /./, kind: 'none' },
    { typed: 'dodgers', says: /Dodgers|LAD/, kind: 'team' },
  ],
}
const STATS: (Part & { rate: boolean; pitching?: boolean })[] = [
  { typed: '', says: /./, rate: false },
  { typed: 'avg', says: /batting average/i, rate: true },
  { typed: 'ops', says: /OPS/, rate: true },
  // A count in a situation is its plays ("Home run, runner in scoring position"), by design.
  { typed: 'hr', says: /home runs|Home run/i, rate: false },
  { typed: 'era', says: /ERA/, rate: true, pitching: true },
]
const DIRECTIONS: (Part & { low: boolean })[] = [
  { typed: '', says: /./, low: false },
  { typed: 'highest', says: /Highest|Most/, low: false },
  { typed: 'lowest', says: /Lowest|Fewest/, low: true },
]
type CutKind = 'arm' | 'situation' | 'inning' | 'place' | 'span' | 'last' | 'opponent'
// A pitcher faces the batter's side: "era vs lefties", which "vs lhp" is not.
const CUTS: Record<FinderSection, (Part & { kind: CutKind; pitching?: Part })[]> = {
  wpbl: [
    { typed: 'vs lhp', says: /vs LHP|left-handed pitch/, kind: 'arm', pitching: { typed: 'vs lefties', says: /vs left-handed batters/ } },
    { typed: 'with risp', says: /with RISP|runner in scoring position/i, kind: 'situation' },
    { typed: 'with 2 outs', says: /with 2 outs|2 out/i, kind: 'situation' },
    { typed: 'in the 9th', says: /in the 9th|9th inning/i, kind: 'inning' },
    { typed: 'at home', says: /at home/, kind: 'place' },
    { typed: 'in august', says: /August/, kind: 'span' },
    { typed: 'last 10 games', says: /last 10 games/, kind: 'last' },
    { typed: 'vs queens', says: /vs LA|vs (?:Los Angeles )?Queens/, kind: 'opponent' },
  ],
  mlb: [
    { typed: 'vs lhp', says: /vs LHP|left-handed pitch/, kind: 'arm' },
    { typed: 'with risp', says: /with RISP|runner in scoring position/i, kind: 'situation' },
    { typed: 'at home', says: /at home/, kind: 'place' },
    { typed: 'in august', says: /August/, kind: 'span' },
    { typed: 'last 10 games', says: /last 10 games/, kind: 'last' },
    { typed: 'vs mets', says: /vs NYM|vs (?:New York )?Mets/, kind: 'opponent' },
  ],
}

type Combo = {
  section: FinderSection; subject: Subject; stat: (typeof STATS)[number]
  dir: (typeof DIRECTIONS)[number]; cut: (typeof CUTS)['wpbl'][number]
}

/** Why a combination has no row, or null when it must have one. */
function unsupported({ section, subject, stat, dir, cut }: Combo): string | null {
  if (!stat.typed && dir.typed) return 'a direction with no stat ranks nothing'
  if (subject.kind === 'player' && dir.typed) return 'one player is not ranked'
  if (!stat.typed && subject.kind === 'none') return 'a cut alone is a Find question, not a ranking'
  if (section === 'mlb' && (cut.kind === 'arm' || cut.kind === 'situation' || cut.kind === 'inning')) return "MLB has no play log to cut by the arm, a situation or an inning"
  if (section === 'mlb' && !stat.typed && subject.kind === 'team' && cut.kind === 'opponent') return 'two MLB teams with nothing asked are their latest and next game, which the game lookup answers'
  // A team's place, month, last games or opponent is its record ("Hunters at home"), which no stat narrows.
  if (!stat.typed && subject.kind === 'team' && ['place', 'span', 'last', 'opponent'].includes(cut.kind)) return null
  if (dir.low && !stat.rate) return 'the fewest of a count is everyone who never did it, whom a season of at least one leaves out'
  return null
}

function titles(section: FinderSection, t: string): string[] {
  // Every question reader, a Find reading only when it used every word, a named player's question
  // and a pairing's series page.
  // A Find row may say the team under its title ("Home run, runner in scoring position" · "for BOS").
  const said = (r: { title: string; subtitle?: string }) => [r.title, r.subtitle].filter(Boolean).join(' · ')
  return [
    ...questionRows(section, t).filter(r => r.kind !== 'finder' || !r.subtitle.includes('Ignored:')).map(said),
    ...playerQuestionRows(section, t, ROSTER, id => CLUB[id] ?? id).map(said),
    ...matchupSuggestions(section, t).map(said),
  ]
}

const combos: Combo[] = (['wpbl', 'mlb'] as const).flatMap(section => SUBJECTS[section].flatMap(subject => STATS.flatMap(stat =>
  DIRECTIONS.flatMap(dir => CUTS[section].map(cut => ({ section, subject, stat, dir, cut }))))))
// One team's pitching stat in an arm, a situation or an inning is its staff's own line, a team row
// ("Boston Hunters ERA vs left-handed batters" on Find's Teams), where no direction ranks it.
const staff = ({ subject, stat, dir, cut }: Combo): boolean => !!stat.pitching && subject.kind === 'team' && !dir.typed
  && (cut.kind === 'arm' || cut.kind === 'situation' || cut.kind === 'inning')
const who = (c: Combo): Part => (staff(c) ? { typed: c.subject.typed, says: /^Boston Hunters .* · Find · Teams/ }
  : (c.stat.pitching && c.subject.pitcher) || c.subject)
const cutOf = ({ stat, cut }: Combo): Part => (stat.pitching && cut.pitching) || cut
// A pitcher's runs in a situation mean nothing, so "era with risp" is the OPS held to there.
const statOf = ({ stat, cut }: Combo): Part => (stat.pitching && cut.kind === 'situation' ? { typed: stat.typed, says: /OPS against/ } : stat)
const typed = (c: Combo) => [c.dir.typed, who(c).typed, c.stat.typed, cutOf(c).typed].filter(Boolean).join(' ')

describe('every narrowing against every other', () => {
  for (const c of combos) {
    if (unsupported(c)) continue
    const t = typed(c)
    it(`${c.section}: "${t}" has a row that says all of it`, () => {
      const said = [who(c), statOf(c), c.dir, cutOf(c)].map(p => p.says)
      const found = titles(c.section, t)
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
