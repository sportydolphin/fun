// Opening a search pick with motion: the row copied as the ghost, and the transition the page is
// built in. The why is in pickMorph.tsx; this half loads with the search box, its one caller.
import { addTransitionType, startTransition } from 'react'
import { prefersReducedMotion } from '../lib/motion'
import { PICK_CARD_WAIT_MS, PICK_FADE_MS, PICK_TYPE, PICK_WAIT_MS, pickShell, type Ghost, type GhostPart, type GhostScrim } from './pickMorph'

/** Whether a pick may move at all: the browser can, and the reader has not asked for less motion. */
export function canMorph(): boolean {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return false
  if (document.documentElement.getAttribute('data-reduce-motion') === '1') return false
  return !prefersReducedMotion()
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
    // The box's match highlight belongs to the box: carried along, it tinted the name all the way
    // into the band, where the name it lands on has none.
    if (dst.tagName === 'MARK') { dst.style.background = 'none'; dst.style.color = 'inherit' }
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

/** What a card's copy keeps of each element: its box and its ink. The list's and the pane's styles
 *  reach the original through selectors the copy, outside the box, no longer matches. */
const BOX_PROPS = [
  'display', 'box-sizing', 'width', 'height', 'min-width', 'min-height', 'max-width',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
  'background-color', 'background-image', 'box-shadow', 'opacity', 'overflow',
  'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-items', 'align-self',
  'justify-content', 'row-gap', 'column-gap', 'grid-template-columns', 'grid-template-rows',
  'color', 'fill', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant-numeric',
  'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-overflow', 'white-space',
  'vertical-align', 'object-fit',
] as const

/**
 * A whole card copied as it looks, for the part that grows: every element's box and ink written
 * onto it. The photo and the name fly on their own, so their places in the copy are left empty
 * rather than drawn twice. Built once, on the pick, so its cost (a few ms for a row, more for the
 * desktop card) is paid where the box is closing anyway.
 */
function copyCard(el: HTMLElement, flying: Element[]): HTMLElement {
  // A part's frame goes with it: the desktop card rings its photo in a wrapper of its own, which
  // left in the copy is an empty circle where the photo was.
  const own = flying.flatMap(e => (e.parentElement && e.parentElement !== el && e.parentElement.children.length === 1 ? [e, e.parentElement] : [e]))
  const copy = el.cloneNode(true) as HTMLElement
  const from = [el, ...el.querySelectorAll<HTMLElement>('*')]
  const to = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
  from.forEach((src, i) => {
    const cs = getComputedStyle(src)
    const dst = to[i]
    for (const p of BOX_PROPS) dst.style.setProperty(p, cs.getPropertyValue(p))
    for (const a of ['id', 'data-pick-badge', 'data-pick-name', 'data-pick-band', 'data-pick-meta', 'data-pick-card', 'role', 'aria-selected']) dst.removeAttribute(a)
    if (dst instanceof HTMLImageElement) dst.removeAttribute('loading')
    if (own.includes(src)) dst.style.visibility = 'hidden'
  })
  copy.style.margin = '0'
  copy.scrollTop = el.scrollTop
  return copy
}

/** What the card stands on: the nearest solid background at or under it. A lit row's own is a
 *  tint, which the copy keeps on top; alone, over a box that is closing, it shows the page through. */
function surfaceOf(el: Element): string {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const bg = getComputedStyle(e).backgroundColor
    const alpha = /rgba?\([^)]*,\s*([\d.]+)\)$/.exec(bg)
    if (bg && bg !== 'transparent' && (!alpha || Number(alpha[1]) >= 1)) return bg
  }
  return 'Canvas'
}

/**
 * Where a pick grows from. On a desktop the lit row has its card beside the list, which is already
 * the picture, the name and the figures the panel opens on, so the card is what grows (the picked
 * row is always the lit one: Enter takes it, and a pointer lights a row before it clicks it). On a
 * phone, and wherever there is no card, the row itself.
 */
function sourceOf(row: Element): HTMLElement {
  const card = row.getAttribute('aria-selected') === 'true'
    ? row.closest('[role="dialog"]')?.querySelector<HTMLElement>('[data-pick-card]')
    : null
  return card && card.getBoundingClientRect().width > 0 ? card : row as HTMLElement
}

