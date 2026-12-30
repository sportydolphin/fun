import { useState } from 'react'
import { Box } from '@mui/material'
import { PlayerPortrait } from './ui'
import { useWpblPlayerLink } from './LinkContext'
import { PageTabs } from '../ui/PageTabs'
import { LeaderCard, LeaderCardSkeleton, LEADER_GRID_SX, LEADERS_SHOWN, PORTRAIT_PX, printedRanks } from '../ui/leaders'
import { plateAppearances, type WpblBattingTotals, type WpblPitchingTotals, type WpblFieldingTotals } from './stats'
import { compareRows, overallSample } from './leaderOrder'
import { hasLeagueFigure } from './statColumns'
import { useEraBasis } from './EraBasisContext'
import type { WpblPlayer } from './types'
import type { WpblValueTotals } from './derive/playerValue'

// THE STATS TAB'S FIRST BOARD: the top five in each headline stat, one card each. MLB's Stats tab
// opened on this shape and WPBL's on the full table, so a reader switching leagues on the same tab
// got two different first answers (the second alignment pass in ROADMAP.md). The two boards are two
// levels of one question: this is who leads everything, Players is one stat all the way down, and
// each card's "See all" opens Players sorted by its stat.
//
// NO ARITHMETIC OF ITS OWN. The rows are the season aggregates StatsView already builds, and every
// figure is printed by the Players board's own column (`display`), so ERA comes out on the reader's
// basis and wRC+ on the league's weights by construction. Two definitions of a leaderboard on one
// tab is how a card and the table under it come to disagree.
//
// RATES ARE GATED ON THE QUALIFIER AND COUNTING STATS ARE NOT, the rule `teamLeaders` uses: a .600
// average in ten trips is not a batting title, and nine home runs led the league whether or not the
// hitter batted enough to hold a rate title. The gate is plate appearances and outs, never at-bats
// (CLAUDE.md, "The rate-title bar").

/** The slice of a Players column this board needs. Structural, so StatsView's columns pass as-is. */
export interface LeaderCol<T> {
  key: string
  label: string
  value: (t: T) => number | null
  display?: (t: T) => string
  rate?: boolean
  lowerBetter?: boolean
  /** False on a rate with no league average (statColumns.ts). */
  league?: false
  /** A sample bar of the column's own (the Tracked view's), which a rate card ranks by in place of the
   *  side's playing-time bar, as the Players table does when sorted by it. */
  qualifies?: (t: T) => boolean
}

export interface LeaderSeason<T> { player: WpblPlayer; totals: T }

export type LeaderSide = 'overall' | 'hitting' | 'pitching' | 'fielding'
export type LeaderTotals = WpblBattingTotals | WpblPitchingTotals | WpblFieldingTotals | WpblValueTotals
/** The qualifiers this board reads, in each side's unit (stats.ts, `wpblQualifiers`). */
export interface LeaderQual { active: boolean; minPa: number; minOuts: number; minG: number }

/** Which columns get a card, in reading order, and the card's title. Keys are the Players board's.
 *  Titles are MLB's `leaderLabel`s word for word (src/mlb/constants.ts), in title case, so the two
 *  boards' cards read alike across the league switch. Runs and FIP have no MLB card; they follow the
 *  same style. The strikeout rate names the reader's basis ("K per 7"), as MLB's says "K per 9". */
