import { Box, Typography } from '@mui/material'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { chromePx } from '../../ui/scale'
import { usePhoneLayout } from '../../ui/ModalShell'
import type { NewsStory } from '../api/news'
import type { Transaction } from '../offseason2027'
import type { WpblPlayer, WpblTeam } from '../types'
import { VideoThumb } from './VideoEmbed'
import { parseYouTube } from './youtube'
import { newsAddress } from './paths'
import { newsDay, storyTeam, transactionLine } from './ui'

// Its own module, apart from ui.tsx, because Home's WPBL NOW card imports ui.tsx and loads on a
// cold /wpbl: the row's thumbnail and phone layout would otherwise ride along on every first load,
// which took the size budget over in CI (Dec 20, 2026).

/** A story in a list, laid out as a move's row is: the day, the team, then the headline, dek and
 *  byline and the moves it is about; at the right, its video's thumbnail with `action` (a writer's
 *  Edit) under it. Stacked rather than side by side, so on a phone the headline keeps the width. */
export function StoryRow({ story, teams, moves = [], players = null, onOpen, action }: {
  story: NewsStory; teams: WpblTeam[]; moves?: Transaction[]; players?: WpblPlayer[] | null; onOpen?: () => void
  action?: React.ReactNode
}) {
  const team = storyTeam(story, teams)
  const video = parseYouTube(story.cover_url)
  const href = newsAddress(story)
  // On a phone a wide video goes under the text, across the text's column: beside it, with the day,
  // the badge and Edit, it left a headline about 150px and wrapped every line. A Short stays at the
  // right, being narrow. Asked of usePhoneLayout, not the viewport, for the desktop side panel.
  const phone = usePhoneLayout()
  const below = !!video && !video.short && phone
  const beside = video && !below ? video : null
  return (
    <Box component="li" sx={{
      display: 'flex', gap: 1, alignItems: 'flex-start',
      borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 },
    }}>
      <Box {...linkTo(href, onOpen)} sx={{
        ...UNSTYLED_LINK, display: 'flex', gap: 1, flex: 1, minWidth: 0, py: 1.25, px: 0.75, mx: -0.75, borderRadius: 1.5,
        ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
      }}>
        <Typography sx={{ width: '3.25rem', flexShrink: 0, pt: 0.25, fontSize: TYPE_SCALE.meta, fontWeight: 700, color: 'text.secondary' }}>
          {story.published_at ? newsDay(story.published_at) : ''}
        </Typography>
        {team ? <TeamBadge team={team} size={22} /> : <Box aria-hidden sx={{ width: '1.375rem', flexShrink: 0 }} />}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="h3" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800, lineHeight: 1.3 }}>{story.title}</Typography>
          {story.dek && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mt: 0.25 }}>{story.dek}</Typography>}
          {story.author && (
            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.5, fontWeight: 700 }}>{story.author.display_name}</Typography>
          )}
          {moves.map(t => (
            <Typography key={t.key} sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.25 }}>{transactionLine(t, players)}</Typography>
          ))}
          {below && video && <Box sx={{ mt: 1, width: `min(100%, ${chromePx(280)})` }}><VideoThumb video={video} /></Box>}
        </Box>
      </Box>
      {(beside || action) && (
        <Box sx={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 0.75, py: 1.25, flexShrink: 0,
          // The column sets the thumbnail's width; sized by its content, the two would wait on each other.
          width: !beside ? 'auto' : beside.short ? chromePx(52) : `min(30%, ${chromePx(128)})`,
        }}>
          {/* The thumbnail opens the story too. Out of the tab order and hidden from a screen reader:
              the headline is the same link, and one stop per story is enough. */}
          {beside && (
            <Box {...linkTo(href, onOpen)} tabIndex={-1} aria-hidden sx={{ ...UNSTYLED_LINK, display: 'flex', justifyContent: 'flex-end', width: '100%' }}>
              <VideoThumb video={beside} />
            </Box>
          )}
          {action}
        </Box>
      )}
    </Box>
  )
}
