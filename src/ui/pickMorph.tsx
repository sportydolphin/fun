// ─── A search pick opens from its row ─────────────────────────────────────────
//
// Picking a team in the search box morphs the row's badge and name into the team page's header,
// and a question, board or Find pick crossfades the page area, so the box reads as opening the
// thing rather than swapping screens. React's <ViewTransition> does the work; this module is the
// part React cannot: the row is gone before the page exists.
//
// WHY A GHOST. The box closes BEFORE the page is built (CommandPalette's `activate`: building first
// held the box frozen for about 370ms on a phone, Nov 30, 2026). So by the time the page commits
// there is no row left to morph from. The shell draws a copy of the row's badge and name at the
// row's place on screen, outside the dialog, as the box closes, and removes it inside the same
// transition that builds the page. React pairs the ghost leaving with the header arriving under one
// name and morphs one into the other. Checked in Chrome, Firefox and WebKit, including a page whose
// code is lazy and suspends (Dec 7, 2026).
//
// WHY A TIMEOUT. A page that is slow to build keeps the ghost on screen until it commits, since its
// removal is part of the same transition. Past PICK_WAIT_MS it fades out on its own and the page
// lands with no morph: a frozen copy of a row over a page that has not come is worse than none.
//
// WHY A TRANSITION TYPE. Every <ViewTransition> here is 'none' except under the 'search-pick' type,
// and only a pick adds it, so Back, tabs and every other navigation start no view transition at
// all. Under reduced motion, or where the browser has no view transitions, a pick does exactly what
// it did before any of this (`pickTransition` returns false and the caller runs its old path).
import { addTransitionType, startTransition, useLayoutEffect, useRef, useState, ViewTransition } from 'react'
import { prefersReducedMotion } from '../lib/motion'

export const PICK_TYPE = 'search-pick'

/** How long a ghost waits for its page before it fades out on its own. Long enough for a page whose
 *  code is already in hand, which is nearly every pick after the first; short enough that a page
 *  still downloading never leaves a row hanging over the old one. */
export const PICK_WAIT_MS = 300
/** The ghost's own fade, when it gives up. Matches `.pick-ghost[data-fading]` in styles.css. */
export const PICK_FADE_MS = 120

/** A class only under a pick, 'none' for every other transition. */
const onPick = (cls: string) => ({ [PICK_TYPE]: cls, default: 'none' })
const MORPH = onPick('pick-morph')
const PAGE = onPick('pick-page')

/** A view-transition-name is a CSS ident, and an id is whatever the section keys on. */
const nameFor = (part: PickPart, id: string) => `pick-${part}-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`

export type PickPart = 'badge' | 'name'

// Which destinations are on the page now, by id. A ghost for one that is already mounted (picking
// the team whose page is open, or kept in a pager pane) would put two elements under one name.
const mounted = new Map<string, number>()

/**
 * Where a picked row lands: the badge or the name in a destination's header. Inert outside a pick.
 */
export function PickTarget({ part, id, children }: { part: PickPart; id: string; children: React.ReactElement }) {
  useLayoutEffect(() => {
    mounted.set(id, (mounted.get(id) ?? 0) + 1)
    return () => {
      const n = (mounted.get(id) ?? 1) - 1
      if (n > 0) mounted.set(id, n); else mounted.delete(id)
    }
  }, [id])
  // Keyed by id: a team page that switches teams in place must mount a new header, or the pick from
  // one team's page to another's has nothing arriving to pair with.
  return (
    <ViewTransition key={id} name={nameFor(part, id)} share={MORPH} enter="none" exit="none" update="none" default="none">
      {children}
    </ViewTransition>
  )
}

/** The page area, which crossfades under a pick. */
export function PickPage({ children }: { children: React.ReactElement }) {
  return <ViewTransition update={PAGE} enter="none" exit="none" share="none" default="none">{children}</ViewTransition>
}

interface GhostPart { part: PickPart; node: HTMLElement; rect: { left: number; top: number; width: number; height: number } }
interface Ghost { key: number; id: string; parts: GhostPart[]; fading?: boolean }

let setGhostState: React.Dispatch<React.SetStateAction<Ghost | null>> | null = null
let ghostKey = 0

/** Whether a pick may move at all: the browser can, and the reader has not asked for less motion. */
export function canMorph(): boolean {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return false
  if (document.documentElement.getAttribute('data-reduce-motion') === '1') return false
  return !prefersReducedMotion()
}

// When the last pick that moves was made, for `pickCut`.
let pickedAt = -Infinity

