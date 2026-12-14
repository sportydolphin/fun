import { describe, it, expect } from 'vitest'
import { clubFieldingInningLines, fieldingInningLines, inningPitchingLines, pitchTally, plateAppearanceLines, playTotals, runnerEvents, teamInningLines } from '../inningLines'
import type { LeagueGame, RunValuePlay } from '../types'
import { finderScoreText } from '../finder'
import { WPBL_LEAGUE } from '../../wpbl/league'

// The inning lines are the finder's third grain, so every number on one is a number a reader can
// ask about. These pin the parts that are not a plain count: outs read off the next row, a half
// split between pitchers, a walk-off, and the team in the field.

const game = (over: Partial<LeagueGame> = {}): LeagueGame => ({
  id: 'g1', game_date: '2026-08-10', status: 'final', game_type: 'R', counts_in_standings: true,
  home_team_id: 'home', away_team_id: 'away', home_score: 0, away_score: 1, ...over,
})

let sequence = 0
const play = (over: Partial<RunValuePlay>): RunValuePlay => ({
  game_id: 'g1', sequence: sequence++, inning: 1, half: 'top', team_id: 'away',
  batter_id: 'b', batter_name: 'Batter', pitcher_id: 'p1', pitcher_name: 'Starter',
  outs: 0, first_base: '', second_base: '', third_base: '', event_type: null, runs_scored: 0,
  narrative: null, pitch_sequence: null, ...over,
})
const k0 = () => play({ outs: 0, event_type: 'strikeout', pitch_sequence: 'KSS' })
const k = (outs: number, seq = 'KSS', over: Partial<RunValuePlay> = {}) =>
  play({ outs, event_type: 'strikeout', pitch_sequence: seq, ...over })

