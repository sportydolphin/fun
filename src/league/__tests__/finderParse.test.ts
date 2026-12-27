import { describe, expect, it } from 'vitest'
import { finderAskReadings } from '../finderAsk'
import { nameWords, parseClubPage, parseGameQuery, parseSlateQuery, slateLabel, typedDay, pickGames, parseBarePair, parseCompareOpen, parseCompareText, typedPart, typedSeason, parseFinderText, parseLeaderText, parseLeagueText, typedStat, type FinderClubAlias } from '../finderParse'

const CLUBS: FinderClubAlias[] = [
  { id: 'CHC', names: ['Cubs', 'Chicago'] },
  { id: 'CWS', names: ['White Sox', 'Chicago'] },
  { id: 'SF', names: ['SF', 'San Francisco', 'Firebells', 'San Francisco Firebells'] },
  { id: 'BOS', names: ['BOS', 'Boston', 'Hunters'] },
  { id: 'NY', names: ['NY', 'New York', 'Heights'] },
]

const first = (t: string) => parseFinderText(t, CLUBS)[0]

describe('parseFinderText', () => {
  it('reads one count with no number as at least one, each its own plate appearance where the log lists them', () => {
    const clubs = [{ id: 'BOS', names: ['BOS', 'Boston', 'Hunters'] }]
    const [hit] = parseFinderText('hunters doubles', clubs, ['hitting', 'pitching'], { plays: true })
    expect(hit).toMatchObject({ side: 'hitting', per: 'pa', teamId: 'BOS', bare: true, conditions: [{ field: '2b', op: 'gte', value: 1 }] })
    // Without the log, and for a stat no plate appearance records, the games.
    expect(parseFinderText('hunters doubles', clubs)[0]).toMatchObject({ per: 'game', bare: true })
    expect(parseFinderText('hunters stolen bases', clubs, ['hitting'], { plays: true })[0]).toMatchObject({ per: 'game', bare: true })
    // A rate has no "any of it", and two stats could mean either.
    expect(parseFinderText('hunters avg', clubs)).toEqual([])
    expect(parseFinderText('hunters doubles and triples', clubs)).toEqual([])
    // A number is still the number.
    expect(parseFinderText('hunters 2 doubles', clubs)[0].bare).toBeUndefined()
  })

  it('reads a bare count as at least, and leans strikeouts toward the pitcher', () => {
    const r = parseFinderText('5 strikeouts', CLUBS).filter(x => x.per === 'game')
    expect(r.map(x => x.side)).toEqual(['pitching', 'hitting'])
    expect(r[0].conditions).toEqual([{ field: 'so', op: 'gte', value: 5 }])
  })

  it('reads zero as exactly zero rather than every line', () => {
    expect(first('5 k no walks').conditions).toEqual([
      { field: 'so', op: 'gte', value: 5 },
      { field: 'bb', op: 'eq', value: 0 },
    ])
    expect(first('10 k without a walk').conditions[1]).toEqual({ field: 'bb', op: 'eq', value: 0 })
  })

  it('turns strict comparisons into the inclusive ones the finder takes', () => {
    expect(first('more than 3 hits').conditions).toEqual([{ field: 'h', op: 'gte', value: 4 }])
    expect(first('fewer than 3 hits allowed').conditions).toEqual([{ field: 'h', op: 'lte', value: 2 }])
    expect(first('2 or fewer walks').conditions).toEqual([{ field: 'bb', op: 'lte', value: 2 }])
    expect(first('3+ hits').conditions).toEqual([{ field: 'h', op: 'gte', value: 3 }])
    expect(first('exactly 2 homers').conditions).toEqual([{ field: 'hr', op: 'eq', value: 2 }])
  })

  it('reads the stat-first spelling, and keeps each number with its own stat', () => {
    expect(first('k >= 8').conditions).toEqual([{ field: 'so', op: 'gte', value: 8 }])
    expect(first('hits 3 walks 0').conditions).toEqual([
      { field: 'h', op: 'gte', value: 3 },
      { field: 'bb', op: 'eq', value: 0 },
    ])
  })

  it('lets a stat only one side records decide the side', () => {
    const rbi = parseFinderText('2 hr 5 rbi', CLUBS)
    expect(rbi).toHaveLength(1)
    expect(rbi[0].side).toBe('hitting')
    const er = parseFinderText('7 innings 0 earned runs', CLUBS)
    expect(er).toHaveLength(1)
    expect(er[0]).toMatchObject({ side: 'pitching', conditions: [
      { field: 'ip', op: 'gte', value: 21 },
      { field: 'er', op: 'eq', value: 0 },
    ] })
  })

  it('reads innings as outs, thirds and all', () => {
    expect(first('6.2 ip').conditions).toEqual([{ field: 'ip', op: 'gte', value: 20 }])
    expect(first('over 6 innings').conditions).toEqual([{ field: 'ip', op: 'gte', value: 19 }])
  })

  it('lets a hint word rule out the other side', () => {
    const r = parseFinderText('pitchers with 2 hits', CLUBS)
    expect(r.map(x => x.side)).toEqual(['pitching'])
    expect(parseFinderText('batters with 3 strikeouts', CLUBS).map(x => x.side)).toEqual(['hitting'])
  })

  it('reads an n-for-m line as exact hits and at-bats, for hitters only', () => {
    const r = parseFinderText('4-for-4', CLUBS)
    expect(r).toHaveLength(1)
    expect(r[0].conditions).toEqual([
      { field: 'h', op: 'eq', value: 4 },
      { field: 'ab', op: 'eq', value: 4 },
    ])
    expect(first('3 for 5 with a homer').conditions).toHaveLength(3)
  })

  it('reads the team, the opponent and where', () => {
    expect(first('3 hits vs SF at home')).toMatchObject({ oppId: 'SF', teamId: null, venue: 'home' })
    expect(first('2 hr for Boston on the road')).toMatchObject({ teamId: 'BOS', oppId: null, venue: 'away' })
    expect(first('8 k at New York')).toMatchObject({ oppId: 'NY', venue: 'away' })
    expect(first('Firebells 3 hits')).toMatchObject({ teamId: 'SF' })
  })

  it('does not take "home runs" for a home game', () => {
    expect(first('2 home runs')).toMatchObject({ venue: 'any', conditions: [{ field: 'hr', op: 'gte', value: 2 }] })
  })

  it('suggests nothing for a name, or a number with no stat beside it', () => {
    expect(parseFinderText('Kelsie Whitmore', CLUBS)).toEqual([])
    expect(parseFinderText('7', CLUBS)).toEqual([])
    expect(parseFinderText('a b', CLUBS)).toEqual([])
    expect(parseFinderText('', CLUBS)).toEqual([])
  })

  it('rejects a decimal count on anything but innings', () => {
    expect(parseFinderText('2.5 hits', CLUBS)).toEqual([])
  })

  it('reports the words it could not place instead of dropping them', () => {
    expect(first('Whitmore 2 hr').ignored).toEqual(['whitmore'])
    expect(first('games with 3 hits vs SF').ignored).toEqual([])
    expect(first('pitchers with 8 k').ignored).toEqual([])
    expect(first('3 hits vs Atlantis').ignored).toEqual(['atlantis'])
  })

  it('offers every team a shared city could mean, one reading each', () => {
    const r = parseFinderText('3 hits vs Chicago', CLUBS)
    expect(r.filter(x => x.side === 'hitting').map(x => x.oppId)).toEqual(['CHC', 'CWS'])
    expect(parseFinderText('3 hits vs Cubs', CLUBS).every(x => x.oppId === 'CHC')).toBe(true)
  })

  it('never pairs a team with itself, and caps the readings', () => {
    const r = parseFinderText('5 strikeouts Chicago vs Chicago', CLUBS)
    expect(r.every(x => x.teamId !== x.oppId)).toBe(true)
    expect(r.length).toBeLessThanOrEqual(4)
  })
})

