// The section tabs inside the shell's toolbar, above a phone's width. See src/sectionNav.ts for why
// the shell draws them rather than the section.
//
// EVERYTHING HERE HAS A STATIC FALLBACK, so the tabs paint with the toolbar on the first frame and
// stay on the WPBL pages the section does not render (Reading, Watch, the compare tool...). What a
// mounted section publishes only refines it: which tab is lit, the "new" dot, what a tap does.
// Without it a tap is a plain navigate() and the section boots from the path, as a cold load does.
//
// Every tab and every More row that is a page is a real <a href>, for the same reason the pills were: a
// crawler does not fire click handlers, and these are how it finds the other four tabs.

import { startTransition, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Box } from '@mui/material'
import { useSectionNav, type NavSection, type SectionNavTab } from './sectionNav'
import { navigate, isModified } from './nav'
import { WPBL_NAV, wpblPathFor, wpblTabForPath } from './wpbl/routes'
import { WPBL_MORE_PAGES } from './wpbl/morePages'
import { MLB_NAV, MLB_VIEW_PATHS, MLB_MORE, mlbNavKeyFromPath } from './mlb/routes'
import { parseDeepLink, requestDeepLink } from './mlb/state/deepLink'
import { hoverOnly, FOCUS_RING } from './ui/interaction'
import { MorePanel, type MoreRow } from './ui/MoreMenu'
import { TYPE_SCALE } from './ui/card'
import { RAINBOW_REPEATS, rainbowLine } from './ui/rainbow'

const STATIC_TABS: Record<NavSection, SectionNavTab[]> = {
  wpbl: WPBL_NAV.map(n => ({ key: n.key, label: n.label, href: wpblPathFor(n.key) })),
  mlb: MLB_NAV.map(n => ({
    key: n.key, label: n.label,
    href: n.key === 'stats' ? MLB_VIEW_PATHS.leaderboard : n.key === 'home' ? MLB_VIEW_PATHS.home : MLB_VIEW_PATHS[n.key],
  })),
}

const staticActive = (section: NavSection, path: string): string | null =>
  section === 'wpbl' ? wpblTabForPath(path) : mlbNavKeyFromPath(path)

// The lit tab's stripe. MLB's is the accent, under each tab. WPBL's is the rainbow, and it is ONE
// stripe for the whole row: the gradient spans every tab and stays still, and a clip-path window
// slides along it to the lit tab, so the colors pass under the window as it moves and each tab has
// its own. WPBL's was the accent too while the league switch sat beside the tabs, where a second
// rainbow competed with the switch's; the switch left WPBL pages on Dec 16, 2026 (App.tsx). The
// label's own color still says which tab is lit, so the stripe's yellow on a light bar is not the
// only cue.
const UNDERLINE = 'var(--wpbl-accent-solid)'

/** The More button's key among the measured items, which no tab's key can be. */
const MORE_ITEM = '\u0000more'

/** The row's page is the one on screen: its path, or a page under it. A row whose address opens a
 *  board (`?open=`) is never current, since its path is the tab the board opens over. */
const isCurrent = (href: string, path: string) =>
  !href.includes('?') && (path === href || path.startsWith(`${href}/`))

/** An MLB row's click when the section has published no handler for it (it is not mounted, as on
 *  /mlb/glossary): the board's intent goes ahead of the navigation, so whichever component owns it
 *  takes it when it mounts. The cold load needs none of this; deepLink.ts reads the address. */
const mlbFallback = (href: string) => () => {
  const link = parseDeepLink(href)
  if (link) requestDeepLink(link)
  navigate(href)
}

