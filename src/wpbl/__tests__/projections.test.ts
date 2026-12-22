import { describe, expect, it } from 'vitest'
import {
  BAT_KEYS, MAX_POINT, applyTracked, ratingDraws, runValuer, hitterRuns, blendSeasons, seasonProgress, MIN_POINT, PIT_KEYS, REPLACEMENT_MIN_N, TRACKED_MIN_N, depthChart, playingTimeCurve, replacementRates, seasonOdds, batCounts, batEvents, batShape, mean, posterior, projectHitter,
  projectPitcher, regressionPoints, returningProduction, rng, shrinkFactor, trackedBlend, trackedFit, trackedRate, YEAR_DECAY, worldCupEvents, worldCupTranslation,
  type BatKey, type Events, type TrackedFigure,
} from '../derive/projections'
import type { InternationalEvent } from '../../intl/wbsc/international'
import { battingFromCounts, type WpblBattingCounts, type WpblPitchingCounts } from '../stats'

const LEAGUE_BAT: WpblBattingCounts = {
  g: 120, ab: 3400, r: 900, h: 1000, doubles: 160, triples: 20, hr: 110, rbi: 850, bb: 650, so: 480, sb: 200,
  hbp: 80, cs: 40, sf: 30, sh: 40, gdp: 50, ibb: 10,
}
const LEAGUE_PIT: WpblPitchingCounts = {
  g: 300, outs: 2520, h: 1000, r: 900, er: 780, bb: 650, so: 480, hr: 110, w: 60, l: 60, s: 20, bf: 4200,
  pitches: 0, strikes: 0, gs: 120, hbp: 80, wp: 60, bk: 5, sh: 0,
}
const WOBA = { bb: 0.4, hbp: 0.42, single: 0.6, double: 0.95, triple: 1.2, hr: 1.5, n: { bb: 1, hbp: 1, single: 1, double: 1, triple: 1, hr: 1, out: 1 } }
const FIP = { hr: 1.6, bb: 0.4, k: -0.35 }

const hitter = (n: number, rate: Partial<Record<BatKey, number>>): Events<BatKey> => ({
  n, k: n * (rate.k ?? 0.12), bb: n * (rate.bb ?? 0.16), s1: n * (rate.s1 ?? 0.2), xbh: n * (rate.xbh ?? 0.05), hr: n * (rate.hr ?? 0.03),
})

describe('regressionPoints', () => {
  it('finds no talent where every player is the league, and stops at the cap', () => {
    const m = regressionPoints(BAT_KEYS, Array.from({ length: 30 }, () => hitter(100, {})))
    for (const k of BAT_KEYS) expect(m.point[k]).toBe(MAX_POINT)
  })

  it('regresses less as the talent spread widens, never under the floor', () => {
    const narrow = regressionPoints(BAT_KEYS, Array.from({ length: 40 }, (_, i) => hitter(100, { k: 0.1 + (i % 2) * 0.04 })))
    const wide = regressionPoints(BAT_KEYS, Array.from({ length: 40 }, (_, i) => hitter(100, { k: 0.04 + (i % 2) * 0.2 })))
    expect(wide.point.k).toBeLessThan(narrow.point.k)
    expect(wide.point.k).toBeGreaterThanOrEqual(MIN_POINT)
  })

  it('leaves out players under the measuring floor', () => {
    expect(regressionPoints(BAT_KEYS, [hitter(5, {}), hitter(100, {})]).players).toBe(1)
  })
})

