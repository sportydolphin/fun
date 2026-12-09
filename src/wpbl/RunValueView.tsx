import { useDark } from '../ui/useDark'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Typography, CircularProgress, useMediaQuery } from '@mui/material'
import {
  fetchWpblAllRunValuePlays, fetchWpblAllPlayers,
  getCachedWpblAllRunValuePlays, getCachedWpblAllPlayers,
} from './api'
import {
  BASE_ROW_ORDER, BASE_SHORT, buildRunExpectancy, describeState, eventValues, reOf, workedExample,
  fmtRe, fmtRunValue, playRunValues, runValueLeaders, stealEconomy,
  type ReTable, type WorkedExample,
} from './derive/runExpectancy'
import { basesLine, seasonValueBoards } from './derive/seasonValue'
import { PlayValueCard, StealCard } from './PlayValue'
import { wpblAccentFg } from './constants'
import { SectionCard, LeaderRow, leaderPlaces, ExpandRow, chromePx, BaseDiamond, BOARD_COLUMN, BOARD_COLUMN_WIDE } from './ui'
import { useExperiments } from '../ExperimentsContext'
import CountBoard from './CountBoard'
import TakeSwingBoard from './TakeSwingBoard'
import { countValues } from './derive/countValue'
import { fullCountSwing, takeSwingSplit } from './derive/pitchValue'
import { pitchQualifiers } from './derive/pitches'
import { wpblQualifiers } from './stats'
import type { WpblBattingLine, WpblGame, WpblPlayer, WpblTeam } from './types'
import { typePx } from '../ui/scale'
import { InfoDot } from '../ui/InfoDot'
import { useWpblSeason } from './SeasonContext'
import { TYPE_SCALE } from '../ui/card'
import { formatGameLineLabel } from '../ui/gameLine'
import { ordinal } from '../lib/format'

// The run-value board: what each situation in a game is worth, and who has added the most runs
// moving between them.
//
// It sits beside Season and Pitch by pitch on the Stats tab's source axis for the same reason
// they sit beside each other: same season, different question. Season counts what happened,
// Pitch by pitch counts what each pitch did, and this one prices what each play was worth in
// runs. The arithmetic is all in derive/runExpectancy.ts; what lives here is the drawing.
//
// ONE BOARD, AND NO LIST OF THE SEASON'S BIGGEST PLAYS. Ten rows of narrative, each needing the
// situation it happened in to make sense of the number beside it, is the most interesting thing
// here to somebody who already knows what run value is and the least useful to everybody else.
// The season leaderboard answers "who is good", which is the question people bring, and it
// carries the section on its own.
//
// AND ONE EXPLANATION, WHICH IS WHY THIS FILE OWNS IT. The 24-situation table, the leadoff
// anchor, one play worked through in a ledger, and the formula in words are one idea. Split
// across two surfaces, a reader who wants to know where a number came from meets the table
// without the arithmetic in one place and the arithmetic without the table in another, with
// nothing on either saying the other half exists. So they are one card, in the order the idea
// is built: a situation is worth something, a play is worth what it changed, here is one. The
// measurements these prices rest on live on this board too; see PlayValue.tsx for what the
// traffic said. If a third surface ever needs to explain run value, it links here.
//
// WHAT A PHONE SEES FIRST IS THE PLAYERS. With the explanation first, the board a fan actually
// wants (who is having the best season) sits two full screens below how it was calculated,
// which is the wrong way round for every reader who is not already convinced. Run value is
// jargon-prone enough that it cannot open cold, but the fix for that is one sentence, not five.
//
// So the order is: one line of what this is, the leaderboard, and a shut card holding the whole
// explanation. Nobody has to read any of that to use the board, and it is one tap away for
// anyone who wants it.
//
// THE TABLE IS NOT THE OPENING ACT. A 24-cell grid of two-decimal numbers is the most
// expert-looking thing on the section, and a fan who came to see who is having a good season
// and meets a spreadsheet leaves. The one-line intro carries the idea on its own, quoting the
// unit inline, which is as much as a casual reader ever needs. The grid stays for the reader who
// wants it, one tap away and remembered, inside step 1 where it is the evidence for a sentence
// rather than a spreadsheet on its own with a caption.
//
// WRITTEN FOR SOMEONE WHO KNOWS WHAT AN RBI IS AND NOTHING BEYOND IT. This is a young league
// whose audience is mostly new to it, and run expectancy is the most jargon-prone idea on the
// section. So: no "base-out state", no "RE24", no "-23" down the side of the table, and every
// board says what it is measuring in a sentence before it shows a number.
//
// EVERYTHING IS MEASURED FROM THIS LEAGUE'S OWN PLAYS, which is worth saying on the page and
// not just in a comment: this is the WPBL's own run environment, seven innings and about 15
// runs a game, and a reader who has seen a run-expectancy table before would otherwise assume
// these were the familiar numbers. Say where they come from, not what they are unlike. Pricing
// them against the majors in the same sentence gives a fan of this league nothing to do with
// it, and invites the section to be read as a comparison to another league rather than as a
// record of this one. Do not add it.

