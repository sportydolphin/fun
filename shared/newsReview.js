// The Discord side of WPBL NOW's approval flow (docs/NEWS_DESK.md, "Approval"): what a card says.
// Plain JS like notifications.js, because both ends draw it: the job that posts and closes cards
// (scripts/lib/newsReviewCards.mjs, plain Node) and the bot that answers a tap
// (src/wpbl/discordNewsReview.ts, a Pages Function).

export const SITE = 'https://sportydolphin.fun'
// A published story has its own path. Until then the query, the only address the edge does not 404
// for a story the public cannot read (src/wpbl/news/paths.ts).
export const storyUrl = slug => `${SITE}/wpbl/news/${slug}`
export const previewUrl = slug => `${SITE}/wpbl/news?story=${encodeURIComponent(slug)}`
export const DESK_URL = `${SITE}/wpbl/news/desk`

const COLOR = 0x1f8a70
// Discord refuses a whole message over any of these: 4096 for a description, 1024 for a field, and
// 6000 for an embed's text in all.
const BODY_MAX = 3500
const FIELD_MAX = 1000

const cut = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)

/** `@[Name](player:<id>)` as the name alone: the token means nothing outside the site. */
export const plainMentions = body => body.replace(/@\[([^\]\n]{1,80})\]\((?:player|team):[A-Za-z0-9-]{1,40}\)/g, '$1')

/** Whole lines only: a link cut in half reads as broken text. */
function sourceLines(sources) {
  const out = []
  let used = 0
  for (const s of sources) {
    const line = s.label ? `${s.label}: ${s.url}` : s.url
    if (used + line.length + 1 > FIELD_MAX) break
    out.push(line)
    used += line.length + 1
  }
  return out.join('\n')
}

const MOVE_LABEL = { 're-signed': 'Re-signed', traded: 'Traded', drafted: 'Drafted', signed: 'Signed', released: 'Released' }
const dayOf = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** The transactions a post hangs on, a line each ("Denae Benites, Re-signed, Nov 14"), a trade's
 *  rows as one. `moves` are the wpbl_roster_moves rows; a row naming nobody is a traded pick. */
export function attachedLines(moves) {
  const groups = new Map()
  for (const m of moves ?? []) {
    const key = m.trade ?? `m:${m.id}`
    groups.set(key, [...(groups.get(key) ?? []), m])
  }
  return [...groups.values()].map(rows => {
    const names = rows.map(m => m.name || (m.round ? `Round ${m.round} pick` : 'Unnamed'))
    return `${names.join(' and ')}, ${MOVE_LABEL[rows[0].kind] ?? rows[0].kind}, ${dayOf(rows[0].day)}`
  })
}

const linkButton = (label, url) => ({ type: 2, style: 5, label, url })

/** The card for one round: the story, the two buttons and a link to the full preview. */
export function buildReviewCard(post, approverIds) {
  const what = post.kind === 'video' ? 'Video' : post.kind === 'note' ? 'Note' : 'Story'
  const text = plainMentions(post.body ?? '').trim()
  const long = text.length > BODY_MAX
  const sources = sourceLines(post.sources ?? [])
  const attached = attachedLines(post.moves)
  return {
    // The video link sits in the text because Discord draws a player only for a link there.
    content: [
      `${approverIds.map(id => `<@${id}>`).join(' ')} ${what} to review`.trim(),
      post.cover_url || null,
    ].filter(Boolean).join('\n'),
    allowed_mentions: { parse: [], users: approverIds },
    embeds: [{
      title: cut(post.title, 256),
      url: previewUrl(post.slug),
      color: COLOR,
      ...(post.dek || text ? { description: [post.dek ? `**${post.dek}**` : null, text ? cut(text, BODY_MAX) : null].filter(Boolean).join('\n\n') } : {}),
      fields: [
        { name: 'Author', value: post.author || 'Unknown', inline: true },
        ...(attached.length ? [{ name: 'Attached to', value: cut(attached.join('\n'), 500) }] : []),
        ...(long ? [{ name: 'Text', value: 'Shortened here. Full text in the preview.', inline: true }] : []),
        ...(sources ? [{ name: 'Sources', value: sources }] : []),
      ],
    }],
    components: [{
      type: 1,
      components: [
        { type: 2, style: 3, label: 'Approve', custom_id: `news:approve:${post.id}:${post.round}` },
        { type: 2, style: 2, label: 'Send back', custom_id: `news:back:${post.id}:${post.round}` },
        linkButton('Full preview', previewUrl(post.slug)),
      ],
    }],
  }
}

/** A decided card: the outcome in place of the buttons. The embed is left out, so Discord keeps it.
 *  `live` is the post when it is published, and draws Take down. */
export function closedCard(text, slug, live = null) {
  return {
    content: cut(text, 1900),
    allowed_mentions: { parse: [] },
    components: slug ? [{ type: 1, components: [
      linkButton('Open story', live ? storyUrl(slug) : previewUrl(slug)),
      ...(live ? [{ type: 2, style: 4, label: 'Take down', custom_id: `news:down:${live.id}:${live.round}` }] : []),
    ] }] : [],
  }
}

/** What a finished round says, from its log line, else from where the story is now. */
export function outcomeText({ decision, by, note, status, exists }) {
  if (decision === 'approved') return `✅ Approved by ${by}`
  if (decision === 'override') return `Published without approval by ${by}`
  if (decision === 'sent_back') return `↩️ Sent back by ${by}: ${note}`
  if (decision === 'taken_down') return `🛑 Taken down by ${by}${note ? `: ${note}` : ''}`
  if (!exists) return 'Deleted'
  if (status === 'review') return 'Edited since. Review the newer card.'
  if (status === 'published') return 'Published'
  return 'Back to draft'
}
