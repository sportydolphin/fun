import type { LeagueGame } from '../../league/types'
import type { BattedBall, FieldFrame, FieldTimeline } from '../../league/liveField'
import { plateAppearanceLines } from '../../league/inningLines'
import { noteOrder, type LiveNote } from '../../league/liveNotes'
import { WPBL_LEAGUE } from '../league'
import type { WpblGamePitch, WpblRunValuePlay } from '../types'
import { strikeZone } from '../zoneGeometry'
import { ballPath, type BallPath } from './ballPath'
import { errorFielders } from './fielding'
import { pitchesByPlay } from './pitchLinks'
import type { SprayZone } from './spray'
import { fieldPlay, throwTo, type FieldPlay } from './fieldMotion'
import { parsePlay, type PlayContext } from './playByPlay'
import { fieldedZone, playFielding, sentenceFielding, type PlayRecord } from './playFielding'
import { isHeld } from './replayPlayer'
import { stealThrows, type CatcherThrow } from './trackedFielding'
import type { GameWinProb } from './winProbability'

/**
 * A finished game to watch again: the live field's timeline with everything else a screen shows laid
 * on the frame it became known.
 *
 * NOTHING ON A FRAME MAY COME FROM A LATER ONE. That is the whole contract, and it is why the batting
 * and pitching lines are added up here from the log instead of read from the box score, which holds one
 * total for the whole game (the dev replay shows those, and says so). The tests build each game from
 * the first part of its log and check it is the start of the finished one.
 *
 * NO EARNED RUNS. Who is charged with an inherited runner, and which runs an error made unearned, are
 * the scorer's rulings after the fact; the pitcher's line stops at what a scoreboard counts.
 */

/** A ball in play as the radar followed it. */
export interface ReplayBall {
  play_sequence: number
  /** Degrees from straightaway center, negative toward third base. */
  spray: number | null
  /** Feet to where it came down: a grounder's is its first bounce. */
  distance: number | null
  hang: number | null
  launch: number | null
  exit: number | null
}

export interface ReplayBatting { pa: number; ab: number; h: number; doubles: number; triples: number; hr: number; rbi: number; bb: number; so: number; hbp: number }
export interface ReplayPitching { outs: number; h: number; hr: number; bb: number; so: number; hbp: number; pitches: number }

export interface ReplayFrame extends FieldFrame {
  /** The batter's and pitcher's game so far, this frame included. */
  batting: ReplayBatting
  pitching: ReplayPitching
  hits: { away: number; home: number }
  errors: { away: number; home: number }
  /** The home team's chance to win; null when the season's model could not price it. */
  homeWin: number | null
  /** Where the scorer says a ball in play went. */
  hitTo: SprayZone | null
  /** A ball in play's way across the field, from the radar and the scorer together. */
  path: BallPath | null
  /** The fielders, the throws and the outs on the frame a play is complete on. */
  play: FieldPlay | null
  /** The play as a sentence, in the public play-by-play's words; null in mid at-bat. */
  words: ReplayWords | null
  /** When the radar saw this pitch. */
  at: string | null
  /** RetroWPBL's remarks on what this frame shows, word for word: a line for each of theirs. */
  scorer: string[] | null
  /** The catcher's throw on a steal of second, glove to glove in seconds, as the radar timed it. */
  pop: number | null
}

/** One of RetroWPBL's remarks (`wpbl_play_details.scorer_notes`): on a row of the log, or on what came before
 *  one, with `after` of its batter's pitches thrown. */
export type ScorerNote = { text: string } & ({ row: number } | { before: number; after: number })

export interface ReplayWords { who: string | null; what: string; detail: string | null }

/** A note and the frames it is up for. */
export interface ReplayNote {
  note: LiveNote
  from: number
  /** The frame a later note of its group replaces it on; null when it stands to the end. */
  until: number | null
}

export interface GameReplay extends Omit<FieldTimeline, 'frames'> {
  frames: ReplayFrame[]
  /** Every note, in the order a reader could learn them; `note.feed` marks the ones fans see. */
  notes: ReplayNote[]
}

