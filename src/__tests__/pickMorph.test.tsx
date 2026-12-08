import { Suspense, use, useLayoutEffect, useState } from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PICK_FADE_MS, PICK_WAIT_MS, PickGhost, pickArrive } from '../ui/pickMorph'
import { canMorph, pickTransition } from '../ui/pickStart'

// jsdom has no view transitions. A startViewTransition that throws is how React tells a browser
// without them, so with this stub `canMorph` lets a pick through and React commits plainly: the
// fallback path, which is the one a test can see. Each pick is an awaited act: the page suspends,
// and React leaves a transition that suspended inside a plain act uncommitted for good, along with
// every update after it.
type Doc = Document & { startViewTransition?: unknown }
const doc = document as Doc

let gate: { promise: Promise<void>; open: () => void }
const newGate = () => {
  let open!: () => void
  const promise = new Promise<void>(r => { open = r })
  return { promise, open }
}

/** A page that suspends until the gate opens, like a destination whose code is still loading. */
function Destination() {
  use(gate.promise)
  return <h1>Team page</h1>
}

let setPage: (p: 'home' | 'team') => void = () => {}
function Shell() {
  const [page, set] = useState<'home' | 'team'>('home')
  useLayoutEffect(() => { setPage = set }, [])
  return (
    <>
      <PickGhost />
      <Suspense fallback={<p>Loading</p>}>{page === 'home' ? <p>Home</p> : <Destination />}</Suspense>
    </>
  )
}

/** A search row as the palette draws one: an avatar and a title, each marked for the ghost. */
function row() {
  const el = document.createElement('div')
  el.innerHTML = '<div data-pick-badge=""><span>LA</span></div><p data-pick-name="">Los Angeles Queens</p>'
  document.body.appendChild(el)
  return el
}

beforeEach(() => {
  doc.startViewTransition = () => { throw new Error('no view transitions here') }
  gate = newGate()
})
afterEach(() => {
  delete doc.startViewTransition
  localStorage.clear()
  document.documentElement.removeAttribute('data-reduce-motion')
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('a search pick', () => {
  it('draws a ghost of the row on pick and drops it when the page commits', async () => {
    const { container } = render(<Shell />)
    const picked = row()
    let moved = false
    await act(async () => { moved = pickTransition(() => setPage('team'), { row: picked, id: 'team-LA' }) })
    expect(moved).toBe(true)
    const ghost = container.querySelector('.pick-ghost')
    expect(ghost?.textContent).toContain('Los Angeles Queens')
    expect(ghost?.textContent).toContain('LA')
    // The transition is waiting on the page, so the old one stays and so does the ghost.
    expect(container.textContent).toContain('Home')
    await act(async () => { gate.open(); await gate.promise })
    expect(container.textContent).toContain('Team page')
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })

  it('fades the ghost out on its own when the page is slow, and never leaves it on screen', async () => {
    vi.useFakeTimers()
    const { container } = render(<Shell />)
    await act(async () => { pickTransition(() => setPage('team'), { row: row(), id: 'team-LA' }) })
    expect(container.querySelector('.pick-ghost')).not.toBeNull()
    await act(async () => { vi.advanceTimersByTime(PICK_WAIT_MS) })
    expect(container.querySelector('.pick-ghost')?.hasAttribute('data-fading')).toBe(true)
    await act(async () => { vi.advanceTimersByTime(PICK_FADE_MS) })
    expect(container.querySelector('.pick-ghost')).toBeNull()
    // The page has still not come; the pick goes on without a ghost, and lands when it does.
    expect(container.textContent).toContain('Home')
    vi.useRealTimers()
    await act(async () => { gate.open(); await gate.promise })
    expect(container.textContent).toContain('Team page')
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })

  it('draws no ghost for a pick without a row, and still opens the page', async () => {
    const { container } = render(<Shell />)
    await act(async () => { pickTransition(() => setPage('team')) })
    expect(container.querySelector('.pick-ghost')).toBeNull()
    await act(async () => { gate.open(); await gate.promise })
    expect(container.textContent).toContain('Team page')
  })

  it('does nothing under reduced motion or without view transitions, so the caller opens it as before', () => {
    const { container } = render(<Shell />)
    const run = vi.fn()
    localStorage.setItem('a11yReduceMotion', '1')
    expect(canMorph()).toBe(false)
    expect(pickTransition(run, { row: row(), id: 'team-LA' })).toBe(false)
    localStorage.clear()
    document.documentElement.setAttribute('data-reduce-motion', '1')
    expect(pickTransition(run, { row: row(), id: 'team-LA' })).toBe(false)
    document.documentElement.removeAttribute('data-reduce-motion')
    delete doc.startViewTransition
    expect(pickTransition(run, { row: row(), id: 'team-LA' })).toBe(false)
    expect(run).not.toHaveBeenCalled()
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })

  it("hands a game's ghost to the panel that opens a commit later, and lets it go there", async () => {
    const { container } = render(<Shell />)
    gate.open()
    // The navigation lands on its own; the game is found from the address afterward.
    await act(async () => { pickTransition(() => {}, { row: row(), id: 'game-/wpbl/games/x' }, { handoff: true, panel: true }) })
    expect(container.querySelector('.pick-ghost')).not.toBeNull()
    let arrived = false
    await act(async () => { arrived = pickArrive(() => setPage('team'), 'game-123') })
    expect(arrived).toBe(true)
    expect(container.textContent).toContain('Team page')
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })

  it('opens a panel as before when no pick is waiting for it', () => {
    const run = vi.fn()
    expect(pickArrive(run, 'game-123')).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })
})
