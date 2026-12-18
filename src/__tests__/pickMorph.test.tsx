import { Suspense, use, useLayoutEffect, useRef, useState } from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PICK_CARD_WAIT_MS, PICK_FADE_MS, PICK_RISE_MS, PICK_WAIT_MS, PickGhost, pickArrive, pickCut, usePickReveal } from '../ui/pickMorph'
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

/** A panel or a sheet as ModalShell opens one for a pick: it settles out of sight, then grows. */
function Panel({ id }: { id: string }) {
  use(gate.promise)
  const ref = useRef<HTMLDivElement>(null)
  const { staged, done } = usePickReveal(id, ref)
  return (
    <div ref={ref} data-panel="" data-staged={staged ? '' : undefined} data-done={done ? '' : undefined}>
      <div data-pick-part="band">
        <div data-pick-part="badge">KW</div><span data-pick-part="name">Kelsie Whitmore</span>
        <div data-pick-part="meta">#21 · Pitcher</div>
      </div>
      <div data-pick-rise=""><section>Season</section></div>
    </div>
  )
}

type Page = 'home' | 'team' | { panel: string }
let setPage: (p: Page) => void = () => {}
function Shell() {
  const [page, set] = useState<Page>('home')
  useLayoutEffect(() => { setPage = set }, [])
  return (
    <>
      <PickGhost />
      <Suspense fallback={<p>Loading</p>}>
        {page === 'home' ? <p>Home</p> : page === 'team' ? <Destination /> : <Panel id={page.panel} />}
      </Suspense>
    </>
  )
}

/** The frame a shell waits before it reveals itself. */
const nextFrame = () => act(async () => { await new Promise(r => requestAnimationFrame(r)) })

/** A search row as the palette draws one: an avatar and a title, each marked for the ghost. */
function row() {
  const el = document.createElement('div')
  el.innerHTML = '<div data-pick-badge=""><span>LA</span></div><p data-pick-name="">Los Angeles Queens</p>'
  document.body.appendChild(el)
  return el
}

// A pick's give-up timer, left running by a test on real timers, fired after the file's jsdom was
// torn down and set React state with no `window`: every test passed and the run still failed on the
// unhandled "window is not defined" (main, Dec 11, 2026). Each test's timers are cleared at its end.
const realSetTimeout = window.setTimeout
const pending = new Set<number>()

