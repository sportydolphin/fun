// What each team has and lacks before the 2027 draft: the Rosters table on /wpbl/draft and on
// /wpbl/rosters. Everything is a count of the moves; nothing here ranks a need or says whom to take.
//
// A PLAYER COUNTS AT EVERY POSITION THEY FILL, so the counts add up to more than the roster. One
// position each hid half of what a team has: filed under the position each played most in 2026,
// Boston had no pitcher and no catcher, with Alli Schroder and Kate Blunt pitching for it and Alyssa
// Zettlemoyer listed as its catcher.
import {
  rosterBoards, rosterCount, openPicks, ROSTER_SIZE, DRAFT_POOL_RETURNING,
  type BoardPlayer,
} from './offseason2027'
import { nameKey } from './draftBoard'
import { nameAtStage } from '../ui/names'
import type { WpblPlayer, WpblRosterMove } from './types'

export type NeedGroup = 'P' | 'C' | 'IF' | 'OF'
export const NEED_GROUPS: readonly { key: NeedGroup; label: string }[] = [
  { key: 'P', label: 'Pitchers' }, { key: 'C', label: 'Catchers' }, { key: 'IF', label: 'Infielders' }, { key: 'OF', label: 'Outfielders' },
]

const GROUP_OF: readonly [NeedGroup, RegExp][] = [
  ['P', /^(P|[RL]HP|SP|RP)$/], ['C', /^C$/], ['IF', /^(1B|2B|3B|SS|IF)$/], ['OF', /^(LF|CF|RF|OF)$/],
]

/** The labels in a listing: "RHP/OF" and "RHP, UTL" both hold two. */
export const positionParts = (listing: string): string[] =>
  listing.toUpperCase().split(/[/,]/).map(s => s.trim()).filter(Boolean)

/** Each group a listing names. "UTL" and "DH" name none, so they are left out rather than guessed at. */
export function listedGroups(listing: string): NeedGroup[] {
  const parts = positionParts(listing)
  return GROUP_OF.filter(([, re]) => parts.some(p => re.test(p))).map(([g]) => g)
}

/**
 * Where each player really played in the 2026 regular season: 'P' at 8 innings (24 outs) or more, and
 * a position group at 4 games or more (positions.ts's MIN_FIELDED_GAMES). Eight innings is where the
 * season left a gap: nobody a team kept has between 14 outs and 26.
 *
 * PINNED because the season is over and the stored season rows hold only a player's main position.
 * The alternative is every box score line of the season, read by each visitor to count to four.
 * Only the players the draft pool does not list: a pool player counts where the league listed them, so a
 * line here for one would never be read.
 * Taken Dec 22, 2026 from wpbl_batting_lines.position (each part of a "p/cf" line, games with
 * game_type 'regular') and wpbl_player_seasons' pitching outs.
 */
export const PLAYED_2026: Readonly<Record<string, string>> = {
  '9e22846e-a73a-4202-a359-1a71138c5105': 'C', // Alexia Jorge
  'fcd8d5a1-1c4b-4b67-9ad9-c7ba7c55b767': 'P IF', // Alli Schroder
  'ff1f001e-32ac-442d-b3aa-6bde77fec86c': 'IF', // Alyssa Zettlemoyer
  'e3fd76c1-cb78-49dd-aaa6-6539de34fb5e': 'IF', // Amanda Gianelloni
  '6d7b3ded-045e-4e4e-8028-5c52f68b4e7c': 'IF', // Amira Hondras
  'd7cbd347-2d86-4475-9795-e7cba7c41048': 'IF', // Andréanne Leblanc
  '030a471e-8821-481c-a1e1-aa3f3789e46e': 'IF OF', // Ashton Lansdell
  '4d34311c-b7d6-44da-9614-b5ad954ddc59': 'P', // Ayami Sato
  '47f9e26e-902a-4417-9863-8475342d8361': 'P IF', // Ayuri Shimano
  'dbc25b77-a599-4435-938a-98771be94a95': 'P OF', // Claire Eccles
  'ea0925c9-1c81-44e5-9c86-fe0f12650161': 'P IF', // Claire O'Sullivan
  '1142dad3-3520-48f2-94ea-78346f4d177c': 'C', // Denae Benites
  '0804b1b9-5e38-46e3-a315-84f346728810': 'IF', // Denver Bryant
  '2f152cdb-59b0-4174-954a-33fcf0ca635e': 'P IF', // Emi Saiki
  '0e35359f-568d-476c-958e-b064e207f98d': 'P', // Jaida Lee
  '4939d32c-ba47-4586-b224-e658c5ac2309': 'P C OF', // Jamie Mackay
  '62eacc29-4f39-47a9-813a-2af511d966da': 'P IF OF', // Jill Albayati
  'a3e2fed6-6ce7-497e-9a75-00890c296473': 'IF', // Joely Leguizamon
  '7c45753e-a682-4cad-b5ae-78d9321a9bc8': 'IF OF', // Jua Park
  '8d6f2f81-c06b-4ba4-a567-4c6f92b1d049': 'P IF', // Kate Blunt
  '3d9e02a6-e25d-45d6-a1bb-dec4ed8ae238': 'IF', // Keira Izumi
  '4e6a118d-d3ab-485c-bedf-20c6446d7aa6': 'P OF', // Kelsie Whitmore
  '183f0df8-1a02-46a4-84c5-90f54638cab8': 'IF', // Kylee Lahners
  '8d2247b5-dc50-42c5-9397-0a75bb7aec94': 'OF', // Lexi Hastings
  '5bec741f-1040-413f-845d-797eb267bda7': 'P', // Liz Gilder
  'e7e6d277-d3cc-4e63-a4b2-f1e487271cd6': 'IF', // Madison Willan
  '8b3b62b9-067c-4491-bf0a-296604f24e53': 'C', // Maggie Foxx
  'bcdea34a-c9f1-41c6-b9f8-66360cb33bee': 'P', // Meggie Meidlinger
  'b086f8bc-b388-43fd-8fdf-a2aec9a461ed': 'P OF', // Michelle Roche
  '288b2108-b1c2-4185-b108-3dc838aae072': 'OF', // Mo'ne Davis
  '18019f8d-ab94-4907-ae5b-2b45c7aeb379': 'OF', // Molly Paddison
  'c677026f-8113-4481-becc-13995c2a56de': 'OF', // Natsuki Yonetani
  '0d5608f1-e966-4c4d-b495-5f770792cf21': 'P', // Rakyung Kim
  '714e2edf-ecb8-4093-a2bb-acd7e162a1a7': 'C', // Samantha Gutierrez
  '2b5cf290-d11d-4676-8a67-38c74aa3ba52': 'OF', // Skylar Kaplan
  '9c5549a7-9f10-4278-a84d-81fb6e80cb86': 'OF', // Ticara Geldenhuis
  '69a50af7-c4ed-4758-b2e6-cceaf9d83473': 'IF', // Valerie Perez
}

