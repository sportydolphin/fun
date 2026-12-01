// The desktop preview card beside the search list (Nov 30, 2026): the lit name row's card, read from
// the section, on a screen wide enough and under a mouse. On a phone, the top row's figures inside it.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CommandPalette from '../CommandPalette'
import type { SearchBridgeState, SearchPreview, SearchResultRow } from '../mlb/state/SearchBridgeContext'

vi.mock('../lib/analytics', async importOriginal => ({ ...await importOriginal<typeof import('../lib/analytics')>(), track: vi.fn() }))

const row = (key: string, title: string): SearchResultRow => ({ key, title, subtitle: 'CF · SF', avatar: { fallbackText: title[0] }, onSelect: () => {} })
const card = (title: string): SearchPreview => ({
  title, kicker: '#3 · CF · San Francisco Firebells', avatar: { fallbackText: title[0] },
  lines: [{ label: '2026 hitting', stats: [{ label: 'AVG', value: '.312' }, { label: 'HR', value: '9' }] }],
  facts: [{ label: 'B/T', value: 'R/R' }],
})

function setWide(wide: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(q => ({
    matches: wide, media: q, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }))
}

describe('the preview card', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('shows the lit name row’s card, and follows the arrows', async () => {
    setWide(true)
    const user = userEvent.setup()
    const resolvePreview: SearchBridgeState['resolvePreview'] = async key => card(key === 'player-1' ? 'Kelsie Whitmore' : 'Ayami Sato')
    render(<CommandPalette open onClose={() => {}} section="wpbl" idle={[]} searching={false}
      results={[row('player-1', 'Kelsie Whitmore'), row('player-2', 'Ayami Sato')]} resolvePreview={resolvePreview} />)
    await user.type(screen.getByRole('combobox'), 'a')
    const pane = await screen.findByTestId('search-preview')
    expect(await within(pane).findByText('.312')).toBeInTheDocument()
    expect(within(pane).getByText('Kelsie Whitmore')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}')
    expect(await within(screen.getByTestId('search-preview')).findByText('Ayami Sato')).toBeInTheDocument()
  })

  it('shows the top of the board for a ranking row', async () => {
    setWide(true)
    const user = userEvent.setup()
    const resolveLeader: SearchBridgeState['resolveLeader'] = async () => ({ name: 'Denae Benites', others: 0, value: '11' })
    const resolveBoardPreview = vi.fn<NonNullable<SearchBridgeState['resolveBoardPreview']>>(async () => ({
      lines: [], facts: [],
      table: { column: 'HR', rows: [{ place: '1', title: 'Denae Benites', subtitle: 'NY', value: '11' }, { place: '2', title: 'Jamie Mackay', subtitle: 'LA', value: '5' }] },
    }))
    render(<CommandPalette open onClose={() => {}} section="wpbl" idle={[]} searching={false} results={[]}
      resolveLeader={resolveLeader} resolveBoardPreview={resolveBoardPreview} />)
    await user.type(screen.getByRole('combobox'), 'most hr')
    const pane = await screen.findByTestId('search-preview')
    expect(await within(pane).findByText('Jamie Mackay')).toBeInTheDocument()
    expect(within(pane).getByRole('columnheader', { name: 'HR' })).toBeInTheDocument()
    expect(resolveBoardPreview.mock.calls[0][0]).toMatchObject({ side: 'hitting', sort: 'hr' })
  })

  it('on a phone, puts the top row’s figures inside that row and reads no other card', async () => {
    setWide(false)
    const user = userEvent.setup()
    const resolvePreview = vi.fn(async () => card('Kelsie Whitmore'))
    render(<CommandPalette open onClose={() => {}} section="wpbl" idle={[]} searching={false}
      results={[row('player-1', 'Kelsie Whitmore'), row('player-2', 'Ayami Sato')]} resolvePreview={resolvePreview} />)
    await user.type(screen.getByRole('combobox'), 'a')
    expect(screen.queryByTestId('search-preview')).not.toBeInTheDocument()
    const strip = await screen.findByTestId('search-preview-strip')
    expect(await within(strip).findByText('.312')).toBeInTheDocument()
    expect(strip.closest('[role="option"]')).toHaveTextContent('Kelsie Whitmore')
    expect(resolvePreview.mock.calls.map(c => (c as unknown[])[0])).toEqual(['player-1'])
  })

  it('on a phone, draws no card before anything is typed', async () => {
    setWide(false)
    const resolvePreview = vi.fn(async () => card('Kelsie Whitmore'))
    render(<CommandPalette open onClose={() => {}} section="wpbl" idle={[]} searching={false}
      results={[row('player-1', 'Kelsie Whitmore')]} resolvePreview={resolvePreview} />)
    expect(screen.queryByTestId('search-preview-strip')).not.toBeInTheDocument()
    expect(resolvePreview).not.toHaveBeenCalled()
  })
})