export const LEADER_CARDS: Record<LeaderSide, { key: string; title?: string }[]> = {
  // NINE CARDS A SIDE, three rows of the three-wide grid; eight left a hole in the last row (Nov 7,
  // 2026 audit). The whole game in one board, one question: who was best. WAR first, then WPA
  // as the second opinion, priced by the score, then Pitching WAR and the runs WAR is made of.
  // Position Player WAR was here until then, and its top five were WAR's. MLB has no equivalent
  // board, so these titles follow the house style rather than a counterpart.
  overall: [
    { key: 'war', title: 'WAR' }, { key: 'wpa', title: 'WPA' },
    { key: 'pitWar', title: 'Pitching WAR' }, { key: 'bat', title: 'Batting Runs' },
    { key: 'bsr', title: 'Baserunning Runs' }, { key: 'fld', title: 'Fielding Runs' },
    { key: 'rng', title: 'Range Runs' }, { key: 'pit', title: 'Pitching Runs' },
    { key: 'pos', title: 'Positional Adjustment' },
  ],
  hitting: [
    { key: 'avg', title: 'Batting Average' }, { key: 'obp', title: 'On-Base %' },
    { key: 'ops', title: 'OPS' }, { key: 'hr', title: 'Home Runs' },
    { key: 'rbi', title: 'RBIs' }, { key: 'r', title: 'Runs' },
    { key: 'h', title: 'Hits' }, { key: 'sb', title: 'Stolen Bases' },
    // The WPBL drew more walks than it struck out in 2026, 277 to 269.
    { key: 'bb', title: 'Walks' },
  ],
  pitching: [
    { key: 'era', title: 'ERA' }, { key: 'whip', title: 'WHIP' },
    { key: 'so', title: 'Strikeouts' }, { key: 'w', title: 'Wins' },
    { key: 'sv', title: 'Saves' }, { key: 'ip', title: 'Innings Pitched' },
    { key: 'k9' }, { key: 'fip', title: 'FIP' },
    { key: 'kbb', title: 'K/BB' },
  ],
  // Two rows of three. Errors are left off: a fewest-errors card is led by whoever played least.
  // Range Runs is the WAR engine's (FLD_RANGE_COL). Caught Stealing % is a rate, so it ranks only
  // fielders over the games bar, which leaves the catchers who caught.
  fielding: [
    { key: 'fpct', title: 'Fielding %' }, { key: 'a', title: 'Assists' },
    { key: 'po', title: 'Putouts' }, { key: 'dp', title: 'Double Plays' },
    { key: 'rngRuns', title: 'Range Runs' }, { key: 'csPct', title: 'Caught Stealing %' },
  ],
}

/** The two sets of cards, the Players board's Standard and Tracked views (docs/STATS_LAYOUT_PLAN.md). */
export type LeaderView = 'standard' | 'tracked'

// THE TRACKED CARDS (Dec 2026): every ranked column of the Players board's Tracked view, read from the
// same stored rows (`wpbl_tracked_seasons`) and ranked by the same gates, so a card's top five are the
// table's when "See all" opens it. Overall has no Tracked view. Titles are the stats' full names in the
// cards' title case; the expected stats keep Savant's spelling. Tempo is quickest first, the order a
// tempo board reads in, and is a style rather than a verdict (derive/tempo.ts).
export const TRACKED_LEADER_CARDS: Record<Exclude<LeaderSide, 'overall'>, { key: string; title: string }[]> = {
  hitting: [
    { key: 'xwoba', title: 'xwOBA' }, { key: 'xba', title: 'xBA' }, { key: 'xslg', title: 'xSLG' }, { key: 'wobaGap', title: 'wOBA − xwOBA' },
    { key: 'ev', title: 'Exit Velocity' }, { key: 'maxEv', title: 'Max Exit Velocity' }, { key: 'hardHitPct', title: 'Hard-Hit %' },
    { key: 'chasePct', title: 'Chase %' }, { key: 'zContactPct', title: 'Zone Contact %' },
  ],
  pitching: [
    { key: 'xWhiffPct', title: 'xWhiff %' }, { key: 'fbVelo', title: 'Fastball Velocity' }, { key: 'maxVelo', title: 'Max Velocity' },
    { key: 'spin', title: 'Spin' }, { key: 'zonePct', title: 'Zone %' }, { key: 'chasePct', title: 'Chase %' },
    { key: 'xwoba', title: 'xwOBA Against' }, { key: 'xba', title: 'xBA Against' }, { key: 'xslg', title: 'xSLG Against' },
    { key: 'wobaGap', title: 'wOBA − xwOBA Against' },
    { key: 'tempo', title: 'Tempo' }, { key: 'tempoOn', title: 'Tempo, Runners On' },
  ],
  fielding: [{ key: 'pop', title: 'Pop Time' }, { key: 'exchange', title: 'Exchange' }],
}

