// The World Cup's people and lines for the scouting hub, from the files `npm run wbsc` writes
// (archive/wbsc/site/world-cup-player-*.json for everyone outside the WPBL, international.json for
// the WPBL's own). Pure; scripts/load-scouting.ts reads the files and writes the rows.

export interface WorldCupEvent {
  event_key: string
  event: string
  year: number
  team_id: string | null
  url?: string | null
  batting: Record<string, unknown> | null
  pitching: Record<string, unknown> | null
}

/** A world-cup-player-<slug>.json file: a player the WPBL does not know. */
export interface WorldCupPlayerFile { slug: string; name: string; country: string | null; events: WorldCupEvent[] }

/** international.json: the WPBL's players, by WPBL id. */
export type InternationalFile = Record<string, { wpbl_name: string; events: WorldCupEvent[] }>

export interface PersonRow { id: string; name: string; country: string | null; wpbl_player_id: string | null }
export interface LineRow {
  person_id: string; source: 'wbsc'; event_key: string; season: number; event: string; team: string | null
  level: string; batting: Record<string, unknown> | null; pitching: Record<string, unknown> | null; url: string | null
}

const LEVEL = 'National team'

const lineOf = (personId: string, e: WorldCupEvent): LineRow => ({
  person_id: personId, source: 'wbsc', event_key: e.event_key, season: e.year, event: e.event,
  team: e.team_id, level: LEVEL, batting: e.batting ?? null, pitching: e.pitching ?? null, url: e.url ?? null,
})

/** A WPBL player's country is the team they last played the World Cup for. */
const lastTeam = (events: readonly WorldCupEvent[]): string | null =>
  [...events].sort((a, b) => b.year - a.year)[0]?.team_id ?? null

export function worldCupRows(players: readonly WorldCupPlayerFile[], international: InternationalFile): { people: PersonRow[]; lines: LineRow[] } {
  const people: PersonRow[] = []
  const lines: LineRow[] = []
  const seen = new Set<string>()
  const keep = (p: PersonRow, events: readonly WorldCupEvent[]) => {
    if (seen.has(p.id)) throw new Error(`Two World Cup players share the id ${p.id}`)
    seen.add(p.id)
    people.push(p)
    // One line per event: a player listed twice in one event (a roster fix the source kept both
    // halves of) would break the table's key, so the second is a fault to see, not to drop.
    const keys = new Set<string>()
    for (const e of events) {
      if (keys.has(e.event_key)) throw new Error(`${p.name} has two lines for ${e.event_key}`)
      keys.add(e.event_key)
      lines.push(lineOf(p.id, e))
    }
  }
  for (const f of players) keep({ id: `wbsc:${f.slug}`, name: f.name, country: f.country, wpbl_player_id: null }, f.events)
  for (const [wpblId, p] of Object.entries(international)) {
    keep({ id: `wpbl:${wpblId}`, name: p.wpbl_name, country: lastTeam(p.events), wpbl_player_id: wpblId }, p.events)
  }
  return { people, lines }
}
