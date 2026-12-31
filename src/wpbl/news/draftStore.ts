import { useEffect, useState } from 'react'
import type { NewsDraft } from '../api/news'

// The editor's copy of unsaved work, on this device. A story is typed on a phone, where a tap on Back,
// a swipe or the browser dropping a background tab used to lose everything since the last Save.
// One stash per post (`new` for one never saved), written a second after the last keystroke, cleared
// by a save. Opening the post again offers it back; it never applies itself, since the saved post
// may have moved on since (the owner edits too).

const PREFIX = 'sd.newsDraft.'
const WRITE_AFTER_MS = 1000

export const draftStoreKey = (id: string | null) => `${PREFIX}${id ?? 'new'}`

const same = (a: NewsDraft, b: NewsDraft) => JSON.stringify(a) === JSON.stringify(b)

export function readStash(id: string | null): NewsDraft | null {
  try {
    const raw = localStorage.getItem(draftStoreKey(id))
    return raw ? (JSON.parse(raw) as { draft: NewsDraft }).draft : null
  } catch { return null }
}

export function clearStash(id: string | null) {
  try { localStorage.removeItem(draftStoreKey(id)) } catch { /* storage off: nothing was kept */ }
}

/**
 * The editor's unsaved-work guard: `dirty` while the draft differs from what was last saved, a stash
 * of it in storage, and the browser's leave warning while it is dirty. `restorable` is a stash from
 * an earlier visit that differs from what opened.
 */
export function useDraftStash(initial: NewsDraft, d: NewsDraft, enabled: boolean) {
  const [saved, setSaved] = useState(initial)
  const [restorable, setRestorable] = useState<NewsDraft | null>(() => {
    const s = readStash(initial.id)
    return s && !same(s, initial) ? s : null
  })
  // The stash on offer is the one this opened with. A first save gives the post its id, and with it a
  // stash of its own that discarding the offer must leave alone.
  const [openedAs] = useState(initial.id)
  const dirty = enabled && !same(d, saved)

  useEffect(() => {
    if (!dirty) return
    const h = setTimeout(() => {
      try { localStorage.setItem(draftStoreKey(d.id), JSON.stringify({ draft: d, at: Date.now() })) } catch { /* storage full or off */ }
    }, WRITE_AFTER_MS)
    return () => clearTimeout(h)
  }, [d, dirty])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  /** After a save: this is the new baseline, and no stash is needed for it (nor the `new` one it was). */
  const markSaved = (draft: NewsDraft) => {
    setSaved(draft)
    clearStash(draft.id)
    clearStash(null)
  }
  const dismissRestore = () => { clearStash(openedAs); setRestorable(null) }
  return { dirty, restorable, markSaved, dismissRestore, takeRestore: () => setRestorable(null) }
}
