/**
 * The WBSC regional and Venezuelan events' pages, for scripts/load-scouting.ts: each event's
 * schedule, then one box score per game, into .wbsc-cache/scouting/ (gitignored, as the World
 * Cup's cache is: WBSC has not said the data may be published, and this repository is public).
 *
 * Polite as import-wbsc.ts is: a game in the cache is never asked for again unless --refresh says
 * so, requests are 1.5 s apart, and the user agent names the site. The whole set is about 360
 * requests the first time and 16 after (the schedules, to see new games). WBSC's own player totals
 * for each event come too, to check the box scores against.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { inertiaFromHtml } from '../../src/intl/wbsc/page'
import type { EventFile, EventGame, EventSpec, GameData, StatsRow } from '../../src/scouting/wbscEvents'

const CACHE_DIR = '.wbsc-cache/scouting'
const GAP_MS = 1500
const USER_AGENT = 'sportydolphin.fun WBSC importer (+https://sportydolphin.fun)'

let lastRequest = 0
async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const wait = lastRequest + GAP_MS - Date.now()
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  lastRequest = Date.now()
  return fetch(url, { headers: { 'user-agent': USER_AGENT, ...headers } })
}

const cachePath = (event: string, name: string) => join(CACHE_DIR, event, `${name}.json.gz`)
const readCache = <T>(path: string): T | null =>
  existsSync(path) ? (JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as T) : null
function writeCache(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, gzipSync(JSON.stringify(value)))
}

interface ScheduleGame extends GameData { gamestatus?: number; gamestatustext?: string | null }
interface Schedule { version: string; name: string; year: number; games: ScheduleGame[] }
interface Tournament { tournamentname?: string; year?: string | number }

async function schedule(spec: EventSpec, offline: boolean): Promise<Schedule> {
  const path = cachePath(spec.key, 'schedule')
  const cached = readCache<Schedule>(path)
  if (offline) {
    if (!cached) throw new Error(`${spec.key}: --offline and no cached schedule`)
    return cached
  }
  const res = await get(`https://${spec.host}/en/events/${spec.key}/schedule-and-results`)
  if (!res.ok) throw new Error(`${spec.key}: schedule ${res.status}`)
  const page = inertiaFromHtml<{ games?: ScheduleGame[]; tournament?: Tournament }>(await res.text())
  const t = page.props.tournament
  if (!Array.isArray(page.props.games) || !t?.tournamentname || !t.year) throw new Error(`${spec.key}: the schedule page has no games or no event name`)
  const out: Schedule = { version: page.version, name: t.tournamentname.trim(), year: Number(t.year), games: page.props.games }
  writeCache(path, out)
  return out
}

/** A game's box score; null when WBSC has none (a forfeit, or a game never entered). */
async function box(spec: EventSpec, id: number, version: string, offline: boolean, refresh: boolean): Promise<EventGame['boxScore'] | null> {
  const path = cachePath(spec.key, String(id))
  if (!refresh || offline) {
    const cached = readCache<{ boxScore: EventGame['boxScore'] }>(path)
    if (cached) return cached.boxScore
    if (offline) throw new Error(`${spec.key} game ${id}: --offline and not cached`)
  }
  const url = `https://${spec.host}/en/events/${spec.key}/schedule-and-results/box-score/${id}`
  const res = await get(url, { 'x-inertia': 'true', 'x-inertia-version': version, 'x-requested-with': 'XMLHttpRequest' })
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) {
    throw new Error(`${spec.key} game ${id}: ${res.status} ${res.headers.get('content-type')} (a new WBSC deploy changes the version: rerun)`)
  }
  type Props = { props?: { viewData?: { original?: { boxScore?: unknown } } } }
  const original = ((await res.json()) as Props).props?.viewData?.original
  if (!original) throw new Error(`${spec.key} game ${id}: the page holds no box score data`)
  const bs = original.boxScore
  const boxScore = bs && typeof bs === 'object' && !Array.isArray(bs) && Object.keys(bs).length ? (bs as Record<string, unknown>) : null
  writeCache(path, { boxScore })
  return boxScore
}

/** WBSC's own event totals per player, the numbers its stats page shows: what the box scores
 *  are checked against. One request each for batting and pitching per event. */
async function eventStats(spec: EventSpec, section: 'batting' | 'pitching', offline: boolean): Promise<StatsRow[]> {
  const path = cachePath(spec.key, `stats-${section}`)
  const cached = readCache<StatsRow[]>(path)
  if (cached || offline) {
    if (!cached) throw new Error(`${spec.key}: --offline and no cached ${section} stats`)
    return cached
  }
  const url = `https://${spec.host}/api/v1/stats/events/${spec.key}/index?section=players&stats-section=${section}&language=en`
  const res = await get(url, { 'x-requested-with': 'XMLHttpRequest' })
  if (!res.ok) throw new Error(`${spec.key}: ${section} stats ${res.status}`)
  const body = (await res.json()) as { data?: StatsRow[] }
  if (!Array.isArray(body.data)) throw new Error(`${spec.key}: ${section} stats hold no rows`)
  writeCache(path, body.data)
  return body.data
}

export async function readWbscEvents(specs: readonly EventSpec[], opts: { offline: boolean; refresh: boolean }): Promise<EventFile[]> {
  const files: EventFile[] = []
  for (const spec of specs) {
    const s = await schedule(spec, opts.offline)
    const games: EventGame[] = []
    let empty = 0
    for (const g of s.games) {
      const boxScore = await box(spec, g.id, s.version, opts.offline, opts.refresh)
      if (!boxScore) empty++
      games.push({ gameData: g, boxScore })
    }
    console.log(`${spec.key}: ${s.games.length} games${empty ? `, ${empty} with no box score` : ''}`)
    const stats = { batting: await eventStats(spec, 'batting', opts.offline), pitching: await eventStats(spec, 'pitching', opts.offline) }
    files.push({ spec, name: s.name, year: s.year, games, stats })
  }
  return files
}
