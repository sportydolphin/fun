import { describe, expect, it } from 'vitest'
import { atBatsOf, openingAtBats, pitchResult, pitchTableRows, pitchTypesOf } from '../derive/pitchTable'
import type { ExplorerPitch } from '../derive/pitchExplorer'

const pitch = (id: string, over: Partial<ExplorerPitch> = {}): ExplorerPitch => ({
  id, game_id: 'g', at: `2026-08-01T00:0${id}:00Z`, call: 'ball', final: false, event: null, narrative: null,
  speed: null, exitSpeed: null, playSequence: 1, pitchIndex: 1, ...over,
} as ExplorerPitch)
const ids = (ps: ExplorerPitch[]) => ps.map(p => p.id).join('')

const PITCHES = [
  pitch('1', { speed: 70 }),
  pitch('2', { call: 'inplay', speed: 72, exitSpeed: 80 }),
  pitch('3', { call: 'foul', speed: null, exitSpeed: 60 }),
  pitch('4', { call: 'inplay', speed: 68, exitSpeed: null }),
  pitch('5', { call: null, speed: 71 }),
]

describe('pitchTableRows', () => {
  it('takes balls in play from the call, not from an exit velocity', () => {
    expect(ids(pitchTableRows(PITCHES, 'inplay', { key: 'date', asc: false }))).toBe('42')
  })
  it('keeps every pitch under All pitches, an unplaced one too', () => {
    expect(ids(pitchTableRows(PITCHES, 'all', { key: 'date', asc: false }))).toBe('54321')
    expect(ids(pitchTableRows(PITCHES, 'all', { key: 'date', asc: true }))).toBe('12345')
  })
  it('puts a missing speed last in both directions', () => {
    expect(ids(pitchTableRows(PITCHES, 'all', { key: 'speed', asc: false }))).toBe('25143')
    expect(ids(pitchTableRows(PITCHES, 'all', { key: 'speed', asc: true }))).toBe('41523')
    expect(ids(pitchTableRows(PITCHES, 'all', { key: 'exit', asc: false }))).toBe('23541')
  })
  it('narrows to one pitch type, on top of the view, and sorts by spin', () => {
    const thrown = [
      pitch('1', { type: 'Curveball', spin: 2000 }), pitch('2', { type: 'Fastball', spin: 2100 }),
      pitch('3', { type: 'Curveball', spin: null }), pitch('4', { type: 'Curveball', spin: 2200, call: 'inplay' }),
    ]
    expect(ids(pitchTableRows(thrown, 'all', { key: 'spin', asc: false }, 'Curveball'))).toBe('413')
    expect(ids(pitchTableRows(thrown, 'all', { key: 'spin', asc: true }, 'Curveball'))).toBe('143')
    expect(ids(pitchTableRows(thrown, 'inplay', { key: 'date', asc: false }, 'Curveball'))).toBe('4')
    expect(pitchTypesOf(thrown)).toEqual(['Fastball', 'Curveball'])
  })
})

describe('pitchResult', () => {
  it('names the plate appearance on its last pitch and the call before it', () => {
    expect(pitchResult(pitch('1', { call: 'called' }))).toBe('Called strike')
    expect(pitchResult(pitch('1', { call: 'called', final: true, event: 'strikeout' }))).toBe('Strikeout')
    expect(pitchResult(pitch('1', { call: 'inplay', final: true, event: 'double' }))).toBe('Double')
    expect(pitchResult(pitch('1', { call: null }))).toBeNull()
  })
})

describe('atBatsOf', () => {
  const ab = (id: string, over: Partial<ExplorerPitch> = {}) => pitch(id, { batterId: 'x', pitcherId: 'p', type: 'Fastball', ...over })
  const SEASON = [
    ab('1'), ab('2', { playSequence: null, type: 'Curveball' }), ab('3', { final: true, event: 'strikeout' }),
    ab('4', { playSequence: 2, batterId: 'y' }), ab('5', { playSequence: 2, batterId: 'y', final: true, event: 'walk' }),
    ab('6', { playSequence: 3 }),
  ]
  it('groups each plate appearance in the order thrown, newest first, an unplaced pitch with the rest', () => {
    expect(atBatsOf(SEASON, false).map(a => [ids(a.pitches), a.result])).toEqual([['6', null], ['45', 'Walk'], ['123', 'Strikeout']])
    expect(atBatsOf(SEASON, true).map(a => ids(a.pitches))).toEqual(['123', '45', '6'])
  })
  it('starts a new at-bat when the same batter comes up again', () => {
    expect(atBatsOf([ab('1', { playSequence: null }), ab('2', { playSequence: 4 }), ab('3', { playSequence: 9 })], true).map(a => ids(a.pitches))).toEqual(['12', '3'])
  })
  it('opens on whole at-bats', () => {
    const atBats = atBatsOf(SEASON, false)
    expect(openingAtBats(atBats, 1).map(a => ids(a.pitches))).toEqual(['6'])
    expect(openingAtBats(atBats, 2).map(a => ids(a.pitches))).toEqual(['6', '45'])
    expect(openingAtBats(atBats.slice(2), 0).map(a => ids(a.pitches))).toEqual(['123'])
  })
})
