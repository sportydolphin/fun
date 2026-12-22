// YouTube's iframe API, for the two players that use it: the Watch page's (YouTubePlayer.tsx) and the
// replay's broadcast (replay/useBroadcast.ts), which is driven by the clock rather than a queue.

const API_SRC = 'https://www.youtube.com/iframe_api'
const API_TIMEOUT_MS = 8000
export const STATE_ENDED = 0
export const STATE_PLAYING = 1
export const STATE_PAUSED = 2

export interface YtPlayer {
  loadVideoById(args: { videoId: string; startSeconds?: number }): void
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  setPlaybackRate(rate: number): void
  getCurrentTime(): number
  getDuration(): number
  getIframe(): HTMLIFrameElement
  destroy(): void
}
interface YtNamespace {
  Player: new (el: HTMLElement, options: {
    host?: string; videoId: string; width?: string; height?: string
    playerVars?: Record<string, string | number>
    events?: {
      onReady?: () => void
      onStateChange?: (e: { data: number }) => void
      onError?: (e: { data: number }) => void
    }
  }) => YtPlayer
}
declare global {
  interface Window {
    YT?: YtNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

let api: Promise<YtNamespace | null> | null = null

/** The API, once for the page. Null when it cannot load, and that answer stands for the visit: a
 *  second try per video would hold each one behind the same eight seconds. */
export function loadApi(): Promise<YtNamespace | null> {
  if (api) return api
  api = new Promise(resolve => {
    if (window.YT?.Player) { resolve(window.YT); return }
    const timer = setTimeout(() => resolve(null), API_TIMEOUT_MS)
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      clearTimeout(timer)
      resolve(window.YT ?? null)
    }
    const script = document.createElement('script')
    script.src = API_SRC
    script.async = true
    script.onerror = () => { clearTimeout(timer); resolve(null) }
    document.head.appendChild(script)
  })
  return api
}
