import { useCallback, useEffect, useState } from 'react'
import { Box } from '@mui/material'
import { TYPE_SCALE, FOCUS_RING, hoverOnly } from '../ui'
import { UNSTYLED_LINK, linkTo } from '../../nav'
import { wpblPlayerPath, wpblTeamPath } from '../routes'
import { fetchWpblAllPlayers, fetchWpblTeams, getCachedWpblAllPlayers, getCachedWpblTeams } from '../api'
import type { WpblPlayer, WpblTeam } from '../types'
import type { RenderMention } from './markdown'
import type { NewsStory } from '../api/news'
import { moveLabel, pickLabel, type Transaction } from '../offseason2027'
import { NEWS_PAGE } from './paths'
import { chromePx } from '../../ui/scale'

/** The feed, a story beside its card, and the editor: one column of posts, or a line of text plus a
 *  side column. The page's whole width would run a story's lines past comfortable. */
export const NEWS_MEASURE = chromePx(860)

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

/** "Dec 5, 2026": a story's own page, which is read long after its week. */
export const newsLongDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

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
