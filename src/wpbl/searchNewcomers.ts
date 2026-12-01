// Players on a 2027 roster who have never played in the league: a draft pick or a free agent, known
// only by the name on the move (wpbl_roster_moves.player_name, with no wpbl_players row behind it).
//
// THE SEARCH FOUND ONLY PLAYERS WITH A ROW. Draftees are the names readers will look up first when
// the 2027 draft is announced, and until the feed carries them in the spring they have no player row,
// no stats and no page: the box answered nothing for them (Nov 30, 2026). Each is found by name here,
// and the row opens the 2027 rosters page at the player's line on the team's card, which is the one
// place the site says anything about them.
//
// A name that matches a player who has a row is left out: once the move is pointed at the new row,
// or the feed brings a player of the same name, the player's own row answers, and a second row for
// the same person would read as two people.

import { foldName } from '../lib/fuzzyName'
import { rosterBoards, type BoardPlayer } from './offseason2027'
import type { WpblPlayer, WpblRosterMove } from './types'

export type NewcomerStanding = 'kept' | 'drafted' | 'signed' | 'released'

export interface Newcomer {
  /** The move's key for this player (offseason2027's `moveKey`), which the rosters page ids the line by. */
  key: string
  name: string
  /** The team whose card the player is on: the one that drafted, signed or released them. */
  teamId: string
  standing: NewcomerStanding
  round: number | null
  pick: number | null
  /** The move's announcement, YYYY-MM-DD. */
  announced: string
}

/** Every newcomer on a team's card, from the moves, less anyone a player row already answers for. */
export function newcomersFrom(moves: readonly WpblRosterMove[], players: readonly Pick<WpblPlayer, 'name'>[]): Newcomer[] {
  const known = new Set(players.map(p => foldName(p.name)))
  const out: Newcomer[] = []
  for (const board of rosterBoards(moves)) {
    const groups: [NewcomerStanding, readonly BoardPlayer[]][] = [
      ['kept', board.kept], ['signed', board.signed], ['drafted', board.drafted], ['released', board.released],
    ]
    for (const [standing, rows] of groups) {
      for (const r of rows) {
        if (r.playerId || !r.name || known.has(foldName(r.name))) continue
        out.push({ key: r.key, name: r.name, teamId: board.teamId, standing, round: r.move.draft_round, pick: r.move.draft_pick, announced: r.move.announced_on })
      }
    }
  }
  return out
}

/** The newcomers `query` names: every typed word the start of a word of the name, best fit first. */
export function matchNewcomers(query: string, list: readonly Newcomer[]): Newcomer[] {
  const typed = foldName(query).split(' ').filter(Boolean)
  if (!typed.length || typed.join('').length < 2) return []
  const scored = list.flatMap(n => {
    const words = foldName(n.name).split(' ').filter(Boolean)
    if (!typed.every(t => words.some(w => w.startsWith(t)))) return []
    // The whole name typed out ranks first, then a surname begun, then any word begun.
    const whole = foldName(n.name) === typed.join(' ') ? 2 : 0
    const surname = words[words.length - 1].startsWith(typed[typed.length - 1]) ? 1 : 0
    return [{ n, score: whole + surname }]
  })
  return scored.sort((a, b) => b.score - a.score || a.n.name.localeCompare(b.n.name)).map(x => x.n)
}

const STANDING_LABEL: Readonly<Record<NewcomerStanding, string>> = {
  kept: 'Acquired', drafted: 'Drafted', signed: 'Signed', released: 'Released',
}

/** The move as the desktop card heads it: "Drafted", with the team's name after it. */
export const newcomerStandingLabel = (n: Newcomer): string => STANDING_LABEL[n.standing]

/** The row's subtitle: what the move was, the round of a pick, and the team. "Drafted · Rd 2 · BOS". */
export function newcomerSubtitle(n: Newcomer): string {
  return [STANDING_LABEL[n.standing], n.round ? `Rd ${n.round}` : null, n.teamId].filter(Boolean).join(' · ')
}

/** The scroll request's name for the player's line on the rosters page (lib/sectionScroll.ts). */
export const rosterLinePart = (key: string): string => `roster-${key.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
