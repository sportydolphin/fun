import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import {
  batStarScore, battingStatline, buildRecap, leagueRecapContext, pitchStarScore, DEFAULT_RECAP_CONTEXT, type GameRecap,
} from '../derive/recap'
import type { WpblBattingLine, WpblGame, WpblPitchingLine, WpblPlayer, WpblRecapPlay, WpblTeam } from '../types'

// EVERY RECAP, FACT-CHECKED. The recap writes a headline and a paragraph under each final and posts
// them to Discord and Bluesky, so a wrong one is a false statement about a game. This reads the words
// back (who beat whom, which inning, how many runs, how far down) and holds each to the line score,
// over every archived final and over thousands of made-up ones.

const TEAMS = new Map(leagueTable<WpblTeam>('wpbl_teams').map(t => [t.id, t]))
const nth = (s: string) => Number(s.match(/^(\d+)(st|nd|rd|th)$/)![1])

/** What happened, walked half by half off the line score. */
function story(g: WpblGame, innings: number) {
  const homeWon = g.home_score! > g.away_score!
  const at = (line: WpblGame['home_line'], i: number) => line?.find(e => e.inning === i)?.runs ?? 0
  const halves = Array.from({ length: innings }, (_, k) => k + 1).flatMap(i => [
    { inning: i, team: g.away_team_id, runs: at(g.away_line, i) }, { inning: i, team: g.home_team_id, runs: at(g.home_line, i) },
  ])
  const winner = homeWon ? g.home_team_id : g.away_team_id
  let lead = 0
  const track = halves.map(h => ({ ...h, before: lead, after: (lead += h.team === winner ? h.runs : -h.runs) }))
  const last = track[track.length - 1]
  return {
    winner, track,
    first: track.find(h => h.runs > 0)!,
    deepest: Math.max(0, ...track.map(h => -h.after)),
    biggest: Math.max(...track.filter(h => h.team === winner).map(h => h.runs)),
    walkOff: homeWon && last.runs > 0 && last.before <= 0,
  }
}

/** The claims in a recap's words, each checked. Returns the ones that are false. */
function falsehoods(g: WpblGame, r: GameRecap): string[] {
  const s = story(g, r.innings), bad: string[] = []
  const no = (why: string) => bad.push(`${why}: ${r.headline} / ${r.blurb}`)
  const hi = Math.max(g.home_score!, g.away_score!), lo = Math.min(g.home_score!, g.away_score!)
  const text = r.blurb, W = `the ${r.winner.name}`, L = `the ${r.loser.name}`
  if (r.winner.id !== s.winner || r.winnerScore !== hi || r.loserScore !== lo || r.margin !== hi - lo) no('wrong result')
  if (!r.headline.startsWith(r.winner.name) || !r.headline.includes(r.loser.name)) no('headline names the wrong teams')
  if (/undefined|NaN|null|\b0th\b| {2}/.test(`${r.headline} ${text} ${r.feats.join(' ')}`)) no('a hole in the words')
  // "a 5-run 4th": an inning the winner had, and no bigger one.
  for (const [, art, n, inning] of text.matchAll(/\b(an?|An?) (\d+)-run (\d+(?:st|nd|rd|th))\b/g)) {
    const half = s.track.find(h => h.team === s.winner && h.inning === nth(inning))
    if (half?.runs !== Number(n)) no('an inning that was not that big')
    if (Number(n) !== s.biggest) no('not the biggest inning')
    if (/^an/i.test(art) !== [8, 11, 18].includes(Number(n))) no('a for an')
  }
  for (const [, art, a, b] of text.matchAll(/\b(an?) (\d+)–(\d+) win/g)) {
    if (Number(a) !== hi || Number(b) !== lo) no('wrong score')
    if (/^an/.test(art) !== [8, 11, 18].includes(hi)) no('a for an')
  }
  const down = text.match(/(?:from|Down|erased a) (\d+)(?: runs down|-run deficit|,)/)
  if (down && Number(down[1]) !== s.deepest) no('a deficit that was not that deep')
  const early = text.match(/([Tt]he [^.,]+?) (scored first|opened the scoring|struck first|got on the board first)/)
  if (early && early[1].toLowerCase() !== (s.first.team === s.winner ? W : L).toLowerCase()) no('the wrong team first')
  const opener = text.match(/(?:putting up|with) (\d+) in the (\d+(?:st|nd|rd|th))/)
  if (opener && (Number(opener[1]) !== s.first.runs || nth(opener[2]) !== s.first.inning)) no('the wrong opening inning')
  if (/in front\./.test(text)) {
    const big = s.track.find(h => h.team === s.winner && h.runs === s.biggest)!
    if (big.before > 0 || big.after <= 0) no('already in front')
  }
  if (/walked it off|in the bottom of the/.test(text) !== s.walkOff) no('a walk-off, or not')
  if (/after \d+ innings/.test(text) !== (s.walkOff && r.innings > 7)) no('extra innings, or not')
  return bad
}

