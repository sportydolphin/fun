import { describe, expect, it } from 'vitest'
import { groupOrder } from '../searchGroupOrder'

const before = (order: string[], a: string, b: string) => order.indexOf(a) < order.indexOf(b)

describe('the search box group order', () => {
  it('ranks the question readers records, team stats, rankings, then Find', () => {
    const o = groupOrder()
    expect(before(o, 'records', 'team_stats') && before(o, 'team_stats', 'rankings') && before(o, 'rankings', 'find')).toBe(true)
    expect(before(o, 'find', 'players') && before(o, 'players', 'pages')).toBe(true)
  })

  it('moves each conditional group, and every slot shows once', () => {
    expect(groupOrder({ pagesFirst: true })[2]).toBe('pages')
    expect(before(groupOrder({ definitionAsked: true }), 'glossary', 'games')).toBe(true)
    expect(before(groupOrder({ plateAppearanceRecord: true }), 'records', 'more')).toBe(true)
    expect(before(groupOrder(), 'more', 'records')).toBe(true)
    expect(before(groupOrder({ nameFirst: true }), 'players', 'records')).toBe(true)
    // "round 1 picks": the players picked, above the pickoffs Find reads in it, and under a page by name.
    const led = groupOrder({ pagesFirst: true, playersLead: true })
    expect(before(led, 'pages', 'players') && before(led, 'players', 'find') && before(led, 'players', 'more')).toBe(true)
    const all = groupOrder({ pagesFirst: true, definitionAsked: true, plateAppearanceRecord: true, nameFirst: true, playersLead: true })
    expect(new Set(all).size).toBe(all.length)
    expect(new Set(all)).toEqual(new Set(groupOrder()))
  })
})
