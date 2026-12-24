import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { wpblLiveNotes } from '../derive/liveNotes'
import { placeKey, playWords, storeReplay, storedWinProb, type StoredReplay } from '../derive/storedReplay'
import { gameWinProb, winProbModel } from '../derive/winProbability'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import type { WpblGame, WpblGamePlay, WpblRunValuePlay } from '../types'

// A stored replay must be the one the whole season would have given, for every 2026 final.
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'archive', f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const finals = games.filter(g => g.status === 'final')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json')) as unknown as WpblRunValuePlay[]
type Line = { game_id: string; player_id: string; team_id: string | null }
const notes = wpblLiveNotes({
  games, plays, lines: [...read<Line[]>('wpbl-2026/wpbl_batting_lines.json'), ...read<Line[]>('wpbl-2026/wpbl_pitching_lines.json')],
  players: read('wpbl/wpbl_players.json'), teams: read('wpbl/wpbl_teams.json'),
})
const model = winProbModel(plays, games)
const playOf = new Map(plays.map(p => [placeKey(p), p]))
const own = (g: WpblGame) => plays.filter(p => p.game_id === g.id)
/** Through JSON, as the database hands it back. */
const store = (g: WpblGame): StoredReplay => JSON.parse(JSON.stringify(storeReplay({
  gameId: g.id, plays: own(g), notes: notes.get(g.id) ?? [], winProb: gameWinProb(model, own(g), g), playOf: p => playOf.get(placeKey(p)),
})))

describe('a stored replay, every final of 2026', () => {
  it('gives back the same notes, odds and earlier plays', () => {
    expect(finals).toHaveLength(40)
    for (const g of finals) {
      const row = store(g)
      expect(storedWinProb(row, own(g), g)).toEqual(gameWinProb(model, own(g), g))
      expect(row.notes).toEqual(notes.get(g.id) ?? [])
      for (const b of row.notes.flatMap(n => n.before)) {
        expect(row.said[placeKey(b)] ?? null).toBe(b.sequence == null ? null : playWords(playOf.get(placeKey(b))))
      }
    }
  })

  it('is not used once a play of the game has changed, and does not mind their order', () => {
    const g = finals[0], row = store(g), mine = own(g)
    expect(storedWinProb(row, [...mine].reverse(), g)).not.toBeNull()
    expect(storedWinProb(row, mine.slice(1), g)).toBeNull()
    expect(storedWinProb(row, mine.map((p, i) => (i === 5 ? { ...p, narrative: `${p.narrative} edited` } : p)), g)).toBeNull()
  })
})
