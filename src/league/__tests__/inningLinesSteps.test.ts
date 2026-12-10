import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { plateAppearanceLines, plateAppearanceLinesInSteps } from '../inningLines'
import { WPBL_LEAGUE } from '../../wpbl/league'
import { applyPlayCorrections, type WpblPlayCorrection } from '../../wpbl/playCorrections'
import type { WpblGame, WpblGamePlay } from '../../wpbl/types'

// The frozen 2026 season, corrections applied as the site reads it: every pass the builder makes
// has real input here, the hit streaks that run across games included.
const DIR = join(__dirname, '../../../archive')
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json'))
type Plays = Parameters<typeof plateAppearanceLines>[1]
type Games = Parameters<typeof plateAppearanceLines>[2]

describe('plateAppearanceLinesInSteps', () => {
  it('builds a season a few games at a time into exactly the lines built whole', async () => {
    // Fresh arrays for each, so neither answers from the other's store.
    const whole = plateAppearanceLines(WPBL_LEAGUE, [...plays] as Plays, [...games] as Games)
    let pauses = 0
    const steps = await plateAppearanceLinesInSteps(WPBL_LEAGUE, [...plays] as Plays, [...games] as Games,
      async () => { pauses++ })
    expect(steps).toEqual(whole)
    expect(whole.length).toBeGreaterThan(2000)
    expect(whole.some(l => l.hitrow > 1)).toBe(true)
    // A step can hold many games on a fast machine, but the season is not one step.
    expect(pauses).toBeGreaterThan(0)
  })

  it('fills the store plateAppearanceLines reads, so the reader after builds nothing', async () => {
    const p = [...plays] as Plays, g = [...games] as Games
    const steps = await plateAppearanceLinesInSteps(WPBL_LEAGUE, p, g, async () => {})
    expect(plateAppearanceLines(WPBL_LEAGUE, p, g)).toBe(steps)
  })

  it('hands back the whole build when a reader needed the lines before the steps finished', async () => {
    const p = [...plays] as Plays, g = [...games] as Games
    let whole: ReturnType<typeof plateAppearanceLines> | null = null
    const steps = await plateAppearanceLinesInSteps(WPBL_LEAGUE, p, g, async () => {
      whole ??= plateAppearanceLines(WPBL_LEAGUE, p, g)
    })
    expect(steps).toBe(whole)
  })

  it('answers at once, without a step, when the lines were already built', async () => {
    const p = [...plays] as Plays, g = [...games] as Games
    const whole = plateAppearanceLines(WPBL_LEAGUE, p, g)
    let pauses = 0
    expect(await plateAppearanceLinesInSteps(WPBL_LEAGUE, p, g, async () => { pauses++ })).toBe(whole)
    expect(pauses).toBe(0)
  })
})
