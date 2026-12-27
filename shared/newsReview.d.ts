export const SITE: string
export const DESK_URL: string
export function storyUrl(slug: string): string
export function previewUrl(slug: string): string
export function plainMentions(body: string): string

export interface ReviewPost {
  id: string
  round: number
  slug: string
  kind: string
  title: string
  dek: string | null
  body: string | null
  cover_url: string | null
  sources: { url: string; label: string | null }[] | null
  author: string | null
  moves?: AttachedMove[] | null
}

/** A wpbl_roster_moves row as the card's query returns it. */
export interface AttachedMove {
  id: number; kind: string; name: string | null; round: number | null; trade: string | null; day: string
}

export interface DiscordMessage {
  content: string
  allowed_mentions: { parse: string[]; users?: string[] }
  embeds?: { title: string; url: string; color: number; description?: string; fields: { name: string; value: string; inline?: boolean }[] }[]
  components: { type: number; components: { type: number; style: number; label: string; url?: string; custom_id?: string }[] }[]
}

export function buildReviewCard(post: ReviewPost, approverIds: string[]): DiscordMessage
export function attachedLines(moves: AttachedMove[] | null | undefined): string[]
export function closedCard(text: string, slug: string | null, live?: { id: string; round: number | string } | null): DiscordMessage
export function outcomeText(o: {
  decision?: string | null; by?: string | null; note?: string | null; status?: string | null; exists: boolean
}): string
