// WPBL NOW's approval cards (docs/NEWS_DESK.md, "Approval"), run by notify-photo-submissions.mjs:
// closes cards whose round is over, posts one for each round without one, and says in the channel
// what was published or edited on the site. A tap on a card is the bot's (src/wpbl/discordNewsReview.ts).
//
// EVERY STEP IS MARKED AS IT IS DONE, so a run that dies part way is finished by the next one. A
// card posted whose row then fails to save is posted twice, which is harmless: both carry the same
// round, and the first tap ends it.
import { attachedLines, buildReviewCard, closedCard, outcomeText } from '../../shared/newsReview.js'

// The roster moves a post is tagged to, by the move or by its trade, as attachedLines() takes them.
const MOVES = `(select coalesce(json_agg(json_build_object('id', m.id, 'kind', m.kind, 'name', coalesce(pl.name, m.player_name),
    'round', m.draft_round, 'trade', m.trade_id, 'day', m.announced_on) order by m.announced_on desc, m.id), '[]'::json)
  from public.wpbl_roster_moves m left join public.wpbl_players pl on pl.id = m.player_id
 where exists (select 1 from public.news_post_tags g
                where g.post_id = p.id and (g.move_id = m.id or g.trade_id = m.trade_id)))`

const LINE = {
  edited: 'Edited after publishing', override: 'Published without approval', approved: 'Approved on the site',
  attached: 'Transaction changed', unpublished: 'Unpublished', sent_back: 'Sent back', taken_down: 'Taken down',
}

export async function syncNewsReview({ db, bot, channelId, dryRun = false }) {
  const { rows: approvers } = await db.query(
    `select a.user_id, a.discord_user_id, exists (select 1 from public.user_roles r where r.user_id = a.user_id and r.role = 'writer') as active
       from public.news_approvers a`)
  if (approvers.length === 0) return 'cards: no approvers set'
  if (!dryRun && (!bot || !channelId)) {
    throw new Error('news_approvers has rows but DISCORD_BOT_TOKEN or DISCORD_NEWS_REVIEW_CHANNEL_ID is not set, so no story can be approved')
  }

  const { rows: over } = await db.query(
    `select c.message_id, c.channel_id, c.post_id, c.round, p.id is not null as exists, p.status, p.slug, l.decision, l.note,
            coalesce(a.name, n.display_name, 'the owner') as by
       from public.news_review_cards c
       left join public.news_posts p on p.id = c.post_id
       left join lateral (select * from public.news_review_log l
                           where l.post_id = c.post_id and l.round = c.round and l.decision in ('approved', 'override', 'sent_back')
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
      { method: 'PATCH', body: JSON.stringify(closedCard(text, c.exists ? c.slug : null,
        c.status === 'published' ? { id: c.post_id, round: c.round } : null)) }, { allow404: true })
    await db.query('update public.news_review_cards set closed_at = now() where message_id = $1', [c.message_id])
  }

  // The text and the round come from one read, so a card can never carry an approval for words it
  // does not show.
  const { rows: waiting } = await db.query(
    `select p.id, p.review_round as round, p.slug, p.kind, p.title, p.dek, p.body, p.cover_url, p.sources,
            p.author_id, n.display_name as author, ${MOVES} as moves
       from public.news_posts p left join public.news_authors n on n.user_id = p.author_id
      where p.status = 'review' and not exists (
        select 1 from public.news_review_cards c where c.post_id = p.id and c.round = p.review_round)
      order by p.updated_at`)
  for (const p of waiting) {
    console.log(`📰 Card: ${p.title} (round ${p.round})`)
    if (dryRun) continue
    const card = buildReviewCard(p, approvers.filter(a => a.active && a.user_id !== p.author_id).map(a => a.discord_user_id))
    const sent = await bot(`/channels/${channelId}/messages`, { method: 'POST', body: JSON.stringify(card) })
    await db.query('insert into public.news_review_cards (message_id, channel_id, post_id, round) values ($1, $2, $3, $4)',
      [sent.id, channelId, p.id, p.round])
  }

  // Several saves in a row are one line. An approval on the site is said by its card, if it had one.
  const { rows: owed } = await db.query(
    `select array_agg(l.id::text) as ids, l.decision, l.post_id, l.round, coalesce(p.title, max(l.title)) as title, p.slug, p.status,
            case when l.decision = 'attached' and p.id is not null then ${MOVES} end as moves,
            coalesce(a.name, n.display_name, 'the owner') as by, max(l.note) as note,
            case when l.decision in ('sent_back', 'taken_down') and p.author_id is distinct from l.decided_by then w.discord_user_id end as tell,
            exists (select 1 from public.news_review_cards c where c.post_id = l.post_id and c.round = l.round) as carded
       from public.news_review_log l
       left join public.news_posts p on p.id = l.post_id
       left join public.news_approvers a on a.user_id = l.decided_by
       left join public.news_authors n on n.user_id = l.decided_by
       left join public.news_approvers w on w.user_id = p.author_id
      where l.posted_at is null
      group by l.post_id, l.round, l.decision, l.decided_by, p.id, p.title, p.slug, p.status, p.author_id, a.name, n.display_name, w.discord_user_id
      order by min(l.id)`)
  let said = 0
  for (const o of owed) {
    if (!(o.decision === 'approved' && o.carded)) {
      const what = LINE[o.decision] ?? o.decision
      const attached = o.decision === 'attached' ? `\nAttached to: ${attachedLines(o.moves).join('; ') || 'nothing'}` : ''
      console.log(`📰 ${what}: ${o.title}`)
      said++
      if (!dryRun) {
        await bot(`/channels/${channelId}/messages`, {
          method: 'POST',
          // A story published around the queue has no card, so its line carries Take down. No link
          // for one since deleted.
          body: JSON.stringify({
            ...closedCard(`${o.tell ? `<@${o.tell}> ` : ''}${what} by ${o.by}: **${o.title}**${o.note ? `\n${o.note}` : ''}${attached}`, o.slug,
              o.status === 'published' ? { id: o.post_id, round: o.round } : null),
            // A post sent back or taken down on the site is told to its author, as the bot tells them.
            allowed_mentions: { parse: [], users: o.tell ? [o.tell] : [] },
          }),
        })
      }
    }
    if (!dryRun) await db.query('update public.news_review_log set posted_at = now() where id = any($1::bigint[])', [o.ids])
  }
  return `cards: ${dryRun ? 'would post' : 'posted'} ${waiting.length}, close ${over.length}, say ${said}`
}
