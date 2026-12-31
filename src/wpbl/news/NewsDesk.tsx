import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NEWS_MEASURE } from './ui'
import { Box, Button, TextField, Typography } from '@mui/material'
import WpblPage, { SectionHeading } from '../WpblPage'
import { ChipRow, FilterChip } from '../../ui/FilterChip'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { useAuth } from '../../AuthContext'
import { searchPlayers } from '../playerSearch'
import { useWpblRosterMoves } from '../useRosterMoves'
import { transactions, type Transaction } from '../offseason2027'
import {
  deleteNewsPost, fetchMyNewsAuthor, fetchNewsDeskPosts, fetchNewsTopics, fetchNewsVersion, saveMyNewsAuthor, saveNewsPost,
  setNewsStatus, type NewsAuthor, type NewsDraft, type NewsSource, type NewsWriteResult, type NewsStatus, type NewsStory, type NewsTopic,
} from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { useNewsAccess } from './access'
import { NewsBody } from './markdown'
import { activeMention, mentionToken, mentionsIn, replaceRange, tagKey, tagsForSave, type NewsTagRef } from './mentions'
import { NEWS_PAGE, newsAddress } from './paths'
import { sourceSite } from './sources'
import { LoadFailed } from './LoadFailed'
import { NEWS_NAME, PreviewBanner, newsDay, useMentionRenderer, useNewsRoster } from './ui'
import { attachedTo, draftOf, transactionTags, withTransaction, withoutTransaction } from './attach'
import { TransactionPicker } from './TransactionPicker'
import { parseYouTube, youTubeLink } from './youtube'
import { VideoEmbed } from './VideoEmbed'
import { clearStash, useDraftStash } from './draftStore'
import { fetchCommentsOn, switchNewsComments } from '../api/newsComments'

// /wpbl/news/desk: where WPBL NOW is written. Only for people with its role (docs/NEWS_DESK.md, "The
// role"). A story goes live when someone other than its author approves it, on its page
// (ReviewActions.tsx) or in Discord. Every write is a definer function that checks the caller again
// (api/news.ts).
//
// A writer drafts, sends a story for review and may pull it back. Typing
// `@` in the body opens a picker of players and teams, and the pick goes in as a mention token
// (mentions.ts), which is a link on the story and a tag on save. The tag bar adds what the text
// does not name: topics, teams, more players, and the transaction a story is the writeup of.

const STATUS_LABEL: Record<NewsStatus, string> = { draft: 'Draft', review: 'In review', published: 'Published' }

export const EMPTY_DRAFT: NewsDraft = { id: null, kind: 'story', title: '', dek: '', body: '', cover_url: '', sources: [], tags: [] }

const DRAFTS_TITLE = `${NEWS_NAME} desk`

/** What the address asks the page to open with: a new story (the feed's New button), or a new
 *  story already attached to a roster move (a move's Write a story). */
function openingRequest(): { attach: string | null; fresh: boolean } {
  if (typeof window === 'undefined') return { attach: null, fresh: false }
  const q = new URLSearchParams(window.location.search)
  return { attach: q.get('attach'), fresh: q.has('new') || q.has('attach') }
}

export default function NewsDesk() {
  const access = useNewsAccess()
  const { user, loading: authLoading, openAuthDialog } = useAuth()
  if (!user) {
    return (
      <WpblPage measure={NEWS_MEASURE} title={DRAFTS_TITLE}>
        <PreviewBanner />
        {!authLoading && <Button variant="outlined" onClick={() => openAuthDialog()}>Sign in</Button>}
      </WpblPage>
    )
  }
  if (!access.write) {
    return (
      <WpblPage measure={NEWS_MEASURE} title={DRAFTS_TITLE}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Not available.</Typography>
      </WpblPage>
    )
  }
  return <Desk userId={user.id} owner={access.owner} />
}

