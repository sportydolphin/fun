import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Typography } from '@mui/material'
import { CARD_BORDER, CARD_FILL, TYPE_SCALE, FOCUS_RING, chromePx, useRailPaging, RailArrow, RailScroller, NewTag, SectionCard, CARD_LINK_SX } from './ui'
import { SectionHead } from './cardParts'
import { BLOCK_GAP } from '../ui/playerCard'
import { linkTo } from '../nav'
import { track, trackImpression, EVENTS } from '../lib/analytics'
import {
  fetchWpblVideos, getCachedWpblVideos, fetchWpblVideoTags, getCachedWpblVideoTags,
  fetchWpblSchedule, getCachedWpblSchedule, fetchWpblTeams, getCachedWpblTeams,
  fetchWpblAllPlayers, getCachedWpblAllPlayers,
} from './api'
import { WPBL_WATCH_PAGE, wpblPlayerSlug } from './routes'
import { watchShelves, videoCredit, videoKindName } from './videoChannels'
import { HighlightLightbox, VideoThumb, VideoCreditLine, PLAYABLE_HOVER, videoDateLabel } from './Highlights'
import type { WpblGame, WpblPlayer, WpblTeam, WpblVideo, WpblVideoTag } from './types'
import { useNewSince } from './newSince'

/**
 * The door to /wpbl/watch: the newest clips as a row of posters, and a link to everything.
 *
 * It replaced the season recap's twelve-card highlights rail (Sep 29, 2026), and sits on Home
 * beside the latest-post line, which is the same job for the writing. CLIPS RATHER THAN REELS
 * because they are what the league posts most of and the only thing here that changes week to
 * week; a game's reel is one tap further, on the page, filed under its game.
 *
 * A clip plays IN PLACE, with next and previous over the whole clips shelf, rather than sending
 * the reader to the page first: the card's whole promise is "something to watch", and a detour
 * through a page to keep it would be the four-steps-to-the-fourteenth-post problem Reading was
 * built to fix. Renders nothing until there is a clip.
 */
