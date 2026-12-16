import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, TextField, Typography } from '@mui/material'
import WpblPage, { SectionHeading } from '../WpblPage'
import { ChipRow, FilterChip } from '../../ui/FilterChip'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { useAuth } from '../../AuthContext'
import { searchPlayers } from '../playerSearch'
import { useWpblRosterMoves } from '../useRosterMoves'
import { transactions, pickLabel, type Transaction } from '../offseason2027'
import {
  deleteNewsPost, fetchMyNewsAuthor, fetchNewsDeskPosts, fetchNewsTopics, saveMyNewsAuthor, saveNewsPost,
  setNewsStatus, type NewsAuthor, type NewsDraft, type NewsSource, type NewsWriteResult, type NewsStatus, type NewsStory, type NewsTopic,
} from '../api/news'
import type { WpblPlayer, WpblTeam } from '../types'
import { useNewsAccess } from './access'
import { NewsBody } from './markdown'
import { activeMention, mentionToken, mentionsIn, replaceRange, tagKey, tagsForSave, type NewsTagRef } from './mentions'
import { NEWS_PAGE } from './paths'
import { sourceSite } from './sources'
import { NEWS_NAME, PreviewBanner, newsDay, storyPath, useMentionRenderer, useNewsRoster } from './ui'

// /wpbl/news/desk: where WPBL NOW's writers write (docs/NEWS_DESK.md, "Surfaces"). Writers and
// the owner only; every write is a definer function that checks the caller again (api/news.ts).
//
// A writer drafts, sends a story for review and may pull it back; only the owner publishes. Typing
// `@` in the body opens a picker of players and teams, and the pick goes in as a mention token
// (mentions.ts), which is a link on the story and a tag on save. The tag bar adds what the text
// does not name: topics, teams, more players, and the transaction a story is the writeup of.

const STATUS_LABEL: Record<NewsStatus, string> = { draft: 'Draft', review: 'In review', published: 'Published' }

const EMPTY_DRAFT: NewsDraft = { id: null, kind: 'story', title: '', dek: '', body: '', cover_url: '', correction: '', sources: [], tags: [] }

/** A saved post as the editor holds it: the tag bar keeps only what the body does not already say. */
function draftOf(s: NewsStory): NewsDraft {
  const mentioned = new Set(mentionsIn(s.body).map(m => `${m.kind}:${m.id}`))
  return {
    id: s.id, kind: s.kind, title: s.title, dek: s.dek ?? '', body: s.body, cover_url: s.cover_url ?? '',
    correction: s.correction ?? '', sources: s.sources, tags: s.tags.filter(t => !mentioned.has(tagKey(t))),
  }
}

export default function NewsDesk() {
  const access = useNewsAccess()
  const { user, loading: authLoading, openAuthDialog } = useAuth()
  if (!user) {
    return (
      <WpblPage title={`${NEWS_NAME} desk`}>
        <PreviewBanner />
        {!authLoading && <Button variant="outlined" onClick={() => openAuthDialog()}>Sign in</Button>}
      </WpblPage>
    )
  }
  if (!access.write) {
    return (
      <WpblPage title={`${NEWS_NAME} desk`}>
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>Not available.</Typography>
      </WpblPage>
    )
  }
  return <Desk userId={user.id} owner={access.owner} />
}

