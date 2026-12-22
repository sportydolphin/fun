import type { Base, BaseOrHome, FieldPosition, FieldTimeline, RunnerMove } from '../../league/liveField'
import type { PlayContext } from './playByPlay'
import { sprayZone, type SprayZone } from './spray'

/**
 * Who fielded the ball on a play, and every throw after it, in order.
 *
 * ONE READING FOR THE WORDS AND THE DRAWING. The sentence ("grounded out, shortstop to first") and the
 * ball on the replay's field both come from what this returns, so they cannot tell two stories.
 *
 * TWO ACCOUNTS THAT HAVE TO AGREE. RetroWPBL credits every fielder (`wpbl_play_details.fielding`); the
 * league's sentence names the first, or the whole chain, or nobody. Where they differ, or the runners
 * put out are not the runners the play log lost, `conflict` says how and there are no throws: the
 * sentence stays the league's and the field draws none. A steal has only the league's words.
 *
 * WHERE EACH THROW WENT is the base of the out it made. That is the league's "out at third", the base
 * ahead on a force, or a runner's own base when a ball was caught; and the fielder who made the out has
 * to be one who covers that base, or it was a rundown and nobody recorded where it ended.
 */

export type FielderCode = 'p' | 'c' | '1b' | '2b' | '3b' | 'ss' | 'lf' | 'cf' | 'rf'

/** `wpbl_play_details.fielding`, as scripts/resolve-wpbl-retro.mjs writes it. */
export interface RetroFielding {
  by: FielderCode | null
  plays: { from: 0 | Base; by: FielderCode[]; out: boolean }[]
  wild: { by: FielderCode; base: BaseOrHome | null }[]
}

/** RetroWPBL's row for a plate appearance: ground ball, fly, liner or popup, and where it was hit. */
export interface PlayRecord {
  play_sequence: number
  type: 'G' | 'F' | 'L' | 'P' | null
  bunt: boolean
  location: string | null
  fielding: RetroFielding | null
}

/** The ball from one fielder to the next. The same fielder twice is one who ran it to the base. */
export interface FieldingStep {
  from: FielderCode
  to: FielderCode | null
  /** The base it went to; null for a throw to a fielder who was not on one. */
  base: BaseOrHome | null
  /** A throwing error: past the base, to nobody. */
  wild: boolean
}

export interface PlayFielding {
  by: FielderCode | null
  steps: FieldingStep[]
  /** Runners put out, by the base they started from: where, and on which step. */
  outs: { from: 0 | Base; at: BaseOrHome | null; step: number | null }[]
  /** The fielders who put the batter out, for the sentence; null when the words already have it. */
  batterOut: FielderCode[] | null
  conflict: 'fielder' | 'chain' | 'runners' | 'cover' | 'order' | null
}

const POS = '1b|2b|3b|ss|lf|cf|rf|p|c'
const CHAIN_RE = new RegExp(String.raw`\b(?:${POS})(?: to (?:${POS}))+\b`)
const ALONE_RE = new RegExp(String.raw`\b(${POS}) unassisted\b`)
const TO_RE = new RegExp(String.raw`\b(?:out|up|fly) to (${POS})\b`)
const OUT_AT_RE = /\bout at (first|second|third|home)\b/
const WILD_RE = new RegExp(String.raw`\bthrowing error by (${POS})\b`)
const CAUGHT_RE = /\b(?:flied|lined|popped|fouled) (?:out|up|into)\b|\binfield fly\b/
const BASES: Record<string, BaseOrHome> = { first: 1, second: 2, third: 3, home: 4 }

/** Who takes a throw at each base. Anyone else making the out there was in a rundown. */
const COVERS: Record<BaseOrHome, readonly FielderCode[]> = {
  1: ['1b', 'p', '2b'], 2: ['2b', 'ss'], 3: ['3b', 'ss', 'p'], 4: ['c', 'p', '1b'],
}

/** Which fielders a direction leaves room for. A named fielder has to be the one. */
const NEAR: [RegExp, readonly FielderCode[]][] = [
  [/\b(?:up|through) the middle\b/, ['p', '2b', 'ss', 'cf']],
  [/\bthrough the left side\b/, ['3b', 'ss', 'lf']],
  [/\bthrough the right side\b/, ['1b', '2b', 'rf']],
  [/\bdown the (?:lf|3b) line\b/, ['lf', '3b']],
  [/\bdown the (?:rf|1b) line\b/, ['rf', '1b']],
  [/\bleft center\b/, ['lf', 'cf']],
  [/\bright center\b/, ['cf', 'rf']],
]

const chainIn = (text: string): FielderCode[] | null => {
  const m = text.match(CHAIN_RE)
  if (m) return m[0].split(' to ') as FielderCode[]
  const alone = text.match(ALONE_RE)
  return alone ? [alone[1] as FielderCode] : null
}
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])
const last = <T,>(a: readonly T[]): T | undefined => a[a.length - 1]

export const positionOf = (c: FielderCode) => c.toUpperCase() as FieldPosition

