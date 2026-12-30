import React from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { SectionCard, CardLink, TYPE_SCALE } from './card'
import { FOCUS_RING } from './interaction'
import { chromePx } from './scale'
import { nameAtStage } from './names'
import { NameColumn, useNameFit } from './NameText'

// ONE LEADER CARD FOR BOTH STATS TABS. Until Oct 2026 MLB drew three tall raised cards of ten with
// medals, a gradient header and a different accent per value, and WPBL a grid of bare cards of five
// with plain ranks, so the same board read as two products across the league switch. Agreed then:
// five rows, ranks as numbers with the top three set apart and "T-2" for a shared place, no
// medals (an emoji in a section whose every other label is text, and a podium WPBL never had).
// The top three were in the site blue until Oct 15, 2026, beside the blue "See all" and the blue
// links everywhere else, so a rank read as something to press. They are set apart by ink now, and
// the blue means a link. Names went from bold to medium in the same pass: with the title, the
// name and the value all at 700 or more, nothing on the card led, and the value is what it ranks.
//
// The frame and the row are shared; what a row SHOWS is the section's own, the way the Compare
// frame is (src/ui/compare.tsx): MLB's headshot and team logo, WPBL's portrait and badge, each
// section's player link. Neither section imports the other, both import this.

/** Five, in both sections. Ten is the Players table again, card after card. */
export const LEADERS_SHOWN = 5

// A card's narrowest width: the row's type (the rank column, a value like "1.752", and an "F. Last"
// as long as "P. Crow-Armstrong") in rem, plus its structure (card and row padding, the face, the
// team badge, the gaps) in chrome px. Four across at 1440 left a name 79px at Large text, so
// "M. Meidlinger" was cut even after shortening; a fixed column count cannot know the text size,
// the same reason names are never shortened by character count.
const CARD_MIN = `calc(12.25rem + ${chromePx(124)})`

/** The board's grid: as many cards across as fit `CARD_MIN`. Three on a desktop (the page column
 *  caps the width, so 1920 is three too), two at Large text up to about 1280. The second term, a
 *  quarter of the row less a gap, stops a fifth if the column is ever widened. */
export const LEADER_GRID_SX = {
  display: 'grid', gap: 1.5,
  gridTemplateColumns: {
    xs: '1fr',
    sm: `repeat(auto-fill, minmax(min(100%, max(${CARD_MIN}, calc(25% - ${chromePx(12)}))), 1fr))`,
  },
} as const


export interface LeaderItem {
  key: string
  /** Competition rank: 1, 1, 3. */
  rank: number
  tied: boolean
  name: string
  /** A round face, `PORTRAIT_PX` across. */
  portrait: React.ReactNode
  /** The team's mark, beside the name. */
  badge?: React.ReactNode
  value: string
  /** A quiet word after the value, at caption size: Find's tally puts "of 11" there, so a count
   *  reads against the player's appearances. */
  valueNote?: string
  /** The player's link, spread onto the row (an `<a>` with its href, from the section's helper). */
  linkProps?: object
}

/** The face's size, in chrome px, for the section drawing it. */
export const PORTRAIT_PX = 32

// One row's box, shared by the loaded row and the skeleton's so the two cannot drift.
const ROW_SX = {
  display: 'flex', alignItems: 'center', gap: 1.25, px: 0.5, py: 0.85,
  borderRadius: 1, textDecoration: 'none', color: 'inherit',
} as const
// "T-10" is the widest thing it holds; five rows never get there, "T-5" is.
const RANK_SX = {
  width: '1.75rem', flexShrink: 0, textAlign: 'center', whiteSpace: 'nowrap',
  fontSize: TYPE_SCALE.meta, fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1,
} as const
const NAME_SX = {
  fontSize: TYPE_SCALE.body, fontWeight: 500, lineHeight: 1.25, minWidth: 0,
  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
} as const
const VALUE_SX = {
  flexShrink: 0, fontSize: TYPE_SCALE.heading, fontWeight: 800, fontVariantNumeric: 'tabular-nums', lineHeight: 1,
} as const
const rule = (i: number) => ({ borderTop: i === 0 ? 'none' : '1px solid', borderColor: 'divider' })
/** Two columns under `when`, filled down the first and then the second, so the ranking still
 *  reads in order. */
