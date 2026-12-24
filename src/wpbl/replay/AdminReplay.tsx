import { useCallback, useEffect, useMemo, useState } from 'react'
import { Box, TextField, Typography, useMediaQuery } from '@mui/material'
import { useReducedMotion } from '../../AccessibilityContext'
import type { NotePlace } from '../../league/liveNotes'
import { shortDate } from '../../lib/format'
import { TYPE_SCALE } from '../../ui/card'
import { useUnits } from '../../UnitsContext'
import { fmtSpeed, speedUnit } from '../../lib/units'
import { usePhoneLayout } from '../../ui/ModalShell'
import { useDark } from '../../ui/useDark'
import { WinProbChart, WinProbFrame } from '../../ui/winProbChart'
import {
  fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblCatcherThrows, fetchWpblGameBalls, fetchWpblGameBetween, fetchWpblGameFielding, fetchWpblGameLines, fetchWpblGamePlays, fetchWpblGameReplay, fetchWpblGameScorerNotes, fetchWpblGameTracking,
  fetchWpblPlayLog, fetchWpblSchedule, fetchWpblTeams,
} from '../api'
import { WPBL_TEAMS, wpblAccent } from '../constants'
import { BROADCASTS } from '../derive/broadcastSync'
import { buildGameReplay, notesAt, type GameReplay, type ReplayBall, type ReplayFrame, type ScorerNote } from '../derive/gameReplay'
import { wpblLiveNotes } from '../derive/liveNotes'
import type { PlayRecord } from '../derive/playFielding'
import { frameAtMoment, linesBefore, momentOf, pitchesSoFar, topNoteStops } from '../derive/replayPlayer'
import { fmtWinPct, gameWinProb, winProbModel, type WinProbPoint } from '../derive/winProbability'
import { placeKey, playWords, storedWinProb, type StoredReplay } from '../derive/storedReplay'
import type { CatcherThrow } from '../derive/trackedFielding'
import { buildWpblTimeline, type BetweenPitches } from '../liveField'
import type { WpblBattingLine, WpblGame, WpblGamePitch, WpblGamePlay, WpblPitchingLine, WpblPlayer, WpblRunValuePlay, WpblTeam } from '../types'
import { WIN_PROB_INFO } from '../winProbInfo'
import { scrubReadout } from '../WinProbView'
import { ReplayAtBat } from './ReplayAtBat'
import { ReplayControls } from './ReplayControls'
import { ReplayField } from './ReplayField'
import { ReplayNotes } from './ReplayNotes'
import { ReplayPhone, SHORT_TOUCH } from './ReplayPhone'
import { ReplayScore } from './ReplayScore'
import { useBroadcast } from './useBroadcast'
import { usePlayer } from './usePlayer'

// /admin → Replay: a final played back a pitch at a time, with the live notes arriving on their plays
// (docs/GAME_REPLAY_PLAN.md).
//
// OWNER ONLY, AND NOT YET LINKED FROM ANYWHERE, until the owner says otherwise.
//
// NOTHING ON SCREEN KNOWS THE ENDING. Everything drawn comes off the frames up to the one on screen,
// never off the game's row, and while a play is still moving the score, the notes and the odds stay a
// frame behind it, so the grand slam lands before the scoreboard says so. The picker names the teams
// and the date and no score.
//
// A GAME'S NOTES AND ODDS COME STORED (derive/storedReplay.ts). Only for a game without a row that still
// matches its plays is every season read, on purpose, as the Notes tab does: a note's history is
// everything before it. Nothing here sums a line (seasonOnScreen.test.tsx lists the file as exempt for that reason).

/** Aug 30, 2026, San Francisco's comeback: the game the tab opens on. */
const DEMO_GAME = '42a5249c-0307-46e4-8783-214a67988e14'

interface League {
  games: WpblGame[]
  players: WpblPlayer[]
  teams: WpblTeam[]
}
interface History {
  plays: WpblRunValuePlay[]
  lines: { game_id: string; player_id: string; team_id: string | null; position?: string | null }[]
}
interface GameRows {
  id: string
  stored: StoredReplay | null
  plays: WpblGamePlay[]
  batting: WpblBattingLine[]
  pitching: WpblPitchingLine[]
  tracking: WpblGamePitch[]
  balls: ReplayBall[]
  records: PlayRecord[]
  between: Map<number, BetweenPitches>
  catcherThrows: CatcherThrow[]
  scorerNotes: ScorerNote[]
}
interface Built { replay: GameReplay; points: WinProbPoint[]; said: (place: NotePlace) => string | null }

