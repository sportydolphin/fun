// The page the search box was opened on, as the empty box's first group (Nov 30, 2026).
//
// THE LIKELIEST NEXT STEP IS ABOUT THE PAGE IN VIEW. A reader on Whitmore's page who opens the box
// mostly wants something about Whitmore: the game log, a comparison, the club. Linear and Raycast
// lead their empty boxes the same way. Before this the empty box was the same on every page.
//
// BUILT FROM WHAT THE SEARCH ALREADY HOLDS, never from a read: the roster, the clubs and the
// schedule. The group sits at the top of the box, so a row that arrived late would push every row
// under it down (src/CLAUDE.md, loading states). That is also why a game's players are not offered:
// they need the game's box score.

import type { PaletteContext, PaletteContextRow, SearchResultAvatar } from '../mlb/state/SearchBridgeContext'
import { playerPartKey, type PlayerPart } from '../lib/playerParts'
import { gameRow } from '../lib/gameRow'
import { wpblColor, wpblFullName, wpblLogo, wpblLogoFill, wpblSecondary } from './constants'
import {
  findWpblGameBySlug, findWpblPlayerBySlug, findWpblTeamBySlug, wpblGamePath, wpblGameSlugFromPath,
  wpblPlayerSlugFromPath, wpblSeriesPath, wpblTeamPath, wpblTeamSlugFromPath,
} from './routes'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

export interface WpblContextInput {
  players: readonly WpblPlayer[]
  teams: readonly WpblTeam[]
  games: readonly WpblGame[]
  /** The position label search rows show ("RHP", "3B"), which says whether the player pitches. */
  positionOf: (p: WpblPlayer) => string | null
  /** 'YYYY-MM-DD', for which game is next. */
  today: string
}

const PITCHER = /(?:^|[^A-Z])(?:P|RHP|LHP|SP|RP|TWP)(?:[^A-Z]|$)/
const HITTER = /(?:^|[^A-Z])(?:C|1B|2B|3B|SS|LF|CF|RF|OF|IF|DH|UT|TWP)(?:[^A-Z]|$)/

const clubAvatar = (id: string): SearchResultAvatar => ({
  imageUrl: wpblLogo(id) ?? undefined, fallbackText: id,
  bg: wpblColor(id), ring: wpblSecondary(id), fit: wpblLogoFill(id) ? 'cover' : 'contain', circle: true,
})

const part = (p: PlayerPart, title: string): PaletteContextRow =>
  ({ key: `part-${p}`, title, icon: 'part', scrollTo: playerPartKey(p) })

function gameText(g: WpblGame, teams: readonly WpblTeam[], schedule: readonly WpblGame[]) {
  const abbr = (id: string) => teams.find(t => t.id === id)?.abbr ?? id
  return gameRow({
    away: abbr(g.away_team_id), home: abbr(g.home_team_id),
    awayScore: g.away_score, homeScore: g.home_score, state: g.status, date: g.game_date,
    href: wpblGamePath(g, teams, schedule),
  })
}

/** The club's game a reader on its page most likely wants: one under way, else the next, else the
 *  last (the offseason's answer). */
function clubGame(teamId: string, games: readonly WpblGame[], today: string): WpblGame | null {
  const own = games.filter(g => g.home_team_id === teamId || g.away_team_id === teamId)
  const live = own.find(g => g.status === 'live')
  if (live) return live
  const next = own.filter(g => g.status === 'scheduled' && g.game_date >= today).sort((a, b) => a.game_date.localeCompare(b.game_date))[0]
  if (next) return next
  return own.filter(g => g.status === 'final').sort((a, b) => b.game_date.localeCompare(a.game_date))[0] ?? null
}

export function wpblPageContext(pathname: string, i: WpblContextInput): PaletteContext | null {
  const playerSlug = wpblPlayerSlugFromPath(pathname)
  if (playerSlug) {
    const p = findWpblPlayerBySlug(playerSlug, i.players)
    if (!p) return null
    const pos = i.positionOf(p) ?? ''
    const pitches = PITCHER.test(pos)
    // A player with no label yet is read as a hitter, the commoner card.
    const hits = HITTER.test(pos) || !pitches
    // The surname, the way readers type a name ("Whitmore vs"), so the comparison reads as typed.
    const surname = p.name.trim().split(/\s+/).pop() ?? p.name
    const team = p.team_id ? i.teams.find(t => t.id === p.team_id) : undefined
    return {
      label: p.name,
      rows: [
        { key: 'compare', title: 'Compare with…', icon: 'compare', fill: `${surname} vs ` },
        part('log', 'Game log'),
        ...(pitches ? [part('pitches', 'Pitch mix'), part('matchups', 'Matchups')] : []),
        ...(hits ? [part('spray', 'Hit locations')] : []),
        // Both under All stats, which a search for either now opens (StatSummary), so they can be
        // offered. Every player fields, pitchers included.
        part('advanced', 'Advanced stats'),
        part('fielding', 'Fielding'),
        ...(team ? [{ key: `club-${team.id}`, title: wpblFullName(team), avatar: clubAvatar(team.id), href: wpblTeamPath(team, i.teams) }] : []),
      ],
    }
  }

  const teamSlug = wpblTeamSlugFromPath(pathname)
  if (teamSlug) {
    const t = findWpblTeamBySlug(teamSlug, i.teams)
    if (!t) return null
    const g = clubGame(t.id, i.games, i.today)
    const row = g ? gameText(g, i.teams, i.games) : null
    return {
      label: wpblFullName(t),
      rows: [
        ...(row ? [{ key: 'game', title: row.title, subtitle: row.subtitle, icon: 'game' as const, href: row.href }] : []),
        { key: 'roster', title: 'Roster', icon: 'part', scrollTo: 'roster' },
        { key: 'stats', title: 'Team stats', icon: 'part', scrollTo: 'stats' },
        { key: 'schedule', title: 'Schedule', icon: 'part', scrollTo: 'schedule' },
      ],
    }
  }

  const gameSlug = wpblGameSlugFromPath(pathname)
  if (gameSlug) {
    const g = findWpblGameBySlug(gameSlug, i.games, i.teams)
    const away = g && i.teams.find(t => t.id === g.away_team_id)
    const home = g && i.teams.find(t => t.id === g.home_team_id)
    if (!g || !away || !home) return null
    const club = (t: WpblTeam): PaletteContextRow =>
      ({ key: `club-${t.id}`, title: wpblFullName(t), avatar: clubAvatar(t.id), href: wpblTeamPath(t, i.teams) })
    return {
      label: gameText(g, i.teams, i.games).title,
      rows: [
        club(away), club(home),
        { key: 'series', title: `${away.name} vs ${home.name}`, subtitle: 'Season series', icon: 'series', href: wpblSeriesPath(away, home, i.teams) },
      ],
    }
  }
  return null
}
