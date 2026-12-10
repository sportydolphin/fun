// The lit search row's sheet, warmed before Enter (CommandPalette's `warmPick`, useWpblSearch).
// A module of its own, loaded on the first row lit, so none of it rides in the section's first
// load: that budget (.size-limit.js) had 102 bytes to spare less than this needed (Dec 10, 2026).
import { wpblGamePath, wpblPlayerPath } from './routes'
import type { EraBasis } from './stats'
import type { WpblGame, WpblPlayer, WpblTeam } from './types'

export interface WarmContext {
  games: WpblGame[]
  players: WpblPlayer[]
  teams: WpblTeam[]
  fmtEra: (v: number | null) => string
  eraBasis: EraBasis
}

// Every sheet's link, built once per roster and schedule on the first row lit, since each slug is
// judged against all of them (wpblGameSlug, wpblPlayerSlug).
let held: { games: WpblGame[]; players: WpblPlayer[]; teams: WpblTeam[]; at: Map<string, WpblGame | WpblPlayer> } | null = null

/** Starts the reads and code of the sheet `href` opens: a game's box score and chart, a player's card. */
export function warmSheet(href: string, { games, players, teams, fmtEra, eraBasis }: WarmContext): void {
  if (!held || held.games !== games || held.players !== players || held.teams !== teams) {
    const at = new Map<string, WpblGame | WpblPlayer>()
    for (const g of games) at.set(wpblGamePath(g, teams, games), g)
    for (const p of players) at.set(wpblPlayerPath(p, players), p)
    held = { games, players, teams, at }
  }
  const hit = held.at.get(href.split(/[?#]/)[0])
  if (!hit) return
  if ('home_team_id' in hit) {
    void import('./gameDetail/GameDetailModal').then(m => m.warmGame(hit)).catch(() => {})
  } else {
    void import('./player/usePlayerReads').then(m => m.warmPlayer(hit, { schedule: games, players, teams, fmtEra, eraBasis })).catch(() => {})
  }
}
