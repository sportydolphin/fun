/**
 * load-scouting.ts: the scouting hub's stored sources, into scout_people and scout_lines
 * (docs/SCOUTING_HUB.md).
 *
 *   npm run scouting-load                                 the World Cup, from archive/wbsc
 *   npm run scouting-load -- --wbsc <dir>                 the same, from another checkout's archive/wbsc
 *   npm run scouting-load -- --source wbsc-events         WBSC's regional events and Venezuela's
 *                                                         national ones, fetched into .wbsc-cache/scouting
 *   npm run scouting-load -- --source japan               Japan's women's cups from Omyutech, fetched into
 *                                                         .omyu-cache, and the matcher's questions into
 *                                                         scout_matches (answered on /scouting, Matches)
 *   flags: --dry (print what would load, write nothing), --offline (cache only), --refresh (refetch),
 *          --allow-orphan-notes (load even if a member's note would lose its player)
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
  type Candidate, type EventPlayer,
} from '../src/scouting/wbscEvents'
import { readWbscEvents } from './lib/wbscEventsFetch'
import {
  heldOf, japanJoinQuestions, japanPeople, japanRows, teamPlayers, JAPAN_CUPS, JAPAN_SOURCE,
  type HubPerson, type JapanPlayer, type JoinQuestion,
} from '../src/scouting/omyutech'
import { readJapanCups } from './lib/omyutechFetch'
import { worldCupShapes } from '../src/intl/wbsc/worldCupShapes'
import type { InternationalEvent } from '../src/intl/wbsc/international'

const NATIONAL_TEAM_SHAPES = 'src/intl/wpblNationalTeams.json'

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

interface Bio { id: string; position: string | null; bats: string | null; throws: string | null; birth_year?: number | null; birth_date?: string | null }

/** What one load writes. `people` are upserted (their name and country are this source's);
 *  `known` are people another source holds, inserted only if missing and never renamed. A bio
 *  fills what this source knows and keeps what another source wrote where this one knows nothing. */
interface Load { sources: string[]; people: Person[]; known: Person[]; lines: Line[]; bios: Bio[]; matches?: { source: string; questions: JoinQuestion[] } }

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
        `update public.scout_people p set position = coalesce(x.position, p.position), bats = coalesce(x.bats, p.bats),
           throws = coalesce(x.throws, p.throws), birth_year = coalesce(x.birth_year, p.birth_year),
           birth_date = coalesce(x.birth_date, p.birth_date)
         from jsonb_to_recordset($1::jsonb) as x(id text, position text, bats text, throws text, birth_year int, birth_date date)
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
    if (load.matches) {
      // The questions, with the answers japanJoinQuestions kept. Who answered stays only while the
      // answer does; a question the loader dropped is left alone, since the answer may still stand.
      await client.query(
        `insert into public.scout_matches as m (source, hub_id, hub_name, hub_birth, candidates, answer, updated_at)
         select $1, x.hub_id, x.hub_name, x.hub_birth, x.candidates, x.answer, now()
         from jsonb_to_recordset($2::jsonb) as x(hub_id text, hub_name text, hub_birth text, candidates jsonb, answer text)
         on conflict (source, hub_id) do update set hub_name = excluded.hub_name, hub_birth = excluded.hub_birth,
           candidates = excluded.candidates, answer = excluded.answer, updated_at = now(),
           answered_by = case when m.answer is not distinct from excluded.answer then m.answered_by end,
           answered_at = case when m.answer is not distinct from excluded.answer then m.answered_at end`,
        [load.matches.source, JSON.stringify(load.matches.questions)],
      )
    }
    // A note is stored on the id it was written on (scout_notes), so a reload that rekeys or drops
    // that person (a new join folding them into someone else, an importer dropping them) hides the
    // note with nobody told. Stop here and name them; the owner moves or keeps them by hand.
    const orphans = await client.query<{ id: string; person_id: string; author_name: string; body: string }>(
      `select n.id::text, n.person_id, n.author_name, left(n.body, 60) as body from public.scout_notes n
       where n.deleted_at is null and n.person_id not like 'wpbl:%'
         and not exists (select 1 from public.scout_people p where p.id = n.person_id)`,
    )
    if (orphans.rows.length && !flag('allow-orphan-notes')) {
      throw new Error(`This load would hide ${orphans.rows.length} member note(s) whose player is gone:\n` +
        orphans.rows.map(o => `  #${o.id} on ${o.person_id} by ${o.author_name}: ${o.body}`).join('\n') +
        '\nMove each to the player\'s new id (update scout_notes set person_id) or rerun with --allow-orphan-notes.')
    }
    // The draft pool rows hold a copy of their hub person's regional lines (migration
    // 20261215233620), which the public player page reads instead of these tables. Setting the
    // column to itself fires the copy, so a reload that changed a line changes the page with it.
    // A person this load dropped leaves the copy empty, which is what we then hold.
    const refreshed = await client.query('update public.wpbl_draft_pool_additions set scout_person_id = scout_person_id where scout_person_id is not null')
    if (refreshed.rowCount) console.log(`${refreshed.rowCount} draft pool rows re-copied.`)
    // The same for WPBL players' National team tables (migration 20261216003114).
    const regional = await client.query<{ n: number }>('select public.refresh_wbsc_regional_lines() as n')
    console.log(`wbsc_regional_lines: ${regional.rows[0]?.n ?? 0} WPBL players.`)
    await client.query('commit')
  } catch (err) {
    await client.query('rollback')
    throw err
  }
  await writeNationalTeamShapes(client)
}