describe('inningPitchingLines', () => {
  it('counts an immaculate inning as three strikeouts on nine strikes', () => {
    const plays = [k(0, 'KSS'), k(1, 'SKS'), k(2, 'KKS'), play({ half: 'bottom', team_id: 'home', outs: 0, event_type: 'groundout', pitch_sequence: 'P', pitcher_id: 'q' })]
    const [line] = inningPitchingLines(WPBL_LEAGUE, plays, [game()])
    expect(line).toMatchObject({ player_id: 'p1', inning: 1, half: 'top', so: 3, bf: 3, outs: 3, pitches: 9, strikes: 9 })
  })

  it('files the line under the team in the field, not the one batting', () => {
    const lines = inningPitchingLines(WPBL_LEAGUE, [
      k(0), play({ half: 'bottom', team_id: 'home', pitcher_id: 'q', event_type: 'walk', pitch_sequence: 'BBBB' }),
    ], [game()])
    expect(lines.find(l => l.half === 'top')!.team_id).toBe('home')
    expect(lines.find(l => l.half === 'bottom')!.team_id).toBe('away')
  })

  it('splits a half-inning between pitchers and credits each with their own plays', () => {
    const plays = [
      play({ outs: 0, event_type: 'walk', pitch_sequence: 'BBBB' }),
      k(0),
      k(1, 'SSS', { pitcher_id: 'p2', pitcher_name: 'Reliever' }),
      k(2, 'KKS', { pitcher_id: 'p2', pitcher_name: 'Reliever' }),
      play({ half: 'bottom', team_id: 'home', pitcher_id: 'q', event_type: 'groundout', pitch_sequence: 'P' }),
    ]
    const lines = inningPitchingLines(WPBL_LEAGUE, plays, [game()])
    expect(lines.find(l => l.player_id === 'p1')).toMatchObject({ so: 1, bb: 1, bf: 2, outs: 1, pitches: 7, strikes: 3 })
    expect(lines.find(l => l.player_id === 'p2')).toMatchObject({ so: 2, bf: 2, outs: 2 })
    // Each line opens Game Center on its own pitcher's first play, not the inning's.
    expect(lines.find(l => l.player_id === 'p1')!.sequence).toBe(plays[0].sequence)
    expect(lines.find(l => l.player_id === 'p2')!.sequence).toBe(plays[2].sequence)
  })

  it('reads a double play and a caught stealing off the next row', () => {
    const plays = [
      play({ outs: 0, event_type: 'single', pitch_sequence: 'P' }),
      play({ outs: 0, event_type: 'groundout', pitch_sequence: 'BP' }),
      play({ outs: 2, event_type: 'single', pitch_sequence: 'P' }),
      play({ outs: 2, event_type: 'caught_stealing', pitch_sequence: null }),
      play({ half: 'bottom', team_id: 'home', pitcher_id: 'q', event_type: 'groundout', pitch_sequence: 'P' }),
    ]
    const line = inningPitchingLines(WPBL_LEAGUE, plays, [game()]).find(l => l.player_id === 'p1')!
    expect(line).toMatchObject({ bf: 3, h: 2, outs: 3, pitches: 4 })
  })

  it('credits no out to the play that ends a game on a walk-off', () => {
    const plays = [
      play({ half: 'bottom', team_id: 'home', outs: 1, event_type: 'home_run', pitch_sequence: 'BP', runs_scored: 0 }),
    ]
    const [line] = inningPitchingLines(WPBL_LEAGUE, plays, [game({ home_score: 1, away_score: 0 })])
    // WPBL's feed leaves the batter out of `runs_scored`, so the solo home run's run comes from
    // the league's `runsOnPlay`, never the raw column.
    expect(line).toMatchObject({ outs: 0, h: 1, hr: 1, r: 1, team_id: 'away' })
  })

  it('takes the last half-inning of a game the home side lost to end on three outs', () => {
    const plays = [play({ half: 'bottom', team_id: 'home', outs: 2, event_type: 'flyout', pitch_sequence: 'P' })]
    const [line] = inningPitchingLines(WPBL_LEAGUE, plays, [game()])
    expect(line.outs).toBe(1)
  })

  it('opens on the first at-bat, past a substitution, and counts a mid-at-bat row once', () => {
    const plays = [
      play({ outs: 0, event_type: 'unknown', narrative: 'Reliever to p.', pitch_sequence: null }),
      play({ outs: 0, batter_id: 'kim', event_type: 'single', pitch_sequence: 'KP' }),
      // The balk that scores a run mid-at-bat, then the same batter's whole at-bat.
      play({ outs: 0, batter_id: 'lee', event_type: 'unknown', pitch_sequence: 'BB', runs_scored: 1 }),
      play({ outs: 0, batter_id: 'lee', event_type: 'walk', pitch_sequence: 'BBBB' }),
      play({ half: 'bottom', team_id: 'home', pitcher_id: 'q', event_type: 'groundout', pitch_sequence: 'P' }),
    ]
    const line = inningPitchingLines(WPBL_LEAGUE, plays, [game()]).find(l => l.player_id === 'p1')!
    expect(line.sequence).toBe(plays[1].sequence)
    expect(line).toMatchObject({ bf: 2, pitches: 6, bb: 1, r: 1 })
  })

  it('skips a play whose game is not held, and one with no pitcher', () => {
    const lines = inningPitchingLines(WPBL_LEAGUE, [
      k(0, 'KSS', { game_id: 'elsewhere' }),
      k(0, 'KSS', { pitcher_id: null }),
    ], [game()])
    expect(lines).toEqual([])
  })
})

