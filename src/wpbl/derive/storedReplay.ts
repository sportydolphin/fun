import type { LiveNote, NotePlace } from '../../league/liveNotes'
import type { WpblRunValuePlay } from '../types'
import { parsePlay } from './playByPlay'
import { gameWinProbFrom, type GameForWinProb, type GameWinProb } from './winProbability'

/**
 * What a game's replay needs from outside the game, worked out once and stored a row a game
 * (`wpbl_game_replays`, written by scripts/store-wpbl-replays.ts).
 *
 * WHY STORED. A note's history is every play before it, and the odds come from every game's innings, so a
 * browser working out one game had to download every season's plays and lines first.
 *
 * MADE AGAINST THE PLAYS AS THEY WERE. The league edits a final, and a note or a chance would then sit on
 * the wrong play. `plays_key` is the game's plays when the row was made; a row whose key no longer matches
 * is not used. A correction to an EARLIER game does not show here: run the script again after one.
 */
export interface StoredReplay {
  game_id: string
  notes: LiveNote[]
  /** `[sequence, P(home wins) before it]`, for every play that has a chance. */
  odds: [number, number][]
  /** The earlier plays the notes point back to, in the play-by-play's words, by `placeKey`. */
  said: Record<string, string>
  plays_key: string
}

export const placeKey = (p: Pick<NotePlace, 'game_id' | 'sequence'>) => `${p.game_id}|${p.sequence}`

/** A play in the words a note's proof uses: who, then what. */
export function playWords(play: Pick<WpblRunValuePlay, 'narrative' | 'batter_name'> | undefined): string | null {
  if (!play?.narrative) return null
  const said = parsePlay(play.narrative, play.batter_name ?? null)
  return [said.who, said.what].filter(Boolean).join(' ') || null
}

/** The game's plays as one short string (FNV-1a), over everything the notes and the odds read. */
export function playsKey(plays: readonly WpblRunValuePlay[]): string {
  const text = [...plays].sort((a, b) => a.sequence - b.sequence).map(p => [
    p.sequence, p.inning, p.half, p.team_id, p.batter_id, p.pitcher_id, p.outs,
    p.first_base, p.second_base, p.third_base, p.event_type, p.runs_scored, p.pitch_sequence, p.narrative,
  ].map(v => v ?? '').join('|')).join('\n')
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return `${plays.length}-${(h >>> 0).toString(16)}`
}

export function storeReplay({ gameId, plays, notes, winProb, playOf }: {
  gameId: string
  plays: readonly WpblRunValuePlay[]
  notes: readonly LiveNote[]
  winProb: GameWinProb
  /** Any play of any season, for the ones the notes point back to. */
  playOf: (place: NotePlace) => WpblRunValuePlay | undefined
}): StoredReplay {
  const said: Record<string, string> = {}
  for (const n of notes) {
    for (const b of n.before) {
      const words = b.sequence == null ? null : playWords(playOf(b))
      if (words) said[placeKey(b)] = words
    }
  }
  return {
    game_id: gameId, notes: [...notes], said, plays_key: playsKey(plays),
    odds: winProb.points.map(p => [p.play.sequence, p.before]),
  }
}

/** The stored odds back on the game's plays, or null when the plays are not the ones they were made from. */
export function storedWinProb(row: Pick<StoredReplay, 'odds' | 'plays_key'>, plays: WpblRunValuePlay[], game: GameForWinProb): GameWinProb | null {
  if (row.plays_key !== playsKey(plays)) return null
  const before = new Map(row.odds)
  return gameWinProbFrom(p => before.get(p.sequence) ?? 0.5, plays, game)
}