// ── The table ────────────────────────────────────────────────────────────────────
//
// Rows are runners and columns are outs, which is the way round a fan reads a situation
// ("bases loaded, two out"), and the way that fits eight labels down a phone rather than
// across one.
//
// EACH ROW IS DRAWN, NOT ONLY SPELLED. "1st & 3rd" has to be read; a diamond with two corners
// filled is recognized, because it is the same shape the scoreboard has been showing all game
// and the same one the live strip draws at the top of a game page. Eight rows of that is the
// difference between a spreadsheet and a table you can find your way around, on the most
// expert-looking thing in the section.
//
// AND IT IS WHAT LETS THE WORDS GO ON A PHONE. The written label is the widest thing in the
// left column, and with it the grid overflows its card and scrolls sideways at 375px: a 24-cell
// table whose first column you have to scroll back to. Below `sm` the diamond stands alone and
// the grid fits. Nothing is lost to a screen reader, which never reads the fill anyway and
// gets the phrase off the glyph's own accessible name.
//
// Every cell carries its own sample. With one season of a four-team league the common states
// are known twenty times better than the rare ones, and a grid of tidy two-decimal numbers
// implies a uniformity that does not exist. The count is the honest part of the cell. Since Dec
// 2026 a rare cell also leans on the rest of the table (src/league/reModel.ts), which is what keeps
// a ten-time cell from reading higher than its neighbor with a runner more; the count still says
// how much of the number is its own.
function ReGrid({ table, accent }: { table: ReTable; accent: string }) {
  const max = Math.max(...table.cells.flat().map(c => c.re ?? 0), 0.01)
  return (
    <Box sx={{ overflowX: 'auto', display: 'flex' }}>
      <Box sx={{
        display: 'grid', gridTemplateColumns: 'auto repeat(3, minmax(56px, 1fr))',
        flex: 1, minWidth: chromePx(250),
      }}>
        <Box />
        {[0, 1, 2].map(o => (
          <Box key={o} sx={{
            fontSize: TYPE_SCALE.caption, fontWeight: 800, textTransform: 'uppercase', letterSpacing: typePx(0.6),
            color: 'text.secondary', textAlign: 'center', pb: 0.5,
          }}>{o} out{o === 1 ? '' : 's'}</Box>
        ))}

        {BASE_ROW_ORDER.map((bases, row) => (
          <Box key={bases} sx={{ display: 'contents' }}>
            <Box sx={{
              display: 'flex', alignItems: 'center', gap: 0.9, pr: { xs: 0.75, sm: 1.25 },
              whiteSpace: 'nowrap',
              fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary',
              borderTop: row === 0 ? 'none' : '1px solid', borderColor: 'divider',
            }}>
              {/* `chrome`, not `none`: this one is art sitting in the page beside the badges and
                  portraits that already scale that way, and unlike the live strip it is the
                  only thing in its column below `sm`. 22px is the size at which three corners
                  are still countable at arm's length. */}
              <BaseDiamond
                first={!!(bases & 1)} second={!!(bases & 2)} third={!!(bases & 4)}
                size={22} scale="chrome" color={accent}
              />
              {/* Hidden rather than dropped, so the diamond keeps the row's full accessible
                  name on every screen and this is only the visible half. */}
              <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                {BASE_SHORT[bases]}
              </Box>
            </Box>
            {[0, 1, 2].map(outs => {
              const cell = table.cells[outs][bases]
              return (
                <Box key={outs} sx={{
                  position: 'relative', px: 0.5, py: 0.6, textAlign: 'center',
                  display: 'flex', flexDirection: 'column', justifyContent: 'center',
                  borderTop: row === 0 ? 'none' : '1px solid',
                  borderLeft: '1px solid', borderColor: 'divider',
                }}>
                  {/* A wash proportional to the value, so the shape of the table reads before
                      any single number does. Behind the text rather than on it: the numbers
                      are the information and must keep their contrast. */}
                  <Box sx={{
                    position: 'absolute', inset: 0, bgcolor: accent,
                    opacity: cell.re == null ? 0 : 0.06 + 0.18 * (cell.re / max),
                    pointerEvents: 'none',
                  }} />
                  <Typography sx={{
                    position: 'relative', fontSize: TYPE_SCALE.body, fontWeight: 800,
                    fontVariantNumeric: 'tabular-nums',
                    color: cell.re == null ? 'text.disabled' : 'text.primary',
                  }}>{fmtRe(cell.re)}</Typography>
                  <Typography sx={{
                    position: 'relative', fontSize: TYPE_SCALE.caption, color: 'text.disabled',
                    fontVariantNumeric: 'tabular-nums',
                  }}>{cell.n}</Typography>
                </Box>
              )
            })}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

// ── The explanation ──────────────────────────────────────────────────────────────
//
// THE THREE TERMS ARE NAMED ONCE, HERE, and both the formula and the worked example read
// these constants. Two hand-written copies drift, and it takes only a ledger line reading
// "Runs it put on the board" beside a sentence explaining "the runs a play scored" to break
// the lesson. A reader is being asked to match three labels in a formula against three rows in
// a ledger, and matching them is the entire lesson, so the two must be the same words or the
// lesson is a puzzle instead.
const TERMS = {
  runs:   'Runs it scored',
  after:  'What it left behind',
  before: 'What it started with',
} as const

/** Remembered per browser: a reader who opened this once wants it open next time, and one who
 *  never opens it should not be asked again on every visit. Shut by default.
 *
 *  The stored name does not track what the card is called. Renaming it would clear the choice
 *  of everyone who has already made one, to buy nothing but a tidier string. */
const TABLE_KEY = 'wpbl_runvalue_how_open'
function readTableOpen(): boolean {
  try { return localStorage.getItem(TABLE_KEY) === '1' } catch { return false }
}

/** A numbered step.
 *
 *  The number sits INLINE with the heading rather than in a rail down the left, and that is a
 *  phone measurement rather than a preference: an indented body would take about 34px off a
 *  309px card, and the situations grid inside step 1 asks for 250px before it starts scrolling
 *  sideways. Full-width bodies keep the grid whole. */
function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ mt: n === 1 ? 0 : 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.9, mb: 0.75 }}>
        <Box aria-hidden sx={{
          width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          bgcolor: 'var(--wpbl-accent-solid)', color: '#fff',
          fontSize: TYPE_SCALE.micro, fontWeight: 800, lineHeight: 1,
        }}>{n}</Box>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, lineHeight: 1.2 }}>{title}</Typography>
      </Box>
      {children}
    </Box>
  )
}

/** Prose inside the explanation. One size, one color, so a step reads as a paragraph and not
 *  as four competing weights. */
