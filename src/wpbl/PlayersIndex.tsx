// /wpbl/players: every player who has APPEARED in a game, grouped by team, each one a real link.
//
// ONLY PLAYERS WHO PLAYED. A roster carries people who never got into a game (49 of the league's
// 118 have no box-score line between them), and a directory of names that never played is noise a
// reader has to wade through. So this filters to anyone with at least one batting or pitching line.
// A box-score line's `player_id` is the internal player id (it is what aggregateBatting keys on),
// so "appeared" is simply: their id shows up in the season's lines.
//
// THE FULL-ROSTER CRAWL PATH STILL EXISTS, on /wpbl/league, which lists all 118 players as real
// anchors (see LeaguePage). So dropping the non-appearing players here orphans nobody: their page
// keeps its inbound link there and its sitemap entry. What this page is, then, is the who-played
// roster; the league page is the everyone-signed one.
//
// The names shown are still real <a> elements, present in the DOM on first paint (Team sort,
// nothing typed): the search box and the Name/Number sorts only reorder or hide anchors that first
// render already held, so a crawler, which does not type or click, is served the grouped roster.
import { FilterSelect } from '../ui/FilterChip'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Typography, Skeleton, Collapse } from '@mui/material'
import { ExpandMore } from '@mui/icons-material'
import { fetchWpblTeams, fetchWpblAllPlayers, fetchWpblAllLines, fetchWpblSchedule } from './api'
import { buildPositionIndex, displayPositionFromIndex, type PrimaryPosition } from './positions'
import { currentSeason, inSeason } from './season'
import { wpblFullName } from './constants'
import { TeamBadge, PlayerPortrait, CARD_SX, TAPPABLE, FOCUS_RING, hoverOnly, chromePx, TextGhost } from './ui'
import { wpblPlayerPath, WPBL_COMPARE_BASE } from './routes'
import WpblPage from './WpblPage'
import type { WpblTeam, WpblPlayer } from './types'
import { track, trackImpression, EVENTS } from '../lib/analytics'
import { typePx } from '../ui/scale'
import { TYPE_SCALE } from '../ui/card'
import { isModified } from '../nav'

type SortKey = 'club' | 'name' | 'number'

/** Jersey number as a sortable value; anyone without one sorts to the end. */
function jerseyNum(p: WpblPlayer): number {
  const n = parseInt(p.jersey_number ?? '', 10)
  return Number.isNaN(n) ? Number.POSITIVE_INFINITY : n
}

