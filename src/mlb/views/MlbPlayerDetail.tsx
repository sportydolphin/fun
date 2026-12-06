// The MLB player page, rebuilt in Oct 2026 on WPBL's card (src/ui/playerCard.tsx).
//
// It replaces a customizable "share card" (four auto-picked stats on a team-colored tile, a
// palette shuffle, a PNG export) with a stat page: the team band, the whole season line with its
// league ranks, the game log, and what only MLB's feed can say (advanced metrics, splits, the
// pitch mix, a career, a contract). The card was a picture of a player; a reader who wanted an
// OBP had to open a menu to find it.
//
// IT FETCHES ITS OWN DATA (mlb/playerProfile.ts) instead of being fed seventy props by useMlbState,
// for the same reason WPBL's card does: so it can open as a page today and as the desktop side
// panel next (ROADMAP item 11) without the section's state having to know which.
//
// THE SHAPE IS WPBL'S, ROLE BY ROLE. A hitter sees hitting, a pitcher pitching. A genuine two-way
// season gets a role per tab on a phone and both roles stacked on a desktop; a cameo (a pitcher's
// handful of at-bats) is one line in the main role. Below the roles: the trend, fielding, the
// contract and the outside links, which belong to the player rather than to a role.

import React, { lazy, startTransition, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Typography, CircularProgress, Skeleton, useMediaQuery, useTheme } from '@mui/material'
import { CompareArrows, EmojiEvents, Star, StarBorder } from '@mui/icons-material'
import {
  CARD_TYPE as TYPE, StatCardContext, SeasonPicker, LineCaption, StatSummary, RoleHeading, PartAnchor, CameoBlock, StatLogTable,
  PlayerBand, BandBadge, BandChips, BAND_CHIP_SX, SectionHead, BATTING_BEST, PITCHING_BEST, BLOCK_GAP,
  StatTip, type StatCol, type StatRank, type StatCardEnv, SectionLevelContext,
} from '../../ui/playerCard'
import { SectionJumpBar } from '../../ui/SectionJumpBar'
import { DetailPageBar } from '../../ui/DetailPageBar'
import { ModalShell } from '../../ui/ModalShell'
import { ExpandButton } from '../../ui/ExpandButton'
import { HEADER_ICON_SX, HEADER_TEXT_SX, headerChipSx } from '../../ui/headerBar'
import { PillGroup } from '../../ui/PillGroup'
import SwipeableViews from '../../ui/SwipeableViews'
import { hoverOnly, linkPress, pressable } from '../../ui/interaction'
import { chromePx } from '../../ui/scale'
import { CopyLinkButton } from '../../ui/CopyLinkButton'
import { linkPillSx } from '../components/ui'
import { SegNav } from '../../ui/SegNav'
import { ContractPanel } from '../components/ContractPanel'
import { MlbPageH1, MlbHiddenH1 } from '../components/PageHeading'
import { mlbShareUrl, trackMlbShare } from '../components/CopyLink'
import { ACCENT_TEXT, CURRENT_SEASON, TEAM_SEASONS, HEADSHOT_SQUARE, TEAM_NICKNAME, TEAM_SECONDARY, teamPalette } from '../constants'
import { fetchPlayerContract } from '../api'
import { careerSpan } from '../lib/utils'
import { mlbClubById, mlbCompareStartPath, withMlbCompareSeason, mlbUrlFor, MLB_GLOSSARY_PAGE, MLB_FIELDING_POSITIONS, type MlbFieldingPosition } from '../routes'
import { track, EVENTS } from '../../lib/analytics'
import { linkTo } from '../../nav'
import { mlbStatFull, mlbStatPlain } from '../statGlossary'
import {
  fetchMlbBio, fetchCareer, fetchSeasonBundle, fetchPostseasonLines, fetchSeasonLog, fetchSeasonRanks,
  fetchPitchMix, fetchAwards, careerTrendSplits, planRoles, scopedLine, scopedLog, cameToPlate, decision,
  birthplace, draftLine,
  type Role, type CardScope, type MlbBio, type Career, type SeasonBundle, type LogGame, type SeasonRanks,
  type PitchUsage, type AwardTally, type FieldingLine,
} from '../playerProfile'
import type { LeaderboardEntry, Player, PlayerContract } from '../types'
import { leagueLine } from '../lib/statsBoard'
import { fetchSeasonPlayerStats, fetchSeasonSabermetrics, fetchSeasonSwings } from '../apiSeasonStats'
import { fetchSeasonPhase } from '../seasonPhase'
import { cardLeagueFigures } from '../lib/advanced'
import type { PlayerSeason } from '../state/useMlbState'
import { combineStatLines } from '../lib/gameScope'
import { useRequestedSection, useSectionScroll } from '../../lib/sectionScroll'
import { playerPartAnchor } from '../../lib/playerParts'
import { TYPE_SCALE, ICON_SIZE } from '../../ui/card'
import { ipToOuts, outsToIp } from '../../league/innings'
import { shortDate } from '../../lib/format'

// ~640-line chart module, lazy so it loads with the trend section rather than the page.
const PlayerTrendsChart = lazy(() => import('../components/PlayerTrendsChart').then(m => ({ default: m.PlayerTrendsChart })))

// ─── What the shared parts need from MLB ─────────────────────────────────────────

// Each definition ends in a link to the glossary, where every term is on one page a search engine
// can read; the tooltip is where a reader meets the term, the page is where it can be found.
const glossaryLink = linkTo(MLB_GLOSSARY_PAGE)
const statTip = (k: string): React.ReactNode => {
  const full = mlbStatFull(k)
  if (!full) return null
  return <StatTip full={full} plain={mlbStatPlain(k)} glossary={glossaryLink} />
}

/**
 * Top ten, not WPBL's top five. A counting rank is printed and a rate lit only at or above it, and
 * the bar is about the size of the field: fifth of thirty-odd qualified WPBL hitters is roughly
 * where tenth of a hundred and forty MLB ones is. At five, an MLB card lights almost nothing.
 */
const MLB_RANK_BAR = 10
/** A counting rank needs a field this big to mean anything. */
const MIN_FIELD = 10

/** The leaderboard stat each ranked column opens, so a rank on the card goes to the table it was
 *  taken from with the player picked out (useMlbState's handleStatCardClick). */
const BOARD_KEY: Record<Role, Record<string, string>> = {
  hitting: { AVG: 'avg', OBP: 'obp', SLG: 'slg', OPS: 'ops', H: 'h', '2B': '2b', '3B': '3b', HR: 'hr', RBI: 'rbi', SB: 'sb', BB: 'bb' },
  pitching: { ERA: 'era', WHIP: 'whip', 'K/9': 'so9', SO: 'k', IP: 'ip', SV: 'sv' },
}

// ─── Formatting ──────────────────────────────────────────────────────────────────

const n0 = (v: any): number => Number(v ?? 0) || 0
/** A rate as StatsAPI prints it (".312"), or a dash for none. */
const rate = (v: any): string => (v == null || v === '' || v === '-.--' ? '—' : String(v))
const dec = (v: any, d: number): string => (v == null || isNaN(Number(v)) ? '—' : Number(v).toFixed(d))
/** A fraction (".322" or 0.322) as a percentage, one decimal. */
const pct = (v: any): string => (v == null || isNaN(Number(v)) ? '—' : `${(Number(v) * 100).toFixed(1)}%`)
/** wOBA-style: three places with no leading zero. */
const r3 = (v: any): string => {
  if (v == null || isNaN(Number(v))) return '—'
  const s = Number(v).toFixed(3)
  return s.startsWith('0.') ? s.slice(1) : s
}

/** A postseason round, for marking October games when the log shows both. */
const ROUND: Record<string, string> = { F: 'WC', D: 'DS', L: 'CS', W: 'WS' }

/** Ten games before "Show more", where WPBL's card opens on five: five is under a week of a
 *  162-game schedule, and the jump from there to "Show 124 more" was most of a season. */
const MLB_LOG_PREVIEW = 10

// ─── Loading ─────────────────────────────────────────────────────────────────────

/** The value `load` resolves to for `key`, or undefined until it lands. A late answer for a key the
 *  page has moved past is dropped; null as a key loads nothing.
 *
 *  Applied as a transition. The card makes nine of these reads and each answer re-renders all of
 *  it, at whatever moment it lands; as an ordinary update every one is a block of main-thread work
 *  that a sheet sliding up or a panel sliding in has to wait out. A transition lets React render it
 *  between frames, the same rule WPBL's card follows (see lateUpdate in wpbl/player/usePlayerReads.ts). */