const splitSx = (when: string | undefined, half: number) => when ? {
  [when]: {
    display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', columnGap: 3,
    gridAutoFlow: 'column', gridTemplateRows: `repeat(${half}, auto)`,
  },
} : undefined
/** A row past `phoneRows`, hidden below `sm`. CSS rather than a measured width, so the first paint
 *  is already right and the skeleton can say the same thing in the same way. */
const phoneHide = (phoneRows: number | undefined, i: number) =>
  phoneRows != null && i >= phoneRows ? { display: { xs: 'none', sm: 'flex' } } : {}
/** The league's figure under the five, where a rate has one: the row's own columns, so it sits under the
 *  names and the values it is read against, in the quiet type of a table's League avg row. */
function LeagueLine({ value }: { value: React.ReactNode }) {
  return (
    <Box sx={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.25, px: 0.5, pt: 0.85,
      borderTop: '1px solid', borderColor: 'divider', color: 'text.secondary',
      fontSize: TYPE_SCALE.meta, fontWeight: 600, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums',
    }}>
      <span>League avg</span>
      <span>{value}</span>
    </Box>
  )
}
/** The second column's first row heads its column, so it has no rule above it. */
const splitRule = (when: string | undefined, i: number, half: number) =>
  when && i === half ? { [when]: { borderTop: 'none' } } : {}

export function LeaderCard({ title, seeAll, items, empty = 'Nobody yet', hoverKey, onHover, splitWhen, phoneRows, league }: {
  title: string
  /** The league's figure for the stat, as printed. */
  league?: string
  /** The rows a phone shows, the rest one tap away on "See all". Nine cards of five stacked were a
   *  3,200px scroll on WPBL's phone board (Nov 7, 2026 audit). */
  phoneRows?: number
  /** A media or container query under which the rows run down two columns rather than one. For a
   *  card stretched across a wide page (Find's tally under its table), where one column is a list
   *  of names with a screen of nothing between each and its number. */
  splitWhen?: string
  /** The full ranking for this stat: a real address, and the in-app move on a plain click. Left
   *  off where the card IS the whole ranking (Find's tally), so there is nowhere further to go. */
  seeAll?: { href: string; onClick: () => void }
  items: LeaderItem[]
  empty?: string
  /** The player pointed at, on any card: their row lights and every other row dims, so one
   *  player's place across the whole board reads at a glance. Hover devices only. */
  hoverKey?: string | null
  onHover?: (key: string | null) => void
}) {
  const half = Math.ceil(items.length / 2)
  return (
    <SectionCard title={title} action={seeAll && <CardLink label="See all" href={seeAll.href} onClick={seeAll.onClick} />}>
      {items.length === 0
        ? <Typography sx={{ py: 1.5, color: 'text.secondary', fontSize: TYPE_SCALE.meta }}>{empty}</Typography>
        : <NameColumn names={items.map(it => it.name)}><Box sx={splitSx(splitWhen, half)}>
          {items.map((it, i) => {
            const lit = hoverKey === it.key
            const dimmed = hoverKey != null && !lit
            return (
              <Box key={it.key} {...it.linkProps}
                // A pointer event, gated on the mouse: a tap also fires a compatibility mouseenter,
                // which lit the row and dimmed the board on a phone before the player's page opened.
                onPointerEnter={onHover ? e => { if (e.pointerType === 'mouse') onHover(it.key) } : undefined}
                sx={{
                  ...ROW_SX, ...rule(i), ...FOCUS_RING,
                  ...splitRule(splitWhen, i, half),
                  ...phoneHide(phoneRows, i),
                  cursor: it.linkProps ? 'pointer' : 'default',
                  opacity: dimmed ? 0.35 : 1,
                  transition: 'opacity 0.18s, background-color 0.18s',
                  '@media (hover: hover)': { '&:hover': it.linkProps ? { bgcolor: 'action.hover' } : {} },
                }}>
                <Box sx={{ ...RANK_SX, color: it.rank <= 3 ? 'text.primary' : 'text.secondary' }}>
                  {it.tied ? `T-${it.rank}` : it.rank}
                </Box>
                {it.portrait}
                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <LeaderName name={it.name} />
                  {it.badge}
                </Box>
                {/* THE NOTE GOES UNDER THE VALUE, not beside it. Beside, "of 104" took about 50px from
                    the name in Find's 17rem tally and cut even "F. Last" ("J. Leguizamon" by 25px at
                    1440, Nov 9, 2026); stacked, the two lines are still shorter than the face. */}
                <Box sx={{ ...VALUE_SX, ...(it.valueNote ? { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.25 } : {}) }}>
                  {it.value}
                  {it.valueNote && (
                    <Box component="span" sx={{ fontSize: TYPE_SCALE.caption, fontWeight: 700, color: 'text.secondary', lineHeight: 1 }}>
                      {it.valueNote}
                    </Box>
                  )}
                </Box>
              </Box>
            )
          })}
        </Box></NameColumn>}
      {league != null && items.length > 0 && <LeagueLine value={league} />}
    </SectionCard>
  )
}