export function WatchCard({ from, eyebrow = true, placeholder, compact }: {
  /** Which surface drew it, for the WATCH events: 'home' or 'recap'. */
  from: string
  /** Its own "Watch" label. Off where a section heading above it already says so. */
  eyebrow?: boolean
  /** Drawn while the videos are in flight, where the card sits ABOVE other content (the offseason
   *  Home): there, nothing and then a row of posters pushes the page down by the card's height.
   *  Lower down it can keep rendering nothing, since nothing under it is on screen yet. */
  placeholder?: React.ReactNode
  /** The phone's four posters at every width, stretched to its grid cell: the offseason Home
   *  draws it in half a row beside Reading, where six would be stamps. */
  compact?: boolean
}) {
  // Null until the read answers, which is not the same as no videos.
  const [loaded, setLoaded] = useState<WpblVideo[] | null>(() => getCachedWpblVideos())
  useEffect(() => {
    let live = true
    fetchWpblVideos().then(v => { if (live) setLoaded(v) }).catch(() => { if (live) setLoaded([]) /* renders nothing */ })
    return () => { live = false }
  }, [])
  const videos = useMemo(() => loaded ?? [], [loaded])
  const { clips, gameIds } = useMemo(() => watchShelves(videos), [videos])
  // WPBL from Day 1 posts no Shorts (condensed games and compilations, 44 uploads by Oct 12, 2026),
  // so a card built from clips alone never showed one of theirs. Their newest two get a row of
  // their own, credited, rather than being cropped into the 9:16 posters.
  // The newest podcast episode leads that row: the league's own long-form show, posted weekly into
  // the offseason, which the posters (Shorts only) never reach. Two rows on a desktop's wide card,
  // where they sit side by side, and three in the compact one, which stacks them.
  const fanVideos = useMemo(() => {
    const podcast = videos.find(v => v.kind === 'podcast')
    const credited = videos.filter(v => v.is_short !== true && videoCredit(v)).slice(0, 2)
    return (podcast ? [podcast, ...credited] : credited).slice(0, compact ? 3 : 2)
  }, [videos, compact])
  const [fanActive, setFanActive] = useState<WpblVideo | null>(null)
  // Only where the reader can play one: the broadcasts are blocked in the US, and the list here
  // has already had what this reader cannot play taken out (fetchWpblVideos).
  const [active, setActive] = useState<number | null>(null)
  // Reads the Watch page's watermark and never moves it: four posters are not the shelf.
  const stamped = useMemo(() => loaded?.map(v => ({ id: v.video_id, at: v.published_at })) ?? null, [loaded])
  const { isNew, markOpened } = useNewSince('watch', stamped)

  const shown = useRef(false)
  useEffect(() => {
    if (shown.current || clips.length === 0) return
    shown.current = true
    trackImpression(EVENTS.WPBL_WATCH_SHOWN, { count: videos.length, from }, from)
  }, [clips.length, videos.length, from])
  if (loaded === null && placeholder) return <>{placeholder}</>
  if (clips.length === 0) return null

  const all = linkTo(WPBL_WATCH_PAGE, () => track(EVENTS.WPBL_WATCH_OPEN, { from, action: 'page' }))
  const play = (i: number) => {
    track(EVENTS.WPBL_WATCH_OPEN, { from, action: 'play' })
    track(EVENTS.WPBL_HIGHLIGHT_PLAYED, { videoId: clips[i].video_id, kind: 'clip', from })
    markOpened(clips[i].video_id)
    setActive(i)
  }
  // Six posters on a desktop, four on a phone: at 375px six would be a row of stamps.
  const row = clips.slice(0, 6)
  const summary = `${gameIds.length} games, ${clips.length} clips`
  const link = <Box {...all} sx={CARD_LINK_SX}>All videos ›</Box>
  const body = (
    <>
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: 'repeat(4, minmax(0, 1fr))', md: compact ? undefined : 'repeat(6, minmax(0, 1fr))' } }}>
        {row.map((v, i) => (
          <Box
            key={v.video_id}
            onClick={() => play(i)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(i) } }}
            role="button"
            tabIndex={0}
            aria-label={`Play${isNew(v.video_id, v.published_at) ? ' new' : ''} clip: ${v.title}`}
            sx={{
              display: { xs: i < 4 ? 'block' : 'none', md: compact && i >= 4 ? 'none' : 'block' },
              borderRadius: 2, overflow: 'hidden', cursor: 'pointer', position: 'relative',
              ...PLAYABLE_HOVER, ...FOCUS_RING,
            }}
          >
            <VideoThumb video={v} vertical badge={30} />
            <ClipCaption title={v.title} />
            {isNew(v.video_id, v.published_at) && <NewTag />}
          </Box>
        ))}
      </Box>
      {fanVideos.length > 0 && (
        <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: compact ? undefined : 'repeat(2, minmax(0, 1fr))' } }}>
          {fanVideos.map(v => (
            <FanVideoRow key={v.video_id} video={v} isNew={isNew(v.video_id, v.published_at)} onPlay={() => {
              track(EVENTS.WPBL_WATCH_OPEN, { from, action: 'play' })
              track(EVENTS.WPBL_HIGHLIGHT_PLAYED, { videoId: v.video_id, kind: v.kind, from })
              markOpened(v.video_id)
              setFanActive(v)
            }} />
          ))}
        </Box>
      )}
      {eyebrow && (
        <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.disabled', mt: compact ? 'auto' : undefined }}>
          {gameIds.length} games · {clips.length} clips
        </Typography>
      )}
      {active != null && (
        <HighlightLightbox
          video={clips[active]}
          onClose={() => setActive(null)}
          onPrev={active > 0 ? () => setActive(active - 1) : undefined}
          onNext={active < clips.length - 1 ? () => setActive(active + 1) : undefined}
        />
      )}
      {fanActive && <HighlightLightbox video={fanActive} onClose={() => setFanActive(null)} />}
    </>
  )
  // Titled like every other card on Home (SectionCard), which is where the labeled card is drawn.
  // Unlabeled, under a section heading that already says Watch, it keeps a one-line summary
  // header of its own, since a second "Watch" title there would only repeat the heading.
  if (eyebrow) {
    return (
      <SectionCard title="Watch" fill={compact} action={link}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, ...(compact ? { flex: 1 } : null) }}>{body}</Box>
      </SectionCard>
    )
  }
  return (
    <Box sx={{
      border: '1px solid', borderColor: CARD_BORDER, borderRadius: 3, bgcolor: CARD_FILL,
      px: 2, py: 1.5, display: 'flex', flexDirection: 'column', gap: 1,
      ...(compact ? { height: '100%', boxSizing: 'border-box' } : null),
    }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary' }}>{summary}</Typography>
        {link}
      </Box>
      {body}
    </Box>
  )
}

