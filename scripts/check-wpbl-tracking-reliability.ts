/**
 * check-wpbl-tracking-reliability.ts: how many pitches or balls each tracked stat needs before
 * it measures the player rather than the bounces. The Tracked board's gates come from here.
 *
 * WHY. A board ranks averages, and an average over a handful of balls ranks luck. The gates in
 * src/wpbl/tracking.ts (`trackedMinPitches`, `trackedMinBalls`) were set by eye; measured on
 * 2026's regular season (Dec 12) they hold: exit velocity 0.73 at the 30-ball gate, hard-hit rate
 * 0.78, a pitcher's fastball speed and spin 0.99 by the second fastball. Launch angle (0.20) and
 * ground-ball rate (0.28) do not, and need 120 to 180 balls, so they stay off a ranked board until
 * a gate of their own. Each new column on the Tracked board needs its gate from here, and each
 * season's sample moves these numbers, so they are measured rather than guessed or copied from MLB.
 *
 * PLATE DISCIPLINE (src/wpbl/derive/discipline.ts) is measured from the same pitches the board
 * reads: TrackMan's location on the batter's own zone, the corrected play log's call through
 * `wpbl_pitch_links`, each read by the board's own functions (`explorerPitches`, `readPitch`), so
 * the script cannot measure a different Chase% from the one the board ranks. Each rate is measured
 * in its own denominator (Chase% in pitches out of the zone), and "At gate" is `disciplineMin`'s.
 * A rate with no gate yet prints a dash there: add one to `DISCIPLINE_GATES` before it ranks.
 *
 * THE PERCENTILE PANEL'S RATES (docs/SAVANT_PLAN.md): Barrel% off the stored balls' prices, Sweet-spot%,
 * K% and BB% per plate appearance, and extension, each with its gate in the source that ranks it.
 * And the Value rows: runs per plate appearance on linear weights for hitters and pitchers, each
 * priced baserunning decision, and each pitch's run value by pitcher and group of pitch.
 *
 * THE PLAYOFFS ARE TOO FEW TO MEASURE THEMSELVES: 2026's 10 games give 18 batters about six balls
 * a half, and a ground-ball rate correlating below zero. Read the regular season's "n" for them
 * instead; at the playoff slice's 10-ball gate that is 0.36 for exit velocity and 0.56 for hard-hit.
 *
 * HOW. Split-half reliability: each player's events split at random into two halves, the halves'
 * averages correlated across players, repeated over many random splits. A half of m events
 * correlating at r gives a per-event signal-to-noise k = r / (m (1 - r)), and a sample of n
 * events is reliable to n k / (1 + n k) (Spearman-Brown). Reported: the events for 0.5 and 0.7,
 * and the reliability at the board's own gate. Read 0.5 as "half signal", and 0.7 as the bar a
 * ranked board should clear.
 *
 * Usage:
 *   npm run tracking-reliability                   # latest season, regular season only
 *   npm run tracking-reliability -- --season 2026
 *   npm run tracking-reliability -- --playoffs     # the postseason alone
 *
 * Needs SUPABASE_DB_URL. Reads `wpbl_tracking_events`, which already drops the radar's misreads.
 */
import pg from 'pg'
import { ANGLE_BANDS, SWEET_SPOT, WPBL_HARD_HIT_MPH, trackedMinBalls, trackedMinPitches } from '../src/wpbl/tracking'
import { pitchTypeKey, trustedSpin } from '../src/wpbl/trackingReadings'
import { applyPlayCorrections, type WpblPlayCorrection } from '../src/wpbl/playCorrections'
import { explorerPitches, type ExplorerPlay, type ExplorerPlayer, type ExplorerRow } from '../src/wpbl/derive/pitchExplorer'
import { buildRunExpectancy, playRunValues, type RunValueGame } from '../src/wpbl/derive/runExpectancy'
import { countValues } from '../src/wpbl/derive/countValue'
import { pitchWorthKey, pitchWorths } from '../src/wpbl/derive/pitchValue'
import type { WpblRunValuePlay } from '../src/wpbl/types'
import { contactResult, isBarrel } from '../src/wpbl/derive/expectedStats'
import { wobaWeights } from '../src/wpbl/derive/linearWeights'
import { baserunningEvents, runnerIds } from '../src/wpbl/derive/baserunning'
import { pitchGroupOf } from '../src/wpbl/derive/stuff'
import { isSacBunt } from '../src/league/sacrifice'
import { pitcherTempo, tempoMinGaps, type TempoPlay } from '../src/wpbl/derive/tempo'
import { classifyPa } from '../src/wpbl/derive/matchups'
import { isPlateAppearance } from '../src/wpbl/league'
import { DISCIPLINE_GATES, DISCIPLINE_RATES, disciplineMin, readPitch, type DisciplineRate } from '../src/wpbl/derive/discipline'

