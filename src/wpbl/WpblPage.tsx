import React, { useEffect, useRef } from 'react'
import { Box, Typography } from '@mui/material'
import { useWpblHeadingTag } from './PageHeading'
import { TYPE_SCALE } from './ui'
import StandalonePage from '../ui/StandalonePage'
import { InfoDot } from '../ui/InfoDot'
import { trackImpression, EVENTS } from '../lib/analytics'
import { titleCaseNode } from '../lib/format'

// The standalone-page frame lives in src/ui/StandalonePage.tsx since Oct 9, 2026, shared with MLB's
// glossary. This is WPBL's binding of it: Back to /wpbl, and the heading rule the section's tabs use.
export default function WpblPage(props: {
  title: React.ReactNode
  standfirst?: React.ReactNode
  maxWidth?: number | string
  aside?: React.ReactNode
  lede?: React.ReactNode
  /** The page above this one, where that is not the section itself (a story, under WPBL NOW): the
   *  phone's Back pill goes there, and a wider screen draws it over the title. */
  parent?: { href: string; label: string }
  children: React.ReactNode
}) {
  const headingTag = useWpblHeadingTag()
  const { parent, ...rest } = props
  return <StandalonePage {...rest} headingTag={headingTag} trail={parent ? [parent] : undefined}
    back={parent ? { href: parent.href, label: `Back to ${parent.label}` } : { href: '/wpbl', label: 'Back to WPBL' }} />
}

/**
 * A heading WITHIN a page, above a section of it. One definition so "Final standings", "How the
 * league works" and the rest read the same everywhere; it snaps to TYPE_SCALE.heading, which is
 * what that token names. Was a local copy in SeasonPage set a step too large by hand.
 */
export function SectionHeading({ children, seen, id, info }: {
  children: React.ReactNode
  /** A definition behind an info dot beside the heading, which is where an explanation goes rather
   *  than a paragraph under it (house rule, Oct 21, 2026: labels, not narration). */
  info?: React.ComponentProps<typeof InfoDot>['text']
  /** An anchor for in-page jump links. The heading keeps a small margin above it when scrolled
   *  to, so it does not land flush against the top edge. */
  id?: string
  /** The page's name for `wpbl_page_section_seen`: report, once per page load, that the reader
   *  scrolled this far. Opt-in, so a long reference page (the glossary) does not send forty. The
   *  section is the heading's own text, so renaming a heading renames its series; that is the
   *  honest reading, since it is a different section to the reader too. */
  seen?: string
}) {
  const ref = useRef<HTMLHeadingElement>(null)
  // The section's name is the heading's own words, read off this span so the info dot's glyph
  // never joins it.
  const textRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!seen || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return
      const section = (textRef.current?.textContent ?? '').trim().slice(0, 60)
      trackImpression(EVENTS.WPBL_PAGE_SECTION_SEEN, { page: seen, section }, `${seen}|${section}`)
      io.disconnect()
    })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return (
    <Typography ref={ref} id={id} component="h2" sx={{
      fontSize: TYPE_SCALE.heading, fontWeight: 800, mt: 4, mb: 1.5, scrollMarginTop: 12,
      ...(info ? { display: 'flex', alignItems: 'center', gap: 0.75 } : {}),
    }}>
      <span ref={textRef}>{titleCaseNode(children)}</span>
      {info && <Box component="span" sx={{ display: 'inline-flex', fontWeight: 400 }}><InfoDot text={info} /></Box>}
    </Typography>
  )
}
