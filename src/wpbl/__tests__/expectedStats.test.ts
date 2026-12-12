import { describe, it, expect } from 'vitest'
import {
  contactResult, fitContactModel, joinBalls, expectedStats, xRates, CONTACT_MODEL,
  type TrainingBall, type XPlay, type XBall,
} from '../derive/expectedStats'
import type { WobaWeights } from '../derive/linearWeights'

// Expected stats price each tracked ball in play by the league's balls hit like it, and leave
// everything else as it happened. What makes the gap between a line and its expected twin mean
// anything: a ball is never its own neighbor, and the untracked parts of a line count the same on
// both sides, so the gap comes from the priced balls alone.

let seq = 0
const play = (event_type: string, over: Partial<XPlay> = {}): XPlay => ({
  game_id: 'g1', sequence: ++seq, batter_id: 'bat', pitcher_id: 'pit', event_type,
  narrative: '', pitch_sequence: 'BX', ...over,
})

const W: WobaWeights = {
  bb: 0.7, hbp: 0.72, single: 0.9, double: 1.25, triple: 1.6, hr: 2.0,
  n: { bb: 99, hbp: 99, single: 99, double: 99, triple: 99, hr: 99, out: 99 },
}

describe('what a ball in play came to', () => {
  it('names hits and outs, and nothing that is not a batted ball priced here', () => {
    expect(contactResult(play('single'))).toBe('single')
    expect(contactResult(play('home_run'))).toBe('hr')
    expect(contactResult(play('groundout'))).toBe('out')
    expect(contactResult(play('fielders_choice'))).toBe('out')
    // Reached on error is an out for the batter, as in batting average.
    expect(contactResult(play('unknown', { narrative: 'Kate Blunt reached on an error by ss' }))).toBe('out')
    for (const e of ['walk', 'strikeout', 'hit_by_pitch', 'sacrifice']) expect(contactResult(play(e))).toBeNull()
    // A sacrifice bunt is filed as the groundout it was.
    expect(contactResult(play('groundout', { narrative: 'Jo Lee SAC bunt, grounded out to p' }))).toBeNull()
    // A runner's event carries the batter's name but no pitch sequence or count.
    expect(contactResult(play('single', { pitch_sequence: null, narrative: 'advanced to 2nd' }))).toBeNull()
  })
})

describe('the contact model', () => {
  // A cluster of hard line drives that are all hits, and a cluster of pop-ups that are all outs.
  const liners: TrainingBall[] = Array.from({ length: 30 }, (_, i) => ({ exit: 88 + (i % 5), launch: 14 + (i % 4), result: 'single' }))
  const popups: TrainingBall[] = Array.from({ length: 30 }, (_, i) => ({ exit: 65 + (i % 5), launch: 60 + (i % 4), result: 'out' }))
  const model = fitContactModel([...liners, ...popups])

  it('prices a ball by the balls hit like it', () => {
    expect(1 - model.predict(90, 15).out).toBeGreaterThan(0.9)
    expect(1 - model.predict(67, 61).out).toBeLessThan(0.1)
  })

  it('never lets a ball be its own neighbor', () => {
    // A lone home run far from everything: with itself in, it would price as a near-certain home
    // run; left out, it leans on the rest of the chart.
    const lone: TrainingBall = { exit: 110, launch: 30, result: 'hr' }
    const m = fitContactModel([...liners, ...popups, lone])
    const i = liners.length + popups.length
    expect(m.predict(lone.exit, lone.launch, i).hr).toBeLessThan(0.05)
    expect(m.predict(lone.exit, lone.launch).hr).toBeGreaterThan(0.2)
  })

  it('gives probabilities that sum to one', () => {
    for (const [e, l] of [[90, 15], [67, 61], [40, -40], [120, 80]]) {
      const p = model.predict(e, l)
      expect(p.out + p.single + p.double + p.triple + p.hr).toBeCloseTo(1, 9)
    }
  })

  it('is fit to the settings the check script picked', () => {
    expect(CONTACT_MODEL).toEqual({ bandwidth: { exit: 4, launch: 3 }, prior: 2, broad: 3, linear: 0.2 })
  })
})

describe('a line and its expected twin', () => {
  const train: TrainingBall[] = [
    ...Array.from({ length: 40 }, (_, i) => ({ exit: 88 + (i % 5), launch: 14 + (i % 4), result: 'single' as const })),
    ...Array.from({ length: 40 }, (_, i) => ({ exit: 65 + (i % 5), launch: 60 + (i % 4), result: 'out' as const })),
  ]
  const model = fitContactModel(train)

  it('counts walks, strikeouts and untracked balls the same on both sides, and prices tracked balls', () => {
    seq = 0
    const plays = [
      play('walk'), play('strikeout'),
      play('single'),                      // untracked: a hit on both sides
      play('flyout'),                      // tracked, hit like a line drive: an out worth a hit
      play('single'),                      // tracked, hit like a pop-up: a hit worth an out
      play('walk', { narrative: 'Jo Lee intentionally walked' }),            // out of both
      play('groundout', { narrative: 'Jo Lee SAC bunt, grounded out to p' }), // out of both
    ]
    const balls: XBall[] = [
      { game_id: 'g1', play_sequence: 4, exit: 90, launch: 15 },
      { game_id: 'g1', play_sequence: 5, exit: 67, launch: 61 },
    ]
    const joined = joinBalls(plays, balls)
    expect(joined.size).toBe(2)
    const x = expectedStats(plays, joined, model, W)
    const t = x.batting.get('bat')!
    expect(t.pa).toBe(5)
    expect(t.ab).toBe(4)
    expect(t.bip).toBe(2)
    expect(t.h).toBe(2)
    // One untracked hit, about one for the liner caught, about none for the pop-up that fell.
    expect(t.xh).toBeGreaterThan(1.85)
    expect(t.xh).toBeLessThan(2.15)
    // The pitcher's side is the same plate appearances.
    expect(x.pitching.get('pit')).toEqual(t)
    // wOBA is stretched onto the OBP scale: here OBP is (1 walk + 2 hits) / 5.
    const r = xRates(x.league, x.scale)
    expect(r.woba).toBeCloseTo(3 / 5, 9)
    expect(x.balls.map(b => b.result).sort()).toEqual(['out', 'single'])
  })

  it('leaves the line as it was when no ball is tracked', () => {
    seq = 0
    const plays = [play('single'), play('groundout'), play('home_run'), play('walk')]
    const x = expectedStats(plays, new Map(), model, W)
    const r = xRates(x.batting.get('bat')!, x.scale)
    expect(r.xba).toBe(r.ba)
    expect(r.xslg).toBe(r.slg)
    expect(r.xwoba).toBe(r.woba)
  })
})
