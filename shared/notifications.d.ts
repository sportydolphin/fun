// Types for shared/notifications.js. Hand-written because the catalog is plain
// ESM .js (so Node can run it directly) and the project doesn't enable allowJs.

/** Transport-agnostic notification content, rendered by the bell and by Web Push. */
export interface NotificationPayload {
  /** Stable identity: dedupe key in the bell, `tag` for Web Push. */
  id:    string
  /** Catalog type that produced this payload (see NOTIFICATION_TYPES). */
  type:  string
  /** Emoji shown in the bell. */
  icon:  string
  title: string
  body:  string
  /** In-app path a click should land on. */
  url:   string
  /** Web Push `tag` when it is not the id: one lock-screen slot for a line whose id moves. */
  tag?:  string
}

export interface NotificationMeta {
  label:      string
  icon:       string
  defaultUrl: string
}

export const NOTIFICATION_TYPES: {
  PICKS_READY:     string
  GAME_START:      string
  MILESTONE:       string
  WPBL_GAME_START: string
  WPBL_RESIGN:     string
  WPBL_DRAFT_START: string
  ADMIN_HEALTH:    string
  WPBL_PHOTOS_WAITING: string
  WPBL_NEWS_REVIEW: string
  WPBL_PHOTO_DECIDED:  string
}

export const NOTIFICATION_META: Record<string, NotificationMeta>

export const DEFAULT_GAME_START_LEAD_MIN: number

export function todayISO(): string

export function buildPicksReady(args: {
  date:      string
  remaining: number
  total:     number
}): NotificationPayload

export function buildGameStart(args: {
  gamePk:         number
  teamName:       string
  matchup:        string
  minutesToStart: number
}): NotificationPayload

export function buildWpblGameStart(args: {
  gameId:         string
  matchup:        string
  minutesToStart: number
}): NotificationPayload

export function buildWpblResign(args: {
  playerId:   string
  playerName: string
  teamName:   string
  season:     number
}): NotificationPayload

export function buildWpblDraftStart(args: { season: number; firstTeam: string }): NotificationPayload

export function buildAdminHealthAlert(args: {
  key:   string
  title: string
  body:  string
}): NotificationPayload

export function buildLeagueNewsAlert(args: {
  key:   string
  title: string
  body:  string
}): NotificationPayload

export function buildMilestoneNear(args: {
  playerId:   number
  playerName: string
  statLabel:  string
  remaining:  number
  target:     number
  kind:       string
}): NotificationPayload

export function buildPhotosWaiting(args: { count: number; newestId: string }): NotificationPayload
export function buildNewsReview(args: { count: number; newestId: string; title?: string | null }): NotificationPayload

export function buildPhotoDecided(args: {
  key:       string
  published: number
  declined:  number
  reason?:   string | null
}): NotificationPayload

export const SAMPLE_BUILDERS: Record<string, () => NotificationPayload>

export function sampleNotifications(): Array<{
  type:    string
  label:   string
  payload: NotificationPayload
}>