const NO_FRAMES: ReplayFrame[] = []
const NOTHING_SAID = () => null
const query = (key: string) => new URLSearchParams(window.location.search).get(key)

const CARD = { border: '1px solid', borderColor: 'outline', borderRadius: 2, overflow: 'hidden', bgcolor: 'background.paper' } as const

export default function AdminReplay() {
  const [league, setLeague] = useState<League | null>(null)
  const [history, setHistory] = useState<History | null>(null)
  const [rows, setRows] = useState<GameRows | null>(null)
  const [gameId, setGameId] = useState(() => query('game') ?? DEMO_GAME)
  // The address's moment belongs to the address's game: another game starts from its first pitch.
  const [moment, setMoment] = useState(() => query('at'))

  useEffect(() => {
    let gone = false
    void Promise.all([fetchWpblSchedule(), fetchWpblAllPlayers(), fetchWpblTeams()])
      .then(([games, players, teams]) => { if (!gone) setLeague({ games, players, teams }) })
    return () => { gone = true }
  }, [])
  useEffect(() => {
    let gone = false
    void Promise.all([fetchWpblGamePlays(gameId), fetchWpblGameLines(gameId), fetchWpblGameTracking(gameId), fetchWpblGameBalls(gameId),
      fetchWpblGameFielding(gameId), fetchWpblGameBetween(gameId), fetchWpblCatcherThrows(), fetchWpblGameScorerNotes(gameId), fetchWpblGameReplay(gameId)])
      .then(([plays, lines, tracking, balls, records, between, catcherThrows, scorerNotes, stored]) => {
        if (!gone) setRows({ id: gameId, stored, plays, batting: lines.batting, pitching: lines.pitching, tracking, balls, records, between, catcherThrows, scorerNotes })
      })
    return () => { gone = true }
  }, [gameId])

  const finals = useMemo(() => (league?.games ?? []).filter(g => g.status === 'final')
    .sort((a, b) => b.game_date.localeCompare(a.game_date) || a.id.localeCompare(b.id)), [league])
  const game = finals.find(g => g.id === gameId) ?? null
  const stored = useMemo(() => {
    const winProb = game && rows?.id === game.id && rows.stored
      ? storedWinProb(rows.stored, rows.plays as unknown as WpblRunValuePlay[], game) : null
    return winProb && rows?.stored ? { winProb, notes: rows.stored.notes, said: rows.stored.said } : null
  }, [game, rows])
  const needsHistory = game != null && rows?.id === game.id && !stored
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
    if (!league || !game || rows?.id !== game.id || (!stored && !worked)) return null
    const plays = rows.plays as unknown as WpblRunValuePlay[]
    const winProb = stored?.winProb ?? gameWinProb(worked!.model, plays, game)
    const heights = new Map(league.players.map(p => [p.id, p.height_in ?? null]))
    return {
      points: winProb.points,
      said: stored ? p => stored.said[placeKey(p)] ?? null : worked!.said,
      replay: buildGameReplay({
        game, plays, winProb, tracking: rows.tracking, balls: rows.balls, records: rows.records, catcherThrows: rows.catcherThrows, scorerNotes: rows.scorerNotes, notes: stored?.notes ?? worked!.notes.get(game.id) ?? [],
        heightOf: id => heights.get(id) ?? null,
        timeline: buildWpblTimeline({ game, plays: rows.plays, players: league.players, battingLines: rows.batting, pitchingLines: rows.pitching, between: rows.between }),
      }),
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
        : <Screen key={built ? gameId : 'loading'} gameId={gameId} game={game} built={built} league={league} moment={moment} />}
    </Box>
  )
}

