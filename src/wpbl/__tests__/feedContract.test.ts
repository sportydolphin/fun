import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkActivity, checkBoxscore, checkGameList, checkHits } from '../../../supabase/functions/wpbl-ingest/feed-contract'

// The feed contract against the 2026 feed as the league left it (fetched Oct 17, 2026, after the
// season ended; `presto_data.teams` and `.ranks` are trimmed from the list, a 2 KB season blob
// per row that nothing reads). Both directions matter: a contract the real feed fails pages the
// owner every two minutes all season, and one that waves a rename through is decoration.
// The whole 2026 feed (the list and all 71 box scores) passed when this was written; the four
// box scores kept here are one of each shape the ingest meets.

const FIXTURES = 'src/wpbl/__tests__/fixtures/feed-2026'
const load = (name: string) => JSON.parse(readFileSync(`${FIXTURES}/${name}.json`, 'utf8'))
const BOXES = ['box-regular-final-8-innings', 'box-postseason-final', 'box-not-started', 'box-bracket-tbd']

describe('the 2026 feed meets the contract', () => {
  it('the /games list', () => {
    const list = checkGameList(load('games'))
    expect(list.fatal).toBeNull()
    expect(list.breaks).toEqual([])
    expect(list.games).toHaveLength(list.count)
  })

  it.each(BOXES)('%s', name => {
    expect(checkBoxscore(load(name), name)).toEqual([])
  })
})