describe('plateAppearanceLines', () => {
  // The scorer's own RBI, off the narrative: summed per batter, the runs on the play gave 2026 586 RBI
  // against the box scores' 552, every one of the extra a run an error or a double play let in.
  it('reads the RBI the scorer wrote, not the runs that scored', () => {
    const [two, err, solo, none] = plateAppearanceLines(WPBL_LEAGUE, [
      play({ batter_id: 'b1', event_type: 'single', pitch_sequence: 'P', runs_scored: 2, narrative: 'Ann Lee singled to left field, 2 RBI (0-0); Bo Diaz scored; Cy Fox scored.' }),
      play({ batter_id: 'b2', event_type: 'single', pitch_sequence: 'P', runs_scored: 2, narrative: 'Ann Lee singled to shortstop, RBI (0-0); Bo Diaz scored on a throwing error by ss; Cy Fox scored.' }),
      play({ batter_id: 'b3', event_type: 'home_run', pitch_sequence: 'P', runs_scored: 0, narrative: 'Ann Lee homered to left field, RBI (0-0).' }),
      play({ batter_id: 'b4', event_type: 'unknown', pitch_sequence: 'P', runs_scored: 1, narrative: 'Ann Lee reached first on an error by 3b (0-0); Bo Diaz scored, unearned.' }),
    ], [game()])
    expect([two.rbi, err.rbi, solo.rbi, none.rbi]).toEqual([2, 1, 1, 0])
    expect([two.runs, err.runs, solo.runs, none.runs]).toEqual([2, 2, 1, 1])
  })

  it('reads the count before the last pitch, with the foul rule', () => {
    // B, K, F, F, F, then in play: 1-2 when the ball was hit, since a foul with two strikes is no strike.
    const [pa] = plateAppearanceLines(WPBL_LEAGUE, [play({ batter_id: 'kim', event_type: 'home_run', pitch_sequence: 'BKFFFP' })], [game()])
    expect(pa).toMatchObject({ balls: 1, scount: 2, pitches: 6, fouls: 3, strikes: 5, hr: 1, h: 1, tb: 4, event: 'HR', runs: 1 })
    const [k] = plateAppearanceLines(WPBL_LEAGUE, [k0()], [game()])
    expect(k).toMatchObject({ balls: 0, scount: 2, so: 1, event: 'K' })
  })

  // The feed's bare "out" is mostly a double play; "Out" said less than the narrative (Dec 8, 2026).
  it('codes a bare out from its narrative', () => {
    const lines = plateAppearanceLines(WPBL_LEAGUE, [
      play({ batter_id: 'a', event_type: 'out', pitch_sequence: 'P', narrative: 'Ann Lee grounded into double play, ss to 2b to 1b (0-0).' }),
      play({ batter_id: 'b', event_type: 'out', pitch_sequence: 'P', narrative: 'Bo Diaz lined into double play, 2b to 1b (0-0).' }),
      play({ batter_id: 'c', event_type: 'out', pitch_sequence: 'P', narrative: 'Cy Fox out at first 3b to 1b (0-0).' }),
      play({ batter_id: 'd', event_type: 'out', pitch_sequence: 'P', narrative: 'Di Park out on a bunt (0-0).' }),
    ], [game()])
    expect(lines.map(l => l.event)).toEqual(['GDP', 'LDP', 'GO', 'Out'])
  })

  // The count's splits (Dec 2026): the hitter's counts, the pitcher's, even, and a full count as none.
  it('splits the count before the last pitch the way splits pages do', () => {
    const split = (seq: string) => {
      const [pa] = plateAppearanceLines(WPBL_LEAGUE, [play({ event_type: 'single', pitch_sequence: seq })], [game()])
      return [pa.ahead, pa.even, pa.behind, pa.after10, pa.after01]
    }
    expect(split('BBKP')).toEqual([1, 0, 0, 1, 0]) // 2-1
    expect(split('P')).toEqual([0, 1, 0, 0, 0]) // 0-0, first pitch
    expect(split('BKP')).toEqual([0, 1, 0, 1, 0]) // 1-1
    expect(split('KFP')).toEqual([0, 0, 1, 0, 1]) // 0-2
    expect(split('FBFP')).toEqual([0, 0, 1, 0, 1]) // 1-2
    expect(split('BBBKKP')).toEqual([0, 0, 0, 1, 0]) // 3-2: its own split
    // No letters: the count the narrative ends on, as an intentional walk's "(0-0)".
    const [ibb] = plateAppearanceLines(WPBL_LEAGUE, [play({ event_type: 'walk', narrative: 'Ann Lee intentionally walked (0-0).' })], [game()])
    expect([ibb.ahead, ibb.even, ibb.behind]).toEqual([0, 1, 0])
  })

  it('counts each time a batter faces a pitcher, and what the trip before was', () => {
    const lines = plateAppearanceLines(WPBL_LEAGUE, [
      play({ inning: 1, batter_id: 'a', event_type: 'walk', pitch_sequence: 'BBBB' }),
      play({ inning: 1, outs: 0, first_base: 'A', batter_id: 'b', event_type: 'home_run', pitch_sequence: 'P', runs_scored: 1 }),
      play({ inning: 1, batter_id: 'c', event_type: 'single', pitch_sequence: 'P' }),
      // A new pitcher: a fresh look for the batter, and the hit before was not off this one.
      play({ inning: 1, batter_id: 'd', pitcher_id: 'p2', event_type: 'groundout', pitch_sequence: 'P' }),
      play({ inning: 3, batter_id: 'a', pitcher_id: 'p1', event_type: 'strikeout', pitch_sequence: 'SSS' }),
      play({ inning: 3, batter_id: 'a', pitcher_id: 'p2', event_type: 'groundout', pitch_sequence: 'P' }),
      play({ inning: 5, batter_id: 'a', pitcher_id: 'p1', event_type: 'groundout', pitch_sequence: 'P' }),
    ], [game()])
    expect(lines.map(l => l.tto)).toEqual([1, 1, 1, 1, 2, 1, 3])
    expect(lines.map(l => [l.afterbb, l.afterhr, l.afterh])).toEqual([
      [0, 0, 0], [1, 0, 0], [0, 1, 1], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0],
    ])
  })

  it('reads the outs and runners it began with, and files both teams', () => {
    const [pa] = plateAppearanceLines(WPBL_LEAGUE, [play({ outs: 2, first_base: 'A', second_base: '', third_base: 'C', event_type: 'walk', pitch_sequence: 'BBBB' })], [game()])
    expect(pa).toMatchObject({ paouts: 2, on: 2, risp: 1, bb: 1, batting_team: 'away', fielding_team: 'home', balls: 3, scount: 0 })
  })

  it('skips rows that are not a plate appearance, and the start of the next one', () => {
    const pas = plateAppearanceLines(WPBL_LEAGUE, [
      play({ event_type: 'stolen_base', pitch_sequence: null }),
      play({ batter_id: 'lee', event_type: 'unknown', pitch_sequence: 'BB', runs_scored: 1 }),
      play({ batter_id: 'lee', event_type: 'walk', pitch_sequence: 'BBBB' }),
    ], [game()])
    expect(pas).toHaveLength(1)
    expect(pas[0].bb).toBe(1)
  })

  it('marks the walk-off, and only the play that won it', () => {
    const plays = [
      play({ half: 'bottom', team_id: 'home', outs: 0, event_type: 'single', pitch_sequence: 'P' }),
      play({ half: 'bottom', team_id: 'home', outs: 0, event_type: 'double', pitch_sequence: 'BP', runs_scored: 1 }),
      play({ half: 'bottom', team_id: 'home', outs: 0, event_type: 'unknown', narrative: 'Sub to pr.', pitch_sequence: null }),
    ]
    const pas = plateAppearanceLines(WPBL_LEAGUE, plays, [game({ home_score: 1, away_score: 0 })])
    expect(pas.map(p => p.walkoff)).toEqual([0, 1])
    expect(plateAppearanceLines(WPBL_LEAGUE, plays, [game({ home_score: 1, away_score: 3 })]).every(p => p.walkoff === 0)).toBe(true)
  })

  // Each a different batter: one batter's rows in a row with the same pitches read as one at-bat.
  let n = 0
  const up = () => ({ batter_id: `b${n++}` })

  it('counts a run of home runs once, on its last plate appearance, and never across a half', () => {
    const hr = (over: Partial<RunValuePlay> = {}) => play({ event_type: 'home_run', pitch_sequence: 'P', ...up(), ...over })
    const pas = plateAppearanceLines(WPBL_LEAGUE, [
      hr(), hr(), hr(), k(0),
      hr({ outs: 1 }),
      // A new half: the team batting changed, so this is no fourth in a row.
      hr({ half: 'bottom', team_id: 'home', pitcher_id: 'q' }),
    ], [game()])
    expect(pas.map(p => p.hrrow)).toEqual([0, 0, 3, 0, 1, 1])
  })

  it("runs a pitcher's strikeouts and batters retired across innings, and an error ends the retired run", () => {
    const pas = plateAppearanceLines(WPBL_LEAGUE, [
      k(0, 'KSS', up()), k(1, 'KSS', up()), k(2, 'KSS', up()),
      play({ half: 'bottom', team_id: 'home', pitcher_id: 'q', event_type: 'groundout', pitch_sequence: 'P', ...up() }),
      play({ inning: 2, outs: 0, event_type: 'flyout', pitch_sequence: 'P', ...up() }),
      // An infield fly arrives as `unknown`, and is an out all the same.
      play({ inning: 2, outs: 1, event_type: 'unknown', pitch_sequence: 'B', narrative: 'Ann infield fly to ss.', ...up() }),
      // Safe on an error: also `unknown`, but no out was made.
      play({ inning: 2, outs: 2, event_type: 'unknown', pitch_sequence: 'P', narrative: 'Bea reached first on an error by 3b.', ...up() }),
      k(2, 'SSS', { inning: 2, ...up() }),
    ], [game()])
    const mine = pas.filter(p => p.pitcher_id === 'p1')
    expect(mine.map(p => p.krow)).toEqual([0, 0, 3, 0, 0, 0, 1])
    expect(mine.map(p => p.retired)).toEqual([0, 0, 0, 0, 5, 0, 1])
  })
})

