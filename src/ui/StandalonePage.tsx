import React from 'react'
import { Box, Typography } from '@mui/material'
import { navBack, navigate, isModified } from '../nav'
import { TYPE_SCALE } from './card'
import { hoverOnly, FOCUS_RING } from './interaction'
import { panelShiftSx, useSidePanelOpen } from './ModalShell'
import { chromePx, typePx } from './scale'
import { PAGE_W, pageFrameSx } from './layoutWidths'
import { titleCaseNode } from '../lib/format'

// The shell every STANDALONE page wears: in WPBL the league, the season recap, scorigami, the
// players index, the glossary, the data sources; in MLB the glossary. They are sibling routes to
// the section's app, each drawn on its own, and before this each rolled its own header: some had a Back pill and some did not,
// some centered a 56.25rem column and some ran full-bleed, and the title ranged from a bold 1.5rem
// down to a 1.05rem barely above body text. That is five near-copies drifting apart, and it read
// as five different sites. This is the one header, so they cannot.
//
// It does NOT touch a page's content: everything below the standfirst is the page's own, cards or
// tables or a grid, unchanged. This unifies the frame, not the picture inside it.
//
// Shared since Oct 9, 2026 (it was WPBL's alone), so the section's own parts come in as props:
// where Back goes and what it says, and whether the title is the page's <h1>.

export default function StandalonePage({ title, standfirst, measure, back, trail, headingTag = 'h1', aside, lede, children }: {
  /** The page's own name, rendered as `headingTag`: its <h1>, or a <div> while a modal owns the
   *  heading (harmless on these pages, which are never under a modal, and correct if one ever is). */
  title: React.ReactNode
  /** The one line under the title. Omit it on a page whose heading needs no gloss (Sources). */
  standfirst?: React.ReactNode
  /** Caps the content, from the page's left edge. Left out, it takes the whole frame. The frame itself
   *  is one width on every page (pageFrameSx), so a prose page asks for TEXT_COLUMN here rather than
   *  a narrower page. */
  measure?: string
  /** The section's root, which the phone-only Back pill returns to when there is no history. */
  back: { href: string; label: string }
  /** The pages above this one, outermost first, drawn over the title above a phone's width. For a
   *  page more than one level under its section (a World Cup game), where the section's tabs in the
   *  toolbar say nothing about the level between. A phone has the Back pill instead. */
  trail?: { href: string; label: string }[]
  headingTag?: 'h1' | 'div'
  /** A control at the title's right (a season menu), in a row held at a pill's height whether or not
   *  it draws anything: a menu that appears only once the data says there is a choice then lands
   *  beside the title instead of pushing the page down a line when it does. */
  aside?: React.ReactNode
  /** A block right under the title in place of the standfirst, spaced by itself: a story's dek and
   *  byline, which are more than the one line a standfirst is. */
  lede?: React.ReactNode
  children: React.ReactNode
}) {
  const panelOpen = useSidePanelOpen()
  // Inside the aside's row the row carries the margin, and the title takes what the control leaves.
  const heading = (inRow: 0 | 1) => (
    <Typography component={headingTag} sx={{
      fontSize: TYPE_SCALE.page, fontWeight: 800, letterSpacing: typePx(-0.3), lineHeight: 1.2,
      mb: inRow ? 0 : lede ? 0.75 : standfirst ? 0.5 : 3, ...(inRow ? { minWidth: 0 } : {}),
    }}>
      {titleCaseNode(title)}
    </Typography>
  )
  return (
    // NO SIDE PADDING OF ITS OWN ON A PHONE. The shell already pads every page 16px a side (App.tsx),
    // and this added another 16, so the standalone pages read in a 311px column on a 375px phone
    // while the tabs beside them had 343: a fifth of the screen spent on gutters, on the pages with
    // the widest tables. On a phone the shell's 16 is the gutter, the same one the tabs use; a block
    // that wants the screen's full width bleeds with `mx: { xs: -2 }` (the shell's padding) and insets
    // its own content, as Scorigami's grid and the matchups table do.
    //
    // Moves aside for the side panel a player or a game opens in over these pages (see panelShiftSx),
    // by the frame's width: nothing on these pages breaks out of it.
    <Box sx={{ ...pageFrameSx, pb: 6, ...panelShiftSx(panelOpen, PAGE_W) }}>
    <Box sx={{ maxWidth: measure }}>
      {/* Back to the section, not to a fixed root: `navBack` returns the reader to wherever they
          opened this from (a tab, a player), and only falls back to the section root when they
          arrived cold. A real <a href> so a crawler follows it and cmd-click opens a new tab.

          PHONES ONLY. Above 600px the toolbar carries the section's tabs on these pages too
          (ToolbarNav), so a pill saying "back to the section" sat directly under the section's
          own nav. On a phone the section's bottom bar is here too (src/StandaloneBottomNav.tsx), but
          it goes to a tab, not back to where the reader was, and an installed app has no browser
          Back button to fall back on. */}
      <Box
        component="a"
        href={back.href}
        onClick={e => { if (!isModified(e)) { e.preventDefault(); navBack(back.href) } }}
        sx={{
          textDecoration: 'none', display: { xs: 'inline-flex', sm: 'none' }, alignItems: 'center', gap: 0.5, mb: 2,
          color: 'text.secondary', fontSize: TYPE_SCALE.body, fontWeight: 700,
          px: 1.25, py: 0.6, borderRadius: 999, border: '1px solid', borderColor: 'outline',
          bgcolor: 'background.paper',
          ...hoverOnly({ color: 'text.primary', borderColor: 'text.secondary' }), ...FOCUS_RING,
        }}
      >‹ {back.label}</Box>

      {trail && trail.length > 0 && (
        <Box component="nav" aria-label="Breadcrumb" sx={{
          display: { xs: 'none', sm: 'flex' }, flexWrap: 'wrap', alignItems: 'center', columnGap: 0.75, mb: 0.75,
          fontSize: TYPE_SCALE.meta, color: 'text.secondary',
        }}>
          {trail.map((t, i) => (
            <React.Fragment key={t.href}>
              {i > 0 && <Box component="span" aria-hidden>›</Box>}
              <Box component="a" href={t.href}
                onClick={(e: React.MouseEvent) => { if (!isModified(e)) { e.preventDefault(); navigate(t.href) } }}
                sx={{ color: 'inherit', textDecoration: 'none', fontWeight: 600, ...hoverOnly({ color: 'text.primary' }), ...FOCUS_RING }}>
                {t.label}
              </Box>
            </React.Fragment>
          ))}
        </Box>
      )}

      {aside === undefined ? heading(0) : (
        <Box sx={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', columnGap: 1.5, flexWrap: 'wrap',
          minHeight: `calc(${chromePx(28)} + 6px)`, mb: standfirst ? 0.5 : 3,
        }}>
          {heading(1)}
          {aside}
        </Box>
      )}
      {lede}
      {standfirst && (
        <Typography sx={{ color: 'text.secondary', fontSize: TYPE_SCALE.body, lineHeight: 1.5, mb: 3 }}>
          {standfirst}
        </Typography>
      )}

      {children}
    </Box>
    </Box>
  )
}