export interface GameReplayInput {
  /** `buildWpblTimeline` of the game. */
  timeline: FieldTimeline
  game: LeagueGame
  /** The game's rows, corrections applied. */
  plays: readonly WpblRunValuePlay[]
  /** `fetchWpblGameTracking`, each pitch with its link. */
  tracking: readonly WpblGamePitch[]
  balls: readonly ReplayBall[]
  /** RetroWPBL's row for each plate appearance (`fetchWpblGameFielding`). */
  records: readonly PlayRecord[]
  /** Every throw the radar timed from the plate (`fetchWpblCatcherThrows`); other games' are ignored. */
  catcherThrows?: readonly CatcherThrow[]
  /** The game's remarks (`fetchWpblGameScorerNotes`). */
  scorerNotes?: readonly ScorerNote[]
  heightOf: (playerId: string) => number | null
  winProb: GameWinProb | null
  notes: readonly LiveNote[]
}

const NO_BATTING: ReplayBatting = { pa: 0, ab: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0, hbp: 0 }
const NO_PITCHING: ReplayPitching = { outs: 0, h: 0, hr: 0, bb: 0, so: 0, hbp: 0, pitches: 0 }

/** The timeline with the radar's pitch locations and batted balls on its frames. */
export function withTracking(
  t: FieldTimeline, tracking: readonly WpblGamePitch[], balls: readonly ReplayBall[], heightOf: (playerId: string) => number | null,
): { timeline: FieldTimeline; at: (string | null)[] } {
  const pitches = pitchesByPlay(tracking)
  const ballOf = new Map(balls.map(b => [b.play_sequence, b]))
  const at: (string | null)[] = []
  const frames = t.frames.map(f => {
    const s = f.source
    const p = s?.pitch != null ? pitches.get(s.row)?.find(x => x.index === s.pitch) : undefined
    at.push(p?.at ?? null)
    if (!f.pitch) return f
    const zone = strikeZone(f.batter ? heightOf(f.batter) : null)
    const pitch = !p ? f.pitch
      : { ...f.pitch, type: p.type, speed: p.speed, px: p.side, pz: p.height, zoneTop: zone.top, zoneBottom: zone.bottom }
    const b = s?.done && f.pitch.call === 'in_play' ? ballOf.get(s.row) : undefined
    return { ...f, pitch, ball: b ? landing(b) : null }
  })
  return {
    timeline: {
      ...t, frames,
      capabilities: {
        ...t.capabilities,
        pitchLocation: frames.some(f => f.pitch?.px != null),
        battedBall: frames.some(f => f.ball != null),
      },
    },
    at,
  }
}

/** Feet from home plate; null without a direction, since a distance alone is a circle. */
function landing(b: ReplayBall): BattedBall | null {
  if (b.spray == null || b.distance == null) return null
  const rad = b.spray * Math.PI / 180
  return {
    x: b.distance * Math.sin(rad), y: b.distance * Math.cos(rad), trajectory: null,
    launchSpeed: b.exit, launchAngle: b.launch, distance: b.distance, hang: b.hang,
  }
}