describe('teamInningLines', () => {
  it('files a half-inning under the team batting, with its two-out runs', () => {
    const plays = [
      play({ outs: 0, event_type: 'single', pitch_sequence: 'P' }),
      play({ outs: 0, event_type: 'strikeout', pitch_sequence: 'KSS' }),
      play({ outs: 1, event_type: 'walk', pitch_sequence: 'BBBB' }),
      play({ outs: 1, event_type: 'flyout', pitch_sequence: 'P' }),
      play({ outs: 2, event_type: 'home_run', pitch_sequence: 'BP', runs_scored: 2 }),
      play({ outs: 2, event_type: 'groundout', pitch_sequence: 'P' }),
      play({ half: 'bottom', team_id: 'home', pitcher_id: 'q', event_type: 'groundout', pitch_sequence: 'P' }),
    ]
    const [top] = teamInningLines(WPBL_LEAGUE, plays, [game()])
    expect(top).toMatchObject({ team_id: 'away', half: 'top', r: 3, r2: 3, h: 2, hr: 1, tb: 5, bb: 1, so: 1, ab: 5, sequence: plays[0].sequence })
    // Plate appearances as the finder sums them on a batting line.
    expect(top.ab + top.bb + top.hbp + top.sf + top.sh).toBe(6)
  })

  it('takes catcher\'s interference for a trip and not an at-bat', () => {
    const ci = play({ outs: 0, event_type: 'unknown', pitch_sequence: 'BBP', narrative: "Batter reached on catcher's interference (2-0 BB)." })
    const out = play({ outs: 0, event_type: 'groundout', pitch_sequence: 'P', narrative: 'Batter grounded out to ss (0-0).' })
    const pas = plateAppearanceLines(WPBL_LEAGUE, [ci, out], [game()])
    expect(pas.map(l => l.ci)).toEqual([1, 0])
    const [top] = teamInningLines(WPBL_LEAGUE, [ci, out], [game()])
    // Like the box score, which has no column for it.
    expect(top.ab).toBe(1)
  })

  it('reads the score the half began in, and whether it took the lead', () => {
    const plays = [
      play({ inning: 1, half: 'top', outs: 0, event_type: 'home_run', pitch_sequence: 'P' }),
      play({ inning: 1, half: 'top', outs: 0, event_type: 'home_run', pitch_sequence: 'P' }),
      play({ inning: 1, half: 'bottom', team_id: 'home', pitcher_id: 'q', outs: 0, event_type: 'home_run', pitch_sequence: 'P' }),
      play({ inning: 2, half: 'top', outs: 0, event_type: 'groundout', pitch_sequence: 'P' }),
      play({ inning: 2, half: 'bottom', team_id: 'home', pitcher_id: 'q', outs: 0, event_type: 'double', pitch_sequence: 'P' }),
      play({ inning: 2, half: 'bottom', team_id: 'home', pitcher_id: 'q', outs: 0, event_type: 'home_run', pitch_sequence: 'P', runs_scored: 1 }),
    ]
    const lines = teamInningLines(WPBL_LEAGUE, plays, [game({ home_score: 3, away_score: 2 })])
    expect(lines.map(l => [l.inning, l.half, l.r, l.trail, l.tooklead])).toEqual([
      [1, 'top', 2, 0, 1], [1, 'bottom', 1, 2, 0], [2, 'top', 0, 0, 0], [2, 'bottom', 2, 1, 1],
    ])
    // Each team's own runs first; the last half's score after is the final, 3–2 for the home team.
    expect(lines.map(l => l.start)).toEqual([{ us: 0, them: 0 }, { us: 0, them: 2 }, { us: 2, them: 1 }, { us: 1, them: 2 }])
    const last = lines[3]
    expect(finderScoreText({ before: [last.start!.us, last.start!.them], after: [last.start!.us + last.r, last.start!.them] })).toBe('1–2 → 3–2')
  })
})