/** A row's name, shortened to "F. Last" when the card is too narrow for it rather than cut off: four
 *  cards across a 1440 screen left "Ashton Lan…" on the hitting board, and longer names on every
 *  card at Large text. The ellipsis stays only as the net under the last stage (CLAUDE.md).
 *  EVERY ROW ON ONE STAGE (the card's NameColumn), so a card reads in one style: fitted row by row,
 *  "K. Whitmore" sat over "Alexia Jorge" on Find's tally (Nov 9, 2026 audit). */
function LeaderName({ name }: { name: string }) {
  const { ref, stage } = useNameFit(name)
  return <Typography ref={ref as React.Ref<HTMLParagraphElement>} title={stage > 0 ? name : undefined} sx={NAME_SX}>{nameAtStage(name, stage)}</Typography>
}

/** The card before its rows have landed: the real title, which needs no data, over ghost rows of
 *  the loaded row's box, so nothing moves when the names arrive. */
export function LeaderCardSkeleton({ title, rows = LEADERS_SHOWN, seeAll = true, splitWhen, phoneRows, league = false }: {
  title: string
  /** Whether the loaded card has a League avg line. */
  league?: boolean
  /** The loaded card's `phoneRows`. */
  phoneRows?: number
  /** The rows the loaded card will have. */
  rows?: number
  /** Whether the loaded card has a "See all" link, so the title line is the same height. */
  seeAll?: boolean
  /** The loaded card's `splitWhen`, so the ghost takes two columns where it will. */
  splitWhen?: string
}) {
  const half = Math.ceil(rows / 2)
  return (
    <SectionCard title={title} action={seeAll ? <CardLink label="See all" onClick={() => {}} /> : undefined}>
      <Box sx={splitSx(splitWhen, half)}>
        {Array.from({ length: rows }, (_, i) => (
          <Box key={i} sx={{ ...ROW_SX, ...rule(i), ...splitRule(splitWhen, i, half), ...phoneHide(phoneRows, i) }}>
            <Box sx={RANK_SX}>&nbsp;</Box>
            <Skeleton variant="circular" width={chromePx(PORTRAIT_PX)} height={chromePx(PORTRAIT_PX)} sx={{ flexShrink: 0 }} />
            <Typography sx={{ ...NAME_SX, flex: 1 }}><Skeleton width="60%" /></Typography>
            <Box sx={VALUE_SX}><Skeleton width="2.5rem" /></Box>
          </Box>
        ))}
      </Box>
      {league && <LeagueLine value={<Skeleton width="2.5rem" />} />}
    </SectionCard>
  )
}

/** Competition ranks over values already in rank order, judged on the text AS PRINTED (two
 *  hitters at .400 share a place even if the fourth decimal differs), with the tie marked. The one
 *  rank rule for every board in both sections (leader cards, the season tables, Find). A dash is
 *  never a tie: it is the absence of a number. */
export function printedRanks(texts: string[]): { rank: number; tied: boolean }[] {
  const out: { rank: number; tied: boolean }[] = []
  texts.forEach((t, i) => { out.push({ rank: i > 0 && t !== '—' && texts[i - 1] === t ? out[i - 1].rank : i + 1, tied: false }) })
  out.forEach((r, i) => { r.tied = (i > 0 && out[i - 1].rank === r.rank) || (i + 1 < out.length && out[i + 1].rank === r.rank) })
  return out
}
