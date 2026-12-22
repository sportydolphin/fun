import { describe, expect, it } from 'vitest'
import { fieldPlay } from '../derive/fieldMotion'
import { playFielding, type PlayRecord, type RetroFielding } from '../derive/playFielding'
import { bagAt } from '../derive/replayPlayer'

const rec = (fielding: RetroFielding | null, type: PlayRecord['type'] = 'G'): PlayRecord => ({ play_sequence: 1, type, bunt: false, location: null, fielding })
const out = (from: 0 | 1 | 2 | 3, outAt: 1 | 2 | 3 | 4 | null = null) => ({ runner: `r${from}`, from, to: null, out: true, outAt, cause: null })
const to = (from: 0 | 1 | 2 | 3, base: 1 | 2 | 3 | 4) => ({ runner: `r${from}`, from, to: base, out: false, outAt: null, cause: null })
const say = (f: ReturnType<typeof playFielding>) => f.steps.map(s => `${s.from}>${s.to ?? 'away'}${s.base ? `@${s.base}` : ''}`).join(' ')

describe('playFielding', () => {
  it('makes one ball of a 6-4-3, each out on its own throw', () => {
    const f = playFielding({ narrative: 'Jua Park grounded into double play ss to 2b to 1b (0-0); Alexia Jorge out on the play.' }, [out(1), out(0)],
      rec({ by: 'ss', plays: [{ from: 0, by: ['2b', '1b'], out: true }, { from: 1, by: ['ss', '2b'], out: true }], wild: [] }))
    expect(say(f)).toBe('ss>2b@2 2b>1b@1')
    expect(f.outs).toEqual([{ from: 1, at: 2, step: 0 }, { from: 0, at: 1, step: 1 }])
  })

  it('doubles a runner off their own base on a liner, and puts one who tagged up out at the next', () => {
    const line = playFielding({ narrative: 'Jua Park lined into double play 3b to 1b (0-0); London Studer out on the play.' }, [out(1), out(0)],
      rec({ by: '3b', plays: [{ from: 0, by: ['3b'], out: true }, { from: 1, by: ['3b', '1b'], out: true }], wild: [] }, 'L'))
    expect([say(line), line.outs[1].at]).toEqual(['3b>1b@1', 1])
    const tag = playFielding({ narrative: 'Val Perez lined into double play rf to 1b to 3b, sacrifice fly, RBI (0-0); London Studer out on the play.' }, [out(2), out(0)],
      rec({ by: 'rf', plays: [{ from: 0, by: ['rf'], out: true }, { from: 2, by: ['rf', '1b', '3b'], out: true }], wild: [] }, 'F'))
    expect(say(tag)).toBe('rf>1b 1b>3b@3')
  })

  it('runs the ball to the bag when the fielder needed no help', () => {
    const f = playFielding({ narrative: 'Edith De Leija grounded out to 1b unassisted (0-0).' }, [out(0)], rec({ by: '1b', plays: [{ from: 0, by: ['1b'], out: true }], wild: [] }))
    expect([say(f), f.batterOut]).toEqual(['1b>1b@1', null])
  })

  it('sends a throwing error past the base', () => {
    const f = playFielding({ narrative: 'Jua Park reached first on a throwing error by ss (0-0).' }, [to(0, 1)], rec({ by: 'ss', plays: [], wild: [{ by: 'ss', base: 1 }] }))
    expect(say(f)).toBe('ss>away@1')
    const leg = fieldPlay(f, null, [])!.legs[0]
    expect(leg.taker).toBeNull()
    expect(leg.to.x).toBeGreaterThan(bagAt(1).x)
  })

  it('reads a steal from the league\'s words', () => {
    expect(say(playFielding({ narrative: 'Amira Hondras out at third c to ss to 3b, caught stealing (1-1 BK).' }, [out(2, 3)], null))).toBe('c>ss ss>3b@3')
    expect(say(playFielding({ narrative: 'Emi Saiki advanced to second on a throwing error by p, failed pickoff attempt.' }, [to(1, 2)], null))).toBe('p>away@1')
    expect(say(playFielding({ narrative: 'Natsuki Yonetani stole second, advanced to third on a throwing error by c.' }, [to(1, 3)], null))).toBe('c>away@2')
  })

  it('draws nothing where the two accounts part', () => {
    const six = { by: 'ss' as const, plays: [{ from: 0 as const, by: ['ss' as const, '1b' as const], out: true }], wild: [] }
    expect(playFielding({ narrative: 'Jua Park grounded out to 3b (0-0).' }, [out(0)], rec(six))).toMatchObject({ steps: [], batterOut: null, conflict: 'fielder' })
    expect(playFielding({ narrative: 'Jua Park out at first ss to 2b (0-0).' }, [out(0, 1)], rec(six))).toMatchObject({ steps: [], conflict: 'chain' })
    expect(playFielding({ narrative: 'Jua Park grounded out to ss (0-0).' }, [to(0, 1)], rec(six))).toMatchObject({ steps: [], conflict: 'runners' })
    // A second baseman tagging a runner "at third" was in a rundown.
    expect(playFielding({ narrative: 'Rakyung Kim out at second p to 1b, picked off.' }, [out(1, 2)], null)).toMatchObject({ steps: [], conflict: 'cover' })
  })
})
