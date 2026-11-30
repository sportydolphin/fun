// The card beside the search box's list on a desktop: the lit player or club in a few figures, so
// arrowing through the names answers a quick look without opening a page (ROADMAP-WPBL, "Search:
// what's next" item 13, Nov 30, 2026). Readers mostly search for a name, 86 of 116 picks to Nov 29.

import { Box, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import type { SearchPreview, SearchResultAvatar } from './mlb/state/SearchBridgeContext'
import { SearchAvatar } from './ui/SearchAvatar'
import { ACCENT_EDGE, ICON_SIZE, TYPE_SCALE } from './ui/card'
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
  icon?: ReactNode
}

/** Eight empty tiles, the loaded card drawn empty (src/CLAUDE.md), so the figures land in place. */
const EMPTY_LINE = { label: ' ', stats: Array.from({ length: 8 }, () => ({ label: ' ', value: ' ' })) }

export function SearchPreviewPane({ row, preview, loading }: { row: PreviewRow | null; preview: SearchPreview | null; loading: boolean }) {
  if (!row) return <Box aria-hidden sx={{ flex: 1 }} />
  const lines = preview?.lines.length ? preview.lines : loading ? [EMPTY_LINE] : []
  const avatar = preview?.avatar ?? row.avatar
  return (
    <Box data-testid="search-preview" aria-live="off" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflowY: 'auto' }}>
      {/* The club's color as a band behind the picture, the one place on the card it shows. */}
      <Box sx={{ height: chromePx(44), flexShrink: 0, bgcolor: preview?.color ?? avatar?.bg ?? 'action.hover' }} />
      <Box sx={{ px: 2.5, mt: `calc(-1 * ${chromePx(36)})`, display: 'flex', flexDirection: 'column', gap: 1.5, pb: 2 }}>
        <Box sx={{ borderRadius: '50%', boxShadow: theme => `0 0 0 4px ${theme.palette.background.paper}`, alignSelf: 'flex-start' }}>
          {avatar
            ? <SearchAvatar avatar={avatar} size={72} />
            : <Box sx={{ width: 72, height: 72, borderRadius: 2, bgcolor: 'action.hover', color: 'text.secondary', display: 'flex', alignItems: 'center', justifyContent: 'center', '& svg': { fontSize: ICON_SIZE.xl } }}>{row.icon}</Box>}
        </Box>
        <Box>
          <Typography sx={{ fontSize: TYPE_SCALE.display, fontWeight: 700, lineHeight: 1.2 }}>{preview?.title ?? row.title}</Typography>
          {(preview?.kicker ?? row.subtitle) && (
            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.25 }}>{preview?.kicker ?? row.subtitle}</Typography>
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
        {!!preview?.facts.length && (
          <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.5, rowGap: 0.5 }}>
            {preview.facts.map(f => [
              <Box component="dt" key={`${f.label}-t`} sx={{ ...LABEL_SX, alignSelf: 'center' }}>{f.label}</Box>,
              <Box component="dd" key={`${f.label}-d`} sx={{ m: 0, fontSize: TYPE_SCALE.meta }}>{f.value}</Box>,
            ])}
          </Box>
        )}
      </Box>
    </Box>
  )
}
