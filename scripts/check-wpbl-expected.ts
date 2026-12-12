// How good are the Tracked board's expected stats (src/wpbl/derive/expectedStats.ts)? Run after a
// season of new radar, or before changing the model: `npm run expected-check`.
//
// Prints four things, each a reason to trust or distrust the board:
//   1. The bandwidth and prior sweep, by leave-one-out log loss, against the league's flat rates,
//      with spray angle as a third axis for comparison. The model's constants come from here.
//   2. Calibration: balls grouped by their expected batting average, against what they did.
//   3. Split halves: each batter's odd games against their even games. A stat that measures the
//      batter agrees with itself across halves; luck does not.
//   4. The biggest gaps between wOBA and expected wOBA, to read by eye.
import pg from 'pg'
import { applyPlayCorrections, type WpblPlayCorrection } from '../src/wpbl/playCorrections'
import {
  CONTACT_MODEL, CONTACT_RESULTS, contactResult, expectedStats, fitContactModel, joinBalls, xRates,
  type ContactResult, type TrainingBall, type XBall, type XLine, type XPlay,
} from '../src/wpbl/derive/expectedStats'
import type { WobaWeights } from '../src/wpbl/derive/linearWeights'

const url = process.env.SUPABASE_DB_URL
if (!url) throw new Error('Set SUPABASE_DB_URL in .env.')
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
await client.connect()
const q = async <T>(sql: string) => (await client.query(sql)).rows as T[]
const games = await q<{ id: string; status: string; game_type: string | null; counts_in_standings: boolean | null }>(
  'select id, status, game_type, counts_in_standings from wpbl_games')
const finals = new Set(games.filter(g => g.status === 'final').map(g => g.id))
const regular = new Set(games.filter(g => g.counts_in_standings !== false && !/post/i.test(g.game_type ?? '')).map(g => g.id))
const plays = applyPlayCorrections(
  (await q<XPlay & { id: string }>('select * from wpbl_game_plays')).filter(p => finals.has(p.game_id)),
  await q<WpblPlayCorrection>('select * from wpbl_play_corrections'))
const rawBalls = await q<XBall & { spray: number | null }>(`
  select l.game_id, l.play_sequence, e.exit_speed::float8 as exit, e.launch_angle::float8 as launch, e.spray_angle::float8 as spray
  from wpbl_pitch_links l join wpbl_tracking_events e on e.activity_id = l.activity_id
  where l.code = 'P' and e.fair and e.exit_speed > 0 and e.launch_angle is not null`)
const env = (await q<{ woba_weights: WobaWeights }>("select woba_weights from wpbl_run_environment where scope = 'regular'"))[0]
await client.end()
const w = env.woba_weights

const joined = joinBalls(plays, rawBalls)
const spray = new Map(rawBalls.map(b => [`${b.game_id}:${b.play_sequence}`, b.spray]))
const keys = [...joined.keys()]
const train: (TrainingBall & { spray: number })[] = keys.map(k => {
  const j = joined.get(k)!
  return { exit: j.ball.exit, launch: j.ball.launch, spray: spray.get(k) ?? 0, result: j.result }
})
const pct = (x: number) => `${(100 * x).toFixed(1)}%`
const f3 = (x: number | null) => (x == null ? '  —  ' : x.toFixed(3).replace(/^0/, ''))
console.log(`${plays.length} plays, ${rawBalls.length} radar balls in play, ${train.length} tied to a batted-ball result`)
const counts = Object.fromEntries(CONTACT_RESULTS.map(r => [r, train.filter(b => b.result === r).length]))
console.log('results:', counts)