function Say({ children }: { children: React.ReactNode }) {
  return (
    <Typography sx={{ fontSize: TYPE_SCALE.body, lineHeight: 1.65, color: 'text.secondary' }}>
      {children}
    </Typography>
  )
}

/** The formula, as three named terms rather than a sentence.
 *
 *  Set as terms because the next thing on screen is a ledger with the same three labels down
 *  it: seeing the shape here and then the arithmetic there is what makes the example legible,
 *  and a sentence would have to be taken apart first. Wraps on a narrow screen, which is why
 *  it is a flex row of pieces and not a single line with characters in it. */
function Formula() {
  const term = (t: string) => (
    <Box component="span" sx={{
      px: 0.9, py: 0.4, borderRadius: 1.5, bgcolor: 'background.paper',
      border: '1px solid', borderColor: 'outline',
      fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.primary',
    }}>{t}</Box>
  )
  const op = (o: string) => (
    <Box component="span" aria-hidden sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800, color: 'text.disabled' }}>{o}</Box>
  )
  return (
    <Box sx={{
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center',
      gap: 0.75, my: 1.25,
    }}>
      {term(TERMS.runs)}
      {op('+')}
      {term(TERMS.after)}
      {/* A true minus, not a hyphen: it is set beside a plus of the same weight and a hyphen
          reads a size smaller between them. */}
      {op('−')}
      {term(TERMS.before)}
    </Box>
  )
}

/** One line of the worked example: the term, the situation it prices, and the signed amount.
 *  Three columns rather than a sentence so the numbers line up under each other and the
 *  addition can be checked down the right-hand edge. */
function Ledger({ label, detail, amount }: { label: string; detail: string; amount: number }) {
  return (
    <Box sx={{
      display: 'grid', gridTemplateColumns: '1fr auto', gap: 1, alignItems: 'baseline', py: 0.35,
    }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.body, color: 'text.primary' }}>{label}</Typography>
        <Typography component="span" sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled' }}> {detail}</Typography>
      </Box>
      <Typography sx={{
        fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'text.primary',
      }}>
        {/* Explicit signs on every line, including the positive ones: the reader is being asked
            to add three numbers, and a column where two terms are signed and one is not is a
            column that has to be re-read to see which way it goes. */}
        {amount >= 0 ? '+' : '−'}{Math.abs(amount).toFixed(2)}
      </Typography>
    </Box>
  )
}

/** One real play, taken through the three terms.
 *
 *  CHOSEN, NOT WRITTEN, by `workedExample`: the run-expectancy table moves every time a game is
 *  ingested, so a hand-picked play with its numbers pasted into the copy would quietly stop
 *  matching the table the rest of the card is drawn from and nothing anywhere would report it.
 *  It picks the play nearest its own event's average, so the sum lands on a number the reader
 *  can go and check against the play-value card at the head of this column. */
function WorkedPlay({ worked, date, accent }: {
  worked: WorkedExample; date: string | null; accent: string
}) {
  const v = worked.value

  // THE COLUMN HAS TO ADD UP, so the total is the sum of the ROUNDED terms rather than the
  // rounded true value. This card exists for the one reader who checks the arithmetic, and the
  // rounded true value hands them a column that does not add up: a play worth 0.5551 prints its
  // parts as +1.00, +1.18 and −1.63, which come to 0.55, under a total reading +0.56. Nothing is
  // wrong with either number and the reader has no way to know that, so the example teaching them
  // the formula would also be the example proving they cannot trust it.
  //
  // The cost is at most half a hundredth of a run on one illustrative play, which is invisible
  // and changes no ranking anywhere: `fmtRunValue(v.value, 2)` stays the number every board
  // and every leaderboard shows. Only this ledger, whose whole job is being checkable, trades
  // that last digit for adding up.
  const r2 = (n: number) => Math.round(n * 100) / 100
  const runs = r2(v.runs), after = r2(v.after), before = r2(v.before)
  const total = r2(runs + after - before)

  return (
    <Box sx={{
      border: '1px solid', borderColor: 'outline', borderRadius: 2,
      bgcolor: 'background.paper', px: 1.5, py: 1.25, mt: 1,
    }}>
      <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', mb: 0.25 }}>
        {v.play.inning != null && `${v.play.half === 'bottom' ? 'Bottom' : 'Top'} ${ordinal(v.play.inning)}`}
        {date && ` · ${date}`}
      </Typography>
      {/* The feed's own sentence for the play, which is the one thing on this card nobody has
          to be taught to read (names spelled at the read, api/plays.ts). */}
      <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'text.primary', mb: 1, lineHeight: 1.45 }}>
        {v.play.narrative || `${v.play.batter_name}, ${worked.event.label.toLowerCase()}`}
      </Typography>

      <Ledger label={TERMS.runs}
        detail={v.runs === 1 ? 'a runner crossed' : `${v.runs} runners crossed`}
        amount={runs} />
      <Ledger label={TERMS.after}
        detail={v.afterBases == null || v.afterOuts == null
          ? 'the inning was over, so nothing'
          : describeState(v.afterBases, v.afterOuts)}
        amount={after} />
      <Ledger label={TERMS.before}
        detail={describeState(v.bases, v.outs)}
        amount={-before} />

      <Box sx={{
        display: 'grid', gridTemplateColumns: '1fr auto', gap: 1, alignItems: 'baseline',
        borderTop: '2px solid', borderColor: 'divider', mt: 0.75, pt: 0.75,
      }}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, color: 'text.primary' }}>
          That {worked.event.label.toLowerCase()} was worth
        </Typography>
        <Typography sx={{
          fontSize: TYPE_SCALE.title, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
          color: total >= 0 ? accent : 'text.secondary',
        }}>
          {fmtRunValue(total, 2)}
        </Typography>
      </Box>
    </Box>
  )
}

/** The first sentence of every "how this is worked out" bubble on this board that rests on the
 *  situations table, so the definition is written once. */