/**
 * src/intl/wpblNationalTeams.json, the bundle's list of which WPBL players have a National team
 * table and its rows (as wpblWorldCups.json is for the World Cup), so the page draws it empty at its
 * size from the first frame and asks nothing for everyone else. Written from the table just
 * refreshed; commit it with the load. A stale file costs a layout shift, never a wrong number.
 */
async function writeNationalTeamShapes(client: pg.Client): Promise<void> {
  const rows = await client.query<{ wpbl_player_id: string; events: InternationalEvent[] }>(
    'select wpbl_player_id, events from public.wbsc_regional_lines order by wpbl_player_id')
  // [batting rows, pitching rows]: the names stay out, since each is the roster's own (WorldCup.tsx).
  const shapes = Object.fromEntries(Object.entries(worldCupShapes(Object.fromEntries(
    rows.rows.map(r => [r.wpbl_player_id, { wpbl_name: '', events: r.events }]),
  ))).map(([id, s]) => [id, [s.batting, s.pitching]]))
  const body = `${JSON.stringify(shapes)}\n`
  const prior = existsSync(NATIONAL_TEAM_SHAPES) ? readFileSync(NATIONAL_TEAM_SHAPES, 'utf8') : ''
  if (body === prior) return
  writeFileSync(NATIONAL_TEAM_SHAPES, body)
  console.log(`${NATIONAL_TEAM_SHAPES}: ${Object.keys(shapes).length} players. Commit it.`)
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

/** Romanized Japanese people the hub holds: World Cup and WBSC event people, and WPBL players. */
async function japaneseHub(client: pg.Client): Promise<HubPerson[]> {
  const held = await client.query<HubPerson>(
    `select p.id, p.name, p.wpbl_player_id::text as wpbl_player_id,
            coalesce(extract(year from w.birth_date)::int, p.birth_year) as birth_year,
            to_char(w.birth_date, 'YYYY-MM-DD') as birth_date,
            coalesce(w.bats, p.bats) as bats, coalesce(w.throws, p.throws) as throws
     from public.scout_people p left join public.wpbl_players w on w.id = p.wpbl_player_id
     where p.country = 'JPN' and exists (select 1 from public.scout_lines l where l.person_id = p.id and l.source <> $1)`,
    [JAPAN_SOURCE],
  )
  const ids = new Set(held.rows.map(r => r.id))
  const wpbl = await client.query<HubPerson & { hometown: string | null }>(
    `select 'wpbl:' || id as id, name, id::text as wpbl_player_id, extract(year from birth_date)::int as birth_year,
            to_char(birth_date, 'YYYY-MM-DD') as birth_date, bats, throws, hometown
     from public.wpbl_players`,
  )
  return [...held.rows, ...wpbl.rows.filter(w => !ids.has(w.id) && countryOfHometown(w.hometown) === 'JPN')]
}

async function japan(client: pg.Client): Promise<Load> {
  const teams = await readJapanCups(JAPAN_CUPS, { offline: flag('offline'), refresh: flag('refresh') })
  const players: JapanPlayer[] = []
  const reports: string[] = []
  for (const t of teams) {
    const r = teamPlayers(t)
    players.push(...r.players)
    reports.push(...r.problems)
  }
  const people = japanPeople(players)
  const hub = await japaneseHub(client)
  const previous = await client.query<JoinQuestion>(
    `select hub_id, hub_name, hub_birth, candidates, answer from public.scout_matches where source = $1`, [JAPAN_SOURCE])
  const questions = japanJoinQuestions(people, hub, previous.rows)
  const held = heldOf(questions)
  const rows = japanRows(people)
  const reportPath = join('.omyu-cache', 'reports.txt')
  writeFileSync(reportPath, reports.join('\n'))
  console.log(
    `Japan: ${players.length} cup players, ${people.length} people, ${rows.lines.length} lines. ` +
    `${questions.filter(q => q.answer?.startsWith('omyu:')).length} matched to people already in the hub, ${held.size} held until answered.`,
  )
  const open = questions.filter(q => q.answer === null)
  console.log(`  ${open.length} of ${questions.length} questions open on /scouting, Matches ` +
    `(${open.filter(q => q.candidates[0]?.same_day).length} with a same-birthday candidate, ` +
    `${open.reduce((a, q) => a + q.candidates.length, 0)} candidates). ${reports.length} Omyutech disagreements: ${reportPath}`)
  return { sources: [JAPAN_SOURCE], people: rows.people, known: rows.known, lines: rows.lines, bios: rows.bios, matches: { source: JAPAN_SOURCE, questions } }
}

async function main(): Promise<void> {
  const source = arg('source') ?? 'wbsc'
  if (!['wbsc', 'wbsc-events', 'japan'].includes(source)) throw new Error(`Unknown --source ${source}: wbsc, wbsc-events or japan`)
  const client = connect()
  await client.connect()
  try {
    const load = source === 'wbsc' ? worldCup() : source === 'japan' ? await japan(client) : await wbscEvents(client)
    if (flag('dry')) { console.log('--dry: nothing written.'); return }
    await write(client, load)
    console.log(`Loaded ${load.sources.join(', ')}.`)
  } finally {
    await client.end()
  }
}

main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1 })