beforeEach(() => {
  doc.startViewTransition = () => { throw new Error('no view transitions here') }
  gate = newGate()
  vi.spyOn(window, 'setTimeout').mockImplementation(((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
    const id = realSetTimeout(fn, ms, ...args)
    pending.add(id)
    return id
  }) as typeof window.setTimeout)
})
afterEach(() => {
  delete doc.startViewTransition
  localStorage.clear()
  document.documentElement.removeAttribute('data-reduce-motion')
  vi.useRealTimers()
  for (const id of pending) window.clearTimeout(id)
  pending.clear()
  vi.restoreAllMocks()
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
    await act(async () => { arrived = pickArrive(() => setPage({ panel: 'game-123' }), 'game-123') })
    expect(arrived).toBe(true)
    // Settling out of sight, under the ghost, which it takes once it has.
    expect(container.querySelector('[data-panel]')?.hasAttribute('data-staged')).toBe(true)
    expect(container.querySelector('.pick-ghost')).not.toBeNull()
    await nextFrame()
    expect(container.querySelector('[data-panel]')?.hasAttribute('data-staged')).toBe(false)
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })

  it('opens a panel as before when no pick is waiting for it', () => {
    const run = vi.fn()
    expect(pickArrive(run, 'game-123')).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  it("copies the whole row as the card a player grows from, on the box's ground, with the photo and name flying above it", async () => {
    const { container } = render(<Shell />)
    // The box's solid ground, with the lit row a tint over it.
    const box = document.createElement('div')
    box.style.backgroundColor = 'rgb(20, 30, 40)'
    box.innerHTML = '<div class="row" style="background-color: rgba(255, 255, 255, 0.08); border-top-left-radius: 8px"><div data-pick-badge=""><span>KW</span></div><p data-pick-name="">Kelsie Whitmore</p><p>5.25 ERA</p></div>'
    document.body.appendChild(box)
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: box.querySelector('.row'), id: 'player-1' }, { panel: true }) })
    const parts = [...container.querySelectorAll<HTMLElement>('.pick-ghost > div')]
    expect(parts).toHaveLength(3)
    // The card first, so the photo and the name are drawn over it.
    const [card, badge, name] = parts
    expect(card.style.background).toBe('rgb(20, 30, 40)')
    expect(card.style.borderRadius).toBe('8px')
    expect(card.textContent).toContain('5.25 ERA')
    // The copy keeps the row's own tint, and leaves the flying parts' places empty.
    const copy = card.firstElementChild as HTMLElement
    expect(copy.style.backgroundColor).toBe('rgba(255, 255, 255, 0.08)')
    expect((copy.querySelector('p') as HTMLElement).style.visibility).toBe('hidden')
    expect(copy.querySelector('[data-pick-name], [data-pick-badge]')).toBeNull()
    expect(badge.textContent).toBe('KW')
    expect(name.textContent).toBe('Kelsie Whitmore')
    expect(document.documentElement.style.getPropertyValue('--pick-surface')).toBe('rgb(20, 30, 40)')
    await act(async () => { gate.open(); await gate.promise })
    await nextFrame()
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })

  it("grows from the lit row's card beside the list on a desktop, and takes the photo and name from it", async () => {
    const { container } = render(<Shell />)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.innerHTML = '<div class="row" aria-selected="true"><div data-pick-badge="">row photo</div><p data-pick-name="">Whitmore row</p></div>'
      + '<div data-pick-card=""><div><div data-pick-badge="">card photo</div></div><p data-pick-name="">Whitmore card</p><p>2026 PITCHING</p></div>'
    document.body.appendChild(dialog)
    // jsdom lays nothing out; the card is "on screen" when it has a width.
    const card = dialog.querySelector<HTMLElement>('[data-pick-card]')!
    card.getBoundingClientRect = () => ({ left: 700, top: 40, width: 320, height: 480, right: 1020, bottom: 520, x: 700, y: 40, toJSON: () => ({}) })
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: dialog.querySelector('.row'), id: 'player-1' }, { panel: true }) })
    const [ghostCard, badge, name] = [...container.querySelectorAll<HTMLElement>('.pick-ghost > div')]
    expect(ghostCard.style.left).toBe('700px')
    expect(ghostCard.textContent).toContain('2026 PITCHING')
    expect(badge.textContent).toBe('card photo')
    expect(name.textContent).toBe('Whitmore card')
    // The photo's ring goes with the photo rather than staying behind as an empty frame.
    expect((ghostCard.firstElementChild!.firstElementChild as HTMLElement).style.visibility).toBe('hidden')
    await act(async () => { gate.open(); await gate.promise })
    await nextFrame()
  })

  it('grows a row with no photo (a game) as the card alone', async () => {
    const { container } = render(<Shell />)
    gate.open()
    const el = document.createElement('div')
    el.innerHTML = '<p data-pick-name="">LA 2 at SF 0</p><p data-pick-meta="">Final</p>'
    document.body.appendChild(el)
    await act(async () => { pickTransition(() => {}, { row: el, id: 'game-/wpbl/games/x' }, { handoff: true, panel: true }) })
    const parts = [...container.querySelectorAll<HTMLElement>('.pick-ghost > div')]
    expect(parts).toHaveLength(1)
    // Nothing flies, so nothing is left empty in the copy.
    expect(parts[0].textContent).toContain('LA 2 at SF 0')
    expect((parts[0].querySelector('p') as HTMLElement).style.visibility).toBe('')
    await act(async () => { pickArrive(() => setPage({ panel: 'game-123' }), 'game-123') })
    await nextFrame()
  })

  it('lets a shell arrive as usual once its ghost has given up, since nothing will morph into it', async () => {
    vi.useFakeTimers()
    render(<Shell />)
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: row(), id: 'player-1' }, { panel: true }) })
    expect(pickCut()).toBe(true)
    // A card waits longer than a team's photo and name do.
    await act(async () => { vi.advanceTimersByTime(PICK_WAIT_MS) })
    expect(pickCut()).toBe(true)
    await act(async () => { vi.advanceTimersByTime(PICK_CARD_WAIT_MS - PICK_WAIT_MS) })
    expect(pickCut()).toBe(false)
    vi.useRealTimers()
    await act(async () => { gate.open(); await gate.promise })
  })

  it('grows a panel in a view transition of its own: the ghost named in the old picture, the panel in the new, both unnamed after', async () => {
    const { container } = render(<Shell />)
    gate.open()
    let old: string[] = []
    let next: string[] = []
    let types: string[] = []
    const names = () => [...document.querySelectorAll<HTMLElement>('*')]
      .filter(el => el.style.getPropertyValue('view-transition-name'))
      .map(el => `${el.style.getPropertyValue('view-transition-name')} ${el.style.getPropertyValue('view-transition-class')}${el.closest('.pick-ghost') ? ' ghost' : ''}`)
    let finished!: () => void
    doc.startViewTransition = ((opts: { update: () => void; types: string[] }) => {
      types = opts.types
      old = names()
      opts.update()
      next = names()
      return { finished: new Promise<void>(r => { finished = r }), ready: Promise.resolve() }
    }) as unknown as Document['startViewTransition']
    const box = document.createElement('div')
    box.innerHTML = '<div class="row"><div data-pick-badge=""><span>KW</span></div><p data-pick-name="">Kelsie Whitmore</p></div>'
    document.body.appendChild(box)
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: box.querySelector('.row'), id: 'player-1' }, { panel: true }) })
    expect(container.querySelector('[data-panel]')?.hasAttribute('data-staged')).toBe(true)
    await nextFrame()
    expect(types).toEqual(['search-pick-panel'])
    expect(old.sort()).toEqual(['pick-badge-player-1 pick-morph ghost', 'pick-card-player-1 pick-card ghost', 'pick-name-player-1 pick-morph ghost'])
    expect(next.sort()).toEqual(['pick-badge-player-1 pick-morph', 'pick-card-player-1 pick-card', 'pick-name-player-1 pick-morph'])
    expect(container.querySelector('[data-panel]')?.hasAttribute('data-done')).toBe(false)
    await act(async () => { finished() })
    expect(names()).toEqual([])
    expect(container.querySelector('[data-panel]')?.hasAttribute('data-done')).toBe(true)
  })

  it("grows a player's band from the card's color strip, the line under the name moving to the band's, in the order they paint", async () => {
    const { container } = render(<Shell />)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.innerHTML = '<div class="row" aria-selected="true"><div data-pick-badge="">row photo</div><p data-pick-name="">Whitmore row</p></div>'
      + '<div data-pick-card=""><div data-pick-band="" style="background-color: rgb(12, 34, 56)"></div><div><div data-pick-badge="">card photo</div></div>'
      + '<p data-pick-name="">Whitmore card</p><p data-pick-meta="">Pitcher · Boston</p><p>2026 PITCHING</p></div>'
    document.body.appendChild(dialog)
    const box = (left: number, top: number, width: number, height: number) => () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) })
    dialog.querySelector<HTMLElement>('[data-pick-card]')!.getBoundingClientRect = box(700, 40, 320, 480)
    dialog.querySelector<HTMLElement>('[data-pick-band]')!.getBoundingClientRect = box(700, 40, 320, 44)
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: dialog.querySelector('.row'), id: 'player-1' }, { panel: true }) })
    const parts = [...container.querySelectorAll<HTMLElement>('.pick-ghost > div')]
    expect(parts.map(p => p.dataset.ghostPart)).toEqual(['card', 'band', 'badge', 'name', 'meta'])
    const [ghostCard, band, , , meta] = parts
    expect(band.style.background).toBe('rgb(12, 34, 56)')
    expect(band.style.height).toBe('44px')
    expect(meta.textContent).toBe('Pitcher · Boston')
    // Each drawn once: the copy of the card leaves their places empty.
    expect((ghostCard.firstElementChild!.firstElementChild as HTMLElement).style.visibility).toBe('hidden')
    expect([...ghostCard.querySelectorAll('p')].find(p => p.textContent === 'Pitcher · Boston')!.style.visibility).toBe('hidden')
    expect(ghostCard.textContent).toContain('2026 PITCHING')
    await act(async () => { gate.open(); await gate.promise })
    await nextFrame()
  })

  it("leaves the box's match highlight behind, so the name does not land tinted", async () => {
    const { container } = render(<Shell />)
    const el = document.createElement('div')
    el.innerHTML = '<div data-pick-badge=""><span>KW</span></div><p data-pick-name="">Kelsie <mark>Whit</mark>more</p>'
    document.body.appendChild(el)
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: el, id: 'player-1' }, { panel: true }) })
    const mark = container.querySelector<HTMLElement>('[data-ghost-part="name"] mark')!
    expect(mark.style.background).toBe('none')
    expect(mark.style.color).toBe('inherit')
    await act(async () => { gate.open(); await gate.promise })
    await nextFrame()
  })

  it("holds the panel's sections out of the flight and lets them rise in once it lands", async () => {
    const { container } = render(<Shell />)
    gate.open()
    let during: string | null = null
    let next: string[] = []
    let finished!: () => void
    doc.startViewTransition = ((opts: { update: () => void }) => {
      opts.update()
      during = container.querySelector('[data-panel]')!.getAttribute('data-pick-grow')
      next = [...container.querySelectorAll<HTMLElement>('[data-panel] [data-pick-part]')]
        .filter(el => el.style.getPropertyValue('view-transition-name'))
        .map(el => `${el.style.getPropertyValue('view-transition-name')} ${el.style.getPropertyValue('view-transition-class')}`)
      return { finished: new Promise<void>(r => { finished = r }), ready: Promise.resolve() }
    }) as unknown as Document['startViewTransition']
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.innerHTML = '<div class="row" aria-selected="true"><div data-pick-badge="">KW</div><p data-pick-name="">Kelsie Whitmore</p></div>'
      + '<div data-pick-card=""><div data-pick-band=""></div><div data-pick-badge="">KW</div><p data-pick-name="">Kelsie Whitmore</p><p data-pick-meta="">Pitcher</p></div>'
    document.body.appendChild(dialog)
    const card = dialog.querySelector<HTMLElement>('[data-pick-card]')!
    card.getBoundingClientRect = () => ({ left: 700, top: 40, width: 320, height: 480, right: 1020, bottom: 520, x: 700, y: 40, toJSON: () => ({}) })
    dialog.querySelector<HTMLElement>('[data-pick-band]')!.getBoundingClientRect = card.getBoundingClientRect
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: dialog.querySelector('.row'), id: 'player-1' }, { panel: true }) })
    await nextFrame()
    expect(during).toBe('flight')
    expect(next.sort()).toEqual(['pick-badge-player-1 pick-morph', 'pick-band-player-1 pick-band', 'pick-meta-player-1 pick-text', 'pick-name-player-1 pick-morph'])
    const panel = container.querySelector('[data-panel]')!
    await act(async () => { finished() })
    expect(panel.getAttribute('data-pick-grow')).toBe('enter')
    await act(async () => { await new Promise(r => realSetTimeout(r, PICK_RISE_MS + 20)) })
    expect(panel.hasAttribute('data-pick-grow')).toBe(false)
  })

  it('takes the ghost away without a growth when a panel already open changes player', async () => {
    const { container } = render(<Shell />)
    gate.open()
    await act(async () => { setPage({ panel: 'player-1' }) })
    const start = vi.fn()
    doc.startViewTransition = start
    await act(async () => { pickTransition(() => setPage({ panel: 'player-2' }), { row: row(), id: 'player-2' }, { panel: true }) })
    await nextFrame()
    expect(container.querySelector('.pick-ghost')).toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  it('keeps the ghost past its wait once the shell has mounted to take it', async () => {
    // The timers only, not the frames: the shell's frame must not come while the wait runs out.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { container } = render(<Shell />)
    gate.open()
    await act(async () => { pickTransition(() => setPage({ panel: 'player-1' }), { row: row(), id: 'player-1' }, { panel: true }) })
    expect(container.querySelector('[data-panel]')?.hasAttribute('data-staged')).toBe(true)
    await act(async () => { vi.advanceTimersByTime(PICK_CARD_WAIT_MS) })
    expect(container.querySelector('.pick-ghost')?.hasAttribute('data-fading')).toBe(false)
    expect(pickCut()).toBe(true)
    vi.useRealTimers()
    // Its frame comes, and it takes the ghost.
    await nextFrame()
    expect(container.querySelector('.pick-ghost')).toBeNull()
  })
})
