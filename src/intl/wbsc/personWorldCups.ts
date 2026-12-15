// Every World Cup person's tables, for `wbsc_person_world_cups` (`npm run wbsc -- --upload-people`).
//
// THE SAME ROWS A WPBL PLAYER GETS. buildInternational sums a WPBL player's events from the reviewed
// crosswalk; a person with no WPBL row is already one person across their World Cups (people.ts,
// joined by same-person.json), so each of their tournament ids is a link to them and the same builder
// sums them. Nothing here matches names: who a person is was decided before this runs.
//
// WHY STORED FOR EVERYONE. The league names draft pool additions one post at a time
// (wpbl_draft_pool_additions), and a page for one should show their World Cups the minute the post
// is read, without a run on the machine that holds the archive. So every person is shelved, in a
// table no reader can read, and a pool row copies its own person's events from it.

import type { Person } from '../people'
import type { Link } from './crosswalk'
import { buildInternational, type InternationalEvent, type InternationalEventInput } from './international'

export interface PersonWorldCups {
  person_id: string
  name: string
  /** Every name the person is known by: the site's, and each name WBSC registered, deduplicated. */
  names: string[]
  country: string | null
  events: InternationalEvent[]
}

/**
 * One row per person with no WPBL row who played in at least one imported World Cup game. `fullNames`
 * is each WBSC tournament id's registered name (players.json's `full_name`), for a caption that
 * uses a middle name.
 */
export function personWorldCups(
  people: readonly Person[],
  events: readonly InternationalEventInput[],
  fullNames: ReadonlyMap<string, string>,
): { rows: PersonWorldCups[]; errors: string[] } {
  const outside = people.filter(p => !p.wpbl_id && p.wbsc.length > 0)
  const links: Link[] = outside.flatMap(p => p.wbsc.map(w => ({
    wbsc_id: w.wbsc_id, event_key: w.event_key, wbsc_name: w.name,
    wpbl_id: p.id, wpbl_name: p.name, checked_by: 'people.json', checked_at: '',
  })))
  const { international, errors } = buildInternational({ links, rejected: [] }, events, new Set(outside.map(p => p.id)))
  if (errors.length) return { rows: [], errors }
  const rows = outside.flatMap((p): PersonWorldCups[] => {
    const own = international[p.id]
    if (!own?.events.length) return []
    const names = [p.name, ...p.wbsc.flatMap(w => [w.name, fullNames.get(w.wbsc_id) ?? ''])].filter(Boolean)
    return [{ person_id: p.id, name: p.name, names: [...new Set(names)], country: p.country, events: own.events }]
  })
  return { rows, errors: [] }
}
