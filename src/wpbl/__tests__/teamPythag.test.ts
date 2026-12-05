import { describe, expect, it } from 'vitest'
import { TEAM_RECORD_COLS, expectedWins, type TeamRecord } from '../stats/columns'
import { pythagenpat } from '../derive/seriesOdds'

// The Teams board's expected record is the series odds' Pythagenpat, so the two can never disagree.
const col = (key: string) => TEAM_RECORD_COLS.find(c => c.key === key)!
const row = (record: TeamRecord) => ({ record })

describe('the expected record', () => {
  // LA, 2026: 8–7 while outscored 112–122.
  const la = { w: 8, l: 7, rs: 112, ra: 122 }

  it('is Pythagenpat over the decided games', () => {
    expect(expectedWins(la)).toBeCloseTo(pythagenpat(112, 122, 15) * 15, 12)
    expect(expectedWins(la)).toBeCloseTo(6.8, 1)
  })

  it('prints whole games that add to the games played, and the gap with a sign', () => {
    expect(col('teamPyth').display!(row(la))).toBe('7–8')
    expect(col('teamLuck').display!(row(la))).toBe('+1.2')
    expect(col('teamLuck').display!(row({ w: 4, l: 11, rs: 86, ra: 134 }))).toBe('−0.2')
  })

  it('is a dash before a decided game, never 0–0', () => {
    for (const key of ['teamPyth', 'teamLuck']) {
      expect(col(key).display!(row({ w: 0, l: 0, rs: 0, ra: 0 }))).toBe('—')
      expect(col(key).value(row({ w: 0, l: 0, rs: 0, ra: 0 }))).toBeNull()
      expect(col(key).display!({})).toBe('—')
    }
  })
})