export default function WpblPlayersIndex({ onNavigate }: { onNavigate: (to: string) => void }) {
  const [teams, setTeams] = useState<WpblTeam[]>([])
  // The FULL roster, kept whole for one reason: wpblPlayerPath needs the whole league to decide a
  // slug is unambiguous (see routes.ts), so a path built from a filtered list could mint a URL that
  // names the wrong player. Display is the appeared subset below; slugs are always league-wide.
  const [players, setPlayers] = useState<WpblPlayer[]>([])
  // The ids that show up in a box-score line: who actually played. A line's player_id is the
  // internal id, so this is a direct set membership against player.id.
  const [appearedIds, setAppearedIds] = useState<Set<string>>(new Set())
  const [positions, setPositions] = useState<Map<string, PrimaryPosition>>(new Map())
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('club')
  // Which team groups the reader has collapsed, keyed by team id ('unassigned' for the loose
  // group). Default empty, so every group opens expanded: the roster is in the DOM on first
  // paint exactly as the crawl path this page exists for depends on. Only meaningful in Team sort.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const toggle = (key: string) => {
    track(EVENTS.WPBL_PAGE_CONTROL, { page: 'players', control: 'collapse', value: key })
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }

  useEffect(() => {
    let cancelled = false
    // Lines are gated in with teams and players (not fetched after) so the page never paints the
    // full roster for a beat and then drops the non-appearing half: it opens on the filtered list.
    Promise.all([fetchWpblTeams(), fetchWpblAllPlayers(), fetchWpblAllLines(), fetchWpblSchedule()])
      .then(([t, p, lines, games]) => {
        if (cancelled) return
        setTeams(t); setPlayers(p)
        setAppearedIds(new Set([...lines.batting, ...lines.pitching].map(l => l.player_id)))
        // The position each player has been PLAYING, the same label the team page, Compare and the
        // player page print (positions.ts). Until Oct 21, 2026 this page alone printed the roster's
        // filing, so Lexi Hastings was LF here and CF one tap away. Cut to the current season
        // against the whole schedule, or a second year would blend two seasons of starts.
        const year = currentSeason(games)
        setPositions(year == null ? new Map() : buildPositionIndex(inSeason(lines.batting, games, year), games))
      })
      .catch(() => { /* the empty state below is the whole error path */ })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const positionOf = useCallback((p: WpblPlayer) => displayPositionFromIndex(p, positions).label, [positions])

  // Only players who appeared. `players` stays the whole league for slug building; this is the
  // display set everything below (groups, search, the count) is drawn from.
  const appeared = useMemo(() => players.filter(p => appearedIds.has(p.id)), [players, appearedIds])

  // Filter first, on every mode. Name is the point; position and jersey number ride along so
  // "SS" or "24" find who you mean without a second control.
  const q = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!q) return appeared
    return appeared.filter(p =>
      p.name.toLowerCase().includes(q)
      || (positionOf(p)?.toLowerCase().includes(q) ?? false)
      || (p.jersey_number?.toLowerCase().includes(q) ?? false),
    )
  }, [appeared, q, positionOf])

  // Grouped by team, alphabetical within it. Free agents and anyone the feed has not assigned a
  // team land in a trailing group rather than being dropped: a player with no page is exactly the
  // problem this file is solving. Built from the filtered set, so a search narrows each group and
  // drops the ones it empties.
  const groups = useMemo(() => {
    const byTeam = new Map<string, WpblPlayer[]>()
    for (const p of filtered) {
      const key = p.team_id ?? ''
      const list = byTeam.get(key) ?? []
      list.push(p)
      byTeam.set(key, list)
    }
    const ordered = teams
      .slice()
      .sort((a, b) => wpblFullName(a).localeCompare(wpblFullName(b)))
      .map(t => ({ team: t, roster: (byTeam.get(t.id) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)) }))
      .filter(g => g.roster.length > 0)
    const loose = (byTeam.get('') ?? []).slice().sort((a, b) => a.name.localeCompare(b.name))
    return loose.length ? [...ordered, { team: null, roster: loose }] : ordered
  }, [teams, filtered])

  // The flat list for Name / Number sort: one grid, no team headings, the team still readable off
  // each portrait's ring. Name is the tiebreak on Number so a team's un-numbered players stay in a
  // stable, readable order rather than whatever the fetch happened to return.
  const flat = useMemo(() => {
    const arr = filtered.slice()
    if (sort === 'number') arr.sort((a, b) => jerseyNum(a) - jerseyNum(b) || a.name.localeCompare(b.name))
    else arr.sort((a, b) => a.name.localeCompare(b.name))
    return arr
  }, [filtered, sort])

  // One cell: portrait, name (the anchor and its own crawl text), then jersey and position. In the
  // flat sorts the team abbreviation rides along too, since there is no team heading above to say it.
  // A FUNCTION CALLED FOR ITS ELEMENT, NOT A COMPONENT: declared in the render, a component is a new
  // type every render, so opening a player (which re-renders this page under the overlay) remounted
  // every cell and the link that opened it was gone when the overlay closed, taking focus with it.
  const playerCell = (p: WpblPlayer, showTeam?: boolean) => {
    const href = wpblPlayerPath(p, players)  // `players`, not a club roster: uniqueness is a league fact
    const team = p.team_id ? teamById.get(p.team_id) : undefined
    return (
      <Box
        key={p.id}
        component="a"
        href={href}
        onClick={e => {
          track(EVENTS.WPBL_PAGE_OPEN, { page: 'players', section: query ? 'search' : sort, kind: 'player' })
          if (!isModified(e)) { e.preventDefault(); onNavigate(href) }
        }}
        sx={{ ...CELL, textDecoration: 'none', color: 'text.primary', ...TAPPABLE }}
      >
        <PlayerPortrait name={p.name} teamId={p.team_id} size={38} />
        <Box sx={CELL_TEXT}>
          <Box component="span" sx={{ ...CELL_NAME, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {p.name}
          </Box>
          <Box sx={{ ...CELL_META, display: 'flex', alignItems: 'center', gap: 0.75, color: 'text.disabled' }}>
            {p.jersey_number && <Box component="span">#{p.jersey_number}</Box>}
            {positionOf(p) && <Box component="span">{positionOf(p)}</Box>}
            {showTeam && team && <Box component="span" sx={{ textTransform: 'uppercase', letterSpacing: typePx(0.3) }}>{team.abbr}</Box>}
          </Box>
        </Box>
      </Box>
    )
  }

  const GRID = {
    display: 'grid',
    gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr' },
    gap: 0.5,
    ...CARD_SX, p: 1,
    bgcolor: 'background.paper',
  } as const

  const shown = filtered.length

  return (
    <WpblPage
      title="WPBL Players"
      standfirst={<>{loading ? <TextGhost hidden>{LIKELY_APPEARED}</TextGhost> : appeared.length} players</>}
    >
      {/* THE ONE LINK ON THE SECTION TO THE COMPARISON PAGES, alongside the chip on a player's
          own card. They are deliberately out of the sitemap (see WPBL_COMPARE_BASE), so being
          linked is the whole of how they are found, and this is the page a crawler already
          reaches: it is the roster hub and it is linked from the footer. */}
      <Box
        component="a"
        href={WPBL_COMPARE_BASE}
        onClick={e => {
          track(EVENTS.WPBL_COMPARE_OPENED, { from: 'players', pair: false })
          if (!isModified(e)) { e.preventDefault(); onNavigate(WPBL_COMPARE_BASE) }
        }}
        sx={{
          display: 'inline-block', mb: 2.5, fontSize: TYPE_SCALE.body, fontWeight: 700,
          color: 'primary.main', textDecoration: 'none',
          ...hoverOnly({ textDecoration: 'underline' }),
        }}
      >Compare players ›</Box>

      {/* Search + sort. The input filters every mode; the pills reorder the results (Team keeps the
          grouped view, Name and Number flatten to one list). Both are pure reader convenience: the
          first render below is the grouped roster with every name already an anchor. */}
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { sm: 'center' }, gap: 1.5, mb: 2.5 }}>
        <Box
          component="input"
          value={query}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            setQuery(e.target.value)
            // Once per load: every keystroke is a change, and "did anyone search" is the question.
            // What they then opened is on wpbl_page_open, section 'search'.
            if (e.target.value) trackImpression(EVENTS.WPBL_PAGE_CONTROL, { page: 'players', control: 'search' }, 'players|search')
          }}
          type="search"
          placeholder="Search players, positions…"
          aria-label="Search players"
          sx={{
            flex: 1, minWidth: 0, font: 'inherit', fontSize: TYPE_SCALE.title,
            color: 'text.primary', bgcolor: 'background.paper',
            border: '1px solid', borderColor: 'outline', borderRadius: 999,
            px: 1.75, py: 0.9, outline: 'none',
            '&::placeholder': { color: 'text.disabled' },
            '&:focus': { borderColor: 'text.secondary' },
            ...FOCUS_RING,
          }}
        />
        <Box sx={{ flexShrink: 0 }}>
          <FilterSelect ariaLabel="Sort by" value={sort} active={false} fitChoice
            onChange={v => { setSort(v as SortKey); track(EVENTS.WPBL_PAGE_CONTROL, { page: 'players', control: 'sort', value: v }) }}
            options={[
              { value: 'club', label: 'Team', shown: 'Sort: Team' },
              { value: 'name', label: 'Name', shown: 'Sort: Name' },
              { value: 'number', label: 'Number', shown: 'Sort: Number' },
            ]} />
        </Box>
      </Box>

      {!loading && appeared.length === 0 && (
        <Typography sx={{ color: 'text.secondary' }}>
          The roster loads here once games have been played.
        </Typography>
      )}

      {appeared.length > 0 && shown === 0 && (
        <Typography sx={{ color: 'text.secondary', py: 2 }}>
          No players match &ldquo;{query.trim()}&rdquo;.
        </Typography>
      )}

      {/* LOADING IS THE TEAM SORT DRAWN EMPTY, the view first paint always lands on. It was a
          centered spinner, which left the footer 300px down the screen and then threw it 500px to
          14,000px when the roster arrived. Four teams of an even share of the roster each. */}
      {loading && Array.from({ length: 4 }, (_, i) => (
        <Box key={i} aria-hidden sx={{ mb: 4 }}>
          <Box sx={{ ...GROUP_HEAD, cursor: 'default' }}>
            <Skeleton variant="circular" width={chromePx(26)} height={chromePx(26)} sx={{ flexShrink: 0 }} />
            <Typography sx={GROUP_TITLE}><Skeleton width="9rem" /></Typography>
            <ExpandMore sx={{ ml: 'auto', color: 'text.disabled' }} />
          </Box>
          <Box sx={GRID}>
            {Array.from({ length: Math.ceil(LIKELY_APPEARED / 4) }, (_, j) => <PlayerCellSkeleton key={j} />)}
          </Box>
        </Box>
      ))}

      {/* Team sort: grouped, collapsible, one card per team, the crawl-path default. */}
      {sort === 'club' && groups.map(({ team, roster }) => {
        const key = team?.id ?? 'unassigned'
        const isCollapsed = collapsed.has(key)
        return (
        <Box key={key} sx={{ mb: 4 }}>
          {/* The whole header is the toggle. A real <button> so it is keyboard- and
              screen-reader-operable; the <h2> stays inside it, unchanged, so the heading
              outline the crawl path wants is intact. */}
          <Box
            component="button"
            type="button"
            onClick={() => toggle(key)}
            aria-expanded={!isCollapsed}
            aria-controls={`roster-${key}`}
            sx={{ ...GROUP_HEAD, ...hoverOnly({ color: 'text.primary' }) }}
          >
            {team && <TeamBadge team={team} size={26} />}
            <Typography component="h2" sx={GROUP_TITLE}>
              {team ? wpblFullName(team) : 'Unassigned'}
            </Typography>
            <Typography sx={{ color: 'text.disabled', fontSize: TYPE_SCALE.body }}>
              {roster.length}
            </Typography>
            <ExpandMore sx={{
              ml: 'auto', color: 'text.disabled',
              transform: isCollapsed ? 'rotate(-90deg)' : 'none',
              transition: 'transform 0.2s',
            }} />
          </Box>
          <Collapse in={!isCollapsed} id={`roster-${key}`}>
            <Box sx={GRID}>
              {roster.map(p => playerCell(p))}
            </Box>
          </Collapse>
        </Box>
        )
      })}

      {/* Name / Number sort: one flat grid, team read off each portrait's ring plus the abbr. */}
      {sort !== 'club' && shown > 0 && (
        <Box sx={GRID}>
          {flat.map(p => playerCell(p, true))}
        </Box>
      )}
    </WpblPage>
  )
}

