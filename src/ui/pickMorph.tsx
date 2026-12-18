// ─── A search pick opens from its row ─────────────────────────────────────────
//
// Picking a team in the search box morphs the row's badge and name into the team page's header,
// and a question, board or Find pick crossfades the page area, so the box reads as opening the
// thing rather than swapping screens. A player or a game, which opens over the page (the desktop
// panel, the phone sheet), goes further: the card it came from grows into that panel or sheet
// (`card`), the desktop preview card or the phone row, with the photo and the name flying on top.
// A player goes further still: the preview's color strip grows into the band (`band`), the line
// under the name moves to the band's (`meta`), and the card's sections rise in one after another
// once the growth lands (`data-pick-rise`), so the whole page arrives rather than fading in.
// React's <ViewTransition> moves a team pick; a player or a game starts its own (`usePickReveal`).
// This module is the part React cannot do: the row is gone before the page exists.
//
// WHY A GHOST. The box closes BEFORE the page is built (CommandPalette's `activate`: building first
// held the box frozen for about 370ms on a phone, Nov 30, 2026). So by the time the page commits
// there is no row left to morph from. The shell draws a copy of the row's badge and name at the
// row's place on screen, outside the dialog, as the box closes, and removes it inside the same
// transition that builds the page. React pairs the ghost leaving with the header arriving under one
// name and morphs one into the other. Checked in Chrome, Firefox and WebKit, including a page whose
// code is lazy and suspends (Dec 7, 2026).
//
// WHY A PANEL OR A SHEET REVEALS ITSELF. Inside a view transition React holds back every update a
// layout effect asks for until the animation has started (its "spawned work", run on the
// transition's `ready`). A player card is full of those: each table drops the columns it cannot fit,
// each name shortens to fit its line, the band fits its chips. So the card was captured unfitted and
// fitted itself in the first 200ms of the flight, which lost most of the phone's frames there (the
// sweep's --pick-motion, Dec 18, 2026). Now the pick opens the shell in an ordinary transition, where
// those updates run before the browser paints, with the shell drawn invisible (`staged`). A frame
// later, with the card settled, the shell starts the view transition itself, and the only change
// inside it is the shell becoming visible and the ghost going: the capture is cheap and the flight
// has nothing left to render. React never names anything in a transition it did not start, so the
// ghost and the shell are named by hand, the ghost in the old picture and the shell in the new.
//
// WHY A TIMEOUT. A page that is slow to build keeps the ghost on screen until it commits, since its
// removal is part of the same transition. Past PICK_WAIT_MS (PICK_CARD_WAIT_MS for a card) it fades
// out on its own and the page lands with no morph: a frozen copy of a row over a page that has not
// come is worse than none.
//
// WHY A TRANSITION TYPE. Every <ViewTransition> here is 'none' except under the 'search-pick' type,
// and only a pick adds it, so Back, tabs and every other navigation start no view transition at
// all. Under reduced motion, or where the browser has no view transitions, a pick does exactly what
// it did before any of this (`pickTransition` returns false and the caller runs its old path).
//
// The pick itself (copying the row, starting the transition) is in pickStart.ts, which only the
// search box imports.
import { cloneElement, startTransition, useEffect, useLayoutEffect, useRef, useState, ViewTransition } from 'react'
import { flushSync } from 'react-dom'

export const PICK_TYPE = 'search-pick'
/** A pick that opens over the page (a player or a game, in the desktop side panel or the phone
 *  sheet). Its own type because the page area must not crossfade under it: named for the crossfade, the page is drawn above every unnamed layer
 *  while the transition runs, the panel included, and covered it. */
export const PANEL_PICK_TYPE = 'search-pick-panel'

/** How long a ghost waits for its page before it fades out on its own. Long enough for a page whose
 *  code is already in hand, which is nearly every pick after the first; short enough that a page
 *  still downloading never leaves a row hanging over the old one. */
export const PICK_WAIT_MS = 300
/** The same for a pick that grows a card into a panel or a sheet, until the shell mounts and claims
 *  the ghost (usePickReveal), after which it waits for the shell however long it settles. Longer,
 *  because what waits is the whole card lifted out of the closing box, which reads as the row being
 *  pressed rather than as a frozen copy over the old page; and because the player sheet takes 700 to
 *  770ms to mount on a production build at 4x CPU (Dec 18, 2026). Its render is time-sliced, so the
 *  timer runs during it: at 650ms the ghost gave up on a sheet already being built. */
