import { describe, it, expect } from 'vitest'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import { ALL_COUNTS, countKey, countValues, pitchSwing } from '../derive/countValue'
import { fullCountSwing, kindValues, pitchWorths, takeSwingSplit } from '../derive/pitchValue'
import { buildRunExpectancy, playRunValues, type RunValueGame } from '../derive/runExpectancy'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import type { WpblGame, WpblPlayer, WpblRunValuePlay } from '../types'

// The count table and the pitch values over a whole season. Each pitch is priced as the change it made
// to the count, so a plate appearance's pitches must add back up to the plate appearance, whoever they
// are filed under: by kind, by batter, by pitcher, or one at a time.

const players = leagueTable<WpblPlayer>('wpbl_players')

/** The counts a pitch sequence passed through, one per pitch thrown, by the rulebook: kept apart from
 *  the code under test, which walks the same letters. F and the foul tip with two strikes stay there. */
const walk = (seq: string) => {
  const at: string[] = ['0-0']
  let b = 0, s = 0, n = 0
  for (const c of seq) {
    if (!'BKSFPHT'.includes(c)) continue
    n++
    if (c === 'B') b = Math.min(3, b + 1)
    else if (c === 'K' || c === 'S') s = Math.min(2, s + 1)
    else if (c === 'F' || c === 'T') s = Math.max(s, Math.min(2, s + 1))
    else continue
    at.push(`${b}-${s}`)
  }
  return { at, n }
}

