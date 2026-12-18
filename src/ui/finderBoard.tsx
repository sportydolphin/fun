import React, { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ExampleLadder } from './finderExamples'
import { Box, Skeleton, Typography } from '@mui/material'
import LinkIcon from '@mui/icons-material/Link'
import CheckIcon from '@mui/icons-material/Check'
import { FilterSelect } from './FilterChip'
import { finderColumns, defaultCondition,
  displayFinderValue, describeFinderConditions, describeFinderCuts, finderSpanText, finderScoreText, finderLowerBetter, finderPlainCount, conditionsForPer, finderPitcherApplies, finderPlayerApplies, finderPlayerAt, hasPlayerFilter, FINDER_MONTH_NAMES, finderSpanMonth, finderMonthSpan,
  finderCutsOf, finderDhText, finderOnePlayer, finderSumsText, finderStretchApplies, finderStretchText, finderStoredCut, withoutStored,
  type FinderCondition, type FinderPer, type FinderQuery, type FinderResult, type FinderRow,
  type FinderBoardSide, type FinderSort, type FinderTally, type FinderVenue,
} from '../league/finder'
import type { LeagueGame, LeaguePlayer } from '../league/types'
import { SectionCard, SectionLabel, TYPE_SCALE, CARD_BORDER, CARD_FILL, ACCENT_EDGE } from './card'
import { ExpandRow } from './ExpandRow'
import { PillGroup } from './PillGroup'
import { InfoDot } from './InfoDot'
import { LeaderCard, LeaderCardSkeleton, printedRanks, type LeaderItem } from './leaders'
import { FOCUS_RING, TAPPABLE, hoverOnly, pressable } from './interaction'
import { NameColumn, NameText } from './NameText'
import { chromePx, typePx } from './scale'
import { BOTTOM_NAV_SPACE } from './BottomNav'
import type { Theme } from '@mui/material/styles'
import { finderNearMisses } from '../league/finderNearMiss'
import { AddMenu, ChipSurface, ChoiceList, ConditionEditor, startCondition, type ChoiceGroup } from './finderChips'
import { AddAskBox, AskBox, textButtonSx } from './finderAskBox'
import { usePhoneLayout } from './ModalShell'
import type { SearchPreview } from '../mlb/state/SearchBridgeContext'
import { BOARD_COLUMN } from './layoutWidths'
import { GameYearContext, gameDateText } from './gameLine'
import { useFullTable } from './fullTable'

// The Find board's body, for both sections: every game line that matches what you asked for. How
// often has anyone struck out five in a game, who has gone four for four more than once, has a
// pitcher ever walked nobody through five. Every other board answers a question somebody thought to
// put on a board; this answers the ones nobody did.
//
// THE ENGINE IS src/league/finder.ts, with the reasoning about what can be asked, why every
// condition is AND, and why the query encodes into one query param. Until Oct 2026 each section
// drew this board for itself, MLB's a copy of WPBL's with its own sizes; what is left in each
// section is where the lines come from, its controls bar, and its own row and face parts.
//
// THE LAYOUT IS DECIDED BY CONTAINER QUERIES, NOT BREAKPOINTS. Until Oct 2026 the whole board was
// one 720px column centered in a 1540px page: a form over two cards with a gutter either side, and
// the tally squeezed into a third of the column. Two things now switch on, each only once the
// board's own width has room for it: the list becomes a table with the line's columns, and the
// tally moves beside the table. (A third, the question in a pinned rail, went on Nov 9, 2026: only
// Fielding was ever narrow enough to get it.) The thresholds are in rem because the table's columns are, so at the Large
// text setting each switch happens later, where a px threshold or a breakpoint would switch on a
// table that then overflowed. (A container query's rem is the root's font size, as it is anywhere
// else; its `em` would be the container's, which a parent could move.)

/** How much of the result list shows before it asks. Ten rows is a leaderboard, thirty is a
 *  directory (ExpandRow's rule): uncapped, a question matching fifty games puts the tally two full
 *  screens down on a phone, where a reader who has not scrolled that far has no idea it exists. */
const RESULT_CAP = 10
/** The tally's rows. */
const TALLY_SHOWN = 10
/** Six, the cap the address decoders enforce too, so a hand-edited link cannot smuggle in a
 *  hundred conditions and make the board unreadable. */
const MAX_CONDITIONS = 6

// THE TABLE'S COLUMNS, in rem so they grow with the reader's text. The player column takes what is
// left and steps a long name down to "F. Last" (NameText) rather than pushing the numbers off.
// THE RANK COLUMN HOLDS "T-10" at the meta size (37px of 40 at 1440), since ties are marked. The
// half rem it gained came out of Result, whose widest score ("W 18–7") used 53px of 75, so the
// player column kept its width: taken from the player column instead, "N. Yonetani" clipped.
// THE GAME COLUMN HOLDS "Aug 28 vs BOS" in bold, 85px at 1rem = 16px: at 5.25rem it had 72px, and the
// date ran into its result (Nov 23, 2026). A two-digit day and a three-letter team is the widest night.
const COL = { rank: 2, player: 8, game: 6.25, result: 3.25, stat: 2.4, gap: 0.4 }
// A LINE'S STATS ARE COUNTS, a digit or two, so their columns are narrower than a season's rates
// (".552", "1.155") and the player column takes the difference, floor and all. At 2.4 and 8 every
// name column at 1440 sat on its floor beside the tally, and "F. Last" itself was cut by up to 31px
// ("T. Maximiliana" on PAs, "N. Yonetani" on games, Nov 9, 2026). The floor rises by what the stats
// give up, so the width where the tally moves in is where it was.
const LINE_COL = { ...COL, player: 10, stat: 2.15 }
// A STRETCH'S GAMES, "Aug 13 to Sep 22" at the meta size: sixteen characters, about 0.5rem each.
const STRETCH_COL_REM = 8.25
// A TEAM'S HALF-INNING'S SCORE, "10–5 → 12–5" at the meta size: eleven characters and an arrow.
const SCORE_COL_REM = 6.5
// EVERY SEASON AT ONCE (GameYearContext): a season row's year in a column of its own ("2026"), and
// the year on every game's date (", 2026", about six characters more in the Game column).
const YEAR_COL_REM = 3
const GAME_YEAR_REM = 3
// THE SAME LINE HEIGHTS LOADING AND LOADED, so the rows do not change height when they land: the
// placeholders took the type's default and stood 1.6px taller a row than the names that replaced them.
const NAME_LH = 1.4
const NIGHT_LH = 1.35
const colsFor = (per: FinderPer) => (per === 'season' ? COL : LINE_COL)
// A STAT COLUMN HOLDS ITS HEAD'S LONGEST WORD, sort mark included, and a two-word head wraps. Sized
// for a number alone, "HR ROW ▾" ran straight into "INN" beside it on the PAs grain (Nov 10, 2026
// audit). Widened to the whole head instead, the PAs table needed 1.2rem more and fell back to cards
// at 800px. A head is micro type (0.68rem) in heavy capitals, measured at 0.48rem a letter, and " ▾"
// takes 0.7rem: "ROW ▾" and "RBI ▾" sit at the floor, and only "BUNT", "OUTS" and "RISP" widen.
const HEAD_CHAR_REM = 0.48
const SORT_MARK_REM = 0.7
// A PLAIN COUNT IS THREE DIGITS AT MOST ("712" PA), 1.35rem at the body size with the cell's padding,
// so its floor sits under a rate's (".300", "1.155"). Every column at the rate's floor left a G or an
// HR column two thirds empty, and a phone saw four stats of twelve where it now sees six (Nov 23, 2026).
const COUNT_STAT_REM = 1.7
const statRem = (per: FinderPer, unit: string, count = false) =>
  Math.max(count ? Math.min(COUNT_STAT_REM, colsFor(per).stat) : colsFor(per).stat,
    Math.max(...unit.split(' ').map(w => w.length)) * HEAD_CHAR_REM + SORT_MARK_REM)
/** The table's narrowest, which is what the main column must hold before it is drawn: the fixed
 *  columns, the player column's floor, the gaps, and the card's padding and borders (2 x 16 chrome
 *  px, under 2.5rem at either scale). */
const tableMinRem = (units: readonly { unit: string; count: boolean }[], per: FinderPer = 'game', stretched = false, years = false, yearCol = false, scored = false) => {
  const c = colsFor(per)
  const stats = units.length
  const statsRem = units.reduce((sum, u) => sum + statRem(per, u.unit, u.count), 0)
  return per === 'season'
    ? c.rank + c.player + statsRem + (stats + 1) * c.gap + 2.5 + (stretched ? STRETCH_COL_REM + c.gap : 0) + (yearCol ? YEAR_COL_REM + c.gap : 0)
    : c.rank + c.player + c.game + c.result + statsRem + (stats + 3) * c.gap + 2.5 + (years ? GAME_YEAR_REM : 0) + (scored ? SCORE_COL_REM + c.gap : 0)
}
/** A grain's name over its examples. */
const GRAIN_LABEL: Record<FinderPer, string> = { game: 'Single games', club: 'Team games', inning: 'Single innings', pa: 'Plate appearances', season: 'Season totals' }
// THE SWITCH SAYS THEM SHORT ON EVERY SIDE. More than two do not fit a phone at the long names, and
// until Nov 9, 2026 a side with two (Fielding, MLB) said "Single games / Season totals" while the
// sides with four said "Games / Seasons" for the same two choices.
// "TEAM GAMES", NOT "TEAMS": a hitting season asks Players or Teams right after this switch, and two
// "Teams" a row apart meant two different things (a team's game, a team's season).
const GRAIN_SHORT: Record<FinderPer, string> = { game: 'Games', club: 'Team games', inning: 'Innings', pa: 'PAs', season: 'Seasons' }
/** What one row is, for the counts and titles: "12 games", "Most innings matching". */
const GRAIN_NOUN: Record<FinderPer, [string, string]> = {
  game: ['game', 'games'], club: ['team game', 'team games'], inning: ['inning', 'innings'], pa: ['plate appearance', 'plate appearances'], season: ['season', 'seasons'],
}
const DEFAULT_GRAINS: FinderPer[] = ['game', 'season']
const DEFAULT_SIDES: FinderBoardSide[] = ['hitting', 'pitching']
const SIDE_LABEL: Record<FinderBoardSide, string> = { hitting: 'Hitting', pitching: 'Pitching', fielding: 'Fielding' }
const TALLY_REM = 17
const PANE_GAP_REM = 1.25
/** A question worth one tap, offered as a chip. The section's own, since what counts as a long
 *  start differs between a seven-inning league and a nine-inning one. */
export interface FinderExample {
  label: string
  conditions: FinderCondition[]
  /** A season question, offered under Season totals. Absent is a game question. */
  per?: FinderPer
  /** Bars to try, the most impressive first, so the tile names what the slice holds (finderExamples.ts). */
  ladder?: ExampleLadder
}

