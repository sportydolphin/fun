import { useEffect, useMemo, useState } from 'react'
import { Box } from '@mui/material'
import { SectionCard, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { track, EVENTS } from '../../lib/analytics'
import { useWpblPlayerLink } from '../LinkContext'
import { useWpblRosterMoves } from '../useRosterMoves'
import { moveLabel, pickLabel, CLUB_CITIES, ROSTER_SEASON, type Transaction } from '../offseason2027'
import { TransactionRow, ROWS } from '../home/TransactionsCard'
import { fetchNewsFeed, type NewsStory } from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { buildFeed, filterFeed, NO_FILTER, type FeedItem } from './feed'
import { NEWS_PAGE } from './paths'
import { NEWS_NAME, TestersOnlyChip, storyPath, storyTeam, transactionSummary } from './ui'
import { parseYouTube } from './youtube'

// Home's WPBL NOW card, in the transactions card's place for testers while the desk is a preview
// (docs/NEWS_DESK.md). The same rows, the same ROWS, the same row heights: TransactionRow is
// shared, so swapping one card for the other moves nothing on the page, loaded or not. A story is
// one row (its headline, then the byline); a move is the transactions card's rows exactly.

/** A timestamp's calendar day where the reader is, as TransactionRow's date column wants it. */
const localDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA')

type Row =
  | { key: string; date: string | null; joined: boolean; story: NewsStory; moves: Transaction[] }
  | { key: string; date: string | null; joined: boolean; item: Extract<FeedItem, { type: 'move' }>; leg: number }

/** The newest items that fit in ROWS whole: a trade is never cut in half at the bottom. */
function rowsOf(items: FeedItem[]): Row[] {
  const out: Row[] = []
  for (const item of items) {
    if (item.type === 'story') {
      if (out.length + 1 > ROWS) break
      out.push({ key: item.key, date: localDay(item.at), joined: false, story: item.story, moves: item.moves })
      continue
    }
    // Home is handed no draft pool days (its rows are one move each), so only moves reach here.
    if (item.type !== 'move') continue
    const legs = item.transaction.legs
    if (out.length + legs.length > ROWS) break
    legs.forEach((_, i) => out.push({ key: `${item.key}:${i}`, date: i === 0 ? item.at : null, joined: i > 0, item, leg: i }))
  }
  return out
}

/** A story's second line: what it is about, which says more in one row than the byline does. The
 *  byline is the fallback, for a story about no move. */
function homeSub(s: NewsStory, moves: Transaction[], players: WpblPlayer[]): string {
  const about = moves[0] ? transactionSummary(moves[0], players) : s.author ? `By ${s.author.display_name}` : 'Story'
  return parseYouTube(s.cover_url) ? `Video · ${about}` : about
}

export function NewsHomeCard({ teams, players, onOpenPlayer }: {
  teams: Map<string, WpblTeam>; players: WpblPlayer[]; onOpenPlayer: (p: WpblPlayer) => void
}) {
  const moves = useWpblRosterMoves()
  const [stories, setStories] = useState<NewsStory[] | null>(null)
  useEffect(() => {
    let live = true
    fetchNewsFeed().then(s => { if (live) setStories(s) }).catch(() => { if (live) setStories([]) })
    return () => { live = false }
  }, [])
  const playerLink = useWpblPlayerLink()
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const teamList = useMemo(() => [...teams.values()], [teams])
  // Filtered as the page's All is, so a move with a story is the story's one row, not two.
  const rows = stories && moves ? rowsOf(filterFeed(buildFeed(stories, moves), NO_FILTER)) : null

  return (
    <SectionCard title={NEWS_NAME} titleAdornment={<TestersOnlyChip />} action={
      <Box {...linkTo(NEWS_PAGE, () => track(EVENTS.WPBL_HOME_CARD_LINK, { card: 'news', target: 'all' }))} sx={{
        ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)',
        ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
      }}>
        All news ›
      </Box>
    }>
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {Array.from({ length: ROWS }, (_, i) => {
          if (rows == null) return <TransactionRow key={i} />
          const row = rows[i]
          if (!row) return <TransactionRow key={i} hidden={!(i === 0 && rows.length === 0)} empty={i === 0} />
          if ('story' in row) {
            const s = row.story
            return <TransactionRow key={row.key} slot={row} team={storyTeam(s, teamList)} title={s.title}
              sub={homeSub(s, row.moves, players)}
              link={linkTo(storyPath(s.slug), () => track(EVENTS.WPBL_HOME_CARD_LINK, { card: 'news', target: 'story' }))} />
          }
          const leg = row.item.transaction.legs[row.leg]
          if (leg.kind === 'pick') {
            return <TransactionRow key={row.key} slot={row} team={teams.get(leg.to)} titleBadge={teams.get(leg.from)}
              title={`${ROSTER_SEASON} ${pickLabel(leg.round)}`} sub={`Traded from ${CLUB_CITIES[leg.from] ?? leg.from}`} />
          }
          const m = leg.move
          const p = m.player_id ? byId.get(m.player_id) : undefined
          const link = p ? playerLink(p, (pl: WpblPlayer) => {
            track(EVENTS.WPBL_HOME_PLAYER_OPEN, { card: 'news', playerId: pl.id })
            onOpenPlayer(pl)
          }) : null
          return <TransactionRow key={row.key} slot={row} team={teams.get(m.team_id)}
            name={p?.name ?? m.player_name ?? ''} sub={moveLabel(m)} link={link} />
        })}
      </Box>
    </SectionCard>
  )
}
