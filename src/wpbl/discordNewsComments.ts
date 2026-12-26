// A tap on a WPBL NOW comment in Discord (docs/NEWS_DESK.md, "Comments"): Remove, Block, Keep, Restore
// or Unblock. Messages are posted by the photo-submissions job (scripts/lib/newsCommentCards.mjs); this
// is only the answer. Who may decide is news_discord_comment() in the database: this passes on the
// Discord id from a request Discord signed and draws what comes back.
//
// THE SERVICE KEY REACHES ONE FUNCTION HERE, by name, and no table (scripts/migrations/CLAUDE.md).

import { commentCard, type CommentCard } from '../../shared/newsComments.js'
import type { NewsInteraction, NewsReviewEnv } from './discordNewsReview'

// Discord gives three seconds, as in discordNewsReview.ts.
const TIMEOUT_MS = 2300
const CHANNEL_MESSAGE = 4, UPDATE_MESSAGE = 7
const EPHEMERAL = 64
const ACTIONS = ['remove', 'keep', 'block', 'unblock']

interface Answer { ok: boolean; reason?: string; card?: CommentCard }

export const isNewsComment = (customId: string | undefined): boolean => !!customId?.startsWith('newsc:')

const privately = (content: string) =>
  ({ type: CHANNEL_MESSAGE, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] } } })

/** The interaction response, as the body to send Discord. Never throws. */
export async function answerNewsComment(interaction: NewsInteraction, env: NewsReviewEnv, http: typeof fetch = fetch): Promise<unknown> {
  const [, action, id] = (interaction.data?.custom_id ?? '').split(':')
  if (!id || !ACTIONS.includes(action)) return privately('That button is not one of ours.')
  const user = interaction.member?.user?.id ?? interaction.user?.id
  if (!user) return privately('Discord did not say who you are, so nothing was recorded.')
  if (!env.url || !env.serviceKey) return privately('Comments are not configured on this deploy.')

  let a: Answer
  try {
    const res = await http(`${env.url.replace(/\/+$/, '')}/rest/v1/rpc/news_discord_comment`, {
      method: 'POST',
      headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: id, p_discord_user: user, p_action: action }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`news_discord_comment ${res.status}`)
    a = await res.json() as Answer
  } catch {
    return privately('No answer from the site. Try again in a moment.')
  }

  if (a.ok && a.card) return { type: UPDATE_MESSAGE, data: commentCard(a.card) }
  if (a.reason === 'not_approver') return privately('Your Discord account does not have the WPBL NOW role on the site.')
  if (a.reason === 'has_role') return privately('That person has the WPBL NOW role, so they cannot be blocked. Remove works.')
  // Deleted since: the words and the buttons go.
  return { type: UPDATE_MESSAGE, data: { content: 'Deleted', embeds: [], components: [], allowed_mentions: { parse: [] } } }
}
