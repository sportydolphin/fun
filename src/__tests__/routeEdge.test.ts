import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { routeTags } from '../routeEdge'
import { DEFAULT, ROUTES } from '../routeSeo'

const SITE = 'https://sportydolphin.fun'
const tags = (path: string) => routeTags(new URL(path, SITE), SITE)

describe('a fixed page at the edge', () => {
  it('has its own title and canonical, whatever the trailing slash or filters', () => {
    expect(tags('/wpbl/standings')?.title).toMatch(/^WPBL Standings/)
    expect(tags('/wpbl/standings/')?.canonical).toBe(`${SITE}/wpbl/standings`)
    expect(tags('/wpbl/stats?board=bests')?.canonical).toBe(`${SITE}/wpbl/stats`)
    expect(tags('/wpbl/teams/hunters')?.heading).toMatch(/^Boston Hunters/)
  })

  // Whether the year is the current one is the app's to say (seo.ts), and a wrong canonical sticks.
  it('names the season asked for and leaves its canonical to the app', () => {
    const t = tags('/wpbl/standings?season=2027')
    expect(t?.title).toContain('2027')
    expect(t?.title).not.toContain('2026')
    expect(t?.canonical).toBeNull()
  })

  it('leaves alone what it has no words for', () => {
    expect(tags('/wpbl/players/kelsie-whitmore')).toBeNull()
    expect(tags('/constructor')).toBeNull()
  })

  it('keeps an unlisted page unlisted', () => {
    expect(tags('/wpbl/pitches')?.noindex).toBe(true)
  })

  // One title on two pages is what this replaced: Google shows one of them and drops the other.
  it('gives no two indexed pages the same title', () => {
    const titles = Object.values(ROUTES).filter(s => !s.noindex && !s.canonical).map(s => s.title)
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([])
  })

  it('and index.html carry the same default', () => {
    const html = readFileSync('index.html', 'utf8')
    expect(html).toContain(`<title>${DEFAULT.title}</title>`)
  })
})
