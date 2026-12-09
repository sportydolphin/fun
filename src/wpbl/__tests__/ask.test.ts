import { describe, expect, it } from 'vitest'
import { askClubs, askDescription, askIndexed, askIndexedPages, askSlugFor, askTitle, readAskSlug, readAskWords, sameAsk, slugify, type WpblAskLeader } from '../ask'
import { wpblAskSlugFromPath } from '../routes'
import { boardColumn, boardFields } from '../../league/leaderBoard'
import { rankLowerBetter } from '../../league/finderParse'

// The four teams as the database holds them, not wpbl/constants.ts: ask.ts runs in a Pages Function,
// which gets its team names from a read, so the test feeds it the same shape.
const TEAMS = [
  { id: 'BOS', city: 'Boston', name: 'Hunters' }, { id: 'LA', city: 'Los Angeles', name: 'Queens' },
  { id: 'NY', city: 'New York', name: 'Heights' }, { id: 'SF', city: 'San Francisco', name: 'Firebells' },
]
const clubs = askClubs(TEAMS)
const teamName = (id: string) => TEAMS.find(t => t.id === id)?.name ?? null

const slugOf = (words: string) => {
  const r = readAskWords(words, clubs)
  return r && askSlugFor(r, clubs)
}

describe('answer page addresses', () => {
  it('writes one address for every way a ranking is asked', () => {
    for (const q of ['most hr 2026', 'home run leaders 2026', 'who has the most home runs in 2026', 'most home runs 2026']) {
      expect(slugOf(q)).toBe('most-home-runs-2026')
    }
    expect(slugOf('lowest era 2026')).toBe('lowest-era-2026')
    expect(slugOf('era leaders 2026')).toBe('lowest-era-2026')
    expect(slugOf('highest wrc+ 2026')).toBe('highest-wrc-plus-2026')
    expect(slugOf('most hr playoffs 2026')).toBe('most-home-runs-playoffs-2026')
  })

  it('names the side when both sides have the stat', () => {
    expect(slugOf('most strikeouts 2026')).toBe('most-strikeouts-2026')
    const batter = readAskSlug('most-strikeouts-by-a-batter-2026', clubs)
    expect(batter?.side).toBe('hitting')
    expect(readAskSlug('most-strikeouts-2026', clubs)?.side).toBe('pitching')
  })

  it("reads a team's ranking and puts the team in the address", () => {
    expect(slugOf('who leads the hunters in hr 2026')).toBe('most-home-runs-hunters-2026')
    expect(slugOf('Boston home run leader 2026')).toBe('most-home-runs-hunters-2026')
    const r = readAskSlug('most-home-runs-hunters-2026', clubs)!
    expect(askTitle(r, teamName)).toBe('Most home runs, Hunters, 2026')
  })

  it('keeps the other order apart from the board\'s own', () => {
    const most = readAskSlug('most-home-runs-2026', clubs)!
    const fewest = readAskSlug('fewest-home-runs-2026', clubs)!
    expect(most.dir).toBeNull()
    expect(fewest.dir).toBe('asc')
    expect(sameAsk(most, fewest)).toBe(false)
    // "Lowest ERA" is ERA's own order, so it is the board as it stands.
    expect(readAskSlug('lowest-era-2026', clubs)!.dir).toBeNull()
  })

  it('answers nothing without a year, over every season, or for two teams', () => {
    expect(readAskSlug('most-home-runs', clubs)).toBeNull()
    expect(readAskSlug('most-home-runs-all-time', clubs)).toBeNull()
    expect(readAskSlug('most-home-runs-hunters-queens-2026', clubs)).toBeNull()
    expect(readAskSlug('zzqx-2026', clubs)).toBeNull()
  })

  it('round-trips every ranking the stats table has, but a known few', () => {
    // Labels the parser does not read back in any phrasing tried: these keep their Stats link.
    const NO_PAGE = new Set(['pitching kbbPct', 'pitching sbPctA', 'overall irsPct', 'overall gdp'])
    const missing: string[] = []
    for (const side of ['hitting', 'pitching', 'overall'] as const) {
      for (const field of boardFields('wpbl', side)) {
        const own = rankLowerBetter(side, field) ? 'asc' : 'desc'
        for (const dir of [null, own === 'asc' ? 'desc' : 'asc'] as const) {
          for (const post of [false, true]) {
            for (const teamId of [null, 'NY']) {
              const r: WpblAskLeader = { side, field, sort: boardColumn('wpbl', side, field)!, dir, season: 2026, post, teamId }
              const slug = askSlugFor(r, clubs)
              if (!slug) { missing.push(`${side} ${field}`); continue }
              expect(sameAsk(readAskSlug(slug, clubs)!, r), slug).toBe(true)
              expect(slugify(slug), slug).toBe(slug)
            }
          }
        }
      }
    }
    expect([...new Set(missing)].sort()).toEqual([...NO_PAGE].sort())
  })

  it("indexes the current season's league rankings in their own order, and nothing else", () => {
    const at = (slug: string) => readAskSlug(slug, clubs)!
    expect(askIndexed(at('most-home-runs-2026'), 2026)).toBe(true)
    expect(askIndexed(at('most-home-runs-2026'), 2027)).toBe(false)
    expect(askIndexed(at('most-home-runs-2026'), null)).toBe(false)
    expect(askIndexed(at('fewest-home-runs-2026'), 2026)).toBe(false)
    expect(askIndexed(at('most-home-runs-playoffs-2026'), 2026)).toBe(false)
    expect(askIndexed(at('most-home-runs-hunters-2026'), 2026)).toBe(false)
    const pages = askIndexedPages(clubs, 2026)
    // One per stat on the table, less the four the parser cannot read back: about a hundred.
    expect(pages.length).toBeGreaterThanOrEqual(95)
    expect(pages.length).toBeLessThanOrEqual(200)
    expect(new Set(pages.map(p => p.slug)).size).toBe(pages.length)
    for (const p of pages) expect(askIndexed(p.ask, 2026), p.slug).toBe(true)
  })

  it('describes a page by its top three', () => {
    const top = [
      { place: '1', name: 'A', value: '9' }, { place: 'T-2', name: 'B', value: '7' },
      { place: 'T-2', name: 'C', value: '7' }, { place: '4', name: 'D', value: '6' },
    ]
    expect(askDescription('Most home runs, 2026', top))
      .toBe("Most home runs, 2026: 1. A 9, T-2. B 7, T-2. C 7. Women's Pro Baseball League leaders.")
    expect(askDescription('Most home runs, 2026', [])).toBe("Most home runs, 2026. Women's Pro Baseball League leaders.")
  })

  it('takes only well-formed slugs off a path', () => {
    expect(wpblAskSlugFromPath('/wpbl/ask/most-home-runs-2026')).toBe('most-home-runs-2026')
    expect(wpblAskSlugFromPath('/wpbl/ask/most-home-runs-2026/')).toBe('most-home-runs-2026')
    expect(wpblAskSlugFromPath('/wpbl/ask/')).toBeNull()
    expect(wpblAskSlugFromPath('/wpbl/ask/a/b')).toBeNull()
    expect(wpblAskSlugFromPath('/wpbl/ask/Most--hr')).toBeNull()
    expect(wpblAskSlugFromPath('/wpbl/stats')).toBeNull()
  })
})
