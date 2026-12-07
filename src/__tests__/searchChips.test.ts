// THE QUESTION AS CHIPS (src/searchChips.ts). A chip's choice is only worth offering if the box, given
// its words, leads with that very question: a choice that reads back as something else would answer a
// question the reader never picked. Each menu is checked as it opens (`settleOptions`); these hold it.

import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { finderSuggestions, leaderSuggestions, playerQuestionRows } from '../finderSearch'
import { boxTopHref, questionChips, sameQuestion, settleOptions, type ChipReading } from '../searchChips'
import { parseFinderText } from '../league/finderParse'
import { WPBL_FINDER_CLUBS, WPBL_FINDER_OPTS, WPBL_FINDER_SIDES, wpblFinderHref } from '../wpbl/finderLink'

// The corpus's own stand-in roster (searchCorpus.test.ts), with a two-way player who pitches more.
const ROSTER = [
  { id: 'kw', name: 'Kelsie Whitmore', hits: true, pitches: true, lean: 'pitching' as const },
  { id: 'as', name: 'Ayami Sato', hits: true, pitches: true, lean: 'pitching' as const },
  { id: 'jl', name: 'Jaida Lee', hits: true, pitches: false },
  { id: 'sc', name: 'Alli Schroder', hits: false, pitches: true },
]
const CLUB: Record<string, string> = { BOS: 'Hunters', LA: 'Queens', NY: 'Heights', SF: 'Firebells' }
const named = (t: string) => playerQuestionRows('wpbl', t, ROSTER, id => CLUB[id] ?? id)
const top = (t: string) => boxTopHref('wpbl', t, named(t), 1)

/** The reading of the row the box leads `q` with, as the palette hands it to the bar. */
function readingOf(q: string): ChipReading | null {
  const lead = top(q)
  const player = named(q).find(r => r.href === lead)
  if (player?.reading) return { kind: 'find', p: player.reading }
  const leader = leaderSuggestions('wpbl', q, { seasonCount: 1 }).find(r => r.href === lead)
  if (leader) return { kind: 'leader', p: leader.parsed }
  const find = finderSuggestions('wpbl', q).find(r => sameQuestion(r.href, lead))
  return find ? { kind: 'find', p: find.parsed } : null
}
const chipsOf = (q: string) => questionChips('wpbl', readingOf(q)!, { seasons: [2026] })

describe('the chips say the reading', () => {
  it("the brief's question, piece by piece", () => {
    expect(chipsOf('whitmore hr 2026 vs lhp 7th inning or later').map(c => c.face))
      .toEqual(['PAs', 'Kelsie Whitmore', 'Home run', '2026', 'vs LHP', '7th+', ''])
  })
  it('a ranking: its stat, its order and its year', () => {
    expect(chipsOf('lowest era 2026').map(c => c.face)).toEqual(['Lowest ERA', 'Lowest first', '2026'])
  })
  it('a Find question: the count, the grain and the side, with a place', () => {
    expect(chipsOf('3 hits at home').map(c => c.face)).toEqual(['Hitting', 'Games', 'Hits ≥ 3', 'At home', ''])
  })
  it('a situation is its own chip, read the way it is said', () => {
    expect(chipsOf('hits with risp').map(c => c.face)).toEqual(['Hitting', 'PAs', 'Runner in scoring position', 'Hit', ''])
  })
})

// THE SIDE AND THE GRAIN (Dec 5, 2026 audit): first and drawn apart, in Find's words and order, and
// words rather than a button where the question can be asked no other way.
describe('how the question is counted', () => {
  it('comes first, apart from what it asks', () => {
    const chips = chipsOf('3 hits at home')
    expect(chips.filter(c => c.mode).map(c => c.key)).toEqual(['side', 'grain'])
    expect(chips.slice(0, 2).every(c => c.mode)).toBe(true)
  })
  it('a count only a plate appearance has switches only to the season summed from those trips', () => {
    // A pitcher's season is summed from the trips too since Dec 2026, so "strikeouts on 3-2" ranks
    // pitchers by them; no game or inning line knows the count.
    const grain = chipsOf('strikeouts on 3-2').find(c => c.key === 'grain')!
    expect(grain.face).toBe('PAs')
    expect(grain.options().filter(o => !o.on).map(o => o.label)).toEqual(['Seasons'])
    expect(chipsOf('3 hits at home').find(c => c.key === 'grain')!.fixed).toBe(false)
  })
  it("offers Find's grains in Find's order, a team's game only with no player and no arm", () => {
    const labels = (q: string) => chipsOf(q).find(c => c.key === 'grain')!.options().map(o => o.label)
    expect(labels('3 home runs')).toEqual(['Games', 'Team games', 'Innings', 'PAs', 'Seasons'])
    expect(labels('jaida lee 2 hr games')).not.toContain('Team games')
    expect(labels('home runs vs lhp')).not.toContain('Team games')
  })
  it('says Hitting, as the board it opens does', () => {
    const side = chipsOf('3 hits at home').find(c => c.key === 'side')!
    expect(side.face).toBe('Hitting')
    expect(side.name).toBe('Side')
    expect(chipsOf('3 hits at home').find(c => c.key === 'grain')!.name).toBe('Search by')
  })
})

