import { useDark } from '../ui/useDark'
import { PillGroup } from '../ui/PillGroup'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Typography, Skeleton, useMediaQuery } from '@mui/material'
import { plateAppearances, fmtRate } from './stats'
import { scopedLines, regularSeasonLines, inSeason, seasonsPlayed, latestSeason, seasonGames as seasonSlice, seasonThrough, type SeasonScope } from './season'
import { COUNT_RANK_MIN_FIELD, type WpblStatRank } from './percentiles'
import { useEraBasis } from './EraBasisContext'
import { wpblAccent, wpblColor, wpblSecondary, wpblFullName, outsToIp } from './constants'
import { ModalShell, AfterShellEnters, ShellEnteredSignal, PlayerPortrait, CopyLinkButton, SegNav, chromePx, hoverOnly, CARD_BORDER } from './ui'
import { ExpandButton } from '../ui/ExpandButton'
import { DetailPageBar } from './DetailPageBar'
import { PLAYER_PAGE_W } from './layoutWidths'
import { SectionHead, useRankInk } from './cardParts'
import {
  StatCardContext, SeasonPicker, LineCaption, StatSummary, RoleHeading, PartAnchor, CameoBlock, StatLogTable, BLOCK_GAP,
  PlayerBand, BandBadge, BandChips, BAND_CHIP_SX, type BandFact, BATTING_BEST, PITCHING_BEST, LOG_PREVIEW, CARD_SECTION_SX, type StatCardEnv,
  SectionLevelContext, PAGE_SECTION_BREAK_SX,
} from '../ui/playerCard'
import { SectionJumpBar } from '../ui/SectionJumpBar'
import SwipeableViews from './SwipeableViews'
import { WrittenAbout } from './Reading'
import { aboutPlayerFirst } from './derive/articles'
import { FanPhotoPlayerStrip } from './FanPhotoViews'
import { PlayerClips, usePlayerHasClips } from './Watch'
import { NewsAboutSlot } from './news/NewsAboutSlot'
import { NationalTeamSection, WorldCupSection, hasNationalTeam, hasWorldCup, useNationalTeamEvents, useWorldCupEvents } from './player/WorldCup'
import { PitchLocationCard } from './PitchLocation'
import { explorerPathFor } from './pitchExplorerUrl'
import { toZoneHeight } from './zoneGeometry'
import { heightsByFeedId } from './derive/umpireCalls'
import { useIsAdmin } from '../lib/admin'
import SprayChart from './SprayChart'
import { ZoneMap } from './player/ZoneMap'
import { usePitchProfiles } from './PitchProfile'
import { isBattedBall } from './api'
import { PercentilePanel, PitchTypeSplits, useTrackedSeason } from './player/Tracked'
import { displayPosition, positionName } from './positions'
import { wpblPlayerShortPath, wpblPlayerSlug, WPBL_AWARDS_PATH, WPBL_DRAFT_PAGE, wpblDraftPath } from './routes'
import { LEAGUE_AWARDS_SEASON, leagueAwardsAnnounced, leagueAwardsWon } from './leagueAwards'
import { useLeagueAwardWinners } from './useLeagueAwards'
import { playerMatchups, playerPlayIds } from './derive/matchups'
import { EmojiEvents } from '@mui/icons-material'
import { useTheme as useMuiTheme } from '@mui/material/styles'
import { linkTo } from '../nav'
import { track, EVENTS } from '../lib/analytics'
import type { WpblTeam, WpblPlayer, WpblGame } from './types'
import { useRequestedSection, useSectionScroll } from '../lib/sectionScroll'
import { playerPartAnchor, type PlayerPart } from '../lib/playerParts'
import { formatHeight } from '../lib/height'
import { leagueLine, OVR_COLS } from './statColumns'
import { wpblRoleTables, wpblDisciplineCols, wpblFieldingCols, seasonLead, row as statRow, type RankFor } from './player/statTables'
import {
  statTip, gamePosition, type Role, RankProgress, FieldingLine, MatchupTable, CompareChip,
  BAND_WASH, BAND_WASH_FLOOR, SENTENCE_W, CARD_RANK_BAR,
} from './player/pieces'
import { createBandStore, BandAwareEyebrow, useBandObserver } from './player/bandStore'
import { rbiPairs } from './derive/rbiPairs'
import { PitchByPitch } from './player/PitchByPitch'
import { explorerPitches } from './derive/pitchExplorer'
import { DroveInTable, rbiPairsOf } from './player/DroveIn'
import { usePlayerAwards, usePlayerLines, usePlayerMatchupPlays, useLeagueReads, usePlayerBoard, useSeasonPlayLog, useBatterContact, usePlayerPitches } from './player/usePlayerReads'
import { QualityOfContact } from './QualityOfContact'
import { estimatePitchTypes } from './pitchEstimate'
import { contactFromGroups } from './tracking'
import { SplitsTable } from './player/Splits'
import { BioSection, SocialMarks } from './player/Bio'
import { playerSplits } from './derive/splits'
import { catcherIndex } from './derive/catching'
import { plateAppearanceLines } from '../league/inningLines'
import { WPBL_LEAGUE } from './league'
import { usePlayerSeason } from './player/usePlayerSeason'
import { LeagueChart } from './player/LeagueChart'
import { useWpblRosterMoves, rosterFact } from './useRosterMoves'
import { ROSTER_SEASON } from './offseason2027'
import { joinMoves } from './rosterMoveNames'
import { countryName } from '../intl/countries'
import { getStoredWpblRosterMoves } from './api'
import { ICON_SIZE, TYPE_SCALE } from '../ui/card'
import { shortDate } from '../lib/format'


// Player page: profile, season totals aggregated from box-score lines, where those totals sit
// against the league, and a per-game log. Public read; opened from a roster row, a leaderboard,
// the header search, a Home chip, a Discord link or a shared URL.
//
// TABS ON A PHONE. Every stat block stacked down one scroll runs to about twice the sheet's
// height, gives a two-way player two of everything (two headline blocks, two game logs, two sets
// of table chrome for the same games), and draws noise like fielding percentage over nine games
// as tall as a .400 average. So the roles are a segmented control and only the active one is
// mounted, the same shape Game Center uses for its boards. The control appears ONLY when a
// player has more than one real role; most of the roster is a hitter or a pitcher and sees
// their own numbers with no chrome around them.
//
// ONE WIDE COLUMN FROM md UP. A desktop dialog is not short of height, so the tabs come off and
// every role is drawn as full-width blocks (see desktopRoleBlock); the phone layout is untouched.
//
// The card's parts, its reads and its season arithmetic live in ./player/; this file holds its
// state and draws it.

// ─── the modal ───────────────────────────────────────────────────────────────