export function buildGameReplay(input: GameReplayInput): GameReplay {
  const { game } = input
  const { timeline, at } = withTracking(input.timeline, input.tracking, input.balls, input.heightOf)
  const rowOf = new Map(input.plays.map(p => [p.sequence, p]))
  const lineOf = new Map(plateAppearanceLines(WPBL_LEAGUE, [...input.plays], [game]).map(l => [l.sequence, l]))
  const ballOf = new Map(input.balls.map(b => [b.play_sequence, b]))
  const recordOf = new Map(input.records.map(r => [r.play_sequence, r]))
  const chance = new Map(input.winProb?.points.map(p => [p.play.sequence, p]))

  const pops = popFrames(input, timeline.frames)

  const remarks = scorerFrames(input.scorerNotes ?? [], timeline.frames)
  const batting = new Map<string, ReplayBatting>()
  const pitching = new Map<string, ReplayPitching>()
  let hits = { away: 0, home: 0 }
  let errors = { away: 0, home: 0 }
  let homeWin: number | null = null
  /** Rows counted so far: several changes at one stoppage share a frame, the last one's. */
  let counted = -1
  const sequences = [...rowOf.keys()].sort((a, b) => a - b)

  const frames = timeline.frames.map((f, i): ReplayFrame => {
    const prev = timeline.frames[i - 1]
    const outsBefore = prev && prev.inning === f.inning && prev.half === f.half ? prev.outs : 0
    if (f.pitcher) {
      const p = pitching.get(f.pitcher) ?? NO_PITCHING
      pitching.set(f.pitcher, { ...p, outs: p.outs + f.outs - outsBefore, pitches: p.pitches + (f.pitch ? 1 : 0) })
    }
    const row = f.source ? rowOf.get(f.source.row) : undefined
    if (f.source?.done) {
      for (const seq of sequences) {
        if (seq <= counted || seq > f.source.row) continue
        const r = rowOf.get(seq)!
        const charged = errorFielders(r.narrative ?? '').length
        if (charged) errors = r.half === 'top' ? { ...errors, home: errors.home + charged } : { ...errors, away: errors.away + charged }
      }
      counted = f.source.row
      const l = lineOf.get(f.source.row)
      if (l) {
        if (l.h) hits = f.half === 'top' ? { ...hits, away: hits.away + 1 } : { ...hits, home: hits.home + 1 }
        if (l.batter_id) {
          const b = batting.get(l.batter_id) ?? NO_BATTING
          const noAtBat = l.bb || l.hbp || (l.sf ?? 0) || (l.sh ?? 0) || (l.ci ?? 0)
          batting.set(l.batter_id, {
            pa: b.pa + 1, ab: b.ab + (noAtBat ? 0 : 1), h: b.h + l.h, doubles: b.doubles + l.doubles, triples: b.triples + l.triples,
            hr: b.hr + l.hr, rbi: b.rbi + l.rbi, bb: b.bb + l.bb, so: b.so + l.so, hbp: b.hbp + l.hbp,
          })
        }
        if (l.pitcher_id) {
          const p = pitching.get(l.pitcher_id) ?? NO_PITCHING
          pitching.set(l.pitcher_id, { ...p, h: p.h + l.h, hr: p.hr + l.hr, bb: p.bb + l.bb, so: p.so + l.so, hbp: p.hbp + l.hbp })
        }
      }
    }
    const point = f.source ? chance.get(f.source.row) : undefined
    // Mid at-bat the odds stay where the last play left them. The row's own `before` is not that: a
    // steal between its pitches is a row ahead of it, so it already counts a steal still to come.
    if (point && (f.source!.done || homeWin == null)) homeWin = f.source!.done ? point.after : point.before
    const inPlay = f.source?.done && f.pitch?.call === 'in_play'
    const record = f.source?.done ? recordOf.get(f.source.row) : undefined
    const fielding = f.source?.done && row ? playFielding(row, f.moves, record) : null
    const hitTo = inPlay && fielding ? fieldedZone(row?.narrative, fielding) : null
    const path = inPlay ? ballPath(ballOf.get(f.source!.row), hitTo, row?.narrative, fielding?.conflict ? null : record) : null
    // Known only now: the feed never says a play ended the game.
    const walkOff = timeline.final && i === timeline.frames.length - 1 && f.half === 'bottom' && f.home > f.away
    const read = fielding && fieldPlay(fielding, path, f.moves)
    // A throw the words leave out: over to a base, or the catcher's on a steal that beat it.
    const over = f.thrown ?? (pops.has(i) ? { base: 2, by: 'C' } as const : null)
    return {
      ...f, hits, errors, homeWin, at: at[i], pop: pops.get(i) ?? null, scorer: remarks.get(i) ?? null,
      batting: (f.batter && batting.get(f.batter)) || NO_BATTING,
      pitching: (f.pitcher && pitching.get(f.pitcher)) || NO_PITCHING,
      hitTo, path, play: over && !read?.legs.length && !fielding?.conflict ? throwTo(over.by, over.base, read) : read,
      words: fielding && row && !isHeld(f) ? replayWords(row, walkOff, sentenceFielding(fielding, record)) : null,
    }
  })

  return { ...timeline, frames, notes: placeNotes(input.notes, frames) }
}

/** A remark's lines. The scorers' files break one at 94 characters, in mid-sentence or between two: a line
 *  that starts in lower case can only be the rest of the one above. */
const scorerLines = (text: string): string[] => text.replace(/\n(?=[a-z])/g, ' ').split('\n')