/** One way a typed question can be read, in the shape src/league/finderParse.ts returns. */
export interface FinderReading {
  side: FinderBoardSide
  per: FinderPer
  conditions: FinderCondition[]
  teamId: string | null
  oppId: string | null
  venue: FinderVenue
  /** Words that were not understood, said back so a dropped name is visible. */
  ignored: string[]
  /** A year typed with the question, or null (or absent) for the board's own season. */
  season?: number | null
  /** The rest of `FinderQuery`, where the reading says it: a team's rows, a span, an arm and the
   *  players a name in the question picked (src/league/playerQuestion.ts). Absent leaves the board's own
   *  players as they are; the section decides what the rest means. */
  byClub?: boolean
  from?: string | null
  to?: string | null
  last?: number | null
  hand?: 'L' | 'R' | null
  extra?: boolean | null
  dh?: 'any' | 1 | 2 | null
  stretch?: number | null
  playerId?: string | null
  batterId?: string | null
  pitcherId?: string | null
  /** Asked as a ranking ("Highest batting average vs LHP"), which the preview says in those words. */
  rank?: { lead: 'Most' | 'Highest' | 'Lowest'; field: string }
}

type PickGroups = { label: string; options: { value: string; label: string }[] }[]

/** The board's player pickers, under their teams, and a picked player's name. `players` is who the
 *  side on screen files its lines under (its hitters, pitchers or fielders); the other two are a plate
 *  appearance's two sides, for the matchup. */
export interface FinderPlayerPicks {
  players: PickGroups
  batters: { label: string; options: { value: string; label: string }[] }[]
  pitchers: { label: string; options: { value: string; label: string }[] }[]
  name: (id: string) => string
}

/** Read by a screen reader, drawn nowhere. */
const visuallyHidden = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } as const

/** "Copy link", for the question: it is already the address, so a question is a thing to send. */
function CopyLink() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = () => {
    const done = (s: 'copied' | 'failed') => {
      setState(s)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setState('idle'), 2000)
    }
    if (!navigator.clipboard) { done('failed'); return }
    navigator.clipboard.writeText(window.location.href).then(() => done('copied'), () => done('failed'))
  }
  // AN ICON, so the header has room for Filters beside it on a phone. The words are still the
  // button's name, and what happened is said to a screen reader and in the tooltip.
  const words = state === 'copied' ? 'Copied' : state === 'failed' ? 'Can’t copy' : 'Copy link'
  return (
    <Box component="button" type="button" onClick={copy} aria-label={words} title={words} sx={{
      all: 'unset', ...FOCUS_RING, position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: chromePx(34), height: chromePx(34), borderRadius: 999, cursor: 'pointer', flexShrink: 0,
      color: state === 'failed' ? 'text.secondary' : ACCENT_EDGE,
      ...hoverOnly({ bgcolor: 'action.hover' }),
    }}>
      {state === 'copied' ? <CheckIcon sx={{ fontSize: chromePx(20) }} /> : <LinkIcon sx={{ fontSize: chromePx(20) }} />}
      <Box component="span" aria-live="polite" sx={visuallyHidden}>{state === 'idle' ? '' : words}</Box>
    </Box>
  )
}

/** The table's columns with the ones the question asks first, in the order asked: the answer is the
 *  first number on every row, whichever column the list is in order by. Not an exact condition ("0-2
 *  count", "bases loaded"), which reads the same on every row and is the chip's to say: first, it
 *  spent a phone card's first three cells on "B 0, S 2". */
function askedFirst(side: FinderBoardSide, query: FinderQuery): { key: string; unit: string; label: string }[] {
  const cols = finderColumns(side, query)
  const asked = query.conditions.filter(c => c.op !== 'eq').map(c => c.field)
  const exact = new Set(query.conditions.filter(c => c.op === 'eq').map(c => c.field))
  const rank = (key: string) => { const i = asked.indexOf(key); return i >= 0 ? i : exact.has(key) ? asked.length + 1 : asked.length }
  return cols.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c.key) - rank(b.c.key) || a.i - b.i).map(x => x.c)
}

/** What a section hands the table for one row: its face, its team mark, and its two links. */
export interface FinderRowParts {
  portrait: React.ReactNode
  club?: React.ReactNode
  /** The player's link, on the name. */
  playerLink?: object
  /** The night's link, which the whole row opens. */
  gameLink?: object
}

/** "W 5–2", from the line's own club: the roster's means "now". */
function gameResult(game: LeagueGame | null, teamId: string | null): string {
  if (!game || game.home_score == null || game.away_score == null || teamId == null) return '—'
  const home = game.home_team_id === teamId
  const us = home ? game.home_score : game.away_score
  const them = home ? game.away_score : game.home_score
  return `${us > them ? 'W' : us < them ? 'L' : 'T'} ${us}–${them}`
}

/** "Aug 2 at BOS", the game a line came from, with home or away off the line's own team, and the
 *  year once the board spans seasons ("Aug 2, 2026 at BOS"). */
function gameLabel(game: LeagueGame | null, teamId: string | null, clubAbbr: (id: string) => string, withYear = false): string {
  if (!game) return ''
  const date = gameDateText(game.game_date, withYear)
  const home = teamId != null && game.home_team_id === teamId
  return `${date} ${home ? 'vs' : 'at'} ${clubAbbr(home ? game.away_team_id : game.home_team_id)}`
}

/** A row's place, and whether another row shares it. */
export interface RankMark { rank: number; tied: boolean }

/** "T-3" for a shared place, as the leader cards and the season table draw it. */
const rankText = (r: RankMark) => (r.tied ? `T-${r.rank}` : String(r.rank))

/**
 * COMPETITION RANKS ON THE COLUMN THE ROWS ARE IN ORDER BY, judged on the number as printed, the
 * rule the leader cards and the season table use (`printedRanks`). Nine lines numbered 1 to 9 that
 * all read 4 H claimed an order nobody could see (Nov 7, 2026 audit). A date order is a list, not a
 * standing, so it numbers plainly.
 */
export function finderRanks(side: FinderBoardSide, rows: { values: Record<string, number> }[], sort: FinderSort): RankMark[] {
  if (sort.key === 'date') return rows.map((_, i) => ({ rank: i + 1, tied: false }))
  return printedRanks(rows.map(r => displayFinderValue(side, sort.key, r.values[sort.key] ?? 0)))
}

/**
 * THE TABLE, at every width, built the way the site's other stat tables are (a player's game log,
 * the Stats table on a phone): a real `<table>` in a box of its own that scrolls both ways, the
 * header pinned to the top of that box, and the rank and name pinned at its left.
 *
 * Until Nov 20, 2026 this was two tables, a grid of rows with faces for a wide board and a phone one
 * without, and before that a card per match on a phone. Neither header stayed on screen: a box that
 * scrolls sideways is a scroll container on both axes, so a header sticky inside it holds only
 * while that box itself scrolls down. Hence the CAP, as on the game log: the box is never taller
 * than the screen under the pinned chrome, so with the rows expanded the header stays over them.
 *
 * NO FACES, at any width: at 32px one costs a whole stat column, and the site's tables have none.
 * A wide board gives the night and its result columns of their own (`wide`, a container query on the
 * board's width); a narrow one puts them under the name, since a Game column would push every stat
 * off the screen. Both are drawn and the query picks, so the first paint is already the right one.
 */
