// The Rosters table: what each team has, what is open, and what the pool holds. One definition for /wpbl/draft (with names) and /wpbl/rosters (counts only).
// Teams are the columns, in draft order, as they are in the picks grid.
import { Box, Typography } from '@mui/material'
import { TYPE_SCALE, TeamBadge, TextGhost, FOCUS_RING, hoverOnly, chromePx } from './ui'
import { wpblPlayerPath } from './routes'
import { linkTo } from '../nav'
import { DRAFT_ORDER_2027, ROSTER_SIZE } from './offseason2027'
import { INNER_BORDER } from '../ui/card'
import { NEED_GROUPS, fewestAt, type NeedGroup, type TeamNeed } from './draftNeeds'
import type { WpblPlayer, WpblTeam } from './types'

/** The names as the rosters stood when this shipped (Dec 22, 2026), drawn as bars while the players
 *  load: how many lines a cell takes depends on its names, and no one height fits every width. A
 *  move after it costs a first paint a line of shift until this is updated. */
const NAMES_SHAPE: Record<string, Record<NeedGroup, string>> = {
  BOS: { P: 'Blunt, Schroder', C: 'Zettlemoyer', IF: 'Bryant, Blunt, Schroder, Zettlemoyer', OF: 'Geldenhuis, Hastings, Paddison' },
  NY: { P: "Kim, Lee, Eccles, O'Sullivan, Saiki", C: 'Benites', IF: "Lahners, Perez, Willan, O'Sullivan, Saiki", OF: 'Yonetani, Eccles' },
  SF: { P: 'Gilder, Whitmore, Albayati', C: 'Gutierrez, Jorge', IF: 'Gianelloni, Leblanc, Leguizamon, Park, Albayati', OF: 'Kaplan, Park, Whitmore, Albayati' },
  LA: { P: 'Meidlinger, Sato, Roche, Shimano, Mackay', C: 'Foxx, Mackay', IF: 'Hondras, Villarreal, Lansdell, Shimano', OF: 'Davis, Lansdell, Roche, Mackay' },
}

export const NEEDS_NOTE: readonly string[] = [
  `Open spots: ${ROSTER_SIZE} less the players kept, drafted and signed.`,
  'A player counts at every position they fill, so the position counts add up to more than the roster.',
  'Pitcher: listed by the league, or 8 or more innings in the 2026 regular season. Other positions: listed, or 4 or more games there. Players from the draft pool: the positions in the league\'s pool list.',
]
/** The draft page's extra line, for the column only it has. */
export const POOL_NOTE = 'Pool: players not yet drafted. A new player with no listed position counts only as a pitcher, with 3 or more national-team innings.'

