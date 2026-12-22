import { Box, Typography, Skeleton } from '@mui/material'
import { InfoDot } from '../ui/InfoDot'
import { SectionCard, TeamBadge, TYPE_SCALE, WPBL_WIN, WPBL_LOSS } from './ui'
import { useEraBasis } from './EraBasisContext'
import { TEAM_SPEC_AXES, formatSpecStat, specRank, type TeamSpecKey, type TeamSpecs } from './derive/teamSpec'
import type { WpblTeam } from './types'

/**
 * The four teams' six traits as a table, on the Teams tab.
 *
 * A TABLE, NOT THE RADAR. Four filled hexagons on one set of rings had no silhouette left to read:
 * the middle turned to mud, the chart took a third of the card's width with 12px labels, and the
 * one thing a reader wants here ("who runs the most?") meant tracing a spoke through four outlines.
 * A row per trait answers it in one glance, and the numbers are the real stats rather than scores.
 * The radar stays on a team's own page, where there is one shape and a silhouette is the point.
 *
 * The shading is the radar's score (50 is the league average, direction applied), so a cell is
 * green for better than average and red for worse however the stat runs: Contact and Glove are
 * lower-is-better and still read green when good. `color-mix` over the section's own win and loss
 * tokens rather than fixed rgba, because those tokens are already tuned per theme; the strongest
 * wash is 30%, which keeps primary ink above 4.5:1 on both.
 */

/** The league average column and the trait column, in rem: both hold text, so both grow with it.
 *  Tight on a phone, where at Large text "13.5%" needs every pixel of a quarter of what is left. */
const TRAIT_W = { xs: '3.75rem', sm: '6.5rem' }
const LEAGUE_W = { xs: '2.5rem', sm: '4.5rem' }
/** One row's height, fixed so the pending table is already the loaded one. */
const ROW_H = '2.6rem'

function wash(score: number): string {
  const off = score - 50
  // Within four points of the mean is the average, and tinting it would invent a difference.
  if (Math.abs(off) < 4) return 'transparent'
  const pct = Math.round(8 + 22 * Math.min(1, Math.abs(off) / 50))
  return `color-mix(in srgb, ${off > 0 ? WPBL_WIN : WPBL_LOSS} ${pct}%, transparent)`
}

export function TeamTraitTable({ specs, teams, games }: {
  /** Null while the lines or plays are still in flight: the table is drawn with gray values. */
  specs: TeamSpecs | null
  /** In standings order, matching the cards above. */
  teams: WpblTeam[]
  /** The fewest games any team has played, known from the schedule before the stats arrive. */
  games: number
}) {
  const { kLabel, scale } = useEraBasis()
  const shown = (key: TeamSpecKey, v: number) => formatSpecStat(key, key === 'arms' ? scale(v) ?? 0 : v)
  const statOf = (key: TeamSpecKey, stat: string) => key === 'arms' ? kLabel : stat

  const head = {
    fontSize: { xs: TYPE_SCALE.caption, sm: TYPE_SCALE.meta }, fontWeight: 700, color: 'text.secondary', py: 0.75, px: 0.5,
    borderBottom: '1px solid', borderColor: 'divider',
  } as const

  return (
    <SectionCard
      title="Team profiles"
      titleAdornment={(
        <InfoDot
          label="What the traits measure"
          text={[
            ...TEAM_SPEC_AXES.map(a => `${a.label}: ${statOf(a.key, a.stat)}${a.better === 'low' ? ', lower is better' : ''}.`),
            'Green is better than the league average, red is worse.',
          ]}
        />
      )}
      action={<Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 600, color: 'text.secondary' }}>{games} G</Typography>}
    >
      <Box sx={{ containerType: 'inline-size' }}>
      <Box component="table" aria-busy={specs == null || undefined} sx={{
        width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed',
      }}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" scope="col" sx={{ ...head, width: TRAIT_W, textAlign: 'left', pl: 0 }}>Trait</Box>
            {teams.map(t => (
              <Box component="th" scope="col" key={t.id} sx={head}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, minWidth: 0 }}>
                  <TeamBadge team={t} size={18} />
                  {/* The card's own width decides, not the screen's: beside Head to head the card is
                      half the page, and a four-column table there had room for "Fireb…". */}
                  <Box component="span" sx={{ '@container (min-width: 36rem)': { display: 'none' } }}>{t.abbr}</Box>
                  <Box component="span" sx={{ display: 'none', '@container (min-width: 36rem)': { display: 'inline' }, whiteSpace: 'nowrap' }}>{t.name}</Box>
                </Box>
              </Box>
            ))}
            <Box component="th" scope="col" sx={{ ...head, width: LEAGUE_W, textAlign: 'right', pr: 0 }}>
              <Box component="abbr" title="League average" sx={{ textDecoration: 'none' }}>Lg</Box>
            </Box>
          </Box>
        </Box>
        <Box component="tbody">
          {TEAM_SPEC_AXES.map((a, i) => {
            const rule = i < TEAM_SPEC_AXES.length - 1 ? { borderBottom: '1px solid', borderColor: 'divider' } : {}
            return (
              <Box component="tr" key={a.key} sx={{ height: ROW_H }}>
                <Box component="th" scope="row" sx={{ textAlign: 'left', pl: 0, pr: 0.5, ...rule }}>
                  <Typography component="span" sx={{ display: 'block', fontSize: TYPE_SCALE.body, fontWeight: 700, lineHeight: 1.2 }}>
                    {a.label}
                  </Typography>
                  <Typography component="span" sx={{ display: 'block', fontSize: TYPE_SCALE.caption, color: 'text.secondary', lineHeight: 1.2 }}>
                    {statOf(a.key, a.stat)}
                  </Typography>
                </Box>
                {teams.map(t => {
                  const row = specs?.byTeam.get(t.id)
                  // Bold for the league's best at it, so a row reads as "who leads" without the
                  // reader comparing four tints.
                  const best = !!specs && !!row && specRank(specs, t.id, a.key) === 1
                  return (
                    <Box component="td" key={t.id} sx={{ px: { xs: '1px', sm: '3px' }, py: '3px', ...rule }}>
                      <Box sx={{
                        borderRadius: 1, py: 0.6, textAlign: 'center',
                        bgcolor: row ? wash(row.score[a.key]) : 'transparent',
                        fontSize: { xs: TYPE_SCALE.meta, sm: TYPE_SCALE.body }, fontWeight: best ? 800 : 600, fontVariantNumeric: 'tabular-nums',
                      }}>
                        {row ? shown(a.key, row.raw[a.key]) : <Skeleton variant="text" sx={{ width: '2.5rem', mx: 'auto', fontSize: 'inherit' }} />}
                      </Box>
                    </Box>
                  )
                })}
                <Box component="td" sx={{
                  textAlign: 'right', pr: 0, color: 'text.secondary',
                  fontSize: TYPE_SCALE.meta, fontWeight: 600, fontVariantNumeric: 'tabular-nums', ...rule,
                }}>
                  {specs ? shown(a.key, specs.league[a.key]) : <Skeleton variant="text" sx={{ width: '2rem', ml: 'auto', fontSize: 'inherit' }} />}
                </Box>
              </Box>
            )
          })}
        </Box>
      </Box>
      </Box>
    </SectionCard>
  )
}
