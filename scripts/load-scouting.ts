/**
 * load-scouting.ts: the scouting hub's stored sources, from files on this machine into
 * scout_people and scout_lines (docs/SCOUTING_HUB.md).
 *
 *   npm run scouting-load                       the World Cup, from archive/wbsc
 *   npm run scouting-load -- --wbsc <dir>       the same, from another checkout's archive/wbsc
 *
 * Over SUPABASE_DB_URL, as `npm run wbsc -- --upload` does: the tables have no policies, so no key
 * that ships to a browser can write them. Each source is replaced whole in one transaction, so a
 * player the importer dropped loses their rows too and a failed load leaves the old rows standing.
 * WPBL lines are never loaded: the hub reads wpbl_player_seasons directly.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { worldCupRows, type InternationalFile, type WorldCupPlayerFile } from '../src/scouting/worldCupLoad'

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

async function main(): Promise<void> {
  const dir = arg('wbsc') ?? 'archive/wbsc'
  const site = join(dir, 'site')
  const intlPath = join(dir, 'international.json')
  if (!existsSync(site) || !existsSync(intlPath)) throw new Error(`No ${site} or ${intlPath}: run npm run wbsc first, or pass --wbsc <dir>.`)
  const players = readdirSync(site)
    .filter(f => /^world-cup-player-.+\.json$/.test(f))
    .map(f => readJson<WorldCupPlayerFile>(join(site, f)))
  const { people, lines } = worldCupRows(players, readJson<InternationalFile>(intlPath))

  const conn = process.env.SUPABASE_DB_URL
  if (!conn) throw new Error('SUPABASE_DB_URL is not set (see scripts/migrations/README.md).')
  const client = new pg.Client({ connectionString: conn, ssl: /@(localhost|127.0.0.1)/.test(conn) ? false : { rejectUnauthorized: false } })
  await client.connect()
  try {
    await client.query('begin')
    await client.query(`delete from public.scout_lines where source = 'wbsc'`)
    // People with no line left in any source go; people another source still holds stay.
    await client.query('delete from public.scout_people p where not exists (select 1 from public.scout_lines l where l.person_id = p.id)')
    await client.query(
      `insert into public.scout_people (id, name, country, wpbl_player_id, updated_at)
       select x.id, x.name, x.country, x.wpbl_player_id::uuid, now()
       from jsonb_to_recordset($1::jsonb) as x(id text, name text, country text, wpbl_player_id text)
       on conflict (id) do update set name = excluded.name, country = excluded.country,
         wpbl_player_id = excluded.wpbl_player_id, updated_at = now()`,
      [JSON.stringify(people)],
    )
    await client.query(
      `insert into public.scout_lines (person_id, source, event_key, season, event, team, level, batting, pitching, url)
       select x.person_id, x.source, x.event_key, x.season, x.event, x.team, x.level, x.batting, x.pitching, x.url
       from jsonb_to_recordset($1::jsonb) as x(person_id text, source text, event_key text, season int, event text,
         team text, level text, batting jsonb, pitching jsonb, url text)`,
      [JSON.stringify(lines)],
    )
    await client.query('commit')
  } catch (err) {
    await client.query('rollback')
    throw err
  } finally {
    await client.end()
  }
  console.log(`World Cup: ${people.length} people, ${lines.length} lines.`)
}

main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1 })