/** One of a credited channel's videos as a line: a small 16:9 poster, the title and the credit.
 *  The credit is on the card, not behind the click, the same rule as the Watch page. The league's
 *  own podcast has no credit to give, so it names what it is and when. */
function FanVideoRow({ video, isNew, onPlay }: { video: WpblVideo; isNew: boolean; onPlay: () => void }) {
  const credit = videoCredit(video)
  const date = new Date(video.published_at)
  const when = Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return (
    <Box
      onClick={onPlay}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlay() } }}
      role="button"
      tabIndex={0}
      aria-label={`Play${isNew ? ' new' : ''} ${videoKindName(video).toLowerCase()}: ${video.title}`}
      sx={{ display: 'flex', gap: 1, alignItems: 'center', minWidth: 0, cursor: 'pointer', borderRadius: 2, ...PLAYABLE_HOVER, ...FOCUS_RING }}
    >
      <Box sx={{ width: chromePx(104), flexShrink: 0, borderRadius: 1.5, overflow: 'hidden', position: 'relative' }}>
        <VideoThumb video={video} badge={24} />
        {isNew && <NewTag />}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{
          fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.25,
          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>{video.title}</Typography>
        {credit
          ? <VideoCreditLine credit={credit} what={videoKindName(video)} />
          : (
            <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.3 }}>
              {[videoKindName(video), when].filter(Boolean).join(' · ')}
            </Typography>
          )}
      </Box>
    </Box>
  )
}

/** A clip's title laid over the foot of its poster, the way the Shorts shelf on YouTube does it:
 *  a clip's title is the clip ("GIANELLONI GRAND SLAM"), so it belongs on the picture. */
export function ClipCaption({ title, lines = 2 }: { title: string; lines?: number }) {
  return (
    <Box sx={{
      position: 'absolute', left: 0, right: 0, bottom: 0, px: 0.75, pb: 0.6, pt: 2.5,
      background: 'linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,0.78))', pointerEvents: 'none',
    }}>
      <Typography sx={{
        // Breaks anywhere: a run with no space in it ("😂🧀") is wider than a 112px tile at Large
        // text, and the caption's hidden overflow cut 4px off it (Nov 30, 2026 sweep).
        color: '#fff', fontSize: TYPE_SCALE.micro, fontWeight: 700, lineHeight: 1.25, overflowWrap: 'anywhere',
        display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        textShadow: '0 1px 2px rgba(0,0,0,0.6)',
      }}>{title}</Typography>
    </Box>
  )
}

// ─── Tagged clips: labels, the row, and its places ───────────────────────────

