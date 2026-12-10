import { describe, it, expect, beforeEach } from 'vitest'
import { useState } from 'react'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { MoreSheet, type MoreRow } from '../MoreMenu'
import { traverse } from '../../test/history'

// The phone's More sheet owns a history entry while it is open, so Back closes it instead of
// leaving the page under it (Dec 2026). These pin the three ways out: Back, a dismiss, and a row.

const ROWS: MoreRow[] = [
  { key: 'a', href: '/wpbl/news', label: 'News', hint: 'Stories', group: 'Read' },
]

function Harness({ startOpen = true }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  return (
    <>
      <span data-testid="state">{open ? 'open' : 'closed'}</span>
      <MoreSheet open={open} onClose={() => setOpen(false)} rows={ROWS} />
    </>
  )
}

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)) })

describe('MoreSheet history', () => {
  beforeEach(() => {
    window.history.replaceState({ page: 1 }, '', '/wpbl')
  })

  it('pushes an entry at the same address while open, keeping the state under it', async () => {
    const before = window.history.length
    render(<Harness />)
    await settle()
    expect(window.history.length).toBe(before + 1)
    expect(window.location.pathname).toBe('/wpbl')
    expect(window.history.state).toMatchObject({ page: 1, sdMoreSheet: true })
  })

  it('closes on Back and stays on the page', async () => {
    render(<Harness />)
    await settle()
    await act(() => traverse(() => window.history.back()))
    expect(screen.getByTestId('state').textContent).toBe('closed')
    expect(window.location.pathname).toBe('/wpbl')
    expect(window.history.state?.sdMoreSheet).toBeUndefined()
  })

  it('gives its entry back when dismissed another way', async () => {
    render(<Harness />)
    await settle()
    await act(() => traverse(() => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })))
    expect(screen.getByTestId('state').textContent).toBe('closed')
    expect(window.history.state?.sdMoreSheet).toBeUndefined()
  })

  it('moves to a row only after its entry is gone, so Back from the row returns to the page', async () => {
    render(<Harness />)
    await settle()
    await act(async () => { screen.getByRole('link', { name: /News/ }).click(); await new Promise(r => setTimeout(r, 60)) })
    expect(window.location.pathname).toBe('/wpbl/news')
    expect(screen.getByTestId('state').textContent).toBe('closed')
    await traverse(() => window.history.back())
    expect(window.location.pathname).toBe('/wpbl')
    expect(window.history.state?.sdMoreSheet).toBeUndefined()
  })
})
