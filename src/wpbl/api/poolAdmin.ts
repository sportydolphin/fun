// /admin → Rosters, the draft pool's additions: the writes, and the World Cup people to pick from.
// Apart from pool.ts, which players.ts reads, so the two do not import each other.

import { supabase } from '../../lib/supabase'
import { fetchAllPaged, ownerWrite } from './core'
import { forgetWpblAllPlayers } from './players'

/** A World Cup person to pick for an addition: the shelf, which only the site owner can read. */
export interface WbscShelfPerson { person_id: string; name: string; country: string | null }

export async function readWbscShelf(): Promise<WbscShelfPerson[]> {
  return fetchAllPaged<WbscShelfPerson>('readWbscShelf', (from, to) =>
    supabase.from('wbsc_person_world_cups').select('person_id,name,country')
      .order('person_id', { ascending: true }).range(from, to) as unknown as PromiseLike<{ data: WbscShelfPerson[] | null; error: unknown }>)
}

/** A scouting hub person with a regional national-team line, for an addition's National team. */
export interface RegionalPerson { id: string; name: string; country: string | null }

// About 700 today: paged all the same, since PostgREST caps an RPC's rows at 1000 in silence too.
export function readRegionalPeople(): Promise<RegionalPerson[]> {
  return fetchAllPaged<RegionalPerson>('readRegionalPeople', (from, to) =>
    supabase.rpc('admin_pool_regional_people').order('id', { ascending: true }).range(from, to) as unknown as PromiseLike<{ data: RegionalPerson[] | null; error: unknown }>)
}

export interface WpblPoolAdditionInput {
  name: string
  position: string | null
  wbsc_person_id: string | null
  /** Left out on a new row to let the database match by exact name. */
  scout_person_id?: string | null
  source_url: string | null
  announced_on: string
}

export async function saveWpblPoolAddition(row: WpblPoolAdditionInput, id?: string): Promise<boolean> {
  const ok = await ownerWrite('saveWpblPoolAddition', () => id
    ? supabase.from('wpbl_draft_pool_additions').update(row).eq('id', id)
    : supabase.from('wpbl_draft_pool_additions').insert(row))
  if (ok) forgetWpblAllPlayers()
  return ok
}

export async function deleteWpblPoolAddition(id: string): Promise<boolean> {
  const ok = await ownerWrite('deleteWpblPoolAddition', () => supabase.from('wpbl_draft_pool_additions').delete().eq('id', id))
  if (ok) forgetWpblAllPlayers()
  return ok
}
