import { useState } from 'react'
import { ExpandMore } from '@mui/icons-material'
import { ACCENT_EDGE, TYPE_SCALE } from '../../ui/card'
import { Box, Typography } from '@mui/material'
import { WPBL_ACCENT, wpblFullName } from '../constants'
import {
  TeamBadge, ModalShell, SectionLabel,
  CARD_BORDER, pressable, FOCUS_RING, hoverOnly } from '../ui'
import type { PositionFilter, PositionFilterDef } from '../../league/positionFilter'
import type { WpblTeam } from '../types'
import type { SeasonScope } from '../season'
import type { EraBasis } from '../stats'
import type { Col } from '../statColumns'
import type { Side, Totals } from './axes'
import { statNames } from './columns'
import type { RosterControl } from './shared'

// ── The sheets, and the one rule they are built to ───────────────────────────────
//
// EVERY TARGET IN HERE IS AT LEAST 52px TALL. The control bar's `Chip` is 24px: fine as a
// label you glance at, half the minimum for anything a finger has to hit, and fifteen of them
// wrap into dense lines. A chip row is a good way to SHOW a small set of options and a bad way
// to let someone pick from a long one.
//
// So the options are tiles, sized for a thumb, and the room that costs buys something
// back: there is space to say what each abbreviation means.

/** One option in a picker. Fills its grid cell, two lines, 52px minimum. */
function OptionTile({ label, hint, icon, on, onClick }: {
  label: string
  hint?: string
  /** A team's badge, beside the words. */
  icon?: React.ReactNode
  on: boolean
  onClick: () => void
}) {
  return (
    <Box {...pressable(onClick)} aria-pressed={on} sx={{
      ...FOCUS_RING,
      position: 'relative',
      minHeight: 52, display: 'flex', alignItems: 'center', gap: 1,
      px: 1.25, py: 0.85, borderRadius: 2, cursor: 'pointer', userSelect: 'none',
      border: '1px solid', transition: 'all 0.15s',
      borderColor: on ? ACCENT_EDGE : CARD_BORDER,
      bgcolor: on ? `${WPBL_ACCENT}14` : 'transparent',
      ...hoverOnly({ borderColor: ACCENT_EDGE }),
    }}>
      {icon}
      <Box sx={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', pr: 1.5 }}>
      <Typography sx={{
        fontSize: TYPE_SCALE.body, fontWeight: 800, lineHeight: 1.2,
        color: on ? 'var(--wpbl-accent-fg)' : 'text.primary',
      }}>{label}</Typography>
      {hint && (
        // Wraps to a second line rather than truncating: the hint is the whole point of the
        // picker, and "Strikeouts per…" does not say which denominator. Clamped at two so a
        // long one cannot make its row of tiles tower over the rest.
        <Typography sx={{
          fontSize: TYPE_SCALE.micro, lineHeight: 1.25, color: 'text.disabled', overflowWrap: 'anywhere',
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>{hint}</Typography>
      )}
      </Box>
      {/* A tick as well as the fill, as OptionRow has: a tinted border alone disappears in sunlight
          and to a reader who cannot tell the two colors apart. */}
      <Box aria-hidden sx={{
        position: 'absolute', top: 6, right: 8, fontSize: TYPE_SCALE.meta, fontWeight: 800, lineHeight: 1,
        color: 'var(--wpbl-accent-fg)', opacity: on ? 1 : 0,
      }}>✓</Box>
    </Box>
  )
}

/** Options as a grid of two tiles a row: the filters' lists were full-width rows until Dec 13, 2026,
 *  thirty of them in a sheet three screens tall with the qualifying bar at the very end. */
function TileGrid<V extends string>({ options, value, onPick }: {
  options: { value: V; label: string; hint?: string; icon?: React.ReactNode }[]
  value: V
  onPick: (v: V) => void
}) {
  return (
    <Box sx={TILE_GRID}>
      {options.map(o => (
        <OptionTile key={o.value || 'all'} label={o.label} hint={o.hint} icon={o.icon} on={o.value === value} onClick={() => onPick(o.value)} />
      ))}
    </Box>
  )
}

// minmax(0, 1fr), never bare 1fr: a bare fr track will not shrink below its content's min-content
// width, so one long hint ("Strikeouts per plate appearance") widened both columns past the sheet
// and the whole picker scrolled sideways on a phone.
const TILE_GRID = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 } as const

/** The sheet's way out, at the bottom where a thumb is. The ✕ in the header is 700px up the
 *  screen on a sheet this tall, which is the corner of a phone a hand cannot reach without
 *  regripping it. Both sheets apply their choices live, so this only closes: it is a Done
 *  rather than an Apply, and it says so. */
function SheetDone({ onClose }: { onClose: () => void }) {
  return (
    <Box {...pressable(onClose)} sx={{
      ...FOCUS_RING,
      minHeight: 48, display: 'flex', alignItems: 'center', justifyContent: 'center',
      borderRadius: 2, cursor: 'pointer', userSelect: 'none',
      bgcolor: 'var(--wpbl-accent-solid)', color: '#fff', fontWeight: 800, fontSize: TYPE_SCALE.title,
    }}>Done</Box>
  )
}

/** A group that opens on a tap: its name, how many it holds, and a chevron. A real button, so it
 *  is a tab stop and says whether it is open. */
function FoldGroup({ title, count, open, onToggle, children }: {
  title: string
  count: number
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <Box>
      <Box component="button" type="button" onClick={onToggle} aria-expanded={open} sx={{
        ...FOCUS_RING,
        width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', gap: 1,
        px: 1.25, borderRadius: 2, cursor: 'pointer', font: 'inherit', color: 'text.primary',
        bgcolor: 'transparent', border: '1px solid', borderColor: CARD_BORDER,
        ...hoverOnly({ borderColor: ACCENT_EDGE }),
      }}>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, flex: 1, textAlign: 'left' }}>{title}</Typography>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{count}</Typography>
        <ExpandMore aria-hidden sx={{ color: 'text.secondary', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
      </Box>
      {open && <Box sx={{ mt: 1 }}>{children}</Box>}
    </Box>
  )
}

/** A titled group inside a sheet. */
function SheetGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box>
      <SectionLabel>{title}</SectionLabel>
      <Box sx={{ mt: 0.9 }}>{children}</Box>
    </Box>
  )
}