// ── 1. The sweep ──
// Calibration error: balls in a grid of exit speed (10 mph) by launch angle (10 degrees), each
// cell's expected hits against its actual, summed absolutely, per ball. The grid is where a
// kernel's smoothing goes wrong (the routine fly ball between the blooper and the deep drive).
const cellOf = (b: TrainingBall) => `${Math.floor(b.exit / 10)}:${Math.floor(b.launch / 10)}`
const logLoss = (predict: (i: number) => Record<ContactResult, number>) => {
  let ll = 0, brier = 0
  const cells = new Map<string, { x: number; a: number }>()
  for (let i = 0; i < train.length; i++) {
    const p = predict(i)
    ll -= Math.log(Math.max(1e-9, p[train[i].result]))
    for (const r of CONTACT_RESULTS) brier += (p[r] - (train[i].result === r ? 1 : 0)) ** 2
    const c = cells.get(cellOf(train[i])) ?? { x: 0, a: 0 }
    c.x += 1 - p.out; c.a += train[i].result === 'out' ? 0 : 1
    cells.set(cellOf(train[i]), c)
  }
  let ce = 0
  for (const c of cells.values()) ce += Math.abs(c.x - c.a)
  return { ll: ll / train.length, brier: brier / train.length, ce: ce / train.length }
}
const flat = fitContactModel(train, { bandwidth: { exit: 1e9, launch: 1e9 }, prior: 0, broad: 0, linear: 0 })
const base = logLoss(() => flat.league)
console.log(`\n1. Leave-one-out fit (lower is better). League rates alone: log loss ${base.ll.toFixed(4)}, Brier ${base.brier.toFixed(4)}, cell error ${base.ce.toFixed(4)}`)
const modelLabel = (o: typeof CONTACT_MODEL) => `exit ${o.bandwidth.exit}, launch ${o.bandwidth.launch}, prior ${o.prior}, broad ${o.broad}, linear ${o.linear}`
const sweep: { label: string; ll: number; brier: number; ce: number }[] = []
// The power zone's home runs, expected against actual, since that is where a kernel goes short.
const hrZone = train.map((b, i) => (b.exit >= 85 && b.launch >= 15 && b.launch < 40 ? i : -1)).filter(i => i >= 0)
const hrActual = hrZone.filter(i => train[i].result === 'hr').length
const hrOf = new Map<string, number>()
for (const he of [2, 3, 4, 5]) for (const hl of [2, 3, 4, 5]) for (const prior of [0.5, 1, 2, 4]) for (const broad of [0, 3]) for (const linear of [0, 0.05, 0.2]) {
  const o = { bandwidth: { exit: he, launch: hl }, prior, broad, linear }
  const m = fitContactModel(train, o)
  sweep.push({ label: modelLabel(o), ...logLoss(i => m.predict(train[i].exit, train[i].launch, i)) })
  hrOf.set(modelLabel(o), hrZone.reduce((t, i) => t + m.predict(train[i].exit, train[i].launch, i).hr, 0))
}
// Spray as a third axis, by brute force (the model itself has no such axis).
for (const hs of [Infinity, 10, 20, 40]) {
  const { exit: he, launch: hl } = CONTACT_MODEL.bandwidth
  const prior = CONTACT_MODEL.prior
  sweep.push({ label: hs === Infinity ? 'chosen, league prior, no spray' : `chosen, league prior, spray ${hs}°`, ...logLoss(i => {
    const acc: Record<ContactResult, number> = { out: 0, single: 0, double: 0, triple: 0, hr: 0 }
    let tot = 0
    for (let j = 0; j < train.length; j++) {
      if (j === i) continue
      const a = train[i], b = train[j]
      const wt = Math.exp(-0.5 * (((a.exit - b.exit) / he) ** 2 + ((a.launch - b.launch) / hl) ** 2 + ((a.spray - b.spray) / hs) ** 2))
      acc[b.result] += wt; tot += wt
    }
    const out = { ...acc }
    for (const r of CONTACT_RESULTS) out[r] = (acc[r] + prior * flat.league[r]) / (tot + prior)
    return out
  }) })
}
sweep.sort((a, b) => a.ll - b.ll)
console.log('  setting                                        log loss  Brier   cell error  power-zone HR')
for (const s of sweep.slice(0, 14)) console.log(`  ${s.label.padEnd(46)} ${s.ll.toFixed(4)}  ${s.brier.toFixed(4)}  ${s.ce.toFixed(4)}   ${hrOf.get(s.label)?.toFixed(0) ?? ''}/${hrActual}`)
const chosenLabel = modelLabel(CONTACT_MODEL)
const chosen = sweep.find(s => s.label === chosenLabel)
console.log(`  chosen: ${chosenLabel}, rank ${sweep.indexOf(chosen!) + 1} of ${sweep.length}, log loss ${chosen?.ll.toFixed(4)}, cell error ${chosen?.ce.toFixed(4)}`)
console.log('  Spray angle as a third axis, by brute force on the chosen widths with the league as the prior:')
for (const s of sweep.filter(s => s.label.startsWith('chosen, league'))) console.log(`    ${s.label}: log loss ${s.ll.toFixed(4)}, cell error ${s.ce.toFixed(4)}`)