export default function PlayerDetailModal({ player, openingSeason = null, teams, games, players, onClose, onOpenGame, onOpenBoard, panel = false, onBack, backLabel, layout = 'modal', onExpand }: {
  player: WpblPlayer
  /** The year to open on, typed with the name in the search ("Whitmore 2026"), or 'career'
   *  ("Whitmore career"). A year the player has no line in falls back to their newest, as any
   *  unknown pick does, and so does a career for a player with one season. */
  openingSeason?: number | 'career' | null
  teams: WpblTeam[]
  games: WpblGame[]
  /** The full roster, needed to prove a name slug is unambiguous. Empty only during the first
   *  moment of a cold load, which the share URL falls back around. */
  players: WpblPlayer[]
  onClose: () => void
  /** Open a game from the log. The section's `openGame` closes this player as it goes, so
   *  Back walks off the game and lands on the player's page again, which is the same stack the
   *  reverse trip already builds (a player opened from a game sits on top of it). Optional only so
   *  a log still renders in a harness that has nowhere to send the click. */
  onOpenGame?: (game: WpblGame) => void
  /** Open the Stats table sorted by a stat with this player picked out, from a rank on the card.
   *  Without it the ranks are plain text. */
  onOpenBoard?: (group: 'hitting' | 'pitching', sortKey: string, opts: { qualified: boolean; playerId: string }) => void
  /** Open as the desktop side panel rather than a centered dialog. See ModalShell's `panel`. */
  panel?: boolean
  /** A back control in the panel's header, for a player opened from the Game Center panel. */
  onBack?: () => void
  backLabel?: string
  /** `page` draws the player as a full page in the section's flow instead of a modal, under the same
   *  bar the full Game Center has. On a desktop that is the desktop layout below (every role in full,
   *  no role tabs); on a phone it is the phone's panes, scrolled by the window rather than a sheet. */
  layout?: 'modal' | 'page'
  /** Offer the side panel's "Expand" to the full page. Shown only while this IS the side panel. */
  onExpand?: () => void
}) {
  const isDark = useDark()
  // The pitch explorer is owner only for now (PitchExplorerPage), so its link is too.
  const explorerOpen = useIsAdmin()

  // The fan awards this player won, for the ribbon under their name. See usePlayerAwards.
  const awards = usePlayerAwards(player.id)
  // The league's own awards. Drawn from this browser's last read until the read lands, so a winner
  // seen before has the chip on the first paint (the rare first sight of one grows the band once).
  // No read before the league announced them: there is nothing to find.
  const leagueWinners = useLeagueAwardWinners(leagueAwardsAnnounced()).shape
  const leagueAwards = useMemo(() => leagueAwardsWon(player.id, leagueWinners), [player.id, leagueWinners])
  // Next season's status (re-signed, or not yet), for the 70 players on the league's 2026 rosters.
  // The read is skipped for everyone else, which is most of a future season's cards.
  const rosterMoves = useWpblRosterMoves()


  /**
   * Which of the two layouts to BUILD, rather than which to show.
   *
   * A CSS `display` pair is wrong here, because both trees would mount: on a phone a two-way
   * player would build the desktop stack as well, which is two game logs and a pitch-location
   * plot rendered to be hidden. The pager exists precisely so that only the role on screen is
   * mounted (see SwipeableViews), and a hidden second tree hands that back.
   *
   * MUI's `md`, asked of the theme, because this file's other breakpoints are MUI's and these two
   * have to agree: the role pills and the pane's rate strip are still hidden with CSS at `md`, so a
   * disagreement would show a phone control over a desktop layout.
   *
   * NEVER WIDE IN THE SIDE PANEL. The panel renders this card's content under a theme with every
   * breakpoint out of reach, so all of its CSS draws the phone layout there (see ModalShell's
   * PANEL_THEME). This hook runs HERE, though, outside that provider, where the viewport is a
   * desktop's; it has to be told, or it would build the desktop stack into a phone-width column
   * and hide the role pills it needs. ModalShell opens the panel on exactly this same `md` test.
   */
  const mdUp = useMediaQuery(useMuiTheme().breakpoints.up('md'))
  const wide = mdUp && !panel
  // Each phone pane's copy of the band, and which of them are on screen. The header takes the
  // player's name when the ACTIVE pane's band has scrolled out, so a reader deep in a game log
  // still sees whose it is. Measured against each band's own scroller (see the observer below), so
  // "out" means scrolled out of the sheet, not merely off the page or still sliding in.
  const bandEls = useRef<(HTMLDivElement | null)[]>([])
  // A store rather than state: see BandStore.
  const bandStore = useMemo(createBandStore, [])
  const setBandHidden = bandStore.set
  const { basis: eraBasis, fmtEra } = useEraBasis()

  // The SHORT /p/<code> form, for pasting into a DM or a post. functions/p 302s it to the readable
  // /wpbl/players/<slug> the address bar shows, which is what Google indexes and what
  // functions/wpbl/index.ts OG-rewrites, so the unfurl still comes across as the player. It needs
  // only the id (no wait on the roster), and is built from the current origin so a link copied out
  // of a local or preview build resolves against that build.
  const shareUrl = useMemo(
    () => `${window.location.origin}${wpblPlayerShortPath(player)}`,
    [player])
  const gameById = useMemo(() => new Map(games.map(g => [g.id, g])), [games])
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])

  // WHICH YEAR. Everything below the band is one season's: the lines are every game the player has
  // ever played, so each read is cut to the year on screen before anything sums it (see inSeason).
  // The player's newest season until the reader picks another, which a retired player's page needs
  // and a current one never notices. Not in the address: it resets with the player, like the scope.
  const [pickedSeason, setPickedSeason] = useState<number | 'career' | null>(openingSeason)
  // Which slice of the season the whole card shows. Defaults to the regular season, which is
  // what this page has always shown and what the OG cards and the Discord `/player` card still
  // publish; the toggle below only appears for a player who actually has postseason lines. Every
  // total, the game log and the pitch plot read through this; the ranks do not (see `ranks`).
  const [scope, setScope] = useState<SeasonScope>('regular')
  const { loading, allBatting, allPitching, allFielding, pitchLocs } = usePlayerLines(player, () => {
    // The rest of what belongs to the PREVIOUS player. The side panel swaps players on every row
    // clicked down a leaderboard, so a Playoffs scope or a scrolled-away band carried over would
    // show the next player's card already filtered, or with the header naming nobody.
    setScope('regular')
    setPickedSeason(openingSeason)
    bandStore.reset()
  })
  // "Whitmore game log" from the search: the part's heading, once its data has drawn it.
  useSectionScroll()
  const seasons = useMemo(
    () => seasonsPlayed([...allBatting, ...allPitching, ...allFielding], games),
    [allBatting, allPitching, allFielding, games])
  const season: number | null = typeof pickedSeason === 'number' && seasons.includes(pickedSeason)
    ? pickedSeason
    : seasons[0] ?? latestSeason(games)
  // EVERY SEASON SUMMED, offered once there are two. No ranks, no percentiles, no qualifying bar:
  // each of those is a season's league and a season's bar, and a career has neither. `season` stays
  // the newest year underneath, for the few things that want a year even then.
  const career = pickedSeason === 'career' && seasons.length > 1
  // Null only with no schedule and no lines, where there is nothing to cut.
  const thisSeason = <T extends { game_id: string }>(rows: T[]): T[] => (career || season == null ? rows : inSeason(rows, games, season))
  const batting = useMemo(() => thisSeason(allBatting), [allBatting, games, season, career]) // eslint-disable-line react-hooks/exhaustive-deps
  const pitching = useMemo(() => thisSeason(allPitching), [allPitching, games, season, career]) // eslint-disable-line react-hooks/exhaustive-deps
  const fielding = useMemo(() => thisSeason(allFielding), [allFielding, games, season, career]) // eslint-disable-line react-hooks/exhaustive-deps
  // That year's games, for whatever measures a season by its schedule: the qualifying bar under
  // the ranks. The schedule handed to a sum stays whole, since the lines are already cut.
  // The kept slice (`seasonSlice`), the array the play-log engines are keyed on (below).
  const seasonGames = useMemo(() => (career || season == null ? games : seasonSlice(games, season)), [games, season, career])


  // The team that season was played for, off the lines, which carry the team of each game: the band
  // wears it, so a past year reads in that year's colors. The newest season keeps the roster's team,
  // which is "now" and is right for a player traded since their last game. A season with no line
  // naming a team falls back to it too.
  const clubId = useMemo(() => {
    if (career || season == null || season === latestSeason(games)) return player.team_id
    const last = [...batting, ...pitching]
      .filter(l => l.team_id)
      .sort((a, b) => (gameById.get(b.game_id)?.game_date ?? '').localeCompare(gameById.get(a.game_id)?.game_date ?? ''))[0]
    return last?.team_id ?? player.team_id
  }, [season, career, games, batting, pitching, gameById, player.team_id])
  const team = useMemo(() => teams.find(t => t.id === clubId), [teams, clubId])
  // Before the teams load there is no team, and wpblAccent's own neutral is the fallback: it is
  // picked to pass AA as text on both themes. A literal '#888' here was 3.5:1 on white, and the
  // layout sweep caught it once the tabs became their own chunks and the page drew a frame sooner.
  const color = wpblAccent(team?.id, isDark)
  // The RAW team colors, for the header band only. Everywhere else on this page uses
  // `color` above, which is the foreground-safe accent.
  const teamPrimary = wpblColor(clubId)
  const teamSecondary = wpblSecondary(clubId)
  // The wash this team can carry, and its mid-ramp at 60% of it so the gradient keeps its shape
  // whatever the end is. Hex pairs because the color is a hex string and this is appended to it.
  const wash = BAND_WASH[clubId ?? ''] ?? BAND_WASH_FLOOR
  const washEnd = wash.toString(16).padStart(2, '0')
  const washMid = Math.round(wash * 0.6).toString(16).padStart(2, '0')

  // Season-scoped like every other number on this page. The tracking read asks for every pitch
  // under every feed id the player has held, which is right for finding them and wrong for
  // plotting them: the card sits beside a pitching line that follows the same scope, and its own
  // caption counts `pt.g` games from that same total.
  // Untyped pitches get their estimated type from EVERY pitch on record, before the cut: a
  // postseason alone can be too few typed pitches to estimate from (pitchEstimate.ts).
  // Each pitch's height moved onto the drawn box from its batter's own zone (zoneGeometry.ts), so a
  // pitch at the top of a short batter's zone is drawn at the top of the box.
  const heightOf = useMemo(() => heightsByFeedId(players), [players])
  const typedPitchLocs = useMemo(() => estimatePitchTypes(pitchLocs).map(r => (
    r.height == null ? r : { ...r, height: toZoneHeight(r.height, heightOf(r.batter_feed_id)) }
  )), [pitchLocs, heightOf])
  const seasonPitchLocs = useMemo(() => scopedLines(thisSeason(typedPitchLocs), games, scope), [typedPitchLocs, games, season, career, scope]) // eslint-disable-line react-hooks/exhaustive-deps
  const trackedPitchGames = useMemo(() => new Set(seasonPitchLocs.map(r => r.game_id)).size, [seasonPitchLocs])
  // The radar's fair balls, cut like the pitches above, and the league's for the same span: the
  // regular season's, whatever the scope, since a postseason is too few balls to be a baseline.
  const contact = useBatterContact(player, career ? null : season)
  const seasonContact = useMemo(() => scopedLines(thisSeason(contact.balls ?? []), games, scope), [contact.balls, games, season, career, scope]) // eslint-disable-line react-hooks/exhaustive-deps
  const leagueContact = useMemo(() => contact.league ? contactFromGroups(regularSeasonLines(thisSeason(contact.league), games)) : null, [contact.league, games, season, career]) // eslint-disable-line react-hooks/exhaustive-deps
  const matchupPlays = usePlayerMatchupPlays(player)
  // Follows the scope toggle like every other number on the card.
  const matchups = useMemo(
    () => (matchupPlays ? playerMatchups(new Set(playerPlayIds(player)), thisSeason(matchupPlays), games, scope) : null),
    [matchupPlays, player, games, season, career, scope, players]) // eslint-disable-line react-hooks/exhaustive-deps
  // The player's balls in play, for the spray chart, off the same plays: every one hit is a plate
  // appearance the player took part in. It used to be a read of the whole league's batted balls, which a
  // player page opened cold paid for in full to draw one player's chart.
  //
  // Matched on the id, never the name: the league mints a new player_id per team, so a traded
  // player's rows carry two of them, and `api_ids` is what makes them one person. The batter
  // id on a play is already our own uuid, so this is the resolved one.
  const myBattedBalls = useMemo(
    () => (matchupPlays ? thisSeason(matchupPlays.filter(p => p.batter_id === player.id && isBattedBall(p))) : []),
    [matchupPlays, player.id, games, season, career]) // eslint-disable-line react-hooks/exhaustive-deps
  const { leagueLines, articles } = useLeagueReads()

  // THE SPLITS, off Find's own plate-appearance lines over the season's play log (derive/splits.ts),
  // so a split here and the same question asked of Find agree. Built over the season's log and the
  // kept slice of its games (`seasonGames`), the arrays Find, the search box and the card's own board
  // (searchAnswers.ts) hand in, so the season's lines are built once and shared. Over the whole
  // schedule, as until Dec 2026, the card and its board each built the same season's lines.
  const playLog = useSeasonPlayLog(career ? null : season)
  // The card's heaviest work, held until the shell is still (ShellEnteredSignal) and then kept, since
  // the shell does not move again for a different player: the two tables below, drawn under the
  // first screen, and the wins-added boards (usePlayerSeason), whose cells hold their place until
  // they land. Each is a whole season of plays; built on whichever render first found the plays
  // cached, each was a frame of 350 to 700ms in the middle of a pick's growth on a phone at 4x.
  const [shellEntered, setShellEntered] = useState(false)
  const markEntered = useCallback(() => setShellEntered(true), [])
  // The tracked pitches the player saw and threw, for Pitch by pitch, joined to the log for each one's call and
  // result. Null while either read is out. A career has no season's log to join, so it has no table.
  const seenRows = usePlayerPitches(player, 'batter', !career && allBatting.some(l => plateAppearances(l) > 0))
  const thrownRows = usePlayerPitches(player, 'pitcher', !career && allPitching.length > 0)
  const joinPitches = (rows: typeof seenRows, whose: 'batterId' | 'pitcherId') => {
    if (career || playLog === 'failed') return []
    if (!rows || !playLog || !shellEntered) return null
    // Joined before the cut to the season and scope: a pitcher's untyped pitches take a type estimated
    // over their whole record (pitchEstimate.ts), as the Pitch types card's do, or the two disagree on
    // one page. A pitch the scorer gives another player is theirs, whatever the radar called it.
    const all = explorerPitches(rows, playLog, players, { estimate: whose === 'pitcherId' })
    return scopedLines(thisSeason(all), games, scope).filter(p => p[whose] === player.id)
  }
  const pitchesSeen = useMemo(() => joinPitches(seenRows, 'batterId'),
    [seenRows, playLog, shellEntered, games, season, career, scope, players, player.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const pitchesThrown = useMemo(() => joinPitches(thrownRows, 'pitcherId'),
    [thrownRows, playLog, shellEntered, games, season, career, scope, players, player.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const splits = useMemo(() => {
    if (!playLog || !shellEntered) return null
    if (playLog === 'failed') return 'failed' as const
    const mine = scopedLines(thisSeason(plateAppearanceLines(WPBL_LEAGUE, playLog, seasonGames)), games, scope)
    const byId = new Map(players.map(p => [p.id, p]))
    const handOf = (id: string | null, key: 'bats' | 'throws') => (id ? byId.get(id)?.[key] ?? null : null)
    // Who caught each of a pitcher's plate appearances, from the box score's catchers and the play
    // log's switches, the index the catcher's arm and CERA are credited by. Needs the whole league's
    // lines, so the Catcher group waits for them rather than reading every catcher as unknown.
    const pitchedHere = mine.some(l => l.pitcher_id === player.id)
    const catcherAt = pitchedHere && leagueLines ? catcherIndex(thisSeason(leagueLines.batting), playLog, players) : null
    const catcherOf = catcherAt ? (l: { game_id: string; fielding_team: string | null; sequence: number }) => {
      const id = l.fielding_team ? catcherAt(l.game_id, l.fielding_team, l.sequence) : null
      const who = id ? byId.get(id) : null
      return who ? { id: who.id, name: who.name } : null
    } : undefined
    return {
      batting: playerSplits('batting', mine.filter(l => l.batter_id === player.id), handOf, scopedLines(batting, games, scope)),
      pitching: playerSplits('pitching', mine.filter(l => l.pitcher_id === player.id), handOf, [], catcherOf),
    }
  }, [playLog, shellEntered, games, seasonGames, season, career, scope, players, player.id, batting, leagueLines]) // eslint-disable-line react-hooks/exhaustive-deps

  // Who this hitter drove in and who drove them in, off the same play log as the splits. The
  // league's pairs are built whole because "driven in by" is everyone else's RBI. The log uncut, as
  // the splits hand it over: it is already the one year's, and the same array reads the lines the
  // splits built rather than building them again (derive/situational.ts).
  const rbiPairsMine = useMemo(() => {
    if (!playLog || playLog === 'failed' || !shellEntered) return null
    const byId = new Map(players.map(p => [p.id, p.name]))
    return rbiPairsOf(rbiPairs(playLog, seasonGames, players, scope), player.id, id => byId.get(id))
  }, [playLog, shellEntered, seasonGames, season, career, scope, players, player.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // A different player also resets the scroll position (see usePlayerLines for the rest): the next
  // player opens at their name, not
  // halfway down a game log at whatever depth the last one was read to. Every scroller in the
  // shell's body, since on the phone layout each role pane scrolls on its own.
  const contentRef = useRef<HTMLDivElement>(null)
  /** The desktop page's column, whose headings the jump bar lists. */
  const pageRef = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef(player.id)
  useEffect(() => {
    if (scrolledFor.current === player.id) return
    scrolledFor.current = player.id
    const body = contentRef.current?.parentElement
    if (!body) return
    for (const el of [body, ...Array.from(body.querySelectorAll<HTMLElement>('*'))]) {
      if (el.scrollTop > 0) el.scrollTop = 0
    }
  }, [player.id])

  const trackedRow = useTrackedSeason(player.id, season, scope, career)

  const {
    bt, pt, ft, battingLog, pitchingLog, hasPostseason, hasBatting, hasPitching,
    hasFielding, fieldedPositions, ranks, valueOn, myValue,
    pitcherFirst, battingCameo, pitchingCameo, twoWay, battingMeta, pitchingMeta,
  } = usePlayerSeason({ player, players, teams, games, seasonGames, season, career, scope, batting, pitching, fielding, leagueLines, eraBasis, thisSeason, holdValue: !shellEntered })
  const ink = useRankInk()
  // The league's lines for the year on screen, for the chart against the league. Never over a career:
  // a career has no league to sit in (see `career`).
  const seasonLeagueLines = useMemo(
    () => (leagueLines && !career ? { batting: thisSeason(leagueLines.batting), pitching: thisSeason(leagueLines.pitching) } : null),
    [leagueLines, games, season, career]) // eslint-disable-line react-hooks/exhaustive-deps
  // Drawn off the player's own lines, which are in before the league's, so the frame holds its place
  // from the first paint rather than arriving under the reader.
  const leagueChart = (r: 'pitching') => {
    if (career || scopedLines(pitching, games, 'regular').length === 0) return null
    return (
      <Box sx={{ mt: BLOCK_GAP }}>
        <LeagueChart role={r} player={player} players={players} teams={teams} seasonGames={seasonGames}
          lines={seasonLeagueLines} color={color} />
      </Box>
    )
  }
  // What the shared card parts need from this section: its stat definitions as tooltips, its rank
  // blue, and the bar a rank has to clear to be printed (see CARD_RANK_BAR).
  const cardEnv = useMemo<StatCardEnv>(
    () => ({ tip: k => statTip(k, eraBasis), ink, rankBar: CARD_RANK_BAR }),
    [eraBasis, ink])


  // The control only exists for a genuine two-way player. Everyone else gets their own numbers
  // with no chrome: a lone pill that cannot be switched away from is worse than no pill.
  //
  // The reader's pick, or null for the primary role. DERIVED rather than copied into state by an
  // effect, because an effect runs a commit late: the render where the lines land and make a
  // pitcher's card lead with pitching would still hold the old 'batting', and the pager would draw
  // the second pane for a frame before swinging back.
  const [pickedRole, setRole] = useState<Role | null>(null)
  // The pick is dropped when the primary role changes, IN THIS RENDER rather than in an effect. As
  // an effect the reset waited for the commit after the lines landed, so a tap on the second pill
  // made in between (the card already drawn pitching-first) was undone by the reset flushing after
  // it: the tap was lost, and on a slow CI runner the role-tab tests failed now and then on exactly
  // that (Dec 15, 2026). Setting state during render is React's own pattern for this: it re-renders
  // before committing, so no frame ever holds the stale pick and nothing is left pending.
  const [pickedUnder, setPickedUnder] = useState(pitcherFirst)
  if (pickedUnder !== pitcherFirst) {
    setPickedUnder(pitcherFirst)
    setRole(null)
  }
  const role: Role = pickedRole ?? (pitcherFirst ? 'pitching' : 'batting')
  // A PART IN THE OTHER PANE, ON A PHONE: "Sato fielding" or "Sato avg" for a two-way player who
  // leads with pitching. The fielding line and the hit locations are drawn in the Hitting pane only,
  // and a pane is not mounted until it is shown, so the scroll waited for a heading that was never
  // drawn. Turned for each request, and again when the lines land and the card learns the player is
  // two-way (which resets the role above, so this is declared after it); a swipe back stays put.
  const battingAsked = useRequestedSection(['fielding', 'spray', 'batting'].map(p => playerPartAnchor(p as PlayerPart)), player.id)
  // "Sato pitch mix" is the pitches thrown, in the Pitching pane (Dec 1, 2026: it opened on whichever
  // pane was showing).
  const pitchingAsked = useRequestedSection(['pitching', 'pitches'].map(p => playerPartAnchor(p as PlayerPart)), player.id)
  useEffect(() => {
    if (!twoWay) return
    if (battingAsked) setRole('batting')
    else if (pitchingAsked) setRole('pitching')
  }, [battingAsked, pitchingAsked, twoWay, pitcherFirst])
  const selectRole = (v: string, via: 'pill' | 'swipe') => {
    const next = v as Role
    if (next === role) return
    // Whether anyone ever looks at the second role is the question this restructure raises,
    // and the tab is the only place it can be answered. Same argument as `wpbl_game_tab`.
    // `via` splits taps from swipes, which is the only way to know whether the gesture is
    // worth what it costs the layout: the band above had to become pinned chrome to give the
    // pager a definite height to live in.
    track(EVENTS.WPBL_PLAYER_ROLE, { role: next, from: role, via, playerId: player.id })
    setRole(next)
  }

  // Opponent label for a game the player appeared in.
  //
  // `lineTeam` is the team the player played THAT game for, off the box-score line, not the one
  // on their roster row. A traded player's old games are still in the log, and reading the
  // current team would ask "was Los Angeles at home?" of a New York game played in July: neither
  // side matches, so the label would fall through to naming the player's own team and the row
  // would read "@ NY" for a game played for New York. The line always knows; the roster row only
  // knows now.
  const oppLabel = (gameId: string, lineTeam: string | null): { date: string; text: string } => {
    const g = gameById.get(gameId)
    if (!g) return { date: '', text: '' }
    const forTeam = lineTeam ?? player.team_id
    const isHome = g.home_team_id === forTeam
    const oppId = isHome ? g.away_team_id : g.home_team_id
    const opp = teamById.get(oppId)
    const date = shortDate(g.game_date)
    const abbr = opp?.abbr ?? oppId
    return { date, text: `${isHome ? 'vs' : '@'} ${abbr}` }
  }

  // The lead columns of one game-log row, plus what tapping it does. Every log builds its
  // stat cells itself and takes the rest from here, so the two of them cannot drift on which
  // team a traded player's row is read against (see oppLabel) or on where the row goes.
  const logRow = (gameId: string, lineTeam: string | null) => {
    const g = gameById.get(gameId)
    const o = oppLabel(gameId, lineTeam)
    // No handler for a game the schedule does not hold, rather than a dead row that looks
    // pressable: the log is built from box-score lines and the schedule is fetched separately,
    // so a line can arrive for a game this render has not seen.
    return { lead: [o.date, o.text], onOpen: g && onOpenGame ? () => onOpenGame(g) : undefined }
  }

  // Box-score lines come back in whatever order the API returns them, which is not
  // chronological, so a game log rendered straight off them reads as shuffled. Sort on the
  // game's real ISO date, not the "Aug 13" label the row displays, which would sort
  // alphabetically and put August after April. Sort is stable, so two games sharing a date
  // (a doubleheader) keep their relative order.
  //
  // NEWEST FIRST. Oldest-first reads down the season the way it was played, which is a nice
  // narrative at ten games and at forty buries last night at the bottom of a scroll, the one row
  // anyone opening a player page late in a season is looking for. It also decides what the
  // capped log shows without scrolling, since the cap clips the BOTTOM of the list (see
  // StatLogTable).
  const newestFirst = <T extends { game_id: string }>(lines: T[]): T[] =>
    [...lines].sort((a, b) => {
      const da = gameById.get(a.game_id)?.game_date ?? ''
      const db = gameById.get(b.game_id)?.game_date ?? ''
      return db.localeCompare(da)
    })

  // Posts naming this player: the ones whose headline names them first (the profiles), then the
  // rest, each newest first. See aboutPlayerFirst.
  const writtenAbout = useMemo(
    () => aboutPlayerFirst(articles.filter(a => a.player_ids.includes(player.id)), player.name ?? ''),
    [articles, player.id, player.name])

  // The position actually played this season, which is not always the one on the roster.
  const pos = displayPosition(player.position, batting, games)
  // THE META LINE IN WORDS. It was "#3 · CF · listed RHP · B/T R/R · 28 yrs", five codes in a row,
  // and "listed RHP" read as a note about our data rather than a fact about the player. What that
  // phrase was protecting is kept: a two-way player whose filed position is the mound says so as a
  // second position ("Center field / Pitcher"), and anyone else the season has moved still names
  // the listing, so a reader who knows them as the team's catcher does not wonder whether we lost
  // them. In Bio since Dec 26, 2026: on the band it ran the line onto a second row.
  const played = positionName(pos.label)
  const filed = pos.overridden ? positionName(pos.official) : null
  const moved = played && filed && filed !== played
  const posText = moved && twoWay ? `${played} / ${filed}` : played
  const hands = [player.bats ? `Bats ${player.bats}` : null, player.throws ? `throws ${player.throws}` : null].filter(Boolean).join(', ')
  // Uniform number leads the meta line when the roster carries one (69 of 118 do). It is a
  // fact of identity a reader looks for first, so it goes ahead of position and handedness.
  // Height only where one was found (scripts/wpbl-heights.json): the league lists none.
  const height = formatHeight(player.height_in)
  const age = player.age != null ? String(player.age) : null
  // HEIGHT AND AGE MOVE WITH THE WIDTH. On a phone they end the meta line, where MLB's band puts
  // them ("Catcher · 5' 6" · Age 24"), since a phone's facts are plain lines and "5' 6"" alone
  // on one would say nothing. On a wide card they are labeled facts beside Hometown: there the
  // facts take the band's right side, the meta line has a narrow column, and with a height in it
  // "Age 24" dropped to a line of its own for most players and not for the rest.
  const subParts = [
    player.jersey_number ? `#${player.jersey_number}` : null,
    posText,
    // A phone's line holds number, position, height and age; the hands are in Bio.
    wide && hands ? hands.charAt(0).toUpperCase() + hands.slice(1) : null,
    wide ? null : height,
    !wide && age ? `Age ${age}` : null,
  ].filter(Boolean)
  // The facts with a label. On a phone they are the lines under the meta, as before; on a wide
  // card they take the band's right-hand side, where the form strip used to repeat the top of the
  // game log. A draft slot on its own ("Round 1, Pick 1") read as a stray line, so it says what it is.
  const draft = player.draft_round
    ? `Round ${player.draft_round}${player.draft_pick ? `, pick ${player.draft_pick}` : ''}`
    : null
  const rosterNext = rosterFact(player.id, rosterMoves && joinMoves(rosterMoves, [player]), Date.now(), joinMoves(getStoredWpblRosterMoves() ?? [], [player]))
  // The draft's facts open the draft board: a pool player's page is where a reader asks "who
  // else is in it" and "where did they go", and the board answers both.
  const draftLink = linkTo(WPBL_DRAFT_PAGE)
  const next = rosterNext && rosterNext.draft ? { ...rosterNext, link: draftLink } : rosterNext
  const facts: BandFact[] = [
    ...(wide && height ? [{ label: 'Height', value: height }] : []),
    ...(wide && age ? [{ label: 'Age', value: age }] : []),
    // "Las Vegas, Nevada": the state says the country. Bio has it whole.
    ...(player.hometown ? [{ label: 'Hometown', value: player.hometown, inline: player.hometown.replace(/^(.+,.+), USA$/, '$1') }] : []),
    // A rostered player's slot is the 2026 draft's, which has its own page (WPBL_DRAFT_YEARS).
    // On a phone only until there is a 2027 status to say instead.
    ...(draft && (wide || !next) ? [{ label: 'Drafted', value: draft, inline: `Drafted ${draft.charAt(0).toLowerCase()}${draft.slice(1)}`, link: linkTo(wpblDraftPath(2026)) }] : []),
    ...(next ? [next] : []),
    // A draft pool addition has no 2026 to place them by, so the band says what they are.
    ...(player.pool?.country ? [{ label: 'Country', value: countryName(player.pool.country) }] : []),
    // Once a move places them, `next` above says where they went instead.
    ...(player.pool && !next ? [{ label: String(ROSTER_SEASON), value: 'Draft pool', inline: `${ROSTER_SEASON}: draft pool`, link: draftLink }] : []),
  ]

  // ── the two panes ──────────────────────────────────────────────────────────

  /**
   * A counting rank worth printing in a cell.
   *
   * The bar is `bestCountingRanks`' own, kept deliberately: top 5, against a field of at least
   * ten, and never a "1st" that is really a tie on zero. What is dropped is that helper's
   * two-row CAP, which was rationing vertical space that a rank sitting inside a cell does not
   * spend. See StatTable.
   */
  const countRank = (rs: WpblStatRank[] | undefined, key: string): WpblStatRank | null => {
    const r = rs?.find(x => x.key === key)
    return r && r.of >= COUNT_RANK_MIN_FIELD && r.rank <= CARD_RANK_BAR && r.value > 0 ? r : null
  }
  /** A rate's rank, at the same bar: a 9th of 16 under an ERA is a verdict, not a fact worth ink. */
  const rateRank = (rs: WpblStatRank[] | undefined, key: string): WpblStatRank | null => {
    const r = rs?.find(x => x.key === key)
    return r && r.rank <= CARD_RANK_BAR ? r : null
  }

  /**
   * A printed rank, and the league table it was taken from: pressing it opens the table sorted by
   * that stat with this player picked out (MLB's stat card did this first). A rate rank is against
   * the QUALIFIED field and a counting rank against everyone who recorded the stat, so the board
   * opens on the same population the rank was counted in, or the row it scrolls to would sit at a
   * different place than "3rd". Wins added and the runs on the bases are places on Run value's
   * boards, which open nothing from here.
   */
  const RATE_KEYS: Record<Role, Record<string, string>> = {
    batting: { AVG: 'avg', OBP: 'obp', SLG: 'slg', OPS: 'ops' },
    pitching: { ERA: 'era', WHIP: 'whip', 'K/BB': 'kbb' },
  }
  const COUNT_KEYS: Record<Role, Record<string, string>> = {
    batting: { HR: 'c_hr', RBI: 'c_rbi', H: 'c_h', R: 'c_r', SB: 'c_sb', '2B': 'c_2b', '3B': 'c_3b', BB: 'c_bb' },
    pitching: { SO: 'c_so', IP: 'c_outs', W: 'c_w', SV: 'c_s' },
  }
  const rankFor: RankFor = (r, label) => {
    if (label === 'WPA' || label === 'BsR') {
      const p = label === 'BsR' ? myValue?.bases : r === 'pitching' ? myValue?.wpaPitching : myValue?.wpaHitting
      return p && p.rank <= CARD_RANK_BAR ? { rank: p } : null
    }
    const group = r === 'pitching' ? 'pitching' : 'hitting'
    const rateKey = RATE_KEYS[r][label]
    const countKey = COUNT_KEYS[r][label]
    const rank = rateKey ? rateRank(r === 'pitching' ? ranks?.pitching : ranks?.batting, rateKey)
      : countKey ? countRank(r === 'pitching' ? ranks?.pitchingCounts : ranks?.battingCounts, countKey)
        : null
    if (!rank) return null
    const key = (rateKey ?? countKey)!
    // The counting keys carry a `c_` prefix, and two of them are spelled differently on the table.
    const col = rateKey ? key : key === 'c_outs' ? 'ip' : key === 'c_s' ? 'sv' : key.slice(2)
    return { rank, onRank: onOpenBoard ? () => onOpenBoard(group, col, { qualified: !!rateKey, playerId: player.id }) : undefined }
  }

  // The Stats table's board for the span on screen, for wOBA, wRC+, FIP and WAR (see usePlayerBoard),
  // and the league's line over the same slice, for the League avg row and the league-relative columns.
  const board = usePlayerBoard(season == null && !career ? null : {
    season: career ? null : season, schedule: games, players, teams, fmtEra, eraBasis,
  })
  const sliceLeague = useMemo(
    () => (leagueLines ? leagueLine(thisSeason(leagueLines.batting), thisSeason(leagueLines.pitching), games, scope) : null),
    [leagueLines, games, season, career, scope]) // eslint-disable-line react-hooks/exhaustive-deps
  // ONE WAR FOR A TWO-WAY PLAYER. Each role's table carries its own side (Pos WAR, Pit WAR), so the
  // one figure that sums the season was on no table. The board's own total, so it cannot disagree
  // with the Stats table; regular season only, as every WAR on the card.
  const ownValue = board?.value?.get(player.id)
  const totalWar = twoWay && scope === 'regular' && ownValue
    ? `Total WAR ${OVR_COLS.find(c => c.key === 'war')!.display!(ownValue)}`
    : null
  const leadsWithSaves = pt.gs === 0 && pt.s > 0
  const tables = (r: Role) => wpblRoleTables(r, {
    bt, pt, league: sliceLeague, board, playerId: player.id, scope, twoWay, value: myValue, valueOn,
    leadsWithSaves, rankFor, fmtEra, eraBasis,
  })
  // Every pitch the player saw or threw, for the plate discipline table and the pitch mix.
  const pitchProfiles = usePitchProfiles({ player, players, teams, games, season: career ? null : season, scope })
  const lead = seasonLead(season, career, scope)
  /** A role's numbers: the summary table and, behind All stats, the standard and advanced lines. */
  const statSummary = (r: Role, placeholder = false) => {
    const t = tables(r)
    const discipline = wpblDisciplineCols(r, pitchProfiles)
    // FIELDING IS THE LAST OF THE FULL TABLES, behind All stats with Standard and Advanced. It was a
    // section of its own after the charts: a one-row table at its own width, the only stat block on
    // the card outside the season tables, and so far down a phone's sheet that a reader who wanted
    // it scrolled past the clips' rail to get there. A season line in the field is one more line of
    // the season. It goes under the role that does the fielding, the batting side for anyone who
    // bats (a two-way player's chances come mostly off the mound), and is drawn once, since a
    // desktop shows both roles. The loading state reserves it on the one role it draws.
    const fieldsHere = placeholder || (hasFielding && r === (pitcherFirst && !twoWay ? 'pitching' : 'batting'))
    // THE RANK LINE IS HELD ONLY UNTIL THE RANKS LAND. Held for good, a player ranked in nothing (a
    // backup short of the qualifying bar) carried an empty line under every season row. Once they
    // land, StatTable keeps the line wherever a column is ranked and drops it where none is.
    return (
      <StatSummary cardKey={player.id} accent={color} league reserveRanks={scope === 'regular' && !career && ranks == null} placeholder={placeholder}
        summary={statRow(lead, t.summary)} standard={statRow(lead, t.standard)} advanced={statRow(lead, t.advanced)}
        discipline={discipline ? statRow(lead, discipline) : null}
        fielding={fieldsHere ? statRow(lead, wpblFieldingCols(placeholder ? null : ft)) : null}
        fieldingCaption={twoWay && fieldedPositions.length > 0 ? fieldedPositions.join(', ').toUpperCase() : undefined} />
    )
  }

  /** How much of a season these numbers are, in the units the qualifying bar is set in.
   *
   *  IT IS THE TABLE'S CAPTION, not a line of its own: set on the table's own top rule, with the
   *  season on the left and the sample on the right, it is what every stat page puts over a line
   *  of numbers, and it connects the rate strip and the table instead of floating between them.
   *
   *  BOTH HALVES SHOW AT EVERY WIDTH. On the desktop card this is the only place that says how
   *  much of a season these numbers are, and the season label is the only place the card says
   *  WHICH season these are. */
  //
  //  THE SCOPE CONTROL SITS ON IT, AT EVERY WIDTH. It used to be a full-size segmented control of
  //  its own on a phone, directly under the band and 160px below the Pitching / Hitting pills, so
  //  the top of the card read as two navigation bars. It re-slices exactly the numbers under this
  //  caption, so it belongs on it, and it is the compact size so it reads as a setting on a section
  //  rather than as navigation. On a phone the sample drops under the season label to make room.
  // Back to the regular season on a new year, as on a new player: the next one may have no playoffs.
  const pickSeason = (y: number | 'career') => {
    setPickedSeason(y)
    setScope('regular')
  }
  const seasonPickerNode = () => {
    const noun = scope === 'postseason' ? 'postseason' : 'season'
    // The year comes off the SCHEDULE rather than the clock (see `season`): this card is a
    // permanent page with a shareable URL, and read next January a wall-clock year would relabel a
    // 2026 line as 2027's.
    const label = career ? (scope === 'postseason' ? 'Career postseason' : 'Career')
      : season != null ? `${season} ${noun}` : noun.charAt(0).toUpperCase() + noun.slice(1)
    return season != null
      ? <SeasonPicker<true> career label={label} season={career ? 'career' : season} seasons={seasons} onChange={pickSeason} />
      : <Typography sx={{ ...sectionSx, mb: 0 }}>{label}</Typography>
  }
  const lineCaption = (r: Role, scopeControl?: React.ReactNode, metaOverride?: React.ReactNode) => (
    <LineCaption
      picker={seasonPickerNode()}
      meta={metaOverride !== undefined ? metaOverride : [r === 'pitching' ? pitchingMeta : battingMeta, totalWar].filter(Boolean).join(' · ')}
      control={scopeControl}
    />
  )

  // The log's totals row only off the regular season. On it the row repeated the season line a
  // few inches above, figure for figure, and on a phone it was the most cramped row on the card.
  // On Playoffs or Both it is the reminder, at the foot of a long list, of which games it adds up.
  const logTotals = scope !== 'regular'

  // Each pane in two halves, because a desktop dialog puts them side by side: `season` is what
  // is true about their year, `log` is the record of the games it came out of. On anything
  // narrower they simply stack in this order and nothing about the reading changes.

  // Where each tracked figure stands in the league, and a hitter's season by pitch group: one stored
  // row (wpbl_tracked_seasons), drawn empty while it loads and left out where there is none. Two
  // blocks in two places: the percentiles under the season line, the pitch types with the charts.
  // For the shared picture: while the season is still being played, the date it runs through, since
  // a screenshot from May circulates in July (null once it is over, or for a career).
  const shareThrough = useMemo(() => {
    if (career || season == null) return null
    // The reader's own calendar day, written out rather than imported from derive/homePlayers, which
    // would put that module in the player chunk's shared code for one line.
    const d = new Date()
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const last = seasonThrough(seasonGames, today)
    return last ? shortDate(last) : null
  }, [career, season, seasonGames])
  const percentileBlock = (r: Role) => {
    const side = r === 'pitching' ? 'pitching' : 'hitting'
    // The sample under the percentiles, in the league's ERA basis like every picture that leaves the
    // site: a 96th percentile from ten innings is not one from sixty.
    const sample = side === 'pitching'
      ? [`${outsToIp(pt.outs)} IP`, `${pt.era == null ? '—' : pt.era.toFixed(2)} ERA`]
      : [`${plateAppearances(bt)} PA`, `${fmtRate(bt.avg)}/${fmtRate(bt.obp)}/${fmtRate(bt.slg)}`]
    const row = trackedRow(side)
    if (row === null || (row !== undefined && row.stats.length === 0)) return null
    // A catcher's pop time and exchange sit in the hitting panel, as Savant's fielding rows do; the
    // fielding row arrives in the same read, so it is loading exactly when this one is.
    const fieldingRow = side === 'hitting' ? trackedRow('fielding') : null
    return (
      <PercentilePanel side={side} catcher={fieldedPositions.includes('c')}
        rows={{ [side]: row?.stats ?? null, fielding: fieldingRow?.stats ?? null }}
        credit={season != null && player.name ? { name: player.name, season, postseason: scope === 'postseason', teamId: clubId ?? null, teamName: team ? wpblFullName(team) : null, position: posText, sample, through: shareThrough, url: shareUrl } : undefined} />
    )
  }
  const hittingRow = trackedRow('hitting')
  const pitchTypeBlock = hittingRow === null ? null
    : <PitchTypeSplits splits={hittingRow === undefined ? null : hittingRow.splits ?? []} />
  // The Strike zone chart, from the same stored row. While the row is read it is drawn empty for a
  // hitter likely to have one: about 40 plate appearances is the 150 pitches and 26 balls in play of
  // the maps' floors (derive/zoneMap.ts), and no postseason has had anyone there.
  const zoneBlock = hittingRow === null ? null
    : hittingRow === undefined
      ? (scope !== 'postseason' && plateAppearances(bt) >= ZONE_RESERVE_PA ? <ZoneMap zones={undefined} /> : null)
      : hittingRow.zones ? <ZoneMap zones={hittingRow.zones} /> : null
  // The batting panel prints exit velocity and hard-hit, so Quality of contact leaves them out.
  const battingRanked = percentileBlock('batting') != null

  // What follows the percentile panel, as three blocks so the desktop page can arrange them.
  const contactBox = (
    <Box sx={{ mt: BLOCK_GAP, '&:empty': { display: 'none' } }}>
      <QualityOfContact balls={seasonContact} league={leagueContact} ranked={battingRanked} />
    </Box>
  )
  const sprayBox = (myBattedBalls.length > 0 || seasonContact.length > 0) && (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="Hit locations" part="spray" />
      {/* Narrower than the chart's own default: at 520 it was the tallest block on the page, about
          500px for eleven percentages. The radar's fair balls are its second view. */}
      <SprayChart plays={myBattedBalls} bats={player.bats} maxWidth={400} radar={seasonContact} />
    </Box>
  )
  const ballsInPlay = Math.max(0, bt.ab - bt.so + bt.sf + bt.sh)
  const pitchesBox = plateAppearances(bt) > 0 && (
    <PitchByPitch side="batting" pitches={pitchesSeen} expected={ballsInPlay} games={gameById} players={players} accent={color} onOpenGame={onOpenGame} />
  )
  const zoneBox = zoneBlock && <Box sx={{ mt: BLOCK_GAP }}>{zoneBlock}</Box>
  const rbiBox = splits !== 'failed' && (bt.r > 0 || bt.rbi > 0) && <DroveInTable pairs={rbiPairsMine} />
  const battingPane = {
    hasLog: battingLog.length > 0,
    percentiles: percentileBlock('batting'),
    pitchTypes: pitchTypeBlock,
    /** The line against every pitcher faced. */
    matchups: <MatchupTable player={player} side="batting" lines={matchups?.vsPitchers ?? []} players={players} scope={scope} accent={color} />,
    splits: splits === 'failed' ? null : (
      <>
        <SplitsTable side="batting" groups={splits?.batting ?? null} accent={color} />
        {!wide && rbiBox}
      </>
    ),
    line: (scopeControl?: React.ReactNode, caption = true) => (
      <>
        {caption && lineCaption('batting', scopeControl)}
        {statSummary('batting')}
      </>
    ),
    season: (
      <>
        {pitchingCameo && (
          <CameoBlock label="Also pitched"
            text={`${fmtEra(pt.era)} ERA over ${outsToIp(pt.outs)} IP, ${pt.so} K`} />
        )}
        {/* Only the meter survives here: the ranks themselves have moved into the cells they
            belong to, and what is left is the administrative note about why some of them are
            missing. Drawn only for a player who is actually short of the bar. */}
        {ranks && ranks.batReason !== 'ok' && (
          <RankProgress reason={ranks.batReason} have={plateAppearances(bt)} need={ranks.qualifiers.minPa}
            unit="PA" fmt={String} noun="batters" color={ink} />
        )}
      </>
    ),
    log: (
      <StatLogTable
        title="Game log" part="log"
        // The box score's order, matching the season line above it. TB stays HERE and not
        // there: over one night it is the slugging line of that night and worth marking as a
        // best game, and over a season it is SLG times at-bats.
        statHeaders={['POS', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB', 'SO', 'TB']}
        // No position in the totals: a season is not played at one. The em dash is this
        // project's glyph for "no value", which is exactly what that cell is. See `logTotals`.
        totals={!logTotals ? undefined : ['—', bt.ab, bt.r, bt.h, bt.doubles, bt.triples, bt.hr, bt.rbi, bt.sb, bt.bb, bt.so, bt.tb]}
        best={BATTING_BEST}
        accent={color}
        rows={newestFirst(battingLog).map(l => ({ ...logRow(l.game_id, l.team_id), cells: [gamePosition(l.position), l.ab, l.r, l.h, l.doubles, l.triples, l.hr, l.rbi, l.sb, l.bb, l.so, l.tb] }))}
      />
    ),
    // No OBP vs SLG chart on a batter's page (Dec 11, 2026): the season line already prints both,
    // and the quality-of-contact and hit-location blocks fill the row it shared.
    chart: null,
    /** What follows the percentile panel. */
    extras: <>{contactBox}{sprayBox}{pitchesBox}{zoneBox}</>,
  }
  // The spray chart's place while its reads are out, for a hitter the box score says put a ball in play.
  const sprayPending = !career && bt.ab > bt.so && (contact.balls === undefined || matchupPlays == null)
  const pitchCard = (part: 'all' | 'arsenal' | 'locations') => (trackedPitchGames > 0 && pt.g > 0 && trackedPitchGames * 2 >= pt.g
    // "Pitch mix" in search lands on the half with the pitch types' table.
    ? (
      <Box sx={{ mt: BLOCK_GAP }}>
        {part !== 'locations' && <PartAnchor part="pitches" />}
        <PitchLocationCard part={part} rows={seasonPitchLocs} gamesPitched={pt.g} throws={player.throws}
          plays={Array.isArray(playLog) ? playLog : null}
          explorerHref={explorerOpen && players.length > 0 ? explorerPathFor('pitcher', wpblPlayerSlug(player, players)) : undefined} />
      </Box>
    ) : null)
  const thrownBox = pt.g > 0 && (
    <PitchByPitch side="pitching" pitches={pitchesThrown} expected={pt.pitches} games={gameById} players={players} accent={color} onOpenGame={onOpenGame} />
  )
  const pitchingPane = {
    hasLog: pitchingLog.length > 0 || seasonPitchLocs.length > 0,
    percentiles: percentileBlock('pitching'),
    pitchTypes: null,
    /** What every batter faced did against this pitcher. */
    matchups: <MatchupTable player={player} side="pitching" lines={matchups?.vsBatters ?? []} players={players} scope={scope} accent={color} />,
    splits: splits === 'failed' ? null : <SplitsTable side="pitching" groups={splits?.pitching ?? null} accent={color} />,
    line: (scopeControl?: React.ReactNode, caption = true) => (
      <>
        {caption && lineCaption('pitching', scopeControl)}
        {statSummary('pitching')}
      </>
    ),
    season: (
      <>
        {battingCameo && (
          // The slash line only from a handful of plate appearances up: over one at-bat it printed
          // ".000/.000/.000, 0-for-1", three rates restating the one fact after them.
          <CameoBlock label="Also batted"
            text={`${plateAppearances(bt) >= CAMEO_RATES_PA ? `${fmtRate(bt.avg)}/${fmtRate(bt.obp)}/${fmtRate(bt.slg)}, ` : ''}${bt.h}-for-${bt.ab}${bt.bb ? `, ${bt.bb} BB` : ''}${bt.hr ? `, ${bt.hr} HR` : ''}`} />
        )}
        {ranks && ranks.pitReason !== 'ok' && (
          <RankProgress reason={ranks.pitReason} have={pt.outs} need={ranks.qualifiers.minOuts}
            unit="IP" fmt={outsToIp} noun="pitchers" color={ink} />
        )}
      </>
    ),
    log: (
      <>
        {/* THE GAME LOG FIRST, and the pitch plot under it. League pitch tracking reaches a handful
            of games (the card's own summary reads like "44 pitches · 1 of 5 games") and the
            endpoints carrying it are key-gated, so the gap is not going to close. A complete record
            of every appearance outranks a sample of one of them. */}
        {/* No POS column here, unlike the batting log: a pitching line's position is 'p'
            in every row of every pitcher's season. */}
        <StatLogTable
          title="Game log" part="log"
          statHeaders={['DEC', 'IP', 'H', 'R', 'ER', 'HR', 'BB', 'SO', 'P']}
          // The record stands in for the decision column, which is the only cell here whose
          // season form is a different thing from the sum of the games above it.
          totals={!logTotals ? undefined : [`${pt.w}–${pt.l}`, outsToIp(pt.outs), pt.h, pt.r, pt.er, pt.hr, pt.bb, pt.so, pt.pitches]}
          best={PITCHING_BEST}
          accent={color}
          rows={newestFirst(pitchingLog).map(l => ({ ...logRow(l.game_id, l.team_id), cells: [l.decision ?? '—', outsToIp(l.outs), l.h, l.r, l.er, l.hr, l.bb, l.so, l.pitches ?? '—'] }))}
        />
      </>
    ),
    // ONLY WITH HALF THE PITCHER'S GAMES TRACKED. Until Dec 2026 the league's radar had reached
    // the first couple of games of the season, so for nearly every pitcher this plot was a handful
    // of pitches from one outing (13 pitches, 1 of 9 games). Every 2026 game is tracked now; the
    // gate stays for a season the league publishes in batches.
    chart: leagueChart('pitching'),
    extras: <>{pitchCard('all')}{thrownBox}</>,
  }

  /**
   * THE LOADING STATE: this card drawn empty, in the same tree the loaded card uses.
   *
   * It used to be the band pinned over a spinner. When the lines landed the band moved from that
   * pinned slot into the pane's scroller, so React threw the portrait away and drew it again, and
   * everything under it arrived at once. Now the pane is the real pane holding samples (see
   * FigureBar), so the band stays put, the portrait is the same element, and the bars under it
   * become figures in place.
   *
   * THE MOST LIKELY SHAPE, where the shape depends on what has not loaded: one role, guessed off
   * the filed position (a two-way player gains the role switch above the band when the lines say
   * so); the Regular / Playoffs control, held invisibly, since every team in the league played in
   * the postseason; the hitter's sample line under the caption, which a qualified pitcher's card
   * does not have; and a game log long enough for its Show more control.
   */
  const skeletonPane = (r: Role) => {
    const logHeaders = r === 'pitching'
      ? ['DEC', 'IP', 'H', 'R', 'ER', 'HR', 'BB', 'SO', 'P']
      : ['POS', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'BB', 'SO', 'TB']
    const logCells = r === 'pitching' ? ['W', '5.0', '5', '2', '2', '1', '2', '5', '80'] : ['CF', '4', '1', '1', '1', '1', '1', '1', '1', '1', '1', '2']
    return {
      hasLog: true,
      // The panel, loading, between the line and the log: the most likely shape (every 2026 game is
      // tracked), and it sits above the log now, so leaving it out would push the log down on load.
      percentiles: <PercentilePanel side={r === 'pitching' ? 'pitching' : 'hitting'} catcher={false} rows={{}} />,
      pitchTypes: null,
      matchups: null,
      splits: null,
      chart: null,
      extras: null,
      season: null,
      // The loaded summary over the totals so far, every figure a bar: the same columns, the same
      // rank line and league row, so the tables are the height they will be.
      line: (_scopeControl?: React.ReactNode, caption = true) => (
        <>
          {caption && lineCaption(r,
            <Box aria-hidden sx={{ visibility: 'hidden' }}>{scopeNav}</Box>,
            r === 'pitching' ? '' : <Skeleton variant="text" sx={{ display: 'inline-block', width: '3.5em' }} />)}
          {statSummary(r, true)}
        </>
      ),
      log: (
        <StatLogTable
          title="Game log" part="log"
          statHeaders={logHeaders}
          accent={color}
          placeholder
          rows={Array.from({ length: LOG_PREVIEW + 3 }, () => ({ lead: ['Aug 00', '@ BOS'], cells: logCells }))}
        />
      ),
    }
  }
  // THE DESKTOP WAITS FOR THE CLIPS TOO, because it draws them above the World Cup, the photos and
  // the reading, and has to know whether there is a row to make room for. Both reads are cached app-wide and usually land
  // before the player's lines; when they do not, the skeleton simply stays a moment longer.
  const hasClips = usePlayerHasClips(player.id)
  const deskSkeleton = loading || (wide && hasClips == null)
  const paneFor = (r: Role) => (deskSkeleton ? skeletonPane(r) : r === 'pitching' ? pitchingPane : battingPane)

  // One control, drawn on the season caption at every width (see lineCaption).
  const scopeNav = (
    <PillGroup
      options={[
        { value: 'regular', label: 'Regular' },
        { value: 'postseason', label: 'Playoffs' },
        { value: 'all', label: 'Both' },
      ]}
      value={scope}
      onChange={v => setScope(v as SeasonScope)}
    />
  )

  const showTabs = twoWay
  // The pager's index space, primary role first. A two-way player gets both panes; everyone
  // else gets exactly one, which is what keeps a lone unswitchable pill off the page. A
  // one-panel pager is not a special case: it simply has no neighbor to reach, so a sideways
  // drag rubber-bands and lets go, which is the same answer the tab bar gives.
  //
  // While loading, the one role the filed position points to: see skeletonPane.
  const roles: Role[] = deskSkeleton
    ? [/P/.test(player.position ?? '') ? 'pitching' : 'batting']
    : twoWay
      ? (pitcherFirst ? ['pitching', 'batting'] : ['batting', 'pitching'])
      : [pitcherFirst ? 'pitching' : 'batting']
  const roleIndex = Math.max(0, roles.indexOf(role))
  // Fielding and the reading list belong to the PLAYER, not to a role, so they ride inside
  // whichever pane is on screen rather than sitting under the pager: a block below the panes
  // would be pinned chrome at the bottom of the sheet, and a block in only the primary pane
  // would hide a catcher's fielding line behind a tab.
  //
  /**
   * THE DESKTOP PAGE: the season, then a titled section per role.
   *
   * IT WAS ONE STACK OF SAME-SIZED LABELS. Every block had the same small uppercase heading, so
   * "PITCHING" (six blocks) read at the size of "FIELDING", a two-way player's batting started four
   * sections below the fold, and the clips, the most human thing on the page, were last. Now:
   *
   *   1. THE SEASON: the picker and Regular / Playoffs / Both, page-level because they re-slice
   *      every number below.
   *   2. A SECTION PER ROLE under a real heading (RoleHeading) carrying the sample: the season as a
   *      stat table with All stats under it, the percentile panel, then the game log, the
   *      matchups, the splits and the charts.
   *   3. The video, the World Cup, then the photos and the reading.
   *
   * THE SAME ORDER AS A PHONE'S PANE, block for block, so the card is one card at two widths.
   *
   * NO TABS ON A DESKTOP: a desktop dialog is not short of height, and a two-way player is exactly
   * who a stat site puts two tables on one page for. The phone keeps the pager and the pills.
   */
  const roleName = (r: Role) => (r === 'pitching' ? 'Pitching' : 'Hitting')
  const roleMeta = (r: Role) => (deskSkeleton ? '' : r === 'pitching' ? pitchingMeta : battingMeta)
  const desktopCaption = (
    <LineCaption picker={seasonPickerNode()} meta={deskSkeleton ? undefined : totalWar ?? undefined} control={hasPostseason || deskSkeleton
      ? <Box sx={deskSkeleton ? { visibility: 'hidden' } : undefined} aria-hidden={deskSkeleton || undefined}>{scopeNav}</Box>
      : undefined} />
  )
  // Drawn empty at its loaded height, since the game log under the pair would move when it landed.
  const trackedHalf = (r: Role) => (
    deskSkeleton || (r === 'batting' && !sprayBox && sprayPending) ? (
      <Box sx={{ mt: BLOCK_GAP }}>
        <SectionHead title={r === 'pitching' ? 'Pitch types' : 'Hit locations'} />
        <Skeleton variant="rounded" sx={{ height: chromePx(TRACKED_HALF_H) }} />
      </Box>
    ) : r === 'pitching' ? pitchCard('arsenal') : sprayBox || null
  )
  const desktopRoleBlock = (r: Role, first: boolean) => {
    const pane = paneFor(r)
    return (
      // The loading block is keyed apart: its role is a guess, and a pitcher who leads with hitting had
      // the same block slid 2,600px down the page when the lines landed (0.43 of layout shift).
      <Box key={deskSkeleton ? 'loading' : r}>
        <RoleHeading title={roleName(r)} caption={roleMeta(r)} first={first} part={first ? undefined : r === 'pitching' ? 'pitching' : 'batting'} />
        {pane.line(undefined, false)}
        {/* THE CAMEO AND THE QUALIFYING METER: without them a desktop reader of a below-the-bar
            player meets four unranked rates and no word about why, and a two-way cameo loses the
            one line saying the player also pitched. Capped to a reading measure, because both are
            sentences and a sentence set across 1050px is not read. */}
        <Box sx={{ maxWidth: chromePx(SENTENCE_W) }}>{pane.season}</Box>
        {/* THE PERCENTILES UNDER THE SEASON LINE, BESIDE THE CHART OF WHAT THEY RANK: hit locations for a
            hitter, pitch types and movement for a pitcher. Stacked, a panel capped at 800px sat four
            screens above its charts (Dec 24, 2026, docs/PLAYER_PAGE.md). Then the wide tables
            take the width, and the narrow ones pair up beside a chart of their height. */}
        <DesktopPair>
          {pane.percentiles}
          {trackedHalf(r)}
        </DesktopPair>
        {deskSkeleton
          ? <PitchByPitch side={r} pitches={null} games={gameById} players={players} accent={color} />
          : r === 'pitching' ? thrownBox : pitchesBox}
        {pane.log}
        {deskSkeleton ? null : r === 'pitching' ? (
          <>
            <DesktopPair>
              {pane.matchups}
              {pane.chart}
            </DesktopPair>
            {pane.splits}
            {pitchCard('locations')}
          </>
        ) : (
          <>
            <DesktopPair>
              {zoneBox ? <Box>{pane.matchups}{rbiBox}{contactBox}</Box> : <>{pane.matchups}<Box>{rbiBox}{contactBox}</Box></>}
              {zoneBox}
            </DesktopPair>
            {pane.splits}
            {pane.pitchTypes}
          </>
        )}
      </Box>
    )
  }

  /**
   * THE PHONE'S PANE, and only the phone's: above 900px `wide` swaps this whole pager out for
   * `desktopRoleBlock`, and `wide` is MUI's `md` to the pixel. Do not add `md` layout here: it
   * cannot render, and an unreachable layout is the first thing the next reader finds when they
   * go looking for how the desktop works.
   */
  /** The team band. Drawn once, pinned, on a desktop; once per pane, scrolled, on a phone. */
  const bandBlock = (ref?: (el: HTMLDivElement | null) => void) => (
    <PlayerBand
      bandRef={ref}
      // A grab surface only while pinned; a pane's copy (the one handed a ref) scrolls natively.
      // See PlayerBand.
      grab={!ref}
      // The secondary washes OVER an opaque primary rather than being the last stop of a gradient
      // that runs out of color. As a plain gradient the right-hand end would be `secondary` at low
      // alpha over whatever sits behind the card, which in light mode is white, so the band would
      // fade to near-white exactly where text sits. Washing over the primary keeps every point on the
      // band dark enough for white text, and the team's actual hue stays visible in light mode.
      //
      // MORE OF THE TEAM, LESS OF THE BLACK: the wash starts early and ramps to whatever each team can
      // carry, so the band reads as the team's colors rather than as black with a hint of something
      // in one corner. See BAND_WASH for what sets the number.
      background={{
        color: teamPrimary,
        image: `linear-gradient(105deg, transparent 0%, transparent 26%, ${teamSecondary}${washMid} 62%, ${teamSecondary}${washEnd} 100%)`,
      }}
      stripe={teamSecondary}
      // A rounded square rather than a circle, and bigger. A circle crops a head-and-shoulders
      // portrait to the face; at this size there is room for the shoulders and the uniform, which
      // is most of what makes a player recognizable. One size at every width, deliberately: a JS
      // media query picking a size does not re-render on a live window resize the way the band's
      // CSS breakpoints do.
      portrait={<PlayerPortrait key={player.id} name={player.name} teamId={clubId} square size={84} priority />}
      // The page's <h1>. A player page is a modal over a tab but it is a real page with its own URL
      // and title, and the tab underneath stops rendering an h1 while this is open; see PageHeading.tsx.
      name={player.name}
      // Where a player picked in the search lands on a desktop, the row's photo and name morphing
      // into these (src/ui/pickMorph.tsx). Inert on a phone, where a pick does not move.
      pickId={`player-${player.id}`}
      nameAs="h1"
      badge={twoWay ? <BandBadge>Two-way</BandBadge> : undefined}
      meta={subParts.length > 0 ? subParts.join(' · ') : undefined}
      // 0.75 alpha (PlayerBand's default) for the phone's lines and the wide card's labels: the band
      // carries a strong team hue, and at 0.62 they fall to 3.7:1 over New York's sky blue. Separate
      // FACTS: the draft line shows for a player with no hometown on file.
      facts={facts}
      // THE FAN AWARDS THIS PLAYER WON, as a seal under the facts rather than a card further down: it
      // is a fact about the player, it outlasts the season, and a card would put it below the fold on
      // a phone. A real link, so it is crawlable and opens in a new tab. Gold trophy on a light wash,
      // the one mark the results sheet itself spends on a winner.
      //
      // THE LEAGUE'S AWARDS GO FIRST, and say whose they are by carrying the season and no "Fan vote":
      // they are the official honor, and a fan award beside one is the reader's footnote to it.
      chips={<>{awards.length + leagueAwards.length > 0 ? (
        // One row like MLB's band, the rest behind "+N" (see BandChips).
        <BandChips noun={leagueAwards.length > 0 ? ['award', 'awards'] : ['fan award', 'fan awards']}>
          {[...leagueAwards.map(a => (
            <Box key={`league-${a.id}`} {...linkTo(WPBL_AWARDS_PATH)}
              onClickCapture={() => track(EVENTS.WPBL_AWARD_OPEN, { from: 'player', category: `league:${a.id}` })}
              aria-label={`${LEAGUE_AWARDS_SEASON} WPBL ${a.title}. See the awards`}
              sx={{
                ...BAND_CHIP_SX,
                ...hoverOnly({ bgcolor: 'rgba(255,255,255,0.26)' }),
                '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 2 },
              }}>
              <EmojiEvents aria-hidden sx={{ fontSize: ICON_SIZE.sm, color: '#eab308' }} />
              {LEAGUE_AWARDS_SEASON} {a.title}
            </Box>
          )), ...awards.map(a => (
            <Box key={a.id} {...linkTo(WPBL_AWARDS_PATH)}
              onClickCapture={() => track(EVENTS.WPBL_AWARD_OPEN, { from: 'player', category: a.id })}
              aria-label={`2026 fan award: ${a.title}. See the results`}
              sx={{
                ...BAND_CHIP_SX,
                ...hoverOnly({ bgcolor: 'rgba(255,255,255,0.26)' }),
                '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 2 },
              }}>
              <EmojiEvents aria-hidden sx={{ fontSize: ICON_SIZE.sm, color: '#eab308' }} />
              Fan vote · {a.title}
            </Box>
          ))]}
        </BandChips>
      ) : null}
      {/* On the player's own row, so they are here from the first paint. */}
      <SocialMarks links={player.links} playerId={player.id} playerName={player.name} /></>}
    />
  )
  const band = bandBlock()

  // Where the band and the scope toggle live, and whether the header shows the player's name.
  // Pinned on a desktop (a dialog is not short of height), and pinned while there is nothing to
  // scroll (loading, or a player with no stats), since a scroller around a spinner buys nothing.
  const noStats = !loading && !hasBatting && !hasPitching && !hasFielding
  // The player's World Cups (player/WorldCup.tsx). Read here, once, because a two-way card draws
  // it in each role's pane, and because a player with no WPBL line is exactly the one whose card
  // is otherwise empty. Whether there are any is known before the read, so the section is drawn
  // empty from the first frame rather than arriving late.
  const worldCup = useWorldCupEvents(player.id)
  // Regional national-team events follow it, as their own section (player/WorldCup.tsx). First on
  // the card when there is no World Cup to come before them.
  const showsWorldCup = hasWorldCup(player.id) && worldCup?.length !== 0
  const nationalTeam = useNationalTeamEvents(player.id)
  const worldCupSection = (first = false) => (
    <>
      <WorldCupSection events={worldCup} playerId={player.id} playerName={player.name} accent={color} first={first} />
      <NationalTeamSection events={nationalTeam} playerId={player.id} playerName={player.name} accent={color} first={first && !showsWorldCup} />
    </>
  )
  const bioSection = (first = false) => (
    <BioSection first={first} links={player.links} playerId={player.id} playerName={player.name} facts={[
      { label: 'Hometown', value: player.hometown },
      { label: 'Bats / Throws', value: player.bats || player.throws ? `${player.bats ?? '—'} / ${player.throws ?? '—'}` : null },
      { label: '2026 Draft', value: draft },
      { label: 'Listed position', value: moved && !twoWay ? filed : null },
    ]} />
  )
  // A phone page pins it too, in the sense that matters here: drawn once, over the role pills,
  // rather than once per pane. The window scrolls a page, so nothing about it stays on screen, and
  // the pills then sit under the player they switch rather than above the band.
  const asPage = layout === 'page'
  const bandPinned = wide || noStats || asPage
  useBandObserver(bandEls, setBandHidden, bandPinned, player.id, twoWay, pitcherFirst, loading)


  const panels = roles.map((r, i) => {
    const pane = paneFor(r)
    return (
      // `pt` answers to the role pills, because what sits directly under them is the rate strip:
      // full pane padding plus the optical space a large numeral carries above its digits would put
      // the widest gap on the card between the control and the numbers it controls.
      <Box key={r} sx={{ px: 2, pt: showTabs ? 1 : 2, pb: 2 }}>
        {/* Its blocks are the page's second level on a phone, where no role heading sits over them:
            the pager names the role. See SectionLevelContext. */}
        <SectionLevelContext.Provider value={2}>
        {/* "Sato era": the pane is the role's section on a phone, and the pager names it. */}
        {!loading && <PartAnchor part={r === 'pitching' ? 'pitching' : 'batting'} />}
        {/* The band bleeds to the pane's edges (it was full-width when pinned). The scope toggle
            is on the season caption below it (see lineCaption). */}
        {!bandPinned && (
          <Box sx={{ mx: -2, mt: showTabs ? -1 : -2, mb: 2 }}>
            {bandBlock(el => { bandEls.current[i] = el })}
          </Box>
        )}
        {/* What a search pick holds back while the card grows and then lets rise in, one block
            after another (src/ui/pickMorph.tsx). A plain block, so the margins inside it fall where
            they did without it. Only the first screen: what mounts after the shell enters is below it. */}
        <div data-pick-rise="">
          {pane.line(hasPostseason ? scopeNav : undefined)}
          {pane.season}
          {/* The desktop's order, for the reason given there. The panel mounts with the line rather
              than after the sheet rises: it is thirteen short rows, and deferred, the log under it
              would move down when it landed. */}
          {pane.percentiles}
          {pane.log}
        </div>
        {/* Everything under the log is below the first screen of a phone, so it mounts once the
            sheet has finished rising instead of during it. See AfterShellEnters. */}
        <AfterShellEnters>
          {pane.matchups}
          {pane.splits}
          {pane.pitchTypes}
          {pane.extras}
          {pane.chart}
          {/* Fielding is behind All stats (see statSummary), except for a defensive-only cameo,
              which has no season table to put it under. */}
          {hasFielding && !hasBatting && !hasPitching && <FieldingLine ft={ft} />}
          {/* After the stats and before the World Cup, as on a desktop (see the desktop's note). */}
          <PlayerClips playerId={player.id} />
          {worldCupSection()}
          {bioSection()}
          {/* Rendered even for a player with no line yet (see the no-stats branch below): someone
              who has been written about but has not logged a game is exactly the case where this
              is the most interesting thing on the page. Renders nothing when nobody has written
              about the player, which is most of the roster. */}
          <Box sx={PAGE_SECTION_BREAK_SX}>
            <FanPhotoPlayerStrip playerId={player.id} players={players} />
            <WrittenAbout articles={writtenAbout} title={`Written about ${player.name}`} accent={color} wide />
            <NewsAboutSlot kind="player" id={player.id} />
          </Box>
        </AfterShellEnters>
        </SectionLevelContext.Provider>
      </Box>
    )
  })

  // Full team name where it fits, the nickname on a phone. The header row also carries the
  // Compare and Copy-link chips and the close button, and "New York Heights" plus those two
  // chips overran a 360px header and ellipsized the team to "New York Heig…". The nickname
  // ("Heights") is the same fact, shorter, and clears the row; both are the team, so this
  // reads as a compact label rather than a truncation.
  const clubEyebrow = team ? (
    // The side panel's header is as narrow as a phone's and carries the same two chips, but it
    // renders outside the panel's phone theme (it is the shell's chrome, not the card), so its
    // breakpoints see a desktop. It is told instead, or "San Francisco Firebells" ellipsizes.
    mdUp && panel ? team.name : (
      <>
        <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{wpblFullName(team)}</Box>
        <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>{team.name}</Box>
      </>
    )
  ) : 'Player'
  const eyebrow = bandPinned ? clubEyebrow : (
    <BandAwareEyebrow store={bandStore} index={roleIndex} name={player.name}>{clubEyebrow}</BandAwareEyebrow>
  )
  const actions = (
    <>
      <CompareChip player={player} roster={players} />
      <CopyLinkButton url={shareUrl} title={`Copy a link to ${player.name}`}
        onCopy={() => track(EVENTS.WPBL_SHARE_COPIED, { kind: 'player', playerId: player.id })} />
    </>
  )
  const body = (
    <StatCardContext.Provider value={cardEnv}>
      <ShellEnteredSignal onEntered={markEntered} />
      {/* Two sizings, because the sheet and the dialog are shaped differently, and the same
          arrangement the game card uses for the same reason.
          On a phone the sheet holds a definite height, so this fills it (`flex: 1`) and every
          percentage below resolves, which is what lets each role pane scroll itself and what
          gives the pager a slot to live in at all.
          Above sm the modal is content-height on purpose, so a short player sizes it down
          instead of forcing full height, and this is clamped rather than filled. `flex: 1`
          there would collapse the pane to nothing, since a flex item with a zero basis
          contributes nothing to an auto-height parent. */}
      {/* Busy while the panes are samples: a screen reader is told the card is still arriving
          rather than read a page of empty cells. */}
      <Box ref={contentRef} aria-busy={loading || undefined} sx={{
        display: 'flex', flexDirection: 'column', minHeight: 0,
        flex: { xs: '1 1 0%', sm: '0 1 auto' },
        maxHeight: { xs: 'none', sm: '100%' },
      }}>
      {/* Identity, on the team's own colors.
          The band takes the team's PRIMARY as its background: all four WPBL primaries are
          near-black (BOS #00281e, LA #000000, NY #091b47, SF #2d1747), so white text clears 12:1
          on every one of them and the wash of secondary across the right stays well under the
          point where it would stop being readable. The stripe along the bottom is the secondary
          at full strength, which is where each team's actual hue lives: orange, gold, sky, red.
          It carries the same 2px as the ring around the portrait sitting on it, deliberately, so
          the band reads as one object drawn in one weight rather than as a photo with a heavier
          rule under it.
          Deliberately NOT `wpblAccent`: that is the foreground-safe variant, built to be read
          as text on the page background. Here the color IS the background. */}
      {/* `data-sheet-drag` makes this band the sheet's grab surface on a phone, and it is not
          decoration: this page is taller than the sheet, so its body is a real scroller, and a
          scroller takes ownership of a touch before the drag handler can. That would leave the
          small handle and the eyebrow bar as the only places a reader could pull the card back
          down. The band is the obvious thing to grab and the one block here nobody scrolls to
          READ, which is exactly the trade the attribute is for. See useSheetDrag. */}
      {/* PINNED ON A DESKTOP, SCROLLED ON A PHONE. It used to be pinned everywhere, which a phone could
          not afford: with the sheet's header and the scope toggle it held about 240px of an 812px
          screen still while the stats scrolled in what was left. On a phone it is now the first thing
          in each pane's scroller (see `panels`), and the sheet header takes the player's name once
          it has scrolled away (see `bandOut`), so whose numbers these are is never off screen. It
          stays a drag surface: at the top of the pane, where it is, a pull down closes the sheet. */}
      {bandPinned && band}

      {/* No loading branch: while the lines are in flight the panes below are drawn from samples
          (see skeletonPane), so the card has its finished shape from the first frame. */}
      {noStats ? (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 2 }}>
          {showsWorldCup || (hasNationalTeam(player.id) && nationalTeam?.length !== 0) ? worldCupSection(true) : (
            <Box sx={{ textAlign: 'center', py: 5, color: 'text.secondary' }}>
              <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 700 }}>No stats</Typography>
            </Box>
          )}
          {bioSection()}
          <FanPhotoPlayerStrip playerId={player.id} players={players} />
          <PlayerClips playerId={player.id} />
          <WrittenAbout articles={writtenAbout} title={`Written about ${player.name}`} accent={color} />
          <NewsAboutSlot kind="player" id={player.id} />
        </Box>
      ) : (
        <>
          {/* Regular / Playoffs / Both, for a player who actually played in the postseason. A
              card-level control, above the role pills and outside the pager's scroller, because it
              re-slices every number on the card (both roles) rather than switching between them.
              Pinned so it does not scroll away under the totals it governs. */}

          {showTabs && !wide && (
            /* The pinned strip the role pills live in, and its padding is not arbitrary: it matches
                Game Center's tab bar, which is the same control doing the same job over the same kind
                of pager.
                More padding below than above: the pill belongs to the chrome ABOVE it, not to the pane
                below, and with no bottom padding its edge would sit flush against the scroller's clip
                line, putting a row of stats sliced through the middle directly under the control, which
                reads as a broken layout rather than as content that continues. */
            <Box sx={{ flexShrink: 0, px: 2, pt: 0.75, pb: 1 }}>
              <SegNav
                options={roles.map(r => ({ value: r, label: r === 'pitching' ? 'Pitching' : 'Hitting' }))}
                value={role}
                onChange={v => selectRole(v, 'pill')}
                accent={color}
                mb={0}
              />
            </Box>
          )}
          {/* The two roles page under a finger, the same gesture and the same component as the
              game card's tabs (`mode="pane"`, because this is a modal with a locked body and an
              inner scroller rather than the window-scrolled page the pager was first built for).
              Two panes is exactly where a swipe is worth having: the tab bar is a 40px target
              at the top of a sheet, and the thing a reader wants to compare is the other half of
              the same player.
              A role is mounted the first time it is shown and then kept, which is the pager's
              own trade: a remount mid-swipe re-shapes a whole game log and a pitch-location plot
              in the frame the finger is moving, and that stutter is the one thing that makes a
              finger-tracked pager feel broken. An unvisited role still costs nothing. */}
          {wide ? (
            /* THE DESKTOP PAGE. One scroller holding every role in full, rather than a pager
               holding one of them. See desktopRoleBlock for what each role is made of and why
               the tabs come off up here. */
            /* On the page the window scrolls, and a box that scrolls itself (even one never tall
               enough to) would hold the jump bar's `sticky` to itself instead of the window. */
            <Box ref={pageRef} sx={{ minHeight: 0, overflowY: asPage ? 'visible' : 'auto', px: 2, pt: asPage ? 0 : 2, pb: 2 }}>
              {asPage && <SectionJumpBar rootRef={pageRef} accent={color} />}
              {/* The first role's section starts at the top, over the season picker that re-slices it,
                  so "Whitmore avg" on a hitter's card does not scroll the picker away. */}
              {/* Not on the loading card, whose one role is a guess from the listed position: a
                  two-way "CF/P" drew Pitching here, and a link to the player's pitching stopped at the top. */}
              {!deskSkeleton && <PartAnchor part={roles[0] === 'pitching' ? 'pitching' : 'batting'} />}
              {desktopCaption}
              {/* A role's blocks sit under its h2; the player's own sections below are h2s of their own. */}
              <SectionLevelContext.Provider value={3}>
                {roles.map((r, i) => desktopRoleBlock(r, i === 0))}
              </SectionLevelContext.Provider>
              {/* Fielding is behind All stats (see statSummary), except for a defensive-only cameo. */}
              {!deskSkeleton && hasFielding && !hasBatting && !hasPitching && (
                <>
                  <RoleHeading title="Fielding" part="fielding" />
                  <FieldingLine ft={ft} bare />
                </>
              )}
              {/* THE VIDEO AFTER THE STATS, the phone's place for it too. Under the first role's log
                  (Nov to Dec 2026) its two rails were the tallest block on the card and split the
                  log from the matchups and splits that read with it; before that it sat between the
                  season table and the log. Drawn only once the page knows whether there is any (see
                  deskSkeleton): posters arriving late would push every section under them down. */}
              {/* A section of the player's own, so an h2 and a chip on the jump bar, as the World Cup is. */}
              {!deskSkeleton && hasClips && (
                <SectionLevelContext.Provider value={2}><PlayerClips playerId={player.id} /></SectionLevelContext.Provider>
              )}
              {!deskSkeleton && worldCupSection()}
              {!deskSkeleton && bioSection()}
              {/* NOT UNTIL THE LINES ARE IN. These fetch on their own and land first, and the season
                  blocks then pushed them down by up to 2,800px: most of a cold player page's layout
                  shift in October 2026. Drawn after, they arrive below everything already there. */}
              {!deskSkeleton && (
                <SectionLevelContext.Provider value={2}>
                  {/* Side by side for the same reason as the charts: three 162px photo cards were a
                      row with 600px of nothing beside it. Each draws nothing when it has nothing,
                      and the other then takes the width. */}
                  <DesktopPair sx={PAGE_SECTION_BREAK_SX}>
                    <FanPhotoPlayerStrip playerId={player.id} players={players} />
                    <WrittenAbout articles={writtenAbout} title={`Written about ${player.name}`} jumpLabel="Reading" accent={color} wide />
                  </DesktopPair>
                  <NewsAboutSlot kind="player" id={player.id} />
                </SectionLevelContext.Provider>
              )}
            </Box>
          ) : (
            <SwipeableViews
              // A page's panes are scrolled by the window, as the section's own tabs are; the sheet's
              // each scroll themselves inside its fixed height.
              mode={asPage ? 'window' : 'pane'}
              index={roleIndex}
              onIndexChange={i => selectRole(roles[i], 'swipe')}
              panels={panels}
            />
          )}
        </>
      )}
      </Box>
    </StatCardContext.Provider>
  )

  // THE FULL PAGE: the desktop layout as a page in the section's flow rather than a dialog over it.
  // Same card, same body, framed the way the full Game Center is (see DetailPageBar), at the width
  // the desktop dialog was measured at. The header names the team in full: a page has the room the
  // panel does not, and the band below already carries the name.
  //
  // ON A PHONE the card runs edge to edge, as the band does in the sheet: the section's 16px gutter
  // around a bordered card would put the team's colors in a box inside the screen. PLAYER_PAGE_W is
  // the viewport less 24px there, wider than the column it sits in, so the width is the column's.
  if (asPage) return (
    <Box component="article" sx={{ width: { xs: '100%', md: PLAYER_PAGE_W }, ml: { xs: 0, md: `calc((100% - ${PLAYER_PAGE_W}) / 2)` }, pb: 4 }}>
      <DetailPageBar onBack={onClose} eyebrow={team ? clubEyebrow : 'Player'} actions={actions} />
      <Box sx={{
        // `clip`, not `hidden`: both round the corners, but `hidden` makes the card a scroll box,
        // and the jump bar's `sticky` would stick to it (which never scrolls) instead of the window.
        bgcolor: 'background.paper', border: '1px solid', borderColor: CARD_BORDER, overflow: 'clip',
        borderRadius: { xs: 0, md: 3 }, mx: { xs: -2, md: 0 }, borderLeft: { xs: 'none', md: undefined }, borderRight: { xs: 'none', md: undefined },
      }}>
        {body}
      </Box>
    </Box>
  )

  return (
    <ModalShell
      eyebrow={eyebrow}
      label={player.name}
      onClose={onClose}
      searchable
      // What a search pick grows into, the band's photo and name flying on top (src/ui/pickMorph.tsx).
      pickId={`player-${player.id}`}
      // A fixed pair rather than a value derived from the content, so the dialog cannot resize under
      // the reader as the season totals land. The widest block on the card is the batting season
      // line (about 666px), then the batting game log (about 600), both comfortably inside the md
      // width; what the extra room buys is a fourteen-column log not read at its own minimum.
      // Re-measure against the SEASON LINE if a column is ever added to it. Through `chromePx`
      // because it is structure: spent raw against the desktop type scale it would wrap a long name
      // onto two lines.
      maxWidth={{ xs: chromePx(640), md: chromePx(880) }}
      zIndex={1600}
      actions={<>
        {panel && mdUp && onExpand && <ExpandButton onExpand={onExpand} title={`Open ${player.name}'s full page`} />}
        {actions}
      </>}
      // A sheet on a phone, like Game Center: this opens from a roster row, a leaderboard, a Home
      // chip and a shared link, and a close button in the far top corner is the furthest point on a
      // phone from the thumb holding it. So it comes up from the bottom edge with a handle and
      // swipes back down. Above sm a centered dialog is right.
      sheet
      // Constant height while it is a sheet, so it does not leap up the screen when the season
      // totals and game logs finish loading under the reader's thumb. Same reason as the game
      // card, whose box score lands the same way.
      sheetFill
      panel={panel}
      // A different player is a new opening: the panel rises over any dialog opened since it
      // first appeared, which is how a player picked in the series view lands on top of it.
      openKey={player.id}
      onBack={onBack}
      backLabel={backLabel}
    >
      {body}
    </ModalShell>
  )
}

const sectionSx = CARD_SECTION_SX

/**
 * Two blocks side by side on the desktop page, or one across the width when only one draws: the
 * grid's `auto-fit` folds the empty track away, so a player with a chart and no spray (or photos
 * and no reading) loses nothing. Each block keeps its own top margin, which the grid lines up.
 * Only for blocks drawn narrower than the column: a table wants the width and stays out of here.
 */
function DesktopPair({ children, sx }: { children: React.ReactNode; sx?: object }) {
  return (
    <Box sx={{ ...sx, display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${chromePx(360)}), 1fr))`, columnGap: 4, alignItems: 'start' }}>
      {children}
    </Box>
  )
}
/** A loaded spray chart's height under its heading, at the desktop scale. */
const TRACKED_HALF_H = 420
/** Plate appearances before a pitcher's batting cameo prints a slash line. */
const CAMEO_RATES_PA = 5
/** The plate appearances at which a hitter's Strike zone chart is likely: see `zoneBlock`. */
const ZONE_RESERVE_PA = 40
