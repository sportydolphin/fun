// The card beside the search box's list on a desktop: the lit player or team in a few figures, so
// arrowing through the names answers a quick look without opening a page (ROADMAP-WPBL, "Search:
// what's next" item 13, Nov 30, 2026). Readers mostly search for a name, 86 of 116 picks to Nov 29.

import { memo } from 'react'
import { Box, Typography } from '@mui/material'
import type { SearchPreview, SearchResultAvatar } from './mlb/state/SearchBridgeContext'
import { SearchAvatar } from './ui/SearchAvatar'
import { NameColumn, NameText } from './ui/NameText'
import { ACCENT_EDGE, TYPE_SCALE } from './ui/card'
import { chromePx, typePx } from './ui/scale'

const LABEL_SX = {
  fontSize: TYPE_SCALE.micro, fontWeight: 700, textTransform: 'uppercase', letterSpacing: typePx(1), color: 'text.secondary',
} as const

/** What the lit row says of itself, drawn at once while its card is read. */
export interface PreviewRow {
  title: string
  subtitle?: string
  answer?: string
  avatar?: SearchResultAvatar
}

/** Eight empty tiles, the loaded card drawn empty (src/CLAUDE.md), so the figures land in place. */
const EMPTY_LINE = { label: ' ', stats: Array.from({ length: 8 }, () => ({ label: ' ', value: ' ' })) }

/** Three empty lines, a play-by-play line's usual height, while a play is read. */
const EMPTY_QUOTE = ' \n \n '

/** Five empty rows for a ranking's card while its board is read. */
const EMPTY_TABLE: NonNullable<SearchPreview['table']> = {
  column: ' ', rows: Array.from({ length: 5 }, () => ({ place: ' ', title: ' ', value: ' ' })),
}

