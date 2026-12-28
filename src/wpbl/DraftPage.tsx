// /wpbl/draft: the 2027 WPBL Draft: the order and dates, what each team has, the players eligible,
// and the 40 picks.
//
// THE POOL IS THE LEAGUE'S LIST. The returning players are DRAFT_POOL_RETURNING (pinned from the
// league's Dec 14 post); the new names are wpbl_draft_pool_additions, one league post at a time.
// Nobody is inferred into the pool: a 2026 player no team kept and the league left out
// (NOT_IN_POOL_2027) is listed apart, under its own heading, with the reason.
//
// THE ONE PAGE FOR THE DRAFT. Rosters, Home's rosters card and the player pages link here rather
// than keeping copies of the pool or the picks.
//
// THE PICKS ARE THE ROSTER MOVES. A 'drafted' row in wpbl_roster_moves fills its round and pick, and
// traded picks move through `openPicks`' holder logic, so this board and /wpbl/rosters can never
// disagree about who holds a pick.
//
// THE SHAPE HOLDS WHILE LOADING: every returning row and every pick cell is known before any read,
// so the skeleton is the loaded board drawn empty (src/CLAUDE.md).
import { useEffect, useMemo, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import { ShowMoreButton } from '../ui/cardBase'
import { SectionCard, TYPE_SCALE, TeamBadge, PlayerPortrait, hoverOnly, chromePx, FOCUS_RING } from './ui'
import { InfoDot } from '../ui/InfoDot'
import { TeamNeeds, NEEDS_NOTE, POOL_NOTE } from './TeamNeeds'
import { teamNeeds } from './draftNeeds'
import { DraftStartAlert } from './DraftStartAlert'
import { DraftPool, rememberNewCount } from './DraftPool'
import { returningRows, newRow, poolCounts, trackedShown } from './draftPoolTable'
import { fetchDraftPoolTracked, type PoolTracked } from './api/draftTracked'
import { sectionAnchorId, useSectionScroll } from '../lib/sectionScroll'
import { scrollBehavior } from '../lib/motion'
import { useForegroundInterval } from '../lib/foregroundInterval'
import { track, EVENTS } from '../lib/analytics'
import WpblPage from './WpblPage'
import {
  fetchWpblTeams, fetchWpblAllPlayers, readWpblRosterMoves, fetchWpblPlayerSeasons,
  getCachedWpblRosterMoves, fetchDraftLive,
} from './api'
import { fetchNewsFeed, type NewsStory } from './api/news'
import { wpblPlayerPath, wpblDraftYearFromPath, wpblDraftPath, WPBL_DRAFT_PAGE, WPBL_DRAFT_YEARS } from './routes'
import { NameText } from '../ui/NameText'
import { usePhoneLayout } from '../ui/ModalShell'
import { useDark } from '../ui/useDark'
import { wpblAccent } from './constants'
import { linkTo, UNSTYLED_LINK } from '../nav'
import { filterChipSx } from '../ui/filterChipBase'
import { FilterSelect } from '../ui/FilterChip'
import {
  DRAFT_POOL_RETURNING, DRAFT_ORDER_2027, DRAFT_ROUNDS, ROSTER_SIZE, ROSTER_SEASON, CLUB_CITIES, club2026, milestonesAhead, draftStarted,
} from './offseason2027'
import { draftBoard, pastDraft, seasonLine, DRAFT_2026, type BoardCell, type DraftBoard, type PastPick } from './draftBoard'
import type { WpblPlayer, WpblRosterMove, WpblTeam } from './types'
import type { WpblBattingCounts, WpblPitchingCounts } from './stats'

const SEASON_2026 = 2026
const TOTAL_PICKS = DRAFT_ROUNDS * DRAFT_ORDER_2027.length
const POOL_IDS = DRAFT_POOL_RETURNING.map(r => r.id)
/** How often an open page asks: for the picks while the draft is on, for the draft starting before it. */
const LIVE_POLL_MS = 15_000
const IDLE_POLL_MS = 60_000

interface Season2026 { batting: Map<string, WpblBattingCounts>; pitching: Map<string, WpblPitchingCounts> }

export default function DraftPage({ path, onNavigate }: { path: string; onNavigate: (to: string) => void }) {
  /** A finished draft's year, or null for the draft being built (the bare path). */
  const year = wpblDraftYearFromPath(path)
  const [teams, setTeams] = useState<WpblTeam[]>([])
  const [players, setPlayers] = useState<WpblPlayer[]>([])
  const [moves, setMoves] = useState<WpblRosterMove[] | null>(() => getCachedWpblRosterMoves())
  const [season, setSeason] = useState<Season2026>({ batting: new Map(), pitching: new Map() })
  const [tracked, setTracked] = useState<PoolTracked[]>([])
  const [stories, setStories] = useState<NewsStory[]>([])
  const [loading, setLoading] = useState(true)
  const [live, setLive] = useState(false)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchWpblTeams(), fetchWpblAllPlayers(), readWpblRosterMoves(), fetchWpblPlayerSeasons(SEASON_2026),
      fetchDraftPoolTracked(SEASON_2026, POOL_IDS), fetchDraftLive()])
      .then(([t, p, m, s, tr, on]) => {
        if (cancelled) return
        setTeams(t); setPlayers(p); setMoves(m); setTracked(tr); setLive(on ?? false)
        rememberNewCount(p.filter(x => x.pool).length)
        const batting = new Map<string, WpblBattingCounts>(), pitching = new Map<string, WpblPitchingCounts>()
        for (const row of s.rows) {
          if (row.scope !== 'regular') continue
          if (row.batting) batting.set(row.player_id, row.batting)
          if (row.pitching) pitching.set(row.player_id, row.pitching)
        }
        setSeason({ batting, pitching })
      })
      .catch(() => { /* the board draws its empty state */ })
      .finally(() => { if (!cancelled) setLoading(false) })
    // WPBL NOW is tester-only until it launches; the policy returns nothing to anyone else, so a
    // reader outside the preview sees no News line rather than an error.
    fetchNewsFeed().then(s => { if (!cancelled) setStories(s) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  // The picks come with the switch, not after it, so a page left open shows them on the same tick.
  // The tick that finds it off still reads them: the last pick may have landed since.
  const poll = async () => {
    const [on, m] = await Promise.all([fetchDraftLive(), live || moves == null ? readWpblRosterMoves(true) : null])
    if (m) setMoves(m)
    if (on == null || on === live) return
    if (on) {
      const picks = await readWpblRosterMoves(true)
      if (picks) setMoves(picks)
    }
    setLive(on)
  }
  useForegroundInterval(() => { void poll() }, year != null || loading ? null : live ? LIVE_POLL_MS : IDLE_POLL_MS)

  const playerById = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const added = useMemo(() => players.filter(p => p.pool), [players])
  const board = useMemo(() => draftBoard(moves ?? [], players), [moves, players])
  const needs = useMemo(() => teamNeeds(moves ?? [], players), [moves, players])
  const pool = useMemo(() => returningRows(playerById, season.batting, season.pitching, trackedShown(tracked)), [playerById, season, tracked])
  const fresh = useMemo(() => added.map(newRow), [added])
  const poolAt = useMemo(() => poolCounts(pool, fresh, board.pickOf), [pool, fresh, board])
  const [position, setPosition] = useState('all')
  const [poolTeam, setPoolTeam] = useState('all')
  const past = useMemo(() => pastDraft(players), [players])
  const storiesOf = useMemo(() => {
    const out = new Map<string, NewsStory[]>()
    for (const s of stories) for (const t of s.tags) {
      if (t.kind !== 'player') continue
      const list = out.get(t.id) ?? []
      list.push(s)
      out.set(t.id, list)
    }
    return out
  }, [stories])

  const open = (href: string) => (plain: boolean) => { if (plain) onNavigate(href) }
  const made = board.cells.filter(c => c.taken).length
  /** The picks could not be read, which is not the same as none being made. */
  const unread = !loading && moves == null
  // "Draft pool catchers" in the search box opens the page at the pool.
  useSectionScroll()
  const picksLead = draftStarted(now) || live || made > 0
  const phone = usePhoneLayout()
  // A phone shows one round until asked: all 40 picks are a full screen and more, and before the
  // draft they are 40 empty slots standing between the reader and the pool, which is the news.
  const [showAll, setShowAll] = useState(false)
  const posOf = useMemo(() => {
    const out = new Map<string, string>(DRAFT_POOL_RETURNING.map(r => [r.id, r.pos]))
    for (const p of added) if (p.position) out.set(p.id, p.position)
    return out
  }, [added])
  const cellProps = { loading: loading || unread, teamById, playerById, posOf, players, open }

  // EVERY DRAFT FROM ONE PAGE: the year chips are links, so each draft keeps its own address and a
  // shared link opens the year it was sent from.
  const yearSwitch = (
    <Box component="nav" aria-label="Draft year" sx={{ display: 'flex', gap: 0.75, flexShrink: 0 }}>
      {[ROSTER_SEASON, ...WPBL_DRAFT_YEARS].map(y => {
        const href = y === ROSTER_SEASON ? WPBL_DRAFT_PAGE : wpblDraftPath(y)
        const active = (year ?? ROSTER_SEASON) === y
        return (
          <Box key={y} {...linkTo(href, open(href))} aria-current={active ? 'page' : undefined}
            sx={{ ...UNSTYLED_LINK, ...filterChipSx(active) }}>
            {y}
          </Box>
        )
      })}
    </Box>
  )

  if (year != null) {
    return (
      <WpblPage title={`${year} WPBL Draft`} aside={yearSwitch}>
        <PastDraftCard picks={past} loading={loading} teamById={teamById} season={season} players={players} open={open} />
      </WpblPage>
    )
  }

  const picksCard = (
    <SectionCard id={sectionAnchorId('picks')} title="Picks" action={<Typography sx={META}>{
      unread ? `${'—'} of ${TOTAL_PICKS}` : board.next ? `${made} of ${TOTAL_PICKS} · Next #${board.next.overall} ${board.next.holder}` : `${made} of ${TOTAL_PICKS}`
    }</Typography>}>
      {phone
        ? <PicksList board={board} live={live} {...cellProps} showAll={showAll} onToggle={() => setShowAll(v => !v)} />
        : <PicksGrid board={board} {...cellProps} />}
    </SectionCard>
  )

  return (
    <WpblPage title={`${ROSTER_SEASON} WPBL Draft`} aside={yearSwitch}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <OrderCard board={board} made={unread ? null : made} live={live} now={now} teamById={teamById} />

        {picksLead && picksCard}

        <SectionCard title="Rosters" titleAdornment={<InfoDot label="About the roster counts" text={[...NEEDS_NOTE, POOL_NOTE]} />}
          action={<Typography sx={META}>{ROSTER_SIZE} roster spots a team</Typography>}>
          <TeamNeeds needs={needs} loading={loading} teamById={teamById} players={players} names onOpen={open}
            pool={poolAt} onPool={g => {
              setPosition(g)
              setPoolTeam('all')   // the number pressed counts every team's players
              track(EVENTS.WPBL_PAGE_CONTROL, { page: 'draft', control: 'position', value: g })
              scrollToPart('pool')
            }} />
        </SectionCard>

        <DraftPool id={sectionAnchorId('pool')} returning={pool} added={fresh} position={position} onPosition={setPosition} team={poolTeam} onTeam={setPoolTeam} playerById={playerById} loading={loading} players={players}
          pickOf={board.pickOf} storiesOf={storiesOf} open={open} />

        {!picksLead && picksCard}
      </Box>
    </WpblPage>
  )
}

const scrollToPart = (part: string) =>
  document.getElementById(sectionAnchorId(part))?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })

