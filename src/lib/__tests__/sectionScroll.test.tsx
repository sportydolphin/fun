import { describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { requestSectionScroll, sectionAnchorId, useSectionScroll } from '../sectionScroll'

function Page({ drawn, onArrive }: { drawn: boolean; onArrive?: (id: string) => void }) {
  useSectionScroll(onArrive)
  return drawn ? <div id={sectionAnchorId('roster')}>Roster</div> : <div>Loading</div>
}

describe('useSectionScroll', () => {
  it('waits for the part to be drawn, scrolls to it once, and opens it first', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const onArrive = vi.fn()
    requestSectionScroll('roster')
    const { rerender } = render(<Page drawn={false} onArrive={onArrive} />)
    expect(scroll).not.toHaveBeenCalled()
    rerender(<Page drawn onArrive={onArrive} />)
    expect(onArrive).toHaveBeenCalledWith('section-roster')
    expect(scroll).toHaveBeenCalledOnce()
    // Spent: a later render of the same page does not scroll again.
    rerender(<Page drawn onArrive={onArrive} />)
    expect(scroll).toHaveBeenCalledOnce()
  })

  // Nov 30, 2026: the search box's page rows ask for a part of the page already on screen, which
  // has no render coming. The request wakes it.
  it('scrolls a page already drawn when asked, with no render of its own', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<Page drawn />)
    expect(scroll).not.toHaveBeenCalled()
    act(() => requestSectionScroll('roster'))
    expect(scroll).toHaveBeenCalledOnce()
  })
})