describe('parseFinderText, game or season', () => {
  const read = (t: string) => parseFinderText(t, CLUBS).map(r => `${r.side}/${r.per}`)

  it('reads a hyphenated count the way it is said', () => {
    expect(first('3-hit games')).toMatchObject({ side: 'hitting', per: 'game', conditions: [{ field: 'h', op: 'gte', value: 3 }] })
    expect(first('multi-homer games').conditions).toEqual([{ field: 'hr', op: 'gte', value: 2 }])
    expect(first('10-strikeout games')).toMatchObject({ side: 'pitching', per: 'game' })
  })

  it('keeps a night-sized count to games alone', () => {
    expect(read('3 hits')).toEqual(['hitting/game', 'pitching/game'])
    expect(read('5 k no walks')).toEqual(['pitching/game', 'hitting/game'])
  })

  it('reads a count no game can hold as a season, and a rare night as both, the night first', () => {
    expect(first('5 home runs')).toMatchObject({ side: 'hitting', per: 'season', conditions: [{ field: 'hr', op: 'gte', value: 5 }] })
    expect(read('5 home runs')).not.toContain('hitting/game')
    expect(read('3 home runs').slice(0, 2)).toEqual(['hitting/game', 'hitting/season'])
    expect(first('200 strikeouts')).toMatchObject({ side: 'pitching', per: 'season' })
  })

  it('takes a word for the grain over the size of the number', () => {
    expect(read('at least 5 home runs on the season')).toEqual(['hitting/season', 'pitching/season'])
    expect(read('4 hr this season')[0]).toBe('hitting/season')
    expect(read('4 hr this season')).not.toContain('hitting/game')
    expect(read('5 hr in a game')[0]).toBe('hitting/game')
    // The board is one season already, so a small count "this season" is still mostly a night.
    expect(read('3 hits this season').slice(0, 1)).toEqual(['hitting/game'])
  })

  it('reads a rate as a season, in its last printed digit', () => {
    expect(first('.300 hitters')).toMatchObject({ side: 'hitting', per: 'season', conditions: [{ field: 'avg', op: 'gte', value: 300 }] })
    expect(first('hitting over .300').conditions).toEqual([{ field: 'avg', op: 'gte', value: 301 }])
    expect(first('ops over .900 at home')).toMatchObject({ venue: 'home', conditions: [{ field: 'ops', op: 'gte', value: 901 }] })
    expect(first('era under 3').conditions).toEqual([{ field: 'era', op: 'lte', value: 299 }])
    expect(first('sub-3 era').conditions).toEqual([{ field: 'era', op: 'lte', value: 299 }])
    // A bare number on a stat whose good end is low is a ceiling.
    expect(first('a 2.50 era').conditions).toEqual([{ field: 'era', op: 'lte', value: 250 }])
    expect(first('obp .400 50 pa').conditions).toEqual([
      { field: 'obp', op: 'gte', value: 400 },
      { field: 'pa', op: 'gte', value: 50 },
    ])
  })

  it('reads wins, saves and starts, once a game or summed over a season', () => {
    expect(first('10 strikeouts in a win')).toMatchObject({ side: 'pitching', per: 'game', conditions: [
      { field: 'so', op: 'gte', value: 10 },
      { field: 'w', op: 'gte', value: 1 },
    ] })
    expect(first('15 wins')).toMatchObject({ per: 'season', conditions: [{ field: 'w', op: 'gte', value: 15 }] })
    expect(first('30 saves')).toMatchObject({ per: 'season', conditions: [{ field: 'sv', op: 'gte', value: 30 }] })
    expect(first('era under 3 with 20 starts').conditions).toEqual([
      { field: 'era', op: 'lte', value: 299 },
      { field: 'gs', op: 'gte', value: 20 },
    ])
  })

  it('still reads "on base" as times on base, never a percentage', () => {
    expect(first('on base 4+ times')).toMatchObject({ per: 'game', conditions: [{ field: 'ob', op: 'gte', value: 4 }] })
  })

  it('never reads an n-for-m line or a "none" as a season', () => {
    expect(read('4-for-4')).toEqual(['hitting/game'])
    expect(read('10 k no walks')).toEqual(['pitching/game'])
  })
})

describe('mightBeFinderQuestion', () => {
  it('lets through every count word the parser reads, so the gate never hides a question', async () => {
    const { mightBeFinderQuestion } = await import('../../finderGate')
    // Two words with a space between them: the pattern had lost its `\\s` and matched "grounds ball".
    for (const t of ['Hunters ground balls', 'fly balls vs SF', 'line drives', 'opposite field', 'up the middle']) {
      expect(mightBeFinderQuestion(t), t).toBe(true)
    }
    const { NUMBER_WORDS } = await import('../finderParse')
    for (const w of [...Object.keys(NUMBER_WORDS), 'without']) {
      expect(mightBeFinderQuestion(`${w} walks`), w).toBe(true)
    }
    expect(mightBeFinderQuestion('Kelsie Whitmore')).toBe(false)
    expect(mightBeFinderQuestion('3+ hits')).toBe(true)
    expect(mightBeFinderQuestion('multi-hit games')).toBe(true)
  })
})

describe('a year in a question', () => {
  it('reads a year as the season to ask about, never as a count', () => {
    const r = first('3 hr games 2025')
    expect(r.season).toBe(2025)
    expect(r.conditions).toEqual([{ field: 'hr', op: 'gte', value: 3 }])
    expect(first('5 strikeouts in 2024').season).toBe(2024)
    expect(first('5 strikeouts').season).toBeNull()
  })

  it('keeps a season count of pitches a count', () => {
    const r = parseFinderText('2500 pitches', CLUBS)
    expect(r[0].season).toBeNull()
    expect(r[0].conditions).toEqual([{ field: 'pitches', op: 'gte', value: 2500 }])
  })
})

