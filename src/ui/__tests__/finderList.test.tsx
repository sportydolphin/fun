import { afterEach, describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { FinderBoard } from '../finderBoard'
import type { FinderQuery, FinderResult, FinderRow } from '../../league/finder'

// A PHONE READS FIND'S ANSWER AS A RANKED LIST, the Stats table's own (Dec 8, 2026): rank, name, a line
// under it, and the figure the list is in order by. Before, a search answer opened on a twelve-column
// table that scrolled sideways on every phone. The grid is the reader's one shared choice. jsdom has
// no container queries, so both are drawn here and the test reads the list's own content.

const QUERY: FinderQuery = {
  per: 'season', conditions: [{ field: 'h', op: 'gte', value: 1 }], teamId: 'SF', oppId: null, venue: 'any',
} as FinderQuery

const row = (key: string, name: string, h: number, hr: number): FinderRow => ({
  key, player: null, name, teamId: 'SF', game: null, inning: null, headline: h, headlineDisplay: String(h), detail: '',
  values: { h, hr, g: 15, pa: 60, rbi: 9, sb: 1, avg: 0.4, obp: 0.5, slg: 0.6, ops: 1.1 },
})

const RESULT: FinderResult = {
  rows: [row('a', 'Skylar Kaplan', 25, 1), row('b', 'Kelsie Whitmore', 23, 11)],
  total: 2, searched: 31, tally: [], headlineField: 'h', qualifier: null, flat: false, span: null,
}

const draw = () => render(
  <FinderBoard side="hitting" query={QUERY} onQuery={() => {}} result={RESULT} clubs={[]} clubAbbr={id => id}
    rowParts={() => ({ portrait: null })} tallyParts={t => ({ key: t.name, name: t.name, portrait: null })}
    sort={null} onSort={() => {}} examples={[]} grains={['game', 'season']} />,
)

afterEach(() => { localStorage.removeItem('wpbl_stats_full_table') })

describe("Find's ranked list", () => {
  it('ranks by the asked figure, with the rest of the line under each name', () => {
    draw()
    const list = screen.getByRole('list', { name: 'Matching seasons' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map(i => i.textContent)).toEqual([
      expect.stringMatching(/^1Skylar Kaplan.*25$/),
      expect.stringMatching(/^2Kelsie Whitmore.*23$/),
    ])
    // The asked stat is the big figure, so it is not repeated in the line.
    expect(items[0].textContent).not.toMatch(/25 H/)
    expect(within(list).getByText(/^H/).textContent).toContain('↓')
  })

  it('switches to the full table and back, and remembers it for the Stats table too', () => {
    draw()
    fireEvent.click(screen.getByText('Full table'))
    expect(screen.queryByRole('list', { name: 'Matching seasons' })).toBeNull()
    expect(localStorage.getItem('wpbl_stats_full_table')).toBe('1')
    fireEvent.click(screen.getByText('Ranked list'))
    expect(screen.getByRole('list', { name: 'Matching seasons' })).toBeTruthy()
    expect(localStorage.getItem('wpbl_stats_full_table')).toBe('0')
  })
})
