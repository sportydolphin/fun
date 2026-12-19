// /search in Discord: finding a player, team, series, game or page out of the bot's cached roster,
// over the layout sweep's recorded 2026 season.

import { describe, expect, it } from 'vitest'
import { gunzipSync } from 'node:zlib'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { cleanSchedule } from '../gameOver'
import { readAsk, type AskGame } from '../discordAsk'
import {
  SEARCH_EXAMPLES, SEARCH_PAGES, buildSearchListReply, buildSearchMissReply, searchChoices, searchPicked,
  searchReadsAsRanking, searchSite,
} from '../discordSearch'
import type { WpblGame, WpblPlayer, WpblTeam } from '../types'

const FIXTURES = join(__dirname, '../../../scripts/fixtures/layout-sweep')
const responses = readdirSync(FIXTURES).filter(f => f.endsWith('.json.gz')).map(f =>
  JSON.parse(gunzipSync(readFileSync(join(FIXTURES, f))).toString('utf8')) as { key: string; text: string })
function read<T>(test: (key: string) => boolean): T[] {
  const pages = responses.filter(r => test(r.key))
  if (pages.length === 0) throw new Error('fixture missing')
  return pages.flatMap(p => JSON.parse(p.text) as T[])
}

const schedule = cleanSchedule(read<WpblGame>(k => k.trim() === 'GET supabase/rest/v1/wpbl_games?select=*&order=game_date.asc'))
const players = read<WpblPlayer>(k => k.trim() === 'GET supabase/rest/v1/wpbl_players?select=*')
const teams = read<WpblTeam>(k => k.startsWith('GET supabase/rest/v1/wpbl_teams?select=*&order=sort_order.asc'))
const games: AskGame[] = schedule.map(g => ({
  id: g.id, game_type: g.game_type, counts_in_standings: g.counts_in_standings, game_date: g.game_date, status: g.status,
  home_team_id: g.home_team_id, away_team_id: g.away_team_id, home_score: g.home_score, away_score: g.away_score,
}))
const data = { players: players.map(p => ({ id: p.id, name: p.name, team_id: p.team_id })), teams, games }
const ranks = (text: string) => searchReadsAsRanking(text, searchSite(text, data), !!readAsk(text, teams, games))

const hunters = teams.find(t => t.name === 'Hunters')!
const queens = teams.find(t => t.name === 'Queens')!
const player = players.find(p => p.team_id && p.name.split(' ').length === 2)!

describe('/search', () => {
  it('finds a player plainly meant first, as the /player card would', () => {
    const [first] = searchSite(player.name, data)
    expect(first).toMatchObject({ kind: 'player', key: `p:${player.id}`, confident: true })
    expect(first.path).toMatch(/^\/wpbl\/players\//)
    expect(ranks(player.name)).toBe(false)
  })

  it('finds a team by nickname or city', () => {
    for (const words of ['hunters', `${hunters.city} ${hunters.name}`, hunters.city]) {
      expect(searchSite(words, data)[0]).toMatchObject({ kind: 'team', key: `t:${hunters.id}`, path: '/wpbl/teams/hunters' })
    }
  })

  it('finds the season series and the latest games when two teams are named', () => {
    const hits = searchSite('Queens vs Hunters', data)
    expect(hits.map(h => h.kind).slice(0, 3)).toEqual(['team', 'team', 'series'])
    expect(hits[2].path).toBe('/wpbl/series/hunters-vs-queens')
    const played = hits.filter(h => h.kind === 'game')
    expect(played.length).toBeGreaterThan(0)
    expect(played.length).toBeLessThanOrEqual(3)
    for (const g of played) expect(g.path).toMatch(/^\/wpbl\/games\/\d{4}-\d{2}-\d{2}-/)
    const between = games.filter(g => [g.home_team_id, g.away_team_id].sort().join() === [hunters.id, queens.id].sort().join() && g.status === 'final')
    const newest = between.map(g => g.game_date).sort().pop()!
    expect(played[0].label).toContain(String(Number(newest.slice(8, 10))))
  })

  it('finds a page by its label or another word for it', () => {
    expect(searchSite('standings', data)[0]).toMatchObject({ kind: 'page', path: '/wpbl/standings' })
    expect(searchSite('highlights', data)[0].path).toBe('/wpbl/watch')
    expect(searchSite('videos', data)[0].path).toBe('/wpbl/watch')
    expect(ranks('stats')).toBe(false)
  })

  it('hands a ranking to /ask, and only a ranking', () => {
    expect(ranks('most home runs')).toBe(true)
    expect(ranks('Hunters home runs')).toBe(true)
    expect(ranks('Hunters')).toBe(false)
  })

  it('finds something for every example it offers', () => {
    for (const e of SEARCH_EXAMPLES) expect(searchSite(e, data).length > 0 || ranks(e), e).toBe(true)
  })

  it('reads a picked suggestion back as the same result', () => {
    for (const text of [player.name, 'hunters', 'queens hunters', 'scorigami']) {
      for (const hit of searchSite(text, data)) expect(searchPicked(hit.key, data)).toEqual({ ...hit, confident: hit.kind === 'player' ? true : hit.confident })
    }
    expect(searchPicked('p:nobody', data)).toBeNull()
    expect(searchPicked('hunters', data)).toBeNull()
  })

  it('links only pages the site serves', () => {
    const redirects = readFileSync(join(__dirname, '../../../public/_redirects'), 'utf8')
    for (const p of SEARCH_PAGES) expect(redirects, p.path).toMatch(new RegExp(`^${p.path.replace(/\//g, '\\/')}\\s+\\/\\s+200`, 'm'))
  })

  it('lists five results, linked, without echoing markdown or mentions', () => {
    const reply = buildSearchListReply('**@everyone** q', searchSite('queens hunters', data))
    expect(reply.embeds![0].title).toBe('Search: everyone q')
    expect(reply.embeds![0].description!.split('\n').length).toBeLessThanOrEqual(5)
    expect(reply.embeds![0].description).toMatch(/^\[.+\]\(https:\/\/sportydolphin\.fun\/wpbl/)
    expect(reply.allowed_mentions).toEqual({ parse: [] })
  })

  it('answers a miss privately', () => {
    const reply = buildSearchMissReply('zzqx')
    expect(reply.flags).toBe(64)
    expect(reply.content).toContain('zzqx')
  })
})

describe('/search suggestions', () => {
  it('offers the tabs and the teams on an empty box', () => {
    const choices = searchChoices('', data, null)
    expect(choices[0]).toEqual({ name: 'Scores · Page', value: 'u:/wpbl/schedule' })
    expect(choices.filter(c => c.value.startsWith('t:'))).toHaveLength(teams.length)
  })

  it('puts the ranking first, valued as the typed words', () => {
    const choices = searchChoices('most home runs', data, 'Home runs, 2026')
    expect(choices[0]).toEqual({ name: 'Home runs, 2026 · Ranking', value: 'most home runs' })
  })

  it('keeps every suggestion inside Discord\'s caps', () => {
    for (const text of ['a', 'e', player.name, 'hunters queens']) {
      const choices = searchChoices(text, data, null)
      expect(choices.length).toBeLessThanOrEqual(25)
      for (const c of choices) {
        expect(c.name.length).toBeLessThanOrEqual(100)
        expect(c.value.length).toBeLessThanOrEqual(100)
      }
    }
  })
})
