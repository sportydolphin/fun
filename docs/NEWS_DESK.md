# WPBL NOW: the news desk

Planned Dec 5, 2026. Phase 1's tester preview built Dec 6, 2026 (see [Built](#built)). A news section run with two outside partners (the
fan-awards collaborator and a writer with baseball-media experience), plus a third person making
YouTube videos. It replaces Home's transactions card and grows into its own page.

## Decided

| Decision | Answer (Dec 5, 2026) |
|---|---|
| Name | **WPBL NOW**, by sportydolphin. The owner is in contact with the league, which will say if anything is out of bounds |
| Content | Facts only: what the league, a team or a player published, or a named person said on the record. No rumors. The writers are trusted to hold this |
| Audience at first | Testers and the owner only, marked as a preview on every surface. See [Tester preview](#tester-preview) |
| Tags | Players, teams, games, moves and topics, so a story links to profiles and stories sort and filter. See [Tags](#tags) |

## Built

Phase 1, Dec 6, 2026, on the `wpbl-now` branch. Both migrations are applied to production; the
tables are empty and readable only inside the preview.

- **Database**: the tables, the preview read gate, the writer functions and the `writer` role, as
  in [Tables](#tables-through-npm-run-migrate). `wpbl_merge_players` repoints news tags.
- **`/wpbl/news`**: the feed (stories and roster moves merged by date), filters for kind, team,
  topic and player kept in the address, and a story at `?story=<slug>`: byline, body,
  the transactions it is about, and its tags as links.
- **`/wpbl/news/desk`**: byline setup, the posts (the review queue first), and the
  editor: headline, dek, body with `@` mentions and a preview, the tag bar (topics, teams, players,
  the transaction a story is the writeup of), save, send for review, delete (unpublished only).
  Approve, Send back and Take down are on a post's own page.
- **Home**: testers see a WPBL NOW card in the transactions card's place, same rows and height.
- **Preview marks**: a "Testers only" chip on the card and a banner on every page; noindex, out of
  the sitemap and the More menu, no changelog entry.

Dec 16, 2026, after the Dec 15 audit
(`20261216054125_news_sources_draft_pool_tags_and_review_alerts.sql`):

- **Draft pool players can be tagged.** The 2027 pool's additions (`wpbl_draft_pool_additions`)
  were offered by the `@` picker and then refused on save. When one reaches the feed, whoever joins
  the two rows repoints `news_post_tags` as well.
- **A mention follows its tag.** When a merge or the draft pool's join moves a tag to another player row,
  a trigger rewrites the id in the story's text (20270101010000), or its next save is refused.
- **Sources.** A story carries the links it rests on, optional, drawn as "Sources" under the body.
  A roster move's `source_url` is its source: the league's or a team's Instagram post when the move
  was announced there, nothing when it was not. A move's day links to it in the feed, and a story
  about the move lists it under Sources without the writer retyping it.
- **The owner hears about the review queue**, by push and in the bell, through the photo
  submissions job.
- **A story's address is fixed from its first publish**, through an unpublish and an edit.

Dec 20, 2026, editing where writers read (no schema change):

- **Filters are two menus on one line**, Type (All, Stories, Videos, Transactions, then the topics)
  and Team, on every width. A player filter from a link sits beside them to clear.
- **The desk is "Drafts"**, reached by a Drafts link and a New button on the feed. The editor's dek
  is labeled Subtitle.
- **Edit in place.** A story's Edit opens the editor on the story; a roster move's Edit opens a panel
  that lists what is attached, adds a YouTube video or Short, attaches a story or starts one with the
  move attached (`/wpbl/news/desk?attach=<key>`). Only what the database will accept is drawn
  (`canChangePost` in `news/attach.ts`).
- **Videos are `video` posts.** `cover_url` holds the YouTube link, kept as the id only
  (`news/youtube.ts`); the third partner's channel is not in `wpbl_videos`, so the `video` tag kind is
  not used for them. The owner's go out at once, a writer's to review. Deleting one from a move
  unpublishes and deletes it.
- **The transaction picker** is a searchable list of every move with team badges, attached ones first.
- **Draft pool additions are transactions in the feed**, one row per announcement day
  (`poolDays` in `news/feed.ts`). Nothing attaches to them yet.
- **Unsaved work is stashed on the device** (`news/draftStore.ts`), offered back on the next open, with
  a leave warning while there are changes.

Dec 20, 2026, reactions (`20261220150000_news_reactions.sql`):

- **A published story takes reactions**: 👍 ❤️ 🔥 👏, one tap to add, a second to take back, a count
  on each. Signed in only; a signed-out tap opens sign-in. The kinds are a check on
  `news_reactions.kind` and the list in `news/reactionTally.ts`, kept in step.
- **Nobody reads who reacted.** The table has no read policy; `news_reaction_counts` returns counts
  and the caller's own, only for published posts the caller may read. **Launch must open both
  functions** with the read policies, or reactions stay tester-only.

- **A story can carry a video** in the same `cover_url` a video post uses: drawn at the top of the
  story, under its link on a roster move it is attached to, and under Videos in the feed's Type menu.

- **Each piece of news is listed once** (Dec 20, 2026). A story attached to a move carries it as a
  line in its row ("Nov 21 · Denae Benites, Re-signed") and the move's own row leaves the list;
  under Type → Transactions every move keeps its day, its stories as links. Home's card does the same.
- **One editor.** No Story/Video switch: a post has an optional video, and its kind follows from what
  it holds (a video and no text is a `video` post, as a move's "Add a video" makes).
- **Rows match.** A story's row has the day column a move's has, and a video is a thumbnail beside
  the text that opens the story; the player is on the story's page only.
- **One set of controls.** New, Edit on a row and Edit on a story are the same pill (`pillSx`); a
  row's Edit sits under its thumbnail, and on a phone a wide video goes under the text, so the
  headline keeps the row's width. A headline keeps the
  writer's casing (the page frame title-cases page names, not headlines). Home's card says what a
  story is about ("Video · Denae Benites, Re-signed") rather than its byline.
- **A story's page** (`news/StoryView.tsx`, Dec 21, 2026): headline, dek and byline, then the text with
  a side column. A Short takes the side column; otherwise the player card does (`StoryPlayers.tsx`),
  and a story about neither is one narrower column. The card is who the story is about (`subjects.ts`): the players and
  picks in its moves, or, with no move, the players it tags, five before "Show all". Tagged players
  not on the card are tags at the foot. One player gets a portrait, the move and the line of the season the
  story was written in; several get a row each. Then sources on one line, team and topic tags,
  reactions, and three more stories, the most related first. The tab carries the headline.
- **Local preview.** The dev gear's "WPBL NOW sample feed" opens the pages signed out, with sample
  stories on real moves and videos (`src/wpbl/dev/devNews.ts`).

- **Public pages, hidden until launch** (Dec 26, 2026, `20261226200000_news_public_switch.sql`).
  - **The switch** is `news_settings.is_public`, read by `news_can_read()`, so posts, reactions and
    comments open and close together. Nothing in the app sets it. Turning it on is part of pull
    request 3, which also opens the client gate (`news/access.ts`) and drops the noindex.
  - **Addresses.** A published story is `/wpbl/news/<slug>`; a draft or one in review stays on
    `?story=`, because the edge reads as the public and 404s what the public cannot read. The page
    moves the address as the status changes, and the edge redirects an old `?story=` link to a public
    story. While hidden, the edge cannot tell a real slug from a typo, so it serves every one noindexed.
  - **At the edge** (`src/wpbl/newsEdge.ts`, `functions/wpbl/index.ts`): the share card, the text and
    `NewsArticle` or `VideoObject` JSON-LD; `/wpbl/news/feed.xml` (30 newest, summaries, no moves) and
    `/wpbl/news/sitemap.xml`, both 404 while hidden. The image is the video's poster, else the card of
    the one player tagged, else the site's cover.
  - **News on player and team pages** (`news/NewsAbout.tsx`): the three newest posts tagged with them.
  - **A failed read** says so and offers Try again, on the feed and on a story.

Not built yet: the private Discord channel for published stories, and author pages.

### Onboarding a writer

1. They sign in to the site once.
2. On `/admin` → Users, give them **WPBL NOW**. Open their row to set a Discord user ID, if they will
   approve in Discord.
3. They open `/wpbl/news/desk`, save a byline, and write.

## Still open

| Decision | Recommendation |
|---|---|
| Comments | On-site, before launch. See [Comments](#comments) |
| Own domain later | No: keep it at `/wpbl/news` for good. See [URL](#url) |
| Partner terms | A one-page contributor agreement before the first public post. See [Partners](#partners) |

## Volume

MLB Trade Rumors works because 30 teams with 40-man rosters make moves every day. The WPBL has 4
teams of 20. Every roster move on record (`wpbl_roster_moves`): 39, all between Nov 10 and Nov 21,
2026 (37 re-signings, 2 trade rows), and none since. The calendar ahead is bursty:

- Dec 15: draft applications close.
- Jan 22: applicants hear on eligibility.
- Late Feb to early Mar: combine, then a 10-round draft (40 picks in one day).
- After the draft: free agency.
- In season: injuries, call-ups and releases, if the league publishes them.

So transactions are the backbone (automated, always there) and writing fills the quiet weeks: draft
prospects the league has named, combine coverage, team previews, player features, international
games (the World Cup data is already here), and game notes in season. MLBTR's format (a short
factual lead, then context) fits; a transactions-only scope would leave the page silent most weeks.

## What already exists

Most of the feed half is built. The desk reads it rather than rebuilding it.

| Piece | Where | What it does today |
|---|---|---|
| Roster moves | `wpbl_roster_moves`, `/admin` → Rosters | Re-signings, trades (with picks), drafted, signed, released, each with a `source_url` |
| Instagram watch | `scripts/watch-wpbl-instagram.mjs` | Reads the league's and 4 teams' accounts every 15 min (Meta Business Discovery), auto-records re-signings and league award winners, sends trades to Discord for /admin |
| News watch | `scripts/watch-wpbl-news.mjs` | League WordPress (including its `transactions` type), player status changes, calendar, YouTube, Google News |
| Push | `notify_wpbl_resigns` preference | Already pushes re-signings and trades |
| YouTube sync | `scripts/sync-wpbl-youtube.mjs` | Takes a list of channels (`CHANNELS`); the video partner's channel is one line |
| Discord webhooks | many | Posting a story to a channel is the same pattern |
| Roles | `user_roles` (`collaborator`, `tester`, `writer`), `user_has_role()`, `useIsTester()` | `writer` is the WPBL NOW role |
| Reports and blocks | `wpbl_photo_reports`, `wpbl_photo_tag_blocks` | The pattern comments will copy |
| Reading | `/wpbl/reading`, `wpbl_articles` | Outside writers, linked out, never hosted. Stays separate: Reading is their work, NOW is ours |

Limits on the feeds:

- **Business Discovery reads professional (business or creator) accounts only.** Players' personal
  accounts cannot be read by any permitted API, and scraping them breaks Meta's terms. Players with
  professional accounts can be added to the watch one by one; the rest come from the league's and
  teams' posts, or the writers.
- **`META_ACCESS_TOKEN` data access lapses 90 days after approval.** The job warns a week ahead.
  With a news desk on it, that renewal needs to be on someone's calendar.
- Only re-signings are auto-detected today. Detectors that **queue** drafted, signed and released
  moves for one-tap confirmation (never auto-publish) are phase 2.

## How it fits together

**The transaction is the atom; a story is optional.** Every row in `wpbl_roster_moves` is already a
news item. A writer attaches a writeup to a move (or a trade's `trade_id`), or writes a story that
stands alone. The feed is the two merged by date. A move with no writeup still shows, so the desk
is never empty during a burst and never waits on a writer.

### Tables (through `npm run migrate`)

- `news_authors`: `user_id`, display name, short bio (third person, so it never reads as the site
  speaking), photo, links.
- `news_posts`: `id`, `slug`, `kind` (`story`, `note`, `video`), `title`, `dek`, `body` (Markdown),
  `cover_url`, `author_id`, `status` (`draft`, `review`, `published`), `published_at`,
  `updated_at`. A fix is an edit; the `correction` note was dropped on Dec 20, 2026.
- `news_post_tags`: the tags (next section).
- `news_topics`: the topic list, owner-managed.
- `news_post_revisions`: append-only copy of every published version, so an edit never erases.
- `news_reactions`: `post_id`, `user_id`, `kind`; one per reader per kind. Counts through a definer
  function (the browser never reads who reacted).
- Later: `news_comments`, `news_comment_reports`, `news_comment_blocks`.

**Write path.** Writers are signed-in users with a new `writer` role (added to the
`user_roles_known` check). They write their own drafts through RLS, the browser path the database
rules already allow, so no fourth write path. Publishing is a definer function that checks
`is_site_owner()` (or a later `editor` role) and revokes from `anon`. The owner is the only
publisher at first.

**Body safety.** Markdown rendered with no raw HTML, links checked, images only from our R2 bucket
(the fan-upload pipeline already stores there). A writer's text is user content even when the
writer is trusted, and the page shares an origin with sign-in.

## Tags

Two jobs: every name in a story is a link to that profile, and every story can be found by who and
what it is about.

### Kinds

| Tag | Points at | Links to | Filter |
|---|---|---|---|
| Player | `wpbl_players.id` | the player's page | `/wpbl/news?player=` and a News row on the player page |
| Team | team id | the team's page | `?team=` and a News row on the team page |
| Game | `wpbl_games.id` | Game Center | a News row on the game |
| Move | `wpbl_roster_moves.id` or `trade_id` | the move as the feed draws it | the move shows its writeup |
| Video | `wpbl_videos.id` | the video | Watch shows the story |
| Topic | `news_topics.slug` | `/wpbl/news?topic=` | the page's topic chips |

Topics are a short fixed list the owner keeps, not free text, so they stay useful as filters:
Transactions, Draft, Combine, Free agency, Trades, Injuries, Previews, Features, International,
Video. A writer picks from it; a new topic is a row the owner adds. Free-text tags drift into
"draft", "Draft", "2027 draft" and stop filtering anything.

`news_post_tags` is one row per tag: `post_id`, `kind`, and one target column per kind, with a
check that exactly the right one is set (the same shape `wpbl_roster_moves` uses for a pick).

### Inline mentions

In the editor, typing `@` opens a player and team picker (search's name parsers already resolve
nicknames and surnames). The pick is stored in the Markdown as a token, e.g.
`@[Name](player:<id>)`, and drawn as a real `<a href>` through `linkTo()`. Saving a draft derives
the tags from the tokens, so every name mentioned is a tag without extra work, and the writer adds
anything not named in the text (a topic, the game) from a tag bar beside the editor. The stored
name is only the fallback text: the link draws the player's current name, so a name corrected on
the site corrects every story.

### Traps the tags must respect

These are already in `src/wpbl/CLAUDE.md`; each has cost a debugging session.

- **A player's feed id is not the player.** Tags point at `wpbl_players.id`, never a feed id.
- **Players get merged.** `wpbl_merge_players` repoints every table that names a player; it must
  repoint `news_post_tags` too (and drop a duplicate first, as it does for photo tags), or a merge
  orphans the tag and the story drops off the player's page.
- **A player's team is a fact about a date.** Tagging a player never implies a team. The editor
  suggests the team the player was on at `published_at` (from the rosters and moves), and the
  writer confirms it.
- **Paging.** A player's or team's news list uses `.range()` with an `.order()`
  (`fetchAllPaged`), since PostgREST stops at 1000 rows without a word.

### Sorting and filtering

`/wpbl/news` filters by team, player and topic, combinable, kept in the URL so a filtered view can
be shared. Newest first by default. Player, team and game pages each get a News row (the newest few,
then a link to the filtered feed). Later: "most reactions this week", and search answering "news
about <player>" from the same tags.

## The role

One role since Dec 26, 2026 (`20261226010000_news_one_role.sql`), shown as **WPBL NOW** in `/admin` and
stored as `writer`. It can be split later. Taking it away ends everything below, in Discord too.

- **Everyone with it**: reads the preview, writes, approves or sends back anyone else's post, edits any
  post in review or live, attaches one to a transaction, and takes any live post down.
- **Never**: approving your own post, or seeing someone else's draft before it is sent.
- **The owner only**: giving the role, "Publish without approval", deleting other people's posts, topics,
  and transactions in `/admin`.
- **Two people on one post**: a save or an approval names the version it was made from (`p_seen`,
  `updated_at`) and is refused if the post has changed since. A take-down is never refused for that.
- **Taking down needs no note**, so it can be done at once. Sending back does.
- `news_approvers` is only which Discord account is whose. Without a row, a person does everything on
  the site.

## Approval

Built Dec 23, 2026 (`20261223210000_news_review_in_discord.sql`). A story or video goes live when
one approver who is not its author approves it in a private Discord channel.

- **Send for review** wakes the photo-submissions job, which posts a card within about a minute: the
  text, the sources, the video, **Approve**, **Send back** and a link to the full preview. The other
  approvers are pinged.
- **Buttons, not reactions.** The bot is an HTTP endpoint, and Discord sends reactions only to a bot
  that holds a connection open. A button also names who tapped and can refuse them privately.
- **Never the author.** `news_discord_decide()` compares the tapper's site account
  (`news_approvers`) with the story's author. Being in the channel approves nothing.
- **One version, one card.** `news_posts.review_round` moves on at every send and every edit in
  review. A card approves only its own round; the old one closes and a new one is posted.
- **Send back** needs a note. The story returns to draft with the note on the desk, and its author is
  pinged.
- **The owner** can publish anyone else's story from the desk, which counts as the approval, and
  their own with "Publish without approval", which the channel is told about. An edit to a live story
  needs no approval and is noted there too.
- Every decision is a row in `news_review_log`, which outlives its story (it keeps the title).

Added Dec 25, 2026 (`20261225210000_news_approval_followups.sql`):

- **The transaction is part of what is approved.** The card says "Attached to: Denae Benites,
  Re-signed, Nov 14", and changing it in review starts a new round. Other tags do not.
- **Attaching a live story**, or taking it off, goes through `news_attach`: the words were approved and
  do not change. The channel is told.
- **Take down** is on every card and line about a live story, for any approver, its author included,
  with a note if there is one. The story returns to draft and needs a new approval. The owner's Unpublish is said in
  the channel too, even when the story is deleted next.
- **"Updated Jan 5"** beside the byline is `news_posts.edited_at`: a change to the words more than ten
  minutes after publishing.
- **Deleting a transaction in `/admin`** names the stories on it first. Entered again, it has a new id;
  its Edit panel offers those stories and videos to attach, which clears the dead tag.

Setup, in this order (the job fails loudly if approvers exist and it cannot post):

1. A private channel, with the bot allowed View Channel, Send Messages and Embed Links.
2. Repo **variable** `DISCORD_NEWS_REVIEW_CHANNEL_ID`; repo **secret** `DISCORD_BOT_TOKEN`.
   Both set Dec 24, 2026, for #approvals in the test server.
   `SUPABASE_SERVICE_ROLE_KEY` in Cloudflare Pages, which `/predict` already needs.
3. A row per approver in `news_approvers`: `user_id`, `discord_user_id`, `name`.

## Launch plan

Approved Dec 25, 2026. Three pull requests, public by Jan 22.

1. **Approval behavior**: the Dec 25 list above.
2. **Public pages, still hidden** (built Dec 26): `/wpbl/news/<slug>` with a real 404 and the old `?story=` links
   redirected, share cards, `NewsArticle` JSON-LD, sitemap, RSS, News rows on player and team pages,
   and a failed read that says so rather than "not found".
3. **Launch**: `news_settings.is_public` on, the client gate open, drafts still private; preview labels
   and noindex off, the news sitemap in `robots.txt`, an RSS link in the page; each story announced once, ten minutes after it goes live, in the public
   Discord (with a thread) and on Bluesky, both deleted by a takedown; push for stories only, as a
   setting that starts off; changelog.

Changed Dec 26: one role ([The role](#the-role)) before pull request 2, and on-site comments before
launch rather than after.

Decided with it: any approver may take a story down; no author pages, email digest or stories on draft pool additions at launch.

Needed from the owner first: a look at what is already published (launch makes it public), a real
name on the "Test" byline, signed contributor agreements, and the public Discord channel.

## Tester preview

Testers and the owner see it; nobody else knows it exists. The client gate only hides UI, so the
real gate is in the database.

- **Database (the real gate).** While in preview, `news_posts`, `news_post_tags` and
  `news_reactions` are readable only when `user_has_role('tester')`, `user_has_role('writer')` or
  `is_site_owner()`. The anon key ships in the bundle, so a client-only gate would leave every
  story readable by anyone with dev tools. Launch is one migration that changes the read policy to
  `status = 'published'`.
- **Not on the edge cache list.** Who can read these rows depends on who is asking, which is the one
  thing that list forbids (`functions/CLAUDE.md`).
- **Client.** `useIsTester()` or `useIsAdmin()`, called as two statements and OR'd, as
  `AwardsWinnersExport.tsx` does. Everyone else sees today's Home (the transactions card) and
  `/wpbl/news` answers as not found.
- **Clearly marked.** A "Testers only" chip on the Home card's title and a banner at the top of
  every NOW page: "Preview. Testers only, not public yet." Testers should never wonder whether a
  story is live.
- **Off for the public.** Noindex, no sitemap entry, no share card, no changelog entry, and no
  push, Bluesky or public Discord post. Published stories go to a private testers channel in
  Discord, so the writers see the whole loop work.
- **Writers** get both `writer` and `tester`, so they see what they wrote in place.

## Surfaces

- **Home card** (replaces `TransactionsCard` for testers): the newest items, a story's headline and
  a move's line in the same fixed-row layout the card has now, so it is the same height loaded or
  not (the loading state is the loaded card drawn empty, measured with `npm run sweep -- --shift`).
  A move with a writeup gets a marker. The title links to the page.
- **`/wpbl/news`**: the feed, with the filters above.
- **`/wpbl/news/<slug>`**: a story. Byline, date, the move it is about (drawn from the data, not
  typed), body, tags, reactions, "Discuss in Discord", related stories by shared tags.
  `NewsArticle` JSON-LD and a share card through the existing edge rewrite, both switched on at
  launch.
- **`/wpbl/news/author/<id>`**: an author's page.
- **The desk** (`/wpbl/news/desk`, writers and the owner): drafts, the editor with live preview and
  `@` mentions, the tag bar, the queue of moves with no writeup, submit for review. Not inside
  `/admin`, which stays owner-only.
- **RSS** at `/wpbl/news/feed.xml` (`functions/wpbl/index.ts`).

Each route needs the full checklist (two `_redirects` lines, `routes.ts`, `seo.ts`, the sitemap at
launch, the changelog at launch): build it through the `feature` skill.

## Comments

Built Dec 26, 2026 (`20261226120000_news_comments.sql`). A comment on a published story or video
appears at once. An automatic filter does the first pass, and every comment is posted to a private
Discord channel, where anyone with [the role](#the-role) acts on it. Nothing waits for approval.

- **Who.** Anyone who can read the story reads its comments (testers until launch). Signed-in readers
  with a username write them: plain text, 1,000 characters, one level of replies, oldest first.
- **The filter** is `news_comment_problem()`, the only copy: slurs, abuse and links are refused with
  the reason shown under the box. It matches whole words, unlike the username filter. A word is added
  by a migration.
- **Limits.** One comment every 30 seconds and 20 a day (the role is exempt), and not the same words
  twice on a story.
- **In Discord.** The photo-submissions job posts each comment (`scripts/lib/newsCommentCards.mjs`),
  usually within a minute or two, with Remove and Block. Remove becomes Restore; Block becomes Unblock.
  Block stops the account commenting and removes its last 7 days of comments; Unblock restores none of
  them. Nobody with the role can be blocked. The same actions are on the story's page.
- **Reports.** Any reader who may comment can report one. The second report hides it until someone
  taps Keep or Remove. Each report is said in the channel.
- **Off switches.** "Turn off" beside a story's Comments heading, and "Turn off for all posts" on the
  desk. The comments already there stay up.
- **Deleting.** A reader deletes their own at any time, which clears the words here and in Discord. So
  does deleting the account (a trigger, however the account goes). A line marked Deleted stays only
  over a reply.
- **The tables have no read policies.** `news_comments_for()` answers for them and never returns a
  user id. The launch migration opens it with `news_can_read()`.
- **Left out for now:** editing, likes, notices about replies.

Setup: a private channel the bot can post in, its id in the repository variable
`DISCORD_NEWS_COMMENTS_CHANNEL_ID`. Until that is set, comments go to the review channel.

## URL

Recommendation, still open. The site's main search problem is near-zero inbound links
(docs/BACKLINKS.md); a new domain starts at zero and every story's link has to be redirected. If
WPBL NOW takes off, a short domain can redirect *to* `/wpbl/news` instead of replacing it.

## Partners

A one-page contributor agreement before the first public post, in plain words: who owns the text
(the writer keeps copyright and licenses it to the site), byline and credit, the facts-only
standard and that the owner publishes, pay (even if none for now), conflicts (any tie to a player,
agent, team or the league), and what happens to their posts if they stop. A DMCA agent registration
(US Copyright Office) is worth doing before any reader-posted text or images go live.

## Distribution (at launch)

- Push: a "News" preference beside Roster moves.
- Discord: each story to a public news channel, which opens its thread.
- Bluesky: the existing poster, one post per story.
- Google News: Publisher Center once there are a few weeks of regular posts.
- The video partner's channel in `CHANNELS`, so each upload lands in the feed and on Watch.

## Phases

Timed to the league's calendar.

1. **Tester preview, by early January**: tables and RLS, `writer` role, the desk with `@` mentions
   and tags, story pages, `/wpbl/news` with filters, the tester Home card, the private Discord
   channel. Moves show from day one. The writers practice on real moves (the 39 from November).
2. **Public launch, before Jan 22** (eligibility news): the read-policy migration, SEO, share cards,
   RSS, push, public Discord and Bluesky, News rows on player and team pages, changelog.
3. **Before the combine (late Feb)**: move detectors that queue for confirmation, the live draft
   tracker (40 picks in a day), reactions, the video channel, author pages.
4. **In season, if it is working**: a weekly email digest, more writers.

## Telling whether it is working

From `events` and `/admin`: weekly readers of `/wpbl/news`, how many come back the next week, Home
card taps against the old transactions card, push opt-ins for News, reactions per story.
