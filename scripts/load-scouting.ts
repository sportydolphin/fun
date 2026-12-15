/**
 * load-scouting.ts: the scouting hub's stored sources, into scout_people and scout_lines
 * (docs/SCOUTING_HUB.md).
 *
 *   npm run scouting-load                                 the World Cup, from archive/wbsc
 *   npm run scouting-load -- --wbsc <dir>                 the same, from another checkout's archive/wbsc
 *   npm run scouting-load -- --source wbsc-events         WBSC's regional events and Venezuela's
 *                                                         national ones, fetched into .wbsc-cache/scouting
 *   flags: --dry (print what would load, write nothing), --offline (cache only), --refresh (refetch games)
 *
 * Over SUPABASE_DB_URL, as `npm run wbsc -- --upload` does: the tables have no policies, so no key
 * that ships to a browser can write them. Each source is replaced whole in one transaction, so a
 * player the importer dropped loses their rows too and a failed load leaves the old rows standing.
 * WPBL lines are never loaded: the hub reads wpbl_player_seasons directly.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { worldCupRows, type InternationalFile, type WorldCupPlayerFile } from '../src/scouting/worldCupLoad'
import {
  countryOfHometown, eventPlayers, eventRows, EVENT_SOURCES, WBSC_EVENTS,
  type BioRow, type Candidate, type EventPlayer,
} from '../src/scouting/wbscEvents'
import { readWbscEvents } from './lib/wbscEventsFetch'

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string) => process.argv.includes(`--${name}`)
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

interface Person { id: string; name: string; country: string | null; wpbl_player_id: string | null }
interface Line {
  person_id: string; source: string; event_key: string; season: number; event: string; team: string | null
  level: string; batting: Record<string, unknown> | null; pitching: Record<string, unknown> | null; url: string | null
}

/** What one load writes. `people` are upserted (their name and country are this source's);
 *  `known` are people another source holds, inserted only if missing and never renamed. */
interface Load { sources: string[]; people: Person[]; known: Person[]; lines: Line[]; bios: BioRow[] }

function connect(): pg.Client {
  const conn = process.env.SUPABASE_DB_URL
  if (!conn) throw new Error('SUPABASE_DB_URL is not set (see scripts/migrations/README.md).')
  return new pg.Client({ connectionString: conn, ssl: /@(localhost|127.0.0.1)/.test(conn) ? false : { rejectUnauthorized: false } })
}

async function write(client: pg.Client, load: Load): Promise<void> {
  try {
    await client.query('begin')
    await client.query('delete from public.scout_lines where source = any($1)', [load.sources])
    // People with no line left in any source go; people another source still holds stay.
    await client.query('delete from public.scout_people p where not exists (select 1 from public.scout_lines l where l.person_id = p.id)')
    const people = (rows: Person[], onConflict: string) => client.query(
      `insert into public.scout_people (id, name, country, wpbl_player_id, updated_at)
       select x.id, x.name, x.country, x.wpbl_player_id::uuid, now()
       from jsonb_to_recordset($1::jsonb) as x(id text, name text, country text, wpbl_player_id text)
       on conflict (id) do ${onConflict}`,
      [JSON.stringify(rows)],
    )
    await people(load.people, 'update set name = excluded.name, country = excluded.country, wpbl_player_id = excluded.wpbl_player_id, updated_at = now()')
    await people(load.known, 'nothing')
    if (load.bios.length) {
      await client.query(
        `update public.scout_people p set position = x.position, bats = x.bats, throws = x.throws, birth_year = x.birth_year
         from jsonb_to_recordset($1::jsonb) as x(id text, position text, bats text, throws text, birth_year int)
         where p.id = x.id`,
        [JSON.stringify(load.bios)],
      )
    }
    await client.query(
      `insert into public.scout_lines (person_id, source, event_key, season, event, team, level, batting, pitching, url)
       select x.person_id, x.source, x.event_key, x.season, x.event, x.team, x.level, x.batting, x.pitching, x.url
       from jsonb_to_recordset($1::jsonb) as x(person_id text, source text, event_key text, season int, event text,
         team text, level text, batting jsonb, pitching jsonb, url text)`,
      [JSON.stringify(load.lines)],
    )
    await client.query('commit')
  } catch (err) {
    await client.query('rollback')
    throw err
  }
}