describe('a choice is offered only when the box reads it back', () => {
  it('every inning and both arms of the brief’s question', async () => {
    const chips = chipsOf('whitmore hr 2026 vs lhp 7th inning or later')
    for (const key of ['inning', 'hand']) {
      const chip = chips.find(c => c.key === key)!
      const offered = chip.options().filter(o => !o.on)
      const settled = await settleOptions(offered, top)
      expect(settled.map(o => o.label)).toEqual(offered.map(o => o.label))
    }
  })
  it('a picked inning writes words that open that inning', async () => {
    const inning = chipsOf('whitmore hr 2026 vs lhp 7th inning or later').find(c => c.key === 'inning')!
    const [fifth] = await settleOptions(inning.options().filter(o => o.label === '5th'), top)
    expect(fifth.href).toBe('/wpbl/stats?board=find&side=hitting&q=pa~hand.l~inn.eq.5~hr.gte.1&bat=kw&season=2026')
    expect(sameQuestion(top(fifth.text), fifth.href)).toBe(true)
  })
  it('the brief’s question is reached from "hr vs lhp" by adding an inning', async () => {
    const add = chipsOf('home runs vs lhp').find(c => c.key === 'add')!
    const [late] = await settleOptions(add.options().filter(o => o.label === '7th or later'), top)
    // A season has no words for an inning, so the choice is the plate appearances.
    expect(sameQuestion(late?.href ?? null, '/wpbl/stats?board=find&side=hitting&q=pa~hand.l~inn.gte.7~hr.gte.1')).toBe(true)
  })
  it('a ranking swaps its stat', async () => {
    const stat = chipsOf('most hr').find(c => c.key === 'stat')!
    const [hits] = await settleOptions(stat.options().filter(o => o.label === 'Hits'), top)
    expect(hits.text).toBe('most hits')
  })
  it('a dropped piece writes the question without it', async () => {
    const opp = chipsOf('3 hits vs hunters').find(c => c.key === 'opp')!
    const [gone] = await settleOptions([opp.remove!()!], top)
    expect(gone.href).toBe('/wpbl/stats?board=find&side=hitting&q=h.gte.3')
  })
})

// THE CEILING ON CHOICES NO WORDS REACH (115 of 797 on Dec 2, 2026). Each is a question the parser
// has no words for, left out of its menu rather than answered as another: a season of a count small
// enough to read as a game ("2 hr seasons" is 2-homer games first, finderParse.ts's own choice), a
// count of balls pulled or of a streak ("hitting streak at least 2"), a matchup or a ranking off one
// pitcher with a team beside it, a player's line at a grain only a stat says, Find's GIDP and its
// rate columns as rankings. A rise is a phrasing the parser stopped reading, or a chip that now writes
// words it cannot read: find which, never raise the number. A fall is a gap closed: lower it.
const CORPUS = ['most hr', 'lowest era 2026', 'hr leaders', 'most strikeouts by a pitcher', '2 hr games', '10 strikeouts',
  'home runs vs lhp', 'grand slams', 'hits with risp', '3 hits at home', 'ground ball hits',
  'whitmore hr vs lhp', 'whitmore hr 2026 vs lhp 7th inning or later', 'jaida lee 2 hit games', 'sato vs hunters',
  'jaida lee vs schroder', 'hr off schroder', 'most hr in a game by jaida lee', 'triples playoffs', 'walk-off hits',
  '5 strikeouts no walks', '3 hits vs hunters']
const LOST_CEILING = 115

