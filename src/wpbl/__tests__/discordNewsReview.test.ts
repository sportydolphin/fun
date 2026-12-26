import { describe, expect, it, vi } from 'vitest'
import { answerNewsReview, isNewsReview } from '../discordNewsReview'
import { buildReviewCard, outcomeText } from '../../../shared/newsReview.js'
import { syncNewsReview } from '../../../scripts/lib/newsReviewCards.mjs'

// WPBL NOW's approvals in Discord (docs/NEWS_DESK.md, "Approval"). Who may decide is the database's
// (news_discord_decide); these hold what the bot passes to it, what it draws back, and that the job
// posts a card per round and never loses one.

const POST = '11111111-1111-4111-8111-111111111111'
const env = { url: 'https://db.test/', serviceKey: 'k' }
type Any = any

const tap = (custom_id: string, components?: Any) =>
  ({ application_id: 'app', token: 'tok', data: { custom_id, components }, member: { user: { id: '222222222222222222' } } })

function http(answer: unknown) {
  return vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/rpc/') ? answer : {}), { status: 200 })) as Any
}
const sentTo = (f: Any, i: number) => JSON.parse(f.mock.calls[i][1].body)

describe('a tap on a review card', () => {
  it('approves the round on the card, redraws it and pings the author', async () => {
    const f = http({ ok: true, title: 'T', slug: 't', by: 'Sam', author_discord: '333333333333333333' })
    const after: Promise<unknown>[] = []
    const r = await answerNewsReview(tap(`news:approve:${POST}:3`), env, p => after.push(p), f) as Any
    await Promise.all(after)
    expect(f.mock.calls[0][0]).toBe('https://db.test/rest/v1/rpc/news_discord_decide')
    expect(sentTo(f, 0)).toEqual({ p_post: POST, p_round: 3, p_discord_user: '222222222222222222', p_approve: true, p_note: null })
    expect(r.type).toBe(7)
    expect(r.data.content).toBe('✅ Approved by Sam')
    const ids = r.data.components[0].components.map((c: Any) => c.custom_id).filter(Boolean)
    expect(ids).toEqual([`news:down:${POST}:3`])
    expect(sentTo(f, 1).allowed_mentions.users).toEqual(['333333333333333333'])
  })

  it('refuses the author privately and leaves the card alone', async () => {
    const f = http({ ok: false, reason: 'own_story' })
    const r = await answerNewsReview(tap(`news:approve:${POST}:1`), env, undefined, f) as Any
    expect(r.type).toBe(4)
    expect(r.data.flags).toBe(64)
  })

  it('asks for a note before sending back, then passes it on', async () => {
    const f = http({ ok: true, title: 'T', slug: 't', by: 'Sam', note: 'Wrong date' })
    const form = await answerNewsReview(tap(`news:back:${POST}:2`), env, undefined, f) as Any
    expect(form.type).toBe(9)
    expect(f).not.toHaveBeenCalled()
    const r = await answerNewsReview(tap(form.data.custom_id, [{ type: 1, components: [{ custom_id: 'note', value: 'Wrong date' }] }]), env, undefined, f) as Any
    expect(sentTo(f, 0)).toMatchObject({ p_approve: false, p_note: 'Wrong date', p_round: 2 })
    expect(r.data.content).toBe('↩️ Sent back by Sam: Wrong date')
  })

  it('takes a live story down with a note, naming it, and pings the author', async () => {
    const f = http({ ok: true, title: 'T', slug: 't', by: 'Sam', note: 'Wrong date', author_discord: '333333333333333333' })
    const form = await answerNewsReview(tap(`news:down:${POST}:3`), env, undefined, f) as Any
    expect(form.data.title).toBe('Take down')
    expect(f).not.toHaveBeenCalled()
    const after: Promise<unknown>[] = []
    const r = await answerNewsReview(tap(form.data.custom_id, [{ type: 1, components: [{ custom_id: 'note', value: 'Wrong date' }] }]), env, p => after.push(p), f) as Any
    await Promise.all(after)
    expect(f.mock.calls[0][0]).toBe('https://db.test/rest/v1/rpc/news_discord_take_down')
    expect(sentTo(f, 0)).toEqual({ p_post: POST, p_discord_user: '222222222222222222', p_note: 'Wrong date' })
    expect(r.data.content).toBe('**T**\n🛑 Taken down by Sam: Wrong date')
    expect(JSON.stringify(r.data.components)).not.toContain('news:down')
    expect(sentTo(f, 1).content).toContain('was taken down by Sam')
  })

  it('takes the buttons off a card whose story was edited', async () => {
    const r = await answerNewsReview(tap(`news:approve:${POST}:1`), env, undefined, http({ ok: false, reason: 'stale' })) as Any
    expect(r.type).toBe(7)
    expect(r.data.content).toContain('newer card')
    expect(r.data.components).toEqual([])
  })

  it('says to try again when the database does not answer', async () => {
    const r = await answerNewsReview(tap(`news:approve:${POST}:1`), env, undefined, (async () => { throw new Error('down') }) as Any) as Any
    expect(r.data.flags).toBe(64)
  })

  it('leaves the predictions game its own buttons', () => {
    expect(isNewsReview('predict:abc:1')).toBe(false)
  })
})