/**
 * Who picks when, first on the page: the board itself is under the whole pool, and before the draft
 * its 40 cells are empty. Every word here is known before any read, so it never loads.
 */
function OrderCard({ board, made, live, now, teamById }: { board: DraftBoard; made: number | null; live: boolean; now: number; teamById: Map<string, WpblTeam> }) {
  return (
    <SectionCard title="Draft order" titleAdornment={<InfoDot label="About the draft order" text="The order is the same every round. Traded picks are marked under Picks." />}
      action={<Box component="button" type="button" onClick={() => scrollToPart('picks')} sx={JUMP}>All {TOTAL_PICKS} picks ›</Box>}>
      <Box component="ol" sx={{ ...LIST, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        {DRAFT_ORDER_2027.map((id, i) => {
          const team = teamById.get(id)
          return (
            <Box component="li" key={id} sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.5, sm: 1 }, minWidth: 0 }}>
              <Box component="span" sx={META}>{i + 1}</Box>
              {team ? <TeamBadge team={team} size={26} /> : <Box sx={{ width: chromePx(26), height: chromePx(26), flexShrink: 0 }} />}
              <Box component="span" sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{id}</Box>
            </Box>
          )
        })}
      </Box>
      <Box component="ul" sx={{ ...LIST, ...META, display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.5, mt: 1.5 }}>
        {live && <Box component="li" sx={{ color: 'text.primary', fontWeight: 800 }}>Live</Box>}
        <li>{DRAFT_ROUNDS} rounds</li>
        {live || (made ?? 0) > 0
          ? <li>{made ?? '—'} of {TOTAL_PICKS} picks made{made != null && board.next && ` · Next #${board.next.overall} ${board.next.holder}`}</li>
          : milestonesAhead(now).map(m => (
            <li key={m.label}><Box component="a" href={m.href} target="_blank" rel="noopener noreferrer" sx={DATE_LINK}>{m.label}</Box></li>
          ))}
      </Box>
      {!live && !made && !draftStarted(now) && <Box sx={{ mt: 1.5 }}><DraftStartAlert /></Box>}
    </SectionCard>
  )
}