export const PICK_CARD_WAIT_MS = 1000
/** The ghost's own fade, when it gives up. Matches `.pick-ghost[data-fading]` in styles.css. */
export const PICK_FADE_MS = 120

/** A class only under a pick, 'none' for every other transition. */
const MORPH = { [PICK_TYPE]: 'pick-morph', [PANEL_PICK_TYPE]: 'pick-morph', default: 'none' }
/** The card's own class: it grows rather than flies, so it fades through rather than crossfading. */
const CARD = { [PANEL_PICK_TYPE]: 'pick-card', default: 'none' }
/** The same classes, for the transition a shell starts by hand (`usePickReveal`). The band grows
 *  like the card; the meta line is different words on each side, so it moves without stretching. */
const classFor = (part: PickPart) => (part === 'card' ? 'pick-card' : part === 'band' ? 'pick-band' : part === 'meta' ? 'pick-text' : 'pick-morph')
/** Parts that are a surface rather than a run of text: drawn as a box, not a flex line. */
const isSurface = (part: PickPart) => part === 'card' || part === 'band'
const PAGE = { [PICK_TYPE]: 'pick-page', default: 'none' }

/** A view-transition-name is a CSS ident, and an id is whatever the section keys on. */
const nameFor = (part: PickPart, id: string) => `pick-${part}-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`

/** `card` is the whole surface (a panel, a sheet); `band` is the colored header inside it, and
 *  `badge`, `name` and `meta` (the line under the name) ride above both. */
export type PickPart = 'card' | 'band' | 'badge' | 'name' | 'meta'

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
  // one team's page to another's has nothing arriving to pair with. Not the card, which is the whole
  // panel: a key would remount it, scroll and focus with it, on every swap down a list. A pick opens
  // a panel that was not there, so the card always arrives anyway. Nor the band, for the same reason:
  // it is the sheet's drag surface, and a remount mid-swap drops a drag in progress.
  // `data-pick-part` is how a shell finds its photo and name to name them by hand (usePickReveal).
  return (
    <ViewTransition key={isSurface(part) ? undefined : id} name={nameFor(part, id)} share={part === 'card' ? CARD : MORPH} enter="none" exit="none" update="none" default="none">
      {cloneElement(children, { 'data-pick-part': part } as Record<string, string>)}
    </ViewTransition>
  )
}

/** The page area, which crossfades under a pick. */
export function PickPage({ children }: { children: React.ReactElement }) {
  return <ViewTransition update={PAGE} enter="none" exit="none" share="none" default="none">{children}</ViewTransition>
}

export interface GhostPart {
  part: PickPart; node: HTMLElement; rect: { left: number; top: number; width: number; height: number }
  /** The card's ground, under the copy: a row's own background is a tint over the box. */
  surface?: string
  /** The card's corners, as its source drew them. */
  radius?: string
}
/** The search box's dim, kept on screen by the ghost (`.pick-scrim`) once the box has closed. */
export interface GhostScrim { background: string; filter: string }
export interface Ghost { key: number; id: string; parts: GhostPart[]; scrim?: GhostScrim; fading?: boolean }

let setGhostState: React.Dispatch<React.SetStateAction<Ghost | null>> | null = null
let ghostKey = 0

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

// The ghost of a panel or sheet pick, waiting for its shell to reveal itself (`usePickReveal`); for a
// `handoff`, first for the destination to name itself (`pickArrive`). `id` is the shell's `pickId`.
let waiting: { key: number; id: string; set: React.Dispatch<React.SetStateAction<Ghost | null>>; claimed?: boolean } | null = null

/** For pickStart.ts, which opens a pick: the shell's ghost state, which lives here with the ghost.
 *  Split so the code that copies a row and starts the transition loads with the search box, while
 *  the shell's first load carries only what a destination needs. */
export const pickShell = {
  setGhost: () => setGhostState,
  nextKey: () => ++ghostKey,
  isMounted: (id: string) => mounted.has(id),
  picked: () => { pickedAt = performance.now() },
  // A ghost that gave up morphs into nothing, so a shell mounting after it should arrive as usual.
  missed: () => { pickedAt = -Infinity },
  wait: (w: typeof waiting) => { waiting = w },
  /** False for a ghost a shell has claimed: it is settling and will take the ghost itself. */
  giveUp: (key: number): boolean => {
    if (waiting?.key !== key) return true
    if (waiting.claimed) return false
    waiting = null
    return true
  },
}

