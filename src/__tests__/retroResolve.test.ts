import { describe, it, expect } from 'vitest'
// The cron scripts themselves, not copies: see retroSync.test.ts for why.
import {
  feedSequence, sequenceCounts, countBracket, possible, pitchEnding, retroOutcome, feedOutcome,
  feedEventType, runnersHome, theirPlateAppearances, ourPlateAppearances, pairHalf, resolvePA,
  batterClause, fieldingOf, betweenPitches, advanceFromEmptyBase, resolveHalf, LEAGUE_HOLDS, scorerNotes, runnerRows,
} from '../../scripts/resolve-wpbl-retro.mjs'
import { parseCwevent } from '../../scripts/chadwick.mjs'
import { cweventShortfall } from '../../scripts/sync-wpbl-retro.mjs'
import { splitEvent, advances, runnersHome as fillRunnersHome } from '../../scripts/fill-wpbl-play-gaps.mjs'
import { PITCH_CODES } from '../wpbl/league'
import { readSequence } from '../wpbl/derive/pitches'

// RetroWPBL became the final layer over the league feed on Dec 1, 2026. Its plays are read through
// Chadwick's cwevent fields, so these build events the way cwevent writes them: every value a
// string, flags 'T' or 'F'.
type Ev = Record<string, string>
const ev = (over: Ev): Ev => ({
  GAME_ID: 'G', EVENT_ID: '1', INN_CT: '1', BAT_HOME_ID: '0', BAT_ID: 'bat1', PIT_ID: 'pit1',
  EVENT_TX: 'S8/L', EVENT_CD: '20', BAT_EVENT_FL: 'T', H_CD: '1', SH_FL: 'F', SF_FL: 'F', RBI_CT: '0',
  BAT_DEST_ID: '1', RUN1_DEST_ID: '0', RUN2_DEST_ID: '0', RUN3_DEST_ID: '0', BASE1_RUN_ID: '',
  BASE2_RUN_ID: '', BASE3_RUN_ID: '', BATTEDBALL_CD: 'L', BUNT_FL: 'F', FOUL_FL: 'F',
  BATTEDBALL_LOC_TX: '', FLD_CD: '8', ERR1_FLD_CD: '0', BAT_SAFE_ERR_FL: 'F', DP_FL: 'F',
  PITCH_SEQ_TX: 'CX', INN_END_FL: 'F',
  ...over,
})

describe('feedSequence', () => {
  it('maps Retrosheet pitches into the feed alphabet, foul tips kept as T', () => {
    expect(feedSequence('CBFTX')?.seq).toBe('KBFTP')
    expect(feedSequence('BIVPH')?.seq).toBe('BBBBH')
  })

  it('takes pickoffs, a runner going and markers out of the sequence and counts them', () => {
    // Retrosheet repeats a PA's pitches on every record in it, which is why only the PA's last
    // record is read: counting every record gave 381 pickoffs where there were 298.
    const f = feedSequence('11B+1>C.N*BX')
    expect(f?.seq).toBe('BKBP')
    expect(f?.pickoffs).toEqual({ 1: 2, 2: 0, 3: 0, c: 1 })
    expect(f?.going).toBe(1)
    expect(f?.noPitches).toBe(1)
  })

  it('counts automatic balls and strikes but keeps them in the count', () => {
    const f = feedSequence('CVBAB')
    expect(f?.seq).toBe('KBBKB')
    expect(f?.autoBalls).toBe(1)
    expect(f?.autoStrikes).toBe(1)
  })

  it('makes a two-strike foul bunt strike three', () => {
    expect(feedSequence('LCL')?.seq).toBe('FKS')
  })

  it('refuses a pitch letter Retrosheet does not define', () => {
    expect(feedSequence('BUX')).toBeNull()
  })
})

describe('the count, as the feed writes it', () => {
  it('counts a hit batter as a ball and stops fouls at two strikes', () => {
    expect(sequenceCounts('KBBFFFBB')).toEqual({ balls: 4, strikes: 2, fouls: 3 })
    expect(sequenceCounts('FFFH')).toEqual({ balls: 1, strikes: 2, fouls: 3 })
    expect(sequenceCounts('BFT')).toEqual({ balls: 1, strikes: 2, fouls: 1 })
  })

  it('caps the sentence count at 3-2 and leaves the ball in play out of the letters', () => {
    expect(countBracket('KBBFFFBB')).toBe('(3-2 KBBFFFBB)')
    expect(countBracket('FKP')).toBe('(0-2 FK)')
    expect(countBracket('BH')).toBe('(2-0 BH)')
    expect(countBracket('P')).toBe('(0-0)')
  })
})