describe('posterior', () => {
  const model = { lg: { k: 0.12, bb: 0.16, s1: 0.2, xbh: 0.05, hr: 0.03 }, point: { k: 50, bb: 50, s1: 50, xbh: 50, hr: 50 }, players: 40 }

  it('starts a player with no line from the replacement center, and the line still moves them', () => {
    const repl = replacementRates(BAT_KEYS, [hitter(150, { k: 0.2, hr: 0.01 }), hitter(150, { k: 0.1, hr: 0.01 })])!
    expect(repl.k).toBeCloseTo(0.15)
    expect(mean(posterior(BAT_KEYS, model, null, null, null, repl), 'hr')).toBeCloseTo(0.01)
    // 50 PA of a .3 K rate against 50 of the center's .15.
    expect(mean(posterior(BAT_KEYS, model, hitter(50, { k: 0.3 }), null, null, repl), 'k')).toBeCloseTo(0.225)
    expect(replacementRates(BAT_KEYS, [hitter(REPLACEMENT_MIN_N - 1, {})])).toBeNull()
  })

  it('is the league with no evidence, and halfway at the point', () => {
    expect(mean(posterior(BAT_KEYS, model, null, null), 'k')).toBeCloseTo(0.12)
    expect(mean(posterior(BAT_KEYS, model, hitter(50, { k: 0.3 }), null), 'k')).toBeCloseTo(0.21)
  })

  it('counts a translated World Cup at its weight, and not at all at zero', () => {
    const ones = { k: 1, bb: 1, s1: 1, xbh: 1, hr: 1 }
    const none = { wpbl: 0, wc: 0 }
    const t = {
      factor: { ...ones, k: 2 }, raw: { ...ones, k: 2 }, counts: { k: none, bb: none, s1: none, xbh: none, hr: none },
      r: { k: null, bb: null, s1: null, xbh: null, hr: null }, players: 0,
    }
    const wc = hitter(50, { k: 0.1 })
    expect(mean(posterior(BAT_KEYS, model, null, { events: wc, translation: t, weight: 0 }), 'k')).toBeCloseTo(0.12)
    // 50 PA at half is 25 PA of a 0.2 K rate (0.1 doubled), against 50 of the league's 0.12.
    expect(mean(posterior(BAT_KEYS, model, null, { events: wc, translation: t, weight: 0.5 }), 'k')).toBeCloseTo((25 * 0.2 + 50 * 0.12) / 75)
  })
})

describe('TrackMan', () => {
  // K% = 0.05 + 0.5 x Whiff%, exactly, for twelve hitters.
  const players: [string, Events<BatKey>][] = Array.from({ length: 12 }, (_, i) => [`p${i}`, hitter(100, { k: 0.05 + 0.5 * (0.1 + i * 0.02) })])
  const figs = new Map(players.map(([id], i) => [id, new Map<string, TrackedFigure>([['whiff', { value: 0.1 + i * 0.02, n: 50 }]])]))
  const model = regressionPoints(BAT_KEYS, players.map(([, e]) => e))

  it('fits the line across the players, centered on the league', () => {
    const line = trackedFit('k', 'whiff', players, figs, model)!
    expect(line.slope).toBeCloseTo(0.5, 6)
    expect(line.players).toBe(12)
    expect(trackedRate(line, { value: 0.3, n: 50 })).toBeCloseTo(0.2, 6)
  })

  it('reads nothing from a thin figure, and fits nothing from too few players', () => {
    const line = trackedFit('k', 'whiff', players, figs, model)!
    expect(trackedRate(line, { value: 0.3, n: TRACKED_MIN_N - 1 })).toBeNull()
    expect(trackedFit('k', 'whiff', players.slice(0, 5), figs, model)).toBeNull()
    expect(trackedBlend([line], { k: { figure: 'whiff', weight: 0.75 } }, undefined)).toBeNull()
  })

  it('replaces part of the line rather than adding to it', () => {
    const own = hitter(100, { k: 0.1 })
    const plain = posterior(BAT_KEYS, model, own, null)
    const blended = posterior(BAT_KEYS, model, own, null, { k: { rate: 0.3, weight: 0.5 } })
    // Same evidence, so the same width; the rate moves halfway toward the radar's on the line's share.
    expect(blended.a.k + blended.b.k).toBeCloseTo(plain.a.k + plain.b.k, 9)
    expect(blended.a.k - plain.a.k).toBeCloseTo(100 * 0.5 * (0.3 - 0.1), 9)
    expect(blended.a.bb).toBe(plain.a.bb)
  })
})

