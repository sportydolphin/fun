import { describe, it, expect, beforeAll } from 'vitest'

// Three scripts sign in to Bluesky through scripts/lib/bluesky.mjs. The part worth pinning is the
// failure: a 401 there means one of four things, and the error has to say which, since the person
// reading it is looking at two opaque secrets that both look fine.

type Session = { jwt: string; did: string }
type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) => Promise<Response>
type Lib = {
  blueskySession: (o: { identifier: string; password: string; fetchImpl?: Fetch }) => Promise<Session>
  createPost: (s: Session, record: object, o?: { fetchImpl?: Fetch }) => Promise<{ uri: string; cid: string }>
  uploadBlob: (s: Session, bytes: Uint8Array, type: string, o?: { fetchImpl?: Fetch }) => Promise<unknown>
}

let lib: Lib
beforeAll(async () => { lib = (await import('../../scripts/lib/bluesky.mjs')) as Lib })

/** A fake network: each URL fragment answers with the response it is mapped to. */
function net(routes: Record<string, () => Response>) {
  const calls: { url: string; body?: unknown; headers?: Record<string, string> }[] = []
  const fetchImpl: Fetch = async (url, init) => {
    calls.push({ url, body: init?.body, headers: init?.headers })
    const key = Object.keys(routes).find(k => url.includes(k))
    if (!key) throw new Error(`unexpected fetch ${url}`)
    return routes[key]()
  }
  return { fetchImpl, calls }
}
const json = (status: number, body: object) => new Response(JSON.stringify(body), { status })
const refused = () => json(401, { error: 'AuthenticationRequired', message: 'Invalid identifier or password' })

describe('blueskySession', () => {
  it('returns the token and the account', async () => {
    const { fetchImpl } = net({ createSession: () => json(200, { accessJwt: 'jwt', did: 'did:plc:x' }) })
    expect(await lib.blueskySession({ identifier: 'sportydolphin.bsky.social', password: 'p', fetchImpl }))
      .toEqual({ jwt: 'jwt', did: 'did:plc:x' })
  })

  it('names two-factor, which no stored secret can answer', async () => {
    const { fetchImpl } = net({ createSession: () => json(401, { error: 'AuthFactorTokenRequired', message: 'A sign in code has been sent' }) })
    await expect(lib.blueskySession({ identifier: 'sportydolphin.bsky.social', password: 'p', fetchImpl }))
      .rejects.toThrow(/AuthFactorTokenRequired.*Two-factor is on/)
  })

  it('blames the password when the handle resolves', async () => {
    const { fetchImpl } = net({ createSession: refused, resolveHandle: () => json(200, { did: 'did:plc:x' }) })
    await expect(lib.blueskySession({ identifier: 'sportydolphin.bsky.social', password: 'p', fetchImpl }))
      .rejects.toThrow(/identifier is right and BLUESKY_APP_PASSWORD is what is wrong/)
  })

  it('blames the handle when it does not resolve', async () => {
    const { fetchImpl } = net({ createSession: refused, resolveHandle: () => json(400, { error: 'InvalidRequest' }) })
    await expect(lib.blueskySession({ identifier: 'sportydolfin.bsky.social', password: 'p', fetchImpl }))
      .rejects.toThrow(/does not resolve \(400\), so BLUESKY_IDENTIFIER is what is wrong/)
  })

  it('catches a leading @ without asking the network', async () => {
    const { fetchImpl, calls } = net({ createSession: refused })
    await expect(lib.blueskySession({ identifier: '@sportydolphin.bsky.social', password: 'p', fetchImpl }))
      .rejects.toThrow(/starts with "@"/)
    expect(calls).toHaveLength(1)
  })
})

describe('posting', () => {
  const session = { jwt: 'jwt', did: 'did:plc:x' }

  it('writes a feed post to the account\'s own repo', async () => {
    const { fetchImpl, calls } = net({ createRecord: () => json(200, { uri: 'at://x/p/1', cid: 'c1' }) })
    expect(await lib.createPost(session, { text: 'Final', langs: ['en'] }, { fetchImpl })).toEqual({ uri: 'at://x/p/1', cid: 'c1' })
    expect(JSON.parse(calls[0].body as string)).toEqual({
      repo: 'did:plc:x', collection: 'app.bsky.feed.post',
      record: { $type: 'app.bsky.feed.post', text: 'Final', langs: ['en'] },
    })
    expect(calls[0].headers).toMatchObject({ Authorization: 'Bearer jwt' })
  })

  it('uploads an image with its own content type and returns the blob ref', async () => {
    const { fetchImpl, calls } = net({ uploadBlob: () => json(200, { blob: { ref: 'b1' } }) })
    expect(await lib.uploadBlob(session, new Uint8Array([1]), 'image/png', { fetchImpl })).toEqual({ ref: 'b1' })
    expect(calls[0].headers).toMatchObject({ 'Content-Type': 'image/png' })
  })

  it('says what was refused, in Bluesky\'s words', async () => {
    const { fetchImpl } = net({ createRecord: () => json(400, { error: 'InvalidRecord', message: 'Record/text must not be longer than 300 graphemes' }) })
    await expect(lib.createPost(session, { text: 'x' }, { fetchImpl })).rejects.toThrow('Bluesky refused the post (400): Record/text must not be longer than 300 graphemes')
  })
})
