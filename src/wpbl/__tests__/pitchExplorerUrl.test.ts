import { describe, it, expect } from 'vitest'
import { readExplorerUrl, explorerSearch, explorerPathFor, DEFAULT_STATE, MAX_PLAYERS, type ExplorerUrlState } from '../pitchExplorerUrl'

const round = (st: ExplorerUrlState) => readExplorerUrl(explorerSearch('', st))

describe('pitch explorer address', () => {
  it('writes nothing for the default view', () => {
    expect(explorerSearch('', DEFAULT_STATE)).toBe('')
    expect(readExplorerUrl('')).toEqual(DEFAULT_STATE)
  })

  it('round-trips every choice', () => {
    const st: ExplorerUrlState = {
      role: 'pitcher', players: ['ayami-sato', 'rakyung-kim'], types: ['Fastball', 'ChangeUp'], hand: 'L',
      count: 'two', result: 'whiff', speed: [55, 70], scope: 'all', color: 'result', split: 'type', view: 'zones', metric: 'hard',
      vs: 'kelsie-whitmore', game: '2026-08-01-queens-at-heights', team: 'ny', league: true,
    }
    expect(round(st)).toEqual(st)
    expect(explorerSearch('', st)).toContain('pitchers=ayami-sato,rakyung-kim')
    expect(explorerSearch('', st)).toContain('league=1')
  })

  it('keeps an empty list empty, and the batter default its own', () => {
    expect(round({ ...DEFAULT_STATE, players: [] }).players).toEqual([])
    const batter = round({ ...DEFAULT_STATE, role: 'batter' })
    expect(batter.role).toBe('batter')
    expect(batter.players).toBeNull()
    expect(round({ ...DEFAULT_STATE, role: 'batter', players: [] }).players).toEqual([])
  })

  it("keeps parameters it does not own, and drops what it can't read", () => {
    expect(explorerSearch('?season=2026', { ...DEFAULT_STATE, view: 'zones' })).toBe('?season=2026&view=zones')
    const r = readExplorerUrl('?types=knuckler,slider&count=nope&speed=70-50&hand=x&color=rainbow')
    expect(r.types).toEqual(['Slider'])
    expect(r.count).toBe('all')
    expect(r.speed).toBeNull()
    expect(r.hand).toBe('all')
    expect(r.color).toBe('type')
  })

  it('caps the players and drops repeats', () => {
    expect(readExplorerUrl('?pitchers=a,b,a,c,d,e').players).toEqual(['a', 'b', 'c', 'd'].slice(0, MAX_PLAYERS))
  })

  it("opens on one player from that player's page", () => {
    expect(readExplorerUrl(explorerPathFor('batter', 'denae-benites').split('?')[1]).players).toEqual(['denae-benites'])
    expect(readExplorerUrl(explorerPathFor('batter', 'denae-benites').split('?')[1]).role).toBe('batter')
  })
})
