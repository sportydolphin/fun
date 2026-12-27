import { useEffect, useMemo, useState } from 'react'
import { Box, Skeleton, Typography } from '@mui/material'
import WpblPage from '../WpblPage'
import { NEWS_MEASURE } from './ui'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { chromePx } from '../../ui/scale'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { setDynamicSeo } from '../../seo'
import { useAuth } from '../../AuthContext'
import { wpblPlayerPath, wpblTeamPath } from '../routes'
import type { WpblPlayer } from '../types'
import { useWpblRosterMoves } from '../useRosterMoves'
import { transactions } from '../offseason2027'
import { fetchNewsFeed, fetchNewsStory, fetchNewsStoryById, fetchNewsTopics, type NewsStory, type NewsTopic } from '../api/news'
import { STATUS_LABEL, canChangePost, draftOf } from './attach'
import { replaceAddress } from './address'
import { NewsBody } from './markdown'
import { Editor, sentBackLine } from './NewsDesk'
import { LoadFailed } from './LoadFailed'
import { NEWS_PAGE, newsAddress, newsStoryPath } from './paths'
import { Reactions } from './Reactions'
import { ReviewActions } from './ReviewActions'
import { Comments } from './Comments'
import { sourceLabel, storySources } from './sources'
import { StoryPlayers } from './StoryPlayers'
import { StoryRow } from './StoryRow'
import { expectedSubjects, hasSubjects, moreStories, otherPlayers, storySubjects } from './subjects'
import { NEWS_NAME, PreviewBanner, TestersOnlyChip, newsDay, newsLongDay, pillSx, useMentionRenderer, useNewsRoster } from './ui'
import { SHORT_WIDTH, VideoEmbed } from './VideoEmbed'
import { parseYouTube } from './youtube'

// One story, at /wpbl/news/<slug>. Two columns where there is room: the text, and beside it
// what the story is about. An upright Short takes the side column when there is one, since it left
// two thirds of the page empty above the text; otherwise the player card does. On a phone it is one
// column: the video, the text, then the card.

/** The feed's copy of each story (everything but its body), so opening one from the list draws its
 *  headline and video at once and only the text waits. */
const seen = new Map<string, NewsStory>()
export function rememberStories(stories: readonly NewsStory[]) {
  for (const s of stories) seen.set(s.slug, s)
}

const PARENT = { href: NEWS_PAGE, label: NEWS_NAME }
const MORE = 3
/** The side column when it holds the player card. */
const SIDE = chromePx(290)
/** A story with nothing beside it: a comfortable line, with the page's own gutters. */
const TEXT_ONLY = '42rem'

