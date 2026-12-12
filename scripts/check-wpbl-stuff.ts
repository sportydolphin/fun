/**
 * check-wpbl-stuff.ts: does the stuff grade (src/wpbl/derive/stuff.ts) measure anything, and at
 * which settings. `STUFF_MODEL` comes from here.
 *
 * WHAT IT ASKS, in order:
 *   1. Held out by game (five folds, every pitch of a game on one side), does the model predict a
 *      swing's whiff better than its group's league rate? Out-of-sample R² for each setting tried; a
 *      value at or below zero is a model that knows nothing. 2026: +0.72% at width 0.75, prior 20.
 *      Small, as any per-pitch fit is; what matters is that it is above zero and the next question.
 *   2. Is a pitcher's grade stable? Reliability by analysis of variance, the estimator the Tracked
 *      board's gates use. A grade is a function of traits, so it settles within a few pitches.
 *   3. Does it predict? The season's games split in two, the model fit to one half, and each
 *      pitcher's grade there set against their actual rate in the other, beside their actual rate in
 *      the first. A grade worth printing predicts better than the outcomes themselves. 2026: r = 0.64
 *      against 0.37 (24 pitcher-halves with 40 swings in each).
 *
 * `--target runs` asks the same of each pitch's run value (pitchValue.ts), the Tracked plan's first
 * idea: on 2026 every R² came out below zero, which is why the grade is whiffs.
 *
 * Feed pitch types only, as the board's pitch-type cards read them. Regular season only: the run
 * values are (src/league/runExpectancy.ts).
 *
 * Usage: npm run stuff-check [-- --season 2026] [-- --target runs] [-- --min-half 40]. Needs SUPABASE_DB_URL.
 */
import pg from 'pg'
import { applyPlayCorrections, type WpblPlayCorrection } from '../src/wpbl/playCorrections'
import { explorerPitches, type ExplorerPlay, type ExplorerPlayer, type ExplorerRow } from '../src/wpbl/derive/pitchExplorer'
import { buildRunExpectancy, playRunValues, type RunValueGame } from '../src/wpbl/derive/runExpectancy'
import { countValues } from '../src/wpbl/derive/countValue'
import { pitchWorthKey, pitchWorths } from '../src/wpbl/derive/pitchValue'
import { fitStuffModel, stuffTraits, STUFF_MODEL, type StuffOptions, type StuffTraits } from '../src/wpbl/derive/stuff'
import { trustedSpin } from '../src/wpbl/trackingReadings'
import type { WpblRunValuePlay } from '../src/wpbl/types'

const args = process.argv.slice(2)
const flag = (name: string): string | null => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] ?? null : null
}
const FOLDS = 5
const TARGET = flag('--target') ?? 'whiff'
const MIN_HALF = Number(flag('--min-half') ?? 40)

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
function pearson(xs: number[], ys: number[]): number {
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2 }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN
}
/** Per-event signal-to-noise by one-way analysis of variance, as check-wpbl-tracking-reliability.ts. */
function anovaK(by: Map<string, number[]>): number {
  const groups = [...by.values()].filter(g => g.length >= 10)
  if (groups.length < 8) return 0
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
  return sw > 0 && tau > 0 ? tau / sw : 0
}

interface Row { id: string; game: string; pitcher: string; type: string; traits: StuffTraits; worth: number; y: number }

