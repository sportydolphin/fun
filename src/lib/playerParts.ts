// The parts of a player's card the search can open it at: "Ohtani splits", "Whitmore game log".
//
// The search reads the words (src/league/finderParse.ts, `typedPart`), the section asks for the
// scroll as it opens the player (lib/sectionScroll.ts), and each card puts the anchor on the
// heading of that part. Each section lists only the parts its card draws, so a part one card lacks
// ("splits" on WPBL, which has none) opens the player at the top rather than asking for a scroll
// that waits for an element that never comes.
//
// `batting` and `pitching` are a role's section, asked for with a stat only that role records
// ("Sato era"): on a desktop the second role is a long scroll down, and on a phone it is the other
// pane of the pager.

import { requestSectionScroll, sectionAnchorId } from './sectionScroll'

export type PlayerPart = 'log' | 'splits' | 'pitches' | 'advanced' | 'fielding' | 'contract' | 'spray' | 'matchups' | 'percentiles' | 'batting' | 'pitching'

export const MLB_PLAYER_PARTS: ReadonlySet<PlayerPart> = new Set(['log', 'splits', 'pitches', 'advanced', 'fielding', 'contract', 'batting', 'pitching'])
export const WPBL_PLAYER_PARTS: ReadonlySet<PlayerPart> = new Set(['log', 'pitches', 'advanced', 'fielding', 'spray', 'matchups', 'percentiles', 'batting', 'pitching'])

/** A role's own section, which a row does not announce: for most players it is the top of the card. */
export const ROLE_PARTS: ReadonlySet<PlayerPart> = new Set(['batting', 'pitching'])

/** The scroll request's name for a part, `player-log`. */
export const playerPartKey = (part: PlayerPart): string => `player-${part}`

/** The element id the card's heading for the part carries. */
export const playerPartAnchor = (part: PlayerPart): string => sectionAnchorId(playerPartKey(part))

/** The part a player's address names in its fragment (`#fielding`), or null. */
export function partFromHash(hash: string): PlayerPart | null {
  const m = /^#([a-z]+)$/.exec(hash)
  return m && Object.prototype.hasOwnProperty.call(PLAYER_PART_LABEL, m[1]) ? m[1] as PlayerPart : null
}

const PLAYER_PAGE = /^\/(wpbl|mlb)\/players\/[^/]+\/?$/i

/**
 * A link to a part of a player's card, `/wpbl/players/denver-bryant#fielding`: the scroll is asked
 * for as the app starts, from the address it was opened at, because each section rewrites its
 * address as it mounts and the fragment is gone before the card could read it (the reason
 * wpbl/entryUrl.ts exists). It waits for the whole cold load, not one page's data.
 */
export function requestPartFromAddress(path: string, hash: string): PlayerPart | null {
  const section = PLAYER_PAGE.exec(path)?.[1]?.toLowerCase()
  const part = section ? partFromHash(hash) : null
  if (!part || !(section === 'wpbl' ? WPBL_PLAYER_PARTS : MLB_PLAYER_PARTS).has(part)) return null
  requestSectionScroll(playerPartKey(part), ENTRY_WAIT_MS)
  return part
}
const ENTRY_WAIT_MS = 20000

// The address the app was opened at, captured as this module is first evaluated (the shell imports
// it), before either section rewrites the address without its fragment.
const ENTRY = typeof window === 'undefined' ? null
  : { path: window.location.pathname.toLowerCase().replace(/\/+$/, ''), hash: window.location.hash }

/**
 * The part fragment a link arrived with, for the section to put back on that player's URL and no
 * other, so the address is still the link that was shared. `url` may carry a query.
 */
export function partFragmentFor(url: string): string {
  if (!ENTRY || !partFromHash(ENTRY.hash)) return ''
  return url.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '') === ENTRY.path ? ENTRY.hash : ''
}

/** How a palette row says where the player will open. */
export const PLAYER_PART_LABEL: Record<PlayerPart, string> = {
  log: 'game log', splits: 'splits', pitches: 'pitch mix', advanced: 'advanced stats',
  fielding: 'fielding', contract: 'contract', spray: 'hit locations', matchups: 'matchups', percentiles: 'percentiles',
  batting: 'batting', pitching: 'pitching',
}