export function ToolbarNav({ section, path, sx }: { section: NavSection; path: string; sx?: object }) {
  const published = useSectionNav()
  const live = published?.section === section ? published : null
  const tabs = live?.tabs ?? STATIC_TABS[section]
  const active = live ? live.active : staticActive(section, path)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  // THE TAB LIGHTS ON THE CLICK, not when the tab it opens has finished rendering. The lit tab
  // comes from the section, which publishes it after it commits the switch, and that commit (the
  // outgoing tab hiding, the incoming one rendering) is 40 to 55ms in a production build, so a
  // click showed nothing at all until the whole page was ready. Now the bar lights the tab at once
  // and the switch runs as a transition behind it, so the bar paints first. `pending` gives way
  // the moment the section publishes anything new.
  const [pending, setPending] = useState<string | null>(null)
  useEffect(() => { setPending(null) }, [active])
  // Back before the switch has committed: the section never publishes, since the tab it is on never
  // changed, and the tab that was clicked stayed lit over the page it had left (Dec 25, 2026).
  useEffect(() => {
    const clear = () => setPending(null)
    window.addEventListener('popstate', clear)
    return () => window.removeEventListener('popstate', clear)
  }, [])
  const lit = pending ?? active

  const more: MoreRow[] = section === 'wpbl'
    ? WPBL_MORE_PAGES.map(p => ({ ...p, key: p.href, current: isCurrent(p.href, path) }))
    : MLB_MORE.map(r => ({
        ...r,
        current: isCurrent(r.href, path),
        onSelect: live?.more?.find(m => m.key === r.key)?.onSelect ?? mlbFallback(r.href),
      }))
  // On one of the More pages no tab is lit, so More is: the reader is somewhere, and the bar
  // should say where. Only when no tab is: /mlb/charts is a row here and a mode of Standings.
  const moreCurrent = !lit && more.some(m => m.current)

  // WPBL's sliding window (see UNDERLINE): the lit item's label span within the row, in px from
  // each edge, which is what clip-path's inset() takes. Measured, since tab widths follow the font
  // and the scale. `moved` holds the transition off until the first measure has landed, so a page
  // load does not slide the stripe in from the row's left end.
  const rainbow = section === 'wpbl'
  const navRef = useRef<HTMLElement>(null)
  const itemRefs = useRef(new Map<string, HTMLElement>())
  const target = lit ?? (moreCurrent || anchor ? MORE_ITEM : null)
  const [win, setWin] = useState<{ l: number; r: number } | null>(null)
  const [moved, setMoved] = useState(false)
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!rainbow || !nav) return
    const measure = () => {
      const el = target ? itemRefs.current.get(target) : undefined
      if (!el) { setWin(null); return }
      const cs = getComputedStyle(el)
      const l = el.offsetLeft + parseFloat(cs.paddingLeft)
      const r = nav.clientWidth - (el.offsetLeft + el.offsetWidth) + parseFloat(cs.paddingRight)
      setWin(w => (w && w.l === l && w.r === r ? w : { l, r }))
    }
    measure()
    // Fonts landing and the desktop scale change every width without changing `target`.
    const ro = new ResizeObserver(measure)
    ro.observe(nav)
    return () => ro.disconnect()
  }, [rainbow, target, tabs])
  useEffect(() => {
    if (!win || moved) return
    const id = requestAnimationFrame(() => setMoved(true))
    return () => cancelAnimationFrame(id)
  }, [win, moved])
  const itemRef = (key: string) => (el: HTMLElement | null) => {
    if (el) itemRefs.current.set(key, el)
    else itemRefs.current.delete(key)
  }

  const tabSx = (on: boolean) => ({
    ...FOCUS_RING,
    position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 0.5,
    px: 1.25, height: '100%',
    border: 'none', bgcolor: 'transparent', cursor: 'pointer', fontFamily: 'inherit',
    textDecoration: 'none', whiteSpace: 'nowrap', userSelect: 'none',
    // ONE WEIGHT, lit or not. A bolder lit label is a wider one, so every tab switch nudged the
    // tabs after it sideways by a couple of pixels; the color and the stripe say which is lit.
    fontSize: TYPE_SCALE.body, fontWeight: 600,
    color: on ? 'text.primary' : 'text.secondary',
    transition: 'color 0.15s',
    ...hoverOnly({ color: 'text.primary' }),
    // The indicator sits on the toolbar's bottom hairline, the way a tab strip's does, and grows
    // from the center rather than snapping in. Inset by the tab's own padding, so it is exactly as
    // wide as the label at every scale; a fixed 8px overhung it by 4.5px on a desktop. Its 3px
    // thickness is ornament and stays raw.
    ...(!rainbow && {
      '&::after': {
        content: '""', position: 'absolute', left: 'calc(10px * var(--app-chrome, 1))', right: 'calc(10px * var(--app-chrome, 1))', bottom: 0, height: 3,
        borderRadius: '3px 3px 0 0', background: UNDERLINE,
        transform: on ? 'scaleX(1)' : 'scaleX(0)', transition: 'transform 0.2s ease',
      },
    }),
  } as const)

  return (
    <Box
      component="nav"
      ref={navRef}
      aria-label={section === 'wpbl' ? 'WPBL sections' : 'MLB sections'}
      sx={{ position: 'relative', display: 'flex', alignItems: 'stretch', alignSelf: 'stretch', minWidth: 0, ...sx }}
    >
      {rainbow && (
        <Box aria-hidden sx={{
          position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, pointerEvents: 'none',
          background: rainbowLine,
          backgroundSize: `${100 / RAINBOW_REPEATS}% 100%`,
          backgroundRepeat: 'repeat-x',
          // Nothing lit: a zero-width window at the middle, so the next one grows from there.
          clipPath: win ? `inset(0 ${win.r}px 0 ${win.l}px round 3px 3px 0 0)` : 'inset(0 50% 0 50%)',
          transition: moved ? 'clip-path 0.3s cubic-bezier(0.4, 0, 0.2, 1)' : 'none',
        }} />
      )}
      {tabs.map(t => {
        const on = t.key === lit
        return (
          <Box
            key={t.key}
            ref={itemRef(t.key)}
            component="a"
            href={t.href}
            aria-current={on ? 'page' : undefined}
            onClick={(e: MouseEvent<HTMLAnchorElement>) => {
              if (isModified(e)) return
              e.preventDefault()
              if (live) {
                setPending(t.key)
                startTransition(() => live.onSelect(t.key))
              } else navigate(t.href)
            }}
            sx={tabSx(on)}
            // Says what the dot is for on hover; a screen reader already hears it from the dot.
            title={t.badge ? t.badgeNote : undefined}
          >
            {t.label}
            {/* In the tab's padding, not beside the label: a dot that took width would move every
                tab after it when it appeared, and index.html's static bar cannot know whether it
                will, since that rides on what this reader has already opened. */}
            {t.badge && (
              <Box component="span" aria-label="new" sx={{
                position: 'absolute', top: 'calc(50% - 0.55em)', right: 3,
                width: 6, height: 6, borderRadius: '50%', bgcolor: 'var(--wpbl-accent-solid)',
              }} />
            )}
          </Box>
        )
      })}
      <Box
        ref={itemRef(MORE_ITEM)}
        component="button"
        type="button"
        aria-haspopup="true"
        aria-expanded={!!anchor}
        aria-controls={anchor ? `${section}-more` : undefined}
        aria-label={section === 'wpbl' ? 'More WPBL pages' : 'More MLB pages'}
        onClick={(e: MouseEvent<HTMLButtonElement>) => setAnchor(e.currentTarget)}
        sx={tabSx(moreCurrent || !!anchor)}
      >
        More
        <Box component="span" aria-hidden sx={{ fontSize: TYPE_SCALE.caption }}>▾</Box>
      </Box>
      <MorePanel id={`${section}-more`} anchor={anchor} onClose={() => setAnchor(null)} rows={more} />
    </Box>
  )
}