export function StoryView({ slug, canWrite, owner, startEditing }: { slug: string; canWrite: boolean; owner: boolean; startEditing: boolean }) {
  const [loaded, setStory] = useState<NewsStory | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const [feed, setFeed] = useState<NewsStory[] | null>(null)
  const [editing, setEditing] = useState(startEditing)
  const { user } = useAuth()
  const moves = useWpblRosterMoves()
  const { players, teams } = useNewsRoster()
  const renderMention = useMentionRenderer(players, teams)
  useEffect(() => {
    let live = true
    setStory(undefined)
    setFailed(false)
    fetchNewsStory(slug).then(s => {
      if (!live) return
      setStory(s)
      // An old ?story= link moves to the story's own path, and a story taken down moves back.
      if (s) {
        const edit = new URLSearchParams(window.location.search).has('edit')
        const address = newsAddress(s, edit)
        if (`${window.location.pathname}${window.location.search}` !== address) replaceAddress(address)
      }
    }).catch(() => { if (live) setFailed(true) })
    fetchNewsTopics().then(t => { if (live) setTopics(t) }).catch(() => { /* plain topic ids */ })
    fetchNewsFeed().then(f => { rememberStories(f); if (live) setFeed(f) }).catch(() => { if (live) setFeed([]) })
    return () => { live = false }
  }, [slug, attempt])

  // The headline is the tab's name, so two stories open side by side can be told apart. Kept out of
  // search while the page is a preview, as the route itself is (seo.ts).
  const story = loaded === undefined ? seen.get(slug) : loaded
  const title = story?.title
  const dek = story?.dek
  const path = story?.status === 'published' ? newsStoryPath(story.slug) : NEWS_PAGE
  useEffect(() => {
    if (!title) return
    setDynamicSeo({ path, seo: { title: `${title} | ${NEWS_NAME}`, description: dek || title, noindex: true } })
    return () => setDynamicSeo(null)
  }, [title, dek, path])

  // After an edit, read the story again by id: a draft's address follows its headline, so the slug in
  // the address may name nothing now. The address moves to the new slug without a new entry; the
  // page is keyed on the slug, so a new one starts it fresh, out of the editor.
  const stopEditing = () => {
    setEditing(false)
    reread()
  }
  function reread() {
    if (!loaded) return
    fetchNewsStoryById(loaded.id).then(s => {
      if (s && s.slug === slug) setStory(s)
      replaceAddress(s ? newsAddress(s) : NEWS_PAGE)
    }).catch(() => setFailed(true))
  }

  // The moves this story is about, drawn from the data rather than typed into the text.
  const related = useMemo(() => {
    if (!story || !moves) return null
    const keys = new Set(story.tags.flatMap(t => {
      if (t.kind === 'trade') return [`t:${t.id}`]
      if (t.kind !== 'move') return []
      const m = moves.find(x => String(x.id) === t.id)
      return [m?.trade_id ? `t:${m.trade_id}` : `m:${t.id}`]
    }))
    return transactions(moves).filter(t => keys.has(t.key))
  }, [story, moves])
  const subjects = useMemo(() => (story && related && players ? storySubjects(story, related, players) : null), [story, related, players])
  const more = useMemo(() => (story && feed ? moreStories(feed, story, MORE) : null), [story, feed])

  if (failed) {
    return (
      <WpblPage parent={PARENT} measure={TEXT_ONLY} title={NEWS_NAME}>
        <PreviewBanner />
        <LoadFailed what="Story" onRetry={() => setAttempt(n => n + 1)} />
      </WpblPage>
    )
  }

  if (loaded === null) {
    return (
      <WpblPage measure={NEWS_MEASURE} title={NEWS_NAME}>
        <PreviewBanner />
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mb: 2 }}>No story here.</Typography>
        <Box {...linkTo(NEWS_PAGE)} sx={{ ...UNSTYLED_LINK, fontWeight: 800, color: 'var(--wpbl-accent-fg)', ...FOCUS_RING }}>All news ›</Box>
      </WpblPage>
    )
  }

  const editable = !!loaded && canWrite && canChangePost(loaded, user?.id, owner)
  if (editing && editable) {
    return (
      <WpblPage measure={NEWS_MEASURE} title={loaded.kind === 'video' ? 'Edit video' : 'Edit story'}>
        <PreviewBanner />
        <Editor initial={draftOf(loaded)} slug={null} status={loaded.status} seen={loaded.updated_at} owner={owner}
          isMine={loaded.author_id === user?.id} sentBack={sentBackLine(loaded)} players={players} teams={teams} topics={topics} moves={moves}
          backLabel="‹ Story" onClose={stopEditing} onSaved={() => { /* read again on close */ }} />
      </WpblPage>
    )
  }

  const video = story ? parseYouTube(story.cover_url) : null
  const short = !!video?.short
  // Decided from the tags, not from what has loaded, so the columns never change under the reader.
  const about = !story || hasSubjects(story)
  const day = (story?.published_at ?? story?.updated_at ?? '').slice(0, 10)
  const card = about && <StoryPlayers subjects={subjects} expected={story ? expectedSubjects(story) : 1} players={players} teams={teams} day={day} />
  const side = short || about

  const lede = (
    <>
      {story?.dek && (
        <Typography sx={{ fontSize: TYPE_SCALE.title, lineHeight: 1.5, color: 'text.secondary' }}>{story.dek}</Typography>
      )}
      <Box sx={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.75, mt: 1.25, mb: 2.5, pb: 1.5,
        minHeight: '2rem', borderBottom: '1px solid', borderColor: 'divider',
      }}>
        <Typography component="div" sx={{ flex: 1, minWidth: 'min-content', fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary' }}>
          {story ? (
            <>
              {story.author && <Box component="span" sx={{ fontWeight: 800, color: 'text.primary' }}>{story.author.display_name}</Box>}
              {[story.author ? '' : null, story.published_at ? newsLongDay(story.published_at) : null,
                story.status === 'published' && story.edited_at ? `Updated ${newsDay(story.edited_at)}` : null,
                story.status !== 'published' ? STATUS_LABEL[story.status] : null].filter(x => x != null).join(' · ')}
            </>
          ) : <Skeleton width="9rem" />}
        </Typography>
        <TestersOnlyChip />
        {editable && <Box component="button" type="button" onClick={() => setEditing(true)} sx={pillSx()}>Edit</Box>}
      </Box>
      {loaded && editable && <ReviewActions key={`${loaded.id}:${loaded.updated_at}`} story={loaded} isMine={loaded.author_id === user?.id} onDone={reread} />}
    </>
  )

  return (
    // A span, so the page frame's title casing passes it by: a headline is the writer's own words
    // ("Benites re-signs", not "Benites Re-Signs"), where a page's name is a label.
    // Keyed on whether the story is known: opened cold, the page cannot tell whether a video leads it,
    // so its empty frame is replaced whole rather than having its pieces slide to their places.
    <WpblPage key={story ? 'story' : 'cold'} parent={PARENT} measure={side ? NEWS_MEASURE : TEXT_ONLY}
      title={<Box component="span" sx={{ display: 'block', fontSize: { xs: TYPE_SCALE.page, sm: TYPE_SCALE.headline }, lineHeight: 1.15 }}>
        {title ?? <Skeleton width="70%" />}
      </Box>}
      lede={lede}>
      <Box sx={{
        display: 'grid', columnGap: 5, rowGap: 2.5, alignItems: 'start', gridTemplateColumns: 'minmax(0, 1fr)',
        gridTemplateAreas: short ? '"side" "text" "foot"' : '"text" "side" "foot"',
        ...(side ? { '@media (min-width: 900px)': {
          gridTemplateColumns: `minmax(0, 1fr) ${short ? SHORT_WIDTH : SIDE}`, gridTemplateAreas: '"text side" "foot side"',
          // The side column spans both rows; without this a tall Short would stretch the text's row
          // and leave a gap above the sources.
          gridTemplateRows: 'auto 1fr',
        } } : {}),
      }}>
        {short && video && (
          <Box sx={{ gridArea: 'side', display: 'flex', justifyContent: 'center' }}><VideoEmbed video={video} title={story!.title} /></Box>
        )}
        <Box sx={{ gridArea: 'text', minWidth: 0 }}>
          {video && !short && <Box sx={{ mb: 2.5 }}><VideoEmbed video={video} title={story!.title} /></Box>}
          {loaded
            ? <NewsBody body={loaded.body} renderMention={renderMention} />
            : Array.from({ length: 5 }, (_, i) => <Typography key={i} sx={{ fontSize: TYPE_SCALE.title, lineHeight: 1.65 }}><Skeleton width={i === 4 ? '55%' : '100%'} /></Typography>)}
          {short && card && <Box sx={{ mt: 2.5, maxWidth: chromePx(420) }}>{card}</Box>}
        </Box>
        {!short && card && <Box sx={{ gridArea: 'side', minWidth: 0 }}>{card}</Box>}
        {/* Waits for the moves and players: the moves' announcements are among the sources, and landing
            later they pushed the tags down. */}
        {loaded && related && subjects && players && <Box sx={{ gridArea: 'foot', minWidth: 0 }}><StoryFoot story={loaded} related={related} others={otherPlayers(loaded, subjects, players)} players={players} teams={teams} topics={topics} /></Box>}
      </Box>

      {/* After the text, not beside its loading lines: how long a story runs is not known until it is
          here, and this list drawn first was pushed down the page by it. */}
      {loaded && <Box component="section" aria-labelledby="more-news" sx={{ mt: 4 }}>
        {(more == null || more.length > 0) && (
          <>
            <Typography id="more-news" component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mb: 0.5 }}>More News</Typography>
            <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {more
                ? more.map(s => <StoryRow key={s.id} story={s} teams={teams} />)
                : Array.from({ length: MORE }, (_, i) => (
                  <Box component="li" key={i} sx={{ py: 1.25 }}><Typography sx={{ fontSize: TYPE_SCALE.title }}><Skeleton width="60%" /></Typography></Box>
                ))}
            </Box>
          </>
        )}
        <Box {...linkTo(NEWS_PAGE)} sx={{ ...UNSTYLED_LINK, display: 'inline-block', mt: 1.5, fontWeight: 800, fontSize: TYPE_SCALE.body, color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }}>
          All news ›
        </Box>
      </Box>}
      {/* Last, since how many there are is not known until they land. A draft has no readers. */}
      {loaded?.status === 'published' && <Comments key={loaded.id} postId={loaded.id} />}
    </WpblPage>
  )
}

