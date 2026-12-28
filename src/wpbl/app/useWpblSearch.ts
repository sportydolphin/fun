import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  fetchWpblAllFielding, fetchWpblAllLines, fetchWpblLiveLines, fetchWpblPlayerLines, fetchWpblPlayerMatchupPlays, fetchWpblPlayerSeasons, fetchWpblRosterMoves, getCachedWpblRosterMoves, ROSTER_MOVES_CHANGED_EVENT,
} from '../api'
import { formatGameTime, wpblColor, wpblSecondary, wpblLogo, wpblLogoFill, wpblFullName } from '../constants'
import type { WpblBoard } from '../searchAnswers'
import { useEraBasis } from '../EraBasisContext'
import { useUnits } from '../../UnitsContext'
import { wpblPortrait, wpblPortraitSet } from '../portraits'
import { buildPositionIndex, displayPositionFromIndex, type PrimaryPosition } from '../positions'
import { useSearchBridgeQuery, useSearchBridgeQuerySeason, useSearchBridgeQueryTyped, updateSearchBridge, setSearchQuery, onFirstSearchFocus, releaseSearchBridge } from '../../mlb/state/SearchBridgeContext'
import type { ListSuggestion } from '../../finderSearch'
import type { AnswerGroup, CompareRow, CompareStat, PlayAnswer, LeaderAsk, PlayerQuestionRow, PlayerStatAsk, SearchPreview, SearchResultRow } from '../../mlb/state/SearchBridgeContext'
import type { FirstQuestion } from '../../league/firsts'
import type { PaRecordQuestion } from '../../league/paRecords'
import { requestPlay } from '../entryUrl'
import { useWpblRecents } from '../recentSearches'
import { foldName, fuzzyMatches } from '../../lib/fuzzyName'
import { gameRow, shortDay } from '../../lib/gameRow'
import type { GameQuery, SlateQuery } from '../../league/finderParse'
import { playerDayAnswer, playerLiveNotes, playerTodayLines, slateGames } from '../searchLive'
import { useAuth } from '../../AuthContext'
import { jerseyQuery, jerseyOf, rankHeaderMatches } from '../playerSearch'
import { readSearchIndex, saveSearchIndex } from '../searchIndex'
import { fetchWpblMostSearched } from '../mostSearched'
import type { WpblTeam, WpblPlayer, WpblGame } from '../types'
import { track, EVENTS } from '../../lib/analytics'
import {
  wpblGamePath, wpblComparePath, wpblPlayerPath, wpblPathFor, WPBL_ROSTERS_PAGE,
} from '../routes'
import { matchNewcomers, newcomerStandingLabel, newcomerSubtitle, newcomersFrom, rosterLinePart, type Newcomer } from '../searchNewcomers'
import { requestSectionScroll } from '../../lib/sectionScroll'
import { navigate } from '../../nav'
import { currentSeason, inSeason, seasonGames, seasonsOnRecord } from '../season'
import { LEAGUE_ROW } from '../derive/playerSeasons'
import { parsePlayerFact, parseRosterQuery, rosterNote, rosterOrder } from '../rosterQuery'
import type { DraftAnswerRow } from '../draftQuestion'
import { ROSTER_SEASON, rosterFilterOffered } from '../offseason2027'

/** Words a question starts with, which are never a misspelled name. */
const QUESTION_LEADS = new Set(['most', 'best', 'top', 'highest', 'lowest', 'fewest', 'least', 'worst', 'who', 'what',
  'how', 'when', 'where', 'which', 'first', 'last', 'next', 'longest', 'biggest', 'team', 'teams'])

/** Words after a name that ask for no more than the player's page. */
const PAGE_WORDS_AFTER_NAME = /\s+(?:stats|statistics|numbers|profile|page|player page|card|bio|info)\s*$/i
/** "Sato pitching", "Benites batting": the name with its role, which found nobody (search scorecard,
 *  Dec 21, 2026). Not after a word that asks for a ranking or the league's: "team pitching". */
const ROLE_AFTER_NAME = /^(?!(?:best|top|worst|most|team|teams|league|starting|relief)\s)(.+?)\s+(?:batting|hitting|pitching)\s*$/i
import { wpblPageContext } from '../searchContext'

/** The empty result list, one array for good: the bridge compares by identity, and a fresh `[]`
 *  per publish would wake every subscriber to say nothing changed. */

// EVERY LOOKUP'S MODULES, ASKED ONCE. The readers below ran `import()` for their modules on every
// question, and a built `import()` is Vite's preload helper, which resolves the URL of every file the
// chunk needs and searches the page for each one's link, every time, even with the module long
// loaded: about a fifth of a key's script time on a phone (Nov 30, 2026). Each loader keeps its first
// promise, and drops a failed one so the next ask tries again.
function loader<T>(load: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null
  return () => (p ??= load().catch(err => { p = null; throw err }))
}
const loadFinderSearch = loader(() => import('../../finderSearch'))
const loadFinder = loader(() => import('../../league/finder'))
const loadFinderParse = loader(() => import('../../league/finderParse'))
const loadFirsts = loader(() => import('../../league/firsts'))
const loadInningLines = loader(() => import('../../league/inningLines'))

/**
 * One season's games for the firsts, the same array from one key to the next. The lines built over
 * them are kept by the arrays' identity (`plateAppearanceLines`), and a slice cut afresh on every key
 * built the season again on every key: 60 to 80ms each at 2x CPU on "first grand slam" (Dec 9, 2026).
 * Kept per schedule, so a new read of the schedule starts over.
 */
const slices = new WeakMap<WpblGame[], Map<string, WpblGame[]>>()
function keptSlice(schedule: WpblGame[], key: string, cut: WpblGame[]): WpblGame[] {
  let bySlice = slices.get(schedule)
  if (!bySlice) slices.set(schedule, bySlice = new Map())
  const kept = bySlice.get(key)
  if (kept) return kept
  bySlice.set(key, cut)
  return cut
}

/** A pause that lets the reader's next key in, between steps of a season's plate appearances. */
const betweenKeys = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const loadPaRecords = loader(() => import('../../league/paRecords'))
const loadSeason = loader(() => import('../../league/season'))
const loadPlays = loader(() => import('../api/plays'))
const loadWarmSheet = loader(() => import('../warmSheet'))
const loadFindAnswer = loader(() => import('../findAnswer'))
const loadFinderLink = loader(() => import('../finderLink'))
const loadLeague = loader(() => import('../league'))
const loadSearchAnalytics = loader(() => import('../searchAnalytics'))
const loadSearchAnswers = loader(() => import('../searchAnswers'))
/** A player's name as the words a reader types: accents folded, split at spaces and hyphens. */
const nameWordsOf = (pl: { name: string }) => pl.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[\s-]+/)
const loadDraftQuestion = loader(() => import('../draftQuestion'))
const loadSearchBigPlays = loader(() => import('../searchBigPlays'))
const loadSearchBoardCards = loader(() => import('../searchBoardCards'))
const loadSearchLineup = loader(() => import('../searchLineup'))
const loadSearchMoreAnswers = loader(() => import('../searchMoreAnswers'))
const loadSearchPitchRates = loader(() => import('../searchPitchRates'))
const loadSearchRoster = loader(() => import('../searchRoster'))
const loadSearchTracking = loader(() => import('../searchTracking'))
const loadSeries = loader(() => import('../derive/series'))

const NO_ROWS: SearchResultRow[] = []
const NO_NOTES: ReadonlyMap<string, string> = new Map()
const NO_GAMES: CompareRow[] = []

/** "May 30, 2026": the day a first happened, read as a calendar date, not a moment. */
const firstDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** Fetches portrait thumbnails into the browser's cache ahead of the rows that show them, once
 *  each. A row draws its avatar the moment it renders, so a picture only arrives early if it was
 *  asked for before the row existed: the empty box's players before the box opens, and the next
 *  few matches before a longer query promotes them into the six shown. */
const preloaded = new Set<string>()
function preloadPortraits(urls: readonly (string | undefined)[]): void {
  for (const url of urls) {
    if (!url || preloaded.has(url)) continue
    preloaded.add(url)
    new Image().src = url
  }
}

/** How many WAR leaders an empty box suggests: the palette's recents cap (PALETTE_RECENTS). */
const SUGGESTED_PLAYERS = 3

/** The year a picked player's card should open on, for the one player it was picked for. */
export type OpeningSeason = { playerId: string; season: number | 'career' } | null

interface WpblSearchProps {
  searchActive: boolean
  players: WpblPlayer[]
  /** The roster read has finished, found or failed: an empty roster before then is still loading. */
  playersRead: boolean
  teams: WpblTeam[]
  games: WpblGame[]
  openPlayer: (p: WpblPlayer, from?: string) => void
  selectTeam: (t: WpblTeam | null, from?: string) => void
  /** WpblApp's own setter, called in the same batch as openPlayer, so the card mounts on the year. */
  setOpeningSeason: (s: OpeningSeason) => void
}

/**
 * The hook below as a component that draws nothing, which is the point of it. The hook reads the
 * typed query, so whatever calls it re-renders on every keystroke; called in WpblApp's body, that
 * was the whole section and every visited tab under it (Home, Schedule), about 4s of CPU for a
 * short search on a throttled phone (Nov 6, 2026). Here only this re-renders.
 */
export const WpblSearch = memo(function WpblSearch(props: WpblSearchProps) {
  useWpblSearch(props)
  return null
})

/** The section's half of the toolbar search: it registers as the owner while on screen, and answers
 *  the query with players, teams, games, comparisons and stat answers. */