function FinderTable<P extends LeaguePlayer, G extends LeagueGame>({
  side, query, rows, ranks, sort, onSort, headlineField, clubAbbr, rowParts, loading, wide, list, one = false,
}: {
  side: FinderBoardSide
  query: FinderQuery
  rows: FinderRow<P, G>[]
  /** Each row's place in the order shown, ties marked; see `finderRanks`. */
  ranks: RankMark[]
  sort: FinderSort | null
  onSort: (s: FinderSort | null) => void
  headlineField: string
  clubAbbr: (id: string) => string
  rowParts: (row: FinderRow<P, G>) => FinderRowParts
  loading: boolean
  /** The container query under which the night and its result get columns of their own. */
  wide: string
  /** Under `wide`, the ranked list rather than the table: the reader has not asked for the grid. */
  list: boolean
  /** Every row is one player's (`finderOnePlayer`): the card's title names them, so the lead column
   *  is each row's result rather than the same name fifty times. */
  one?: boolean
}) {
  const cols = askedFirst(side, query)
  const asked = query.conditions.map(c => c.field)
  // A SEASON ROW IS A PLAYER, so it has no night and no result.
  const season = query.per === 'season'
  // A STRETCH ROW IS A RUN OF GAMES, and says which: a column on a wide table, a line under the name on
  // a narrow one, the way a game row says its night. Off the query, so the loading rows have it too.
  const stretched = season && !!query.stretch && finderStretchApplies(side, query)
  // EVERY SEASON AT ONCE: the year on each game's date, and a season row's year beside its name, since
  // a row of one season is no longer the board's only season. A career row is every year, so has none.
  const years = useContext(GameYearContext)
  const yearCol = season && years && !query.career
  const best = (key: string) => !finderLowerBetter(side, key)
  const active: FinderSort = sort ?? { key: headlineField, desc: best(headlineField) }
  const press = (key: string) => onSort({ key, desc: active.key === key ? !active.desc : best(key) })
  // A lone answer has no place to number.
  const ranked = loading || rows.length > 1
  const clubRow = whoFor(side, query.per, query.byClub)[0] === 'team'
  // A TEAM'S HALF AT THE PLATE says the score it changed: what makes a big inning big is the game it
  // turned, and the final beside it cannot say whether those runs came from behind.
  const scored = query.per === 'inning' && side === 'hitting'
  const narrowOnly = { [wide]: { display: 'none' } }
  const wideOnly = { display: 'none', [wide]: { display: 'table-cell' } }
  // The pinned column. A FIXED WIDTH while it holds the night under the name, so a long name steps
  // to "F. Last" (NameText) rather than widening the column and pushing the stats off a phone.
  const leadW = season ? '9.5rem' : '10.5rem'
  const widths = colsFor(query.per)
  // A stat column's width holds its head (`statRem`); a season's four-figure OPS ("1.155") is wider
  // than its head and, at the Large text size, spilled 5px out of a column sized to it; so did
  // MLB's "W 16–12" out of Result.
  const FIGURE_SLACK_REM = 0.5
  const gameRem = widths.game + (years ? GAME_YEAR_REM : 0)
  const resultRem = widths.result + FIGURE_SLACK_REM
  const statW = (key: string, unit: string) => statRem(query.per, unit, finderPlainCount(side, key)) + FIGURE_SLACK_REM
  // THE TABLE'S FLOOR, SUMMED, never `max-content`: Firefox measures a fixed-layout table at 100%
  // width as all but infinitely wide, so the name column took 17,895,156px and every figure sat that
  // far to the right, out of sight behind an overlay scrollbar (Nov 23, 2026). Chrome measured it
  // right, which is why the sweep never saw it. Cells are border-box, so a width holds its padding.
  const statsRem = cols.reduce((sum, c) => sum + statW(c.key, c.unit), 0)
  const wideRem = (yearCol ? YEAR_COL_REM : 0) + (season ? 0 : gameRem + (one ? 0 : resultRem)) + (stretched ? STRETCH_COL_REM : 0) + (scored ? SCORE_COL_REM : 0)
  const floor = (rem: number) => `calc(${leadW} + ${rem}rem)`
  const headSx = {
    position: 'sticky', top: 0, zIndex: 2, bgcolor: CARD_FILL,
    fontSize: TYPE_SCALE.micro, fontWeight: 800, letterSpacing: typePx(0.4), color: 'text.disabled',
    // CENTERED, figures and heads alike, as a stat table reads: right-aligned, each number sat
    // against its column's far edge and away from its own head (Nov 23, 2026).
    textAlign: 'center', whiteSpace: 'nowrap', verticalAlign: 'bottom', py: 0.75, px: 0.75,
    // The rule as an inset shadow: a sticky cell leaves a collapsed border behind as it moves.
    boxShadow: (t: Theme) => `inset 0 -1px 0 ${t.palette.divider}`,
  } as const
  const cellSx = {
    py: 0.6, px: 0.75, textAlign: 'center', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    borderTop: '1px solid', borderColor: 'divider', fontSize: TYPE_SCALE.body,
  } as const
  // Opaque, or the figures scroll through the name; above the stat cells and under the header. Its
  // right edge is ruled, as the Stats table's name column is, so a figure scrolling under it reads as
  // passing behind a column rather than vanishing into the name.
  const pinnedSx = {
    position: 'sticky', left: 0, zIndex: 1, bgcolor: CARD_FILL, textAlign: 'left',
    borderRight: '1px solid', borderRightColor: 'divider',
    width: leadW, minWidth: leadW, maxWidth: leadW, [wide]: { width: 'auto', maxWidth: 'none' },
  } as const
  const rankSx = {
    display: 'inline-block', width: '2.25rem', flexShrink: 0, textAlign: 'center', whiteSpace: 'nowrap',
    fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary', fontVariantNumeric: 'tabular-nums',
  } as const
  const plainHead = (label: string, extra?: object) => (
    <Box component="th" scope="col" sx={{ ...headSx, textAlign: 'left', ...extra }}>{label}</Box>
  )
  const sortHead = (key: string, label: string, title: string, extra?: object) => {
    const on = active.key === key
    return (
      <Box component="th" scope="col" key={key} aria-sort={on ? (active.desc ? 'descending' : 'ascending') : undefined} sx={{ ...headSx, ...extra }}>
        <Box component="button" type="button" title={title} onClick={() => press(key)} sx={{
          all: 'unset', ...FOCUS_RING, position: 'relative', cursor: 'pointer', borderRadius: 0.5,
          color: on || asked.includes(key) ? 'text.primary' : 'inherit',
          borderBottom: '2px solid', borderColor: on ? ACCENT_EDGE : 'transparent',
          ...hoverOnly({ color: 'text.primary' }),
        }}>
          {label}
          {/* The mark hangs past the label, in the room `SORT_MARK_REM` keeps, so the label itself
              stays centered over its figures whichever column the list is in order by. */}
          {on && <Box component="span" aria-hidden sx={{ position: 'absolute', left: '100%', pl: 0.25 }}>{active.desc ? '▾' : '▴'}</Box>}
        </Box>
      </Box>
    )
  }
  // `stretch`: the link covers its whole row (the list's, which is `position: relative`), so a play
  // or an inning opens from anywhere on it with nothing but a link to tab to.
  const night = (r: FinderRow<P, G>, parts: FinderRowParts, stretch = false) => {
    const label = gameLabel(r.game, r.teamId, clubAbbr, years)
    return parts.gameLink ? (
      <Box component="a" {...parts.gameLink} data-row-open="" sx={{
        ...FOCUS_RING, color: ACCENT_EDGE, fontWeight: 700, textDecoration: 'none', ...hoverOnly({ textDecoration: 'underline' }),
        ...(stretch ? { '&::after': { content: '""', position: 'absolute', inset: 0 } } : {}),
      }}>{label}</Box>
    ) : label
  }
  const openRow = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as Element).closest('a, button')) return
    e.currentTarget.querySelector<HTMLAnchorElement>('a[data-row-open]')?.click()
  }
  const resultOf = (r: FinderRow<P, G>) => (r.inning?.event !== undefined ? r.inning.event ?? '—' : gameResult(r.game, r.teamId))

  // THE PHONE'S LIST (Dec 8, 2026), the Stats page's own on a phone (RankedList.tsx): rank, name, a
  // line under it, and the one figure the list is in order by. Where the table is wider than the
  // board, which on a 375px phone is every question, it scrolled sideways with four figures in view,
  // and a search answer opened there read as a different page from the Stats table beside it. The
  // grid stays one tap away (`useFullTable`), and from `wide` up the table is what fits.
  const valueKey = cols.some(c => c.key === active.key) ? active.key : headlineField
  const valueCol = cols.find(c => c.key === valueKey)
  // Three figures beside a season, two beside a night, which already spends the line on its date.
  // A plate appearance has its play in the line already ("HR"), which is all its figures would say.
  const context = (r: FinderRow<P, G>) => (query.per === 'pa' ? [] : cols).filter(c => c.key !== valueKey && c.unit !== valueCol?.unit).slice(0, season ? 3 : 2)
    .map(c => `${displayFinderValue(side, c.key, r.values[c.key] ?? 0)} ${c.unit}`).join(' · ')
  const listRowSx = {
    display: 'flex', alignItems: 'center', gap: 1, px: 0.5, py: 0.85, minWidth: 0,
    borderTop: '1px solid', borderColor: 'divider',
  } as const
  const listValueSx = {
    flexShrink: 0, fontSize: TYPE_SCALE.heading, fontWeight: 800, color: ACCENT_EDGE, fontVariantNumeric: 'tabular-nums',
  } as const
  const lineSx = { fontSize: TYPE_SCALE.micro, color: 'text.secondary', lineHeight: NIGHT_LH } as const
  const phoneList = list && (
    <Box role="list" aria-label={season ? 'Matching seasons' : `Matching ${GRAIN_NOUN[query.per][1]}`} aria-busy={loading || undefined}
      sx={{ [wide]: { display: 'none' } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 0.5, pb: 0.75 }}>
        <Typography sx={{ ...headSx, boxShadow: 'none', p: 0, flex: 1, minWidth: 0, textAlign: 'left' }}>{one ? 'RESULT' : clubRow ? 'TEAM' : 'PLAYER'}</Typography>
        <Typography sx={{ ...headSx, boxShadow: 'none', p: 0, color: ACCENT_EDGE }}>
          {/* The arrow only while the list is in order by the figure shown: by date it is not. */}
          {valueCol?.unit ?? ''}{active.key === valueKey ? (active.desc ? ' ↓' : ' ↑') : ''}
        </Typography>
      </Box>
      {loading
        ? Array.from({ length: RESULT_CAP }, (_, i) => (
          <Box key={i} aria-hidden sx={listRowSx}>
            <Box sx={rankSx}>&nbsp;</Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: TYPE_SCALE.meta, lineHeight: NAME_LH }}><Skeleton width="60%" /></Typography>
              <Typography sx={lineSx}><Skeleton width="75%" /></Typography>
            </Box>
            <Typography sx={listValueSx}><Skeleton width="2.5rem" /></Typography>
          </Box>
        ))
        : <NameColumn names={rows.map(r => r.name)}>{rows.map((r, i) => {
          const parts = rowParts(r)
          const result = resultOf(r)
          const score = r.inning?.score ? finderScoreText(r.inning.score) : null
          const where = season
            ? [yearCol ? String(r.season ?? '—') : null, stretched ? finderSpanText(r.stretch ?? null) || '—' : null, context(r)]
            : [null, score ?? (!one && result && result !== '—' ? result : null), context(r)]
          return (
            // A PLAY OR AN INNING OPENS FROM ANYWHERE ON ITS ROW, as the table's <tr> does: here by
            // its night's link stretched over the row, with the name's link raised above it.
            <Box role="listitem" key={r.key} sx={{ ...listRowSx, position: 'relative' }}>
              {ranked && <Box sx={rankSx}>{rankText(ranks[i])}</Box>}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                {one ? (
                  <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: NAME_LH }}>{result || '—'}</Typography>
                ) : (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                  {clubRow && parts.club && <Box sx={{ display: 'flex', flexShrink: 0 }}>{parts.club}</Box>}
                  <NameText name={r.name} linkProps={parts.playerLink} sx={{
                    minWidth: 0, textDecoration: 'none', color: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: NAME_LH,
                    position: 'relative', zIndex: 1,
                    ...(parts.playerLink ? hoverOnly({ textDecoration: 'underline' }) : {}),
                  }} />
                  {!clubRow && parts.club && <Box sx={{ display: 'flex', flexShrink: 0 }}>{parts.club}</Box>}
                </Box>
                )}
                <Typography component="div" noWrap sx={lineSx}>
                  {!season && night(r, parts, !!r.inning)}
                  {where.filter(Boolean).map((w, k) => <React.Fragment key={k}>{!season || k > 0 ? ' · ' : ''}{w}</React.Fragment>)}
                </Typography>
              </Box>
              <Box sx={listValueSx}>{displayFinderValue(side, valueKey, r.values[valueKey] ?? 0)}</Box>
            </Box>
          )
        })}</NameColumn>}
    </Box>
  )

  return (
    <>
    {phoneList}
    <Box sx={{
      ...(list ? { display: 'none', [wide]: { display: 'block' } } : {}),
      overflow: 'auto', overscrollBehaviorX: 'contain',
      // THE CAP, which is what lets the header hold (see above): the screen under the pinned chrome,
      // less the phone's bottom bar and a margin for the card's own title.
      maxHeight: {
        xs: `calc(100dvh - (${BOTTOM_NAV_SPACE}) - env(safe-area-inset-bottom, 0px) - 6rem)`,
        sm: 'calc(100dvh - var(--app-header-h, 0px) - 6rem)',
      },
    }}>
      <Box component="table" aria-label={season ? 'Matching seasons' : `Matching ${GRAIN_NOUN[query.per][1]}`} aria-busy={loading || undefined}
        // FIXED LAYOUT, every column's width set on its head: sized from its content, a column took
        // the loading row's width and then the loaded one's, and MLB's moved sideways as its lines
        // landed. The name column takes what is left on a wide board.
        sx={{
          width: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0,
          minWidth: floor(statsRem), [wide]: { minWidth: floor(statsRem + wideRem) },
        }}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" scope="col" sx={{ ...headSx, ...pinnedSx, zIndex: 3, textAlign: 'left' }}>
              {ranked && <Box component="span" sx={{ ...rankSx, fontSize: 'inherit', color: 'inherit' }}>#</Box>}
              <Box component="span" sx={{ pl: ranked ? 0.5 : 0 }}>{one ? 'RESULT' : clubRow ? 'TEAM' : 'PLAYER'}</Box>
            </Box>
            {yearCol && plainHead('YEAR', { ...wideOnly, width: `${YEAR_COL_REM}rem` })}
            {!season && sortHead('date', 'GAME', 'Sort by date', { ...wideOnly, textAlign: 'left', width: `${gameRem}rem` })}
            {!season && !one && plainHead('RESULT', { ...wideOnly, width: `${resultRem}rem` })}
            {scored && plainHead('SCORE', { ...wideOnly, width: `${SCORE_COL_REM}rem` })}
            {stretched && plainHead('GAMES', { ...wideOnly, width: `${STRETCH_COL_REM}rem` })}
            {cols.map(c => sortHead(c.key, c.unit, c.label, { width: `${statW(c.key, c.unit)}rem` }))}
          </Box>
        </Box>
        <Box component="tbody">
          {loading
            ? Array.from({ length: RESULT_CAP }, (_, i) => (
              <Box component="tr" key={i} aria-hidden>
                <Box component="td" sx={{ ...cellSx, ...pinnedSx }}>
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <Box sx={rankSx}>&nbsp;</Box>
                    <Box sx={{ flex: 1, pl: 0.5 }}>
                      <Typography sx={{ fontSize: TYPE_SCALE.meta, lineHeight: NAME_LH }}><Skeleton width="70%" /></Typography>
                      {(!season || stretched || yearCol) && <Typography sx={{ fontSize: TYPE_SCALE.micro, lineHeight: NIGHT_LH, ...narrowOnly }}><Skeleton width="80%" /></Typography>}
                    </Box>
                  </Box>
                </Box>
                {yearCol && <Box component="td" sx={{ ...cellSx, ...wideOnly }}><Skeleton /></Box>}
                {!season && <Box component="td" sx={{ ...cellSx, ...wideOnly }}><Skeleton /></Box>}
                {!season && !one && <Box component="td" sx={{ ...cellSx, ...wideOnly }}><Skeleton /></Box>}
                {scored && <Box component="td" sx={{ ...cellSx, ...wideOnly }}><Skeleton /></Box>}
                {stretched && <Box component="td" sx={{ ...cellSx, ...wideOnly }}><Skeleton /></Box>}
                {cols.map(c => <Box component="td" key={c.key} sx={cellSx}><Skeleton /></Box>)}
              </Box>
            ))
            : <NameColumn names={rows.map(r => r.name)}>{rows.map((r, i) => {
              const parts = rowParts(r)
              const result = resultOf(r)
              const score = r.inning?.score ? finderScoreText(r.inning.score) : null
              return (
                // A PLATE APPEARANCE OR AN INNING OPENS ON A TAP ANYWHERE IN ITS ROW: the play is the
                // answer, and only the game's date led to it, a small target on a row that reads as one
                // thing (Nov 20, 2026). The tap follows that link, so a keyboard has the same thing
                // through it, and the name keeps opening the player.
                <Box component="tr" key={r.key} onClick={r.inning && parts.gameLink ? openRow : undefined} sx={{
                  ...(r.inning && parts.gameLink ? { cursor: 'pointer' } : {}),
                  ...hoverOnly({ '& td': { backgroundImage: (t: Theme) => `linear-gradient(${t.palette.action.hover}, ${t.palette.action.hover})` } }),
                }}>
                  <Box component="td" sx={{ ...cellSx, ...pinnedSx }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                      {ranked && <Box sx={rankSx}>{rankText(ranks[i])}</Box>}
                      <Box sx={{ flex: 1, minWidth: 0, pl: ranked ? 0.5 : 0 }}>
                        {one ? (
                          <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: NAME_LH }}>{result || '—'}</Typography>
                        ) : (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                          {/* A TEAM ROW LEADS WITH ITS MARK, as the tally beside it does; a player's
                              mark follows the name, which is the row's subject. */}
                          {clubRow && parts.club && <Box sx={{ display: 'flex', flexShrink: 0 }}>{parts.club}</Box>}
                          <NameText name={r.name} linkProps={parts.playerLink} sx={{
                            minWidth: 0, textDecoration: 'none', color: 'inherit', fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: NAME_LH,
                            ...(parts.playerLink ? hoverOnly({ textDecoration: 'underline' }) : {}),
                          }} />
                          {!clubRow && parts.club && <Box sx={{ display: 'flex', flexShrink: 0 }}>{parts.club}</Box>}
                        </Box>
                        )}
                        {!season && (
                          <Typography component="div" noWrap sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary', lineHeight: NIGHT_LH, ...narrowOnly }}>
                            {night(r, parts)}{score ? ` · ${score}` : !one && result && result !== '—' ? ` · ${result}` : ''}
                          </Typography>
                        )}
                        {(stretched || yearCol) && (
                          <Typography component="div" noWrap sx={{ fontSize: TYPE_SCALE.micro, color: 'text.secondary', lineHeight: NIGHT_LH, ...narrowOnly }}>
                            {[yearCol ? (r.season ?? '—') : null, stretched ? finderSpanText(r.stretch ?? null) || '—' : null].filter(x => x != null).join(' · ')}
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  </Box>
                  {yearCol && <Box component="td" sx={{ ...cellSx, ...wideOnly, textAlign: 'left', fontSize: TYPE_SCALE.meta }}>{r.season ?? '—'}</Box>}
                  {!season && <Box component="td" sx={{ ...cellSx, ...wideOnly, textAlign: 'left', fontSize: TYPE_SCALE.meta }}>{night(r, parts)}</Box>}
                  {!season && !one && <Box component="td" sx={{ ...cellSx, ...wideOnly, textAlign: 'left', fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{result}</Box>}
                  {scored && <Box component="td" sx={{ ...cellSx, ...wideOnly, textAlign: 'left', fontSize: TYPE_SCALE.meta }}>{score ?? '—'}</Box>}
                  {stretched && <Box component="td" sx={{ ...cellSx, ...wideOnly, textAlign: 'left', fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{finderSpanText(r.stretch ?? null) || '—'}</Box>}
                  {cols.map(c => {
                    const first = c.key === asked[0]
                    const isAsked = asked.includes(c.key)
                    return (
                      <Box component="td" key={c.key} sx={{
                        ...cellSx, fontWeight: isAsked ? 800 : 500,
                        color: first ? ACCENT_EDGE : isAsked ? 'text.primary' : 'text.secondary',
                      }}>
                        {displayFinderValue(side, c.key, r.values[c.key] ?? 0)}
                      </Box>
                    )
                  })}
                </Box>
              )
            })}</NameColumn>}
        </Box>
      </Box>
    </Box>
    </>
  )
}

/** Who a row is, for the counts: a player on every side, and a team on Hitting by the inning, where
 *  a row is a team's half-inning at the plate. */
function whoFor(side: FinderBoardSide, per: FinderPer, byClub = false): [string, string] {
  if (per === 'club' || (per === 'season' && side !== 'fielding' && byClub)
    || (per === 'inning' && (side === 'hitting' || (side === 'fielding' && byClub)))) return ['team', 'teams']
  return side === 'pitching' ? ['pitcher', 'pitchers'] : side === 'fielding' ? ['fielder', 'fielders'] : ['hitter', 'hitters']
}

// PLAYING TIME, THE NUMBERS PEOPLE ASK: a floor of 50 plate appearances took 45 taps of the stepper
// from 5 (owner's phone, Dec 8, 2026). Innings are stored in outs.
const PLAYING_TIME_PRESETS: Record<string, number[]> = {
  pa: [5, 10, 25, 50, 100], ab: [5, 10, 25, 50, 100], bf: [10, 25, 50, 100], g: [5, 10, 20], gs: [3, 5, 10], ip: [15, 30, 60, 90],
}

/** The one-tap numbers for a condition: a playing-time floor's usual ones, and the leaderboards' own
 *  bar as Qualified where the section has one. */
function numberPresets(side: FinderBoardSide, per: FinderPer, field: string, qualifiedFor?: (field: string) => number | null): { label: string; value: number }[] {
  const values = PLAYING_TIME_PRESETS[field]
  if (!values) return []
  const out = values.map(v => ({ label: displayFinderValue(side, field, v).replace(/\.0$/, ''), value: v }))
  const q = per === 'season' ? qualifiedFor?.(field) ?? null : null
  return q != null && q > 0 ? [...out, { label: 'Qualified', value: q }] : out
}

/** Which piece of the question is open: some conditions (a "0-2 count" chip is two), the add menu, or
 *  one scope by its key. */
type Editing = { kind: 'cond'; indices: number[] } | { kind: 'add' } | { kind: 'scope'; key: string }

/** One who, where or when: its entry in "+ Add", its chip's words once set (null until then), and its list. */
export interface FinderScope { key: string; label: string; text: string | null; groups: ChoiceGroup[]; value: string; pick: (v: string) => void }
type Scope = FinderScope

/** One piece of the question: its words open its editor, its ✕ drops it. */
function QuestionChip({ text, onRemove, onEdit }: { text: string; onRemove: () => void; onEdit?: (e: React.SyntheticEvent<HTMLElement>) => void }) {
  return (
    <Box sx={{
      display: 'inline-flex', alignItems: 'center', minWidth: 0, maxWidth: '100%', minHeight: chromePx(30),
      pl: 1.25, pr: 0.25, borderRadius: 999, border: '1px solid', borderColor: CARD_BORDER,
    }}>
      <Box {...pressable(onEdit)} {...(onEdit ? { 'aria-haspopup': 'dialog' as const } : {})} sx={{
        ...FOCUS_RING, minWidth: 0, cursor: onEdit ? 'pointer' : 'default', userSelect: 'none', borderRadius: 0.5,
        fontSize: TYPE_SCALE.meta, fontWeight: 700, overflowWrap: 'anywhere',
        ...(onEdit ? hoverOnly({ textDecoration: 'underline' }) : {}),
      }}>{text}</Box>
      <Box {...pressable(onRemove)} aria-label={`Remove ${text}`} sx={{
        ...FOCUS_RING, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        width: chromePx(26), height: chromePx(26), ml: 0.25, borderRadius: 999, cursor: 'pointer', userSelect: 'none',
        color: 'text.secondary', fontSize: TYPE_SCALE.micro, fontWeight: 800,
        ...hoverOnly({ color: 'text.primary', bgcolor: 'action.hover' }),
      }}>✕</Box>
    </Box>
  )
}

/**
 * THE BOARD BEFORE A QUESTION: the examples, every grain's, each with how often it happened. It
 * opened on "every game line" until Nov 9, 2026, which is 612 rows ranked by hits, nine tied at T-1,
 * beside a tally where everyone had done it 15 times of 15: an answer to nothing. A count on each
 * example says which questions have interesting answers before anyone taps one.
 */
function ExampleGrid({ side, grains, examples, count, counted, href, onPick }: {
  side: FinderBoardSide
  grains: FinderPer[]
  examples: FinderExample[]
  count?: (ex: FinderExample) => number | null
  counted: FinderPer[]
  href?: (ex: FinderExample) => string
  onPick: (ex: FinderExample) => void
}) {
  const groups = grains
    .map(per => ({ per, list: examples.filter(ex => (ex.per ?? 'game') === per) }))
    .filter(g => g.list.length > 0)
    .map(g => ({ ...g, counted: counted.includes(g.per) }))
  return (
    <SectionCard title="Examples" frameless>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 0.5 }}>
        {groups.map(g => (
          <Box key={g.per}>
            <SectionLabel>{GRAIN_LABEL[g.per]}</SectionLabel>
            {/* Two across on a 375 phone: at 10rem it was one, and the pitching side a column of 22. */}
            <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr))' }}>
              {g.list.map(ex => {
                const n = count?.(ex) ?? null
                const noun = g.per === 'season' ? whoFor(side, g.per) : GRAIN_NOUN[g.per]
                const link = href?.(ex)
                // A REAL LINK where the section gives the address, so a tile opens in a new tab and a
                // crawler can follow it; a plain click asks in place, keeping the season on screen.
                const open = link
                  ? {
                    component: 'a' as const, href: link,
                    onClick: (e: React.MouseEvent) => {
                      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                      e.preventDefault()
                      onPick(ex)
                    },
                  }
                  : pressable(() => onPick(ex))
                return (
                  <Box key={ex.label} {...open} sx={{
                    ...FOCUS_RING, display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0,
                    px: 1.25, py: 1, borderRadius: 2, border: '1px solid', borderColor: CARD_BORDER,
                    color: 'inherit', textDecoration: 'none', cursor: 'pointer', ...TAPPABLE,
                  }}>
                    <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.25 }}>{ex.label}</Typography>
                    {/* A GROUP COUNTS ALL OR NONE, and says so before its numbers exist: a blank line under
                        every tile read as broken, and a line that appeared once the lines were read
                        moved the page (MLB reads its season after the board draws). */}
                    {g.counted && (
                      <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                        {n == null ? String.fromCharCode(160) : `${n.toLocaleString()} ${n === 1 ? noun[0] : noun[1]}`}
                      </Typography>
                    )}
                  </Box>
                )
              })}
            </Box>
          </Box>
        ))}
      </Box>
    </SectionCard>
  )
}

