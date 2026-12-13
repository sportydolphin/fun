import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { SheetTrigger } from '../../ui/SheetTrigger'
import {
  TeamBadge, PillGroup } from '../ui'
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
import { PINNED_CHROME, fullBleedStickySx } from './layout'
import type { RosterControl } from './shared'

/** Which board, which side, and how to cut it: the board rows and the pinned control bar under them. */
export function ControlBar({ newBoards, activeBoard, selectBoard, isAnalysis, analysisBoards, source, isNarrow,
  stuckMarkRef, barRef, barStuck, mode, side, pickSide, hasViews, view, trackedOff = null, switchView, canFilter, sheetOpen,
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
  // [0] the team chips, [1] the season slice, [2] the side switch's padding, [3] the view switch's
  // padding, [4] the view switch becoming a select, [5] the desktop filters folding into the Filters
  // sheet, [6] the season menu folding into that sheet too: the order they give way in.
  const { rowRef, slotRef, fits } = useRowFit(7, !isNarrow)
  const sidePill = (dense: boolean) => (
    <PillGroup
      options={SIDES.map(o => !controls.sides.includes(o.value) ? { ...o, disabled: true, hint: sideHint(o.value) } : o)}
      value={side}
      onChange={v => pickSide(v as Side)}
      dense={dense}
    />
  )
  const recentOk = controls.recent
  // A last-N cut is a cut of the regular season, so the season chips read Regular season under it.
  const recent = scope.startsWith('last') ? scope : null
  const seasonSlice = recent ? 'regular' : scope
  // THE LAST-N CUT IS THE REGULAR SEASON CHIP'S MENU, where the board takes one: a cut of the regular
  // season, and the same width as the chip it replaces. Two more chips, or a select of its own, made
  // the Players row too wide at 1440, and it folded the slice, the teams and then every filter.
  const recentOptions = [{ value: 'last5', label: 'Last 5 games' }, { value: 'last10', label: 'Last 10 games' }]
  const regularMenu = (
    <FilterSelect
      value={recent ?? 'regular'}
      // Closed, "Season" beside Playoffs and Both, which is what it is there and the room the menu's
      // caret needs; "Regular season" in the list, and closed when there are no playoffs beside it.
      options={[{ value: 'regular', label: 'Regular season', shown: hasPostseason ? 'Season' : undefined }, ...recentOptions]}
      onChange={v => setScope(v)}
      active={seasonSlice === 'regular'}
      ariaLabel="Regular season games"
      fitChoice
    />
  )
  // Drawn wherever the board can take a cut, so the Players and Leaders rows do not lose a control
  // between a side that takes the cut and one that does not; the playoff chips once there are playoffs.
  // Where the slice is fixed (a board, or Overall), the same place holds a label of what it counts.
  const drawSlice = hasPostseason || BOARD_CONTROLS[boardKey(source, mode)].recent
  const fixedSlice = controls.slice === 'pick' ? null : SLICE_LABEL[controls.slice]
  // The phone's one pill for the sort and the filters, where the bar carries it (Find's is in its card).
  const phoneTrigger = isNarrow && (source === 'season' || (canFilter && source !== 'find'))
  const shownScopes = SCOPES.filter(([k]) => hasPostseason || k === 'regular')
  /* ROW ONE: WHICH BOARD. One row of underline tabs, because that is what they are:
      tapping one replaces the screen. Drawn differently from the team filter and the
      qualified toggle on purpose, so a different page and a filter on this one never
      look alike, and placed above the side of the ball, which applies to all of them.
      The hierarchy is board, then side, then filters.

      Players and Teams are boards here rather than a Season/Players+Teams pair: "Season"
      means nothing on a section where every number is this season, and splitting it
      into the two things it actually ranks says that outright.

      Scrolls sideways rather than wrapping when Tracked is showing. SwipeableViews hands
      the gesture back at the edges, so an extra flick still pages to the next tab. */
   //
   // NOT PINNED ON A PHONE, which is where it is rendered from rather than what it looks
   // like. See where this is placed below.
  const boardTabs = (
    <PageTabs options={boardTabOptions(newBoards)} value={activeBoard} onChange={selectBoard} />
  )
  // Analysis's own boards, under the row that opened them, and only there.
  const analysisTabs = isAnalysis ? (
    <PageTabs sub options={analysisBoards.map(b => ({ value: b.key, label: b.label }))} value={source}
      onChange={k => selectBoard(k)} />
  ) : null

  return (
    <>
      {/* The control bar, pinned, so a long table never scrolls every control off the top. It
          offsets by PINNED_CHROME, whose note explains both terms. Above the table's own
          sticky header, which pins inside the scroll box below it. */}
      {/* Where the bar sits when nothing is pinning it. Zero height, no paint; see the
          barStuck effect for what reads it. */}
      {/* ON A PHONE THE BOARD PICKER SCROLLS AWAY, and that is what pays for the table below it.
          WHICH BOARD is a decision you make once and then read; SORT and FILTERS are what you
          reach for while reading, so those are what the bar keeps. Everything the bar pins is
          height the board underneath has to clear, because the board is pinned to the bar's
          bottom edge and has to fit between there and the footer: the tabs are about half the
          bar, and pinning them would cost a row of stats on every phone at every scroll
          position. Desktop keeps them in the bar, where the whole thing is one row. */}
      {isNarrow && <Box sx={{ ...fullBleedStickySx, pt: 1 }}>{boardTabs}{analysisTabs}</Box>}
      <Box ref={stuckMarkRef} aria-hidden sx={{ height: 0 }} />
      <Box ref={barRef} sx={{
        position: 'sticky',
        top: PINNED_CHROME,
        zIndex: 6,
        bgcolor: 'background.default',
        // Tighter on a phone, where every pixel of this pinned bar comes off the capped board below.
        pt: { xs: 0.5, sm: 1 },
        transition: 'box-shadow 0.2s',
        // An EDGE once it is holding something under it, and NOTHING before that. Without any
        // edge, rows slide up and vanish into an unexplained band of page color below the
        // pills, which reads as the table being eaten rather than as a bar it is passing
        // behind. A shadow, not a hairline: a rule would sit directly under the Hitting/Pitching
        // pills and, on boards that lead with prose, across the page above the first sentence,
        // with the board tabs already drawing one rule nearby.
        //
        // BOTTOM EDGE ONLY, which is what the negative spread buys. A plain `0 4px 12px` blurs
        // 12px in every direction with no offset to pull it down, so on a full-bleed bar those
        // 12px hang off the LEFT and RIGHT of the header as two vertical shadow strips down the
        // sides of the page. Spread equal to the negative of the blur cancels the horizontal
        // reach exactly (side extent = blur + spread = 0) while the y offset still drops a soft
        // edge below, which is the only side content actually passes under.
        boxShadow: barStuck ? '0 6px 6px -6px rgba(0,0,0,0.14)' : 'none',
        // Four pixels of the same paint above the top edge, for the seam with the bar above.
        // Two sticky bars meeting at a shared offset agree only to within a rounding error,
        // and a rounding error is a device pixel of the page showing between them. Same
        // reasoning as the frozen columns' seam cover: put something there so whatever the
        // device rounds to lands on paint rather than on a stats row.
        //
        // It lands on the nav's bottom 4px, which includes the hairline the nav draws when it
        // pins, and covering that is the intent as much as the seam is: with a second bar
        // directly beneath it, a rule across the middle of the chrome and none at the bottom
        // is the wrong way round. The stack now shows one edge, and it is the one content
        // actually passes under.
        '&::before': {
          content: '""', position: 'absolute', left: 0, right: 0, top: -4, height: 4,
          bgcolor: 'background.default', pointerEvents: 'none',
        },
        ...fullBleedStickySx,
      }}>
      {!isNarrow && boardTabs}
      {!isNarrow && analysisTabs}

      {/* ROW TWO: HOW TO CUT IT. Side of the game on the left in a segmented pill, which is a
          third visual language on purpose: underline tabs are pages, this is a switch that applies
          to whichever page you are on, and chips are filters. The row keeps its height on every
          board (the right-hand controls just empty out), so the bar does not grow and shrink under
          a sticky header as you move between boards.

          THE SWITCH IS IN ONE PLACE ON EVERY BOARD: first, at the bleed's left edge, under the first
          board tab. It used to follow each board's own column, which at 1440 sent it 300px to the
          right on Bests and back again on Players, so "where is Hitting/Pitching" had a different
          answer per board; a control the reader reaches for on every board has to be where their
          hand already is. The boards keep their own columns underneath. */}
      {/* data-one-row: the layout sweep fails any width at or above the number where this row's
          children stop sharing one line. See useClubChipsFit for what gives way first. */}
      {/* NOT ON A PHONE WHERE IT WOULD HOLD NOTHING: Find, whose side switch and Filters trigger are
          both in its Question card there (StatsView's findFilters), and a board with no side and no
          filters, where the row was an empty band above the table. */}
      <Box ref={rowRef} data-one-row="960" sx={{
        display: isNarrow && !controls.switchInBar && !phoneTrigger ? 'none' : 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, rowGap: 1, pb: { xs: 1, sm: 1.5 },
      }}>
        {/* Two things, both about the switch staying put as the reader moves between boards on
            a phone.

            HEIGHT. The pill on the right is 34px high against this switch's 28.7, so without a
            reserve the row stands 34 on the boards that have one and 28.7 elsewhere, and moving
            between them nudges the switch and the board under it by five pixels, under a bar that
            is otherwise pinned still. The reserve is HERE rather than on the row: the row carries
            its own bottom padding, so a min-height on it would have to know that padding.

            WIDTH. It sits next to a pill that refuses to shrink, so on a narrow phone the flex
            algorithm would take any overflow out of this one, and the switch would come out
            narrower on some boards than others. Wrapping is the better failure. */}
        <Box sx={{
          flexShrink: 0, display: controls.sideSwitch === 'board' ? 'none' : 'flex', alignItems: 'center', position: 'relative',
          minHeight: isNarrow ? 34 : undefined,
        }}>
          {/* Four sides at full padding are 273px, and beside the 90px Sort pill that is more than a
              375px phone's 351px row, so from Overall's arrival the pill wrapped onto a row of its
              own on Players and Teams: a taller bar pinned over the board, and the board jumping a
              row on every move between Leaders and Players. Dense on a phone, and on a desktop as
              the last thing to give way once both selects have (useRowFit). */}
          {/* Not on Find: a tool's first choice belongs in its form, so Find draws its own
              Hitting / Pitching / Fielding in the Question card, without an Overall it cannot answer. */}
          {/* Nor on Umpires, which has no side: a pitch an umpire calls is both at once. The box stays,
              so the row keeps its height. */}
          {!controls.switchInBar ? null : isNarrow ? sidePill(true) : <Box ref={slotRef(2)} sx={{ display: 'flex' }}>{sidePill(!fits[2])}</Box>}
        </Box>
        {/* Desktop only. A phone's ranked list shows one stat, so there is nothing to switch; its
            full table carries the same switch in the footer, where the bar has no room left. */}
        {source === 'season' && !isNarrow && hasViews && (
          /* Dense once both selects and the side switch have given way (slot 3). */
          /* THEN A SELECT (slot 4), BEFORE THE FILTERS FOLD. It was the very last step from Dec 5,
              2026, when Pitching's four views, dense, beside a folded season menu, came to 882px of
              controls in the 873 a 960 row keeps free. With Tracked a sixth view (Dec 12, 2026) the
              pills alone pushed Team and Qualified into the Filters sheet at 1440, the widest desktop,
              and the CI behavior sweep could not find them. Those filters are pressed far more than a
              view is switched, and the views are a choice of one, which a select says as well as a pill. */
          <Box ref={slotRef(4)} sx={{ flexShrink: 0, display: 'flex', alignItems: 'center' }}>
            {fits[4] ? (
              <Box ref={slotRef(3)} sx={{ display: 'flex', alignItems: 'center' }}>
                <PillGroup options={viewOptions(side, mode, trackedOff)} value={view} onChange={v => switchView(v as View)} dense={!fits[3]} />
              </Box>
            ) : (
              <FilterSelect value={view} options={viewOptions(side, mode, trackedOff)} onChange={v => switchView(v as View)}
                active={view !== 'standard'} ariaLabel="View" />
            )}
          </Box>
        )}

        {/* PHONES: ONE PILL, for the sort and the filters together, in one sheet with a tab for
            each. Two pills beside a three-way switch came to 382px in a 351px row, and the switch
            was the one thing that could not give. The pill says what the board is ranked by, which
            is what a reader checks most; the dot says some filter is off its default, so a filter
            can never be silently on. Desktop keeps the chips inline, where there is room for the
            whole filter set at once and the column headers already sort.

            NO SORT ON LEADERS, BESTS OR FIND. Each of their boards ranks by its own stat and says
            so in its own title, so there is no column to choose there. */}
        {phoneTrigger && (
          <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <SheetTrigger
              lead={source === 'season' ? 'Sort' : undefined}
              label={source === 'season' ? activeCol.label : 'Filters'}
              set={filtersSet} open={sheetOpen != null}
              onOpen={() => setSheetOpen(source === 'season' ? 'sort' : 'filter')}
              ariaLabel={source === 'season' ? `Sort ${activeCol.label}${filtersSet ? ', filters on' : ''}` : `Filters${filtersSet ? ', on' : ''}`}
            />
          </Box>
        )}

        {/* WHICH SEASON. Chips rather than a third segmented pill, because it is a filter on
            the data and not a switch between two views of it, and because it has three
            options where the side switch has two.

            ONLY WHERE IT DOES SOMETHING, and only once a postseason game has actually
            finished. Every board whose slice is 'pick' in BOARD_CONTROLS filters what it counts
            through `scopedLines` or the same rule; the rest (Run value, Draft, and Overall
            anywhere) count one fixed slice, and the bar names it instead of offering chips that
            would silently do nothing.

            IT MATTERS MOST ON BESTS, which is the one board where the two slices are separate
            books rather than one number counted over more games: a postseason record is its
            own record, and folding it into the regular season's would quietly overwrite a
            league record with a playoff one. */}
        {/* DESKTOP ONLY. On a phone these three would wrap onto a row of their own and take that
            height from the table, which is capped so its column headers cannot be carried up
            behind the bar. They are in the Filters sheet there, which is what they are. */}
        {/* THE YEAR, on every board, since every board sums one: before the season slice, because it
            is the wider cut of the two. Not drawn at all until there is a second year to pick. */}
        {/* THE VERY LAST TO GIVE WAY (slot 6), and only where the Filters pill is drawn, whose sheet
            lists the seasons too: at 960 on Players, "All seasons" took the row to about 920px of
            controls in 900 with every other slot already compact (Nov 21, 2026). Its compact form is
            an empty box, so the row can measure the room to bring it back. */}
        {/* Folded, the box is `display: contents` and holds nothing, so it is no flex item and adds no
            gap: an empty item would take the row's 8px gap and nudge every control after it. */}
        {!isNarrow && (controls.filters && multiSeason ? (
          <Box ref={slotRef(6)} sx={{ display: fits[6] ? 'flex' : 'contents', alignItems: 'center', flexShrink: 0 }}>
            {fits[6] && <SeasonMenu all={controls.allSeasons} sx={{ flexShrink: 0, alignItems: 'center' }} />}
          </Box>
        ) : <SeasonMenu all={controls.allSeasons} sx={{ flexShrink: 0, alignItems: 'center' }} />)}
        {/* A FIXED SLICE IS A LABEL, in the slot the chips take elsewhere. From Nov 7, 2026 to Dec 7
            the chips were drawn disabled there, so the row would not reflow between boards: six
            boards showed three controls that did nothing, and the lit one was wrong on Umpires. The
            filters after it sit at the row's right edge, so the narrower label moves nothing else. */}
        {drawSlice && !isNarrow && fixedSlice && (
          <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {fixedSlice}
          </Typography>
        )}
        {/* A select when the row is short of room, after the teams have already given way. */}
        {drawSlice && !isNarrow && !fixedSlice && (
          <Box ref={slotRef(1)} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
            {fits[1] ? shownScopes.map(([k, label]) => k === 'regular' && recentOk ? <Box key={k} sx={{ display: 'contents' }}>{regularMenu}</Box> : (
              /* "Both" rather than "All", which is what this option is: the team filter sitting
                  immediately to its right already has an "All" chip, and two chips reading All
                  side by side in one row is a coin toss about which one a tap changes. */
              <Chip key={k} active={seasonSlice === k} onClick={() => setScope(k)}>
                {label}
              </Chip>
            )) : (
              <FilterSelect
                value={recentOk && recent ? recent : seasonSlice}
                options={[shownScopes[0], ...(recentOk ? recentOptions.map(o => [o.value, o.label] as const) : []), ...shownScopes.slice(1)]
                  .map(([value, label]) => ({ value, label }))}
                onChange={v => setScope(v)}
                active={seasonSlice !== 'regular'}
                ariaLabel="Season slice"
              />
            )}
          </Box>
        )}

        {/* Desktop: the filters themselves, no sheet in the way, until even their selects do not
            fit. Then, next to last (slot 5), they fold into the phone's Filters
            pill and sheet. The Position menu took the row at 960 to 1031px of controls in 900px
            with every other slot already compact, and the filters wrapped onto a second line
            under the pinned bar (Nov 12, 2026). */}
        {controls.filters && !isNarrow && !fits[5] && (
          <Box ref={slotRef(5)} sx={{ ml: 'auto', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <SheetTrigger label="Filters" set={filtersSet} open={sheetOpen != null}
              onOpen={() => setSheetOpen('filter')} ariaLabel={`Filters${filtersSet ? ', on' : ''}`} />
          </Box>
        )}
        {controls.filters && !isNarrow && fits[5] && (
          <Box ref={slotRef(5)} sx={{ ml: 'auto', minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75 }}>
            {/* CHIPS WHEN THEY FIT, A SELECT WHEN THEY DO NOT, decided by measuring the row. This
                was a CSS breakpoint (chips from `lg`), sized to the row as it stood; then Overall
                added a fourth side and the row came to 1315px in a 1260px column, and the teams
                wrapped onto a second line at every desktop width (Nov 9, 2026). Any fixed width is
                wrong the next time a control joins the row, so the row is measured instead, in
                layout effects, before anything paints (useRowFit). */}
            <Box ref={slotRef(0)} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              {fits[0] ? <>
                <Chip active={teamId === null} onClick={() => filterTeam(null)}>All</Chip>
                {teamChips.map(t => (
                  <Chip key={t.id} active={teamId === t.id} onClick={() => filterTeam(teamId === t.id ? null : t.id)}>
                    <TeamBadge team={t} size={16} />
                    <Box component="span" sx={{ ml: 0.5 }}>{t.abbr}</Box>
                  </Chip>
                ))}
              </> : (
                <FilterSelect
                  value={teamId ?? ''}
                  options={[{ value: '', label: 'All teams' }, ...teamChips.map(t => ({ value: t.id, label: t.abbr }))]}
                  onChange={v => filterTeam(v || null)}
                  active={teamId !== null}
                  ariaLabel="Team"
                />
              )}
            </Box>
            {/* ALWAYS A SELECT: up to nine choices, which as chips would push the teams into their
                own select at every desktop width. Named by the plural ("Catchers"), as the search's
                rows and the phone's chip name it. */}
            <FilterSelect
              value={pos ?? ''}
              options={[{ value: '', label: 'All positions' }, ...posChoices.map(d => ({ value: d.key, label: d.label }))]}
              onChange={v => filterPos(parsePositionFilter(v))}
              active={pos !== null}
              ariaLabel="Position"
            />
            {/* After Position, as in the sheet: who is listed, cut by next season's rosters. A select
                for the same reason as Position, and its teams and statuses grow with the offseason. */}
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
                <Chip active={qualified} onClick={() => toggleQualified()}>{qualified ? '✓ Qualified' : 'Qualified'}</Chip>
              </>
            )}
          </Box>
        )}
      </Box>
      </Box>
    </>
  )
}


// Small pill used for the team filter + qualified toggle.
const Chip = FilterChip

const SCOPES = [['regular', 'Regular season'], ['postseason', 'Playoffs'], ['all', 'Both']] as const

/**
 * Which of the row's controls are drawn full (`fits[i]` true) and which in their compact form, so
 * the row stays one line. Index order is the order they give way in, and the reverse of the order
 * they come back. One form of each is drawn at a time (two would put every chip on the page twice),
 * so each form's width is remembered from the last time it was drawn, and each pass moves one step:
 * collapse the next control while the row overflows, bring the last one back when its remembered
 * width fits. Every pass is a layout effect, so the reader only sees where it settles. Re-measured
 * on every render (a side switch adds or drops Qualified) and on any resize of the row or its
 * parts (the window, the reader's text size, a font arriving). A remembered width that has gone
 * stale costs one more pass, never a loop: drawn, it is measured again and remembered right.
 */
/** Room a row keeps free before it counts as fitting; see `measure` in useRowFit. Not more: at 24
 *  the one-season Players bar at 1440 already gave its Regular, Playoffs and Both chips up for a
 *  select, a change to today's bar that this margin is not for. */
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