// The runners' rows: no pitches and no batter's event, so only the narrative and the row's own event
// say what happened, and the box score's counts are what they must add up to.
describe('the runners rows', () => {
  it('counts both steals of a double steal, and a pickoff but not a throw over', () => {
    expect(runnerEvents({ event_type: 'stolen_base', narrative: 'Ashton Lansdell stole second; Ayuri Shimano stole third.' }).sb).toBe(2)
    expect(runnerEvents({ event_type: 'out', narrative: 'Denver Bryant advanced to second; Hyeonah Kim out at second c to ss, picked off.' }).pk).toBe(1)
    expect(runnerEvents({ event_type: 'unknown', narrative: 'Mo Davis Failed pickoff attempt.' }).pk).toBe(0)
    expect(runnerEvents({ event_type: 'unknown', narrative: 'Andreanne Leblanc advanced to second on a balk.' }).bk).toBe(1)
  })

  it('credits them to the pitcher on the mound and the team batting', () => {
    const plays = [
      play({ outs: 0, event_type: 'single', pitch_sequence: 'P' }),
      play({ outs: 0, event_type: 'stolen_base', narrative: 'Runner stole second.' }),
      play({ outs: 0, event_type: 'wild_pitch', narrative: 'Runner advanced to third on a wild pitch.' }),
      k(0, 'KSS', { batter_id: 'b2' }), k(1, 'KSS', { batter_id: 'b3' }), k(2, 'KSS', { batter_id: 'b4' }),
    ]
    const [pitcher] = inningPitchingLines(WPBL_LEAGUE, plays, [game()])
    expect(pitcher).toMatchObject({ sb: 1, wp: 1, cs: 0, so: 3, bf: 4 })
    const [club] = teamInningLines(WPBL_LEAGUE, plays, [game()])
    expect(club).toMatchObject({ team_id: 'away', sb: 1, cs: 0, h: 1 })
  })
})


