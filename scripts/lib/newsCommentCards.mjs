// WPBL NOW comments in Discord (docs/NEWS_DESK.md, "Comments"), run by notify-photo-submissions.mjs:
// posts each new comment to the private channel, and corrects the message of one whose state changed
// since. A tap on a message is the bot's (src/wpbl/discordNewsComments.ts).
//
// ONE COMMENT AT A TIME, MARKED AS IT IS DONE, so a run that dies part way is finished by the next. A
// row is marked only while it is as it was read: one reported mid-run stays due and is read again.
import { commentCard, reportLine } from '../../shared/newsComments.js'

export async function syncNewsComments({ db, bot, channelId, dryRun = false }) {
  const { rows } = await db.query(
    `select id, discord_message_id as message, discord_channel_id as channel, discord_reports as told,
            discord_due_at::text as due, public.news_comment_card(id) as card
       from public.news_comments where discord_due_at is not null order by created_at, id limit 100`)
  if (rows.length === 0) return 'comments: nothing new'
  if (!dryRun && (!bot || !channelId)) {
    throw new Error(`${rows.length} comment(s) waiting but DISCORD_BOT_TOKEN or a channel id is not set, so nobody has been shown them`)
  }
  let posted = 0
  for (const r of rows) {
    // No words in the log: Actions logs on a public repository are public.
    console.log(`💬 ${r.message ? 'Correct' : 'Post'} comment ${r.id} (${r.card.status})`)
    if (dryRun) continue
    let { message, channel } = r
    const body = JSON.stringify(commentCard(r.card))
    if (message) {
      // 404: the message was deleted by hand, so there is nothing left to correct.
      await bot(`/channels/${channel}/messages/${message}`, { method: 'PATCH', body }, { allow404: true })
    } else {
      channel = channelId
      message = (await bot(`/channels/${channel}/messages`, { method: 'POST', body })).id
      posted++
      await db.query('update public.news_comments set discord_message_id = $2, discord_channel_id = $3 where id = $1', [r.id, message, channel])
    }
    if (r.message && r.card.reports > r.told) {
      await bot(`/channels/${channel}/messages`, { method: 'POST', body: JSON.stringify({
        content: reportLine(r.card), allowed_mentions: { parse: [] },
        message_reference: { message_id: message, fail_if_not_exists: false },
      }) })
    }
    await db.query(
      'update public.news_comments set discord_due_at = null, discord_reports = $3 where id = $1 and discord_due_at = $2::timestamptz',
      [r.id, r.due, r.card.reports])
  }
  return `comments: ${dryRun ? 'would post or correct' : `posted ${posted}, corrected`} ${dryRun ? rows.length : rows.length - posted}`
}
