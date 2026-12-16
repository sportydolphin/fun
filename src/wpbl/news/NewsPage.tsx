import { useEffect, useMemo, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import WpblPage from '../WpblPage'
import { ChipRow, FilterChip } from '../../ui/FilterChip'
import { NameText } from '../../ui/NameText'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { track, EVENTS } from '../../lib/analytics'
import { wpblPlayerPath, wpblTeamPath } from '../routes'
import { useWpblRosterMoves } from '../useRosterMoves'
import { moveLabel, pickLabel, CLUB_CITIES, ROSTER_SEASON, transactions, type Transaction } from '../offseason2027'
import { fetchNewsFeed, fetchNewsStory, fetchNewsTopics, type NewsStory, type NewsTopic } from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { useNewsAccess } from './access'
import { buildFeed, filterFeed, filterFromSearch, searchFromFilter, type FeedFilter, type FeedItem } from './feed'
import { NewsBody } from './markdown'
import { NEWS_DESK_PAGE, NEWS_PAGE } from './paths'
import { sourceLabel, sourceSite, storySources, transactionSource } from './sources'
import { NEWS_NAME, PreviewBanner, StoryRow, newsDay, storyPath, useMentionRenderer, useNewsRoster } from './ui'

// /wpbl/news: WPBL NOW (docs/NEWS_DESK.md). Stories and roster moves in one feed, filtered by team,
// player, topic and kind, the filter kept in the address so a filtered view can be shared; and one
// story at `?story=<slug>` (paths.ts says why a query and not a path, for now).
//
// TESTER PREVIEW. A reader outside the preview gets a plain "not available": the gate here is
// cosmetic, and the database returns them no stories anyway (api/news.ts).

/** The address's query, kept current through in-app navigation and Back. */
function useLocationSearch(): string {
  const [search, setSearch] = useState(() => (typeof window === 'undefined' ? '' : window.location.search))
  useEffect(() => {
    const read = () => setSearch(window.location.search)
    window.addEventListener('popstate', read)
    return () => window.removeEventListener('popstate', read)
  }, [])
  return search
}

/** A filter change replaces the entry rather than pushing one: Back leaves the page, it does not
 *  step back through every chip tapped. */
function setFilter(f: FeedFilter) {
  window.history.replaceState(window.history.state, '', `${NEWS_PAGE}${searchFromFilter(f)}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export default function NewsPage() {
  const access = useNewsAccess()
  const search = useLocationSearch()
  const story = new URLSearchParams(search).get('story')
  if (!access.read) {
    return (
      <WpblPage title={NEWS_NAME}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Not available.</Typography>
      </WpblPage>
    )
  }
  return story
    ? <StoryView slug={story} canWrite={access.write} />
    : <FeedView filter={filterFromSearch(search)} canWrite={access.write} />
}

function DeskLink() {
  return (
    <Box {...linkTo(NEWS_DESK_PAGE)} sx={{
      ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)',
      ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
    }}>
      Desk ›
    </Box>
  )
}

const SKELETON_ROWS = 6

function FeedView({ filter, canWrite }: { filter: FeedFilter; canWrite: boolean }) {
  const [stories, setStories] = useState<NewsStory[] | null>(null)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const moves = useWpblRosterMoves()
  const { players, teams } = useNewsRoster()
  useEffect(() => {
    let live = true
    fetchNewsFeed().then(s => { if (live) setStories(s) }).catch(() => { if (live) setStories([]) })
    fetchNewsTopics().then(t => { if (live) setTopics(t) }).catch(() => { /* no topic chips */ })
    return () => { live = false }
  }, [])

  const all = useMemo(() => (stories && moves ? buildFeed(stories, moves) : null), [stories, moves])
  const shown = useMemo(() => (all ? filterFeed(all, filter) : null), [all, filter])
  const pick = (control: string, value: string | null, next: FeedFilter) => {
    setFilter(next)
    track(EVENTS.WPBL_PAGE_CONTROL, { page: 'news', control, value: value ?? 'all' })
  }
  const player = filter.player ? players?.find(p => p.id === filter.player) : undefined

  return (
    <WpblPage title={NEWS_NAME} aside={canWrite ? <DeskLink /> : undefined}>
      <PreviewBanner />
      <ChipRow mb={1}>
        {(['all', 'stories', 'moves'] as const).map(k => (
          <FilterChip key={k} active={filter.kind === k} onClick={() => pick('kind', k, { ...filter, kind: k })}>
            {k === 'all' ? 'All' : k === 'stories' ? 'Stories' : 'Roster moves'}
          </FilterChip>
        ))}
      </ChipRow>
      <ChipRow mb={1}>
        <FilterChip active={!filter.team} onClick={() => pick('team', null, { ...filter, team: null })}>All teams</FilterChip>
        {teams.map(t => (
          <FilterChip key={t.id} active={filter.team === t.id} onClick={() => pick('team', t.id, { ...filter, team: filter.team === t.id ? null : t.id })}>
            {t.name}
          </FilterChip>
        ))}
      </ChipRow>
      {topics.length > 0 && (
        <ChipRow mb={1}>
          {topics.map(t => (
            <FilterChip key={t.slug} active={filter.topic === t.slug}
              onClick={() => pick('topic', t.slug, { ...filter, topic: filter.topic === t.slug ? null : t.slug })}>
              {t.label}
            </FilterChip>
          ))}
        </ChipRow>
      )}
      {filter.player && (
        <ChipRow mb={1}>
          <FilterChip active onClick={() => pick('player', null, { ...filter, player: null })}>
            {player?.name ?? 'Player'} ×
          </FilterChip>
        </ChipRow>
      )}
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, mt: 1.5 }}>
        {shown == null
          ? Array.from({ length: SKELETON_ROWS }, (_, i) => <SkeletonRow key={i} />)
          : shown.length === 0
            ? <Box component="li" sx={{ py: 2, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No news</Box>
            : shown.map(item => <FeedRow key={item.key} item={item} players={players} teams={teams} />)}
      </Box>
    </WpblPage>
  )
}

function SkeletonRow() {
  return (
    <Box component="li" sx={{ display: 'flex', gap: 1.25, py: 1.25, borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
      <Skeleton variant="circular" width="1.75rem" height="1.75rem" sx={{ flexShrink: 0 }} />
      <Box sx={{ flex: 1 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.title, lineHeight: 1.3 }}><Skeleton width="70%" /></Typography>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, mt: 0.5 }}><Skeleton width="30%" /></Typography>
      </Box>
    </Box>
  )
}

function FeedRow({ item, players, teams }: { item: FeedItem; players: WpblPlayer[] | null; teams: WpblTeam[] }) {
  if (item.type === 'story') return <StoryRow story={item.story} teams={teams} />
  return (
    <Box component="li" sx={{ borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 }, py: 1 }}>
      <TransactionLines t={item.transaction} players={players} teams={teams} />
      {item.writeups.map(s => (
        <Box key={s.id} {...linkTo(storyPath(s.slug))} sx={{
          ...UNSTYLED_LINK, display: 'block', ml: '4.75rem', mt: 0.5, fontSize: TYPE_SCALE.body, fontWeight: 800,
          color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
        }}>
          {s.title} ›
        </Box>
      ))}
    </Box>
  )
}

/** A move or a trade, one line per thing that changed hands, as Home's card draws it. */
function TransactionLines({ t, players, teams }: { t: Transaction; players: WpblPlayer[] | null; teams: WpblTeam[] }) {
  const byId = new Map((players ?? []).map(p => [p.id, p]))
  const teamById = new Map(teams.map(x => [x.id, x]))
  // The day links to the post that announced the move, as on Rosters. Not every move was announced
  // anywhere we can link (sources.ts), so a move without one keeps a plain day.
  const source = transactionSource(t)
  return (
    <>
      {t.legs.map((leg, i) => {
        const team = teamById.get(leg.kind === 'pick' ? leg.to : leg.move.team_id)
        const p = leg.kind === 'player' && leg.move.player_id ? byId.get(leg.move.player_id) : undefined
        const name = leg.kind === 'pick' ? `${ROSTER_SEASON} ${pickLabel(leg.round)}` : p?.name ?? leg.move.player_name ?? ''
        const sub = leg.kind === 'pick' ? `Traded from ${CLUB_CITIES[leg.from] ?? leg.from}` : moveLabel(leg.move)
        return (
          <Box key={leg.move.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.375, minWidth: 0 }}>
            <Typography sx={{ width: '3.25rem', flexShrink: 0, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
              {i > 0 ? <span aria-hidden>⇄</span> : source
                ? <Box component="a" href={source} target="_blank" rel="noopener noreferrer"
                  aria-label={`${newsDay(t.announced_on)}, announced on ${sourceSite(source)}`}
                  sx={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '0.15em', ...FOCUS_RING }}>
                  {newsDay(t.announced_on)}
                </Box>
                : newsDay(t.announced_on)}
            </Typography>
            {team ? <TeamBadge team={team} size={22} /> : <Box sx={{ width: '1.375rem', flexShrink: 0 }} />}
            <Box sx={{ minWidth: 0, flex: 1 }}>
              {p && players
                ? <NameText name={name} linkProps={linkTo(wpblPlayerPath(p, players))}
                  sx={{ ...UNSTYLED_LINK, fontSize: TYPE_SCALE.body, fontWeight: 700, ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }} />
                : <NameText name={name} sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }} />}
              <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{sub}</Typography>
            </Box>
          </Box>
        )
      })}
    </>
  )
}

const STATUS_LABEL: Record<NewsStory['status'], string> = { draft: 'Draft', review: 'In review', published: 'Published' }

function StoryView({ slug, canWrite }: { slug: string; canWrite: boolean }) {
  const [story, setStory] = useState<NewsStory | null | undefined>(undefined)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const moves = useWpblRosterMoves()
  const { players, teams } = useNewsRoster()
  const renderMention = useMentionRenderer(players, teams)
  useEffect(() => {
    let live = true
    setStory(undefined)
    fetchNewsStory(slug).then(s => { if (live) setStory(s) }).catch(() => { if (live) setStory(null) })
    fetchNewsTopics().then(t => { if (live) setTopics(t) }).catch(() => { /* plain topic ids */ })
    return () => { live = false }
  }, [slug])

  // The moves this story is about, drawn from the data rather than typed into the text.
  const related = useMemo(() => {
    if (!story || !moves) return []
    const keys = new Set(story.tags.flatMap(t => {
      if (t.kind === 'trade') return [`t:${t.id}`]
      if (t.kind !== 'move') return []
      const m = moves.find(x => String(x.id) === t.id)
      return [m?.trade_id ? `t:${m.trade_id}` : `m:${t.id}`]
    }))
    return transactions(moves).filter(t => keys.has(t.key))
  }, [story, moves])

  if (story === undefined) {
    return (
      <WpblPage title={<Skeleton width="80%" />}>
        <PreviewBanner />
        <Typography sx={{ fontSize: TYPE_SCALE.meta, mb: 2 }}><Skeleton width="30%" /></Typography>
        {Array.from({ length: 5 }, (_, i) => <Typography key={i} sx={{ fontSize: TYPE_SCALE.title, lineHeight: 1.65 }}><Skeleton /></Typography>)}
      </WpblPage>
    )
  }
  if (story === null) {
    return (
      <WpblPage title={NEWS_NAME}>
        <PreviewBanner />
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mb: 2 }}>No story here.</Typography>
        <Box {...linkTo(NEWS_PAGE)} sx={{ ...UNSTYLED_LINK, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING }}>All news ›</Box>
      </WpblPage>
    )
  }

  const sources = storySources(story.sources, related)
  const topicLabel = new Map(topics.map(t => [t.slug, t.label]))
  const playerById = new Map((players ?? []).map(p => [p.id, p]))
  const teamById = new Map(teams.map(t => [t.id, t]))
  const tagLinks = story.tags.flatMap(t => {
    if (t.kind === 'player') {
      const p = playerById.get(t.id)
      return p && players ? [{ key: `p:${t.id}`, label: p.name, href: wpblPlayerPath(p, players) }] : []
    }
    if (t.kind === 'team') {
      const tm = teamById.get(t.id)
      return tm ? [{ key: `t:${t.id}`, label: tm.name, href: wpblTeamPath(tm, teams) }] : []
    }
    if (t.kind === 'topic') return [{ key: `c:${t.id}`, label: topicLabel.get(t.id) ?? t.id, href: `${NEWS_PAGE}?topic=${t.id}` }]
    return []
  })

  return (
    <WpblPage title={story.title} standfirst={story.dek ?? undefined} aside={canWrite ? <DeskLink /> : undefined}>
      <PreviewBanner />
      <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary', mb: 2 }}>
        {[story.author ? `By ${story.author.display_name}` : null,
          story.published_at ? newsDay(story.published_at) : null,
          story.status !== 'published' ? STATUS_LABEL[story.status] : null].filter(Boolean).join(' · ')}
      </Typography>
      {story.correction && (
        <Box role="note" sx={{ mb: 2, px: 1.5, py: 1, borderRadius: 2, border: '1px solid', borderColor: 'outline', fontSize: TYPE_SCALE.body }}>
          <strong>Correction:</strong> {story.correction}
        </Box>
      )}
      <NewsBody body={story.body} renderMention={renderMention} />
      {sources.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mb: 1 }}>Sources</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: TYPE_SCALE.body }}>
            {sources.map(src => (
              <li key={src.url}>
                <Box component="a" href={src.url} target="_blank" rel="noopener noreferrer nofollow" sx={{
                  color: 'var(--wpbl-accent-fg)', fontWeight: 700, textDecoration: 'none', overflowWrap: 'anywhere',
                  ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
                }}>
                  {sourceLabel(src)}
                </Box>
              </li>
            ))}
          </Box>
        </Box>
      )}
      {related.length > 0 && (
        <Box sx={{ mt: 3 }}>
          <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mb: 1 }}>Transactions</Typography>
          {related.map(t => <Box key={t.key} sx={{ py: 0.5 }}><TransactionLines t={t} players={players} teams={teams} /></Box>)}
        </Box>
      )}
      {tagLinks.length > 0 && (
        <Box component="ul" aria-label="Tags" sx={{ listStyle: 'none', p: 0, m: 0, mt: 3, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {tagLinks.map(l => (
            <li key={l.key}>
              <Box {...linkTo(l.href)} sx={{
                ...UNSTYLED_LINK, display: 'inline-block', px: 1.25, py: 0.375, borderRadius: 999, border: '1px solid',
                borderColor: 'outline', fontSize: TYPE_SCALE.meta, fontWeight: 700, ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
              }}>
                {l.label}
              </Box>
            </li>
          ))}
        </Box>
      )}
      <Box {...linkTo(NEWS_PAGE)} sx={{ ...UNSTYLED_LINK, display: 'inline-block', mt: 3, fontWeight: 800, fontSize: TYPE_SCALE.body, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING }}>
        All news ›
      </Box>
    </WpblPage>
  )
}