// A fielder's half-inning: the position the log charges, placed on whoever held it at that play.
describe('fieldingInningLines', () => {
  const src = (extra: { game_id: string; team_id: string; player_id: string; position: string; started: boolean }[] = []) => ({
    starts: [
      { game_id: 'g1', team_id: 'home', player_id: 'ss1', position: 'ss', started: true },
      { game_id: 'g1', team_id: 'home', player_id: 'lf1', position: 'lf/p', started: true },
      { game_id: 'g1', team_id: 'home', player_id: '2b1', position: '2b', started: true },
      { game_id: 'g1', team_id: 'home', player_id: '1b1', position: '1b', started: true },
      ...extra,
    ],
    byName: (n: string) => ({ 'Jua Park': 'park', 'Lee Fox': 'lf1' } as Record<string, string>)[n] ?? null,
    teamOf: (_g: string, p: string) => (['park', 'lf1', 'ss1', '2b1', '1b1'].includes(p) ? 'home' : null),
  })

  it('charges each error once to the fielder at that position, and every fielder in a double play', () => {
    const plays = [
      play({ outs: 0, event_type: 'unknown', narrative: 'Jo Doe reached on a throwing error by ss, advanced to second on the error.' }),
      play({ outs: 0, event_type: 'unknown', narrative: 'Al Roe reached first on a dropped fly by lf.' }),
      play({ outs: 0, event_type: 'groundout', pitch_sequence: 'P', narrative: 'Bo Poe grounded into double play ss to 2b to 1b.' }),
    ]
    const lines = fieldingInningLines(plays, [game()], src())
    const by = (id: string) => lines.find(l => l.player_id === id)
    expect(by('ss1')).toMatchObject({ team_id: 'home', pos: 6, e: 1, dp: 1 })
    expect(by('lf1')).toMatchObject({ pos: 7, e: 1, dp: 0 })
    expect(by('2b1')).toMatchObject({ dp: 1 })
    expect(by('1b1')).toMatchObject({ dp: 1 })
  })

  it('follows a change in the field, and gives the mound to the pitcher of the play', () => {
    const plays = [
      play({ event_type: 'unknown', narrative: 'Jua Park to ss for Sam Ess.' }),
      play({ outs: 0, event_type: 'unknown', narrative: 'Jo Doe reached on an error by ss.' }),
      play({ outs: 0, event_type: 'unknown', pitcher_id: 'pit', narrative: 'Al Roe safe on a throwing error by p.' }),
    ]
    const lines = fieldingInningLines(plays, [game()], src())
    expect(lines.find(l => l.player_id === 'park')).toMatchObject({ e: 1, pos: 6 })
    expect(lines.find(l => l.player_id === 'ss1')).toBeUndefined()
    expect(lines.find(l => l.player_id === 'pit')).toMatchObject({ e: 1, pos: 1 })
  })

  it('reads putouts and assists the way the box score credits them', () => {
    const plays = [
      play({ outs: 0, event_type: 'flyout', pitch_sequence: 'P', narrative: 'Jo Doe flied out to lf (0-0).' }),
      play({ outs: 1, event_type: 'groundout', pitch_sequence: 'P', narrative: 'Al Roe grounded out to ss (1-0 B).' }),
      play({ outs: 2, event_type: 'out', pitch_sequence: 'P', narrative: 'Bo Poe grounded into double play ss to 2b to 1b (0-0); Cy Loe out on the play.' }),
    ]
    const by = (id: string) => fieldingInningLines(plays, [game()], src()).find(l => l.player_id === id)
    expect(by('lf1')).toMatchObject({ po: 1, a: 0 })
    // A ground ball to short: her assist, first base's putout. In the 6-4-3, short and second assist,
    // second and first put out.
    expect(by('ss1')).toMatchObject({ po: 0, a: 2 })
    expect(by('2b1')).toMatchObject({ po: 1, a: 1 })
    expect(by('1b1')).toMatchObject({ po: 2, a: 0 })
  })

  it('counts every charge on the team’s line, placed or not', () => {
    const plays = [
      play({ outs: 0, event_type: 'unknown', narrative: 'Jo Doe reached on an error by cf.' }),
      play({ outs: 0, event_type: 'unknown', narrative: 'Al Roe reached on a throwing error by ss.' }),
    ]
    expect(clubFieldingInningLines(plays, [game()], src())).toEqual([expect.objectContaining({ team_id: 'home', e: 2, pos: 0 })])
  })

  it('credits nobody at a position it cannot place', () => {
    const plays = [play({ outs: 0, event_type: 'unknown', narrative: 'Jo Doe reached on an error by cf.' })]
    expect(fieldingInningLines(plays, [game()], src())).toEqual([])
  })
})

