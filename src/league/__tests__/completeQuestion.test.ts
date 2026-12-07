// Finishing a question as it is typed (completeQuestion). Each row here missed on Nov 28, 2026: the box
// showed its examples until the phrase was whole, while a name answered from its third letter.

import { describe, expect, it } from 'vitest'
import { completeQuestion, typedPastStat } from '../finderParse'

describe('completeQuestion', () => {
  it("finishes a stat from its first letters, one finish per stat, the box score's most asked first", () => {
    const cases: [string, string][] = [
      ['inh', 'inherited runners'], ['inherited r', 'inherited runners'], ['inherited ', 'inherited runners'],
      ['stra', 'strand rate'], ['lob', 'lob%'], ['wr', 'wrc+'], ['slug', 'slugging'], ['stolen', 'stolen bases'],
      ['batting av', 'batting average'], ['fielding ind', 'fielding independent pitching'], ['leve', 'leverage'],
      ['catcher a', 'catcher arm'], ['on base', 'on base percentage'], ['best thr', 'best throwing catchers'],
    ]
    for (const [typed, first] of cases) expect(completeQuestion(typed)[0], typed).toBe(first)
    expect(completeQuestion('inher')).toEqual(['inherited runners', 'inherited runners scored'])
  })

  it('keeps the words before the finish as typed', () => {
    expect(completeQuestion('sato lo')).toContain('sato lob%')
    expect(completeQuestion('ohtani ho')[0]).toBe('ohtani home runs')
    expect(completeQuestion('whitmore av')[0]).toBe('whitmore avg')
    expect(completeQuestion('most inherited r')[0]).toBe('most inherited runners')
    expect(completeQuestion('league lo')).toContain('league lob%')
    expect(completeQuestion('most hits in a ga')).toEqual(['most hits in a game'])
  })

  it('finishes a term asked about as a stat, not as a place a record is set', () => {
    expect(completeQuestion('what is in').every(q => !q.endsWith('game') && !q.endsWith('season'))).toBe(true)
  })

  it('offers longer phrases from a whole one, and nothing for a whole one with nothing longer', () => {
    expect(completeQuestion('inherited runners')).toEqual(['inherited runners scored'])
    expect(completeQuestion('k%')).toEqual([])
  })

  it('leaves names, initials and dates alone', () => {
    for (const typed of ['sar', 'kel', 'den', 'mac', 'jai', 'lee', 'h', 's', 'hr in range au', ''])
      expect(completeQuestion(typed), typed).toEqual([])
  })

  it('takes two letters alone only as the start of an abbreviation', () => {
    expect(completeQuestion('wr')).toContain('wrc+')
    expect(completeQuestion('in')).toEqual([])
  })

  it('never ends a finish on a preposition, which only starts a split', () => {
    for (const typed of ['stolen', 'ste', 'hits', 'home runs'])
      for (const q of completeQuestion(typed)) expect(q, typed).not.toMatch(/ (?:off|of|by|vs|against|to|for|with)$/)
  })

  // Nov 29, 2026: "basero" offered nothing on its way to baserunning.
  it('forgives one wrong letter once nothing matches as typed, on five letters or more', () => {
    expect(completeQuestion('basero')).toContain('baserunning')
    expect(completeQuestion('inherjted')[0]).toBe('inherited runners')
    expect(completeQuestion('slg pxt')).toEqual(['slg pct'])
    expect(completeQuestion('stolen bsse')[0]).toBe('stolen bases')
  })

  it('never forgives a slip in a short word, a first letter or a whole short word', () => {
    // Four letters, a first letter, two slips, and names.
    for (const typed of ['bsse', 'xaserun', 'bwserunx', 'kelsie', 'whitmore'])
      expect(completeQuestion(typed), typed).toEqual([])
    // Exact finishes win: a slip is never offered beside them.
    expect(completeQuestion('baserun')).toEqual(['baserunners', 'baserunning'])
  })
})

// Nov 29, 2026: "most" put the WAR leaders under every ranking being typed, and "first" offered nothing.
describe('lead words and firsts', () => {
  // "most" typed in full now offers the stats asked most (Dec 1, 2026: it was a blank box on the way
  // to every ranking), never "most valuable player", which is still only for "most v".
  it('finishes "most" to the stats asked most, and "most valuable player" only from "most v"', () => {
    expect(completeQuestion('mos')).toEqual([])
    for (const typed of ['most', 'most ']) expect(completeQuestion(typed), typed).toEqual(['most home runs', 'most hits', 'most strikeouts'])
    expect(completeQuestion('most v')).toEqual(['most valuable player'])
    expect(completeQuestion('most ho')[0]).toBe('most home runs')
  })

  it('finishes a first as the plays the league keeps firsts of', () => {
    expect(completeQuestion('first h')).toEqual(['first home run', 'first hit'])
    expect(completeQuestion('first')[0]).toBe('first home run')
  })
})

