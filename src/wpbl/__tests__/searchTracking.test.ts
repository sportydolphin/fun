import { describe, expect, it } from 'vitest'
import { parseTrackingAsk } from '../searchTracking'

// TrackMan's words in the search box (searchTracking.ts): a record is one pitch or one ball, an
// average is a season. Each pinned here because the two share words: "hardest hit" is a ball and
// "hard-hit rate" a season, "max exit velocity" a ball and "exit velocity" a season.

describe('parseTrackingAsk', () => {
  it('reads the records', () => {
    expect(parseTrackingAsk('fastest pitch')).toEqual({ kind: 'record', stat: 'pitch', season: null, post: false })
    expect(parseTrackingAsk('Fastest pitches 2026?')).toEqual({ kind: 'record', stat: 'pitch', season: 2026, post: false })
    expect(parseTrackingAsk('hardest-hit ball')).toMatchObject({ kind: 'record', stat: 'exit' })
    expect(parseTrackingAsk('hardest hit')).toMatchObject({ kind: 'record', stat: 'exit' })
    expect(parseTrackingAsk('max exit velocity')).toMatchObject({ kind: 'record', stat: 'exit' })
    expect(parseTrackingAsk('longest ball')).toMatchObject({ kind: 'record', stat: 'distance' })
    expect(parseTrackingAsk('who threw the fastest pitch in the playoffs')).toEqual({ kind: 'record', stat: 'pitch', season: null, post: true })
  })

  it('reads a team or a player beside a record', () => {
    expect(parseTrackingAsk('hunters fastest pitch')).toEqual({ kind: 'record', stat: 'pitch', teamId: 'BOS', season: null, post: false })
    expect(parseTrackingAsk('whitmore hardest hit ball')).toEqual({ kind: 'record', stat: 'exit', season: null, who: 'whitmore', post: false })
  })

  it('reads the averages', () => {
    expect(parseTrackingAsk('exit velocity leaders')).toEqual({ kind: 'average', stat: 'ev', teams: false, order: 'best', season: null, post: false })
    expect(parseTrackingAsk('hard-hit rate')).toMatchObject({ kind: 'average', stat: 'hardHitPct' })
    expect(parseTrackingAsk('fastball velocity')).toMatchObject({ kind: 'average', stat: 'fbVelo' })
    expect(parseTrackingAsk('hardest throwers')).toMatchObject({ kind: 'average', stat: 'fbVelo' })
    expect(parseTrackingAsk('spin rate leaders')).toMatchObject({ kind: 'average', stat: 'spin' })
    expect(parseTrackingAsk('queens exit velocity')).toMatchObject({ kind: 'average', stat: 'ev', teamId: 'LA' })
    expect(parseTrackingAsk('team exit velocity')).toMatchObject({ kind: 'average', stat: 'ev', teams: true })
    expect(parseTrackingAsk('whitmore exit velo')).toMatchObject({ kind: 'average', stat: 'ev', who: 'whitmore' })
  })

  // Every stored figure a reader can see, not only the first four (Dec 14, 2026).
  it('reads every stored season figure', () => {
    const cases: [string, string][] = [
      ['xwoba leaders', 'xwoba'], ['expected woba', 'xwoba'], ['x-woba', 'xwoba'],
      ['xba', 'xba'], ['expected batting average', 'xba'], ['xslg leaders', 'xslg'], ['expected slugging', 'xslg'],
      ['xera', 'xera'], ['expected era leaders', 'xera'],
      ['barrel rate', 'barrel'], ['most barrels', 'barrel'], ['barrel%', 'barrel'],
      ['sweet spot rate', 'sweetSpot'], ['chase rate', 'chase'], ['o-swing%', 'chase'],
      ['z-contact', 'zoneContact'], ['zone contact rate', 'zoneContact'], ['zone rate', 'zone'], ['zone%', 'zone'],
      ['xwhiff', 'xWhiff'], ['expected whiff rate', 'xWhiff'], ['extension leaders', 'extension'],
      ['batting run value', 'batRuns'], ['baserunning run value', 'bsrRuns'], ['fastball run value', 'fbRuns'],
      ['breaking ball run value', 'brRuns'], ['offspeed run value', 'osRuns'], ['pitching run value', 'pitRuns'],
      ['fielding run value', 'fldRuns'], ['catch rate', 'catchPct'], ['expected catch rate', 'xCatchPct'],
      ['pop time', 'pop'], ['fastest pop time', 'pop'], ['exchange time', 'exchange'],
    ]
    for (const [q, stat] of cases) expect(parseTrackingAsk(q), q).toMatchObject({ kind: 'average', stat })
  })

  it('puts a stat both sides have on the pitcher only when the words do', () => {
    expect(parseTrackingAsk('xwoba against')).toMatchObject({ stat: 'xwobaAgainst' })
    expect(parseTrackingAsk('lowest xba allowed')).toMatchObject({ stat: 'xbaAgainst', order: 'low' })
    expect(parseTrackingAsk('pitchers xslg')).toMatchObject({ stat: 'xslgAgainst' })
    expect(parseTrackingAsk('pitcher chase rate')).toMatchObject({ stat: 'chaseInduced' })
    expect(parseTrackingAsk('chase rate')).toMatchObject({ stat: 'chase' })
    expect(parseTrackingAsk('whitmore xwoba')).toMatchObject({ stat: 'xwoba', who: 'whitmore' })
  })

  it('reads which end of the list is asked for', () => {
    expect(parseTrackingAsk('xera leaders')).toMatchObject({ order: 'best' })
    expect(parseTrackingAsk('lowest chase rate')).toMatchObject({ order: 'low' })
    expect(parseTrackingAsk('highest chase rate')).toMatchObject({ order: 'high' })
    expect(parseTrackingAsk('worst pop time')).toMatchObject({ order: 'worst' })
    expect(parseTrackingAsk('slowest fastball velocity')).toMatchObject({ order: 'worst' })
  })

  it('reads a team or a player beside a season figure', () => {
    expect(parseTrackingAsk('hunters xwoba')).toMatchObject({ stat: 'xwoba', teamId: 'BOS' })
    expect(parseTrackingAsk('team barrel rate')).toMatchObject({ stat: 'barrel', teams: true })
    expect(parseTrackingAsk("kelsie whitmore's barrel rate 2026")).toMatchObject({ stat: 'barrel', who: 'kelsie whitmore', season: 2026 })
  })

  it('reads the longest home run, apart from the longest ball', () => {
    for (const t of ['longest home run', 'Longest homer?', 'longest HR', 'farthest home runs', 'longest homerun', 'deepest homer']) {
      expect(parseTrackingAsk(t), t).toEqual({ kind: 'record', stat: 'homeRun', season: null, post: false })
    }
    expect(parseTrackingAsk('longest home run 2026')).toEqual({ kind: 'record', stat: 'homeRun', season: 2026, post: false })
    expect(parseTrackingAsk('hunters longest home run')).toEqual({ kind: 'record', stat: 'homeRun', teamId: 'BOS', season: null, post: false })
    expect(parseTrackingAsk('whitmore longest homer')).toEqual({ kind: 'record', stat: 'homeRun', season: null, who: 'whitmore', post: false })
    expect(parseTrackingAsk('longest hr in the playoffs')).toEqual({ kind: 'record', stat: 'homeRun', season: null, post: true })
    // Any fair ball, as before: a long fly caught at the wall is still the longest ball.
    expect(parseTrackingAsk('longest ball')).toEqual({ kind: 'record', stat: 'distance', season: null, post: false })
    expect(parseTrackingAsk('longest hit')).toMatchObject({ kind: 'record', stat: 'distance' })
  })

  it('leaves alone what other answers own', () => {
    for (const t of ['fastest player', 'fastest game', 'longest game', 'longest home run streak', 'longest homer streak',
      'most home runs', 'home run leaders', 'hunters home runs', 'longest hitting streak', 'hits', 'whitmore', 'hunters', 'hunters vs queens fastest pitch', 'whitmore hunters exit velocity',
      // The play log's rates and the boards' own columns, which other answers own.
      'whiff rate', 'contact rate', 'k%', 'walk rate', 'era', 'ops', 'outs above average']) {
      expect(parseTrackingAsk(t), t).toBeNull()
    }
  })
})
