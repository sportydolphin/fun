// /wpbl/draft: the 2027 WPBL Draft, its 40 picks and the players eligible for them.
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
import { SectionCard, TYPE_SCALE, TeamBadge, hoverOnly, chromePx } from './ui'
import WpblPage from './WpblPage'
import {
  fetchWpblTeams, fetchWpblAllPlayers, fetchWpblRosterMoves, fetchWpblPlayerSeasons, getCachedWpblRosterMoves,
} from './api'
import { fetchNewsFeed, type NewsStory } from './api/news'
import { wpblPlayerPath, wpblDraftYearFromPath, wpblDraftPath, WPBL_DRAFT_PAGE, WPBL_DRAFT_YEARS } from './routes'
import { NEWS_PAGE } from './news/paths'
import { NameText } from '../ui/NameText'
import { usePhoneLayout } from '../ui/ModalShell'
import { useDark } from '../ui/useDark'
import { wpblAccent } from './constants'
import { linkTo, UNSTYLED_LINK } from '../nav'
import { filterChipSx } from '../ui/filterChipBase'
import {
  DRAFT_POOL_RETURNING, DRAFT_POOL_URL, DRAFT_ORDER_2027, DRAFT_ROUNDS, club2026,
  ROSTER_SEASON, NOT_IN_POOL_2027, UNPLACED_LABELS, type PoolGroup,
} from './offseason2027'
import { draftBoard, pastDraft, poolStatLine, DRAFT_2026, type BoardCell, type DraftBoard, type PastPick } from './draftBoard'
import type { WpblPlayer, WpblRosterMove, WpblTeam } from './types'
import type { WpblBattingCounts, WpblPitchingCounts } from './stats'

const SEASON_2026 = 2026
const TOTAL_PICKS = DRAFT_ROUNDS * DRAFT_ORDER_2027.length
/** Infield is the longest group, so it gets a column to itself, as on the Rosters pool card. */
const POOL_COLUMNS: readonly (readonly PoolGroup[])[] = [['Infield'], ['Pitchers', 'Outfield']]

interface Season2026 { batting: Map<string, WpblBattingCounts>; pitching: Map<string, WpblPitchingCounts> }

