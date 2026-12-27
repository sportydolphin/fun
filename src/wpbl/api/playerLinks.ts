// /admin → Rosters, player links: the owner's reads and writes. Readers get the approved links on
// the player's own row (`links`), never from here.

import { supabase } from '../../lib/supabase'
import { fetchAllPaged, ownerWrite } from './core'
import { forgetWpblAllPlayers } from './players'
import type { LinkNetwork } from '../playerLinks'
import type { PlayerLinkRow } from '../derive/playerLinkSync'

export function readPlayerLinkRows(): Promise<PlayerLinkRow[]> {
  return fetchAllPaged<PlayerLinkRow>('readPlayerLinkRows', (from, to) =>
    supabase.from('wpbl_player_links').select('player_id,network,url,manual,proposed_url,reviewed_url,problem')
      .order('player_id', { ascending: true }).order('network', { ascending: true })
      .range(from, to) as unknown as PromiseLike<{ data: PlayerLinkRow[] | null; error: unknown }>)
}

const wrote = (ok: boolean): boolean => { if (ok) forgetWpblAllPlayers(); return ok }

export async function approvePlayerLinks(rows: readonly PlayerLinkRow[]): Promise<boolean> {
  const p_links = rows.map(({ player_id, network, proposed_url }) => ({ player_id, network, proposed_url }))
  return wrote(await ownerWrite('approvePlayerLinks', () => supabase.rpc('wpbl_approve_player_links', { p_links })))
}

/** Leaves whatever is live alone: refusing a changed handle keeps the one already approved. */
export function refusePlayerLink(row: PlayerLinkRow): Promise<boolean> {
  return ownerWrite('refusePlayerLink', () => supabase.from('wpbl_player_links')
    .update({ reviewed_url: row.proposed_url, updated_at: new Date().toISOString() })
    .eq('player_id', row.player_id).eq('network', row.network).eq('proposed_url', row.proposed_url ?? ''))
}

/** The owner's own address, or null to show nothing. The sync leaves it alone from then on. */
export async function setPlayerLink(player_id: string, network: LinkNetwork, url: string | null): Promise<boolean> {
  return wrote(await ownerWrite('setPlayerLink', () => supabase.from('wpbl_player_links')
    .upsert({ player_id, network, url, manual: true, updated_at: new Date().toISOString() }, { onConflict: 'player_id,network' })))
}
