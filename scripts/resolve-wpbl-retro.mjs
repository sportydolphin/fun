#!/usr/bin/env node
/**
 * resolve-wpbl-retro.mjs: lay RetroWPBL's account of every plate appearance over the league's.
 *
 * WHY. On Dec 1, 2026 the owner made RetroWPBL the final layer over the league feed. It is an
 * independent transcription reviewed against game video; on the 44 plate appearances where logic
 * alone can tell which source is wrong, the feed was wrong 39 times, and 239 of the 240 pitch
 * sequences that differ are in the transcriber's own list of places they found the league wrong.
 *
 * READS CHADWICK, NOT THE EVENT TEXT. Their plays come from wpbl_retro_events, which the sync fills
 * with Chadwick's `cwevent` fields (see chadwick.mjs): event type, runner destinations, RBI, the
 * runners on base, batted-ball type. Retrosheet's grammar is Chadwick's job; the only mapping
 * written here is pitch letters into the feed's alphabet, which is a table, not a parser.
 *
 * WHAT IT WRITES.
 *   wpbl_play_corrections, source 'retrowpbl': where their account of a plate appearance differs
 *     from ours, theirs, field by field. The resolver owns these rows: it rewrites them when a
 *     game is re-transcribed and removes the ones that stop being needed. It also takes over a
 *     row the automated jobs wrote ('external', the gap fill; 'league', a box-score
 *     contradiction) where RetroWPBL says something else, since RetroWPBL outranks both. A row a
 *     person wrote ('video') or the validator concluded ('derived') is never touched; where it
 *     disagrees, the run says so.
 *   wpbl_play_details: what the feed has no column for, per plate appearance, including the
 *     defense behind the pitcher (`fielders`) where RetroWPBL's lineup for that team-game holds up,
 *     what happened between its pitches (`between_pitches`), and RetroWPBL's own remarks on the play
 *     (`scorer_notes`).
 *
 * WHAT IT NEVER DOES.
 *   Write an account that cannot have happened. A pitch sequence that walks a batter on the fifth
 *     ball loses to one that is possible (status `kept`), and the run lists it for the transcriber.
 *   Guess an alignment. Plate appearances are paired half-inning by half-inning, and a half-inning
 *     that does not pair is skipped and reported, never forced.
 *   Touch the mirror. wpbl_game_plays stays the league's.
 *
 *   npm run retro-resolve                 # resolve and write
 *   npm run retro-resolve -- --dry-run    # report what would change, write nothing
 *   npm run retro-resolve -- --verbose    # also list every field it would change
 */

import pg from 'pg'
import { pathToFileURL } from 'node:url'

const args = new Set(process.argv.slice(2))
const DRY_RUN = args.has('--dry-run')
const VERBOSE = args.has('--verbose')

// ─── Pitches ──────────────────────────────────────────────────────────────────

/**
 * A Retrosheet pitch string in the feed's alphabet, plus everything in it that is not a pitch.
 *
 * The feed writes six letters (B K S F P H, PITCH_CODES in src/wpbl/league.ts) and the site adds
 * a seventh, T, for a foul tip: a strike that can be the third one, which the feed has no way to
 * say. From Retrosheet's pitch codes:
 *
 *   B ball, I intentional ball, P pitchout, V automatic ball  → B
 *   C called strike, A automatic strike, K strike             → K
 *   S swinging, M missed bunt, Q swinging on a pitchout       → S
 *   T foul tip, O foul tip on a bunt                          → T
 *   F foul, R foul on a pitchout                              → F
 *   L foul bunt                                               → F, or S with two strikes,
 *                                                               where a foul bunt is strike three
 *   X in play, Y in play on a pitchout                        → P
 *   H hit batter                                              → H
 *
 * Automatic balls and strikes stay in the sequence because they are in the count; the details
 * row says how many there were. Pickoff throws (1 2 3, a catcher's marked by a + before it), a
 * runner going (>), a no-pitch (N) and the markers (. *) are not pitches and leave the sequence.
 *
 * Null for a letter outside Retrosheet's list (U is "unknown pitch"), so the caller keeps ours
 * rather than writing a sequence with a hole in it.
 */
export function feedSequence(raw) {
  const out = { seq: '', autoBalls: 0, autoStrikes: 0, noPitches: 0, going: 0,
    pickoffs: { 1: 0, 2: 0, 3: 0, c: 0 } }
  let strikes = 0, catcherNext = false
  for (const c of String(raw ?? '')) {
    let f = null
    switch (c) {
      case 'B': case 'I': case 'P': f = 'B'; break
      case 'V': f = 'B'; out.autoBalls++; break
      case 'C': case 'K': f = 'K'; break
      case 'A': f = 'K'; out.autoStrikes++; break
      case 'S': case 'M': case 'Q': f = 'S'; break
      case 'T': case 'O': f = 'T'; break
      case 'F': case 'R': f = 'F'; break
      case 'L': f = strikes >= 2 ? 'S' : 'F'; break
      case 'X': case 'Y': f = 'P'; break
      case 'H': f = 'H'; break
      case '1': case '2': case '3':
        if (catcherNext) out.pickoffs.c++; else out.pickoffs[c]++
        catcherNext = false
        continue
      case '+': catcherNext = true; continue
      case '>': out.going++; continue
      case 'N': out.noPitches++; continue
      case '.': case '*': continue
      default: return null
    }
    catcherNext = false
    if (f === 'K' || f === 'S' || f === 'T') strikes++
    else if (f === 'F' && strikes < 2) strikes++
    out.seq += f
  }
  return out
}

/**
 * The feed's own count columns for a sequence. Matches the feed on all 2,855 rows of 2026 that
 * carry one: a hit batter counts as a ball, a foul is a strike until there are two.
 */
export function sequenceCounts(seq) {
  let balls = 0, strikes = 0, fouls = 0
  for (const c of seq) {
    if (c === 'B' || c === 'H') balls++
    else if (c === 'K' || c === 'S' || c === 'T') strikes++
    else if (c === 'F') { fouls++; if (strikes < 2) strikes++ }
  }
  return { balls, strikes, fouls }
}

/**
 * The count the feed writes into a play's sentence: "(3-2 KBBFFFBB)". Capped at three balls and two
 * strikes, the letters without the ball put in play. Matches 2,834 of the 2,840 sentences of 2026;
 * the other six are feed rows with a P in the middle of the sequence.
 */
export function countBracket(seq) {
  const { balls, strikes } = sequenceCounts(seq)
  const letters = seq.replace(/P/g, '')
  return `(${Math.min(balls, 3)}-${Math.min(strikes, 2)}${letters ? ` ${letters}` : ''})`
}

const BRACKET = /\(\d-\d(?: [A-Z]+)?\)/

/**
 * Whether a sequence can have ended the way the plate appearance did. A fourth ball ends it as a
 * walk, a third strike as a strikeout, a ball in play or a hit batter on that pitch; nothing comes
 * after any of them. Interference and an intentional walk end it wherever they happen.
 */
export function possible(seq, ending) {
  let b = 0, s = 0
  for (let i = 0; i < seq.length; i++) {
    const c = seq[i], last = i === seq.length - 1
    if (c === 'B') { if (++b === 4) return last && ending === 'BB' }
    else if (c === 'K' || c === 'S' || c === 'T') { if (++s === 3) return last && ending === 'K' }
    else if (c === 'F') { if (s < 2) s++ }
    else if (c === 'P') return last && ending === 'BIP'
    else if (c === 'H') return last && ending === 'HBP'
  }
  return ending === 'IBB' || ending === 'INT'
}

// ─── Chadwick's fields ────────────────────────────────────────────────────────

