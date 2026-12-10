import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useMediaQuery } from '@mui/material'
import { useSwipeNav } from '../AccessibilityContext'
import { anyShellOpen } from './ModalShell'
import { pickCut } from './pickMorph'

// Finger-tracking tab pager for touch devices. The active view and, during a drag, the
// one neighbor in the drag direction translate 1:1 with the finger; releasing past a
// threshold commits to that neighbor (animating the rest of the way), otherwise it
// springs back. Desktop is untouched: it renders the active panel as-is.
//
// Why the fuss with keys + a stable track: the neighbor view is a heavy tab (it fetches
// its own data). It's mounted once when the drag starts, and on commit the same keyed cell
// simply switches from "neighbor" to "active", so React reuses its DOM and it is never
// remounted and never refetches mid-swipe.
//
// Scroll model: the app scrolls the window (no inner scroll container). Each tab keeps its
// own scroll position: entering a tab (tap or swipe) restores where you last left it, and
// leaving records the spot. During a drag the incoming pane is pinned (`pinTop`) to the
// exact position the tab will land at, so committing is jump-free: no reset, no jitter. A
// first-visit tab lands at its top, tucked just under the pinned nav (see `freshTarget`).

const LOCK_PX = 10          // movement before we decide horizontal-swipe vs vertical-scroll
const COMMIT_FRACTION = 0.28 // fraction of the width a slow drag must pass to switch tabs
const FLICK_VELOCITY = 0.3  // px/ms: a release faster than this commits the swipe even when it
                            // never crossed COMMIT_FRACTION, so a quick little flick pages the tab
const FLICK_MIN_PX = 12     // but the flick must have traveled at least this far, so a stationary
                            // finger-jitter on release is never mistaken for a flick
const SCROLLER_FLICK_VELOCITY = 0.5 // px/ms: a horizontal flick faster than this pages the tab even
                            // when it starts inside a sideways scroller (the stats table): a hard
                            // flick reads as tab intent, since nobody flicks fast just to nudge a
                            // table over. Slower drags still scroll the table as before.
const ANIM_MS = 260          // a swipe's release (commit or spring-back)
// A nav-tap slide is ALWAYS one screen, whatever the distance: the target slides in from the
// tapped side and the current slides out, the way a tab bar should feel. Growing the travel with
// distance, so a far jump slides PAST every tab in between, is spatially honest but the least
// smooth option, whizzing several screens of heavy content past in a third of a second.
// One screen means one duration, tuned to move in lockstep with the bottom bar's own indicator
// (same length, same curve), so the page and the little selector bubble travel together.
const TAP_MS = 300

/**
 * When the reader last touched, scrolled or wheeled anywhere, for the tab warm-up to keep clear of.
 *
 * Mounting a hidden tab is 100 to 250ms of main thread on a mid-range phone, and a scroll in
 * progress needs that thread for every frame it does not hand to the compositor. Warmed on idle
 * callbacks alone, the warm-up landed in the gaps BETWEEN a scroll's frames, which an idle callback
 * counts as idle, so the first swipes of a session (and every swipe of a player sheet opened over
 * the section) stuttered while Schedule, Teams and Standings were built underneath them.
 */
let lastInputAt = 0
let inputWatched = false
function watchInput() {
  if (inputWatched || typeof window === 'undefined') return
  inputWatched = true
  const mark = () => { lastInputAt = performance.now() }
  // Keys too: typing in the search box is reading, and a hidden tab built between two keys holds
  // the second one up (below).
  for (const e of ['touchstart', 'touchmove', 'scroll', 'wheel', 'keydown'] as const) {
    window.addEventListener(e, mark, { passive: true, capture: true })
  }
}
/** How long the screen has to have been still before a tab is warmed. */
const WARM_QUIET_MS = 900
// The one easing both the tap slide and a swipe's release use. It is the SAME curve the bottom
// nav's indicator rides (see BottomNav), which is what lets the two stay in sync: a fast start and
// a long, soft settle, so the page arrives without a hard stop.
const SLIDE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const RESIST = 0.3          // rubber-band factor when dragging past the first/last tab
const GAP = 16              // gutter shown between panes while swiping, so they aren't cramped

