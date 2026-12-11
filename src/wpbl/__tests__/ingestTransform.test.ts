import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { boxscoreRows, gameRowOf, phantomGameIds, trackingRows, hitRows, fetchHits, fetchTracking, trackmanFetch } from '../../../supabase/functions/wpbl-ingest/transform'
import { normName } from '../../../supabase/functions/wpbl-ingest/names'

// TrackMan's batted balls (`/hits`). The shape is the one the league sent for the Aug 3, 2026 game.
describe('hitRows', () => {
  const hit = {
    hit_id: 'sess:play:hit', game_id: 'qk2oug9ikob2a1hl', provider: 'trackman', provider_event_id: 'play',
    sequence: 31, occurred_at: '2026-08-02T23:51:14.29808Z', batter_id: '1000589399', pitcher_id: '1000484548',
    inning: 1, half: 'top', outs: 1, play_result: 'Out', hit_type: 'GroundBall',
    exit_velocity_mph: 76.21764, launch_angle_deg: 7.988063, spray_angle_deg: -38.423737,
    projected_distance: 101.65891, hang_time_seconds: 0.994172,
  }
  it('maps the measured fields onto our game id and keeps the whole payload', () => {
    expect(hitRows([hit], 'g1')).toEqual([expect.objectContaining({
      hit_id: 'sess:play:hit', game_id: 'g1', provider_event_id: 'play', inning: 1, outs: 1,
      play_result: 'Out', exit_velocity_mph: 76.21764, spray_angle_deg: -38.423737,
      projected_distance: 101.65891, hang_time_seconds: 0.994172, raw: hit,
    })])
  })
  it('a measurement TrackMan did not take is null, never 0', () => {
    // 0 is a real launch angle and a real spray angle (straightaway center), so it cannot stand in for "none".
    const [row] = hitRows([{ ...hit, projected_distance: null, launch_angle_deg: undefined, outs: '' }], 'g1')
    expect(row).toMatchObject({ projected_distance: null, launch_angle_deg: null, outs: null })
  })
  it('drops a record with no id, which could not be upserted', () => {
    expect(hitRows([{ ...hit, hit_id: '' }], 'g1')).toEqual([])
  })
  it('asks the league nothing without the key', async () => {
    expect(await fetchHits('qk2oug9ikob2a1hl')).toEqual([])
  })
})

