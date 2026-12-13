import { describe, it, expect } from 'vitest'
import { pitchArsenal } from '../derive/pitchArsenal'
import type { ExplorerPitch } from '../derive/pitchExplorer'
import type { WpblGame } from '../types'

const games = [
  { id: 'g1', game_date: '2026-07-01', status: 'final', game_type: 'regular' },
  { id: 'p1', game_date: '2026-09-01', status: 'final', game_type: 'postseason', counts_in_standings: false },
] as unknown as WpblGame[]
let n = 0
const pitch = (o: Partial<ExplorerPitch>): ExplorerPitch => ({
  id: String(n++), game_id: 'g1', pitcherId: 'p', type: 'Fastball', estimated: false,
  speed: 70, spin: 2000, hbreak: 8, vbreak: -40, call: 'ball', ...o,
}) as ExplorerPitch

describe('pitchArsenal', () => {
  it('averages each type, shares it out of the typed pitches, and joins the stuff grade', () => {
    const rows = pitchArsenal([
      pitch({ speed: 72, call: 'swinging' }), pitch({ speed: 70, call: 'foul' }), pitch({ spin: 4100 }),
      pitch({ type: 'Slider', speed: 60, call: 'swinging' }),
      // Left out of every count: an estimated type, an untyped one, and a playoff game.
      pitch({ estimated: true }), pitch({ type: 'Other' }), pitch({ game_id: 'p1' }),
    ], games, 'regular', [{ pitcherId: 'p', type: 'Fastball', pitches: 3, xWhiff: 0.14, swings: 2, whiffs: 1 }], 1)
    const fb = rows.find(r => r.type === 'Fastball')!
    expect(fb).toMatchObject({ pitches: 3, usage: 0.75, velo: 212 / 3, xWhiff: 0.14, whiff: 0.5 })
    // A spin read twice (4,100 rpm) is the radar's mistake, not a pitch.
    expect(fb.spin).toBe(2000)
    expect(rows.find(r => r.type === 'Slider')).toMatchObject({ pitches: 1, usage: 0.25, xWhiff: null, whiff: 1 })
  })

  it('lists a type only at the minimum', () => {
    expect(pitchArsenal([pitch({}), pitch({ type: 'Slider' })], games, 'regular', [], 2)).toEqual([])
  })
})
