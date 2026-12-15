/**
 * Japan's women's cups on Omyutech (baseball.omyutech.com), for scripts/load-scouting.ts: each
 * cup's team list, then per team its stats (json/teamStats.action, every batter and pitcher with a
 * team row to check against), its roster (json/teamPersons.action, names, birthdays, hands and
 * positions) and its page (the team's category: high school, university or adult). Into
 * .omyu-cache/ (gitignored), one request every 1.5 s under a user agent that names the site; a team
 * in the cache is not asked for again unless --refresh says so. robots.txt allows all of it.
 *
 * teamPersons alone is not enough: it files each player under one position and gives a pitcher
 * only pitching, so a pitcher's at-bats are missing from it (Hanamaki's 16 plate appearances in
 * the 2026 championship read as 12). teamStats has them.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { JapanCup, OmyuTeam } from '../../src/scouting/omyutech'

const BASE = 'https://baseball.omyutech.com'
const CACHE_DIR = '.omyu-cache'
const GAP_MS = 1500
const USER_AGENT = 'sportydolphin.fun scouting (+https://sportydolphin.fun)'

let lastRequest = 0
async function get(path: string, init: RequestInit = {}): Promise<string> {
  const wait = lastRequest + GAP_MS - Date.now()
  if (wait > 0) await new Promise(r => setTimeout(r, wait))
  lastRequest = Date.now()
  const res = await fetch(`${BASE}/${path}`, { ...init, headers: { 'user-agent': USER_AGENT, 'x-requested-with': 'XMLHttpRequest' } })
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  return res.text()
}

const cachePath = (name: string) => join(CACHE_DIR, `${name}.json.gz`)
const readCache = <T>(path: string): T | null =>
  existsSync(path) ? (JSON.parse(gunzipSync(readFileSync(path)).toString('utf8')) as T) : null
function writeCache(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, gzipSync(JSON.stringify(value)))
}

/** The cup's teams, from its team batting page: `toCupHomePageCupTeamHP('<id>',...)">name<`. */
async function cupTeams(cup: JapanCup, offline: boolean, refresh: boolean): Promise<{ id: string; name: string }[]> {
  const path = cachePath(`${cup.cupId}/teams`)
  const cached = readCache<{ id: string; name: string }[]>(path)
  if (offline || (cached && !refresh)) {
    if (!cached) throw new Error(`${cup.cupId}: --offline and no cached team list`)
    return cached
  }
  const html = await get(`CupHomePageBatting.action?cupId=${cup.cupId}`)
  const teams = [...html.matchAll(/toCupHomePageCupTeamHP\('(\d+)'[^)]*\)">([^<]+)</g)].map(m => ({ id: m[1], name: m[2].trim() }))
  if (!teams.length) throw new Error(`${cup.cupId}: no teams on the cup's batting page`)
  writeCache(path, teams)
  return teams
}

/** A team's category from its page header, "(高校硬式・女子・岩手)". */
async function category(teamId: string, offline: boolean): Promise<string> {
  const path = cachePath(`teams/${teamId}`)
  const cached = readCache<{ category: string }>(path)
  if (cached || offline) {
    if (!cached) throw new Error(`team ${teamId}: --offline and no cached page`)
    return cached.category
  }
  const html = await get(`teamTop.action?teamId=${teamId}`)
  const m = /\(([^()]*?女子[^()]*?)\)/.exec(html.replace(/<[^>]+>/g, ' '))
  const out = { category: m ? m[1].trim() : '' }
  writeCache(path, out)
  return out.category
}

async function teamJson<T>(kind: 'teamStats' | 'teamPersons', cup: JapanCup, teamId: string, offline: boolean, refresh: boolean): Promise<T> {
  const path = cachePath(`${cup.cupId}/${teamId}-${kind}`)
  const cached = readCache<T>(path)
  if (offline || (cached && !refresh)) {
    if (!cached) throw new Error(`${cup.cupId} team ${teamId}: --offline and no cached ${kind}`)
    return cached
  }
  const query = kind === 'teamStats'
    ? `json/teamStats.action?cupId=${cup.cupId}&teamId=${teamId}&cupLevelCode=S`
    : `json/teamPersons.action?cupId=${cup.cupId}&teamId=${teamId}&cupLevelCode=S&dataFlag=NTM`
  const body = JSON.parse(await get(query, { method: kind === 'teamStats' ? 'POST' : 'GET' })) as Record<string, unknown>
  const out = (kind === 'teamStats' ? body.teamStats : body.teamPerson) as T
  if (!out || typeof out !== 'object') throw new Error(`${cup.cupId} team ${teamId}: ${kind} holds nothing`)
  writeCache(path, out)
  return out
}

export async function readJapanCups(cups: readonly JapanCup[], opts: { offline: boolean; refresh: boolean }): Promise<OmyuTeam[]> {
  const out: OmyuTeam[] = []
  for (const cup of cups) {
    const teams = await cupTeams(cup, opts.offline, opts.refresh)
    for (const t of teams) {
      out.push({
        cup, teamId: t.id, teamName: t.name, category: await category(t.id, opts.offline),
        stats: await teamJson('teamStats', cup, t.id, opts.offline, opts.refresh),
        persons: await teamJson('teamPersons', cup, t.id, opts.offline, opts.refresh),
      })
    }
    console.log(`${cup.cupId} ${cup.event}: ${teams.length} teams`)
  }
  return out
}