// Nov 29, 2026: "walk-of" read as walks and "steals of" as steals, since every reader matched the
// shorter stat inside the longer phrase being typed.
describe('typedPastStat', () => {
  it('says when the text runs past a whole stat into a longer phrase', () => {
    for (const typed of ['walk-of', 'steals of', 'steals of ', 'runs batted', 'whitmore walk-of'])
      expect(typedPastStat(typed), typed).toBe(true)
  })

  it('leaves a stat typed whole, a stat being started and a slip alone', () => {
    for (const typed of ['steals', 'steals ', 'inh', 'most strikeouts', 'basero', 'walk-offs', ''])
      expect(typedPastStat(typed), typed).toBe(false)
  })
})

// Dec 1, 2026: "relievers with", "drove in", "walked 5" and "100" were runs of blank boxes on the way
// to Find questions the box answers whole (search scorecard).
describe('a clause still forming', () => {
  it('finishes a clause with the number typed, or a count worth asking before one is', () => {
    expect(completeQuestion('relievers with 3')).toEqual(['relievers with 3 strikeouts'])
    expect(completeQuestion('relievers ')).toEqual(['relievers with 3 strikeouts'])
    expect(completeQuestion('drove in ')).toEqual(['drove in 4 runs'])
    expect(completeQuestion('walked 5 b')).toEqual(['walked 5 batters'])
    expect(completeQuestion('4-f')).toEqual(['4-for-4'])
    expect(completeQuestion('300')[0]).toBe('300 hitters')
    expect(completeQuestion('100 p')).toEqual(['100 pitches', '100 plate appearances'])
  })

  it('reads a number as a count only in its range, and never from three letters before one', () => {
    for (const typed of ['2026', '9-f', 'dro', '5 hitters']) expect(completeQuestion(typed), typed).toEqual([])
  })

  it('leads with the clause over a stat finished from fewer of the words, and keeps the stat beside it', () => {
    expect(completeQuestion('whitmore drove in')[0]).toBe('whitmore drove in 4 runs')
    expect(completeQuestion('relievers wi')).toEqual(['relievers with 3 strikeouts', 'relievers wild pitches', 'relievers wins'])
    expect(completeQuestion('most ho')[0]).toBe('most home runs')
  })

  it('finishes the phrases and months a question ends on', () => {
    expect(completeQuestion('two-o')).toEqual(['two-out rallies'])
    expect(completeQuestion('comeb')).toEqual(['comebacks'])
    expect(completeQuestion('road a')).toEqual(['road avg'])
    expect(completeQuestion('hr since augu')).toEqual(['hr since august'])
  })
})

// Readers' misses (Dec 2, 2026): words run together or hyphenated still finish.
describe('run-together stat words', () => {
  it('finishes "extrabase" and "extra-base" as extra-base hits', () => {
    expect(completeQuestion('extrabase')).toEqual(['extra base hits'])
    expect(completeQuestion('extra-base')).toEqual(['extra base hits'])
    expect(completeQuestion('most extrabase h')).toEqual(['most extra base hits'])
  })
})

// ONE LETTER PAST A NAME (Dec 5, 2026 audit): "whitmore h" was No match on the way to her hits. Only
// when the caller has ruled out a name being typed, since "kelsie w" is Whitmore, not her walks.
describe('one letter after a name', () => {
  it('finishes only when asked to', () => {
    expect(completeQuestion('whitmore h')).toEqual([])
    expect(completeQuestion('whitmore h', 3, { letter: true })).toEqual(['whitmore hits', 'whitmore home runs', 'whitmore hbp'])
    expect(completeQuestion('sato s', 2, { letter: true })).toEqual(['sato strikeouts', 'sato stolen bases'])
  })
  it('never finishes a lone letter', () => {
    expect(completeQuestion('h', 3, { letter: true })).toEqual([])
  })
})

describe('a ranking word alone', () => {
  it('finishes to five rankings', () => {
    expect(completeQuestion('most', 5)).toEqual(['most home runs', 'most hits', 'most strikeouts', 'most stolen bases', 'most rbi'])
  })
})

// A WHOLE WORD IS NOT THE START OF A STAT (Dec 6, 2026 probe): "what team is whitmore on" finished
// "on" to on-base percentage, "sato best start" to starts, "hunters games back" to backwards
// strikeouts, and the player row or the record answered the finished stat.
describe('a whole word at the end', () => {
  it('is not finished into a stat', () => {
    for (const t of ['what team is whitmore on', 'whitmore best game', 'sato best start', 'hunters games back',
      'when does the season start', 'whitmore hitting', 'whitmore position', 'is whitmore a pitcher', 'whitmore stats at home'])
      expect(completeQuestion(t), t).toEqual([])
  })
  it('still finishes a word being typed, and a lead word alone', () => {
    expect(completeQuestion('most home')).toContain('most home runs')
    expect(completeQuestion('whitmore hom')).toEqual(expect.arrayContaining(['whitmore home runs']))
  })
})