function Desk({ userId, owner }: { userId: string; owner: boolean }) {
  const [author, setAuthor] = useState<NewsAuthor | null | undefined>(undefined)
  // Apart from "no byline": drawn as the empty form, a failed read let a writer save over their bio.
  const [authorFailed, setAuthorFailed] = useState(false)
  const [posts, setPosts] = useState<NewsStory[] | null>(null)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const [opening] = useState(openingRequest)
  const [draft, setDraft] = useState<NewsDraft | null>(() => (opening.fresh && !opening.attach ? EMPTY_DRAFT : null))
  // Which opening of the editor this is. Its key, and never the post's id: a new story gets its id from
  // its first save, and a remount there drops what was typed while the save was out and any answer
  // still to come.
  const [session, setSession] = useState(0)
  const open = useCallback((next: NewsDraft) => { setDraft(next); setSession(n => n + 1) }, [])
  const { players, teams } = useNewsRoster()
  const moves = useWpblRosterMoves()

  const loadAuthor = useCallback(() => {
    fetchMyNewsAuthor(userId).then(a => { setAuthor(a); setAuthorFailed(false) }).catch(() => setAuthorFailed(true))
  }, [userId])
  const loadPosts = useCallback(() => { fetchNewsDeskPosts().then(setPosts).catch(() => setPosts([])) }, [])
  useEffect(() => {
    loadAuthor()
    fetchNewsTopics().then(setTopics).catch(() => { /* no topic chips */ })
    loadPosts()
  }, [loadAuthor, loadPosts])

  // A new story about a move waits for the moves, then opens with the move already attached.
  const attachDone = useRef(false)
  useEffect(() => {
    if (attachDone.current || !opening.attach || !moves) return
    attachDone.current = true
    const t = transactions(moves).find(x => x.key === opening.attach)
    open({ ...EMPTY_DRAFT, tags: t ? transactionTags(t) : [] })
  }, [opening.attach, moves, open])

  // Leaving the editor drops the opening request from the address, so a reload shows the list.
  const close = () => {
    setDraft(null)
    loadPosts()
    if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname)
  }

  const current = draft?.id ? posts?.find(p => p.id === draft.id) ?? null : null

  return (
    <WpblPage measure={NEWS_MEASURE} title={DRAFTS_TITLE} aside={
      <Box {...linkTo(NEWS_PAGE)} sx={{ ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }}>
        All news ›
      </Box>
    }>
      <PreviewBanner />
      {author === undefined ? (authorFailed ? <LoadFailed what="Byline" onRetry={loadAuthor} /> : null) : !author
        ? <AuthorForm initial={null} onSaved={setAuthor} />
        : draft
          ? <Editor key={session} initial={draft} slug={current?.slug ?? null} status={current?.status ?? 'draft'} seen={current?.updated_at ?? null} owner={owner} sentBack={sentBackLine(current)}
            isMine={!current || current.author_id === userId}
            players={players} teams={teams} topics={topics} moves={moves}
            onClose={close}
            // For its id: the slug, status and byline above are the saved post's.
            onSaved={(_, saved) => { loadPosts(); setDraft(saved) }} />
          : <>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
              <Button variant="contained" onClick={() => open(EMPTY_DRAFT)}>New</Button>
            </Box>
            <PostList posts={posts} userId={userId} onOpen={p => open(draftOf(p))} />
            <SectionHeading>Byline</SectionHeading>
            <AuthorForm initial={author} onSaved={setAuthor} />
            <CommentsSwitch />
          </>}
    </WpblPage>
  )
}

/** "Sent back by Sam: the date is wrong", while the story is a draft again. A live one
 *  taken down comes back the same way, and may carry no note. */
export function sentBackLine(p: NewsStory | null): string | null {
  if (p?.status !== 'draft' || !(p.review_note || p.review_note_by)) return null
  return `Sent back by ${p.review_note_by ?? 'an editor'}${p.review_note ? `: ${p.review_note}` : ''}`
}

/** Comments on every post at once; a single post's switch is on its own page. */
function CommentsSwitch() {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    fetchCommentsOn().then(v => { if (live) setOn(v) }).catch(() => { /* the button stays off */ })
    return () => { live = false }
  }, [])
  const flip = async () => {
    setBusy(true); setError(null)
    const r = await switchNewsComments(!on)
    setBusy(false)
    if (r.ok) setOn(!on); else setError(r.error ?? 'Save failed')
  }
  return (
    <>
      <SectionHeading>Comments</SectionHeading>
      <Button variant="outlined" color={on ? 'error' : 'primary'} disabled={busy || on == null} onClick={flip}>
        {on === false ? 'Turn on for all posts' : 'Turn off for all posts'}
      </Button>
      {error && <Typography role="alert" sx={{ mt: 1, fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'error.main' }}>{error}</Typography>}
    </>
  )
}

