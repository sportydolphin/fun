// ─── A search pick opens from its row ─────────────────────────────────────────
//
// Picking a team in the search box morphs the row's badge and name into the team page's header,
// and a question, board or Find pick crossfades the page area, so the box reads as opening the
// thing rather than swapping screens. A player or a game, which opens over the page (the desktop
// panel, the phone sheet), goes further: the card it came from grows into that panel or sheet
// (`card`), the desktop preview card or the phone row, with the photo and the name flying on top. React's <ViewTransition> does the work; this module is the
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
import { addTransitionType, startTransition, useLayoutEffect, useRef, useState, ViewTransition } from 'react'

export const PICK_TYPE = 'search-pick'
/** A pick that opens over the page (a player or a game, in the desktop side panel or the phone
 *  sheet). Its own type because the page area must not crossfade under it: named for the crossfade, the page is drawn above every unnamed layer
 *  while the transition runs, the panel included, and covered it. */
export const PANEL_PICK_TYPE = 'search-pick-panel'

/** How long the morph runs, which pickMorph.css spells as well: a shell opened by a pick holds its
 *  content below the first screen this long (ModalShell's `useEntered`), since rendering it
 *  mid-flight is what makes a flight stutter. */
export const PICK_MORPH_MS = 400

/** How long a ghost waits for its page before it fades out on its own. Long enough for a page whose
 *  code is already in hand, which is nearly every pick after the first; short enough that a page
 *  still downloading never leaves a row hanging over the old one. */
export const PICK_WAIT_MS = 300
/** The same for a pick that grows a card into a panel or a sheet. Longer, because what waits is the
 *  whole card lifted out of the closing box, which reads as the row being pressed rather than as a
 *  frozen copy over the old page; and because the player sheet takes 510 to 680ms to mount on a
 *  production build at 4x CPU (Dec 9, 2026), so at 300ms a slow phone never saw the morph at all. */
export const PICK_CARD_WAIT_MS = 650
/** The ghost's own fade, when it gives up. Matches `.pick-ghost[data-fading]` in styles.css. */
export const PICK_FADE_MS = 120

/** A class only under a pick, 'none' for every other transition. */
const MORPH = { [PICK_TYPE]: 'pick-morph', [PANEL_PICK_TYPE]: 'pick-morph', default: 'none' }
/** The card's own class: it grows rather than flies, so it fades through rather than crossfading. */
const CARD = { [PANEL_PICK_TYPE]: 'pick-card', default: 'none' }
const PAGE = { [PICK_TYPE]: 'pick-page', default: 'none' }

/** A view-transition-name is a CSS ident, and an id is whatever the section keys on. */
const nameFor = (part: PickPart, id: string) => `pick-${part}-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`

/** `card` is the whole surface (a panel, a sheet); `badge` and `name` ride above it. */
export type PickPart = 'card' | 'badge' | 'name'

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
  // a panel that was not there, so the card always arrives anyway.
  return (
    <ViewTransition key={part === 'card' ? undefined : id} name={nameFor(part, id)} share={part === 'card' ? CARD : MORPH} enter="none" exit="none" update="none" default="none">
      {children}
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
export interface Ghost { key: number; id: string; parts: GhostPart[]; fading?: boolean }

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

// A ghost handed to the destination (`handoff`), waiting for `pickArrive` to take it.
let waiting: { key: number; set: React.Dispatch<React.SetStateAction<Ghost | null>> } | null = null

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
  giveUp: (key: number) => { if (waiting?.key === key) waiting = null },
}

/**
 * The destination of a `handoff` pick opening itself: `run` in a transition typed as a pick, taking
 * the waiting ghost with it so the two morph. False, having done nothing, when no ghost is waiting
 * (any open that is not a pick, or one whose ghost already gave up); the caller then opens as before.
 *
 * `id` is the destination's own id. The row knew only an address and the destination knows the
 * thing itself (a game by its id, where the address's slug depends on the schedule it was made
 * from), so the ghost takes the destination's name first, in a commit of its own, before it leaves.
 */
export function pickArrive(run: () => void, id: string): boolean {
  const w = waiting
  if (!w) return false
  waiting = null
  // The destination is already on screen (the same game's panel): two elements may not share a name.
  if (mounted.has(id)) { w.set(g => (g?.key === w.key ? null : g)); return false }
  w.set(g => (g?.key === w.key ? { ...g, id } : g))
  startTransition(() => {
    addTransitionType(PANEL_PICK_TYPE)
    run()
    w.set(g => (g?.key === w.key ? null : g))
  })
  return true
}

function GhostPartView({ part, id }: { part: GhostPart; id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { ref.current?.replaceChildren(part.node) }, [part])
  const { left, top, width, height } = part.rect
  const card = part.part === 'card'
  return (
    <ViewTransition name={nameFor(part.part, id)} share={card ? CARD : MORPH} enter="none" exit="none" update="none" default="none">
      <div ref={ref} style={card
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
  return (
    <div className="pick-ghost" aria-hidden data-fading={ghost.fading ? '' : undefined}>
      {ghost.parts.map(p => <GhostPartView key={p.part} part={p} id={ghost.id} />)}
    </div>
  )
}