function capture(row: Element, id: string, card: boolean): Ghost | null {
  const from = sourceOf(row)
  const badge = from.querySelector<HTMLElement>('[data-pick-badge]') ?? row.querySelector<HTMLElement>('[data-pick-badge]')
  const name = from.querySelector<HTMLElement>('[data-pick-name]') ?? row.querySelector<HTMLElement>('[data-pick-name]')
  if (!name) return null
  // The name flies on its own beside a photo, into a header that sets it the same way. A row with an
  // icon instead (a game) names its line in a few words and lands on a line score many times wider,
  // which stretched the words across the panel; where the card grows, the card carries it alone.
  const flying = badge || !card ? [badge, name].filter(e => e != null) : []
  const parts: GhostPart[] = flying.map(e => e === badge
    ? { part: 'badge' as const, node: copyOf(e), rect: rectOf(e.getBoundingClientRect()) }
    : { part: 'name' as const, node: copyOf(e), rect: rectOf(textRect(e)) })
  // A person's card has a band and a line under the name to land on; a game's has neither, and a
  // part with nothing to pair with fades out where it stood. Only a card pick: a team's page has no
  // band, and its photo and name fly in React's own transition, which names no other part.
  if (card && badge) {
    // The desktop card's color strip, a box of its own color: grown into the band, its copy is
    // only the color, which the ghost draws as its ground. The phone row has none.
    const band = from.querySelector<HTMLElement>('[data-pick-band]')
    if (band && band.getBoundingClientRect().width > 0) {
      const cs = getComputedStyle(from)
      parts.push({
        part: 'band', node: document.createElement('div'), rect: rectOf(band.getBoundingClientRect()),
        surface: getComputedStyle(band).backgroundColor,
        // The card's top corners: drawn over the card, a square strip would stick out of them.
        radius: `${cs.borderTopLeftRadius} ${cs.borderTopRightRadius} 0 0`,
      })
      flying.push(band)
    }
    const meta = from.querySelector<HTMLElement>('[data-pick-meta]') ?? row.querySelector<HTMLElement>('[data-pick-meta]')
    if (meta && meta.textContent?.trim()) {
      parts.push({ part: 'meta', node: copyOf(meta), rect: rectOf(meta.getBoundingClientRect()) })
      flying.push(meta)
    }
  }
  // First, so the photo and the name are drawn over it in the flight as well as before it.
  if (card) {
    const surface = surfaceOf(from)
    // The flight's own ground (pickMorph.css): the pseudo-elements inherit it from the root.
    document.documentElement.style.setProperty('--pick-surface', surface)
    parts.unshift({
      part: 'card', node: copyCard(from, flying), rect: rectOf(from.getBoundingClientRect()),
      surface, radius: getComputedStyle(from).borderTopLeftRadius,
    })
  }
  // In paint order, the order the band draws them in: a view transition stacks its groups by where
  // each was in the document, so a band after the photo would cover it in the old picture.
  parts.sort((x, y) => PAINT_ORDER.indexOf(x.part) - PAINT_ORDER.indexOf(y.part))
  return { key: pickShell.nextKey(), id, parts }
}

const PAINT_ORDER = ['card', 'band', 'badge', 'name', 'meta'] as const

/**
 * The box's dim, taken over by the ghost for a pick that opens over the page. Left to fade with the
 * box, it went in 120ms and the page stood bright while the sheet settled, then the sheet's own dim
 * came back as the growth started: on a phone, a blink between the box and the sheet (Dec 18, 2026).
 * The ghost draws the same dim and the box's is hidden in the same frame, so nothing changes on screen
 * until the growth hands the dim to the sheet (usePickReveal), or fades it, where there is no sheet.
 */
function takeScrim(row: Element): GhostScrim | undefined {
  const backdrop = row.closest('.cmdk-root')?.querySelector<HTMLElement>('.cmdk-backdrop')
  if (!backdrop) return undefined
  const cs = getComputedStyle(backdrop)
  const scrim = { background: cs.backgroundColor, filter: cs.backdropFilter || 'none' }
  // The box unmounts once it has faded; until then its dim would lie over the ghost's.
  backdrop.style.setProperty('visibility', 'hidden', 'important')
  return scrim
}

/**
 * Open a pick with motion: `run` (the navigation) inside a transition, and, given the picked row and
 * the destination's id, a ghost of the row that morphs into the destination. Returns false, having
 * done nothing, where a pick must not move; the caller then opens it as before.
 *
 * A team's page is built inside a transition typed as a pick, which React animates. A `panel` (a
 * player or a game, opening over the page) is built in a plain one, and the ghost waits for the
 * shell to settle and grow from it (pickMorph.tsx, "why a panel or a sheet reveals itself").
 *
 * `handoff` is for a destination that opens in a LATER commit than the navigation: a game, which
 * the section finds from its address in an effect once the navigation lands, and names the waiting
 * ghost for itself through `pickArrive`.
 */
export function pickTransition(run: () => void, hero?: { row: Element | null; id: string } | null, opts?: { handoff?: boolean; panel?: boolean }): boolean {
  if (!canMorph()) return false
  const set = pickShell.setGhost()
  const ghost = hero?.row && set && !pickShell.isMounted(hero.id) ? capture(hero.row, hero.id, !!opts?.panel) : null
  pickShell.picked()
  const panel = !!opts?.panel || !!opts?.handoff
  if (ghost && panel && hero?.row) ghost.scrim = takeScrim(hero.row)
  if (ghost && set) set(ghost)
  if (panel) {
    pickShell.wait(ghost && set && hero ? { key: ghost.key, id: hero.id, set } : null)
    startTransition(run)
  } else {
    startTransition(() => {
      addTransitionType(PICK_TYPE)
      run()
      // In the transition, so the ghost leaves in the same commit the header arrives in.
      if (ghost && set) set(g => (g?.key === ghost.key ? null : g))
    })
  }
  if (ghost && set) {
    // Outside it: the page has not come, so the ghost goes without it.
    window.setTimeout(() => {
      if (!pickShell.giveUp(ghost.key)) return
      // Only while it is still up: a ghost already gone landed, and its shell has mounted.
      set(g => {
        if (g?.key !== ghost.key) return g
        pickShell.missed()
        return { ...g, fading: true }
      })
      window.setTimeout(() => set(g => (g?.key === ghost.key ? null : g)), PICK_FADE_MS)
    }, ghost.parts[0]?.part === 'card' ? PICK_CARD_WAIT_MS : PICK_WAIT_MS)
  }
  return true
}