interface CellProps {
  loading: boolean
  teamById: Map<string, WpblTeam>
  playerById: Map<string, WpblPlayer>
  posOf: Map<string, string>
  players: readonly WpblPlayer[]
  open: (href: string) => (plain: boolean) => void
}

/** Who was taken with a pick, as a name that links when the player has a page. */
function PickName({ cell, playerById, players, open, sx }: CellProps & { cell: BoardCell; sx: object }) {
  const taken = cell.taken!
  const player = taken.playerId ? playerById.get(taken.playerId) : undefined
  if (!player) return <NameText name={taken.name} component="span" sx={sx} />
  const href = wpblPlayerPath(player, players)
  return <NameText name={player.name} component="span" sx={{ ...sx, ...NAME_LINK }} linkProps={linkTo(href, open(href))} />
}

/**
 * Desktop: one column per team, one row per round. The order is the same every round, so the
 * team is the column's header and never repeated in a cell; a cell shows the team only when a
 * trade put the pick somewhere else, which is what makes a trade stand out.
 */
function PicksGrid({ board, ...props }: CellProps & { board: DraftBoard }) {
  return (
    <Box component="table" sx={TABLE}>
      <Box component="thead">
        <Box component="tr">
          <Box component="th" scope="col" sx={{ ...TH, width: '2.75rem' }}>Rd</Box>
          {DRAFT_ORDER_2027.map(id => {
            const team = props.teamById.get(id)
            return (
              <Box component="th" scope="col" key={id} sx={TH}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  {team ? <TeamBadge team={team} size={22} /> : <Box sx={{ width: chromePx(22), height: chromePx(22), flexShrink: 0 }} />}
                  <Box component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.primary' }}>{id}</Box>
                </Box>
              </Box>
            )
          })}
        </Box>
      </Box>
      <Box component="tbody">
        {Array.from({ length: DRAFT_ROUNDS }, (_, r) => (
          <Box component="tr" key={r}>
            <Box component="th" scope="row" sx={{ ...TH, ...ROUND_TH }}>{r + 1}</Box>
            {board.cells.filter(c => c.round === r + 1).map(c => (
              <GridCell key={c.overall} cell={c} next={board.next === c} {...props} />
            ))}
          </Box>
        ))}
      </Box>
    </Box>
  )
}

