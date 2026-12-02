// Bluesky's XRPC API, for the three scripts that sign in as the sportydolphin account: the recap
// poster, the game-start poster and the mention watcher.
//
// Each had its own sign-in until Dec 2026, and only the watcher's could say why one failed. The
// posters printed "Bluesky refused the session (401)" and left the reader to guess between a wrong
// handle, a wrong App Password and two-factor being on. Now all three get the watcher's answer.
//
// Plain XRPC over fetch rather than @atproto/api: three calls are all we make, and the SDK is 11 MB
// with zod behind it, for cron jobs whose workflows install only what they import. The rich-text
// facets that need UTF-8 byte offsets stay in src/wpbl/derive/blueskyRecap.ts, where they are
// tested; a record arrives here already built.
//
// IMPORTS NOTHING, so a workflow's script-deps list needs no new package for it.

const PDS = 'https://bsky.social/xrpc'
const DEFAULT_TIMEOUT_MS = 20_000

/**
 * Which of the two secrets is wrong, answered rather than guessed.
 *
 * `AuthenticationRequired: Invalid identifier or password` is deliberately vague on Bluesky's
 * side, and a person cannot tell the two apart by looking: both secrets are opaque strings that
 * look fine. But a handle resolves on the PUBLIC AppView with no credential whatsoever, so the
 * identifier half can be checked on its own. If it resolves, the password is what is wrong, and
 * that is the whole answer. Costs one request, and only on a failure that has already happened.
 */
async function whichHalfIsWrong(id, { fetchImpl, headers, timeoutMs }) {
  if (!id) return 'BLUESKY_IDENTIFIER is empty.'
  if (id.startsWith('@')) return `BLUESKY_IDENTIFIER starts with "@". Bluesky wants "${id.slice(1)}", with no @.`
  // An email is a legitimate identifier and there is nothing public to resolve it against, so
  // say what can honestly be said rather than inventing a verdict.
  if (id.includes('@')) return 'BLUESKY_IDENTIFIER looks like an email, which is valid but cannot be checked from here. Try the full handle instead, which can.'
  if (!id.includes('.')) return `BLUESKY_IDENTIFIER is "${id}", which is not a full handle. It needs the domain too, e.g. "${id}.bsky.social".`
  try {
    const res = await fetchImpl(
      `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(id)}`,
      { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) })
    if (res.ok) return `The handle "${id}" resolves, so the identifier is right and BLUESKY_APP_PASSWORD is what is wrong. Generate a fresh App Password (Settings, Privacy and Security, App Passwords), keep its hyphens, and make sure it is not the account password.`
    return `The handle "${id}" does not resolve (${res.status}), so BLUESKY_IDENTIFIER is what is wrong. Check the exact handle on your Bluesky profile page.`
  } catch {
    // The check is a courtesy. If it cannot run, the original error still stands on its own.
    return 'Check BLUESKY_IDENTIFIER is the full handle (no leading @) and BLUESKY_APP_PASSWORD is an App Password rather than the account password.'
  }
}

/**
 * Sign in. Returns `{ jwt, did }`. On failure, throws with the reason the server gave and, where
 * it can be worked out, which secret to fix.
 */
export async function blueskySession({
  identifier, password, userAgent, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const headers = userAgent ? { 'User-Agent': userAgent } : {}
  const res = await fetchImpl(`${PDS}/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ identifier, password }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) {
    // NAME THE REASON THE SERVER GAVE. A 401 here means one of four things: a handle with a
    // leading @, an identifier that is neither the full handle nor the account email, a wrong
    // App Password, or two-factor being on, which answers AuthFactorTokenRequired and cannot be
    // satisfied by any secret we could store. XRPC puts a machine-readable `error` in the body; a
    // wrong guess in an error message costs more time than no guess at all.
    const body = await res.clone().json().catch(() => null)
    const named = body?.error ? `${body.error}${body.message ? `: ${body.message}` : ''}` : await res.text().catch(() => '')
    const hint = body?.error === 'AuthFactorTokenRequired'
      ? ' Two-factor is on for this account. No stored secret can answer it: turn off email 2FA, or use an account without it.'
      // "Invalid identifier or password" cannot say WHICH, and the two have nothing in common
      // to check. So ask the half that can be checked without a credential.
      : ` ${await whichHalfIsWrong(identifier, { fetchImpl, headers, timeoutMs })}`
    throw new Error(`Bluesky refused the session (${res.status}) ${String(named).slice(0, 200)}.${hint}`)
  }
  const { accessJwt, did } = (await res.json()) ?? {}
  if (!accessJwt) throw new Error('Bluesky returned no accessJwt')
  return { jwt: accessJwt, did }
}

async function xrpc(session, method, { body, contentType = 'application/json', what, fetchImpl = fetch }) {
  const res = await fetchImpl(`${PDS}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType, Authorization: `Bearer ${session.jwt}` },
    body,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`Bluesky refused the ${what} (${res.status}): ${json?.message ?? JSON.stringify(json)}`)
  return json
}

/** An image, uploaded as a blob for a post to reference. Blobs expire if nothing references
 *  them, so this must be followed by the post that uses it. */
export async function uploadBlob(session, bytes, contentType, { fetchImpl } = {}) {
  return (await xrpc(session, 'com.atproto.repo.uploadBlob', { body: bytes, contentType, what: 'image', fetchImpl })).blob
}

/** Publish an `app.bsky.feed.post` record to the session's own repo. Returns `{ uri, cid }`. */
export async function createPost(session, record, { fetchImpl } = {}) {
  const json = await xrpc(session, 'com.atproto.repo.createRecord', {
    body: JSON.stringify({ repo: session.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', ...record } }),
    what: 'post',
    fetchImpl,
  })
  return { uri: json.uri, cid: json.cid }
}
