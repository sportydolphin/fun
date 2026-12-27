import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, Button, Skeleton, TextField, Typography } from '@mui/material'
import WpblPage from '../WpblPage'
import { NEWS_MEASURE } from './ui'
import { FilterSelect } from '../../ui/FilterChip'
import { ActiveFilterChip } from '../../ui/filterChipBase'
import { NameText } from '../../ui/NameText'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { track, EVENTS } from '../../lib/analytics'
import { useAuth } from '../../AuthContext'
import { wpblPlayerPath } from '../routes'
import { useWpblRosterMoves } from '../useRosterMoves'
import { moveLabel, pickLabel, transactions, CLUB_CITIES, ROSTER_SEASON, type Transaction } from '../offseason2027'
import {
  attachNewsPost, deleteNewsPost, fetchNewsDeskPosts, fetchNewsFeed, fetchNewsTopics, saveNewsPost, setNewsStatus,
  type NewsStory, type NewsTopic,
} from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { useNewsAccess } from './access'
import { STATUS_LABEL, attachedTo, canChangePost, canDeletePost, transactionNames, transactionTag, transactionTags } from './attach'
import { buildFeed, filterFeed, filterFromSearch, searchFromFilter, type FeedFilter, type FeedItem } from './feed'
import { EMPTY_DRAFT } from './NewsDesk'
import { LoadFailed } from './LoadFailed'
import { NEWS_DESK_PAGE, newsAddress, newsStorySlugFromPath } from './paths'
import { sourceSite, transactionSource } from './sources'
import { NEWS_NAME, PreviewBanner, newsDay, pillSx, useNewsRoster } from './ui'
import { StoryRow } from './StoryRow'
import { StoryView, rememberStories } from './StoryView'
import { replaceSearch } from './address'
import { VideoEmbed } from './VideoEmbed'
import { VISUALLY_HIDDEN } from '../../ui/heading'
import { parseYouTube, youTubeLink } from './youtube'

// /wpbl/news: WPBL NOW (docs/NEWS_DESK.md). Stories, videos and roster moves in one feed, filtered by
// type and team (and a player, from a link), the filter kept in the address so a filtered view can
// be shared; and one story at /wpbl/news/<slug>, or `?story=<slug>` until it is published (paths.ts says why).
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

export default function NewsPage({ path }: { path: string }) {
  const access = useNewsAccess()
  const search = useLocationSearch()
  const q = new URLSearchParams(search)
  const story = newsStorySlugFromPath(path) ?? q.get('story')
  if (!access.read) {
    return (
      <WpblPage measure={NEWS_MEASURE} title={NEWS_NAME}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Not available.</Typography>
      </WpblPage>
    )
  }
  return story
    ? <StoryView key={story} slug={story} canWrite={access.write} owner={access.owner} startEditing={q.has('edit')} />
    : <FeedView filter={filterFromSearch(search)} canWrite={access.write} owner={access.owner} />
}

