/**
 * sync-wpbl-player-links.ts: propose each player's outside links from the league's website, for the
 * owner to approve on /admin → Rosters. The migration (wpbl_player_links) says why nothing it finds
 * is public until then; src/wpbl/derive/playerLinkSync.ts holds the rules.
 *
 * Usage:
 *   npm run player-links -- --dry-run   # read and print, write nothing
 *   npm run player-links
 *
 * Needs SUPABASE_DB_URL.
 */
import pg from 'pg'
import heights from './wpbl-heights.json'
import { checkLeagueRecords, planPlayerLinks, type LeaguePlayerRecord, type LinkPerson, type PlayerLinkRow } from '../src/wpbl/derive/playerLinkSync'
import { poolOffRoster } from '../src/wpbl/shareEdge'

const DRY_RUN = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true'
const DB_URL = process.env.SUPABASE_DB_URL
if (!DB_URL) { console.error('Set SUPABASE_DB_URL.'); process.exit(1) }

async function leaguePlayers(): Promise<LeaguePlayerRecord[]> {
  const out: LeaguePlayerRecord[] = []
  for (let page = 1; ; page++) {
    const res = await fetch(`https://www.womensprobaseballleague.com/wp-json/wp/v2/wpbl_player?per_page=100&page=${page}&_fields=link,title,acf`,
      { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`the league website answered ${res.status}`)
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) throw new Error('the league website did not answer with a list')
    out.push(...rows as LeaguePlayerRecord[])
    if (rows.length < 100) return out
  }
}

/** The Bullpen pages the height research already found, by player name. */
const bullpen = Object.fromEntries(Object.entries(heights.players as Record<string, { source?: string }>)
  .flatMap(([name, h]) => h.source?.includes('baseball-reference.com/bullpen/') ? [[name, h.source]] : []))

const records = await leaguePlayers()
const db = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } })
await db.connect()
try {
  const roster = (await db.query<{ id: string; name: string; api_id: string | null; api_ids: string[] | null }>(
    'select id, name, api_id, api_ids from public.wpbl_players')).rows
  const pool = (await db.query<{ id: string; name: string }>('select id, name from public.wpbl_draft_pool_additions')).rows
  const people: LinkPerson[] = [
    ...roster.map(p => ({ id: p.id, name: p.name, feedIds: [p.api_id, ...(p.api_ids ?? [])].filter((x): x is string => !!x) })),
    ...poolOffRoster(pool, roster).map(p => ({ id: p.id, name: p.name, feedIds: [] })),
  ]
  // Locked from the read to the write, so an approval made in between is not written over.
  await db.query('begin')
  const exists = (await db.query<{ t: string | null }>(`select to_regclass('public.wpbl_player_links')::text as t`)).rows[0].t
  if (!exists && !DRY_RUN) throw new Error('wpbl_player_links is missing: run npm run migrate')
  if (exists && !DRY_RUN) await db.query('lock table public.wpbl_player_links in share row exclusive mode')
  const stored = exists ? (await db.query<PlayerLinkRow>(
    'select player_id, network, url, manual, proposed_url, reviewed_url, problem from public.wpbl_player_links')).rows : []

  checkLeagueRecords(records, stored)
  const { rows, unmatched } = planPlayerLinks(records, people, bullpen, stored)

  const count: Record<string, number> = {}
  for (const r of rows) count[r.network] = (count[r.network] ?? 0) + 1
  console.log(`${records.length} league players, ${rows.length} links to write`, count)
  const names = new Map(people.map(p => [p.id, p.name]))
  for (const r of rows) if (r.problem) console.log(`  not an account: ${names.get(r.player_id)}, ${r.network}: ${r.problem}`)
  if (unmatched.length) console.log(`  not on the site: ${unmatched.join(', ')}`)

  if (!DRY_RUN && rows.length) {
    await db.query(`
      insert into public.wpbl_player_links (player_id, network, url, manual, proposed_url, reviewed_url, problem)
      select player_id, network, url, manual, proposed_url, reviewed_url, problem
        from jsonb_to_recordset($1::jsonb) as r(player_id uuid, network text, url text, manual boolean, proposed_url text, reviewed_url text, problem text)
      on conflict (player_id, network) do update set
        url = excluded.url, proposed_url = excluded.proposed_url, reviewed_url = excluded.reviewed_url,
        problem = excluded.problem, updated_at = now()`, [JSON.stringify(rows)])
  }
  await db.query(DRY_RUN ? 'rollback' : 'commit')
  if (DRY_RUN) console.log('Dry run: nothing written.')
} finally {
  await db.end()
}