describe('possible', () => {
  it('lets a sequence end only where the plate appearance did', () => {
    expect(possible('BBFBB', 'BB')).toBe(true)
    // Aug 6, Samantha Gutierrez: RetroWPBL's walk has five balls.
    expect(possible('BBBBKB', 'BB')).toBe(false)
    expect(possible('KFT', 'K')).toBe(true)
    expect(possible('KBP', 'BIP')).toBe(true)
    expect(possible('KB', 'BIP')).toBe(false)
    expect(possible('', 'IBB')).toBe(true)
  })

  it('reads batter interference as an ending without a ball in play', () => {
    expect(pitchEnding(ev({ EVENT_CD: '2', EVENT_TX: '2/BINT' }))).toBe('INT')
    expect(possible('FKBB', 'INT')).toBe(true)
  })
})

describe('outcomes', () => {
  it('reads a force-out that leaves the batter on as a fielder’s choice, as the league scores it', () => {
    expect(retroOutcome(ev({ EVENT_CD: '2', EVENT_TX: '54(1)/FO/G', BAT_DEST_ID: '1', H_CD: '0' }))).toBe('fielders_choice')
    expect(retroOutcome(ev({ EVENT_CD: '2', EVENT_TX: '64(1)3/GDP', BAT_DEST_ID: '0', H_CD: '0' }))).toBe('out')
  })

  it('reads a batter safe on an error as an error, whatever the event type', () => {
    expect(retroOutcome(ev({ EVENT_CD: '2', EVENT_TX: '5E3/G', BAT_SAFE_ERR_FL: 'T', H_CD: '0' }))).toBe('error')
  })

  it('puts a sacrifice first on both sides', () => {
    expect(retroOutcome(ev({ EVENT_CD: '18', SH_FL: 'T' }))).toBe('sacrifice')
    expect(feedOutcome('groundout', 'Suzu Narasaki grounded out to p, SAC, bunt (0-0).')).toBe('sacrifice')
    expect(feedOutcome('unknown', 'Suzu Narasaki reached first on an error by 3b, SAC (1-0 B).')).toBe('sacrifice')
  })

  it('reads the feed’s unknown rows from their sentences', () => {
    expect(feedOutcome('unknown', 'Mo’ne Davis infield fly to 2b (0-0).')).toBe('out')
    expect(feedOutcome('unknown', 'Ann Lee reached first on a dropped fly by lf (1-0 B).')).toBe('error')
    expect(feedOutcome('unknown', 'Madison Willan scored.')).toBeNull()
  })

  it('writes an out in the feed’s vocabulary, by batted-ball type', () => {
    expect(feedEventType(ev({ EVENT_CD: '2', BAT_DEST_ID: '0', BATTEDBALL_CD: 'P', FOUL_FL: 'T', H_CD: '0' }))).toBe('foul_out')
    expect(feedEventType(ev({ EVENT_CD: '2', BAT_DEST_ID: '0', BATTEDBALL_CD: 'G', H_CD: '0' }))).toBe('groundout')
  })

  it('counts runners home and leaves the batter out, as runs_scored does', () => {
    expect(runnersHome(ev({ EVENT_CD: '23', BAT_DEST_ID: '4', RUN1_DEST_ID: '4', RUN3_DEST_ID: '5' }))).toBe(2)
  })
})