describe('parseLeaderText', () => {
  it('reads "most hr 2026" as the home run board for that year', () => {
    const r = parseLeaderText('most hr 2026')
    expect(r[0]).toEqual({ side: 'hitting', field: 'hr', dir: 'desc', season: 2026, career: false })
    // Home runs allowed is the second reading, not a lost one.
    expect(r.map(x => x.side)).toEqual(['hitting', 'pitching'])
  })

  it("takes leaders and top as the board's own order, and top 10 as no count", () => {
    expect(parseLeaderText('era leaders')).toEqual([{ side: 'pitching', field: 'era', dir: null, season: null, career: false }])
    expect(parseLeaderText('top 10 ops')).toEqual([{ side: 'hitting', field: 'ops', dir: null, season: null, career: false }])
  })

  it("reads most and fewest as the numbers' order, whichever end is good", () => {
    expect(parseLeaderText('lowest era')[0].dir).toBe('asc')
    expect(parseLeaderText('most walks allowed')[0]).toMatchObject({ side: 'pitching', field: 'bb', dir: 'desc' })
    expect(parseLeaderText('worst era')[0].dir).toBe('desc')
  })

  it('offers both sides of a shared stat, the lean first, unless a hint settles it', () => {
    expect(parseLeaderText('most strikeouts').map(r => r.side)).toEqual(['pitching', 'hitting'])
    expect(parseLeaderText('most strikeouts by a batter').map(r => r.side)).toEqual(['hitting'])
  })

  it('leaves counts, names and a lone letter to the other searches', () => {
    expect(parseLeaderText('most 3 hr games')).toEqual([])
    expect(parseLeaderText('whitmore hr')).toEqual([])
    expect(parseLeaderText('k')).toEqual([])
    expect(parseLeaderText('kelsie whitmore')).toEqual([])
  })

  it('reads all time, ever and career as every season, over a year typed beside them', () => {
    for (const q of ['most hr all time', 'most home runs of all time', 'career hr leaders', 'most hr ever', 'all-time saves leaders']) {
      expect(parseLeaderText(q)[0], q).toMatchObject({ career: true, season: null })
    }
    expect(parseLeaderText('career hr 2024')[0]).toMatchObject({ career: true, season: null })
    // A stat alone with a career word is a ranking, as a stat alone with a year is.
    expect(parseLeaderText('career saves')[0]).toMatchObject({ side: 'pitching', field: 'sv', career: true })
  })

  it('keeps a name beside a career word for the name search', () => {
    expect(parseLeaderText('whitmore career')).toEqual([])
    expect(parseLeaderText('whitmore career hr')).toEqual([])
  })
})

// Opening Day: the winter's most asked question (Dec 6, 2026 probe), with a subject required so a
// bare "start" or "back" stays a stat.
describe('when the season starts', () => {
  const now = new Date(2026, 11, 6)
  it('reads it however it is asked', () => {
    for (const t of ['when does the season start', 'when does the wpbl start?', 'when is opening day', 'opening day 2027',
      'when is the wpbl back', 'next season', 'start of the season', 'when does baseball come back'])
      expect(parseSlateQuery(t, now), t).toEqual({ date: '2026-12-06', day: 'opening' })
  })
  it('leaves a stat alone', () => {
    for (const t of ['start', 'back', 'starts', 'hunters games back', 'most games started'])
      expect(parseSlateQuery(t, now)?.day, t).not.toBe('opening')
  })
})

describe('nameWords', () => {
  // Each searched the whole text as a name and found no one (Dec 6, 2026 probe).
  it('finds the name in a question about the player', () => {
    for (const [t, name] of [['what position does whitmore play', 'whitmore'], ['what team is whitmore on', 'whitmore'],
      ['sato pitching stats', 'sato'], ['benites this season', 'benites'], ['what number does benites wear', 'benites'],
      ['is whitmore a pitcher', 'whitmore'], ['sato best start', 'sato'], ['whitmore best game', 'whitmore'],
      ['most strikeouts as a pitcher', null], ['playoff bracket', null]] as const)
      expect(nameWords(t), t).toBe(name)
  })
  it('pulls the name out of a stat or a year', () => {
    expect(nameWords('Whitmore hr')).toBe('whitmore')
    expect(nameWords('ohtani 2023')).toBe('ohtani')
    expect(nameWords('ohtani career')).toBe('ohtani')
    expect(nameWords('Whitmore all time hr')).toBe('whitmore')
    expect(nameWords('most home runs')).toBeNull()
  })

  // Searched as names, these reached a player through the typo pass (Nov 10, 2026).
  it('keeps baseball words that are no stat out of the name', () => {
    expect(nameWords('bunt hits')).toBeNull()
    expect(nameWords('late innings')).toBeNull()
    expect(nameWords('average runs per game')).toBeNull()
    // The Nov 20, 2026 probe: each reached a World Cup player or Team USA the same way.
    for (const t of ['triple play', 'highest wpa play', 'triple crown', 'home runs by month', 'most hits in a week', 'team ops', 'team defense', 'record in extra innings'])
      expect(nameWords(t), t).toBeNull()
    expect(nameWords('hunters runs per game')).toBe('hunters')
  })

  it('reads "era" as the stat, never one earned run', () => {
    expect(parseFinderText('era vs queens', [{ id: 'LA', names: ['Queens'] }], ['hitting', 'pitching'], { plays: true })).toEqual([])
  })

  it('leaves a plain name, and initials, as typed', () => {
    expect(nameWords('Kelsie Whitmore')).toBeNull()
    expect(nameWords('R.J. Smith')).toBeNull()
  })
})

describe('parseCompareText', () => {
  it('reads two names, any of the usual joins, and a year', () => {
    expect(parseCompareText('Whitmore vs Ibarra')).toEqual({ a: 'whitmore', b: 'ibarra', season: null })
    expect(parseCompareText('judge or ohtani 2024')).toEqual({ a: 'judge', b: 'ohtani', season: 2024 })
    expect(parseCompareText('compare Kelsie Whitmore and Diana Ibarra')).toEqual({ a: 'kelsie whitmore', b: 'diana ibarra', season: null })
  })

  it('leaves a line question against a team, and a plain "and", to the other searches', () => {
    expect(parseCompareText('3 hits vs SF')).toBeNull()
    expect(parseCompareText('home runs vs Boston')).toBeNull()
    expect(parseCompareText('whitmore and ibarra')).toBeNull()
    expect(parseCompareText('kelsie whitmore')).toBeNull()
  })
})

describe('parseBarePair', () => {
  it('reads two words as a guess at two surnames, the year aside', () => {
    expect(parseBarePair('whitmore sato')).toEqual({ a: 'whitmore', b: 'sato', season: null })
    expect(parseBarePair('Benites Lansdell 2026')).toEqual({ a: 'benites', b: 'lansdell', season: 2026 })
  })

  it('reads nothing with a stat, one word, three words or a short word', () => {
    expect(parseBarePair('sato era')).toBeNull()
    expect(parseBarePair('whitmore')).toBeNull()
    expect(parseBarePair('kelsie whitmore sato')).toBeNull()
    expect(parseBarePair('sato vs')).toBeNull()
    expect(parseBarePair('sato pitching')).toBeNull()
    expect(parseBarePair('benites batting')).toBeNull()
    expect(parseBarePair('whitmore today')).toBeNull()
    expect(parseBarePair('hondras splits')).toBeNull()
  })
})

describe('parseCompareOpen', () => {
  it('reads one name waiting for a second', () => {
    expect(parseCompareOpen('Sato vs')).toEqual({ a: 'sato', season: null })
    expect(parseCompareOpen('Benites vs ')).toEqual({ a: 'benites', season: null })
    expect(parseCompareOpen('Andréanne Leblanc versus')).toEqual({ a: 'andreanne leblanc', season: null })
    expect(parseCompareOpen('compare whitmore with')).toEqual({ a: 'whitmore', season: null })
    expect(parseCompareOpen('whitmore compared to')).toEqual({ a: 'whitmore', season: null })
    expect(parseCompareOpen('benites vs 2026')).toEqual({ a: 'benites', season: 2026 })
  })

  it('leaves a stat, a finished pair, an opponent at bat and a bare "with" alone', () => {
    expect(parseCompareOpen('hr vs')).toBeNull()
    expect(parseCompareOpen('benites vs sato')).toBeNull()
    expect(parseCompareOpen('hr off')).toBeNull()
    expect(parseCompareOpen('sato with')).toBeNull()
    expect(parseCompareOpen('benites')).toBeNull()
  })
})

