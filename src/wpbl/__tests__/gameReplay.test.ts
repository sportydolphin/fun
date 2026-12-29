import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// The pitch links are not in the archive, so they are made the way the job makes them.
import { planLinks } from '../../../scripts/link-wpbl-pitches.mjs'
import { checkTimeline } from '../../league/liveField'
import type { LiveNote } from '../../league/liveNotes'
import { BROADCASTS, frameAtSecond, frameClocks } from '../derive/broadcastSync'
import { buildGameReplay, lineScoreAt, notesAt, scorerFrames, type GameReplay, type ReplayBall, type ScorerNote } from '../derive/gameReplay'
import { clipFor, clipsOf, videoMarks } from '../derive/playClips'
import { fielderAt, outAt, throwsAt, SPOTS } from '../derive/fieldMotion'
import { playFielding, sentencesByPlay, type PlayRecord } from '../derive/playFielding'
import { parsePlay } from '../derive/playByPlay'
import { bagAt, isHeld, pitchesSoFar, playClock } from '../derive/replayPlayer'
import { wpblLiveNotes } from '../derive/liveNotes'
import { gameWinProb, winProbModel } from '../derive/winProbability'
import type { CatcherThrow } from '../derive/trackedFielding'
import { buildWpblTimeline, type BetweenPitches } from '../liveField'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import type { WpblBattingLine, WpblGame, WpblGamePitch, WpblGamePlay, WpblPitchingLine, WpblPlayer, WpblRunValuePlay } from '../types'

// Every 2026 final, from the frozen season files in archive/ (in git, so no .env).
const DIR = join(__dirname, '..', '..', '..', 'archive')
const read = <T,>(f: string): T => JSON.parse(readFileSync(join(DIR, f), 'utf8'))
const games = read<WpblGame[]>('wpbl-2026/wpbl_games.json')
const finals = games.filter(g => g.status === 'final')
const plays = applyPlayCorrections(read<WpblGamePlay[]>('wpbl-2026/wpbl_game_plays.json'),
  read<WpblPlayCorrection[]>('wpbl-2026/wpbl_play_corrections.json'))
const batting = read<WpblBattingLine[]>('wpbl-2026/wpbl_batting_lines.json')
const pitching = read<WpblPitchingLine[]>('wpbl-2026/wpbl_pitching_lines.json')
const players = read<WpblPlayer[]>('wpbl/wpbl_players.json')
const teams = read<{ id: string; city: string | null; name: string }[]>('wpbl/wpbl_teams.json')
type Raw = Record<string, string | number | null> & { filled_keys?: string[] }
type TrackRow = { activity_id: string; game_id: string; play_id: string; kind: string; sequence: number; occurred_at: string; release_speed: number | null; pitch_type: string | null; plate_location_height: number | null; raw: Raw }
const tracked = read<TrackRow[]>('wpbl-2026/wpbl_pitch_tracking.json').filter(t => t.kind === 'pitch')
type HitRow = { provider_event_id: string; spray_angle_deg: number | null; projected_distance: number | null; hang_time_seconds: number | null; launch_angle_deg: number | null; exit_velocity_mph: number | null }
const hits = new Map(read<HitRow[]>('wpbl-2026/wpbl_batted_balls.json').map(h => [h.provider_event_id, h]))

const byFeedId = new Map(players.flatMap(p => [p.api_id, ...(p.api_ids ?? [])].filter(Boolean).map(id => [id as string, p.id])))
const heights = new Map(players.map(p => [p.id, p.height_in ?? null]))
const model = winProbModel(plays as unknown as WpblRunValuePlay[], games)
const allNotes = wpblLiveNotes({ games, plays, lines: [...batting, ...pitching], players, teams })
const rowsOf = (g: WpblGame) => plays.filter(p => p.game_id === g.id).sort((a, b) => a.sequence - b.sequence)

