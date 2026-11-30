// The page the search box was opened on, as the empty box's first group: MLB's half of
// src/wpbl/searchContext.ts, which explains the idea.
//
// FROM WHAT IS ALREADY IN HAND. A player is offered only once the section holds the player's details
// (the card fetched them as it opened, through the same cache), and a club needs only its slug. A
// game is not offered: its clubs are in the game's feed, a read the box would wait on, and rows that
// land late push the whole box down.

import type { PaletteContext, PaletteContextRow } from './state/SearchBridgeContext'
import type { Player } from './types'
import { TEAM_BG } from './constants'
import { MLB_CLUBS, MLB_TEAMS_BASE, mlbClubById, mlbPlayerIdFromPath, mlbTeamPath } from './routes'
import { playerPartKey, type PlayerPart } from '../lib/playerParts'

const clubRow = (id: number, title: string): PaletteContextRow => ({
  key: `club-${id}`, title, href: mlbTeamPath(id),
  avatar: { imageUrl: `https://www.mlbstatic.com/team-logos/team-cap-on-dark/${id}.svg`, bg: TEAM_BG[id], fit: 'contain' },
})

const part = (p: PlayerPart, title: string): PaletteContextRow =>
  ({ key: `part-${p}`, title, icon: 'part', scrollTo: playerPartKey(p) })

/** `player` is the section's copy of the player the card is showing, or null while it has none. */
export function mlbPageContext(pathname: string, player: Player | null): PaletteContext | null {
  const id = mlbPlayerIdFromPath(pathname)
  if (id != null) {
    if (!player || player.id !== id) return null
    const pitches = player.primaryPosition?.type === 'Pitcher' || player.primaryPosition?.abbreviation === 'TWP'
    const surname = player.fullName.trim().split(/\s+/).pop() ?? player.fullName
    const club = player.currentTeam?.id ? mlbClubById(player.currentTeam.id) : undefined
    return {
      label: player.fullName,
      rows: [
        { key: 'compare', title: 'Compare with…', icon: 'compare', fill: `${surname} vs ` },
        part('splits', 'Splits'),
        part('log', 'Game log'),
        ...(pitches ? [part('pitches', 'Pitch mix')] : []),
        // Under All stats, which a search for it now opens (StatSummary), so it can be offered.
        part('advanced', 'Advanced stats'),
        part('fielding', 'Fielding'),
        ...(club ? [clubRow(club.id, club.name)] : []),
      ],
    }
  }

  const p = pathname.replace(/\/+$/, '')
  if (p.startsWith(`${MLB_TEAMS_BASE}/`)) {
    const club = MLB_CLUBS.find(c => c.slug === p.slice(MLB_TEAMS_BASE.length + 1))
    if (!club) return null
    return {
      label: club.name,
      rows: [
        { key: 'roster', title: 'Roster', icon: 'part', scrollTo: 'roster' },
        { key: 'schedule', title: 'Schedule', icon: 'part', scrollTo: 'schedule' },
        { key: 'leaders', title: 'Team leaders', icon: 'part', scrollTo: 'leaders' },
        { key: 'standings', title: 'Division standings', icon: 'part', scrollTo: 'standings' },
      ],
    }
  }
  return null
}