function worldCup(): Load {
  const dir = arg('wbsc') ?? 'archive/wbsc'
  const site = join(dir, 'site')
  const intlPath = join(dir, 'international.json')
  if (!existsSync(site) || !existsSync(intlPath)) throw new Error(`No ${site} or ${intlPath}: run npm run wbsc first, or pass --wbsc <dir>.`)
  const players = readdirSync(site)
    .filter(f => /^world-cup-player-.+\.json$/.test(f))
    .map(f => readJson<WorldCupPlayerFile>(join(site, f)))
  const { people, lines } = worldCupRows(players, readJson<InternationalFile>(intlPath))
  console.log(`World Cup: ${people.length} people, ${lines.length} lines.`)
  return { sources: ['wbsc'], people, known: [], lines, bios: [] }
}

/** Everyone the hub holds from any other source, and every WPBL player whose hometown names a
 *  country: the people a new event's players are matched against. */
async function candidates(client: pg.Client, sources: readonly string[]): Promise<Candidate[]> {
  const held = await client.query<Candidate>(
    `select p.id, p.name, p.country, p.wpbl_player_id::text as wpbl_player_id,
            coalesce(extract(year from w.birth_date)::int, p.birth_year) as birth_year
     from public.scout_people p left join public.wpbl_players w on w.id = p.wpbl_player_id
     where exists (select 1 from public.scout_lines l where l.person_id = p.id and l.source <> all($1))`,
    [sources],
  )
  const ids = new Set(held.rows.map(r => r.id))
  const wpbl = await client.query<{ id: string; name: string; hometown: string | null; birth_year: number | null }>(
    'select id::text, name, hometown, extract(year from birth_date)::int as birth_year from public.wpbl_players')
  const fromWpbl = wpbl.rows
    .filter(w => !ids.has(`wpbl:${w.id}`))
    .map(w => ({ id: `wpbl:${w.id}`, name: w.name, country: countryOfHometown(w.hometown), wpbl_player_id: w.id, birth_year: w.birth_year }))
    .filter(c => c.country !== null)
  return [...held.rows, ...fromWpbl]
}

async function wbscEvents(client: pg.Client): Promise<Load> {
  const files = await readWbscEvents(WBSC_EVENTS, { offline: flag('offline'), refresh: flag('refresh') })
  const players: EventPlayer[] = []
  const problems: string[] = []
  for (const f of files) {
    const r = eventPlayers(f)
    players.push(...r.players)
    problems.push(...r.problems)
    console.log(`  ${f.spec.key}: ${r.players.length} players`)
  }
  if (problems.length) {
    console.error(problems.join('\n'))
    throw new Error(`${problems.length} box score problems; nothing loaded.`)
  }
  const cands = await candidates(client, EVENT_SOURCES)
  const rows = eventRows(players, cands, new Set(cands.map(c => c.id)))
  const added = new Set(rows.added)
  const review = join('.wbsc-cache', 'scouting', 'review.json')
  mkdirSync(join(review, '..'), { recursive: true })
  writeFileSync(review, JSON.stringify({ ambiguous: rows.ambiguous, loose: rows.loose }, null, 2))
  const wpbl = rows.matched.filter(id => id.startsWith('wpbl:')).length
  console.log(
    `WBSC events: ${players.length} event players, ${rows.people.length} people: ${rows.added.length} new, ` +
    `${rows.matched.length} already in the hub (${rows.matched.length - wpbl} World Cup, ${wpbl} WPBL). ${rows.lines.length} lines.`,
  )
  console.log(`  ${rows.loose.length} joined by the looser name rule, ${rows.ambiguous.length} ambiguous: ${review}`)
  return {
    sources: [...EVENT_SOURCES],
    people: rows.people.filter(p => added.has(p.id)),
    known: rows.people.filter(p => !added.has(p.id)),
    lines: rows.lines,
    bios: rows.bios,
  }
}

async function main(): Promise<void> {
  const source = arg('source') ?? 'wbsc'
  if (source !== 'wbsc' && source !== 'wbsc-events') throw new Error(`Unknown --source ${source}: wbsc or wbsc-events`)
  const client = connect()
  await client.connect()
  try {
    const load = source === 'wbsc' ? worldCup() : await wbscEvents(client)
    if (flag('dry')) { console.log('--dry: nothing written.'); return }
    await write(client, load)
    console.log(`Loaded ${load.sources.join(', ')}.`)
  } finally {
    await client.end()
  }
}

main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1 })
