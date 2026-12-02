import { describe, it, expect, vi } from 'vitest'
// A plain .mjs cron script with no type declarations, imported rather than reimplemented: the
// stream split below IS the job's one dangerous decision, and a copy living in the test would
// pass happily while the script it mirrors drifted.
import {
  STREAMS, streamOf, buildMessage,
} from '../../scripts/post-wpbl-discord-highlights.mjs'
import { probeIsShort, parseEntries } from '../../scripts/sync-wpbl-youtube.mjs'

describe('parseEntries (the channel RSS feed)', () => {
  const feed = (title: string, thumb = '') => `<?xml version="1.0"?>
    <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
      <entry>
        <yt:videoId>abc123</yt:videoId>
        <title>${title}</title>
        <published>2026-08-09T19:00:00+00:00</published>
        <media:group>${thumb}</media:group>
      </entry>
    </feed>`

  it('reads the id, title, date and thumbnail', () => {
    const [e] = parseEntries(feed('WPBL Highlights: Boston @ New York', '<media:thumbnail url="https://i1.ytimg.com/vi/abc123/hqdefault.jpg" width="480"/>'))
    expect(e).toEqual({
      videoId: 'abc123', title: 'WPBL Highlights: Boston @ New York',
      published: '2026-08-09T19:00:00+00:00', thumbnail: 'https://i1.ytimg.com/vi/abc123/hqdefault.jpg',
    })
  })

  // The regex reader this replaced decoded `&amp;` first, so "&amp;lt;" became a real "<".
  it('decodes each entity once', () => {
    expect(parseEntries(feed('Q&amp;A: 3 &amp;lt; 4 &#x2019;'))[0].title).toBe('Q&A: 3 &lt; 4 ’')
  })

  it('falls back to the poster URL with no thumbnail', () => {
    expect(parseEntries(feed('Clip'))[0].thumbnail).toBe('https://i.ytimg.com/vi/abc123/hqdefault.jpg')
  })
})

// The league publishes game reels and Shorts to one YouTube channel. This job posts the reels;
// the Shorts reach Discord through the league's Instagram instead. The failure that matters is
// not a wrong caption: it is the flood, or the same clip twice.

type V = {
  video_id: string; title: string; published_at: string
  kind: 'highlight' | 'podcast' | 'other'; is_short: boolean | null
  game_id: string | null; away_hint?: string | null; home_hint?: string | null
  game_date_hint?: string | null
}

const video = (over: Partial<V> = {}): V => ({
  video_id: 'abc123XYZ_1', title: 'Denae Benites GRAND SLAM',
  published_at: '2026-08-31T02:00:00Z', kind: 'other', is_short: true,
  game_id: null, ...over,
})

const reel = (over: Partial<V> = {}) => video({
  title: 'WPBL Highlights: Boston Hunters @ San Francisco Firebells | August 28, 2026',
  kind: 'highlight', is_short: false, ...over,
})

const teams = new Map<string, { city: string; name: string }>([
  ['t-bos', { city: 'Boston', name: 'Hunters' }],
  ['t-sf', { city: 'San Francisco', name: 'Firebells' }],
])

describe('streamOf', () => {
  it('reads a reel from what the sync made of its title', () => {
    expect(streamOf(reel())).toBe('reel')
  })

  it('leaves Shorts to Instagram', () => {
    // The league posts each Short to Instagram within a minute, and the Instagram watcher posts
    // that. Both would double every clip in the channel.
    expect(streamOf(video())).toBeNull()
  })

  it('claims neither for an ordinary upload', () => {
    // Full-game replays ("WPBL: New York Heights @ San Francisco Firebells | August 30, 2026")
    // and sit-down features live here, and the channel must never see them.
    expect(streamOf(video({ title: 'Ticara Geldenhuis | Australian Legend', is_short: false }))).toBeNull()
  })

  it('keeps an undetermined probe out of the channel', () => {
    // null means the probe was blocked or ambiguous, never "no". Guessing it in is how a
    // three-hour replay reaches a highlights channel.
    expect(streamOf(video({ is_short: null }))).toBeNull()
  })

  it('posts a game recap uploaded as a Short as a reel', () => {
    expect(streamOf(reel({ is_short: true }))).toBe('reel')
  })

  it('names its streams the way the posts table stores them', () => {
    // The keys are written to wpbl_discord_highlight_posts.stream. Renaming one re-seeds it.
    expect(Object.keys(STREAMS).sort()).toEqual(['reel'])
  })
})