/** A line score, each half a handful of runs, seven innings unless level. */
const half = fc.constantFrom(0, 0, 0, 0, 1, 1, 2, 3, 4, 5, 8, 11)
/** Nine innings of one lineup, one in five of them held to nothing, or a shutout would hardly come up. */
const lineup = fc.oneof(
  { weight: 4, arbitrary: fc.array(half, { minLength: 9, maxLength: 9 }) },
  { weight: 1, arbitrary: fc.constant(Array<number>(9).fill(0)) },
)
const invented = fc.record({ id: fc.uuid(), away: lineup, home: lineup }).map(({ id, away, home }): WpblGame | null => {
  const [A, H] = [...TEAMS.keys()]
  let a = 0, h = 0, n = 0
  const played = { away: [] as number[], home: [] as number[] }
  while (n < 9 && (n < 7 || a === h)) {
    a += away[n]; played.away.push(away[n])
    // No bottom of the last when the home side already leads, and a walk-off stops at the lead.
    if (!(n >= 6 && h > a)) { h += home[n]; played.home.push(home[n]) }
    n++
  }
  if (a === h) return null
  const line = (runs: number[]) => runs.map((r, i) => ({ inning: i + 1, runs: r }))
  return { id, status: 'final', game_date: '2026-08-20', away_team_id: A, home_team_id: H, away_score: a, home_score: h,
    away_line: line(played.away), home_line: line(played.home), away_hits: 5, home_hits: 5, away_errors: 1, home_errors: 2 } as unknown as WpblGame
}).filter((g): g is WpblGame => g != null)

describe('a recap of any game', () => {
  const recap = (g: WpblGame) => buildRecap(g, TEAMS, [], [], [], id => id)!

  it('says nothing the line score contradicts', () => {
    fc.assert(fc.property(invented, g => { expect(falsehoods(g, recap(g))).toEqual([]) }), { numRuns: 3000, seed: 2026 })
  })

  it('flags what kind of game it was', () => {
    const seen = { shutout: 0, blowout: 0, oneRun: 0, walkOff: 0, comeback: 0, extras: 0 }
    fc.assert(fc.property(invented, g => {
      const r = recap(g), s = story(g, r.innings), c = DEFAULT_RECAP_CONTEXT
      const total = r.winnerScore + r.loserScore
      expect(r.innings).toBe(g.away_line!.length)
      expect(r.flags).toEqual({
        shutout: r.loserScore === 0, blowout: r.margin >= c.blowoutMargin, oneRun: r.margin === 1,
        walkOff: s.walkOff, comeback: s.deepest >= c.comebackDeficit, extras: r.innings > 7,
      })
      for (const k of Object.keys(seen) as (keyof typeof seen)[]) if (r.flags[k]) seen[k]++
      // The verb is the first of these that fits, so a one-run walk-off is a walk-off.
      const verb = r.headline.slice(r.winner.name.length + 1, r.headline.indexOf(r.loser.name) - 1)
      const f = r.flags, want = f.walkOff ? /^walk off/ : f.shutout ? /^(shut out|blank)/ : f.blowout ? /^(rout|hammer|roll past|pull away from)/
        : f.comeback ? /^(rally|come back)/ : total >= c.slugfestRuns && r.loserScore >= c.slugfestSide ? /^outslug/ : f.extras ? /^outlast/
          : f.oneRun ? /^(edge|slip past|hold off)/ : /^(?!walk off|shut out|blank|rout|rally|outslug|outlast|edge)/
      expect(verb, r.headline).toMatch(want)
    }), { numRuns: 3000, seed: 2026 })
    for (const [k, n] of Object.entries(seen)) expect(n, `no ${k} came up`).toBeGreaterThan(20)
  })

  // The nightly job compares recaps by hash, so one that reworded itself would be edited forever.
  it('words a game the same way every time', () => {
    fc.assert(fc.property(invented, g => { expect(recap(structuredClone(g))).toEqual(recap(g)) }), { numRuns: 100, seed: 2026 })
  })

  it('uses every wording over enough games, and not one of them for everything', () => {
    const openings = new Map<string, number>()
    fc.assert(fc.property(invented, g => {
      const r = recap(g)
      const shape = r.blurb.split(r.winner.name).join('W').split(r.loser.name).join('L').replace(/\d+(st|nd|rd|th)?/g, '#').replace(/\ban\b/g, 'a').replace(/^An\b/, 'A')
      openings.set(shape, (openings.get(shape) ?? 0) + 1)
    }), { numRuns: 1500, seed: 2026 })
    expect(openings.size).toBeGreaterThan(20)
    expect(Math.max(...openings.values())).toBeLessThan(300)
  })
})

