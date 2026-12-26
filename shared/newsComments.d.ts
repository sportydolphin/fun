export interface CommentCard {
  id: string
  status: 'visible' | 'held' | 'removed' | 'deleted'
  reports: number
  body: string
  created_at: string
  username: string
  title: string
  slug: string
  reply_to: string | null
  blocked: boolean
  by: string | null
}

export function commentCard(card: CommentCard): { content: string; embeds: unknown[]; components: unknown[]; allowed_mentions: { parse: string[] } }
export function reportLine(card: Pick<CommentCard, 'status' | 'reports'>): string