// Does the touch start inside something that scrolls horizontally on its own (the home
// scoreboard strip, the wide stats table)? If so, that inner scroller owns the gesture, so
// leave it be instead of stealing it for a tab swipe, but only while it still has room to
// scroll in the drag's direction (`dir`: 1 = finger moving left toward the next tab, -1 =
// finger moving right toward the previous tab). Once the scroller is pinned against that
// edge, the drag falls through to the tab pager, so an extra flick at the end of the table
// pages on to the next/previous tab. Tab-switching stays available everywhere outside such
// scrollers (and via the nav).
//
// Exception: an element flagged `data-swipe-handle` is a frozen part of a scroller that
// stays put while the rest scrolls under it (the stats table's pinned name/sort columns).
// A horizontal drag there is meant to page tabs, not scroll the table, so we bow out:
// the scroller keeps only its actually-scrolling cells, giving the pager a grab handle.
function ownsHorizontalScroll(from: EventTarget | null, stop: HTMLElement, dir: -1 | 1): boolean {
  let el = from instanceof HTMLElement ? from : null
  if (el?.closest('[data-swipe-handle]')) return false
  while (el && el !== stop) {
    const ox = getComputedStyle(el).overflowX
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
      // dir 1 reveals content to the right (scrollLeft grows toward its max); dir -1 reveals
      // content to the left (scrollLeft shrinks toward 0). The scroller keeps the gesture only
      // if it can still move that way; at the edge it lets go so the pager can take over.
      const max = el.scrollWidth - el.clientWidth
      const hasRoom = dir > 0 ? el.scrollLeft < max - 1 : el.scrollLeft > 1
      if (hasRoom) return true
    }
    el = el.parentElement
  }
  return false
}

interface Props {
  index: number
  panels: ReactNode[]
  onIndexChange: (i: number) => void
  minHeight?: string // floors the container so short tabs stay swipeable in their empty space
  padX?: number // horizontal inset (px) applied *inside* each pane, so the container can run
                // full-bleed to the screen edge while content keeps its gutter: a pane then
                // slides all the way off-screen instead of clipping at a padded barrier.
                // Which scroll model the pager sits in:
                //   'window' (default): the page itself scrolls, one shared viewport, per-tab scroll memory
                //     against window.scrollY. The home tabs.
                //   'pane': the pager fills a fixed-height flex slot and EACH PANE scrolls itself. For the
                //     Game Center, which is a modal: the body is scroll-locked while it's open, so all the
                //     window bookkeeping above (scroll memory, nav pinning, toolbar-clamp guard) is not just
                //     unnecessary but actively wrong. Each pane keeping its own scroller also means a tab
                //     remembers its own depth for free, instead of the single shared scroller carrying a deep
                //     play-by-play's position over onto a short recap.
  mode?: 'window' | 'pane'
  /** Keep visited panels mounted on a desktop too, where the pager otherwise renders the active
   *  panel alone. For tabs that fetch on mount (MLB's), which would otherwise refetch on every tab
   *  change. Window mode only. */
  keepAlive?: boolean
  /**
   * Warm only the two tabs beside this one until the reader has changed tabs at all, then the rest.
   * For a section whose tabs read data its landing page does not: see the warm-up below.
   */
  warmNeighborsFirst?: boolean
}

/**
 * A kept-alive pane, frozen while it stays hidden.
 *
 * Keeping visited tabs mounted (`keepAlive`, and the phone pager's visited set) made a tab
 * switch re-render EVERY visited tab, not just the one arriving: the section re-renders on the
 * switch and hands each panel a fresh element, so returning to a "cached" tab cost more the more
 * tabs had been opened. About 200ms of main thread per click in a dev build with all five
 * visited, and the toolbar's lit tab waits for it.
 *
 * So a pane that was hidden and is still hidden skips its render. It still renders on the way out
 * (the section's PanelActiveContext inside it has to learn it is hidden, or a hidden tab goes on
 * polling) and on the way in, with whatever props are current by then. Context changes still reach
 * a frozen pane, which is how a hidden tab hears it is hidden; only prop changes wait.
 */
const Hold = memo(function Hold({ children }: { hidden: boolean; children: ReactNode }) {
  return <>{children}</>
}, (prev, next) => prev.hidden && next.hidden)