describe('typedSeason', () => {
  it('reads the year typed beside a name, and nothing else', () => {
    expect(typedSeason('Ohtani 2023')).toBe(2023)
    expect(typedSeason('Ohtani career')).toBe('career')
    expect(typedSeason('Ohtani career 2023')).toBe('career')
  })
})

describe('typedPart', () => {
  it('reads a part of the card beside a name, and takes it out of the name search', () => {
    expect(typedPart('Ohtani splits')).toBe('splits')
    expect(typedPart('Whitmore game log')).toBe('log')
    expect(typedPart('ohtani pitch mix 2023')).toBe('pitches')
    expect(nameWords('Whitmore game log')).toBe('whitmore')
    expect(nameWords('ohtani splits 2023')).toBe('ohtani')
  })

  // The box completes "Bryant fielding" to "bryant fielding percentage" and searches the names left
  // in that. With "fielding" taken as the part, "percentage" was left as a name and nobody matched.
  it('leaves a stat that starts with "fielding" to the stat, so its completion names the same player', () => {
    expect(typedPart('Bryant fielding')).toBe('fielding')
    expect(nameWords('Bryant fielding')).toBe('bryant')
    expect(nameWords('bryant fielding percentage')).toBe('bryant')
    expect(nameWords('bryant fielding pct')).toBe('bryant')
    expect(typedPart('Bryant defense')).toBe('fielding')
  })

  // The number asked for is in the Fielding table, which the top of the card does not show.
  it('opens a stat only the field records at the fielding table', () => {
    expect(typedPart('bryant fielding percentage')).toBe('fielding')
    expect(typedPart('Bryant errors')).toBe('fielding')
    expect(typedPart('Bryant assists')).toBe('fielding')
    expect(typedPart('Bryant avg')).toBe('batting')
    // A double play is a hitter's GDP before it is a fielder's.
    expect(typedPart('Bryant double plays')).toBeNull()
    expect(typedPart('errors')).toBeNull()
  })

  it('wants a name: a part word alone, or a Find question with games in it, is no player to open', () => {
    expect(typedPart('splits')).toBeNull()
    expect(typedPart('3 hit games')).toBeNull()
    expect(typedPart('Logan Webb')).toBeNull()
    expect(typedSeason('Ohtani')).toBeNull()
    expect(typedSeason('2500 pitches')).toBeNull()
  })
})

describe('a slip in a stat word', () => {
  it('puts the stat right and reads the question', () => {
    expect(first('5 strikeuots no walks').conditions).toEqual([
      { field: 'so', op: 'gte', value: 5 },
      { field: 'bb', op: 'eq', value: 0 },
    ])
    expect(first('2 homres').conditions).toEqual([{ field: 'hr', op: 'gte', value: 2 }])
    expect(parseLeaderText('most doubels')[0]).toMatchObject({ side: 'hitting', field: '2b' })
  })

  it('leaves team names, short words and names alone', () => {
    const clubs: FinderClubAlias[] = [{ id: 'MIN', names: ['Twins', 'Minnesota'] }, { id: 'ATL', names: ['Braves', 'Atlanta'] }]
    expect(parseFinderText('5 hr vs twins', clubs)[0].oppId).toBe('MIN')
    expect(parseFinderText('3 hits vs braves', clubs)[0].oppId).toBe('ATL')
    expect(parseLeaderText('twins')).toEqual([])
    expect(nameWords('whitmore homres')).toBe('whitmore')
    expect(nameWords('Kelsie Whitmore')).toBeNull()
  })
})

describe('parseClubPage', () => {
  it('reads a team and a part of its page, in either order', () => {
    expect(parseClubPage('SF schedule', CLUBS)).toEqual([{ clubId: 'SF', part: 'schedule' }])
    expect(parseClubPage('roster for the Hunters', CLUBS)).toEqual([{ clubId: 'BOS', part: 'roster' }])
    expect(parseClubPage("Boston's standings", CLUBS)).toEqual([{ clubId: 'BOS', part: 'standings' }])
  })

  it('offers each team a shared city could mean', () => {
    expect(parseClubPage('Chicago roster', CLUBS).map(r => r.clubId)).toEqual(['CHC', 'CWS'])
  })

  it('leaves a team alone, a stat question and a stray word to the other searches', () => {
    expect(parseClubPage('SF', CLUBS)).toEqual([])
    expect(parseClubPage('3 hits vs SF', CLUBS)).toEqual([])
    expect(parseClubPage('Whitmore SF stats', CLUBS)).toEqual([])
  })
})

describe('parseSlateQuery', () => {
  const NOW = new Date(2026, 9, 14) // Oct 14, 2026
  const q = (t: string) => parseSlateQuery(t, NOW)

  it('reads "last game" and "latest scores" as the latest day played', () => {
    for (const t of ['last game', 'latest scores', 'recent games', 'last games']) expect(q(t)?.day, t).toBe('last')
    expect(q('last triple play')).toBeNull()
  })

  it("reads a day or a word for the games alone as that day's games", () => {
    for (const t of ['today', 'tonight', 'live', 'scores', 'Live scores', 'games today', "today's games", "what's on tonight", 'who is playing', 'scoreboard']) {
      expect(q(t), t).toEqual({ date: '2026-10-14', day: 'today' })
    }
    expect(q('yesterday')).toEqual({ date: '2026-10-13', day: 'yesterday' })
    expect(q("last night's scores")).toEqual({ date: '2026-10-13', day: 'yesterday' })
    expect(q('tomorrow games')).toEqual({ date: '2026-10-15', day: 'tomorrow' })
  })

  // "aug 30" found nothing (search log, Dec 2026): a date alone is that day's games.
  it("reads a date alone as that day's games", () => {
    for (const t of ['aug 30', 'Aug 30', 'august 30th', '8/30', '08/30/2026', '2026-08-30', 'aug 30 2026', 'games on aug 30', 'aug 30 scores', 'what happened on aug 30', 'box scores 8/30']) {
      expect(q(t), t).toEqual({ date: '2026-08-30', day: 'date' })
    }
    // With no year, the most recent one: "nov 2" asked in October is last November.
    expect(q('nov 2')).toEqual({ date: '2025-11-02', day: 'date' })
    for (const t of ['hr aug 30', 'aug 1-15', 'since aug 15', 'feb 30', 'whitmore aug 30']) expect(q(t), t).toBeNull()
    expect(slateLabel({ date: '2026-08-30', day: 'date' })).toBe('Aug 30, 2026')
    expect(slateLabel({ date: '2026-10-13', day: 'yesterday' })).toBe('Yesterday')
  })

  it('reads a date beside a name, but not a span of dates', () => {
    expect(typedDay('Whitmore aug 30', NOW)).toEqual({ date: '2026-08-30', day: 'date' })
    expect(typedDay('Sato 8/30', NOW)).toEqual({ date: '2026-08-30', day: 'date' })
    expect(nameWords('kelsie whitmore aug 30')).toBe('kelsie whitmore')
    expect(nameWords('whitmore 8/30')).toBe('whitmore')
    for (const t of ['Whitmore avg since aug 15', 'Whitmore aug 1-15', 'Whitmore from aug 1 to aug 15']) expect(typedDay(t, NOW), t).toBeNull()
  })

  it('reads a day beside a name, and leaves the name to search', () => {
    expect(typedDay('Whitmore today', NOW)).toEqual({ date: '2026-10-14', day: 'today' })
    expect(typedDay("Sato last night's", NOW)).toEqual({ date: '2026-10-13', day: 'yesterday' })
    expect(typedDay('Whitmore', NOW)).toBeNull()
    expect(nameWords('Whitmore today')).toBe('whitmore')
    expect(nameWords('kelsie whitmore last night')).toBe('kelsie whitmore')
    expect(nameWords('today')).toBeNull()
  })

  // "last game" was here until Dec 1, 2026, left to a reader that never answered it with no team
  // named (search scorecard); it is the latest day played now, above.
  it('leaves anything more to the other readers', () => {
    for (const t of ['', 'the', 'live ab', 'Firebells today', 'whitmore', 'today yesterday', 'most hr today']) {
      expect(q(t), t).toBeNull()
    }
  })
})