// Chadwick's EVENT_CD, from its documentation: the event types a plate appearance can end in.
const EV = { OUT: 2, K: 3, BB: 14, IBB: 15, HBP: 16, INT: 17, ERR: 18, FC: 19, S: 20, D: 21, T: 22, HR: 23 }

const flag = (v) => v === 'T'
const num = (v) => Number(v) || 0

/** How the plate appearance ended, for `possible`. */
export function pitchEnding(e) {
  const cd = num(e.EVENT_CD)
  if (cd === EV.K) return 'K'
  if (cd === EV.BB) return 'BB'
  if (cd === EV.IBB) return 'IBB'
  if (cd === EV.HBP) return 'HBP'
  // Catcher's interference, and batter's interference, an out with no ball in play.
  if (cd === EV.INT || /\/(B?INT)\b/.test(e.EVENT_TX)) return 'INT'
  return 'BIP'
}

/**
 * What the plate appearance came to, coarse enough that both sources say it the same way. The
 * out's trajectory is not part of it: the owner chose RetroWPBL's batted-ball type for the stats
 * (wpbl_play_details), while the play's wording stays the league's.
 *
 * A generic out that leaves the batter on base is a fielder's choice: Retrosheet writes `54(1)` as
 * the putout on the runner, and the league scores the batter reaching on a fielder's choice.
 */
export function retroOutcome(e) {
  const cd = num(e.EVENT_CD)
  if (flag(e.SH_FL) || flag(e.SF_FL)) return 'sacrifice'
  // `5E3/G`: the third baseman's throw, dropped at first. Chadwick types it a generic out with the
  // batter safe on the error, and the league scores it as reaching on an error.
  if (flag(e.BAT_SAFE_ERR_FL)) return 'error'
  switch (cd) {
    case EV.S: return 'single'
    case EV.D: return 'double'
    case EV.T: return 'triple'
    case EV.HR: return 'home_run'
    case EV.BB: case EV.IBB: return 'walk'
    case EV.HBP: return 'hit_by_pitch'
    case EV.K: return 'strikeout'
    case EV.FC: return 'fielders_choice'
    case EV.ERR: return 'error'
    case EV.INT: return 'interference'
    case EV.OUT: return num(e.BAT_DEST_ID) >= 1 ? 'fielders_choice' : 'out'
    default: return null
  }
}

const OUTS = new Set(['groundout', 'flyout', 'lineout', 'popup', 'foul_out', 'out'])

/** The same, for a play of ours. Null where the feed gave no account it can be read from. */
export function feedOutcome(eventType, narrative) {
  const n = narrative ?? ''
  // The feed files a sacrifice bunt as a groundout ("grounded out to p, SAC, bunt") and one an
  // error kept alive as unknown ("reached first on an error by 3b, SAC"). Both are sacrifices, which
  // is how Retrosheet reads them too, so the sacrifice is checked first.
  if (eventType === 'sacrifice' || /\bSAC\b|sacrifice/.test(n)) return 'sacrifice'
  if (OUTS.has(eventType)) return 'out'
  if (['single', 'double', 'triple', 'home_run', 'walk', 'hit_by_pitch', 'strikeout',
    'fielders_choice'].includes(eventType)) return eventType
  // "reached first on a dropped fly", "on a muffed throw": an error by another name.
  if (/\breached\b.*\b(error|dropped|muffed)\b/i.test(n)) return 'error'
  if (/interference/i.test(n)) return 'interference'
  // Outs the feed left as unknown: "infield fly to 2b", "popped up to p".
  if (/double play|triple play|infield fly|\b(popped up|flied out|lined out|grounded out|fouled out)\b/i.test(n)) return 'out'
  return null
}

/** The feed's event_type for a play of theirs, in the feed's own vocabulary. */
export function feedEventType(e) {
  const o = retroOutcome(e)
  if (o === 'error' || o === 'interference') return 'unknown'
  if (o !== 'out') return o
  const bb = e.BATTEDBALL_CD
  if (bb === 'G') return 'groundout'
  if (bb === 'F') return 'flyout'
  if (bb === 'L') return 'lineout'
  if (bb === 'P') return flag(e.FOUL_FL) ? 'foul_out' : 'popup'
  return 'out'
}

/**
 * Runners who scored on the play, the batter left out: the feed's `runs_scored`, which reads 0 on a
 * solo home run (runsOnPlay in src/wpbl/derive/playByPlay.ts adds the batter back). Chadwick's
 * destination 4 and up is home: 4 earned, 5 unearned, 6 unearned to the team.
 */
export const runnersHome = (e) => ['RUN1_DEST_ID', 'RUN2_DEST_ID', 'RUN3_DEST_ID']
  .filter(k => num(e[k]) >= 4).length

// ─── Pairing ──────────────────────────────────────────────────────────────────

/** Their plate appearances, per half-inning, in order: the events Chadwick flags as ending one, and the
 *  runners' plays inside each (`runners`). `cut` has the plays of an at-bat a runner's third out ended, by
 *  half-inning. */
export function theirPlateAppearances(events) {
  const halves = new Map(), runners = new Map(), cut = new Map()
  let orphanPickoffs = 0, waiting = []
  for (const e of events) {
    // A PA cut short when the half-inning ended (caught stealing for the third out) is no PA; its
    // pickoff throws are counted for the run log rather than pinned on the next batter.
    if (!flag(e.BAT_EVENT_FL)) {
      if (flag(e.INN_END_FL)) {
        cut.set(`${e.INN_CT}|${e.BAT_HOME_ID}`, [...waiting, e])
        const f = feedSequence(e.PITCH_SEQ_TX)
        if (f) orphanPickoffs += f.pickoffs[1] + f.pickoffs[2] + f.pickoffs[3] + f.pickoffs.c
        waiting = []
      } else if (e.EVENT_TX !== 'NP') waiting.push(e)
      continue
    }
    runners.set(e, waiting)
    waiting = []
    const key = `${e.INN_CT}|${e.BAT_HOME_ID}`
    ;(halves.get(key) ?? halves.set(key, []).get(key)).push(e)
  }
  return { halves, orphanPickoffs, runners, cut }
}

const COUNT_TEXT = /\(\d-\d(?: [A-Z]+)?\)/
const NOT_A_TRIP = /\bplaced on (?:first|second|third)\b|\bdropped foul ball\b/i
/** isPlateAppearance from src/wpbl/league.ts, the rule the site counts PAs by. */
export const isOurPA = (p) => !!p.pitch_sequence
  || (COUNT_TEXT.test(p.narrative ?? '') && !NOT_A_TRIP.test(p.narrative ?? ''))

/**
 * Our plate appearances per half-inning, in order.
 *
 * ONE EXCEPTION TO THE SITE'S RULE. The feed sometimes writes a row with a partial pitch sequence in
 * the middle of a PA (a balk on Aug 2 with Beth Greenwood at the plate: `BBFB` on an unknown row,
 * then the walk as `BBFBSB`). By the site's rule that is two PAs, and paired against theirs it
 * would shift every later pair in the half-inning. A row with no event of its own, followed by the
 * same batter whose sequence starts with this one's, is the same PA.
 */
export function ourPlateAppearances(plays) {
  const halves = new Map()
  const sorted = [...plays].sort((a, b) => a.sequence - b.sequence)
  sorted.forEach((p, i) => {
    if (!isOurPA(p)) return
    const next = sorted[i + 1]
    if (p.event_type === 'unknown' && next && next.batter_id && next.batter_id === p.batter_id
      && p.pitch_sequence && (next.pitch_sequence ?? '').startsWith(p.pitch_sequence)) return
    const key = `${p.inning}|${p.half === 'top' ? 0 : 1}`
    ;(halves.get(key) ?? halves.set(key, []).get(key)).push(p)
  })
  return halves
}

