// /ask in Discord: a ranking question answered at the edge from the stored season rows.
//
// The promise is that the bot and the site cannot disagree, so the answers here are checked against
// the board the site builds from the lines, over the layout sweep's recorded 2026 season, the same
// snapshot playerSeasons.test.ts reads.

import { describe, expect, it } from 'vitest'
import { gunzipSync } from 'node:zlib'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'


import { cleanSchedule } from '../gameOver'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { withDetails, type DetailRow } from '../playDetails'
import { currentSeason } from '../season'
import { ERA_BASIS_CANONICAL, fmtTwo } from '../stats'
import { buildPlayerSeasonRows, PLAYER_SEASONS_VERSION, type WpblPlayerSeasonRow } from '../derive/playerSeasons'
import { buildWpblBoard, wpblLeaderTop } from '../searchAnswers'
import { askLeaderAsk, askTitle, askWords, type AskPreviews } from '../ask'
import { ASK_EXAMPLES, askChoices, askRowsUsable, buildAskMissReply, buildAskReply, readAsk, type AskGame } from '../discordAsk'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay, WpblTeam } from '../types'

const FIXTURES = join(__dirname, '../../../scripts/fixtures/layout-sweep')
const responses = readdirSync(FIXTURES).filter(f => f.endsWith('.json.gz')).map(f =>
  JSON.parse(gunzipSync(readFileSync(join(FIXTURES, f))).toString('utf8')) as { key: string; text: string })
function read<T>(test: (key: string) => boolean): T[] {
  const pages = responses.filter(r => test(r.key))
    .sort((a, b) => Number(/offset=(\d+)/.exec(a.key)?.[1] ?? 0) - Number(/offset=(\d+)/.exec(b.key)?.[1] ?? 0))
  if (pages.length === 0) throw new Error('fixture missing')
  return pages.flatMap(p => JSON.parse(p.text) as T[])
}
const rest = (path: string) => (key: string) => key.startsWith(`GET supabase/rest/v1/${path}`)

const schedule = cleanSchedule(read<WpblGame>(k => k.trim() === 'GET supabase/rest/v1/wpbl_games?select=*&order=game_date.asc'))
const players = read<WpblPlayer>(k => k.trim() === 'GET supabase/rest/v1/wpbl_players?select=*')
const teams = read<WpblTeam>(rest('wpbl_teams?select=*&order=sort_order.asc'))
const lines = {
  batting: read<WpblBattingLine>(rest('wpbl_batting_lines?select=id%2Cgame_id%2Cplayer_id%2Cteam_id%2Cbatting_order')),
  pitching: read<WpblPitchingLine>(rest('wpbl_pitching_lines?select=id%2Cgame_id%2Cplayer_id%2Cteam_id%2Couts%2Cbf')),
}
const corrections = read<WpblPlayCorrection>(rest('wpbl_play_corrections?select=game_id%2Csequence%2Cfield%2Cnew_value%2Csource&order='))
const details = read<DetailRow>(rest('wpbl_play_details?select='))
const plays = withDetails(applyPlayCorrections(
  read<WpblRunValuePlay>(k => rest('wpbl_game_plays?select=game_id%2Csequence%2Cinning')(k) && !k.includes('inner')), corrections), details)
const season = currentSeason(schedule)!

const built = buildPlayerSeasonRows({ season, schedule, lines, plays, players, stamp: 'fixture' })
// Through JSON, as the rows reach the bot from PostgREST.
const rows: WpblPlayerSeasonRow[] = JSON.parse(JSON.stringify(built.map(r => ({ ...r, season_rows: built.length }))))

// What the bot holds: the narrow roster and schedule it reads, not whole rows.
const askPlayers = players.map(p => ({ id: p.id, name: p.name, team_id: p.team_id }))
const askGames: AskGame[] = schedule.map(g => ({
  id: g.id, game_type: g.game_type, counts_in_standings: g.counts_in_standings, game_date: g.game_date, status: g.status,
  home_team_id: g.home_team_id, away_team_id: g.away_team_id, home_score: g.home_score, away_score: g.away_score,
}))
const data = { teams, games: askGames, players: askPlayers, rows }

/** The site's answer, from the lines as the Stats board builds it when the stored rows are stale. */
function siteTop(text: string) {
  const ask = readAsk(text, teams, askGames)!
  const board = buildWpblBoard({
    season: ask.season, schedule, players, teams, lines, env: null, plays,
    fmtEra: fmtTwo, eraBasis: ERA_BASIS_CANONICAL, scope: ask.post ? 'postseason' : 'regular',
  })
  return wpblLeaderTop(askLeaderAsk(ask), players, board, 5)!
}

const embedOf = (text: string) => {
  const ask = readAsk(text, teams, askGames)
  expect(ask, text).not.toBeNull()
  const reply = buildAskReply(ask!, data)
  expect(reply.flags, text).toBeUndefined()
  return reply.embeds![0]
}

