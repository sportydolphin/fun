import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { plateAppearanceLines } from '../../league/inningLines'
import { scopedGames } from '../../league/season'
import { WPBL_LEAGUE } from '../league'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { situationalCounts } from '../derive/situational'
import { rbiPairs } from '../derive/rbiPairs'
import { buildWpblBoard, buildWpblBoardInSteps, type WpblBoardInput } from '../searchAnswers'
import type { WpblBattingLine, WpblGame, WpblGamePlay, WpblPitchingLine, WpblPlayer, WpblRunValuePlay } from '../types'

// The frozen 2026 season, corrections applied as the site reads it. The counts read the lines built
// on the log and the schedule exactly as handed in (the store the search box and Find fill), then cut
// to the slice; these hold that to the cut-first build they replaced, which counted the same plays.
const DIR = join(__dirname, '../../../archive')
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json')) as unknown as WpblRunValuePlay[]
const players = [...new Map(plays.filter(p => p.batter_id && p.batter_name)
  .map(p => [p.batter_id!, { id: p.batter_id!, name: p.batter_name!, team_id: null }])).values()] as unknown as WpblPlayer[]

/** The slice cut first, into fresh arrays, as both counts did until Dec 2026. */
const cutFirst = (scope: 'regular' | 'postseason') => {
  const g = scopedGames([...games], scope).filter(x => x.status === 'final')
  const ids = new Set(g.map(x => x.id))
  return { p: plays.filter(x => ids.has(x.game_id)), g }
}

describe('the play-log counts read the stored lines', () => {
  it('count the same with the season handed in whole as cut to the slice first', () => {
    for (const scope of ['regular', 'postseason'] as const) {
      const { p, g } = cutFirst(scope)
      expect(situationalCounts(plays, games, scope)).toEqual(situationalCounts(p, g, scope))
      expect(rbiPairs(plays, games, players, scope)).toEqual(rbiPairs(p, g, players, scope))
    }
  })

  it('narrow to each batter\'s own games the same way as a filtered log', () => {
    const keep = new Map([...new Set(plays.map(p => p.batter_id).filter(Boolean))].slice(0, 20)
      .map(id => [id!, new Set(plays.filter(p => p.batter_id === id).slice(0, 30).map(p => p.game_id))]))
    const mine = plays.filter(p => p.batter_id && keep.get(p.batter_id)?.has(p.game_id))
    expect(situationalCounts(plays, games, 'regular', (id, game) => !!keep.get(id)?.has(game)))
      .toEqual(situationalCounts(mine, games, 'regular'))
  })
})

describe('buildWpblBoardInSteps', () => {
  it('builds the same board as the build in one task, and fills the lines store on the way', async () => {
    const lines = {
      batting: read<WpblBattingLine[]>('wpbl-2026/wpbl_batting_lines.json'),
      pitching: read<WpblPitchingLine[]>('wpbl-2026/wpbl_pitching_lines.json'),
    }
    const base: Omit<WpblBoardInput, 'plays' | 'schedule'> = { season: null, players, teams: [], lines, env: null, fmtEra: String, eraBasis: 7 }
    const whole = buildWpblBoard({ ...base, schedule: [...games], plays: [...plays] })
    const p = [...plays], g = [...games]
    let pauses = 0
    const steps = await buildWpblBoardInSteps({ ...base, schedule: g, plays: p }, async () => { pauses++ })
    const plain = (b: typeof whole) => JSON.stringify({ ...b, columns: null },
      (_k, v) => (v instanceof Map ? [...v] : v))
    expect(plain(steps)).toBe(plain(whole))
    expect(pauses).toBeGreaterThan(3)
    expect(plateAppearanceLines(WPBL_LEAGUE, p, g).length).toBeGreaterThan(2000)
  })
})
