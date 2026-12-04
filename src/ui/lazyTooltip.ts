import { useEffect, useState } from 'react'

// MUI's Tooltip, loaded after the page rather than with it. It brings Popper, about 7 kB brotli,
// and in the first load it was only ever the toolbar bell's label and TapTip's stat definitions,
// none of which anyone has pointed at yet when the page paints (Dec 2, 2026). Importing Tooltip
// statically anywhere the first load reaches puts Popper back in it: use this hook instead.

export type TooltipComponent = typeof import('@mui/material/Tooltip').default

let loaded: TooltipComponent | null = null
let pending: Promise<TooltipComponent> | null = null
// Every mounted caller still waiting, so a load one anchor's hover starts reaches them all at once
// rather than each at its own idle callback, up to 3s after the reader asked.
const waiting = new Set<(t: TooltipComponent) => void>()

/** Starts the load (once) and resolves to the component. Call it on a first hover, focus or tap
 *  so a reader who gets there before the idle load does not wait on it. */
export function loadTooltip(): Promise<TooltipComponent> {
  return pending ??= import('@mui/material/Tooltip').then(m => {
    loaded = m.default
    for (const take of waiting) take(loaded)
    return loaded
  })
}

/**
 * The Tooltip component, or null until it has loaded. The load starts when the browser is next
 * idle. A caller renders its anchor bare until then, laid out exactly as it is inside the tooltip,
 * so nothing moves when it arrives.
 */
export function useLazyTooltip(): TooltipComponent | null {
  const [Tooltip, setTooltip] = useState<TooltipComponent | null>(() => loaded)
  useEffect(() => {
    if (Tooltip) return
    // Landed between this caller's first render and now, before it was listening.
    if (loaded) { setTooltip(() => loaded); return }
    const take = (t: TooltipComponent) => setTooltip(() => t)
    waiting.add(take)
    const start = () => { void loadTooltip() }
    const idle = typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(start, { timeout: 3000 })
      : window.setTimeout(start, 1500)
    return () => {
      waiting.delete(take)
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle)
      else window.clearTimeout(idle)
    }
  }, [Tooltip])
  return Tooltip
}
