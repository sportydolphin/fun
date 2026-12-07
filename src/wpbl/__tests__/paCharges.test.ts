import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { WPBL_LEAGUE } from '../league'
import { plateAppearanceLines } from '../../league/inningLines'
import type { LeagueGame, PitchingGameLine, RunValuePlay } from '../../league/types'

// THE RUNS AND OUTS CHARGED TO EACH PLATE APPEARANCE (`chargeRuns` in src/league/inningLines.ts),
// summed per pitcher per game, against the box score's line, over every archived season. A pitcher's
// ERA against lefties is only as good as this sum: a run the walk drops, or charges to the wrong trip,
// moves an ERA in a split with nothing on the page to say so.

const ROOT = join(__dirname, '..', '..', '..')
const read = <T,>(dir: string, f: string): T[] => {
  const p = join(ROOT, 'archive', dir, f)
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : []
}
const dirs = readdirSync(join(ROOT, 'archive')).filter(d => /^wpbl-\d{4}$/.test(d))
const all = <T,>(f: string) => dirs.flatMap(d => read<T>(d, f))

type Sum = { outs: number; r: number; er: number }

/** Each pitcher's charged outs, runs and earned runs in each game, `${game_id}|${pitcher_id}`. */
function charged(plays: RunValuePlay[], games: LeagueGame[]): Map<string, Sum> {
  const sums = new Map<string, Sum>()
  for (const l of plateAppearanceLines(WPBL_LEAGUE, plays, games)) {
    if (!l.pitcher_id) continue
    const k = `${l.game_id}|${l.pitcher_id}`
    const s = sums.get(k) ?? { outs: 0, r: 0, er: 0 }
    s.outs += l.outs ?? 0; s.r += l.rc ?? 0; s.er += l.erc ?? 0
    sums.set(k, s)
  }
  return sums
}

describe('runs charged to the trip that put the runner on, against the box score', () => {
  const games = all<LeagueGame>('wpbl_games.json').filter(g => g.status === 'final')
  const raw = all<RunValuePlay>('wpbl_game_plays.json')
  const plays = applyPlayCorrections(raw, all<WpblPlayCorrection>('wpbl_play_corrections.json'))
  const logged = new Set(plays.map(p => p.game_id))
  const box = all<PitchingGameLine>('wpbl_pitching_lines.json').filter(l => logged.has(l.game_id))
  const sums = charged(plays, games)
  // THE LEAGUE'S OWN LOG, before RetroWPBL's corrections. The box score is the league's, so the walk is
  // held to it on the league's log. RetroWPBL outranks both (src/wpbl/CLAUDE.md), and where its video
  // puts a pitching change a batter later, or takes a run off a play, the charge moves with it: a gap
  // the corrections alone open is the better account, not a miss.
  const league = charged(raw, games)
  const zero: Sum = { outs: 0, r: 0, er: 0 }
  const off = (pick: (s: Sum) => number, boxed: (l: PitchingGameLine) => number) =>
    box.filter(l => pick(sums.get(`${l.game_id}|${l.player_id}`) ?? zero) !== boxed(l)
      && pick(league.get(`${l.game_id}|${l.player_id}`) ?? zero) !== boxed(l))
      .map(l => `${l.game_id} ${l.player_id}: log ${pick(sums.get(`${l.game_id}|${l.player_id}`) ?? zero)}, box ${boxed(l)}`)

  it('charges every earned run the box score has, pitcher by pitcher', () => {
    expect(box.length).toBeGreaterThan(200)
    expect(off(s => s.er, l => l.er)).toEqual([])
  })

  it('misses a run only for the runner placed in extra innings, who reached on no trip', () => {
    const extra = new Set(plays.filter(p => p.inning > WPBL_LEAGUE.regulationInnings).map(p => p.game_id))
    const runs = (m: Map<string, Sum>, l: PitchingGameLine) => m.get(`${l.game_id}|${l.player_id}`)?.r ?? 0
    const gaps = box.filter(l => runs(sums, l) !== l.r && runs(league, l) !== l.r)
    expect(gaps.filter(l => !extra.has(l.game_id) || runs(league, l) > l.r).map(l => `${l.game_id} ${l.player_id}`)).toEqual([])
  })

  it('counts the outs the box score does, but where the log stops early', () => {
    // That game's log ends with one out in the bottom of the 6th, so its last half reads as three
    // outs; the inning lines read the same (`outsAfterRow`).
    expect(off(s => s.outs, l => l.outs)).toEqual(['8f58026f-ef9c-4005-80b8-d4ade395350e ea0925c9-1c81-44e5-9c86-fe0f12650161: log 14, box 12'])
  })

  it('leaves few gaps to the corrections', () => {
    // A handful of pitcher-games where RetroWPBL and the box score disagree (2 of 233 in Dec 2026). A
    // jump here is a reader change that broke on the corrected log, not the video.
    const moved = box.filter(l => (sums.get(`${l.game_id}|${l.player_id}`) ?? zero).er !== l.er)
    expect(moved.length).toBeLessThanOrEqual(5)
  })
})
