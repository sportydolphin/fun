// WPBL NOW's approval cards (docs/NEWS_DESK.md, "Approval"), run by notify-photo-submissions.mjs:
// closes cards whose round is over, posts one for each round without one, and says in the channel
// what was published or edited on the site. A tap on a card is the bot's (src/wpbl/discordNewsReview.ts).
//
// EVERY STEP IS MARKED AS IT IS DONE, so a run that dies part way is finished by the next one. A
// card posted whose row then fails to save is posted twice, which is harmless: both carry the same
// round, and the first tap ends it.
import { buildReviewCard, closedCard, outcomeText, storyUrl } from '../../shared/newsReview.js'

export async function syncNewsReview({ db, bot, channelId, dryRun = false }) {
  const { rows: approvers } = await db.query('select user_id, discord_user_id from public.news_approvers')
  if (approvers.length === 0) return 'cards: no approvers set'
  if (!dryRun && (!bot || !channelId)) {
    throw new Error('news_approvers has rows but DISCORD_BOT_TOKEN or DISCORD_NEWS_REVIEW_CHANNEL_ID is not set, so no story can be approved')
  }

  const { rows: over } = await db.query(
    `select c.message_id, c.channel_id, p.id is not null as exists, p.status, p.slug, l.decision, l.note,
            coalesce(a.name, n.display_name, 'the owner') as by
       from public.news_review_cards c
       left join public.news_posts p on p.id = c.post_id
       left join lateral (select * from public.news_review_log l
                           where l.post_id = c.post_id and l.round = c.round and l.decision <> 'edited'
                           order by l.id desc limit 1) l on true
       left join public.news_approvers a on a.user_id = l.decided_by
       left join public.news_authors n on n.user_id = l.decided_by
      where c.closed_at is null and not (p.id is not null and p.status = 'review' and p.review_round = c.round)`)
  for (const c of over) {
    const text = outcomeText(c)
    console.log(`📰 Close card ${c.message_id}: ${text}`)
    if (dryRun) continue
    // 404: the message was deleted by hand, so there is nothing left to close.
    await bot(`/channels/${c.channel_id}/messages/${c.message_id}`,
      { method: 'PATCH', body: JSON.stringify(closedCard(text, c.exists ? c.slug : null)) }, { allow404: true })
    await db.query('update public.news_review_cards set closed_at = now() where message_id = $1', [c.message_id])
  }

  // The text and the round come from one read, so a card can never carry an approval for words it
  // does not show.
  const { rows: waiting } = await db.query(
    `select p.id, p.review_round as round, p.slug, p.kind, p.title, p.dek, p.body, p.cover_url, p.sources,
            p.author_id, n.display_name as author
       from public.news_posts p left join public.news_authors n on n.user_id = p.author_id
      where p.status = 'review' and not exists (
        select 1 from public.news_review_cards c where c.post_id = p.id and c.round = p.review_round)
      order by p.updated_at`)
  for (const p of waiting) {
    console.log(`📰 Card: ${p.title} (round ${p.round})`)
    if (dryRun) continue
    const card = buildReviewCard(p, approvers.filter(a => a.user_id !== p.author_id).map(a => a.discord_user_id))
    const sent = await bot(`/channels/${channelId}/messages`, { method: 'POST', body: JSON.stringify(card) })
    await db.query('insert into public.news_review_cards (message_id, channel_id, post_id, round) values ($1, $2, $3, $4)',
      [sent.id, channelId, p.id, p.round])
  }

  // Several saves in a row are one line. An approval on the site is said by its card, if it had one.
  const { rows: owed } = await db.query(
    `select array_agg(l.id::text) as ids, l.decision, p.title, p.slug,
            coalesce(a.name, n.display_name, 'the owner') as by,
            exists (select 1 from public.news_review_cards c where c.post_id = l.post_id and c.round = l.round) as carded
       from public.news_review_log l
       join public.news_posts p on p.id = l.post_id
       left join public.news_approvers a on a.user_id = l.decided_by
       left join public.news_authors n on n.user_id = l.decided_by
      where l.posted_at is null
      group by l.post_id, l.round, l.decision, p.title, p.slug, a.name, n.display_name
      order by min(l.id)`)
  let said = 0
  for (const o of owed) {
    if (!(o.decision === 'approved' && o.carded)) {
      const what = o.decision === 'edited' ? 'Edited after publishing' : o.decision === 'override' ? 'Published without approval' : 'Approved on the site'
      console.log(`📰 ${what}: ${o.title}`)
      said++
      if (!dryRun) {
        await bot(`/channels/${channelId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ content: `${what} by ${o.by}: **${o.title}**\n<${storyUrl(o.slug)}>`, allowed_mentions: { parse: [] } }),
        })
      }
    }
    if (!dryRun) await db.query('update public.news_review_log set posted_at = now() where id = any($1::bigint[])', [o.ids])
  }
  return `cards: ${dryRun ? 'would post' : 'posted'} ${waiting.length}, close ${over.length}, say ${said}`
}
