import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { SheetTrigger, TriggerSelect } from '../../ui/SheetTrigger'
import { PillGroup } from '../ui'
import type { WpblTeam } from '../types'
import { parsePositionFilter, type PositionFilter, type PositionFilterDef } from '../../league/positionFilter'
import type { SeasonScope } from '../season'
import { SeasonMenu } from '../SeasonMenu'
import type { Col } from '../statColumns'
import { PageTabs } from '../../ui/PageTabs'
import { FilterChip, FilterSelect } from '../../ui/FilterChip'
import { TYPE_SCALE } from '../../ui/card'
import type { Side, Totals, Source, Mode, View, controlsOn } from './axes'
import { viewOptions, SIDES, BOARD_CONTROLS, SLICE_LABEL, boardKey, sideHint } from './axes'
import { boardTabOptions } from './boardTabs'
import { PINNED_CHROME, fullBleedStickySx, touchControlRow } from './layout'
import type { RosterControl } from './shared'

/** Which board, which side, and how to cut it: the board rows and the pinned control bar under them. */
export function ControlBar({ newBoards, activeBoard, selectBoard, isAnalysis, analysisBoards, source, isNarrow,
  stuckMarkRef, barRef, barStuck, mode, side, pickSide, hasViews, view, trackedOff = null, switchView, listView, setFullTable, canFilter, sheetOpen,
  setSheetOpen, activeCol, filtersSet, hasPostseason, controls, scope, setScope, teamId, teamChips, filterTeam,
  qualified, toggleQualified, pos, posChoices, filterPos, roster = null, multiSeason = false }: {
  newBoards?: ReadonlySet<string>
  activeBoard: string
  selectBoard: (k: string) => void
  isAnalysis: boolean
  analysisBoards: { key: Source; label: string }[]
  source: Source
  isNarrow: boolean
  stuckMarkRef: React.RefObject<HTMLDivElement | null>
  barRef: React.RefObject<HTMLDivElement | null>
  barStuck: boolean
  mode: Mode
  side: Side
  pickSide: (s: Side) => void
  hasViews: boolean
  view: View
  /** Why the Tracked view is off on this slice (axes.ts), or null. */
  trackedOff?: string | null
  switchView: (v: View) => void
  /** The phone's ranked list is showing rather than the table, and the setter for the reader's choice. */
  listView: boolean
  setFullTable: (on: boolean) => void
  canFilter: boolean
  sheetOpen: null | 'sort' | 'filter'
  setSheetOpen: (tab: null | 'sort' | 'filter') => void
  activeCol: Col<Totals>
  filtersSet: boolean
  hasPostseason: boolean
  /** What this board and side take (axes.ts, `BOARD_CONTROLS`). */
  controls: ReturnType<typeof controlsOn>
  /** The season slice, or a last-N cut (`last5`), as one control. */
  scope: SeasonScope | `last${number}`
  setScope: (s: string) => void
  teamId: string | null
  teamChips: WpblTeam[]
  filterTeam: (id: string | null) => void
  /** The position the players are narrowed to on this side, the side's choices, and the setter. */
  pos: PositionFilter | null
  posChoices: PositionFilterDef[]
  filterPos: (p: PositionFilter | null) => void
  /** The 2027 roster filter, null on a board or a season that does not offer it. */
  roster?: RosterControl | null
  qualified: boolean
  toggleQualified: () => void
  /** There is a second season, so the season menu draws (and can fold into the Filters sheet). */
  multiSeason?: boolean
}) {
  // [0] the side switch's padding, [1] the filters folding into the Filters sheet, [2] the season menu
  // folding into that sheet too: the order they give way in. Each control has ONE form (Dec 13, 2026,
  // docs/CONTROLS_PLAN.md). Until then seven slots turned chips into selects one at a time as the row
  // filled, so at 1440 the slice was three chips on Teams and a select on Players, and the fold order
  // was reworked five times in a month as each new control joined the row.
  const { rowRef, slotRef, fits } = useRowFit(3, !isNarrow)
  const sidePill = (dense: boolean, fill = false) => (
    <PillGroup
      options={SIDES.map(o => !controls.sides.includes(o.value) ? { ...o, disabled: true, hint: sideHint(o.value) } : o)}
      value={side}
      onChange={v => pickSide(v as Side)}
      dense={dense}
      fill={fill}
    />
  )
  const recentOk = controls.recent
  // A last-N cut is a cut of the regular season, so the slice reads Regular season under it.
  const recent = scope.startsWith('last') ? scope : null
  const seasonSlice = recent ? 'regular' : scope
  const recentOptions = [{ value: 'last5', label: 'Last 5 games' }, { value: 'last10', label: 'Last 10 games' }]
  // Drawn wherever the board can take a cut, so the Players and Leaders rows do not lose a control
  // between a side that takes the cut and one that does not; the playoffs once there are playoffs.
  // Where the slice is fixed (a board, or Overall), the same place holds a label of what it counts.
  const drawSlice = hasPostseason || BOARD_CONTROLS[boardKey(source, mode)].recent
  const fixedSlice = controls.slice === 'pick' ? null : SLICE_LABEL[controls.slice]
  const shownScopes = SCOPES.filter(([k]) => hasPostseason || k === 'regular')
  // ALWAYS ONE SELECT. Regular season, the last-N cuts of it where the board takes them, then
  // Playoffs and Both. "Both" rather than "All": the team select beside it opens on "All teams".
  const sliceSelect = (
    <FilterSelect
      value={recentOk && recent ? recent : seasonSlice}
      options={[shownScopes[0], ...(recentOk ? recentOptions.map(o => [o.value, o.label] as const) : []), ...shownScopes.slice(1)]
        .map(([value, label]) => ({ value, label }))}
      onChange={v => setScope(v)}
      active={recent != null || seasonSlice !== 'regular'}
      ariaLabel="Season slice"
      fitChoice
    />
  )
  /* ROW ONE: WHICH BOARD. One row of underline tabs, because that is what they are: tapping one
      replaces the screen. Players and Teams are boards rather than a Season/Players+Teams pair:
      "Season" means nothing on a section where every number is this season. Scrolls sideways rather
      than wrapping. */
  const boardTabs = (
    <PageTabs options={boardTabOptions(newBoards)} value={activeBoard} onChange={selectBoard} />
  )
  // Analysis's own boards, under the row that opened them, and only there.
  const analysisTabs = isAnalysis ? (
    <PageTabs sub options={analysisBoards.map(b => ({ value: b.key, label: b.label }))} value={source}
      onChange={k => selectBoard(k)} />
  ) : null

  // THE PHONE: WHAT THE BOARD SHOWS, ABOVE IT. The view (Standard, Advanced and the rest) was a pill
  // row at the board's FOOT until Dec 13, 2026, under the table it changed, scrolling sideways with
  // Tracked cut off at 390px, beside a "Full table / Ranked list" button that was the same kind of
  // choice drawn a third way. Both are one select now, in the pinned row with the sort and the
  // filters, where a reader changing what the board shows is already looking. The ranked list is its
  // first choice: it ranks by any column, so the column sets only mean something in the table.
  // The foot gave up a row of the same height, so the capped table keeps its rows.
  const phoneView = isNarrow && source === 'season' && (
    <TriggerSelect
      ariaLabel="View"
      value={listView ? 'list' : hasViews ? view : 'table'}
      options={[
        { value: 'list', label: 'Ranked list' },
        ...(hasViews
          ? viewOptions(side, mode, trackedOff).map(o => ({ ...o, group: 'Table' }))
          : [{ value: 'table', label: 'Table' }]),
      ]}
      onChange={v => {
        setFullTable(v !== 'list')
        if (v !== 'list' && v !== 'table') switchView(v as View)
      }}
    />
  )
  // The sort and the filters are two pills, each opening its own sheet. They were one
  // pill reading "Sort OPS" until Dec 13, 2026, with the team, the position and the qualifying bar a
  // tab inside it, and a dot the only sign they existed. NO SORT ON LEADERS, BESTS OR FIND: each of
  // their boards ranks by its own stat and says so in its own title.
  const phoneSort = isNarrow && source === 'season' && (
    <SheetTrigger lead="Sort" label={activeCol.label} set={false} open={sheetOpen === 'sort'}
      onOpen={() => setSheetOpen('sort')} ariaLabel={`Sort ${activeCol.label}`} />
  )
  const phoneFilters = isNarrow && canFilter && source !== 'find' && (
    <SheetTrigger label="Filters" set={filtersSet} open={sheetOpen === 'filter'}
      onOpen={() => setSheetOpen('filter')} ariaLabel={`Filters${filtersSet ? ', on' : ''}`} />
  )
  const phoneFixed = isNarrow && !phoneFilters && drawSlice && fixedSlice && (
    <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', whiteSpace: 'nowrap' }}>
      {fixedSlice}
    </Typography>
  )
  const phoneRow = phoneView || phoneSort || phoneFilters || phoneFixed

  return (
    <>
      {/* ON A PHONE THE BOARD PICKER SCROLLS AWAY, and that is what pays for the table below it.
          WHICH BOARD is a decision you make once and then read; the side, the view, the sort and the
          filters are what you reach for while reading, so those are what the bar keeps. Everything
          the bar pins is height the board underneath has to clear, because the board is pinned to
          the bar's bottom edge and has to fit between there and the footer. Desktop keeps the tabs
          in the bar. */}
      {isNarrow && <Box sx={{ ...fullBleedStickySx, pt: 1 }}>{boardTabs}{analysisTabs}</Box>}
      {/* Where the bar sits when nothing is pinning it. Zero height, no paint; see the barStuck
          effect for what reads it. */}
      <Box ref={stuckMarkRef} aria-hidden sx={{ height: 0 }} />
      {/* The control bar, pinned, so a long table never scrolls every control off the top. It
          offsets by PINNED_CHROME, whose note explains both terms. Above the table's own sticky
          header, which pins inside the scroll box below it. */}
      <Box ref={barRef} sx={{
        position: 'sticky',
        top: PINNED_CHROME,
        zIndex: 6,
        bgcolor: 'background.default',
        // Tighter on a phone, where every pixel of this pinned bar comes off the capped board below.
        pt: { xs: 0.5, sm: 1 },
        transition: 'box-shadow 0.2s',
        // An EDGE once it is holding something under it, and NOTHING before that: without one, rows
        // slide up and vanish into an unexplained band of page color. BOTTOM EDGE ONLY, which is what
        // the negative spread buys: a plain blur on a full-bleed bar hangs a shadow strip down each
        // side of the page.
        boxShadow: barStuck ? '0 6px 6px -6px rgba(0,0,0,0.14)' : 'none',
        // Four pixels of the same paint above the top edge, for the seam with the bar above. Two
        // sticky bars meeting at a shared offset agree only to within a rounding error, and a
        // rounding error is a device pixel of the page showing between them.
        '&::before': {
          content: '""', position: 'absolute', left: 0, right: 0, top: -4, height: 4,
          bgcolor: 'background.default', pointerEvents: 'none',
        },
        ...fullBleedStickySx,
      }}>
      {!isNarrow && boardTabs}
      {!isNarrow && analysisTabs}

      {/* THE PHONE'S TWO ROWS. The side of the game first, full width, four equal targets; then
          what the board shows and how it is cut. Not on Find, whose side and filters are pieces of
          its question card, and a row with nothing in it is not drawn. Wraps rather than scrolls
          when Large text outgrows a narrow phone: a sideways scroller would clip the focus ring, and
          the board pins to the bar's measured bottom, so a taller bar costs a row, not the headers. */}
      {isNarrow && (controls.switchInBar || phoneRow) && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pb: 1 }}>
          {controls.switchInBar && <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 34 }}>{sidePill(false, true)}</Box>}
          {phoneRow && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minHeight: 34 }}>
              {phoneView}{phoneSort}{phoneFilters}{phoneFixed}
            </Box>
          )}
        </Box>
      )}

      {/* THE DESKTOP'S ROW: HOW TO CUT IT. The side of the game first, at the bleed's left edge, the
          same place on every board, so "where is Hitting / Pitching" has one answer. Then the year and
          the slice, then the filters at the right edge. The view is not here: it is on the table it
          changes (ViewTabs), which also took the widest control out of this row.
          data-one-row: the layout sweep fails any width at or above the number where this row's
          children stop sharing one line. */}
      {!isNarrow && (
      <Box ref={rowRef} data-one-row="960" sx={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, rowGap: 1, pb: 1.5,
        ...touchControlRow('minHeight'),
      }}>
        {/* Not on Find, whose side switch is in its question card, nor drawn on Umpires, which has no
            side: a pitch an umpire calls is both at once. The box stays, so the row keeps its height. */}
        <Box sx={{ flexShrink: 0, display: controls.sideSwitch === 'board' ? 'none' : 'flex', alignItems: 'center' }}>
          {controls.switchInBar && <Box ref={slotRef(0)} sx={{ display: 'flex' }}>{sidePill(!fits[0])}</Box>}
        </Box>

        {/* THE YEAR, on every board, since every board sums one, before the slice because it is the
            wider cut. Not drawn until there is a second year. The last to give way (slot 2), and only
            where the Filters pill is drawn, whose sheet lists the seasons too. Folded, the box is
            `display: contents` and holds nothing, so it adds no gap to the row. */}
        {controls.filters && multiSeason ? (
          <Box ref={slotRef(2)} sx={{ display: fits[2] ? 'flex' : 'contents', alignItems: 'center', flexShrink: 0 }}>
            {fits[2] && <SeasonMenu all={controls.allSeasons} sx={{ flexShrink: 0, alignItems: 'center' }} />}
          </Box>
        ) : <SeasonMenu all={controls.allSeasons} sx={{ flexShrink: 0, alignItems: 'center' }} />}
        {/* A FIXED SLICE IS A LABEL, in the slot the select takes elsewhere: a control that does
            nothing on six boards, and said the wrong slice on Umpires, until Dec 7, 2026. */}
        {drawSlice && fixedSlice && (
          <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {fixedSlice}
          </Typography>
        )}
        {drawSlice && !fixedSlice && <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>{sliceSelect}</Box>}

        {/* The filters themselves, no sheet in the way, until they do not fit. Then, as one step
            (slot 1), they fold into the Filters pill and its sheet, the phone's. */}
        {controls.filters && !fits[1] && (
          <Box ref={slotRef(1)} sx={{ ml: 'auto', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <SheetTrigger label="Filters" set={filtersSet} open={sheetOpen != null}
              onOpen={() => setSheetOpen('filter')} ariaLabel={`Filters${filtersSet ? ', on' : ''}`} />
          </Box>
        )}
        {controls.filters && fits[1] && (
          <Box ref={slotRef(1)} sx={{ ml: 'auto', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75 }}>
            {/* SELECTS, never chips: a row whose controls change form as it fills changes form between
                boards too. Named by the plural ("Catchers"), as the search's rows name a position. */}
            <FilterSelect
              value={teamId ?? ''}
              options={[{ value: '', label: 'All teams' }, ...teamChips.map(t => ({ value: t.id, label: t.abbr }))]}
              onChange={v => filterTeam(v || null)}
              active={teamId !== null}
              ariaLabel="Team"
            />
            <FilterSelect
              value={pos ?? ''}
              options={[{ value: '', label: 'All positions' }, ...posChoices.map(d => ({ value: d.key, label: d.label }))]}
              onChange={v => filterPos(parsePositionFilter(v))}
              active={pos !== null}
              ariaLabel="Position"
            />
            {/* After Position, as in the sheet: who is listed, cut by next season's rosters. */}
            {roster && (
              <FilterSelect
                value={roster.value}
                options={roster.choices}
                onChange={roster.onChange}
                active={roster.value !== ''}
                ariaLabel="2027 roster"
                fitChoice
              />
            )}
            {controls.qualified && (
              <>
                <Box sx={{ width: '1px', alignSelf: 'stretch', bgcolor: 'divider', mx: 0.25, flexShrink: 0 }} />
                <FilterChip active={qualified} onClick={() => toggleQualified()}>{qualified ? '✓ Qualified' : 'Qualified'}</FilterChip>
              </>
            )}
          </Box>
        )}
      </Box>
      )}
      </Box>
    </>
  )
}