describe('pairing', () => {
  const play = (over: Record<string, unknown>) => ({ game_id: 'g', inning: 1, half: 'top', event_type: 'single',
    narrative: 'A singled (0-0).', pitch_sequence: 'P', batter_id: 'p-a', ...over })

  it('takes a PA only from the event that ends one, and counts pickoffs in a PA cut short', () => {
    const events = [
      ev({ EVENT_ID: '1', BAT_ID: 'a' }),
      ev({ EVENT_ID: '2', BAT_ID: 'b', BAT_EVENT_FL: 'F', EVENT_CD: '6', INN_END_FL: 'T', PITCH_SEQ_TX: '1B1.' }),
    ]
    const t = theirPlateAppearances(events)
    expect(t.halves.get('1|0')?.map((e: Ev) => e.BAT_ID)).toEqual(['a'])
    expect(t.orphanPickoffs).toBe(2)
  })

  it('folds a feed row that is the first half of the next one’s plate appearance into it', () => {
    // Aug 2: a balk mid-PA left `BBFB` on an unknown row ahead of the walk's `BBFBSB`.
    const halves = ourPlateAppearances([
      play({ sequence: 1, event_type: 'unknown', pitch_sequence: 'BBFB', batter_id: 'p-g' }),
      play({ sequence: 2, event_type: 'walk', pitch_sequence: 'BBFBSB', batter_id: 'p-g' }),
    ])
    expect(halves.get('1|0')?.map((p: { sequence: number }) => p.sequence)).toEqual([2])
  })

  it('pairs a disputed batter only when the play agrees and the half-inning stays anchored', () => {
    const playerOf = (id: string) => `p-${id}`
    const ours = [play({ sequence: 1, batter_id: 'p-a' }), play({ sequence: 2, batter_id: 'p-x', event_type: 'strikeout', narrative: 'X struck out (0-2 KS).' }), play({ sequence: 3, batter_id: 'p-c' })]
    const theirs = [ev({ BAT_ID: 'a' }), ev({ BAT_ID: 'b', EVENT_CD: '3', H_CD: '0' }), ev({ BAT_ID: 'c' })]
    expect(pairHalf(ours, theirs, playerOf).pairs).toHaveLength(3)
    const different = [...theirs]; different[1] = ev({ BAT_ID: 'b' })
    expect(pairHalf(ours, different, playerOf).reason).toMatch(/different play/)
    expect(pairHalf(ours.slice(0, 2), theirs, playerOf).reason).toMatch(/2 PAs here, 3/)
  })
})

