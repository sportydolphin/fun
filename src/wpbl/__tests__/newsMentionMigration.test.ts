import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'

// The real migration on the two columns it touches: a tag moved to another player row takes the
// story's own text with it, or the next save of that story is refused.

const OLD = '11111111-1111-4111-8111-111111111111'
const NEW = '22222222-2222-4222-8222-222222222222'
const POST = '33333333-3333-4333-8333-333333333333'

it('a mention follows its tag to the player\'s new row', async () => {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated;
    create table news_posts (id uuid primary key, body text not null);
    create table news_post_tags (post_id uuid, player_id uuid, team_id text);`)
  await db.exec(readFileSync('scripts/migrations/20270101010000_news_mentions_follow_the_player.sql', 'utf8'))
  await db.query('insert into news_posts values ($1, $2)', [POST, `@[A](player:${OLD}) and @[Boston](team:BOS), then @[A](player:${OLD})`])
  await db.query(`insert into news_post_tags values ($1, $2, null), ($1, null, 'BOS')`, [POST, OLD])
  await db.query('update news_post_tags set player_id = $1 where player_id = $2', [NEW, OLD])
  const { rows } = await db.query<{ body: string }>('select body from news_posts')
  expect(rows[0].body).toBe(`@[A](player:${NEW}) and @[Boston](team:BOS), then @[A](player:${NEW})`)
  await db.close()
})