interface Ev { id: string; player: string; v: number }
interface Stat {
  name: string
  /** Balls in play or pitches: which gate the board ranks it by. */
  unit: 'balls' | 'pitches'
  events: Ev[]
  /** The board's gate in this stat's own events, when it is not one of the two above. Null: none yet. */
  gate?: number | null
}

const args = process.argv.slice(2)
const flag = (name: string): string | null => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] ?? null : null
}
const playoffs = args.includes('--playoffs')
const SPLITS = 200
// A player counts in a split only with this many events in each half: fewer and one ball decides
// the half, which drags the correlation down for every stat alike.
const MIN_HALF = 5

// Deterministic, so two runs on the same data print the same numbers.
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN
}

/**
 * The same question by one-way analysis of variance, every event at once and no random splits: the
 * spread between players' averages, less what their sample sizes alone would spread them by, is the
 * spread of the skill (the unbalanced-groups estimator). Returns the per-event signal-to-noise k
 * the split-half method estimates, so the two read on one scale.
 *
 * WHY A SECOND METHOD. Split halves need each player in both halves, and a board of 40 players is
 * few enough that the answer moved with the cutoff: batters' Chase% needed 480 out-of-zone pitches
 * for 0.7 at one cutoff and 3,000 at another (Dec 12, 2026). This one is deterministic and weighs a
 * player by their sample, so the gates are set from it and the split halves stay as a check.
 */
function anova(events: Ev[]): { k: number; players: number } | null {
  const by = new Map<string, number[]>()
  for (const e of events) (by.get(e.player) ?? by.set(e.player, []).get(e.player)!).push(e.v)
  const groups = [...by.values()].filter(g => g.length >= 2 * MIN_HALF)
  if (groups.length < 8) return null
  let N = 0, sumSq = 0, within = 0, sum = 0
  for (const g of groups) {
    const m = g.reduce((a, b) => a + b, 0) / g.length
    N += g.length; sumSq += g.length ** 2; sum += m * g.length
    for (const v of g) within += (v - m) ** 2
  }
  const mu = sum / N
  let between = 0
  for (const g of groups) between += g.length * (g.reduce((a, b) => a + b, 0) / g.length - mu) ** 2
  const sw = within / (N - groups.length)
  const tau = (between - (groups.length - 1) * sw) / (N - sumSq / N)
  return { k: sw > 0 && tau > 0 ? tau / sw : 0, players: groups.length }
}

/** Mean split-half correlation, the mean half size it was measured at, and the players in it. */
function splitHalf(events: Ev[]): { r: number; m: number; players: number } | null {
  const by = new Map<string, Ev[]>()
  for (const e of events) (by.get(e.player) ?? by.set(e.player, []).get(e.player)!).push(e)
  const rs: number[] = [], ms: number[] = []
  let players = 0
  for (let s = 0; s < SPLITS; s++) {
    const a: number[] = [], b: number[] = [], sizes: number[] = []
    for (const evs of by.values()) {
      const h0: number[] = [], h1: number[] = []
      for (const e of evs) (hash(`${s}:${e.id}`) & 1 ? h1 : h0).push(e.v)
      if (h0.length < MIN_HALF || h1.length < MIN_HALF) continue
      a.push(h0.reduce((x, y) => x + y, 0) / h0.length)
      b.push(h1.reduce((x, y) => x + y, 0) / h1.length)
      sizes.push((h0.length + h1.length) / 2)
    }
    if (a.length < 8) continue
    const r = pearson(a, b)
    if (!Number.isFinite(r)) continue
    // The HARMONIC mean of the half sizes, not the plain one. A half's noise variance goes as 1/m, so
    // the correlation's noise is the average of 1/m across players, and a board that mixes ten-pitch
    // relievers with 300-pitch starters is as noisy as the harmonic mean says. The plain mean let
    // the starters' big halves stand for the relievers' small ones, and read Swing% at 0.15 where a
    // direct check of the regulars put it near 0.6 (Dec 12, 2026). It moves every row a little.
    rs.push(r); ms.push(sizes.length / sizes.reduce((x, y) => x + 1 / y, 0)); players = Math.max(players, a.length)
  }
  if (!rs.length) return null
  return { r: rs.reduce((x, y) => x + y, 0) / rs.length, m: ms.reduce((x, y) => x + y, 0) / ms.length, players }
}

