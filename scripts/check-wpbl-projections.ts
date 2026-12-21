// Does TrackMan make the projections better? `npm run projection-check`. Rerun after a season of new
// radar, before changing `TRACKED_EVIDENCE` in src/wpbl/derive/projections.ts.
//
// THE TEST. The regular season's games are split in two at random, many times. From half A alone
// the model projects each player's rates in half B two ways: from the box-score line regressed to
// the league (what /admin → Projections does without the radar), and with a TrackMan figure from
// the same half A blended in (`trackedRate`). The score is the plate-appearance-weighted squared
// error against what half B actually did. Half B's own luck is the same for every method, so a
// method that cuts the error is a method that knows more about the player.
//
// WHY HALVES. 2026 is the only season the radar saw, so there is no next season to predict yet.
// A half season predicting the other half is the nearest thing, and it is harder than the real
// task in one way (half the evidence) and easier in another (same parks, same teammates). Rerun
// it on 2026 to 2027 once 2027 is tracked.
//
// THE TRACKED FIGURES are the stored season figures (`trackedSeasonRows`, the Tracked board's own
// code) computed on half A's games alone. The contact model behind xBA and xSLG is fit to every
// tracked ball, half B's included; it prices a ball by its exit speed and angle, never by who hit
// it, so that is not the player's half B leaking in.
//
// Prints, for each rate and each candidate figure, the error at each blend weight against the
// box-score line alone, and the league average as the floor. A weight is worth shipping only where
// it beats weight 0 by more than the spread between splits.
import {
  fetchWpblAllLines, fetchWpblAllPlayers, fetchWpblGamesPitches, fetchWpblPlayLog, fetchWpblPricedBalls,
  fetchWpblRunEnvironment, fetchWpblSchedule, fetchWpblTrackingBoard, fetchWpblTrackingPitchTypes,
} from '../src/wpbl/api'
import { countsInStandings, seasonOf } from '../src/wpbl/season'
import { fitExpected, trackedPitches, trackedSeasonRows } from '../src/wpbl/derive/trackedSeason'
import {
  BAT_KEYS, PIT_KEYS, batEvents, pitEvents, posterior, regressionPoints, trackedFit, trackedRate,
  type Events, type RateModel, type TrackedBlend, type TrackedFigure,
} from '../src/wpbl/derive/projections'

const SEASON = Number(process.argv.find(a => /^\d{4}$/.test(a)) ?? 2026)
const SPLITS = Number(process.argv.includes('--splits') ? process.argv[process.argv.indexOf('--splits') + 1] : 40)
/** A player is scored in half B with this many trips there. */
const MIN_B = 15
const WEIGHTS = [0, 0.25, 0.5, 0.75, 1]
/** Regression points times these, so the radar is measured against the best the line can do alone. */
const STRETCH = [1, 1.5, 2, 3, 4]

// Which stored figures might carry each rate. Kept wide on purpose: the check says which work.
const BAT_CANDIDATES: Record<typeof BAT_KEYS[number], string[]> = {
  k: ['whiff', 'zoneContact'],
  bb: ['chase'],
  s1: ['xba'],
  xbh: ['xslg', 'hardHit', 'exit'],
  hr: ['barrel', 'xslg', 'hardHit', 'exit'],
}
const PIT_CANDIDATES: Record<typeof PIT_KEYS[number], string[]> = {
  k: ['xWhiff', 'whiff'],
  bb: ['zone', 'chase'],
  hr: ['xslg'],
  h: ['xba'],
}

const [games, players, lines, plays, priced, env] = await Promise.all([
  fetchWpblSchedule(), fetchWpblAllPlayers(), fetchWpblAllLines(), fetchWpblPlayLog(SEASON),
  fetchWpblPricedBalls(), fetchWpblRunEnvironment(),
])
const regular = games.filter(g => g.status === 'final' && seasonOf(g) === SEASON && countsInStandings(g))
const regularIds = new Set(regular.map(g => g.id))
const [track, pitchTypes, pitchRows] = await Promise.all([
  fetchWpblTrackingBoard(SEASON), fetchWpblTrackingPitchTypes(SEASON), fetchWpblGamesPitches(regular.map(g => g.id)),
])
const fit = fitExpected(plays, priced)
const allPitches = trackedPitches(pitchRows, plays, players)
const tracked = new Set(track.games.map(g => g.game_id))
const ids = [...regularIds].filter(id => tracked.has(id))
console.log(`${SEASON}: ${regular.length} regular-season games, ${ids.length} tracked; ${SPLITS} random splits`)
if (ids.length < 10 || !fit) throw new Error('too little tracking to split')

type Figures = Map<string, Map<string, TrackedFigure>>
function half(keep: Set<string>) {
  const cut = <T extends { game_id: string }>(r: readonly T[]) => r.filter(x => keep.has(x.game_id))
  const batting = cut(lines.batting), pitching = cut(lines.pitching)
  const rows = trackedSeasonRows({
    season: SEASON, scope: 'regular', games, players, pitchTypes: cut(pitchTypes),
    track: { games: cut(track.games), pitchers: cut(track.pitchers), batters: cut(track.batters), highlights: cut(track.highlights) },
    batting, pitching, seasonPlays: cut(plays), seasonPitches: cut(allPitches), fit, env,
  })
  const figs = (role: string): Figures => new Map(rows.filter(r => r.role === role)
    .map(r => [r.player_id, new Map(r.stats.map(s => [s.key, { value: s.value, n: s.n }]))]))
  const sum = <K extends string>(keys: readonly K[], evs: [string, Events<K>][]) => {
    const by = new Map<string, Events<K>>()
    for (const [id, e] of evs) {
      const t = by.get(id)
      if (!t) { by.set(id, { ...e }); continue }
      t.n += e.n
      for (const k of keys) (t as Record<K, number>)[k] += e[k]
    }
    return by
  }
  return {
    bat: sum(BAT_KEYS, batting.map(l => [l.player_id, batEvents(l)])),
    pit: sum(PIT_KEYS, pitching.map(l => [l.player_id, pitEvents(l)])),
    batFig: figs('hitting'), pitFig: figs('pitching'),
  }
}