async function load(season: number | null): Promise<{ season: number; rows: Row[] }> {
  const url = process.env.SUPABASE_DB_URL
  if (!url) throw new Error('Set SUPABASE_DB_URL in .env.')
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await client.connect()
  const { rows: [{ latest }] } = await client.query<{ latest: number }>('select max(season)::int as latest from wpbl_tracking_events')
  const year = season ?? latest
  // The postseason by its game type, as src/wpbl/season.ts reads it.
  const { rows: pitchRows } = await client.query<Record<string, unknown>>(
    `select t.activity_id, t.game_id, t.pitcher_id as pitcher_feed_id, t.batter_id as batter_feed_id, t.pitch_type,
            t.release_speed::float8 as release_speed, t.spin_rate_rpm::float8 as spin,
            public.wpbl_num(t.raw->>'horizontal_break')::float8 as hbreak, t.vertical_break::float8 as vbreak,
            t.extension::float8 as extension, l.play_sequence, l.pitch_index
     from wpbl_pitch_tracking t
     join wpbl_games g on g.id = t.game_id
     left join wpbl_pitch_links l on l.activity_id = t.activity_id
     where t.kind = 'pitch' and g.status = 'final' and extract(year from g.game_date)::int = $1
       and not (coalesce(g.game_type, '') ilike '%post%' or g.counts_in_standings is false)`,
    [year],
  )
  const gameIds = [...new Set(pitchRows.map(r => String(r.game_id)))]
  const { rows: rawPlays } = await client.query<ExplorerPlay>('select * from wpbl_game_plays where game_id = any($1)', [gameIds])
  const { rows: corrections } = await client.query<WpblPlayCorrection>('select * from wpbl_play_corrections where game_id = any($1)', [gameIds])
  const { rows: people } = await client.query<ExplorerPlayer & { throws: string | null }>('select id, api_id, api_ids, bats, throws, height_in from wpbl_players')
  const { rows: gameRows } = await client.query<RunValueGame>('select * from wpbl_games where id = any($1)', [gameIds])
  await client.end()

  const num = (v: unknown) => (v == null ? null : Number(v))
  const rowsIn: ExplorerRow[] = pitchRows.map(r => ({
    activity_id: String(r.activity_id), game_id: String(r.game_id),
    pitcher_feed_id: r.pitcher_feed_id == null ? null : String(r.pitcher_feed_id),
    batter_feed_id: r.batter_feed_id == null ? null : String(r.batter_feed_id),
    pitch_type: (r.pitch_type as string | null) ?? null, release_speed: num(r.release_speed),
    side: null, height: null, spin: trustedSpin(num(r.spin)), hbreak: num(r.hbreak), vbreak: num(r.vbreak),
    extension: num(r.extension), exit_speed: null, launch_angle: null,
    play_sequence: num(r.play_sequence), pitch_index: num(r.pitch_index), half: null, intentional: false,
  }))
  const plays = applyPlayCorrections(rawPlays, corrections)
  const pitches = explorerPitches(rowsIn, plays, people, { estimate: false })
  const rp = plays as unknown as WpblRunValuePlay[]
  const values = playRunValues(rp, gameRows, buildRunExpectancy(rp, gameRows))
  const worths = pitchWorths(values, countValues(values))

  // Each pitcher's average fastball, for the speed gap.
  const fb = new Map<string, { n: number; s: number }>()
  for (const p of pitches) {
    if (!p.pitcherId || p.type !== 'Fastball' || p.speed == null) continue
    const a = fb.get(p.pitcherId) ?? { n: 0, s: 0 }
    a.n++; a.s += p.speed; fb.set(p.pitcherId, a)
  }
  const throwsOf = new Map(people.map(p => [p.id, p.throws]))
  const rows: Row[] = []
  for (const p of pitches) {
    if (!p.pitcherId || p.playSequence == null || p.pitchIndex == null) continue
    let w = worths.get(pitchWorthKey(p.game_id, p.playSequence, p.pitchIndex))
    if (w == null) continue
    if (TARGET === 'whiff') {
      if (p.call !== 'swinging' && p.call !== 'foul' && p.call !== 'inplay') continue
      // 1 for a whiff, through the sign flip below.
      w = p.call === 'swinging' ? -1 : 0
    }
    const f = fb.get(p.pitcherId)
    const traits = stuffTraits(p, throwsOf.get(p.pitcherId), f && f.n >= 5 ? f.s / f.n : null)
    if (!traits) continue
    rows.push({ id: p.id, game: p.game_id, pitcher: p.pitcherId, type: p.type, traits, worth: -w, y: -w })
  }
  return { season: year, rows }
}

/** Every pitch's grade from a model that never saw its game. */
function heldOut(rows: Row[], opts: StuffOptions): number[] {
  const fold = rows.map(r => hash(r.game) % FOLDS)
  const out = new Array<number>(rows.length)
  for (let f = 0; f < FOLDS; f++) {
    const model = fitStuffModel(rows.filter((_, i) => fold[i] !== f), opts)
    rows.forEach((r, i) => { if (fold[i] === f) out[i] = model.predict(r.traits) })
  }
  return out
}