/** What follows the text: its sources on one line, its tags, and the reactions. A tagged player on
 *  the card is not listed again here; `others` are the ones who are not on it. */
function StoryFoot({ story, related, others, players, teams, topics }: {
  others: WpblPlayer[]; players: WpblPlayer[]
  story: NewsStory; related: Parameters<typeof storySources>[1]; teams: Parameters<typeof wpblTeamPath>[1]; topics: NewsTopic[]
}) {
  const sources = storySources(story.sources, related)
  const topicLabel = new Map(topics.map(t => [t.slug, t.label]))
  const tags = [...others.map(p => ({ key: `p:${p.id}`, label: p.name, href: wpblPlayerPath(p, players) })), ...story.tags.flatMap(t => {
    if (t.kind === 'team') {
      const tm = teams.find(x => x.id === t.id)
      return tm ? [{ key: `t:${t.id}`, label: tm.name, href: wpblTeamPath(tm, teams) }] : []
    }
    if (t.kind === 'topic') return [{ key: `c:${t.id}`, label: topicLabel.get(t.id) ?? t.id, href: `${NEWS_PAGE}?topic=${t.id}` }]
    return []
  })]
  return (
    <>
      {sources.length > 0 && (
        <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', overflowWrap: 'anywhere' }}>
          {sources.length === 1 ? 'Source: ' : 'Sources: '}
          {sources.map((src, i) => (
            <span key={src.url}>
              {i > 0 && ', '}
              <Box component="a" href={src.url} target="_blank" rel="noopener noreferrer nofollow" sx={{
                color: 'var(--wpbl-accent-fg)', fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: '0.15em', ...FOCUS_RING,
              }}>
                {sourceLabel(src)}
              </Box>
            </span>
          ))}
        </Typography>
      )}
      {tags.length > 0 && (
        <Box component="ul" aria-label="Tags" sx={{ listStyle: 'none', p: 0, m: 0, mt: 2, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {tags.map(l => <li key={l.key}><Box {...linkTo(l.href)} sx={pillSx()}>{l.label}</Box></li>)}
        </Box>
      )}
      {/* Only a published story takes reactions; a draft has no readers to react. */}
      {story.status === 'published' && <Reactions postId={story.id} />}
    </>
  )
}