/**
 * Pair one half-inning's PAs, or say why not.
 *
 * Same number of PAs, and every pair the same batter, except where the accounts disagree about who
 * batted: then the play itself must agree (both a strikeout, both an out) and at most one pair in
 * three may differ, so the half-inning stays anchored by the batters around it. Sep 3 has two: the
 * league's play log puts Kylee Lahners and Katherine Murphy where RetroWPBL has Murphy and Suzu
 * Narasaki, and the league's own box score sides with RetroWPBL (Murphy has no strikeout to give the
 * seventh inning). A row of ours with no batter at all pairs with anyone.
 */
export function pairHalf(ours, theirs, playerOf) {
  if (ours.length !== theirs.length) return { reason: `${ours.length} PAs here, ${theirs.length} in RetroWPBL` }
  let differ = 0
  for (let i = 0; i < ours.length; i++) {
    const want = playerOf(theirs[i].BAT_ID)
    if (!want) return { reason: `no player for RetroWPBL id ${theirs[i].BAT_ID}` }
    if (!ours[i].batter_id || ours[i].batter_id === want) continue
    const a = feedOutcome(ours[i].event_type, ours[i].narrative), b = retroOutcome(theirs[i])
    if (!a || a !== b) return { reason: `PA ${i + 1}: different batter and a different play` }
    differ++
  }
  if (differ > Math.max(1, Math.floor(ours.length / 3))) return { reason: `${differ} batters differ` }
  return { pairs: ours.map((o, i) => [o, theirs[i]]) }
}

// ─── One plate appearance ─────────────────────────────────────────────────────

const PLACE = { 1: 'the pitcher', 2: 'the catcher', 3: 'first base', 4: 'second base', 5: 'third base',
  6: 'shortstop', 7: 'left field', 8: 'center field', 9: 'right field' }
const SHORT = { 1: 'p', 2: 'c', 3: '1b', 4: '2b', 5: '3b', 6: 'ss', 7: 'lf', 8: 'cf', 9: 'rf' }
const BASE = { 1: 'first', 2: 'second', 3: 'third' }

/**
 * The batter's half of the sentence for a play the league described as something else, in the
 * feed's own wording ("singled to left field", "grounded out to ss", "reached on a fielder's
 * choice"). The place is Chadwick's FLD_CD, the first fielder to the ball, which is what Retrosheet
 * records and how the feed words it too ("singled to third base").
 */
export function batterClause(e) {
  const fld = num(e.FLD_CD)
  const to = PLACE[fld] ? ` to ${PLACE[fld]}` : ''
  const at = SHORT[fld] ? ` to ${SHORT[fld]}` : ''
  switch (retroOutcome(e)) {
    case 'single': return `singled${to}`
    case 'double': return `doubled${to}`
    case 'triple': return `tripled${to}`
    case 'home_run': return 'homered'
    case 'walk': return num(e.EVENT_CD) === EV.IBB ? 'intentionally walked' : 'walked'
    case 'hit_by_pitch': return 'hit by pitch'
    case 'strikeout': {
      const last = String(e.PITCH_SEQ_TX).replace(/[^A-Z]/g, '').slice(-1)
      return last === 'C' ? 'struck out looking' : last === 'S' || last === 'T' ? 'struck out swinging' : 'struck out'
    }
    case 'error': return `reached first on an error by ${SHORT[num(e.ERR1_FLD_CD)] ?? 'the defense'}`
    case 'interference': return 'reached on catcher’s interference'
    case 'fielders_choice': return 'reached on a fielder’s choice'
    case 'sacrifice': return flag(e.SF_FL) ? `flied out${at}, sacrifice fly` : 'grounded out, SAC, bunt'
    case 'out': {
      if (flag(e.DP_FL)) return 'grounded into double play'
      const bb = e.BATTEDBALL_CD
      const verb = bb === 'L' ? 'lined out' : bb === 'F' ? 'flied out' : bb === 'P' ? (flag(e.FOUL_FL) ? 'fouled out' : 'popped up')
        : 'grounded out'
      return `${verb}${at}`
    }
    default: return null
  }
}

/**
 * Whether RetroWPBL and the league agree on who was on base before the play, by our player ids.
 * Their file can disagree with itself: Aug 6 writes a force-out at home (`12(3)/FO/G`) without the
 * forced runners' advances, so for the rest of that inning Chadwick's bases lose a runner and the
 * next walk scores one from an empty third. Runner names are only rewritten where the bases agree.
 */
export function basesAgree(e, our, playerOf, idOfName) {
  return [1, 2, 3].every(b => {
    const theirs = e[`BASE${b}_RUN_ID`] ? playerOf(e[`BASE${b}_RUN_ID`]) : null
    const name = our[['first_base', 'second_base', 'third_base'][b - 1]] || null
    const ours = name ? idOfName(name) : null
    return (theirs ?? null) === (ours ?? null)
  })
}

/** Their runner state contradicting itself: an advance written from a base nobody was on. */
export function advanceFromEmptyBase(e) {
  return [1, 2, 3].some(b => !e[`BASE${b}_RUN_ID`] && num(e[`RUN${b}_DEST_ID`]) > 0)
}

/** "; Val Perez advanced to third; Natsuki Yonetani scored", from where each runner ended up. */
function runnerClauses(e, nameOfRetro) {
  const out = []
  for (const b of [3, 2, 1]) {
    const id = e[`BASE${b}_RUN_ID`]
    if (!id) continue
    const who = nameOfRetro(id)
    if (!who) continue
    const dest = num(e[`RUN${b}_DEST_ID`])
    if (dest >= 4) out.push(`${who} scored`)
    else if (dest === 0) out.push(`${who} out on the play`)
    else if (dest !== b) out.push(`${who} advanced to ${BASE[dest]}`)
  }
  return out.length ? `; ${out.join('; ')}` : ''
}

/**
 * Whether the league's runners' half names different runners scoring than RetroWPBL does. Only where
 * every name the league gives reads back to a player; a name that does not is no evidence.
 */
export function scorersDisagree(leagueRunners, e, playerOf, idOfName) {
  const ours = [...String(leagueRunners).matchAll(/(?:^|;)\s*([^;]+?) scored\b/g)].map(m => idOfName(m[1]))
  if (ours.some(id => !id)) return false
  const theirs = [1, 2, 3].filter(b => e[`BASE${b}_RUN_ID`] && num(e[`RUN${b}_DEST_ID`]) >= 4)
    .map(b => playerOf(e[`BASE${b}_RUN_ID`]))
  if (theirs.some(id => !id) || theirs.length !== ours.length) return false
  return [...ours].sort().join() !== [...theirs].sort().join()
}

/**
 * A half-inning's paired PAs, resolved. RetroWPBL's runs are written only where they still add up to
 * ours over the half: the resolver edits plate appearances and nothing else, so a run RetroWPBL puts
 * on a steal or a wild pitch cannot be moved there, only taken off the PA. Sep 4: RetroWPBL has
 * Claire O'Sullivan scoring as she stole third, the league on Claire Eccles' single, and taking it off
 * the single left the bottom of the 2nd with 4 runs against the line score's 5. Where they would not
 * add up, the league's runs stand for the whole half.
 *
 * `keepRuns` forces the same where the owner has held a half to the league's runners (LEAGUE_HOLDS).
 */
export function resolveHalf(pairs, ctx, keepRuns = false) {
  const moved = keepRuns || pairs.reduce((n, [o, e]) => n + runnersHome(e) - (o.runs_scored ?? 0), 0) !== 0
  let basesBroken = false
  const results = pairs.map(([o, e]) => {
    const r = resolvePA(o, e, { ...ctx, keepRuns: moved, basesBroken })
    if (advanceFromEmptyBase(e)) basesBroken = true
    return r
  })
  return { moved, results }
}