const ORDINAL = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`
}

/** "Top 3rd", or null for a clip not pinned to an at-bat. */
export function inningLabel(tag: Pick<WpblVideoTag, 'half' | 'inning'> | undefined): string | null {
  if (!tag?.inning || !tag.half) return null
  return `${tag.half === 'bottom' ? 'Bottom' : 'Top'} ${ORDINAL(tag.inning)}`
}

// One formatter for every label: `toLocaleDateString` builds a new one per call, and a strip of
// clips calls this once per clip on every render of the card it sits in.
const CLIP_DATE = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric' })

/**
 * What a clip is from, as one line: "LA @ SF · Sep 16 · Top 3rd". `withGame` off where the game is
 * already on screen (Game Center), leaving the inning alone. Null when there is nothing to say.
 */
export function clipLabel(tag: WpblVideoTag | undefined, gameById: Map<string, WpblGame>,
  teamById: Map<string, WpblTeam>, withGame = true): string | null {
  if (!tag) return null
  const parts: string[] = []
  const game = tag.game_id ? gameById.get(tag.game_id) : undefined
  if (withGame && game) {
    const abbr = (id: string) => teamById.get(id)?.abbr ?? id
    parts.push(`${abbr(game.away_team_id)} @ ${abbr(game.home_team_id)}`)
    parts.push(CLIP_DATE.format(new Date(`${game.game_date}T12:00:00`)))
  }
  const inning = inningLabel(tag)
  if (inning) parts.push(inning)
  return parts.length ? parts.join(' · ') : null
}

/** The label as the lightbox's context line. */
export function ClipContextLine({ text, action }: { text: string | null; action?: React.ReactNode }) {
  if (!text && !action) return null
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
      {text && <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', fontWeight: 600 }}>From {text}</Typography>}
      {action}
    </Box>
  )
}

/**
 * A row of tagged clips, playing in place with next and previous: Game Center's "Clips from this
 * game" and the player page's clips. Renders nothing without a clip, which is most games and
 * most players, so it costs a page nothing to include.
 */
export function ClipStrip({ clips, labelFor, from, title = 'Clips', all, wide }: {
  clips: WpblVideo[]
  /** The line under each poster and in the lightbox, or null. */
  labelFor: (v: WpblVideo) => string | null
  /** For WPBL_HIGHLIGHT_PLAYED: 'game' or 'player'. */
  from: string
  /** The heading, or null for a rail continuing the section above it (a player's videos under
   *  the clips, one "Video" section rather than two). */
  title?: string | null
  /** The whole list, on the Watch page. */
  all?: { href: string; label: string }
  /** Landscape videos (a podcast episode, a compilation): a 16:9 poster with the title under it. */
  wide?: boolean
}) {
  const [active, setActive] = useState<number | null>(null)
  const { scrollRef, canPrev, canNext, syncEdges, page } = useRailPaging(clips.length)
  if (clips.length === 0) return null
  const play = (i: number) => {
    track(EVENTS.WPBL_HIGHLIGHT_PLAYED, { videoId: clips[i].video_id, kind: wide ? clips[i].kind : 'clip', from })
    setActive(i)
  }
  return (
    // A player page's blocks are BLOCK_GAP apart; at 2 the clips and videos sat 5px closer to
    // the log above them than any other block. The game and team pages keep their own rhythm.
    <Box sx={{ mt: title === null ? 1.5 : from === 'player' ? BLOCK_GAP : 2 }}>
      {title !== null && <SectionHead title={title} />}
      <Box sx={{ position: 'relative' }}>
        <RailScroller scrollRef={scrollRef} onScroll={syncEdges}>
          {clips.map((v, i) => {
            const label = labelFor(v)
            return (
              <Box key={v.video_id} sx={{ flexShrink: 0, width: chromePx(wide ? 220 : 112), scrollSnapAlign: 'start' }}>
                <Box
                  onClick={() => play(i)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(i) } }}
                  role="button" tabIndex={0} aria-label={`Play ${wide ? videoKindName(v).toLowerCase() : 'clip'}: ${v.title}`}
                  sx={{ position: 'relative', borderRadius: 2, overflow: 'hidden', cursor: 'pointer', ...PLAYABLE_HOVER, ...FOCUS_RING }}
                >
                  <VideoThumb video={v} vertical={!wide} badge={wide ? 34 : 30} />
                  {!wide && <ClipCaption title={v.title} lines={3} />}
                </Box>
                {wide && (
                  <Typography sx={{
                    mt: 0.5, fontSize: TYPE_SCALE.meta, fontWeight: 700, lineHeight: 1.25,
                    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                  }}>{v.title}</Typography>
                )}
                {label && (
                  <Typography sx={{ mt: 0.4, fontSize: TYPE_SCALE.micro, fontWeight: 700, color: 'text.disabled', lineHeight: 1.3 }}>
                    {label}
                  </Typography>
                )}
              </Box>
            )
          })}
        </RailScroller>
        <RailArrow dir="left" show={canPrev} onClick={() => page(-1)} label={wide ? 'videos' : 'clips'} />
        <RailArrow dir="right" show={canNext} onClick={() => page(1)} label={wide ? 'videos' : 'clips'} />
      </Box>
      {all && <Box {...linkTo(all.href)} sx={{ ...CARD_LINK_SX, display: 'inline-block', mt: 0.5 }}>{all.label}</Box>}
      {active != null && clips[active] && (
        <HighlightLightbox
          video={clips[active]}
          onClose={() => setActive(null)}
          onPrev={active > 0 ? () => setActive(active - 1) : undefined}
          onNext={active < clips.length - 1 ? () => setActive(active + 1) : undefined}
          context={<ClipContextLine text={labelFor(clips[active])} />}
        />
      )}
    </Box>
  )
}

/** Every Short with a tag, and the tags, from the two app-wide caches. `ready` once both reads
 *  have answered, a failure included, so a caller waiting on it can never wait forever. */
export function useClipTags(): { videos: WpblVideo[]; tags: Map<string, WpblVideoTag>; ready: boolean } {
  const [videos, setVideos] = useState<WpblVideo[] | null>(() => getCachedWpblVideos())
  const [tags, setTags] = useState<Map<string, WpblVideoTag> | null>(() => getCachedWpblVideoTags())
  useEffect(() => {
    let live = true
    fetchWpblVideos().then(v => { if (live) setVideos(v) }).catch(() => { if (live) setVideos(v => v ?? []) })
    fetchWpblVideoTags().then(t => { if (live) setTags(t) }).catch(() => { if (live) setTags(t => t ?? new Map()) })
    return () => { live = false }
  }, [])
  return { videos: videos ?? NO_VIDEOS, tags: tags ?? NO_TAGS, ready: videos != null && tags != null }
}
const NO_VIDEOS: WpblVideo[] = []
const NO_TAGS = new Map<string, WpblVideoTag>()

// Any upload a tag says this player is in: a Short, or a podcast episode, compilation or feature
// about them (tagFeature in scripts/wpbl-clip-tags.mjs). A game's own reel is never tagged.
const isPlayerVideo = (v: WpblVideo, tags: Map<string, WpblVideoTag>, playerId: string) =>
  !!tags.get(v.video_id)?.player_ids.includes(playerId)

/** Whether this player has any clips or videos, or null until the reads have answered. For a page
 *  that places them above other content and must know before it draws, or the rows would arrive
 *  late and push everything under them down. */
export function usePlayerHasClips(playerId: string): boolean | null {
  const { videos, tags, ready } = useClipTags()
  return useMemo(() => (ready ? videos.some(v => isPlayerVideo(v, tags, playerId)) : null), [ready, videos, tags, playerId])
}

/** "Podcast · Mar 20": what a landscape video is, under its title. */
const videoLine = (v: WpblVideo) => `${videoKindName(v)} · ${videoDateLabel(v)}`

/**
 * Game Center's clips: every Short pinned to this game, in the order the plays happened. A clip
 * pinned to the game but not an at-bat follows the pinned ones, by upload time.
 */
export function GameClips({ gameId }: { gameId: string }) {
  const { videos, tags } = useClipTags()
  const mine = useMemo(() => videos
    .filter(v => v.is_short === true && tags.get(v.video_id)?.game_id === gameId)
    .sort((a, b) => {
      const sa = tags.get(a.video_id)?.play_sequence ?? Infinity
      const sb = tags.get(b.video_id)?.play_sequence ?? Infinity
      return sa - sb || a.published_at.localeCompare(b.published_at)
    }), [videos, tags, gameId])
  const none = useMemo(() => ({ games: new Map<string, WpblGame>(), teams: new Map<string, WpblTeam>() }), [])
  return <ClipStrip clips={mine} from="game" title="Clips from this game"
    labelFor={v => clipLabel(tags.get(v.video_id), none.games, none.teams, false)} />
}

/** A player's clips, newest first, each labeled with the game it is from where it has one. */
export function PlayerClips({ playerId }: { playerId: string }) {
  const { videos, tags } = useClipTags()
  const [games, setGames] = useState<WpblGame[]>(() => getCachedWpblSchedule() ?? [])
  const [teams, setTeams] = useState<WpblTeam[]>(() => getCachedWpblTeams() ?? [])
  useEffect(() => {
    let live = true
    fetchWpblSchedule().then(g => { if (live) setGames(g) }).catch(() => { /* labels without a game */ })
    fetchWpblTeams().then(t => { if (live) setTeams(t) }).catch(() => { /* labels without a game */ })
    return () => { live = false }
  }, [])
  const gameById = useMemo(() => new Map(games.map(g => [g.id, g])), [games])
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const mine = useMemo(() => videos.filter(v => v.is_short === true && isPlayerVideo(v, tags, playerId)), [videos, tags, playerId])
  // Their episode of the podcast, the compilations of their home runs, the features about them.
  const theirs = useMemo(() => videos.filter(v => v.is_short !== true && isPlayerVideo(v, tags, playerId)), [videos, tags, playerId])
  const [roster, setRoster] = useState<WpblPlayer[]>(() => getCachedWpblAllPlayers() ?? [])
  useEffect(() => {
    let live = true
    fetchWpblAllPlayers().then(r => { if (live) setRoster(r) }).catch(() => { /* no link to the shelf */ })
    return () => { live = false }
  }, [])
  const me = roster.find(p => p.id === playerId)
  const all = me ? { href: `${WPBL_WATCH_PAGE}#players/${wpblPlayerSlug(me, roster)}`, label: 'All videos ›' } : undefined
  // ONE SECTION, "Video", with the Shorts first and the long videos under them. As two sections
  // ("Clips", then "Videos") they were two headings for one kind of thing, and the pair made the
  // tallest block between the stats on the card (Dec 11, 2026).
  return (
    <>
      <ClipStrip clips={mine} from="player" title="Video" labelFor={v => clipLabel(tags.get(v.video_id), gameById, teamById)}
        all={theirs.length === 0 ? all : undefined} />
      <ClipStrip wide clips={theirs} from="player" title={mine.length > 0 ? null : 'Video'} labelFor={videoLine} all={all} />
    </>
  )
}

