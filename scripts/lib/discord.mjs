// Discord's REST API, for every cron job and hand-run script that talks to it.
//
// Six scripts carried their own copy of this until Dec 2026, and they had drifted. The three
// webhook posters retried a 429 by calling themselves with no limit, so a channel that kept
// answering 429 held the job until GitHub killed it; the board retried nothing and the command
// registrar nothing either; the postseason sync gave up after four. One copy, one rule.
//
// THE RULE ON 429. Wait what Discord says (the body's `retry_after`, else the Retry-After header),
// plus a little, then try again, up to `attempts` tries in all. After the last one the 429 response
// is handed back like any other failure, so each caller's own "Post failed (429)" is what the log
// says. A single wait is capped, so a bad header cannot park a job for an hour.
//
// IMPORTS NOTHING, so a workflow's script-deps list needs no new package for it.

const API = 'https://discord.com/api/v10'
const MAX_WAIT_MS = 60_000
const wait = ms => new Promise(r => setTimeout(r, ms))

/** How long a 429 asks us to wait, in ms. Discord sends seconds, fractional. */
async function retryAfterMs(res) {
  const body = await res.clone().json().catch(() => null)
  const seconds = Number(body?.retry_after ?? res.headers.get('retry-after') ?? 1)
  return Math.min(MAX_WAIT_MS, Math.ceil((Number.isFinite(seconds) ? seconds : 1) * 1000) + 250)
}

/**
 * One request, with the 429 retry. Returns the Response, ok or not; never throws on a status.
 * A body without a Content-Type is sent as JSON, except a FormData (an upload), whose
 * Content-Type carries a boundary only fetch can write.
 */
export async function discordFetch(url, init = {}, { attempts = 4, sleep = wait } = {}) {
  const headers = { ...(init.body !== undefined && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) }
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { ...init, headers })
    if (res.status !== 429 || attempt >= attempts) return res
    const ms = await retryAfterMs(res)
    console.warn(`⚠️   Discord rate limited ${init.method ?? 'GET'}, waiting ${ms}ms (try ${attempt} of ${attempts})`)
    await sleep(ms)
  }
}

/**
 * A channel webhook. `create` posts and returns the message (`?wait=true` is what makes Discord
 * send it back, which is how a job learns the id it will edit later). `edit` reports
 * `{ gone: true }` for a message deleted by hand, so the caller can post a fresh one.
 */
export function discordWebhook(url, options) {
  return {
    async create(payload) {
      const res = await discordFetch(`${url}?wait=true`, { method: 'POST', body: JSON.stringify(payload) }, options)
      if (!res.ok) throw new Error(`Post failed (${res.status}): ${await res.text()}`)
      return res.json()
    },
    async edit(id, payload) {
      const res = await discordFetch(`${url}/messages/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, options)
      if (res.status === 404) return { gone: true }
      if (!res.ok) throw new Error(`Edit failed (${res.status}): ${await res.text()}`)
      return { gone: false }
    },
  }
}

/**
 * The bot's API. `request(path, init)` returns the parsed body, or null for an empty one (a 204)
 * or, with `allow404`, for a 404. Any other failure throws with Discord's own error text, which
 * is specific enough to act on (401 bad token, 403 a missing permission, 10008 a wrong id), and
 * carries `status` for a caller that adds a hint of its own.
 */
export function discordBot(token, { userAgent, ...options } = {}) {
  return async function request(path, init = {}, { allow404 = false } = {}) {
    const res = await discordFetch(`${API}${path}`, {
      ...init,
      headers: { Authorization: `Bot ${token}`, ...(userAgent ? { 'User-Agent': userAgent } : {}), ...(init.headers ?? {}) },
    }, options)
    if (res.status === 404 && allow404) return null
    if (!res.ok) {
      throw Object.assign(new Error(`${init.method ?? 'GET'} ${path} → ${res.status}: ${await res.text()}`), { status: res.status })
    }
    const text = await res.text()
    return text ? JSON.parse(text) : null
  }
}