const SITUATION_VALUE = "Every situation in an inning, meaning where the runners are and how many are out, has a value: the runs teams in this league go on to score from there to the end of the inning, on average."

/** Rows a phone shows before it offers the rest. Both boards hold ten; five is the half that
 *  fits beside everything else on the screen. */
const LIST_CAP = 5

function EmptyState({ title }: { title: string }) {
  return (
    <Box sx={{ textAlign: 'center', py: 5, px: 2, color: 'text.secondary' }}>
      <Typography sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 700 }}>{title}</Typography>
    </Box>
  )
}

/** "6th", for an inning in a sentence. Innings only, so the teens never come up. */
/**
 * A player's batting and pitching rows as one, for the Overall side: `pa` stays the times up, and
 * `faced` counts the batters faced. Keyed as the leaderboards key, so a player the log names but
 * cannot resolve still adds up.
 */
function bothWays<R extends { player: { id: string } | null; name: string; pa: number }>(
  hitting: R[], pitching: R[], score: (r: R) => number, add: (row: R, more: number) => void,
): (R & { faced: number })[] {
  const rows = new Map<string, R & { faced: number }>()
  const key = (r: R) => r.player?.id ?? `name:${r.name.toLowerCase()}`
  for (const r of hitting) rows.set(key(r), { ...r, faced: 0 })
  for (const r of pitching) {
    const row = rows.get(key(r))
    if (row) { add(row, score(r)); row.faced += r.pa } else rows.set(key(r), { ...r, pa: 0, faced: r.pa })
  }
  return [...rows.values()].sort((a, b) => score(b) - score(a))
}

// PA AND BF, AS EVERY OTHER BOARD WRITES THEM. This board said "67 times up" and "batters faced", the
// only place on Stats that did, and at Large text on a phone the longer words cut its lines off
// (Dec 8, 2026 audit).
const paSub = (pa: number) => `${pa} PA`
const bfSub = (bf: number) => `${bf} BF`

/** Under a both-ways name: the plate appearances and the batters faced, whichever the player has. */
const bothWaysSub = (r: { pa: number; faced: number }) =>
  [r.pa ? paSub(r.pa) : null, r.faced ? bfSub(r.faced) : null].filter(Boolean).join(' · ')