// Choosing what the board ranks by: the direction first, then every stat in two columns of tiles,
// grouped by the view that shows it, the one on screen first.
//
// BY VIEW, NOT RATE AND COUNTING. Two groups held all sixty-three hitting stats in 2,225px, Standard's
// HR filed between Tracked's xBA and Win Prob's RE24, and the direction was at the bottom of all of
// it (Dec 13, 2026). Grouped by view, a stat is where the table puts it, and the reader's own view
// is the first screen.
//
// Direction is named rather than described. "Ascending" is a fact about the sort and "best
// first" is what the reader wants, and the two are opposites for ERA and WHIP, which is
// exactly where getting it wrong is least forgivable.
export function SortBody({ groups, sortKey, side, eraBasis, bestFirst, onPick, onDirection }: {
  /** The stats under each view's name, the current view first (StatsView's `sortGroups`). */
  groups: { title: string; cols: Col<Totals>[] }[]
  sortKey: string
  side: Side
  eraBasis: EraBasis
  bestFirst: boolean
  onPick: (c: Col<Totals>) => void
  onDirection: (bestFirst: boolean) => void
}) {
  // ERA carries its denominator here and nowhere else on the board. This sheet is the one
  // place a reader is already asking what a stat means, so it is the cheapest place to answer
  // "which ERA is this" without putting a number on every column heading.
  const names = statNames(side, eraBasis)
  const [open, setOpen] = useState(() => new Set(groups.filter(g => g.cols.some(c => c.key === sortKey)).map(g => g.title)))
  return (
    <>
      {/* Not closing the sheet, unlike a stat: the stat is the choice, the direction a setting of it. */}
      <SheetGroup title="Order">
        <TileGrid options={[{ value: 'best', label: 'Best first' }, { value: 'worst', label: 'Worst first' }]}
          value={bestFirst ? 'best' : 'worst'} onPick={v => onDirection(v === 'best')} />
      </SheetGroup>
      {groups.map(({ title, cols }, i) => {
        const tiles = (
          <Box sx={TILE_GRID}>
            {cols.map(c => (
              <OptionTile key={c.key} label={c.label} hint={names[c.key]}
                on={c.key === sortKey} onClick={() => onPick(c)} />
            ))}
          </Box>
        )
        // The view on screen open; the others closed under their names, so the first screen is the
        // reader's own columns and the sheet is one view tall rather than every view's. A group
        // holding the sort opens with it, or the tile that is on would be hidden.
        return i === 0 || groups.length === 1 ? <SheetGroup key={title} title={title}>{tiles}</SheetGroup>
          : <FoldGroup key={title} title={title} count={cols.length} open={open.has(title)}
              onToggle={() => setOpen(o => { const n = new Set(o); if (n.has(title)) n.delete(title); else n.add(title); return n })}>
              {tiles}
            </FoldGroup>
      })}
    </>
  )
}