describe('worldCupTranslation', () => {
  it('is the ratio between the two settings for the same players, nearly as measured on a big sample', () => {
    const pairs = Array.from({ length: 6 }, (_, i) => ({ wpbl: hitter(6000, { hr: 0.03 + i * 0.005 }), wc: hitter(4000, { hr: 0.015 + i * 0.0025 }) }))
    const t = worldCupTranslation(BAT_KEYS, pairs)
    expect(t.raw.hr).toBeCloseTo(2)
    expect(t.factor.hr).toBeCloseTo(2, 1)
    expect(t.r.hr).toBeCloseTo(1)
    expect(t.players).toBe(6)
  })

  it('pulls a ratio read off a few events toward 1', () => {
    // 15 home runs against 5: the measured 2 keeps under half its log.
    expect(shrinkFactor(2, 15, 5)).toBeGreaterThan(1)
    expect(shrinkFactor(2, 15, 5)).toBeLessThan(Math.SQRT2)
    expect(shrinkFactor(2, 1500, 500)).toBeCloseTo(2, 1)
    expect(shrinkFactor(0.5, 15, 5)).toBeCloseTo(1 / shrinkFactor(2, 15, 5))
    expect(shrinkFactor(2, 0, 5)).toBe(1)
  })

  it('counts an older World Cup for less', () => {
    const line = { g: 5, pa: 20, ab: 18, r: 0, h: 6, doubles: 1, triples: 0, hr: 1, rbi: 0, bb: 2, ibb: 0, so: 3, sb: 0, cs: 0, hbp: 0, sf: 0, sh: 0, gdp: 0, tb: 10 }
    const ev = (year: number) => ({ year, batting: line, pitching: null }) as unknown as InternationalEvent
    expect(worldCupEvents([ev(2026)], 2026).bat!.n).toBe(20)
    expect(worldCupEvents([ev(2024)], 2026).bat!.n).toBeCloseTo(20 * YEAR_DECAY ** 2)
    expect(worldCupEvents([ev(2024)], 2026).bat!.hr).toBeCloseTo(YEAR_DECAY ** 2)
  })

  it('reads 1 and no correlation with too little to go on', () => {
    const t = worldCupTranslation(BAT_KEYS, [{ wpbl: hitter(10, {}), wc: hitter(10, {}) }])
    expect(t.factor.k).toBe(1)
    expect(t.r.k).toBeNull()
  })
})