export function SearchPreviewPane({ row, preview, loading, shape = 'line' }: {
  row: PreviewRow | null; preview: SearchPreview | null; loading: boolean
  /** The card the lit row will have, drawn empty while it loads: a player's figures, a question's
   *  table, or a play's own words. */
  shape?: PreviewShape
}) {
  if (!row) return <Box aria-hidden sx={{ flex: 1 }} />
  const table = preview?.table ?? (loading && shape === 'table' ? EMPTY_TABLE : null)
  const lines = preview?.lines.length ? preview.lines : loading && shape === 'line' ? [EMPTY_LINE] : []
  const quote = preview?.quote ?? (loading && shape === 'play' ? EMPTY_QUOTE : undefined)
  const avatar = preview?.avatar ?? row.avatar
  const facts = !!preview?.facts.length && (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.5, rowGap: 0.5 }}>
      {preview.facts.map(f => [
        <Box component="dt" key={`${f.label}-t`} sx={{ ...LABEL_SX, alignSelf: 'center' }}>{f.label}</Box>,
        <Box component="dd" key={`${f.label}-d`} sx={{ m: 0, fontSize: TYPE_SCALE.meta }}>{f.value}</Box>,
      ])}
    </Box>
  )
  return (
    // `data-pick-card`: a player or a game picked from the lit row grows from this card into its
    // panel, the picture and the name flying from here (src/ui/pickMorph.tsx).
    <Box data-testid="search-preview" data-pick-card="" aria-live="off" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto' }}>
      {/* The team's color as a band behind the picture, the one place on the card it shows. A
          question's card has no picture, so no band: its title leads, as the table's heading would.
          `data-pick-band`: a player picked from here grows it into the player's band. */}
      {avatar && <Box data-pick-band="" sx={{ height: chromePx(44), flexShrink: 0, bgcolor: preview?.color ?? avatar.bg ?? 'action.hover' }} />}
      <Box sx={{ px: 2.5, mt: avatar ? `calc(-1 * ${chromePx(36)})` : 2, display: 'flex', flexDirection: 'column', gap: 1.5, pb: 2 }}>
        {avatar && (
          <Box sx={{ borderRadius: '50%', boxShadow: theme => `0 0 0 4px ${theme.palette.background.paper}`, alignSelf: 'flex-start' }}>
            <SearchAvatar avatar={avatar} size={72} pick />
          </Box>
        )}
        <Box>
          <Typography data-pick-name="" sx={{ fontSize: TYPE_SCALE.display, fontWeight: 700, lineHeight: 1.2 }}>{preview?.title ?? row.title}</Typography>
          {(preview?.kicker ?? row.subtitle) && (
            <Typography data-pick-meta="" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.25 }}>{preview?.kicker ?? row.subtitle}</Typography>
          )}
          {!preview && row.answer && (
            <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: ACCENT_EDGE, mt: 0.75, fontVariantNumeric: 'tabular-nums' }}>{row.answer}</Typography>
          )}
        </Box>
        {lines.map((line, i) => (
          <Box key={`${line.label}-${i}`}>
            <Typography component="h3" sx={{ ...LABEL_SX, mb: 0.5 }}>{line.label}</Typography>
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', rowGap: 1, columnGap: 1 }}>
              {line.stats.map((s, j) => (
                <Box key={`${s.label}-${j}`} sx={{ display: 'flex', flexDirection: 'column-reverse' }}>
                  <Box component="dt" sx={{ ...LABEL_SX, fontWeight: 600 }}>{s.label}</Box>
                  <Box component="dd" sx={{ m: 0, fontSize: TYPE_SCALE.title, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>{s.value}</Box>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
        {/* A play's own words, as the game's play-by-play prints them, and its clip's picture. */}
        {preview?.image && (
          <Box sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', aspectRatio: '16 / 9', bgcolor: 'action.hover' }}>
            <Box component="img" src={preview.image.src} alt={preview.image.label} loading="lazy" decoding="async" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </Box>
        )}
        {quote && (
          <Typography sx={{ fontSize: TYPE_SCALE.body, lineHeight: 1.45, borderLeft: '3px solid', borderColor: ACCENT_EDGE, pl: 1.25, whiteSpace: 'pre-line' }}>{quote}</Typography>
        )}
        {/* A question's facts are its answer (how often, when last), so they lead its table; a
            player's are the footnotes under the figures. */}
        {(table || preview?.quote) && facts}
        {table && <RankingTable table={table} />}
        {!table && !preview?.quote && facts}
      </Box>
    </Box>
  )
}

export type PreviewShape = 'line' | 'table' | 'play'

/** THE CARD ON A PHONE, under the top row (ROADMAP-WPBL, "Search: what's next" item 2). A phone has
 *  no pointer to light a row and no room beside the list, so only the row Go opens gets one, and only
 *  its head: four figures, a ranking's top three, a play's words. The row above already carries the
 *  picture and the name, and the keyboard takes half the screen, so the band, the facts and the clip
 *  stay on the desktop card. Drawn empty in its shape while it is read, like the pane. */
// PLAIN ELEMENTS, STYLED ONCE (STRIP_SX, in the box's one stylesheet), and memoized. The top row
// changes with nearly every letter of a name, so the card mounts afresh on most keys; drawn with MUI
// sx it added 5 to 10ms of work a key on a phone at 4x CPU (the search speed sweep, Nov 30, 2026),
// enough to put a short name over the budget. The rows went the same way for the same reason.
export const SearchPreviewStrip = memo(function SearchPreviewStrip({ preview, loading, shape }: {
  preview: SearchPreview | null; loading: boolean; shape: PreviewShape
}) {
  const table = preview?.table ?? (loading && shape === 'table' ? EMPTY_TABLE : null)
  const line = preview?.lines[0] ?? (loading && shape === 'line' ? EMPTY_LINE : null)
  const quote = preview?.quote ?? (loading && shape === 'play' ? EMPTY_QUOTE : undefined)
  if (!table && !line && !quote) return null
  return (
    <div data-testid="search-preview-strip" aria-hidden className="cmdk-strip">
      {table ? <StripTable table={table} />
        : line ? (<>
          <span className="cmdk-strip-label">{line.label}</span>
          <dl className="cmdk-strip-line">
            {line.stats.slice(0, 4).map((s, j) => (
              <div key={`${s.label}-${j}`}>
                <dt className="cmdk-strip-label">{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        </>) : <p className="cmdk-strip-quote">{quote}</p>}
    </div>
  )
})

/** A ranking's top three in the phone card: place, name, figure. Names step down together (NameColumn). */
function StripTable({ table }: { table: NonNullable<SearchPreview['table']> }) {
  const rows = table.rows.slice(0, 3)
  return (
    <NameColumn names={rows.map(r => r.title)}>
      <table className="cmdk-strip-table">
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.title}-${i}`} className={r.mark ? 'cmdk-strip-mark' : undefined}>
              <td className="cmdk-strip-place">{r.place}</td>
              <td className="cmdk-strip-name">
                {table.name === 'Team' ? <span className="cmdk-strip-club">{r.title}</span> : <NameText name={r.title} component="span" className="cmdk-strip-person" />}
              </td>
              {table.column && <td className="cmdk-strip-value">{r.value}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </NameColumn>
  )
}

/** The phone card's look, for the box's stylesheet (CommandPalette's PaletteStyles). */
export const STRIP_SX = {
  '.cmdk-strip': { width: '100%', pt: 0.75 },
  '.cmdk-strip-label': { ...LABEL_SX, display: 'block', mb: 0.25, lineHeight: 1.4 },
  '.cmdk-strip-line': {
    m: 0, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', columnGap: 1,
    '& > div': { display: 'flex', flexDirection: 'column-reverse', minWidth: 0 },
    '& dt': { fontWeight: 600, mb: 0 },
    '& dd': { m: 0, fontSize: TYPE_SCALE.title, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 },
  },
  '.cmdk-strip-quote': {
    m: 0, fontSize: TYPE_SCALE.meta, lineHeight: 1.45, borderLeft: '3px solid', borderColor: ACCENT_EDGE, pl: 1,
    whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
  },
  '.cmdk-strip-table': { borderCollapse: 'collapse', width: '100%', '& td': { p: 0, py: 0.25 } },
  // Under the table's own `td` padding rule, so each names the table too.
  '.cmdk-strip-table .cmdk-strip-place': { pr: 1.25, whiteSpace: 'nowrap', fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' },
  // All the spare width, and no more: a long name steps down rather than pushing the figure out.
  '.cmdk-strip-table .cmdk-strip-name': { width: '100%', maxWidth: 0 },
  // Doubled to outrank the Typography variant NameText draws with.
  '.cmdk-strip .cmdk-strip-person.cmdk-strip-person, .cmdk-strip-club': { display: 'block', fontSize: TYPE_SCALE.body, fontWeight: 600, lineHeight: 1.3 },
  '.cmdk-strip-club': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  '.cmdk-strip-mark .cmdk-strip-person.cmdk-strip-person, .cmdk-strip-mark .cmdk-strip-club': { fontWeight: 800, color: ACCENT_EDGE },
  '.cmdk-strip-table .cmdk-strip-value': { textAlign: 'right', pl: 1, fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums' },
} as const

/** A question's table: a ranking's top five or a Find question's latest matches. Without a figure
 *  column when the figure says nothing (every match ties on it). */
function RankingTable({ table }: { table: NonNullable<SearchPreview['table']> }) {
  return (
    <NameColumn names={table.rows.map(r => r.title)}>
      <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', '& td, & th': { p: 0, py: 0.5 }, '& td:first-of-type, & th:first-of-type': { pr: 1.5, whiteSpace: 'nowrap' } }}>
        <thead>
          <tr>
            <Box component="th" scope="col" sx={{ ...LABEL_SX, textAlign: 'left' }}>{table.lead ?? '#'}</Box>
            <Box component="th" scope="col" sx={{ ...LABEL_SX, textAlign: 'left' }}>{table.name ?? 'Player'}</Box>
            {table.column && <Box component="th" scope="col" sx={{ ...LABEL_SX, textAlign: 'right' }}>{table.column}</Box>}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={`${r.title}-${i}`}>
              <Box component="td" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{r.place}</Box>
              {/* All the spare width, and no more: a long name steps down rather than pushing the figure out. */}
              <Box component="td" sx={{ width: '100%', maxWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                  {r.avatar && <SearchAvatar avatar={r.avatar} size={28} />}
                  <Box sx={{ minWidth: 0 }}>
                    {/* A person's name steps down to "F. Last" (CLAUDE.md); a team's wraps instead. */}
                    {table.name === 'Team'
                      ? <Typography sx={{ ...nameSx(r.mark) }}>{r.title}</Typography>
                      : <NameText name={r.title} sx={nameSx(r.mark)} />}
                    {r.subtitle && <Typography sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary', lineHeight: 1.2 }}>{r.subtitle}</Typography>}
                  </Box>
                </Box>
              </Box>
              {table.column && <Box component="td" sx={{ textAlign: 'right', fontSize: TYPE_SCALE.title, fontWeight: 700, fontVariantNumeric: 'tabular-nums', pl: 1 }}>{r.value}</Box>}
            </tr>
          ))}
        </tbody>
      </Box>
    </NameColumn>
  )
}

/** A table row's name: the team a question named is marked in the accent. */
const nameSx = (mark?: boolean) => ({ fontSize: TYPE_SCALE.body, fontWeight: mark ? 800 : 600, lineHeight: 1.25, color: mark ? ACCENT_EDGE : undefined })