function AuthorForm({ initial, onSaved }: { initial: NewsAuthor | null; onSaved: (a: NewsAuthor) => void }) {
  const [name, setName] = useState(initial?.display_name ?? '')
  const [bio, setBio] = useState(initial?.bio ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true); setError(null)
    const r = await saveMyNewsAuthor(name.trim(), bio.trim())
    setBusy(false)
    if (!r.ok) { setError(r.error ?? 'Save failed'); return }
    onSaved({ user_id: initial?.user_id ?? '', display_name: name.trim(), bio: bio.trim() || null, photo_url: initial?.photo_url ?? null })
  }
  return (
    <Box sx={{ display: 'grid', gap: 1.5, maxWidth: '32rem' }}>
      {!initial && <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700 }}>Byline needed before the first story.</Typography>}
      <TextField label="Name" value={name} onChange={e => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 60 } }} size="small" />
      <TextField label="Bio" helperText="Third person, one or two sentences" value={bio} onChange={e => setBio(e.target.value)}
        slotProps={{ htmlInput: { maxLength: 280 } }} multiline minRows={2} size="small" />
      <Box><Button variant="outlined" disabled={busy || !name.trim()} onClick={save}>Save byline</Button></Box>
      {error && <Typography role="alert" sx={{ fontSize: TYPE_SCALE.body, color: 'error.main' }}>{error}</Typography>}
    </Box>
  )
}