/** Who was taken, in the ring of the team that took them. Smaller than the cell, so a row is the
 *  height it was when the pick was open. */
function PickFace({ cell }: { cell: BoardCell }) {
  return <PlayerPortrait name={cell.taken!.name} teamId={cell.taken!.teamId} size={28} />
}

function GridCell({ cell, next, ...props }: CellProps & { cell: BoardCell; next: boolean }) {
  const dark = useDark()
  const traded = cell.holder !== cell.original
  const owner = props.teamById.get(cell.holder)
  const pos = cell.taken?.playerId ? props.posOf.get(cell.taken.playerId) : undefined
  const facts = [`#${cell.overall}`, pos, traded && `Via ${cell.original}`].filter(Boolean).join(' · ')
  return (
    <Box component="td" sx={{ ...TD, ...(next && { outline: '2px solid', outlineColor: wpblAccent(cell.holder, dark), outlineOffset: '-2px' }) }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, minHeight: CELL_H }}>
        {traded && owner && <TeamBadge team={owner} size={18} />}
        {!props.loading && cell.taken && <PickFace cell={cell} />}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          {props.loading ? <Skeleton width="70%" sx={{ fontSize: TYPE_SCALE.meta }} />
            : cell.taken ? (
              <>
                <PickName cell={cell} {...props} sx={CELL_NAME} />
                <Typography component="span" sx={{ ...MICRO, display: 'block' }}>{facts}</Typography>
              </>
            )
            // An open pick is one centered line, its number: a blank name line over it read as a
            // gap, and the cell's fixed height already keeps the row from moving when it fills.
            : <Typography component="span" sx={{ ...META, display: 'block', color: next ? 'text.primary' : 'text.secondary' }}>
                {[next && 'Next', facts].filter(Boolean).join(' · ')}
              </Typography>}
        </Box>
      </Box>
    </Box>
  )
}

