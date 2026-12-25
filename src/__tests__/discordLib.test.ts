import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'

// Six scripts talk to Discord through scripts/lib/discord.mjs. What they share is the 429 rule:
// wait what Discord asks, try again, and stop after a few tries. The webhook posters used to retry
// with no limit, so a channel stuck on 429 held its cron job until GitHub killed it.

type Init = { method?: string; body?: string | FormData; headers?: Record<string, string> }
type Lib = {
  discordFetch: (url: string, init?: Init, opts?: { attempts?: number; sleep?: (ms: number) => Promise<void> }) => Promise<Response>
  discordWebhook: (url: string, opts?: object) => {
    create: (payload: unknown) => Promise<{ id: string }>
    edit: (id: string, payload: unknown) => Promise<{ gone: boolean }>
  }
  discordBot: (token: string, opts?: object) => (path: string, init?: Init, o?: { allow404?: boolean }) => Promise<unknown>
}

let lib: Lib
beforeAll(async () => { lib = (await import('../../scripts/lib/discord.mjs')) as Lib })

const calls: { url: string; init: Init }[] = []
function serve(...responses: Response[]) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: Init) => {
    calls.push({ url, init })
    return responses.shift() ?? new Response('{}', { status: 200 })
  }))
}
const limited = (body: object = { retry_after: 0.5 }, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 429, headers })
const noSleep = { sleep: vi.fn(async () => {}) }

afterEach(() => { vi.unstubAllGlobals(); calls.length = 0; noSleep.sleep.mockClear() })

describe('discordFetch', () => {
  it('waits what the body asks, then tries again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(limited({ retry_after: 1.5 }), new Response('{"id":"1"}'))
    const res = await lib.discordFetch('https://x/hook', { method: 'POST', body: '{}' }, noSleep)
    expect(res.status).toBe(200)
    expect(calls).toHaveLength(2)
    expect(noSleep.sleep).toHaveBeenCalledWith(1750)
  })

  it('leaves the Content-Type of an upload to fetch, which writes the boundary', async () => {
    serve()
    await lib.discordFetch('https://x/hook', { method: 'POST', body: new FormData() })
    expect(calls[0].init.headers).toEqual({})
  })

  it('falls back to the Retry-After header', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(new Response('not json', { status: 429, headers: { 'retry-after': '2' } }), new Response('{}'))
    await lib.discordFetch('https://x', {}, noSleep)
    expect(noSleep.sleep).toHaveBeenCalledWith(2250)
  })

  // The bug this file was written to end.
  it('gives up after the last try and hands back the 429', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(limited(), limited(), limited(), limited(), limited())
    const res = await lib.discordFetch('https://x', {}, { ...noSleep, attempts: 3 })
    expect(res.status).toBe(429)
    expect(calls).toHaveLength(3)
  })

  it('never parks a job on a huge wait', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(limited({ retry_after: 86_400 }), new Response('{}'))
    await lib.discordFetch('https://x', {}, noSleep)
    expect(noSleep.sleep).toHaveBeenCalledWith(60_000)
  })

  it('sends a body as JSON, and nothing extra without one', async () => {
    serve(new Response('{}'), new Response('{}'))
    await lib.discordFetch('https://x', { method: 'POST', body: '{}' })
    await lib.discordFetch('https://x')
    expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(calls[1].init.headers).toEqual({})
  })
})

describe('discordWebhook', () => {
  it('posts with ?wait=true and returns the message', async () => {
    serve(new Response('{"id":"m1"}'))
    expect(await lib.discordWebhook('https://x/hook').create({ content: 'hi' })).toEqual({ id: 'm1' })
    expect(calls[0].url).toBe('https://x/hook?wait=true')
    expect(calls[0].init).toMatchObject({ method: 'POST', body: '{"content":"hi"}' })
  })

  it('reports a message deleted by hand as gone, so the job reposts', async () => {
    serve(new Response('', { status: 404 }))
    expect(await lib.discordWebhook('https://x/hook').edit('m1', {})).toEqual({ gone: true })
    expect(calls[0].url).toBe('https://x/hook/messages/m1')
  })

  it('throws with the status and Discord\'s text on any other failure', async () => {
    serve(new Response('Missing Access', { status: 403 }))
    await expect(lib.discordWebhook('https://x/hook').create({})).rejects.toThrow('Post failed (403): Missing Access')
  })
})

describe('discordBot', () => {
  it('signs with the bot token and parses the body', async () => {
    serve(new Response('[{"name":"cmd"}]'))
    expect(await lib.discordBot('t0k', { userAgent: 'wpbl-test/1.0' })('/guilds/g/scheduled-events')).toEqual([{ name: 'cmd' }])
    expect(calls[0].url).toBe('https://discord.com/api/v10/guilds/g/scheduled-events')
    expect(calls[0].init.headers).toMatchObject({ Authorization: 'Bot t0k', 'User-Agent': 'wpbl-test/1.0' })
  })

  it('reads an empty 204 as null', async () => {
    serve(new Response(null, { status: 204 }))
    expect(await lib.discordBot('t')('/x', { method: 'DELETE' })).toBeNull()
  })

  it('returns null for a 404 only when asked to', async () => {
    serve(new Response('', { status: 404 }), new Response('Unknown Member', { status: 404 }))
    const bot = lib.discordBot('t')
    expect(await bot('/guilds/g/members/u', {}, { allow404: true })).toBeNull()
    await expect(bot('/guilds/g/members/u')).rejects.toMatchObject({ status: 404, message: 'GET /guilds/g/members/u → 404: Unknown Member' })
  })
})