/**
 * A team's clips and videos, newest first: the Shorts tagged to the team (one of its players, or the
 * team itself), then the features, press conferences and episodes about it. Its games' own reels are
 * on its schedule, a tap away, and are not repeated here.
 */
export function TeamVideos({ teamId }: { teamId: string }) {
  const { videos, tags } = useClipTags()
  const [games, setGames] = useState<WpblGame[]>(() => getCachedWpblSchedule() ?? [])
  const [teams, setTeams] = useState<WpblTeam[]>(() => getCachedWpblTeams() ?? [])
  useEffect(() => {
    let live = true
    fetchWpblSchedule().then(g => { if (live) setGames(g) }).catch(() => { /* labels without a game */ })
    fetchWpblTeams().then(t => { if (live) setTeams(t) }).catch(() => { /* labels without a game */ })
    return () => { live = false }
  }, [])
  const gameById = useMemo(() => new Map(games.map(g => [g.id, g])), [games])
  const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
  const ours = useMemo(() => videos.filter(v => tags.get(v.video_id)?.team_id === teamId), [videos, tags, teamId])
  const clips = useMemo(() => ours.filter(v => v.is_short === true), [ours])
  const wide = useMemo(() => ours.filter(v => v.is_short !== true), [ours])
  return (
    <>
      <ClipStrip clips={clips} from="team" labelFor={v => clipLabel(tags.get(v.video_id), gameById, teamById)} />
      <ClipStrip wide clips={wide} from="team" title="Videos" labelFor={videoLine} />
    </>
  )
}