// One definition each for the loaded rows and their skeletons, so the two cannot drift apart.
const CELL = { display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.75, borderRadius: 1.5 } as const
const CELL_TEXT = { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.1 } as const
const CELL_NAME = { fontSize: TYPE_SCALE.title, fontWeight: 700, lineHeight: 1.2 } as const
const CELL_META = { fontSize: TYPE_SCALE.meta, fontWeight: 600 } as const
const GROUP_HEAD = {
  width: '100%', border: 0, background: 'none', p: 0, m: 0, mb: 1.5,
  display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', textAlign: 'left',
  color: 'text.primary', font: 'inherit',
} as const
const GROUP_TITLE = { fontSize: TYPE_SCALE.heading, fontWeight: 700 } as const

/** Who has appeared in a game, roughly (69 of 118 at the end of 2026): what the skeleton reserves
 *  until the real count lands, so the standfirst wraps where it will and the roster grids are
 *  about the height they will be. */
const LIKELY_APPEARED = 69

function PlayerCellSkeleton() {
  return (
    <Box sx={CELL}>
      <Skeleton variant="circular" width={chromePx(38)} height={chromePx(38)} sx={{ flexShrink: 0 }} />
      <Box sx={{ ...CELL_TEXT, flex: 1 }}>
        <Box sx={CELL_NAME}><Skeleton width="70%" /></Box>
        <Box sx={CELL_META}><Skeleton width="40%" /></Box>
      </Box>
    </Box>
  )
}

/** Let the browser handle cmd/ctrl/shift/middle clicks so open-in-new-tab still works. */