describe('resolvePA', () => {
  const names: Record<string, string> = { 'p-izumk': 'Keira Izumi', 'p-lahnk': 'Kylee Lahners', 'p-kim': 'Rakyung Kim', 'p-ibard': 'Diana Ibarra', 'p-eccl': 'Claire Eccles', 'p-osul': "Claire O'Sullivan" }
  const ctx = { playerOf: (id: string) => `p-${id}`, nameOf: (id: string) => names[id] ?? null, idOfName: () => null }
  const our = (over: Record<string, unknown>) => ({ sequence: 1, batter_id: 'p-izumk', batter_name: 'Keira Izumi',
    pitcher_id: 'p-pit1', event_type: 'single', narrative: '', pitch_sequence: '', balls: 0, strikes: 0, fouls: 0,
    runs_scored: 0, is_hit: true, is_scoring_play: false, ...over })

  it('changes only the pitches and the count in the sentence when that is all that differs', () => {
    const r = resolvePA(our({ pitch_sequence: 'BFBP', balls: 2, strikes: 1, fouls: 1, narrative: 'Keira Izumi singled to center field (2-1 BFB).' }),
      ev({ BAT_ID: 'izumk', PITCH_SEQ_TX: 'BTBX' }), ctx)
    expect(r.set).toEqual({ pitch_sequence: 'BTBP', fouls: '0', narrative: 'Keira Izumi singled to center field (2-1 BTB).' })
    expect(r.status).toBe('resolved')
  })

  it('keeps ours when theirs cannot have happened', () => {
    const r = resolvePA(our({ event_type: 'walk', pitch_sequence: 'BBBKB', balls: 4, strikes: 1, narrative: 'Keira Izumi walked (3-1 BBBKB).' }),
      ev({ BAT_ID: 'izumk', EVENT_CD: '14', EVENT_TX: 'W', H_CD: '0', PITCH_SEQ_TX: 'B.BBBCB' }), ctx)
    expect(r.status).toBe('kept')
    expect(r.set.pitch_sequence).toBeUndefined()
  })

  it('rewrites a play the league scored as something else, keeping its runners where RetroWPBL contradicts itself', () => {
    // Aug 6: the umpire signaled ball four; the league scored a hit batter. RetroWPBL's bases at
    // that point have lost a runner, so the league's runner wording stays.
    const r = resolvePA(our({ event_type: 'hit_by_pitch', pitch_sequence: 'KBKBBFH', balls: 4, strikes: 2, fouls: 1,
      runs_scored: 1, is_scoring_play: true, is_hit: false,
      narrative: 'Keira Izumi hit by pitch, RBI (3-2 KBKBBFH); Rakyung Kim advanced to second; Kylee Lahners scored.' }),
    ev({ BAT_ID: 'izumk', EVENT_CD: '14', EVENT_TX: 'W.3-H(RBI);2-3;1-2', H_CD: '0', RBI_CT: '1',
      PITCH_SEQ_TX: 'CBCBBFB', BASE1_RUN_ID: 'kim', BASE2_RUN_ID: 'lahnk', RUN1_DEST_ID: '2', RUN2_DEST_ID: '3', RUN3_DEST_ID: '4' }), ctx)
    expect(r.set.event_type).toBe('walk')
    expect(r.set.narrative).toBe('Keira Izumi walked, RBI (3-2 KBKBBFB); Rakyung Kim advanced to second; Kylee Lahners scored.')
    expect(r.notes.join(' ')).toMatch(/empty base/)
  })

  it('rewrites the runners from RetroWPBL when the runs change', () => {
    // Sep 4: the league credits an RBI for a run that did not score on the single.
    const r = resolvePA(our({ batter_id: 'p-eccl', batter_name: 'Claire Eccles', pitch_sequence: 'P', runs_scored: 1, is_scoring_play: true,
      narrative: "Claire Eccles singled to left center, RBI (0-0); Kylee Lahners advanced to second; Claire O'Sullivan scored." }),
    ev({ BAT_ID: 'eccl', EVENT_TX: 'S8/L.1-2', PITCH_SEQ_TX: 'X', BASE1_RUN_ID: 'lahnk', RUN1_DEST_ID: '2' }), ctx)
    expect(r.set.runs_scored).toBe('0')
    expect(r.set.is_scoring_play).toBe('false')
    expect(r.set.narrative).toBe('Claire Eccles singled to left center (0-0); Kylee Lahners advanced to second.')
  })

  it('describes a batter the feed never named', () => {
    expect(batterClause(ev({ EVENT_CD: '20', FLD_CD: '3' }))).toBe('singled to first base')
    expect(batterClause(ev({ EVENT_CD: '3', H_CD: '0', PITCH_SEQ_TX: 'BCC' }))).toBe('struck out looking')
    expect(batterClause(ev({ EVENT_CD: '2', BAT_DEST_ID: '0', H_CD: '0', BATTEDBALL_CD: 'F', FLD_CD: '7' }))).toBe('flied out to lf')
  })

  it('fills the details row from Chadwick and the pitch string', () => {
    const r = resolvePA(our({ pitch_sequence: 'BP' }), ev({ BAT_ID: 'izumk', PITCH_SEQ_TX: '1>B.X', BATTEDBALL_CD: 'G', BATTEDBALL_LOC_TX: '5S' }), ctx)
    expect(r.details).toMatchObject({ batted_ball: 'G', location: '5S', pickoffs_1b: 1, runner_going: 1, bunt: false })
  })

  it('notices their own state contradicting itself', () => {
    expect(advanceFromEmptyBase(ev({ RUN3_DEST_ID: '4' }))).toBe(true)
    expect(advanceFromEmptyBase(ev({ BASE3_RUN_ID: 'x', RUN3_DEST_ID: '4' }))).toBe(false)
  })

  it('charges a walk to the pitcher Chadwick holds responsible, not the one throwing', () => {
    // Sep 12: Eccles relieved O'Sullivan at 2-1 and walked Jamie Mackay; rule 9.16(h) leaves the walk
    // with O'Sullivan, as the box score does.
    const r = resolvePA(our({ pitcher_id: 'p-osul', event_type: 'walk', pitch_sequence: 'FBBKFBFB', narrative: 'Keira Izumi walked (3-2 FBBKFBFB).' }),
      ev({ BAT_ID: 'izumk', PIT_ID: 'eccl', RESP_PIT_ID: 'osul', EVENT_CD: '14', EVENT_TX: 'W', H_CD: '0', PITCH_SEQ_TX: 'FBB....CFBFB' }), ctx)
    expect(r.set.pitcher_id).toBeUndefined()
  })

  it('keeps the league’s runs for a half where RetroWPBL’s would not add up over the PAs', () => {
    // Sep 4: RetroWPBL scores O'Sullivan on her steal, which is no PA, so the run cannot move there.
    const single = [our({ batter_id: 'p-eccl', batter_name: 'Claire Eccles', pitch_sequence: 'P', runs_scored: 1, is_scoring_play: true,
      narrative: "Claire Eccles singled to left center, RBI (0-0); Kylee Lahners advanced to second; Claire O'Sullivan scored." }),
    ev({ BAT_ID: 'eccl', EVENT_TX: 'S8/L.1-2', PITCH_SEQ_TX: 'X', BASE1_RUN_ID: 'lahnk', RUN1_DEST_ID: '2' })] as const
    const { moved, results } = resolveHalf([single], ctx)
    expect(moved).toBe(true)
    expect(results[0].set).toEqual({})
  })

  it('rewrites the runners when the same runs are scored by someone else', () => {
    // Aug 1: the league scores Jaida Lee on Willan's sacrifice fly, RetroWPBL Kylee Lahners.
    const idOfName = (n: string) => ({ 'Jaida Lee': 'p-lee', 'Kylee Lahners': 'p-lahnk' } as Record<string, string>)[n.trim()] ?? null
    const lee = { ...ctx, idOfName, nameOf: (id: string) => ({ ...names, 'p-lee': 'Jaida Lee' } as Record<string, string>)[id] ?? null }
    const r = resolvePA(our({ batter_name: 'Madison Willan', event_type: 'sacrifice', pitch_sequence: 'BKP', balls: 1, strikes: 1, runs_scored: 1,
      is_scoring_play: true, is_hit: false, narrative: 'Madison Willan flied out to lf, sacrifice fly, RBI (1-1 BK); Jaida Lee scored, unearned.' }),
    ev({ BAT_ID: 'izumk', EVENT_CD: '2', EVENT_TX: '7/F7/SF.3-H(RBI);2-3(E2)#', H_CD: '0', SF_FL: 'T', RBI_CT: '1', BAT_DEST_ID: '0',
      PITCH_SEQ_TX: 'BCX', BASE2_RUN_ID: 'lee', BASE3_RUN_ID: 'lahnk', RUN2_DEST_ID: '3', RUN3_DEST_ID: '4' }), lee)
    expect(r.set.narrative).toBe('Madison Willan flied out to lf, sacrifice fly, RBI (1-1 BK); Kylee Lahners scored; Jaida Lee advanced to third.')
    // Not once their bases have already contradicted themselves in the half (Aug 6).
    const broken = resolvePA(our({ batter_name: 'Madison Willan', event_type: 'sacrifice', pitch_sequence: 'BKP', balls: 1, strikes: 1, runs_scored: 1,
      is_scoring_play: true, is_hit: false, narrative: 'Madison Willan flied out to lf, sacrifice fly, RBI (1-1 BK); Jaida Lee scored, unearned.' }),
    ev({ BAT_ID: 'izumk', EVENT_CD: '2', EVENT_TX: '7/F/SF.3-H(RBI)', H_CD: '0', SF_FL: 'T', RBI_CT: '1', BAT_DEST_ID: '0',
      PITCH_SEQ_TX: 'BCX', BASE3_RUN_ID: 'lahnk', RUN3_DEST_ID: '4' }), { ...lee, basesBroken: true })
    expect(broken.set.narrative).toBeUndefined()
  })

  it('puts the corrected batter back in a sentence that still has the feed’s', () => {
    // Aug 27: a league row fixed the batter to Mo'ne Davis; the feed's sentence says Ayami Sato.
    const r = resolvePA(our({ batter_id: 'p-davis', batter_name: "Mo'ne Davis", raw_batter_name: 'Ayami Sato', event_type: 'strikeout',
      pitch_sequence: 'BBSKK', balls: 2, strikes: 3, is_hit: false, narrative: 'Ayami Sato struck out looking (2-2 BBSKK).' }),
    ev({ BAT_ID: 'davis', EVENT_CD: '3', EVENT_TX: 'K', H_CD: '0', PITCH_SEQ_TX: 'CBSC' }), ctx)
    expect(r.set.narrative).toBe("Mo'ne Davis struck out looking (1-2 KBSK).")
  })

  it('holds the league’s pitcher where the owner chose it, with a reason in the script', () => {
    expect(LEAGUE_HOLDS.BSH202609110).toEqual({ events: [33, 34, 35], fields: ['pitcher_id', 'pitcher_name'] })
  })
})