const SCOPES = [['regular', 'Regular season'], ['postseason', 'Playoffs'], ['all', 'Both']] as const

/**
 * Which of the row's controls are drawn full (`fits[i]` true) and which in their compact form, so
 * the row stays one line. Index order is the order they give way in, and the reverse of the order
 * they come back. One form of each is drawn at a time (two would put every control on the page twice),
 * so each form's width is remembered from the last time it was drawn, and each pass moves one step:
 * collapse the next control while the row overflows, bring the last one back when its remembered
 * width fits. Every pass is a layout effect, so the reader only sees where it settles. Re-measured
 * on every render (a side switch adds or drops Qualified) and on any resize of the row or its
 * parts (the window, the reader's text size, a font arriving). A remembered width that has gone
 * stale costs one more pass, never a loop: drawn, it is measured again and remembered right.
 */
/** Room a row keeps free before it counts as fitting; see `measure` in useRowFit. Small, because
 *  every pixel of it is a width at which the filters fold into their pill though they would fit. */
const ROW_MARGIN_PX = 12

function useRowFit(count: number, enabled: boolean) {
  // State rather than a ref, so the observer below follows the row if it is ever remounted rather
  // than staying on a detached one that never hears the window resize again.
  const [row, rowRef] = useState<HTMLDivElement | null>(null)
  const slots = useRef<(HTMLDivElement | null)[]>(Array.from({ length: count }, () => null))
  const widths = useRef(Array.from({ length: count }, () => ({ full: NaN, compact: NaN })))
  const [fits, setFits] = useState<boolean[]>(() => Array.from({ length: count }, () => true))
  const measure = useCallback(() => {
    if (!row) return
    const width = (el: Element) => el.getBoundingClientRect().width
    setFits(prev => {
      prev.forEach((full, i) => {
        const slot = slots.current[i]
        if (slot) widths.current[i][full ? 'full' : 'compact'] = width(slot)
      })
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0
      const shown = ([...row.children] as HTMLElement[]).filter(k => k.offsetWidth > 0)
      const used = shown.reduce((s, k) => s + width(k), 0) + gap * Math.max(0, shown.length - 1)
      // Half a pixel of slack for sub-pixel widths that sum a hair over the row they fit in, less a
      // margin: the controls are still growing for a moment as the board's data lands (the filters'
      // labels), and a row that fits by four pixels at the measure wraps a frame later, before the
      // next one. "All seasons" at 1440 sat exactly there: 1,259 of 1,261, then a wrap (Nov 21, 2026).
      // Only on a row that has been laid out: one with no width (a test's DOM) would have less than
      // no room and fold every control away.
      const rowW = width(row)
      const room = rowW + 0.5 - (rowW > 0 ? ROW_MARGIN_PX : 0)
      const drawn = (i: number) => slots.current[i] != null
      // WRAPPED IS NOT FITTING, whatever the widths add up to: a control that may shrink (`minWidth:
      // 0`) sums to less than the row while the browser has already put it on a second line. CI's
      // layout sweep caught exactly that on Players with "All seasons" in the row (Nov 21, 2026).
      const boxes = shown.map(k => k.getBoundingClientRect())
      const wrapped = boxes.some(a => boxes.some(b => b.top >= a.bottom - 1))
      if (used > room || wrapped) {
        const i = prev.findIndex((full, j) => full && drawn(j))
        if (i < 0) return prev
        // Remember the room it did not fit in, so the widths alone cannot bring it straight back
        // and flip the row between the two every render.
        if (wrapped) widths.current[i].full = Math.max(widths.current[i].full || 0, room - used + width(slots.current[i]!) + 1)
        return prev.map((v, j) => (j === i ? false : v))
      }
      for (let i = prev.length - 1; i >= 0; i--) {
        if (prev[i] || !drawn(i)) continue
        const { full, compact } = widths.current[i]
        // A full width never seen is tried once; drawn, it is measured and remembered.
        return Number.isNaN(full) || used - compact + full <= room ? prev.map((v, j) => (j === i ? true : v)) : prev
      }
      return prev
    })
  }, [row])
  // No dependency list on purpose: every render can change what is on the row.
  useLayoutEffect(() => { if (enabled) measure() })
  // EVERY CHILD, INCLUDING ONE ADDED LATER. The season menu draws nothing until the schedule says
  // there is a second year, and it renders on its own context, not through this bar: a child that
  // arrived after the observer was set up was never watched, so its width never asked for a measure.
  useLayoutEffect(() => {
    if (!enabled || !row || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    const watch = () => { ro.observe(row); for (const k of row.children) ro.observe(k) }
    watch()
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { watch(); measure() })
    mo?.observe(row, { childList: true })
    return () => { ro.disconnect(); mo?.disconnect() }
  }, [enabled, row, measure])
  const slotRef = useCallback((i: number) => (el: HTMLDivElement | null) => { slots.current[i] = el }, [])
  return { rowRef, slotRef, fits }
}
