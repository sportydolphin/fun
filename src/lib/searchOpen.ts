// "Open the search box" from anywhere: a sheet's header asks, the shell answers (Nov 30, 2026).
//
// A phone's player and game sheets cover the toolbar, so its search button cannot be reached from
// them, and the search box's page group (the empty box leading with the page in view) never met a
// phone reader on the pages it is most for. The shell owns the box, so a sheet asks through this
// rather than importing the shell. An event, as lib/sectionScroll.ts wakes a page: no React context
// has to reach every sheet, and a sheet open where no section answers a search draws no button.

import { useSyncExternalStore } from 'react'

const EVENT = 'sd:open-search'
let answering = 0
const subs = new Set<() => void>()
const notify = () => subs.forEach(f => f())

/** Who asked, for the palette's `via`, and the words to open it on, as if typed. Home's Search card
 *  asks with a question (Dec 20, 2026), so a tap on an example lands on its answer. */
export interface SearchOpenRequest { via: 'sheet' | 'home'; query?: string }

/** Asks the shell to open the search box. Never hand it to `pressable` bare: that calls it with the
 *  click event, which would arrive here as the request. */
export function requestSearchOpen(req: SearchOpenRequest = { via: 'sheet' }): void {
  window.dispatchEvent(new CustomEvent<SearchOpenRequest>(EVENT, { detail: req }))
}

/** The shell's side: `open` runs on each request until the returned function is called. */
export function answerSearchOpen(open: (req: SearchOpenRequest) => void): () => void {
  const onRequest = (e: Event) => open((e as CustomEvent<SearchOpenRequest | null>).detail ?? { via: 'sheet' })
  window.addEventListener(EVENT, onRequest)
  answering++
  notify()
  return () => { window.removeEventListener(EVENT, onRequest); answering--; notify() }
}

/** Whether anything opens the box when asked, so a button that asks is only drawn when one does. */
export function useSearchOpenable(): boolean {
  return useSyncExternalStore(
    f => { subs.add(f); return () => { subs.delete(f) } },
    () => answering > 0,
    () => false,
  )
}