describe('the contract catches what the ingest would mirror quietly', () => {
  it('a renamed game_type, reported once with a count rather than once per row', () => {
    const body = load('games')
    for (const g of body.games) if (g.game_type === 'postSeason') g.game_type = 'playoffs'
    const { breaks, fatal, games } = checkGameList(body)
    expect(fatal).toBeNull()
    expect(breaks).toHaveLength(1)
    expect(breaks[0]).toMatch(/^contract \/games game_type: .*"playoffs".*\(10 rows, e\.g\. /)
    // Reported, not dropped: blanking the bracket would be worse than mislabeling it.
    expect(games).toHaveLength(body.games.length)
  })

  it('a final with no completed_at, the field that does not go backwards', () => {
    const body = load('games')
    for (const g of body.games) delete g.completed_at
    const { breaks } = checkGameList(body)
    expect(breaks.join('\n')).toMatch(/a final without completed_at \(40 rows/)
  })

  it('a list with no count, which would switch the truncation guard off: fatal', () => {
    const body = load('games')
    delete body.count
    const { fatal, games } = checkGameList(body)
    expect(fatal).toMatch(/^contract \/games count: /)
    expect(games).toEqual([])
  })

  it('a list that is not a list: fatal', () => {
    expect(checkGameList({ count: 3, data: [] }).fatal).toMatch(/games/)
    expect(checkGameList(null).fatal).not.toBeNull()
  })

  it('a box score that lost its completion flag or a side', () => {
    const body = load('box-postseason-final')
    delete body.boxscore.status.complete
    body.boxscore.teams[1].side = 'visitor'
    const breaks = checkBoxscore(body, 'g1')
    expect(breaks.some(b => b.startsWith('contract boxscore g1 boxscore.status.complete:'))).toBe(true)
    expect(breaks.some(b => b.includes('boxscore.teams.1.side'))).toBe(true)
  })

  it('a renamed runs_scored, and a repeated play sequence (the upsert key)', () => {
    const body = load('box-regular-final-8-innings')
    body.boxscore.plays[3].runs = body.boxscore.plays[3].runs_scored
    delete body.boxscore.plays[3].runs_scored
    expect(checkBoxscore(body, 'g1').join('\n')).toMatch(/plays\.3\.runs_scored/)

    const dup = load('box-regular-final-8-innings')
    dup.boxscore.plays[5].sequence = dup.boxscore.plays[4].sequence
    expect(checkBoxscore(dup, 'g1').join('\n')).toMatch(/repeated play sequence/)
  })

  it('a box score response without its envelope', () => {
    expect(checkBoxscore({ game_status: 'Final' }, 'g1')).toEqual([expect.stringMatching(/^contract boxscore g1 boxscore: /)])
  })
})

// TrackMan, against every payload the league ever published: every 2026 game's `/activity` events
// as the archive holds them (10,849 across 40 games since Dec 10, 2026), and the 150 `/hits` balls of
// the two August games, the ones the contract was first written against.
const activityByGame = () => {
  const by = new Map<string, Record<string, unknown>[]>()
  for (const r of JSON.parse(readFileSync('archive/wpbl-2026/wpbl_pitch_tracking.json', 'utf8'))) {
    const raw = structuredClone(r.raw) as Record<string, unknown>
    by.set(String(raw.game_id), [...(by.get(String(raw.game_id)) ?? []), raw])
  }
  return by
}
const hitsByGame = () => new Map(Object.entries(load('hits') as Record<string, Record<string, unknown>[]>))

describe('the 2026 TrackMan payloads meet the contract', () => {
  it('holds the two August games whole, inside every game of the season', () => {
    const activity = activityByGame()
    for (const game of hitsByGame().keys()) expect(activity.has(game), game).toBe(true)
    // 766 until the December batch added four rows with no reading to them, all with a batter.
    expect([...hitsByGame().keys()].flatMap(g => activity.get(g) ?? [])).toHaveLength(770)
    expect([...hitsByGame().values()].flat()).toHaveLength(150)
    expect(activity.size).toBe(40)
  })

  it.each([...activityByGame()])('/activity %s', (game, rows) => {
    expect(checkActivity(rows, game)).toEqual([])
  })

  it.each([...hitsByGame()])('/hits %s', (game, rows) => {
    expect(checkHits(rows, game)).toEqual([])
  })

  it('a game with nothing published is not a break', () => {
    expect(checkActivity([], 'g1')).toEqual([])
    expect(checkHits([], 'g1')).toEqual([])
  })
})

describe('the TrackMan contract catches what the ingest would store as null', () => {
  // Fresh per test: each one breaks the rows its own way. An August game, which carries its
  // warmups; some of December's batch arrived without them.
  const first = () => {
    const august = hitsByGame()
    return [...activityByGame()].find(([game]) => august.has(game))!
  }

  it('a renamed release_speed: every row passes alone, the game does not', () => {
    const [game, rows] = first()
    for (const r of rows) { r.velo = r.release_speed; delete r.release_speed }
    expect(checkActivity(rows, game)).toEqual([`contract activity ${game} release_speed: absent on all ${rows.length} rows`])
  })

  it('a live game is checked row by row only, since its first rows are warmups with no inning', () => {
    const [game, rows] = first()
    const warmups = rows.filter(r => r.inning == null).slice(0, 10)
    expect(warmups).toHaveLength(10)
    expect(checkActivity(warmups, game, false)).toEqual([])
    expect(checkActivity(warmups, game, true).join('\n')).toMatch(/inning: absent on all 10 rows/)
  })

  it('a measurement that arrives as a string, reported once with a count', () => {
    const [game, rows] = first()
    for (const r of rows) r.spin_rate_rpm = String(r.spin_rate_rpm)
    const breaks = checkActivity(rows, game)
    expect(breaks).toHaveLength(1)
    expect(breaks[0]).toMatch(new RegExp(`^contract activity ${game} spin_rate_rpm: .*\\(${rows.length} rows, e\\.g\\. `))
  })

  it('a batted ball with no id, and a renamed spray angle', () => {
    const [hg, hits] = [...hitsByGame()][0]
    delete hits[0].hit_id
    for (const h of hits) { h.spray = h.spray_angle_deg; delete h.spray_angle_deg }
    const breaks = checkHits(hits, hg).join('\n')
    expect(breaks).toMatch(new RegExp(`contract hits ${hg} hit_id: .*\\(#0\\)`))
    expect(breaks).toMatch(/spray_angle_deg: absent on all/)
  })
})

describe('Deno runs the version the tests ran', () => {
  it('deno.json pins valibot to the exact version in package.json', () => {
    // The contract is imported as a bare 'valibot': node_modules under Vitest and tsc, the import
    // map under Deno. Two versions would mean these tests vouch for code that is not deployed.
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
    const deno = JSON.parse(readFileSync('supabase/functions/wpbl-ingest/deno.json', 'utf8'))
    const pinned = pkg.devDependencies?.valibot ?? pkg.dependencies?.valibot
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/)
    expect(deno.imports.valibot).toBe(`npm:valibot@${pinned}`)
  })

  it('the Substack sync pins fast-xml-parser to the exact version in package.json', () => {
    // derive/articles.ts reads the feed with it in Node and under Deno alike; same reasoning.
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
    const deno = JSON.parse(readFileSync('supabase/functions/wpbl-substack-sync/deno.json', 'utf8'))
    const pinned = pkg.devDependencies?.['fast-xml-parser'] ?? pkg.dependencies?.['fast-xml-parser']
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/)
    expect(deno.imports['fast-xml-parser']).toBe(`npm:fast-xml-parser@${pinned}`)
  })
})
