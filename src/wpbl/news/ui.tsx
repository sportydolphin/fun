import { useCallback, useEffect, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { wpblPlayerPath, wpblTeamPath } from '../routes'
import { fetchWpblAllPlayers, fetchWpblTeams, getCachedWpblAllPlayers, getCachedWpblTeams } from '../api'
import type { WpblPlayer, WpblTeam } from '../types'
import type { RenderMention } from './markdown'
import type { NewsStory } from '../api/news'
import { NEWS_PAGE } from './paths'

// Pieces every WPBL NOW surface shares: the preview marks, mention links, a story's line.

/** The masthead, in one place, so a rename is one line. */
export const NEWS_NAME = 'WPBL NOW'

/** The small mark on a card or a heading while the desk is a tester preview. */
export function TestersOnlyChip() {
  return (
    <Box component="span" sx={{
      display: 'inline-flex', alignItems: 'center', px: 0.75, py: 0.125, borderRadius: 999,
      border: '1px solid', borderColor: 'outline', fontSize: TYPE_SCALE.caption, fontWeight: 800,
      letterSpacing: '0.04em', textTransform: 'uppercase', color: 'text.secondary', whiteSpace: 'nowrap',
    }}>
      Testers only
    </Box>
  )
}

/** The line at the top of every WPBL NOW page while it is a preview, so no tester wonders whether a
 *  story is live. */
export function PreviewBanner() {
  return (
    <Box role="note" sx={{
      mb: 2, px: 1.5, py: 1, borderRadius: 2, border: '1px solid', borderColor: 'outline',
      bgcolor: 'action.hover', fontSize: TYPE_SCALE.body, fontWeight: 700,
    }}>
      Preview. Testers only, not public yet.
    </Box>
  )
}

/** Every player and team, for mention links and the tag pickers. Cached reads first. */
export function useNewsRoster(): { players: WpblPlayer[] | null; teams: WpblTeam[] } {
  const [players, setPlayers] = useState<WpblPlayer[] | null>(() => getCachedWpblAllPlayers())
  const [teams, setTeams] = useState<WpblTeam[]>(() => getCachedWpblTeams() ?? [])
  useEffect(() => {
    let live = true
    fetchWpblAllPlayers().then(p => { if (live) setPlayers(p) }).catch(() => { if (live) setPlayers(p => p ?? []) })
    fetchWpblTeams().then(t => { if (live) setTeams(t) }).catch(() => { /* badges only */ })
    return () => { live = false }
  }, [])
  return { players, teams }
}

/** A mention drawn as a link to the player's or team's page, under their CURRENT name. A mention
 *  naming nobody (a merged-away id the tags have not caught up with) stays the writer's text. */
export function useMentionRenderer(players: WpblPlayer[] | null, teams: WpblTeam[]): RenderMention {
  return useCallback<RenderMention>((m, key) => {
    const linkSx = { color: 'var(--wpbl-accent-fg)', fontWeight: 700, textDecoration: 'none', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING }
    if (m.kind === 'player') {
      const p = players?.find(x => x.id === m.id)
      if (!p || !players) return <span key={key}>{m.text}</span>
      return <Box key={key} {...linkTo(wpblPlayerPath(p, players))} sx={linkSx}>{p.name}</Box>
    }
    const t = teams.find(x => x.id === m.id)
    if (!t) return <span key={key}>{m.text}</span>
    return <Box key={key} {...linkTo(wpblTeamPath(t, teams))} sx={linkSx}>{m.text}</Box>
  }, [players, teams])
}

export const storyPath = (slug: string) => `${NEWS_PAGE}?story=${encodeURIComponent(slug)}`

/** "Dec 5", from a timestamp or a day. */
export function newsDay(iso: string): string {
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00Z`) : new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(iso.length === 10 ? { timeZone: 'UTC' } : {}) })
}

/** The team a story is about, when it names exactly one: the badge its row carries. */
export function storyTeam(s: NewsStory, teams: WpblTeam[]): WpblTeam | undefined {
  const ids = s.tags.filter(t => t.kind === 'team').map(t => t.id)
  return ids.length === 1 ? teams.find(t => t.id === ids[0]) : undefined
}

/** A story in a list: headline, dek, byline and day. The whole row is the link. */
export function StoryRow({ story, teams, onOpen }: { story: NewsStory; teams: WpblTeam[]; onOpen?: () => void }) {
  const team = storyTeam(story, teams)
  return (
    <Box component="li" sx={{ borderTop: '1px solid', borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
      <Box {...linkTo(storyPath(story.slug), onOpen)} sx={{
        ...UNSTYLED_LINK, display: 'flex', gap: 1.25, py: 1.25, px: 0.75, mx: -0.75, borderRadius: 1.5,
        ...hoverOnly({ bgcolor: 'action.hover' }), ...FOCUS_RING,
      }}>
        {team ? <TeamBadge team={team} size={28} /> : <Box aria-hidden sx={{ width: '1.75rem', flexShrink: 0 }} />}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography component="h3" sx={{ fontSize: TYPE_SCALE.title, fontWeight: 800, lineHeight: 1.3 }}>{story.title}</Typography>
          {story.dek && <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mt: 0.25 }}>{story.dek}</Typography>}
          <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', mt: 0.5, fontWeight: 700 }}>
            {[story.author?.display_name, story.published_at ? newsDay(story.published_at) : null].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      </Box>
    </Box>
  )
}
