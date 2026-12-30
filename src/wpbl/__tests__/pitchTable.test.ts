import { describe, expect, it } from 'vitest'
import { pitchResult, pitchTableRows, pitchTypesOf } from '../derive/pitchTable'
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
