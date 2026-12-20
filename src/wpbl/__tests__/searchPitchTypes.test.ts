import { describe, expect, it } from 'vitest'
import { parsePitchTypeAsk } from '../searchPitchTypes'
import { parseTrackingAsk } from '../searchTracking'

// Pitch types in the search box (searchPitchTypes.ts), from the stored arsenals. Pinned here because
// they share words with the season figures: "slider spin" is a slider's, "fastball velocity" the
// season's, and "fastball run value" a season figure too.

describe('parsePitchTypeAsk', () => {
  it('reads a type and what is asked of it', () => {
    expect(parsePitchTypeAsk('slider spin')).toEqual({ pitch: 'Slider', metric: 'spin', low: false, season: null, post: false })
    expect(parsePitchTypeAsk('fastest curveball')).toMatchObject({ pitch: 'Curveball', metric: 'velo', low: false })
    expect(parsePitchTypeAsk('slowest changeup')).toMatchObject({ pitch: 'ChangeUp', metric: 'velo', low: true })
    expect(parsePitchTypeAsk('best slider')).toMatchObject({ pitch: 'Slider', metric: 'xWhiff' })
    expect(parsePitchTypeAsk('changeup whiff rate')).toMatchObject({ pitch: 'ChangeUp', metric: 'whiff' })
    expect(parsePitchTypeAsk('slider xwhiff leaders')).toMatchObject({ pitch: 'Slider', metric: 'xWhiff' })
    expect(parsePitchTypeAsk('most slider break')).toMatchObject({ pitch: 'Slider', metric: 'hbreak' })
    expect(parsePitchTypeAsk('curveball drop')).toMatchObject({ pitch: 'Curveball', metric: 'vbreak', low: true })
    expect(parsePitchTypeAsk('fastball spin')).toMatchObject({ pitch: 'Fastball', metric: 'spin' })
    expect(parsePitchTypeAsk('curveballs')).toMatchObject({ pitch: 'Curveball', metric: null })
    expect(parsePitchTypeAsk('splitter usage 2026')).toMatchObject({ pitch: 'Splitter', metric: 'usage', season: 2026 })
    expect(parsePitchTypeAsk('fastest curveball in the playoffs')).toMatchObject({ pitch: 'Curveball', post: true })
    // Every game, not the playoffs alone, and no "incl" left over as a name.
    expect(parsePitchTypeAsk('fastest curveball incl playoffs')).toEqual({ pitch: 'Curveball', metric: 'velo', low: false, season: null, post: false, all: true })
  })

  it('reads a pitcher beside a type, and a pitcher\'s whole arsenal', () => {
    expect(parsePitchTypeAsk('sato slider spin')).toMatchObject({ pitch: 'Slider', metric: 'spin', who: 'sato' })
    expect(parsePitchTypeAsk("Ayami Sato's curveball")).toMatchObject({ pitch: 'Curveball', metric: null, who: 'ayami sato' })
    expect(parsePitchTypeAsk('sato arsenal')).toEqual({ pitch: null, metric: null, low: false, who: 'sato', season: null, post: false })
    expect(parsePitchTypeAsk('sato pitch mix')).toMatchObject({ pitch: null, who: 'sato' })
    expect(parsePitchTypeAsk('whitmore pitch types')).toMatchObject({ pitch: null, who: 'whitmore' })
  })

  it('leaves alone what other answers own', () => {
    for (const t of ['fastball velocity', 'fastball velo leaders', 'sato fastball velocity', 'fastball run value',
      'breaking ball run value', 'lineup changes', 'pitching changes', 'arsenal', 'pitch mix', 'hunters slider spin',
      'spin rate leaders', 'fastest pitch', 'sato', 'hunters']) {
      expect(parsePitchTypeAsk(t), t).toBeNull()
    }
    // Those stay the season figures.
    expect(parseTrackingAsk('fastball velocity')).toMatchObject({ kind: 'average', stat: 'fbVelo' })
    expect(parseTrackingAsk('fastball run value')).toMatchObject({ kind: 'average', stat: 'fbRuns' })
  })

  it('takes the fastest fastball as a fastball\'s', () => {
    expect(parsePitchTypeAsk('fastest fastball')).toMatchObject({ pitch: 'Fastball', metric: 'velo' })
  })
})