function useLoaded<T>(key: string | null, load: () => Promise<T>): T | undefined {
  const [got, setGot] = useState<{ key: string; value: T } | null>(null)
  useEffect(() => {
    if (key == null) return
    let live = true
    load().then(value => { if (live) startTransition(() => setGot({ key, value })) }).catch(() => { /* the block omits itself */ })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return got && got.key === key ? got.value : undefined
}

// ─── Pieces ──────────────────────────────────────────────────────────────────────

/** A pitcher's mix: one row per pitch, its share as a bar and its average speed. */
function PitchMix({ pitches }: { pitches: PitchUsage[] }) {
  if (pitches.length === 0) return null
  const total = pitches.reduce((t, p) => t + p.count, 0)
  // Bars against the most-thrown pitch rather than against 100%, so a mix led at 40% fills the
  // column instead of using two fifths of it.
  const top = Math.max(...pitches.map(p => p.share), 0.01)
  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Pitch mix" part="pitches" caption={`${total.toLocaleString()} pitches`} />
      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 8.5rem) 1fr 3rem 3.75rem', columnGap: 1, rowGap: 0.6, alignItems: 'center' }}>
        {pitches.map(p => (
          <React.Fragment key={p.code}>
            <Typography sx={{ ...TYPE.body, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</Typography>
            <Box sx={{ height: 6, borderRadius: 999, bgcolor: 'action.hover', overflow: 'hidden' }}>
              <Box sx={{ width: `${Math.round((p.share / top) * 100)}%`, height: '100%', bgcolor: ACCENT_TEXT, borderRadius: 999 }} />
            </Box>
            <Typography sx={{ ...TYPE.body, fontWeight: 700, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{(p.share * 100).toFixed(1)}%</Typography>
            <Typography sx={{ ...TYPE.body, color: 'text.secondary', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {p.mph != null ? `${p.mph.toFixed(1)}` : '—'}<Box component="span" sx={{ ...TYPE.micro, ml: 0.3 }}>mph</Box>
            </Typography>
          </React.Fragment>
        ))}
      </Box>
    </Box>
  )
}

const isFieldingPosition = (p: string): p is MlbFieldingPosition => (MLB_FIELDING_POSITIONS as readonly string[]).includes(p)

/** Fielding, one line per position played, most-played first. Last among the stats, as on WPBL's
 *  card: it is the least telling number here. */
function Fielding({ lines, season, onOpen }: {
  lines: FieldingLine[]
  season: number | null
  /** The Fielding board at this position, the player picked out. Absent where there is no board to
   *  open (a career view, a season before the board's first). */
  onOpen?: (position: MlbFieldingPosition) => void
}) {
  if (lines.length === 0) return null
  const join = (parts: (string | null)[]) => parts.filter(Boolean).join(' · ')
  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Fielding" part="fielding" />
      {lines.slice(0, 4).map(f => {
        const s = f.stat
        const catcher = f.position === 'C' && (s.stolenBases != null || s.caughtStealing != null)
        return (
          <Typography key={f.position} sx={{ ...TYPE.body, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', mb: 0.25 }}>
            {/* The position is the way to everyone else who played it that season, as a rank is the
                way to the board it ranks on. A real link: the board's address says the season too. */}
            {onOpen && season != null && isFieldingPosition(f.position) ? (
              <Box {...linkPress(mlbUrlFor({ view: 'fielding', season, pos: f.position }, CURRENT_SEASON), () => onOpen(f.position as MlbFieldingPosition))}
                sx={{ fontWeight: 800, color: ACCENT_TEXT, mr: 0.75, textDecoration: 'none', ...hoverOnly({ textDecoration: 'underline' }) }}>
                {f.position}
              </Box>
            ) : (
              <Box component="span" sx={{ fontWeight: 800, color: 'text.primary', mr: 0.75 }}>{f.position}</Box>
            )}
            {join([
              `${n0(s.gamesPlayed)} G`,
              s.innings && s.innings !== '0.0' ? `${s.innings} INN` : null,
              `${rate(s.fielding)} FPCT`,
              `${n0(s.errors)} ${n0(s.errors) === 1 ? 'error' : 'errors'}`,
              n0(s.doublePlays) ? `${n0(s.doublePlays)} DP` : null,
              catcher ? `${n0(s.caughtStealing)} of ${n0(s.caughtStealing) + n0(s.stolenBases)} thrown out` : null,
              catcher && n0(s.passedBall) ? `${n0(s.passedBall)} PB` : null,
            ])}
          </Typography>
        )
      })}
    </Box>
  )
}

/**
 * A chip's word, dropped below 600px, where Back, Follow, Compare and Copy link with all four words
 * came to 24px wider than a 375px phone and squeezed the team's name out of the bar entirely. The
 * icon stays and the chip keeps its label for a screen reader (`aria-label` on each). Not inside
 * HeaderChipLabel's Typography: a hidden word there would still be a flex item, and its gap would
 * leave the icon off-center in its pill.
 */
function ChipWord({ children, compact }: { children: React.ReactNode; compact?: boolean }) {
  // `compact` for the side panel, a 525px column whose header is the shell's chrome and so sees the
  // desktop's breakpoints: with every word it was 30px too wide and pushed Close out of the panel.
  if (compact) return null
  return <Typography component="span" sx={{ ...HEADER_TEXT_SX, display: { xs: 'none', sm: 'inline' } }}>{children}</Typography>
}

/** Follow / Following, beside Copy link and drawn the same way. Followed players lead Home. */
function FollowChip({ followed, onToggle, name, compact }: { followed: boolean; onToggle: () => void; name: string; compact?: boolean }) {
  const Icon = followed ? Star : StarBorder
  return (
    <Box {...pressable(onToggle)} aria-pressed={followed}
      title={followed ? `Stop following ${name}` : `Follow ${name} on your Home page`}
      aria-label={followed ? `Following ${name}` : `Follow ${name}`}
      sx={{
        ...headerChipSx,
        ...(followed ? { color: ACCENT_TEXT, ...hoverOnly({ bgcolor: 'action.hover', color: ACCENT_TEXT }) } : {}),
      }}>
      <Icon aria-hidden sx={HEADER_ICON_SX} />
      <ChipWord compact={compact}>{followed ? 'Following' : 'Follow'}</ChipWord>
    </Box>
  )
}

/**
 * Compare, beside Follow: the picker with this player in the first slot, as WPBL's chip is. A real
 * anchor, because it is the one link from inside the section to a page about this player and
 * somebody else, and those pages are found by being linked rather than through the sitemap. It
 * waits for the name, so the link is the canonical spelling rather than the bare id the edge 301s.
 * It carries the season on screen, so a reader looking at 2019 compares 2019; the career view has
 * no season to compare, and takes the current one.
 */
function CompareChip({ id, name, season, compact }: { id: number; name: string | null; season: number; compact?: boolean }) {
  // Its room is held until the name lands (the link's address needs it), so the chips beside it
  // do not slide over when it appears: a page opened from an address draws before the name is in.
  if (!name) return (
    <Box aria-hidden sx={{ ...headerChipSx, visibility: 'hidden' }}>
      <CompareArrows sx={HEADER_ICON_SX} />
      <ChipWord compact={compact}>Compare</ChipWord>
    </Box>
  )
  return (
    <Box {...linkTo(withMlbCompareSeason(mlbCompareStartPath({ id, fullName: name }), season, CURRENT_SEASON))}
      onClickCapture={() => track(EVENTS.MLB_COMPARE_OPENED, { from: 'player', playerId: id })}
      title={`Compare ${name} with somebody`} aria-label={`Compare ${name} with another player`}
      sx={headerChipSx}>
      <CompareArrows aria-hidden sx={HEADER_ICON_SX} />
      <ChipWord compact={compact}>Compare</ChipWord>
    </Box>
  )
}

// ─── The page ────────────────────────────────────────────────────────────────────

export interface MlbPlayerDetailProps {
  playerId: number
  /** What the section already knows (name, position, team) for the first paint, before the bio lands. */
  player: Player | null
  /** The season on screen, 'career' for the whole career, or null for the card's own choice: this
   *  season if the player has one, else the last one played. Controlled, so Back can restore it. */
  season: PlayerSeason | null
  onSeasonChange: (season: PlayerSeason) => void
  /** The page's back control. Required for the page; the panel's (see `panel`) is optional. */
  onBack?: () => void
  /** A league rank opens the leaderboard for that stat, the player picked out. */
  onOpenBoard: (statKey: string, group: Role) => void
  /** A position in the Fielding section opens the Fielding board there, the player picked out. */
  onOpenFielding?: (position: MlbFieldingPosition, season: number) => void
  onOpenGame: (gamePk: number) => void
  followed: boolean
  onToggleFollow: () => void
  /** Draw as the desktop side panel (views/MlbPlayerPanel.tsx) instead of a page. `onBack` is then
   *  the panel's own back control, for a player opened over Game Center, and is optional. */
  panel?: boolean
  /** The panel's close, which every way out of it goes through. */
  onClose?: () => void
  backLabel?: string
  /** The panel's Expand, to the full page. */
  onExpand?: () => void
  /** The player's name once the bio has it, for an address and a title that need one. */
  onName?: (name: string) => void
}

export default function MlbPlayerDetail({ playerId, player, season: seasonProp, onSeasonChange, onBack, onOpenBoard, onOpenFielding, onOpenGame, followed, onToggleFollow, panel = false, onClose, backLabel, onExpand, onName }: MlbPlayerDetailProps) {
  // "Ohtani splits" from the search: the part's heading, once its data has drawn it.
  useSectionScroll()
  // `&& !panel` because THIS component renders the panel's shell, so its own hooks run outside the
  // shell's theme and still see the desktop. Everything inside the card reads the panel's theme.
  const mdUp = useMediaQuery(useTheme().breakpoints.up('md'))
  const wide = mdUp && !panel
  const phoneScreen = useMediaQuery('(max-width:600px)')
  // THE SEASON'S READS START WITH THE CAREER, NOT AFTER IT. Which season the card opens on comes from
  // the career (a retired player opens on the last year played), so the season line, the game log
  // and the league row used to wait for it, and the trend chart's season calendar waited on all of
  // those, three waves in a row. Under CI's CPU a card took 18s to clear its last skeleton and failed
  // the layout sweep at random (Nov 30, 2026); a slow phone waits the same way. So the likely season
  // (the one asked for, or this one for a player still active) is asked for at once, into the same
  // caches the blocks below read, and the career only confirms it.
  useEffect(() => {
    if (seasonProp === 'career') return
    const s = typeof seasonProp === 'number' ? seasonProp : player?.active === false ? null : CURRENT_SEASON
    void fetchSeasonPhase(CURRENT_SEASON).catch(() => {})
    if (s == null) return
    void Promise.all([
      fetchSeasonBundle(playerId, s), fetchSeasonLog(playerId, s), fetchPostseasonLines(playerId, s),
      fetchSeasonPlayerStats('hitting', s), fetchSeasonPlayerStats('pitching', s),
      fetchSeasonSabermetrics(s), fetchSeasonSwings('hitting', s),
    ]).catch(() => {})
  }, [playerId, seasonProp]) // eslint-disable-line react-hooks/exhaustive-deps -- `player` only says whether to guess
  const bio = useLoaded<MlbBio | null>(`${playerId}`, () => fetchMlbBio(playerId))
  const career = useLoaded<Career>(`${playerId}`, () => fetchCareer(playerId))
  const awardsGot = useLoaded<AwardTally[]>(`${playerId}`, () => fetchAwards(playerId))
  const awards = awardsGot ?? []
  const contract = useLoaded<PlayerContract | null>(`${playerId}`, () => fetchPlayerContract(playerId))

  // Every season with a line, newest first.
  const seasons = useMemo(
    () => career ? [...new Set([...career.hitting, ...career.pitching].map(r => r.season))].sort((a, b) => b - a) : [],
    [career])
  // This season if there is one, else the last played: a retired player opens on their final year
  // rather than on an empty page, as the old card did.
  //
  // CAREER is the same page over the career totals: the line, the year-by-year and the trend, and
  // none of what only a season has (a game log, splits, ranks, a pitch mix), which it does not
  // fetch. `season` stays the default year underneath, for the band's team and the trend's label.
  const careerView = seasonProp === 'career'
  const season = typeof seasonProp === 'number' ? seasonProp
    : (career ? (seasons.includes(CURRENT_SEASON) ? CURRENT_SEASON : seasons[0] ?? CURRENT_SEASON) : null)
  const key = season != null && !careerView ? `${playerId}-${season}` : null
  const bundle = useLoaded<SeasonBundle>(key, () => fetchSeasonBundle(playerId, season!))
  const post = useLoaded(key, () => fetchPostseasonLines(playerId, season!))
  const log = useLoaded<LogGame[]>(key, () => fetchSeasonLog(playerId, season!))

  const name = bio?.fullName ?? player?.fullName ?? 'Player'
  const knownName = bio?.fullName ?? player?.fullName
  useEffect(() => { if (knownName) onName?.(knownName) }, [knownName]) // eslint-disable-line react-hooks/exhaustive-deps
  const positionCode = bio?.primaryPosition?.code ?? player?.primaryPosition?.code ?? ''

  // Regular / Playoffs / Both. Offered only for a season with a postseason line, and back to the
  // regular season whenever the season changes, since the next one may have none.
  const [scope, setScope] = useState<CardScope>('regular')
  useEffect(() => { setScope('regular') }, [playerId, seasonProp])
  const hasPost = !careerView && !!(post?.hitting || post?.pitching)
  // The career line is StatsAPI's own career total, or the seasons added up if that read failed.
  const careerLine = (r: Role): any | null =>
    career ? career.totals[r] ?? career[r].reduce((acc, row) => combineStatLines(acc, row.stat), null as any) : null
  const lines: Record<Role, any | null> = careerView
    ? { hitting: careerLine('hitting'), pitching: careerLine('pitching') }
    : {
      hitting: bundle ? scopedLine(bundle.hitting, post?.hitting ?? null, hasPost ? scope : 'regular') : null,
      pitching: bundle ? scopedLine(bundle.pitching, post?.pitching ?? null, hasPost ? scope : 'regular') : null,
    }
  const plan = planRoles(positionCode, lines.hitting, lines.pitching)
  const [roleTab, setRoleTab] = useState<Role | null>(null)
  useEffect(() => { setRoleTab(null) }, [playerId])
  // "Ohtani era" on a phone: the pitching section is the other pane of the pager, so the search
  // turns to it, for each request and again once the lines say which roles there are.
  const battingAsked = useRequestedSection([playerPartAnchor('batting')], String(playerId))
  // The pitch mix is drawn in the pitching pane only, so "Ohtani pitch mix" turns there too: it
  // opened on whichever role was showing and waited for a heading never drawn (Dec 1, 2026).
  const pitchingAsked = useRequestedSection([playerPartAnchor('pitching'), playerPartAnchor('pitches')], String(playerId))
  useEffect(() => {
    if (battingAsked) setRoleTab('hitting')
    else if (pitchingAsked) setRoleTab('pitching')
  }, [battingAsked, pitchingAsked, playerId])
  const activeRole: Role = roleTab && plan.roles.includes(roleTab) ? roleTab : plan.roles[0]

  // Ranks against the regular season's pool and its qualifying bar, so they stand down in any other
  // scope (a five-game October line ranked against a 162-game field is not a rank).
  const rankHit = useLoaded<SeasonRanks>(key && lines.hitting ? `${key}-h` : null, () => fetchSeasonRanks(playerId, 'hitting', season!))
  const rankPit = useLoaded<SeasonRanks>(key && lines.pitching ? `${key}-p` : null, () => fetchSeasonRanks(playerId, 'pitching', season!))
  const ranksFor = (r: Role): SeasonRanks | undefined => (scope === 'regular' || !hasPost ? (r === 'hitting' ? rankHit : rankPit) : undefined)
  const pitchMix = useLoaded<PitchUsage[]>(key && plan.roles.includes('pitching') ? `${key}-mix` : null, () => fetchPitchMix(playerId, season!))

  // The team the season was played for: the band wears it, so a 2019 page of a player since traded
  // is in that year's colors. A traded season ends with the last team.
  const seasonTeamId = useMemo(() => {
    if (!career || season == null) return null
    const row = [...career.hitting, ...career.pitching].find(r => r.season === season)
    return row?.lastTeamId ?? null
  }, [career, season])
  const teamId = (season === CURRENT_SEASON ? (bio?.currentTeam?.id ?? player?.currentTeam?.id) : null) ?? seasonTeamId ?? bio?.currentTeam?.id ?? player?.currentTeam?.id
  const club = teamId != null ? mlbClubById(teamId) : undefined
  const palette = teamPalette(teamId ?? undefined)

  const cardEnv = useMemo<StatCardEnv>(() => ({ tip: statTip, ink: ACCENT_TEXT, rankBar: MLB_RANK_BAR }), [])

  // Back to the top of the card on a new season, which is a different page in all but address.
  const topRef = useRef<HTMLDivElement>(null)
  /** The card's body, whose headings the desktop page's jump bar lists. */
  const bodyRef = useRef<HTMLDivElement>(null)
  const pickSeason = (s: PlayerSeason) => {
    onSeasonChange(s)
    const top = topRef.current?.getBoundingClientRect().top
    // In the panel the card scrolls inside the shell, whose top is not the window's.
    if (top != null && (panel || top < 0)) topRef.current?.scrollIntoView({ block: 'start' })
  }

  // ── per role ──────────────────────────────────────────────────────────────

  /** A counting rank worth printing: top ten, in a field big enough to mean it, and never a zero. */
  const rankCell = (r: Role, label: string, value: number | null): StatRank | null => {
    const rk = ranksFor(r)?.ranks[label]
    return rk && rk.of >= MIN_FIELD && rk.rank <= MLB_RANK_BAR && (value ?? 0) > 0 ? rk : null
  }
  const boardLink = (r: Role, label: string) => {
    const k = BOARD_KEY[r][label]
    return k && (scope === 'regular' || !hasPost) ? () => onOpenBoard(k, r) : undefined
  }
  /** A count, ranked at the counting bar unless `ranked` is false. */
  const countCol = (r: Role, label: string, value: number, ranked = true): StatCol => ({
    label, value, rank: ranked ? rankCell(r, label, value) : null, onRank: boardLink(r, label),
  })
  /** A rate, with the league's figure where the League avg row has one. Ranked at the same bar. */
  const rateCol = (r: Role, label: string, value: string, league?: string | null): StatCol => {
    const rk = ranksFor(r)?.ranks[label]
    return { label, value, rank: rk && rk.rank <= MLB_RANK_BAR ? rk : null, onRank: boardLink(r, label), league }
  }

  /** A reliever's line leads with the reliever's own count where a starter's leads with the record,
   *  as it does on every stat site: 2-3 says nothing about a closer, 31 SV says what the season was.
   *  Saves or holds, whichever there are more of, so a setup man with 33 holds and 4 saves leads
   *  with the 33. */
  const relieverLead = (s: any): 'SV' | 'HLD' | null => {
    if (n0(s.gamesStarted) > 0) return null
    const sv = n0(s.saves), hld = n0(s.holds)
    if (!sv && !hld) return null
    return sv >= hld ? 'SV' : 'HLD'
  }
  const isReliever = (s: any) => n0(s.gamesStarted) === 0 && n0(s.gamesPlayed ?? s.gamesPitched) > 0

  // THE LEAGUE ROW: every rate on the card's tables, over every player's season in the same slice
  // (the regular season, or the playoffs), summed as the Stats table sums its own league line (see
  // cardLeagueFigures). The season read is the one the trend chart and the Stats tab already make,
  // cached; wOBA's weights and the swings are one read each, for the regular season. No row on the
  // career, which has no one league to stand beside, nor on Both, which StatsAPI has no pool for.
  const leagueType = hasPost && scope === 'post' ? 'P' : 'R'
  const leagueOn = !careerView && season != null && (scope !== 'all' || !hasPost)
  const lgRead = useLoaded<Record<Role, Record<string, string>>>(leagueOn ? `lg-${season}-${leagueType}` : null, async () => {
    // The pitches, swings and misses from the hitting side's report alone: every pitch has a batter,
    // so they are the league's for a pitcher too, and the pitching report carries no pitch count.
    const [hit, pit, saber, swings] = await Promise.all([
      fetchSeasonPlayerStats('hitting', season!, leagueType),
      fetchSeasonPlayerStats('pitching', season!, leagueType),
      leagueType === 'R' ? fetchSeasonSabermetrics(season!) : Promise.resolve(null),
      fetchSeasonSwings('hitting', season!, leagueType),
    ])
    const entries = (rows: any[]) => rows.map(r => ({ playerId: Number(r.player?.id), stat: r.stat })) as LeaderboardEntry[]
    const h = entries(hit), p = entries(pit)
    return {
      hitting: cardLeagueFigures(h, 'hitting', leagueLine(h, 'hitting'), saber, swings),
      pitching: cardLeagueFigures(p, 'pitching', leagueLine(p, 'pitching'), null, swings),
    }
  })
  /** The league's figure for a column, or null where it has none (a count, a Statcast estimate). */
  const lgOf = (r: Role, label: string): string | null => lgRead?.[r]?.[label] ?? null
  // StatsAPI's sabermetrics are the regular season's, and a season's: none for a career or October.
  const saberOn = !careerView && (scope === 'regular' || !hasPost)
  const twoWay = plan.roles.length > 1

  /**
   * THE SUMMARY: the line a reader expects, as every stat site prints a player's season. G, PA and
   * home runs, the slash line, then what the slash line cannot say (wOBA, wRC+, WAR). For a pitcher
   * the workload, the record (or saves, or holds), the rates, FIP and WAR.
   *
   * WAR IS THE ROLE'S OWN on a two-way season, said in the label, since a table of hitting with the
   * player's whole WAR in it would credit the bat with the arm's work.
   */
  const summaryCols = (r: Role): StatCol[] => {
    const s = lines[r] ?? {}
    const sab = saberOn ? bundle?.saber[r] : null
    const war: StatCol = { label: twoWay ? (r === 'pitching' ? 'Pit WAR' : 'Pos WAR') : 'WAR', term: 'WAR', value: dec(sab?.war, 1) }
    if (r === 'pitching') {
      const lead = relieverLead(s)
      return [
        countCol(r, 'G', n0(s.gamesPlayed ?? s.gamesPitched), false),
        countCol(r, 'GS', n0(s.gamesStarted), false),
        { ...countCol(r, 'IP', ipToOuts(s.inningsPitched)), value: s.inningsPitched ?? '0.0' },
        lead === 'SV' ? countCol(r, 'SV', n0(s.saves)) : lead === 'HLD' ? countCol(r, 'HLD', n0(s.holds), false)
          : { label: 'W-L', value: `${n0(s.wins)}–${n0(s.losses)}` },
        rateCol(r, 'ERA', rate(s.era), lgOf(r, 'ERA')),
        rateCol(r, 'WHIP', rate(s.whip), lgOf(r, 'WHIP')),
        countCol(r, 'SO', n0(s.strikeOuts)),
        countCol(r, 'BB', n0(s.baseOnBalls), false),
        { label: 'FIP', value: dec(sab?.fip, 2), league: lgOf(r, 'FIP') },
        war,
      ]
    }
    return [
      countCol(r, 'G', n0(s.gamesPlayed), false),
      countCol(r, 'PA', n0(s.plateAppearances), false),
      countCol(r, 'HR', n0(s.homeRuns)),
      rateCol(r, 'AVG', rate(s.avg), lgOf(r, 'AVG')),
      rateCol(r, 'OBP', rate(s.obp), lgOf(r, 'OBP')),
      rateCol(r, 'SLG', rate(s.slg), lgOf(r, 'SLG')),
      rateCol(r, 'OPS', rate(s.ops), lgOf(r, 'OPS')),
      { label: 'wOBA', value: r3(sab?.woba), league: lgOf(r, 'wOBA') },
      { label: 'wRC+', value: sab?.wRcPlus != null ? Math.round(sab.wRcPlus) : '—', league: lgOf(r, 'wRC+') },
      war,
    ]
  }

  /**
   * THE STANDARD LINE, behind All stats, in MLB.com's own column order: counting stats, then the
   * rates at the end, as every stat site's table has them. Every column always drawn, so 3B and CS
   * sit where a reader expects them even at zero. The less-read columns (HBP, SH, SF, GDP; HBP, WP,
   * BK) follow the rates only once they have happened, in Baseball-Reference's order, and the pitch
   * count closes a pitching line as the one figure saying how hard the innings were.
   */
  const standardCols = (r: Role): StatCol[] => {
    const s = lines[r] ?? {}
    if (r === 'pitching') {
      return [
        countCol(r, 'W', n0(s.wins)),
        countCol(r, 'L', n0(s.losses), false),
        rateCol(r, 'ERA', rate(s.era), lgOf(r, 'ERA')),
        countCol(r, 'G', n0(s.gamesPlayed ?? s.gamesPitched), false),
        countCol(r, 'GS', n0(s.gamesStarted), false),
        countCol(r, 'SV', n0(s.saves)),
        // Holds beside saves, where a reliever's line keeps them, and only once there are any.
        ...(n0(s.holds) ? [countCol(r, 'HLD', n0(s.holds), false)] : []),
        { ...countCol(r, 'IP', ipToOuts(s.inningsPitched)), value: s.inningsPitched ?? '0.0' },
        countCol(r, 'H', n0(s.hits), false),
        countCol(r, 'R', n0(s.runs), false),
        countCol(r, 'ER', n0(s.earnedRuns), false),
        countCol(r, 'HR', n0(s.homeRuns), false),
        countCol(r, 'BB', n0(s.baseOnBalls), false),
        countCol(r, 'SO', n0(s.strikeOuts)),
        rateCol(r, 'WHIP', rate(s.whip), lgOf(r, 'WHIP')),
        ...(n0(s.hitBatsmen) ? [countCol(r, 'HBP', n0(s.hitBatsmen), false)] : []),
        ...(n0(s.wildPitches) ? [countCol(r, 'WP', n0(s.wildPitches), false)] : []),
        ...(n0(s.balks) ? [countCol(r, 'BK', n0(s.balks), false)] : []),
        countCol(r, 'P', n0(s.numberOfPitches), false),
      ]
    }
    return [
      countCol(r, 'G', n0(s.gamesPlayed), false),
      countCol(r, 'PA', n0(s.plateAppearances), false),
      countCol(r, 'AB', n0(s.atBats), false),
      countCol(r, 'R', n0(s.runs)),
      countCol(r, 'H', n0(s.hits)),
      countCol(r, '2B', n0(s.doubles)),
      countCol(r, '3B', n0(s.triples)),
      countCol(r, 'HR', n0(s.homeRuns)),
      countCol(r, 'RBI', n0(s.rbi)),
      countCol(r, 'BB', n0(s.baseOnBalls)),
      // Never ranked: second in the league in strikeouts is not an achievement.
      countCol(r, 'SO', n0(s.strikeOuts), false),
      countCol(r, 'SB', n0(s.stolenBases)),
      countCol(r, 'CS', n0(s.caughtStealing), false),
      rateCol(r, 'AVG', rate(s.avg), lgOf(r, 'AVG')),
      rateCol(r, 'OBP', rate(s.obp), lgOf(r, 'OBP')),
      rateCol(r, 'SLG', rate(s.slg), lgOf(r, 'SLG')),
      rateCol(r, 'OPS', rate(s.ops), lgOf(r, 'OPS')),
      ...(n0(s.groundIntoDoublePlay) ? [countCol(r, 'GDP', n0(s.groundIntoDoublePlay), false)] : []),
      ...(n0(s.hitByPitch) ? [countCol(r, 'HBP', n0(s.hitByPitch), false)] : []),
      ...(n0(s.sacBunts) ? [countCol(r, 'SH', n0(s.sacBunts), false)] : []),
      ...(n0(s.sacFlies) ? [countCol(r, 'SF', n0(s.sacFlies), false)] : []),
    ]
  }

  /** How much of a season the role's numbers are: plate appearances, and how far a live season
   *  is from qualifying. On the season caption on a phone, on the role's heading on a desktop. */
  const sampleMeta = (r: Role): string => {
    const s = lines[r] ?? {}
    const rk = ranksFor(r)
    // The shortfall is a distance still to cover, so only for a season still being played: on a
    // finished one "496 PA from qualifying" reads as a target for a year that is over.
    const live = !careerView && season === CURRENT_SEASON
    // How many seasons the career line covers, for this role: a pitcher's two years at the plate in
    // an NL park are not nine seasons of batting.
    const span = careerView ? career?.[r].length ?? 0 : 0
    // Games and the record are columns of the line now, so the caption carries only what the line
    // does not: plate appearances and how far a live season is from qualifying.
    const parts: string[] = []
    if (careerView) parts.push(`${span} ${span === 1 ? 'season' : 'seasons'}`)
    if (r === 'pitching') {
      const short = rk ? Math.max(0, rk.minOuts - ipToOuts(s.inningsPitched)) : 0
      // Not for a reliever, who is not chasing an ERA title: "9.1 IP from qualifying" under a
      // setup man's line is a target nobody in that job is aiming at.
      if (!isReliever(s) && live && rk && short > 0 && !rk.ranks.ERA) parts.push(`${outsToIp(short)} IP from qualifying`)
    } else {
      const pa = n0(s.plateAppearances)
      const short = rk ? Math.max(0, rk.minPa - pa) : 0
      parts.push(`${pa} PA`)
      if (live && rk && short > 0 && !rk.ranks.AVG) parts.push(`${short} PA from qualifying`)
    }
    return parts.join(' · ')
  }

  /** The season's caption: which season (and the picker), how much of one, the scope toggle. */
  const lineCaption = (r: Role | null, withScope: boolean) => {
    const noun = hasPost && scope === 'post' ? 'postseason' : 'season'
    return (
      <LineCaption
        picker={<SeasonPicker career label={careerView ? 'Career' : `${season} ${noun}`} season={careerView ? 'career' : season!}
          seasons={seasons} onChange={pickSeason} />}
        meta={r ? sampleMeta(r) : undefined}
        control={withScope && hasPost ? (
          <PillGroup
            options={[{ value: 'regular', label: 'Regular' }, { value: 'post', label: 'Playoffs' }, { value: 'all', label: 'Both' }]}
            value={scope}
            onChange={v => setScope(v as CardScope)}
          />
        ) : undefined}
      />
    )
  }

  const roleLog = (r: Role): LogGame[] =>
    log ? scopedLog(log, hasPost ? scope : 'regular').filter(g => (r === 'hitting' ? cameToPlate(g.hitting) : !!g.pitching)) : []

  const logTable = (r: Role) => {
    const games = roleLog(r)
    // The totals row says which games it adds up, since the scope toggle sits a table away. Only
    // off the regular season: on it the row repeated the season line a few inches above, figure for
    // figure, and on a phone it was the most cramped row on the card.
    const withTotals = hasPost && scope !== 'regular'
    const totalsLabel = scope === 'post' ? 'Postseason' : 'Total'
    const s = lines[r] ?? {}
    const lead = (g: LogGame) => [
      ROUND[g.gameType] ? `${(shortDate(g.date) || '—')} ${ROUND[g.gameType]}` : (shortDate(g.date) || '—'),
      `${g.isHome ? 'vs' : '@'} ${g.opponentAbbr}`,
    ]
    if (r === 'pitching') {
      return (
        <StatLogTable title="Game log" part="log" accent={ACCENT_TEXT} best={PITCHING_BEST} totalsLabel={totalsLabel} preview={MLB_LOG_PREVIEW}
          statHeaders={['DEC', 'IP', 'H', 'R', 'ER', 'HR', 'BB', 'SO', 'P']}
          totals={!withTotals ? undefined : [`${n0(s.wins)}–${n0(s.losses)}`, s.inningsPitched ?? '0.0', n0(s.hits), n0(s.runs), n0(s.earnedRuns), n0(s.homeRuns), n0(s.baseOnBalls), n0(s.strikeOuts), n0(s.numberOfPitches)]}
          rows={games.map(g => {
            const p = g.pitching
            return { lead: lead(g), onOpen: () => onOpenGame(g.gamePk), cells: [decision(p), p.inningsPitched ?? '0.0', n0(p.hits), n0(p.runs), n0(p.earnedRuns), n0(p.homeRuns), n0(p.baseOnBalls), n0(p.strikeOuts), p.numberOfPitches ?? '—'] }
          })}
        />
      )
    }
    return (
      <StatLogTable title="Game log" part="log" accent={ACCENT_TEXT} best={BATTING_BEST} totalsLabel={totalsLabel} preview={MLB_LOG_PREVIEW}
        statHeaders={['POS', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB', 'SO', 'TB']}
        totals={!withTotals ? undefined : ['—', n0(s.atBats), n0(s.runs), n0(s.hits), n0(s.doubles), n0(s.triples), n0(s.homeRuns), n0(s.rbi), n0(s.stolenBases), n0(s.baseOnBalls), n0(s.strikeOuts), n0(s.totalBases)]}
        rows={games.map(g => {
          const h = g.hitting
          return { lead: lead(g), onOpen: () => onOpenGame(g.gamePk), cells: [g.positions || '—', n0(h.atBats), n0(h.runs), n0(h.hits), n0(h.doubles), n0(h.triples), n0(h.homeRuns), n0(h.rbi), n0(h.stolenBases), n0(h.baseOnBalls), n0(h.strikeOuts), n0(h.totalBases)] }
        })}
      />
    )
  }

  /** The metrics only StatsAPI's sabermetric and Statcast reads carry, behind All stats. Regular
   *  season only, since that is all StatsAPI computes them for. WAR and wRC+ are FanGraphs' method,
   *  the x-stats Statcast's (the glossary says which, on each header's tooltip). */
  const advancedCols = (r: Role): StatCol[] | null => {
    if (!bundle || !saberOn) return null
    const sab = bundle.saber[r], adv = bundle.advanced[r], xs = bundle.expected[r]
    if (!sab && !adv && !xs) return null
    const war: StatCol = { label: twoWay ? (r === 'pitching' ? 'Pit WAR' : 'Pos WAR') : 'WAR', term: 'WAR', value: dec(sab?.war, 1) }
    // Every rate takes the league's figure from the row's own read; the Statcast estimates have none.
    const cols: StatCol[] = r === 'pitching' ? [
      war,
      { label: 'FIP', value: dec(sab?.fip, 2) },
      { label: 'xFIP', value: dec(sab?.xfip, 2) },
      { label: 'ERA-', value: sab?.eraMinus != null ? Math.round(sab.eraMinus) : '—' },
      { label: 'K%', value: pct(adv?.strikeoutsPerPlateAppearance) },
      { label: 'BB%', value: pct(adv?.walksPerPlateAppearance) },
      { label: 'K-BB%', value: pct(adv?.strikeoutsMinusWalksPercentage) },
      { label: 'BABIP', value: rate(adv?.babip) },
      { label: 'xBA', value: rate(xs?.avg) },
      { label: 'xwOBA', value: rate(xs?.woba) },
    ] : [
      war,
      { label: 'wRC+', value: sab?.wRcPlus != null ? Math.round(sab.wRcPlus) : '—' },
      { label: 'wOBA', value: r3(sab?.woba) },
      { label: 'xBA', value: rate(xs?.avg) },
      { label: 'xSLG', value: rate(xs?.slg) },
      { label: 'xwOBA', value: rate(xs?.woba) },
      { label: 'BABIP', value: rate(adv?.babip) },
      { label: 'ISO', value: rate(adv?.iso) },
      { label: 'K%', value: pct(adv?.strikeoutsPerPlateAppearance) },
      { label: 'BB%', value: pct(adv?.walksPerPlateAppearance) },
    ]
    return cols.map(c => ({ ...c, league: lgOf(r, c.label) }))
  }

  /**
   * PLATE DISCIPLINE, behind All stats: how the player met the pitches, from StatsAPI's
   * `seasonAdvanced` (pitches, swings, misses), with the league's under it. The regular season only,
   * as the report is. WPBL's table has called and first-pitch strikes and the putaway rate as well,
   * from its own pitch log; StatsAPI's season report carries none of the three.
   */
  const disciplineCols = (r: Role): StatCol[] | null => {
    if (!bundle || !saberOn) return null
    const adv = bundle.advanced[r]
    if (!adv?.totalSwings) return null
    const swings = n0(adv.totalSwings), misses = n0(adv.swingAndMisses)
    // A pitcher's report has no pitch count; the season line does.
    const pitches = n0(adv.numberOfPitches) || n0(lines[r]?.numberOfPitches)
    const share = (a: number, b: number) => (b > 0 ? pct(a / b) : '—')
    const cols: StatCol[] = [
      { label: 'P/PA', value: dec(adv.pitchesPerPlateAppearance, 2) },
      ...(r === 'pitching' ? [{ label: 'Strike%', value: pct(adv.strikePercentage) }] : []),
      { label: 'Swing%', value: share(swings, pitches) },
      ...(r === 'hitting' ? [{ label: 'Contact%', value: share(swings - misses, swings) }] : []),
      { label: 'Whiff%', value: share(misses, swings) },
      { label: 'SwStr%', value: share(misses, pitches) },
    ]
    return cols.map(c => ({ ...c, league: lgOf(r, c.label) }))
  }

  /** The row's label: the year, or what the slice is when it is not a plain season. */
  const lead = careerView ? 'Career' : hasPost && scope === 'post' ? 'Playoffs' : hasPost && scope === 'all' ? 'Total' : String(season ?? '')
  /** A role's numbers: the summary table and, behind All stats, the standard and advanced lines. */
  const statSummary = (r: Role, placeholder = false) => {
    const adv = advancedCols(r)
    const disc = disciplineCols(r)
    return (
      <StatSummary cardKey={String(playerId)} accent={ACCENT_TEXT} placeholder={placeholder}
        // The skeleton draws before the career names a season, which `leagueOn` waits for.
        league={placeholder ? !careerView : leagueOn}
        // Held only until the ranks land: see the same line in WPBL's PlayerDetail.
        reserveRanks={!careerView && (scope === 'regular' || !hasPost) && ranksFor(r) == null}
        summary={{ lead, cols: summaryCols(r) }}
        standard={{ lead, cols: standardCols(r) }}
        advanced={adv ? { lead, cols: adv } : null}
        discipline={disc ? { lead, cols: disc } : null} />
    )
  }

  const splitsTable = (r: Role) => {
    if (!bundle || (hasPost && scope !== 'regular')) return null
    const rows = bundle.splits[r]
    if (rows.length === 0) return null
    const hand = r === 'pitching' ? 'B' : 'P'
    const name: Record<string, string> = { vl: `vs LH${hand}`, vr: `vs RH${hand}`, h: 'Home', a: 'Away', risp: 'RISP' }
    return (
      <StatLogTable title="Splits" part="splits" caption={r === 'pitching' ? 'Opposing batters' : undefined}
        accent={ACCENT_TEXT} leadHeaders={['Split']} preview={10}
        leadSx={[{ color: 'text.primary', fontWeight: 700 }]}
        statHeaders={[r === 'pitching' ? 'BF' : 'PA', 'AVG', 'OBP', 'SLG', 'OPS', 'HR', 'BB', 'SO']}
        rows={rows.map(sp => ({
          lead: [name[sp.code] ?? sp.code],
          cells: [n0(r === 'pitching' ? sp.stat.battersFaced : sp.stat.plateAppearances), rate(sp.stat.avg), rate(sp.stat.obp), rate(sp.stat.slg), rate(sp.stat.ops), n0(sp.stat.homeRuns), n0(sp.stat.baseOnBalls), n0(sp.stat.strikeOuts)],
        }))}
      />
    )
  }

  const careerTable = (r: Role) => {
    const rows = career?.[r] ?? []
    if (rows.length === 0) return null
    // No Career row on the career view: the line above it is that row.
    const tot = careerView ? null : career?.totals[r]
    if (r === 'pitching') {
      const cells = (s: any) => [`${n0(s.wins)}–${n0(s.losses)}`, rate(s.era), n0(s.gamesPlayed ?? s.gamesPitched), n0(s.gamesStarted), n0(s.saves), s.inningsPitched ?? '0.0', n0(s.hits), n0(s.earnedRuns), n0(s.homeRuns), n0(s.baseOnBalls), n0(s.strikeOuts), rate(s.whip)]
      return (
        <StatLogTable title="Career" caption="Regular season" accent={ACCENT_TEXT}
          leadHeaders={['Year', 'Team']} preview={10} noun={['season', 'seasons']} totalsLabel="Career"
          leadSx={[{ color: 'text.primary', fontWeight: 700 }, { fontWeight: 600, color: 'text.secondary' }]}
          statHeaders={['W-L', 'ERA', 'G', 'GS', 'SV', 'IP', 'H', 'ER', 'HR', 'BB', 'SO', 'WHIP']}
          totals={tot ? cells(tot) : undefined}
          rows={rows.map(row => ({ lead: [row.season, row.teams || '—'], cells: cells(row.stat), selected: !careerView && row.season === season, onOpen: () => pickSeason(row.season) }))}
        />
      )
    }
    const cells = (s: any) => [n0(s.gamesPlayed), n0(s.plateAppearances), n0(s.atBats), n0(s.runs), n0(s.hits), n0(s.doubles), n0(s.triples), n0(s.homeRuns), n0(s.rbi), n0(s.stolenBases), n0(s.baseOnBalls), n0(s.strikeOuts), rate(s.avg), rate(s.obp), rate(s.slg), rate(s.ops)]
    return (
      <StatLogTable title="Career" caption="Regular season" accent={ACCENT_TEXT}
        leadHeaders={['Year', 'Team']} preview={10} noun={['season', 'seasons']} totalsLabel="Career"
        leadSx={[{ color: 'text.primary', fontWeight: 700 }, { fontWeight: 600, color: 'text.secondary' }]}
        statHeaders={['G', 'PA', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB', 'SO', 'AVG', 'OBP', 'SLG', 'OPS']}
        totals={tot ? cells(tot) : undefined}
        rows={rows.map(row => ({ lead: [row.season, row.teams || '—'], cells: cells(row.stat), selected: !careerView && row.season === season, onOpen: () => pickSeason(row.season) }))}
      />
    )
  }

  /** The other role, in one line, when it does not earn a pane of its own. */
  const cameo = (r: Role) => {
    if (r === 'hitting' && plan.pitchingCameo) {
      const p = lines.pitching
      return <CameoBlock label="Also pitched" text={`${rate(p.era)} ERA over ${p.inningsPitched} IP, ${n0(p.strikeOuts)} K`} />
    }
    if (r === 'pitching' && plan.battingCameo) {
      const h = lines.hitting
      return <CameoBlock label="Also batted" text={`${rate(h.avg)}/${rate(h.obp)}/${rate(h.slg)}, ${n0(h.hits)}-for-${n0(h.atBats)}${n0(h.homeRuns) ? `, ${n0(h.homeRuns)} HR` : ''}`} />
    }
    return null
  }

  // The trend follows the page's own year menu: a season draws its rolling line, the career a point
  // a year. It had a "2026 / Career" switch of its own, which was the menu above it again.
  const trend = career ? (
    <Box sx={{ mt: BLOCK_GAP }}>
      <TrendSection career={career} log={log ?? []} roles={plan.roles} season={season!}
        mode={careerView ? 'career' : 'rolling'} official={bundle ?? null} onYear={pickSeason} />
    </Box>
  ) : null

  /**
   * One role in full, in WPBL's order: on a desktop a real heading carrying the sample (the season's
   * picker and scope sit once above every role), on a phone the season caption; then the season as a
   * stat table with All stats under it.
   */
  const roleBlock = (r: Role, first: boolean) => (
    <Box key={r}>
      {wide
        ? <RoleHeading title={r === 'pitching' ? 'Pitching' : 'Batting'} caption={sampleMeta(r)} first={first} part={first ? undefined : r === 'pitching' ? 'pitching' : 'batting'} />
        : <><PartAnchor part={r === 'pitching' ? 'pitching' : 'batting'} />{lineCaption(r, true)}</>}
      {statSummary(r)}
      {cameo(r)}
      {/* On the career, the year-by-year IS the log: it is what the line above adds up.
          THE TREND SITS UNDER THE LOG, once a page. It is the one picture on the card and the shape
          of the games just listed, and it used to come after the splits, the advanced line and a
          sixteen-column career table, which on a phone put it past where anybody scrolls. */}
      {careerView ? <>
        {first && trend}
        {careerTable(r)}
      </> : <>
        {logTable(r)}
        {first && trend}
        {splitsTable(r)}
        {r === 'pitching' && (scope === 'regular' || !hasPost) && <PitchMix pitches={pitchMix ?? []} />}
        {careerTable(r)}
      </>}
    </Box>
  )

  // ── the band ──────────────────────────────────────────────────────────────

  // IN WORDS, THE WAY WPBL'S BAND READS (Oct 21, 2026): "#12 · Shortstop · Bats S, throws R ·
  // Age 32" on both sections, where this one was "#12 · SS · B/T S/R · 32 yrs" a section switch away.
  const position = bio?.primaryPosition ?? player?.primaryPosition
  const pos = position?.abbreviation === 'TWP' ? 'Two-way player' : position?.name ?? position?.abbreviation
  const bt = [bio?.batSide?.code ? `Bats ${bio.batSide.code}` : null, bio?.pitchHand?.code ? `throws ${bio.pitchHand.code}` : null]
    .filter(Boolean).join(', ')
  const age = bio?.currentAge ?? player?.currentAge
  const meta = [
    (bio?.primaryNumber ?? player?.primaryNumber) ? `#${bio?.primaryNumber ?? player?.primaryNumber}` : null,
    pos,
    bt ? bt.charAt(0).toUpperCase() + bt.slice(1) : null,
    bio?.height && bio?.weight ? `${bio.height}, ${bio.weight} lb` : null,
    age != null && bio?.active !== false ? `Age ${age}` : null,
  ].filter(Boolean).join(' · ')
  const span = bio && !bio.active ? careerSpan(bio) : null
  const bandLines = bio ? [birthplace(bio), draftLine(bio), span ? `MLB ${span}` : null].filter((l): l is string => !!l) : []
  const stripe = (teamId != null && TEAM_SECONDARY[teamId]) || palette.sub

  const band = (
    <PlayerBand
      background={{ color: palette.bg }}
      stripe={stripe}
      portrait={
        // No fill of its own: the photo is MLB's cut-out on a transparent ground, so the band's color
        // shows straight through. It sat on a 16% white wash, which read as a near miss of the band's
        // own color rather than as a frame.
        <Box role="img" aria-label={name} sx={{
          width: chromePx(84), height: chromePx(84), flexShrink: 0, borderRadius: 2,
          border: `2px solid ${stripe}`,
          backgroundImage: `url(${HEADSHOT_SQUARE(playerId)})`, backgroundSize: 'cover', backgroundPosition: 'center',
        }} />
      }
      name={name}
      badge={plan.roles.length > 1 ? <BandBadge>Two-way</BandBadge> : undefined}
      // THE BAND HOLDS ITS LOADED HEIGHT WHILE IT LOADS. Drawn with the name alone, it grew 32px when
      // the bio and the awards row landed and pushed the tabs and the season down: the layout sweep
      // failed Lindor's page on CI's slower runner three runs in a row (Dec 6, 2026). An unread bio
      // keeps the meta line and two fact lines, and unread awards keep their row, as most players
      // opened (the well-known ones) have; a player with none gives it back once the read says so.
      meta={meta || (bio === undefined ? ' ' : undefined)}
      // Two different blanks: `PlayerBand` keys each line by its text, and two equal keys left one
      // blank line behind in the loaded band, 22px of jump of its own.
      lines={bio === undefined ? [' ', '  '] : bandLines}
      // `teamPalette` solved these whites per team, so the smallest text on the band clears 4.5:1 on
      // all thirty colors (the reason MLB's band is flat where WPBL's washes).
      ink={{ name: palette.text, meta: palette.text, line: palette.sub }}
      chips={awards.length > 0 ? (
        // One row, the biggest honors first (AWARD_RULES' order), the rest behind "+N".
        // Outlined in the band's own line ink, which is solid and solved per team, rather than the
        // shared chip's faded white (see BandChips' `edge`).
        <BandChips edge={palette.sub}>
          {awards.map(a => (
            <Box key={a.key} title={`${a.label}: ${a.seasons.join(', ')}`} sx={{ ...BAND_CHIP_SX, borderColor: palette.sub }}>
              <EmojiEvents aria-hidden sx={{ fontSize: ICON_SIZE.sm, color: '#eab308' }} />
              {a.seasons.length > 1 ? `${a.seasons.length}× ${a.label}` : `${a.label} ${a.seasons[0]}`}
            </Box>
          ))}
        </BandChips>
      ) : awardsGot === undefined ? (
        // Inside BandChips, not a bare chip: the row's own margin is part of the height it holds.
        <Box aria-hidden sx={{ visibility: 'hidden' }}>
          <BandChips edge={palette.sub}>
            {[<Box key="all-star" sx={BAND_CHIP_SX}><EmojiEvents sx={{ fontSize: ICON_SIZE.sm }} />All-Star</Box>]}
          </BandChips>
        </Box>
      ) : undefined}
    />
  )

  // ── the page ──────────────────────────────────────────────────────────────

  const loading = !career || (!careerView && season != null && (!bundle || !log))

  /**
   * THE CARD DRAWN EMPTY, while the career, the season and the game log come in. It was a centered
   * spinner, and the contract and the reference links (which need only the id) drew under it a
   * second or two before the stats: then the season line and a game log landed ABOVE them and pushed
   * everything off the screen. One shift of 0.38 on a phone, in two field reports out of four MLB
   * phone loads in the week to Oct 20, 2026; reproduced at 0.39. Now the summary and the log are
   * the real tables holding samples, so the page has its shape and what loads first stays below it.
   *
   * THE MOST LIKELY SHAPE: one role, guessed off the listed position (a two-way player gains the
   * role strip when the lines say so), and a log long enough for its Show more control.
   *
   * AND AT LEAST A SCREEN TALL. Under the log the loaded card goes on with the trend, the splits and
   * the career table, none of which can be guessed to the pixel; holding a screen keeps the contract,
   * the links and the footer below the fold until the card is there to push them, where moving them
   * costs nothing. Only a player with no major league line ends shorter than this.
   */
  const skeletonRole: Role = positionCode === '1' ? 'pitching' : 'hitting'
  const skeleton = (
    <Box aria-hidden sx={{ minHeight: '100vh' }}>
      <LineCaption picker={<SeasonPicker label={`${season ?? CURRENT_SEASON} season`} season={season ?? CURRENT_SEASON} seasons={[]} onChange={() => {}} />}
        meta={wide ? undefined : <Skeleton variant="text" sx={{ display: 'inline-block', width: '6em' }} />} />
      {wide && <RoleHeading title={skeletonRole === 'pitching' ? 'Pitching' : 'Batting'} first />}
      {statSummary(skeletonRole, true)}
      <StatLogTable title="Game log" part="log" accent={ACCENT_TEXT} preview={MLB_LOG_PREVIEW} placeholder
        statHeaders={skeletonRole === 'pitching' ? ['DEC', 'IP', 'H', 'R', 'ER', 'HR', 'BB', 'SO', 'P'] : ['POS', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB', 'SO', 'TB']}
        rows={Array.from({ length: MLB_LOG_PREVIEW + 3 }, () => ({
          lead: ['Sep 00', '@ BOS'],
          cells: skeletonRole === 'pitching' ? ['W', '6.0', '5', '2', '2', '1', '2', '6', '95'] : ['CF', '4', '1', '1', '1', '0', '1', '1', '0', '1', '1', '2'],
        }))} />
    </Box>
  )
  const noStats = !!career && seasons.length === 0
  const shownRoles = wide ? plan.roles : [activeRole]
  // The device, not the layout: the pager only tracks a finger on a phone-width screen, and the
  // side panel is never one. Read raw for that reason (see usePhoneLayout for the other question).
  const pagerBleed = phoneScreen && !panel

  const body = (
    <Box ref={bodyRef} sx={{ px: 2, pt: 2, pb: 2.5 }}>
      {/* The page's sections, on the full desktop page only (`wide` is never the panel). Flush with
          the band above it, so it reads as the card's own tab row. */}
      {wide && <SectionJumpBar rootRef={bodyRef} accent={ACCENT_TEXT} sx={{ mt: -2 }} />}
      {loading ? skeleton : noStats || (!lines.hitting && !lines.pitching) ? (
        <Box sx={{ textAlign: 'center', py: 5, color: 'text.secondary' }}>
          <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700 }}>{noStats || careerView ? 'No MLB stats' : `No ${season} MLB stats`}</Typography>
        </Box>
      ) : (
        <>
          {!wide && plan.roles.length > 1 && (
            // WPBL's role strip: pinned, so the switch stays in reach down a long game log, with
            // WPBL's padding (more below than above: the pill belongs to the chrome over it). Pinned
            // under the shell's own top in the panel, and under the toolbar on the page, which is
            // 0 on a phone. Bled to the card's edges so the rows scrolling under it do not show
            // through the gutter at either side.
            <Box sx={{
              position: 'sticky', top: panel ? 0 : 'var(--app-header-h, 0px)', zIndex: 2,
              bgcolor: 'background.paper', mx: -2, mt: -2, mb: 1, px: 2, pt: 0.75, pb: 1,
              display: 'flex', justifyContent: 'center',
            }}>
              <SegNav
                options={plan.roles.map(r => ({ value: r, label: r === 'pitching' ? 'Pitching' : 'Batting' }))}
                value={activeRole}
                onChange={v => setRoleTab(v as Role)}
                mb={0}
              />
            </Box>
          )}
          {/* The season, once, over every role: its picker and scope re-slice all of them. */}
          {/* The first role's section starts over the season picker, as on WPBL's card. */}
          {wide && <PartAnchor part={plan.roles[0] === 'pitching' ? 'pitching' : 'batting'} />}
          {wide && lineCaption(null, true)}
          {/* A role's blocks are h3s under its h2 on a desktop; on a phone no role heading sits
              over them, so they are the page's h2s. See SectionLevelContext. */}
          <SectionLevelContext.Provider value={wide ? 3 : 2}>
          {wide || plan.roles.length < 2 ? shownRoles.map((r, i) => roleBlock(r, i === 0)) : (
            // The two roles page under a finger, as on WPBL's card. Bled to the card's edges with the
            // gutter handed back per pane, so a pane slides off the screen rather than clipping at the
            // padding. Off a phone the pager draws the active role alone and needs no bleed.
            <Box sx={{ mx: pagerBleed ? -2 : 0 }}>
              <SwipeableViews
                index={plan.roles.indexOf(activeRole)}
                onIndexChange={i => setRoleTab(plan.roles[i])}
                panels={plan.roles.map(r => roleBlock(r, true))}
                padX={pagerBleed ? 16 : 0}
              />
            </Box>
          )}
          </SectionLevelContext.Provider>
          <SectionLevelContext.Provider value={2}>
          <Fielding lines={hasPost && scope !== 'regular' ? [] : bundle?.fielding ?? []}
            season={season != null && TEAM_SEASONS.includes(season) ? season : null}
            onOpen={onOpenFielding && season != null ? pos => onOpenFielding(pos, season) : undefined} />
          </SectionLevelContext.Provider>
        </>
      )}
      {contract && (
        <SectionLevelContext.Provider value={2}>
          <Box sx={{ mt: BLOCK_GAP }}>
            <SectionHead title="Contract" part="contract" />
            <ContractPanel contract={contract} currentSeason={CURRENT_SEASON} />
          </Box>
        </SectionLevelContext.Provider>
      )}
      <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap', mt: BLOCK_GAP }}>
        <Box component="a" href={`https://www.baseball-reference.com/search/search.fcgi?search=${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" sx={linkPillSx}>Baseball Reference ↗</Box>
        <Box component="a" href={`https://baseballsavant.mlb.com/savant-player/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${playerId}`} target="_blank" rel="noopener noreferrer" sx={linkPillSx}>Baseball Savant ↗</Box>
      </Box>
    </Box>
  )

  const target = { kind: 'player', id: playerId } as const
  const actions = <>
    <FollowChip followed={followed} onToggle={onToggleFollow} name={name} compact={panel} />
    <CompareChip id={playerId} name={bio?.fullName ?? player?.fullName ?? null}
      season={!careerView && season != null ? season : CURRENT_SEASON} compact={panel} />
    <CopyLinkButton url={mlbShareUrl(target)} title={`Copy a link to ${name}`} onCopy={() => trackMlbShare(target)} />
  </>
  const card = (
    <StatCardContext.Provider value={cardEnv}>
      <Box ref={panel ? topRef : undefined} sx={{
        // `clip`, not `hidden`: a hidden box is a scroll container, and the role strip inside would
        // stick to it rather than to the page.
        bgcolor: 'background.paper', overflow: 'clip', scrollMarginTop: 0,
        // Edge to edge on a phone, where the page's gutter would cost the tables two columns.
        ...(panel ? {} : { mx: { xs: -2, sm: 0 }, borderRadius: { xs: 0, sm: 3 }, border: { xs: 'none', sm: '1px solid' }, borderColor: { sm: 'outline' } }),
      }}>
        {band}
        {body}
      </Box>
    </StatCardContext.Provider>
  )

  // The panel is WPBL's player panel on MLB's card: the team as the eyebrow, Expand, Follow and Copy
  // link in the header, and the phone layout in a 525px column.
  if (panel) return (
    <ModalShell
      searchable
      onClose={onClose ?? onBack}
      // The nickname, as WPBL's panel shows its clubs: "Chicago Cubs" beside four controls truncated
      // to "Chicago C…" in the panel's 525px.
      eyebrow={(club ? TEAM_NICKNAME[club.id] ?? club.name : null) ?? bio?.currentTeam?.name ?? player?.currentTeam?.name ?? 'Player'}
      maxWidth={{ xs: chromePx(640), md: chromePx(880) }}
      sheet
      sheetFill
      panel
      openKey={playerId}
      onBack={onBack}
      backLabel={backLabel}
      actions={<>
        {/* Only while it IS the side panel: below md the same shell is a bottom sheet. */}
        {mdUp && onExpand && <ExpandButton onExpand={onExpand} title={`Open ${name}'s full page`} />}
        {actions}
      </>}
    >
      {/* While the panel is up its address is the player's, so it is the page's heading. */}
      <MlbHiddenH1>{`${name}: MLB stats`}</MlbHiddenH1>
      {card}
    </ModalShell>
  )

  return (
    // `width` as well as the cap: on a phone the page sits in a flex column (the footer wrapper),
    // where auto margins alone shrink it to its widest table and push the page off the screen.
    <Box component="article" ref={topRef} sx={{ width: '100%', maxWidth: chromePx(880), mx: 'auto', pb: 4, scrollMarginTop: 'var(--app-header-h, 0px)' }}>
      <MlbPageH1>{`${name}: MLB stats`}</MlbPageH1>
      <DetailPageBar
        onBack={onBack}
        // The nickname on a phone, where "Pittsburgh Pirates" beside Follow and Copy link ellipsizes.
        eyebrow={club ? (<>
          <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{club.name}</Box>
          <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>{TEAM_NICKNAME[club.id] ?? club.name}</Box>
        </>) : (bio?.currentTeam?.name ?? player?.currentTeam?.name ?? 'Player')}
        actions={actions}
      />
      {card}
    </Box>
  )
}

/**
 * The trend chart, kept from the old page: MLB's rolling line with a league-average reference is
 * the one thing the card had that WPBL's does not. A season draws the rolling window over its
 * games; the career is a point a year, and tapping a year opens it. Which one is the page's year
 * menu, not a control here. A season under five games has no window yet and shows the career.
 */
function TrendSection({ career, log, roles, season, mode, official, onYear }: {
  career: Career; log: LogGame[]; roles: Role[]; season: number
  mode: 'rolling' | 'career'
  /** The season's regular-season line, whose OPS and ERA the chart prints as the season's own. */
  official: { hitting: any | null; pitching: any | null } | null
  onYear: (s: number) => void
}) {
  const splits = useMemo(() => careerTrendSplits(career), [career])
  const regular = useMemo(() => log.filter(g => g.gameType === 'R'), [log])
  const shown = mode === 'rolling' && regular.length >= 5 ? 'rolling' : 'career'
  if (splits.length === 0) return null
  return (
    <>
      <SectionHead title="Trend" />
      <Box sx={{ borderRadius: 2, border: '1px solid', borderColor: 'outline', p: { xs: 0.75, sm: 1.5 } }}>
        <Suspense fallback={<Box sx={{ textAlign: 'center', py: 3 }}><CircularProgress size={22} /></Box>}>
          <PlayerTrendsChart
            key={shown}
            splits={splits}
            isPitcher={roles[0] === 'pitching' && roles.length === 1}
            isTwoWay={roles.length > 1}
            gameLog={regular}
            season={season}
            official={official}
            chartMode={shown}
            onYearSelect={shown === 'career' ? onYear : undefined}
          />
        </Suspense>
      </Box>
    </>
  )
}