export function TeamNeeds({ needs, loading, teamById, players, names = false, onOpen, pool, onPool }: {
  needs: readonly TeamNeed[]
  loading: boolean
  teamById: Map<string, WpblTeam>
  players: readonly WpblPlayer[]
  /** The players behind each count, above a phone. */
  names?: boolean
  onOpen: (href: string) => (plain: boolean) => void
  /** Undrafted players at each position, as a last column. A press filters the pool to it. */
  pool?: Readonly<Record<NeedGroup, number>>
  onPool?: (g: NeedGroup) => void
}) {
  const cell = (n: number, note: React.ReactNode, key: string, strong = false, fewest = false) => (
    <Box component="td" key={key} sx={TD}>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: names ? 'row' : 'column' }, alignItems: { xs: 'center', sm: names ? 'baseline' : 'center' }, columnGap: 1 }}>
        <Box component="span" sx={{ ...COUNT, ...(names && { minWidth: { sm: '1.4em' } }), color: loading || n ? 'text.primary' : 'text.secondary', ...(strong && { fontSize: TYPE_SCALE.title }) }}>
          {loading ? <TextGhost>{strong ? '10' : '0'}</TextGhost>
            : fewest ? <Box component="span" sx={FEWEST}>{n}<Box component="span" sx={HIDDEN}> fewest</Box></Box> : n}
        </Box>
        {note}
      </Box>
    </Box>
  )
  // The same number either way: until a pick or a signing lands, everyone on a roster was kept.
  const have = needs.every(t => t.kept === t.roster) ? 'Kept' : 'On roster'
  const row = (label: string, cells: (t: TeamNeed) => React.ReactNode, group?: NeedGroup) => (
    <Box component="tr" key={label}>
      <Box component="th" scope="row" sx={ROW_TH}>{label}</Box>
      {needs.map(cells)}
      {pool && (
        <Box component="td" sx={{ ...TD, textAlign: 'center' }}>
          {group && (loading ? <Box component="span" sx={{ ...COUNT, display: 'block' }}><TextGhost>0</TextGhost></Box> : (
            <Box component="button" type="button" onClick={() => onPool?.(group)} aria-label={`${pool[group]} ${label.toLowerCase()} in the draft pool`} sx={POOL_BUTTON}>{pool[group]}</Box>
          ))}
        </Box>
      )}
    </Box>
  )
  return (
    <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
      <Box component="thead">
        <Box component="tr">
          <Box component="td" sx={{ p: 0, width: { xs: '5.4rem', sm: '6.5rem' } }} />
          {DRAFT_ORDER_2027.map(id => {
            const team = teamById.get(id)
            return (
              <Box component="th" scope="col" key={id} sx={{ ...TD, borderTop: 0, pt: 0 }}>
                <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: names ? 'row' : 'column' }, alignItems: 'center', gap: { xs: 0.25, sm: names ? 0.75 : 0.25 } }}>
                  {team ? <TeamBadge team={team} size={22} /> : <Box sx={{ width: chromePx(22), height: chromePx(22), flexShrink: 0 }} />}
                  <Box component="span" sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>{id}</Box>
                </Box>
              </Box>
            )
          })}
          {pool && <Box component="th" scope="col" sx={{ ...TD, borderTop: 0, pt: 0, width: { xs: '2.6rem', sm: '5rem' }, verticalAlign: { xs: 'bottom', sm: names ? 'middle' : 'bottom' }, textAlign: 'center', fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>Pool</Box>}
        </Box>
      </Box>
      <Box component="tbody">
        {row('Open spots', t => cell(t.open, null, t.teamId, true))}
        {row('Picks', t => cell(t.picks, null, t.teamId, true))}
      </Box>
      <Box component="tbody">
        {/* WHAT A TEAM HAS, SAID IN WORDS: under a heading about needs, "Pitchers 5" read as five
            pitchers wanted. */}
        <Box component="tr">
          <Box component="th" scope="rowgroup" colSpan={needs.length + (pool ? 2 : 1)} sx={{ ...TD, px: 0, pt: 1.5 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1, fontSize: TYPE_SCALE.meta, fontWeight: 700 }}>
              {have} by position
              <Box component="span" aria-hidden sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontWeight: 600, color: 'text.secondary' }}>
                <Box component="span" sx={{ width: '0.8em', height: '0.8em', border: 1, borderColor: INNER_BORDER, borderRadius: 0.5 }} />Fewest
              </Box>
            </Box>
          </Box>
        </Box>
        {NEED_GROUPS.map(({ key, label }) => { const low = fewestAt(needs, key); return row(label, t => cell(t.groups[key].length, names && (
          <Typography component="span" sx={{ ...NOTE, display: { xs: 'none', sm: 'inline' } }}>
            {loading ? <TextGhost>{NAMES_SHAPE[t.teamId]?.[key]}</TextGhost> : t.groups[key].map((p, i) => {
              const href = wpblPlayerPath(p.player, players)
              return (
                <span key={p.key}>
                  {i > 0 && ', '}
                  <Box {...linkTo(href, onOpen(href))} aria-label={p.player.name} sx={NAME}>{p.short}</Box>
                </span>
              )
            })}
          </Typography>
        ), t.teamId, false, low.has(t.teamId)), key) })}
      </Box>
    </Box>
  )
}

const TD = { py: 0.75, px: { xs: 0.25, sm: 1 }, borderTop: 1, borderColor: 'divider', verticalAlign: 'top', textAlign: 'left' } as const
const ROW_TH = { ...TD, px: 0, pr: 0.5, fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary', lineHeight: 1.6 } as const
/** An outline, not a border: it takes no room, so the numbers stay in line and nothing moves on load. */
const FEWEST = { px: '0.35em', mx: '-0.35em', borderRadius: 0.5, outlineStyle: 'solid', outlineWidth: '1px', outlineColor: INNER_BORDER } as const
const HIDDEN = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } as const
const COUNT = { fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.4, fontVariantNumeric: 'tabular-nums', flexShrink: 0 } as const
const POOL_BUTTON = { all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'block', width: 'fit-content', mx: 'auto', my: -0.5, px: 1, py: 0.5, borderRadius: 0.5, ...COUNT, color: 'var(--wpbl-accent-fg)', ...hoverOnly({ textDecoration: 'underline' }), ...FOCUS_RING } as const
const NOTE = { fontSize: TYPE_SCALE.meta, color: 'text.secondary', lineHeight: 1.4, textAlign: { xs: 'center', sm: 'inherit' } } as const
const NAME = { color: 'inherit', textDecoration: 'none', borderRadius: 0.5, whiteSpace: 'nowrap', ...hoverOnly({ textDecoration: 'underline', color: 'text.primary' }), ...FOCUS_RING } as const
