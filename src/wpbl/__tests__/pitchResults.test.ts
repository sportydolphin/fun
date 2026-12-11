import { describe, expect, it } from 'vitest'
import { resultsByPitchType, type ResultPitch, type ResultPlay } from '../derive/pitchResults'

const play = (sequence: number, pitch_sequence: string, event_type: string, narrative = 'x (1-2)'): ResultPlay =>
  ({ game_id: 'g', sequence, pitch_sequence, event_type, narrative })
const pitch = (pitch_type: string, play_sequence: number | null, pitch_index: number | null): ResultPitch =>
  ({ game_id: 'g', pitch_type, play_sequence, pitch_index })

describe('resultsByPitchType', () => {
  const plays = [
    play(1, 'BSFS', 'strikeout'),   // K on the fourth pitch
    play(2, 'KP', 'double'),        // double on the second
    play(3, 'BBBB', 'walk'),
  ]

  it("reads the call from the scorer's letter and ends a plate appearance on the last pitch", () => {
    const r = resultsByPitchType([
      pitch('Fastball', 1, 1), pitch('Slider', 1, 2), pitch('Fastball', 1, 3), pitch('Slider', 1, 4),
      pitch('Fastball', 2, 1), pitch('ChangeUp', 2, 2),
    ], plays, ['Fastball', 'Slider', 'ChangeUp'])
    expect(r.map(x => x.type)).toEqual(['Fastball', 'Slider', 'ChangeUp'])
    const [fb, sl, ch] = r
    expect(fb).toMatchObject({ pitches: 3, swings: 1, whiffs: 0, pa: 0 })
    expect(sl).toMatchObject({ pitches: 2, swings: 2, whiffs: 2, pa: 1, ab: 1, h: 0, so: 1 })
    expect(ch).toMatchObject({ swings: 1, whiffs: 0, pa: 1, ab: 1, h: 1, tb: 2 })
  })

  it('counts an unlinked pitch toward pitches only', () => {
    const [fb] = resultsByPitchType([pitch('Fastball', null, null), pitch('Fastball', 9, 1)], plays)
    expect(fb).toMatchObject({ pitches: 2, linked: 0, swings: 0 })
  })

  it('gives a walk a plate appearance and no at-bat', () => {
    const [fb] = resultsByPitchType([pitch('Fastball', 3, 4)], plays)
    expect(fb).toMatchObject({ pa: 1, ab: 0, h: 0 })
  })
})