describe('the league the words are measured against', () => {
  const final = (hi: number, lo: number) => ({ status: 'final', home_score: hi, away_score: lo }) as WpblGame

  it('is the default until four finals are in, level ones and live ones not counted', () => {
    const three = [final(5, 1), final(9, 2), final(3, 2)]
    expect(leagueRecapContext([...three, final(4, 4), { ...final(8, 1), status: 'live' } as WpblGame])).toBe(DEFAULT_RECAP_CONTEXT)
    expect(leagueRecapContext([...three, final(8, 1)])).not.toBe(DEFAULT_RECAP_CONTEXT)
  })

  // Margins 2, 4, 6, 8 (mean 5, spread 2.24), totals 10, 14, 18, 22 (16, 4.47), losers 4, 5, 6, 7 (5.5).
  it('sets each word\'s cutoff off the league\'s own margins and totals', () => {
    expect(leagueRecapContext([final(6, 4), final(9, 5), final(12, 6), final(15, 7)])).toEqual({
      blowoutMargin: 7, closeMargin: 3, bigInningRuns: 5, slugfestRuns: 20, slugfestSide: 7, comebackDeficit: 5,
    })
  })

  it('keeps a floor under each, so a quiet league has no routs by two', () => {
    expect(leagueRecapContext(Array.from({ length: 6 }, () => final(1, 0)))).toEqual({
      blowoutMargin: 4, closeMargin: 1, bigInningRuns: 2, slugfestRuns: 12, slugfestSide: 6, comebackDeficit: 2,
    })
  })
})

