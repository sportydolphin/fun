import { gameVideos, MORE_GROUPS, watchShelves } from '../videoChannels'
import type { WpblVideo, WpblVideoTag } from '../types'

// What plays after this video, with no imports that touch the page so it can be tested alone.

/**
 * The list a video belongs to when nothing chose one, which is any link from outside the Watch page:
 * a share, a search result, a video opened in a new tab. It always holds the video itself, because
 * the caller reads next and previous from its position.
 *
 *   A Short          every Short, newest first.
 *   A game's video   the same kind of video from every game, newest first. Not this game's other
 *                    videos: until Dec 2026 they came right behind it, so autoplay after a game's
 *                    extended highlights ran its short highlights, its condensed game and then its
 *                    two-hour broadcast before reaching another game. The page's "This game" list
 *                    offers them instead.
 *   Anything else    its own group on the shelf (the podcast, the compilations).
 */
export function defaultQueue(video: WpblVideo, videos: readonly WpblVideo[]): string[] {
  const { clips, more } = watchShelves(videos)
  if (video.is_short === true) return clips.map(v => v.video_id)
  if (video.game_id) {
    return videos
      .filter(v => v.is_short !== true && !!v.game_id && v.kind === video.kind)
      .map(v => v.video_id)
  }
  const group = MORE_GROUPS.find(g => g.test(video))
  return group ? more.filter(group.test).map(v => v.video_id) : [video.video_id]
}

/**
 * A whole game, for "Watch this game": its videos, shortest first, then its clips in the order the
 * plays happened. A clip placed in the game but not an at-bat follows those, by upload.
 */
export function gameQueue(gameId: string, videos: readonly WpblVideo[], tags: ReadonlyMap<string, WpblVideoTag>): string[] {
  const clips = videos
    .filter(v => v.is_short === true && tags.get(v.video_id)?.game_id === gameId)
    .sort((a, b) => (tags.get(a.video_id)?.play_sequence ?? Infinity) - (tags.get(b.video_id)?.play_sequence ?? Infinity)
      || a.published_at.localeCompare(b.published_at))
  const long = gameVideos(videos, gameId).filter(v => v.is_short !== true)
  return [...long, ...clips].map(v => v.video_id)
}

/**
 * The queue to play, as videos: the shelf's own list when the reader came from one, so a filtered
 * shelf plays what it shows, otherwise the default. A stored list that no longer holds this video is
 * stale, from an old history entry, and is ignored rather than leaving next and previous dead.
 */
export function resolveQueue(video: WpblVideo, videos: readonly WpblVideo[], stored: unknown): WpblVideo[] {
  const byId = new Map(videos.map(v => [v.video_id, v]))
  const ids = Array.isArray(stored) && stored.includes(video.video_id) ? stored as string[] : defaultQueue(video, videos)
  return ids.map(id => byId.get(id)).filter((v): v is WpblVideo => !!v)
}
