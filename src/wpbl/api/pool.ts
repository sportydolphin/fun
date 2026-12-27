// The 2027 draft pool's additions (wpbl_draft_pool_additions), as players.
//
// THEY JOIN THE NAME POOL, NOT THE ROSTER. fetchWpblAllPlayers is what every player link, slug,
// search and page resolves against, so an addition appended there gets all of those at once: a URL
// at /wpbl/players/<slug>, a search hit, the players index, the edge's 404 check. They carry no
// team, no feed id and no line, so nothing that counts a season or a team sees them, and
// rosterStatus keys on the pinned 2026 rosters, so they have no 2027 status either.
//
// THE FEED'S ROW WINS: an addition the roster already names is dropped (`poolOffRoster`).

import { supabase } from '../../lib/supabase'
import type { WpblPlayer } from '../types'
import type { WpblPlayerLinks } from '../playerLinks'
import type { InternationalEvent } from '../../intl/wbsc/international'
import { safe } from './core'
import { poolOffRoster } from '../shareEdge'

export interface WpblPoolAdditionRow {
  id: string
  name: string
  country: string | null
  position: string | null
  wbsc_person_id: string | null
  world_cup: InternationalEvent[] | null
  /** The scouting hub person (scout_people.id) whose regional lines `regional` copies. */
  scout_person_id: string | null
  /** Regional national-team events, copied by the same trigger as world_cup; null when none. */
  regional: InternationalEvent[] | null
  source_url: string | null
  announced_on: string
  created_at: string
  /** Approved pages elsewhere (wpbl_player_links). */
  links?: WpblPlayerLinks | null
}

export function readWpblPoolAdditions(): Promise<WpblPoolAdditionRow[]> {
  return safe('fetchWpblPoolAdditions', () =>
    supabase.from('wpbl_draft_pool_additions').select('*').order('announced_on', { ascending: true }).order('name', { ascending: true }),
    [] as WpblPoolAdditionRow[])
}

/** The additions as players, less any the roster already names. */
export function poolAsPlayers(rows: readonly WpblPoolAdditionRow[], roster: readonly WpblPlayer[]): WpblPlayer[] {
  return poolOffRoster(rows, roster).map((r): WpblPlayer => ({
    id: r.id, team_id: null, name: r.name, position: r.position,
    bats: null, throws: null, jersey_number: null, age: null, hometown: null, status: null,
    draft_round: null, draft_pick: null, bio: null, birth_date: null, birth_date_source: null, zodiac_sign: null,
    active: true, api_id: null, api_ids: [], team_as_of: null, created_at: r.created_at, links: r.links ?? null,
    pool: {
      country: r.country, source_url: r.source_url, announced_on: r.announced_on,
      world_cup: r.world_cup?.length ? r.world_cup : null,
      regional: r.regional?.length ? r.regional : null,
    },
  }))
}
