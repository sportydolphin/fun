import { describe, it, expect, beforeAll } from 'vitest'
import webpush from 'web-push'

// Eight cron jobs push through scripts/lib/push.mjs. What they share is what a reader's device
// sees: the wire payload sw.js reads, and the prune that stops every later run pushing to a
// subscription the browser already dropped.

type Send = typeof webpush.sendNotification
type Lib = {
  canPush: boolean
  sendToSubs: (subs: object[], n: object, prune: (endpoint: string) => Promise<unknown>) => Promise<number>
  subsByUser: (rows: { user_id: string }[]) => Map<string, unknown[]>
}

let lib: Lib
const calls: { endpoint: string; body: Record<string, unknown> }[] = []

beforeAll(async () => {
  // The keys are read when the module loads, so they are set before the import.
  const keys = webpush.generateVAPIDKeys()
  process.env.VAPID_PUBLIC_KEY = keys.publicKey
  process.env.VAPID_PRIVATE_KEY = keys.privateKey
  webpush.sendNotification = (async (sub: { endpoint: string }, body: string) => {
    calls.push({ endpoint: sub.endpoint, body: JSON.parse(body) })
    const statusCode = ({ '/gone': 410, '/missing': 404, '/down': 500 } as Record<string, number>)[sub.endpoint]
    if (statusCode) throw Object.assign(new Error('push service'), { statusCode })
    return {} as Awaited<ReturnType<Send>>
  }) as unknown as Send
  lib = (await import('../../scripts/lib/push.mjs')) as Lib
})

describe('sendToSubs', () => {
  it('counts deliveries, prunes 404 and 410, and keeps a 500', async () => {
    calls.length = 0
    const subs = ['/ok', '/gone', '/down', '/missing', '/ok2'].map(endpoint => ({ endpoint, p256dh: 'p', auth: 'a' }))
    const pruned: string[] = []
    const sent = await lib.sendToSubs(subs, { id: 'n1', type: 't', icon: '⚾', title: 'T', body: 'B', url: '/wpbl' },
      async e => { pruned.push(e) })
    expect(lib.canPush).toBe(true)
    expect(sent).toBe(2)
    expect(pruned).toEqual(['/gone', '/missing'])
    expect(calls).toHaveLength(5)
  })

  it('sends the catalog emoji as `emoji` and the id as the tag', async () => {
    calls.length = 0
    await lib.sendToSubs([{ endpoint: '/ok', p256dh: 'p', auth: 'a' }],
      { id: 'n2', type: 't', icon: '⚾', title: 'T', body: 'B', url: '/wpbl' }, async () => {})
    // sw.js keeps `icon` for the notification image, so a catalog icon sent as `icon` is lost.
    expect(calls[0].body).toEqual({ id: 'n2', type: 't', title: 'T', body: 'B', url: '/wpbl', emoji: '⚾', tag: 'n2' })
  })
})

describe('subsByUser', () => {
  it('groups subscription rows by user', () => {
    const byUser = lib.subsByUser([{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'a' }])
    expect([...byUser].map(([k, v]) => [k, v.length])).toEqual([['a', 2], ['b', 1]])
  })
})
