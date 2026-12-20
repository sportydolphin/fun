import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Button, Skeleton, TextField, Typography } from '@mui/material'
import WpblPage from '../WpblPage'
import { FilterSelect } from '../../ui/FilterChip'
import { ActiveFilterChip } from '../../ui/filterChipBase'
import { NameText } from '../../ui/NameText'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { track, EVENTS } from '../../lib/analytics'
import { useAuth } from '../../AuthContext'
import { wpblPlayerPath, wpblTeamPath } from '../routes'
import { useWpblRosterMoves } from '../useRosterMoves'
import { moveLabel, pickLabel, CLUB_CITIES, ROSTER_SEASON, transactions, type Transaction } from '../offseason2027'
import {
  deleteNewsPost, fetchNewsDeskPosts, fetchNewsFeed, fetchNewsStory, fetchNewsStoryById, fetchNewsTopics, saveNewsPost, setNewsStatus,
  type NewsStory, type NewsTopic,
} from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { useNewsAccess } from './access'
import { attachedTo, canChangePost, draftOf, transactionNames, transactionTags, withTransaction, withoutTransaction } from './attach'
import { buildFeed, filterFeed, filterFromSearch, searchFromFilter, type FeedFilter, type FeedItem } from './feed'
import { tagsForSave } from './mentions'
import { NewsBody } from './markdown'
import { EMPTY_DRAFT, Editor } from './NewsDesk'
import { NEWS_DESK_PAGE, NEWS_PAGE } from './paths'
import { sourceLabel, sourceSite, storySources, transactionSource } from './sources'
import { NEWS_NAME, PreviewBanner, StoryRow, newsDay, storyPath, useMentionRenderer, useNewsRoster } from './ui'
import { VideoEmbed } from './VideoEmbed'
import { parseYouTube, youTubeLink } from './youtube'

// /wpbl/news: WPBL NOW (docs/NEWS_DESK.md). Stories, videos and roster moves in one feed, filtered by
// type and team (and a player, from a link), the filter kept in the address so a filtered view can
// be shared; and one story at `?story=<slug>` (paths.ts says why a query and not a path, for now).
//
// Writers edit where they read: Edit on a story opens the editor in place, and Edit on a roster move
// attaches a story or a YouTube video to it. Every write is the same definer function the drafts
// page uses, so the database checks the caller again (api/news.ts).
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
 *  step back through every pick. */
function setFilter(f: FeedFilter) {
  replaceSearch(searchFromFilter(f))
}