function PostList({ posts, userId, onOpen }: { posts: NewsStory[] | null; userId: string; onOpen: (p: NewsStory) => void }) {
  if (posts == null) return null
  if (posts.length === 0) return <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mb: 2 }}>No stories yet</Typography>
  // The review queue first: those are waiting on someone.
  const order: Record<NewsStatus, number> = { review: 0, draft: 1, published: 2 }
  const sorted = [...posts].sort((a, b) => order[a.status] - order[b.status] || b.updated_at.localeCompare(a.updated_at))
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mb: 2 }}>
      {sorted.map(p => (
        <Box component="li" key={p.id} sx={{ borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
          {/* Your own unfinished post opens in the editor. Anything else opens to read, where Approve,
              Edit and Take down are. */}
          <Box {...(p.author_id === userId && p.status !== 'published'
            ? { component: 'button' as const, type: 'button' as const, onClick: () => onOpen(p) }
            : { component: 'a' as const, ...linkTo(newsAddress(p)) })} sx={{
            all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'block', py: 1, px: 0.75, mx: -0.75,
            borderRadius: 1.5, ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
          }}>
            <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800 }}>{p.title}</Typography>
            <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
              {[sentBackLine(p) ? 'Sent back' : STATUS_LABEL[p.status], parseYouTube(p.cover_url) ? 'Video' : null, p.author_id !== userId ? p.author?.display_name : null,
                `Edited ${newsDay(p.updated_at)}`].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

/** The story editor: on the drafts page, and in place on a story when a writer taps Edit. */
export function Editor({ initial, slug, status, seen, owner, isMine, players, teams, topics, moves, onClose, onSaved, sentBack = null, backLabel = '‹ Desk' }: {
  initial: NewsDraft; slug: string | null; status: NewsStatus; seen: string | null; owner: boolean; isMine: boolean
  players: WpblPlayer[] | null; teams: WpblTeam[]; topics: NewsTopic[]; moves: ReturnType<typeof useWpblRosterMoves>
  onClose: () => void; onSaved: (id: string, saved: NewsDraft) => void; sentBack?: string | null; backLabel?: string
}) {
  const [d, setD] = useState<NewsDraft>(initial)
  const [busy, setBusy] = useState(false)
  // Sending for review closes the editor, so nothing may be typed after the tap: it would go unsent.
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [preview, setPreview] = useState(false)
  const renderMention = useMentionRenderer(players, teams)
  const byId = useMemo(() => new Map((players ?? []).map(p => [p.id, p])), [players])
  const all = useMemo(() => (moves ? transactions(moves) : []), [moves])
  // The version this editor was opened from, then the one each of its own saves made.
  const version = useRef(seen)
  const video = parseYouTube(d.cover_url)
  // One form for every post: a video is optional, and the post's kind follows from what it holds.
  // A video with no text is a `video` post (the Type menu's Videos, a move's "Add a video" makes the
  // same); anything with text is a story. A note keeps its kind.
  const kindOf = (x: NewsDraft): NewsDraft['kind'] =>
    x.kind === 'note' ? 'note' : parseYouTube(x.cover_url) && !x.body.trim() ? 'video' : 'story'
  const stash = useDraftStash(initial, d, true)

  const has = (t: NewsTagRef) => d.tags.some(x => tagKey(x) === tagKey(t))
  const toggle = (t: NewsTagRef) => setD(x => ({ ...x, tags: has(t) ? x.tags.filter(y => tagKey(y) !== tagKey(t)) : [...x.tags, t] }))
  // Attaching a transaction also tags its players and teams, which the writer can take off again.
  const toggleTransaction = (t: Transaction) => setD(x => ({
    ...x, tags: attachedTo(x, t) ? withoutTransaction(x.tags, t) : withTransaction(x.tags, t),
  }))

  const save = async (next?: NewsStatus) => {
    if (!d.title.trim()) { setMessage({ ok: false, text: 'Headline needed' }); return }
    if (!video && d.cover_url.trim() !== '') { setMessage({ ok: false, text: 'Not a YouTube video or Short' }); return }
    setBusy(true); setSending(!!next); setMessage(null)
    // Only the id survives from a pasted link (youtube.ts). A story may carry one too, drawn at its
    // top and on the roster move it is attached to, so a writer need not post the video separately.
    const cover = video ? youTubeLink(video) : ''
    const r: NewsWriteResult = await saveNewsPost({ ...d, kind: kindOf(d), cover_url: cover, tags: tagsForSave(d.body, d.tags) }, version.current)
    if (!r.ok) { setBusy(false); setSending(false); setMessage({ ok: false, text: r.error ?? 'Save failed' }); return }
    const id = r.id ?? d.id
    const savedDraft = { ...d, id, kind: kindOf(d), cover_url: cover }
    // Only what the save decided. The fields stay open while it is out, so the text is whatever is
    // there now, still unsaved if it moved on.
    setD(x => ({ ...x, id, kind: savedDraft.kind, cover_url: x.cover_url === d.cover_url ? cover : x.cover_url }))
    stash.markSaved(savedDraft)
    if (id) version.current = await fetchNewsVersion(id)
    if (id) onSaved(id, savedDraft)
    if (next && id) {
      const s = await setNewsStatus(id, next, null, version.current)
      setBusy(false); setSending(false)
      if (!s.ok) { setMessage({ ok: false, text: s.error ?? 'Save failed' }); return }
      onClose()
      return
    }
    setBusy(false)
    setMessage({ ok: true, text: 'Saved' })
  }
  const remove = async () => {
    if (!d.id) { onClose(); return }
    if (!window.confirm('Delete this story? This cannot be undone.')) return
    setBusy(true)
    const r = await deleteNewsPost(d.id)
    setBusy(false)
    if (!r.ok) { setMessage({ ok: false, text: r.error ?? 'Save failed' }); return }
    clearStash(d.id)
    onClose()
  }
  // Leaving with unsaved changes asks first. They are stashed on this device either way, so a "yes"
  // still gets them back next time the post is opened.
  const leave = () => {
    if (stash.dirty && !window.confirm('Leave without saving?')) return
    onClose()
  }

  const mentioned = mentionsIn(d.body)
  // A player named in the text is already a tag, so a manual tag for the same player (from the
  // search below, or an attached roster move) is not drawn a second time. It stays in d.tags, so
  // taking the name out of the text leaves the player tagged; tagsForSave sends each tag once.
  const mentionedKeys = new Set(mentioned.map(m => `${m.kind}:${m.id}`))
  const extraPlayers = d.tags.filter(t => t.kind === 'player' && !mentionedKeys.has(tagKey(t)))

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
        <Button onClick={leave} disabled={busy}>{backLabel}</Button>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary' }}>
          {[STATUS_LABEL[status], stash.dirty ? 'Unsaved changes' : null].filter(Boolean).join(' · ')}
        </Typography>
        {slug && (
          <Box {...linkTo(newsAddress({ slug, status }))} sx={{ ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING }}>
            {status === 'published' ? 'View story ›' : 'Preview story ›'}
          </Box>
        )}
      </Box>
      {stash.restorable && (
        <Box role="note" sx={{
          mb: 2, px: 1.5, py: 1, borderRadius: 2, border: '1px solid', borderColor: 'outline',
          display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap',
        }}>
          <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, flex: '1 1 12rem' }}>Unsaved changes from earlier on this device</Typography>
          <Button size="small" variant="outlined" onClick={() => { const r = stash.restorable; if (r) setD({ ...r, id: d.id }); stash.takeRestore() }}>Restore</Button>
          <Button size="small" onClick={stash.dismissRestore}>Discard</Button>
        </Box>
      )}
      {sentBack && (
        <Typography sx={{ mb: 2, px: 1.5, py: 1, border: '1px solid', borderColor: 'outline', borderRadius: 2, fontSize: TYPE_SCALE.body, fontWeight: 700, overflowWrap: 'anywhere' }}>{sentBack}</Typography>
      )}
      <Box inert={sending} sx={{ display: 'grid', gap: 1.5 }}>
        <TextField label="Headline" value={d.title} onChange={e => setD({ ...d, title: e.target.value })}
          slotProps={{ htmlInput: { maxLength: 140 } }} size="small" />
        <TextField label="Subtitle" helperText="Optional. One line under the headline" value={d.dek}
          onChange={e => setD({ ...d, dek: e.target.value })} slotProps={{ htmlInput: { maxLength: 280 } }} size="small" />
        <TextField label="Video" placeholder="https://youtube.com/shorts/…" value={d.cover_url}
          error={d.cover_url.trim() !== '' && !video}
          helperText={d.cover_url.trim() !== '' && !video ? 'Not a YouTube video or Short' : 'Optional. A YouTube video or Short'}
          onChange={e => setD({ ...d, cover_url: e.target.value })} slotProps={{ htmlInput: { maxLength: 500, inputMode: 'url' } }} size="small" />
        {video && <VideoEmbed video={video} title={d.title || 'Video'} compact />}
        <ChipRow mb={0}>
          <FilterChip active={!preview} onClick={() => setPreview(false)}>Write</FilterChip>
          <FilterChip active={preview} onClick={() => setPreview(true)}>Preview</FilterChip>
        </ChipRow>
        {preview
          ? <Box sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, p: 2, minHeight: '12rem' }}>
            <NewsBody body={d.body} renderMention={renderMention} />
          </Box>
          : <BodyEditor value={d.body} players={players} teams={teams} label="Story"
            minRows={12} onChange={body => setD(x => ({ ...x, body }))} />}
      </Box>

      <SectionHeading info="What the story rests on: the league's, a team's or a player's own post, or where a named person said it. A transaction attached below brings its announcement with it.">
        Sources
      </SectionHeading>
      <SourceList sources={d.sources} onChange={sources => setD(x => ({ ...x, sources }))} />

      <SectionHeading>Tags</SectionHeading>
      <TagLabel>Topics</TagLabel>
      <ChipRow mb={1.5}>
        {topics.map(t => <FilterChip key={t.slug} active={has({ kind: 'topic', id: t.slug })}
          onClick={() => toggle({ kind: 'topic', id: t.slug })}>{t.label}</FilterChip>)}
      </ChipRow>
      <TagLabel>Teams</TagLabel>
      <ChipRow mb={1.5}>
        {teams.map(t => {
          // Named in the text: tagged already, and only taking the name out untags it.
          const named = mentionedKeys.has(`team:${t.id}`)
          return <FilterChip key={t.id} active={named || has({ kind: 'team', id: t.id })} disabled={named}
            hint={named ? 'Named in the text' : undefined} onClick={() => toggle({ kind: 'team', id: t.id })}>{t.name}</FilterChip>
        })}
      </ChipRow>
      <TagLabel>Players</TagLabel>
      <ChipRow mb={1}>
        {mentioned.filter(m => m.kind === 'player').map(m => (
          <FilterChip key={m.id} active disabled hint="Named in the text" onClick={() => { /* named in the text */ }}>{byId.get(m.id)?.name ?? m.text}</FilterChip>
        ))}
        {extraPlayers.map(t => (
          <FilterChip key={t.id} active onClick={() => toggle(t)}>{byId.get(t.id)?.name ?? 'Player'} ×</FilterChip>
        ))}
      </ChipRow>
      <PlayerTagSearch players={players} onPick={p => { if (!has({ kind: 'player', id: p.id })) toggle({ kind: 'player', id: p.id }) }} />
      <TagLabel>Roster moves</TagLabel>
      <TransactionPicker all={all} isOn={t => attachedTo(d, t)} onToggle={toggleTransaction} players={players} teams={teams} />

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 3 }}>
        <Button variant="contained" disabled={busy} onClick={() => save()}>Save</Button>
        {isMine && status === 'draft' && <Button variant="outlined" disabled={busy} onClick={() => save('review')}>Send for review</Button>}
        {isMine && status === 'review' && <Button variant="outlined" disabled={busy} onClick={() => save('draft')}>Back to draft</Button>}
        {owner && isMine && status !== 'published' && <Button variant="outlined" disabled={busy} onClick={() => save('published')}>Publish without approval</Button>}
        {(isMine || owner) && status !== 'published' && <Button color="error" disabled={busy} onClick={remove}>Delete</Button>}
      </Box>
      {message && (
        <Typography role={message.ok ? 'status' : 'alert'} sx={{ mt: 1.5, fontSize: TYPE_SCALE.body, fontWeight: 700, color: message.ok ? 'text.secondary' : 'error.main' }}>
          {message.text}
        </Typography>
      )}
    </Box>
  )
}

