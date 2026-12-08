import { useTheme, type Theme } from '@mui/material'
import { TYPE_SCALE } from './card'
import type { SearchResultAvatar } from '../mlb/state/SearchBridgeContext'

/** A search row's portrait or logo, drawn from primitive data only, so the always-loaded toolbar
 *  and the Ctrl+K palette never import a section's lazy chunk to draw one.
 *
 *  Inline styles, not sx: the search box draws one per row and redraws every row on each keystroke,
 *  and three sx objects a row went through MUI's style pipeline every time (Nov 30, 2026). */
/** `pick` marks a search row's avatar as the part a pick morphs from (src/ui/pickMorph.tsx). */
export function SearchAvatar({ avatar: a, size = 36, pick }: { avatar: SearchResultAvatar; size?: number; pick?: boolean }) {
  const theme = useTheme()
  const contain = a.fit === 'contain'
  const inner = contain ? '74%' : '100%'
  return (
    <div data-pick-badge={pick ? '' : undefined} style={{
      width: size, height: size, flexShrink: 0, boxSizing: 'border-box',
      borderRadius: a.circle ? '50%' : Number(theme.shape.borderRadius) * 1.5,
      background: a.bg ? paletteColor(theme, a.bg) : theme.palette.grey[700],
      border: a.ring ? `2px solid ${a.ring}` : undefined,
      display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    }}>
      {a.imageUrl
        ? <img src={a.imageUrl} alt="" loading="lazy" style={{ width: inner, height: inner, objectFit: a.fit ?? 'cover' }} />
        : <span style={{ fontSize: TYPE_SCALE.body, fontWeight: 800, color: '#fff', fontFamily: theme.typography.fontFamily, lineHeight: theme.typography.body1.lineHeight }}>{a.fallbackText}</span>}
    </div>
  )
}

/** A color as sx reads one: a palette path such as MLB's headshot ground, or a CSS color. */
function paletteColor(theme: Theme, color: string): string {
  const m = /^([a-z]+)\.(\w+)$/.exec(color)
  const group = m ? (theme.palette as unknown as Record<string, Record<string, unknown> | undefined>)[m[1]] : undefined
  const hit = m && group ? group[m[2]] : undefined
  return typeof hit === 'string' ? hit : color
}