describe('projections', () => {
  const lg = regressionPoints(BAT_KEYS, [batEvents(LEAGUE_BAT)])

  it('rebuilds the league line from the league rates', () => {
    const t = battingFromCounts(batCounts(batEvents(LEAGUE_BAT), batShape(LEAGUE_BAT)))
    const real = battingFromCounts(LEAGUE_BAT)
    expect(t.obp!).toBeCloseTo(real.obp!, 3)
    expect(t.slg!).toBeCloseTo(real.slg!, 2)
  })

  it('projects a league-average hitter at 100 wRC+, inside the range, and repeats itself', () => {
    const post = posterior(BAT_KEYS, lg, null, null)
    const league = { counts: LEAGUE_BAT, weights: WOBA }
    const a = projectHitter(post, lg, league, { n: 100, draws: 400, seed: 7 })
    expect(a.wrcPlus!).toBeCloseTo(100, 0)
    expect(a.wrcRange!.p10).toBeLessThan(100)
    expect(a.wrcRange!.p90).toBeGreaterThan(100)
    expect(projectHitter(post, lg, league, { n: 100, draws: 400, seed: 7 })).toEqual(a)
  })

  it('draws team ratings around the mean, wider for a team of unknowns', () => {
    const league = { counts: LEAGUE_BAT, weights: WOBA }
    const v = runValuer(league)!
    const unknown = posterior(BAT_KEYS, lg, null, null)
    const proven = posterior(BAT_KEYS, lg, batEvents(LEAGUE_BAT), null)
    expect(v.hit(Object.fromEntries(BAT_KEYS.map(k => [k, mean(unknown, k)])) as Record<BatKey, number>)).toBeCloseTo(hitterRuns(unknown, league)!)
    const team = (post: typeof unknown) => ({ hit: Array.from({ length: 9 }, () => ({ share: 1 / 9, post })), pit: [] })
    const d = ratingDraws([team(unknown), team(proven)], v, (_, hit) => hit, 600, 3)
    const sd = (i: number) => {
      const xs = d.map(x => x[i]); const m = xs.reduce((s, x) => s + x, 0) / xs.length
      return { m, sd: Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length) }
    }
    expect(Math.abs(sd(0).m)).toBeLessThan(0.01)
    expect(sd(0).sd).toBeGreaterThan(2 * sd(1).sd)
  })

  it('projects a league-average pitcher at the league ERA', () => {
    const pm = regressionPoints(PIT_KEYS, [])
    const avg = { lg: { k: 480 / 4200, bb: 730 / 4200, hr: 110 / 4200, h: 890 / 4200 }, point: pm.point, players: 0 }
    const p = projectPitcher(posterior(PIT_KEYS, avg, null, null), avg, { counts: LEAGUE_PIT, weights: FIP }, { n: 120, draws: 300 })
    expect(p.fip!).toBeCloseTo((780 * 7) / 840, 1)
  })

  it('seeds the same stream', () => {
    const a = rng(3), b = rng(3)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })
})

describe('returningProduction', () => {
  it('splits each team by who is back, and dashes WAR it cannot trust', () => {
    const rows = [
      { teamId: 'BOS', playerId: 'a', pa: 100, outs: 0, war: 1.5 },
      { teamId: 'BOS', playerId: 'b', pa: 50, outs: 60, war: 0.5 },
      { teamId: 'SF', playerId: 'c', pa: 80, outs: 0, war: null },
    ]
    const [bos, sf] = returningProduction(rows, new Map([['a', 'BOS']]))
    expect(bos).toMatchObject({ players: 2, back: 1, pa: { back: 100, total: 150 }, outs: { back: 0, total: 60 }, war: { back: 1.5, total: 2 } })
    expect(bos.added).toEqual({ players: 0, pa: 0, outs: 0, war: 0 })
    expect(sf.war).toBeNull()
  })

  it('counts a traded player as a loss to the old team and an addition to the new one', () => {
    const rows = [
      { teamId: 'NY', playerId: 'z', pa: 90, outs: 30, war: 1.2 },
      { teamId: 'NY', playerId: 'y', pa: 40, outs: 0, war: 0.3 },
      { teamId: 'BOS', playerId: 'b', pa: 60, outs: 0, war: 0.4 },
    ]
    const out = returningProduction(rows, new Map([['z', 'BOS'], ['y', 'NY'], ['b', 'BOS']]))
    const ny = out.find(c => c.teamId === 'NY')!
    const bos = out.find(c => c.teamId === 'BOS')!
    expect(ny).toMatchObject({ back: 1, pa: { back: 40, total: 130 }, added: { players: 0 } })
    expect(bos).toMatchObject({ players: 1, back: 1, pa: { back: 60, total: 60 }, added: { players: 1, pa: 90, outs: 30, war: 1.2 } })
  })
})

describe('team strength', () => {
  it('measures each rank\'s mean share of its team\'s trips', () => {
    // Team A splits 60/40, team B 100 alone: rank 1 averages .8, rank 2 .2.
    const c = playingTimeCurve([[40, 60], [100], []])
    expect(c[0]).toBeCloseTo(0.8)
    expect(c[1]).toBeCloseTo(0.2)
  })

  it('plays the best first and fills the rest at replacement', () => {
    const d = depthChart([{ id: 'a', value: 0.01 }, { id: 'b', value: 0.05 }], [0.5, 0.3, 0.2], -0.04)
    expect(d.slots.map(s => s.id)).toEqual(['b', 'a', null])
    expect(d.open).toBe(1)
    expect(d.value).toBeCloseTo(0.5 * 0.05 + 0.3 * 0.01 + 0.2 * -0.04)
    // A player past the curve's end plays no share.
    expect(depthChart([{ id: 'a', value: 1 }, { id: 'b', value: 1 }], [1], 0).value).toBeCloseTo(1)
  })
})

