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

  // The pitcher's side and the hardest-hit home run, from the stored balls (Dec 15, 2026).
  it('reads a ball from the pitcher\'s side', () => {
    expect(parseTrackingAsk('hardest hit ball off sato')).toEqual({ kind: 'record', stat: 'exit', season: null, who: 'sato', post: false, allowed: true })
    expect(parseTrackingAsk('longest home run allowed by the hunters')).toEqual({ kind: 'record', stat: 'homeRun', teamId: 'BOS', season: null, post: false, allowed: true })
    expect(parseTrackingAsk('longest homer given up by whitmore')).toMatchObject({ stat: 'homeRun', who: 'whitmore', allowed: true })
    expect(parseTrackingAsk('hardest hit ball against the queens')).toMatchObject({ stat: 'exit', teamId: 'LA', allowed: true })
    expect(parseTrackingAsk('longest ball allowed')).toMatchObject({ stat: 'distance', allowed: true })
    expect(parseTrackingAsk('hardest hit ball')).not.toHaveProperty('allowed')
    // A pitch has no pitcher's side: "off" is left over as a name and finds nobody.
    expect(parseTrackingAsk('fastest pitch off sato')).not.toHaveProperty('allowed')
  })

  it('reads the hardest-hit home run apart from the hardest-hit ball', () => {
    for (const t of ['hardest hit home run', 'hardest-hit homer', 'hardest hit hr', 'max exit velocity on a home run']) {
      expect(parseTrackingAsk(t), t).toEqual({ kind: 'record', stat: 'homeRunExit', season: null, post: false })
    }
    expect(parseTrackingAsk('whitmore hardest hit home run')).toMatchObject({ stat: 'homeRunExit', who: 'whitmore' })
    expect(parseTrackingAsk('hardest hit home run off sato')).toMatchObject({ stat: 'homeRunExit', who: 'sato', allowed: true })
  })

  // One ball by its expectation or its result (Dec 16, 2026).
  it('reads one ball by its xBA, apart from the season figure', () => {
    const cases: [string, string][] = [
      ['lowest xba hit', 'xbaHit'], ['lowest-xBA hits', 'xbaHit'], ['luckiest hit', 'xbaHit'],
      ['hit with the lowest expected batting average', 'xbaHit'], ['lowest xba base hit', 'xbaHit'],
      ['highest xba out', 'xbaOut'], ['highest-xBA outs', 'xbaOut'], ['unluckiest out', 'xbaOut'],
      ['lowest xba home run', 'xbaHomeRun'], ['luckiest homer', 'xbaHomeRun'], ['cheapest home run', 'xbaHomeRun'],
      ['hardest hit out', 'exitOut'], ['hardest-hit outs', 'exitOut'], ['hardest out', 'exitOut'],
      ['max exit velocity on an out', 'exitOut'],
      ['shortest home run', 'shortHomeRun'], ['shortest hr', 'shortHomeRun'],
      ['highest launch angle home run', 'launchHomeRunHigh'], ['steepest launch homer', 'launchHomeRunHigh'],
      ['lowest launch angle home run', 'launchHomeRunLow'],
    ]
    for (const [q, stat] of cases) expect(parseTrackingAsk(q), q).toEqual({ kind: 'record', stat, season: null, post: false })
    // Without a kind of ball, still the season figure.
    expect(parseTrackingAsk('lowest xba')).toMatchObject({ kind: 'average', stat: 'xba', order: 'low' })
    expect(parseTrackingAsk('lowest xba allowed')).toMatchObject({ kind: 'average', stat: 'xbaAgainst' })
    // The board's own records keep their words.
    expect(parseTrackingAsk('hardest hit ball')).toMatchObject({ stat: 'exit' })
    expect(parseTrackingAsk('longest home run')).toMatchObject({ stat: 'homeRun' })
  })

  it('reads a one-ball record for a player, a team or the pitcher\'s side', () => {
    expect(parseTrackingAsk('whitmore lowest xba hit')).toMatchObject({ stat: 'xbaHit', who: 'whitmore' })
    expect(parseTrackingAsk('hunters unluckiest out 2026')).toMatchObject({ stat: 'xbaOut', teamId: 'BOS', season: 2026 })
    expect(parseTrackingAsk('lowest xba hit off sato')).toMatchObject({ stat: 'xbaHit', who: 'sato', allowed: true })
    expect(parseTrackingAsk('shortest home run allowed by the queens')).toMatchObject({ stat: 'shortHomeRun', teamId: 'LA', allowed: true })
    expect(parseTrackingAsk('hardest hit out in the playoffs')).toMatchObject({ stat: 'exitOut', post: true })
  })

  // Every game: read before the playoffs' own word, or "incl" is left over as a player's name.
  it('reads "incl playoffs" as the regular season and the playoffs together', () => {
    for (const q of ['lowest xba hit incl playoffs', 'lowest xba hit incl. playoffs', 'lowest xba hit including the postseason', 'lowest xba hit with playoffs']) {
      expect(parseTrackingAsk(q), q).toEqual({ kind: 'record', stat: 'xbaHit', season: null, post: false, all: true })
    }
    expect(parseTrackingAsk('fastest pitch 2026 incl playoffs')).toEqual({ kind: 'record', stat: 'pitch', season: 2026, post: false, all: true })
    expect(parseTrackingAsk('whitmore hardest hit ball including playoffs')).toMatchObject({ stat: 'exit', who: 'whitmore', all: true })
    expect(parseTrackingAsk('exit velocity leaders incl playoffs')).toMatchObject({ kind: 'average', stat: 'ev', all: true, post: false })
  })

  it('reads a record asked as leaders as one row a player', () => {
    expect(parseTrackingAsk('max exit velocity leaders')).toMatchObject({ kind: 'average', stat: 'maxExit' })
    expect(parseTrackingAsk('max velo leaders')).toMatchObject({ kind: 'average', stat: 'maxVelo' })
    expect(parseTrackingAsk('fastest pitch leaderboard')).toMatchObject({ kind: 'average', stat: 'maxVelo' })
    expect(parseTrackingAsk('max exit velocity')).toMatchObject({ kind: 'record', stat: 'exit' })
    expect(parseTrackingAsk('longest ball leaders')).toMatchObject({ kind: 'record', stat: 'distance' })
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