let seed = 11
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)

type Tally = { err: number; w: number }
const add = (m: Map<string, Tally[]>, key: string, i: number, err: number, w: number) => {
  let a = m.get(key)
  if (!a) m.set(key, a = [])
  a[i] ??= { err: 0, w: 0 }
  a[i].err += err; a[i].w += w
}

function score<K extends string>(
  keys: readonly K[], candidates: Record<K, string[]>,
  A: Map<string, Events<K>>, B: Map<string, Events<K>>, figA: Figures, out: Map<string, Tally[]>, split: number,
) {
  const measured = regressionPoints(keys, [...A.values()])
  const scored = [...B.entries()].filter(([id, b]) => b.n >= MIN_B && A.has(id))
  const err = (model: RateModel<K>, k: K, blend: (id: string) => TrackedBlend<K> | null) => {
    let e = 0, w = 0
    for (const [id, b] of scored) {
      const post = posterior(keys, model, A.get(id)!, null, blend(id))
      e += b.n * (post.a[k] / (post.a[k] + post.b[k]) - b[k] / b.n) ** 2; w += b.n
    }
    return [e, w] as const
  }
  for (const k of keys) {
    // The floor: everyone at the league rate.
    for (const [, b] of scored) add(out, `${k}|league`, split, b.n * (measured.lg[k] - b[k] / b.n) ** 2, b.n)
    for (const m of STRETCH) {
      const model = { ...measured, point: { ...measured.point, [k]: measured.point[k] * m } }
      add(out, `${k}|box|${m}`, split, ...err(model, k, () => null))
      for (const fig of candidates[k]) {
        const f = trackedFit(k, fig, [...A.entries()], figA, measured)
        for (const lambda of WEIGHTS.slice(1)) {
          add(out, `${k}|${fig}|${m}|${lambda}`, split, ...err(model, k, id => {
            const tr = f ? trackedRate(f, figA.get(id)?.get(fig) ?? null) : null
            return tr == null ? null : { [k]: { rate: tr, weight: lambda } } as TrackedBlend<K>
          }))
        }
      }
    }
  }
}

const batOut = new Map<string, Tally[]>(), pitOut = new Map<string, Tally[]>()
for (let s = 0; s < SPLITS; s++) {
  const inA = new Set(ids.filter(() => rand() < 0.5))
  const inB = new Set(ids.filter(id => !inA.has(id)))
  const A = half(inA), B = half(inB)
  score(BAT_KEYS, BAT_CANDIDATES, A.bat, B.bat, A.batFig, batOut, s)
  score(PIT_KEYS, PIT_CANDIDATES, A.pit, B.pit, A.pitFig, pitOut, s)
  process.stdout.write(`\r split ${s + 1}/${SPLITS}`)
}
console.log('\n')

function report<K extends string>(label: string, keys: readonly K[], candidates: Record<K, string[]>, out: Map<string, Tally[]>) {
  console.log(`${label}: root-mean-square error per trip, x1000, averaged over splits (lower is better).`)
  console.log(`  "box xM": the line alone, regressed M times as hard as measured. Each figure: its best weight and stretch,`)
  console.log('  its gain over the best line alone, and that gain over its standard error across splits (t; 2 or more is real).')
  const rmse = (t: Tally[]) => t.filter(Boolean).map(x => Math.sqrt(x.err / x.w) * 1000)
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  for (const k of keys) {
    const lg = mean(rmse(out.get(`${k}|league`) ?? []))
    const box = STRETCH.map(m => ({ m, per: rmse(out.get(`${k}|box|${m}`) ?? []) }))
    const bestBox = box.reduce((a, b) => (mean(b.per) < mean(a.per) ? b : a))
    console.log(`  ${k.padEnd(4)} league ${lg.toFixed(2)}   ${box.map(b => `box x${b.m} ${mean(b.per).toFixed(2)}`).join('   ')}`)
    for (const fig of candidates[k]) {
      let best: { m: number; l: number; per: number[] } | null = null
      for (const m of STRETCH) for (const l of WEIGHTS.slice(1)) {
        const per = rmse(out.get(`${k}|${fig}|${m}|${l}`) ?? [])
        if (!best || mean(per) < mean(best.per)) best = { m, l, per }
      }
      if (!best) continue
      const d = best.per.map((x, i) => bestBox.per[i] - x)
      const sd = Math.sqrt(d.reduce((s, x) => s + (x - mean(d)) ** 2, 0) / (d.length - 1))
      const t = mean(d) / (sd / Math.sqrt(d.length))
      console.log(`       ${fig.padEnd(12)} weight ${best.l} x${best.m}: ${mean(best.per).toFixed(2)}, ${mean(d).toFixed(2)} better than box x${bestBox.m}, t ${t.toFixed(1)}`)
    }
  }
}
report('Hitters', BAT_KEYS, BAT_CANDIDATES, batOut)
console.log('')
report('Pitchers', PIT_KEYS, PIT_CANDIDATES, pitOut)
