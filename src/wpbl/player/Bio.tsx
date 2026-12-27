import { Box, SvgIcon, Typography } from '@mui/material'
import { Instagram, X, YouTube } from '@mui/icons-material'
import { RoleHeading } from '../../ui/playerCard'
import { ICON_SIZE, TYPE_SCALE } from '../../ui/card'
import { hoverOnly } from '../ui'
import { track, EVENTS } from '../../lib/analytics'
import { LINK_LABELS, playerLinkList, SOCIAL_NETWORKS, type LinkNetwork, type WpblPlayerLinks } from '../playerLinks'

// Who the player is, in two places: the social marks on the band, and the Bio section under the
// stats with everything else. The band says only what places a player at a glance; on a phone it had
// grown to eight lines (Dec 26, 2026), so a new fact about a player goes in Bio, not up there.

const isSocial = (n: LinkNetwork) => (SOCIAL_NETWORKS as readonly LinkNetwork[]).includes(n)

const outside = (network: LinkNetwork, url: string, playerId: string, playerName: string) => ({
  component: 'a' as const, href: url, target: '_blank', rel: 'noopener noreferrer',
  'aria-label': `${playerName}, ${LINK_LABELS[network]}`,
  onClick: () => track(EVENTS.WPBL_PLAYER_LINK_OPEN, { playerId, network }),
})

const mark = { fontSize: ICON_SIZE.md }
const MARKS: Partial<Record<LinkNetwork, React.ReactElement>> = {
  instagram: <Instagram aria-hidden sx={mark} />,
  x: <X aria-hidden sx={mark} />,
  // MUI has no TikTok mark.
  tiktok: (
    <SvgIcon aria-hidden sx={mark}>
      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </SvgIcon>
  ),
  youtube: <YouTube aria-hidden sx={mark} />,
}

interface LinkProps { links: WpblPlayerLinks | null | undefined; playerId: string; playerName: string }

/** The player's social accounts, as marks on the band. */
export function SocialMarks({ links, playerId, playerName }: LinkProps) {
  const list = playerLinkList(links).filter(l => isSocial(l.network))
  if (list.length === 0) return null
  return (
    // Pulled left by the room around the first mark, so the mark itself lines up with the text above.
    <Box sx={{ display: 'flex', gap: 0.75, ml: '-0.2rem', mt: 0.25 }}>
      {list.map(({ network, url }) => (
        <Box key={network} {...outside(network, url, playerId, playerName)} title={LINK_LABELS[network]}
          sx={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 24, minHeight: 24,
            width: '1.6rem', height: '1.6rem', borderRadius: 1, color: '#fff',
            ...hoverOnly({ bgcolor: 'rgba(255,255,255,0.2)' }),
            '&:focus-visible': { outline: '2px solid #fff', outlineOffset: 0 },
          }}>
          {MARKS[network]}
        </Box>
      ))}
    </Box>
  )
}

/** Everything about the player that is not a stat, in label and value pairs. */
export function BioSection({ facts, links, playerId, playerName, first = false }: LinkProps & {
  facts: readonly { label: string; value: string | null | undefined }[]
  first?: boolean
}) {
  const shown = facts.filter(f => f.value)
  const pages = playerLinkList(links).filter(l => !isSocial(l.network))
  if (shown.length + pages.length === 0) return null
  const label = { fontSize: TYPE_SCALE.meta, color: 'text.secondary' }
  return (
    <Box>
      <RoleHeading title="Bio" kind="page" first={first} />
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, columnGap: 2, rowGap: 1.5 }}>
        {shown.map(f => (
          <Box key={f.label} sx={{ minWidth: 0 }}>
            <Typography component="dt" sx={label}>{f.label}</Typography>
            <Typography component="dd" sx={{ m: 0, fontSize: TYPE_SCALE.body, fontWeight: 700 }}>{f.value}</Typography>
          </Box>
        ))}
        {pages.length > 0 && (
          <Box sx={{ minWidth: 0 }}>
            <Typography component="dt" sx={label}>Links</Typography>
            <Box component="dd" sx={{ m: 0, display: 'flex', flexWrap: 'wrap', columnGap: 1.5 }}>
              {pages.map(({ network, url }) => (
                <Box key={network} {...outside(network, url, playerId, playerName)}
                  sx={{ fontSize: TYPE_SCALE.body, fontWeight: 700, color: 'primary.main', lineHeight: '24px' }}>
                  {LINK_LABELS[network]}
                </Box>
              ))}
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}