/** One game's replay. With nothing built yet it is the same screen with nobody on it. */
function Screen({ gameId, game, built, league, moment }: { gameId: string; game: WpblGame | null; built: Built | null; league: League | null; moment: string | null }) {
  const dark = useDark()
  const still = useReducedMotion()
  const narrow = usePhoneLayout(), short = useMediaQuery(SHORT_TOUCH)
  const phone = narrow || short
  const [top, setTop] = useState(true)
  const replay = built?.replay ?? null
  const frames = replay?.frames ?? NO_FRAMES
  const stops = useMemo(() => (replay ? topNoteStops(replay) : []), [replay])
  // What the reader is watching arrive is what is worth waiting for: every note with All notes on.
  const waits = useMemo(() => new Set(top ? stops : (replay?.notes ?? []).filter(n => n.until == null || n.until > n.from).map(n => n.from)), [replay, stops, top])
  const start = useMemo(() => frameAtMoment(frames, moment), [frames, moment])
  const timed = usePlayer(frames, waits, start, still)
  const broadcast = BROADCASTS[gameId] ?? null
  const [video, setVideo] = useState(() => broadcast != null && query('video') === '1')
  const live = useBroadcast(frames, broadcast, video && built != null, start, still)
  const player = video && !live.failed ? live : timed
  const onVideo = (on: boolean) => {
    // Whichever takes over starts from the frame on screen.
    player.pause()
    ;(on ? live : timed).jump(player.frame)
    setVideo(on)
  }
  const { frame: at, settled, thrown, rate, pause } = player
  useAddress(game?.id ?? null, frames, at, video)

  const frame = frames[at] ?? null
  // While a play is still moving, everything it changes is a frame behind it.
  const shownAt = settled ? at : Math.max(0, at - 1)
  const shown = settled || at > 0 ? frames[shownAt] ?? null : null
  // The last row finished. Not "the rows before this one": a steal in mid at-bat is an earlier row than
  // the pitches thrown before it.
  const upTo = useMemo(() => {
    for (let i = shown ? shownAt : -1; i >= 0; i--) if (frames[i].source?.done) return frames[i].source!.row
    return -1
  }, [frames, shown, shownAt])
  const points = useMemo(() => (built?.points ?? []).filter(p => p.play.sequence <= upTo), [built, upTo])

  const heights = useMemo(() => new Map((league?.players ?? []).map(p => [p.id, p.height_in ?? null])), [league])
  const teams = useMemo(() => new Map((league?.teams ?? []).map(t => [t.id, t])), [league])
  const teamOf = (id: string | undefined): WpblTeam => (id ? teams.get(id) : undefined) ?? { ...(WPBL_TEAMS[id ?? ''] ?? { id: '', city: '', name: '', abbr: '' }) } as WpblTeam
  const away = teamOf(game?.away_team_id), home = teamOf(game?.home_team_id)
  const batting = frame?.half === 'bottom' ? home.id : away.id
  const fielding = frame?.half === 'bottom' ? away.id : home.id

  const before = frame && !settled ? linesBefore(frames, at) : null
  const pitches = frame ? pitchesSoFar(frames, at).filter(p => settled || thrown || p.index !== at) : []
  const players = replay?.players ?? {}
  const over = settled && frames.length > 0 && at === frames.length - 1
  const homeWin = shown?.homeWin ?? null
  const leader = homeWin == null ? null : homeWin >= 0.5 ? home : away
  const onOpen = useCallback(() => pause(), [pause])

  const column = { display: { xs: 'contents', md: 'flex' }, flexDirection: 'column', gap: 1.5 } as const
  const picture = (
    <Box key="picture" sx={{ ...CARD, order: 0, position: 'relative', aspectRatio: '16 / 9', bgcolor: '#000' }}>
      <Box ref={live.box} sx={{ position: 'absolute', inset: 0, '& iframe': { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 } }} />
      {live.failed && broadcast && (
        <Box sx={{ position: 'absolute', inset: 0, bgcolor: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
          <Typography sx={{ color: '#fff', fontSize: TYPE_SCALE.body, fontWeight: 700 }}>Not playable here</Typography>
          <Box component="a" href={`https://www.youtube.com/watch?v=${broadcast.videoId}`} target="_blank" rel="noopener noreferrer"
            sx={{ color: '#fff', fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>Watch on YouTube ↗</Box>
        </Box>
      )}
    </Box>
  )
  const drawn = { frame, prev: frames[at - 1] ?? null, settled, speed: rate, players, batting, fielding }
  const field = (
    <Box key="field" sx={{ ...CARD, order: 1 }}>
      <ReplayField {...drawn} />
      <Event frame={shown} live={!player.playing} />
    </Box>
  )
  const atBat = (
    <Box key="atBat" sx={{ ...CARD, order: 2 }}>
      <ReplayAtBat frame={frame} shown={shown} pitches={pitches} players={players} heightIn={(frame?.batter && heights.get(frame.batter)) || null}
        batting={before ? before.batting : frame?.batting ?? null} pitching={before ? before.pitching : frame?.pitching ?? null}
        battingTeam={batting} fieldingTeam={fielding} />
    </Box>
  )
  const notes = (
    <Box key="notes" sx={{ ...CARD, order: 3, minHeight: '12rem' }}>
      <ReplayNotes replay={shown ? replay : null} gameId={game?.id ?? ''} at={shownAt} top={top} onTop={setTop} onOpen={onOpen}
        games={league?.games ?? []} teams={league?.teams ?? []} said={built?.said ?? NOTHING_SAID} />
    </Box>
  )
  const odds = (
    <Box key="odds" sx={{ order: 4, bgcolor: 'background.paper', borderRadius: 2 }}>
      {game && points.length >= 2
        ? (
          <WinProbChart
            points={points.map(p => ({ before: p.before, after: p.after, inning: p.play.inning }))}
            away={{ abbr: away.abbr, fill: wpblAccent(away.id, dark) }}
            home={{ abbr: home.abbr, fill: wpblAccent(home.id, dark) }}
            info={WIN_PROB_INFO} accent="var(--wpbl-accent-fg)"
            now={leader && homeWin != null ? { text: `${leader.abbr} ${fmtWinPct(Math.max(homeWin, 1 - homeWin))}`, color: 'var(--wpbl-accent-fg)' } : null}
            readout={i => scrubReadout(points[Math.min(i ?? points.length - 1, points.length - 1)], game, teams)}
          />
        )
        : <WinProbFrame away={away.abbr} home={home.abbr} info={WIN_PROB_INFO} />}
    </Box>
  )

  if (phone) {
    const noteList = (
      <ReplayNotes replay={shown ? replay : null} gameId={game?.id ?? ''} at={shownAt} top={top} onTop={setTop} onOpen={onOpen}
        games={league?.games ?? []} teams={league?.teams ?? []} said={built?.said ?? NOTHING_SAID} />
    )
    return (
      <ReplayPhone
        player={player} frames={frames} stops={stops} frame={frame} shown={shown} shownAt={shownAt} over={over} away={away} home={home}
        batting={batting} fielding={fielding} players={players} heightIn={(frame?.batter && heights.get(frame.batter)) || null} pitches={pitches}
        battingLine={before ? before.batting : frame?.batting ?? null} pitchingLine={before ? before.pitching : frame?.pitching ?? null}
        scored={shown && shownAt > 0 ? shown.away + shown.home - frames[shownAt - 1].away - frames[shownAt - 1].home : 0}
        landed={replay && shown && settled ? notesAt(replay, shownAt, true).filter(n => n.from === shownAt).map(n => n.note) : []}
        video={broadcast ? video : null} onVideo={onVideo} picture={picture}
        field={size => <ReplayField {...drawn} phone={size} />}
        words={(size, live) => <Event frame={shown} live={live && !player.playing} compact={size} last={shown && !shown.words ? lastPlay(frames, shownAt) : null} />}
        notes={noteList} odds={odds}
      />
    )
  }
  return (
    <>
      <Box sx={{ ...CARD, px: 1.5, py: 0.75, mb: 1.5 }}>
        <ReplayScore frames={shown ? frames : NO_FRAMES} at={shownAt} away={away} home={home} over={over} />
      </Box>
      <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
        {/* Two columns on a desktop; on a phone their boxes dissolve into one, in `order`. With the
            broadcast on, the notes go under it, where both are on screen at once. */}
        <Box sx={column}>{video ? <>{picture}{notes}{odds}</> : <>{field}{odds}</>}</Box>
        <Box sx={column}>{video ? <>{field}{atBat}</> : <>{atBat}{notes}</>}</Box>
      </Box>
      <Box sx={{ height: 12 }} />
      <ReplayControls player={player} frames={frames} stops={stops} video={broadcast ? video : null} onVideo={onVideo} />
    </>
  )
}

/** What just happened, in the public play-by-play's words: the play, then the runners. Room for both is
 *  always held. A pitch that ended nothing is its call. Under it, that a runner was going on the pitch, and
 *  the radar's time on a catcher's throw. Last, RetroWPBL's remark on it: their words, unedited, and their
 *  name on every one. */
/** The play before an at-bat still going on. */
const lastPlay = (frames: readonly ReplayFrame[], at: number) => {
  for (let i = at - 1; i >= 0; i--) if (frames[i].words) return playText(frames[i])
  return null
}
const playText = (f: ReplayFrame | null | undefined) => (f?.words ? [f.words.who, f.words.what].filter(Boolean).join(' ') : f?.description)

function Event({ frame, live, compact, last }: {
  frame: ReplayFrame | null
  live: boolean
  /** On a phone, in a box of its own height; `brief` leaves the quote out, for a note under it. */
  compact?: 'whole' | 'brief'
  /** The play before, under a pitch that has little to say. */
  last?: string | null
}) {
  const w = frame?.words
  const { units } = useUnits()
  const play = playText(frame)
  const pitch = compact && !w && frame?.pitch
  const detail = [pitch && [pitch.type, pitch.speed != null && `${fmtSpeed(pitch.speed, units)} ${speedUnit(units)}`].filter(Boolean).join(' '), w?.detail, frame?.going && 'Runner going', frame?.pop != null && `Pop time ${frame.pop.toFixed(2)} s`].filter(Boolean).join(' · ')
  return (
    <Box aria-live={live ? 'polite' : 'off'} sx={compact ? { px: 1.25, py: 0.6 } : { px: 1.5, py: 1, bgcolor: 'action.hover', minHeight: { xs: '8.6rem', md: '6.6rem' } }}>
      <Typography data-play sx={{ fontSize: compact === 'brief' ? TYPE_SCALE.body : TYPE_SCALE.title, fontWeight: 700, lineHeight: 1.35 }}>{play || (frame?.gap ? 'No data' : '')}</Typography>
      {detail && <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.4 }}>{detail}</Typography>}
      {last && compact === 'whole' && (
        <Typography data-last-play sx={{ mt: 0.5, fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.35 }}>
          <Box component="span" sx={{ fontWeight: 800 }}>Last play</Box> {last}
        </Typography>
      )}
      {frame?.scorer && compact !== 'brief' && (
        <Box component="figure" sx={{ m: 0, mt: 0.5, fontSize: TYPE_SCALE.meta, lineHeight: 1.4 }}>
          <Box component="blockquote" sx={{ m: 0 }}>
            {frame.scorer.map((line, i, all) => (
              <Box key={i} component="p" sx={{ m: 0 }}>{i === 0 && '“'}{line}{i === all.length - 1 && '”'}</Box>
            ))}
          </Box>
          <Box component="figcaption" sx={{ color: 'text.secondary' }}>
            <Box component="a" href="https://github.com/exu6jh/RetroWPBL" target="_blank" rel="noopener noreferrer"
              sx={{ color: 'inherit', textDecoration: 'underline' }}>RetroWPBL</Box>
          </Box>
        </Box>
      )}
    </Box>
  )
}

/** Keeps the game and the moment in the address, so it can be sent. Written once things hold still for
 *  a moment: Safari refuses more than 100 rewrites in 30 seconds, which a drag along the bar passes. */
function useAddress(gameId: string | null, frames: readonly ReplayFrame[], at: number, video: boolean) {
  useEffect(() => {
    if (!gameId || frames.length === 0) return
    const tab = query('tab'), path = window.location.pathname
    const write = () => {
      const url = new URL(window.location.href)
      url.searchParams.set('game', gameId)
      url.searchParams.set('at', momentOf(frames, at))
      if (video) url.searchParams.set('video', '1')
      else url.searchParams.delete('video')
      window.history.replaceState(window.history.state, '', url)
    }
    const t = setTimeout(write, 250)
    // Back out of full screen lands on the entry it was opened from, whose moment is an old one. Back to
    // anywhere else is not this page's address to write.
    const onPop = () => { if (window.location.pathname === path && query('tab') === tab) write() }
    window.addEventListener('popstate', onPop)
    return () => { clearTimeout(t); window.removeEventListener('popstate', onPop) }
  }, [gameId, frames, at, video])
}