interface Out { from: 0 | Base; at: BaseOrHome | null; chain: FielderCode[]; out: boolean }

/** `moves` are the play log's own runner moves for the row (liveField.ts). */
export function playFielding(
  row: { narrative?: string | null; event_type?: string | null },
  moves: readonly Pick<RunnerMove, 'from' | 'to' | 'out' | 'outAt'>[], record: PlayRecord | null | undefined,
): PlayFielding {
  const clauses = (row.narrative ?? '').replace(/\s*\([^)]*\)/g, '').toLowerCase().replace(/\.\s*$/, '').split(/;\s*/)
  const head = clauses[0]
  const facts = record?.fielding ?? null
  const gone = moves.filter(m => m.out)
  const none = (conflict: PlayFielding['conflict'], by: FielderCode | null = null): PlayFielding =>
    ({ by, steps: [], outs: gone.map(m => ({ from: m.from, at: m.outAt, step: null })), batterOut: null, conflict })

  if (!facts) return fromWords(clauses, gone, none)

  const by = facts.by
  const muffed = /\bmuffed throw\b/.test(head)
  if (by && !muffed && !namesFielder(head, by)) return none('fielder')
  // A chain is an out where the log lost a runner from the same base, and nowhere else.
  const outs = facts.plays.filter(p => p.out)
  const froms = (a: readonly { from: number }[]) => a.map(x => x.from).filter(f => f > 0).sort()
  if (!same(froms(outs).map(String), froms(gone).map(String))) return none('runners', by)
  const batter = outs.find(p => p.from === 0)
  const batterMove = gone.find(m => m.from === 0)
  if (batter && !batterMove) return none('runners', by)

  // The sentence's own chains, against theirs.
  const doublePlay = /\b(?:double|triple) play\b/.test(head)
  if (batter && !doublePlay) {
    const said = chainIn(head), to = head.match(TO_RE)?.[1]
    if (said ? !same(said, batter.by) : to != null && to !== batter.by[0]) return none('chain', by)
  }
  for (const c of clauses.slice(1)) {
    const at = c.match(OUT_AT_RE), said = chainIn(c)
    if (!at || !said) continue
    const m = gone.find(x => x.from !== 0 && x.outAt === BASES[at[1]])
    const p = m && outs.find(x => x.from === m.from)
    if (p && !same(said, p.by)) return none('chain', by)
  }
  const said = head.match(WILD_RE)?.[1] ?? null
  if (said && facts.wild.length && !facts.wild.some(w => w.by === said)) return none('chain', by)

  const airborne = CAUGHT_RE.test(head) && record?.type !== 'G'
  const caught = airborne && batter?.by.length === 1
  const list = facts.plays.map((p): Out => {
    const m = moves.find(x => x.from === p.from)
    if (p.from === 0) {
      // One fielder alone and no base named is a catch or a tag; only a first baseman's is the bag.
      const bag = p.by.length > 1 || (!caught && p.by[0] === '1b')
      return { from: 0, at: !p.out ? 1 : m?.outAt ?? (bag ? 1 : null), chain: p.by, out: p.out }
    }
    const ahead = (p.from + 1) as BaseOrHome
    // On a ball that was caught the runner is doubled off their own base, unless the fielder who made
    // the out only covers the next one: they had tagged up.
    const at = !p.out ? m?.to ?? null : m?.outAt ?? (airborne && COVERS[p.from].includes(last(p.by)!) ? p.from : ahead)
    return { from: p.from, at, chain: p.by, out: p.out }
  })
  const built = chainUp(by, list)
  if (typeof built === 'string') return none(built, by)
  if (doublePlay) {
    const words = chainIn(head)
    const chain = built.steps.filter(s => s.from !== s.to).reduce<string[]>((a, s) => (a.length ? [...a, s.to!] : [s.from, s.to!]), [])
    if (words && words.length > 1 && !same(words, chain)) return none('chain', by)
  }

  const wild = facts.wild.length === 1 ? facts.wild[0] : null
  if (wild) {
    const holder = last(built.steps)?.to ?? null
    // Thrown by somebody the chain does not end at: when in the play it came is not recorded.
    if (holder && holder !== wild.by) return none('order', by)
    if (wild.base) built.steps.push({ from: wild.by, to: null, base: wild.base, wild: true })
  }
  // A runner the log lost that no fielder is credited with (interference) still went somewhere.
  for (const m of gone) if (!built.outs.some(o => o.from === m.from)) built.outs.push({ from: m.from, at: m.outAt, step: null })
  return { by, ...built, batterOut: batter && batter.by.length > 1 && !doublePlay ? batter.by : null, conflict: null }
}

/** What the sentence may take from the reading (`parsePlay`'s `fielding`): nothing without RetroWPBL's row
 *  for the play, or where the accounts part, so those keep the league's words. */
export const sentenceFielding = (f: PlayFielding, record: PlayRecord | null | undefined): PlayContext['fielding'] =>
  (record && !f.conflict ? { batterOut: f.batterOut, ball: record.type } : undefined)