const SOURCE_LIMIT = 10

/** The story's sources, one address and an optional label per row. */
function SourceList({ sources, onChange }: { sources: NewsSource[]; onChange: (s: NewsSource[]) => void }) {
  const set = (i: number, next: Partial<NewsSource>) => onChange(sources.map((s, j) => (j === i ? { ...s, ...next } : s)))
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      {sources.map((s, i) => {
        const bad = s.url.trim() !== '' && !/^https:\/\/\S+$/.test(s.url.trim())
        return (
          <Box key={i} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <TextField label="Address" value={s.url} size="small" sx={{ flex: '2 1 16rem' }}
              error={bad} helperText={bad ? 'Starts with https://' : undefined}
              onChange={e => set(i, { url: e.target.value })} slotProps={{ htmlInput: { maxLength: 500, inputMode: 'url' } }} />
            <TextField label="Label" placeholder={s.url.trim() && !bad ? sourceSite(s.url.trim()) : 'Site name'} value={s.label ?? ''}
              size="small" sx={{ flex: '1 1 10rem' }}
              onChange={e => set(i, { label: e.target.value })} slotProps={{ htmlInput: { maxLength: 80 } }} />
            <Button onClick={() => onChange(sources.filter((_, j) => j !== i))} aria-label={`Remove source ${i + 1}`}>Remove</Button>
          </Box>
        )
      })}
      {sources.length < SOURCE_LIMIT && (
        <Box><Button variant="outlined" onClick={() => onChange([...sources, { url: '', label: null }])}>Add source</Button></Box>
      )}
    </Box>
  )
}