describe('betweenPitches', () => {
  const row = (sequence: number, narrative: string, over = {}) => ({ sequence, narrative, first_base: 'Ana Ruiz', second_base: null, third_base: null, ...over })
  const at = (raw: string, plays: string[], rows: object[], seq: string) =>
    betweenPitches(ev({ PITCH_SEQ_TX: raw }), plays.map(p => ev({ PITCH_SEQ_TX: p, BAT_EVENT_FL: 'F' })), rows, seq)

  it('puts a throw, a runner going and the steal on their pitch', () => {
    expect(at('BBF1>C.X', ['BBF1>C'], [row(4, 'Ana Ruiz Failed pickoff attempt.'), row(5, 'Ana Ruiz stole second.')], 'BBFKP').value).toEqual({
      events: [{ after: 3, base: 1, by: 'p', row: 4 }, { after: 4, row: 5 }], going: [4],
    })
  })
  it('counts a throw that ended in a play once', () => {
    expect(at('BC1.X', ['BC1'], [row(7, 'Ana Ruiz out at second p to 1b to ss, caught stealing, picked off.')], 'BKP').value)
      .toEqual({ events: [{ after: 2, base: 1, by: 'p', row: 7 }], going: [] })
  })
  it('keeps a throw the league did not log, and one from the catcher', () => {
    expect(at('1B+1X', [], [], 'BP').value).toEqual({ events: [{ after: 0, base: 1, by: 'p' }, { after: 1, base: 1, by: 'c' }], going: [] })
  })
  it('pairs a wild pitch the league logged a runner at a time', () => {
    expect(at('FB.X', ['FB'], [row(1, 'Ana Ruiz advanced to third on a wild pitch.'), row(2, 'Bea Cole advanced to second on a wild pitch.')], 'FBP').value)
      .toEqual({ events: [{ after: 2, row: 1 }, { after: 2, row: 2 }], going: [] })
  })
  it('places nothing where the sequence shown is not theirs, and pairs no play it has to guess at', () => {
    expect(at('B1BX', [], [], 'BBBP').value).toBeNull()
    expect(at('B.B.X', ['B', 'B.B'], [row(3, 'Ana Ruiz stole second.')], 'BBP')).toEqual({ value: null, why: expect.stringContaining('1 play(s)') })
  })
  it('leaves a substitution where the league has it', () => {
    expect(at('B1X', [], [row(3, 'Dee Park to cf for Ana Ruiz.')], 'BP')).toEqual({ value: { events: [{ after: 1, base: 1, by: 'p' }], going: [] }, why: undefined })
  })
})