/**
 * Phone: a list by pick under round headings, the way a draft tracker reads, since four team
 * columns leave a name about 70px. One round by default (the one with the next pick), the rest
 * behind a button.
 */
function PicksList({ board, live, showAll, onToggle, ...props }: CellProps & { board: DraftBoard; live: boolean; showAll: boolean; onToggle: () => void }) {
  const current = board.next?.round ?? (live ? DRAFT_ROUNDS : 1)
  // The round just finished stays until the next has a pick, or a round's last pick leaves the list
  // the moment it is made.
  const opening = current > 1 && !board.cells.some(c => c.round === current && c.taken)
  const few = opening ? [current - 1, current] : [current]
  const rounds = showAll ? Array.from({ length: DRAFT_ROUNDS }, (_, r) => r + 1) : few
  return (
    <Box>
      {rounds.map(round => (
        <Box key={round}>
          <Typography component="h3" sx={{ ...GROUP, mt: round === rounds[0] ? 0 : 1.5 }}>Round {round}</Typography>
          <Box component="ol" sx={LIST}>
            {board.cells.filter(c => c.round === round).map(c => (
              <ListRow key={c.overall} cell={c} next={board.next === c} {...props} />
            ))}
          </Box>
        </Box>
      ))}
      <ShowMoreButton expanded={showAll} onClick={onToggle} accent="var(--wpbl-accent-fg)">
        {showAll ? `${few.length > 1 ? 'Rounds' : 'Round'} ${few.join(' and ')} only` : `All ${DRAFT_ROUNDS} rounds`}
      </ShowMoreButton>
    </Box>
  )
}

