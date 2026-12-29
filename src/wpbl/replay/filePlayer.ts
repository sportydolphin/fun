import { STATE_ENDED, STATE_PAUSED, STATE_PLAYING, type YtPlayer } from '../watch/youtubeApi'

/** What the replay asks of a video, whoever plays it. */
export type VideoPlayer = Pick<YtPlayer, 'playVideo' | 'pauseVideo' | 'seekTo' | 'setPlaybackRate' | 'getCurrentTime' | 'destroy'>

/** YouTube's number for a player waiting on the network. */
const STATE_BUFFERING = 3

/**
 * A video file behind YouTube's own methods and states, so the replay runs off either.
 *
 * THE FILE'S INDEX COMES FIRST, 10 to 25 MB of it for a game, before a second of it can play or be sought:
 * `onReady` waits for that. `onDragged` is the reader moving the file's own bar, which YouTube never reports.
 */
export function makeFilePlayer(box: HTMLElement, file: string, events: {
  onReady: () => void
  onState: (state: number) => void
  onError: () => void
  onDragged: () => void
}): VideoPlayer {
  const el = document.createElement('video')
  el.controls = true
  el.playsInline = true
  el.preload = 'metadata'
  el.setAttribute('aria-label', 'Broadcast')
  /** Where the replay itself last sent it. */
  let asked: number | null = null
  let gone = false
  const on = (type: string, fn: () => void) => el.addEventListener(type, () => { if (!gone) fn() })
  on('loadedmetadata', events.onReady)
  on('playing', () => events.onState(STATE_PLAYING))
  on('waiting', () => events.onState(STATE_BUFFERING))
  on('pause', () => events.onState(STATE_PAUSED))
  on('ended', () => events.onState(STATE_ENDED))
  on('error', events.onError)
  on('seeked', () => { if (asked == null || Math.abs(el.currentTime - asked) > 0.5) events.onDragged() })
  el.src = file
  box.appendChild(el)
  return {
    // Refused where the browser wants a press nearer than the one that waited for the index: back to paused.
    playVideo: () => { el.play().catch((e: unknown) => { if (!gone && (e as Error)?.name === 'NotAllowedError') events.onState(STATE_PAUSED) }) },
    pauseVideo: () => el.pause(),
    seekTo: seconds => { asked = seconds; el.currentTime = seconds },
    setPlaybackRate: rate => { el.playbackRate = rate },
    getCurrentTime: () => el.currentTime,
    destroy: () => {
      gone = true
      el.pause()
      // Taking the element off the page does not stop the download.
      el.removeAttribute('src')
      el.load()
      el.remove()
    },
  }
}