// ── 2. Calibration ──
const opts = process.env.XMODEL ? JSON.parse(process.env.XMODEL) : CONTACT_MODEL
const model = fitContactModel(train, opts)
const preds = train.map((b, i) => ({ b, p: model.predict(b.exit, b.launch, i) }))
const sorted = [...preds].sort((a, b) => a.p.out - b.p.out)
console.log('\n2. Calibration, tenths of the balls by expected batting average')
console.log('   balls   xBA    BA     xSLG   SLG')
for (let d = 0; d < 10; d++) {
  const part = sorted.slice(Math.floor(d * sorted.length / 10), Math.floor((d + 1) * sorted.length / 10))
  const xba = part.reduce((s, x) => s + 1 - x.p.out, 0) / part.length
  const ba = part.filter(x => x.b.result !== 'out').length / part.length
  const tb = (r: ContactResult) => ({ out: 0, single: 1, double: 2, triple: 3, hr: 4 })[r]
  const xslg = part.reduce((s, x) => s + x.p.single + 2 * x.p.double + 3 * x.p.triple + 4 * x.p.hr, 0) / part.length
  const slg = part.reduce((s, x) => s + tb(x.b.result), 0) / part.length
  console.log(`   ${String(part.length).padStart(5)}  ${f3(xba)}  ${f3(ba)}  ${xslg.toFixed(3)}  ${slg.toFixed(3)}`)
}

const tally = (part: typeof preds) => CONTACT_RESULTS.map(r => `${r} ${part.reduce((s, x) => s + x.p[r], 0).toFixed(0)}/${part.filter(x => x.b.result === r).length}`).join(', ')
console.log(`\n   Each result, expected/actual: ${tally(preds)}`)
console.log(`   The same, for balls at 85+ mph and 15 to 40 degrees: ${tally(preds.filter(x => x.b.exit >= 85 && x.b.launch >= 15 && x.b.launch < 40))}`)
console.log('\n   By region (rows launch angle, columns exit speed): expected hits / actual hits / balls')
const evBands = [[0, 60], [60, 70], [70, 80], [80, 90], [90, 200]] as const
const laBands = [[-90, -10], [-10, 0], [0, 10], [10, 20], [20, 30], [30, 40], [40, 50], [50, 90]] as const
console.log('   ' + ''.padEnd(10) + evBands.map(([a, b]) => (b === 200 ? `${a}+` : `${a}-${b}`).padStart(16)).join(''))
for (const [la0, la1] of laBands) {
  const cells = evBands.map(([e0, e1]) => {
    const part = preds.filter(x => x.b.launch >= la0 && x.b.launch < la1 && x.b.exit >= e0 && x.b.exit < e1)
    if (part.length === 0) return ''.padStart(16)
    const xh = part.reduce((s, x) => s + 1 - x.p.out, 0), h = part.filter(x => x.b.result !== 'out').length
    return `${xh.toFixed(0)}/${h}/${part.length}`.padStart(16)
  })
  console.log(`   ${`${la0}..${la1}°`.padEnd(10)}${cells.join('')}`)
}

