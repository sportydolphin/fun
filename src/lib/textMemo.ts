/**
 * THE SAME QUESTION, READ DOZENS OF TIMES A KEYSTROKE. The search box runs some 30 readers on every
 * key, and each runs the parsers it needs on what was typed and on every finished question it tries
 * ("hr with r" is also "hr with risp"); a reader that decides whether to finish the word reads them
 * all again. Over the twelve keys of "hr with risp" that was `parseLeaderText` 797 times and
 * `parseLeagueText` 870 times, the same few strings each time, most of the box's work a key at a
 * phone's speed (Dec 9, 2026). `normalize` in finderParse.ts already kept its strings; this keeps
 * whole readings.
 *
 * ONLY FOR A READER WHOSE ANSWER IS ITS ARGUMENTS. Nothing it reads may change while the page is up:
 * no clock (a "today" reader takes `now` and is not kept), no storage, no roster learned later. Text
 * and numbers are keyed by value; an options bag of plain values by its entries, so a literal written
 * at the call (`{ seasonCount }`) still finds its answer, and a list of plain values (`['hitting']`)
 * the same way; a list of objects or any other object by identity, which is right for the fixed team
 * lists every caller hands in and merely misses for a fresh one.
 *
 * WHAT IT RETURNS IS SHARED, SO NOTHING MAY CHANGE IT. Two readers asking the same question get the
 * same array. Under tests and the dev server every kept answer is frozen to its leaves, so a caller
 * that sorts or edits one in place throws there rather than corrupting the next reader's rows.
 *
 * Each reader keeps the last `CAP` questions, cleared whole when full: a session types a few hundred
 * distinct strings, and clearing costs one key's recompute.
 */

const CAP = 256

const caches = new WeakMap<object, Map<string, unknown>>()
const ids = new WeakMap<object, number>()
let nextId = 0

const FREEZE = (() => {
  const env = (import.meta as { env?: { DEV?: boolean; MODE?: string } }).env
  return !!env && (env.DEV === true || env.MODE === 'test')
})()

function keyPart(a: unknown): string {
  if (a === undefined) return 'u'
  if (a === null) return 'n'
  const t = typeof a
  if (t === 'string') return `s${(a as string).length}:${a as string}`
  if (t === 'number' || t === 'boolean' || t === 'bigint') return `${t[0]}${String(a)}`
  if (t === 'object' && !Array.isArray(a) && Object.getPrototypeOf(a) === Object.prototype) {
    const o = a as Record<string, unknown>
    return `{${Object.keys(o).sort().map(k => `${k}=${keyPart(o[k])}`).join(',')}}`
  }
  // A list of plain values (`['hitting']`, written at the call) by its values too.
  if (Array.isArray(a) && a.every(v => v === null || (typeof v !== 'object' && typeof v !== 'function'))) {
    return `[${a.map(keyPart).join(',')}]`
  }
  // A list of objects, a function, a Date, a Map: by identity.
  const obj = a as object
  let id = ids.get(obj)
  if (id === undefined) { id = ++nextId; ids.set(obj, id) }
  return `#${id}`
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const v of Object.values(value as object)) deepFreeze(v)
  return value
}

/** `read(...args)`, answered from the reader's own store when these arguments were read before. */
export function cached<A extends unknown[], R>(read: (...args: A) => R, ...args: A): R {
  let store = caches.get(read)
  if (!store) { store = new Map(); caches.set(read, store) }
  let key = ''
  for (const a of args) key += `${keyPart(a)}\u0000`
  if (store.has(key)) return store.get(key) as R
  const out = read(...args)
  if (store.size >= CAP) store.clear()
  store.set(key, FREEZE ? deepFreeze(out) : out)
  return out
}
