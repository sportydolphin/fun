// A tap on a WPBL NOW review card (docs/NEWS_DESK.md, "Approval"): Approve, Send back with a note, or
// Take down a live story with one. Cards are posted by the photo-submissions job (scripts/lib/newsReviewCards.mjs); this is
// only the answer. Who may decide, and that it is never the author, is news_discord_decide() in the
// database: this passes on the Discord id from a request Discord signed and draws what comes back.
//
// THE SERVICE KEY REACHES TWO FUNCTIONS HERE, by name, and no table (scripts/migrations/CLAUDE.md).

import { DESK_URL, closedCard, outcomeText, storyUrl } from '../../shared/newsReview.js'

const DISCORD_API = 'https://discord.com/api/v10'
// Discord gives three seconds. Past this the tap is answered with "try again", and a decision that
// did land says so on the next tap.
const TIMEOUT_MS = 2300

const CHANNEL_MESSAGE = 4, UPDATE_MESSAGE = 7, MODAL = 9
const EPHEMERAL = 64

interface TextInput { type?: number; custom_id?: string; value?: string; component?: TextInput; components?: TextInput[] }

export interface NewsInteraction {
  application_id?: string
  token?: string
  data?: { custom_id?: string; components?: TextInput[] }
  member?: { user?: { id?: string } }
  user?: { id?: string }
}

export interface NewsReviewEnv { url?: string; serviceKey?: string }

interface Decision {
  ok: boolean; reason?: string; status?: string
  title?: string; slug?: string; by?: string; note?: string | null; author?: string | null; author_discord?: string | null
}

export const isNewsReview = (customId: string | undefined): boolean => !!customId?.startsWith('news:')

const privately = (content: string) =>
  ({ type: CHANNEL_MESSAGE, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } })

const redraw = (text: string, slug: string | null = null, live: { id: string; round: string } | null = null) =>
  ({ type: UPDATE_MESSAGE, data: closedCard(text, slug, live) })

/** The note typed into the form, wherever Discord nests it (a row, or a label around the field). */
function noteOf(fields: TextInput[] | undefined): string {
  for (const f of fields ?? []) {
    if (f.custom_id === 'note' && typeof f.value === 'string') return f.value
    const inner = noteOf(f.component ? [f.component] : f.components)
    if (inner) return inner
  }
  return ''
}

const noteForm = (action: 'note' | 'downnote', id: string, round: string) => ({
  type: MODAL,
  data: {
    custom_id: `news:${action}:${id}:${round}`,
    title: action === 'note' ? 'Send back' : 'Take down',
    // A take-down has to be quick, so its note is optional; a post sent back says why.
    components: [{ type: 1, components: [{ type: 4, custom_id: 'note', style: 2, label: action === 'note' ? 'What needs to change' : 'Note (optional)', required: action === 'note', max_length: 500 }] }],
  },
})

async function decide(env: NewsReviewEnv, fn: 'news_discord_decide' | 'news_discord_take_down', args: Record<string, unknown>, http: typeof fetch): Promise<Decision> {
  const res = await http(`${env.url!.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.serviceKey!, Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`${fn} ${res.status}`)
  return await res.json() as Decision
}

/** The interaction response, as the body to send Discord. Never throws. */
export async function answerNewsReview(
  interaction: NewsInteraction,
  env: NewsReviewEnv,
  waitUntil?: (p: Promise<unknown>) => void,
  http: typeof fetch = fetch,
): Promise<unknown> {
  const [, action, id, round] = (interaction.data?.custom_id ?? '').split(':')
  if (!id || !/^\d+$/.test(round ?? '') || !['approve', 'back', 'note', 'down', 'downnote'].includes(action)) return privately('That button is not one of ours.')
  if (action === 'back') return noteForm('note', id, round)
  if (action === 'down') return noteForm('downnote', id, round)
  const down = action === 'downnote'

  const user = interaction.member?.user?.id ?? interaction.user?.id
  if (!user) return privately('Discord did not say who you are, so nothing was recorded.')
  if (!env.url || !env.serviceKey) return privately('Approvals are not configured on this deploy.')

  let d: Decision
  try {
    d = down
      ? await decide(env, 'news_discord_take_down', { p_post: id, p_discord_user: user, p_note: noteOf(interaction.data?.components) }, http)
      : await decide(env, 'news_discord_decide', {
        p_post: id, p_round: Number(round), p_discord_user: user, p_approve: action === 'approve',
        p_note: action === 'note' ? noteOf(interaction.data?.components) : null,
      }, http)
  } catch {
    return privately('No answer from the site. Try again in a moment.')
  }

  if (!d.ok) {
    if (d.reason === 'own_story') return privately('This one is yours, so someone else has to approve it.')
    if (d.reason === 'not_approver') return privately('Your Discord account does not have the WPBL NOW role on the site.')
    if (d.reason === 'no_note') return privately('A note is needed.')
    // The round is over, so its buttons go.
    return redraw(outcomeText({ exists: d.reason !== 'gone', status: d.reason === 'stale' ? 'review' : d.status }))
  }

  const approved = action === 'approve'
  // An edit to a card notifies nobody, so the author is told in a message of their own. It goes out
  // on the tap's own token, which needs no bot token here.
  if (waitUntil && interaction.application_id && interaction.token) {
    const who = d.author_discord ? `<@${d.author_discord}>` : d.author ?? ''
    const content = approved
      ? `${who} **${d.title}** is published. <${storyUrl(d.slug!)}>`
      : `${who} **${d.title}** was ${down ? 'taken down' : 'sent back'} by ${d.by}${d.note ? `: ${d.note}` : ''}\n<${DESK_URL}>`
    waitUntil(http(`${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [], users: d.author_discord ? [d.author_discord] : [] } }),
    }).catch(() => {}))
  }
  const decision = approved ? 'approved' : down ? 'taken_down' : 'sent_back'
  // A line in the channel carries no embed, so a takedown says which story itself.
  const text = outcomeText({ decision, by: d.by, note: d.note, exists: true })
  return redraw(down ? `**${d.title}**\n${text}` : text, d.slug ?? null, approved ? { id, round } : null)
}
