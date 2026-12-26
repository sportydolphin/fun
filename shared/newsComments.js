// WPBL NOW comments in Discord (docs/NEWS_DESK.md, "Comments"): what one comment's message says.
// Plain JS like newsReview.js, because both ends draw it: the job that posts and corrects messages
// (scripts/lib/newsCommentCards.mjs) and the bot that answers a tap (src/wpbl/discordNewsComments.ts).
// `card` is what news_comment_card() returns, so the two can never disagree on what happened.
import { storyUrl } from './newsReview.js'

const COLOR = { visible: 0x1f8a70, held: 0xc77700, removed: 0x8a8a8a }

/** A username may hold underscores, which Discord reads as italics. */
const plain = name => name.replace(/([_*~`|\\])/g, '\\$1')

function statusLine({ status, reports, blocked, by }) {
  const who = by ? ` by ${plain(by)}` : ''
  if (status === 'deleted') return 'Deleted by its author'
  if (status === 'held') return `🚩 Hidden after ${reports} reports`
  if (status === 'removed') return blocked ? `⛔ Removed, author blocked${who}` : `🛑 Removed${who}`
  if (reports > 0) return `🚩 Reported (${reports})`
  // Unblocking puts nobody's comment back, so a visible comment says only that its author is blocked.
  return blocked ? 'Author blocked' : ''
}

const button = (style, label, action, id) => ({ type: 2, style, label, custom_id: `newsc:${action}:${id}` })

export function commentCard(card) {
  const { id, status, reports, blocked } = card
  if (status === 'deleted') {
    // The words go from here too: someone who deletes a comment has not left it in a channel.
    return { content: statusLine(card), embeds: [], components: [], allowed_mentions: { parse: [] } }
  }
  return {
    content: statusLine(card),
    allowed_mentions: { parse: [] },
    embeds: [{
      author: { name: card.reply_to ? `${card.username} to ${card.reply_to}` : card.username },
      description: card.body,
      color: COLOR[status],
      footer: { text: card.title.slice(0, 200) },
      timestamp: card.created_at,
    }],
    components: [{ type: 1, components: [
      ...(status === 'held' || (status === 'visible' && reports > 0) ? [button(3, 'Keep', 'keep', id)] : []),
      status === 'removed' ? button(2, 'Restore', 'keep', id) : button(4, 'Remove', 'remove', id),
      blocked ? button(2, 'Unblock', 'unblock', id) : button(2, 'Block', 'block', id),
      { type: 2, style: 5, label: 'Open story', url: storyUrl(card.slug) },
    ] }],
  }
}

/** Said under the message when readers report it: an edit to a message notifies nobody. */
export const reportLine = ({ status, reports }) =>
  status === 'held' ? `🚩 Hidden after ${reports} reports` : `🚩 Reported (${reports})`
