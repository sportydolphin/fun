import { describe, expect, it } from 'vitest'
import {
  addPitch, disciplineMin, emptyDiscipline, inZone, rankDiscipline, rateOf, readPitch, tallyDiscipline,
  tallyDisciplineBy, DISCIPLINE_GATES, DISCIPLINE_RATES, type DisciplineInput,
} from '../derive/discipline'
import { summarize, type ExplorerPitch } from '../derive/pitchExplorer'
import { ZONE_BOT, ZONE_HALF, ZONE_TOP } from '../zoneGeometry'

const MID = (ZONE_BOT + ZONE_TOP) / 2
const IN = { side: 0, height: MID }
const OUT = { side: ZONE_HALF + 0.5, height: MID }
const p = (over: Partial<DisciplineInput> & { who?: string } = {}): DisciplineInput & { who?: string } =>
  ({ ...IN, call: 'ball', ...over })

describe('inZone', () => {
  it('takes the edges as in, any part of the ball', () => {
    expect(inZone(ZONE_HALF, ZONE_TOP)).toBe(true)
    expect(inZone(-ZONE_HALF, ZONE_BOT)).toBe(true)
    expect(inZone(ZONE_HALF + 0.01, MID)).toBe(false)
    expect(inZone(0, ZONE_BOT - 0.01)).toBe(false)
  })
})

describe('readPitch', () => {
  it('reads a foul tip (arriving as swinging) as a swing and a whiff', () => {
    expect(readPitch(p({ call: 'swinging' }))).toMatchObject({ swing: true, whiff: true })
  })
  it('keeps the call when the location is missing, and the location when the call is', () => {
    expect(readPitch(p({ side: null, call: 'foul' }))).toMatchObject({ zone: null, swing: true })
    expect(readPitch(p({ call: null }))).toMatchObject({ zone: true, swing: null })
  })
  it('takes an intentional ball out of the zone and chase counts only', () => {
    expect(readPitch(p({ ...OUT, intentional: true }))).toMatchObject({ zone: null, swing: false })
  })
  it('reads a hit batter as a take', () => {
    expect(readPitch(p({ call: 'hbp' }))).toMatchObject({ swing: false, whiff: false, calledStrike: false })
  })
})

describe('tallyDiscipline', () => {
  const pitches: DisciplineInput[] = [
    p({ ...IN, call: 'called' }),
    p({ ...IN, call: 'swinging' }),
    p({ ...IN, call: 'inplay' }),
    p({ ...OUT, call: 'ball' }),
    p({ ...OUT, call: 'swinging' }),
    p({ ...OUT, call: 'foul' }),
    p({ ...OUT, call: 'ball', intentional: true }),
    p({ side: null, height: null, call: 'foul' }),
    p({ ...OUT, call: null }),
  ]
  const c = tallyDiscipline(pitches)

  it('counts each rate over only the pitches that can answer it', () => {
    expect(c).toEqual({
      pitches: 9, located: 7, inZone: 3, called: 8, swings: 5, whiffs: 2, calledStrikes: 1,
      zoneCalled: 3, zoneSwings: 2, zoneWhiffs: 1, outCalled: 3, chases: 2, chaseWhiffs: 1,
    })
  })

  it('prices every rate from its own numerator and denominator', () => {
    expect(rateOf(c, 'zone')).toBeCloseTo(3 / 7)
    expect(rateOf(c, 'swing')).toBeCloseTo(5 / 8)
    expect(rateOf(c, 'chase')).toBeCloseTo(2 / 3)
    expect(rateOf(c, 'zoneSwing')).toBeCloseTo(2 / 3)
    expect(rateOf(c, 'zoneContact')).toBeCloseTo(1 / 2)
    expect(rateOf(c, 'whiff')).toBeCloseTo(2 / 5)
    expect(rateOf(c, 'csw')).toBeCloseTo(3 / 8)
    expect(rateOf(emptyDiscipline(), 'chase')).toBeNull()
  })

  it('adds up across groups', () => {
    const by = tallyDisciplineBy(pitches.map((x, i) => ({ ...x, who: i % 2 ? 'a' : 'b' })), x => x.who ?? null)
    const sum = emptyDiscipline()
    for (const g of by.values()) for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += g[k]
    expect(sum).toEqual(c)
  })

  it('agrees with the pitch explorer, which reads its swings and zone from here', () => {
    const asExplorer = pitches.map(x => ({ ...x, speed: null, exitSpeed: null, final: false, pa: null }) as unknown as ExplorerPitch)
    const s = summarize(asExplorer)
    expect({ located: s.located, inZone: s.inZone, called: s.called, swings: s.swings, whiffs: s.whiffs, outCalled: s.outCalled, chases: s.chases })
      .toEqual({ located: c.located, inZone: c.inZone, called: c.called, swings: c.swings, whiffs: c.whiffs, outCalled: c.outCalled, chases: c.chases })
  })

  it('leaves a pitch with no key out of every group', () => {
    expect(tallyDisciplineBy([p()], () => null).size).toBe(0)
  })

  it('adds in place', () => {
    const one = emptyDiscipline()
    expect(addPitch(one, p({ call: 'called' }))).toBe(one)
    expect(one.calledStrikes).toBe(1)
  })
})

describe('gates', () => {
  it('scales with the games tracked, above a floor', () => {
    const g = DISCIPLINE_GATES.hitting.chase!
    expect(disciplineMin('hitting', 'chase', 0)).toBe(g.floor)
    expect(disciplineMin('hitting', 'chase', 100)).toBe(Math.round(g.perGame * 100))
  })
  it('refuses a rate nobody has measured a gate for', () => {
    expect(() => disciplineMin('hitting', 'csw', 30)).toThrow(/tracking-reliability/)
  })
  it('names every gated rate', () => {
    for (const side of ['hitting', 'pitching'] as const) {
      for (const k of Object.keys(DISCIPLINE_GATES[side])) expect(DISCIPLINE_RATES).toHaveProperty(k)
    }
  })
})

describe('rankDiscipline', () => {
  const counts = new Map([
    ['a', tallyDiscipline([p({ ...OUT, call: 'swinging' }), p({ ...OUT, call: 'ball' })])],
    ['b', tallyDiscipline([p({ ...OUT, call: 'ball' }), p({ ...OUT, call: 'ball' })])],
    ['c', tallyDiscipline([p({ ...OUT, call: 'foul' })])],
    ['gone', tallyDiscipline([p({ ...OUT, call: 'foul' }), p({ ...OUT, call: 'foul' })])],
  ])
  const players = new Map([['a', 'A'], ['b', 'B'], ['c', 'C']])
  it('gates on the rate\'s own denominator and drops players it cannot name', () => {
    const r = rankDiscipline(counts, id => players.get(id), 'chase', 2, false)
    expect(r.map(x => x.player)).toEqual(['B', 'A'])
    expect(r[0]).toMatchObject({ value: 0, n: 2 })
  })
  it('orders by the side asked for', () => {
    expect(rankDiscipline(counts, id => players.get(id), 'chase', 2, true).map(x => x.player)).toEqual(['A', 'B'])
  })
})