/**
 * Plays where the league's account stands over RetroWPBL's, by the owner's call, each with why. The
 * resolver writes none of these fields for these events.
 */
export const LEAGUE_HOLDS = {
  // Sep 11, SF at BOS, bottom 3: RetroWPBL keeps Jill Albayati in for three more batters. The league's
  // box score and its play log's own substitution both bring Niki Eckert in before Denver Bryant, and
  // RetroWPBL's version left the log saying "Niki Eckert to p" and then Albayati pitching. Flagged to
  // the transcriber (Dec 7, 2026).
  BSH202609110: { events: [33, 34, 35], fields: ['pitcher_id', 'pitcher_name'] },
  // Aug 1, LA at NY, bottom 1 (`halves` are INN_CT|BAT_HOME_ID: the league's runs and runners for the
  // whole half, RetroWPBL's pitches). RetroWPBL has Lahners scoring on Willan's sacrifice fly and Jaida
  // Lee taking third on its throw, then scoring on Ibarra's single. The league has Lee taking third on
  // a catcher's error before the fly, as a row of its own, which this resolver does not edit, so
  // RetroWPBL's runners put two on third and the live view lost a run. The league's box score agrees
  // with the league (Lee 2 RBI, Ibarra 0).
  NYH202608010: { halves: ['1|1'] },
}
const held = (retroId, eventId, field) => !!LEAGUE_HOLDS[retroId]?.events?.includes(Number(eventId))
  && LEAGUE_HOLDS[retroId].fields.includes(field)

const rbiText = (n) => n > 1 ? `, ${n} RBI` : n === 1 ? ', RBI' : ''

/**
 * RetroWPBL's values for one paired PA where they differ from ours, plus its details row.
 *
 * `our` is our play as a reader would see it without this resolver (the mirror with every other
 * correction applied); `e` is Chadwick's event for theirs. `playerOf` maps their id to ours,
 * `nameOf` our id to the roster's name.
 */
export function resolvePA(our, e, { playerOf, nameOf, idOfName = () => null, keepRuns = false, basesBroken = false }) {
  const set = {}
  const notes = []
  let kept = false
  const nameOfRetro = (rid) => nameOf(playerOf(rid))

  // Who batted, and who pitched.
  const batterId = playerOf(e.BAT_ID)
  if (batterId && batterId !== our.batter_id) { set.batter_id = batterId; set.batter_name = nameOf(batterId) }
  // The pitcher CHARGED with the batter, not the one throwing at the end. A reliever who takes over
  // at 2-0, 2-1, 3-0, 3-1 or 3-2 and then walks the batter leaves the walk with the pitcher who left
  // (rule 9.16(h)), which Chadwick applies as RESP_PIT_ID. Sep 12: Eccles relieved O'Sullivan at
  // 2-1 and walked Jamie Mackay, and PIT_ID moved the walk to Eccles against the box score.
  const pitcherId = (e.RESP_PIT_ID || e.PIT_ID) ? playerOf(e.RESP_PIT_ID || e.PIT_ID) : null
  if (pitcherId && pitcherId !== our.pitcher_id) { set.pitcher_id = pitcherId; set.pitcher_name = nameOf(pitcherId) }

  // The pitches.
  const f = feedSequence(e.PITCH_SEQ_TX)
  const ending = pitchEnding(e)
  const oursSeq = our.pitch_sequence ?? ''
  let seq = oursSeq
  if (!f) notes.push(`a pitch letter Retrosheet does not define in ${e.PITCH_SEQ_TX}`)
  else if (f.seq !== oursSeq) {
    // An intentional walk is four automatic balls, and the feed writes it as no pitches at all,
    // which is the truth: none were thrown. Keep that.
    if (ending === 'IBB' && !oursSeq) { /* the same account */ }
    else if (possible(f.seq, ending) || !possible(oursSeq, ending)) seq = f.seq
    else { kept = true; notes.push(`RetroWPBL's ${e.PITCH_SEQ_TX} cannot end in ${ending}; kept ${oursSeq}`) }
  }
  if (seq !== oursSeq) {
    set.pitch_sequence = seq
    const c = sequenceCounts(seq)
    if (c.balls !== our.balls) set.balls = String(c.balls)
    if (c.strikes !== our.strikes) set.strikes = String(c.strikes)
    if (c.fouls !== our.fouls) set.fouls = String(c.fouls)
  }

  // What happened, and who scored.
  const theirOutcome = retroOutcome(e)
  const outcomeChanged = theirOutcome && theirOutcome !== feedOutcome(our.event_type, our.narrative)
  if (outcomeChanged) {
    const et = feedEventType(e)
    if (et && et !== our.event_type) set.event_type = et
  }
  // keepRuns: the half-inning's runs would not add up (resolveHalf), so ours stand.
  const runs = keepRuns ? (our.runs_scored ?? 0) : runnersHome(e)
  if (runs !== (our.runs_scored ?? 0)) set.runs_scored = String(runs)
  // The feed's flag means a RUNNER scored: exactly `runs_scored > 0` on all 3,707 plays of 2026.
  if ((runs > 0) !== !!our.is_scoring_play) set.is_scoring_play = String(runs > 0)
  const isHit = num(e.H_CD) > 0
  if (theirOutcome && isHit !== !!our.is_hit) set.is_hit = String(isHit)

  // The sentence. The league's wording is kept wherever it still describes what happened: the
  // batter's name and the count are brought in line, and where only the runners changed, the
  // batter's half stays and the runners' half is rewritten. A play the league described as
  // something else entirely is written fresh.
  const batterName = set.batter_name ?? our.batter_name ?? nameOf(our.batter_id) ?? 'The batter'
  const rbi = num(e.RBI_CT)
  let narrative = our.narrative ?? ''
  const bracket = countBracket(seq)
  // The runners' half. RetroWPBL's where it has to change (the runs changed, or the league's
  // sentence never described the batter, as on the Aug 20 rows that only say "Madison Willan
  // scored."), since a disagreement about who was on base is the dispute itself. The league's
  // where RetroWPBL's own state contradicts itself (advanceFromEmptyBase) or nothing changed.
  const fromEmpty = advanceFromEmptyBase(e)
  if (fromEmpty) notes.push(`RetroWPBL advances a runner from an empty base in "${e.EVENT_TX}"`)
  const hasBracket = BRACKET.test(narrative)
  const leagueRunners = hasBracket
    ? narrative.slice(narrative.search(BRACKET)).replace(BRACKET, '').replace(/\.\s*$/, '') : ''
  // The same runs by different runners is a rewrite too. Aug 1: the league has Jaida Lee scoring on
  // Willan's sacrifice fly, RetroWPBL has Kylee Lahners scoring there and Lee scoring two batters
  // later; keeping the league's runners left Lee scoring twice and the live view a run short.
  // Not after their bases have contradicted themselves earlier in the half (basesBroken): Aug 6 loses a
  // runner at the force-out at home, and every later runner of theirs is one base off.
  const scorersDiffer = !keepRuns && !basesBroken && hasBracket && !fromEmpty && scorersDisagree(leagueRunners, e, playerOf, idOfName)
  const rewriteRunners = set.runs_scored !== undefined || !hasBracket || scorersDiffer
  let runnersText = leagueRunners
  if (rewriteRunners) {
    if (!fromEmpty) runnersText = runnerClauses(e, nameOfRetro)
    else if (set.runs_scored !== undefined) notes.push("the runs changed, but RetroWPBL's bases contradict themselves here, so the league's runner wording is kept")
  }
  if (rewriteRunners && !fromEmpty && !basesAgree(e, our, playerOf, idOfName)) {
    notes.push('RetroWPBL and the league disagree on who was on base before this play; RetroWPBL\'s runners written')
  }
  if (outcomeChanged || !narrative || !hasBracket) {
    const clause = batterClause(e)
    if (clause) narrative = `${batterName} ${clause}${rbiText(rbi)} ${bracket}${runnersText}.`
    else notes.push(`no sentence for ${e.EVENT_TX}`)
  } else {
    if (set.batter_name && our.batter_name) narrative = narrative.split(our.batter_name).join(set.batter_name)
    // The feed's own batter name, where another correction changed the batter. `our` leaves out this
    // resolver's rows, so once it has taken over a row that fixed the sentence, `our.narrative` is
    // the feed's again. Aug 27: that put "Ayami Sato struck out", a player who never batted, back
    // over the league row's Mo'ne Davis. The head only, since a runner may share the name.
    const raw = our.raw_batter_name
    if (raw && raw !== batterName && BRACKET.test(narrative)) {
      const at = narrative.search(BRACKET)
      narrative = narrative.slice(0, at).split(raw).join(batterName) + narrative.slice(at)
    }
    if ((set.runs_scored !== undefined || scorersDiffer) && BRACKET.test(narrative)) {
      const head = narrative.slice(0, narrative.search(BRACKET)).trim()
        .replace(/,\s*(\d+\s+)?RBI\b/, '')
      narrative = `${head}${rbiText(rbi)} ${bracket}${runnersText}.`
    } else if (set.pitch_sequence !== undefined && BRACKET.test(narrative)) {
      narrative = narrative.replace(BRACKET, bracket)
    }
  }
  if (narrative && narrative !== (our.narrative ?? '')) set.narrative = narrative

  // The details row.
  const bb = ['G', 'F', 'L', 'P'].includes(e.BATTEDBALL_CD) ? e.BATTEDBALL_CD : null
  const details = {
    batted_ball: bb,
    bunt: flag(e.BUNT_FL),
    location: e.BATTEDBALL_LOC_TX || null,
    pickoffs_1b: f?.pickoffs[1] ?? 0, pickoffs_2b: f?.pickoffs[2] ?? 0, pickoffs_3b: f?.pickoffs[3] ?? 0,
    catcher_pickoffs: f?.pickoffs.c ?? 0, runner_going: f?.going ?? 0,
    auto_balls: ending === 'IBB' ? 0 : f?.autoBalls ?? 0, auto_strikes: f?.autoStrikes ?? 0,
    no_pitches: f?.noPitches ?? 0,
    fielding: fieldingOf(e),
  }
  const status = kept ? 'kept' : Object.keys(set).length ? 'resolved' : 'same'
  return { set, details, status, notes }
}