/** The way in for people with the role: the desk, and a new story. */
function WriterActions() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
      <Box {...linkTo(NEWS_DESK_PAGE)} sx={{
        ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)',
        ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
      }}>
        Desk
      </Box>
      <Box {...linkTo(`${NEWS_DESK_PAGE}?new`)} sx={pillSx(true)}>New</Box>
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
  const [failed, setFailed] = useState(false)
  const loadStories = useCallback(() => {
    setFailed(false)
    fetchNewsFeed().then(f => { rememberStories(f); setStories(f) }).catch(() => setFailed(true))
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
    <WpblPage measure={NEWS_MEASURE} title={NEWS_NAME} aside={canWrite ? <WriterActions /> : undefined}>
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
        {failed && !stories
          ? <Box component="li" sx={{ py: 2 }}><LoadFailed what="News" onRetry={loadStories} /></Box>
          : shown == null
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
function EditControl({ label = 'Edit', expanded, onClick, href, inColumn = false }: {
  label?: string; expanded?: boolean; onClick?: () => void; href?: string
  /** In a story row's right column, which already sets the top. */
  inColumn?: boolean
}) {
  const sx = inColumn ? pillSx() : { ...pillSx(), alignSelf: 'flex-start', mt: 1 } as const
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
    const editable = canWrite && canChangePost(item.story, userId, owner)
    return <StoryRow story={item.story} teams={teams} moves={item.moves} players={players}
      action={editable ? <EditControl href={newsAddress(item.story, true)} inColumn /> : undefined} />
  }
  // Reached only under Transactions, or when a filter left the story out: the move on its own day,
  // each story about it a link. A video plays on the story's page, never in the list.
  return (
    <Box component="li" sx={{ ...rowFrame, py: 1 }}>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}><TransactionLines t={item.transaction} players={players} teams={teams} /></Box>
        {canWrite && <EditControl label={editing ? 'Done' : 'Edit'} expanded={editing} onClick={() => setEditing(e => !e)} />}
      </Box>
      {item.writeups.map(s => (
        <Box key={s.id} {...linkTo(newsAddress(s))} sx={{
          ...UNSTYLED_LINK, display: 'block', ml: '4.75rem', mt: 0.5, fontSize: TYPE_SCALE.body, fontWeight: 800,
          color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
        }}>
          {parseYouTube(s.cover_url) && <><span aria-hidden>▶ </span><span style={VISUALLY_HIDDEN}>Video: </span></>}{s.title} ›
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
                  sx={{ ...UNSTYLED_LINK, display: 'block', fontSize: TYPE_SCALE.body, fontWeight: 700, ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }} />
                : <NameText name={name} sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }} />}
              <Typography noWrap sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary' }}>{sub}</Typography>
            </Box>
          </Box>
        )
      })}
    </>
  )
}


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
  const mayDelete = (p: NewsStory) => canDeletePost(p, userId, owner)
  const mayAttach = (p: NewsStory) => canChangePost(p, userId, owner)
  // A video belongs to one transaction, so it is offered only when that one is gone: deleted and
  // entered again in /admin, it has a new id and the video hangs on nothing.
  const moves = useWpblRosterMoves()
  const all = useMemo(() => (moves ? transactions(moves) : null), [moves])
  const adrift = (p: NewsStory) => !!all && !all.some(x => attachedTo(p, x))
  const candidates = (posts ?? []).filter(p => (p.kind !== 'video' || adrift(p)) && !attachedTo(p, t) && mayAttach(p))

  const done = (text: string) => { setBusy(false); setMessage({ ok: true, text }); load(); onChanged() }
  const fail = (text?: string) => { setBusy(false); setMessage({ ok: false, text: text ?? 'Save failed' }) }

  const retag = async (p: NewsStory, attach: boolean) => {
    setBusy(true); setMessage(null)
    const tag = transactionTag(t)
    const r = await attachNewsPost(p.id, tag.kind === 'trade' ? { move: null, trade: tag.id } : { move: Number(tag.id), trade: null }, attach)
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
    const s = await setNewsStatus(r.id, 'review')
    if (!s.ok) { fail(s.error); return }
    setLink(''); setTitle('')
    done('Video sent for review')
  }

  const label = { fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary', mb: 0.5 } as const
  return (
    <Box sx={{ mt: 1, p: 1.5, border: '1px solid', borderColor: 'outline', borderRadius: 2, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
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
                  {p.kind === 'video'
                    ? mayDelete(p) && <Button size="small" color="error" disabled={busy} onClick={() => removeVideo(p)}>Delete</Button>
                    : mayAttach(p) && <Button size="small" disabled={busy} onClick={() => retag(p, false)}>Remove</Button>}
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
        <Typography sx={label}>Attach a story or video</Typography>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          {candidates.length > 0 && (
            <>
              {/* A select is as wide as its longest option, and an option is a headline: held to the panel,
                  or one long headline makes the whole page scroll sideways on a phone. */}
              <Box sx={{ maxWidth: '100%', minWidth: 0, '& > *': { maxWidth: '100%', boxSizing: 'border-box' }, '& select': { maxWidth: '100%', textOverflow: 'ellipsis' } }}>
                <FilterSelect ariaLabel="Story or video to attach" value={storyId} active={!!storyId} onChange={setStoryId}
                  options={[{ value: '', label: 'Pick one' }, ...candidates.map(p => ({ value: p.id, label: `${p.title} (${STATUS_LABEL[p.status]})` }))]} />
              </Box>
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