export default function SwipeableViews({ index, panels, onIndexChange, minHeight, padX = 0, mode = 'window', keepAlive = false, warmNeighborsFirst = false }: Props) {
  const paneMode = mode === 'pane'
  const isMobile = useMediaQuery('(max-width:600px)')
  // Accessibility opt-out. With swiping off, the pager takes exactly the same path desktop
  // already takes (render the active panel and touch nothing else), so there is no second
  // code path to keep working, and no gesture listener bound to steal a drag. Tabs are still
  // reachable by tapping the nav, which was always the primary way in.
  // The hook is called unconditionally and the two are combined after: `isMobile &&
  // useSwipeNav()` would short-circuit the hook away, changing the hook count on the render
  // where the viewport crosses 600px.
  const swipeNav = useSwipeNav()
  const pagerOn = isMobile && swipeNav
  const containerRef = useRef<HTMLDivElement>(null)

  // Keep-alive set: every tab index that has ever been shown (active or swiped-to). Those
  // stay mounted-but-hidden so returning to one is a repaint of already-computed content,
  // not a fresh mount that re-runs the tab's heavy data-shaping mid-swipe (the swipe
  // stutter, worst on the Stats tab). First visit still mounts once; repeat visits don't.
  const visited = useRef<Set<number>>(new Set())

  // Per-tab scroll memory (window scrollY, keyed by panel index) + the last index we were
  // on, so an index change can tell where we came from and where we're going.
  const scrollByIndex = useRef<Map<number, number>>(new Map())

  // The pane actually in flow. It equals `index` at rest, but LAGS it during a nav-tap slide:
  // the parent flips `index` the instant a pill is tapped, and we keep the outgoing pane on
  // screen and slide the two across one screen before letting this catch up. That is what makes
  // a tap animate the same way a swipe does instead of hard-cutting to the new page. A swipe
  // commit sets this itself, so `index` and this move together and the tap path below never
  // fires for a swipe.
  const [activeIndex, setActiveIndex] = useState(index)
  // With no pager there is no slide for the in-flow pane to lag behind, so it follows `index` in
  // the SAME render. Caught up in the layout effect below instead, a desktop tab click rendered
  // twice: once with the old tab still in flow (handed the new props, so it re-rendered in full)
  // and again, nested in the commit, to swap in the new one. Set during render, React reruns only
  // this component before its children, so they render once.
  // A SEARCH PICK CUTS TO ITS PANE the same way, in the pick's own render: its badge and name morph
  // into the page's header (src/ui/pickMorph.tsx), which React pairs only when the header mounts in
  // the pick's transition and on screen. A slide parks the pane a screen to the side, and catching up
  // in an effect mounts it in a later commit, outside the transition.
  if ((!pagerOn || pickCut()) && activeIndex !== index) setActiveIndex(index)
  // The pane sliding in: a swipe's neighbor (activeIndex ± 1) or a tap's target (any index,
  // still shown one screen over so a far jump travels the same short distance as a near one).
  const [incoming, setIncoming] = useState(-1)
  const slideTimer = useRef<number | null>(null)
  const animating = useRef(false)
  const prevActive = useRef(index)
  // Scroll depth captured the instant a swipe commits, before React swaps in the new (often
  // shorter) pane. Reading window.scrollY in the restore effect below would be too late: a
  // shorter incoming pane lets the browser clamp scrollY upward first, which pops the
  // scrolled-away app toolbar back into view. The effect restores from this pre-commit value
  // instead, keeping the toolbar tucked exactly as it was.
  const commitScrollY = useRef<number | null>(null)

  // Where a freshly-entered (never-scrolled) tab should land: stay put if we're near the
  // top, otherwise snap up to the tab's start with the app toolbar tucked away. Nothing is
  // pinned above it on a phone (the section nav is the bottom bar), so that start is the target;
  // the offset for a pinned tab row went with the row. Mirrors the old commit-time reset.
  const freshTarget = (curY: number) => {
    const el = containerRef.current
    if (!el) return curY
    const contentTop = el.getBoundingClientRect().top + window.scrollY
    return Math.min(curY, Math.max(0, contentTop))
  }
  // Split scroll into two parts so the page chrome never jumps vertically when swiping tabs:
  //   • chrome offset: how far the app toolbar has scrolled away, 0…T (T = the "tucked" line
  //     where the nav is fully pinned). This governs the nav's on-screen position.
  //   • content offset: scroll past T, i.e. how deep into the tab's own content you are.
  // Switching tabs keeps the CURRENT chrome offset (so the nav stays exactly where it is) and
  // applies only the destination tab's remembered content offset beneath it. A tab last left
  // scrolled deep restores that depth; one left at its top lands at its top, but in both
  // cases the nav bar holds still.
  const targetFor = (i: number, curY: number) => {
    const T = freshTarget(Number.POSITIVE_INFINITY) // tucked line (nav pinned, toolbar off)
    const chrome = Math.min(curY, T)                // preserve current toolbar-reveal state
    const remembered = scrollByIndex.current.get(i)
    const content = remembered == null ? 0 : Math.max(0, remembered - T) // that tab's depth past T
    return chrome + content
  }

  // Restore on enter, record on leave, keyed on the pane that actually became active, so a
  // tap slide restores scroll at the END of its animation (when activeIndex catches up), not
  // the instant the tap fired. The incoming pane was pinned to exactly `targetFor`, so
  // scrolling here produces no visible jump.
  useLayoutEffect(() => {
    if (prevActive.current === activeIndex) return
    // Pane mode owns no window scroll: each pane has its own scroller, and the modal above it
    // has the body locked, so there is nothing to save or restore here.
    if (!pagerOn || paneMode) { prevActive.current = activeIndex; return }
    // Prefer the depth captured at commit time (see commitScrollY): window.scrollY here is
    // post-clamp on a swipe into a shorter pane, which would lose the toolbar-hidden state.
    // A tap (no capture) falls back to the live scroll position.
    const fromY = commitScrollY.current ?? window.scrollY
    commitScrollY.current = null
    scrollByIndex.current.set(prevActive.current, fromY)
    const target = targetFor(activeIndex, fromY)
    prevActive.current = activeIndex
    window.scrollTo(0, target)
    // `targetFor` reads refs and the live layout, so a stale copy computes the same target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, pagerOn, paneMode])

  // End a slide (or a swipe commit): show the destination in flow and reset the track. Reads
  // everything from refs/stable setters so the touch handlers can call a frozen copy of it.
  //
  // Always snapshot the pre-swap scroll depth (see commitScrollY), so a swap into a shorter
  // pane keeps the toolbar-hidden state whichever way the swap was triggered. `notify` tells
  // the parent only on a SWIPE: on a tap the parent already moved `index` (it is what started
  // this slide), so calling onIndexChange again would double-push history.
  const commitTo = (to: number, notify: boolean) => {
    commitScrollY.current = window.scrollY
    if (notify) latest.current.onIndexChange(to)
    setActiveIndex(to)
    setEngaged(false); setAnim(false); setOffset(0); setIncoming(-1); setSlideTarget(null)
    animating.current = false
  }

  // Slide to `to` because the parent changed `index` off the pager (a nav tap). The outgoing pane
  // stays in flow at its current scroll; the target is parked ONE screen over on the tapped side
  // (never its true distance; see TAP_MS) and the track slides that one screen across. commitTo
  // then swaps `to` into flow. So a tab four away arrives on the same short, smooth slide as the
  // one next door, instead of the track racing past the tabs in between.
  const startSlide = (to: number) => {
    const el = containerRef.current
    const from = activeIndex
    if (to === from || !el) { setActiveIndex(to); return }
    const d: 1 | -1 = to > from ? 1 : -1
    const width = el.clientWidth
    if (paneMode) setPinTop(0)
    else { const curY = window.scrollY; setPinTop(curY - targetFor(to, curY)) }
    setSlideTarget(to); setSlideMs(TAP_MS); setOffset(0); setAnim(false); setEngaged(true)
    animating.current = true
    // Next frame: with the target parked one screen to the side, animate the track across to it.
    requestAnimationFrame(() => { setAnim(true); setOffset(-d * (width + GAP)) })
    if (slideTimer.current) window.clearTimeout(slideTimer.current)
    slideTimer.current = window.setTimeout(() => { slideTimer.current = null; commitTo(to, false) }, TAP_MS)
  }

  // The parent moved `index` (a nav tap, a Back, a deep link). Turn it into a slide when the
  // pager is live; otherwise (desktop, or swiping opted out) just show it, as before.
  useLayoutEffect(() => {
    if (index === activeIndex) return
    if (!pagerOn) { setActiveIndex(index); return }
    // A second tap mid-slide: drop the running one and snap to the newest target, so rapid
    // taps always finish on the right tab rather than queueing animations.
    if (animating.current) {
      if (slideTimer.current) { window.clearTimeout(slideTimer.current); slideTimer.current = null }
      commitTo(index, false)
      return
    }
    startSlide(index)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, activeIndex, pagerOn])

  useEffect(() => () => { if (slideTimer.current) window.clearTimeout(slideTimer.current) }, [])

  const [engaged, setEngaged] = useState(false) // a horizontal drag/animation is in progress
  const [offset, setOffset] = useState(0)        // px the track is translated by
  const [anim, setAnim] = useState(false)        // animate the transform (release) vs track the finger
  const [pinTop, setPinTop] = useState(0)        // neighbour's top, aligned to the current viewport
  // A nav-tap slide's destination (null during a swipe, which only ever moves ±1). When set,
  // the track renders that one pane, parked a screen over on the tapped side (see startSlide).
  // `slideMs` is the transition length in force: a swipe's ANIM_MS or a tap's TAP_MS.
  const [slideTarget, setSlideTarget] = useState<number | null>(null)
  const [slideMs, setSlideMs] = useState(ANIM_MS)
  const [, bumpWarm] = useState(0)               // re-render trigger when a neighbour is pre-warmed
  // Set by the reader's first touch, scroll or key, once the page has loaded. See the warm-up below.
  const [warmUnlocked, setWarmUnlocked] = useState(false)
  const landedOn = useRef(activeIndex)
  const changedTabs = useRef(false)
  useEffect(() => {
    if (!pagerOn || warmUnlocked) return
    const evs = ['pointerdown', 'touchstart', 'scroll', 'wheel', 'keydown'] as const
    let done = false
    const go = () => setWarmUnlocked(true)
    const unlock = () => {
      if (done) return
      done = true
      if (document.readyState === 'complete') go()
      else window.addEventListener('load', go, { once: true })
    }
    evs.forEach(e => window.addEventListener(e, unlock, { passive: true }))
    return () => {
      evs.forEach(e => window.removeEventListener(e, unlock))
      window.removeEventListener('load', go)
    }
  }, [pagerOn, warmUnlocked])

  // Pre-warm EVERY other tab during idle time, nearest-first and one per idle tick, once the
  // active tab settles: each is added to the keep-alive set so it mounts hidden now, paying a
  // heavy tab's one-time data-shaping useMemo off-gesture instead of synchronously in the first
  // frame of a gesture. This is what lets a nav TAP start moving the instant it is pressed even
  // for a far tab (Home → Stats): the destination pane is already mounted, so the engaged render
  // is a reposition rather than a mount. It also keeps a swipe from stuttering on its first frame
  // (worst on Stats). One per tick spreads the cost so warming never itself janks; nearest-first
  // means the likeliest next tab is ready first. Only ever grows `visited`.
  //
  // NOT FREE ON THE NETWORK, WHICH IS WHAT `warmNeighborsFirst` IS FOR. A warmed tab's fetch-on-mount
  // only no-ops if the landing page already read the same thing, and WPBL's offseason Home does not
  // (it dropped the box-score lines and the play log on purpose). The first scroll on a phone then
  // built 2,700 hidden elements and spent 12 reads, four pages of the play log among them, on a
  // reader who may never leave Home. Changing tabs is the signal that they will.
  //
  // NOT UNTIL THE READER HAS DONE SOMETHING, and never before the page has finished loading.
  // Started on the first idle tick, this built four hidden tabs (2,000+ elements, and the Teams
  // tab's whole pitch-by-pitch log) while Home was still loading on the same phone CPU, and the
  // idle callback's timeout forced it whether the phone was idle or not. Lighthouse's mobile run
  // traced the home page's largest photo waiting four seconds AFTER it had downloaded, behind that
  // work. A reader who touches, scrolls or types is reading, which is the moment warm tabs start to
  // pay; one who never does never taps another tab, and was paying for four for nothing.
  useEffect(() => {
    if (!pagerOn || !warmUnlocked) return
    let cancelled = false
    if (activeIndex !== landedOn.current) changedTabs.current = true
    const order = Array.from({ length: panels.length }, (_, i) => i)
      .filter(j => j !== activeIndex && (!warmNeighborsFirst || changedTabs.current || Math.abs(j - activeIndex) === 1))
      .sort((a, b) => Math.abs(a - activeIndex) - Math.abs(b - activeIndex))
    let k = 0
    const hasRIC = typeof window.requestIdleCallback === 'function'
    let id: number
    let wait = 0
    watchInput()
    const step = () => {
      if (cancelled) return
      // Not while the reader is moving the page, and not under an open sheet or panel, whose
      // reader is not about to swipe tabs. A pager INSIDE a sheet (the player card's roles) is the
      // exception to the second: it is what the reader is looking at.
      const sinceInput = performance.now() - lastInputAt
      //
      // ANY DIALOG, NOT ONLY A SHELL. The search box is an MUI Dialog, and the tap that opens it is
      // the first touch that unlocks the warm-up, so the Scores tab was built under the box while
      // the first letters went in: one task of 460ms at 4x CPU on a phone (Dec 9, 2026).
      if (sinceInput < WARM_QUIET_MS || (!paneMode && (anyShellOpen() || document.querySelector('[role="dialog"]')))) {
        wait = window.setTimeout(step, Math.max(250, WARM_QUIET_MS - sinceInput))
        return
      }
      while (k < order.length && visited.current.has(order[k])) k++
      if (k >= order.length) return
      visited.current.add(order[k]); k++
      bumpWarm(n => n + 1)
      id = hasRIC ? window.requestIdleCallback(step, { timeout: 4000 }) : window.setTimeout(step, 200) as unknown as number
    }
    id = hasRIC ? window.requestIdleCallback(step, { timeout: 4000 }) : window.setTimeout(step, 500) as unknown as number
    return () => { cancelled = true; window.clearTimeout(wait); if (hasRIC) window.cancelIdleCallback(id); else window.clearTimeout(id) }
  }, [activeIndex, pagerOn, panels.length, warmUnlocked, paneMode, warmNeighborsFirst])

  // Mirrors for the native (non-React) touch handlers, which close over stale state otherwise.
  const animRef = useRef(false); animRef.current = anim
  const latest = useRef({ activeIndex, count: panels.length, onIndexChange })
  latest.current = { activeIndex, count: panels.length, onIndexChange }

  // The gesture's live state lives here (not React state) so the release handler reads the
  // true last offset immediately, independent of when React re-renders.
  const g = useRef({
    tracking: false, lock: null as null | 'h' | 'v',
    startX: 0, startY: 0, width: 0, dir: 0 as -1 | 0 | 1, boundary: false,
    target: null as EventTarget | null, curOffset: 0,
    // Release-velocity tracking for flick-to-commit: a smoothed px/ms speed plus the last
    // sample it was measured from. startT anchors the lock-time flick-speed estimate.
    vel: 0, lastX: 0, lastT: 0, startT: 0,
  })

  // NO GESTURE AT ALL WITH NOTHING TO SWIPE TO. A one-pane pager (a player who only hits) has no
  // neighbor, so all a drag could ever do is rubber-band, and the price of offering that was a
  // cancelable touchmove listener over the whole pane, which makes the browser consult the page
  // before every scroll of it. See the claimer in ModalShell's useSheetDrag.
  const gestures = pagerOn && panels.length > 1
  useEffect(() => {
    const el = containerRef.current
    if (!el || !gestures) return

    const onStart = (e: TouchEvent) => {
      // A GESTURE THE PAGER DECLINES STILL HAS TO CLEAR THE LAST ONE, and this is the whole
      // reason it is written as its own statement rather than folded into the bails below.
      //
      // `g.current` outlives a touch. `onEnd` reads it and only bails when `lock !== 'h'`, so a
      // completed swipe that left `lock` at 'h' would be inherited by every later touch the pager
      // refused: the next touchend runs the commit path again, on the PREVIOUS gesture's
      // direction, offset and velocity. On a phone that reads as "swipe the chart, keep your
      // finger down, and the tab changes when you let go", and the chart is where it shows
      // because `data-swipe-lock` is the commonest refusal.
      g.current.tracking = false
      g.current.lock = null

      if (animRef.current || e.touches.length !== 1) return
      // Something inside owns horizontal drags outright (the win probability chart and the
      // standings chart, both scrubbed by dragging along them). Unlike `ownsHorizontalScroll`
      // below, this is not a question of having room left to scroll and it is not overridden by
      // a hard flick: there is no gesture over that element the pager should ever take.
      if (e.target instanceof Element && e.target.closest('[data-swipe-lock]')) return
      const t = e.touches[0]
      g.current = {
        tracking: true, lock: null, startX: t.clientX, startY: t.clientY,
        width: el.clientWidth, dir: 0, boundary: false, target: e.target, curOffset: 0,
        vel: 0, lastX: t.clientX, lastT: e.timeStamp, startT: e.timeStamp,
      }
    }

    const onMove = (e: TouchEvent) => {
      const s = g.current
      if (!s.tracking) return
      const t = e.touches[0]
      const dx = t.clientX - s.startX
      const dy = t.clientY - s.startY

      if (s.lock === null) {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return
        if (Math.abs(dy) >= Math.abs(dx)) { s.lock = 'v'; s.tracking = false; return } // vertical → let it scroll
        const d: 1 | -1 = dx < 0 ? 1 : -1
        // Estimate the flick speed over the drag so far. A fast horizontal flick is a
        // tab-page intent even inside a sideways scroller, so only defer to the scroller for
        // an ordinary, slower drag; a hard flick falls through to the pager below.
        const dt = e.timeStamp - s.startT
        const flickV = dt > 0 ? Math.abs(dx) / dt : 0
        // In pane mode a sideways scroller keeps even a hard flick: the listener there is passive
        // (see below), so the table would scroll natively under a tab change it cannot cancel.
        if ((paneMode || flickV < SCROLLER_FLICK_VELOCITY) && ownsHorizontalScroll(s.target, el, d)) {
          s.lock = 'v'; s.tracking = false; return
        }
        s.lock = 'h'
        s.dir = d
        const { activeIndex: idx, count } = latest.current
        s.boundary = (d > 0 && idx >= count - 1) || (d < 0 && idx <= 0)
        // Pin the incoming pane so its remembered scroll shows at the current viewport
        // (curY - target), so the layout-effect scroll on commit lands with no jump. In pane
        // mode the panes are stacked to the container's own box, so there is nothing to pin.
        if (paneMode) setPinTop(0)
        else {
          const curY = window.scrollY
          setPinTop(curY - targetFor(idx + d, curY))
        }
        setIncoming(idx + d)
        setSlideTarget(null) // a swipe only ever moves one tab; no multi-pane row
        setSlideMs(ANIM_MS)
        setAnim(false)
        setEngaged(true)
      }

      if (s.lock !== 'h') return
      // We own this gesture now, so stop the page from also scrolling. Not needed in pane mode,
      // where the pane's `touch-action: pan-y` already keeps the browser off a horizontal drag.
      if (!paneMode) e.preventDefault()
      // Smooth the finger's px/ms speed so onEnd knows how hard the release was flicked.
      // Weighted toward the newest sample so a late burst of speed (the flick) dominates.
      const dt = e.timeStamp - s.lastT
      if (dt > 0) {
        const instV = (t.clientX - s.lastX) / dt
        s.vel = s.vel * 0.6 + instV * 0.4
        s.lastX = t.clientX
        s.lastT = e.timeStamp
      }
      s.curOffset = s.boundary ? dx * RESIST : dx
      setOffset(s.curOffset)
    }

    const onEnd = () => {
      const s = g.current
      if (!s.tracking && s.lock !== 'h') return
      s.tracking = false
      const lock = s.lock
      // Ended neutral, so nothing downstream can inherit this gesture. The reset in `onStart`
      // is the one that prevents the replay above; this is the same invariant stated at the other
      // end, and it is what keeps a touchend the pager never saw the start of from finding a
      // live 'h' here.
      s.lock = null
      if (lock !== 'h') return
      // Commit on either a long-enough drag OR a fast flick in the drag's direction. The flick
      // path lets a small, quick swipe page the tab without dragging most of the screen across:
      // vel is signed (left = negative → next tab, right = positive → prev tab), so it must match
      // the drag direction (sign(vel) === -dir) and clear a tiny minimum travel.
      const d = s.dir
      const flick = Math.abs(s.vel) > FLICK_VELOCITY
        && Math.abs(s.curOffset) > FLICK_MIN_PX
        && Math.sign(s.vel) === -d
      const commit = !s.boundary && (Math.abs(s.curOffset) > s.width * COMMIT_FRACTION || flick)
      setAnim(true)
      setOffset(commit ? -d * (s.width + GAP) : 0)
      window.setTimeout(() => {
        // Committing swaps activeIndex to the neighbor; the layout effect above restores that
        // tab's remembered scroll, matching the pinned pane's position (jump-free). commitTo
        // snapshots the pre-swap scroll depth first (viaSwipe), so the restore keeps the
        // toolbar-hidden state even when the incoming pane is shorter and the browser would
        // otherwise clamp upward.
        if (commit) {
          commitTo(latest.current.activeIndex + d, true)
        } else {
          setEngaged(false)
          setAnim(false)
          setOffset(0)
          setIncoming(-1)
        }
      }, ANIM_MS)
    }

    el.addEventListener('touchstart', onStart, { passive: true })
    // PASSIVE IN PANE MODE, which is a pager inside a sheet (a two-way player's roles, Game
    // Center's tabs). A cancelable touchmove makes the browser consult the page before every
    // scroll of everything under it, and inside a sheet that is the content the reader is scrolling.
    // It is not needed there: each pane is a scroll container with `touch-action: pan-y`, so the
    // browser pans a drag that starts vertical and leaves one that starts horizontal entirely to
    // this handler, without a preventDefault. The window-mode pager keeps its cancelable listener
    // because the page it sits in is the window's scroll, whose touch-action it does not set.
    el.addEventListener('touchmove', onMove, { passive: paneMode })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
    }
    // Rebinding on every render would drop a touch in flight; `targetFor` reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gestures, paneMode])

  // A pane owns its own vertical scroll in pane mode (in window mode the page scrolls, so the
  // pane must not become a scroll container).
  //
  // `scrollbarGutter: stable` is load-bearing, not polish. The panes differ in height (a
  // recap fits, a box score doesn't), so without it the taller pane grows a scrollbar the
  // shorter one lacks, its content box narrows by the scrollbar's width, and the whole pane
  // visibly jerks sideways as the swipe commits. Reserving the gutter on every pane makes
  // them all the same width whether or not they end up scrolling. (No-op where scrollbars
  // are overlaid, as on most phones; it matters wherever they take real layout space.)
  const paneScroll = paneMode
    ? {
      height: '100%', overflowY: 'auto' as const,
      scrollbarGutter: 'stable' as const,
      WebkitOverflowScrolling: 'touch' as const,
      // The pane is a scroll container, so its own touch-action is the one that governs touches in
      // it (the container's `pan-y` stops at it). See the passive touchmove above.
      touchAction: 'pan-y pinch-zoom' as const,
    }
    : {}

  // The horizontal inset the caller full-bleeds the track for and hands back per pane. Applied
  // to whichever pane is on screen in EVERY path, pager or not, so turning swipe off does not
  // strip the gutter and slam the content to the screen edge. padX is 0 on desktop, so this is
  // a no-op there.
  const paneInset = { boxSizing: 'border-box' as const, paddingLeft: padX, paddingRight: padX }

  // Desktop, or swiping turned off: no pager, but pane mode still has to supply the
  // scroller the modal relies on.
  if (!pagerOn) {
    if (paneMode) return <div style={{ flex: 1, minHeight: 0, ...paneInset, ...paneScroll }}>{panels[activeIndex]}</div>
    if (!keepAlive) return <div style={paneInset}>{panels[activeIndex]}</div>
    // Keyed per panel, as the pager's track is, so a tab change hides one and shows another
    // rather than handing the active slot's DOM to a different tab.
    visited.current.add(activeIndex)
    return (
      <div style={paneInset}>
        {panels.map((panel, i) => i === activeIndex
          ? <div key={i}><Hold hidden={false}>{panel}</Hold></div>
          : visited.current.has(i) ? <div key={i} style={{ display: 'none' }} aria-hidden><Hold hidden>{panel}</Hold></div> : null)}
      </div>
    )
  }

  // The panes riding the track besides the active one: a swipe's single neighbor, or, for a
  // multi-tab nav tap, every pane from the active one to the target so the slide travels past
  // the tabs in between rather than teleporting one screen.
  const engagedExtras: number[] = []
  if (engaged) {
    if (slideTarget != null && slideTarget !== activeIndex) {
      // Single-screen slide: only the target rides the track, parked one screen over (it does not
      // matter how many tabs away it really is). The panes in between are never laid out.
      engagedExtras.push(slideTarget)
    } else if (incoming >= 0 && incoming < panels.length && incoming !== activeIndex) {
      engagedExtras.push(incoming)
    }
  }

  // Record every tab we render so it stays in the keep-alive set (done in render so a
  // freshly-active tab is remembered immediately, with no one-frame lag).
  visited.current.add(activeIndex)
  for (const i of engagedExtras) visited.current.add(i)

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        // `clip` hides the off-screen neighbor without becoming a scroll container the way
        // `hidden` would (which would break the page's window scroll). Only while swiping.
        // Pane mode clips always: the panes scroll themselves, so nothing should ever spill
        // out of the fixed-height slot the pager occupies.
        overflow: paneMode || engaged ? 'clip' : 'visible',
        touchAction: 'pan-y',
        minHeight,
        // Fill the modal's flex slot. This is the one definite height in the chain below:
        // the track and the panes both inherit from it so `height: 100%` resolves.
        ...(paneMode ? { flex: 1, minHeight: 0 } : {}),
      }}
    >
      <div
        style={{
          position: 'relative',
          transform: engaged ? `translateX(${offset}px)` : undefined,
          transition: anim ? `transform ${slideMs}ms ${SLIDE_EASE}` : 'none',
          willChange: engaged ? 'transform' : undefined,
          ...(paneMode ? { height: '100%' } : {}),
        }}
      >
        {panels.map((panel, i) => {
          // Active view: in normal flow so it drives the container's height. `padX` keeps the
          // content inset while the pane itself spans the full (full-bleed) container width.
          if (i === activeIndex) {
            return <div key={i} style={{ position: 'relative', width: '100%', ...paneInset, ...paneScroll }}><Hold hidden={false}>{panel}</Hold></div>
          }
          // A pane on the track (a swipe neighbor or a tap's destination): absolutely placed one
          // screen over and pinned to the viewport, so the track's translate slides it through the
          // viewport.
          if (engagedExtras.includes(i)) {
            // On-track position is the DIRECTION, not the index delta: a tap target rides in from
            // one screen over on the tapped side whatever its true distance (single-screen slide),
            // and a swipe neighbor is one away regardless. So both park at ±1 screen.
            const step = slideTarget != null ? (slideTarget > activeIndex ? 1 : -1) : (i - activeIndex)
            return (
              <div
                key={i}
                style={{ position: 'absolute', top: pinTop, left: 0, width: '100%', ...paneInset, ...paneScroll, transform: `translateX(calc(${step * 100}% + ${step * GAP}px))` }}
              >
                <Hold hidden={false}>{panel}</Hold>
              </div>
            )
          }
          // Everything else already visited: kept mounted but hidden (no layout, no repaint),
          // so swiping back to it doesn't remount and re-shape its data.
          if (visited.current.has(i)) {
            return <div key={i} style={{ display: 'none' }} aria-hidden><Hold hidden>{panel}</Hold></div>
          }
          return null
        })}
      </div>
    </div>
  )
}