it('menus lose no more choices than the ceiling', async () => {
  let offered = 0, lost = 0
  const gaps: string[] = []
  for (const q of CORPUS) {
    const reading = readingOf(q)
    expect(reading, q).not.toBeNull()
    for (const chip of questionChips('wpbl', reading!, { seasons: [2026] })) {
      const options = [...chip.options(), ...(chip.remove ? [chip.remove()].filter(o => !!o) : [])].filter(o => !o!.on) as ReturnType<typeof chip.options>
      const settled = await settleOptions(options, top)
      // One choice offered two ways (an inning at a season and at a plate appearance) counts once.
      const ids = [...new Set(options.map(o => `${o.group}|${o.label}`))]
      offered += ids.length
      for (const id of ids) {
        if (settled.some(s => `${s.group}|${s.label}` === id)) continue
        lost++
        gaps.push(`${q} · ${chip.key} · ${id.split('|')[1] || 'remove'}`)
      }
    }
  }
  if (process.env.CHIP_GAPS) writeFileSync(process.env.CHIP_GAPS, gaps.join('\n'))
  expect({ offered, lost, sample: gaps.slice(0, 3) }).toSatisfy(r => r.lost <= LOST_CEILING)
})

describe('the arm with where the trip began', () => {
  const parse = (t: string) => parseFinderText(t, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS).map(p => wpblFinderHref(p))
  // An inning of 7 counted as seven home runs ruled the plate appearance out, and the question had
  // no reading at all until Dec 2, 2026.
  it('reads an inning and a count beside the other player’s hand', () => {
    expect(parse('home runs vs lhp 7th inning or later')[0]).toBe('/wpbl/stats?board=find&side=hitting&q=pa~hand.l~inn.gte.7~hr.gte.1')
    expect(parse('hits vs rhp on a 0-2 count')[0]).toBe('/wpbl/stats?board=find&side=hitting&q=pa~hand.r~balls.eq.0~scount.eq.2~h.gte.1')
    expect(parse('hits vs lhp with 2 outs')[0]).toBe('/wpbl/stats?board=find&side=hitting&q=pa~hand.l~paouts.eq.2~h.gte.1')
  })
  it('still keeps a count of more than one out of a plate appearance', () => {
    expect(parse('2 home runs vs lhp').every(h => !h.includes('q=pa'))).toBe(true)
  })
})

// Found by the chips swapping a walk-off hit for an extra-base hit: "hit" took the word, and the
// question was every hit (Dec 2, 2026).
it('an extra-base hit is one event of a plate appearance', () => {
  const parse = (t: string) => parseFinderText(t, WPBL_FINDER_CLUBS, WPBL_FINDER_SIDES, WPBL_FINDER_OPTS).map(p => wpblFinderHref(p))[0]
  expect(parse('extra base hits with risp')).toBe('/wpbl/stats?board=find&side=hitting&q=pa~risp.eq.1~xbh.gte.1')
  expect(parse('xbh with risp')).toBe('/wpbl/stats?board=find&side=hitting&q=pa~risp.eq.1~xbh.gte.1')
  expect(parse('walk-off extra-base hit')).toBe('/wpbl/stats?board=find&side=hitting&q=pa~walkoff.eq.1~xbh.gte.1')
})

it('two links with their conditions in another order are one question', () => {
  expect(sameQuestion('/wpbl/stats?board=find&side=hitting&q=pa~on.eq.3~hr.gte.1', '/wpbl/stats?side=hitting&board=find&q=pa~hr.gte.1~on.eq.3')).toBe(true)
  expect(sameQuestion('/wpbl/stats?board=find&side=hitting&q=pa~hr.gte.1', '/wpbl/stats?board=find&side=pitching&q=pa~hr.gte.1')).toBe(false)
})

// The count's splits and the order (Dec 2026): a split's chip swaps it for its siblings.
describe('a split swaps for its siblings', () => {
  it('ahead for even and behind, the 2nd time through for the 1st and 3rd, a walk for a hit', async () => {
    const cases: [string, string, string[]][] = [
      ['hits ahead in the count', 'Hitter ahead', ['Even count', 'Hitter behind']],
      ['hr 2nd time through the order', '2nd time through', ['1st time through', '3rd time through']],
      ['hr after a walk', 'After a walk', ['After a home run', 'After a hit']],
      ['hits after 1-0', 'After 1-0', ['After 0-1']],
    ]
    for (const [q, face, others] of cases) {
      const chip = chipsOf(q).find(c => c.face === face)!
      expect(chip, q).toBeTruthy()
      const offered = chip.options().filter(o => !o.on)
      expect(offered.map(o => o.label), q).toEqual(others)
      const settled = await settleOptions(offered, top)
      expect(settled.map(o => o.label), q).toEqual(others)
    }
  })
})