describe('buildMessage', () => {
  it('gives a reel the matchup, the date and exactly one link', () => {
    const game = { game_date: '2026-08-28', away_team_id: 't-bos', home_team_id: 't-sf' }
    const out = buildMessage(reel(), game, teams).content as string
    expect(out).toContain('Boston Hunters @ San Francisco Firebells')
    expect(out).toContain('August 28')
    expect(out.match(/https?:\/\//g)).toHaveLength(1)
  })

  it('sends a reel to the /watch URL', () => {
    const out = buildMessage(reel(), null, teams).content as string
    expect(out).toContain('https://www.youtube.com/watch?v=abc123XYZ_1')
  })

  it('never pings the channel', () => {
    expect(buildMessage(reel(), null, teams).allowed_mentions).toEqual({ parse: [] })
  })

  it('keeps the score out, so the message does not spoil the video', () => {
    const out = buildMessage(reel(), null, teams).content as string
    expect(out).not.toMatch(/\b\d+\s*[-–]\s*\d+\b/)
  })

  it('falls back to the raw title when a reel resolved to no teams', () => {
    const out = buildMessage(reel({ away_hint: null, home_hint: null }), null, new Map()).content as string
    expect(out).toContain('WPBL Highlights: Boston Hunters @ San Francisco Firebells')
  })
})

// ─── The probe that decides what a Short is ─────────────────────────────────

const reply = (status: number, location?: string) => ({
  status,
  headers: { get: (h: string) => (h.toLowerCase() === 'location' ? location ?? null : null) },
})

describe('probeIsShort', () => {
  it('reads a 200 on /shorts/<id> as a Short', async () => {
    expect(await probeIsShort('abc', vi.fn(async () => reply(200)) as never)).toBe(true)
  })

  it('reads a redirect to /watch as an ordinary video', async () => {
    expect(await probeIsShort('abc', vi.fn(async () => reply(303, 'https://www.youtube.com/watch?v=abc')) as never))
      .toBe(false)
  })

  // The rest of this block is one rule with four faces: anything ambiguous stays NULL, never
  // false. YouTube already bot-gates this repo's requests from GitHub's datacenter IPs, which
  // is why the RSS path carries a browser UA and a retry. A probe that read a gate as "not a
  // Short" would permanently and silently exclude a clip from the Discord channel, because the
  // caller never re-probes a value it already has.
  it('leaves a bot-gate 404 undetermined rather than calling it not a Short', async () => {
    expect(await probeIsShort('abc', vi.fn(async () => reply(404)) as never)).toBeNull()
  })

  it('leaves a rate limit undetermined', async () => {
    expect(await probeIsShort('abc', vi.fn(async () => reply(429)) as never)).toBeNull()
  })

  it('leaves a redirect somewhere other than /watch undetermined', async () => {
    // A consent or region interstitial is not an answer about the video.
    expect(await probeIsShort('abc', vi.fn(async () => reply(302, 'https://consent.youtube.com/m')) as never))
      .toBeNull()
  })

  it('leaves a network failure undetermined rather than throwing', async () => {
    // It runs inside the upsert loop, so a throw here would lose the whole sync over one clip.
    expect(await probeIsShort('abc', vi.fn(async () => { throw new Error('ECONNRESET') }) as never)).toBeNull()
  })

  it('does not follow the redirect it needs to read', async () => {
    const f = vi.fn(async () => reply(200))
    await probeIsShort('abc', f as never)
    const [url, init] = f.mock.calls[0] as unknown as [string, { redirect: string; method: string }]
    expect(url).toBe('https://www.youtube.com/shorts/abc')
    expect(init.redirect).toBe('manual')
    // HEAD, because the answer is entirely in the status line and the body is a whole webpage.
    expect(init.method).toBe('HEAD')
  })
})