function Desk({ userId, owner }: { userId: string; owner: boolean }) {
  const [author, setAuthor] = useState<NewsAuthor | null | undefined>(undefined)
  const [posts, setPosts] = useState<NewsStory[] | null>(null)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const [draft, setDraft] = useState<NewsDraft | null>(null)
  const { players, teams } = useNewsRoster()
  const moves = useWpblRosterMoves()

  const loadPosts = useCallback(() => { fetchNewsDeskPosts().then(setPosts).catch(() => setPosts([])) }, [])
  useEffect(() => {
    fetchMyNewsAuthor(userId).then(setAuthor).catch(() => setAuthor(null))
    fetchNewsTopics().then(setTopics).catch(() => { /* no topic chips */ })
    loadPosts()
  }, [userId, loadPosts])

  const current = draft?.id ? posts?.find(p => p.id === draft.id) ?? null : null

  return (
    <WpblPage title={`${NEWS_NAME} desk`} aside={
      <Box {...linkTo(NEWS_PAGE)} sx={{ ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }}>
        All news ›
      </Box>
    }>
      <PreviewBanner />
      {author === undefined ? null : !author
        ? <AuthorForm initial={null} onSaved={setAuthor} />
        : draft
          ? <Editor key={draft.id ?? 'new'} initial={draft} slug={current?.slug ?? null} status={current?.status ?? 'draft'} owner={owner}
            isMine={!current || current.author_id === userId}
            players={players} teams={teams} topics={topics} moves={moves}
            onClose={() => { setDraft(null); loadPosts() }}
            onSaved={id => { loadPosts(); setDraft(d => (d ? { ...d, id } : d)) }} />
          : <>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
              <Button variant="contained" onClick={() => setDraft(EMPTY_DRAFT)}>New story</Button>
            </Box>
            <PostList posts={posts} owner={owner} userId={userId} onOpen={p => setDraft(draftOf(p))} />
            <SectionHeading>Byline</SectionHeading>
            <AuthorForm initial={author} onSaved={setAuthor} />
          </>}
    </WpblPage>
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

function PostList({ posts, owner, userId, onOpen }: { posts: NewsStory[] | null; owner: boolean; userId: string; onOpen: (p: NewsStory) => void }) {
  if (posts == null) return null
  if (posts.length === 0) return <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mb: 2 }}>No stories yet</Typography>
  // The owner's review queue first: those are waiting on a decision.
  const order: Record<NewsStatus, number> = owner ? { review: 0, draft: 1, published: 2 } : { draft: 0, review: 1, published: 2 }
  const sorted = [...posts].sort((a, b) => order[a.status] - order[b.status] || b.updated_at.localeCompare(a.updated_at))
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mb: 2 }}>
      {sorted.map(p => (
        <Box component="li" key={p.id} sx={{ borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
          <Box component="button" type="button" onClick={() => onOpen(p)} sx={{
            all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'block', py: 1, px: 0.75, mx: -0.75,
            borderRadius: 1.5, ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
          }}>
            <Typography sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800 }}>{p.title}</Typography>
            <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
              {[STATUS_LABEL[p.status], owner && p.author_id !== userId ? p.author?.display_name : null,
                `Edited ${newsDay(p.updated_at)}`].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

/** "Nov 21 · Zettlemoyer, 6th-round pick": a transaction as the attach chips name it. */
function transactionLabel(t: Transaction, byId: Map<string, WpblPlayer>): string {
  const names = t.legs.map(l => l.kind === 'pick' ? pickLabel(l.round)
    : (l.move.player_id ? byId.get(l.move.player_id)?.name : null) ?? l.move.player_name ?? '')
  return `${newsDay(t.announced_on)} · ${names.filter(Boolean).join(', ')}`
}

/** The tag a transaction is attached by: its trade, or its one move. */
const transactionTag = (t: Transaction): NewsTagRef => t.trade && t.legs[0].move.trade_id
  ? { kind: 'trade', id: t.legs[0].move.trade_id }
  : { kind: 'move', id: String(t.legs[0].move.id) }

const ATTACH_LIMIT = 16

function Editor({ initial, slug, status, owner, isMine, players, teams, topics, moves, onClose, onSaved }: {
  initial: NewsDraft; slug: string | null; status: NewsStatus; owner: boolean; isMine: boolean
  players: WpblPlayer[] | null; teams: WpblTeam[]; topics: NewsTopic[]; moves: ReturnType<typeof useWpblRosterMoves>
  onClose: () => void; onSaved: (id: string) => void
}) {
  const [d, setD] = useState<NewsDraft>(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [preview, setPreview] = useState(false)
  const renderMention = useMentionRenderer(players, teams)
  const byId = useMemo(() => new Map((players ?? []).map(p => [p.id, p])), [players])
  const recent = useMemo(() => (moves ? transactions(moves).slice(0, ATTACH_LIMIT) : []), [moves])
  // A writer cannot edit a published story; the owner can, and each save files a revision.
  const locked = status === 'published' && !owner

  const has = (t: NewsTagRef) => d.tags.some(x => tagKey(x) === tagKey(t))
  const toggle = (t: NewsTagRef) => setD(x => ({ ...x, tags: has(t) ? x.tags.filter(y => tagKey(y) !== tagKey(t)) : [...x.tags, t] }))
  // Attaching a transaction also tags its players and teams, which the writer can take off again.
  const toggleTransaction = (t: Transaction) => {
    const tag = transactionTag(t)
    if (has(tag)) { toggle(tag); return }
    const extra: NewsTagRef[] = []
    for (const l of t.legs) {
      if (l.move.player_id) extra.push({ kind: 'player', id: l.move.player_id })
      extra.push({ kind: 'team', id: l.kind === 'pick' ? l.to : l.move.team_id })
    }
    setD(x => {
      const seen = new Set(x.tags.map(tagKey))
      const add = [tag, ...extra].filter(y => !seen.has(tagKey(y)) && seen.add(tagKey(y)))
      return { ...x, tags: [...x.tags, ...add] }
    })
  }

  const save = async (next?: NewsStatus) => {
    if (!d.title.trim()) { setMessage({ ok: false, text: 'Headline needed' }); return }
    setBusy(true); setMessage(null)
    const r: NewsWriteResult = locked ? { ok: true, id: d.id ?? undefined } : await saveNewsPost({ ...d, tags: tagsForSave(d.body, d.tags) })
    if (!r.ok) { setBusy(false); setMessage({ ok: false, text: r.error ?? 'Save failed' }); return }
    const id = r.id ?? d.id
    if (id) onSaved(id)
    if (next && id) {
      const s = await setNewsStatus(id, next)
      setBusy(false)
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
    onClose()
  }

  const mentioned = mentionsIn(d.body)
  const extraPlayers = d.tags.filter(t => t.kind === 'player')

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
        <Button onClick={onClose} disabled={busy}>‹ All stories</Button>
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'text.secondary' }}>{STATUS_LABEL[status]}</Typography>
        {slug && (
          <Box {...linkTo(storyPath(slug))} sx={{ ...UNSTYLED_LINK, fontSize: TYPE_SCALE.meta, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING }}>
            {status === 'published' ? 'View story ›' : 'Preview story ›'}
          </Box>
        )}
      </Box>
      <Box sx={{ display: 'grid', gap: 1.5 }}>
        <TextField label="Headline" value={d.title} disabled={locked} onChange={e => setD({ ...d, title: e.target.value })}
          slotProps={{ htmlInput: { maxLength: 140 } }} size="small" />
        <TextField label="Dek" helperText="One line under the headline" value={d.dek} disabled={locked}
          onChange={e => setD({ ...d, dek: e.target.value })} slotProps={{ htmlInput: { maxLength: 280 } }} size="small" />
        <ChipRow mb={0}>
          <FilterChip active={!preview} onClick={() => setPreview(false)}>Write</FilterChip>
          <FilterChip active={preview} onClick={() => setPreview(true)}>Preview</FilterChip>
        </ChipRow>
        {preview
          ? <Box sx={{ border: '1px solid', borderColor: 'outline', borderRadius: 2, p: 2, minHeight: '12rem' }}>
            <NewsBody body={d.body} renderMention={renderMention} />
          </Box>
          : <BodyEditor value={d.body} disabled={locked} players={players} teams={teams} onChange={body => setD(x => ({ ...x, body }))} />}
        {owner && (
          <TextField label="Correction" helperText="Shown on the story. Owner only" value={d.correction}
            onChange={e => setD({ ...d, correction: e.target.value })} slotProps={{ htmlInput: { maxLength: 500 } }} size="small" multiline />
        )}
      </Box>

      <SectionHeading info="What the story rests on: the league's, a team's or a player's own post, or where a named person said it. A transaction attached below brings its announcement with it.">
        Sources
      </SectionHeading>
      <SourceList sources={d.sources} disabled={locked} onChange={sources => setD(x => ({ ...x, sources }))} />

      <SectionHeading>Tags</SectionHeading>
      <TagLabel>Topics</TagLabel>
      <ChipRow mb={1.5}>
        {topics.map(t => <FilterChip key={t.slug} active={has({ kind: 'topic', id: t.slug })} disabled={locked}
          onClick={() => toggle({ kind: 'topic', id: t.slug })}>{t.label}</FilterChip>)}
      </ChipRow>
      <TagLabel>Teams</TagLabel>
      <ChipRow mb={1.5}>
        {teams.map(t => <FilterChip key={t.id} active={has({ kind: 'team', id: t.id })} disabled={locked}
          onClick={() => toggle({ kind: 'team', id: t.id })}>{t.name}</FilterChip>)}
      </ChipRow>
      <TagLabel>Players</TagLabel>
      <ChipRow mb={1}>
        {mentioned.filter(m => m.kind === 'player').map(m => (
          <FilterChip key={m.id} active disabled hint="Named in the text" onClick={() => { /* named in the text */ }}>{byId.get(m.id)?.name ?? m.text}</FilterChip>
        ))}
        {extraPlayers.map(t => (
          <FilterChip key={t.id} active disabled={locked} onClick={() => toggle(t)}>{byId.get(t.id)?.name ?? 'Player'} ×</FilterChip>
        ))}
      </ChipRow>
      {!locked && <PlayerTagSearch players={players} onPick={p => { if (!has({ kind: 'player', id: p.id })) toggle({ kind: 'player', id: p.id }) }} />}
      <TagLabel>Transaction</TagLabel>
      <ChipRow mb={1.5}>
        {recent.map(t => <FilterChip key={t.key} active={has(transactionTag(t))} disabled={locked}
          onClick={() => toggleTransaction(t)}>{transactionLabel(t, byId)}</FilterChip>)}
      </ChipRow>

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 3 }}>
        {!locked && <Button variant="contained" disabled={busy} onClick={() => save()}>Save</Button>}
        {isMine && status === 'draft' && <Button variant="outlined" disabled={busy} onClick={() => save('review')}>Send for review</Button>}
        {status === 'review' && <Button variant="outlined" disabled={busy} onClick={() => save('draft')}>Back to draft</Button>}
        {owner && status !== 'published' && <Button variant="outlined" disabled={busy} onClick={() => save('published')}>Publish</Button>}
        {owner && status === 'published' && <Button variant="outlined" disabled={busy} onClick={() => save('draft')}>Unpublish</Button>}
        {status !== 'published' && <Button color="error" disabled={busy} onClick={remove}>Delete</Button>}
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
function SourceList({ sources, disabled, onChange }: { sources: NewsSource[]; disabled: boolean; onChange: (s: NewsSource[]) => void }) {
  const set = (i: number, next: Partial<NewsSource>) => onChange(sources.map((s, j) => (j === i ? { ...s, ...next } : s)))
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      {sources.map((s, i) => {
        const bad = s.url.trim() !== '' && !/^https:\/\/\S+$/.test(s.url.trim())
        return (
          <Box key={i} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <TextField label="Address" value={s.url} disabled={disabled} size="small" sx={{ flex: '2 1 16rem' }}
              error={bad} helperText={bad ? 'Starts with https://' : undefined}
              onChange={e => set(i, { url: e.target.value })} slotProps={{ htmlInput: { maxLength: 500, inputMode: 'url' } }} />
            <TextField label="Label" placeholder={s.url.trim() && !bad ? sourceSite(s.url.trim()) : 'Site name'} value={s.label ?? ''}
              disabled={disabled} size="small" sx={{ flex: '1 1 10rem' }}
              onChange={e => set(i, { label: e.target.value })} slotProps={{ htmlInput: { maxLength: 80 } }} />
            {!disabled && <Button onClick={() => onChange(sources.filter((_, j) => j !== i))} aria-label={`Remove source ${i + 1}`}>Remove</Button>}
          </Box>
        )
      })}
      {!disabled && sources.length < SOURCE_LIMIT && (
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
function BodyEditor({ value, disabled, players, teams, onChange }: {
  value: string; disabled: boolean; players: WpblPlayer[] | null; teams: WpblTeam[]; onChange: (v: string) => void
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
      <TextField label="Story" value={value} disabled={disabled} inputRef={ref} multiline minRows={12} fullWidth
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