describe('parseGameQuery', () => {
  const NOW = new Date(2026, 9, 14) // Oct 14, 2026
  const q = (t: string) => parseGameQuery(t, CLUBS, NOW)

  it('reads two teams and a day, written any of the usual ways', () => {
    expect(q('SF vs NY sep 9')).toEqual({ clubs: [['SF'], ['NY']], when: { date: '2026-09-09' } })
    expect(q('NY at SF 9/9/2025')).toEqual({ clubs: [['NY'], ['SF']], when: { date: '2025-09-09' } })
    expect(q('Boston 2026-08-30')).toEqual({ clubs: [['BOS']], when: { date: '2026-08-30' } })
    expect(q('Hunters sep 9 2025')?.when).toEqual({ date: '2025-09-09' })
  })

  // "la queens" opened the Queens' last game, a meeting of the team with itself (Dec 1, 2026).
  it('reads two names of one team as the team, which alone is no game', () => {
    expect(q('sf firebells')).toBeNull()
    expect(q('boston hunters')).toBeNull()
    expect(q('boston hunters last game')).toEqual({ clubs: [['BOS']], when: 'last' })
  })

  it('takes a day with no year as the latest one, never one still to come', () => {
    expect(q('SF dec 25')?.when).toEqual({ date: '2025-12-25' })
  })

  it('reads yesterday, last and next', () => {
    expect(q('Boston last night')?.when).toEqual({ date: '2026-10-13' })
    expect(q('Hunters next game')?.when).toBe('next')
    expect(q('the Heights latest')?.when).toBe('last')
  })

  it('reads two teams alone as their meetings, and a shared city as both its teams', () => {
    expect(q('Firebells Hunters')).toEqual({ clubs: [['SF'], ['BOS']], when: null })
    expect(q('Chicago tomorrow')?.clubs).toEqual([['CHC', 'CWS']])
  })

  it('leaves a team alone, a stat question and a stray word to the other searches', () => {
    expect(q('SF')).toBeNull()
    expect(q('3 hits vs SF')).toBeNull()
    expect(q('Whitmore SF last night')).toBeNull()
  })
})

describe('pickGames', () => {
  const G = [
    { d: '2026-09-07', played: true }, { d: '2026-09-09', played: true },
    { d: '2026-09-09', played: true }, { d: '2026-09-20', played: false },
  ]
  const pick = (when: Parameters<typeof pickGames>[1]) =>
    pickGames(G, when, '2026-09-10', g => g.d, g => g.played).map(g => g.d)

  it('gives every game on a day, the latest played, the next, or one of each', () => {
    expect(pick({ date: '2026-09-09' })).toEqual(['2026-09-09', '2026-09-09'])
    expect(pick('last')).toEqual(['2026-09-09'])
    expect(pick('next')).toEqual(['2026-09-20'])
    expect(pick(null)).toEqual(['2026-09-09', '2026-09-20'])
  })
})

describe('parseFinderText on a section with a Fielding side', () => {
  const SIDES = ['hitting', 'pitching', 'fielding'] as const
  const read = (t: string) => parseFinderText(t, CLUBS, SIDES)

  it('reads a fielding stat as the fielding side, and only where the section has one', () => {
    expect(read('2 errors')[0]).toMatchObject({ side: 'fielding', per: 'game', conditions: [{ field: 'e', op: 'gte', value: 2 }] })
    expect(read('10 putouts 0 errors vs SF')[0]).toMatchObject({
      side: 'fielding', oppId: 'SF',
      conditions: [{ field: 'po', op: 'gte', value: 10 }, { field: 'e', op: 'eq', value: 0 }],
    })
    // MLB stores no fielding lines, so its parser is never handed the side and offers nothing.
    expect(parseFinderText('2 errors', CLUBS)).toEqual([])
  })

  it('reads a season of errors or a fielding percentage as a season', () => {
    expect(read('10 errors')[0]).toMatchObject({ side: 'fielding', per: 'season' })
    expect(read('fielding percentage over .980')[0]).toMatchObject({
      side: 'fielding', per: 'season', conditions: [{ field: 'fpct', op: 'gte', value: 981 }],
    })
  })

  it('gives a double play to the batter unless a word says the fielder turned it', () => {
    expect(read('2 double plays').map(r => r.side)).toEqual(['hitting', 'fielding'])
    expect(read('fielders with 2 double plays').map(r => r.side)).toEqual(['fielding'])
    expect(read('turned 2 double plays')[0]).toMatchObject({ side: 'fielding', ignored: [] })
  })

  it('leaves the hitting and pitching readings as they were', () => {
    expect(read('5 strikeouts').filter(x => x.per === 'game').map(x => x.side)).toEqual(['pitching', 'hitting'])
    expect(read('4-for-4').map(x => x.side)).toEqual(['hitting'])
  })
})

