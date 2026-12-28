// Home's Search card (Dec 20, 2026): its answers come from the published answer-page previews and
// its examples from the search box's own list, so both are checked against those sources here.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PALETTE_EXAMPLES } from '../../CommandPalette'
import { SEARCH_CARD_EXAMPLES, SEARCH_CARD_POOL, SEARCH_CARD_ROWS, searchCardExamples, searchCardRows } from '../home/SearchCard'
import type { AskPreviews } from '../askPreviews'

const previews = JSON.parse(readFileSync('public/wpbl-ask.json', 'utf8')) as AskPreviews
const DAY = 86_400_000
const days = Array.from({ length: 60 }, (_, i) => Date.UTC(2027, 0, 1, 12) + i * DAY)

describe('the Search card answers', () => {
  it('names only answer pages the published file has', () => {
    for (const base of SEARCH_CARD_POOL.flat()) expect(previews.pages[`${base}-${previews.season}`], base).toBeDefined()
  })

  it('draws one row per group, a different leader in each, every day', () => {
    for (const now of days) {
      const rows = searchCardRows(previews, now)
      expect(rows).toHaveLength(SEARCH_CARD_ROWS)
      rows.forEach((r, g) => expect(SEARCH_CARD_POOL[g].map(b => `${b}-${previews.season}`)).toContain(r.slug))
      expect(new Set(rows.map(r => r.name)).size).toBe(SEARCH_CARD_ROWS)
    }
  })

  it('never names one player as the leader of a tie', () => {
    for (const now of days) {
      for (const r of searchCardRows(previews, now)) expect(previews.pages[r.slug].top[0].place, r.slug).not.toMatch(/^T/)
    }
  })

  it('leaves the season off each row, since the header carries it', () => {
    for (const r of searchCardRows(previews, days[0])) expect(r.title).not.toMatch(/\d{4}$/)
  })

  it('keeps the same rows all day and moves on the next', () => {
    const today = searchCardRows(previews, days[0])
    expect(searchCardRows(previews, days[0] + 3 * 3_600_000)).toEqual(today)
    expect(searchCardRows(previews, days[1])).not.toEqual(today)
  })

  it('passes over a page the file lacks rather than drawing it empty', () => {
    const first = searchCardRows(previews, days[0])[0].slug
    const thin: AskPreviews = { season: previews.season, pages: { ...previews.pages } }
    delete thin.pages[first]
    const rows = searchCardRows(thin, days[0])
    expect(rows).toHaveLength(SEARCH_CARD_ROWS)
    expect(rows.map(r => r.slug)).not.toContain(first)
  })
})

describe('the Search card examples', () => {
  it('offers only questions the search box itself offers', () => {
    const own = new Set(PALETTE_EXAMPLES.wpbl.map(e => e.q))
    for (const q of SEARCH_CARD_EXAMPLES.flat()) expect(own.has(q), q).toBe(true)
  })

  it('shows one from each group and goes 27 days before repeating a set', () => {
    const sets = days.slice(0, 27).map(now => searchCardExamples(now).join('|'))
    expect(new Set(sets).size).toBe(27)
    searchCardExamples(days[0]).forEach((q, g) => expect(SEARCH_CARD_EXAMPLES[g]).toContain(q))
  })
})
