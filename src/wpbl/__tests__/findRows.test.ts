import { describe, it, expect } from 'vitest'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import { runWpblFinder, EMPTY_FINDER_QUERY, type FinderBoardSide, type FinderQuery, type FinderSort } from '../derive/finder'
import type { FinderOptions } from '../../league/finder'
import {
  clubFieldingInningLines, fieldingInningLines, inningPitchingLines, plateAppearanceLines, playTotals, teamInningLines, type PlayTotals,
} from '../../league/inningLines'
import { WPBL_LEAGUE } from '../league'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { withDetails, type DetailRow } from '../playDetails'
import { withDirections } from '../derive/spray'
import { countsInStandings } from '../season'
import { computeStandings } from '../api'
import type { WpblBattingLine, WpblFieldingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRunValuePlay, WpblTeam } from '../types'

// WHAT A FIND ROW SAYS, AND WHAT IT CAN BE ASKED. `findOracle.test.ts` checks that the right rows come
// back; this checks the line of words on each ("Win, 7.0 IP, 3 H, 1 R, 0 BB, 9 K"), which on a phone is
// most of the answer, and the questions that need more than a box score: innings, a team's season, the
// counts only the play log holds, and the bar a rate has to clear.

const players = leagueTable<WpblPlayer>('wpbl_players')
const sum = <T>(ls: readonly T[], f: (l: T) => number) => ls.reduce((n, l) => n + f(l), 0)
const innings = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`
// Half up, as a box score rounds: 51 for 80 is .638, which `toFixed` alone calls .637.
const thousandths = (n: number) => { const s = (Math.round(n * 1000 + 1e-9) / 1000).toFixed(3); return n < 1 ? s.slice(1) : s }

/** One thing a row can say: its label, its number, and whether a zero is said or left out. */
type Said = [label: string, n: number, zero?: 'said']
/** Every "N LABEL" in the words, and no other, is one of these, with its number. */
const expectWords = (words: string, said: Said[]) => {
  const got = [...words.matchAll(/(?:^|[,:] )(\d+) (2B|HR|RBI|BB|SB|HBP|BF|PO|TC|CI|DP|PB|SV|IP|[A-Z]\b|walk|pitch|run|pickoff)(?:s|es)?(?=,|$)/g)].map(m => `${m[2]} ${m[1]}`).sort()
  expect(got, words).toEqual(said.filter(([, n, zero]) => n > 0 || zero).map(([l, n]) => `${l} ${n}`).sort())
  // "1 walks", "2 pitch".
  expect(words).not.toMatch(/\b1 (walks|pitches|runs|pickoffs)\b|\b(?!1 )\d+ (walk|pitch|run|pickoff)\b/)
}

for (const season of archivedSeasons()) {
  const games = archiveTable<WpblGame>('wpbl_games', [season])
  const box = {
    hitting: archiveTable<WpblBattingLine>('wpbl_batting_lines', [season]),
    pitching: archiveTable<WpblPitchingLine>('wpbl_pitching_lines', [season]),
    fielding: archiveTable<WpblFieldingLine>('wpbl_fielding_lines', [season]),
  }
  const plays = withDirections(withDetails(applyPlayCorrections(
    archiveTable<WpblRunValuePlay>('wpbl_game_plays', [season]), archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]),
  ), archiveTable<DetailRow>('wpbl_play_details', [season])), players)
  // The archive has no lineup cards, so everyone listed at a position is put there from the start. Who
  // gets a play is then sometimes wrong, and not what is being tested.
  const fielders = {
    starts: box.hitting.map(l => ({ game_id: l.game_id, player_id: l.player_id, team_id: l.team_id, position: l.position, started: true })),
    byName: (n: string) => players.find(p => p.name.toLowerCase() === n.trim().toLowerCase())?.id ?? null,
    teamOf: (g: string, id: string) => [...box.hitting, ...box.pitching].find(l => l.game_id === g && l.player_id === id)?.team_id ?? null,
  }
  const totals = playTotals(WPBL_LEAGUE, plays, games)
  const grain = {
    plateAppearances: plateAppearanceLines(WPBL_LEAGUE, plays, games), innings: inningPitchingLines(WPBL_LEAGUE, plays, games),
    teamInnings: teamInningLines(WPBL_LEAGUE, plays, games),
    fieldInnings: fieldingInningLines(plays, games, fielders), clubFieldInnings: clubFieldingInningLines(plays, games, fielders),
  }
  const ask = (side: FinderBoardSide, q: Partial<FinderQuery>, opts: FinderOptions = {}, sort: FinderSort | null = null) => runWpblFinder(
    side, box.hitting, box.pitching, players, games, { ...EMPTY_FINDER_QUERY, scope: 'all', ...q }, 1e6, sort,
    { fielding: box.fielding, clubName: id => `Team ${id}`, ...grain, ...opts })
  const byId = <T extends { id: string }>(ls: T[]) => { const m = new Map(ls.map(l => [l.id, l])); return (id: string) => m.get(id)! }
  const own = <T extends { player_id: string }>(ls: T[], id: string) => ls.filter(l => l.player_id === id)
  const finals = new Set(games.filter(g => g.status === 'final').map(g => g.id))

  describe(`the words on a Find row, ${season}`, () => {
    it('says a batter\'s game', () => {
      const line = byId(box.hitting), rows = ask('hitting', {}).rows
      expect(rows.length).toBeGreaterThan(400)
      for (const r of rows) {
        const l = line(r.key)
        expect(r.detail.split(', ')[0]).toBe(`${l.h}-for-${l.ab}`)
        expectWords(r.detail, [['HR', l.hr], ['2B', l.doubles], ['RBI', l.rbi], ['walk', l.bb], ['SB', l.sb]])
        expect(r.detail).not.toMatch(/picked off|stole home/)
      }
      const said = ask('hitting', {}, { playTotals: totals }).rows
      for (const r of said) {
        const t = totals.get(`${r.game!.id}|${r.player!.id}`)
        expect(r.detail.match(/picked off (once|\d+ times)/)?.[1] ?? null, r.detail).toBe(!t?.pko ? null : t.pko === 1 ? 'once' : `${t.pko} times`)
        expect(/stole home/.test(r.detail), r.detail).toBe(!!t?.sbh)
      }
      expect(said.some(r => /picked off/.test(r.detail))).toBe(true)
    })

    it('says a pitcher\'s game, and how it was decided', () => {
      const line = byId(box.pitching), rows = ask('pitching', {}, { playTotals: totals }).rows
      const WORD = { W: 'Win', L: 'Loss', S: 'Save', H: 'Hold' }
      for (const r of rows) {
        const l = line(r.key), pk = totals.get(`${l.game_id}|${l.player_id}`)?.pk ?? 0
        expect(r.detail.match(/^(Win|Loss|Save|Hold), /)?.[1] ?? null, r.detail).toBe(l.decision ? WORD[l.decision] : null)
        expect(r.detail).toContain(`${innings(l.outs)} IP`)
        expectWords(r.detail, [['H', l.h, 'said'], ['R', l.r, 'said'], ['BB', l.bb, 'said'], ['K', l.so, 'said'], ['pickoff', pk]])
      }
      for (const w of ['Win', 'Loss', 'Save']) expect(rows.some(r => r.detail.startsWith(w))).toBe(true)
    })

    it('says a fielder\'s game', () => {
      const line = byId(box.fielding)
      for (const r of ask('fielding', {}).rows) {
        const l = line(r.key)
        expectWords(r.detail, [['PO', l.po, 'said'], ['A', l.a, 'said'], ['E', l.e], ['DP', l.dp], ['PB', l.pb], ['SB', l.sba], ['CI', l.ci]])
      }
    })

    it('says a season, its games first and its rates from its own sums', () => {
      const hit = ask('hitting', { per: 'season' }).rows
      for (const r of hit) {
        const ls = own(box.hitting, r.player!.id).filter(l => finals.has(l.game_id)), ab = sum(ls, l => l.ab), h = sum(ls, l => l.h)
        const on = h + sum(ls, l => l.bb + l.hbp), trips = ab + sum(ls, l => l.bb + l.hbp + l.sf)
        expect(r.detail.startsWith(`${ls.length} G, ${h}-for-${ab}`), r.detail).toBe(true)
        expectWords(r.detail, [['G', ls.length, 'said'], ['HR', sum(ls, l => l.hr)], ['RBI', sum(ls, l => l.rbi)]])
        const slash = r.detail.match(/(\d?\.\d{3})\/(\d?\.\d{3})\/(\d?\.\d{3})$/)?.slice(1).join('/')
        expect(slash, r.detail).toBe(ab ? [h / ab, on / trips, sum(ls, l => l.tb) / ab].map(thousandths).join('/') : undefined)
      }
      const pit = ask('pitching', { per: 'season' }, { eraInnings: 7 }).rows
      for (const r of pit) {
        const ls = own(box.pitching, r.player!.id).filter(l => finals.has(l.game_id)), outs = sum(ls, l => l.outs)
        const n = (d: string) => ls.filter(l => l.decision === d).length
        expect(r.detail.match(/(\d+)–(\d+)/)?.slice(1).map(Number) ?? [0, 0], r.detail).toEqual([n('W'), n('L')])
        expect(/–/.test(r.detail)).toBe(n('W') + n('L') > 0)
        expectWords(r.detail, [['G', ls.length, 'said'], ['SV', n('S')], ['K', sum(ls, l => l.so), 'said']])
        expect(r.detail).toContain(`${innings(outs)} IP`)
        if (outs) expect(Number(r.detail.match(/([\d.]+) ERA/)![1]), r.detail).toBeCloseTo(sum(ls, l => l.er) * 21 / outs, 1)
      }
      for (const r of ask('fielding', { per: 'season' }).rows) {
        const ls = own(box.fielding, r.player!.id).filter(l => finals.has(l.game_id)), e = sum(ls, l => l.e), tc = sum(ls, l => l.po + l.a) + e
        expect(r.detail, r.name).toContain(`${tc} TC, ${e} E`)
        expect(r.detail.match(/([\d.]+) FPCT/)?.[1] ?? null, r.detail).toBe(tc ? thousandths((tc - e) / tc) : null)
        expect(r.detail.match(/(\d+) DP/)?.[1] ?? '0').toBe(String(sum(ls, l => l.dp)))
      }
    })

    it('says an inning, whoever it belongs to', () => {
      const half = (l: { half: string; inning: number }) => `${l.half === 'top' ? 'Top' : 'Bottom'} ${l.inning}${['th', 'st', 'nd', 'rd'][l.inning] ?? 'th'}`
      const arm = byId(grain.innings), team = byId(grain.teamInnings), fld = byId(grain.fieldInnings), club = byId(grain.clubFieldInnings)
      for (const r of ask('pitching', { per: 'inning' }).rows) {
        const l = arm(r.key)
        expect(r.detail.startsWith(`${half(l)}: `), r.detail).toBe(true)
        expectWords(r.detail, [['BF', l.bf ?? 0, 'said'], ['H', l.h, 'said'], ['R', l.r, 'said'], ['BB', l.bb], ['HBP', l.hbp], ['K', l.so, 'said'], ['pitch', l.pitches ?? 0]])
      }
      for (const r of ask('hitting', { per: 'inning' }).rows) {
        const l = team(r.key)
        expect(r.name).toBe(`Team ${l.team_id}`)
        expect(r.detail.startsWith(`${half(l)}: `), r.detail).toBe(true)
        expectWords(r.detail, [['R', l.r, 'said'], ['H', l.h, 'said'], ['HR', l.hr], ['BB', l.bb]])
        expect(Number(r.detail.match(/(\d+) with two out/)?.[1] ?? 0)).toBe(l.r2)
        expect(Number(r.detail.match(/from (\d+) down/)?.[1] ?? 0)).toBe(l.trail)
        expect(/took the lead/.test(r.detail)).toBe(l.tooklead > 0)
      }
      for (const byClub of [false, true]) {
        for (const r of ask('fielding', { per: 'inning', byClub }).rows) {
          const l = (byClub ? club : fld)(r.key), at = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'][l.pos - 1]
          expect(r.detail.startsWith(`${half(l)}${byClub ? '' : ` at ${at}`}: ${l.po} PO`), r.detail).toBe(true)
          expectWords(r.detail, [['PO', l.po, 'said'], ['A', l.a], ['E', l.e], ['DP', l.dp], ['PB', l.pb], ['SB', l.sba]])
        }
      }
    })

    it('says a plate appearance, where it stood and how it ended', () => {
      const line = byId(grain.plateAppearances)
      for (const r of ask('hitting', { per: 'pa' }).rows) {
        const l = line(r.key), [, half, , outs, on, balls, strikes, event] = r.detail.match(/^(Top|Bottom) (\d+)\w\w, (\d) out, (bases empty|1 on|2 on|bases loaded), (\d)-(\d): ([^,]+)/)!
        expect([half, outs, on, balls, strikes], r.detail).toEqual([l.half === 'top' ? 'Top' : 'Bottom', l.paouts, l.on, l.balls, l.scount].map((v, i) => (i === 2 ? ['bases empty', '1 on', '2 on', 'bases loaded'][v as number] : String(v))))
        expect(event).toBe(l.event ?? 'Play')
        expect(/walk-off/.test(r.detail)).toBe(l.walkoff > 0)
        expectWords(r.detail.slice(r.detail.indexOf(': ') + 2), [['run', l.runs], ['pitch', l.pitches, 'said']])
        expect(Number(r.detail.match(/(\d+) HR in a row/)?.[1] ?? 1)).toBe(Math.max(1, l.hrrow))
      }
    })
  })

  describe(`what Find can be asked beyond a box score, ${season}`, () => {
    const BAT: [string, keyof PlayTotals][] = [['gbs', 'gbs'], ['lds', 'lds'], ['fbs', 'fbs'], ['pus', 'pus'], ['ftips', 'ftips'], ['pulls', 'pulls'], ['ctrs', 'ctrs'], ['oppos', 'oppos'], ['pitches', 'pitches'], ['bunts', 'bunts'], ['bunth', 'bunth'], ['ifhs', 'ifh'], ['phh', 'phh'], ['pk', 'pko'], ['sbh', 'sbh']]
    const ARM: [string, keyof PlayTotals][] = [['gbs', 'gba'], ['lds', 'lda'], ['fbs', 'fba'], ['pus', 'pua'], ['ftips', 'ftipa'], ['pk', 'pk'], ['pkt', 'pkt']]
    for (const [side, fields] of [['hitting', BAT], ['pitching', ARM]] as const) {
      it(`counts what only the play log holds, ${side}, by the game and the season`, () => {
        const lines = (side === 'hitting'
          ? box.hitting.filter(l => l.ab + l.bb + l.hbp + l.sf + l.sh > 0)
          : box.pitching.filter(l => l.outs > 0 || (l.bf ?? 0) > 0)).filter(l => finals.has(l.game_id))
        const whole = (side === 'hitting' ? box.hitting : box.pitching).filter(l => finals.has(l.game_id))
        for (const [field, key] of fields) {
          const n = (l: { game_id: string; player_id: string }) => (totals.get(`${l.game_id}|${l.player_id}`)?.[key] as number | undefined) ?? 0
          const top = Math.max(...lines.map(n)), at = Math.max(1, top - 1)
          const game = ask(side, { conditions: [{ field, op: 'gte', value: at }] }, { playTotals: totals })
          expect(game.rows.map(r => r.key).sort(), field).toEqual(lines.filter(l => n(l) >= at).map(l => l.id).sort())
          const years = new Map<string, number>()
          for (const l of whole) years.set(l.player_id, (years.get(l.player_id) ?? 0) + n(l))
          const year = ask(side, { per: 'season', conditions: [{ field, op: 'gte', value: 1 }] }, { playTotals: totals })
          const played = new Set(lines.map(l => l.player_id))
          expect(year.rows.map(r => `${r.player!.id} ${r.headline}`).sort(), field).toEqual([...years].filter(([id, v]) => v >= 1 && played.has(id)).map(([id, v]) => `${id} ${v}`).sort())
          // Without the plays read, the same question finds nothing rather than a row of zeros.
          if (field !== 'pitches') expect(ask(side, { conditions: [{ field, op: 'gte', value: 0 }] }).total, field).toBe(0)
        }
      })
    }

    it('adds up a team\'s season, and its runs with two out', () => {
      const regular = games.filter(g => g.status === 'final' && countsInStandings(g))
      const rows = ask('hitting', { per: 'season', byClub: true, scope: 'regular', conditions: [{ field: 'h', op: 'gte', value: 1 }] }).rows
      const table = computeStandings(leagueTable<WpblTeam>('wpbl_teams'), games).filter(r => r.wins + r.losses > 0)
      expect(rows.map(r => r.teamId).sort()).toEqual(table.map(r => r.team.id).sort())
      for (const r of rows) {
        const t = table.find(x => x.team.id === r.teamId)!, ids = new Set(regular.map(g => g.id))
        const ls = box.hitting.filter(l => l.team_id === r.teamId && ids.has(l.game_id))
        expect(r.values.h).toBe(sum(ls, l => l.h))
        expect(r.values.hr).toBe(sum(ls, l => l.hr))
        expect(r.values.r, 'not the runs in the standings').toBe(t.runsFor)
        expect(r.values.r2).toBe(sum(grain.teamInnings.filter(l => l.team_id === r.teamId && ids.has(l.game_id)), l => l.r2))
        expect(r.detail.startsWith(`${t.wins + t.losses} G, `), r.detail).toBe(true)
      }
      const headlines = rows.map(r => r.headline)
      expect(headlines).toEqual([...headlines].sort((a, b) => b - a))
    })

    // A .400 hitter on two at-bats leads nothing, unless the question set a bar of its own.
    it('holds a rate to the season\'s bar, and only a rate', () => {
      const bar = { minPa: 40, minOuts: 60, minG: 10 }
      const pa = (id: string) => sum(own(box.hitting, id).filter(l => finals.has(l.game_id)), l => l.ab + l.bb + l.hbp + l.sf + l.sh)
      const avg = { field: 'avg', op: 'gte' as const, value: 300 }
      const free = ask('hitting', { per: 'season', conditions: [avg] }), held = ask('hitting', { per: 'season', conditions: [avg] }, { qualify: bar })
      expect(held.qualifier).toEqual({ field: 'pa', min: 40 })
      expect(held.rows.map(r => r.key)).toEqual(free.rows.filter(r => pa(r.player!.id) >= 40).map(r => r.key))
      expect(held.total).toBeLessThan(free.total)
      const mine = ask('hitting', { per: 'season', conditions: [avg, { field: 'pa', op: 'gte', value: 5 }] }, { qualify: bar })
      expect(mine.qualifier).toBeNull()
      expect(mine.rows.map(r => r.key)).toEqual(free.rows.filter(r => pa(r.player!.id) >= 5).map(r => r.key))
      expect(ask('hitting', { per: 'season', conditions: [{ field: 'h', op: 'gte', value: 1 }] }, { qualify: bar }).qualifier).toBeNull()
      const era = ask('pitching', { per: 'season', conditions: [{ field: 'era', op: 'lte', value: 400 }] }, { qualify: bar, eraInnings: 7 })
      expect(era.rows.length).toBeGreaterThan(0)
      for (const r of era.rows) expect(sum(own(box.pitching, r.player!.id).filter(l => finals.has(l.game_id)), l => l.outs)).toBeGreaterThanOrEqual(60)
      expect(era.rows.map(r => r.headline)).toEqual(era.rows.map(r => r.headline).sort((a, b) => a - b))
    })

    it('sorts by any column, either way, and by date', () => {
      const q: Partial<FinderQuery> = { conditions: [{ field: 'h', op: 'gte', value: 1 }] }
      const base = ask('hitting', q).rows.map(r => r.key).sort()
      for (const key of ['rbi', 'tb', 'so', 'bb']) for (const desc of [true, false]) {
        const rows = ask('hitting', q, {}, { key, desc }).rows, vs = rows.map(r => r.values[key])
        expect(vs, `${key} ${desc}`).toEqual([...vs].sort((a, b) => (desc ? b - a : a - b)))
        expect(rows.map(r => r.key).sort()).toEqual(base)
      }
      for (const desc of [true, false]) {
        const days = ask('hitting', q, {}, { key: 'date', desc }).rows.map(r => r.game!.game_date), up = [...days].sort()
        expect(days).toEqual(desc ? up.reverse() : up)
      }
      const low = ask('hitting', { ...q, order: 'asc' }).rows.map(r => r.headline)
      expect(low).toEqual([...low].sort((a, b) => a - b))
    })
  })
}