for (const season of archivedSeasons()) {
  describe(`pitch values, ${season}`, () => {
    const games = archiveTable<WpblGame>('wpbl_games', [season]) as RunValueGame[]
    const plays = applyPlayCorrections(
      archiveTable<WpblRunValuePlay>('wpbl_game_plays', [season]),
      archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]),
    ).sort((a, b) => (a.game_id < b.game_id ? -1 : a.game_id > b.game_id ? 1 : a.sequence - b.sequence))
    const values = playRunValues(plays, games, buildRunExpectancy(plays, games))
    const thrown = values.filter(v => v.play.pitch_sequence)
    const counts = countValues(values, 1)
    const at = (key: string) => counts.find(c => c.key === key)!
    const base = at('0-0').per

    it('has a season to measure, priced at all twelve counts', () => {
      expect(thrown.length).toBeGreaterThan(1000)
      expect(counts.map(c => c.key)).toEqual(ALL_COUNTS.map(countKey))
    })

    it('files every plate appearance under the counts it passed through, and how it ended', () => {
      const HITS = ['single', 'double', 'triple', 'home_run']
      for (const c of counts) {
        const through = thrown.filter(v => walk(v.play.pitch_sequence!).at.includes(c.key))
        const share = (f: (v: (typeof thrown)[number]) => boolean) => through.filter(f).length / through.length
        expect(c.n, c.key).toBe(through.length)
        expect(c.per, c.key).toBeCloseTo(through.reduce((n, v) => n + v.value, 0) / through.length, 9)
        expect(c.walk, c.key).toBeCloseTo(share(v => v.play.event_type === 'walk'), 9)
        expect(c.strikeout, c.key).toBeCloseTo(share(v => v.play.event_type === 'strikeout'), 9)
        expect(c.hit, c.key).toBeCloseTo(share(v => HITS.includes(v.play.event_type ?? '')), 9)
        expect(c.ended, c.key).toBeCloseTo(share(v => walk(v.play.pitch_sequence!).at.slice(-1)[0] === c.key), 9)
      }
      // Every plate appearance ended in exactly one count.
      expect(counts.reduce((n, c) => n + c.n * c.ended, 0)).toBeCloseTo(thrown.length, 6)
    })

    it('leaves out a count seen fewer times than the bar, and keeps one seen exactly that often', () => {
      const fewest = Math.min(...counts.map(c => c.n))
      expect(countValues(values, fewest)).toHaveLength(12)
      expect(countValues(values, fewest + 1).length).toBeLessThan(12)
    })

    it('prices a pitch as the gap between a ball and a strike, where both leave a count', () => {
      for (const c of ALL_COUNTS) {
        const swing = pitchSwing(counts, c)
        if (c.balls === 3 || c.strikes === 2) { expect(swing, countKey(c)).toBeNull(); continue }
        expect(swing, countKey(c)).toBeCloseTo(at(`${c.balls + 1}-${c.strikes}`).per - at(`${c.balls}-${c.strikes + 1}`).per, 9)
        expect(swing!, 'a ball should beat a strike').toBeGreaterThan(0)
      }
      // Not a guess from half the pair.
      expect(pitchSwing(counts.filter(c => c.key !== '1-0'), { balls: 0, strikes: 0 })).toBeNull()
      expect(pitchSwing(counts.filter(c => c.key !== '0-1'), { balls: 0, strikes: 0 })).toBeNull()
    })

    it('adds the pitches of each plate appearance back up to it', () => {
      const worths = pitchWorths(values, counts)
      const by = new Map<string, number>()
      for (const [k, v] of worths) { const pa = k.slice(0, k.lastIndexOf(':')); by.set(pa, (by.get(pa) ?? 0) + v) }
      // A sequence that never reaches an ending (a runner out to end the half) is worth what it got to.
      let whole = 0
      for (const v of thrown) {
        const got = by.get(`${v.play.game_id}:${v.play.sequence}`)
        if (got != null && Math.abs(got - (v.value - base)) < 1e-9) whole++
      }
      expect(whole / thrown.length).toBeGreaterThan(0.99)
    })

    it('splits the same total by kind of pitch, by batter and by pitcher', () => {
      const all = [...pitchWorths(values, counts).values()]
      const sum = (ns: number[]) => ns.reduce((n, x) => n + x, 0)
      const kinds = kindValues(values, counts)
      expect(sum(kinds.map(k => k.n))).toBe(all.length)
      expect(sum(kinds.map(k => k.total))).toBeCloseTo(sum(all), 6)
      for (const k of kinds) expect(k.per, k.kind).toBeCloseTo(k.total / k.n, 9)

      const named = thrown.filter(v => v.play.batter_name && v.play.pitcher_name)
      const hit = takeSwingSplit(named, counts, players, 'hitting'), pit = takeSwingSplit(named, counts, players, 'pitching')
      expect(sum(hit.map(r => r.pitches))).toBe(sum(pit.map(r => r.pitches)))
      expect(sum(hit.map(r => r.total)) + sum(pit.map(r => r.total))).toBeCloseTo(0, 6)
      for (const [side, rows] of [['hitting', hit], ['pitching', pit]] as const) {
        const idOf = (v: (typeof thrown)[number]) => (side === 'hitting' ? v.play.batter_id : v.play.pitcher_id)
        for (const r of rows) {
          expect(r.taking + r.swinging, r.name).toBeCloseTo(r.total, 9)
          if (!r.player) continue
          const own = named.filter(v => idOf(v) === r.player!.id)
          expect(r.pitches, r.name).toBe(sum(own.map(v => walk(v.play.pitch_sequence!).n)))
          expect(r.total, r.name).toBeCloseTo((side === 'hitting' ? 1 : -1) * sum(own.map(v => v.value)), 6)
        }
        expect(rows.filter(r => r.player).length, side).toBeGreaterThan(10)
        expect(rows.map(r => r.taking)).toEqual(rows.map(r => r.taking).sort((a, b) => b - a))
      }
    })

    it('prices a pitch in every count, off the table where it can and off the outcome where it cannot', () => {
      const full = fullCountSwing(values, counts, { balls: 3, strikes: 2 })!
      for (const c of ALL_COUNTS) {
        const table = pitchSwing(counts, c), thrownThere = fullCountSwing(values, counts, c)
        expect(thrownThere, countKey(c)).not.toBeNull()
        // Not to the last digit: a plate appearance cut off mid-count leaves its remainder on the last
        // pitch thrown (`paDecomposition`), which the table does not see.
        if (table != null) expect(Math.abs(thrownThere! - table), countKey(c)).toBeLessThan(0.01)
        // Ball four against strike three is the widest gap there is.
        expect(full, countKey(c)).toBeGreaterThanOrEqual(thrownThere!)
      }
      // A game's worth of pitches is not a price for the full count.
      expect(fullCountSwing(values.slice(0, 20), counts, { balls: 3, strikes: 2 })).toBeNull()
    })
  })
}
