import { useEffect, useRef, useState } from 'react'
import { Box } from '@mui/material'
import { SECTION_LABEL_SX } from './cardBase'
import { hoverOnly, INSET_FOCUS_RING } from './interaction'

/**
 * A row of the page's sections, pinned under the app's header, that scrolls to the one pressed and
 * marks the one being read. For the full desktop player page in both sections.
 *
 * WHY: a player page is one column of every block a season has. By Dec 2026 a hitter's ran 4,400px,
 * a two-way player's 7,100px over 23 sections, and Ohtani's 4,900px, with nothing but the scrollbar
 * to get from the season line to the splits. A stat site's player page has this row for the same
 * reason.
 *
 * IT READS THE PAGE, not a list handed to it. The sections arrive on their own schedules (the play
 * log, the clips, the photos and the reading each fetch separately) and many render nothing when
 * they have nothing, so a list kept beside the page would name sections that never drew. Each
 * heading marks itself (`data-jump`, set by RoleHeading and, under SectionLevelContext, by
 * SectionHead), and this collects them whenever the page's tree changes.
 *
 * WHICH ONES: with one role, that role and every block in it, then the player's own sections (the
 * World Cup, the photos, the reading). With two roles the blocks repeat (two game logs, two splits),
 * so the bar names the roles and the player's sections, and the roles' own headings do the rest.
 */
export function SectionJumpBar({ rootRef, accent, sx }: {
  /** The page whose headings this lists. */
  rootRef: React.RefObject<HTMLElement | null>
  /** The page's control color, for the section being read. */
  accent: string
  /** Placement only. It must stay a direct child of a box as tall as the page, or `sticky` ends
   *  with that box. */
  sx?: object
}) {
  const [labels, setLabels] = useState<string[]>([])
  const [active, setActive] = useState(0)
  const targets = useRef<HTMLElement[]>([])
  const barRef = useRef<HTMLElement | null>(null)

  // The headings, recollected on every change to the page's tree. A short timer folds a burst of
  // mutations (a table's rows landing) into one pass, and a list equal to the last one sets nothing.
  // Not a rAF: a page loading in a tab behind another never runs one, and the list it would have
  // read was then the loading card's for good.
  // A passive effect, not a layout one: the bar is a child of the root it reads, and a child's
  // layout effect runs before its parent's ref is attached, so the root was still null there.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let timer = 0
    const collect = () => {
      timer = 0
      const all = Array.from(root.querySelectorAll<HTMLElement>('[data-jump]')).filter(el => el.offsetParent !== null)
      const roles = all.filter(el => el.dataset.jumpKind === 'role')
      const picked = roles.length > 1 ? all.filter(el => el.dataset.jumpKind !== 'block') : all
      const seen = new Set<string>()
      const kept = picked.filter(el => {
        const label = el.dataset.jump ?? ''
        if (!label || seen.has(label)) return false
        seen.add(label)
        return true
      })
      targets.current = kept
      const next = kept.map(el => el.dataset.jump ?? '')
      setLabels(prev => (prev.length === next.length && prev.every((l, i) => l === next[i]) ? prev : next))
    }
    collect()
    const schedule = () => { if (!timer) timer = window.setTimeout(collect, 50) }
    const observer = new MutationObserver(schedule)
    observer.observe(root, { childList: true, subtree: true })
    // And on a change of the root's own size, for a section shown or hidden by a style alone.
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    sized?.observe(root)
    return () => { observer.disconnect(); sized?.disconnect(); if (timer) clearTimeout(timer) }
  }, [rootRef])

  // The section being read is the last whose heading has passed under the bar.
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const line = stopLine(barRef.current) + 1
      let i = 0
      targets.current.forEach((el, k) => { if (el.getBoundingClientRect().top <= line) i = k })
      // At the foot of the page the last sections never reach the line (the reading list is the
      // last block, with the footer under it), so the last one is what is being read.
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
      setActive(end && targets.current.length > 0 ? targets.current.length - 1 : i)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [labels])

  const jump = (i: number) => {
    const el = targets.current[i]
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - stopLine(barRef.current), behavior: reduce ? 'auto' : 'smooth' })
    // Focus follows, so a keyboard reader's next Tab is inside the section they asked for rather
    // than back on the bar. The heading is made focusable for this alone.
    const heading = el.querySelector<HTMLElement>('h2, h3') ?? el
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1')
    heading.focus({ preventScroll: true })
  }

  // Drawn whatever the count, even while the page is still its loading shape and names only one or
  // two sections: a bar that appeared once a third heading landed would push the whole page down
  // by its own height. Its chips grow sideways as sections arrive, which moves nothing.
  return (
    <Box ref={barRef} component="nav" aria-label="Sections" sx={{
      position: 'sticky', top: 'var(--app-header-h, 0px)', zIndex: 3,
      bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider',
      mx: -2, px: 1, mb: 1, ...sx,
    }}>
      <Box component="ul" sx={{ display: 'flex', gap: 0.25, m: 0, p: 0, listStyle: 'none', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {/* Until the headings are read, one invisible chip holds the bar at its finished height. */}
        {(labels.length > 0 ? labels : [' ']).map((label, i) => (
          <Box component="li" key={label} sx={{ flexShrink: 0 }}>
            <Box component="button" type="button" onClick={() => jump(i)} aria-hidden={labels.length === 0 || undefined} tabIndex={labels.length === 0 ? -1 : undefined} aria-current={i === active ? 'location' : undefined} sx={{
              ...SECTION_LABEL_SX, whiteSpace: 'nowrap', cursor: 'pointer', bgcolor: 'transparent', border: 'none',
              visibility: labels.length === 0 ? 'hidden' : undefined, px: 1, py: 1.1, borderBottom: '2px solid', borderBottomColor: i === active ? accent : 'transparent',
              color: i === active ? 'text.primary' : 'text.secondary', fontFamily: 'inherit', ...INSET_FOCUS_RING,
              ...hoverOnly({ color: 'text.primary' }),
            }}>
              {label}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

/** Where a section's heading should stop: under the app's pinned header and the bar. */
function stopLine(bar: HTMLElement | null): number {
  const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-header-h')) || 0
  return header + (bar?.getBoundingClientRect().height ?? 0) + 12
}
