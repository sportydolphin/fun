import { createContext, useContext, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Box } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'

// A phone tab's own footer, and the one board that may ask it to step aside.
//
// On a phone each tab carries the site footer at the foot of its own pane (WpblApp, MlbStats), so it
// slides with its page. The Stats boards' full table hides it, to keep the room it needs to stay
// pinned. That request used to be an attribute on <html>, set only while Stats was the tab on screen,
// and one attribute hid or showed EVERY pane's footer at once. A swipe draws the next tab before it
// becomes the one on screen, so each pane slid in drawn for the other tab's state and redrew itself
// on landing: Stats arrived with its footer showing and its table cut to eight rows (its cap takes
// the footer's height off), then grew to nineteen; leaving Stats, the next tab's footer was hidden
// until it landed, then popped in (Dec 14, 2026). A request scoped to the pane that makes it is the
// same whether that pane is on screen, sliding in or kept hidden, so the swipe shows the page as it
// will land. Do not put it back on the document.

const FooterAside = createContext<(aside: boolean) => void>(() => {})

/** Hide the footer of the pane this sits in, while `aside` holds. Outside a pane (a desktop, whose
 *  footer is the shell's one) it does nothing. Set in a layout effect, so the pane never paints with
 *  the footer it is about to drop. */
export function useFooterAside(aside: boolean) {
  const set = useContext(FooterAside)
  useLayoutEffect(() => {
    if (!aside) return
    set(true)
    return () => set(false)
  }, [aside, set])
}

/** A tab's pane: a column at least `minHeight` tall with the footer at its foot. `data-tab-pane` is
 *  how the Stats board finds the footer it measures (its own, never another tab's), and
 *  `data-footer-aside` is there for any style in the pane that changes with it. */
export function PaneWithFooter({ minHeight, footer, footerSx, children }: {
  minHeight: string
  footer: ReactNode
  footerSx?: SxProps<Theme>
  children: ReactNode
}) {
  const [aside, setAside] = useState(false)
  return (
    <FooterAside.Provider value={setAside}>
      <Box data-tab-pane="" data-footer-aside={aside ? '' : undefined} sx={{ display: 'flex', flexDirection: 'column', minHeight }}>
        {children}
        <Box sx={[{ mt: 'auto' }, ...(Array.isArray(footerSx) ? footerSx : [footerSx]), aside && { display: 'none' }]}>{footer}</Box>
      </Box>
    </FooterAside.Provider>
  )
}
