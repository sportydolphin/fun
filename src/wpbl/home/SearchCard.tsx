// Home's way into the search box (Dec 20, 2026). Below 1480px the toolbar folds the search to an
// icon, and on a phone that icon is the only sign the site answers questions at all. The card is a
// field-shaped button that opens the same box, three answers already worked out, and three example
// questions that open the box on their own words.
//
// THE ANSWERS ARE THE ANSWER PAGES' OWN TOP ROWS, read from `/wpbl-ask.json`, the small file
// `npm run ask-previews` builds for the edge (ask.ts). Ranking the league here would cost Home the
// box-score read it skips in the offseason; the file is one request and a few KB. Each row is a
// real link to its page, which also gives the answer pages a way in from Home for a crawler.
//
// ONLY FROM A CURATED POOL, rotated by the day. The file has every stat the boards rank, and in a
// 15-game season plenty of them lead with a 0 or a 100.0% (most triples, best SB%): true, and a
// poor first thing to show. The day picks the three so a reload does not reshuffle them.
//
// THE SAME HEIGHT LOADED OR NOT: the same rows of two lines whether the file has arrived, and the
// box and the examples need no data. The skeleton is this card with `previews` null.
//
// SIX ANSWERS FROM md UP, THREE ON A PHONE. On a desktop it sits beside Transactions, a third taller
// than three answers (Dec 27, 2026: Player Spotlight took the half beside Rosters). Three more rows
// come close to filling it and the rows share what is left, so it never collects in one hole above the
// examples. On a phone the cards stack and nothing needs filling.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { Search } from '@mui/icons-material'
import { SectionCard, TYPE_SCALE, TAPPABLE, FOCUS_RING, hoverOnly } from '../ui'
import { ACCENT_EDGE, ICON_SIZE } from '../../ui/card'
import { NameText } from '../../ui/NameText'
import { wpblAskPath } from '../routes'
import { WPBL_ASK_PREVIEWS_PATH, type AskPreviews } from '../askPreviews'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { track, EVENTS } from '../../lib/analytics'
import { requestSearchOpen } from '../../lib/searchOpen'

/** The answer pages worth leading with, as slugs without the season, one group per row: a hitter,
 *  a pitcher, then the rest, then the three a desktop adds (a hitter, a pitcher and a fielder, in
 *  lists the headline names do not lead). In 2026 Benites led half of any one list of headline stats, so a
 *  single list drew her three rows deep on many days. */
export const SEARCH_CARD_POOL = [
  ['most-home-runs', 'highest-batting-average', 'highest-on-base-percentage', 'highest-iso', 'most-rbi', 'highest-ops', 'most-hits', 'highest-wrc-plus'],
  ['lowest-era', 'most-strikeouts', 'lowest-whip', 'most-wins', 'lowest-fip', 'most-innings-pitched', 'highest-k-pct', 'most-pitching-war'],
  ['most-war', 'most-stolen-bases', 'most-wpa', 'most-fielding-runs', 'most-baserunning-runs'],
  ['highest-babip', 'highest-bb-pct', 'highest-pitches-per-pa', 'most-plate-appearances', 'highest-ld-pct'],
  ['highest-k-bb', 'highest-strike-rate', 'lowest-pitches-per-inning', 'highest-csw-pct', 'highest-k9'],
  ['most-outfield-arm-runs', 'most-double-play-runs', 'most-catcher-blocking-runs'],
] as const

/** Questions with no answer page, one from each group a day: a play or record, a player, a split
 *  or term. Each is one of the search box's own examples, so it is known to answer
 *  (searchCard.test.ts checks). Kept short: the three share one line, and only whole chips show. */
export const SEARCH_CARD_EXAMPLES = [
  ['Walk-off home runs', 'Longest at-bat', 'Most grand slams'],
  ['Benites vs Sato', 'Hondras vs RHP', 'Whitmore avg'],
  ['What is FIP', 'Road ERA', 'Best catcher'],
] as const

export const SEARCH_CARD_ROWS = SEARCH_CARD_POOL.length
/** The rows a phone draws. */
const PHONE_ROWS = 3

export interface SearchCardRow { slug: string; title: string; name: string; value: string }

const dayOf = (now: number) => Math.floor(now / 86_400_000)

/** The day's rows, one per group. Each group starts at the day's place in its list and takes the
 *  first page whose leader stands alone and is not already on the card: a tied lead ("T-1") named
 *  as one player would claim a lead that is shared (most home runs, 2026), and the same name twice
 *  says less than two names. A page the file lacks is passed over. Only if a group has nothing
 *  else does a repeat name stand. */
export function searchCardRows(previews: AskPreviews, now: number): SearchCardRow[] {
  const day = dayOf(now)
  const rows: SearchCardRow[] = []
  for (const group of SEARCH_CARD_POOL) {
    const candidates: SearchCardRow[] = []
    for (let i = 0; i < group.length; i++) {
      const slug = `${group[(day + i) % group.length]}-${previews.season}`
      const page = previews.pages[slug]
      const top = page?.top[0]
      if (!page || !top || top.place.startsWith('T')) continue
      candidates.push({ slug, title: page.title.replace(/, \d{4}$/, ''), name: top.name, value: top.value })
    }
    const row = candidates.find(c => !rows.some(r => r.name === c.name)) ?? candidates[0]
    if (row) rows.push(row)
  }
  return rows
}

/** The day's three example questions, one per group, combined so 27 days pass before a repeat. */
export function searchCardExamples(now: number): string[] {
  const day = dayOf(now)
  return SEARCH_CARD_EXAMPLES.map((group, i) => group[Math.floor(day / 3 ** i) % group.length])
}

const trackLink = (target: string) => track(EVENTS.WPBL_HOME_CARD_LINK, { card: 'search', target })

