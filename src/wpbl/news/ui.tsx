import { useCallback, useEffect, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { TeamBadge, TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { chromePx } from '../../ui/scale'
import { usePhoneLayout } from '../../ui/ModalShell'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { wpblPlayerPath, wpblTeamPath } from '../routes'
import { fetchWpblAllPlayers, fetchWpblTeams, getCachedWpblAllPlayers, getCachedWpblTeams } from '../api'
import type { WpblPlayer, WpblTeam } from '../types'
import type { RenderMention } from './markdown'
import type { NewsStory } from '../api/news'
import { moveLabel, pickLabel, type Transaction } from '../offseason2027'
import { VideoThumb } from './VideoEmbed'
import { parseYouTube } from './youtube'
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

/** What a transaction was, in a few words: "Denae Benites, Re-signed". */
export function transactionSummary(t: Transaction, players: readonly WpblPlayer[] | null): string {
  const byId = new Map((players ?? []).map(p => [p.id, p]))
  const names = t.legs.map(l => l.kind === 'pick' ? pickLabel(l.round)
    : (l.move.player_id ? byId.get(l.move.player_id)?.name : null) ?? l.move.player_name ?? '').filter(Boolean).join(', ')
  const what = t.legs.length > 1 ? 'Trade' : t.legs[0] && t.legs[0].kind !== 'pick' ? moveLabel(t.legs[0].move) : 'Trade'
  return `${names}, ${what}`
}

/** One line naming a transaction a story is about: "Nov 21 · Denae Benites, Re-signed". */
export const transactionLine = (t: Transaction, players: readonly WpblPlayer[] | null): string =>
  `${newsDay(t.announced_on)} · ${transactionSummary(t, players)}`

/** The pill every WPBL NOW action wears (Edit on a row or a story, New), so the page's controls read
 *  as one set rather than MUI's capitalized buttons beside small pills. `primary` is filled. */
export const pillSx = (primary = false) => ({
  ...UNSTYLED_LINK, cursor: 'pointer', flexShrink: 0, display: 'inline-flex', alignItems: 'center',
  px: 1.25, py: 0.375, borderRadius: 999, border: '1px solid', font: 'inherit',
  fontSize: TYPE_SCALE.meta, fontWeight: 800, ...FOCUS_RING,
  ...(primary
    ? { borderColor: 'var(--wpbl-accent-solid)', bgcolor: 'var(--wpbl-accent-solid)', color: '#fff', ...hoverOnly({ filter: 'brightness(1.08)' }) }
    : { borderColor: 'outline', bgcolor: 'transparent', color: 'text.primary', ...hoverOnly({ bgcolor: 'action.hover' }) }),
}) as const

/** A story in a list, laid out as a move's row is: the day, the team, then the headline, dek and
 *  byline and the moves it is about; at the right, its video's thumbnail with `action` (a writer's
 *  Edit) under it. Stacked rather than side by side, so on a phone the headline keeps the width. */
export function StoryRow({ story, teams, moves = [], players = null, onOpen, action }: {
  story: NewsStory; teams: WpblTeam[]; moves?: Transaction[]; players?: WpblPlayer[] | null; onOpen?: () => void
  action?: React.ReactNode
}) {
  const team = storyTeam(story, teams)
  const video = parseYouTube(story.cover_url)
  const href = storyPath(story.slug)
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
