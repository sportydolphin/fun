// The draft pool card on /wpbl/draft: a table per group where one fits, a list of rows where not.
// What a row says and how it sorts is draftPoolTable.ts; this draws it.
//
// EVERY ROW IS KNOWN BEFORE ANYTHING LOADS (the league's 31 are pinned) except the new players, whose
// number is remembered from this browser's last visit, so the skeleton is the loaded card drawn empty.
import { useLayoutEffect, useRef, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { SectionCard, TYPE_SCALE, PlayerPortrait, FOCUS_RING, hoverOnly, chromePx } from './ui'
import { CARD_PAD_X } from '../ui/card'
import { edgeRowsSx, rowStripe } from '../ui/tableRows'
import { FilterSelect } from '../ui/FilterChip'
import { InfoDot } from '../ui/InfoDot'
import { NameText } from '../ui/NameText'
import { useUnits } from '../UnitsContext'
import { speedUnit } from '../lib/units'
import { track, EVENTS } from '../lib/analytics'
import { linkTo } from '../nav'
import { wpblPlayerPath } from './routes'
import { NEWS_PAGE } from './news/paths'
import { DRAFT_ORDER_2027, DRAFT_POOL_RETURNING, DRAFT_POOL_URL, NOT_IN_POOL_2027, UNPLACED_LABELS, CLUB_CITIES, club2026 } from './offseason2027'
import {
  POOL_COLS, POSITION_FILTERS, NAME_COL, poolLayout, phoneCols, matchesPosition, nextSort, sortPool, offSide, isThin, THIN_PA, THIN_IP, poolFacts, matchesNew,
  type PoolRow, type PoolSide, type PoolSort, type PoolCol, type PoolLayout,
} from './draftPoolTable'
import type { DraftBoard } from './draftBoard'
import type { NewsStory } from './api/news'
import type { WpblPlayer } from './types'

const FACE = 36
/** The ring with no team to wear. Darker than the portrait's own fallback, which is 3:1 on a card and
 *  2.98:1 on a striped row. */
const NO_TEAM_RING = '#767c85'
/** The mark on a header nothing is sorted by. The ring's gray: fainter than the words, still 3:1. */
const SORTABLE = NO_TEAM_RING
type TableKind = PoolSide | 'new'

/** How many new players this browser saw last, for the skeleton. The league adds them a post at a
 *  time, so a number in the code would be wrong within a week. */
const NEW_COUNT_KEY = 'wpblDraftPoolNew'
const NEW_COUNT_AT_SHIP = 2
function lastNewCount(): number {
  try {
    const n = Number(localStorage.getItem(NEW_COUNT_KEY) ?? NaN)
    return Number.isInteger(n) && n >= 0 && n <= 200 ? n : NEW_COUNT_AT_SHIP
  } catch { return NEW_COUNT_AT_SHIP }
}
export function rememberNewCount(n: number) {
  try { localStorage.setItem(NEW_COUNT_KEY, String(n)) } catch { /* storage off or full */ }
}

/** The layout the box has room for, read before the first paint and again whenever the box changes
 *  size, which a change of text size does too (its rows grow). */
function usePoolLayout() {
  const ref = useRef<HTMLDivElement | null>(null)
  const [layout, setLayout] = useState<PoolLayout>('rows')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setLayout(poolLayout(el.clientWidth / parseFloat(getComputedStyle(document.documentElement).fontSize)))
    read()
    if (typeof ResizeObserver === 'undefined') return
    const seen = new ResizeObserver(read)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  return { ref, layout }
}

interface RowProps {
  loading: boolean
  players: readonly WpblPlayer[]
  pickOf: DraftBoard['pickOf']
  storiesOf: ReadonlyMap<string, NewsStory[]>
  open: (href: string) => (plain: boolean) => void
}

export function DraftPool({ id, returning, added, position, onPosition, team, onTeam, playerById, ...row }: RowProps & {
  id: string
  returning: readonly PoolRow[]
  added: readonly PoolRow[]
  /** Owned by the page: the Rosters table above sets it too. */
  position: string
  onPosition: (p: string) => void
  /** A 2026 team, or 'all'. The page's too, since a Pool number counts every team's players. */
  team: string
  onTeam: (t: string) => void
  playerById: ReadonlyMap<string, WpblPlayer>
}) {
  const { loading, open, players } = row
  const { ref, layout } = usePoolLayout()
  const list = layout === 'rows'
  const { units } = useUnits()
  const [sort, setSort] = useState<PoolSort | null>(null)
  const [ghosts] = useState(lastNewCount)
  const note = (control: string, value: string) => track(EVENTS.WPBL_PAGE_CONTROL, { page: 'draft', control, value })
  const press = (col: Pick<PoolCol, 'key' | 'asc'>) => {
    const next = nextSort(sort, col)
    setSort(next)
    note('sort', next?.key ?? 'league')
  }

  const fresh: PoolRow[] = loading
    ? Array.from({ length: ghosts }, (_, i) => ({ id: `new-${i}`, pos: '', side: 'hitting', bat: null, pit: null, tracked: new Map(), events: null, eventCount: 0 }))
    : [...added]
  // A new player has no 2026 team, so none of them is under one.
  const from = (r: PoolRow) => team === 'all' || club2026(r.id) === team
  const pass = (r: PoolRow) => matchesPosition(r.pos, position) && from(r)
  // UNDER A POSITION, ONE TABLE IN THAT POSITION'S NUMBERS: an outfielder the league also lists as a
  // pitcher is among the pitchers with a pitching line, and among the outfielders with a batting one.
  const groups: { title: string; kind: TableKind; rows: PoolRow[] }[] = position === 'all'
    ? [
      { title: 'Pitchers', kind: 'pitching', rows: returning.filter(r => r.side === 'pitching' && from(r)) },
      { title: 'Hitters', kind: 'hitting', rows: returning.filter(r => r.side === 'hitting' && from(r)) },
    ]
    : [{ title: POSITION_FILTERS.find(f => f.value === position)!.label, kind: position === 'P' ? 'pitching' : 'hitting', rows: returning.filter(pass) }]
  // FIRST, because it is what changes: under the returning 31 a new name was a screen and a half down.
  // Under Pitchers a player whose side nobody has listed leads with their pitching.
  const newRows = fresh.filter(r => matchesNew(r, position) && from(r)).map((r): PoolRow => position === 'P' ? { ...r, side: 'pitching' } : r)
  groups.unshift({ title: position !== 'all' && newRows.every(r => !r.pos) ? 'New, no position listed' : 'New', kind: 'new', rows: newRows })
  const shown = groups.filter(g => g.rows.length > 0)

  // The list has no headers to press, so its Sort menu holds every column the tables have.
  const sortCols = [...new Map(shown.filter(g => g.kind !== 'new' || shown.length === 1)
    .flatMap(g => POOL_COLS[g.kind].map(c => [c.key, { ...c, group: g.kind === 'pitching' ? 'Pitching' : 'Hitting' }] as const))).values()]
  const sortValue = sort && (sort.key === NAME_COL.key || sortCols.some(c => c.key === sort.key)) ? sort.key : 'league'

  return (
    <SectionCard id={id} title="Draft pool"
      titleAdornment={<InfoDot label="About the draft pool's numbers" text={[
        'Players: the league\'s list. "New" is a player the league named for the draft who has not played in the WPBL.',
        `2026 regular season. ERA is per 7 innings. Speeds in ${speedUnit(units)}, spin in rpm.`,
        'Exit velo and Max EV: 15 or more tracked balls in play. Fastball: 38 or more tracked fastballs. Max velo and Spin: 38 or more tracked pitches. Whiff%: 38 or more swings.',
        `Gray: an average from under ${THIN_PA} PA or ${THIN_IP} IP, listed last in a sort.`,
        'New players: every national-team event on the site, combined.',
      ]} />}
      action={<Typography sx={META}>{DRAFT_POOL_RETURNING.length} returning{added.length ? ` · ${added.length} new` : ''}</Typography>}>
      <Box ref={ref}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
        <FilterSelect ariaLabel="Position" value={position} active={position !== 'all'} fitChoice options={[...POSITION_FILTERS]}
          onChange={v => { onPosition(v); note('position', v) }} />
        <FilterSelect ariaLabel="2026 team" value={team} active={team !== 'all'} fitChoice
          options={[{ value: 'all', label: 'All 2026 teams', shown: 'All teams' }, ...DRAFT_ORDER_2027.map(t => ({ value: t, label: CLUB_CITIES[t] ?? t, shown: `2026: ${CLUB_CITIES[t] ?? t}` }))]}
          onChange={v => { onTeam(v); note('team', v) }} />
        {list && (
          <FilterSelect ariaLabel="Sort by" value={sortValue} active={sortValue !== 'league'} fitChoice
            onChange={v => {
              const col = v === NAME_COL.key ? NAME_COL : sortCols.find(c => c.key === v)
              setSort(col ? { key: col.key, asc: !!col.asc } : null)
              note('sort', v)
            }}
            options={[
              { value: 'league', label: 'League order', shown: 'Sort: League' },
              { value: NAME_COL.key, label: 'Name', shown: 'Sort: Name' },
              ...sortCols.map(c => ({ value: c.key, label: c.title, shown: `Sort: ${c.head}`, group: c.group })),
            ]} />
        )}
      </Box>

      {shown.length === 0 && <Typography sx={{ ...DETAIL, mt: 1.5 }}>No players</Typography>}
      {shown.map(g => (
        <Box key={g.kind}>
          <Typography component="h3" sx={GROUP}>
            {g.title}<Box component="span" sx={{ color: 'text.secondary', fontWeight: 600, ml: 0.75, ...(loading && g.kind === 'new' && { visibility: 'hidden' }) }}>{loading && g.kind === 'new' ? 0 : g.rows.length}</Box>
            {g.kind === 'new' && <Box component="span" sx={{ ...META, ml: 1 }}>National-team stats</Box>}
          </Typography>
          {list
            ? <PhoneRows kind={g.kind} rows={sortPool(g.rows, sort, POOL_COLS[g.kind])} {...row} />
            : <PoolTable kind={g.kind} layout={layout} rows={sortPool(g.rows, sort, POOL_COLS[g.kind])} sort={sort} onSort={press} {...row} />}
        </Box>
      ))}

      {/* The two 2026 players no team kept and the league's post left out, with its reasons: a reader
          looking for them would otherwise find no line at all. Not in the pool, so no filter finds them. */}
      {position === 'all' && team === 'all' && (
        <>
          <Typography component="h3" sx={GROUP}>{UNPLACED_LABELS['not-in-pool']}</Typography>
          <Box component="ul" sx={{ ...LIST, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, columnGap: 3 }}>
            {Object.entries(NOT_IN_POOL_2027).map(([id, reason]) => {
              const p = loading ? undefined : playerById.get(id)
              const href = p && wpblPlayerPath(p, players)
              return (
                <Box component="li" key={id} sx={{ ...WHO, py: 1 }}>
                  <Face id={id} player={p} />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    {p && href
                      ? <NameText name={p.name} component="span" sx={{ ...NAME, ...NAME_LINK, display: 'block' }} linkProps={linkTo(href, open(href))} />
                      : <Typography component="span" sx={{ ...NAME, display: 'block' }}><Skeleton width="50%" /></Typography>}
                    <Typography component="span" sx={{ ...DETAIL, display: 'block' }}>{`2026 ${club2026(id)} · ${reason}`}</Typography>
                  </Box>
                </Box>
              )
            })}
          </Box>
        </>
      )}
      <Box component="a" href={DRAFT_POOL_URL} target="_blank" rel="noopener noreferrer" sx={{ ...LINK, display: 'inline-block', mt: 1.5 }}>
        2027 Draft Pool: Returning Players
      </Box>
      </Box>
    </SectionCard>
  )
}

/** In the ring of the player's 2026 team, which the line under the name says in words. A new player
 *  with no photo is their initials, the same size as a face. */
function Face({ id, player }: { id: string; player: WpblPlayer | undefined }) {
  return player
    ? <PlayerPortrait name={player.name} teamId={club2026(id)} size={FACE} ring={club2026(id) ? undefined : NO_TEAM_RING} />
    : <Skeleton variant="circular" sx={{ width: chromePx(FACE), height: chromePx(FACE), flexShrink: 0 }} />
}

/** The face, the name with its pick once made, and the facts under it. */
function Who({ r, list, other, players, pickOf, storiesOf, open, loading }: RowProps & {
  r: PoolRow
  /** No position column beside it, so the position follows the name. */
  list?: boolean
  /** The other side of a two-way player's game, where the line has room for it. */
  other?: string | null
}) {
  const p = loading ? undefined : r.player
  const href = p && wpblPlayerPath(p, players)
  const pick = pickOf.get(r.id)
  const stories = storiesOf.get(r.id) ?? []
  const facts = p && [poolFacts(p), r.events, other].filter(Boolean).join(' · ')
  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, minWidth: 0 }}>
        <Box sx={{ minWidth: 0, flex: '0 1 auto', ...(!p && { width: '60%' }) }}>
          {p && href
            ? <NameText name={p.name} component="span" sx={{ ...NAME, ...NAME_LINK, display: 'block' }} linkProps={linkTo(href, open(href))} />
            : <Typography component="span" sx={{ ...NAME, display: 'block' }}><Skeleton /></Typography>}
        </Box>
        {list && r.pos && <Typography component="span" sx={{ ...META, flexShrink: 0 }}>{r.pos}</Typography>}
        {pick && (
          <Typography component="span" sx={{ ...META, color: 'text.primary', flexShrink: 0, ...(list && { ml: 'auto' }) }}>
            #{(pick.round - 1) * DRAFT_ORDER_2027.length + pick.pick} {pick.teamId}
          </Typography>
        )}
      </Box>
      <Typography component="span" sx={{ ...DETAIL, display: 'block' }}>
        {p ? facts : <Skeleton width="75%" />}
        {p?.pool?.source_url && (
          <>{facts && ' · '}<Box component="a" href={p.pool.source_url} target="_blank" rel="noopener noreferrer" sx={{ ...LINK, fontWeight: 400, color: 'inherit' }}>Announcement</Box></>
        )}
      </Typography>
      {/* WPBL NOW is read by its testers only until it launches, so nobody else's row grows. */}
      {p && stories.map(s => (
        <Box key={s.id} {...linkTo(`${NEWS_PAGE}/${s.slug}`, open(`${NEWS_PAGE}/${s.slug}`))} sx={{ ...LINK, display: 'block', width: 'fit-content', maxWidth: '100%' }}>{s.title}</Box>
      ))}
    </>
  )
}