function radar(g: WpblGame): { tracking: WpblGamePitch[]; balls: ReplayBall[] } {
  const mine = tracked.filter(t => t.game_id === g.id)
  const { links } = planLinks({
    rows: mine.map(t => ({
      activity_id: t.activity_id, sequence: t.sequence, occurred_at: t.occurred_at,
      exit_speed: t.raw.exit_speed ?? null, distance: t.raw.distance ?? null, decision: t.raw.strike_zone_decision ?? null,
      own_batter: t.raw.filled_keys?.includes('batter_id') ? null : t.raw.batter_id, inning: t.raw.inning, half: t.raw.half,
    })),
    plays: rowsOf(g), playerOf: (id: string) => byFeedId.get(id) ?? null,
  }) as { links: { activity_id: string; play_sequence: number; pitch_index: number; code: string; match: 'exact' }[] }
  const linkOf = new Map(links.map(l => [l.activity_id, l]))
  const tracking = mine.map((t): WpblGamePitch => ({
    activity_id: t.activity_id, game_id: t.game_id, play_id: t.play_id, kind: t.kind, sequence: t.sequence, occurred_at: t.occurred_at,
    release_speed: t.release_speed, spin_rate_rpm: null, pitch_type: t.pitch_type, pitcher_name: null, batter_name: null,
    exit_speed: null, launch_angle: null, distance: null,
    side: t.raw.plate_location_side as number | null, height: t.plate_location_height, link: linkOf.get(t.activity_id) ?? null,
  }))
  const balls = tracking.flatMap((t): ReplayBall[] => {
    const h = t.link?.code === 'P' ? hits.get(t.play_id!) : undefined
    return h ? [{
      play_sequence: t.link!.play_sequence, spray: h.spray_angle_deg, distance: h.projected_distance,
      hang: h.hang_time_seconds, launch: h.launch_angle_deg, exit: h.exit_velocity_mph,
    }] : []
  })
  return { tracking, balls }
}

const details = read<(PlayRecord & { game_id: string; sequence: number; batted_ball: PlayRecord['type']; between_pitches: BetweenPitches | null; scorer_notes: ScorerNote[] | null })[]>('wpbl-2026/wpbl_play_details.json')
const recordsOf = (g: WpblGame): PlayRecord[] => details.filter(d => d.game_id === g.id)
  .map(d => ({ play_sequence: d.sequence, type: d.batted_ball, bunt: d.bunt, location: d.location, fielding: d.fielding }))

const popOf = new Map(tracked.map(t => [t.activity_id, { pop: Number(t.raw.pop_time_seconds) || null, exchange: Number(t.raw.exchange_time_seconds) || null }]))
const throwsFrom = (tracking: readonly WpblGamePitch[]): CatcherThrow[] => tracking.flatMap(t => {
  const read = popOf.get(t.activity_id)
  return t.link && read?.pop ? [{ game_id: t.game_id, play_sequence: t.link.play_sequence, pitch_index: t.link.pitch_index, ...read }] : []
})
const scorerOf = (g: WpblGame) => details.flatMap(d => (d.game_id === g.id ? d.scorer_notes ?? [] : []))
const betweenOf = (g: WpblGame) => new Map(details.flatMap(d => (d.game_id === g.id && d.between_pitches ? [[d.sequence, d.between_pitches] as const] : [])))

function replay(g: WpblGame, rows: WpblGamePlay[], notes: LiveNote[]): GameReplay {
  const { tracking, balls } = radar(g)
  return buildGameReplay({
    game: g, plays: rows as unknown as WpblRunValuePlay[], notes, records: recordsOf(g), tracking, balls, catcherThrows: throwsFrom(tracking), scorerNotes: scorerOf(g),
    timeline: buildWpblTimeline({
      game: g, plays: rows, players,
      battingLines: batting.filter(l => l.game_id === g.id), pitchingLines: pitching.filter(l => l.game_id === g.id), between: betweenOf(g),
    }),
    heightOf: id => heights.get(id) ?? null,
    winProb: gameWinProb(model, rows as unknown as WpblRunValuePlay[], g),
  })
}

const built = new Map(finals.map(g => [g.id, replay(g, rowsOf(g), allNotes.get(g.id) ?? [])]))
const named = finals.map(g => [`${g.game_date} ${g.id.slice(0, 8)}`, g] as const)