/**
 * The frame each remark goes up on: the end of its play, since most of them say how it came out. One on a
 * substitution or a stoppage goes up with the next pitch, once whatever it is about has happened.
 */
export function scorerFrames(notes: readonly ScorerNote[], frames: readonly FieldFrame[]): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const n of notes) {
    let thrown = 0
    const i = 'row' in n
      ? frames.findIndex(f => f.source?.done === true && f.source.row === n.row)
      : frames.findIndex(f => {
        if (f.source?.done && f.source.row === n.before) return true
        if (f.atBat !== n.before) return false
        if (f.pitch) thrown++
        return thrown > n.after
      })
    if (i >= 0) out.set(i, [...(out.get(i) ?? []), ...scorerLines(n.text)])
  }
  return out
}

const TO_SECOND = /\bstole second\b|\bout at second\b[^;]*\bcaught stealing\b/i

/**
 * The frame each timed throw to second belongs on: the steal that came on the pitch it followed. The radar
 * and RetroWPBL's pitch string each say which pitch that was, and a throw they place apart is left out.
 */
export function popFrames(
  { game, plays, catcherThrows = [] }: Pick<GameReplayInput, 'game' | 'plays' | 'catcherThrows'>, frames: readonly FieldFrame[],
): Map<number, number> {
  const out = new Map<number, number>()
  const rowOf = new Map(plays.map(p => [p.sequence, p]))
  for (const t of stealThrows(catcherThrows.filter(x => x.game_id === game.id), plays)) {
    let thrown = 0
    const i = frames.findIndex(f => {
      if (f.atBat !== t.play_sequence) return false
      if (f.pitch) thrown++
      return f.source?.done === true && thrown === t.pitch_index && TO_SECOND.test(rowOf.get(f.source.row)?.narrative ?? '')
    })
    if (i >= 0) out.set(i, t.pop!)
  }
  return out
}

/** Without "unearned", which the scorer rules on after the inning. */
function replayWords(row: WpblRunValuePlay, walkOff: boolean, fielding: PlayContext['fielding']): ReplayWords {
  const { who, what, detail } = parsePlay((row.narrative ?? '').replace(/, unearned\b/g, ''), row.batter_name ?? null, undefined, { walkOff, fielding })
  return { who, what, detail }
}

/** Each note on the frame it could first be known, and off the one its successor arrives on. */
function placeNotes(notes: readonly LiveNote[], frames: readonly ReplayFrame[]): ReplayNote[] {
  const last = frames.length - 1
  const frameFor = (n: LiveNote): number => {
    if (n.shows === 'final') return last
    const seq = n.sequence ?? -1
    const i = n.shows === 'before'
      ? frames.findIndex(f => f.atBat === seq)
      : frames.findIndex(f => f.source?.done === true && f.source.row >= seq)
    return i < 0 ? last : i
  }
  const placed = [...notes].sort(noteOrder).map((note): ReplayNote => ({ note, from: frameFor(note), until: null }))
  const current = new Map<string, ReplayNote>()
  for (const p of placed) {
    const before = current.get(p.note.group)
    if (before) before.until = p.from
    current.set(p.note.group, p)
  }
  return placed
}

/** The notes up at a frame, newest first. One replaced on the frame it arrived on never shows. */
export function notesAt(r: Pick<GameReplay, 'notes'>, frame: number, feedOnly: boolean): ReplayNote[] {
  return r.notes.filter(n => (!feedOnly || n.note.feed) && n.from <= frame && (n.until == null || n.until > frame)).reverse()
}

/** The line score at a frame: a half not yet reached is null. */
export function lineScoreAt(frames: readonly FieldFrame[], frame: number): { inning: number; away: number | null; home: number | null }[] {
  const out: { inning: number; away: number | null; home: number | null }[] = []
  let away = 0, home = 0
  for (const f of frames.slice(0, frame + 1)) {
    let inn = out[out.length - 1]
    if (!inn || inn.inning !== f.inning) out.push(inn = { inning: f.inning, away: null, home: null })
    if (f.half === 'top') inn.away = (inn.away ?? 0) + f.away - away
    else inn.home = (inn.home ?? 0) + f.home - home
    away = f.away; home = f.home
  }
  return out
}