function TagLabel({ children }: { children: string }) {
  return <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary', mb: 0.5 }}>{children}</Typography>
}

type Suggestion = { kind: 'player'; player: WpblPlayer } | { kind: 'team'; team: WpblTeam }

function suggest(query: string, players: WpblPlayer[] | null, teams: WpblTeam[]): Suggestion[] {
  const q = query.trim()
  if (!q) return []
  const lower = q.toLowerCase()
  const t = teams.filter(x => x.name.toLowerCase().startsWith(lower) || x.city.toLowerCase().startsWith(lower))
    .map(team => ({ kind: 'team' as const, team }))
  const p = searchPlayers(q, players ?? []).slice(0, 6).map(h => ({ kind: 'player' as const, player: h.player }))
  return [...t, ...p].slice(0, 7)
}

/** The body, with the `@` picker under it. Enter or Tab takes the highlighted pick; Escape closes. */
function BodyEditor({ value, players, teams, label, minRows, onChange }: {
  value: string; players: WpblPlayer[] | null; teams: WpblTeam[]; label: string; minRows: number; onChange: (v: string) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(0)
  const [index, setIndex] = useState(0)
  const [closed, setClosed] = useState(false)
  const active = activeMention(value, caret)
  const options = active && !closed ? suggest(active.query, players, teams) : []
  const open = options.length > 0

  const insert = (s: Suggestion) => {
    if (!active) return
    const token = s.kind === 'player' ? mentionToken('player', s.player.id, s.player.name) : mentionToken('team', s.team.id, s.team.city)
    const next = replaceRange(value, active.start, caret, `${token} `)
    onChange(next.value)
    setIndex(0)
    requestAnimationFrame(() => {
      const el = ref.current
      if (el) { el.focus(); el.setSelectionRange(next.caret, next.caret) }
      setCaret(next.caret)
    })
  }
  const sync = () => { setCaret(ref.current?.selectionStart ?? 0); setClosed(false) }

  return (
    <Box sx={{ position: 'relative' }}>
      <TextField label={label} value={value} inputRef={ref} multiline minRows={minRows} fullWidth
        helperText="Type @ to link a player or team. **bold**, *italic*, [link](https://...), ## heading, - list"
        onChange={e => { onChange(e.target.value); setCaret(e.target.selectionStart ?? 0); setClosed(false); setIndex(0) }}
        onSelect={sync} onClick={sync}
        onKeyDown={e => {
          if (!open) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => (i + 1) % options.length) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => (i - 1 + options.length) % options.length) }
          else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insert(options[Math.min(index, options.length - 1)]) }
          else if (e.key === 'Escape') { e.preventDefault(); setClosed(true) }
        }}
        slotProps={{ htmlInput: { maxLength: 40000, 'aria-autocomplete': 'list', 'aria-expanded': open } }} />
      {open && (
        <Box component="ul" role="listbox" aria-label="Link a player or team" sx={{
          listStyle: 'none', m: 0, p: 0.5, mt: 0.5, border: '1px solid', borderColor: 'outline', borderRadius: 2,
          bgcolor: 'background.paper', maxWidth: '24rem',
        }}>
          {options.map((s, i) => (
            <Box component="li" key={s.kind === 'player' ? s.player.id : s.team.id} role="option" aria-selected={i === index}>
              <Box component="button" type="button" onMouseDown={e => e.preventDefault()} onClick={() => insert(s)} sx={{
                all: 'unset', boxSizing: 'border-box', display: 'block', width: '100%', cursor: 'pointer', px: 1, py: 0.75,
                borderRadius: 1.5, fontSize: TYPE_SCALE.body, fontWeight: 700, bgcolor: i === index ? 'action.selected' : undefined,
                ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
              }}>
                {s.kind === 'player' ? s.player.name : `${s.team.city} ${s.team.name}`}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  )
}

function PlayerTagSearch({ players, onPick }: { players: WpblPlayer[] | null; onPick: (p: WpblPlayer) => void }) {
  const [q, setQ] = useState('')
  const hits = q.trim() ? searchPlayers(q, players ?? []).slice(0, 6) : []
  return (
    <Box sx={{ mb: 1.5, maxWidth: '24rem' }}>
      <TextField label="Tag a player" value={q} onChange={e => setQ(e.target.value)} size="small" fullWidth />
      {hits.length > 0 && (
        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 0.5 }}>
          {hits.map(h => (
            <li key={h.player.id}>
              <Box component="button" type="button" onClick={() => { onPick(h.player); setQ('') }} sx={{
                all: 'unset', boxSizing: 'border-box', display: 'block', width: '100%', cursor: 'pointer', px: 1, py: 0.5,
                borderRadius: 1.5, fontSize: TYPE_SCALE.body, ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
              }}>
                {h.player.name}
              </Box>
            </li>
          ))}
        </Box>
      )}
    </Box>
  )
}