function useWpblSearch({ searchActive, players: livePlayers, playersRead, teams: liveTeams, games, openPlayer, selectTeam, setOpeningSeason }: WpblSearchProps) {
  // Toolbar search bridge: WpblApp owns the shared header search while /wpbl is on screen.
  // The two fields this reads, not the whole bridge: this hook publishes resultRows to the bridge
  // itself, so a whole-bridge subscription woke it (and, before WpblSearch, all of WpblApp with
  // every tab under it) a second time for each keystroke, to hear its own answer.
  const bridge = { query: useSearchBridgeQuery(), querySeason: useSearchBridgeQuerySeason(), queryTyped: useSearchBridgeQueryTyped() }
  // "Whitmore 2026" in the search: the year the picked player's card opens on, for that player
  // only. The card keeps its year to itself (PlayerDetail's pickedSeason), so this is how a year
  // reaches it; any other open of any player passes nothing and the card picks its own.
  const querySeasonRef = useRef(bridge.querySeason)
  querySeasonRef.current = bridge.querySeason

  // ── Toolbar search ─────────────────────────────────────────────────────────────
  // Register as the search owner for the shared header while /wpbl is mounted, and hand
  // it back (clearing any typed query + stale rows) on unmount so switching to /mlb starts
  // clean. The MLB section registers itself the same way from MlbStats.
  // Hidden behind MLB counts as unmounted. Within one commit React runs every cleanup before any
  // setup, so this hands the bar back before MLB claims it.
  useEffect(() => {
    if (!searchActive) return
    updateSearchBridge({ isRegistered: true, source: 'wpbl' })
    return () => {
      releaseSearchBridge()
    }
  }, [searchActive])

  // Last visit's roster answers the search until this visit's lands (searchIndex.ts), so a letter
  // typed in the first second after opening the site finds a player rather than nothing.
  const [cached] = useState(readSearchIndex)
  const players = livePlayers.length ? livePlayers : cached.players
  const teams = liveTeams.length ? liveTeams : cached.teams

  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])

  // STILL LOOKING, NOT "NO MATCH". On a first visit there is no stored roster, and for the second or
  // so the read takes the box had no players at all: "whit" said No match and the empty box's own
  // lead example, "Whitmore avg", answered "Ignored: whitmore" with the league's batting average
  // (Dec 4, 2026). The palette holds its miss and its closest readings while a section is searching.
  // A failed read ends it too, so the box never waits on a roster that is not coming.
  const rosterPending = !players.length && !playersRead
  useEffect(() => {
    if (searchActive) updateSearchBridge({ searching: rosterPending })
  }, [searchActive, rosterPending])

  // Where each player has actually been playing this season, for the header search rows. Its own effect
  // rather than the landing-view warm-up below, because search works from every tab and that
  // warm-up only runs when the section opens on Home. fetchWpblAllLines is deduped and cached
  // app-wide, so asking again here costs nothing once anything else has asked.
  //
  // NOT UNTIL THE SEARCH IS FOCUSED. Every box-score line of the season is the largest read in the
  // section (~340KB of JSON, ~73KB gzipped), and this effect used to pull it on every tab for every
  // visitor, most of whom never search. Focus comes a few hundred ms before the first typed letter,
  // which is about what the read takes, and until it lands a row falls back to the roster's own
  // position label rather than showing nothing.
  // Seeded from last visit's copy, so a returning reader's rows have positions before any read.
  const [positionIndex, setPositionIndex] = useState<Map<string, PrimaryPosition>>(() => new Map(cached.positions))
  // The season's WAR leaders, from the same stored rows, for the empty box. Kept from the last
  // visit when the stored season is not current, since the lines fallback carries no WAR.
  const [leaders, setLeaders] = useState<string[]>(cached.leaders)
  // Who has pitched this season, from the same stored rows. The roster's position does not say:
  // a two-way player is listed at the other position ("CF"), and the page group offers the pitch
  // mix only to someone who pitches (searchContext.ts).
  const [pitched, setPitched] = useState<ReadonlySet<string>>(() => new Set(cached.pitched))
  const [popular, setPopular] = useState<string[]>(cached.popular)
  const [searchUsed, setSearchUsed] = useState(false)
  useEffect(() => onFirstSearchFocus(() => setSearchUsed(true)), [])
  // The 2027 roster moves, for the draft picks and signings who have no player row yet
  // (searchNewcomers.ts). Asked on the first focus like the positions; a small table, on the edge
  // cache's slow list, and the rosters page has often read it already.
  const [moves, setMoves] = useState(() => getCachedWpblRosterMoves() ?? [])
  useEffect(() => {
    if (!searchUsed) return
    let cancelled = false
    const read = () => { void fetchWpblRosterMoves().then(m => { if (!cancelled) setMoves(m) }) }
    read()
    // A move recorded in /admin in this tab: a pick just entered is searchable without a reload.
    window.addEventListener(ROSTER_MOVES_CHANGED_EVENT, read)
    return () => { cancelled = true; window.removeEventListener(ROSTER_MOVES_CHANGED_EVENT, read) }
  }, [searchUsed])
  // The reader of roster and draft questions, held once loaded so its rows are drawn with the names
  // rather than a beat after them.
  const [draftReader, setDraftReader] = useState<typeof import('../draftQuestion') | null>(null)
  useEffect(() => {
    if (!searchUsed) return
    let cancelled = false
    void loadDraftQuestion().then(m => { if (!cancelled) setDraftReader(m) }, () => { /* the other readers still answer */ })
    return () => { cancelled = true }
  }, [searchUsed])
  const rostersOffered = useMemo(() => rosterFilterOffered(ROSTER_SEASON - 1, currentSeason(games), Date.now()), [games])
  // WHERE EACH PLAYER IS IN A GAME UNDER WAY, for their row ("At bat · Bottom 6, 1-2"). The lines of
  // the live games only, read again each time a game moves (its feed stamp or last play), and only
  // once the reader has searched: a visitor who never opens the box never pays for it. With no game
  // under way the map is the one empty map, so the rows built from it keep their identity.
  const liveGames = games.filter(g => g.status === 'live')
  const liveKey = liveGames.map(g => `${g.id}@${g.source_updated_at ?? ''}@${g.last_play_at ?? ''}`).join('|')
  const liveGamesRef = useRef(liveGames)
  liveGamesRef.current = liveGames
  const [liveNotes, setLiveNotes] = useState<ReadonlyMap<string, string>>(NO_NOTES)
  useEffect(() => {
    if (!searchUsed || !liveKey) { setLiveNotes(NO_NOTES); return }
    let cancelled = false
    void fetchWpblLiveLines(liveGamesRef.current.map(g => g.id)).then(lines => {
      if (cancelled) return
      const notes = playerLiveNotes(liveGamesRef.current, lines, players, teamById)
      setLiveNotes(notes.size ? notes : NO_NOTES)
    })
    return () => { cancelled = true }
  }, [liveKey, searchUsed, players, teamById])
  // Asked on the first focus, beside the positions: a visitor who never searches never asks. A
  // failed read keeps last visit's list rather than emptying the group.
  useEffect(() => {
    if (!searchUsed) return
    let cancelled = false
    void fetchWpblMostSearched().then(ids => { if (!cancelled && ids.length) setPopular(ids) })
    return () => { cancelled = true }
  }, [searchUsed])
  useEffect(() => {
    if (!searchUsed) return
    let cancelled = false
    // The current season's stored positions when they are current (derive/playerSeasons.ts), which
    // the answers read anyway, so a search costs no box-score read at all; the lines otherwise, cut
    // to that same year against the WHOLE schedule. Uncut, a second season on record would blend two
    // years of starts into one label. This hook runs above WpblSeasonProvider, so it cannot take
    // useWpblSeason's cut, and the year is the current one rather than the reader's ?season= anyway.
    const year = currentSeason(games)
    ;(year == null ? Promise.resolve(null) : fetchWpblPlayerSeasons(year))
      .then(async stored => {
        const index: Map<string, PrimaryPosition> = stored?.current
          ? new Map(stored.rows.flatMap(r => (r.scope === 'regular' && r.position ? [[r.player_id, r.position] as const] : [])))
          : year == null
            ? new Map()
            : buildPositionIndex(inSeason((await fetchWpblAllLines()).batting, games, year), games)
        if (cancelled) return
        setPositionIndex(index)
        if (stored) setPitched(new Set(stored.rows.filter(r => r.scope === 'regular' && (r.pitching?.outs ?? 0) > 0).map(r => r.player_id)))
        if (stored?.current) {
          setLeaders(stored.rows
            .filter(r => r.scope === 'regular' && r.player_id !== LEAGUE_ROW && r.value)
            .sort((a, b) => (b.value?.war ?? 0) - (a.value?.war ?? 0))
            .slice(0, SUGGESTED_PLAYERS).map(r => r.player_id))
        }
      })
      .catch(() => { /* search falls back to the roster's own labels */ })
    return () => { cancelled = true }
    // Keyed on the LENGTH rather than on `games` itself: the array's identity changes on every
    // live poll, and rebuilding a map of 118 names to hand every search row a new object thirty
    // times an hour buys nothing. What the index actually needs from the schedule is which
    // games to leave out, and that only moves when the schedule gains a game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games.length, searchUsed])

  // Only the live answer is kept: writing the cached copy back would only restamp it.
  useEffect(() => {
    saveSearchIndex({ players: livePlayers, teams: liveTeams, positions: [...positionIndex], leaders, popular, pitched: [...pitched] })
  }, [livePlayers, liveTeams, positionIndex, leaders, popular, pitched])

  // Recent searches: the players and teams opened from the header search, newest first, so
  // the empty-query dropdown has something to show (opening a player page is the retention
  // event, and a search box with nothing typed would otherwise be a dead end). Synced for a
  // signed-in reader; see recentSearches.ts for why this is not the MLB recents store.
  const { user } = useAuth()
  const { items: recentSearches, record: recordRecent, clear: clearRecents, remove: removeRecent } = useWpblRecents(user?.id ?? null)

  // The row handlers reach these through refs, so the builders below keep one identity. Both
  // close over the view, so as dependencies they rebuilt the builders on every tab switch, which
  // re-ran the two effects that publish rows to the search bridge, and each publish (a fresh
  // array, even an empty one) re-rendered the shell, this section and the tab just shown a second
  // and third time after the click. A row only needs the handler of the moment it is picked.
  const openPlayerRef = useRef(openPlayer)
  openPlayerRef.current = openPlayer
  const selectTeamRef = useRef(selectTeam)
  selectTeamRef.current = selectTeam

  // One place that turns a player/team into a self-describing toolbar row. Shared by the typed
  // results and the recents list so both look identical and both record the selection (a
  // recent re-selected bumps back to the front). The avatar is rebuilt from the live roster on
  // every render, so a traded player carries their current tint and team rather than a stale one.
  const buildPlayerRow = useCallback((p: WpblPlayer, source: 'result' | 'recent' | 'suggested'): SearchResultRow => {
    const team = p.team_id ? teamById.get(p.team_id) : undefined
    const initials = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('')
    return {
      key: `player-${p.id}`,
      title: p.name,
      // The number goes in the subtitle because a search CAN now be a number: type 7 and four
      // players come back, and without it the row that answered the question does not show the
      // thing it was asked about. Costs six characters on every other search.
      subtitle: [
        jerseyOf(p) ? `#${jerseyOf(p)}` : null,
        displayPositionFromIndex(p, positionIndex).label,
        team?.abbr,
      ].filter(Boolean).join(' · ') || undefined,
      avatar: {
        // The thumb, not the 512: this is a 32px avatar in a dropdown that can hold
        // twenty of them, and the shell's search takes one url rather than a set.
        imageUrl: wpblPortraitSet(p.name)?.src,
        fallbackText: initials,
        bg: wpblColor(p.team_id), ring: wpblSecondary(p.team_id),
        fit: 'cover', circle: true,
      },
      href: wpblPlayerPath(p, players),
      ...(liveNotes.has(p.id) ? { live: liveNotes.get(p.id) } : {}),
      onSelect: () => {
        track(EVENTS.WPBL_SEARCH_PICKED, { type: 'player', id: p.id, source })
        // Read before the query is cleared, which clears the year with it. A recent is never
        // opened on a year: none was typed for it.
        const season = source === 'result' ? querySeasonRef.current : null
        recordRecent({ type: 'player', id: p.id, name: p.name }); setSearchQuery('')
        // THE BOX CLOSES FIRST, THE CARD RENDERS BEHIND IT. Rendered in the pick's own task, the card
        // held the box on screen, frozen and highlighted, for about 360ms on a phone at 4x (Nov 30,
        // 2026). As a transition, the close paints at once and the card is built in slices behind it.
        // The year and the player stay one batch, so the card still mounts on the year.
        startTransition(() => {
          setOpeningSeason(season != null ? { playerId: p.id, season } : null)
          openPlayerRef.current(p, 'search')
        })
      },
    }
  }, [teamById, positionIndex, recordRecent, setOpeningSeason, players, liveNotes])

  const buildTeamRow = useCallback((t: WpblTeam, source: 'result' | 'recent'): SearchResultRow => ({
    key: `team-${t.id}`,
    title: wpblFullName(t),
    subtitle: t.abbr,
    avatar: {
      imageUrl: wpblLogo(t.id) ?? undefined,
      fallbackText: t.abbr,
      bg: wpblColor(t.id), ring: wpblSecondary(t.id),
      fit: wpblLogoFill(t.id) ? 'cover' : 'contain', circle: true,
    },
    onSelect: () => {
      track(EVENTS.WPBL_SEARCH_PICKED, { type: 'team', id: t.id, source })
      recordRecent({ type: 'team', id: t.id, name: wpblFullName(t) }); setSearchQuery(''); selectTeamRef.current(t, 'search')
    },
  }), [recordRecent])

  // Filter players + teams on the typed query and push self-describing rows up to the
  // toolbar. The rows carry primitive avatar data (portrait/logo URLs + team colors) so the
  // always-loaded toolbar renders them without importing this lazy chunk; each onSelect
  // routes back through openPlayer/selectTeam, keeping the section's back-stack intact.
  // Matching is its own memo so the rows and the analytics below read the same answer rather
  // than filtering twice and being free to disagree. Counts are taken BEFORE the display slice:
  // "6 players" has to mean six, not "the cap".
  // Ties in the ranking go to the player this reader opened most recently, then to a current
  // player over a former one, then to whoever has taken the field more: with two "Kim"s, the one
  // the reader means is far more often the one they just looked at, or the regular.
  const tieWeight = useMemo(() => {
    const recentRank = new Map(recentSearches.flatMap((r, i) => (r.type === 'player' ? [[r.id, recentSearches.length - i] as const] : [])))
    return (p: WpblPlayer) => (recentRank.get(p.id) ?? 0) * 10_000 + (p.active ? 1000 : 0) + (positionIndex.get(p.id)?.fielded ?? 0)
  }, [recentSearches, positionIndex])
  const newcomers = useMemo(() => newcomersFrom(moves, players), [moves, players])
  const buildNewcomerRow = useCallback((n: Newcomer): SearchResultRow => ({
    key: `newcomer-${n.key}`,
    title: n.name,
    subtitle: newcomerSubtitle(n),
    avatar: {
      fallbackText: n.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''),
      bg: wpblColor(n.teamId), ring: wpblSecondary(n.teamId), fit: 'cover', circle: true,
    },
    // No page of their own yet: the rosters page, at their line on the team's card.
    href: WPBL_ROSTERS_PAGE,
    onSelect: () => {
      track(EVENTS.WPBL_SEARCH_PICKED, { type: 'newcomer', id: n.key, source: 'result' })
      setSearchQuery('')
      requestSectionScroll(rosterLinePart(n.key))
      navigate(WPBL_ROSTERS_PAGE)
    },
  }), [])
  /** A pick or signing with no page of their own: the page that names them. */
  const buildUnlistedRow = useCallback((a: DraftAnswerRow): SearchResultRow => ({
    key: `newcomer-${a.key}`,
    title: a.name,
    avatar: {
      fallbackText: a.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''),
      bg: wpblColor(a.teamId), ring: wpblSecondary(a.teamId), fit: 'cover', circle: true,
    },
    href: a.page,
    onSelect: () => {
      track(EVENTS.WPBL_SEARCH_PICKED, { type: 'newcomer', id: a.key, source: 'result' })
      setSearchQuery('')
      if (a.page === WPBL_ROSTERS_PAGE) requestSectionScroll(rosterLinePart(a.key))
      navigate(a.page)
    },
  }), [])
  const matches = useMemo(() => {
    const raw = bridge.query.trim()
    // "Lefties", "switch hitters", "youngest player": the roster answers, a player row each (rosterQuery.ts).
    // Active players only, since the list is "who is in the league", not everyone ever signed.
    const today = new Date().toISOString().slice(0, 10)
    // The palette hands names only, with a typed year taken off as the season ("born in 2000" arrives
    // as "born in"), so a roster question is read with the year put back first.
    const year = typeof bridge.querySeason === 'number' ? bridge.querySeason : null
    // "Hunters outfield": a team's part of the list, under any name the team goes by.
    const clubs = teams.map(t => ({ id: t.id, names: [t.abbr, t.city, t.name, `${t.city} ${t.name}`] }))
    // The words as typed first: a roster question is no name, and the box may have finished one of its
    // words as a stat and sent the rest ("hunters outfield" went out as "hunters").
    const typed = bridge.queryTyped.trim()
    // "Who did the Hunters keep", "round 1 picks", "is Whitmore re-signed" (draftQuestion.ts), ahead of
    // the roster's own lists, which read a draft pick's team as the player's team now. Not before the
    // moves are in: with none, every player would read as unsigned.
    const question = draftReader?.parseDraftQuestion(typed || (year != null ? `${raw} ${year}` : raw), clubs)
    if (question && moves.length) {
      const draft = draftReader!.answerDraftQuestion(question, { moves, players, now: Date.now(), offered: rostersOffered })
      if (draft) return { q: raw.toLowerCase(), players: [] as WpblPlayer[], teams: [] as WpblTeam[], forgiving: false, draft: { ...draft, rows: draft.rows.slice(0, draftReader!.DRAFT_ROWS) } }
    }
    const asked = (typed && typed !== raw ? parseRosterQuery(typed, today, clubs) : null)
      ?? (year != null ? parseRosterQuery(`${raw} ${year}`, today, clubs) : null) ?? parseRosterQuery(raw, today, clubs)
    if (asked) {
      const label = (pl: WpblPlayer) => displayPositionFromIndex(pl, positionIndex).label ?? ''
      const pitcher = (pl: WpblPlayer) => /(?:^|[^A-Z])(?:P|RHP|LHP|SP|RP|TWP)(?:[^A-Z]|$)/.test(label(pl))
      const list = rosterOrder(players.filter(pl => pl.active && asked.keep(pl, pitcher(pl), label(pl))), asked.order, today)
      // An empty list falls through to the name search: "from" or a round nobody fits is more likely
      // a name than a question with no answer.
      if (list.length) return { q: raw.toLowerCase(), players: list, teams: [] as WpblTeam[], forgiving: false, roster: asked.note }
    }
    // "Whitmore hometown", "how old is Sato": the player's own row, leading with the fact.
    const fact = parsePlayerFact(raw)
    if (fact) {
      const found = rankHeaderMatches(fact.name, players, tieWeight)
      if (found.length) return { q: foldName(fact.name), players: found, teams: [] as WpblTeam[], forgiving: false, roster: fact.note }
    }
    // A jersey number, answered before the name path and on a SINGLE character: "7" is a real
    // search and cannot mean anything else, since no name contains a digit. 21 of the league's
    // numbers are worn by more than one player, so this returns all of them, in league order so
    // the four #7s arrive grouped by team rather than alphabetically interleaved.
    // With a team beside it ("hunters 22", "#7 queens"), that team's player alone: the pair missed
    // until Dec 6, 2026 (probe), though "number 22" found all three who wear it.
    const lower = raw.toLowerCase().trim()
    const club = /\d/.test(lower) ? teams.flatMap(t => [t.abbr, t.city, t.name, `${t.city} ${t.name}`].map(n => ({ id: t.id, n: n.toLowerCase() })))
      .sort((a, b) => b.n.length - a.n.length)
      .find(({ n }) => lower.startsWith(`${n} `) || lower.endsWith(` ${n}`)) : undefined
    const jersey = jerseyQuery(club ? lower.replace(club.n, '').replace(/\s+/g, ' ').trim() : raw)
    if (jersey) {
      const order = new Map(teams.map((t, i) => [t.id, i]))
      const p = players
        .filter(pl => jerseyOf(pl) === jersey && (!club || pl.team_id === club.id))
        .sort((a, b) => (order.get(a.team_id ?? '') ?? 99) - (order.get(b.team_id ?? '') ?? 99)
          || a.name.localeCompare(b.name))
      return { q: raw.toLowerCase(), players: p, teams: [] as WpblTeam[], forgiving: false }
    }
    // Folded on both sides: a plain lowercase let "Andreanne" miss "Andréanne" here while the
    // Discord box (playerSearch.ts) and the compare resolver below already found her. A word that
    // only asks for the player's page ("yonetani stats", "whitmore profile") is the name alone: it
    // found nothing until Dec 1, 2026 (search scorecard).
    const q = foldName(raw.replace(PAGE_WORDS_AFTER_NAME, '').replace(ROLE_AFTER_NAME, '$1'))
    if (q.length < 2) return null
    // Ranked, not roster order: the six rows shown are the six best, so "le" opens on Leblanc
    // rather than on whoever sorts first with an "le" somewhere inside.
    // "rookies", "newcomers": every 2027 draft pick and signing with no WPBL line yet, each new to the
    // league. Every 2026 player was a rookie once, so the word found nothing (search scorecard, Dec 1,
    // 2026); the new names are what it asks for now.
    const rookies = newcomers.filter(x => x.standing === 'drafted' || x.standing === 'signed')
    if (/^(?:20\d\d\s+)?(?:rookies?|newcomers?|new\s+players|first[\s-]year\s+players)$/i.test(raw) && rookies.length) {
      return { q: raw.toLowerCase(), players: [] as WpblPlayer[], teams: [] as WpblTeam[], forgiving: false, newcomers: rookies }
    }
    const n = matchNewcomers(raw, newcomers)
    let p = rankHeaderMatches(q, players, tieWeight)
    // "o sullivan" is O'Sullivan with the apostrophe typed as a space, which folding leaves as two
    // words (Dec 1, 2026, search scorecard): a lone letter is read joined to the word after it too.
    const joined = q.replace(/(^|[^a-z])([a-z]) (?=[a-z]{2})/g, '$1$2')
    if (!p.length && joined !== q) p = rankHeaderMatches(joined, players, tieWeight)
    // Every word on a word of the team's names, in any order: "la queens" is the city's letters and
    // the nickname, which no single substring of "los angeles queens la" holds (it missed until
    // Dec 1, 2026, search scorecard).
    const teamWords = (tm: WpblTeam) => foldName(`${tm.city} ${tm.name} ${tm.abbr}`).split(' ')
    let t = teams.filter(tm => foldName(`${tm.city} ${tm.name} ${tm.abbr}`).includes(q)
      || (q.includes(' ') && q.split(' ').every(w => teamWords(tm).some(x => x.startsWith(w)))))
    // A slip ("Whitmor", "Firebels"): the forgiving pass, and only once the exact one found nothing,
    // so a correct spelling is never crowded by near misses (src/lib/fuzzyName.ts).
    // A draft pick found by name counts as found: the pass would add near misses beside the answer.
    // Never for the words a question starts with: "most" was a slip of Montoya and led the box for
    // every ranking on its way to being typed (search scorecard, Dec 1, 2026).
    const forgiving = !p.length && !t.length && !n.length && q.length >= 3 && !q.split(' ').every(w => QUESTION_LEADS.has(w))
    if (forgiving) {
      p = fuzzyMatches(players, q, pl => [pl.name])
      t = fuzzyMatches(teams, q, tm => [`${tm.city} ${tm.name}`, tm.name, tm.city])
    }
    return { q, players: p, teams: t, forgiving, newcomers: n }
  }, [bridge.query, bridge.queryTyped, bridge.querySeason, players, teams, tieWeight, positionIndex, newcomers, draftReader, moves, rostersOffered])

  useEffect(() => {
    if (!searchActive) return
    if (!matches) { updateSearchBridge({ resultRows: NO_ROWS }); return }
    if ('draft' in matches && matches.draft) {
      const { heading, rows: answers, leads } = matches.draft
      const byId = new Map(players.map(p => [p.id, p]))
      const drawn = answers.map((a): SearchResultRow => {
        const p = a.playerId ? byId.get(a.playerId) : undefined
        const row = p ? buildPlayerRow(p, 'result') : buildUnlistedRow(a)
        return { ...row, readsAll: true, ...(leads ? { leadsAs: heading } : {}), subtitle: [a.note, p ? row.subtitle : null].filter(Boolean).join(' · ') }
      })
      updateSearchBridge({ resultRows: drawn, resultsForgiving: { players: false, teams: false } })
      return
    }
    const today = new Date().toISOString().slice(0, 10)
    const roster = matches && 'roster' in matches ? matches.roster : null
    // A roster question's rows lead with what was asked: the age, or the hand.
    const playerRows = (matches?.players ?? []).slice(0, 6).map(p => {
      const row = buildPlayerRow(p, 'result')
      if (!roster) return row
      // The row already prints the shirt number, so a number question needs no note of its own.
      const note = roster === 'number' ? null : rosterNote(roster, p, today)
      return { ...row, readsAll: true, ...(note ? { subtitle: [note, row.subtitle].filter(Boolean).join(' · ') } : {}) }
    })
    preloadPortraits((matches?.players ?? []).slice(6, 12).map(p => wpblPortraitSet(p.name)?.src))
    // After the players with a row: a draft pick's name is rarely half of a regular's, and when it is,
    // the regular is the likelier reader's aim.
    const newcomerRows = (matches && 'newcomers' in matches ? matches.newcomers ?? [] : []).slice(0, 4).map(buildNewcomerRow)
    const teamRows = (matches?.teams ?? []).slice(0, 4).map(t => buildTeamRow(t, 'result'))
    const forgiving = matches?.forgiving ?? false
    // A TEAM NAMED IN FULL LEADS: "la" is the Queens before Laura Hirai, whose name only starts with
    // it (search scorecard, Dec 1, 2026). Typed as the abbreviation, the city, the nickname or all of
    // it; letters that only start one keep the players first.
    const q = matches?.q ?? ''
    const teamNamed = (matches?.teams ?? []).some(t => [t.abbr, t.city, t.name, `${t.city} ${t.name}`].some(n => foldName(n) === q))
    const rows = teamNamed ? [...teamRows, ...playerRows, ...newcomerRows] : [...playerRows, ...newcomerRows, ...teamRows]
    updateSearchBridge({ resultRows: rows, resultsForgiving: { players: forgiving, teams: forgiving } })
  }, [matches, players, buildPlayerRow, buildTeamRow, buildNewcomerRow, buildUnlistedRow, searchActive])

  // "Whitmore avg", "Whitmore war" and "highest wrc+": the answer in the player row and the leader
  // in the ranking row, from the stats table's own columns (src/wpbl/searchAnswers.ts). Imported on
  // the first ask, so the column builders and the WAR engine stay out of this chunk. A board is
  // built once per span and per what it had to read, and kept until the data under it changes.
  const { fmtEra, basis: eraBasis } = useEraBasis()
  const { units } = useUnits()
  const loadBoard = useMemo(() => {
    const boards = new Map<string, Promise<WpblBoard>>()
    return (season: number | null, need: { weights: boolean; plays: boolean }, post = false) => {
      const key = `${season}|${need.weights}|${need.plays}|${post}`
      let board = boards.get(key)
      if (!board) {
        const scope = post ? 'postseason' as const : 'regular' as const
        board = loadSearchAnswers().then(m => m.loadWpblBoard({ season, schedule: games, players, teams, fmtEra, eraBasis, scope }, need))
        boards.set(key, board)
        board.catch(() => { if (boards.get(key) === board) boards.delete(key) })
      }
      return board
    }
  }, [games, players, teams, fmtEra, eraBasis])

  // "Whitmore vs Ibarra" in the palette. The halves arrive lowercased with accents folded (the
  // parser's normalize), so the names are folded the same way before matching. Best match first:
  // the whole name, then the start of one, then anywhere in it, which is how a surname alone finds
  // its player.
  // `fuzzy` false for a name typed alone before "vs": a guess at a misspelling there offers three
  // comparisons for a player nobody named.
  const pickNamed = useCallback((q: string, fuzzy = true) => {
    const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    const ms = players.filter(pl => fold(pl.name).includes(q))
    return ms.find(pl => fold(pl.name) === q) ?? ms.find(pl => fold(pl.name).startsWith(q)) ?? ms[0]
      ?? (fuzzy ? fuzzyMatches(players, q, pl => [pl.name])[0] : undefined) ?? null
  }, [players])
  // A word typed bare ("whitmore sato") is a player only as a whole word of one name, and only when it
  // names one player: a guess at a part of a word would make a pair of any two words.
  const namedByWord = useCallback((w: string) => {
    const ms = players.filter(pl => nameWordsOf(pl).includes(w))
    return ms.length === 1 ? ms[0] : null
  }, [players])
  const resolveCompare = useCallback(async (a: string, b: string, season: number | null, stat?: CompareStat, bare = false) => {
    const pa = bare ? namedByWord(a) : pickNamed(a), pb = bare ? namedByWord(b) : pickNamed(b)
    if (!pa || !pb || pa.id === pb.id) return null
    // "nicole rivera" is one player, though "rivera" alone is another.
    if (bare && players.some(pl => [a, b].every(w => nameWordsOf(pl).includes(w)))) return null
    const path = wpblComparePath(pa, pb, players)
    // One stat asked of the two: both figures off the board the stats table ranks.
    let answer: string | undefined
    if (stat) {
      const m = await loadSearchAnswers()
      const span = m.askedSeason(stat.ask.season, games)
      if (span !== undefined) answer = m.wpblCompareAnswer(pa, pb, stat.ask, await loadBoard(span, m.boardNeeds(stat.ask.columns), !!stat.ask.post), stat.order) ?? undefined
    }
    return {
      title: `${pa.name} vs ${pb.name}`,
      subtitle: season ? `${season} seasons side by side` : 'Seasons side by side',
      href: season ? `${path}?season=${season}` : path,
      ...(answer ? { answer } : {}),
    }
  }, [players, games, loadBoard, pickNamed, namedByWord])
  useEffect(() => {
    if (searchActive) updateSearchBridge({ resolveCompare })
  }, [resolveCompare, searchActive])
  // "Benites vs": the players nearest the one named, each its compare row with both figures. The year
  // asked, else the newest with a final, as a name's own line reads it.
  const resolveComparePeers = useCallback(async (name: string, season: number | null) => {
    const pa = pickNamed(name, false)
    if (!pa) return []
    const m = await loadSearchAnswers()
    const span = m.askedSeason(season, games)
    if (span === undefined) return []
    const found = m.wpblComparePeers(pa, players, await loadBoard(span, m.boardNeeds({}), false))
    if (!found) return []
    return found.peers.map(({ player: pb, shown }) => {
      const path = wpblComparePath(pa, pb, players)
      return {
        title: `${pa.name} vs ${pb.name}`,
        subtitle: span ? `${span} seasons side by side` : 'Seasons side by side',
        href: span ? `${path}?season=${span}` : path,
        answer: `${found.self} · ${shown}`,
      }
    })
  }, [players, games, loadBoard, pickNamed])
  useEffect(() => {
    if (searchActive) updateSearchBridge({ resolveComparePeers })
  }, [resolveComparePeers, searchActive])

  // "SF vs NY sep 9", "Firebells last night" in the palette, from the schedule already in hand.
  // The parser's own module, fetched here rather than imported: it and league/finder.ts were 135 KB
  // of the JavaScript every reader downloaded before Home could draw, for a search nobody had typed.
  // A GameQuery only exists once the palette's lazy parse has run, so this is already loaded.
  const toGameRow = useCallback((g: WpblGame) => gameRow({
    away: teamById.get(g.away_team_id)?.abbr ?? g.away_team_id,
    home: teamById.get(g.home_team_id)?.abbr ?? g.home_team_id,
    awayScore: g.away_score, homeScore: g.home_score, state: g.status, date: g.game_date,
    inning: g.status === 'live' && g.live_state?.inning
      ? `${g.live_state.half === 'top' ? 'Top' : g.live_state.half === 'bottom' ? 'Bottom' : 'Mid'} ${g.live_state.inning}`
      : null,
    time: g.status === 'scheduled' ? formatGameTime(g.game_date, g.start_time) : null,
    href: wpblGamePath(g, teams, games),
  }), [games, teams, teamById])
  const resolveGames = useCallback(async (q: GameQuery) => {
    const { pickGames, todayIso } = await loadFinderParse()
    const [first, second] = q.clubs
    const plays = (g: WpblGame, ids: string[]) => ids.includes(g.home_team_id) || ids.includes(g.away_team_id)
    const pool = games.filter(g => plays(g, first) && (!second || plays(g, second)))
    const rows = pickGames(pool, q.when, todayIso(), g => g.game_date, g => g.status !== 'scheduled').map(toGameRow)
    // "Boston today" on an off day: an answer, not a blank. Only for a day typed, so a team alone
    // in the winter is the team and nothing else.
    if (rows.length || !q.when || typeof q.when !== 'object' || second) return rows
    const club = first.map(id => teamById.get(id)?.abbr ?? id).join('/')
    return [{ title: 'No game', subtitle: `${club} · ${shortDay(q.when.date)}`, href: wpblPathFor('schedule'), note: true }]
  }, [games, toGameRow, teamById])
  useEffect(() => {
    if (searchActive) updateSearchBridge({ resolveGames })
  }, [resolveGames, searchActive])

  // "today", "live", "scores": the day's games, from the same schedule. The reader's own day, as the
  // game rows above read it.
  const resolveSlate = useCallback(async (q: SlateQuery) => {
    const { todayIso } = await loadFinderParse()
    const scores = wpblPathFor('schedule')
    const { games: on, note } = slateGames(games, q.date, todayIso(), q.day)
    if (note) return [{ title: note.title, subtitle: note.subtitle, href: scores, note: true }]
    return on.map(toGameRow)
  }, [games, toGameRow])
  useEffect(() => {
    if (searchActive) updateSearchBridge({ resolveSlate })
  }, [resolveSlate, searchActive])

  // The games under way, for the empty box. Published only when a row's words change, since the
  // schedule's identity changes on every live poll and each publish re-renders the shell.
  const liveNowSaid = useRef('')
  useEffect(() => {
    // Handing the box back clears the bridge, so the next owner's first word is always said.
    if (!searchActive) { liveNowSaid.current = ''; return }
    const liveNowRows = liveKey ? liveGamesRef.current.map(toGameRow) : NO_GAMES
    const said = JSON.stringify(liveNowRows)
    if (said === liveNowSaid.current) return
    liveNowSaid.current = said
    updateSearchBridge({ liveNowRows })
  }, [liveKey, toGameRow, searchActive])
  // The page in view, as the empty box's first group (searchContext.ts).
  const resolveContext = useCallback((pathname: string) => wpblPageContext(pathname, {
    // The reader's own day, not UTC's: at 9pm in California UTC is already tomorrow, and tonight's
    // game would read as past.
    players, teams, games, today: new Date().toLocaleDateString('en-CA'),
    positionOf: p => [displayPositionFromIndex(p, positionIndex).label, pitched.has(p.id) ? 'P' : null].filter(Boolean).join(' ') || null,
  }), [players, teams, games, positionIndex, pitched])
  useEffect(() => {
    if (searchActive) updateSearchBridge({ resolveContext })
  }, [resolveContext, searchActive])
  // For "most hr all time", which the one-season stats table answers only while there is one.
  const seasons = useMemo(() => seasonsOnRecord(games), [games])
  const seasonCount = seasons.length
  useEffect(() => {
    if (searchActive) updateSearchBridge({ seasonCount, seasons })
  }, [seasonCount, seasons, searchActive])

  const resolvePlayerStat = useCallback(async (rowKey: string, ask: PlayerStatAsk) => {
    const player = players.find(p => `player-${p.id}` === rowKey)
    if (!player) return null
    if (ask.day) {
      const { todayIso } = await loadFinderParse()
      const on = slateGames(games, ask.day.date, todayIso(), ask.day.day).games
      const lines = await fetchWpblLiveLines(on.filter(g => g.status !== 'scheduled').map(g => g.id))
      return playerDayAnswer(player, on, lines, teamById, ask.day.day === 'date' ? `on ${shortDay(ask.day.date)}` : ask.day.day, g => formatGameTime(g.game_date, g.start_time))
    }
    const m = await loadSearchAnswers()
    const season = m.askedSeason(ask.season, games)
    if (season === undefined) return null
    if (ask.fielding) return m.wpblFieldingAnswer(player, ask.fielding, await fetchWpblAllFielding(), games, season, !!ask.post)
    if (ask.line) return m.wpblPlayerLine(player, await loadBoard(season, m.boardNeeds({}), !!ask.post))
    return m.wpblPlayerAnswer(player, ask, await loadBoard(season, m.boardNeeds(ask.columns), !!ask.post), players)
  }, [players, games, loadBoard, teamById])
  // The sparkline beside a player's stat: the same board, and every line, cut to the player's games.
  const resolvePlayerSeries = useCallback(async (rowKey: string, ask: PlayerStatAsk) => {
    const player = players.find(p => `player-${p.id}` === rowKey)
    if (!player || ask.day || ask.fielding || ask.line) return null
    const m = await loadSearchAnswers()
    const season = m.askedSeason(ask.season, games)
    if (season === undefined) return null
    const [board, lines] = await Promise.all([loadBoard(season, m.boardNeeds(ask.columns), !!ask.post), fetchWpblAllLines()])
    return m.wpblPlayerSeries(player, ask, board, lines, games, season, ask.post ? 'postseason' : 'regular')
  }, [players, games, loadBoard])
  // "Hunters players over .300": the board for the year, its pool for the team, filtered.
  const resolveList = useCallback(async (ask: ListSuggestion['ask']) => {
    const m = await loadSearchAnswers()
    const season = m.askedSeason(ask.season, games)
    if (season === undefined) return null
    return m.wpblListAnswer(ask, players, await loadBoard(season, m.boardNeeds({ [ask.side]: ask.sort })))
  }, [players, games, loadBoard])
  // The desktop preview card for the lit player or team row (CommandPalette's side pane). A player's
  // card reads the same board as the row's season line, so the two never disagree.
  const resolvePreview = useCallback(async (rowKey: string): Promise<SearchPreview | null> => {
    // THE CARD'S OWN READS, STARTED NOW. This row is the one Enter or a tap opens, and the player card
    // drew skeletons until these landed, reads it only started once it was on screen: on a phone at 4x
    // the name showed 0.4s after the pick and the lines about 4s after (Nov 30, 2026). Read here, they
    // are in the session caches the card seeds from, so it rises finished and renders once. Both are
    // cached and deduped, so a row highlighted twice reads once.
    const warmed = rowKey.startsWith('player-') ? players.find(p => `player-${p.id}` === rowKey) : undefined
    if (warmed) {
      void fetchWpblPlayerLines(warmed.id).catch(() => {})
      void fetchWpblPlayerMatchupPlays(warmed).catch(() => {})
    }
    const m = await loadSearchAnswers()
    const abbr = (id: string) => teamById.get(id)?.abbr ?? id
    if (rowKey.startsWith('team-')) {
      const team = teamById.get(rowKey.slice('team-'.length))
      const card = team ? m.wpblClubPreview(team, teams, games, abbr) : null
      return team && card ? {
        title: wpblFullName(team), ...card, color: wpblColor(team.id),
        avatar: { imageUrl: wpblLogo(team.id) ?? undefined, fallbackText: team.abbr, bg: wpblColor(team.id), ring: wpblSecondary(team.id), fit: wpblLogoFill(team.id) ? 'cover' : 'contain', circle: true },
      } : null
    }
    if (rowKey.startsWith('newcomer-')) {
      // A draft pick or signing with no player row: what the rosters page says, and nothing more.
      const n = newcomers.find(x => `newcomer-${x.key}` === rowKey)
      if (!n) return null
      const team = teamById.get(n.teamId)
      return {
        title: n.name,
        kicker: [newcomerStandingLabel(n), team ? wpblFullName(team) : n.teamId].join(' · '),
        color: wpblColor(n.teamId),
        avatar: { fallbackText: n.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''), bg: wpblColor(n.teamId), ring: wpblSecondary(n.teamId), fit: 'cover', circle: true },
        lines: [],
        facts: [
          ...(n.round ? [{ label: 'Draft', value: `Round ${n.round}${n.pick ? `, pick ${n.pick}` : ''}` }] : []),
          { label: 'Announced', value: new Date(`${n.announced}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) },
        ],
      }
    }
    const player = players.find(p => `player-${p.id}` === rowKey)
    if (!player) return null
    const team = player.team_id ? teamById.get(player.team_id) : undefined
    const season = m.askedSeason(null, games)
    const seasonLines = season === undefined ? [] : m.wpblPreviewLines(player, await loadBoard(season, m.boardNeeds({}), false))
    // IN A GAME UNDER WAY, the card leads with the game: where they are, and the line so far. The live
    // games' lines are the read the row's note made, asked again here so the card is never behind it.
    const now = liveNotes.get(player.id)
    const today = now ? playerTodayLines(player.id, await fetchWpblLiveLines(liveGamesRef.current.map(g => g.id))) : []
    const lines = [...today, ...seasonLines]
    const hand = [player.bats, player.throws].map(h => h?.trim().charAt(0).toUpperCase() || null)
    return {
      title: player.name,
      kicker: [jerseyOf(player) ? `#${jerseyOf(player)}` : null, displayPositionFromIndex(player, positionIndex).label, team ? wpblFullName(team) : null].filter(Boolean).join(' · '),
      color: wpblColor(player.team_id),
      // The 512, not the row's thumb: the card draws it at 96px, twice that on a sharp screen.
      avatar: { imageUrl: wpblPortrait(player.name) ?? undefined, fallbackText: player.name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''), bg: wpblColor(player.team_id), ring: wpblSecondary(player.team_id), fit: 'cover', circle: true },
      lines,
      facts: [
        ...(now ? [{ label: 'Now', value: now }] : []),
        ...(hand[0] || hand[1] ? [{ label: 'B/T', value: `${hand[0] ?? '—'}/${hand[1] ?? '—'}` }] : []),
        ...(player.hometown ? [{ label: 'Hometown', value: player.hometown }] : []),
        ...(player.draft_round ? [{ label: 'Draft', value: `Round ${player.draft_round}${player.draft_pick ? `, pick ${player.draft_pick}` : ''}` }] : []),
      ],
    }
  }, [players, teams, games, teamById, positionIndex, loadBoard, newcomers, liveNotes])
  // A ranking row's card: the top five of the board it opens, off the same board as its leader peek.
  const resolveBoardPreview = useCallback(async (ask: LeaderAsk): Promise<SearchPreview | null> => {
    const m = await loadSearchAnswers()
    const season = m.askedSeason(ask.career ? 'career' : ask.season, games)
    if (season === undefined) return null
    const board = await loadBoard(season, m.boardNeeds({ [ask.side]: ask.sort }), !!ask.post)
    const top = m.wpblLeaderTop(ask, players, board)
    if (!top) return null
    const byId = new Map(players.map(p => [p.id, p]))
    return {
      lines: [], facts: [],
      table: {
        column: top.column,
        rows: top.rows.map(r => {
          const p = byId.get(r.id)
          // The team that season, as the board the card opens labels them (`clubs` on the board).
          const tid = p ? m.boardTeamOf(board, p) : null
          return {
            place: r.place, title: r.name, value: r.value,
            subtitle: tid ? teamById.get(tid)?.abbr : undefined,
            avatar: { imageUrl: wpblPortraitSet(r.name)?.src, fallbackText: r.name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''), bg: wpblColor(tid), ring: wpblSecondary(tid), fit: 'cover', circle: true },
          }
        }),
      },
    }
  }, [players, games, teamById, loadBoard])
  const resolveLeader = useCallback(async (ask: LeaderAsk) => {
    const m = await loadSearchAnswers()
    const season = m.askedSeason(ask.career ? 'career' : ask.season, games)
    if (season === undefined) return null
    const peek = m.wpblLeaderPeek(ask, players, await loadBoard(season, m.boardNeeds({ [ask.side]: ask.sort }), !!ask.post))
    return peek && { ...peek, season }
  }, [players, games, loadBoard])
  // "league batting average", "total home runs", "runs per game" (parseLeagueText): the league's own
  // line off the same board the leader rows read, so a league ERA is on the reader's basis.
  const leagueAnswers = useCallback(async (text: string): Promise<PlayAnswer[]> => {
    const [{ parseLeagueText }, { boardColumn }, { WPBL_FINDER_CLUBS }] = await Promise.all([loadFinderParse(), loadFinderSearch(), loadFinderLink()])
    const ask = parseLeagueText(text, WPBL_FINDER_CLUBS)
    if (!ask) return []
    const m = await loadSearchAnswers()
    const season = m.askedSeason(ask.season, games)
    if (season === undefined) return []
    const columns: Partial<Record<'hitting' | 'pitching' | 'overall', string>> = {}
    for (const side of ['hitting', 'pitching', 'overall'] as const) {
      const field = ask.alias?.[side]
      const col = field ? boardColumn('wpbl', side, field) : null
      if (col) columns[side] = col
    }
    if (ask.alias && !Object.keys(columns).length) return []
    const lean = ask.alias?.lean === 'pitching' || (!ask.alias?.hitting && ask.alias?.pitching) ? 'pitching'
      : ask.alias?.overall && !ask.alias.hitting && !ask.alias.pitching ? 'overall' : ask.alias ? 'hitting' : null
    const board = await loadBoard(season, m.boardNeeds(columns), !!ask.post)
    // "Hunters runs per game": the team's count over its games, off the Teams board's rows.
    if (ask.teamId) {
      const side = lean === 'pitching' ? 'pitching' : 'hitting'
      const column = columns[side]
      if (!column) return []
      const cards = await loadSearchBoardCards()
      const rows = await cards.wpblTeamPerGame({ side, column, teamId: ask.teamId, post: ask.post }, board, { teams, games, season })
      return rows.map(r => ({ ...r, open: () => {} }))
    }
    return m.wpblLeagueAnswers({ columns, lean, perGame: ask.kind === 'perGame', post: !!ask.post }, board).map(r => ({ ...r, open: () => {} }))
  }, [games, teams, loadBoard])
  // THE CLIP OF A PLAY, as a row of its own under the play's row: a row is a link, and a second link
  // inside it would be one link in another. A clip read that fails costs the clips, not the answer.
  const withClips = useCallback(async (rows: PlayAnswer[]): Promise<PlayAnswer[]> => {
    if (!rows.some(r => r.play)) return rows
    const { wpblPlayClips, clipRow } = await loadSearchMoreAnswers()
    const clips = await wpblPlayClips().catch(() => new Map<string, never>())
    return rows.flatMap(r => {
      const clip = r.play ? clipRow(clips.get(`${r.play.gameId}|${r.play.sequence}`), r.key) : null
      return clip ? [r, clip] : [r]
    })
  }, [])
  // "first home run", "first Hunters double", "last Hunters double", "Hunters 100th hit", "firsts": the
  // play it happened on (src/league/firsts.ts). Asked for every season, a first or an Nth walks the
  // seasons oldest first, carrying the count across them, and a last walks them newest first; each
  // stops at the season that has it. The log and the engine load on the first ask; the log is the one
  // Find and Run value read, so it is often in memory.
  const playersById = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const resolveFirsts = useCallback(async (ask: FirstQuestion): Promise<PlayAnswer[]> => {
    const seasons = seasonsOnRecord(games)
    if (ask.season != null && !seasons.includes(ask.season)) return []
    const oldest = [...seasons].sort((a, b) => a - b)
    const years = ask.season != null ? [ask.season] : ask.which === 'last' ? oldest.reverse() : oldest
    // A name as typed, on the roster: the whole name, else the surname. Two players can share one,
    // and each gets a row.
    let owners: (WpblPlayer | null)[] = [null]
    if (ask.who) {
      const who = foldName(ask.who)
      const whole = players.filter(p => foldName(p.name) === who)
      owners = (whole.length ? whole : players.filter(p => foldName(p.name).split(' ').pop() === who)).slice(0, 3)
      if (!owners.length) return []
    }
    const [{ fetchWpblPlayLog }, { plateAppearanceLinesInSteps }, firsts, { WPBL_LEAGUE }, { parseFinderText }, link, { scopedGames }, { postseasonRounds, pairKey }] = await Promise.all([
      loadPlays(), loadInningLines(), loadFirsts(), loadLeague(),
      loadFinderParse(), loadFinderLink(), loadSeason(), loadSeries(),
    ])
    const { occurrences, occurrenceTitle, firstKind } = firsts
    type Phase = NonNullable<FirstQuestion['phase']>
    // Each season's lines built once per slice, whichever owners and kinds ask for it.
    const built = new Map<string, Promise<{ yearGames: WpblGame[]; plays: Awaited<ReturnType<typeof fetchWpblPlayLog>>; lines: Awaited<ReturnType<typeof plateAppearanceLinesInSteps>> }>>()
    const season = (year: number, phase: Phase | undefined) => {
      const at = `${year}-${phase ?? 'regular'}`
      let b = built.get(at)
      if (!b) {
        // The season's regular-season games, as the Find answers read them. The postseason is a slice of
        // its own: counted in, the last Hunters double was a semifinal's, three days after the last one
        // Find lists, and an Nth could land in October on a count the stats never reach. Asked for by
        // name ("first playoff home run"), the postseason or one round of it is the only slice read.
        let yearGames = scopedGames(seasonGames(games, year), phase ? 'postseason' : 'regular')
        if (phase && phase !== 'postseason') {
          const rounds = postseasonRounds(yearGames)
          yearGames = yearGames.filter(g => rounds.get(pairKey(g.home_team_id, g.away_team_id)) === phase)
        }
        const slice = keptSlice(games, at, yearGames)
        b = fetchWpblPlayLog(year).then(async plays => ({
          yearGames: slice, plays, lines: await plateAppearanceLinesInSteps(WPBL_LEAGUE, plays, slice, betweenKeys),
        }))
        built.set(at, b)
      }
      return b
    }
    const when = (g: WpblGame) => `${g.game_date} ${g.start_time ?? ''}`
    // The one asked for in a slice: the seasons walked in order, an Nth's count carried across them.
    const locate = async (kind: FirstQuestion['kinds'][number], owner: WpblPlayer | null, phase: Phase | undefined) => {
      let need = typeof ask.which === 'number' ? ask.which : 1
      for (const year of years) {
        const { yearGames, plays, lines } = await season(year, phase)
        const all = occurrences(lines, yearGames, kind, when, plays, { teamId: ask.teamId ?? null, playerId: owner?.id ?? null })
        const hit = ask.which === 'last' ? all[all.length - 1] : all[need - 1]
        const game = hit && yearGames.find(g => g.id === hit.game_id)
        if (hit && game) return { found: hit, game, need }
        need -= all.length
      }
      return { found: null, game: undefined, need }
    }
    // Every one of them on Find, for an Nth not reached yet: the board says how far there is to go.
    const listHref = (kind: FirstQuestion['kinds'][number], owner: WpblPlayer | null): string | null => {
      const def = firstKind(kind)
      // Find's boards are the regular season's, so they cannot count toward a postseason Nth.
      if (!def.find || ask.phase) return null
      const side = def.by === 'pitcher' ? 'pitching' : 'hitting'
      const read = parseFinderText(`${ask.teamId ?? ''} ${def.find}${ask.season ? ` ${ask.season}` : ''}`, link.WPBL_FINDER_CLUBS, link.WPBL_FINDER_SIDES, link.WPBL_FINDER_OPTS)
        .find(r => r.side === side)
      if (!read) return null
      const who = !owner ? {} : read.per === 'pa' ? (side === 'pitching' ? { pitcherId: owner.id } : { batterId: owner.id }) : { playerId: owner.id }
      return link.wpblFinderHref({ ...read, ...who })
    }
    const club = ask.teamId ? teamById.get(ask.teamId) : undefined
    const out: PlayAnswer[] = []
    const titleOf = (kind: FirstQuestion['kinds'][number], owner: WpblPlayer | null, phase: Phase | undefined) => {
      const named = occurrenceTitle(kind, ask.which, { club: club?.name, player: owner?.name }, phase)
      return ask.season == null ? named : `${named} of ${ask.season}`
    }
    const keyOf = (kind: FirstQuestion['kinds'][number], owner: WpblPlayer | null, phase: Phase | undefined) =>
      `first-${kind}-${ask.which ?? 'first'}-${ask.season ?? 'ever'}-${owner?.id ?? ask.teamId ?? 'league'}${phase ? `-${phase}` : ''}`
    const row = (kind: FirstQuestion['kinds'][number], owner: WpblPlayer | null, phase: Phase | undefined,
      found: ReturnType<typeof occurrences>[number], at: WpblGame): PlayAnswer => {
      const { sequence } = found
      // Whose it was, unless the title already says: a passed ball, a double play and a runner the
      // log cannot place have only a team to name. A player's own says who it came against.
      const opp = found.teamId == null ? null : found.teamId === at.home_team_id ? at.away_team_id : at.home_team_id
      const who = owner ? (opp ? `vs ${teamById.get(opp)?.abbr ?? opp}` : undefined)
        : playersById.get(found.playerId ?? '')?.name ?? teamById.get(found.teamId ?? '')?.name
      return {
        key: keyOf(kind, owner, phase), title: titleOf(kind, owner, phase),
        detail: [who, firstDate(at.game_date)].filter(Boolean).join(' · '),
        href: `${wpblGamePath(at, teams, games)}#play-${sequence}`,
        open: () => requestPlay(at.id, sequence),
        play: { gameId: at.id, sequence },
      }
    }
    for (const owner of owners) {
      for (const kind of ask.kinds) {
        const { found, game, need } = await locate(kind, owner, ask.phase)
        // A PLAIN "LAST" CAN BE A PLAYOFF ONE. The regular season stays the answer, so it agrees with
        // Find and the stats, but "Whitmore last hit" asked in October means the semifinal single, so
        // a later postseason one leads, titled as one. Not on a bare ask, which already lists every kind.
        if (ask.which === 'last' && !ask.phase && !ask.bare) {
          const post = await locate(kind, owner, 'postseason')
          if (post.found && post.game && (!game || when(post.game) > when(game))) out.push(row(kind, owner, 'postseason', post.found, post.game))
        }
        if (!found || !game) {
          // AN NTH STILL TO COME is an answer too: how many so far, opening the list of them. Not on a
          // bare ask ("Hunters 100th"), which names every headline kind and would list each one's count.
          const href = typeof ask.which === 'number' && !ask.bare ? listHref(kind, owner) : null
          if (href) out.push({ key: keyOf(kind, owner, ask.phase), title: titleOf(kind, owner, ask.phase), detail: `${(ask.which as number) - need} so far · ${need} to go`, href, open: () => {} })
          continue
        }
        out.push(row(kind, owner, ask.phase, found, game))
      }
    }
    return withClips(out)
  }, [games, players, playersById, teamById, teams, withClips])
  // "longest at-bat", "most fouls in a PA" (src/league/paRecords.ts): ranked by the Find engine itself
  // over the same plate-appearance lines the board reads, so the record is the board's first row. Each
  // play that shares it, up to three, then the board for the rest.
  const resolvePaRecord = useCallback(async (ask: PaRecordQuestion): Promise<PlayAnswer[]> => {
    const seasons = seasonsOnRecord(games)
    const season = ask.season === 'all' ? null : ask.season ?? currentSeason(games)
    if (season != null && !seasons.includes(season)) return []
    const [{ fetchWpblPlayLog }, { plateAppearanceLinesInSteps }, { runFinder }, { measureText }, { WPBL_LEAGUE }, { wpblFinderHref }] = await Promise.all([
      loadPlays(), loadInningLines(), loadFinder(), loadPaRecords(),
      loadLeague(), loadFinderLink(),
    ])
    const pool = season == null ? games : seasonGames(games, season)
    const lines = await plateAppearanceLinesInSteps(WPBL_LEAGUE, await fetchWpblPlayLog(season), pool, betweenKeys)
    const { measure } = ask
    const result = runFinder(measure.side, [], [], players, pool,
      { conditions: ask.conditions, teamId: ask.teamId, oppId: ask.oppId, venue: ask.venue, scope: ask.scope, per: 'pa' },
      Infinity, null, { plateAppearances: lines })
    const best = result.rows[0]?.values[measure.field]
    if (!best) return []
    const tied = result.rows.filter(r => r.values[measure.field] === best)
    const lineById = new Map(lines.map(l => [l.id, l]))
    const name = (id: string | null) => (id ? playersById.get(id)?.name : undefined)
    const answers: PlayAnswer[] = tied.slice(0, 3).flatMap(r => {
      if (!r.game || !r.inning) return []
      const line = lineById.get(`${r.game.id}|${r.inning.sequence}`)
      if (!line) return []
      // Whose it was: both sides of one plate appearance; the pitcher alone for a run of outs or
      // strikeouts; the team for its home runs in a row, which several batters share.
      const who = measure.field === 'hrrow' ? teamById.get(line.batting_team ?? '')?.name
        : measure.side === 'pitching' && measure.field !== 'pitches' && measure.field !== 'strikes' ? name(line.pitcher_id)
        : [name(line.batter_id), name(line.pitcher_id)].filter(Boolean).join(' vs ')
      const game = r.game, sequence = r.inning.sequence
      return [{
        key: `parecord-${game.id}-${sequence}`, title: ask.title,
        detail: [who, measureText(measure, best), firstDate(game.game_date)].filter(Boolean).join(' · '),
        href: `${wpblGamePath(game, teams, games)}#play-${sequence}`,
        open: () => requestPlay(game.id, sequence),
        play: { gameId: game.id, sequence },
      }]
    })
    // More than three share it: the board ranked by the same stat holds them all. A board shows one
    // season, so an every-season record offers the plays only.
    if (tied.length > 3 && season != null) {
      const href = wpblFinderHref({ side: measure.side, per: 'pa', conditions: ask.conditions, teamId: ask.teamId, oppId: ask.oppId, venue: ask.venue, ignored: [], season })
      answers.push({
        key: `parecord-tied-${href}`, title: `${tied.length} tied at ${measureText(measure, best)}`,
        detail: `Find · ${ask.title}`,
        href: ask.scope === 'regular' ? href : `${href}&games=${ask.scope === 'postseason' ? 'post' : 'all'}`,
        open: () => {},
      })
    }
    return withClips(answers)
  }, [games, players, playersById, teams, teamById, withClips])
  // "Hunters highlights", "longest game", "Hunters streak" (src/wpbl/searchMore.ts): read off the text
  // with the section's own data, loaded on the first ask.
  const resolveMore = useCallback(async (text: string): Promise<AnswerGroup[]> => {
    const ctx = { games, players, teams }
    // A draft or roster question's own count or page (draftQuestion.ts).
    const draftLinks = loadDraftQuestion().then(async reader => {
      const question = reader.parseDraftQuestion(text, teams.map(t => ({ id: t.id, names: [t.abbr, t.city, t.name, `${t.city} ${t.name}`] })))
      const held = question ? await fetchWpblRosterMoves() : []
      if (!question || !held.length) return { label: null, rows: [] }
      return { label: question.kind === 'picks' ? 'Draft' : null, rows: reader.draftQuestionLinks(question, { moves: held, players, now: Date.now(), offered: rostersOffered }) }
    }).catch(() => ({ label: null, rows: [] }))
    const [{ wpblMoreAnswers }, { wpblPitchRateAnswers, parsePitchRateText }, { wpblLineupAnswers }, { wpblBigPlayAnswers }, { wpblRosterAnswers }, { wpblTrackingAnswers }, league] = await Promise.all([
      loadSearchMoreAnswers(), loadSearchPitchRates(), loadSearchLineup(), loadSearchBigPlays(), loadSearchRoster(), loadSearchTracking(), leagueAnswers(text)])
    const [draft, more, pitch, lineup, big, rosters, tracking] = await Promise.all([draftLinks, wpblMoreAnswers(text, ctx), wpblPitchRateAnswers(text, ctx).catch(() => []),
      wpblLineupAnswers(text, ctx).catch(() => []), wpblBigPlayAnswers(text, ctx).then(withClips).catch(() => []),
      wpblRosterAnswers(text, ctx).catch(() => []), wpblTrackingAnswers(text, { ...ctx, units, eraBasis }).catch(() => [])])
    return [
      // TrackMan's records and averages (searchTracking.ts): whole questions, so first.
      ...tracking,
      // The question's own count or page, then the Stats table cut to the same players.
      ...(draft.rows.length || rosters.length ? [{ label: draft.label ?? `${ROSTER_SEASON} rosters`, icon: 'roster' as const, rows: [...draft.rows, ...rosters], whole: draft.rows.length > 0 }] : []),
      ...(big.length ? [{ label: 'Plays', icon: 'game' as const, rows: big }] : []),
      ...(lineup.length ? [{ label: 'Lineup', icon: 'lineup' as const, rows: lineup }] : []),
      // A rate read with no word left over ("first pitch strike") is the whole question.
      ...(pitch.length ? [{ label: 'Pitch by pitch', icon: 'pitches' as const, rows: pitch, whole: parsePitchRateText(text)?.who === null }] : []),
      ...(league.length ? [{ label: 'League', icon: 'league' as const, rows: league }] : []),
      ...more,
    ]
  }, [games, players, teams, units, eraBasis, leagueAnswers, withClips, rostersOffered])
  // "Sato vs hunters", "Whitmore off Schroder", "Whitmore 2-hit games" (src/league/playerQuestion.ts):
  // the roster with who has hit and who has pitched, from every season's lines, which decides who is
  // the batter in a matchup and which side a player's question is asked on.
  const resolvePlayerQuestion = useCallback(async (text: string): Promise<PlayerQuestionRow[]> => {
    const [{ playerQuestionRows }, { wpblFinderRoster }, lines] = await Promise.all([loadFinderSearch(), loadFinderLink(), fetchWpblAllLines()])
    return playerQuestionRows('wpbl', text, wpblFinderRoster(players, lines.batting, lines.pitching), id => teamById.get(id)?.name ?? id)
  }, [players, teamById])
  // "7 times · last Sep 2" on every row that opens Find (src/wpbl/findAnswer.ts), read off the link.
  const resolveFindAnswer = useCallback(async (href: string) => {
    const { wpblFindAnswerWithTarget } = await loadFindAnswer()
    return wpblFindAnswerWithTarget(href, { schedule: games, players, teams, eraInnings: eraBasis })
  }, [games, players, teams, eraBasis])
  const warmQuestions = useCallback(() => {
    void loadFindAnswer().then(m => m.warmWpblFindAnswers(games))
  }, [games])
  // The lit row's sheet, before Enter (CommandPalette's `warmPick`): see warmSheet.ts.
  const warmPick = useCallback((href: string) => {
    void loadWarmSheet().then(m => m.warmSheet(href, { games, players, teams, fmtEra, eraBasis })).catch(() => {})
  }, [games, players, teams, fmtEra, eraBasis])
  // A team ranking's or a position ranking's card, read off the board link the row opens.
  const resolveLinkPreview = useCallback(async (href: string, title: string) => {
    const [cards, m] = await Promise.all([loadSearchBoardCards(), loadSearchAnswers()])
    const ask = cards.boardLinkAsk(href)
    if (!ask) return null
    const season = m.askedSeason(ask.season, games)
    if (season == null) return null
    const board = await loadBoard(season, m.boardNeeds({ [ask.side]: ask.sort }), false)
    if (ask.board === 'teams') {
      // The team the question named leads the row's title ("San Francisco Firebells team ERA").
      const named = teams.find(t => title.startsWith(wpblFullName(t)))?.id ?? null
      return cards.wpblTeamCard(ask, board, { teams, games, season }, t => ({
        imageUrl: wpblLogo(t.id) ?? undefined, fallbackText: t.abbr, bg: wpblColor(t.id), ring: wpblSecondary(t.id), fit: wpblLogoFill(t.id) ? 'cover' : 'contain', circle: true,
      }), named)
    }
    return cards.wpblPositionCard(ask, board, players, positionIndex, teams, p => ({
      imageUrl: wpblPortraitSet(p.name)?.src, fallbackText: p.name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''),
      bg: wpblColor(p.team_id), ring: wpblSecondary(p.team_id), fit: 'cover', circle: true,
    }))
  }, [games, teams, players, positionIndex, loadBoard])
  // A first's or a record's card: the play, its moment and its clip.
  const resolvePlayPreview = useCallback(async (gameId: string, sequence: number) => {
    const { wpblPlayPreview } = await loadSearchMoreAnswers()
    return wpblPlayPreview(gameId, sequence, { games, teams })
  }, [games, teams])
  // A Find row's card: the count and the latest matches, off the same link as the row's count.
  const resolveFindPreview = useCallback(async (href: string) => {
    const { wpblFindPreview } = await loadFindAnswer()
    return wpblFindPreview(href, { schedule: games, players, teams, eraInnings: eraBasis }, (playerId, name, teamId) => playerId
      ? { imageUrl: wpblPortraitSet(name)?.src, fallbackText: name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join(''), bg: wpblColor(teamId), ring: wpblSecondary(teamId), fit: 'cover', circle: true }
      : teamId ? { imageUrl: wpblLogo(teamId) ?? undefined, fallbackText: teamById.get(teamId)?.abbr ?? teamId, bg: wpblColor(teamId), ring: wpblSecondary(teamId), fit: wpblLogoFill(teamId) ? 'cover' : 'contain', circle: true }
      : undefined)
  }, [games, players, teams, eraBasis, teamById])
  useEffect(() => {
    if (searchActive) updateSearchBridge({ resolvePlayerStat, resolvePlayerSeries, resolveList, resolveLeader, resolveFirsts, resolvePaRecord, resolvePlayerQuestion, resolveFindAnswer, warmQuestions, warmPick, resolveMore, resolvePreview, resolveBoardPreview, resolveFindPreview, resolvePlayPreview, resolveLinkPreview })
  }, [resolvePlayerStat, resolvePlayerSeries, resolveList, resolveLeader, resolveFirsts, resolvePaRecord, resolvePlayerQuestion, resolveFindAnswer, warmQuestions, warmPick, resolveMore, resolvePreview, resolveBoardPreview, resolveFindPreview, resolvePlayPreview, resolveLinkPreview, searchActive])

  // One event per SETTLED query, never per keystroke: the box says when its list is final and whether
  // anything answered (CommandPalette's `noteSettled`), and the set keeps a word backspaced through or
  // typed again from counting twice in one visit. What is kept, and why, is in searchAnalytics.ts.
  const loggedQueries = useRef<Set<string>>(new Set())
  const latestMatches = useRef(matches)
  useEffect(() => { latestMatches.current = matches }, [matches])
  const noteSettled = useCallback((text: string, answered: boolean) => {
    const key = text.toLowerCase()
    if (loggedQueries.current.has(key)) return
    loggedQueries.current.add(key)
    const m = latestMatches.current
    // A draft pick found by name is a player found, not a miss (searchNewcomers.ts).
    const found = m ? m.players.length + ('newcomers' in m ? m.newcomers?.length ?? 0 : 0) : 0
    // Loaded here, not imported: it reads the query with the whole finder parser (see resolveGames).
    void loadSearchAnalytics().then(a => track(EVENTS.WPBL_SEARCHED, a.wpblSearchedProps(text, found, m?.teams.length ?? 0, answered)), () => {})
  }, [])
  useEffect(() => { if (searchActive) updateSearchBridge({ noteSettled }) }, [searchActive, noteSettled])

  // Resolve stored recents against the live roster and push them up as rows. A recent whose
  // player/team no longer exists (a rare merge or roster change) is dropped rather than shown
  // dead. Cleared on unmount along with the rest of the bridge (see the register effect).
  useEffect(() => {
    if (!searchActive) return
    const rows = recentSearches.flatMap<SearchResultRow>(r => {
      if (r.type === 'player') {
        const p = players.find(pl => pl.id === r.id)
        return p ? [buildPlayerRow(p, 'recent')] : []
      }
      const t = teams.find(tm => tm.id === r.id)
      return t ? [buildTeamRow(t, 'recent')] : []
    })
    updateSearchBridge({ recentRows: rows, clearRecentSearches: clearRecents, removeRecentSearch: removeRecent })
  }, [recentSearches, players, teams, buildPlayerRow, buildTeamRow, clearRecents, removeRecent, searchActive])

  useEffect(() => {
    if (!searchActive) return
    const byId = new Map(players.map(p => [p.id, p]))
    // 'suggested', never 'result': a pick from these rows is not a search, so it does not feed the
    // count that put the player here, which would otherwise keep the first three in place for good.
    const rows = (ids: string[]) => ids.flatMap(id => { const p = byId.get(id); return p ? [buildPlayerRow(p, 'suggested')] : [] })
    updateSearchBridge({ suggestedRows: rows(leaders), popularRows: rows(popular) })
  }, [leaders, popular, players, buildPlayerRow, searchActive])

  // The empty box's faces, fetched while the page is idle so they are there when it opens. Six
  // thumbnails at most, about 40KB.
  useEffect(() => {
    if (!searchActive) return
    const byId = new Map(players.map(p => [p.id, p]))
    const ids = [...recentSearches.filter(r => r.type === 'player').map(r => r.id), ...popular, ...leaders].slice(0, 9)
    const urls = ids.map(id => { const p = byId.get(id); return p ? wpblPortraitSet(p.name)?.src : undefined })
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500))
    const cancel = window.cancelIdleCallback ?? window.clearTimeout
    const handle = idle(() => preloadPortraits(urls))
    return () => cancel(handle)
  }, [recentSearches, popular, leaders, players, searchActive])
}