export function SearchCard() {
  const [previews, setPreviews] = useState<AskPreviews | 'failed' | null>(null)
  useEffect(() => {
    let live = true
    fetch(WPBL_ASK_PREVIEWS_PATH)
      .then(r => (r.ok ? r.json() as Promise<AskPreviews> : Promise.reject(new Error(String(r.status)))))
      .then(p => { if (live) setPreviews(p) })
      .catch(() => { if (live) setPreviews('failed') })
    return () => { live = false }
  }, [])
  return <SearchCardView previews={previews} now={Date.now()} />
}

export function SearchCardView({ previews, now }: { previews: AskPreviews | 'failed' | null; now: number }) {
  const loaded = previews && previews !== 'failed' ? previews : null
  const rows = loaded ? searchCardRows(loaded, now) : null
  const examples = searchCardExamples(now)
  const meta = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.3 } as const
  return (
    <SectionCard title="Search" fill action={
      // The season once, here, rather than ", 2026" on every row.
      loaded
        ? <Typography sx={{ ...meta, fontWeight: 700 }}>{loaded.season}</Typography>
        : previews === 'failed' ? null : <Skeleton variant="text" width="2.2rem" sx={{ ...meta }} />
    }>
      <Box component="button" type="button"
        onClick={() => requestSearchOpen({ via: 'home' })}
        aria-label="Search players, teams, pages or a stat question" aria-haspopup="dialog"
        sx={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.75,
          borderRadius: 999, border: '1.5px solid', borderColor: 'outline', bgcolor: 'background.paper',
          cursor: 'text', font: 'inherit', textAlign: 'left', color: 'inherit',
          '&:hover': { borderColor: ACCENT_EDGE }, '&:focus-visible': FOCUS_RING,
        }}>
        <Search aria-hidden sx={{ fontSize: ICON_SIZE.sm, color: 'text.secondary', flexShrink: 0 }} />
        <Box component="span" sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.body, color: 'text.secondary', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          Players, stats, plays
        </Box>
      </Box>

      {/* A failed read drops the rows: empty ones would read as answers that are missing. */}
      {previews !== 'failed' && (
        <Box sx={{ mt: 0.75, flex: { md: 1 }, display: { md: 'flex' }, flexDirection: 'column', justifyContent: 'space-between' }}>
          {Array.from({ length: SEARCH_CARD_ROWS }, (_, i) => {
            const row = rows?.[i]
            const body = (
              <>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  {row
                    ? <Typography noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.3 }}>{row.title}</Typography>
                    : <Skeleton variant="text" width="65%" sx={{ fontSize: TYPE_SCALE.body, lineHeight: 1.3 }} />}
                  {row
                    ? <NameText name={row.name} sx={meta} />
                    : <Skeleton variant="text" width="40%" sx={{ fontSize: TYPE_SCALE.meta, lineHeight: 1.3 }} />}
                </Box>
                <Typography sx={{ flexShrink: 0, fontSize: TYPE_SCALE.body, fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
                  {row?.value ?? ''}
                </Typography>
              </>
            )
            const rowSx = { display: i < PHONE_ROWS ? 'flex' : { xs: 'none', md: 'flex' }, alignItems: 'center', gap: 1, minWidth: 0, borderRadius: 1.5, px: 0.75, mx: -0.75, py: { xs: 0.75, md: 0.5 } } as const
            return row
              ? (
                <Box key={row.slug} {...linkTo(wpblAskPath(row.slug), () => trackLink(row.slug))}
                  sx={{ ...UNSTYLED_LINK, ...rowSx, ...TAPPABLE, ...FOCUS_RING }}>
                  {body}
                </Box>
              )
              : <Box key={i} sx={rowSx}>{body}</Box>
          })}
        </Box>
      )}

      {/* Pinned to the foot, so beside Transactions on a desktop the card ends on a full line. */}
      <ExampleLine examples={examples} />
    </SectionCard>
  )
}

/** The example chips on ONE line, so the card is the same height at every width and every text
 *  size. A chip that would wrap is hidden
 *  whole (never cut), and hidden from the tab order and screen readers with it. */
function ExampleLine({ examples }: { examples: string[] }) {
  const line = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(examples.length)
  useLayoutEffect(() => {
    const el = line.current
    if (!el) return
    const fit = () => {
      const chips = [...el.children] as HTMLElement[]
      const top = chips[0]?.offsetTop ?? 0
      setShown(chips.filter(c => c.offsetTop === top).length)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [examples])
  return (
    <Box ref={line} sx={{
      mt: 'auto', pt: 1, display: 'flex', flexWrap: 'wrap', columnGap: 0.75, alignItems: 'flex-start',
      // One chip's height: the meta line plus its padding and border. Anything wrapped sits below it.
      height: `calc(${TYPE_SCALE.meta} * 1.3 + 0.5rem + 2px)`, boxSizing: 'content-box', overflow: 'hidden',
    }}>
      {examples.map((q, i) => (
        <Box key={q} component="button" type="button"
          aria-hidden={i >= shown || undefined} tabIndex={i >= shown ? -1 : undefined}
          onClick={() => { trackLink(`example:${q}`); requestSearchOpen({ via: 'home', query: q }) }}
          sx={{
            visibility: i >= shown ? 'hidden' : undefined,
            font: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.3, color: 'var(--wpbl-accent-fg)',
            px: 1.1, py: '0.25rem', borderRadius: 999, border: '1px solid', borderColor: 'outline', bgcolor: 'transparent',
            whiteSpace: 'nowrap', cursor: 'pointer', ...hoverOnly({ borderColor: ACCENT_EDGE }), ...FOCUS_RING,
          }}>
          {q}
        </Box>
      ))}
    </Box>
  )
}