function replaceSearch(search: string) {
  window.history.replaceState(window.history.state, '', `${NEWS_PAGE}${search}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export default function NewsPage() {
  const access = useNewsAccess()
  const search = useLocationSearch()
  const q = new URLSearchParams(search)
  const story = q.get('story')
  if (!access.read) {
    return (
      <WpblPage title={NEWS_NAME}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Not available.</Typography>
      </WpblPage>
    )
  }
  return story
    ? <StoryView key={story} slug={story} canWrite={access.write} owner={access.owner} startEditing={q.has('edit')} />
    : <FeedView filter={filterFromSearch(search)} canWrite={access.write} owner={access.owner} />
}

/** A writer's way in: their drafts, and a new story. */
function WriterActions() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
      <Box {...linkTo(NEWS_DESK_PAGE)} sx={{
        ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)',
        ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
      }}>
        Drafts
      </Box>
      <Button variant="contained" size="small" component="a" {...linkTo(`${NEWS_DESK_PAGE}?new`)}>New</Button>
    </Box>
  )
}

const SKELETON_ROWS = 6

/** "free-agency" as "Free agency": a topic's label until the topics load. */
const topicFallback = (slug: string) => (s => s.charAt(0).toUpperCase() + s.slice(1))(slug.replace(/-/g, ' '))

/** The Type menu's value: a kind, or a topic (which is a slice of the stories and moves). */
const typeValue = (f: FeedFilter) => (f.topic ? `topic:${f.topic}` : `kind:${f.kind}`)

function FeedView({ filter, canWrite, owner }: { filter: FeedFilter; canWrite: boolean; owner: boolean }) {
  const userId = useAuth().user?.id ?? null
  const [stories, setStories] = useState<NewsStory[] | null>(null)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const moves = useWpblRosterMoves()
  const { players, teams } = useNewsRoster()
  const loadStories = useCallback(() => {
    fetchNewsFeed().then(setStories).catch(() => setStories(s => s ?? []))
  }, [])
  useEffect(() => {
    loadStories()
    let live = true
    fetchNewsTopics().then(t => { if (live) setTopics(t) }).catch(() => { /* no topics in the menu */ })
    return () => { live = false }
  }, [loadStories])

  // Waits for the players too: the draft pool's additions come with them, and arriving later they
  // would push the feed down under the reader.
  const all = useMemo(() => (stories && moves && players ? buildFeed(stories, moves, players) : null), [stories, moves, players])
  const shown = useMemo(() => (all ? filterFeed(all, filter) : null), [all, filter])
  const pick = (control: string, value: string | null, next: FeedFilter) => {
    setFilter(next)
    track(EVENTS.WPBL_PAGE_CONTROL, { page: 'news', control, value: value ?? 'all' })
  }
  const player = filter.player ? players?.find(p => p.id === filter.player) : undefined

  const typeOptions = [
    { value: 'kind:all', label: 'All' },
    { value: 'kind:stories', label: 'Stories' },
    { value: 'kind:videos', label: 'Videos' },
    { value: 'kind:moves', label: 'Transactions' },
    ...topics.map(t => ({ value: `topic:${t.slug}`, label: t.label, group: 'Topic' })),
  ]
  const teamOptions = [{ value: '', label: 'All teams' }, ...teams.map(t => ({ value: t.id, label: t.name }))]
  // A filter from the address is drawn before its list has loaded: without a stand-in the chip
  // reads blank, then widens when the topics or teams land and shoves the row along.
  if (filter.topic && !topics.some(t => t.slug === filter.topic)) {
    typeOptions.push({ value: `topic:${filter.topic}`, label: topicFallback(filter.topic), group: 'Topic' })
  }
  if (filter.team && !teams.some(t => t.id === filter.team)) teamOptions.push({ value: filter.team, label: filter.team })

  return (
    <WpblPage title={NEWS_NAME} aside={canWrite ? <WriterActions /> : undefined}>
      <PreviewBanner />
      {/* One line on every width: two menus and, from a player's link, the player to clear. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'nowrap', minWidth: 0, mb: 1 }}>
        <FilterSelect ariaLabel="Type" fitChoice value={typeValue(filter)} active={typeValue(filter) !== 'kind:all'} options={typeOptions}
          onChange={v => {
            const [k, id] = v.split(':') as [string, string]
            pick('type', id, k === 'topic' ? { ...filter, kind: 'all', topic: id } : { ...filter, kind: id as FeedFilter['kind'], topic: null })
          }} />
        <FilterSelect ariaLabel="Team" fitChoice value={filter.team ?? ''} active={!!filter.team} options={teamOptions}
          onChange={v => pick('team', v || null, { ...filter, team: v || null })} />
        {filter.player && (
          <Box sx={{ minWidth: 0, display: 'flex' }}>
            <ActiveFilterChip label={player?.name ?? 'Player'} onClear={() => pick('player', null, { ...filter, player: null })} />
          </Box>
        )}
      </Box>
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, mt: 1.5 }}>
        {shown == null
          ? Array.from({ length: SKELETON_ROWS }, (_, i) => <SkeletonRow key={i} />)
          : shown.length === 0
            ? <Box component="li" sx={{ py: 2, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No news</Box>
            : shown.map(item => <FeedRow key={item.key} item={item} players={players} teams={teams}
              canWrite={canWrite} owner={owner} userId={userId} onChanged={loadStories} />)}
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

/** A small control beside a row, for writers only. */
function EditControl({ label = 'Edit', expanded, onClick, href }: { label?: string; expanded?: boolean; onClick?: () => void; href?: string }) {
  const sx = {
    ...UNSTYLED_LINK, cursor: 'pointer', flexShrink: 0, alignSelf: 'flex-start', mt: 1, px: 1, py: 0.25, borderRadius: 999,
    border: '1px solid', borderColor: 'outline', bgcolor: 'transparent', color: 'text.primary', font: 'inherit',
    fontSize: TYPE_SCALE.meta, fontWeight: 800, ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
  } as const
  return href
    ? <Box {...linkTo(href)} sx={sx}>{label}</Box>
    : <Box component="button" type="button" aria-expanded={expanded} onClick={onClick} sx={sx}>{label}</Box>
}

const rowFrame = { borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } } as const

function FeedRow({ item, players, teams, canWrite, owner, userId, onChanged }: {
  item: FeedItem; players: WpblPlayer[] | null; teams: WpblTeam[]; canWrite: boolean; owner: boolean; userId: string | null; onChanged: () => void
}) {
  const [editing, setEditing] = useState(false)
  if (item.type === 'pool') return <PoolRow day={item.at} added={item.players} source={item.source} players={players} />
  if (item.type === 'story') {
    const video = item.story.kind === 'video' ? parseYouTube(item.story.cover_url) : null
    // The feed holds published stories, which only the owner may change.
    const editable = canWrite && canChangePost(item.story, userId, owner)
    if (!editable && !video) return <StoryRow story={item.story} teams={teams} />
    return (
      <Box component="li" sx={rowFrame}>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
          <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, flex: 1, minWidth: 0 }}>
            <StoryRow story={item.story} teams={teams} />
          </Box>
          {editable && <EditControl href={`${storyPath(item.story.slug)}&edit`} />}
        </Box>
        {video && <Box sx={{ pb: 1.25, pl: '2.75rem' }}><VideoEmbed video={video} title={item.story.title} compact /></Box>}
      </Box>
    )
  }
  const stories = item.writeups.filter(s => s.kind !== 'video')
  const videos = item.writeups.flatMap(s => { const v = s.kind === 'video' ? parseYouTube(s.cover_url) : null; return v ? [{ s, v }] : [] })
  return (
    <Box component="li" sx={{ ...rowFrame, py: 1 }}>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}><TransactionLines t={item.transaction} players={players} teams={teams} /></Box>
        {canWrite && <EditControl label={editing ? 'Done' : 'Edit'} expanded={editing} onClick={() => setEditing(e => !e)} />}
      </Box>
      {stories.map(s => (
        <Box key={s.id} {...linkTo(storyPath(s.slug))} sx={{
          ...UNSTYLED_LINK, display: 'block', ml: '4.75rem', mt: 0.5, fontSize: TYPE_SCALE.body, fontWeight: 800,
          color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
        }}>
          {s.title} ›
        </Box>
      ))}
      {videos.map(({ s, v }) => (
        <Box key={s.id} sx={{ ml: '4.75rem', mt: 0.75 }}>
          <VideoEmbed video={v} title={s.title} compact />
        </Box>
      ))}
      {editing && <AttachPanel t={item.transaction} players={players} owner={owner} userId={userId} onChanged={onChanged} />}
    </Box>
  )
}

const POOL_SHOWN = 8

/** One day's additions to the draft pool: the names, each a link to the player's page, with the
 *  league's post on the day as a move's is. A long list opens on a tap rather than filling the screen. */
function PoolRow({ day, added, source, players }: { day: string; added: WpblPlayer[]; source: string | null; players: WpblPlayer[] | null }) {
  const [open, setOpen] = useState(false)
  const shown = open ? added : added.slice(0, POOL_SHOWN)
  const linkSx = { ...UNSTYLED_LINK, fontWeight: 700, ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING } as const
  return (
    <Box component="li" sx={{ ...rowFrame, py: 1, display: 'flex', gap: 1 }}>
      <Typography sx={{ width: '3.25rem', flexShrink: 0, pt: 0.375, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
        {source
          ? <Box component="a" href={source} target="_blank" rel="noopener noreferrer" aria-label={`${newsDay(day)}, announced on ${sourceSite(source)}`}
            sx={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '0.15em', ...FOCUS_RING }}>
            {newsDay(day)}
          </Box>
          : newsDay(day)}
      </Typography>
      <Box aria-hidden sx={{
        width: '1.375rem', height: '1.375rem', flexShrink: 0, mt: 0.375, borderRadius: '50%', border: '1px solid', borderColor: 'outline',
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: TYPE_SCALE.caption, fontWeight: 900, color: 'text.secondary',
      }}>+</Box>
      <Box sx={{ minWidth: 0, flex: 1, py: 0.375 }}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800 }}>
          Added to the {ROSTER_SEASON} draft pool{added.length > 1 ? ` (${added.length})` : ''}
        </Typography>
        <Typography component="div" sx={{ fontSize: TYPE_SCALE.body, mt: 0.25 }}>
          {shown.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ', '}
              {players ? <Box component="a" {...linkTo(wpblPlayerPath(p, players))} sx={linkSx}>{p.name}</Box> : p.name}
            </span>
          ))}
          {!open && added.length > POOL_SHOWN && (
            <>
              {', '}
              <Box component="button" type="button" onClick={() => setOpen(true)} sx={{
                all: 'unset', cursor: 'pointer', fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING,
              }}>
                {added.length - POOL_SHOWN} more
              </Box>
            </>
          )}
        </Typography>
      </Box>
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

/**
 * A roster move's editing panel, opened in the feed: what is attached to it (any status, so a writer
 * sees their video waiting in review), a YouTube video to add, and a story to attach or start.
 * A video is a `video` post of its own, tagged to the move: the owner's goes straight out, a
 * writer's goes to the owner's review queue like any story.
 */
function AttachPanel({ t, players, owner, userId, onChanged }: {
  t: Transaction; players: WpblPlayer[] | null; owner: boolean; userId: string | null; onChanged: () => void
}) {
  const [posts, setPosts] = useState<NewsStory[] | null>(null)
  const [link, setLink] = useState('')
  const [title, setTitle] = useState('')
  const [storyId, setStoryId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const byId = useMemo(() => new Map((players ?? []).map(p => [p.id, p])), [players])
  const load = useCallback(() => { fetchNewsDeskPosts().then(setPosts).catch(() => setPosts([])) }, [])
  useEffect(load, [load])

  const video = parseYouTube(link)
  const attached = (posts ?? []).filter(p => attachedTo(p, t))
  const mayChange = (p: NewsStory) => canChangePost(p, userId, owner)
  const candidates = (posts ?? []).filter(p => p.kind !== 'video' && !attachedTo(p, t) && mayChange(p))

  const done = (text: string) => { setBusy(false); setMessage({ ok: true, text }); load(); onChanged() }
  const fail = (text?: string) => { setBusy(false); setMessage({ ok: false, text: text ?? 'Save failed' }) }

  const retag = async (p: NewsStory, attach: boolean) => {
    setBusy(true); setMessage(null)
    const d = draftOf(p)
    const tags = attach ? withTransaction(d.tags, t) : withoutTransaction(d.tags, t)
    const r = await saveNewsPost({ ...d, tags: tagsForSave(d.body, tags) })
    if (!r.ok) { fail(r.error); return }
    done(attach ? 'Attached' : 'Removed')
  }

  // A video exists only as this move's attachment, so taking it off deletes it rather than leaving
  // an orphan in the drafts. A published one is unpublished first: the database deletes only drafts.
  const removeVideo = async (p: NewsStory) => {
    if (!window.confirm(`Delete the video "${p.title}"? This cannot be undone.`)) return
    setBusy(true); setMessage(null)
    if (p.status === 'published') {
      const s = await setNewsStatus(p.id, 'draft')
      if (!s.ok) { fail(s.error); return }
    }
    const r = await deleteNewsPost(p.id)
    if (!r.ok) { fail(r.error); return }
    done('Video deleted')
  }

  const addVideo = async () => {
    if (!video) { fail('Not a YouTube video or Short'); return }
    setBusy(true); setMessage(null)
    const r = await saveNewsPost({
      ...EMPTY_DRAFT, kind: 'video', title: title.trim() || transactionNames(t, byId), cover_url: youTubeLink(video), tags: transactionTags(t),
    })
    if (!r.ok || !r.id) { fail(r.error); return }
    const s = await setNewsStatus(r.id, owner ? 'published' : 'review')
    if (!s.ok) { fail(s.error); return }
    setLink(''); setTitle('')
    done(owner ? 'Video added' : 'Video sent for review')
  }

  const label = { fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary', mb: 0.5 } as const
  return (
    <Box sx={{ mt: 1, p: 1.5, border: '1px solid', borderColor: 'outline', borderRadius: 2, display: 'grid', gap: 2 }}>
      <Box>
        <Typography sx={label}>Attached</Typography>
        {posts == null
          ? <Typography sx={{ fontSize: TYPE_SCALE.body }}><Skeleton width="60%" /></Typography>
          : attached.length === 0
            ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Nothing yet</Typography>
            : <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
              {attached.map(p => (
                <Box component="li" key={p.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{p.title}</Typography>
                    <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>
                      {[p.kind === 'video' ? 'Video' : 'Story', STATUS_LABEL[p.status]].join(' · ')}
                    </Typography>
                  </Box>
                  {mayChange(p) && (p.kind === 'video'
                    ? <Button size="small" color="error" disabled={busy} onClick={() => removeVideo(p)}>Delete</Button>
                    : <Button size="small" disabled={busy} onClick={() => retag(p, false)}>Remove</Button>)}
                </Box>
              ))}
            </Box>}
      </Box>

      <Box>
        <Typography sx={label}>Add a video</Typography>
        <Box sx={{ display: 'grid', gap: 1 }}>
          <TextField label="YouTube link" placeholder="https://youtube.com/shorts/…" value={link} size="small" fullWidth
            error={link.trim() !== '' && !video} helperText={link.trim() !== '' && !video ? 'Not a YouTube video or Short' : undefined}
            onChange={e => setLink(e.target.value)} slotProps={{ htmlInput: { maxLength: 500, inputMode: 'url' } }} />
          {video && (
            <>
              <VideoEmbed video={video} title={title || 'Video'} compact />
              <TextField label="Title" placeholder={transactionNames(t, byId)} value={title} size="small" fullWidth
                onChange={e => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 140 } }} />
            </>
          )}
          <Box><Button variant="contained" size="small" disabled={busy || !video} onClick={addVideo}>{owner ? 'Add video' : 'Send for review'}</Button></Box>
        </Box>
      </Box>

      <Box>
        <Typography sx={label}>Add a story</Typography>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          {candidates.length > 0 && (
            <>
              <FilterSelect ariaLabel="Story to attach" value={storyId} active={!!storyId} onChange={setStoryId}
                options={[{ value: '', label: 'Pick a story' }, ...candidates.map(p => ({ value: p.id, label: `${p.title} (${STATUS_LABEL[p.status]})` }))]} />
              <Button size="small" variant="outlined" disabled={busy || !storyId}
                onClick={() => { const p = candidates.find(x => x.id === storyId); if (p) { setStoryId(''); void retag(p, true) } }}>
                Attach
              </Button>
            </>
          )}
          <Button size="small" component="a" {...linkTo(`${NEWS_DESK_PAGE}?attach=${encodeURIComponent(t.key)}`)}>Write a story</Button>
        </Box>
      </Box>

      {message && (
        <Typography role={message.ok ? 'status' : 'alert'} sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: message.ok ? 'text.secondary' : 'error.main' }}>
          {message.text}
        </Typography>
      )}
    </Box>
  )
}

function StoryView({ slug, canWrite, owner, startEditing }: { slug: string; canWrite: boolean; owner: boolean; startEditing: boolean }) {
  const [story, setStory] = useState<NewsStory | null | undefined>(undefined)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const [editing, setEditing] = useState(startEditing)
  const { user } = useAuth()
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

  // After an edit, read the story again by id: a draft's address follows its headline, so the slug in
  // the address may name nothing now. The address moves to the new slug without a new entry; the
  // page is keyed on the slug, so a new one starts it fresh, out of the editor.
  const stopEditing = () => {
    setEditing(false)
    if (!story) return
    fetchNewsStoryById(story.id).then(s => {
      if (s && s.slug === slug) { setStory(s); replaceSearch(`?story=${encodeURIComponent(slug)}`) }
      else replaceSearch(s ? `?story=${encodeURIComponent(s.slug)}` : '')
    }).catch(() => setStory(null))
  }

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

  const editable = canWrite && canChangePost(story, user?.id, owner)
  if (editing && editable) {
    return (
      <WpblPage title={story.kind === 'video' ? 'Edit video' : 'Edit story'}>
        <PreviewBanner />
        <Editor initial={draftOf(story)} slug={null} status={story.status} owner={owner}
          isMine={story.author_id === user?.id} players={players} teams={teams} topics={topics} moves={moves}
          backLabel="‹ Story" onClose={stopEditing} onSaved={() => { /* read again on close */ }} />
      </WpblPage>
    )
  }

  const video = story.kind === 'video' ? parseYouTube(story.cover_url) : null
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
    <WpblPage title={story.title} standfirst={story.dek ?? undefined}
      aside={editable ? <Button variant="outlined" size="small" onClick={() => setEditing(true)}>Edit</Button> : undefined}>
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
      {video && <Box sx={{ mb: 2 }}><VideoEmbed video={video} title={story.title} /></Box>}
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
