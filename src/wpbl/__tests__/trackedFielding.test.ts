import { describe, expect, it } from 'vitest'
import {
  ballFate, catchProbability, fitLogistic, landing, nearestPosition, outfieldLines, popLines, stealThrows,
  type CatchModel, type CatcherThrow, type FieldedBall, type OutfieldSpots,
} from '../derive/trackedFielding'

const play = (sequence: number, narrative: string, extra: Record<string, unknown> = {}) => ({
  game_id: 'g', sequence, team_id: 'away', narrative, event_type: null, pitch_sequence: null, ...extra,
})

describe('ballFate', () => {
  it("reads a catch from the batter's own clause", () => {
    expect(ballFate(play(1, 'Jo Park flied out to cf (1-1 BK).'))).toEqual({ kind: 'caught', pos: 'cf' })
    expect(ballFate(play(1, 'Jo Park lined into double play rf to 1b (0-0); Al Day out on the play.'))).toEqual({ kind: 'caught', pos: 'rf' })
    expect(ballFate(play(1, 'Jo Park flied out to lf, sacrifice fly, RBI (0-0); Al Day scored.'))).toEqual({ kind: 'caught', pos: 'lf' })
  })

  it("leaves out an infielder's catch, a home run, and a ball the scorer calls a grounder", () => {
    expect(ballFate(play(1, 'Jo Park popped up to 2b (0-0).'))).toEqual({ kind: 'skip' })
    expect(ballFate(play(1, 'Jo Park homered to left field (1-0 B).', { is_hit: true }))).toEqual({ kind: 'skip' })
    expect(ballFate(play(1, 'Jo Park grounded out to ss (0-0).'))).toEqual({ kind: 'skip' })
  })

  it("puts a hit on nobody yet, and an outfielder's error on that outfielder", () => {
    expect(ballFate(play(1, 'Jo Park singled to center field (0-0).', { is_hit: true }))).toEqual({ kind: 'fell', pos: null })
    expect(ballFate(play(1, 'Jo Park reached on an error by lf (0-0).'))).toEqual({ kind: 'fell', pos: 'lf' })
    expect(ballFate(play(1, 'Jo Park reached on an error by ss (0-0).'))).toEqual({ kind: 'skip' })
  })
})

describe('the outfield', () => {
  const spots: OutfieldSpots = { lf: { x: -110, y: 230 }, cf: { x: 0, y: 270 }, rf: { x: 110, y: 230 } }
  const ball = (spray: number, distance: number, hang = 4, sequence = 1): FieldedBall =>
    ({ game_id: 'g', play_sequence: sequence, spray, distance, hang, launch: 30 })

  it('lands a ball by its direction, left field negative', () => {
    const l = landing({ spray: -30, distance: 200 })
    expect(l.x).toBeCloseTo(-100)
    expect(l.y).toBeCloseTo(173.2, 1)
  })

  it("gives a ball that fell in to the nearest position's spot", () => {
    expect(nearestPosition(spots, ball(-28, 260))).toBe('lf')
    expect(nearestPosition(spots, ball(2, 280))).toBe('cf')
    expect(nearestPosition(spots, ball(30, 240))).toBe('rf')
  })

  it('credits the fielder standing there, against the model', () => {
    const model: CatchModel = { spots, coef: [0, 0, 0], n: 0 } // every ball a coin flip
    const balls = [ball(0, 270, 4, 1), ball(0, 270, 4, 2), ball(-30, 250, 4, 3)]
    const plays = [
      play(1, 'A flied out to cf (0-0).'),
      play(2, 'B singled to center field (0-0).', { is_hit: true }),
      play(3, 'C flied out to lf (0-0).'),
    ]
    const games = [{ id: 'g', home_team_id: 'home', away_team_id: 'away' }]
    const at = (_g: string, team: string, pos: string) => (team === 'home' ? `${pos}-player` : null)
    const lines = outfieldLines(model, balls, plays, games, at)
    expect(lines.get('cf-player')).toEqual({ chances: 2, outs: 1, expected: 1 })
    expect(lines.get('lf-player')).toEqual({ chances: 1, outs: 1, expected: 0.5 })
  })

  it('fits a logistic curve that recovers its direction', () => {
    // Out when the speed needed is low: a negative slope on it.
    const xs: number[][] = [], ys: number[] = []
    for (let s = 0; s <= 40; s++) for (let k = 0; k < 4; k++) { xs.push([1, s]); ys.push(s + k * 3 < 25 ? 1 : 0) }
    const w = fitLogistic(xs, ys)
    expect(w[1]).toBeLessThan(0)
    const model: CatchModel = { spots, coef: [w[0], w[1], 0], n: xs.length }
    // reach / hang is the speed needed: 10 ft/s is an easy catch, 40 a hopeless one.
    expect(catchProbability(model, 40, 4)).toBeGreaterThan(0.9)
    expect(catchProbability(model, 160, 4)).toBeLessThan(0.1)
  })
})