export default function DraftPage({ path, onNavigate }: { path: string; onNavigate: (to: string) => void }) {
  /** A finished draft's year, or null for the draft being built (the bare path). */
  const year = wpblDraftYearFromPath(path)
  const [teams, setTeams] = useState<WpblTeam[]>([])
  const [players, setPlayers] = useState<WpblPlayer[]>([])
  const [moves, setMoves] = useState<WpblRosterMove[] | null>(() => getCachedWpblRosterMoves())
  const [season, setSeason] = useState<Season2026>({ batting: new Map(), pitching: new Map() })
  const [stories, setStories] = useState<NewsStory[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchWpblTeams(), fetchWpblAllPlayers(), fetchWpblRosterMoves(), fetchWpblPlayerSeasons(SEASON_2026)])
      .then(([t, p, m, s]) => {
        if (cancelled) return
        setTeams(t); setPlayers(p); setMoves(m)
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

  const playerById = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const added = useMemo(() => players.filter(p => p.pool), [players])
  const board = useMemo(() => draftBoard(moves ?? [], players), [moves, players])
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
  const phone = usePhoneLayout()
  // A phone shows one round until asked: all 40 picks are a full screen and more, and before the
  // draft they are 40 empty slots standing between the reader and the pool, which is the news.
  const [showAll, setShowAll] = useState(false)
  const posOf = useMemo(() => {
    const out = new Map<string, string>(DRAFT_POOL_RETURNING.map(r => [r.id, r.pos]))
    for (const p of added) if (p.position) out.set(p.id, p.position)
    return out
  }, [added])
  const cellProps = { loading, teamById, playerById, posOf, players, open }

  const prospect = (p: WpblPlayer | undefined, id: string, pos: string) => {
    if (loading || !p) return <ProspectSkeleton key={id} />
    const href = wpblPlayerPath(p, players)
    const team26 = club2026(p.id)
    const origin = p.pool ? p.pool.country : team26 ? `2026 ${team26}` : null
    const hand = p.bats || p.throws ? `${p.bats ?? '—'}/${p.throws ?? '—'}` : null
    const stat = poolStatLine(p, season.batting.get(p.id), season.pitching.get(p.id), pos)
    const pick = board.pickOf.get(p.id)
    const news = storiesOf.get(p.id) ?? []
    return (
      <Box key={id} component="li" sx={ROW}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
          <Box sx={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <NameText name={p.name} component="span" sx={{ ...NAME, ...NAME_LINK }} linkProps={linkTo(href, open(href))} />
            {pos && <Typography component="span" sx={META}>{pos}</Typography>}
          </Box>
          {pick && (
            <Typography component="span" sx={{ ...META, color: 'text.primary', flexShrink: 0 }}>
              #{(pick.round - 1) * DRAFT_ORDER_2027.length + pick.pick} {pick.teamId}
            </Typography>
          )}
        </Box>
        <Typography sx={DETAIL}>
          {[origin, hand && `B/T ${hand}`, p.age != null ? `Age ${p.age}` : null, p.pool ? 'New' : 'Returning']
            .filter(Boolean).join(' · ')}
        </Typography>
        <Typography sx={DETAIL}>{stat ?? 'No stats'}</Typography>
        {(p.pool?.source_url || news.length > 0) && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25 }}>
            {p.pool?.source_url && (
              <Box component="a" href={p.pool.source_url} target="_blank" rel="noopener noreferrer" sx={LINK}>Announcement</Box>
            )}
            {news.map(s => (
              <Box key={s.id} {...linkTo(`${NEWS_PAGE}/${s.slug}`, open(`${NEWS_PAGE}/${s.slug}`))} sx={LINK}>{s.title}</Box>
            ))}
          </Box>
        )}
      </Box>
    )
  }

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
      <WpblPage title={`${year} WPBL Draft`} maxWidth={1100} aside={yearSwitch}>
        <PastDraftCard picks={past} loading={loading} teamById={teamById} season={season} players={players} open={open} />
      </WpblPage>
    )
  }

  return (
    <WpblPage title={`${ROSTER_SEASON} WPBL Draft`} maxWidth={1100} aside={yearSwitch}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <SectionCard title="Picks" action={<Typography sx={META}>{
          board.next ? `${made} of ${TOTAL_PICKS} · Next #${board.next.overall} ${board.next.holder}` : `${made} of ${TOTAL_PICKS}`
        }</Typography>}>
          {phone
            ? <PicksList board={board} {...cellProps} showAll={showAll} onToggle={() => setShowAll(v => !v)} />
            : <PicksGrid board={board} {...cellProps} />}
        </SectionCard>

        <SectionCard title="Draft pool"
          action={<Typography sx={META}>{DRAFT_POOL_RETURNING.length} returning{added.length ? ` · ${added.length} new` : ''}</Typography>}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 3 }}>
            {POOL_COLUMNS.map((groups, c) => (
              <Box key={c}>
                {groups.map(group => (
                  <Box key={group}>
                    <Typography component="h3" sx={GROUP}>{group}</Typography>
                    <Box component="ul" sx={LIST}>
                      {DRAFT_POOL_RETURNING.filter(r => r.group === group).map(r => prospect(playerById.get(r.id), r.id, r.pos))}
                    </Box>
                  </Box>
                ))}
                {/* The two 2026 players no team kept and the league's post left out, with its
                    reasons: a reader looking for them would otherwise find no line at all. Moved
                    here with the pool from Rosters. Pinned, so the skeleton holds their rows too. */}
                {c === POOL_COLUMNS.length - 1 && (
                  <>
                    <Typography component="h3" sx={GROUP}>{UNPLACED_LABELS['not-in-pool']}</Typography>
                    <Box component="ul" sx={LIST}>
                      {Object.entries(NOT_IN_POOL_2027).map(([id, reason]) => {
                        const p = playerById.get(id)
                        if (loading || !p) return <ProspectSkeleton key={id} />
                        const href = wpblPlayerPath(p, players)
                        return (
                          <Box key={id} component="li" sx={ROW}>
                            <NameText name={p.name} component="span" sx={{ ...NAME, ...NAME_LINK }} linkProps={linkTo(href, open(href))} />
                            <Typography sx={DETAIL}>{[club2026(id) && `2026 ${club2026(id)}`, reason].filter(Boolean).join(' · ')}</Typography>
                          </Box>
                        )
                      })}
                    </Box>
                  </>
                )}
                {c === POOL_COLUMNS.length - 1 && added.length > 0 && (
                  <>
                    <Typography component="h3" sx={GROUP}>New</Typography>
                    <Box component="ul" sx={LIST}>
                      {added.map(p => prospect(p, p.id, p.position ?? ''))}
                    </Box>
                  </>
                )}
              </Box>
            ))}
          </Box>
          <Box component="a" href={DRAFT_POOL_URL} target="_blank" rel="noopener noreferrer" sx={{ ...LINK, display: 'inline-block', mt: 1.5 }}>
            2027 Draft Pool: Returning Players
          </Box>
        </SectionCard>
      </Box>
    </WpblPage>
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
function PicksList({ board, showAll, onToggle, ...props }: CellProps & { board: DraftBoard; showAll: boolean; onToggle: () => void }) {
  const current = board.next?.round ?? 1
  const rounds = showAll ? Array.from({ length: DRAFT_ROUNDS }, (_, r) => r + 1) : [current]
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
        {showAll ? `Round ${current} only` : `All ${DRAFT_ROUNDS} rounds`}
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
  const known = picks.filter(p => p.player || p.named).length
  return (
    <SectionCard title="Picks" action={<Typography sx={META}>{loading ? '\u00a0' : known === picks.length ? `${picks.length} picks` : `${known} of ${picks.length} recorded`}</Typography>}>
      {Array.from({ length: DRAFT_2026.rounds }, (_, r) => r + 1).map(round => (
        <Box key={round}>
          <Typography component="h3" sx={{ ...GROUP, mt: round === 1 ? 0 : 1.5 }}>Round {round}</Typography>
          <Box component="ol" sx={LIST}>
            {picks.filter(p => p.round === round).map(pk => (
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
  const stat = p ? poolStatLine(p, season.batting.get(p.id), season.pitching.get(p.id), pos)?.replace(/^2026: /, '') ?? 'No games'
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

function ProspectSkeleton() {
  return (
    <Box component="li" sx={ROW} aria-hidden>
      <Skeleton width="45%" sx={{ fontSize: TYPE_SCALE.body }} />
      <Skeleton width="60%" sx={{ fontSize: TYPE_SCALE.meta }} />
      <Skeleton width="75%" sx={{ fontSize: TYPE_SCALE.meta }} />
    </Box>
  )
}

const ROW = { py: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 }, display: 'flex', flexDirection: 'column', gap: 0.25 } as const
const LIST = { listStyle: 'none', m: 0, p: 0 } as const
const GROUP = { fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', mt: 1.5, mb: 0.25 } as const
const NAME = { fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.3, minWidth: 0 } as const
const NAME_LINK = { color: 'inherit', textDecoration: 'none', ...hoverOnly({ textDecoration: 'underline' }) } as const
const META = { fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' } as const
const MICRO = { fontSize: TYPE_SCALE.micro, fontWeight: 600, color: 'text.secondary' } as const
const DETAIL = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' } as const
const LINK = { fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.primary', textDecoration: 'underline', textUnderlineOffset: '2px' } as const
const TABLE = { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' } as const
const TH = { fontSize: TYPE_SCALE.micro, fontWeight: 600, color: 'text.secondary', textAlign: 'left', py: 0.75, px: 1 } as const
const ROUND_TH = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', borderTop: 1, borderColor: 'divider' } as const
const TD = { py: 0.5, px: 1, borderTop: 1, borderColor: 'divider', verticalAlign: 'middle' } as const
/** Two lines, made or not, so a row never changes height when a pick lands. */
const CELL_H = '2.4rem'
const CELL_NAME = { fontSize: TYPE_SCALE.meta, fontWeight: 700, display: 'block', lineHeight: 1.3 } as const
const LIST_ROW = { display: 'flex', alignItems: 'center', gap: 1, minHeight: '2.5rem', px: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } } as const