export default function WpblRunValueView({ side, teams, games, battingLines, onOpenPlayer }: {
  /** Overall is both ways: a player's batting and pitching added together on the two leaderboards.
   *  It was a `Hitting | Both ways` switch inside the wins card until Nov 2026, under a bar that
   *  already had the side switch, with Overall drawn disabled in it. */
  side: 'overall' | 'hitting' | 'pitching'
  teams: WpblTeam[]
  /** Required, not convenience: nothing here can tell a postseason play from a regular-season
   *  one without the schedule, and it also needs to know which games have finished.
   *  See derive/runExpectancy.ts. */
  games: WpblGame[]
  /** The season's box-score lines: each hitter's times on first, which BsR charges the league's
   *  steal rate against. Handed down from the Stats tab, which has fetched them anyway, so it
   *  costs no request. */
  battingLines?: WpblBattingLine[]
  onOpenPlayer: (p: WpblPlayer) => void
}) {
  const [tableOpen, setTableOpen] = useState(() => readTableOpen())
  const toggleTable = useCallback(() => {
    setTableOpen(prev => {
      const next = !prev
      try { localStorage.setItem(TABLE_KEY, next ? '1' : '0') } catch { /* choice just isn't remembered */ }
      return next
    })
  }, [])
  const isNarrow = useMediaQuery('(max-width:600px)')
  // WHAT THE PLAY-VALUE CARD'S "how this is worked out" ROW DOES: open the explainer, then put it
  // on screen. A reader who followed a link about method and landed on a leaderboard with the
  // answer folded away below has been sent somewhere, not answered. Opening without scrolling is
  // the version that fails silently on a phone, where the card is two screens down and nothing
  // visibly happens.
  const explainerRef = useRef<HTMLDivElement | null>(null)
  const seeMethod = useCallback(() => {
    setTableOpen(true)
    try { localStorage.setItem(TABLE_KEY, '1') } catch { /* choice just isn't remembered */ }
    // After the card has expanded, so the scroll lands on the open card rather than on the
    // shut one's header and leaves the reader above 600px of content that arrived afterwards.
    requestAnimationFrame(() => explainerRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }, [])
  const [allLeaders, setAllLeaders] = useState(false)
  const [allWpa, setAllWpa] = useState(false)
  const [allGames, setAllGames] = useState(false)
  // Both ways on Overall: a two-way player's season is half a row on each side, and this is the one
  // board that adds them in runs and wins (the Overall side's WAR does the same for value).
  const overall = side === 'overall'
  // The one side a board with no both-ways reading speaks (the take and swing split).
  const ballSide = side === 'pitching' ? 'pitching' : 'hitting'
  const [allBases, setAllBases] = useState(false)
  const [allTakeSwing, setAllTakeSwing] = useState(false)

  // The year on screen's plays, read as that year alone and cut again as the net under it: run
  // expectancy is priced per season, and a table built over two would price this year's plays
  // with last year's run environment. Held with the season they were read for, so a year picked
  // from the menu reads afresh rather than drawing the last one's.
  const { season, cut } = useWpblSeason()
  const [read, setRead] = useState(() => ({ season, plays: getCachedWpblAllRunValuePlays(season) }))
  const allPlays = read.season === season ? read.plays : null
  const plays = useMemo(() => (allPlays ? cut(allPlays) : null), [allPlays, cut])
  const [players, setPlayers] = useState<WpblPlayer[]>(() => getCachedWpblAllPlayers() ?? [])
  const [loading, setLoading] = useState(() => getCachedWpblAllRunValuePlays(season) == null)

  // Same shape as the pitch board: paint from the session cache, then revalidate. The bulk
  // fetchers collapse anything inside their freshness window, so flipping between the two
  // boards does not re-run the season-wide play scan.
  useEffect(() => {
    let cancelled = false
    Promise.all([fetchWpblAllRunValuePlays(season), fetchWpblAllPlayers()])
      .then(([p, pl]) => {
        if (cancelled) return
        setRead({ season, plays: p }); setPlayers(pl); setLoading(false)
      })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [season])

  const accent = wpblAccentFg(useDark())
  const experiments = useExperiments()

  const table = useMemo(
    () => (plays ? buildRunExpectancy(plays, games) : null), [plays, games])
  const values = useMemo(
    () => (plays && table ? playRunValues(plays, games, table) : []), [plays, games, table])
  const leaders = useMemo(() => (side === 'overall'
    ? bothWays(runValueLeaders(values, players, 'hitting'), runValueLeaders(values, players, 'pitching'),
      r => r.value, (row, v) => { row.value += v })
    : runValueLeaders(values, players, side).map(r => ({ ...r, faced: 0 }))
  ).slice(0, 10), [values, players, side])
  // The same plays priced in wins, and the runs on the bases: one build shared with the player
  // card and Compare (derive/seasonValue.ts), so a place printed there is a place on this board.
  const boards = useMemo(
    // Not before the lines: without times on first nobody is charged, and the order would change
    // when they landed.
    () => (plays && battingLines?.length ? seasonValueBoards(plays, games, players, battingLines) : null),
    [plays, games, players, battingLines])
  const wpa = useMemo(() => {
    if (!boards) return []
    if (side !== 'overall') {
      return (side === 'hitting' ? boards.wpaHitting : boards.wpaPitching).slice(0, 10).map(r => ({ ...r, faced: 0 }))
    }
    return bothWays(boards.wpaHitting, boards.wpaPitching, r => r.wpa, (row, v) => { row.wpa += v }).slice(0, 10)
  }, [boards, side])
  // One game at a time, hitting or pitching. Not on Overall: a two-way player's game is two
  // different days' work on one date, and adding them would rank nobody's real outing.
  const bestGames = useMemo(() => {
    if (!boards || side === 'overall') return []
    return (side === 'hitting' ? boards.gamesHitting : boards.gamesPitching) ?? []
  }, [boards, side])
  const gameLabel = useMemo(() => {
    const byId = new Map(games.map(g => [g.id, g]))
    return (gameId: string, opponentId: string | null) => {
      // The site's one game label, "Aug 9 at BOS", as Bests and Find print it. This board wrote
      // "vs BOS, Aug 9" with "vs" on the road too.
      const g = byId.get(gameId)
      return g ? formatGameLineLabel(g.game_date, opponentId !== g.home_team_id, opponentId) : ''
    }
  }, [games])
  // Hitting and Overall: a pitcher's side of a steal is shared with the catcher, and nothing on the
  // row says how. Overall keeps it, as the Overall side's BsR column does.
  const bases = useMemo(
    () => (boards && side !== 'pitching' ? boards.bases.slice(0, 10) : []), [boards, side])

  // The per-event averages, which the play-value card draws and the worked example has to land
  // on. One memo for both, which is the point of them being on one board: they are pure and
  // memoized on the same arrays the boards above already walk, so this costs a pass over the
  // season and no request.
  const rows = useMemo(() => eventValues(values), [values])
  // Free: the same `values` pass the boards above already walk, with no extra request.
  const counts = useMemo(() => countValues(values), [values])
  // THE ONE BOARD HERE THAT NEEDS A QUALIFIER, and the reason is the sign. The leaderboard
  // beside it ranks a total whose average event is good news for the side asked for, so a
  // two-game cameo cannot reach the top of it and no bar is needed. A pitcher's TAKE column is
  // the opposite: most pitches a batter takes are balls, so it runs negative for everybody, and
  // ranking it unqualified puts relievers who have barely pitched above the staff's regulars,
  // purely for having thrown less. The bar is the discipline board's own, off the same column and
  // the same qualifier the Stats tab uses, so the two boards cannot disagree about who is a
  // regular.
  const mins = useMemo(() => {
    const q = wpblQualifiers(teams, games)
    return pitchQualifiers(q.active ? q.teamGames : 0)
  }, [teams, games])
  const takeSwing = useMemo(() => {
    const min = ballSide === 'pitching' ? mins.minPitcher : mins.minBatter
    return takeSwingSplit(values, counts, players, ballSide).filter(r => r.pitches >= min)
  }, [values, counts, players, ballSide, mins])
  // The 3-2 pitch, which the count table on its own cannot price: both of its outcomes leave
  // the grid. See `fullCountSwing`.
  const fullCount = useMemo(
    () => fullCountSwing(values, counts, { balls: 3, strikes: 2 }), [values, counts])
  // The steal card. Free, off the same `values` pass everything above walks.
  const econ = useMemo(() => stealEconomy(values), [values])
  const worked = useMemo(() => workedExample(values, rows), [values, rows])
  const workedDate = useMemo(() => {
    const g = worked && games.find(x => x.id === worked.value.play.game_id)
    return g ? new Date(`${g.game_date}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' }) : null
  }, [worked, games])

  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress /></Box>
  }
  if (!table || table.pa === 0) {
    return <EmptyState title="No plays" />
  }

  const pitching = side === 'pitching'

  const shownLeaders = isNarrow && !allLeaders ? leaders.slice(0, LIST_CAP) : leaders
  const shownWpa = isNarrow && !allWpa ? wpa.slice(0, LIST_CAP) : wpa
  const shownGames = isNarrow && !allGames ? bestGames.slice(0, LIST_CAP) : bestGames
  const shownBases = isNarrow && !allBases ? bases.slice(0, LIST_CAP) : bases
  // Drawn in one of two columns depending on the side; see the column notes below.
  const takeSwingBoard = (
    <TakeSwingBoard rows={takeSwing} side={ballSide} accent={accent} isNarrow={isNarrow}
      expanded={allTakeSwing} onToggle={() => setAllTakeSwing(v => !v)}
      onOpenPlayer={onOpenPlayer} />
  )

  // The two cells step 1 quotes in words, read off the same table the grid under it draws, so
  // the sentence and the spreadsheet can never disagree. Both are nullable: a state the season
  // has not produced has no value, and the sentence simply drops that clause. Bases loaded is
  // the bitmask 1|2|4.
  const leadoff = reOf(table, 0, 0)
  const loaded = reOf(table, 0, 7)

  return (
    /* CAPPED AND CENTERED inside the full-bleed box StatsView puts this board in.

    A list has nothing to spend width on: stretched to the whole 1416px, a player's name sits
    at x=126 and their number at x=1309, which is not a row, it is two columns that happen to
    share a border. So below `lg` the cap is `BOARD_COLUMN`, the section's own list measure
    (the same one Schedule, Standings, Teams and the game card's play-by-play use), and from
    `lg` up it is `BOARD_COLUMN_WIDE`, the room the two columns below need. Centered rather
    than left, because a left-aligned board hangs off the left edge of the page with a third
    of the width empty beside it.

    Centered at the list measure lands on exactly the page column's edges, since that column
    is the same measure. That is not a reason to drop the bleed and use the column instead:
    the bleed is `calc(100vw - 24px)` below `sm`, which is WIDER than the column there, and
    giving those 8px back clips two leaderboard names at the Large text setting. The cap
    simply never binds on a phone. */
    <Box sx={{
      display: 'flex', flexDirection: 'column', gap: { xs: 1.5, sm: 2 },
      maxWidth: { xs: BOARD_COLUMN, lg: BOARD_COLUMN_WIDE }, mx: 'auto',
    }}>


      {/* TWO COLUMNS ON A LARGE DESKTOP, ONE EVERYWHERE ELSE.

      One list measure is right about the list and wrong about the page: at 1780px it leaves
      roughly 500px of nothing down each side while the blocks queue up in a column half a
      screen tall. A wide screen does not want a longer row, it wants a second column.

      SPLIT BY WHAT THE CARDS ARE ABOUT, WHICH IS ALSO WHAT BALANCES THEM. The leaderboard
      alone on the left and everything else on the right reads like a two-column layout and
      measures one card against a column over three times its height. There are only ever ten
      or so qualifying players, so that side would never fill itself.

      The left column is the three season totals, one question each: runs at the plate, wins
      at the plate, runs on the bases. The right is the prices, which are measured over the
      whole league, and Taking and swinging, which ranks people too but is priced off the count
      table directly above it, so it reads as that table's consequence. It was on the left
      until the wins and bases boards arrived (Oct 2026) and left the right column 1,200px
      short at 1440. The two sides come out close in height again. On pitching, which has no
      bases board, it stays on the left in that board's place, for the same reason.

      `lg` rather than `md`, and that is about the section's desktop scale rather than the
      viewport: `--app-chrome` is 1.25 from 900px up, so two 560px columns already measure
      1,400 real pixels and would not fit the 900px viewport `md` describes. The pair only
      has room once the viewport does.

      `minmax(0, 1fr)` on both, not `1fr`: a grid track's default minimum is its content,
      so the leaderboard's longest player name would push its column wider than half and
      the two would stop being equal. */}
      <Box sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1fr)' },
        alignItems: 'start',
        gap: { xs: 1.5, sm: 2 },
      }}>
      {/* THE LEFT COLUMN IS THE SEASON TOTALS: runs and wins at the plate, runs on the bases.
          Every row takes the ROSTER's spelling of a name once the player resolves: the play log
          carries whatever the scorer typed ("Andreanne Leblanc", "Isabella Villareal"), and the
          Pitch by pitch tab next door, which reads the roster, spelled the same people correctly. */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
      {/* NOT "RUNS CREATED". That name belongs to wRC+ in the glossary, and the Stats tab's Bat and Pit
          columns are runs too, priced without the situation: the same hitter came out +19.7 here
          and +14.5 there under two names that both meant "the runs this player produced". The title
          is the board's own unit, and the note says how it differs from the other two. */}
      {/* NO INTRO LINE ABOVE THIS CARD (house rule, Oct 21, 2026: labels, not narration). The
          unit is what has to reach the reader, since every figure here is "runs" in a sense nobody
          uses at the ballpark and +19.0 is easy to take for runs scored, so the definition opens
          this card's info dot instead. */}
      <SectionCard title="Best run value"
        titleAdornment={<InfoDot text={[
          `Run value: how much better or worse off a play left a team, in runs, from this league's own ${table.games} games.`,
          SITUATION_VALUE,
          'A plate appearance is worth the runs that scored on it, plus the value of the situation it left, minus the value of the one it started in.',
          overall
            ? 'This adds a player’s plate appearances at bat to those against them on the mound, with the pitching sign flipped. Steals and wild pitches are not counted here; steals are on Best on the bases.'
            : pitching
            ? 'This adds up every plate appearance against a pitcher and flips the sign, so keeping runs off the board ranks higher.'
            : 'This adds up every plate appearance a hitter has had this season. Steals and wild pitches are not counted here; steals are on Best on the bases.',
          overall
            ? 'Not the same as Bat and Pit on the Stats tab, which value a hit the same whatever the situation. This counts the runners on and the outs.'
            : pitching
            ? 'Not the same as Pit on the Stats tab, which is built from strikeouts, walks, hit batters and home runs only and ignores the runners on base. This counts every plate appearance and the situation it came in.'
            : 'Not the same as Bat on the Stats tab, which values a hit the same whatever the situation. This counts the runners on and the outs, so a single with the bases loaded is worth more here than one with them empty.',
        ]} />}>
        {leaders.length === 0
          ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No plays</Typography>
          : shownLeaders.map((r, i) => (
              <LeaderRow key={r.player?.id ?? r.name} {...leaderPlaces(shownLeaders.map(x => fmtRunValue(x.value)))[i]} player={r.player} name={r.player?.name ?? r.name}
                teamId={r.teamId} value={fmtRunValue(r.value)} unit="runs" accent={accent}
                onOpen={onOpenPlayer}
                sub={overall ? bothWaysSub(r) : pitching ? bfSub(r.pa) : paSub(r.pa)} />
            ))}
        {isNarrow && leaders.length > LIST_CAP && (
          <ExpandRow flush expanded={allLeaders} moreLabel={`Show all ${leaders.length}`}
            onToggle={() => setAllLeaders(v => !v)} />
        )}
      </SectionCard>

      {/* WINS, BESIDE RUNS, because the difference between the two lists is the point: the
          same plays, priced by the score as well as the situation, so a hit in a tie game
          outranks the same hit in a rout. See `wpaLeaders`. */}
      <SectionCard title="Most wins added"
        titleAdornment={<InfoDot text={[
          "Before and after every plate appearance, the batting team's chance of winning is estimated from the inning, the score, the outs and the runners, using this league's own games.",
          pitching
            ? 'A pitcher gets the change on every plate appearance against them, with the sign flipped. One whole win is 1.00.'
            : 'A hitter gets the change, and a steal, caught stealing or pickoff goes to the runner. One whole win is +1.00.',
          'Unlike run value, a hit in a tie game in the 7th is worth far more here than the same hit in a rout.',
          ...(overall ? ['Overall adds a player’s batting and pitching together. It is not WAR: WAR ignores the score, and this is the record of who swung close games.'] : []),
        ]} />}>
        {wpa.length === 0
          ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No plays</Typography>
          : shownWpa.map((r, i) => (
              <LeaderRow key={r.player?.id ?? r.name} {...leaderPlaces(shownWpa.map(x => fmtRunValue(x.wpa, 2)))[i]} player={r.player} name={r.player?.name ?? r.name}
                teamId={r.teamId} value={fmtRunValue(r.wpa, 2)} unit="wins" accent={accent}
                onOpen={onOpenPlayer}
                sub={overall
                  ? bothWaysSub(r)
                  : pitching ? bfSub(r.pa) : paSub(r.pa)} />
            ))}
        {isNarrow && wpa.length > LIST_CAP && (
          <ExpandRow flush expanded={allWpa} moreLabel={`Show all ${wpa.length}`}
            onToggle={() => setAllWpa(v => !v)} />
        )}
      </SectionCard>

      {/* ONE GAME, PRICED BY THE SCORE. Bests ranks single games from the box score, which cannot
          tell a homer in a tie game from one in a rout; this is the same question in wins. */}
      {!overall && (
        <SectionCard title="Best games"
          titleAdornment={<InfoDot text={[
            pitching
              ? 'Wins added in one game: every plate appearance against the pitcher that day, with the sign flipped.'
              : 'Wins added in one game: every plate appearance that day, plus any steal, caught stealing or pickoff.',
            'Priced the same way as Most wins added. One whole win is 1.00.',
          ]} />}>
          {bestGames.length === 0
            ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No plays</Typography>
            : shownGames.map((r, i) => (
                <LeaderRow key={`${r.gameId}|${r.player?.id ?? r.name}`} {...leaderPlaces(shownGames.map(x => fmtRunValue(x.wpa, 2)))[i]} player={r.player} name={r.player?.name ?? r.name}
                  teamId={r.teamId} value={fmtRunValue(r.wpa, 2)} unit="wins" accent={accent}
                  onOpen={onOpenPlayer}
                  sub={`${gameLabel(r.gameId, r.opponentId)} · ${pitching ? bfSub(r.pa) : paSub(r.pa)}`} />
              ))}
          {isNarrow && bestGames.length > LIST_CAP && (
            <ExpandRow flush expanded={allGames} moreLabel={`Show all ${bestGames.length}`}
              onToggle={() => setAllGames(v => !v)} />
          )}
        </SectionCard>
      )}

      {/* THE RUNS NOBODY WAS CREDITED WITH. Every board above is plate appearances, and a steal
          is a row with no pitch sequence. See derive/baserunning.ts for how a runner is read
          off the play and what each decision is priced against. */}
      {!pitching && (
        <SectionCard title="Best on the bases"
          titleAdornment={<InfoDot text={[
            'Steals, caught stealing and pickoffs are worth the change in the value of the situation, plus a run if the runner scored. Each time a player reached first, they are charged what the league’s average runner gained or lost stealing from there, so zero is average, running or not.',
            'Extra bases: first to third or second to home on a single, first to home on a double, and tagging up on a fly ball with fewer than two out. Each is measured against what this league’s runners usually do in the same spot.',
            'Double plays hit into count too, against how often the league hits into one with a runner on first.',
            'Under each name: steals, and XBT, the extra bases taken out of the chances. The total is BsR, the same number as the Stats tab’s BsR column and the baserunning part of WAR.',
          ]} />}>
          {bases.length === 0
            ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.disabled', py: 1 }}>No plays</Typography>
            : shownBases.map((r, i) => (
                <LeaderRow key={r.player?.id ?? r.name} {...leaderPlaces(shownBases.map(x => fmtRunValue(x.bsr)))[i]} player={r.player} name={r.player?.name ?? r.name}
                  teamId={r.teamId} value={fmtRunValue(r.bsr)} unit="runs" accent={accent}
                  onOpen={onOpenPlayer} sub={basesLine(r)} />
              ))}
          {isNarrow && bases.length > LIST_CAP && (
            <ExpandRow flush expanded={allBases} moreLabel={`Show all ${bases.length}`}
              onToggle={() => setAllBases(v => !v)} />
          )}
        </SectionCard>
      )}
      {/* Pitching has no bases board, so this takes its slot and the columns stay even. */}
      {pitching && takeSwingBoard}
      </Box>

      {/* THE RIGHT COLUMN IS THE PRICES, measurements over the explanation, since a reader who
      wants the numbers wants them before the derivation.

      WHAT A PLAY IS WORTH OPENS IT, because it is the simplest true thing on the board and
      what follows it is priced off the same table: a play is worth something, and a count is
      worth something because of the plays it leads to. It also has the only row here
      anybody can check against a game they watched. See PlayValue.tsx for why it and the
      steal card live on this board rather than one of their own. */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
      <PlayValueCard rows={rows} accent={accent} onSeeMethod={seeMethod} />

      {/* A verdict rather than a measurement, and the one thing here still behind the switch.
          Kept next to the prices it argues from. */}
      {experiments && (
        <StealCard econ={econ} accent={accent} />
      )}

      {counts.length > 0 && <CountBoard counts={counts} fullCount={fullCount} accent={accent} />}

      {/* Not on Overall: a take or a swing is one side's decision, with no both-ways reading. */}
      {side === 'hitting' && takeSwingBoard}

      {/* THE WHOLE EXPLANATION, IN ONE SHUT CARD, in the order the idea is actually built:
      a situation is worth something, a play is worth what it changed to it, and here is one
      real play doing that. Every step is a sentence and its evidence, so a reader can stop
      after any of the three and have learned something true.

      No width cap of its own: the column it sits in already holds it to a measure, and two
      caps for one question make the card stop short of its own column's edge on a wide
      screen while the count grid above it does not. */}
      <Box ref={explainerRef} sx={{ minWidth: 0, scrollMarginTop: chromePx(88) }}>
        <SectionCard title="How run value works" collapsed={!tableOpen} onToggleCollapse={toggleTable}>
          <Step n={1} title="Every situation is already worth something">
            {/* "ON AVERAGE" IS LOAD-BEARING AND GOES IN THE DEFINING SENTENCE. Without it the
                line reads as a promise ("this situation is worth 1.12 runs"), and the first
                time a reader watches a leadoff single produce nothing they have caught the site
                being wrong. It is an expectation over every time the situation has come up (a rare
                one steadied by the rest of the table), the cell counts under the grid are its
                sample, and the sentence has to
                say so before the numbers appear rather than in a caption underneath them. */}
            <Say>
              Before a pitch is thrown, the situation a batter comes up in already has a value:
              how many runs teams go on to score from there to the end of the inning, on average.
              A situation that rarely comes up also leans on the situations it leads to.
              {leadoff != null && ` Leading off an inning that is ${leadoff.toFixed(2)} runs.`}
              {loaded != null && ` With the bases loaded and nobody out, ${loaded.toFixed(2)}.`}
            </Say>
            <Box sx={{ mt: 1.25 }}>
              <ReGrid table={table} accent={accent} />
            </Box>
            {/* The caption does not repeat "on average": the sentence above carries it, and saying
            it twice within three lines reads as hedging rather than as care. */}
            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', mt: 0.75, lineHeight: 1.5 }}>
              Runs from here to the end of the inning. The small number is how often the
              situation has come up.
            </Typography>
          </Step>

          <Step n={2} title="A play is worth what it changed">
            <Say>
              So what a play is worth is what it did to that number, plus anything it put on the
              board:
            </Say>
            <Formula />
            <Say>
              A play that leaves a team better off than it found them is worth a positive number
              of runs. One that leaves them worse off, like most outs, is negative.
            </Say>
          </Step>

          <Step n={3} title="One real play, from this season">
            {worked ? (
              <>
                <WorkedPlay worked={worked} date={workedDate} accent={accent} />
                <Typography sx={{ fontSize: TYPE_SCALE.body, lineHeight: 1.65, color: 'text.secondary', mt: 1.25 }}>
                  That is every run-value number on the site. Do the same for all{' '}
                  {worked.event.n} {worked.event.label.toLowerCase()}s this season and the average
                  is {fmtRunValue(worked.event.per, 2)} runs, which is what a{' '}
                  {worked.event.label.toLowerCase()} has been worth in this league.
                </Typography>
              </>
            ) : (
              <Say>
                The first one the season produces will be worked through here, line by line.
              </Say>
            )}
          </Step>

          {/* The small print, and it is the last thing on purpose. Only one line of it carries a
          surprise: a steal row names the batter standing at the plate, so it is kept out of the
          hitters' totals and credited to the runner the narrative names instead, on the bases
          board (derive/baserunning.ts). The rest are house rules a reader can
          assume (a walk-off inning stops when the winning run scores rather than at three
          outs, so it cannot say what the inning went on to be worth; an inning short of its
          own line score is missing rows; the postseason is out of every season number on the
          section). Spent higher up they would bury the one thing worth reading.

          NO OTHER LEAGUE IN HERE. The argument for building our own table is a comparison with
          the majors, and that is an argument for whoever wrote the code rather than for whoever
          is reading the card: a fan of this league can do nothing with it, and it invites the
          section to be read as a comparison to another league rather than as a record of this
          one. Say where the numbers come from, not what they are unlike. Do not add it. */}
          <Typography sx={{
            fontSize: TYPE_SCALE.meta, color: 'text.disabled', lineHeight: 1.55,
            mt: 2.5, pt: 1.5, borderTop: '1px solid', borderColor: 'divider',
          }}>
            Measured from this league&rsquo;s own games and nowhere else: {table.pa.toLocaleString()}{' '}
            plate appearances across {table.games} games, each one scored forward to the end of
            its inning. Rare situations lean on the common ones they lead to, and adding a runner,
            moving one up or taking away an out never lowers a value. A steal counts toward the runner the play names, on the bases board and in
            wins added, and not toward the batter at the plate; a wild pitch is nobody&rsquo;s. Walk-off innings, the
            postseason, and any inning the league&rsquo;s own line score says is missing runs are
            left out.
          </Typography>
        </SectionCard>
      </Box>
      </Box>
      </Box>
    </Box>
  )
}