describe('seasonOdds', () => {
  const format = { gamesPerPair: 5, pairs: [[1, 4], [2, 3]] as const, semiWins: 2, finalWins: 3 }

  it('splits evenly among equal teams, and every chance sums to one', () => {
    const o = seasonOdds([[0.5, 0.5, 0.5, 0.5]], format, 4000)
    for (const t of o) {
      expect(t.wins).toBeCloseTo(7.5, 0)
      expect(t.title).toBeGreaterThan(0.2)
      expect(t.title).toBeLessThan(0.3)
    }
    expect(o.reduce((s, t) => s + t.first, 0)).toBeCloseTo(1)
    expect(o.reduce((s, t) => s + t.final, 0)).toBeCloseTo(2)
    expect(o.reduce((s, t) => s + t.title, 0)).toBeCloseTo(1)
  })

  it('favors the stronger team, short of a sure thing', () => {
    const o = seasonOdds([[0.65, 0.5, 0.5, 0.35]], format, 4000)
    expect(o[0].wins).toBeGreaterThan(o[3].wins)
    expect(o[0].title).toBeGreaterThan(o[1].title)
    expect(o[0].title).toBeLessThan(0.7)
    expect(o[0].winsRange.p10).toBeLessThanOrEqual(o[0].winsRange.p90)
  })

  it('keeps the games played and plays only the rest', () => {
    // Team 0 has won all 3 it played; one game is left, against team 1.
    const o = seasonOdds([[0.5, 0.5, 0.5, 0.5]], { ...format, schedule: { wins: [3, 0, 1, 2], remaining: [[0, 1]] } }, 4000)
    expect(o[0].wins).toBeCloseTo(3.5, 1)
    expect(o[0].winsRange.p10).toBe(3)
    expect(o[0].winsRange.p90).toBe(4)
    expect(o[2].wins).toBe(1)
    expect(o[0].first).toBeGreaterThan(0.9)
  })
})

describe('in-season blending', () => {
  const line = (n: number, k: number): Events<BatKey> => ({ n, k, bb: 0, s1: 0, xbh: 0, hr: 0 })

  it('reads the share of the season played, held to 0..1', () => {
    expect(seasonProgress(0, 30)).toBe(0)
    expect(seasonProgress(15, 30)).toBe(0.5)
    expect(seasonProgress(31, 30)).toBe(1)
    expect(seasonProgress(3, 0)).toBe(0)
  })

  it('counts the last season in full before a game, and a year old at the end', () => {
    expect(blendSeasons(BAT_KEYS, null, line(100, 20), 0)!.n).toBe(100)
    const end = blendSeasons(BAT_KEYS, line(50, 5), line(100, 20), 1)!
    expect(end.n).toBeCloseTo(50 + 100 * YEAR_DECAY)
    expect(end.k).toBeCloseTo(5 + 20 * YEAR_DECAY)
    expect(blendSeasons(BAT_KEYS, line(50, 5), null, 1)!.n).toBe(50)
    expect(blendSeasons(BAT_KEYS, null, null, 1)).toBeNull()
  })

  it('moves a rate toward the radar over the same trips, never adding any', () => {
    const e = applyTracked(BAT_KEYS, line(100, 20), { k: { rate: 0.3, weight: 0.5 } })
    expect(e.n).toBe(100)
    expect(e.k).toBeCloseTo(25)
    expect(applyTracked(BAT_KEYS, line(100, 20), null).k).toBe(20)
  })
})
