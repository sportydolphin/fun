import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

// TapTip loads MUI's Tooltip after the page (src/ui/lazyTooltip.ts), so the first load carries no
// Popper. A reader can reach an anchor before that load lands, and the tip they asked for must
// still open: these pin that, on a touchscreen and with a mouse. Each test imports a fresh module,
// because the loaded Tooltip is cached for the life of the page.

async function freshTapTip() {
  vi.resetModules()
  return (await import('../TapTip')).TapTip
}

const realMatchMedia = window.matchMedia
afterEach(() => {
  cleanup()
  window.matchMedia = realMatchMedia
})

describe('TapTip before and after its tooltip loads', () => {
  it('names the anchor by its title from the first frame, as the loaded tooltip does', async () => {
    const TapTip = await freshTapTip()
    render(<TapTip title="Home runs">HR</TapTip>)
    expect(screen.getByText('HR').getAttribute('aria-label')).toBe('Home runs')
  })

  it('opens on a tap made before the load, and a second tap shuts it', async () => {
    const TapTip = await freshTapTip()
    render(<TapTip title="Home runs">HR</TapTip>)
    const anchor = screen.getByText('HR')
    fireEvent.pointerDown(anchor)
    fireEvent.click(anchor)
    expect((await screen.findByRole('tooltip')).textContent).toContain('Home runs')
    // Found again: the anchor remounted inside the loaded Tooltip, so the first node is detached.
    const loadedAnchor = screen.getByText('HR')
    fireEvent.pointerDown(loadedAnchor)
    fireEvent.click(loadedAnchor)
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
  })

  it('opens on a hover made before the load, with a mouse', async () => {
    window.matchMedia = ((query: string) => ({
      ...realMatchMedia(query), matches: query.includes('hover: hover'),
    })) as typeof window.matchMedia
    const TapTip = await freshTapTip()
    render(<TapTip title="Runs batted in">RBI</TapTip>)
    fireEvent.pointerOver(screen.getByText('RBI'))
    expect((await screen.findByRole('tooltip')).textContent).toContain('Runs batted in')
  })
})
