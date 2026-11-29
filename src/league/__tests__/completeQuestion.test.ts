// Finishing a question as it is typed (completeQuestion). Each row here missed on Nov 28, 2026: the box
// showed its examples until the phrase was whole, while a name answered from its third letter.

import { describe, expect, it } from 'vitest'
import { completeQuestion } from '../finderParse'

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
})