describe('parseFinderText: the inning grain', () => {
  const inn = (t: string) => parseFinderText(t, CLUBS, ['hitting', 'pitching', 'fielding'], { plays: true })

  it('reads "in an inning" as one pitcher half-inning, and only that', () => {
    for (const t of ['3 strikeouts in an inning', '3 k in one inning', 'pitchers with 3 strikeouts in a single inning', '3+ ks per inning']) {
      const r = inn(t)
      // A pitcher's first: a strikeout leans that way. A team striking out three times is the other reading.
      expect(r.map(x => [x.side, x.per])[0], t).toEqual(['pitching', 'inning'])
      expect(r.every(x => x.per === 'inning'), t).toBe(true)
      expect(r[0].conditions, t).toEqual([{ field: 'so', op: 'gte', value: 3 }])
    }
  })

  it('reads a bare "inning" after a count as the grain, the way a search box is typed', () => {
    for (const t of ['3 strikeouts inning', '3 strikeout innings', '3 k inning', 'three strikeout inning', '3 strikeouts in inning']) {
      const r = inn(t)
      expect(r[0], t).toMatchObject({ side: 'pitching', per: 'inning', conditions: [{ field: 'so', op: 'gte', value: 3 }], ignored: [] })
    }
    expect(inn('2 hr inning')[0]).toMatchObject({ side: 'hitting', per: 'inning' })
  })

  it('leaves innings pitched alone', () => {
    const r = inn('5 innings no walks')
    expect(r[0]).toMatchObject({ side: 'pitching', per: 'game' })
    expect(r[0].conditions).toContainEqual({ field: 'ip', op: 'gte', value: 15 })
    expect(inn('one inning no hits').every(x => x.per !== 'inning')).toBe(true)
    expect(inn('6 innings pitched')[0]).toMatchObject({ per: 'game', conditions: [{ field: 'ip', op: 'gte', value: 18 }] })
    expect(inn('3 strikeouts in 5 innings')[0]).toMatchObject({ per: 'game' })
    expect(inn('6.1 innings')[0].per).not.toBe('inning')
  })

  it('reads the named innings as their conditions', () => {
    expect(inn('immaculate inning')[0]).toMatchObject({ per: 'inning', conditions: [{ field: 'so', op: 'gte', value: 3 }, { field: 'pitches', op: 'lte', value: 9 }] })
    expect(inn('immaculate innings vs SF')[0]).toMatchObject({ per: 'inning', oppId: 'SF' })
    expect(inn('1-2-3 innings')[0].conditions.map(c => c.field)).toEqual(['bf', 'outs', 'baserunners'])
    expect(inn('1 2 3 hits')).not.toContainEqual(expect.objectContaining({ per: 'inning' }))
  })

  it('offers nothing an inning cannot hold, and nothing to a section without the grain', () => {
    // Three hits in an inning is a team's inning first and a pitcher's three allowed second.
    expect(inn('3 hits in an inning').map(x => [x.side, x.per])).toEqual([['hitting', 'inning'], ['pitching', 'inning']])
    expect(inn('era under 2 in an inning')).toEqual([])
    expect(parseFinderText('3 strikeouts in an inning', CLUBS)).toEqual([])
  })
})

describe('parseFinderText: the plate-appearance grain', () => {
  const pa = (t: string) => parseFinderText(t, CLUBS, ['hitting', 'pitching', 'fielding'], { plays: true })
  const best = (t: string) => pa(t)[0]

  it('reads a count, the bases, the outs and a walk-off as one trip to the plate', () => {
    expect(best('home run on 0-2')).toMatchObject({ side: 'hitting', per: 'pa', conditions: [
      { field: 'balls', op: 'eq', value: 0 }, { field: 'scount', op: 'eq', value: 2 }, { field: 'hr', op: 'gte', value: 1 }] })
    expect(best('strikeouts on a full count')).toMatchObject({ side: 'pitching', per: 'pa' })
    expect(best('bases loaded walks').conditions).toEqual([{ field: 'on', op: 'eq', value: 3 }, { field: 'bb', op: 'gte', value: 1 }])
    expect(best('grand slams').conditions).toEqual([{ field: 'hr', op: 'gte', value: 1 }, { field: 'on', op: 'eq', value: 3 }])
    expect(best('walk-off hits').conditions).toEqual([{ field: 'walkoff', op: 'eq', value: 1 }, { field: 'h', op: 'gte', value: 1 }])
    expect(best('2-out hits').conditions).toEqual([{ field: 'paouts', op: 'eq', value: 2 }, { field: 'h', op: 'gte', value: 1 }])
  })

  it('reads a pitch count on one at-bat, either side', () => {
    expect(pa('10-pitch at-bats').map(r => [r.side, r.per])).toEqual([['hitting', 'pa'], ['pitching', 'pa']])
    expect(best('10 pitch at bats').conditions).toEqual([{ field: 'pitches', op: 'gte', value: 10 }])
    expect(best('8-pitch walks').conditions).toEqual([{ field: 'pitches', op: 'gte', value: 8 }, { field: 'bb', op: 'gte', value: 1 }])
    expect(best('pitchers allowing 10 pitch at-bats')).toMatchObject({ side: 'pitching' })
  })

  it('leaves the game questions it looks like alone', () => {
    expect(best('100 pitches')).toMatchObject({ side: 'pitching', per: 'game' })
    expect(pa('100 pitches').every(r => r.side === 'pitching')).toBe(true)
    expect(best('2 walks')).toMatchObject({ per: 'game' })
    expect(best('4 for 4')).toMatchObject({ per: 'game' })
  })

  it('offers nothing to a section without the grain, or to the glove', () => {
    expect(parseFinderText('home run on 0-2', CLUBS)).toEqual([])
    // A word it cannot use is said back, as any unread word is, and no fielding reading is offered.
    expect(pa('errors on 0-2').every(r => r.side !== 'fielding' && r.ignored.includes('errors'))).toBe(true)
    expect(pa('home run on 0-2 in an inning')).toEqual([])
  })
})

describe('parseFinderText: situations and the inning in words', () => {
  const wpbl = (t: string) => parseFinderText(t, CLUBS, ['hitting', 'pitching', 'fielding'], { plays: true, regulationInnings: 7 })
  const best = (t: string) => wpbl(t)[0]
  const conds = (t: string) => best(t)?.conditions.map(c => `${c.field}.${c.op}.${c.value}`)

  // Dec 2026: the count's splits, from the hitter's side, and the order. "After 1-0" is not a 1-0
  // count, "2nd time through" not the 2nd inning, and "after a walk" not a walk.
  it('reads the count splits, the time through the order and the trip before', () => {
    expect(conds('hits ahead in the count')).toEqual(['ahead.eq.1', 'h.gte.1'])
    expect(conds("hits in hitter's counts")).toEqual(['ahead.eq.1', 'h.gte.1'])
    expect(conds('hits with the pitcher ahead')).toEqual(['behind.eq.1', 'h.gte.1'])
    expect(conds('hits behind in the count')).toEqual(['behind.eq.1', 'h.gte.1'])
    expect(conds('hits in pitchers counts')).toEqual(['behind.eq.1', 'h.gte.1'])
    expect(conds('hits in an even count')).toEqual(['even.eq.1', 'h.gte.1'])
    expect(conds('hits after 1-0')).toEqual(['after10.eq.1', 'h.gte.1'])
    expect(conds('hits after an 0-1 count')).toEqual(['after01.eq.1', 'h.gte.1'])
    expect(conds('hits on 1-0')).toEqual(['balls.eq.1', 'scount.eq.0', 'h.gte.1'])
    expect(conds('hr 2nd time through the order')).toEqual(['tto.eq.2', 'hr.gte.1'])
    expect(conds('hr the third time facing the pitcher')).toEqual(['tto.eq.3', 'hr.gte.1'])
    expect(conds('hr 3rd time through or later')).toEqual(['tto.gte.3', 'hr.gte.1'])
    expect(conds('hr in the 2nd')).toEqual(['inn.eq.2', 'hr.gte.1'])
    expect(conds('hr after a walk')).toEqual(['afterbb.eq.1', 'hr.gte.1'])
    expect(conds('walks after a home run')).toEqual(['afterhr.eq.1', 'bb.gte.1'])
    expect(conds('hits following a hit')).toEqual(['afterh.eq.1', 'h.gte.1'])
    expect(conds('hr after the 5th')).toEqual(['inn.gte.6', 'hr.gte.1'])
  })

  it('reads runners in scoring position and empty bases', () => {
    expect(best('hits with runners in scoring position')).toMatchObject({ side: 'hitting', per: 'pa' })
    expect(conds('hits with risp')).toEqual(['risp.eq.1', 'h.gte.1'])
    expect(conds('home runs with the bases empty')).toEqual(['on.eq.0', 'hr.gte.1'])
    expect(conds('walks with runners on')).toEqual(['on.gte.1', 'bb.gte.1'])
  })

  it('reads which inning, and picks the grain from what is beside it', () => {
    expect(best('3 strikeouts in the 7th')).toMatchObject({ side: 'pitching', per: 'inning' })
    expect(conds('3 strikeouts in the 7th')).toEqual(['inn.eq.7', 'so.gte.3'])
    expect(best('home runs in the 1st inning')).toMatchObject({ side: 'hitting', per: 'pa' })
    expect(conds('home runs in the first inning')).toEqual(['inn.eq.1', 'hr.gte.1'])
    expect(conds('strikeouts in the 5th or later')).toEqual(['inn.gte.5', 'so.gte.1'])
    expect(conds('hits after the 6th')).toEqual(['inn.gte.7', 'h.gte.1'])
    expect(conds('walks before the 3rd')).toEqual(['inn.lte.2', 'bb.gte.1'])
  })

  it('takes extra innings from the league', () => {
    expect(conds('home runs in extra innings')).toEqual(['inn.gte.8', 'hr.gte.1'])
    expect(parseFinderText('home runs in extras', CLUBS, ['hitting', 'pitching'], { plays: true })[0].conditions[0])
      .toEqual({ field: 'inn', op: 'gte', value: 10 })
  })

  it('leaves innings pitched alone, and offers MLB nothing', () => {
    expect(best('7 innings no walks')).toMatchObject({ per: 'game' })
    expect(parseFinderText('home runs in the 7th', CLUBS)).toEqual([])
  })
})