const POOL_POS = new Map(DRAFT_POOL_RETURNING.map(r => [r.id, r.pos]))

/** The groups a player counts in. A player the league listed for the draft counts where it listed
 *  them, which is what a team drafts them as; anyone else where they are listed or played in 2026. */
export function groupsOf(p: Pick<WpblPlayer, 'id' | 'position'>): NeedGroup[] {
  const pool = POOL_POS.get(p.id)
  if (pool) return listedGroups(pool)
  const all = new Set([...listedGroups(p.position ?? ''), ...(PLAYED_2026[p.id] ?? '').split(' ')])
  return NEED_GROUPS.map(g => g.key).filter(g => all.has(g))
}

/** The teams with the fewest players at a position, or none when all four have the same. */
export function fewestAt(needs: readonly TeamNeed[], g: NeedGroup): ReadonlySet<string> {
  const low = Math.min(...needs.map(t => t.groups[g].length))
  const at = needs.filter(t => t.groups[g].length === low)
  return new Set(at.length === needs.length ? [] : at.map(t => t.teamId))
}

export interface NeedPlayer { key: string; short: string; player: WpblPlayer }

export interface TeamNeed {
  teamId: string
  /** Everyone on the 2027 roster so far, and how many of them were kept rather than drafted or signed. */
  roster: number
  kept: number
  /** Roster spots still open. */
  open: number
  /** Picks held and not yet used. */
  picks: number
  groups: Record<NeedGroup, NeedPlayer[]>
}

/** Each team in draft order. */
export function teamNeeds(moves: readonly WpblRosterMove[], players: readonly WpblPlayer[]): TeamNeed[] {
  const byId = new Map(players.map(p => [p.id, p]))
  // A drafted pool addition has no wpbl_players id, so its move carries only the name.
  const byName = new Map(players.map(p => [nameKey(p.name), p]))
  const find = (b: BoardPlayer) => b.playerId ? byId.get(b.playerId) : b.name ? byName.get(nameKey(b.name)) : undefined
  return rosterBoards(moves).map(b => {
    const on = [...b.kept, ...b.drafted, ...b.signed].flatMap(r => { const p = find(r); return p ? [p] : [] })
    const roster = rosterCount(b)
    return {
      teamId: b.teamId, roster, kept: b.kept.length, open: Math.max(0, ROSTER_SIZE - roster),
      picks: openPicks(moves, b.teamId).length,
      groups: Object.fromEntries(NEED_GROUPS.map(({ key }) => [key, named(on.filter(p => groupsOf(p).includes(key)))])) as TeamNeed['groups'],
    }
  })
}

/** Last names in order, the ones who play nowhere else first; two of a name keep their initial. */
function named(players: readonly WpblPlayer[]): NeedPlayer[] {
  const short = (p: WpblPlayer) => nameAtStage(p.name, Infinity)   // "F. Last", the last stage a name has
  const last = (p: WpblPlayer) => short(p).replace(/^\S\. /, '')
  const count = new Map<string, number>()
  for (const p of players) count.set(last(p), (count.get(last(p)) ?? 0) + 1)
  return [...players]
    .sort((a, b) => groupsOf(a).length - groupsOf(b).length || last(a).localeCompare(last(b)))
    .map(p => ({ key: p.id, player: p, short: count.get(last(p))! > 1 ? short(p) : last(p) }))
}
