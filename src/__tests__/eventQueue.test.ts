import { describe, it, expect, vi, afterEach } from 'vitest'
import { createEventQueue, type EventRow } from '../lib/eventQueue'

const row = (event: string): EventRow => ({ event, props: {}, path: '/wpbl', user_id: null, session_id: 's' })

describe('createEventQueue', () => {
  afterEach(() => vi.useRealTimers())

  // The whole point: a page load's burst is one insert, not one request per event.
  it('holds a burst and writes it as one batch', () => {
    vi.useFakeTimers()
    const send = vi.fn(), exit = vi.fn()
    const q = createEventQueue(send, exit, 1000)
    q.push(row('a')); q.push(row('b')); q.push(row('c'))
    expect(send).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0].map((r: EventRow) => r.event)).toEqual(['a', 'b', 'c'])
    q.push(row('d'))
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(2)
  })

  // A page left inside the hold would lose the burst to a canceled request.
  it('sends what it holds on exit, with the exit row, and nothing twice', () => {
    vi.useFakeTimers()
    const send = vi.fn(), exit = vi.fn()
    const q = createEventQueue(send, exit, 1000)
    q.push(row('a'))
    q.flushOnExit(row('vitals'))
    expect(exit).toHaveBeenCalledWith([row('a'), row('vitals')])
    vi.advanceTimersByTime(5000)
    expect(send).not.toHaveBeenCalled()
    q.flushOnExit()
    expect(exit).toHaveBeenCalledTimes(1)
  })

  // A crawler loads the page, fires its events and is killed: nothing may have been written.
  it('writes nothing until a person is there, then everything held, then as usual', () => {
    vi.useFakeTimers()
    const send = vi.fn(), exit = vi.fn()
    const q = createEventQueue(send, exit, 1000, true)
    q.push(row('landed'))
    vi.advanceTimersByTime(60_000)
    q.flush()
    expect(send).not.toHaveBeenCalled()
    q.release()
    expect(send.mock.calls[0][0]).toEqual([row('landed')])
    q.push(row('tap'))
    vi.advanceTimersByTime(1000)
    expect(send).toHaveBeenCalledTimes(2)
  })

  // Someone who reads a page for five seconds and closes it is a reader.
  it('still writes what it holds when the page is left, and drops it when the page reloads itself', () => {
    const send = vi.fn(), exit = vi.fn()
    const left = createEventQueue(send, exit, 1000, true)
    left.push(row('landed'))
    left.flushOnExit()
    expect(exit).toHaveBeenCalledWith([row('landed')])
    const reloading = createEventQueue(send, exit, 1000, true)
    reloading.push(row('landed'))
    reloading.dropWaiting()
    reloading.flushOnExit()
    expect(exit).toHaveBeenCalledTimes(1)
  })
})