describe('scorerNotes', () => {
  const play = (event: string, over = {}) => ({ kind: 'play', event, retro_player_id: 'a', pitches: '', raw: '', ...over })
  const com = (text: string) => ({ kind: 'com', raw: `com,"${text}"` })
  const events = ['S8/L', 'K'].map(t => ev({ EVENT_TX: t }))

  it('hangs a remark on the play before it, and leaves out a remark on the scoring', () => {
    const { notes } = scorerNotes([play('S8/L'), com('Video feed cut out'), com('$Diving stop by the 2B, but'), com('$no throw'), play('K')], events)
    expect(notes).toEqual([{ event: events[0], text: 'Diving stop by the 2B, but\nno throw' }])
  })
  it('puts one on a substitution ahead of the next play, with the pitches already thrown', () => {
    const { notes } = scorerNotes([play('S8/L'), play('NP', { pitches: 'B.C' }), { kind: 'sub', raw: 'sub' }, com('$Removed with an injury'), play('K')], events)
    expect(notes).toEqual([{ before: events[1], after: 2, text: 'Removed with an injury' }])
  })
  it('places nothing where Chadwick has other plays than the file', () => {
    expect(scorerNotes([play('S8/L'), com('$Diving stop')], events)).toMatchObject({ notes: [], why: expect.any(String) })
  })
  it('gives a runner\'s play its row only where both accounts have as many', () => {
    const rows = [{ sequence: 4, narrative: 'Ana Ruiz stole second.' }, { sequence: 5, narrative: 'Dee Park to cf for Ana Ruiz.' }]
    expect(runnerRows([events[0]], rows)).toEqual([4])
    expect(runnerRows(events, rows)).toEqual([null, null])
  })
})