describe('the stars and the feats', () => {
  const bat = (player_id: string, o: Partial<WpblBattingLine> = {}) => ({ player_id, team_id: AWAY, ab: 4, h: 0, r: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, bb: 0, so: 0, sb: 0, tb: 0, ...o }) as WpblBattingLine
  const pit = (player_id: string, o: Partial<WpblPitchingLine> = {}) => ({ player_id, team_id: AWAY, outs: 21, h: 0, r: 0, er: 0, bb: 0, so: 0, gs: 1, decision: null, ...o }) as WpblPitchingLine
  const [AWAY, HOME] = [...TEAMS.keys()]
  const win = { id: 'w', status: 'final', game_date: '2026-08-20', away_team_id: AWAY, home_team_id: HOME, away_score: 4, home_score: 2,
    away_line: [4, 0, 0, 0, 0, 0, 0].map((runs, i) => ({ inning: i + 1, runs })), home_line: [0, 2, 0, 0, 0, 0, 0].map((runs, i) => ({ inning: i + 1, runs })),
    away_hits: 7, home_hits: 5 } as unknown as WpblGame
  const of = (b: WpblBattingLine[], p: WpblPitchingLine[] = [], plays: WpblRecapPlay[] = [], g = win) => buildRecap(g, TEAMS, b, p, plays, id => id)!
  const two = [pit('x'), pit('y', { gs: 0 })]

  it('prints a batter\'s line with the biggest things first, three at most', () => {
    const line = (o: Partial<WpblBattingLine>) => battingStatline(bat('a', o))
    expect(line({ h: 3, hr: 2, rbi: 5, doubles: 1, r: 3, sb: 1 })).toBe('3-4, 2 HR, 5 RBI')
    expect(line({ h: 2, doubles: 2, rbi: 1, r: 2 })).toBe('2-4, 1 RBI, 2 2B')
    expect(line({ h: 2, doubles: 1, r: 2 })).toBe('2-4, 1 2B')
    expect(line({ h: 1, rbi: 1, r: 2 })).toBe('1-4, 1 RBI')
    expect(line({ h: 1, r: 2, sb: 3 })).toBe('1-4, 2 R, 3 SB')
    // A walk is said only when there is nothing else to say.
    expect(line({ ab: 2, bb: 2 })).toBe('0-2, 2 BB')
    expect(line({ h: 1, r: 1, bb: 2 })).toBe('1-4, 1 R')
    expect(line({ h: 1 })).toBe('1-4')
  })

  it('moves a line up for what helps and down for what hurts, and by how much', () => {
    const b = batStarScore(bat('a')), p = pitchStarScore(pit('a'))
    for (const k of ['tb', 'rbi', 'r', 'sb'] as const) expect(batStarScore(bat('a', { [k]: 2 })) - b, k).toBe(2)
    expect(batStarScore(bat('a', { bb: 2 })) - b).toBe(1)
    expect(pitchStarScore(pit('a', { outs: 24 })) - p).toBe(3)
    expect(pitchStarScore(pit('a', { so: 5 })) - p).toBeCloseTo(6, 9)
    expect(pitchStarScore(pit('a', { er: 2 })) - p).toBe(-4)
    for (const k of ['h', 'bb'] as const) expect(pitchStarScore(pit('a', { [k]: 5 })) - p, k).toBeCloseTo(-2, 9)
    expect(pitchStarScore(pit('a', { decision: 'W' })) - p).toBe(2)
    expect(pitchStarScore(pit('a', { decision: 'S' })) - p).toBe(3)
    expect(pitchStarScore(pit('a', { decision: 'L' })) - p).toBe(0)
  })

  it('ranks the stars by that, and lets in no pitcher who was hit, was brief or lost', () => {
    const names = (b: WpblBattingLine[], p: WpblPitchingLine[]) => of(b, p).stars.map(s => s.playerId)
    const bats = [bat('two', { h: 1, tb: 2 }), bat('nine', { h: 3, tb: 9 }), bat('five', { h: 2, tb: 5 })]
    expect(names(bats, [])).toEqual(['nine', 'five', 'two'])
    // A run driven in or scored without a hit is a line; nothing at all is not.
    expect(names([bat('none'), bat('rbi', { rbi: 1 }), bat('run', { r: 2 })], [])).toEqual(['run', 'rbi'])
    expect(names(bats, [pit('ace', { so: 9 })])[0]).toBe('ace')
    expect(names(bats, [pit('ace', { outs: 9, so: 1, er: 3, decision: 'W' })])).not.toContain('ace')
    expect(names(bats, [pit('ace', { outs: 9, so: 4 })])[0]).toBe('ace')
    expect(names(bats, [pit('ace', { outs: 8, so: 9 })])).not.toContain('ace')
    expect(names(bats, [pit('ace', { er: 3 })])).toContain('ace')
    expect(names(bats, [pit('ace', { er: 4 })])).not.toContain('ace')
    expect(names(bats, [pit('ace', { team_id: HOME, so: 9 })])).not.toContain('ace')
    expect(names(bats, [pit('closer', { outs: 3, so: 3, gs: 0, decision: 'S' })])).toContain('closer')
    // One player, one medal, for a pitcher who also hit.
    expect(names([...bats, bat('ace', { h: 2, tb: 3 })], [pit('ace', { so: 9 })])).toEqual(['ace', 'nine', 'five'])
  })

  it('names a cycle, a big day, a strikeout game and a complete game, and not the near misses', () => {
    const feats = (b: WpblBattingLine[], p: WpblPitchingLine[] = two) => of(b, p).feats
    const cycle = { h: 4, doubles: 1, triples: 1, hr: 1 }
    expect(feats([bat('a', { ...cycle, rbi: 4 })])).toEqual(['a hit for the cycle!'])
    for (const near of [{ ...cycle, h: 3 }, { ...cycle, doubles: 0 }, { ...cycle, triples: 0 }, { ...cycle, hr: 0 }]) expect(feats([bat('a', near)]), JSON.stringify(near)).toEqual([])
    expect(feats([bat('a', { h: 2, hr: 2, rbi: 3 }), bat('b', { h: 1, hr: 1, rbi: 4 }), bat('c', { h: 1, hr: 1, rbi: 3 })])).toEqual(['a: 2 HR, 3 RBI', 'b: 4 RBI'])
    expect(feats([], [pit('a', { so: 8 }), pit('b', { so: 7 })])).toEqual(['a: 8 K'])
    expect(feats([], [pit('a')])).toEqual(['a: complete game'])
    expect(feats([], [pit('a', { outs: 20 })])).toEqual([])
    expect(feats([], two)).toEqual([])
  })

  it('calls homers back to back only when nobody batted in between, for one team', () => {
    const play = (event_type: string, o: Partial<WpblRecapPlay> = {}) => ({ inning: 3, team_id: AWAY, event_type, narrative: 'X homered (0-0).', ...o }) as WpblRecapPlay
    const b2b = (...plays: WpblRecapPlay[]) => of([], two, plays).feats
    const said = ['Back-to-back homers in the 3rd']
    expect(b2b(play('home_run'), play('home_run'))).toEqual(said)
    expect(b2b(play('home_run'), play('stolen_base'), play('home_run'))).toEqual(said)
    expect(b2b(play('home_run'), play('single'), play('home_run'))).toEqual([])
    expect(b2b(play('home_run'), play('home_run', { team_id: HOME }))).toEqual([])
    expect(b2b(play('single'), play('home_run'))).toEqual([])
    expect(b2b(play('home_run'), play('single'))).toEqual([])
  })

  it('is no recap at all until there is a result and both teams are known', () => {
    for (const o of [{ status: 'live' }, { home_score: null }, { away_score: null }, { home_score: 4 }, { home_team_id: '?' }, { away_team_id: '?' }]) {
      expect(buildRecap({ ...win, ...o } as WpblGame, TEAMS, [], [], [], id => id), JSON.stringify(o)).toBeNull()
    }
  })
})