describe('parseFinderText: a team half-inning', () => {
  const wpbl = (t: string) => parseFinderText(t, CLUBS, ['hitting', 'pitching', 'fielding'], { plays: true, regulationInnings: 7 })
  const read = (t: string) => wpbl(t).map(r => [r.side, r.per, r.conditions.map(c => `${c.field}.${c.op}.${c.value}`).join(' ')])

  it('reads big innings on either side, the team first', () => {
    expect(read('5-run innings')).toEqual([['hitting', 'inning', 'r.gte.5'], ['pitching', 'inning', 'r.gte.5']])
    expect(read('innings with 4+ runs')[0]).toEqual(['hitting', 'inning', 'r.gte.4'])
    expect(read('pitchers allowing 4 run innings')[0]).toEqual(['pitching', 'inning', 'r.gte.4'])
  })

  it('reads comebacks and rallies as the team alone', () => {
    expect(read('comeback innings')).toEqual([['hitting', 'inning', 'trail.gte.1 tooklead.eq.1']])
    expect(read('two-out rallies')).toEqual([['hitting', 'inning', 'r2.gte.2']])
    expect(read('go-ahead innings vs SF')).toEqual([['hitting', 'inning', 'tooklead.eq.1']])
    expect(wpbl('go-ahead innings vs SF')[0].oppId).toBe('SF')
  })

  it('leaves a two-out at-bat to the plate appearance', () => {
    expect(read('2-out hits')[0]).toEqual(['hitting', 'pa', 'paouts.eq.2 h.gte.1'])
  })
})

// The Nov 20, 2026 probe: each opened the leaders, or offered nothing.
describe('parseLeagueText', () => {
  it("reads the league's figure, a count per game and the whole line", () => {
    expect(parseLeagueText('league batting average')).toMatchObject({ alias: { hitting: 'avg' }, kind: 'league' })
    expect(parseLeagueText('league average era')).toMatchObject({ alias: { pitching: 'era' }, kind: 'league' })
    expect(parseLeagueText('average runs per game')).toMatchObject({ alias: { hitting: 'r' }, kind: 'perGame' })
    expect(parseLeagueText('how many home runs were hit')).toMatchObject({ alias: { hitting: 'hr' }, kind: 'league' })
    expect(parseLeagueText('total home runs 2026')).toMatchObject({ kind: 'league', season: 2026 })
    expect(parseLeagueText('league averages')).toMatchObject({ alias: null, kind: 'league' })
  })
  it('leaves the rankings and a plain stat to the leaders', () => {
    for (const t of ['league leaders', 'most hr', 'batting average', 'avg', 'era leaders', 'whitmore total hr'])
      expect(parseLeagueText(t), t).toBeNull()
    expect(parseLeaderText('league batting average')).toEqual([])
  })
  it("reads one team's count per game, and leaves a team's total to the team rankings", () => {
    const clubs: FinderClubAlias[] = [{ id: 'BOS', names: ['BOS', 'Boston', 'Hunters', 'Boston Hunters'] }]
    expect(parseLeagueText('Hunters runs per game', clubs)).toMatchObject({ alias: { hitting: 'r' }, kind: 'perGame', teamId: 'BOS' })
    expect(parseLeagueText("the Hunters' runs allowed per game", clubs)).toMatchObject({ alias: { pitching: 'r' }, teamId: 'BOS' })
    expect(parseLeagueText('boston hr per game 2026', clubs)).toMatchObject({ season: 2026, teamId: 'BOS' })
    for (const t of ['hunters runs', 'hunters per game', 'total hunters runs'])
      expect(parseLeagueText(t, clubs), t).toBeNull()
    expect(parseLeagueText('runs per game', clubs)).not.toHaveProperty('teamId')
  })
})

// The Nov 20, 2026 probe: columns the tables had that no word reached.
describe('the rest of the columns, by name', () => {
  it('reads them as rankings and beside a name', () => {
    expect(parseLeaderText('stolen base percentage')).toMatchObject([{ side: 'hitting', field: 'sbPct' }])
    expect(parseLeaderText('k/9')).toMatchObject([{ side: 'pitching', field: 'k9' }])
    expect(parseLeaderText('k/7 leaders')).toMatchObject([{ side: 'pitching', field: 'k9' }])
    expect(parseLeaderText('lowest bb/9')).toMatchObject([{ side: 'pitching', field: 'bbPct', dir: 'asc' }])
    expect(parseLeaderText('hr per 9')).toMatchObject([{ side: 'pitching', field: 'hr9' }])
    expect(parseLeaderText('leverage')).toMatchObject([{ side: 'overall', field: 'pli' }])
    expect(nameWords('whitmore k/9')).toBe('whitmore')
  })
  it('keeps a count of strikeouts a count', () => {
    expect(parseLeaderText('5 k')).toEqual([])
    expect(parseLeaderText('9 strikeouts')).toEqual([])
  })
})

// The Nov 20, 2026 probe: a kind of player, and a rank asked with no stat.
describe('the best of a kind, and where a player ranks', () => {
  it('reads each kind as the column that measures it', () => {
    expect(parseLeaderText('best baserunner')).toMatchObject([{ side: 'overall', field: 'bsr' }])
    for (const t of ['best clutch hitter', 'most clutch player', 'clutch', 'clutchest pitchers'])
      expect(parseLeaderText(t), t).toMatchObject([{ side: 'overall', field: 'wpa' }])
    expect(parseLeaderText('best fielders')).toMatchObject([{ side: 'overall', field: 'fld' }])
    expect(parseLeaderText('best hitter 2026')).toMatchObject([{ side: 'hitting', field: 'wrcPlus', season: 2026 }])
    expect(parseLeaderText('best pitcher')).toMatchObject([{ side: 'overall', field: 'pitWar' }])
    expect(parseLeaderText('mvp')).toMatchObject([{ side: 'overall', field: 'war' }])
  })
  it('answers a rank with no stat as WAR', () => {
    expect(nameWords('whitmore rank')).toBe('whitmore')
    expect(typedStat('where does sato rank')).toEqual({ overall: 'war' })
    expect(typedStat('whitmore hr rank')).toEqual(expect.objectContaining({ hitting: 'hr' }))
    expect(nameWords('most hr by hitters')).toBeNull()
  })
})

