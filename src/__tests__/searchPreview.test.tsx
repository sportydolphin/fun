// The desktop preview card beside the search list (Nov 30, 2026): the lit name row's card, read from
// the section, on a screen wide enough and under a mouse; nothing of it on a phone.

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

  it('is not drawn on a phone', async () => {
    setWide(false)
    const user = userEvent.setup()
    const resolvePreview = vi.fn(async () => card('Kelsie Whitmore'))
    render(<CommandPalette open onClose={() => {}} section="wpbl" idle={[]} searching={false}
      results={[row('player-1', 'Kelsie Whitmore')]} resolvePreview={resolvePreview} />)
    await user.type(screen.getByRole('combobox'), 'whit')
    expect(screen.queryByTestId('search-preview')).not.toBeInTheDocument()
    expect(resolvePreview).not.toHaveBeenCalled()
  })
})
