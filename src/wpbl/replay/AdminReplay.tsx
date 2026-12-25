import { useEffect, useMemo, useState } from 'react'
import { Box, TextField, Typography } from '@mui/material'
import type { NotePlace } from '../../league/liveNotes'
import { shortDate } from '../../lib/format'
import { TYPE_SCALE } from '../../ui/card'
import { fetchWpblAllLines, fetchWpblGameReplay, fetchWpblGameScorerNotes, fetchWpblPlayLog } from '../api'
import { WPBL_TEAMS } from '../constants'
import { wpblLiveNotes } from '../derive/liveNotes'
import { gameWinProb, winProbModel } from '../derive/winProbability'
import { placeKey, playWords, storedWinProb } from '../derive/storedReplay'
import type { WpblRunValuePlay } from '../types'
import { ReplayScreen, query, type Built } from './ReplayScreen'
import { replayOf, useReplayLeague, useReplayRows } from './replayRows'

// /admin → Replay: a final played back a pitch at a time, with the live notes arriving on their plays
// (docs/GAME_REPLAY_PLAN.md). Every game, for the owner only; ReplayPage.tsx is the public page, a game at
// a time and without the notes. The picker names the teams and the date and no score.
//
// A GAME'S NOTES AND ODDS COME STORED (derive/storedReplay.ts). Only for a game without a row that still
// matches its plays is every season read, on purpose, as the Notes tab does: a note's history is
// everything before it. Nothing here sums a line (seasonOnScreen.test.tsx lists the file as exempt for that reason).

/** Aug 30, 2026, San Francisco's comeback: the game the tab opens on. */
const DEMO_GAME = '42a5249c-0307-46e4-8783-214a67988e14'

interface History {
  plays: WpblRunValuePlay[]
  lines: { game_id: string; player_id: string; team_id: string | null; position?: string | null }[]
}
const more = async (id: string) => {
  const [scorerNotes, stored] = await Promise.all([fetchWpblGameScorerNotes(id), fetchWpblGameReplay(id)])
  return { scorerNotes, stored }
}

export default function AdminReplay() {
  const league = useReplayLeague()
  const [history, setHistory] = useState<History | null>(null)
  const [gameId, setGameId] = useState(() => query('game') ?? DEMO_GAME)
  // The address's moment belongs to the address's game: another game starts from its first pitch.
  const [moment, setMoment] = useState(() => query('at'))
  const rows = useReplayRows(gameId, more)

  const finals = useMemo(() => (league?.games ?? []).filter(g => g.status === 'final')
    .sort((a, b) => b.game_date.localeCompare(a.game_date) || a.id.localeCompare(b.id)), [league])
  const game = finals.find(g => g.id === gameId) ?? null
  const stored = useMemo(() => {
    const saved = rows?.more.stored
    const winProb = game && saved ? storedWinProb(saved, rows.plays as unknown as WpblRunValuePlay[], game) : null
    return winProb && saved ? { winProb, notes: saved.notes, said: saved.said } : null
  }, [game, rows])
  const needsHistory = game != null && rows != null && !stored
  useEffect(() => {
    if (!needsHistory || history) return
    let gone = false
    void Promise.all([fetchWpblPlayLog(null), fetchWpblAllLines()])
      .then(([plays, lines]) => { if (!gone) setHistory({ plays, lines: [...lines.batting, ...lines.pitching] }) })
    return () => { gone = true }
  }, [needsHistory, history])
  const worked = useMemo(() => {
    if (!league || !history) return null
    const playOf = new Map(history.plays.map(p => [placeKey(p), p]))
    return {
      notes: wpblLiveNotes({ ...league, ...history }), model: winProbModel(history.plays, league.games),
      said: (p: NotePlace) => playWords(playOf.get(placeKey(p))),
    }
  }, [league, history])
  const built = useMemo((): Built | null => {
    if (!league || !game || !rows || (!stored && !worked)) return null
    const winProb = stored?.winProb ?? gameWinProb(worked!.model, rows.plays as unknown as WpblRunValuePlay[], game)
    return {
      points: winProb.points,
      said: stored ? p => stored.said[placeKey(p)] ?? null : worked!.said,
      replay: replayOf({ league, game, rows, winProb, scorerNotes: rows.more.scorerNotes, notes: stored?.notes ?? worked!.notes.get(game.id) ?? [] }),
    }
  }, [league, stored, worked, game, rows])

  return (
    <Box>
      <TextField select size="small" label="Game" value={game ? gameId : ''} disabled={!league} sx={{ mb: 1.5, minWidth: '15rem' }}
        onChange={e => { setMoment(null); setGameId(e.target.value) }}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
        {!game && <option value="" />}
        {finals.map(g => (
          <option key={g.id} value={g.id}>
            {shortDate(g.game_date)}, {g.game_date.slice(0, 4)} · {WPBL_TEAMS[g.away_team_id]?.abbr ?? g.away_team_id} at {WPBL_TEAMS[g.home_team_id]?.abbr ?? g.home_team_id}
            {g.counts_in_standings === false || g.game_type === 'postSeason' ? ' · Postseason' : ''}
          </option>
        ))}
      </TextField>
      {(league && !game) || built?.replay.frames.length === 0
        ? <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>No data</Typography>
        // Keyed on the game once it is built, so a new game is a new player at its own first frame.
        : <ReplayScreen key={built ? gameId : 'loading'} gameId={gameId} game={game} built={built} league={league} moment={moment} />}
    </Box>
  )
}