// THE CARDS WITH A LEAGUE AVERAGE UNDER THEIR FIVE (Dec 30, 2026), the figure the table's League avg
// row prints: a .400 at the top of On-Base % says little until the card says the league is at .444. The
// loaded card asks its column; this list is for the ghost, which has no columns yet and must draw the
// same line or every card under it moves. leadersBoard.test.ts holds the two together.
export const LEAGUE_CARDS: ReadonlySet<string> = new Set([
  'avg', 'obp', 'ops', 'era', 'whip', 'k9', 'fip', 'kbb', 'fpct', 'csPct',
  'xwoba', 'xba', 'xslg', 'wobaGap', 'ev', 'hardHitPct', 'chasePct', 'zContactPct',
  'xWhiffPct', 'fbVelo', 'spin', 'zonePct', 'pop', 'exchange',
])

/** A side's cards in a view. */
export const leaderCards = (side: LeaderSide, view: LeaderView = 'standard'): { key: string; title?: string }[] =>
  (view === 'tracked' && side !== 'overall' ? TRACKED_LEADER_CARDS[side] : LEADER_CARDS[side])

/** Standard and Tracked over a side's cards, where the side has both, on the cards' top edge as the
 *  Players table's views are. One component for the board and the cold-load skeleton, so the two
 *  cannot come out different heights. `off` is why Tracked cannot show this slice (`trackedOffHint`). */
export function LeadersViewTabs({ side, view, off = null, onChange }: {
  side: LeaderSide
  view: LeaderView
  off?: string | null
  onChange: (v: LeaderView) => void
}) {
  if (side === 'overall') return null
  return (
    <Box sx={{ px: 1.5, pt: 0.75 }}>
      <PageTabs sub mb={0} value={view} onChange={v => onChange(v as LeaderView)}
        options={[{ value: 'standard', label: 'Standard' },
          off ? { value: 'tracked', label: 'Tracked', disabled: true, hint: off } : { value: 'tracked', label: 'Tracked' }]} />
    </Box>
  )
}

/** A card with no title of its own takes its column's label, spelled out: "K/7" reads "K per 7". */
const titleFor = (card: { title?: string }, col: { label: string }) => card.title ?? col.label.replace('/', ' per ')

/** The rows a card shows: qualified first for a rate, best end first, ties broken toward the bigger
 *  sample (then the name, leaderOrder.ts), and a dash never ranked. Ranks are competition ranks on the number AS PRINTED, the
 *  Players board's rule, so two hitters at .400 share a place. */
export function leadersFor<T extends LeaderTotals>(
  seasons: LeaderSeason<T>[], col: LeaderCol<T>, side: LeaderSide, qual: LeaderQual,
): { player: WpblPlayer; text: string; rank: number; tied: boolean }[] {
  // Fielding ties break on chances and qualifies on games, the Players board's rules for the side.
  // Overall breaks on the whole of a player's playing time, trips to the plate and batters faced.
  const sample = (t: T) => side === 'pitching' ? (t as WpblPitchingTotals).outs
    : side === 'fielding' ? (t as WpblFieldingTotals).tc
    : side === 'overall' ? (t as WpblValueTotals).pa + (t as WpblValueTotals).outs
    : plateAppearances(t as WpblBattingTotals)
  // The tiebreak is the sample, except on Overall, where IR and IR-S% break on inherited runners
  // (`overallSample`, which the table and search read too). The qualifier keeps playing time.
  const tie = (t: T) => (side === 'overall' ? overallSample(t as WpblValueTotals, col.key) : sample(t))
  const qualifies = (t: T) => !qual.active || (col.qualifies ? col.qualifies(t) : side === 'pitching' ? sample(t) >= qual.minOuts
    : side === 'fielding' ? (t as WpblFieldingTotals).g >= qual.minG : sample(t) >= qual.minPa)
  const pool = seasons
    .filter(s => !col.rate || qualifies(s.totals))
    .map(s => ({ s, v: col.value(s.totals) }))
    .filter((x): x is { s: LeaderSeason<T>; v: number } => x.v != null && Number.isFinite(x.v))
    // A counting stat nobody has any of is not a lead. Zero saves at the top of Saves in April
    // would print five names under a number that ranks nobody.
    .filter(x => col.rate || x.v > 0)
    .sort((a, b) => compareRows(a.v, b.v, !!col.lowerBetter, tie(a.s.totals), tie(b.s.totals), a.s.player.name, b.s.player.name))
    .slice(0, LEADERS_SHOWN)
  const texts = pool.map(x => (col.display ? col.display(x.s.totals) : String(col.value(x.s.totals))))
  const ranks = printedRanks(texts)
  return pool.map((x, i) => ({ player: x.s.player, text: texts[i], ...ranks[i] }))
}