function ListRow({ cell, next, ...props }: CellProps & { cell: BoardCell; next: boolean }) {
  const dark = useDark()
  const traded = cell.holder !== cell.original
  const owner = props.teamById.get(cell.holder)
  const pos = cell.taken?.playerId ? props.posOf.get(cell.taken.playerId) : undefined
  return (
    <Box component="li" sx={{
      ...LIST_ROW,
      ...(next && { boxShadow: `inset 3px 0 0 ${wpblAccent(cell.holder, dark)}` }),
    }}>
      <Box component="span" sx={{ ...META, width: '2rem', flexShrink: 0 }}>#{cell.overall}</Box>
      {owner ? <TeamBadge team={owner} size={22} /> : <Box sx={{ width: chromePx(22), height: chromePx(22), flexShrink: 0 }} />}
      {!props.loading && cell.taken && <PickFace cell={cell} />}
      <Box sx={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'baseline', gap: 0.75 }}>
        {props.loading ? <Skeleton width="50%" sx={{ fontSize: TYPE_SCALE.body }} />
          : cell.taken ? <PickName cell={cell} {...props} sx={{ ...NAME, fontSize: TYPE_SCALE.meta }} />
          : <Typography component="span" sx={{ ...META, color: next ? 'text.primary' : 'text.secondary' }}>{cell.holder}</Typography>}
        {pos && <Typography component="span" sx={META}>{pos}</Typography>}
      </Box>
      <Typography component="span" sx={{ ...MICRO, flexShrink: 0 }}>
        {[traded && `Via ${cell.original}`, next && 'Next'].filter(Boolean).join(' · ')}
      </Typography>
    </Box>
  )
}

/**
 * A finished draft, every pick in order under its round's heading. A list rather than the grid at
 * every width: twenty picks a round in a snake has no fixed column per team. Each row carries the
 * player's 2026 season, which is what keeps a draft's page worth opening after draft day, and the
 * team they played for when it was not the one that drafted them.
 */
function PastDraftCard({ picks, loading, teamById, season, players, open }: {
  picks: readonly PastPick[]; loading: boolean; teamById: Map<string, WpblTeam>; season: Season2026
  players: readonly WpblPlayer[]; open: (href: string) => (plain: boolean) => void
}) {
  const [team, setTeam] = useState('all')
  const shown = team === 'all' ? picks : picks.filter(p => p.teamId === team)
  const known = shown.filter(p => p.player || p.named).length
  return (
    <SectionCard title="Picks" action={<Typography sx={META}>{loading ? '\u00a0' : known === shown.length ? `${shown.length} picks` : `${known} of ${shown.length} recorded`}</Typography>}>
      <Box sx={{ display: 'flex', mb: 1.5 }}>
        <FilterSelect ariaLabel="Team" value={team} active={team !== 'all'} fitChoice
          options={[{ value: 'all', label: 'All teams' }, ...DRAFT_2026.order.map(t => ({ value: t, label: CLUB_CITIES[t] ?? t }))]}
          onChange={v => { setTeam(v); track(EVENTS.WPBL_PAGE_CONTROL, { page: 'draft', control: 'team', value: v }) }} />
      </Box>
      {Array.from({ length: DRAFT_2026.rounds }, (_, r) => r + 1).map(round => (
        <Box key={round}>
          <Typography component="h3" sx={{ ...GROUP, mt: round === 1 ? 0 : 1.5 }}>Round {round}</Typography>
          <Box component="ol" sx={LIST}>
            {shown.filter(p => p.round === round).map(pk => (
              <PastRow key={pk.overall} pick={pk} loading={loading} team={teamById.get(pk.teamId)} season={season} players={players} open={open} />
            ))}
          </Box>
        </Box>
      ))}
    </SectionCard>
  )
}

