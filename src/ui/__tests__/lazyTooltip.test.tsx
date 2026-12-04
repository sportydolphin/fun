import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, cleanup } from '@testing-library/react'

// Safari has no requestIdleCallback, and the fixed timer that stood in for it loaded the tooltip
// while a reader was typing into search, re-rendering every TapTip on the page under a key (WebKit's
// search-speed pass, Dec 4, 2026). The stand-in now waits for the keys to rest.

let asked = 0
async function freshHook() {
  vi.resetModules()
  asked = 0
  vi.doMock('@mui/material/Tooltip', () => { asked += 1; return { default: () => null } })
  return (await import('../lazyTooltip')).useLazyTooltip
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.doUnmock('@mui/material/Tooltip')
})

describe('the tooltip load without requestIdleCallback', () => {
  it('waits while the reader is typing, then loads once the keys rest', async () => {
    expect(typeof window.requestIdleCallback).not.toBe('function')
    const useLazyTooltip = await freshHook()
    vi.useFakeTimers()
    renderHook(() => useLazyTooltip())
    renderHook(() => useLazyTooltip())
    // Typing from the first second to the fifth: no load in that time.
    for (let t = 0; t < 5000; t += 250) {
      if (t >= 1000) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
      await vi.advanceTimersByTimeAsync(250)
    }
    expect(asked).toBe(0)
    await vi.advanceTimersByTimeAsync(1100)
    expect(asked).toBe(1)
  })

  it('loads after 1.5s when nobody is typing', async () => {
    const useLazyTooltip = await freshHook()
    vi.useFakeTimers()
    renderHook(() => useLazyTooltip())
    await vi.advanceTimersByTimeAsync(1400)
    expect(asked).toBe(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(asked).toBe(1)
  })
})
