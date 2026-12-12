/**
 * check-wpbl-tracking-reliability.ts: how many pitches or balls each tracked stat needs before
 * it measures the player rather than the bounces. The Tracked board's gates come from here.
 *
 * WHY. A board ranks averages, and an average over a handful of balls ranks luck. The gates in
 * src/wpbl/tracking.ts (`trackedMinPitches`, `trackedMinBalls`) were set by eye; measured on
 * 2026's regular season (Dec 12) they hold: exit velocity 0.63 at the 30-ball gate, hard-hit rate
 * 0.81, a pitcher's fastball speed and spin 0.99 by the second fastball. Launch angle (0.20) and
 * ground-ball rate (0.28) do not, and need 120 to 180 balls, so they stay off a ranked board until
 * a gate of their own. Each new column on the Tracked board needs its gate from here, and each
 * season's sample moves these numbers, so they are measured rather than guessed or copied from MLB.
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
import { ANGLE_BANDS, WPBL_HARD_HIT_MPH, trackedMinBalls, trackedMinPitches } from '../src/wpbl/tracking'
import { pitchTypeKey } from '../src/wpbl/trackingReadings'

interface Ev { id: string; player: string; v: number }
interface Stat {
  name: string
  /** Balls in play or pitches: which gate the board ranks it by. */
  unit: 'balls' | 'pitches'
  events: Ev[]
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
    rs.push(r); ms.push(sizes.reduce((x, y) => x + y, 0) / sizes.length); players = Math.max(players, a.length)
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
  await client.end()

  const games = new Set(rows.map(r => r.game_id)).size
  const num = (s: string | null) => (s == null ? null : Number(s))
  const balls: Ev[] = [], hard: Ev[] = [], launch: Ev[] = [], grounders: Ev[] = []
  const velo: Ev[] = [], spin: Ev[] = []
  let boardPitches = 0, fastballs = 0, spun = 0
  for (const r of rows) {
    const exit = num(r.exit_speed), la = num(r.launch_angle)
    if (r.batted && r.fair && r.batter_id && exit != null) {
      balls.push({ id: r.activity_id, player: r.batter_id, v: exit })
      hard.push({ id: r.activity_id, player: r.batter_id, v: exit >= WPBL_HARD_HIT_MPH ? 1 : 0 })
      if (la != null) {
        launch.push({ id: r.activity_id, player: r.batter_id, v: la })
        grounders.push({ id: r.activity_id, player: r.batter_id, v: la < ANGLE_BANDS.liner ? 1 : 0 })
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
  const stats: Stat[] = [
    { name: 'Average exit velocity', unit: 'balls', events: balls },
    { name: 'Hard-hit rate', unit: 'balls', events: hard },
    { name: 'Average launch angle', unit: 'balls', events: launch },
    { name: 'Ground-ball rate', unit: 'balls', events: grounders },
    { name: 'Fastball velocity', unit: 'pitches', events: velo },
    { name: 'Fastball spin', unit: 'pitches', events: spin },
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
  console.log(`${'Stat'.padEnd(24)}${pad('Players', 8)}${pad('Half r', 8)}${pad('n 0.5', 8)}${pad('n 0.7', 8)}${pad('At gate', 9)}`)
  for (const st of stats) {
    const sh = splitHalf(st.events)
    if (!sh) { console.log(`${st.name.padEnd(24)}  too few players with ${MIN_HALF}+ in each half`); continue }
    const r = Math.min(sh.r, 0.999)
    const k = r > 0 ? r / (sh.m * (1 - r)) : 0
    const n50 = k ? String(Math.ceil(1 / k)) : '—'
    const n70 = k ? String(Math.ceil(0.7 / 0.3 / k)) : '—'
    const gate = st.unit === 'balls' ? ballGate : pitchGate * (share[st.name] ?? 1)
    const atGate = k ? (gate * k) / (1 + gate * k) : 0
    console.log(`${st.name.padEnd(24)}${pad(sh.players, 8)}${pad(sh.r.toFixed(2), 8)}${pad(n50, 8)}${pad(n70, 8)}${pad(atGate.toFixed(2), 9)}`)
  }
  console.log(`\nn is in the stat's own events: balls in play, or fastballs for a pitcher. "At gate" is the reliability at the board's gate.`)
}

main().catch(e => { console.error(e); process.exit(1) })