describe('the runner a clause names', () => {
  it('is the batter of that team and game whose name the clause starts with, the longest first', () => {
    const plays = [
      play({ batter_id: 'k1', batter_name: 'Kim', event_type: 'single', pitch_sequence: 'P' }),
      play({ batter_id: 'k2', batter_name: 'Hyeonah Kim', event_type: 'single', pitch_sequence: 'P' }),
      play({ batter_id: 'd1', batter_name: 'Denver Bryant', event_type: 'walk', pitch_sequence: 'BBBB' }),
      play({ event_type: 'out', narrative: 'Denver Bryant advanced to second; Hyeonah Kim out at second c to ss, picked off.' }),
    ]
    const totals = playTotals(WPBL_LEAGUE, plays, [game()])
    expect(totals.get('g1|k2')).toMatchObject({ pko: 1 })
    expect(totals.get('g1|k1')?.pko ?? 0).toBe(0)
    expect(totals.get('g1|d1')?.pko ?? 0).toBe(0)
  })

  it('reads accents either way, and a steal of home', () => {
    const plays = [
      play({ batter_id: 'm1', batter_name: 'Maïka Dumais', event_type: 'single', pitch_sequence: 'P' }),
      play({ event_type: 'stolen_base', narrative: 'Maika Dumais stole home.' }),
    ]
    expect(playTotals(WPBL_LEAGUE, plays, [game()]).get('g1|m1')).toMatchObject({ sbh: 1 })
  })

  it('names nobody for a runner who never batted', () => {
    const plays = [play({ event_type: 'out', narrative: 'Pinch Runner out at first p to 1b, picked off.' })]
    expect([...playTotals(WPBL_LEAGUE, plays, [game()]).values()].some(t => t.pko > 0)).toBe(false)
  })
})

describe('playTotals', () => {
  it('credits a pickoff to the pitcher and the pitches to the batter', () => {
    const plays = [
      play({ outs: 0, event_type: 'walk', pitch_sequence: 'BBFBB', batter_id: 'x' }),
      play({ outs: 0, event_type: 'out', narrative: 'Runner out at first p to 1b, picked off.' }),
    ]
    const totals = playTotals(WPBL_LEAGUE, plays, [game()])
    expect(totals.get('g1|x')).toMatchObject({ pitches: 5 })
    expect(totals.get('g1|p1')).toMatchObject({ pk: 1 })
  })
})

