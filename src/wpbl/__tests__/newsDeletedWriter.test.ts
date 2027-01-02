import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

// The real migration, on the tables it touches: a writer's account can go, and what they published
// stays with no author, out of reach of anyone who did not write it.

const WRITER = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
const LIVE = '33333333-3333-4333-8333-333333333333', DOWN = '44444444-4444-4444-8444-444444444444', MINE = '55555555-5555-4555-8555-555555555555'
const db = new PGlite()
const as = (id: string, owner = false) => db.exec(`set app.uid = '${id}'; set app.owner = '${owner}'`)
const posts = async () => (await db.query<{ id: string; author_id: string | null }>('select id, author_id from news_posts order by id')).rows

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid')::uuid $$;
    create function is_site_owner() returns boolean language sql as $$ select current_setting('app.owner')::boolean $$;
    create table news_authors (user_id uuid primary key references auth.users (id) on delete cascade);
    create table news_posts (id uuid primary key, status text not null, author_id uuid not null references news_authors (user_id));
    insert into auth.users values ('${WRITER}'), ('${OTHER}');
    insert into news_authors select id from auth.users;
    insert into news_posts values ('${LIVE}', 'published', '${WRITER}'), ('${DOWN}', 'published', '${WRITER}'), ('${MINE}', 'draft', '${OTHER}');`)
})
afterAll(() => db.close())

it('a writer with a published story could not delete their account before', async () => {
  await expect(db.query('delete from auth.users where id = $1', [WRITER])).rejects.toThrow(/news_posts_author_id_fkey/)
})

it('now it goes, and the stories stay without an author', async () => {
  await db.exec(readFileSync('scripts/migrations/20270101020000_news_keep_stories_of_deleted_accounts.sql', 'utf8'))
  await db.query('delete from auth.users where id = $1', [WRITER])
  expect(await posts()).toEqual([{ id: LIVE, author_id: null }, { id: DOWN, author_id: null }, { id: MINE, author_id: OTHER }])
})

it('a story with no author is the owner\'s to delete, and nobody else\'s', async () => {
  await db.query(`update news_posts set status = 'draft' where id = $1`, [DOWN])
  await as(OTHER)
  await expect(db.query('select news_delete_post($1)', [DOWN])).rejects.toThrow(/not allowed/)
  await db.query('select news_delete_post($1)', [MINE])
  await as(OTHER, true)
  await db.query('select news_delete_post($1)', [DOWN])
  await expect(db.query('select news_delete_post($1)', [LIVE])).rejects.toThrow(/unpublish it first/)
  expect((await posts()).map(p => p.id)).toEqual([LIVE])
})