export function LeadersBoard<T extends LeaderTotals>({ side, view = 'standard', cols, seasons, league = null, qual, onOpenPlayer, onSeeAll, seeAllHref }: {
  side: LeaderSide
  view?: LeaderView
  cols: LeaderCol<T>[]
  seasons: LeaderSeason<T>[]
  /** The league's line. Overall has none: its cards are totals. */
  league?: T | null
  qual: LeaderQual
  onOpenPlayer: (p: WpblPlayer) => void
  onSeeAll: (key: string) => void
  /** The Players board sorted by `key`, as a real address, so "See all" is a link a crawler can follow. */
  seeAllHref: (key: string) => string
}) {
  const byKey = new Map(cols.map(c => [c.key, c]))
  // The same short form LeaderRow uses: 18 characters, so a card's name column shows whole names.
  const playerLink = useWpblPlayerLink()
  const [hover, setHover] = useState<string | null>(null)
  return (
    <Box sx={LEADER_GRID_SX} onMouseLeave={() => setHover(null)}>
      {leaderCards(side, view).map(card => {
        const col = byKey.get(card.key)
        if (!col) return null
        return (
          <LeaderCard key={card.key} title={titleFor(card, col)}
            seeAll={{ href: seeAllHref(card.key), onClick: () => onSeeAll(card.key) }}
            league={league && hasLeagueFigure(col) ? (col.display ? col.display(league) : String(col.value(league))) : undefined}
            hoverKey={hover} onHover={setHover} phoneRows={PHONE_ROWS}
            items={leadersFor(seasons, col, side, qual).map(r => ({
              key: r.player.id, rank: r.rank, tied: r.tied, name: r.player.name, value: r.text,
              // No team badge beside the name: the portrait's ring is already the team's color, and in
              // a league of four the badge said it twice on every row of every card.
              portrait: <PlayerPortrait name={r.player.name} teamId={r.player.team_id} size={PORTRAIT_PX} />,
              linkProps: playerLink(r.player, onOpenPlayer),
            }))} />
        )
      })}
    </Box>
  )
}

/** The board before the season's lines have landed: the real titles over ghost rows, for the side
 *  the address asks for (Hitting, unless it says otherwise). */
/** Rows a card shows on a phone, the rest behind "See all". */
const PHONE_ROWS = 3

export function LeadersBoardSkeleton({ side = 'hitting', view = 'standard' }: { side?: LeaderSide; view?: LeaderView }) {
  // The strikeout rate's card has no fixed title: it names the reader's basis, so the ghost asks the
  // same context the loaded card's column does. It drew its key, "k9", until Nov 2026.
  const { kLabel } = useEraBasis()
  return (
    <Box aria-hidden sx={LEADER_GRID_SX}>
      {leaderCards(side, view).map(card => <LeaderCardSkeleton key={card.key} title={titleFor(card, { label: card.key === 'k9' ? kLabel : card.key })} phoneRows={PHONE_ROWS} league={LEAGUE_CARDS.has(card.key)} />)}
    </Box>
  )
}
