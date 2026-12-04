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

/** How long the reader's keys and taps must rest before the fallback below loads the tooltip. */
const QUIET_MS = 1000
/** The fallback's latest start, however busy the reader stays. */
const MAX_WAIT_MS = 15_000
let scheduled = false

/**
 * The idle load, started once for every caller. Where requestIdleCallback exists it decides. SAFARI
 * HAS NONE, and the fallback was a fixed 1.5s timer, which landed while a reader who opened search
 * at once was typing: every TapTip on the page swapped its bare anchor for the Tooltip in one
 * render, under a key. WebKit's search-speed pass went over budget for it, "sato" 248ms
 * against 200 on CI's runner (Dec 4, 2026), where Chrome and Firefox, which have the callback, did
 * not. So the fallback also waits until keys and taps have rested for QUIET_MS.
 */
function scheduleLoad() {
  if (scheduled || pending) return
  scheduled = true
  const start = () => { void loadTooltip() }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(start, { timeout: 3000 })
    return
  }
  const began = performance.now()
  let last = -Infinity
  const mark = () => { last = performance.now() }
  const events = ['keydown', 'pointerdown'] as const
  for (const e of events) window.addEventListener(e, mark, { capture: true, passive: true })
  const check = () => {
    const now = performance.now()
    if (now - last < QUIET_MS && now - began < MAX_WAIT_MS) { window.setTimeout(check, QUIET_MS - (now - last)); return }
    for (const e of events) window.removeEventListener(e, mark, { capture: true })
    start()
  }
  window.setTimeout(check, 1500)
}

/**
 * The Tooltip component, or null until it has loaded. The load starts when the browser is next
 * idle (scheduleLoad). A caller renders its anchor bare until then, laid out exactly as it is
 * inside the tooltip, so nothing moves when it arrives.
 */
export function useLazyTooltip(): TooltipComponent | null {
  const [Tooltip, setTooltip] = useState<TooltipComponent | null>(() => loaded)
  useEffect(() => {
    if (Tooltip) return
    // Landed between this caller's first render and now, before it was listening.
    if (loaded) { setTooltip(() => loaded); return }
    const take = (t: TooltipComponent) => setTooltip(() => t)
    waiting.add(take)
    scheduleLoad()
    return () => { waiting.delete(take) }
  }, [Tooltip])
  return Tooltip
}
