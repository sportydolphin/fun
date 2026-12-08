// Opening a search pick with motion: the row copied as the ghost, and the transition the page is
// built in. The why is in pickMorph.tsx; this half loads with the search box, its one caller.
import { addTransitionType, startTransition } from 'react'
import { prefersReducedMotion } from '../lib/motion'
import { PANEL_PICK_TYPE, PICK_FADE_MS, PICK_TYPE, PICK_WAIT_MS, pickShell, type Ghost, type GhostPart } from './pickMorph'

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
  if (!name) return null
  // A row with an icon rather than a photo (a game) morphs by its name alone.
  const parts: GhostPart[] = [{ part: 'name', node: copyOf(name), rect: rectOf(textRect(name)) }]
  if (badge) parts.unshift({ part: 'badge', node: copyOf(badge), rect: rectOf(badge.getBoundingClientRect()) })
  return { key: pickShell.nextKey(), id, parts }
}

/**
 * Open a pick with motion: `run` (the navigation) inside a transition typed as a pick, and, given
 * the picked row and the destination's id, a ghost of the row that morphs into the destination.
 * Returns false, having done nothing, where a pick must not move; the caller then opens it as before.
 *
 * `handoff` is for a destination that opens in a LATER commit than the navigation: a game, which
 * the section finds from its address in an effect once the navigation lands. There the navigation
 * runs as an ordinary transition, as it did before, and the ghost waits for the destination to open
 * itself through `pickArrive`, which carries the type and the ghost's removal into that commit.
 */
export function pickTransition(run: () => void, hero?: { row: Element | null; id: string } | null, opts?: { handoff?: boolean; panel?: boolean }): boolean {
  if (!canMorph()) return false
  const set = pickShell.setGhost()
  const ghost = hero?.row && set && !pickShell.isMounted(hero.id) ? capture(hero.row, hero.id) : null
  pickShell.picked()
  if (ghost && set) set(ghost)
  const handoff = !!opts?.handoff
  if (handoff) pickShell.wait(ghost && set ? { key: ghost.key, set } : null)
  startTransition(() => {
    if (!handoff) addTransitionType(opts?.panel ? PANEL_PICK_TYPE : PICK_TYPE)
    run()
    // In the transition, so the ghost leaves in the same commit the header arrives in.
    if (ghost && set && !handoff) set(g => (g?.key === ghost.key ? null : g))
  })
  if (ghost && set) {
    // Outside it: the page has not come, so the ghost goes without it.
    window.setTimeout(() => {
      pickShell.giveUp(ghost.key)
      set(g => (g?.key === ghost.key ? { ...g, fading: true } : g))
      window.setTimeout(() => set(g => (g?.key === ghost.key ? null : g)), PICK_FADE_MS)
    }, PICK_WAIT_MS)
  }
  return true
}