describe('stealThrows', () => {
  const t = (play_sequence: number, pitch_index: number, pop = 2.3): CatcherThrow =>
    ({ game_id: 'g', play_sequence, pitch_index, pop, exchange: 0.8 })

  it('keeps the one throw in a plate appearance with one attempt at second', () => {
    const plays = [
      play(1, 'A singled to left field (0-0).', { pitch_sequence: 'X' }),
      play(2, 'A stole second.'),
      play(3, 'B walked (3-0 BBBB).', { pitch_sequence: 'BBBB' }),
    ]
    expect(stealThrows([t(3, 3)], plays)).toHaveLength(1)
  })

  it('drops the throw around the horn after a strikeout, a pickoff beside it, and a steal of third', () => {
    const k = [
      play(1, 'A singled to left field (0-0).', { pitch_sequence: 'X' }),
      play(2, 'A stole second.'),
      play(3, 'B struck out swinging (1-2 KBKS).', { pitch_sequence: 'KBKS' }),
    ]
    expect(stealThrows([t(3, 4)], k)).toHaveLength(0)
    expect(stealThrows([t(3, 2)], k)).toHaveLength(1)
    const pickoff = [play(1, 'A singled (0-0).', { pitch_sequence: 'X' }), play(2, 'A Failed pickoff attempt.'), play(3, 'A stole second.'), play(4, 'B walked (3-0 BBBB).', { pitch_sequence: 'BBBB' })]
    expect(stealThrows([t(4, 2)], pickoff)).toHaveLength(0)
    const third = [play(1, 'A doubled (0-0).', { pitch_sequence: 'X' }), play(2, 'A stole third.'), play(3, 'B walked (3-0 BBBB).', { pitch_sequence: 'BBBB' })]
    expect(stealThrows([t(3, 2)], third)).toHaveLength(0)
  })

  it("drops a caught stealing the pitcher started, and averages a catcher's throws", () => {
    const fromP = [play(1, 'A singled (0-0).', { pitch_sequence: 'X' }), play(2, 'A out at second p to ss, caught stealing.'), play(3, 'B walked (3-0 BBBB).', { pitch_sequence: 'BBBB' })]
    expect(stealThrows([t(3, 2)], fromP)).toHaveLength(0)
    const cs = [
      play(1, 'A singled (0-0).', { pitch_sequence: 'X' }), play(2, 'A out at second c to 2b, caught stealing.'),
      play(3, 'B walked (3-0 BBBB).', { pitch_sequence: 'BBBB' }),
      play(4, 'B stole second.'), play(5, 'C grounded out to ss (1-1 BX).', { pitch_sequence: 'BX' }),
    ]
    const lines = [{ game_id: 'g', player_id: 'cat', team_id: 'home', position: 'c' }]
    const pop = popLines([t(3, 2, 2.0), t(5, 1, 2.4)], cs, [{ id: 'g', home_team_id: 'home', away_team_id: 'away' }], lines, [{ id: 'cat', name: 'Cat Cher' }])
    expect(pop.get('cat')).toMatchObject({ throws: 2, best: 2.0, exchanges: 2 })
    expect(pop.get('cat')!.pop).toBeCloseTo(2.2)
  })
})
