// A player's pages elsewhere: which networks, in what order, and how a typed value becomes an
// address. Shared by the player page, /admin → Rosters, the daily sync and the edge's JSON-LD.

export const LINK_NETWORKS = ['instagram', 'x', 'tiktok', 'youtube', 'league', 'bullpen', 'wikipedia'] as const
/** The ones drawn as marks at the top of the player's card; the rest are in its Bio. */
export const SOCIAL_NETWORKS = ['instagram', 'x', 'tiktok', 'youtube'] as const satisfies readonly (typeof LINK_NETWORKS[number])[]
export type LinkNetwork = typeof LINK_NETWORKS[number]
export type WpblPlayerLinks = Partial<Record<LinkNetwork, string>>

export const LINK_LABELS: Record<LinkNetwork, string> = {
  instagram: 'Instagram', x: 'X', tiktok: 'TikTok', youtube: 'YouTube',
  league: 'WPBL', bullpen: 'Bullpen', wikipedia: 'Wikipedia',
}

const HOSTS: Record<LinkNetwork, RegExp> = {
  instagram: /^(?:www\.|m\.)?instagram\.com$/i,
  x: /^(?:www\.|mobile\.)?(?:x|twitter)\.com$/i,
  tiktok: /^(?:www\.|m\.)?tiktok\.com$/i,
  youtube: /^(?:www\.|m\.)?youtube\.com$/i,
  league: /^(?:www\.)?womensprobaseballleague\.com$/i,
  bullpen: /^(?:www\.|aws\.)?baseball-reference\.com$/i,
  wikipedia: /^[a-z-]+\.(?:m\.)?wikipedia\.org$/i,
}

const HANDLES: Partial<Record<LinkNetwork, RegExp>> = {
  instagram: /^[\w.]{1,30}$/, x: /^\w{1,15}$/, tiktok: /^[\w.]{2,24}$/, youtube: /^[\w.-]{3,30}$/,
}

/**
 * The address a typed value means, or null when it names no account: a person's name where a handle
 * goes, or a single video or post. Never a guess, since a wrong handle is somebody else's account.
 */
export function cleanPlayerLink(network: LinkNetwork, raw: string): string | null {
  const text = raw.trim()
  if (!text) return null
  const typed = /^(?:https?:\/\/)?([\w-]+(?:\.[\w-]+)+)\/([^?#]*)/i.exec(text)
  // "first.last/" has no known host, so it is still read as a handle below.
  const address = typed && (HOSTS[network].test(typed[1]) || /^https?:/i.test(text)) ? typed : null
  if (address && !HOSTS[network].test(address[1])) return null
  const parts = (address ? address[2] : text).split('/').filter(Boolean)

  const handleRule = HANDLES[network]
  if (!handleRule) {
    if (!address || parts.length === 0) return null
    if (network === 'league') return parts[0] === 'players' && parts[1] ? `https://www.womensprobaseballleague.com/players/${parts[1]}/` : null
    if (network === 'bullpen') return parts[0] === 'bullpen' && parts[1] ? `https://www.baseball-reference.com/bullpen/${parts[1]}` : null
    return parts[0] === 'wiki' && parts[1] ? `https://${address[1].toLowerCase().replace('.m.', '.')}/wiki/${parts.slice(1).join('/')}` : null
  }
  if (network === 'youtube' && address && parts.length >= 2) {
    if (parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1])) return `https://www.youtube.com/channel/${parts[1]}`
    if ((parts[0] === 'c' || parts[0] === 'user') && handleRule.test(parts[1])) return `https://www.youtube.com/${parts[0]}/${parts[1]}`
  }
  if (parts.length !== 1 || (network === 'youtube' && parts[0] === 'watch')) return null
  const handle = parts[0].replace(/^@/, '')
  if (!handleRule.test(handle)) return null
  switch (network) {
    case 'instagram': return `https://www.instagram.com/${handle}/`
    case 'x': return `https://x.com/${handle}`
    case 'tiktok': return `https://www.tiktok.com/@${handle}`
    default: return `https://www.youtube.com/@${handle}`
  }
}

/** A player's links in the order they are drawn. */
export function playerLinkList(links: WpblPlayerLinks | null | undefined): { network: LinkNetwork; url: string }[] {
  return LINK_NETWORKS.flatMap(network => {
    const url = links?.[network]
    return url?.startsWith('https://') ? [{ network, url }] : []
  })
}

/** What to call the account in a list: the handle, or the end of the address. */
export function playerLinkName(url: string): string {
  const last = url.replace(/\/$/, '').split('/').pop() ?? url
  try { return decodeURIComponent(last) } catch { return last }
}