// ── 3. Split halves ──
const idx = new Map(keys.map((k, i) => [k, i]))
const regPlays = plays.filter(p => regular.has(p.game_id))
const run = (ps: XPlay[]) => expectedStats(ps, joined, model, w, k => idx.get(k))
const corr = (xs: number[], ys: number[]) => {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2 }
  return sxy / Math.sqrt(sxx * syy)
}
// Every game, playoffs too (more games a batter, and contact is contact), split in two at random
// 200 times; each correlation is the average over the splits. A batter counts in a split with
// MIN_BIP tracked balls in each half.
const gameIds = [...new Set(plays.map(p => p.game_id))]
let seed = 7
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const SPLITS = 200, MIN_BIP = 12
const sums = { w: 0, x: 0, xw: 0, ba: 0, xba: 0, xbaba: 0, n: 0 }
for (let s = 0; s < SPLITS; s++) {
  const inA = new Set(gameIds.filter(() => rand() < 0.5))
  const A = run(plays.filter(p => inA.has(p.game_id))), B = run(plays.filter(p => !inA.has(p.game_id)))
  const ids = [...A.batting.keys()].filter(id => A.batting.get(id)!.bip >= MIN_BIP && (B.batting.get(id)?.bip ?? 0) >= MIN_BIP)
  if (ids.length < 8) continue
  const ra = ids.map(id => xRates(A.batting.get(id)!, A.scale)), rb = ids.map(id => xRates(B.batting.get(id)!, B.scale))
  const g = (r: typeof ra, k: keyof typeof ra[number]) => r.map(x => x[k] as number)
  sums.w += corr(g(ra, 'woba'), g(rb, 'woba'))
  sums.x += corr(g(ra, 'xwoba'), g(rb, 'xwoba'))
  sums.xw += (corr(g(ra, 'xwoba'), g(rb, 'woba')) + corr(g(rb, 'xwoba'), g(ra, 'woba'))) / 2
  sums.ba += corr(g(ra, 'ba'), g(rb, 'ba'))
  sums.xba += corr(g(ra, 'xba'), g(rb, 'xba'))
  sums.xbaba += (corr(g(ra, 'xba'), g(rb, 'ba')) + corr(g(rb, 'xba'), g(ra, 'ba'))) / 2
  sums.n += ids.length / SPLITS
}
const avg = (v: number) => (v / SPLITS).toFixed(3)
console.log(`\n3. Split halves: ${SPLITS} random splits of every game, about ${sums.n.toFixed(0)} batters a split with ${MIN_BIP}+ tracked balls in each half`)
console.log(`   one half against the other:  wOBA ${avg(sums.w)}   xwOBA ${avg(sums.x)}   BA ${avg(sums.ba)}   xBA ${avg(sums.xba)}`)
console.log(`   predicting the other half:   wOBA from wOBA ${avg(sums.w)}, from xwOBA ${avg(sums.xw)};  BA from BA ${avg(sums.ba)}, from xBA ${avg(sums.xbaba)}`)

// ── 4. The season's gaps ──
const season = run(regPlays)
const lg = xRates(season.league, season.scale)
console.log(`\n4. Regular season. League: BA ${f3(lg.ba)} xBA ${f3(lg.xba)}, SLG ${f3(lg.slg)} xSLG ${f3(lg.xslg)}, wOBA ${f3(lg.woba)} xwOBA ${f3(lg.xwoba)}`)
console.log(`   ${season.league.bip} priced balls of ${season.league.pa} plate appearances`)
const names = new Map(regPlays.flatMap(p => [[p.batter_id, (p as unknown as { batter_name: string }).batter_name], [p.pitcher_id, (p as unknown as { pitcher_name: string }).pitcher_name]] as [string | null, string][]))
const list = (m: Map<string, XLine>, minPa: number, label: string) => {
  const rows = [...m.entries()].filter(([, t]) => t.pa >= minPa).map(([id, t]) => ({ id, t, r: xRates(t, season.scale) }))
    .map(x => ({ ...x, gap: x.r.woba! - x.r.xwoba! }))
  rows.sort((a, b) => b.gap - a.gap)
  const line = (x: typeof rows[number]) => `   ${(names.get(x.id) ?? x.id).padEnd(22)} ${String(x.t.pa).padStart(3)} PA ${String(x.t.bip).padStart(3)} balls  wOBA ${f3(x.r.woba)} xwOBA ${f3(x.r.xwoba)} gap ${x.gap >= 0 ? '+' : ''}${x.gap.toFixed(3)}  BA ${f3(x.r.ba)} xBA ${f3(x.r.xba)}`
  console.log(`\n   ${label}, ${rows.length} with ${minPa}+ PA. Above expected:`)
  rows.slice(0, 6).forEach(x => console.log(line(x)))
  console.log('   Below expected:')
  rows.slice(-6).reverse().forEach(x => console.log(line(x)))
}
list(season.batting, 36, 'Batters')
list(season.pitching, 60, 'Pitchers (against)')
const outs = season.balls.filter(b => b.result === 'out').sort((a, b) => b.xba - a.xba).slice(0, 5)
const hits = season.balls.filter(b => b.result !== 'out').sort((a, b) => a.xba - b.xba).slice(0, 5)
console.log('\n   Unluckiest outs:')
outs.forEach(b => console.log(`   ${(names.get(b.batter_id) ?? '?').padEnd(22)} ${b.exit.toFixed(1)} mph ${b.launch.toFixed(0)}°  xBA ${f3(b.xba)}`))
console.log('   Luckiest hits:')
hits.forEach(b => console.log(`   ${(names.get(b.batter_id) ?? '?').padEnd(22)} ${b.exit.toFixed(1)} mph ${b.launch.toFixed(0)}°  xBA ${f3(b.xba)}  ${b.result}`))
console.log(`\n(${pct(season.league.bip / Math.max(1, season.league.pa))} of plate appearances priced)`)
void contactResult