async function main() {
  const url = process.env.SUPABASE_DB_URL
  if (!url) throw new Error('Set SUPABASE_DB_URL in .env.')
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await client.connect()
  const seasonArg = flag('--season')
  const { rows: [{ latest }] } = await client.query<{ latest: number }>('select max(season)::int as latest from wpbl_tracking_events')
  const season = seasonArg ? Number(seasonArg) : latest
  const { rows } = await client.query<{
    activity_id: string; pitcher_id: string | null; batter_id: string | null; release_speed: string | null
    spin_rate_rpm: string | null; pitch_type: string | null; exit_speed: string | null; launch_angle: string | null
    board_pitch: boolean | null; batted: boolean | null; fair: boolean | null; game_id: string
  }>(
    // The postseason by its game type, as src/wpbl/season.ts reads it: the feed marks 2026's
    // playoff games `counts_in_standings: true`, so that flag alone counts them as regular season.
    `select activity_id, game_id, pitcher_id, batter_id, release_speed, spin_rate_rpm, pitch_type, exit_speed,
            launch_angle, board_pitch, batted, fair
     from wpbl_tracking_events
     where season = $1 and (coalesce(game_type, '') ilike '%post%' or counts_in_standings is false) = $2`,
    [season, playoffs],
  )

  // Every pitch of the slice's finals with its link, and the corrected plays and the players the
  // board reads them with. The postseason by game type, as above.
  const { rows: pitchRows } = await client.query<Record<string, unknown>>(
    `select t.activity_id, t.game_id, t.pitcher_id as pitcher_feed_id, t.batter_id as batter_feed_id, t.pitch_type,
            t.release_speed::float8 as release_speed, public.wpbl_num(t.raw->>'plate_location_side')::float8 as side,
            t.plate_location_height::float8 as height, t.raw->>'half' as half,
            t.spin_rate_rpm::float8 as spin, public.wpbl_num(t.raw->>'horizontal_break')::float8 as hbreak,
            t.vertical_break::float8 as vbreak, t.extension::float8 as extension,
            (t.raw->>'strike_zone_decision') = 'BallIntentional' as intentional, t.raw->>'occurred_at' as at,
            l.play_sequence, l.pitch_index
     from wpbl_pitch_tracking t
     join wpbl_games g on g.id = t.game_id
     left join wpbl_pitch_links l on l.activity_id = t.activity_id
     where t.kind = 'pitch' and g.status = 'final' and extract(year from g.game_date)::int = $1
       and (coalesce(g.game_type, '') ilike '%post%' or g.counts_in_standings is false) = $2`,
    [season, playoffs],
  )
  const gameIds = [...new Set(pitchRows.map(r => String(r.game_id)))]
  const { rows: rawPlays } = await client.query<ExplorerPlay & { id: string }>(
    'select * from wpbl_game_plays where game_id = any($1)', [gameIds])
  const { rows: corrections } = await client.query<WpblPlayCorrection>(
    'select * from wpbl_play_corrections where game_id = any($1)', [gameIds])
  const { rows: people } = await client.query<ExplorerPlayer>('select id, name, api_id, api_ids, bats, throws, height_in from wpbl_players')
  const { rows: gameRows } = await client.query<RunValueGame>('select * from wpbl_games where id = any($1)', [gameIds])
  // The stored balls' prices (compute-wpbl-tracked-seasons.ts), for Barrel%: each ball is priced
  // once by the league's contact model, and a barrel is read off its xBA and xSLG.
  const { rows: priced } = await client.query<{ game_id: string; play_sequence: number; batter_id: string | null; xba: number | null; xslg: number | null }>(
    'select game_id, play_sequence, batter_id, xba, xslg from wpbl_tracked_balls where season = $1 and postseason = $2 and xba is not null',
    [season, playoffs])
  await client.end()

  const games = new Set(rows.map(r => r.game_id)).size
  const num = (s: string | null) => (s == null ? null : Number(s))
  const balls: Ev[] = [], hard: Ev[] = [], launch: Ev[] = [], grounders: Ev[] = []
  // The same balls by who threw them. Measured, not ranked: on 2026's regular season (Dec 12) exit
  // velocity against needed 71 fair balls for 0.5 and hard-hit against 70, and the most any pitcher
  // allowed was 83. A batter decides how hard a ball is hit far more than the pitcher does.
  const ballsAgainst: Ev[] = [], hardAgainst: Ev[] = []
  const velo: Ev[] = [], spin: Ev[] = []
  const sweet: Ev[] = [], groundersAgainst: Ev[] = []
  let boardPitches = 0, fastballs = 0, spun = 0
  for (const r of rows) {
    const exit = num(r.exit_speed), la = num(r.launch_angle)
    if (r.batted && r.fair && r.batter_id && exit != null) {
      balls.push({ id: r.activity_id, player: r.batter_id, v: exit })
      hard.push({ id: r.activity_id, player: r.batter_id, v: exit >= WPBL_HARD_HIT_MPH ? 1 : 0 })
      if (r.pitcher_id) {
        ballsAgainst.push({ id: r.activity_id, player: r.pitcher_id, v: exit })
        hardAgainst.push({ id: r.activity_id, player: r.pitcher_id, v: exit >= WPBL_HARD_HIT_MPH ? 1 : 0 })
      }
      if (la != null) {
        launch.push({ id: r.activity_id, player: r.batter_id, v: la })
        grounders.push({ id: r.activity_id, player: r.batter_id, v: la < ANGLE_BANDS.liner ? 1 : 0 })
        sweet.push({ id: r.activity_id, player: r.batter_id, v: la >= SWEET_SPOT.min && la <= SWEET_SPOT.max ? 1 : 0 })
        if (r.pitcher_id) groundersAgainst.push({ id: r.activity_id, player: r.pitcher_id, v: la < ANGLE_BANDS.liner ? 1 : 0 })
      }
    }
    if (r.board_pitch && r.pitcher_id) {
      boardPitches++
      const v = num(r.release_speed), s = num(r.spin_rate_rpm)
      if (pitchTypeKey(r.pitch_type) === 'Fastball' && v != null && v > 30) {
        fastballs++
        velo.push({ id: r.activity_id, player: r.pitcher_id, v })
        if (s != null && s > 0) { spun++; spin.push({ id: r.activity_id, player: r.pitcher_id, v: s }) }
      }
    }
  }
  // ── Plate discipline: one event per pitch, in each rate's own denominator. ──
  const rowsIn: ExplorerRow[] = pitchRows.map(r => ({
    activity_id: String(r.activity_id), game_id: String(r.game_id),
    pitcher_feed_id: r.pitcher_feed_id == null ? null : String(r.pitcher_feed_id),
    batter_feed_id: r.batter_feed_id == null ? null : String(r.batter_feed_id),
    pitch_type: (r.pitch_type as string | null) ?? null, release_speed: num(r.release_speed as string | null),
    side: num(r.side as string | null), height: num(r.height as string | null),
    spin: trustedSpin(num(r.spin as string | null)), hbreak: num(r.hbreak as string | null),
    vbreak: num(r.vbreak as string | null), extension: num(r.extension as string | null), exit_speed: null, launch_angle: null,
    play_sequence: num(r.play_sequence as string | null), pitch_index: num(r.pitch_index as string | null),
    half: r.half === 'top' || r.half === 'bottom' ? r.half : null, intentional: r.intentional === true,
    occurred_at: r.at == null ? null : String(r.at),
  }))
  const plays = applyPlayCorrections(rawPlays, corrections)
  // Typed as the board types them: the feed's type, else the pitcher's own estimate. Every row of a
  // season is each pitcher's whole record, which the estimate needs.
  const pitches = explorerPitches(rowsIn, plays, people, { estimate: true })
  type Side = 'hitting' | 'pitching'
  const disc: Record<Side, Record<DisciplineRate, Ev[]>> = {
    hitting: { zone: [], swing: [], chase: [], zoneSwing: [], zoneContact: [], whiff: [], csw: [] },
    pitching: { zone: [], swing: [], chase: [], zoneSwing: [], zoneContact: [], whiff: [], csw: [] },
  }
  for (const pt of pitches) {
    const r = readPitch(pt)
    for (const [side, player] of [['hitting', pt.batterId], ['pitching', pt.pitcherId]] as const) {
      if (!player) continue
      const push = (k: DisciplineRate, v: boolean) => disc[side][k].push({ id: pt.id, player, v: v ? 1 : 0 })
      if (r.zone != null) push('zone', r.zone)
      if (r.swing == null) continue
      push('swing', r.swing)
      push('csw', r.calledStrike || r.whiff)
      if (r.swing) push('whiff', r.whiff)
      if (r.zone === true) { push('zoneSwing', r.swing); if (r.swing) push('zoneContact', !r.whiff) }
      if (r.zone === false) push('chase', r.swing)
    }
  }
  const discStats: Stat[] = (['hitting', 'pitching'] as const).flatMap(side =>
    (Object.keys(DISCIPLINE_RATES) as DisciplineRate[]).map(k => ({
      name: `${side === 'hitting' ? 'Bat' : 'Pit'} ${DISCIPLINE_RATES[k].label}`,
      unit: 'pitches' as const,
      events: disc[side][k],
      gate: DISCIPLINE_GATES[side][k] ? disciplineMin(side, k, games) : null,
    })))

  // ── Tempo (derive/tempo.ts): one event per timed gap, by the bases. ──
  const tempoEmpty: Ev[] = [], tempoOn: Ev[] = []
  for (const [pid, t] of pitcherTempo(pitches, plays as unknown as TempoPlay[])) {
    t.empty.forEach((v, i) => tempoEmpty.push({ id: `${pid}:e${i}`, player: pid, v }))
    t.on.forEach((v, i) => tempoOn.push({ id: `${pid}:o${i}`, player: pid, v }))
  }

  // ── Pitch value by type (derive/pitchValue.ts): runs saved per pitch, one pitcher's one type a
  //    "player". Priced off the regular season's plays, so the playoffs measure nothing here. ──
  const values = playRunValues(plays as unknown as WpblRunValuePlay[], gameRows, buildRunExpectancy(plays as unknown as WpblRunValuePlay[], gameRows))
  const worths = pitchWorths(values, countValues(values))
  const typeValue: Ev[] = [], pitcherValue: Ev[] = []
  for (const pt of pitches) {
    if (!pt.pitcherId || pt.playSequence == null || pt.pitchIndex == null) continue
    const w = worths.get(pitchWorthKey(pt.game_id, pt.playSequence, pt.pitchIndex))
    if (w == null) continue
    typeValue.push({ id: pt.id, player: `${pt.pitcherId}:${pt.type}`, v: -w })
    pitcherValue.push({ id: pt.id, player: pt.pitcherId, v: -w })
  }

  // ── The percentile panel's rates (docs/SAVANT_PLAN.md). Barrels by who hit and who threw them;
  //    K% and BB% per plate appearance off the corrected log; extension per pitch. ──
  const playAt = new Map(plays.map(p => [`${p.game_id}:${p.sequence}`, p]))
  const barrel: Ev[] = [], barrelAgainst: Ev[] = []
  for (const b of priced) {
    const v = b.xba != null && b.xslg != null && isBarrel(b.xba, b.xslg) ? 1 : 0
    const id = `${b.game_id}:${b.play_sequence}`
    if (b.batter_id) barrel.push({ id, player: b.batter_id, v })
    const pid = playAt.get(id)?.pitcher_id
    if (pid) barrelAgainst.push({ id, player: pid, v })
  }
  const kBat: Ev[] = [], bbBat: Ev[] = [], kPit: Ev[] = [], bbPit: Ev[] = []
  for (const p of plays) {
    if (!isPlateAppearance(p)) continue
    const pa = classifyPa(p)
    if (!pa) continue
    const id = `${p.game_id}:${p.sequence}`
    if (p.batter_id) { kBat.push({ id, player: p.batter_id, v: pa.so }); bbBat.push({ id, player: p.batter_id, v: pa.bb }) }
    if (p.pitcher_id) { kPit.push({ id, player: p.pitcher_id, v: pa.so }); bbPit.push({ id, player: p.pitcher_id, v: pa.bb }) }
  }
  // Run value per plate appearance on the season's linear weights, the unit of WAR's batting runs
  // (wRAA) and of the panel's pitching run value; intentional walks and sacrifice bunts left out, as
  // expectedStats leaves them. Baserunning per priced runner decision (derive/baserunning.ts).
  const w = wobaWeights(values)
  const lwBat: Ev[] = [], lwPit: Ev[] = []
  if (w) {
    for (const p of plays) {
      if (!isPlateAppearance(p) || isSacBunt(p)) continue
      const et = p.event_type ?? ''
      if (et === 'walk' && /\bintentionally walk/i.test(p.narrative ?? '')) continue
      const r = contactResult(p)
      const v = et === 'walk' ? w.bb : et === 'hit_by_pitch' ? w.hbp : r && r !== 'out' ? w[r] : classifyPa(p) || et === 'sacrifice' ? 0 : null
      if (v == null) continue
      const id = `${p.game_id}:${p.sequence}`
      if (p.batter_id) lwBat.push({ id, player: p.batter_id, v })
      if (p.pitcher_id) lwPit.push({ id, player: p.pitcher_id, v: -v })
    }
  }
  const runnerValue: Ev[] = []
  const rvPlays = plays as unknown as WpblRunValuePlay[]
  baserunningEvents(rvPlays, gameRows, buildRunExpectancy(rvPlays, gameRows), runnerIds(rvPlays, people.map(x => ({ id: x.id, name: (x as { name?: string }).name ?? '' }))))
    .forEach((e, i) => { if (e.runnerId) runnerValue.push({ id: `${e.game_id}:${e.sequence}:${i}`, player: e.runnerId, v: e.value }) })
  const groupValue: Ev[] = []
  for (const pt of pitches) {
    const g = pitchGroupOf(pt.type)
    if (!pt.pitcherId || !g || pt.playSequence == null || pt.pitchIndex == null) continue
    const v = worths.get(pitchWorthKey(pt.game_id, pt.playSequence, pt.pitchIndex))
    if (v != null) groupValue.push({ id: pt.id, player: `${pt.pitcherId}:${g}`, v: -v })
  }
  const extension: Ev[] = []
  for (const pt of pitches) if (pt.pitcherId && pt.extension != null && pt.extension > 0) extension.push({ id: pt.id, player: pt.pitcherId, v: pt.extension })

  const stats: Stat[] = [
    { name: 'Average exit velocity', unit: 'balls', events: balls },
    { name: 'Hard-hit rate', unit: 'balls', events: hard },
    { name: 'Average launch angle', unit: 'balls', events: launch },
    { name: 'Ground-ball rate', unit: 'balls', events: grounders },
    { name: 'Exit velocity against', unit: 'balls', events: ballsAgainst, gate: null },
    { name: 'Hard-hit rate against', unit: 'balls', events: hardAgainst, gate: null },
    { name: 'Fastball velocity', unit: 'pitches', events: velo },
    { name: 'Fastball spin', unit: 'pitches', events: spin },
    ...discStats,
    { name: 'Sweet-spot rate', unit: 'balls', events: sweet, gate: null },
    { name: 'Barrel rate', unit: 'balls', events: barrel, gate: null },
    { name: 'Barrel rate against', unit: 'balls', events: barrelAgainst, gate: null },
    { name: 'Ground-ball rate against', unit: 'balls', events: groundersAgainst, gate: null },
    { name: 'Bat K%', unit: 'pitches', events: kBat, gate: null },
    { name: 'Bat BB%', unit: 'pitches', events: bbBat, gate: null },
    { name: 'Pit K%', unit: 'pitches', events: kPit, gate: null },
    { name: 'Pit BB%', unit: 'pitches', events: bbPit, gate: null },
    { name: 'Extension', unit: 'pitches', events: extension, gate: null },
    { name: 'Tempo, bases empty', unit: 'pitches', events: tempoEmpty, gate: tempoMinGaps('empty', games) },
    { name: 'Tempo, runners on', unit: 'pitches', events: tempoOn, gate: tempoMinGaps('on', games) },
    { name: 'Pit value, one type', unit: 'pitches', events: typeValue, gate: null },
    { name: 'Pit value, all pitches', unit: 'pitches', events: pitcherValue, gate: null },
    { name: 'Pit value, one group', unit: 'pitches', events: groupValue, gate: null },
    { name: 'Bat runs per PA', unit: 'pitches', events: lwBat, gate: null },
    { name: 'Pit runs per BF', unit: 'pitches', events: lwPit, gate: null },
    { name: 'Baserunning per event', unit: 'pitches', events: runnerValue, gate: null },
  ]
  // A pitcher's gate counts every pitch, the stat only its fastballs: the gate in the stat's own
  // events is the gate times the league's share of them.
  const share: Record<string, number> = {
    'Fastball velocity': boardPitches ? fastballs / boardPitches : 0,
    'Fastball spin': boardPitches ? spun / boardPitches : 0,
  }
  const ballGate = trackedMinBalls(games), pitchGate = trackedMinPitches(games)
  console.log(`${season} ${playoffs ? 'playoffs' : 'regular season'}: ${games} tracked games. Gates: ${ballGate} balls in play, ${pitchGate} pitches.\n`)
  const pad = (s: string | number, w: number) => String(s).padStart(w)
  console.log(`${''.padEnd(24)}${'── split halves ──'.padStart(32)}${'──────── analysis of variance ────────'.padStart(47)}`)
  console.log(`${'Stat'.padEnd(24)}${pad('Players', 8)}${pad('Half r', 8)}${pad('n 0.5', 8)}${pad('n 0.7', 8)}${pad('n 0.5', 8)}${pad('n 0.7', 8)}${pad('0.5/g', 8)}${pad('0.7/g', 8)}${pad('Gate', 7)}${pad('At gate', 9)}${pad('Ranked', 8)}`)
  // How many players the gate lets onto the board: a gate nobody clears is a card with no rows.
  const ranked = (events: Ev[], gate: number) => {
    const n = new Map<string, number>()
    for (const e of events) n.set(e.player, (n.get(e.player) ?? 0) + 1)
    return [...n.values()].filter(c => c >= gate).length
  }
  const nFor = (k: number, rel: number) => (k ? String(Math.ceil(rel / (1 - rel) / k)) : '—')
  for (const st of stats) {
    const sh = splitHalf(st.events)
    const av = anova(st.events)
    if (!sh && !av) { console.log(`${st.name.padEnd(24)}  too few players with ${2 * MIN_HALF}+ events`); continue }
    const r = sh ? Math.min(sh.r, 0.999) : 0
    const k = sh && r > 0 ? r / (sh.m * (1 - r)) : 0
    const ka = av?.k ?? 0
    const gate = st.gate !== undefined ? st.gate : st.unit === 'balls' ? ballGate : pitchGate * (share[st.name] ?? 1)
    const atGate = gate == null ? '—' : (ka ? (gate * ka) / (1 + gate * ka) : 0).toFixed(2)
    const perGame = (rel: number) => (ka ? (rel / (1 - rel) / ka / games).toFixed(1) : '—')
    console.log(`${st.name.padEnd(24)}${pad(Math.max(sh?.players ?? 0, av?.players ?? 0), 8)}${pad(sh ? sh.r.toFixed(2) : '—', 8)}`
      + `${pad(nFor(k, 0.5), 8)}${pad(nFor(k, 0.7), 8)}${pad(nFor(ka, 0.5), 8)}${pad(nFor(ka, 0.7), 8)}${pad(perGame(0.5), 8)}${pad(perGame(0.7), 8)}`
      + `${pad(gate == null ? '—' : Math.round(gate), 7)}${pad(atGate, 9)}${pad(gate == null ? '—' : ranked(st.events, gate), 8)}`)
  }
  console.log(`\nn is in the stat's own events: balls in play, fastballs for a pitcher, and each discipline rate's own`)
  console.log(`denominator (Chase%: pitches out of the zone; Z-Contact%: swings in the zone). "0.5/g" and "0.7/g" are n per tracked`)
  console.log(`game by analysis of variance, the number a gate's perGame takes (discipline gates use 0.5, the others 0.7). "Gate" is the board's gate and "At gate" the`)
  console.log(`reliability there, by analysis of variance. A dash in n: no spread between players beyond chance.`)
}

main().catch(e => { console.error(e); process.exit(1) })