// THE SORT AND THE FILTERS, each its own sheet behind its own pill. They were one sheet with a
// Sort / Filter switch at its head until Dec 13, 2026, left over from when one pill opened both.
export function StatsSheet({ tab, side, sort, filter, onClose }: {
  tab: 'sort' | 'filter'
  side: Side
  sort: React.ReactNode
  filter: React.ReactNode
  onClose: () => void
}) {
  const shown = tab === 'sort' && sort ? 'sort' : 'filter'
  const eyebrow = shown === 'filter' ? 'Filters'
    : side === 'pitching' ? 'Rank pitchers by' : side === 'fielding' ? 'Rank fielders by'
    : side === 'overall' ? 'Rank players by' : 'Rank hitters by'
  return (
    <ModalShell sheet eyebrow={eyebrow} onClose={onClose} maxWidth={480} footer={<SheetDone onClose={onClose} />}>
      <Box sx={{ px: 2, py: 1.75, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {shown === 'sort' ? sort : filter}
      </Box>
    </ModalShell>
  )
}

// The filters, in their sheet: on a phone always, on a desktop once they fold out of the row.
export function FilterBody({ teams, teamId, onTeam, pos, posChoices, onPos, roster = null, qualified, onQualified, scope, onScope, fixedScope = null, hasPostseason = true, recentOk = false, season, seasons, onSeason, offerAll = false, showWho, showQualified = true, bar }: {
  teams: WpblTeam[]
  teamId: string | null
  onTeam: (id: string | null) => void
  /** The position the players are narrowed to, this side's choices, and the setter. */
  pos: PositionFilter | null
  posChoices: PositionFilterDef[]
  onPos: (p: PositionFilter | null) => void
  /** The 2027 roster filter, null where the board or the season does not offer it. */
  roster?: RosterControl | null
  qualified: boolean
  onQualified: () => void
  /** Null when no postseason game has finished, which is when the choice does not exist yet
   *  rather than when it is set to the regular season. */
  scope: SeasonScope | `last${number}` | null
  /** What a board with a fixed slice counts, said where the slice would be (axes.ts, `SLICE_LABEL`). */
  fixedScope?: string | null
  onScope: (s: string) => void
  /** Whether Playoffs and Both are offered, and the last-N cuts (StatsView's `recentOkHere`). */
  hasPostseason?: boolean
  recentOk?: boolean
  /** Null with one season on record, when there is no year to choose; `'all'` for every season. */
  season: number | 'all' | null
  seasons: number[]
  onSeason: (s: number | 'all') => void
  /** The board can show every season at once, so "All seasons" leads the years. */
  offerAll?: boolean
  /** Only the player board has a per-player population to filter. */
  showWho: boolean
  /** False on a side with no qualifying bar (Overall), where the choice would do nothing. */
  showQualified?: boolean
  /** The qualifying bar in its own unit ("36 PA", "12.0 IP"), or null before it applies. Said
   *  here because the phone's table no longer says it under the board unless Everyone is on. */
  bar: string | null
}) {
  // Who is listed first: the one cut a reader flips back and forth, and two tiles. It was the last
  // group, under thirty rows, until Dec 13, 2026.
  return (
    <>
      {showWho && showQualified && (
        <SheetGroup title="Players">
          <TileGrid value={qualified ? 'qualified' : 'everyone'}
            options={[
              { value: 'qualified', label: 'Qualified', hint: bar ? `${bar} or more` : undefined },
              { value: 'everyone', label: 'Everyone', hint: bar ? `Under ${bar} shown faded` : undefined },
            ]}
            onPick={v => { if ((v === 'qualified') !== qualified) onQualified() }} />
        </SheetGroup>
      )}

      {/* The year before the rest of the cuts: it decides which games exist at all. */}
      {season != null && (
        <SheetGroup title="Season">
          <TileGrid value={String(season)}
            options={[...(offerAll ? [{ value: 'all', label: 'All seasons' }] : []), ...seasons.map(y => ({ value: String(y), label: String(y) }))]}
            onPick={v => onSeason(v === 'all' ? 'all' : Number(v))} />
        </SheetGroup>
      )}

      {/* BEFORE THE TEAM, because it is the wider cut: it changes which GAMES everything
          below is counted from, where the others only choose who to list out of them.
          "Both" rather than "All": the team group below opens on "All teams", and two
          tiles reading All in one sheet is a coin toss about which one a tap changes. */}
      {scope && (
        <SheetGroup title="Games">
          <TileGrid<string> value={scope}
            options={[
              { value: 'regular', label: 'Regular season' },
              ...(recentOk ? [{ value: 'last5', label: 'Last 5 games' }, { value: 'last10', label: 'Last 10 games' }] : []),
              ...(hasPostseason ? [{ value: 'postseason', label: 'Playoffs' }, { value: 'all', label: 'Both' }] : []),
            ]}
            onPick={onScope} />
        </SheetGroup>
      )}
      {!scope && fixedScope && (
        <SheetGroup title="Games">
          <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>{fixedScope}</Typography>
        </SheetGroup>
      )}

      {showWho && (
      <>
      {/* A second tap on the team, the position or the 2027 cut that is on turns it off. */}
      <SheetGroup title="Team">
        <TileGrid value={teamId ?? ''}
          options={[{ value: '', label: 'All teams' }, ...teams.map(t => ({ value: t.id, label: wpblFullName(t), icon: <TeamBadge team={t} size={24} /> }))]}
          onPick={v => onTeam(v === '' || v === teamId ? null : v)} />
      </SheetGroup>

      {/* After the team: a narrower cut of who is listed, and a longer list, so it sits below. */}
      <SheetGroup title="Position">
        <TileGrid<string> value={pos ?? ''}
          options={[{ value: '', label: 'All positions' }, ...posChoices.map(d => ({ value: d.key, label: d.label }))]}
          onPick={v => onPos(v === '' || v === pos ? null : v as PositionFilter)} />
      </SheetGroup>

      {/* After Position: the same kind of cut, by next season's rosters rather than this one's. */}
      {roster && (
        <SheetGroup title="2027">
          <TileGrid value={roster.value}
            options={roster.choices.map(c => ({ value: c.value, label: c.sheetLabel, icon: c.team ? <TeamBadge team={c.team} size={24} /> : undefined }))}
            onPick={v => roster.onChange(v === roster.value ? '' : v)} />
        </SheetGroup>
      )}
      </>
      )}
    </>
  )
}
