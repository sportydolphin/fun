import { useEffect, useMemo, useState } from 'react'
import {
  fetchWpblTrackingBoard, fetchWpblAllPlayers, fetchWpblAllLines, fetchWpblGamesPitches, getCachedWpblGamesPitches,
  type WpblExplorerPitchRow,
} from './api'
import { fetchWpblPlayLog, type WpblLogPlay } from './api/plays'
import { trackedBoard, trackedPitches, trackedPlayers, trackedStuff } from './derive/trackedSeason'
import { pitchArsenal } from './derive/pitchArsenal'
import { seasonOf, type SeasonScope } from './season'
import { useWpblSeason } from './SeasonContext'
import PitchArsenalTable from './PitchArsenalTable'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblTrackingBoardRows } from './types'

// The league's pitch types, each with its stuff grade (derive/pitchArsenal.ts, derive/stuff.ts), on
// Pitch by pitch's Pitching side since Dec 2026 (docs/STATS_LAYOUT_PLAN.md, step 3): the Tracked board
// it sat on was retired. Its own reads, after the board's, and the last card on the side, so arriving
// later moves nothing above it. Nothing at all where the season has no tracked pitches.

interface Reads {
  season: number | null
  track: WpblTrackingBoardRows
  players: WpblPlayer[]
  batting: WpblBattingLine[]
  pitching: WpblPitchingLine[]
  plays: WpblLogPlay[]
  pitches: WpblExplorerPitchRow[]
}

export default function PitchTypesCard({ games, scope, accent, onOpenPlayer }: {
  games: WpblGame[]
  scope: SeasonScope
  accent: string
  onOpenPlayer: (p: WpblPlayer) => void
}) {
  const { season, cut } = useWpblSeason()
  // Read by the season's finals, both kinds of game, so the read stays one season as the years pile up.
  const ids = useMemo(() => season == null ? [] : games
    .filter(g => g.status === 'final' && g.game_date != null && seasonOf({ game_date: g.game_date }) === season)
    .map(g => g.id), [games, season])
  const idsKey = ids.join(',')
  const [reads, setReads] = useState<Reads | null>(null)
  useEffect(() => {
    if (!idsKey) return
    let cancelled = false
    const list = idsKey.split(',')
    const heldPitches = getCachedWpblGamesPitches(list)
    Promise.all([
      fetchWpblTrackingBoard(season), fetchWpblAllPlayers(), fetchWpblAllLines(), fetchWpblPlayLog(season),
      heldPitches ? Promise.resolve(heldPitches) : fetchWpblGamesPitches(list),
    ])
      .then(([track, players, lines, plays, pitches]) => {
        if (!cancelled) setReads({ season, track, players, batting: lines.batting, pitching: lines.pitching, plays, pitches })
      })
      .catch(() => { /* the card stays off; the board is unaffected */ })
    return () => { cancelled = true }
  }, [idsKey, season])

  const view = useMemo(() => {
    if (!reads || reads.season !== season || reads.plays.length === 0 || reads.pitches.length === 0) return null
    // Each pitcher wears the team they threw for that season (`seasonClubs`), not the roster's.
    const seasonPlayers = trackedPlayers(reads.players, cut(reads.batting), cut(reads.pitching))
    const t = reads.track
    const board = trackedBoard({ games: cut(t.games), pitchers: cut(t.pitchers), batters: cut(t.batters), highlights: cut(t.highlights) },
      [], seasonPlayers, cut(reads.pitching), games, scope)
    const pitches = cut(trackedPitches(reads.pitches, reads.plays, reads.players))
    const stuff = trackedStuff(pitches, games, scope, reads.players)
    return { rows: pitchArsenal(pitches, games, scope, stuff.rows, board.minTyped), players: seasonPlayers, min: board.minTyped }
  }, [reads, season, cut, games, scope])

  // The player page is about now, so a click hands it the roster's own record, not the relabeled one.
  const rosterById = useMemo(() => new Map((reads?.players ?? []).map(p => [p.id, p])), [reads])
  if (!view || view.rows.length === 0) return null
  return <PitchArsenalTable rows={view.rows} players={view.players} min={view.min} accent={accent}
    onOpen={p => onOpenPlayer(rosterById.get(p.id) ?? p)} />
}
