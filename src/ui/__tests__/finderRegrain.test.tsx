import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { useState } from 'react'
import { FinderBoard } from '../finderBoard'
import type { FinderQuery, FinderResult } from '../../league/finder'

// A switch of grain drops what the new grain cannot ask ("3-2 count" means nothing over a game). It
// went without a word until Dec 5, 2026, so the answer changed under a question that looked the same.

const EMPTY: FinderResult = { rows: [], total: 0, searched: 0, tally: [], headlineField: 'so', qualifier: null, flat: false, span: null }
const START: FinderQuery = {
  per: 'pa', conditions: [{ field: 'so', op: 'gte', value: 1 }, { field: 'balls', op: 'eq', value: 3 }, { field: 'scount', op: 'eq', value: 2 }],
  teamId: null, oppId: null, venue: 'any',
} as FinderQuery

function Harness({ seen }: { seen: FinderQuery[] }) {
  const [query, setQuery] = useState<FinderQuery>(START)
  return (
    <FinderBoard side="pitching" query={query} onQuery={q => { seen.push(q); setQuery(q) }} result={EMPTY} clubs={[]}
      clubAbbr={id => id} rowParts={() => ({ portrait: null })} tallyParts={t => ({ key: t.name, name: t.name, portrait: null })}
      sort={null} onSort={() => {}} examples={[]} grains={['game', 'inning', 'pa', 'season']} />
  )
}

const pill = (name: string) => within(screen.getByRole('group', { name: 'Search by' })).getByText(name)

describe('switching grain', () => {
  it('names what it dropped, and Undo asks the question as it was', () => {
    const seen: FinderQuery[] = []
    render(<Harness seen={seen} />)
    expect(screen.queryByText(/^Dropped:/)).toBeNull()
    fireEvent.click(pill('Games'))
    expect(seen[seen.length - 1]?.per).toBe('game')
    expect(screen.getByText('Dropped: 3-2 count')).toBeTruthy()
    fireEvent.click(screen.getByText('Undo'))
    expect(seen[seen.length - 1]).toEqual(START)
    expect(screen.queryByText(/^Dropped:/)).toBeNull()
  })

  it('says nothing when every piece carries over, and forgets once the question changes', () => {
    const seen: FinderQuery[] = []
    render(<Harness seen={seen} />)
    fireEvent.click(pill('Innings'))
    expect(screen.getByText('Dropped: 3-2 count')).toBeTruthy()
    // Strikeouts mean something over an inning and a game alike.
    fireEvent.click(pill('Games'))
    expect(screen.queryByText(/^Dropped:/)).toBeNull()
  })
})