const post = { id: POST, round: 2, slug: 's', kind: 'story', title: 'T', dek: 'D', body: 'x', cover_url: null, sources: [], author: 'A' }

describe('the card', () => {
  it('stays inside Discord\'s limits at the longest story the database takes', () => {
    const c = buildReviewCard({
      ...post, title: 't'.repeat(140), dek: 'd'.repeat(280), body: 'b'.repeat(40000),
      moves: Array.from({ length: 40 }, (_, id) => ({ id, kind: 'signed', name: 'n'.repeat(40), round: null, trade: null, day: '2026-11-14' })),
      sources: Array.from({ length: 10 }, () => ({ url: `https://x.test/${'u'.repeat(480)}`, label: 'l'.repeat(80) })),
    }, ['1', '2'])
    const e = c.embeds![0]
    expect(e.description!.length).toBeLessThanOrEqual(4096)
    for (const f of e.fields) { expect(f.value.length).toBeGreaterThan(0); expect(f.value.length).toBeLessThanOrEqual(1024) }
    expect(e.title.length + e.description!.length + e.fields.reduce((n, f) => n + f.name.length + f.value.length, 0)).toBeLessThanOrEqual(6000)
    for (const b of c.components[0].components) expect((b.custom_id ?? '').length).toBeLessThanOrEqual(100)
  })

  it('shows a mention as the name, and a video link in the text so it plays', () => {
    const c = buildReviewCard({ ...post, kind: 'video', body: `@[Kelsie Whitmore](player:${POST}) homers`, cover_url: 'https://www.youtube.com/watch?v=abcdefghijk' }, ['9'])
    expect(c.embeds![0].description).toContain('Kelsie Whitmore homers')
    expect(c.content).toBe('<@9> Video to review\nhttps://www.youtube.com/watch?v=abcdefghijk')
  })

  it('names the transactions, a trade as one line', () => {
    const c = buildReviewCard({ ...post, moves: [
      { id: 2, kind: 'traded', name: 'Casey Rook', round: null, trade: 'x', day: '2026-11-21' },
      { id: 3, kind: 'traded', name: null, round: 6, trade: 'x', day: '2026-11-21' },
      { id: 1, kind: 're-signed', name: 'Denae Benites', round: null, trade: null, day: '2026-11-14' },
    ] }, [])
    expect(c.embeds![0].fields.find(f => f.name === 'Attached to')!.value)
      .toBe('Casey Rook and Round 6 pick, Traded, Nov 21\nDenae Benites, Re-signed, Nov 14')
  })

  it('names how a round ended', () => {
    expect(outcomeText({ exists: false })).toBe('Deleted')
    expect(outcomeText({ exists: true, status: 'draft' })).toBe('Back to draft')
    expect(outcomeText({ exists: true, status: 'published', decision: 'override', by: 'Sam' })).toBe('Published without approval by Sam')
  })
})

describe('the job', () => {
  const fakeDb = (answers: Any[]) => {
    const calls: Any[] = []
    return { calls, query: async (sql: string, args?: Any) => { calls.push({ sql, args }); return { rows: /^\s*select/.test(sql) ? answers.shift() ?? [] : [] } } }
  }

  it('does nothing until there are approvers, then fails if it cannot post', async () => {
    expect(await syncNewsReview({ db: fakeDb([[]]) } as Any)).toContain('no approvers')
    await expect(syncNewsReview({ db: fakeDb([[{ user_id: 'a', discord_user_id: '1' }]]), bot: null } as Any)).rejects.toThrow(/CHANNEL_ID/)
  })

  it('pings everyone with the role but the author and records the card', async () => {
    const db = fakeDb([
      [{ user_id: 'a', discord_user_id: '1', active: true }, { user_id: 'b', discord_user_id: '2', active: true }, { user_id: 'c', discord_user_id: '3', active: false }], [],
      [{ ...post, author_id: 'a' }], [],
    ])
    const bot = vi.fn(async () => ({ id: 'm1' }))
    await syncNewsReview({ db, bot, channelId: 'c' } as Any)
    const body = JSON.parse((bot.mock.calls as Any)[0][1].body)
    expect(body.allowed_mentions.users).toEqual(['2'])
    expect(db.calls.find(c => c.sql.startsWith('insert')).args).toEqual(['m1', 'c', POST, 2])
  })
})
