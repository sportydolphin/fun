import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { draftStoreKey, readStash, useDraftStash } from '../news/draftStore'
import type { NewsDraft } from '../api/news'

// The editor's unsaved-work stash (draftStore.ts): kept a second after the last change, offered back
// on the next open, cleared by a save.

const base: NewsDraft = { id: 'p1', kind: 'story', title: 'T', dek: '', body: '', cover_url: '', correction: '', sources: [], tags: [] }

describe('draft stash', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })

  it('stashes a changed draft, offers it back, and a save clears it', () => {
    const { result, rerender } = renderHook(({ d }) => useDraftStash(base, d, true), { initialProps: { d: base } })
    expect(result.current.dirty).toBe(false)
    const edited = { ...base, body: 'typed on a phone' }
    rerender({ d: edited })
    expect(result.current.dirty).toBe(true)
    act(() => { vi.advanceTimersByTime(1100) })
    expect(readStash('p1')).toEqual(edited)

    const again = renderHook(() => useDraftStash(base, base, true))
    expect(again.result.current.restorable).toEqual(edited)

    act(() => result.current.markSaved(edited))
    expect(localStorage.getItem(draftStoreKey('p1'))).toBeNull()
  })

  it('keeps nothing for a locked post', () => {
    const { result } = renderHook(() => useDraftStash(base, { ...base, body: 'x' }, false))
    act(() => { vi.advanceTimersByTime(1100) })
    expect(result.current.dirty).toBe(false)
    expect(readStash('p1')).toBeNull()
  })
})