describe('kinds of game and stretches', () => {
  const wpbl = (t: string) => parseFinderText(t, CLUBS, ['hitting', 'pitching', 'fielding'], { plays: true, regulationInnings: 7 })

  it('reads a game that went to extras as the game, and extras beside a play as the inning', () => {
    expect(wpbl('home runs in extra inning games')[0]).toMatchObject({ extra: true, conditions: [{ field: 'hr', op: 'gte', value: 1 }] })
    expect(wpbl('2 hits in games that went to extras')[0]).toMatchObject({ extra: true, per: 'game' })
    expect(wpbl('extra inning wins')[0]).toMatchObject({ extra: true, side: 'pitching' })
    const play = wpbl('home run in extras')[0]
    expect(play.extra).toBeUndefined()
    expect(play.conditions).toContainEqual({ field: 'inn', op: 'gte', value: 8 })
  })

  it("reads a doubleheader's games, the nightcap and the opener before either", () => {
    expect(first('3 hits in doubleheaders')).toMatchObject({ dh: 'any' })
    expect(first('3 hits in game 2 of a doubleheader')).toMatchObject({ dh: 2, ignored: [] })
    expect(first('10 strikeouts in the nightcap')).toMatchObject({ dh: 2 })
    expect(first('3 hits in the first game of a twin bill')).toMatchObject({ dh: 1, ignored: [] })
  })

  it('reads a stretch of N games as the season grain, never the last N', () => {
    expect(wpbl('5 hr in 10 games')[0]).toMatchObject({ per: 'season', stretch: 10, conditions: [{ field: 'hr', op: 'gte', value: 5 }] })
    expect(wpbl('8 hits over a 5 game span')[0]).toMatchObject({ per: 'season', stretch: 5 })
    expect(wpbl('.400 avg in a 10-game stretch')[0]).toMatchObject({ per: 'season', stretch: 10 })
    expect(wpbl('3 hr in 5 straight games')[0]).toMatchObject({ stretch: 5 })
    // The last N games is its own cut, and a streak is a game's.
    expect(wpbl('3 hr in the last 5 games')[0]).toMatchObject({ last: 5 })
    expect(wpbl('3 hr in the last 5 games')[0].stretch).toBeUndefined()
    expect(wpbl('10 game hitting streak')[0].stretch).toBeUndefined()
  })

  it('ranks the most over a stretch, and never reads it as a one-game record', () => {
    const asks = finderAskReadings('most hr in 5 games', CLUBS, ['hitting', 'pitching'], { plays: true, regulationInnings: 7 })
    expect(asks[0]).toMatchObject({ per: 'season', stretch: 5, rank: { lead: 'Most', field: 'hr' } })
    expect(asks.some(a => a.per === 'game')).toBe(false)
    expect(finderAskReadings('best avg over 10 games', CLUBS, ['hitting'], {})[0]).toMatchObject({ stretch: 10, rank: { lead: 'Highest', field: 'avg' } })
    expect(finderAskReadings('most strikeouts in extra inning games', CLUBS, ['hitting', 'pitching'], {})[0]).toMatchObject({ per: 'season', extra: true })
  })
})

// The Nov 28, 2026 audit: LOB%, IR, IR-S% and WAR's parts, which the tables showed and no word reached.
describe('the strand, inherited-runner and WAR-part columns, by name', () => {
  it('reads each as its column', () => {
    const cases: [string, string, string][] = [
      ['lob%', 'pitching', 'lobPct'], ['strand rate', 'pitching', 'lobPct'], ['left on base percentage', 'pitching', 'lobPct'],
      ['inherited runners', 'overall', 'ir'], ['ir-s%', 'overall', 'irsPct'], ['inherited runners scored', 'overall', 'irsPct'],
      ['batting runs', 'overall', 'bat'], ['wraa', 'overall', 'bat'], ['pitching runs', 'overall', 'pit'],
      ['positional adjustment', 'overall', 'pos'], ['range runs', 'overall', 'rng'], ['error runs', 'overall', 'err'],
      ['double play runs', 'overall', 'dp'], ['outfield arm', 'overall', 'ofArm'], ['catcher arm', 'overall', 'cArm'],
      ['catcher blocking', 'overall', 'cBlk'], ['wgdp', 'overall', 'gdp'], ['league adjustment', 'overall', 'lgAdj'],
      ['replacement runs', 'overall', 'rep'],
      ['best outfield arms', 'overall', 'ofArm'], ['best throwing catchers', 'overall', 'cArm'], ['best blocking catcher', 'overall', 'cBlk'],
    ]
    for (const [q, side, field] of cases) expect(parseLeaderText(q), q).toMatchObject([{ side, field }])
    expect(typedStat('day-bedard ir-s%')).toEqual({ overall: 'irsPct' })
    expect(nameWords('sato lob%')).toBe('sato')
  })
  it('keeps the good end of IR-S% the low one, and leaves "range" to dates and "most double plays" to the batter', () => {
    expect(parseLeaderText('lowest ir-s%')).toMatchObject([{ field: 'irsPct', dir: 'asc' }])
    expect(parseLeaderText('most double plays')).toMatchObject([{ side: 'hitting', field: 'gdp' }])
    expect(parseLeaderText('hr in range aug to sep')).toEqual([])
  })
  it("answers the league's figure only where the Overall side has one that is not zero by construction", () => {
    expect(parseLeagueText('league ir-s%')).toMatchObject({ alias: { overall: 'irsPct' }, kind: 'league' })
    expect(parseLeagueText('league gmli')).toMatchObject({ alias: { overall: 'gmli' } })
    expect(parseLeagueText('league lob%')).toMatchObject({ alias: { pitching: 'lobPct' } })
    expect(parseLeagueText('league war')).toBeNull()
    expect(parseLeagueText('league batting runs')).toBeNull()
  })
})

// Dec 1, 2026: "hr off whit" searched names for "off whit", which no player holds.
describe('nameWords after "off"', () => {
  it('leaves the word that names the other side out of the name', () => {
    expect(nameWords('hr off whit')).toBe('whit')
    expect(nameWords('lee hr off whitmore')).toBe('lee whitmore')
    expect(nameWords('hr facing sato')).toBe('sato')
  })
})

// Dec 2026: the Hitting table's Situational view. RISP AVG and RISP OPS are left to Find's RISP filter.
describe("R3% and the Situational views' digit labels, by name", () => {
  it('reads each as its column', () => {
    for (const q of ['r3%', 'r3 pct', 'runner on third rate']) expect(parseLeaderText(q), q).toMatchObject([{ side: 'hitting', field: 'r3Pct' }])
    // The digit labels from the Pitching table's Situational view, which read nothing until then.
    for (const q of ['3-ball%', '3 ball rate']) expect(parseLeaderText(q), q).toMatchObject([{ side: 'pitching', field: 'threeBallPct' }])
    for (const q of ['1-2-3%', '1-2-3 inning rate']) expect(parseLeaderText(q), q).toMatchObject([{ side: 'pitching', field: 'cleanPct' }])
  })
})
