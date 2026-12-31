import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { callerRole } from '../../../supabase/functions/_shared/callerRole'

// The functions only our own jobs may run. The public anon key is a valid project JWT, so Supabase's
// own check lets it through: each handler has to refuse it, before it reads, fetches or writes.

const connect = vi.hoisted(() => vi.fn(() => { throw new Error('reached the database') }))
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: connect }))

const jwt = (claims: object) => {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.signature`
}
type Handler = (req: Request) => Promise<Response>
const call = (h: Handler, auth?: string) => h(new Request('https://x.test/', {
  method: 'POST', body: '{"mode":"all"}', headers: auth ? { Authorization: auth } : {},
}))

describe('callerRole', () => {
  it('reads the role claim, whatever the scheme is spelled like', () => {
    expect(callerRole(`Bearer ${jwt({ role: 'service_role' })}`)).toBe('service_role')
    expect(callerRole(`bearer ${jwt({ role: 'anon' })}`)).toBe('anon')
  })
  it('is null for anything that is not a token with a role', () => {
    for (const h of [null, '', 'Bearer', 'Bearer sb_publishable_abc', 'Bearer a.b.c', `Bearer ${jwt({})}`, `Bearer ${jwt({ role: ['service_role'] })}`]) {
      expect(callerRole(h)).toBeNull()
    }
  })
})

describe.each(['wpbl-ingest', 'wpbl-substack-sync'])('%s', name => {
  let handler: Handler
  beforeAll(async () => {
    vi.stubGlobal('Deno', { env: { get: () => 'x' }, serve: (h: Handler) => { handler = h } })
    await import(`../../../supabase/functions/${name}/index.ts`)
  })
  afterAll(() => { vi.unstubAllGlobals() })
  beforeEach(() => { connect.mockClear() })

  it.each([
    ['no key', undefined],
    ['the public anon key', `Bearer ${jwt({ role: 'anon' })}`],
    ['a signed-in reader', `Bearer ${jwt({ role: 'authenticated' })}`],
  ])('refuses %s without touching the database', async (_, auth) => {
    expect((await call(handler, auth)).status).toBe(401)
    expect(connect).not.toHaveBeenCalled()
  })

  it('lets our own jobs through', async () => {
    await call(handler, `Bearer ${jwt({ role: 'service_role' })}`).catch(() => {})
    expect(connect).toHaveBeenCalled()
  })
})