/**
 * `sentenceFielding` for a whole game, by play `sequence`, for the public play-by-play.
 *
 * FROM THE TIMELINE'S MOVES, never an empty list: a play with a runner put out and no moves reads as the
 * two accounts disagreeing, and the sentence would lose what they agree on.
 */
export function sentencesByPlay(
  timeline: Pick<FieldTimeline, 'frames'>, plays: readonly { sequence: number; narrative?: string | null }[], records: readonly PlayRecord[],
): Map<number, NonNullable<PlayContext['fielding']>> {
  const rowOf = new Map(plays.map(p => [p.sequence, p]))
  const recordOf = new Map(records.map(r => [r.play_sequence, r]))
  const out = new Map<number, NonNullable<PlayContext['fielding']>>()
  for (const f of timeline.frames) {
    if (!f.source?.done) continue
    const row = rowOf.get(f.source.row), record = recordOf.get(f.source.row)
    const said = row && record && sentenceFielding(playFielding(row, f.moves, record), record)
    if (said) out.set(f.source.row, said)
  }
  return out
}

function namesFielder(head: string, by: FielderCode): boolean {
  for (const [re, who] of NEAR) if (re.test(head)) return who.includes(by)
  const zone = sprayZone(head)
  return !zone || zone === by.toUpperCase()
}

/** The outs as one ball going round: 6-4 and 4-3 are 6-4-3. */
function chainUp(by: FielderCode | null, list: readonly Out[]): 'cover' | 'order' | Pick<PlayFielding, 'steps' | 'outs'> {
  const steps: FieldingStep[] = [], outs: PlayFielding['outs'] = []
  const left = [...list].sort((a, b) => a.chain.length - b.chain.length)
  let seq = by ? [by] : left.slice(0, 1).map(o => o.chain[0])
  while (left.length) {
    // The next chain goes on from everybody so far (5, then 5-3), or from whoever has the ball now.
    let i = left.findIndex(o => same(o.chain.slice(0, seq.length), seq))
    const onward = i >= 0
    if (!onward) i = left.findIndex(o => o.chain[0] === last(seq))
    if (i < 0) return 'order'
    const [o] = left.splice(i, 1)
    const more = o.chain.slice(onward ? seq.length : 1), end = last(o.chain)!
    if (o.at != null && !COVERS[o.at].includes(end)) return 'cover'
    more.forEach((to, k) => {
      steps.push({ from: k ? more[k - 1] : last(seq)!, to, base: k === more.length - 1 ? o.at : null, wild: false })
    })
    // Nobody to throw to: the fielder with the ball beat the runner to the base.
    if (!more.length && o.at != null) steps.push({ from: end, to: end, base: o.at, wild: false })
    seq = onward ? o.chain : [...seq, ...more]
    if (o.out) outs.push({ from: o.from, at: o.at, step: more.length || o.at != null ? steps.length - 1 : null })
  }
  return { steps, outs }
}

/** A play the league wrote and RetroWPBL's row does not cover: a steal, a pickoff, a throw between pitches. */
function fromWords(
  clauses: readonly string[], gone: readonly Pick<RunnerMove, 'from' | 'to' | 'out' | 'outAt'>[],
  none: (c: PlayFielding['conflict']) => PlayFielding,
): PlayFielding {
  const chains = clauses.flatMap(c => {
    const at = c.match(OUT_AT_RE), chain = chainIn(c)
    return at && chain && chain.length > 1 ? [{ at: BASES[at[1]], chain }] : []
  })
  if (chains.length > 1) return none('order')
  if (chains.length === 1) {
    const { at, chain } = chains[0]
    const m = gone.find(x => x.outAt === at)
    if (!m) return none('runners')
    const built = chainUp(null, [{ from: m.from, at, chain, out: true }])
    return typeof built === 'string' ? none(built) : { by: null, ...built, batterOut: null, conflict: null }
  }
  for (const c of clauses) {
    const by = c.match(WILD_RE)?.[1] as FielderCode | undefined
    if (!by) continue
    // Where it was going: the base being stolen, or the one the runner was held at.
    const stole = c.match(/\bstole (second|third|home)\b/)?.[1]
    const from = /\bfailed pickoff\b/.test(c) ? c.match(/\badvanced to (second|third|home)\b/)?.[1] : undefined
    const base = stole ? BASES[stole] : from ? (BASES[from] - 1) as BaseOrHome : null
    if (base) return { ...none(null), steps: [{ from: by, to: null, base, wild: true }] }
  }
  return none(null)
}

/** The scorer's zone for the ball, sharpened by who fielded it: up the middle, to the shortstop. */
export function fieldedZone(narrative: string | null | undefined, f: Pick<PlayFielding, 'by' | 'conflict'>): SprayZone | null {
  const zone = sprayZone(narrative)
  if (!f.by || f.conflict === 'fielder' || f.conflict === 'chain' || zone === 'LCF' || zone === 'RCF') return zone
  return f.by.toUpperCase() as SprayZone
}