for (const season of archivedSeasons()) {
  describe(`every recap of ${season}`, () => {
    const games = archiveTable<WpblGame>('wpbl_games', [season])
    const finals = games.filter(g => g.status === 'final' && g.home_score !== g.away_score)
    const names = new Map(leagueTable<WpblPlayer>('wpbl_players').map(p => [p.id, p.name]))
    const box = { bat: archiveTable<WpblBattingLine>('wpbl_batting_lines', [season]), pit: archiveTable<WpblPitchingLine>('wpbl_pitching_lines', [season]) }
    const plays = archiveTable<WpblRecapPlay>('wpbl_game_plays', [season]) as (WpblRecapPlay & { game_id: string; sequence: number })[]
    const nameOf = (id: string) => names.get(id) ?? id
    const of = (g: WpblGame) => ({
      bat: box.bat.filter(l => l.game_id === g.id), pit: box.pit.filter(l => l.game_id === g.id),
      plays: plays.filter(p => p.game_id === g.id).sort((a, b) => a.sequence - b.sequence),
    })
    const all = finals.map(g => { const o = of(g); return { g, ...o, r: buildRecap(g, TEAMS, o.bat, o.pit, o.plays, nameOf, leagueRecapContext(games))! } })

    it('says nothing the line score contradicts', () => {
      expect(all.length).toBeGreaterThan(30)
      expect(all.flatMap(({ g, r }) => falsehoods(g, r))).toEqual([])
    })

    it('gives the stars, the decisions and the line score as the box score has them', () => {
      for (const { g, r, bat, pit } of all) {
        expect(r.stars.length).toBe(3)
        expect(r.stars[0].teamId, `${g.game_date}: a star from the losing side`).toBe(r.winner.id)
        expect(new Set(r.stars.map(s => s.playerId)).size).toBe(3)
        for (const s of r.stars) {
          const b = bat.find(l => l.player_id === s.playerId), p = pit.find(l => l.player_id === s.playerId)
          if (s.kind === 'bat') {
            expect(s.statline.startsWith(`${b!.h}-${b!.ab}`), s.statline).toBe(true)
            for (const [, n, k] of s.statline.matchAll(/(\d+) (HR|RBI|2B|R|SB|BB)\b/g)) {
              expect(Number(n), s.statline).toBe({ HR: b!.hr, RBI: b!.rbi, '2B': b!.doubles, R: b!.r, SB: b!.sb, BB: b!.bb }[k])
            }
          } else {
            expect(s.statline).toBe(`${Math.floor(p!.outs / 3)}.${p!.outs % 3} IP, ${p!.so} K, ${p!.er} ER`)
            // A losing arm, or one that was hit, is nobody's star.
            expect(p!.decision === 'S' || p!.team_id === r.winner.id, s.name).toBe(true)
            expect(p!.er).toBeLessThanOrEqual(3)
          }
        }
        expect(r.blurb).toContain(r.stars[0].name)
        expect(r.blurb).toContain(r.stars[0].statline)
        expect(r.decisions.map(d => [d.key, d.playerId])).toEqual((['W', 'L', 'S'] as const)
          .flatMap(k => { const p = pit.find(l => l.decision === k); return p ? [[k, p.player_id]] : [] }))
        expect(r.teamLine.map(t => [t.teamId, t.r, t.h, t.e])).toEqual([
          [g.away_team_id, g.away_score, g.away_hits, g.away_errors], [g.home_team_id, g.home_score, g.home_hits, g.home_errors],
        ])
      }
    })

    it('lists the feats that happened, and no others', () => {
      let n = 0
      for (const { r, bat, pit, plays: log } of all) {
        const want: string[] = []
        const loserHits = bat.filter(l => l.team_id === r.loser.id).reduce((t, l) => t + l.h, 0)
        if (loserHits === 0) want.push(`${r.winner.name} no-hit ${r.loser.name}!`)
        else if (r.loserScore === 0) want.push(`${r.winner.name} shutout`)
        for (const b of bat) {
          if (b.doubles && b.triples && b.hr && b.h > b.doubles + b.triples + b.hr) want.push(`${nameOf(b.player_id)} hit for the cycle!`)
          else if (b.hr > 1) want.push(`${nameOf(b.player_id)}: ${b.hr} HR${b.rbi ? `, ${b.rbi} RBI` : ''}`)
          else if (b.rbi > 3) want.push(`${nameOf(b.player_id)}: ${b.rbi} RBI`)
        }
        const b2b = r.feats.find(f => f.startsWith('Back-to-back'))
        if (b2b) {
          const inning = nth(b2b.slice(b2b.lastIndexOf(' ') + 1))
          expect(log.filter(p => p.inning === inning && p.event_type === 'home_run').length, b2b).toBeGreaterThan(0)
          want.push(b2b)
        }
        for (const p of pit) {
          if (p.so > 7) want.push(`${nameOf(p.player_id)}: ${p.so} K`)
          else if (pit.filter(o => o.team_id === p.team_id).length === 1 && p.outs >= r.innings * 3) want.push(`${nameOf(p.player_id)}: complete game`)
        }
        expect(r.feats).toEqual(want.slice(0, 5))
        n += r.feats.length
      }
      expect(n).toBeGreaterThan(20)
    })
  })
}