/**
 * The destination of a `handoff` pick opening itself: `run` in a transition, with the waiting ghost
 * renamed for it, so the shell it opens finds the ghost and grows from it (usePickReveal). False, having done nothing, when no ghost is waiting
 * (any open that is not a pick, or one whose ghost already gave up); the caller then opens as before.
 *
 * `id` is the destination's own id. The row knew only an address and the destination knows the
 * thing itself (a game by its id, where the address's slug depends on the schedule it was made
 * from), so the ghost takes the destination's name first, in a commit of its own, before it leaves.
 */
export function pickArrive(run: () => void, id: string): boolean {
  const w = waiting
  if (!w) return false
  // The destination is already on screen (the same game's panel): two elements may not share a name.
  if (mounted.has(id)) { waiting = null; w.set(g => (g?.key === w.key ? null : g)); return false }
  w.id = id
  w.set(g => (g?.key === w.key ? { ...g, id } : g))
  // A plain transition: the shell it opens reveals itself (usePickReveal).
  startTransition(run)
  return true
}

/**
 * A panel or a sheet opened by a pick: `staged` while it settles out of sight, and `done` once the
 * card's growth has finished (or at once, where nothing grows), which is when the content below its
 * first screen may render. `ref` is the shell's surface, the element the card grows into.
 *
 * A shell that stays mounted while its pick changes (the desktop panel moving down a list) does not
 * grow again: the ghost simply goes, as it did before this hook.
 */
/** Of a shell's elements marked as `part`, the one on screen: a two-way player's sheet draws the band
 *  in each role's pane, and the pane not shown sits beside the sheet. The first, where nothing has a
 *  box to tell them apart. */
function onScreen(root: HTMLElement, part: PickPart): HTMLElement | null {
  const all = [...root.querySelectorAll<HTMLElement>(`[data-pick-part="${part}"]`)]
  const box = root.getBoundingClientRect()
  return all.find(el => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.right > box.left && r.left < box.right
  }) ?? all[0] ?? null
}

/** How long the sections take to rise in after the growth, the last one's delay included
 *  (`[data-pick-grow="enter"]` in pickMorph.css), before the marker comes off. Off, a section mounted
 *  later (the other role's pane, on its first swipe) does not rise in on its own. */
export const PICK_RISE_MS = 700

export function usePickReveal(pickId: string | undefined, ref: React.RefObject<HTMLElement | null>): { staged: boolean; done: boolean } {
  const [staged, setStaged] = useState(() => !!pickId && waiting?.id === pickId)
  const [done, setDone] = useState(!staged)
  // What it opened on, as state rather than a ref, so a second run of the effect (StrictMode) still
  // reads an opening as one.
  const [openedFor] = useState(() => (staged ? pickId : undefined))
  // Mounted: the ghost waits for this shell now, not on its timer.
  useLayoutEffect(() => {
    if (openedFor && waiting?.id === openedFor) waiting.claimed = true
  }, [openedFor])
  useEffect(() => {
    const w = waiting
    if (!pickId || w?.id !== pickId) return
    if (pickId !== openedFor) { waiting = null; w.set(g => (g?.key === w.key ? null : g)); return }
    // A frame after the commit that mounted it: its own updates have run, and any its first effects
    // asked for (a cached read landing) have had their turn.
    let canceled = false
    const frame = requestAnimationFrame(() => {
      if (!canceled) reveal(pickId, ref, () => setStaged(false), () => startTransition(() => setDone(true)))
    })
    return () => { canceled = true; cancelAnimationFrame(frame) }
  }, [pickId, ref, openedFor])
  return { staged, done }
}