/**
 * Where the replay and the league's box score differ, and the replay is right: RetroWPBL's reading of
 * three plays, laid on the log as corrections, that the league never put in its box. On Aug 6 a hit by
 * pitch was ball four; on Aug 20 two of the rows the league published empty were singles, and one of
 * them is a hit its team total misses too.
 */
const CORRECTED = [
  '5e8d6ef8 Katherine Murphy h: 2, box 1',
  '5e8d6ef8 Denver Bryant h: 3, box 2',
  'c71418d4 Keira Izumi bb: 1, box 0',
  'c71418d4 Jua Park bb: 4, box 3',
]
const HITS_MISSED: Record<string, number> = { '5e8d6ef8': 1 }

describe('game replay: every final of 2026', () => {
  it.each(named)('%s ends where the game did', (_, g) => {
    const r = built.get(g.id)!
    expect(checkTimeline(r)).toEqual([])
    const last = r.frames[r.frames.length - 1]
    expect([last.away, last.home]).toEqual([g.away_score, g.home_score])
    expect(last.hits).toEqual({ away: g.away_hits! + (HITS_MISSED[g.id.slice(0, 8)] ?? 0), home: g.home_hits })
  })

  it('adds up to the box score', () => {
    const off: string[] = []
    let checked = 0
    for (const g of finals) {
      const { frames } = built.get(g.id)!
      const bat = new Map(frames.filter(f => f.batter && f.source?.done).map(f => [f.batter!, f.batting]))
      const arm = new Map(frames.filter(f => f.pitcher).map(f => [f.pitcher!, f.pitching]))
      const same = (who: string, got: Record<string, number> | undefined, want: Record<string, number>) => {
        checked++
        for (const [k, v] of Object.entries(want)) if ((got?.[k] ?? 0) !== v) off.push(`${g.id.slice(0, 8)} ${who} ${k}: ${got?.[k] ?? 0}, box ${v}`)
      }
      const nameOf = (id: string) => players.find(p => p.id === id)?.name ?? id
      for (const l of batting.filter(x => x.game_id === g.id)) {
        same(nameOf(l.player_id), bat.get(l.player_id) as unknown as Record<string, number>, { ab: l.ab, h: l.h, hr: l.hr, bb: l.bb, so: l.so, rbi: l.rbi })
      }
      for (const l of pitching.filter(x => x.game_id === g.id)) {
        same(nameOf(l.player_id), arm.get(l.player_id) as unknown as Record<string, number>, { outs: l.outs, h: l.h, bb: l.bb, so: l.so })
      }
    }
    expect(checked).toBeGreaterThan(900)
    expect(off.sort()).toEqual([...CORRECTED].sort())
  })

  it('has the radar on nearly every pitch and most balls in play', () => {
    const f = [...built.values()].flatMap(r => r.frames)
    const pitches = f.filter(x => x.pitch)
    expect(pitches.filter(x => x.pitch!.px != null).length / pitches.length).toBeGreaterThan(0.96)
    const inPlay = pitches.filter(x => x.pitch!.call === 'in_play')
    expect(inPlay.filter(x => x.ball).length / inPlay.length).toBeGreaterThan(0.8)
    expect(inPlay.filter(x => x.ball || x.hitTo).length / inPlay.length).toBeGreaterThan(0.97)
    // Nearly every one is drawn, and a hit to the outfield never stops in the infield.
    expect(inPlay.filter(x => x.path).length / inPlay.length).toBeGreaterThan(0.95)
    for (const x of inPlay) {
      if (x.path && /^(L|C|R|RC|LC)F$/.test(x.hitTo ?? '')) expect(Math.hypot(x.path.end.x, x.path.end.y)).toBeGreaterThan(110)
    }
  })
})

/** Game Center's sentences for a final, built the way GameDetailModal builds them. */
const publicFacts = (g: WpblGame, records: PlayRecord[]) => sentencesByPlay(buildWpblTimeline({
  game: g, plays: rowsOf(g), players,
  battingLines: batting.filter(l => l.game_id === g.id), pitchingLines: pitching.filter(l => l.game_id === g.id),
}), rowsOf(g), records)