describe('/ask', () => {
  it('reads a question with no year as this season', () => {
    expect(readAsk('most home runs', teams, askGames)?.season).toBe(season)
    expect(readAsk(`most home runs ${season}`, teams, askGames)?.season).toBe(season)
    // A year named is never swapped for the current one.
    expect(readAsk('most home runs 1999', teams, askGames)?.season).toBe(1999)
  })

  it('reads every example it offers', () => {
    for (const e of ASK_EXAMPLES) expect(readAsk(e, teams, askGames), e).not.toBeNull()
  })

  it.each([
    'most home runs', 'lowest era', 'highest ops', 'most war', 'highest wrc+',
    'lowest era hunters', 'most strikeouts playoffs', 'most hits queens', 'highest avg firebells playoffs',
  ])('answers "%s" as the site does from the lines', text => {
    const embed = embedOf(text)
    const top = siteTop(text)
    expect(embed.description).toBe(top.rows.map(r => `${r.place}. ${r.name} · **${r.value}** ${top.column}`).join('\n'))
  })

  it('titles and links the answer page', () => {
    const embed = embedOf('most home runs')
    expect(embed.title).toBe(`Most home runs, ${season}`)
    expect(embed.url).toBe(`https://sportydolphin.fun/wpbl/ask/most-home-runs-${season}`)
  })

  it("colors a team's ranking with the team and names it", () => {
    const embed = embedOf('lowest era hunters')
    const hunters = teams.find(t => t.name === 'Hunters')!
    expect(embed.title).toContain('Hunters')
    expect(embed.color).toBe(parseInt(hunters.color!.replace('#', ''), 16))
    expect(embed.url).toMatch(/^https:\/\/sportydolphin\.fun\/wpbl\/ask\/[a-z0-9-]+$/)
  })

  it('answers a miss privately, without echoing markdown or mentions', () => {
    const reply = buildAskMissReply('**who** is @everyone')
    expect(reply.flags).toBe(64)
    expect(reply.content).toContain('No ranking matched **who is everyone**.')
    expect(readAsk('who is the best', teams, askGames)).toBeNull()
  })

  it('ranks stored rows of this version only, and only a whole set of them', () => {
    expect(askRowsUsable(rows)).toBe(true)
    expect(askRowsUsable([])).toBe(false)
    expect(askRowsUsable(rows.slice(1))).toBe(false)
    expect(askRowsUsable(rows.map(r => ({ ...r, version: PLAYER_SEASONS_VERSION - 1 })))).toBe(false)
    // A stale stamp is still rankable: a game behind, the same shape.
    expect(askRowsUsable(rows.map(r => ({ ...r, stamp: 'older' })))).toBe(true)
  })
})

describe('/ask suggestions', () => {
  // The build's own file, as the bot reads it from the deploy.
  const previews = JSON.parse(readFileSync(join(__dirname, '../../../public/wpbl-ask.json'), 'utf8')) as AskPreviews

  it('offers the most it may on an empty box', () => {
    expect(askChoices('', teams, askGames, previews)).toHaveLength(25)
  })

  it("puts the typed words' own reading first", () => {
    const choices = askChoices('lowest era hunters', teams, askGames, previews)
    expect(choices[0].name).toBe(`Lowest ERA, Hunters, ${season}`)
  })

  it('narrows by every typed word', () => {
    const choices = askChoices('home', teams, askGames, previews)
    expect(choices.map(c => c.name)).toContain(`Most home runs, ${season}`)
    expect(choices.every(c => /home/i.test(`${c.name} ${c.value}`))).toBe(true)
  })

  it('still offers the reading without the file', () => {
    expect(askChoices('most home runs', teams, askGames, null).map(c => c.name)).toEqual([`Most home runs, ${season}`])
  })

  it('gives every page in the file a title its words read back as', () => {
    const pages = Object.entries(previews.pages)
    expect(pages.length).toBeGreaterThan(50)
    for (const [slug, page] of pages) {
      const ask = readAsk(askWords(slug), teams, askGames)
      expect(ask, slug).not.toBeNull()
      expect(askTitle(ask!, () => null), slug).toBe(page.title)
    }
  })
})

describe('the Discord function bundle', () => {
  // It runs as a Pages Function: the Supabase client (./api) needs Vite's env and constants.ts
  // pulls the logos in as Vite assets, and either one fails the functions build, which leaves the
  // last deploy serving with nothing said.
  it('reaches neither the Supabase client nor the logos', async () => {
    const out = await build({
      entryPoints: [join(__dirname, '../../../functions/discord/wpbl.ts')],
      bundle: true, write: false, format: 'esm', platform: 'neutral', metafile: true, logLevel: 'silent',
    })
    const inputs = Object.keys(out.metafile!.inputs)
    expect(inputs.some(f => f.endsWith('src/wpbl/discordAsk.ts'))).toBe(true)
    expect(inputs.some(f => f.endsWith('src/wpbl/discordSearch.ts'))).toBe(true)
    expect(inputs.filter(f => /src\/wpbl\/(api(\/|\.ts)|constants\.ts)|@supabase|\.webp$/.test(f))).toEqual([])
  }, 30_000)
})