/** A figure, or the dash that says there is none. The dash keeps the secondary ink so a row of them
 *  (a new player with no events) reads as empty rather than as data. */
function Figure({ col, r, loading }: { col: PoolCol; r: PoolRow; loading: boolean }) {
  const { units } = useUnits()
  if (loading) return <Skeleton sx={{ display: 'inline-block', width: '2em' }} />
  const v = col.value(r)
  return v == null ? <Box component="span" sx={{ color: 'text.secondary' }}>—</Box>
    : isThin(r, col) ? <Box component="span" sx={{ color: 'text.secondary' }}>{col.show(v, units)}</Box>
    : <>{col.show(v, units)}</>
}

/** Which way a column is sorted, or both ways, fainter, on one that could be: with no mark at all,
 *  nothing on a desktop said the headers could be pressed. */
function SortMark({ way }: { way: 'up' | 'down' | null }) {
  return (
    <Box component="svg" viewBox="0 0 8 12" sx={{ width: '0.5em', height: '0.75em', fill: way ? 'currentColor' : SORTABLE }}>
      {way !== 'down' && <path d="M4 0 8 5H0z" />}
      {way !== 'up' && <path d="M4 12 0 7h8z" />}
    </Box>
  )
}

function PoolTable({ kind, layout, rows, sort, onSort, ...row }: RowProps & {
  kind: TableKind; layout: PoolLayout; rows: readonly PoolRow[]; sort: PoolSort | null; onSort: (c: Pick<PoolCol, 'key' | 'asc'>) => void
}) {
  const cols = POOL_COLS[kind].filter(c => layout === 'wide' || !c.wide)
  const roomy = layout !== 'narrow'
  const head = (c: Pick<PoolCol, 'key' | 'asc'> & { head: string; title: string }, sx: object) => {
    const on = sort?.key === c.key
    return (
      <Box component="th" scope="col" key={c.key} aria-sort={on ? (sort.asc ? 'ascending' : 'descending') : undefined} sx={{ ...TH, ...sx }}>
        <Box component="button" type="button" title={c.title} onClick={() => onSort(c)} sx={{ ...HEAD_BUTTON, ...(on && { color: 'var(--wpbl-accent-fg)' }) }}>
          {c.head}
          {/* Hung in the gap beside the words, so a press moves no header: before a right-aligned
              one, whose far side is the next column's. */}
          <Box component="span" aria-hidden sx={{ position: 'absolute', top: 0, bottom: 0, display: 'flex', alignItems: 'center', ...(c.key === NAME_COL.key ? { left: '100%', pl: 0.5 } : { right: '100%', pr: 0.375 }) }}>
            <SortMark way={on ? (sort.asc ? 'up' : 'down') : null} />
          </Box>
        </Box>
      </Box>
    )
  }
  return (
    <Box sx={edgeRowsSx(CARD_PAD_X)}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <Box component="thead">
          <Box component="tr">
            {head({ ...NAME_COL, head: 'Player', title: 'Last name' }, { textAlign: 'left', width: layout === 'wide' ? '26rem' : roomy ? '24rem' : '15.5rem' })}
            <Box component="th" scope="col" sx={{ ...TH, textAlign: 'left', width: '3.9rem' }}>Pos</Box>
            {cols.map(c => head(c, {}))}
          </Box>
        </Box>
        <Box component="tbody">
          {rows.map((r, i) => (
            <Box component="tr" key={r.id} sx={rowStripe(i)}>
              <Box component="td" sx={{ ...TD, textAlign: 'left', whiteSpace: 'normal' }}>
                <Box sx={WHO}>
                  <Face id={r.id} player={row.loading ? undefined : r.player} />
                  <Box sx={{ minWidth: 0, flex: 1 }}><Who r={r} other={roomy && kind !== 'new' ? offSide(r, kind) : null} {...row} /></Box>
                </Box>
              </Box>
              <Box component="td" sx={{ ...TD, textAlign: 'left', color: 'text.secondary' }}>{r.pos || '—'}</Box>
              {cols.map(c => <Box component="td" key={c.key} sx={TD}><Figure col={c} r={r} loading={row.loading} /></Box>)}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  )
}

function PhoneRows({ kind, rows, ...row }: RowProps & { kind: TableKind; rows: readonly PoolRow[] }) {
  return (
    <Box component="ul" sx={LIST}>
      {rows.map(r => (
        <Box component="li" key={r.id} sx={{ ...WHO, alignItems: 'flex-start', gap: 1.25, py: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
          <Face id={r.id} player={row.loading ? undefined : r.player} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Who r={r} list {...row} />
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(3.5rem, 1fr))', mt: 0.25 }}>
              {phoneCols(kind, r).map(c => (
                <Typography component="span" key={c.key} sx={{ ...DETAIL, whiteSpace: 'nowrap' }}>
                  {c.head}{' '}
                  <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}><Figure col={c} r={r} loading={row.loading} /></Box>
                </Typography>
              ))}
            </Box>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

const LIST = { listStyle: 'none', m: 0, p: 0 } as const
const WHO = { display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 } as const
const GROUP = { fontSize: TYPE_SCALE.body, fontWeight: 700, mt: 2, mb: 0.5 } as const
const NAME = { fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.3 } as const
const NAME_LINK = { color: 'inherit', textDecoration: 'none', ...hoverOnly({ textDecoration: 'underline' }) } as const
const META = { fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' } as const
const DETAIL = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' } as const
const LINK = { fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.primary', textDecoration: 'underline', textUnderlineOffset: '2px' } as const
const TH = { fontSize: TYPE_SCALE.micro, fontWeight: 600, color: 'text.secondary', textAlign: 'right', whiteSpace: 'nowrap', py: 0.75, px: 0.75, borderBottom: 1, borderColor: 'divider' } as const
const TD = { fontSize: TYPE_SCALE.meta, fontWeight: 500, textAlign: 'right', whiteSpace: 'nowrap', py: 0.75, px: 0.75, verticalAlign: 'middle', fontVariantNumeric: 'tabular-nums' } as const
const HEAD_BUTTON = { all: 'unset', position: 'relative', cursor: 'pointer', borderRadius: 0.5, whiteSpace: 'nowrap', ...FOCUS_RING, ...hoverOnly({ color: 'text.primary' }) } as const