async function main() {
  const s = flag('--season')
  const { season, rows } = await load(s ? Number(s) : null)
  console.log(`${season} regular season: ${rows.length} priced pitches with every trait.\n`)

  // 1. Out-of-sample fit, against each group's held-out league average.
  const fold = rows.map(r => hash(r.game) % FOLDS)
  const base = new Array<number>(rows.length)
  for (let f = 0; f < FOLDS; f++) {
    const sums = new Map<string, { n: number; s: number }>()
    rows.forEach((r, i) => { if (fold[i] !== f) { const a = sums.get(r.traits.group) ?? { n: 0, s: 0 }; a.n++; a.s += r.worth; sums.set(r.traits.group, a) } })
    rows.forEach((r, i) => { if (fold[i] === f) { const a = sums.get(r.traits.group); base[i] = a ? a.s / a.n : 0 } })
  }
  const sse = (pred: number[]) => rows.reduce((a, r, i) => a + (r.worth - pred[i]) ** 2, 0)
  const sseBase = sse(base)
  console.log('Out-of-sample R² against the group average (by game, 5 folds):')
  let best: { opts: StuffOptions; r2: number; pred: number[] } | null = null
  for (const bandwidth of [0.35, 0.5, 0.75, 1, 1.5]) {
    const line: string[] = []
    for (const prior of [5, 20, 80, 320]) {
      const opts = { bandwidth, prior }
      const pred = heldOut(rows, opts)
      const r2 = 1 - sse(pred) / sseBase
      line.push(`prior ${String(prior).padStart(3)}: ${(r2 * 100).toFixed(3).padStart(7)}%`)
      if (!best || r2 > best.r2) best = { opts, r2, pred }
    }
    console.log(`  width ${bandwidth.toFixed(2)}  ${line.join('   ')}`)
  }
  const cur = STUFF_MODEL
  const curPred = best && best.opts.bandwidth === cur.bandwidth && best.opts.prior === cur.prior ? best.pred : heldOut(rows, cur)
  console.log(`\nBest: width ${best!.opts.bandwidth}, prior ${best!.opts.prior}. STUFF_MODEL is width ${cur.bandwidth}, prior ${cur.prior}.\n`)

  // 2. Reliability of the grade, and of the runs, per pitcher and per pitcher's type.
  const rel = (k: number, n: number) => (n * k) / (1 + n * k)
  const report = (label: string, keyOf: (r: Row) => string) => {
    const g = new Map<string, number[]>(), a = new Map<string, number[]>()
    rows.forEach((r, i) => {
      const k = keyOf(r)
      ;(g.get(k) ?? g.set(k, []).get(k)!).push(curPred[i])
      ;(a.get(k) ?? a.set(k, []).get(k)!).push(r.worth)
    })
    const kg = anovaK(g), ka = anovaK(a)
    const nFor = (k: number, t: number) => (k ? Math.ceil(t / (1 - t) / k) : NaN)
    console.log(`${label.padEnd(18)} grade: 0.7 at ${String(nFor(kg, 0.7)).padStart(5)} pitches (0.5 at ${nFor(kg, 0.5)}), ${(rel(kg, 50)).toFixed(2)} at 50`
      + `   outcomes: 0.7 at ${String(nFor(ka, 0.7)).padStart(5)} (${(rel(ka, 50)).toFixed(2)} at 50)`)
  }
  report('Pitcher', r => r.pitcher)
  report('Pitcher, one type', r => `${r.pitcher}:${r.type}`)

  // 3. Predictive check. The season's games split in two; the model is fit to one half alone and
  //    grades each pitcher's pitches in it (each without itself), and that grade is set against what
  //    the pitcher's pitches actually did in the other half, which the model never saw. Both ways
  //    round, pooled. Splitting by game for everyone, not by pitcher, is what keeps the other half
  //    out of the fit: a pitcher's own pitches are their nearest neighbors.
  const xsG: number[] = [], xsW: number[] = [], ys: number[] = []
  for (const h of [0, 1]) {
    const inHalf = rows.filter(r => (hash(r.game) & 1) === h)
    const model = fitStuffModel(inHalf, cur)
    const acc = new Map<string, { n: number[]; g: number; w: number[] }>()
    rows.forEach(r => {
      const side = (hash(r.game) & 1) === h ? 0 : 1
      const a = acc.get(r.pitcher) ?? { n: [0, 0], g: 0, w: [0, 0] }
      a.n[side]++; a.w[side] += r.worth
      acc.set(r.pitcher, a)
    })
    inHalf.forEach((r, i) => { acc.get(r.pitcher)!.g += model.predict(r.traits, i) })
    for (const a of acc.values()) {
      if (a.n[0] < MIN_HALF || a.n[1] < MIN_HALF) continue
      xsG.push(a.g / a.n[0]); xsW.push(a.w[0] / a.n[0]); ys.push(a.w[1] / a.n[1])
    }
  }
  console.log(`\nPredicting the other half (${ys.length} pitcher-halves with ${MIN_HALF}+ events in each):`)
  console.log(`  from the grade: r = ${pearson(xsG, ys).toFixed(2)}    from the outcomes: r = ${pearson(xsW, ys).toFixed(2)}`)
}

main().catch(e => { console.error(e); process.exit(1) })