describe('the public play-by-play of every final', () => {
  /** The runners' line without the scorer's ruling, each runner on their own, since the ruling is also
   *  what splits "Kim and Park scored" in two. */
  const runners = (detail: string | null) => (detail ?? '').split(' · ')
    .filter(c => c && !/^(?:unearned run|(?:both|all \d+) runs unearned|.+'s run unearned)$/.test(c))
    .map(c => c.replace(/, unearned$/, ''))
    .flatMap(c => (/ scored$/.test(c) ? c.replace(/ scored$/, '').split(/, | and /).map(n => `${n} scored`) : [c])).sort()

  it('says what the replay says, but for "unearned" and the walk-off', () => {
    let richer = 0, held = 0, compared = 0
    for (const g of finals) {
      const facts = publicFacts(g, recordsOf(g)), rowOf = new Map(rowsOf(g).map(p => [p.sequence, p]))
      const recordOf = new Map(recordsOf(g).map(r => [r.play_sequence, r]))
      const { frames } = built.get(g.id)!
      frames.forEach((f, i) => {
        if (!f.source!.done || isHeld(f)) return
        const p = rowOf.get(f.source!.row)!
        const plain = parsePlay(p.narrative, p.batter_name)
        const said = parsePlay(p.narrative, p.batter_name, undefined, { fielding: facts.get(p.sequence) })
        if (JSON.stringify(said) !== JSON.stringify(plain)) richer++
        if (recordOf.has(p.sequence) && playFielding(p, f.moves, recordOf.get(p.sequence)).conflict) {
          held++
          expect(said).toEqual(plain)
        }
        // The last frame of a home win is the one play the replay calls a walk-off.
        if (i === frames.length - 1 && f.half === 'bottom' && f.home > f.away) return
        compared++
        expect([said.who, said.what.replace(/, unearned\b/g, '')]).toEqual([f.words!.who, f.words!.what])
        expect(runners(said.detail)).toEqual(runners(f.words!.detail))
      })
    }
    expect({ richer, held }).toEqual({ richer: 1154, held: 31 })
    expect(compared).toBeGreaterThan(3000)
  })

  it('is the league\'s own words for a game RetroWPBL has not scored', () => {
    for (const g of finals) expect(publicFacts(g, []).size).toBe(0)
  })
})

describe('game replay: a frame knows nothing of a later one', () => {
  // The same season model prices both, as Game Center's chart does; what must not leak is the game.
  it.each(named)('%s', (_, g) => {
    const done = built.get(g.id)!
    const rows = rowsOf(g)
    // At a half's end, where the log so far reads the same whatever follows it.
    const ends = rows.filter((p, i) => rows[i + 1] && rows[i + 1].half !== p.half)
    const cut = ends[Math.floor(ends.length / 2)].sequence
    const live = replay({ ...g, status: 'live' }, rows.filter(p => p.sequence <= cut), [])
    const strip = (r: GameReplay) => r.frames.filter(f => f.source!.row < cut)
      .map(({ defense: _d, ...f }) => ({ ...f, pitcher: null }))
    const half = strip(live)
    expect(half.length).toBeGreaterThan(20)
    expect(half).toEqual(strip(done).slice(0, half.length))
  })
})

describe('game replay: the fielding, every final', () => {
  const all = finals.flatMap(g => built.get(g.id)!.frames.map(f => ({ g, f, row: rowsOf(g).find(p => p.sequence === f.source!.row)!, rec: recordsOf(g).find(r => r.play_sequence === f.source!.row) })))
    .filter(x => x.f.source!.done).map(x => ({ ...x, read: playFielding(x.row, x.f.moves, x.rec) }))

  it('draws no throw where the accounts disagree, and says how many that is', () => {
    const tally: Record<string, number> = {}
    for (const { read: r, f } of all) {
      if (!r.conflict) continue
      tally[r.conflict] = (tally[r.conflict] ?? 0) + 1
      expect(f.play?.legs ?? []).toEqual([])
    }
    expect(tally).toEqual({ fielder: 21, runners: 5, chain: 3, order: 2, cover: 1 })
  })

  it('has a throw on most outs in the infield', () => {
    expect(all.filter(x => x.f.play?.legs.some(l => l.taker && l.taker !== l.by)).length).toBeGreaterThan(550)
    expect(all.filter(x => x.f.play?.legs.some(l => !l.taker)).length).toBeGreaterThan(50)
  })

  it('says the throws it draws', () => {
    const SAID: Record<string, string> = { P: 'pitcher', C: 'catcher', '1B': 'first', '2B': 'second', '3B': 'third', SS: 'shortstop', LF: 'left fielder', CF: 'center fielder', RF: 'right fielder' }
    let checked = 0
    for (const { f } of all) {
      const m = f.words?.what.match(/^(?:grounded out|sacrificed|bunted out), (.+)$/)
      if (!m) continue
      checked++
      // A fielder who steps on the bag before throwing carried the ball there, which is no throw.
      const legs = f.play!.legs.filter(l => l.taker && l.taker !== l.by)
      if (legs.length) expect([legs[0].by, ...legs.map(l => l.taker!)].map(p => SAID[p]).join(' to ')).toBe(m[1])
    }
    // The other 32 groundouts are 31 a fielder made alone and one the two accounts disagree on.
    expect(checked).toBe(386)
  })

  it('puts nobody out before the ball is there, and leaves every ball where the last one had it', () => {
    for (const { f } of all) {
      const clock = playClock(f)
      for (const m of f.moves.filter(x => x.out)) expect(outAt(m.runner, f)).toBeLessThanOrEqual(clock.total)
      f.play?.legs.forEach((l, i, legs) => {
        if (i && legs[i - 1].taker === l.by) expect(l.from).toEqual(legs[i - 1].to)
        if (!l.taker) return
        expect(fielderAt(l.taker, f, clock.fielded + (i + 1) * clock.leg)).toEqual(l.to)
      })
      expect(throwsAt(f, 0)).toEqual([])
      // At rest before the play and after it, a fielder is where the drawing says.
      if (f.play?.fielder) expect(fielderAt(f.play.fielder, f, 0)).toEqual(SPOTS[f.play.fielder])
    }
  })

  it('never says a run was unearned or that a game is over before it is', () => {
    for (const [id, r] of built) r.frames.forEach((f, i) => {
      const text = `${f.words?.what} ${f.words?.detail}`
      expect(text).not.toMatch(/unearned|\(\d-\d/)
      if (i < r.frames.length - 1) expect(`${id} ${text}`).not.toMatch(/walk-off|to win the game/)
      expect(f.words == null).toBe(!f.source!.done || isHeld(f))
    })
  })
})

describe('game replay: mid at-bat', () => {
  // A row is a whole plate appearance, so its words and its odds are only true on its last pitch.
  it.each(named)('%s says nothing of how the at-bat ends', (_, g) => {
    const { frames } = built.get(g.id)!
    const results = new Set(rowsOf(g).map(p => (p.narrative ?? '').replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '')))
    frames.forEach((f, i) => {
      if (f.source!.done || i === 0) return
      expect(results.has(f.description)).toBe(false)
      expect(f.homeWin).toBe(frames[i - 1].homeWin)
    })
  })
})

describe('the demo game, Aug 30', () => {
  const g = finals.find(x => x.id.startsWith('42a5249c'))!
  const r = built.get(g.id)!
  const last = r.frames.length - 1

  it('ends on the slam, tracked, with the odds turned over', () => {
    const f = r.frames[last]
    expect([f.result, f.balls, f.strikes]).toEqual(['home_run', 3, 2])
    expect(Math.round(f.ball!.distance!)).toBe(347)
    expect(r.frames[last - 1].homeWin!).toBeLessThan(0.5)
    expect(f.homeWin).toBe(1)
    expect(f.batting.rbi).toBeGreaterThanOrEqual(4)
  })

  it('brings each note in on its play and no sooner', () => {
    const seventh = r.frames.findIndex(f => f.inning === 7 && f.half === 'bottom')
    const texts = (i: number) => notesAt(r, i, true).map(n => n.note.text)
    expect(texts(seventh)[0]).toMatch(/^San Francisco: down 5 after 6 innings/)
    expect(texts(last - 1)).not.toContain('First walk-off in WPBL history')
    expect(texts(last)).toContain('First walk-off in WPBL history')
    expect(notesAt(r, last - 1, false).length).toBeGreaterThan(texts(last - 1).length)
  })

  it('falls on the broadcast where it was watched to', () => {
    const clocks = frameClocks(r.frames, BROADCASTS[g.id])
    expect(clocks).toHaveLength(r.frames.length)
    clocks.forEach((c, i) => {
      expect(c.settled).toBeGreaterThanOrEqual(c.start)
      if (i) expect(c.start).toBeGreaterThanOrEqual(clocks[i - 1].start)
    })
    // The slam leaves the pitcher's hand at 2:34:10 and is not on the scoreboard while it is in the air.
    expect(Math.abs(clocks[last].start - 9250.5)).toBeLessThan(0.1)
    expect(frameAtSecond(clocks, r.frames, 9250)).toEqual({ frame: last - 1, stage: 2 })
    expect(frameAtSecond(clocks, r.frames, 9254)).toEqual({ frame: last, stage: 1 })
    expect(frameAtSecond(clocks, r.frames, 9259)).toEqual({ frame: last, stage: 2 })
  })

  it('keeps the line score to the frame', () => {
    const seventh = r.frames.findIndex(f => f.inning === 7 && f.half === 'bottom')
    expect(lineScoreAt(r.frames, seventh - 1)[6]).toEqual({ inning: 7, away: 0, home: null })
    expect(lineScoreAt(r.frames, last).map(i => i.home)).toEqual(g.home_line!.map(i => i.runs))
  })
})

describe('game replay: between the pitches, every final', () => {
  const all = finals.map(g => ({ g, frames: built.get(g.id)!.frames }))
  const timelineOf = (g: WpblGame, between?: ReturnType<typeof betweenOf>) => buildWpblTimeline({
    game: g, plays: rowsOf(g), players, between,
    battingLines: batting.filter(l => l.game_id === g.id), pitchingLines: pitching.filter(l => l.game_id === g.id),
  })
  const count = (is: (f: GameReplay['frames'][number]) => boolean) => all.reduce((n, { frames }) => n + frames.filter(is).length, 0)

  it('puts the throws, the runners going and the timed throws on the field', () => {
    expect({
      thrown: count(f => f.thrown != null), notInTheLog: count(f => f.thrown != null && !f.source!.done),
      going: count(f => f.going === true), popTimes: count(f => f.pop != null),
    }).toEqual({ thrown: 248, notInTheLog: 94, going: 123, popTimes: 33 })
  })

  it('leaves every pitch and every play as it was', () => {
    for (const { g } of all) {
      const pitches = (t: ReturnType<typeof timelineOf>) => t.frames.filter(f => f.pitch).map(f => [f.atBat, f.source, f.pitch!.call, f.balls, f.strikes])
      const plain = timelineOf(g), placed = timelineOf(g, betweenOf(g))
      expect(pitches(placed)).toEqual(pitches(plain))
      const moves = (t: ReturnType<typeof timelineOf>) => t.frames.filter(f => f.source!.done).map(f => [f.source!.row, f.moves, f.outs, f.away, f.home, f.bases])
      expect(moves(placed)).toEqual(moves(plain))
    }
  })

  it('draws a throw over from the mound or the plate, to the base, and never who took it', () => {
    for (const { frames } of all) for (const f of frames) {
      if (!f.thrown || f.moves.length) continue
      expect(f.play!.legs).toEqual([{ from: SPOTS[f.thrown.by], to: bagAt(f.thrown.base), by: f.thrown.by, taker: null }])
      expect(f.words).toBeNull()
    }
  })

  it('times a throw only on the steal it was made on', () => {
    for (const { g, frames } of all) for (const f of frames) {
      if (f.pop == null) continue
      expect(rowsOf(g).find(p => p.sequence === f.source!.row)!.narrative).toMatch(/stole second|out at second/)
      expect(f.play!.legs[0].by).toBe('C')
    }
  })

  // Sep 10, top of the 4th: Hondras was thrown out at third with Shimano up and no pitch of the at-bat in the log.
  it('gives a batter none of the last one\'s pitches', () => {
    const { frames } = built.get(finals.find(g => g.id.startsWith('16bafb0d'))!.id)!
    const i = frames.findIndex(f => f.inning === 4 && f.half === 'top' && f.kind === 'runner' && f.outs === 3)
    expect(frames[i].batter).not.toBe(frames[i - 1].batter)
    expect(pitchesSoFar(frames, i - 1).length).toBeGreaterThan(0)
    expect(pitchesSoFar(frames, i)).toEqual([])
  })
})

describe('game replay: RetroWPBL\'s remarks, every final', () => {
  const all = finals.map(g => ({ g, notes: scorerOf(g), frames: built.get(g.id)!.frames }))
  const plain = (s: string) => s.replace(/\s+/g, ' ')

  it('puts up every one, word for word', () => {
    expect(all.reduce((n, x) => n + x.notes.length, 0)).toBe(741)
    for (const { notes, frames } of all) {
      const up = frames.flatMap(f => f.scorer ?? [])
      expect(plain([...up].join(' ')).length).toBe(plain(notes.map(n => n.text).join(' ')).length)
      for (const n of notes) expect(frames.some(f => plain((f.scorer ?? []).join(' ')).includes(plain(n.text)))).toBe(true)
    }
  })

  it('has one only once its play is over, and one on a stoppage only on the pitch after it', () => {
    for (const { notes, frames } of all) for (const n of notes) {
      // Two plays can have the same remark, so it is one of the frames that carry these words.
      const up = frames.flatMap((f, i) => (plain((f.scorer ?? []).join(' ')).includes(plain(n.text)) ? [i] : []))
      expect(up.some(i => 'row' in n
        ? frames[i].source!.done && frames[i].source!.row === n.row
        : frames[i].source!.done || frames.slice(0, i + 1).filter(f => f.atBat === n.before && f.pitch).length === n.after + 1)).toBe(true)
    }
  })

  it('joins a line only where the next can be nothing but the rest of it', () => {
    const at = { row: 4 }
    const frames = [{ source: { row: 4, pitch: null, done: true } }] as unknown as GameReplay['frames']
    expect(scorerFrames([{ ...at, text: 'Ball fell in front of\nthe CF\nThrow home was late' }], frames).get(0)).toEqual(['Ball fell in front of the CF', 'Throw home was late'])
  })
})

describe('every play of the timed broadcasts as a clip', () => {
  const timed = finals.filter(g => BROADCASTS[g.id])
  const marksOf = (g: WpblGame) => {
    const { frames } = built.get(g.id)!
    return videoMarks(frames, frameClocks(frames, BROADCASTS[g.id]), rowsOf(g), BROADCASTS[g.id].skip)
  }

  it('has every plate appearance and pitch that was timed and is on the video', () => {
    const count = timed.map(g => {
      const marks = marksOf(g)
      return [g.game_date, marks.length, rowsOf(g).filter(p => p.pitch_sequence).length - marks.length, marks.flatMap(m => m.at).filter(s => s != null).length]
    })
    // Marks, plate appearances without one, pitches. Aug 2 and Aug 9 each lost one to the stream; Aug 2's
    // other is the feed's part-way copy of the walk after it (play 57), and Aug 6's has no pitch linked last.
    // Sep 14 had no picture for most of its 20. Sep 17's 19 are the radar's: it missed 45 of the game's pitches.
    expect(count.sort()).toEqual([
      ['2026-08-01', 71, 0, 286], ['2026-08-02', 72, 2, 287], ['2026-08-05', 66, 1, 252], ['2026-08-06', 79, 1, 319],
      ['2026-08-07', 66, 0, 242], ['2026-08-08', 67, 0, 237], ['2026-08-08', 72, 2, 290], ['2026-08-09', 80, 1, 283],
      ['2026-08-12', 60, 0, 205], ['2026-08-13', 71, 0, 282], ['2026-08-14', 74, 1, 274], ['2026-08-15', 66, 0, 272],
      ['2026-08-15', 82, 0, 287], ['2026-08-16', 71, 0, 268], ['2026-08-19', 67, 0, 249], ['2026-08-20', 74, 0, 270],
      ['2026-08-21', 67, 0, 231], ['2026-08-22', 76, 0, 289], ['2026-08-22', 84, 0, 299], ['2026-08-23', 61, 0, 223],
      ['2026-08-26', 69, 0, 255], ['2026-08-27', 71, 0, 243], ['2026-08-28', 72, 2, 262], ['2026-08-29', 69, 0, 234],
      ['2026-08-30', 77, 0, 280], ['2026-09-02', 77, 0, 290], ['2026-09-03', 84, 0, 355], ['2026-09-04', 71, 0, 238],
      ['2026-09-05', 70, 0, 268], ['2026-09-06', 71, 0, 249], ['2026-09-09', 63, 1, 238], ['2026-09-10', 73, 0, 275],
      ['2026-09-11', 72, 0, 247], ['2026-09-12', 72, 0, 244], ['2026-09-14', 66, 20, 205], ['2026-09-16', 69, 1, 235],
      ['2026-09-17', 60, 19, 203], ['2026-09-19', 76, 3, 242], ['2026-09-20', 81, 0, 290], ['2026-09-22', 54, 0, 180],
    ])
  })

  it('names real throws where footage was lost or a clip is skipped', () => {
    for (const g of timed) {
      const { drops = [], skip = [] } = BROADCASTS[g.id]
      const thrown = new Set(tracked.filter(t => t.game_id === g.id).map(t => Date.parse(t.occurred_at)))
      for (const t of [...drops.map(d => d.after), ...skip]) expect(thrown.has(Date.parse(t)), `${g.game_date} ${t}`).toBe(true)
    }
  })

  it.each(timed.map(g => [g.game_date, g] as const))('%s runs in order, and no clip reaches the next batter', (_, g) => {
    const marks = marksOf(g)
    marks.forEach((m, i) => {
      const seconds = m.at.filter(s => s != null)
      expect(seconds).toEqual([...seconds].sort((a, b) => a - b))
      expect(m.end).toBeGreaterThan(seconds[seconds.length - 1])
      if (marks[i + 1]) expect(m.end).toBeLessThanOrEqual(marks[i + 1].at.find(s => s != null)!)
      for (const part of ['play', 'atBat', ...m.at.flatMap((s, n) => (s != null ? [n + 1] : []))] as const) {
        const c = clipFor(m, part)!
        expect(c.end - c.start).toBeGreaterThan(3)
      }
      const play = clipFor(m, 'play')!
      expect(play.end - play.start).toBeLessThan(rowsOf(g).find(p => p.sequence === m.seq)!.event_type === 'home_run' ? 31 : 21)
    })
  })

  it('drops a mark whose play was renumbered or rescored', () => {
    const g = timed[0]
    const marks = marksOf(g)
    const rows = rowsOf(g)
    expect(clipsOf(marks, rows).size).toBe(marks.length)
    const moved = rows.map(p => (p.sequence >= marks[10].seq ? { ...p, sequence: p.sequence + 1 } : p))
    const kept = clipsOf(marks, moved)
    expect(kept.size).toBeLessThan(marks.length)
    for (const [seq, m] of kept) expect(moved.find(p => p.sequence === seq)?.batter_id).toBe(m.batter)
    const rescored = rows.map(p => (p.sequence === marks[0].seq ? { ...p, pitch_sequence: `B${p.pitch_sequence}` } : p))
    expect(clipsOf(marks, rescored).has(marks[0].seq)).toBe(false)
  })
})