// RetroWPBL's details ride on the row that ends the plate appearance; a batter's and a pitcher's
// totals are kept apart, since one player can bat and pitch in the same game.
describe('RetroWPBL details', () => {
  const details = (over: Partial<NonNullable<RunValuePlay['details']>> = {}) => ({
    battedBall: null, pickoffThrows: 0, runnerGoing: 0, autoBalls: 0, autoStrikes: 0, ...over,
  })
  it('flags the batted ball, counts foul tips, and sums both sides', () => {
    const plays = [
      play({ batter_id: 'x', event_type: 'single', pitch_sequence: 'TBP', details: details({ battedBall: 'L', pickoffThrows: 2, runnerGoing: 1 }) }),
      play({ batter_id: 'x', event_type: 'groundout', outs: 0, pitch_sequence: 'P', details: details({ battedBall: 'G' }) }),
      play({ batter_id: 'y', event_type: 'flyout', outs: 1, pitch_sequence: 'P' }),
    ]
    const pas = plateAppearanceLines(WPBL_LEAGUE, plays, [game()])
    expect(pas[0]).toMatchObject({ ld: 1, gb: 0, ftip: 1, pkt: 2, going: 1, strikes: 2 })
    expect(pas[1]).toMatchObject({ gb: 1, ld: 0 })
    // No details: none of each, not a guess from the event.
    expect(pas[2]).toMatchObject({ gb: 0, ld: 0, fb: 0, pu: 0 })
    const totals = playTotals(WPBL_LEAGUE, plays, [game()])
    expect(totals.get('g1|x')).toMatchObject({ lds: 1, gbs: 1, ftips: 1, gba: 0 })
    expect(totals.get('g1|p1')).toMatchObject({ lda: 1, gba: 1, fba: 0, ftipa: 1, pkt: 2, lds: 0 })
  })
})

// What the pitches were (Dec 2026), off the league's letters: K is a called strike (the feed labels it
// "unknown"), S and T swinging, and a swing is anything swung at, a ball in play included.
describe('pitch outcomes', () => {
  it('counts each kind at every grain, for the batter and against the pitcher', () => {
    const plays = [
      play({ batter_id: 'x', event_type: 'single', outs: 0, pitch_sequence: 'KSBFTP' }),
      play({ batter_id: 'y', event_type: 'strikeout', outs: 0, pitch_sequence: 'KKS' }),
    ]
    const pas = plateAppearanceLines(WPBL_LEAGUE, plays, [game()])
    expect(pas[0]).toMatchObject({ swstr: 2, cstr: 1, swings: 4, fouls: 1 })
    expect(pas[1]).toMatchObject({ swstr: 1, cstr: 2, swings: 1, fouls: 0 })
    expect(inningPitchingLines(WPBL_LEAGUE, plays, [game()])[0]).toMatchObject({ swstr: 3, cstr: 3, swings: 5, fouls: 1 })
    const totals = playTotals(WPBL_LEAGUE, plays, [game()])
    expect(totals.get('g1|x')).toMatchObject({ tally: { swstr: 2, cstr: 1, swings: 4, fouls: 1 }, tallyA: { swstr: 0 } })
    expect(totals.get('g1|p1')).toMatchObject({ tallyA: { swstr: 3, cstr: 3, swings: 5, fouls: 1, kswing: 1 } })
  })
})

// How a strikeout ended and the counts an at-bat reached (Dec 2026): after each pitch, the foul rule
// applied, so a foul at two strikes keeps the count and is a two-strike foul.
describe('pitchTally', () => {
  const tally = (seq: string, ev: string | null = null) => pitchTally(WPBL_LEAGUE, seq, ev)
  it('reads looking and swinging off the last pitch', () => {
    expect(tally('KKK', 'strikeout')).toMatchObject({ klook: 1, kswing: 0, c02: 1, fpk: 1, fps: 0 })
    expect(tally('KKT', 'strikeout')).toMatchObject({ klook: 0, kswing: 1 })
    expect(tally('KKK', 'walk')).toMatchObject({ klook: 0, kswing: 0 })
  })
  it('reads the counts reached and the swings in them', () => {
    expect(tally('BBBSFFP')).toMatchObject({ c30: 1, sw30: 1, fullc: 1, foul2: 1, fps: 0, swings: 4 })
    expect(tally('BBBB')).toMatchObject({ c30: 1, fullc: 0, sw30: 0 })
    expect(tally('P')).toMatchObject({ fps: 1, fpk: 1, swings: 1 })
  })
})