function PastRow({ pick, loading, team, season, players, open }: {
  pick: PastPick; loading: boolean; team: WpblTeam | undefined; season: Season2026
  players: readonly WpblPlayer[]; open: (href: string) => (plain: boolean) => void
}) {
  const p = pick.player
  const pos = p?.position ?? pick.named?.pos ?? ''
  const stat = p ? seasonLine(season.batting.get(p.id), season.pitching.get(p.id), pos) ?? 'No games'
    : pick.named ? 'No games' : null
  const playedFor = p ? club2026(p.id) : null
  const moved = playedFor && playedFor !== pick.teamId ? `Played for ${playedFor}` : null
  const href = p ? wpblPlayerPath(p, players) : null
  return (
    <Box component="li" sx={{ ...LIST_ROW, py: 0.5, alignItems: { xs: 'flex-start', sm: 'center' } }}>
      <Box component="span" sx={{ ...META, width: '2.25rem', flexShrink: 0, pt: { xs: 0.25, sm: 0 } }}>#{pick.overall}</Box>
      {team ? <TeamBadge team={team} size={22} /> : <Box sx={{ width: chromePx(22), height: chromePx(22), flexShrink: 0 }} />}
      <Box sx={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { sm: 'baseline' }, columnGap: 1.5 }}>
        <Box sx={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'baseline', gap: 0.75 }}>
          {loading ? <Skeleton width="40%" sx={{ fontSize: TYPE_SCALE.meta }} />
            : p && href ? <NameText name={p.name} component="span" sx={{ ...NAME, fontSize: TYPE_SCALE.meta, ...NAME_LINK }} linkProps={linkTo(href, open(href))} />
            : pick.named ? <NameText name={pick.named.name} component="span" sx={{ ...NAME, fontSize: TYPE_SCALE.meta }} />
            : <Typography component="span" sx={META}>—</Typography>}
          {!loading && pos && <Typography component="span" sx={META}>{pos}</Typography>}
          {!loading && moved && <Typography component="span" sx={{ ...MICRO, flexShrink: 0 }}>{moved}</Typography>}
        </Box>
        {/* ONE LINE ON A PHONE, its main side only: a two-way line ran to two there, so rows
            differed in height and the list moved as it loaded. The skeleton holds that line. */}
        {loading ? <Skeleton width="55%" sx={{ fontSize: TYPE_SCALE.meta, display: { xs: 'block', sm: 'none' } }} />
          // An unrecorded pick keeps the phone's second line empty, so its row stays the height
          // the skeleton gave it.
          : !stat ? <Typography component="span" aria-hidden sx={{ ...DETAIL, display: { xs: 'block', sm: 'none' } }}>{'\u00a0'}</Typography>
          : (
            <>
              <Typography component="span" sx={{ ...DETAIL, flexShrink: 0, display: { xs: 'none', sm: 'inline' } }}>{stat}</Typography>
              <Typography component="span" sx={{ ...DETAIL, display: { xs: 'block', sm: 'none' } }}>{stat.split('; ')[0]}</Typography>
            </>
          )}
      </Box>
    </Box>
  )
}

const JUMP = { all: 'unset', cursor: 'pointer', whiteSpace: 'nowrap', borderRadius: 0.5, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING } as const
const DATE_LINK = { color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px', borderRadius: 0.5, ...hoverOnly({ color: 'text.primary' }), ...FOCUS_RING } as const
const LIST = { listStyle: 'none', m: 0, p: 0 } as const
const GROUP = { fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', mt: 1.5, mb: 0.25 } as const
const NAME = { fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.3, minWidth: 0 } as const
const NAME_LINK = { color: 'inherit', textDecoration: 'none', ...hoverOnly({ textDecoration: 'underline' }) } as const
const META = { fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' } as const
const MICRO = { fontSize: TYPE_SCALE.micro, fontWeight: 600, color: 'text.secondary' } as const
const DETAIL = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' } as const
const TABLE = { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' } as const
const TH = { fontSize: TYPE_SCALE.micro, fontWeight: 600, color: 'text.secondary', textAlign: 'left', py: 0.75, px: 1 } as const
const ROUND_TH = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', borderTop: 1, borderColor: 'divider' } as const
const TD = { py: 0.5, px: 1, borderTop: 1, borderColor: 'divider', verticalAlign: 'middle' } as const
/** Two lines, made or not, so a row never changes height when a pick lands. */
const CELL_H = '2.4rem'
const CELL_NAME = { fontSize: TYPE_SCALE.meta, fontWeight: 700, display: 'block', lineHeight: 1.3 } as const
const LIST_ROW = { display: 'flex', alignItems: 'center', gap: 1, minHeight: '2.5rem', px: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } } as const