export function FinderBoard<P extends LeaguePlayer, G extends LeagueGame>({
  side, query, onQuery: onQueryIn, result, clubs, clubAbbr, loading = false, rowParts, tallyParts,
  sort, onSort, examples, exampleCount, exampleCounted = [], exampleHref, parse, onAsk, askAnswer, askNames, grains = DEFAULT_GRAINS, picks,
  plays = true, stored = false, months, kinds, countFor, askOn, sides = DEFAULT_SIDES, onSide, filters, seasonLabel, askPreview, extraScopes = [], qualifiedFor,
}: {
  side: FinderBoardSide
  /** Owned by the section, which mirrors it into the address bar. */
  query: FinderQuery
  onQuery: (q: FinderQuery) => void
  result: FinderResult<P, G>
  /** The league's teams for the team and opponent pickers, in the order to offer them. */
  clubs: { value: string; label: string }[]
  clubAbbr: (id: string) => string
  /** The line under the question's title: what the board searches. */
  /** While the lines are still coming (MLB reads them; WPBL already holds them). */
  loading?: boolean
  /** A matching line's parts (face, team mark, links), for the table and the cards alike. */
  rowParts: (row: FinderRow<P, G>) => FinderRowParts
  /** The section's face, team mark and link for a tally row. */
  tallyParts: (t: FinderTally<P>) => Pick<LeaderItem, 'key' | 'name' | 'portrait' | 'badge' | 'linkProps'>
  /** The table's order. Held by the section, because the engine sorts before it caps. */
  sort: FinderSort | null
  onSort: (s: FinderSort | null) => void
  /** One-tap questions for this side, every grain's: the board with no question asked is these. */
  examples: FinderExample[]
  /** How many lines an example matches, in the scope on screen, or null where the section has not
   *  read what it searches (WPBL's play log, until a play-log grain is asked or it is cached). */
  exampleCount?: (ex: FinderExample) => number | null
  /** The grains whose examples the section counts, known before the counts are: a count still
   *  loading keeps its line, and a grain left out draws none. */
  exampleCounted?: FinderPer[]
  /** An example's own address, so its tile is a real link that opens in a new tab. */
  exampleHref?: (ex: FinderExample) => string
  /** The question typed as words. The box is drawn only when both are given. */
  parse?: (text: string) => FinderReading[]
  onAsk?: (r: FinderReading) => void
  /** The typed question's answer before it is asked, from the section's own lines. */
  askAnswer?: (r: FinderReading) => Promise<string | null>
  /** The players the typed words may mean, offered to pick. */
  askNames?: (text: string) => { id: string; name: string; text: string }[]
  /** The grains this side can be asked at, in the switch's order. Single innings only where the
   *  section reads its plays and the side is pitching (src/league/inningLines.ts). */
  grains?: FinderPer[]
  /** The section reads its play log, so a game or a season can ask the play-only counts (pickoffs,
   *  pitches seen). False on MLB, which has no plays. */
  plays?: boolean
  /** The section stores a season's tracking figures and hands them to its engine (`FinderOptions.stored`),
   *  so a whole season can ask them. False on MLB, which stores none. */
  stored?: boolean
  /** The players to pick from: one player at a game, a season or a pitcher's inning, and a batter and
   *  a pitcher at a plate appearance. Absent draws no player pickers. */
  picks?: FinderPlayerPicks
  /** The months the season on screen was played in (`finderMonths`), for the Month picker, empty
   *  while the games load. Absent draws no When row; a span the search set still shows as its chip. */
  months?: number[]
  /** Whether the season on screen had extra-inning games and doubleheaders (`finderGameKinds`), so the
   *  pickers offer only a kind of game that was played. Absent offers neither; a cut the search set
   *  still shows as its chip. */
  kinds?: { extra: boolean; dh: boolean }
  /** How many lines a question matches, on any side, from the same engine call that draws the board;
   *  null where the section cannot count it without a read it has not done. For the nearest questions
   *  a question that found nothing is offered (`finderNearMisses`). Absent offers none. */
  countFor?: (side: FinderBoardSide, q: FinderQuery) => number | null
  /** Asks a question on another side, which is the section's to switch (through the address). */
  askOn?: (side: FinderBoardSide, q: FinderQuery) => void
  /** The sides the section's board has, for a question that may belong on another. */
  sides?: FinderBoardSide[]
  /** Switches the side, which the section owns (it is in the address). Given, the card draws the
   *  side switch beside the grain's, and the section's bar leaves its own off. */
  onSide?: (side: FinderBoardSide) => void
  /** The section's Filters trigger, drawn in the Question card's header (on a phone, where the
   *  section's bar has nothing else to hold on Find). */
  filters?: React.ReactNode
  /** The year on screen ("2026"), said with a season question's count: a season row has no date of
   *  its own, so nothing on the answer said which season it was. */
  seasonLabel?: string
  /** The typed question's top three, in the search's own phone card (`SearchPreviewStrip`). */
  askPreview?: (r: FinderReading) => Promise<SearchPreview | null>
  /** The section's own who, where and when beyond the board's (WPBL's season and its playoffs), each a
   *  chip once set and an entry in "+ Add" until then: on a phone they were a Filters sheet of their
   *  own, a fourth way to change the question (owner, Dec 8, 2026). */
  extraScopes?: FinderScope[]
  /** The leaderboards' bar on a playing-time stat at the season grain ("Qualified" in the number's
   *  presets), in the stat's stored unit, or null where there is none. */
  qualifiedFor?: (field: string) => number | null
}) {
  const [allRows, setAllRows] = useState(false)
  const [fullTable, setFullTable] = useFullTable()
  // ONE PIECE OF THE QUESTION OPEN AT A TIME (src/ui/finderChips.tsx), anchored to the chip it came from.
  const [editing, setEditing] = useState<Editing | null>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const phone = usePhoneLayout()
  const edit = (e: React.SyntheticEvent<HTMLElement>, what: Editing) => {
    setAnchor(e.currentTarget); setEditing(what)
    // THE ANSWER STAYS IN VIEW WHILE A NUMBER CHANGES. The phone's sheet is short (`compact`), and the
    // chip goes to the top of the screen so the count and the first rows sit between it and the sheet:
    // the old sheet took the screen and left five rows of the answer the edit was changing.
    if (phone && what.kind === 'cond') {
      const top = e.currentTarget.getBoundingClientRect().top + window.scrollY - 12
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
    }
  }
  const closeEditor = () => setEditing(null)
  const clubOptions = (blank: string) => [{ value: '', label: blank }, ...clubs]
  // A PLAYER IS A QUESTION ON ITS OWN: "every trip to the plate between these two" or "every game
  // Sato pitched" asks no stat, and answers with the log rather than the examples.
  const hasConditions = query.conditions.length > 0 || hasPlayerFilter(side, query)
  const playerHere = !!picks && query.per !== 'pa' && finderPlayerApplies(side, query.per, query.byClub)

  // The When lists. A month the search set that the season on screen never played in still shows, so
  // the list never claims "Any month" over a span that is cutting the board. A run of days that is not
  // a month is its own chip (`cutChips`).
  const spanMonth = finderSpanMonth(query)
  const shownMonths = [...new Set([...(months ?? []), ...(spanMonth ? [spanMonth] : [])])].sort((a, b) => a - b)
  const monthOptions = [
    { value: '', label: 'Any month' },
    ...shownMonths.map(m => ({ value: String(m), label: FINDER_MONTH_NAMES[m - 1] })),
  ]
  const lastOptions = [
    { value: '', label: 'Every game' },
    ...[...new Set([1, 5, 10, 15, 20, ...(query.last ? [query.last] : [])])].sort((a, b) => a - b)
      .map(n => ({ value: String(n), label: n === 1 ? 'Last game' : `Last ${n} games` })),
  ]
  // A STRETCH, where the grain sums one (`finderStretchApplies`): a player's season cut to its best run.
  const stretchHere = finderStretchApplies(side, query)
  // EVERY SEASON AT ONCE (GameYearContext): a season question is each season or a career.
  const everySeason = useContext(GameYearContext)
  const careerHere = everySeason && query.per === 'season'
  const stretchOptions = [
    { value: '', label: 'Whole season' },
    ...[...new Set([3, 5, 7, 10, 15, 20, ...(query.stretch ? [query.stretch] : [])])].sort((a, b) => a - b)
      .map(n => ({ value: String(n), label: finderStretchText(n) })),
  ]

  const setCondition = (i: number, c: FinderCondition) =>
    onQuery({ ...query, conditions: query.conditions.map((x, j) => (j === i ? c : x)) })
  const season = query.per === 'season'
  const askWhole = (ex: FinderExample) => onQuery({ ...query, per: ex.per ?? 'game', conditions: ex.conditions })
  // A switch of grain keeps every condition the other grain can ask. "3+ home runs" means something
  // over a season too, and is a better start than an empty form; a rate has no meaning in one game,
  // so going back to games drops it. Bare, a season opens on its headline rate, since a season of
  // every line ranks nobody.
  // WHAT A SWITCH OF GRAIN LEFT BEHIND, said with a way back. "3-2 count" has no meaning over a
  // game, and it went without a word, so the answer changed under a question that looked the same
  // (Dec 5, 2026 audit). Held only until the question changes some other way.
  const [regrained, setRegrained] = useState<{ text: string; from: FinderQuery; to: FinderQuery } | null>(null)
  // Compared by the grain and conditions, since the section hands back its own copy of the query.
  const askedKey = (q: FinderQuery) => `${q.per}|${JSON.stringify(q.conditions)}`
  useEffect(() => { if (regrained && askedKey(query) !== askedKey(regrained.to)) setRegrained(null) }, [query, regrained])
  // A CUT THAT RECOUNTS THE SEASON TAKES THE STORED FIGURES OFF THE QUESTION, said with a way back as a
  // switch of grain is. "xwOBA .400 or better at home" has no answer: the stored xwOBA is the whole
  // season's (src/league/finder.ts, `finderStoredCut`), and kept, the condition would match nothing
  // under a question that looked answerable.
  const onQuery = (q: FinderQuery) => {
    const next = stored && finderStoredCut(side, q) ? withoutStored(side, q) : q
    if (next !== q) {
      const kept = new Set(next.conditions.map(c => c.field))
      const lost = describeFinderConditions(side, q, true)
        .filter(d => d.indices.some(i => !kept.has(q.conditions[i].field))).map(d => d.text)
      setRegrained({ text: lost.join(', '), from: query, to: next })
    }
    onQueryIn(next)
  }
  // The stored figures are offered where the question is a whole season's.
  const storedOn = stored && !finderStoredCut(side, query)
  const setPer = (per: FinderPer) => {
    if (per === query.per) return
    const kept = conditionsForPer(side, per, query.conditions, plays, per === 'season' && !!query.byClub)
    // The players go with the grain: a game's player is a plate appearance's batter or pitcher.
    const next = { ...finderPlayerAt(side, query, per), per, conditions: kept.length || per === 'game' ? kept : [defaultCondition(side, per)] }
    const keptFields = new Set(kept.map(c => c.field))
    const lost = describeFinderConditions(side, query, true)
      .filter(d => d.indices.some(i => !keptFields.has(query.conditions[i].field))).map(d => d.text)
    setRegrained(lost.length ? { text: lost.join(', '), from: query, to: next } : null)
    onQuery(next)
  }

  // HOW MANY AND WHEN. The line used to read the whole question back ("12 games where Strikeouts at
  // least 5, vs SF"), which the chips above it now say piece by piece, each removable; twice over, the
  // answer was the last thing on a line that wrapped to three on a phone.
  const who = whoFor(side, query.per, query.byClub)
  const noun = GRAIN_NOUN[query.per]
  const tallyTitle = `Most ${noun[1]} matching`
  const games_ = season ? (result.total === 1 ? who[0] : who[1])
    : result.total === 1 ? noun[0] : noun[1]
  const total = result.total.toLocaleString()
  // WHEN, beside how many: the first and the latest match across all of them, since the rows are the
  // top fifty by the stat and "when did it last happen" is half of a yes-or-no question. On the same
  // line rather than a line of its own, which the skeleton would have to guess the presence of.
  const span = finderSpanText(result.span)
  // THE ANSWER, not the question again: the chips above already say what was asked, so the line is how
  // many, when, and (where nobody did it twice) that, which used to be a card of its own under the list.
  const onceEach = result.tally.length > 0 && result.tally[0].games === 1
  const onceText = !season && onceEach
    ? (result.tally.length === 1 ? `1 ${who[0]}` : `${result.tally.length.toLocaleString()} ${who[1]}, once each`)
    : ''
  // ONE PLAYER ASKED ABOUT (owner, Dec 8, 2026): the card is titled with the name, or the matchup,
  // the line is their line for the question, and the "most" card goes, since one row ranks no one.
  // Known from the question, so the loading page is drawn the same way.
  const oneId = finderOnePlayer(side, query)
  const oneIds = !oneId ? [] : query.per === 'pa' ? [query.batterId, query.pitcherId].filter((x): x is string => !!x) : [oneId]
  const oneTitle = oneIds.map(id => picks?.name(id) ?? result.rows.find(r => r.player?.id === id)?.name ?? '').filter(Boolean).join(' vs ')
  const oneLine = oneId ? finderSumsText(side, query.per, result.total, result.sums) : null
  const summary = [oneLine ?? `${total} ${games_}`, season ? seasonLabel : null, span, oneId ? '' : onceText].filter(Boolean).join(' · ')
  const resultsTitle = oneId && oneTitle ? oneTitle : season ? 'Matching seasons' : `Matching ${noun[1]}`
  // The tally needs two players to rank. Before the answer lands only a one-player question knows
  // it will have one; a question that turns out to match one player drops the card under the list.
  const tallyShown = !season && !oneId && (loading || (result.total > 0 && !onceEach && result.tally.length > 1))
  // SHOWN, because a bar the reader did not set is a filter they cannot see. A label with its
  // definition behind an InfoDot, as every other board's qualifier is, rather than two sentences of
  // instructions above the table (house rule: labels, not narration). The way past it stays in the
  // definition, since "where is the 2-for-4 hitter" is one condition away.
  const qualifier = result.qualifier
    ? result.qualifier.field === 'pa'
      ? { label: `Qualified: ${result.qualifier.min}+ PA`, tip: `Seasons with at least ${result.qualifier.min} plate appearances, the leaderboards' bar. A plate appearances condition sets a different one.` }
      : result.qualifier.field === 'g'
        ? { label: `Qualified: ${result.qualifier.min}+ G`, tip: `Seasons with at least ${result.qualifier.min} games played, the leaderboards' bar. A games played condition sets a different one.` }
        : { label: `Qualified: ${displayFinderValue(side, 'ip', result.qualifier.min)}+ IP`, tip: `Seasons with at least ${displayFinderValue(side, 'ip', result.qualifier.min)} innings, the leaderboards' bar. An innings condition sets a different one.` }
    : null
  // The same words loading and loaded, so the row does not reflow when the answer lands. A game
  // question nearly always runs past the cap; a season one is a list of a few dozen at most, so it
  // names no count the skeleton would have to guess.
  const moreLabel = season
    ? `Show more ${who[1]}`
    : `Show ${loading || result.total > result.rows.length ? 'top' : 'all'} ${loading ? 50 : result.rows.length} ${noun[1]}`
  const shownRows = allRows ? result.rows : result.rows.slice(0, RESULT_CAP)
  // A yes-or-no answer comes back in date order (the engine's `flat`), and is drawn as that order:
  // the Game column marked, the rows numbered plainly rather than fifty-seven T-1s.
  const shownSort = sort ?? (result.flat ? { key: 'date', desc: false } : null)
  const ranks = finderRanks(side, result.rows, shownSort ?? { key: result.headlineField, desc: !finderLowerBetter(side, result.headlineField) })

  // Competition ranks over the games counts: 1, 1, 3.
  const tally = result.tally.slice(0, TALLY_SHOWN)
  const tallyItems: LeaderItem[] = tally.map(t => ({
    ...tallyParts(t),
    rank: tally.findIndex(x => x.games === t.games) + 1,
    tied: tally.filter(x => x.games === t.games).length > 1,
    value: String(t.games),
    valueNote: `of ${t.played}`,
  }))
  // NOBODY TWICE IS AN ANSWER, and a ranking buries it. Four rows all reading "T-1, 1" say only that
  // every match was a different player, under a title promising a leader: the answer line says it
  // (`onceText`), and the card goes.

  const tableRem = tableMinRem(finderColumns(side, query).map(col => ({ unit: col.unit, count: finderPlainCount(side, col.key) })), query.per,
    query.per === 'season' && !!query.stretch && finderStretchApplies(side, query), everySeason, careerHere && !query.career,
    query.per === 'inning' && side === 'hitting')
  // WHAT EACH COLUMN IS. "R2", "RS" and "ON" are this board's own, and a header's `title` never shows
  // on a touchscreen, where the phone row leads with one of them ("3 RS"). One key per table, as a
  // definition behind the card's InfoDot, rather than a dot on every header.
  const columns = finderColumns(side, query)
  const columnKey = columns.map(c => `${c.unit}: ${c.label}`).join(' · ')
  // AN ERA BY THE BATTER'S SIDE OR THE INNING is summed from the trips, each run charged to the one
  // its runner reached on (`chargeRuns`), which is not where a reader would guess it lands: a run
  // driven in by a right-handed batter off a runner who walked as a lefty counts against lefties.
  // Said in the same dot, so the card's head is the same box loading and loaded.
  const eraCut = side === 'pitching' && query.per === 'season' && columns.some(c => c.key === 'era')
    && (!!query.hand || query.conditions.some(c => c.field === 'inn'))
  const columnInfo = eraCut ? [columnKey, `ERA ${query.hand ? `vs ${query.hand === 'L' ? 'left' : 'right'}-handed batters` : 'by inning'}: runs count against the batter who reached base.`] : columnKey
  const tableOn = `@container finder-main (min-width: ${tableRem}rem)`
  const besideRem = tableRem + PANE_GAP_REM + TALLY_REM
  const tallyBeside = `@container finder-main (min-width: ${besideRem}rem)`
  // Under the table but with the width for two of it, the tally runs down two columns: one column
  // across a wide desktop is ten names with a screen of nothing between each and its count.
  const tallySplit = `@container finder-main (min-width: ${2 * TALLY_REM + 2}rem) and (max-width: ${besideRem - 0.01}rem)`

  // THE WHO, WHERE AND WHEN, each one list of choices: a chip once set, an entry in "+ Add" until then.
  // `''` in a list is "any", which clears it.
  const scopes: Scope[] = [
    ...(playerHere ? [{ key: 'player', label: 'Player', text: query.playerId ? picks!.name(query.playerId) : null,
      groups: [{ label: '', options: [{ value: '', label: 'Any player' }] }, ...picks!.players], value: query.playerId ?? '',
      pick: (v: string) => onQuery({ ...query, playerId: v || null }) }] : []),
    { key: 'team', label: 'Team', text: query.teamId ? `For ${clubAbbr(query.teamId)}` : null,
      groups: [{ label: '', options: clubOptions('Any team') }], value: query.teamId ?? '', pick: v => onQuery({ ...query, teamId: v || null }) },
    { key: 'opp', label: 'Opponent', text: query.oppId ? `Vs ${clubAbbr(query.oppId)}` : null,
      groups: [{ label: '', options: clubOptions('Any opponent') }], value: query.oppId ?? '', pick: v => onQuery({ ...query, oppId: v || null }) },
    { key: 'venue', label: 'Home or away', text: query.venue === 'home' ? 'At home' : query.venue === 'away' ? 'On the road' : null,
      groups: [{ label: '', options: [{ value: 'any', label: 'Home or away' }, { value: 'home', label: 'At home' }, { value: 'away', label: 'On the road' }] }],
      value: query.venue, pick: v => onQuery({ ...query, venue: (v || 'any') as FinderVenue }) },
    ...(months != null ? [{ key: 'month', label: 'Month', text: spanMonth ? FINDER_MONTH_NAMES[spanMonth - 1] : null,
      groups: [{ label: '', options: monthOptions }], value: spanMonth ? String(spanMonth) : '',
      pick: (v: string) => onQuery({ ...query, ...(v ? finderMonthSpan(Number(v)) : { from: null, to: null }) }) },
    { key: 'last', label: 'Last games', text: query.last ? (query.last === 1 ? 'Last game' : `Last ${query.last} games`) : null,
      groups: [{ label: '', options: lastOptions }], value: query.last ? String(query.last) : '',
      pick: (v: string) => onQuery({ ...query, last: v ? Number(v) : null }) }] : []),
    ...(kinds?.extra ? [{ key: 'extra', label: 'Extra innings', text: query.extra ? 'Extra innings' : null,
      groups: [{ label: '', options: [{ value: '', label: 'Any game' }, { value: '1', label: 'Extra innings' }] }], value: query.extra ? '1' : '',
      pick: (v: string) => onQuery({ ...query, extra: v ? true : null }) }] : []),
    ...(kinds?.dh ? [{ key: 'dh', label: 'Doubleheaders', text: query.dh ? finderDhText(query.dh) : null,
      groups: [{ label: '', options: [{ value: '', label: 'Any game' }, ...(['any', 1, 2] as const).map(d => ({ value: String(d), label: finderDhText(d) }))] }],
      value: query.dh ? String(query.dh) : '',
      pick: (v: string) => onQuery({ ...query, dh: v === 'any' ? 'any' : v === '1' ? 1 : v === '2' ? 2 : null }) }] : []),
    ...(careerHere ? [{ key: 'career', label: 'Seasons', text: query.career ? 'Career' : null,
      groups: [{ label: '', options: [{ value: '', label: 'Each season' }, { value: '1', label: 'Career' }] }], value: query.career ? '1' : '',
      pick: (v: string) => onQuery({ ...query, career: v ? true : null }) }] : []),
    ...(stretchHere ? [{ key: 'stretch', label: 'Stretch', text: query.stretch ? finderStretchText(query.stretch) : null,
      groups: [{ label: '', options: stretchOptions }], value: query.stretch ? String(query.stretch) : '',
      pick: (v: string) => onQuery({ ...query, stretch: v ? Number(v) : null }) }] : []),
    // THE MATCHUP, only where a line names both players: a plate appearance. A hitter's season is
    // summed from those, so it can be against one pitcher (`seasonFromPas`).
    ...(picks && plays && query.per === 'pa' ? [{ key: 'bat', label: 'Batter', text: query.batterId ? `By ${picks.name(query.batterId)}` : null,
      groups: [{ label: '', options: [{ value: '', label: 'Any batter' }] }, ...picks.batters], value: query.batterId ?? '',
      pick: (v: string) => onQuery({ ...query, batterId: v || null }) }] : []),
    ...(picks && plays && finderPitcherApplies(side, query.per) ? [{ key: 'pit', label: 'Pitcher', text: query.pitcherId ? `Against ${picks.name(query.pitcherId)}` : null,
      groups: [{ label: '', options: [{ value: '', label: 'Any pitcher' }] }, ...picks.pitchers], value: query.pitcherId ?? '',
      pick: (v: string) => onQuery({ ...query, pitcherId: v || null }) }] : []),
    ...extraScopes,
  ]
  // THE CUTS ONLY THE SEARCH SETS: a run of days and the other player's arm, whose chip is the one way
  // to take them off. A whole month and the last N games are scopes above.
  // A kind of game or a stretch is a scope where its picker is drawn, and a chip of its own where not.
  const cutChips = describeFinderCuts(side, query).filter(c => c.key === 'hand' || (c.key === 'span' && spanMonth == null)
    || (c.key === 'extra' && !kinds?.extra) || (c.key === 'dh' && !kinds?.dh) || (c.key === 'career' && !careerHere))
  const chips: { key: string; text: string; remove: () => void; open?: (e: React.SyntheticEvent<HTMLElement>) => void }[] = [
    ...describeFinderConditions(side, query, true).map(p => ({
      key: `c${p.indices.join('-')}`, text: p.text,
      remove: () => onQuery({ ...query, conditions: query.conditions.filter((_, j) => !p.indices.includes(j)) }),
      open: (e: React.SyntheticEvent<HTMLElement>) => edit(e, { kind: 'cond', indices: p.indices }),
    })),
    ...scopes.filter(sc => sc.text).map(sc => ({
      key: sc.key, text: sc.text!, remove: () => sc.pick(''),
      open: (e: React.SyntheticEvent<HTMLElement>) => edit(e, { kind: 'scope', key: sc.key }),
    })),
    ...cutChips.map(c => ({
      key: c.key, text: c.text,
      remove: () => onQuery(c.key === 'span' ? { ...query, from: null, to: null } : { ...query, [c.key]: null }),
    })),
    // The other end first ("lowest avg with RISP"), which only the search sets: its chip is the one
    // way back to the stat's good end.
    ...(query.order && query.conditions.length ? [{
      key: 'order', text: query.order === 'asc' ? 'Lowest first' : 'Highest first',
      remove: () => onQuery({ ...query, order: null }),
    }] : []),
  ]
  const canAdd = query.conditions.length < MAX_CONDITIONS
  // Asked only once the answer is a zero, and only of sides the section can switch to.
  const nearMisses = useMemo(() => (!loading && result.total === 0 && hasConditions && countFor
    ? finderNearMisses(side, query, askOn ? sides : [side], countFor) : []),
  [loading, result.total, hasConditions, countFor, side, query, askOn, sides])
  const clearAll = () => {
    onQuery({ ...query, conditions: [], batterId: null, pitcherId: null, playerId: null,
      teamId: null, oppId: null, venue: 'any', ...finderCutsOf({}) })
    // The section's own pieces are chips like the rest, so Clear takes them too.
    for (const sc of extraScopes) if (sc.text) sc.pick('')
  }
  const anything = chips.length > 0
  const resultsRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLDivElement>(null)
  // ASKED FROM THE PHONE'S PANEL, THE ANSWER IS WHERE IT LANDS: the panel closes over the top of the
  // card, and the results were a scroll away under the question.
  const askAndShow = (r: FinderReading) => {
    onAsk?.(r)
    if (phone) setTimeout(() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0)
  }
  // `/` ONCE A QUESTION IS ASKED opens "+ Add", where the box now is (the box's own `/` before that).
  useEffect(() => {
    if (phone || !anything || !parse) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (!addRef.current) return
      if (document.documentElement.hasAttribute('data-modal-open')) return
      // Captured and stopped, as the box's own `/` is: the site search's `/` listens on the window too.
      e.preventDefault()
      e.stopPropagation()
      setAnchor(addRef.current); setEditing({ kind: 'add' })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [phone, anything, parse])

  // What the open editor is, and the count the sheet says as the edits land.
  const editedScope = editing?.kind === 'scope' ? scopes.find(sc => sc.key === editing.key) ?? null : null
  const editedConds = editing?.kind === 'cond' ? editing.indices.filter(i => i < query.conditions.length) : []
  const surfaceTitle = editing?.kind === 'add' ? 'Add'
    : editedScope ? editedScope.label
    // The chip's own words, which change as the number does: the stat alone is the field under it.
    : editedConds.length ? describeFinderConditions(side, query, true).find(p => p.indices.includes(editedConds[0]))?.text ?? ''
    : ''
  const countText = loading ? '' : `${total} ${games_}`
  const editor = (
    <ChipSurface anchor={anchor} open={!!editing && (editing.kind !== 'cond' || editedConds.length > 0) && (editing.kind !== 'scope' || !!editedScope)}
      onClose={closeEditor} title={surfaceTitle} count={hasConditions ? countText : undefined} compact={editing?.kind === 'cond'}>
      {editing?.kind === 'add' && (
        <AddMenu side={side} per={query.per} plays={plays} stored={storedOn} byClub={!!query.byClub}
          top={parse && onAsk ? (
            <AddAskBox side={side} per={query.per} parse={parse} clubAbbr={clubAbbr} name={picks?.name} onAsk={onAsk} asking
              answer={askAnswer} preview={askPreview} names={askNames} onDone={closeEditor} />
          ) : undefined}
          scopes={scopes.filter(sc => !sc.text).map(sc => ({ key: sc.key, label: sc.label }))}
          onScope={key => setEditing({ kind: 'scope', key })}
          onStat={field => {
            if (!canAdd) return
            onQuery({ ...query, conditions: [...query.conditions, startCondition(side, field)] })
            setEditing({ kind: 'cond', indices: [query.conditions.length] })
          }} />
      )}
      {editedScope && (
        <ChoiceList groups={editedScope.groups} value={editedScope.value} searchLabel={`Find a ${editedScope.label.toLowerCase()}`}
          onPick={v => { editedScope.pick(v); closeEditor() }} />
      )}
      {editedConds.map((i, n) => (
        <Box key={i} sx={n > 0 ? { mt: 2, pt: 2, borderTop: '1px solid', borderColor: 'divider' } : undefined}>
          <ConditionEditor side={side} per={query.per} plays={plays} stored={storedOn} byClub={!!query.byClub} condition={query.conditions[i]}
            presets={numberPresets(side, query.per, query.conditions[i].field, qualifiedFor)}
            onChange={c => setCondition(i, c)}
            onRemove={() => { onQuery({ ...query, conditions: query.conditions.filter((_, j) => !editedConds.includes(j)) }); closeEditor() }} />
        </Box>
      ))}
    </ChipSurface>
  )

  // THE SECOND "BY" SWITCH, where the grain has both: fielding by the inning is a fielder's or a
  // team's (the log places most plays on a fielder, and a team's half counts every one), and a season
  // at the plate is a player's or a team's (a team's carries its two-out runs, which no player's can).
  // A season pitched is a staff's too, where the plays are read to sum it from the trips.
  const byClub = side === 'fielding' && query.per === 'inning'
    ? { label: 'Innings by', options: [{ value: 'fielder', label: 'Fielders' }, { value: 'club', label: 'Teams' }], value: query.byClub ? 'club' : 'fielder',
      pick: (v: string) => onQuery({ ...query, byClub: v === 'club', playerId: v === 'club' ? null : query.playerId,
        conditions: v === 'club' ? query.conditions.filter(c => c.field !== 'pos') : query.conditions }) }
    : query.per === 'season' && (side === 'hitting' || (side === 'pitching' && plays))
      ? { label: 'Seasons by', options: [{ value: 'player', label: 'Players' }, { value: 'club', label: 'Teams' }], value: query.byClub ? 'club' : 'player',
        pick: (v: string) => onQuery({ ...query, byClub: v === 'club', playerId: v === 'club' ? null : query.playerId,
          conditions: conditionsForPer(side, 'season', query.conditions, plays, v === 'club') }) }
      : null
  const sideOptions = sides.map(s => ({ value: s, label: SIDE_LABEL[s] }))
  const grainOptions = grains.map(per => ({ value: per, label: GRAIN_SHORT[per] }))
  const sideHere = !!onSide && sides.length > 1

  // "QUESTION", NOT "SEARCH": the toolbar's search is a different tool, and the card holding a
  // question under the Find tab was the second thing on the screen called Search (Nov 10, 2026 audit).
  // ONE WAY TO CHANGE THE QUESTION (owner, Dec 8, 2026): the box starts one; once asked, the chips are
  // the question, a tap edits one, and "+ Add" holds the box at the top of its picker. There were four
  // ways in: the box, "+ Add", a Filters sheet and each chip's own menu. The section's Filters fold into
  // "+ Add" (`extraScopes`); a section still handing one in gets it in the header.
  const question = (
    <SectionCard title="Question" frameless action={filters ? <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>{filters}</Box> : undefined}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pt: 0.5 }}>
        {/* WHAT IS SEARCHED, THEN AT WHAT GRAIN, in one row: the two choices a game finder starts with
            ("pitching, single games"), first because they change what every piece under them means.
            The side was the Stats bar's switch until Nov 10, 2026, with Overall drawn there disabled
            since Find has no both-ways line: a dead option on the first control of a tool, and a
            question split between the bar and the card. The bar leaves it off on Find (onSide).
            ON A PHONE, ONE LINE OF MENUS: the three switches as pills were three rows of different
            widths, a third of the screen before the first answer. A native select is the phone's
            own picker, and "Hitting, Seasons, Players" reads as the question it is. */}
        <Box sx={{ display: { xs: 'flex', sm: 'none' }, flexWrap: 'wrap', alignItems: 'center', gap: 0.75 }}>
          {/* AS WIDE AS THE CHOICE SHOWING (`fitChoice`): a native select is as wide as its longest
              option, so "PAs" sat in a box sized for "Team games" (Dec 5, 2026 audit). */}
          {sideHere && <FilterSelect value={side} options={sideOptions} onChange={v => onSide!(v as FinderBoardSide)} active={false} ariaLabel="Side" fitChoice />}
          <FilterSelect value={query.per} options={grainOptions} onChange={v => setPer(v as FinderPer)} active={false} ariaLabel="Search by" fitChoice />
          {byClub && <FilterSelect value={byClub.value} options={byClub.options} onChange={byClub.pick} active={false} ariaLabel={byClub.label} fitChoice />}
        </Box>
        <Box sx={{ display: { xs: 'none', sm: 'flex' }, flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 1 }}>
          {sideHere && (
            <Box role="group" aria-label="Side" sx={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
              <PillGroup options={sideOptions} value={side} onChange={v => onSide!(v as FinderBoardSide)} />
            </Box>
          )}
          <Box role="group" aria-label="Search by" sx={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            <PillGroup options={grainOptions} value={query.per} onChange={v => setPer(v as FinderPer)} />
          </Box>
          {byClub && (
            <Box role="group" aria-label={byClub.label} sx={{ alignSelf: 'flex-start' }}>
              <PillGroup options={byClub.options} value={byClub.value} onChange={byClub.pick} />
            </Box>
          )}
        </Box>
        {/* THE BOX FIRST ON A PHONE: typing the question is how a phone starts one, and the menus
            above are how it is corrected. Only until something is asked; then it is "+ Add"'s. */}
        {parse && onAsk && !anything && (
          <Box sx={{ order: { xs: -1, sm: 0 } }}>
            <AskBox side={side} per={query.per} parse={parse} clubAbbr={clubAbbr} name={picks?.name} onAsk={askAndShow} asking={false}
              answer={askAnswer} preview={askPreview} names={askNames} shortcut />
          </Box>
        )}
        {/* THE QUESTION, A CHIP A PIECE: a tap opens that piece, its ✕ drops it, and "+ Add" offers the
            box, a stat, or a who, where or when. Every condition is AND, which the chips in one row say. */}
        <Box role="group" aria-label="Question" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}>
          {chips.map(c => <QuestionChip key={c.key} text={c.text} onRemove={c.remove} onEdit={c.open} />)}
          {(canAdd || scopes.some(sc => !sc.text)) && (
            <Box ref={addRef} {...pressable(e => edit(e, { kind: 'add' }))} aria-haspopup="dialog" sx={{
              // Solid, not dashed: a dashed chip read as an empty slot waiting to be filled rather than
              // a button (Nov 10, 2026 audit). The accent ink says it acts, as Copy link does.
              ...textButtonSx, minHeight: chromePx(30), gap: 0.5, border: '1px solid', borderColor: CARD_BORDER, color: ACCENT_EDGE,
              ...hoverOnly({ borderColor: ACCENT_EDGE }),
            }}>+ Add</Box>
          )}
        </Box>
        {/* CLEAR AND THE LINK, one small row under the question they act on. */}
        {anything && (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.25, mt: -0.5 }}>
            <Box {...pressable(clearAll)} sx={{ ...textButtonSx, minHeight: chromePx(30) }}>Clear</Box>
            <CopyLink />
          </Box>
        )}
        {regrained && (
          <Box aria-live="polite" sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Dropped: {regrained.text}
            </Typography>
            <Box {...pressable(() => { const back = regrained.from; setRegrained(null); onQuery(back) })}
              sx={{ ...textButtonSx, minHeight: chromePx(30), color: ACCENT_EDGE, flexShrink: 0 }}>Undo</Box>
          </Box>
        )}
      </Box>
      {editor}
    </SectionCard>
  )

  // The way into the grid and back, where the list stands in for it: the Stats board's own switch,
  // and the same choice (src/ui/fullTable.ts).
  const gridSwitch = (
    <Box sx={{ display: 'flex', justifyContent: 'flex-end', pt: 1, [tableOn]: { display: 'none' } }}>
      <Box {...pressable(() => setFullTable(!fullTable))} sx={{
        ...FOCUS_RING, flexShrink: 0, cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center',
        minHeight: chromePx(34), px: 1.25, borderRadius: 999, border: '1px solid', borderColor: CARD_BORDER,
        fontSize: TYPE_SCALE.meta, fontWeight: 800, color: ACCENT_EDGE,
      }}>{fullTable ? 'Ranked list' : 'Full table'}</Box>
    </Box>
  )

  const table = (
    <FinderTable side={side} query={query} rows={shownRows} ranks={ranks} sort={shownSort} onSort={onSort}
      headlineField={result.headlineField} clubAbbr={clubAbbr} rowParts={rowParts} loading={loading} wide={tableOn} list={!fullTable} one={!!oneId} />
  )

  return (
    /* LEFT-ALIGNED WITH THE PAGE. The board starts where the tabs and the controls bar above it
       start; centered, it sat 300px in from them on a desktop and read as a different page. Below
       `md` it keeps the ordinary board column's cap, so a tablet's form does not stretch across. */
    // ONE LAYOUT ON EVERY SIDE: the question over the answers. The question moved into a pinned rail
    // beside them once the board was wide enough for both, which at the page's 1260px cap only a
    // five-column table ever was, so Fielding alone drew it and looked like another board (Nov 9,
    // 2026 audit). The folded chips keep the question in reach above the answers instead.
    <Box sx={{ width: '100%' }}>
      <Box sx={{
        display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignItems: 'start',
        gap: { xs: 1.5, sm: 2 }, maxWidth: { xs: BOARD_COLUMN, md: 'none' },
      }}>
        <Box sx={{ minWidth: 0 }}>
          {question}
        </Box>

        <Box ref={resultsRef} sx={{ minWidth: 0, containerType: 'inline-size', containerName: 'finder-main', scrollMarginTop: 'calc(var(--app-header-h, 0px) + 8px)' }}>
          {!hasConditions ? (
            <ExampleGrid side={side} grains={grains} examples={examples} count={exampleCount} counted={exampleCounted} href={exampleHref}
              onPick={askWhole} />
          ) : (
          <Box sx={{
            display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignItems: 'start', gap: { xs: 1.5, sm: 2 },
            ...(!tallyShown ? {} : { [tallyBeside]: { gridTemplateColumns: `minmax(0, 1fr) ${TALLY_REM}rem`, columnGap: `${PANE_GAP_REM}rem` } }),
          }}>
            {/* A no-break space while loading: a plain one collapses, and the line with it. */}
            <SectionCard frameless title={resultsTitle} subtitle={loading ? String.fromCharCode(160) : summary}
              titleAdornment={<InfoDot label="Columns" text={columnInfo} />}>
              {!loading && qualifier && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, pb: 1 }}>
                  <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>{qualifier.label}</Typography>
                  <InfoDot text={qualifier.tip} label="Qualified" />
                </Box>
              )}
              {loading ? (
                <>
                  {table}
                  {/* The expand row a season's worth of matches always brings, so the card does not grow
                      by it when they land and push the tally under it on a phone. */}
                  <ExpandRow flush expanded={false} moreLabel={moreLabel} onToggle={() => {}} />
                  {gridSwitch}
                </>
              ) : result.rows.length === 0 ? (
                <Box sx={{ py: 2 }}>
                  {/* THE COUNT SEARCHED is what separates "nobody has done this" from "your filters
                      left nothing to look at", so it stays, as a label rather than advice. The zero
                      itself is the subtitle's ("0 games where…"); a "No games" here said it twice. */}
                  <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
                    {result.searched.toLocaleString()} {season
                      ? (result.searched === 1 ? who[0] : who[1])
                      : (result.searched === 1 ? noun[0] : noun[1])} searched
                  </Typography>
                  {/* THE NEAREST QUESTIONS WITH AN ANSWER, each with its count, so a zero is a place
                      to go from rather than a dead end (src/league/finderNearMiss.ts). */}
                  {nearMisses.length > 0 && (
                    <Box role="group" aria-label="Closest" sx={{ pt: 1.75 }}>
                      <SectionLabel>Closest</SectionLabel>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                        {nearMisses.map(m => {
                          const many = m.total !== 1
                          const unit = season ? whoFor(m.side, query.per, query.byClub)[many ? 1 : 0] : noun[many ? 1 : 0]
                          return (
                            <Box key={m.text} {...pressable(() => (m.side === side ? onQuery(m.query) : askOn?.(m.side, m.query)))} sx={{
                              ...FOCUS_RING, display: 'inline-flex', alignItems: 'baseline', gap: 0.75, minHeight: chromePx(32), px: 1.25, py: 0.5,
                              borderRadius: 999, border: '1px solid', borderColor: CARD_BORDER, cursor: 'pointer', userSelect: 'none',
                              fontSize: TYPE_SCALE.meta, ...hoverOnly({ borderColor: ACCENT_EDGE }),
                            }}>
                              <Box component="span" sx={{ fontWeight: 800, color: ACCENT_EDGE }}>{m.text}</Box>
                              <Box component="span" sx={{ color: 'text.secondary', fontWeight: 600, whiteSpace: 'nowrap' }}>{m.total.toLocaleString()} {unit}</Box>
                            </Box>
                          )
                        })}
                      </Box>
                    </Box>
                  )}
                </Box>
              ) : (
                <>
                  {table}
                  {result.rows.length > RESULT_CAP && (
                    <ExpandRow flush expanded={allRows}
                      moreLabel={moreLabel}
                      onToggle={() => setAllRows(v => !v)} />
                  )}
                  {/* The engine caps what it returns, so a question matching half the league does not
                      hand the page six hundred rows. Said once the reader has expanded to the cap, since
                      a list that stops at fifty with nothing explaining it reads as the answer. */}
                  {allRows && result.total > result.rows.length && (
                    <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', textAlign: 'center', pt: 1 }}>
                      Top {result.rows.length} of {total}
                    </Typography>
                  )}
                  {gridSwitch}
                </>
              )}
            </SectionCard>

            {/* THE SECOND ANSWER, and the more interesting one. The list says when it happened; this
                says who does it, which is the question behind most of the questions people bring. Free
                once the matching is done, on the Leaders board's card so it reads as those rows do.
                "of 11" beside a count is the player's appearances in the games searched, which is
                what separates doing it a lot from playing a lot. */}
            {/* Nothing matched, nobody to rank: the card said "None" under the line that already says 0. */}
            {!tallyShown ? null : loading
              ? <LeaderCardSkeleton title={tallyTitle} rows={TALLY_SHOWN} seeAll={false} splitWhen={tallySplit} />
              : <LeaderCard title={tallyTitle} empty="None" items={tallyItems} splitWhen={tallySplit} />}
          </Box>
          )}
        </Box>
      </Box>
    </Box>
  )
}