// ─── Who fielded it, and the throws ───────────────────────────────────────────

/**
 * Who fielded the ball, and the fielders who made each out, in the order they touched it.
 *
 * ONE CHAIN PER RUNNER, WHICH IS CHADWICK'S OWN SPLIT (`BAT_PLAY_TX`, `RUN1_PLAY_TX`): a 6-4-3 is the
 * runner's "64" and the batter's "43". A chain with an E in it ("6E3", "96E2") reached a fielder who
 * dropped it, so nobody was out.
 *
 * THE BASE OF A THROWING ERROR IS THE ONE FACT READ FROM THE EVENT TEXT. Chadwick says an error was a
 * throw (`ERR1_CD` T) and by whom, and has no field for where it was going. "E6/TH1" is read only where
 * the text's throwing errors are the same fielders, in the same order, as Chadwick's: all 71 of 2026.
 *
 * Null for a play with none of it. A strikeout the catcher simply caught is one.
 */
export function fieldingOf(e) {
  const plays = []
  for (const [from, chain, dest] of [[0, e.BAT_PLAY_TX, e.BAT_DEST_ID],
    ...[1, 2, 3].filter(b => e[`BASE${b}_RUN_ID`]).map(b => [b, e[`RUN${b}_PLAY_TX`], e[`RUN${b}_DEST_ID`]])]) {
    const m = /^(\d+)(?:E(\d))?$/.exec(chain ?? '')
    if (!m || (from === 0 && num(e.EVENT_CD) === EV.K && chain.length === 1)) continue
    const by = [...m[1], ...(m[2] ?? '')].map(d => SHORT[d])
    if (by.every(Boolean)) plays.push({ from, by, out: !m[2] && num(dest) === 0 })
  }
  const thrown = [1, 2, 3].filter(i => e[`ERR${i}_CD`] === 'T').map(i => String(e[`ERR${i}_FLD_CD`]))
  const text = [...String(e.EVENT_TX ?? '').matchAll(/E(\d)\/TH([123H])?/g)]
  const same = text.length === thrown.length && text.every((m, i) => m[1] === thrown[i])
  const wild = thrown.map((d, i) => ({ by: SHORT[d], base: same && text[i][2] ? (text[i][2] === 'H' ? 4 : Number(text[i][2])) : null }))
  const by = SHORT[num(e.FLD_CD)] ?? null
  return by || plays.length || wild.length ? { by, plays, wild } : null
}

// ─── Between the pitches ──────────────────────────────────────────────────────

// The site's own reading of a substitution row (src/wpbl/liveField.ts), which has no place in a pitch string.
const SUB_ROW = / to (?:p|c|1b|2b|3b|ss|lf|cf|rf|dh)(?: for .+)?$|\bpinch (?:hit|ran) for\b|^\/\s+for\b|\bplaced on (?:first|second|third)$/i
const HELD_ROW = /\bfailed pickoff attempt$/i

/** The league's rows that are neither a plate appearance nor a substitution, with their text. */
const saidOf = (rows) => rows
  .map(r => ({ r, text: String(r.narrative ?? '').replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '') }))
  .filter(x => x.text && !SUB_ROW.test(x.text))
/** A throw over that moved nobody. */
const isHeld = (x) => HELD_ROW.test(x.text) && !/\badvanced\b|\bscored\b|\bout\b/.test(x.text)

/**
 * What happened between one plate appearance's pitches: every pickoff throw, every play, and the pitches a
 * runner was going on. `after` is how many pitches had been thrown.
 *
 *   { events: [{ after: 2, base: 1, by: 'p', row: 41 }, { after: 3, row: 42 }], going: [3] }
 *
 * WHY THE LEAGUE'S ROWS ARE IN IT. The league logs a steal or a pickoff ahead of the plate appearance it
 * interrupted and says only who moved, so the site had to draw it before the first pitch. RetroWPBL's string
 * for the play stops at the pitch it came on. `row` is the league's row for it, where it has one: a play
 * pairs in order, and only where the two accounts have the same number of them or the league split one into
 * a row for each runner; a held runner's throw pairs by the base the runner was on.
 *
 * A throw that ends a play's own string IS that play (picked off, or a steal on the throw), so it is one
 * event and not two. Who was going is not recorded, only that somebody was.
 *
 * `null` with nothing to say, and where the pitches the site shows are not RetroWPBL's, since a count into
 * one is not a place in the other. `why` says which.
 *
 * `runnerEvents` are Chadwick's events inside this plate appearance, `rows` the league's rows before it,
 * `seq` the sequence the site shows.
 */