// A season of TrackMan published at once is caught up by back-to-back re-ingests, which the league
// throttles. A 429 used to come back as "no tracking" and leave the game behind.
describe('trackmanFetch', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const respond = (...statuses: [number, string?][]) => {
    const calls = statuses.map(([status, after]) =>
      new Response('{}', { status, headers: after ? { 'retry-after': after } : {} }))
    const fetchMock = vi.fn(async () => calls.shift() ?? new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('waits out a 429 and a 503, then reads', async () => {
    const fetchMock = respond([429], [503], [200])
    const waits: number[] = []
    const res = await trackmanFetch('u', {}, async ms => { waits.push(ms) })
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(waits).toEqual([4000, 8000])
  })

  it('honors Retry-After, but never past 20 seconds of an edge function', async () => {
    respond([429, '3'], [429, '600'], [200])
    const waits: number[] = []
    await trackmanFetch('u', {}, async ms => { waits.push(ms) })
    expect(waits).toEqual([3000, 20000])
  })

  it('gives up after three retries and hands back the failure', async () => {
    const fetchMock = respond([429], [429], [429], [429], [200])
    const res = await trackmanFetch('u', {}, async () => {})
    expect(res.status).toBe(429)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('does not retry a refused key', async () => {
    const fetchMock = respond([401])
    expect((await trackmanFetch('u', {}, async () => {})).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

// The fallback to the box score's copy kept a refused key at `ok: true` with no tracking stored.
describe('a refused TrackMan key is reported', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const answer = (status: number, body: unknown = {}) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))
  const heard = () => { const problems: string[] = []; return { problems, refused: (p: string) => { problems.push(p) } } }

  it('a 401 from /activity and from /hits', async () => {
    answer(401)
    const { problems, refused } = heard()
    await fetchTracking('g1', [], 'key', refused)
    await fetchHits('g1', 'key', refused)
    expect(problems).toEqual(['trackman: /activity refused the key (401)', 'trackman: /hits refused the key (401)'])
  })

  it('no key at all, once per game', async () => {
    answer(401)
    const { problems, refused } = heard()
    await fetchTracking('g1', [], undefined, refused)
    await fetchHits('g1', undefined, refused)
    expect(problems).toEqual(['trackman: no WPBL_API_KEY'])
  })

  it('a game with no tracking yet is not a refusal', async () => {
    answer(200, { activity: [], hits: [] })
    const { problems, refused } = heard()
    expect(await fetchTracking('g1', [], 'key', refused)).toEqual([])
    expect(await fetchHits('g1', 'key', refused)).toEqual([])
    expect(problems).toEqual([])
  })

  it('a 404 is not a refusal either', async () => {
    answer(404)
    const { problems, refused } = heard()
    await fetchTracking('g1', [], 'key', refused)
    expect(problems).toEqual([])
  })
})

// transform.ts is the ingest's rules with the database taken out, shared by the edge function
// and the spring rehearsal (scripts/rehearse-wpbl-feed.ts). These pin it on the real 2026 feed,
// so a change to a rule shows up here before it shows up as a rehearsal diff in March.

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/feed-2026/${name}`, import.meta.url), 'utf8'))

// Every entry resolves to its own name, so the rows say who they are without a roster.
const byName = {
  resolve: async (feed: { name?: string }) => feed.name ?? null,
  resolveName: (name: string) => name || null,
}

async function rows(file: string, completedAt = '') {
  const box = fixture(file).boxscore
  return boxscoreRows(box, 'g1', '2026-08-01', id => id || null, byName, completedAt, new Set(), normName)
}

describe('boxscoreRows', () => {
  it('makes a final from a played box score, its lines adding up to its totals', async () => {
    const box = fixture('box-regular-final-8-innings.json').boxscore
    const out = await rows('box-regular-final-8-innings.json')
    expect(out.derivedStatus).toBe('final')
    for (const team of box.teams) {
      const mine = out.batting.filter(r => r.team_id === team.id)
      expect(mine.reduce((a, r) => a + Number(r.h), 0)).toBe(Number(team.totals.hits))
      expect(out.gamePatch[`${team.side}_score`]).toBe(Number(team.totals.runs))
    }
    expect(out.plays.length).toBe(box.plays.length)
    // At-bats, sacrifice bunts and flies against each pitcher (`ab`, `sha`, `sfa`), summing to the
    // team's own pitching totals. Pitcher BABIP needs `sh`: a bunt is not a ball in play.
    for (const team of box.teams) {
      const mine = out.pitching.filter(r => r.team_id === team.id)
      expect(mine.length).toBeGreaterThan(0)
      for (const [ours, feed] of [['ab', 'ab'], ['sh', 'sha'], ['sf', 'sfa']]) {
        expect(mine.reduce((a, r) => a + Number(r[ours]), 0), ours).toBe(Number(team.totals.pitching[feed]))
      }
    }
    // Total bases is ours, not the feed's: one per single, two per double and so on.
    for (const r of out.batting) {
      const h = Number(r.h), d = Number(r.doubles), t = Number(r.triples), hr = Number(r.hr)
      expect(r.tb).toBe(h + d + 2 * t + 3 * hr)
    }
  })

  it('leaves a staged lineup scheduled, with no live state', async () => {
    const out = await rows('box-not-started.json')
    expect(out.derivedStatus).toBe('scheduled')
    expect(out.gamePatch.live_state).toBeNull()
  })

  it('trusts the list’s completed_at over a box score that says it is still going', async () => {
    const box = fixture('box-not-started.json').boxscore
    const out = await boxscoreRows(box, 'g1', null, id => id || null, byName, '2026-09-10T01:51:00Z', new Set(), normName)
    expect(out.derivedStatus).toBe('final')
  })
})

describe('the schedule', () => {
  it('keeps one copy of every game the 2026 list published', () => {
    const { games } = fixture('games.json')
    const phantoms = phantomGameIds(games)
    const kept = games.filter((g: any) => !phantoms.has(g.game_id) && g.home_team_id && g.away_team_id)
    const keys = kept.map((g: any) => {
      const { row } = gameRowOf(g, g.home_team_id, g.away_team_id)
      return `${row.game_date}|${row.start_time}|${row.away_team_id}|${row.home_team_id}`
    })
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('leaves the score off a live game’s list row, so the box score owns it', () => {
    const live = { game_id: 'x', status: 'In Progress - Top of 3rd', scheduled_start: '2026-08-01T18:00:00Z',
      presto_data: { timeZone: 'America/Chicago', score: { home: '2', away: '1' } } }
    expect(gameRowOf(live, 'SF', 'NY').row).not.toHaveProperty('home_score')
    expect(gameRowOf({ ...live, status: 'Final' }, 'SF', 'NY').row.home_score).toBe(2)
  })
})

describe('trackingRows', () => {
  it('drops an event with no activity id, the key it is upserted on', () => {
    expect(trackingRows([{ activity_id: 'a', release_speed: 61.2 }, { release_speed: 60 }], 'g1'))
      .toEqual([expect.objectContaining({ activity_id: 'a', game_id: 'g1', release_speed: 61.2 })])
  })
})
