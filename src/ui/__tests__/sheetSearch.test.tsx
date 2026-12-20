// Nov 30, 2026: a phone's player and game sheets cover the toolbar, so they carry their own way to
// the search box, drawn only on a sheet that asks for it and only while something answers.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ModalShell } from '../ModalShell'
import { answerSearchOpen } from '../../lib/searchOpen'

afterEach(cleanup)

describe('the search button on a sheet', () => {
  it('opens the search box through whatever answers', () => {
    const open = vi.fn()
    const stop = answerSearchOpen(open)
    render(<ModalShell eyebrow="Firebells" onClose={() => {}} searchable><p>card</p></ModalShell>)
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(open).toHaveBeenCalledExactlyOnceWith({ via: 'sheet' })
    stop()
  })

  it('is not drawn on a sheet that does not ask for it, or with nothing to answer', () => {
    const stop = answerSearchOpen(() => {})
    const { unmount } = render(<ModalShell eyebrow="Settings" onClose={() => {}}><p>card</p></ModalShell>)
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
    unmount()
    act(() => stop())
    render(<ModalShell eyebrow="Firebells" onClose={() => {}} searchable><p>card</p></ModalShell>)
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
  })
})