export function betweenPitches(e, runnerEvents, rows, seq) {
  const raw = String(e.PITCH_SEQ_TX ?? '')
  const theirs = feedSequence(raw)
  if (!/[123>]/.test(raw) && !runnerEvents.length) return { value: null }
  if (!theirs || theirs.seq !== (seq ?? '')) return { value: null, why: `RetroWPBL's ${raw} is not the sequence shown (${seq ?? 'none'})` }
  const ends = runnerEvents.map(x => String(x.PITCH_SEQ_TX ?? ''))
  if (ends.some(x => !raw.startsWith(x))) return { value: null, why: `a runner's play is on ${ends.find(x => !raw.startsWith(x))}, which ${raw} does not start with` }

  const events = [], going = []
  let after = 0, catcher = false, k = 0
  const plays = (at) => { for (; k < ends.length && ends[k].length === at; k++) {
    const last = events[events.length - 1]
    // Only the first play on a string can be its closing throw.
    if (last && !last.play && /[123]$/.test(ends[k]) && ends[k] !== ends[k - 1]) last.play = true
    else events.push({ after, play: true })
  } }
  plays(0)
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (c === '+') catcher = true
    else if ('123'.includes(c)) { events.push({ after, base: Number(c), by: catcher ? 'c' : 'p' }); catcher = false }
    else if (c === '>') going.push(after + 1)
    else if (!'.*N'.includes(c)) { after++; catcher = false }
    plays(i + 1)
  }

  const said = saidOf(rows)
  const moved = said.filter(x => !isHeld(x)), own = events.filter(x => x.play)
  let why
  if (moved.length === own.length) own.forEach((x, i) => { x.row = moved[i].r.sequence })
  // One wild pitch the league logged as a row for each runner.
  else if (own.length === 1 && moved.length > 1) {
    own[0].row = moved[0].r.sequence
    events.splice(events.indexOf(own[0]) + 1, 0, ...moved.slice(1).map(x => ({ after: own[0].after, play: true, row: x.r.sequence })))
  }
  else why = `${moved.length} play(s) between pitches here, ${own.length} in RetroWPBL's ${raw}`
  // In order, each to the next throw at the base its runner was on, between the plays around it.
  let from = 0
  for (const x of said) {
    const paired = events.findIndex(v => v.row === x.r.sequence)
    if (paired >= 0) { from = paired + 1; continue }
    if (!isHeld(x)) continue
    const base = ['first_base', 'second_base', 'third_base'].findIndex(b => x.r[b] && x.text.startsWith(x.r[b])) + 1
    const next = events.findIndex((v, i) => i >= from && v.play && v.row != null)
    const i = events.findIndex((v, j) => j >= from && (next < 0 || j < next) && !v.play && v.row == null && (!base || v.base === base))
    if (i < 0) { why ??= `no throw in ${raw} for "${x.text}"`; continue }
    events[i].row = x.r.sequence
    from = i + 1
  }
  // A play the league has no row for says nothing the site could draw.
  const kept = events.filter(x => x.base || x.row != null).map(({ play, ...x }) => (play && x.row == null ? { ...x, play } : x))
  return { value: kept.length || going.length ? { events: kept, going } : null, why }
}

// ─── The defense ──────────────────────────────────────────────────────────────

/** Chadwick's fielder columns, by the site's position codes. The pitcher is the play's own. */
export const FIELDER_FIELDS = { c: 'POS2_FLD_ID', '1b': 'POS3_FLD_ID', '2b': 'POS4_FLD_ID', '3b': 'POS5_FLD_ID',
  ss: 'POS6_FLD_ID', lf: 'POS7_FLD_ID', cf: 'POS8_FLD_ID', rf: 'POS9_FLD_ID' }

/** The eight fielders behind the pitcher at one event, as our player ids, or null if any is missing. */
export function retroFielders(e, playerOf) {
  const out = {}
  for (const [pos, k] of Object.entries(FIELDER_FIELDS)) {
    const id = e[k] ? playerOf(e[k]) : null
    if (!id) return null
    out[pos] = id
  }
  return out
}

/**
 * Whether RetroWPBL's defense for one side of one game can be used, or why not.
 *
 * All or nothing per team-game. Their lineup can contradict itself: Sep 9 starts Lexi Hastings and
 * Raine Padgham both in center field and nobody at shortstop, where the league's box score has
 * Padgham at short. One bad `start` record makes every event of the game wrong at two positions, not
 * only the empty one, so the whole team-game falls back to the feed's replay rather than keeping the
 * events that merely look complete.
 *
 * `side` is Chadwick's BAT_HOME_ID of the batting team: 0 means the home team is in the field.
 */
export function defenseCheck(events, side, playerOf) {
  for (const e of events) {
    if (String(e.BAT_HOME_ID) !== String(side)) continue
    const f = retroFielders(e, playerOf)
    if (!f) return { ok: false, reason: `event ${e.EVENT_ID} (${e.EVENT_TX}) has a position nobody is at` }
    const ids = [...Object.values(f), e.PIT_ID ? playerOf(e.PIT_ID) : null]
    if (new Set(ids).size !== ids.length) return { ok: false, reason: `event ${e.EVENT_ID} (${e.EVENT_TX}) has one player at two positions` }
  }
  return { ok: true }
}

// ─── Run ──────────────────────────────────────────────────────────────────────

const RESOLVED_FIELDS = ['batter_id', 'batter_name', 'pitcher_id', 'pitcher_name', 'event_type',
  'runs_scored', 'is_hit', 'is_scoring_play', 'narrative', 'pitch_sequence', 'balls', 'strikes', 'fouls']
// Sources the resolver may replace: the two automated jobs RetroWPBL outranks.
const TAKEOVER = new Set(['retrowpbl', 'external', 'league'])

// ─── The scorers' notes ───────────────────────────────────────────────────────

/**
 * RetroWPBL's remarks on the plays of one game, each with the play it is about.
 *
 * TWO KINDS OF COMMENT ARE IN THE FILES, and the scorers mark them apart: one that starts with "$" is about
 * the baseball ("$Excellent diving stop by Leguizamon"), and one that does not is about the scoring of it
 * (an outage, a pitch taken from the league's log, an ejection record). All 961 were read on Dec 22, 2026
 * and the mark held: 867 and 94. Only the first kind is passed on, WORD FOR WORD, "$" aside.
 *
 * A comment has no field for its play. It follows the record it is about, so after a `play` it is about that
 * play (`event`). After a substitution, a lineup or a stoppage it is about what happened before the next
 * play: `before` is that play and `after` the pitches already thrown to its batter.
 *
 * One remark can run over several records, at 94 characters each; they come back as lines, joined by "\n".
 *
 * `records` are the game's, by idx; `events` Chadwick's. Neither counts a no-play, and the two must agree on
 * every other play or nothing here is safe to place.
 */
export function scorerNotes(records, events) {
  const real = events.filter(e => e.EVENT_TX !== 'NP')
  const plays = records.filter(r => r.kind === 'play' && r.event !== 'NP')
  if (plays.length !== real.length || plays.some((p, i) => p.event !== real[i].EVENT_TX)) {
    return { notes: [], why: `${plays.length} plays in the file, ${real.length} from Chadwick, or not the same ones` }
  }
  const notes = []
  let k = 0, last = null, thrown = null, open = null
  for (const r of records) {
    if (r.kind !== 'com') {
      open = null
      if (r.kind === 'play') thrown = r.event === 'NP' ? { batter: r.retro_player_id, pitches: r.pitches } : null
      if (r.kind === 'play' && r.event !== 'NP') k++
      last = r
      continue
    }
    const text = /^com,"?\$(.*?)"?$/.exec(r.raw)?.[1].replace(/""/g, '"')
    if (!text) continue
    if (open) { open.text += `\n${text}`; continue }
    if (last?.kind === 'play' && last.event !== 'NP') open = { event: real[k - 1], text }
    else if (real[k]) {
      const same = thrown && thrown.batter === plays[k].retro_player_id
      open = { before: real[k], after: same ? (feedSequence(thrown.pitches)?.seq.length ?? 0) : 0, text }
    } else return { notes, why: `"${text}" is after the last play` }
    notes.push(open)
  }
  return { notes }
}

/**
 * The league's row for each of a run of runners' plays, or null for all of them where the two accounts do
 * not have the same number. One play the league logged a runner at a time is its last row, when all of it
 * has been seen.
 */
