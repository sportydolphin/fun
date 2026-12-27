import { useEffect, useState } from 'react'
import { Box } from '@mui/material'
import { SectionHead } from '../cardParts'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { fetchNewsAbout, type NewsStory } from '../api/news'
import { StoryRow } from './StoryRow'
import { NEWS_PAGE } from './paths'
import { TestersOnlyChip, useNewsRoster } from './ui'

const ROWS = 3

/** The newest stories and videos tagged with a player or a team, on their page. Nothing when there
 *  are none. Drawn last on the page, so arriving late it moves nothing. */
export default function NewsAbout({ kind, id }: { kind: 'player' | 'team'; id: string }) {
  const [stories, setStories] = useState<NewsStory[]>([])
  const { teams } = useNewsRoster()
  useEffect(() => {
    let live = true
    setStories([])
    fetchNewsAbout(kind, id, ROWS).then(s => { if (live) setStories(s) }).catch(() => { /* no section */ })
    return () => { live = false }
  }, [kind, id])
  if (stories.length === 0) return null
  return (
    <Box component="section" aria-label="News" sx={{ mt: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <SectionHead title="News" />
        <TestersOnlyChip />
      </Box>
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {stories.map(s => <StoryRow key={s.id} story={s} teams={teams} />)}
      </Box>
      <Box {...linkTo(`${NEWS_PAGE}?${kind}=${encodeURIComponent(id)}`)} sx={{
        ...UNSTYLED_LINK, display: 'inline-block', mt: 1, fontWeight: 800, fontSize: TYPE_SCALE.meta,
        color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING,
      }}>
        All news ›
      </Box>
    </Box>
  )
}