/**
 * Whether a pick that moves was made within the last second: for code that moves on its own when
 * the page changes (the phone pager's slide), and must cut instead, so the morph is the only motion.
 * Read during render, where React exposes no transition types, so it is a window rather than the
 * transition itself: a pick's page renders well inside it, and a tab tapped within a second of a
 * pick cutting rather than sliding is the whole cost.
 */
export function pickCut(): boolean {
  return performance.now() - pickedAt < 1000
}

/** A row's part, copied as it looks: the copy leaves the list, so the list's styles stop reaching
 *  it and every font and color the text inherited is written onto it. */
function copyOf(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement
  const from = [el, ...el.querySelectorAll<HTMLElement>('*')]
  const to = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
  from.forEach((src, i) => {
    const cs = getComputedStyle(src)
    const dst = to[i]
    for (const p of ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing'] as const) {
      dst.style.setProperty(p, cs.getPropertyValue(p))
    }
    dst.removeAttribute('id')
    if (dst instanceof HTMLImageElement) dst.removeAttribute('loading')
  })
  copy.style.margin = '0'
  copy.style.whiteSpace = 'nowrap'
  return copy
}

/** The box the text itself takes, not the block holding it: the header's name is sized to its
 *  letters too, and two boxes of different shape morph as a stretch. */
function textRect(el: HTMLElement): DOMRect {
  const range = document.createRange()
  range.selectNodeContents(el)
  // Not on a Range in every engine (jsdom); the block's box is the fallback.
  const r = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
  return r?.width ? r : el.getBoundingClientRect()
}

const rectOf = (r: DOMRect) => ({ left: r.left, top: r.top, width: r.width, height: r.height })

function capture(row: Element, id: string): Ghost | null {
  const badge = row.querySelector<HTMLElement>('[data-pick-badge]')
  const name = row.querySelector<HTMLElement>('[data-pick-name]')
  if (!badge || !name) return null
  return {
    key: ++ghostKey, id,
    parts: [
      { part: 'badge', node: copyOf(badge), rect: rectOf(badge.getBoundingClientRect()) },
      { part: 'name', node: copyOf(name), rect: rectOf(textRect(name)) },
    ],
  }
}

/**
 * Open a pick with motion: `run` (the navigation) inside a transition typed as a pick, and, given
 * the picked row and the destination's id, a ghost of the row that morphs into the destination.
 * Returns false, having done nothing, where a pick must not move; the caller then opens it as before.
 */
export function pickTransition(run: () => void, hero?: { row: Element | null; id: string } | null): boolean {
  if (!canMorph()) return false
  const ghost = hero?.row && setGhostState && !mounted.has(hero.id) ? capture(hero.row, hero.id) : null
  const set = setGhostState
  pickedAt = performance.now()
  if (ghost && set) set(ghost)
  startTransition(() => {
    addTransitionType(PICK_TYPE)
    run()
    // In the transition, so the ghost leaves in the same commit the header arrives in.
    if (ghost && set) set(g => (g?.key === ghost.key ? null : g))
  })
  if (ghost && set) {
    // Outside it: the page has not come, so the ghost goes without it.
    window.setTimeout(() => {
      set(g => (g?.key === ghost.key ? { ...g, fading: true } : g))
      window.setTimeout(() => set(g => (g?.key === ghost.key ? null : g)), PICK_FADE_MS)
    }, PICK_WAIT_MS)
  }
  return true
}

function GhostPartView({ part, id }: { part: GhostPart; id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { ref.current?.replaceChildren(part.node) }, [part])
  const { left, top, width, height } = part.rect
  return (
    <ViewTransition name={nameFor(part.part, id)} share={MORPH} enter="none" exit="none" update="none" default="none">
      <div ref={ref} style={{ position: 'fixed', left, top, width, height, display: 'flex', alignItems: 'center' }} />
    </ViewTransition>
  )
}

/** The shell's ghost layer, above the closing box. Mounted once, by the shell, outside the dialog. */
export function PickGhost() {
  const [ghost, setGhost] = useState<Ghost | null>(null)
  useLayoutEffect(() => {
    setGhostState = setGhost
    return () => { if (setGhostState === setGhost) setGhostState = null }
  }, [])
  if (!ghost) return null
  return (
    <div className="pick-ghost" aria-hidden data-fading={ghost.fading ? '' : undefined}>
      {ghost.parts.map(p => <GhostPartView key={p.part} part={p} id={ghost.id} />)}
    </div>
  )
}