export function runnerRows(runnerEvents, rows) {
  const moved = saidOf(rows).filter(x => !isHeld(x)).map(x => x.r.sequence)
  if (moved.length === runnerEvents.length) return moved
  if (runnerEvents.length === 1 && moved.length > 1) return [moved[moved.length - 1]]
  return runnerEvents.map(() => null)
}

async function main() {
  const url = process.env.SUPABASE_DB_URL
  if (!url) {
    console.error('SUPABASE_DB_URL is not set. Run with: node --env-file=.env scripts/resolve-wpbl-retro.mjs')
    process.exit(2)
  }
  const db = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await db.connect()
  try {
    const events = (await db.query(
      'select retro_game_id, game_id, event_id, fields from public.wpbl_retro_events order by retro_game_id, event_id')).rows
    const comGames = new Map()
    for (const r of (await db.query('select retro_game_id, kind, retro_player_id, pitches, event, raw from public.wpbl_retro_records order by retro_game_id, idx')).rows) {
      (comGames.get(r.retro_game_id) ?? comGames.set(r.retro_game_id, []).get(r.retro_game_id)).push(r)
    }
    const map = (await db.query('select retro_id, player_id from public.wpbl_retro_players where player_id is not null')).rows
    const roster = (await db.query('select id, name from public.wpbl_players')).rows
    const plays = (await db.query(
      `select p.game_id, p.sequence, p.inning, p.half, p.batter_id, p.batter_name, p.pitcher_id,
              p.pitcher_name, p.event_type, p.narrative, p.pitch_sequence, p.balls, p.strikes, p.fouls,
              p.runs_scored, p.is_hit, p.is_scoring_play, p.first_base, p.second_base, p.third_base
       from public.wpbl_game_plays p join public.wpbl_games g on g.id = p.game_id
       where g.status = 'final'`)).rows
    const corrections = (await db.query(
      'select id, game_id, sequence, field, new_value, source from public.wpbl_play_corrections')).rows
    const games = new Map((await db.query('select id, home_team_id, away_team_id from public.wpbl_games')).rows
      .map(g => [g.id, g]))
    if (!events.length) throw new Error('wpbl_retro_events is empty: run `npm run retro-sync` first')

    const players = new Map(map.map(r => [r.retro_id, r.player_id]))
    const playerOf = (rid) => players.get(rid) ?? null
    const names = new Map(roster.map(r => [r.id, r.name]))
    const nameOf = (id) => names.get(id) ?? null
    // The feed names its runners as text. The roster's spelling, and each name the play log itself
    // gives a batter id (its own spellings: "Val Perez"), turn a runner back into a player.
    const fold = (n) => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
    const byName = new Map(roster.map(r => [fold(r.name), r.id]))
    for (const p of plays) if (p.batter_name && p.batter_id) byName.set(fold(p.batter_name), p.batter_id)
    const idOfName = (n) => byName.get(fold(n)) ?? null

    // Ours as a reader sees it without the resolver: every other source's corrections applied.
    const keyOf = (g, s, f) => `${g}:${s}:${f}`
    const existing = new Map(corrections.map(c => [keyOf(c.game_id, c.sequence, c.field), c]))
    const NUM = new Set(['runs_scored', 'balls', 'strikes', 'fouls'])
    const BOOL = new Set(['is_hit', 'is_scoring_play'])
    const ourByGame = new Map()
    for (const p of plays) {
      const q = { ...p, raw_batter_name: p.batter_name }
      for (const f of RESOLVED_FIELDS) {
        const c = existing.get(keyOf(p.game_id, p.sequence, f))
        if (!c || c.source === 'retrowpbl') continue
        q[f] = NUM.has(f) ? Number(c.new_value) : BOOL.has(f) ? c.new_value === 'true' : c.new_value
      }
      ;(ourByGame.get(p.game_id) ?? ourByGame.set(p.game_id, []).get(p.game_id)).push(q)
    }
    const evByGame = new Map()
    for (const r of events) {
      (evByGame.get(r.retro_game_id) ?? evByGame.set(r.retro_game_id, { gameId: r.game_id, list: [] }).get(r.retro_game_id))
        .list.push(r.fields)
    }

    const want = new Map()
    const detailRows = []
    const skipped = [], kept = [], conflicts = [], notes = []
    const tally = { pas: 0, same: 0, resolved: 0, kept: 0, fields: {} }
    let orphanPickoffs = 0

    const defenseSkipped = [], unplaced = [], notesUnplaced = []
    let notesPlaced = 0
    for (const [retroId, { gameId, list }] of evByGame) {
      const theirs = theirPlateAppearances(list)
      // The defense, per side: BAT_HOME_ID 1 means the visitors are in the field.
      const g = games.get(gameId)
      const defense = {}
      for (const side of ['0', '1']) {
        const check = defenseCheck(list, side, playerOf)
        const team = side === '1' ? g?.away_team_id : g?.home_team_id
        defense[side] = check.ok && team ? team : null
        if (!check.ok) defenseSkipped.push(`${retroId} ${side === '1' ? 'visitors' : 'home team'}: ${check.reason}`)
      }
      orphanPickoffs += theirs.orphanPickoffs
      const ours = [...(ourByGame.get(gameId) ?? [])].sort((a, b) => a.sequence - b.sequence)
      const ourHalves = ourPlateAppearances(ours)
      // Every event's row in the league's log, and the details row that carries what is said about it.
      const rowOf = new Map(), detailOf = new Map()
      const place = (evs, rows, detail) => {
        const seqs = runnerRows(evs, rows)
        evs.forEach((x, j) => { if (seqs[j] != null) rowOf.set(x, seqs[j]); detailOf.set(x, detail) })
      }
      for (const k of new Set([...ourHalves.keys(), ...theirs.halves.keys()])) {
        const paired = pairHalf(ourHalves.get(k) ?? [], theirs.halves.get(k) ?? [], playerOf)
        const [inn, side] = k.split('|')
        const where = `${retroId} ${side === '0' ? 'top' : 'bottom'} ${inn}`
        if (!paired.pairs) { skipped.push(`${where}: ${paired.reason}`); continue }
        const heldHalf = !!LEAGUE_HOLDS[retroId]?.halves?.includes(k)
        const { moved, results } = resolveHalf(paired.pairs, { playerOf, nameOf, idOfName }, heldHalf)
        if (moved) notes.push(`${where}: ${heldHalf ? "held to the league's runners (LEAGUE_HOLDS)" : "RetroWPBL's runs on the PAs do not add up to ours, so the league's runs stand"}`)
        for (const [i, [o, e]] of paired.pairs.entries()) {
          const r = results[i]
          tally.pas++; tally[r.status]++
          if (r.status === 'kept') kept.push(`${where}, ${nameOf(playerOf(e.BAT_ID))}: ${r.notes.join('; ')}`)
          else for (const n of r.notes) notes.push(`${where}: ${n}`)
          const team = defense[String(e.BAT_HOME_ID)]
          const fielders = team ? retroFielders(e, playerOf) : null
          const before = i ? paired.pairs[i - 1][0].sequence : -1
          const rows = ours.filter(p => p.inning === o.inning && p.half === o.half && p.sequence > before && p.sequence < o.sequence)
          const shown = r.set.pitch_sequence !== undefined && !held(retroId, e.EVENT_ID, 'pitch_sequence') ? r.set.pitch_sequence : o.pitch_sequence
          const between = betweenPitches(e, theirs.runners.get(e) ?? [], rows, shown)
          if (between.why) unplaced.push(`${where} seq ${o.sequence}: ${between.why}`)
          const detail = { game_id: gameId, sequence: o.sequence, retro_game_id: retroId, scorer_notes: null,
            retro_event_id: Number(e.EVENT_ID), status: r.status, ...r.details,
            fielding: r.details.fielding && JSON.stringify(r.details.fielding),
            between_pitches: between.value && JSON.stringify(between.value),
            fielders: fielders ? JSON.stringify({ team, ...fielders }) : null }
          detailRows.push(detail)
          rowOf.set(e, o.sequence)
          detailOf.set(e, detail)
          place(theirs.runners.get(e) ?? [], rows, detail)
          if (i === paired.pairs.length - 1) {
            place(theirs.cut.get(k) ?? [], ours.filter(p => p.inning === o.inning && p.half === o.half && p.sequence > o.sequence), detail)
          }
          for (const [field, value] of Object.entries(r.set)) {
            if (held(retroId, e.EVENT_ID, field)) continue
            const key = keyOf(gameId, o.sequence, field)
            const other = existing.get(key)
            if (other && !TAKEOVER.has(other.source)) {
              if (String(other.new_value) !== String(value)) {
                conflicts.push(`${where} seq ${o.sequence} ${field}: ${other.source} correction says "${other.new_value}", RetroWPBL "${value}"`)
              }
              continue
            }
            tally.fields[field] = (tally.fields[field] ?? 0) + 1
            const old = o[field]
            want.set(key, { game_id: gameId, sequence: o.sequence, field,
              new_value: value == null ? null : String(value), old_value: old == null ? null : String(old),
              reason: `RetroWPBL ${retroId}, event ${e.EVENT_ID}: "${e.EVENT_TX}" on ${e.PITCH_SEQ_TX || 'no pitches'}.` })
          }
        }
      }
      const said = scorerNotes(comGames.get(retroId) ?? [], list)
      if (said.why) notesUnplaced.push(`${retroId}: ${said.why}`)
      for (const n of said.notes) {
        const x = n.event ?? n.before, row = rowOf.get(x)
        if (row == null) { notesUnplaced.push(`${retroId} ${x.EVENT_TX}: "${n.text.split('\n')[0]}"`); continue }
        const d = detailOf.get(x)
        ;(d.scorer_notes ??= []).push(n.event ? { row, text: n.text } : { before: row, after: n.after, text: n.text })
        notesPlaced++
      }
    }

    for (const d of detailRows) d.scorer_notes &&= JSON.stringify(d.scorer_notes)

    const mine = corrections.filter(c => c.source === 'retrowpbl')
    const toWrite = [...want.values()].filter(w => {
      const c = existing.get(keyOf(w.game_id, w.sequence, w.field))
      return !c || c.source !== 'retrowpbl' || c.new_value !== w.new_value
    })
    const toRemove = mine.filter(c => !want.has(keyOf(c.game_id, c.sequence, c.field)))

    console.log(`${tally.pas} plate appearances paired: ${tally.same} the same, ${tally.resolved} resolved to RetroWPBL, ${tally.kept} kept ours.`)
    console.log(`Fields: ${Object.entries(tally.fields).map(([f, n]) => `${f} ${n}`).join(', ') || 'none'}`)
    console.log(`${DRY_RUN ? 'Would write' : 'Writing'} ${toWrite.length} correction(s), ${DRY_RUN ? 'would remove' : 'removing'} ${toRemove.length}; ${detailRows.length} details row(s).`)
    const list = (title, rows) => { if (rows.length) { console.log(`\n${rows.length} ${title}`); for (const s of rows) console.log(`  ${s}`) } }
    list('half-inning(s) not paired, left as the league has them:', skipped)
    list("kept ours, because RetroWPBL's cannot have happened:", kept)
    list('disagreement(s) with a correction a person or the validator made (left alone):', conflicts)
    list('note(s):', notes)
    list("team-game(s) whose RetroWPBL defense contradicts itself, left to the feed's replay:", defenseSkipped)
    list('plate appearance(s) where something between pitches could not be placed:', unplaced)
    list('scorer note(s) with no row of the league\'s to go on:', notesUnplaced)
    console.log(`\n${notesPlaced} scorer note(s) placed.`)
    if (orphanPickoffs) console.log(`\n${orphanPickoffs} pickoff throw(s) came in a PA the half-inning ended first, so on no PA's row.`)
    if (VERBOSE) for (const w of [...want.values()].sort((a, b) => a.game_id.localeCompare(b.game_id) || a.sequence - b.sequence)) {
      console.log(`  ${w.game_id.slice(0, 8)} #${w.sequence} ${w.field}: ${w.old_value} -> ${w.new_value}`)
    }
    if (DRY_RUN) {
      // The details are rewritten whole on every run, so what a run would really change is said here.
      const now = new Map((await db.query('select * from public.wpbl_play_details')).rows.map(r => [`${r.game_id}:${r.sequence}`, r]))
      // Keys in one order all the way down: Postgres keeps a jsonb's in its own, which is not a change.
      const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
        ? Object.keys(v).sort().map(k => [k, sorted(v[k])]) : v
      const flat = (v) => v == null ? null : typeof v === 'object' ? JSON.stringify(sorted(v)) : String(v)
      const parsed = (v) => typeof v === 'string' && /^(?:\{|\[\{)/.test(v) ? JSON.parse(v) : v
      const changed = {}
      for (const d of detailRows) {
        const old = now.get(`${d.game_id}:${d.sequence}`)
        now.delete(`${d.game_id}:${d.sequence}`)
        if (!old) { changed['(new row)'] = (changed['(new row)'] ?? 0) + 1; continue }
        for (const k of Object.keys(d)) if (flat(parsed(d[k])) !== flat(old[k])) changed[k] = (changed[k] ?? 0) + 1
      }
      if (now.size) changed['(row removed)'] = now.size
      console.log(`Details that would change, by column: ${Object.entries(changed).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`)
      return
    }

    await db.query('begin')
    try {
      for (const c of toRemove) {
        await db.query("delete from public.wpbl_play_corrections where id = $1 and source = 'retrowpbl'", [c.id])
      }
      for (const w of toWrite) {
        await db.query(
          `insert into public.wpbl_play_corrections (game_id, sequence, field, old_value, new_value, reason, source)
           values ($1, $2, $3, $4, $5, $6, 'retrowpbl')
           on conflict (game_id, sequence, field) do update set
             old_value = excluded.old_value, new_value = excluded.new_value, reason = excluded.reason,
             source = 'retrowpbl', created_at = now()
           where public.wpbl_play_corrections.source in ('retrowpbl', 'external', 'league')`,
          [w.game_id, w.sequence, w.field, w.old_value, w.new_value, w.reason])
      }
      await db.query('delete from public.wpbl_play_details')
      const cols = ['game_id', 'sequence', 'retro_game_id', 'retro_event_id', 'status', 'batted_ball', 'bunt', 'location',
        'pickoffs_1b', 'pickoffs_2b', 'pickoffs_3b', 'catcher_pickoffs', 'runner_going', 'auto_balls', 'auto_strikes', 'no_pitches',
        'fielders', 'fielding', 'between_pitches', 'scorer_notes']
      const types = ['uuid', 'int', 'text', 'int', 'text', 'text', 'boolean', 'text',
        'smallint', 'smallint', 'smallint', 'smallint', 'smallint', 'smallint', 'smallint', 'smallint', 'jsonb', 'jsonb', 'jsonb', 'jsonb']
      await db.query(
        `insert into public.wpbl_play_details (${cols.join(', ')})
         select * from unnest(${cols.map((_, i) => `$${i + 1}::${types[i]}[]`).join(', ')})`,
        cols.map(c => detailRows.map(r => r[c])))
      await db.query('commit')
    } catch (err) {
      await db.query('rollback')
      throw err
    }
    console.log('Done.')
  } finally {
    await db.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err); process.exit(1) })
}