describe('fieldingOf', () => {
  const none = { BAT_PLAY_TX: '', RUN1_PLAY_TX: '', RUN2_PLAY_TX: '', RUN3_PLAY_TX: '', ERR1_CD: 'N', ERR2_CD: 'N', ERR3_CD: 'N' }

  it('splits a 6-4-3 into the runner\'s out and the batter\'s', () => {
    expect(fieldingOf(ev({ ...none, EVENT_TX: '64(1)3/GDP/G', EVENT_CD: '2', FLD_CD: '6', BAT_DEST_ID: '0', BASE1_RUN_ID: 'r1', BAT_PLAY_TX: '43', RUN1_PLAY_TX: '64' })))
      .toEqual({ by: 'ss', plays: [{ from: 0, by: ['2b', '1b'], out: true }, { from: 1, by: ['ss', '2b'], out: true }], wild: [] })
  })

  it('has nobody out on a throw that was dropped', () => {
    expect(fieldingOf(ev({ ...none, EVENT_TX: '6E3/G', EVENT_CD: '2', FLD_CD: '6', BAT_PLAY_TX: '6E3' }))?.plays).toEqual([{ from: 0, by: ['ss', '1b'], out: false }])
  })

  it('reads where a throwing error was going only where the text and Chadwick name the same fielder', () => {
    const wild = { ...none, EVENT_CD: '18', FLD_CD: '6', ERR1_CD: 'T', ERR1_FLD_CD: '6' }
    expect(fieldingOf(ev({ ...wild, EVENT_TX: 'S8/G.B-2(E6/THH)' }))?.wild).toEqual([{ by: 'ss', base: 4 }])
    expect(fieldingOf(ev({ ...wild, EVENT_TX: 'E5/TH1/G' }))?.wild).toEqual([{ by: 'ss', base: null }])
    expect(fieldingOf(ev({ ...wild, EVENT_TX: 'E6/TH/G' }))?.wild).toEqual([{ by: 'ss', base: null }])
  })

  it('is nothing for a strikeout the catcher caught, and the throw when it got away', () => {
    const k = { ...none, EVENT_CD: '3', FLD_CD: '0', BAT_DEST_ID: '0' }
    expect(fieldingOf(ev({ ...k, EVENT_TX: 'K', BAT_PLAY_TX: '2' }))).toBeNull()
    expect(fieldingOf(ev({ ...k, EVENT_TX: 'K.BX1(23)', BAT_PLAY_TX: '23' }))?.plays).toEqual([{ from: 0, by: ['c', '1b'], out: true }])
  })
})

describe('Chadwick', () => {
  it('reads cwevent’s CSV under its own field names', () => {
    const rows = parseCwevent('"GAME_ID","EVENT_TX","EVENT_CD"\n"NYH202608010","S8/L.3-H(RBI);2-3",20\n')
    expect(rows).toEqual([{ GAME_ID: 'NYH202608010', EVENT_TX: 'S8/L.3-H(RBI);2-3', EVENT_CD: '20' }])
  })

  it('fails a game cwevent read short, as the Windows build did with LF files', () => {
    const games = [{ id: 'A', records: [{ kind: 'play', event: 'S8' }, { kind: 'play', event: 'NP' }, { kind: 'play', event: 'K' }] }]
    expect(cweventShortfall(games, [{ GAME_ID: 'A' }, { GAME_ID: 'A' }])).toEqual([])
    expect(cweventShortfall(games, [{ GAME_ID: 'A' }])).toEqual(['A 1/2'])
  })
})

describe('splitEvent, as the gap fill reads it', () => {
  it('treats + as a second event only after a strikeout or a walk', () => {
    // `G5+` is a hard ground ball to third. Splitting there read this as nobody scoring.
    expect(fillRunnersHome('S5/G5+.3-H(RBI);2-3')).toBe(1)
    expect(splitEvent('K+SB2').extra).toBe('SB2')
  })

  it('keeps the advancement for the whole of a combined event', () => {
    expect(fillRunnersHome('W+WP.3-H(RBI);2-3')).toBe(1)
  })

  it('reads an X with an error in its parentheses as safe', () => {
    expect(advances('1XH(96E2);2X3(65)').map((a: { out: boolean }) => a.out)).toEqual([false, true])
  })
})

describe('the foul tip letter', () => {
  it('is a swinging strike on every pitch board', () => {
    expect(PITCH_CODES.T).toBe('swinging')
    expect(readSequence('BTP').counts).toMatchObject({ ball: 1, swinging: 1, inplay: 1, unknown: 0 })
  })
})