/** Grow the waiting ghost into the shell: a view transition started by hand, the shell shown inside it. */
function reveal(id: string, ref: React.RefObject<HTMLElement | null>, show: () => void, finish: () => void) {
  const w = waiting
  const ghost = [...document.querySelectorAll<HTMLElement>('.pick-ghost:not([data-fading]) [data-ghost-part]')]
  // The ghost gave up while the shell settled: the shell simply appears, as after any ghost that gives up.
  if (!w || w.id !== id || !ghost.length || typeof document.startViewTransition !== 'function') {
    show()
    finish()
    return
  }
  waiting = null
  const named: HTMLElement[] = []
  const name = (el: HTMLElement, part: PickPart) => {
    el.style.setProperty('view-transition-name', nameFor(part, id))
    el.style.setProperty('view-transition-class', classFor(part))
    named.push(el)
  }
  const parts = ghost.map(el => el.dataset.ghostPart as PickPart)
  ghost.forEach((el, i) => name(el, parts[i]))
  // THE DIM CARRIES THROUGH. The ghost holds the search box's dim since the box closed (PickGhost);
  // it pairs here with the sheet's own, so the page under them never shows bright between the two.
  // Where the shell has none (the desktop panel), the dim fades out as the card grows.
  const scrim = document.querySelector<HTMLElement>('.pick-scrim:not([data-fading])')
  const scrimName = `pick-scrim-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`
  const nameScrim = (el: HTMLElement) => {
    el.style.setProperty('view-transition-name', scrimName)
    el.style.setProperty('view-transition-class', 'pick-scrim')
    named.push(el)
  }
  if (scrim) nameScrim(scrim)
  let rising: HTMLElement | null = null
  // Unnamed after, or the next transition anywhere would find the shell still named.
  const unname = () => {
    for (const el of named) { el.style.removeProperty('view-transition-name'); el.style.removeProperty('view-transition-class') }
  }
  let shown = false
  const swap = () => {
    if (shown) return
    shown = true
    flushSync(() => {
      show()
      w.set(g => (g?.key === w.key ? null : g))
    })
  }
  try {
    const vt = document.startViewTransition({
      update: () => {
        swap()
        // Only the parts the ghost has: a named part with nothing to pair with would fade in on its own.
        const root = ref.current
        if (!root) return
        for (const part of parts) {
          const el = part === 'card' ? root : onScreen(root, part)
          if (el) name(el, part)
        }
        const dim = scrim ? root.parentElement?.querySelector<HTMLElement>(':scope > [data-pick-scrim]') : null
        if (dim) {
          // Already dim, so its own fade-in (a phone sheet's) is skipped: captured partway, the sheet
          // came up lighter than the box had left the page. Finished rather than removed, which
          // would restart it.
          dim.getAnimations?.().forEach(a => a.finish())
          nameScrim(dim)
        }
        // The sections under the band sit out the flight, so the card that grows is the band on an
        // empty ground, and rise in once it lands: captured mid-fade, a page of tables arrived as a
        // gray blur. Set on the element rather than rendered: it lives for one flight, and a render
        // to clear it would cost a frame on the phone the growth is already busiest on.
        rising = root
        root.setAttribute('data-pick-grow', 'flight')
      },
      types: [PANEL_PICK_TYPE],
    })
    vt.finished.finally(() => {
      unname()
      if (rising) {
        const el = rising
        el.setAttribute('data-pick-grow', 'enter')
        window.setTimeout(() => { if (el.getAttribute('data-pick-grow') === 'enter') el.removeAttribute('data-pick-grow') }, PICK_RISE_MS)
      }
      finish()
    })
  } catch {
    // A browser whose view transitions take only a callback (Chrome before 125) throws on the
    // options, as React's own call does there: the shell appears with no growth.
    unname()
    swap()
    finish()
  }
}

function GhostPartView({ part, id }: { part: GhostPart; id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { ref.current?.replaceChildren(part.node) }, [part])
  const { left, top, width, height } = part.rect
  const card = part.part === 'card'
  return (
    <ViewTransition name={nameFor(part.part, id)} share={card ? CARD : MORPH} enter="none" exit="none" update="none" default="none">
      <div ref={ref} data-ghost-part={part.part} style={isSurface(part.part)
        ? { position: 'fixed', left, top, width, height, overflow: 'hidden', borderRadius: part.radius, background: part.surface }
        : { position: 'fixed', left, top, width, height, display: 'flex', alignItems: 'center' }} />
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
  const fading = ghost.fading ? '' : undefined
  return (
    <>
      {/* Its own layer, under the ghost and under the closing box (pickMorph.css), which would
          otherwise be dimmed as it fades. */}
      {ghost.scrim && <div className="pick-scrim" aria-hidden data-fading={fading} style={{ background: ghost.scrim.background, backdropFilter: ghost.scrim.filter }} />}
      <div className="pick-ghost" aria-hidden data-fading={fading}>
        {ghost.parts.map(p => <GhostPartView key={p.part} part={p} id={ghost.id} />)}
      </div>
    </>
  )
}
