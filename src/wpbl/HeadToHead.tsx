import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import { SectionCard, TeamBadge, FOCUS_RING, TAPPABLE, WPBL_WIN, WPBL_LOSS } from './ui'
import { InfoDot } from '../ui/InfoDot'
import { useWpblTeamLink } from './LinkContext'
import { headToHead } from './derive/matchups'
import { wpblSeriesPath } from './routes'
import { linkTo, UNSTYLED_LINK } from '../nav'
import type { WpblTeam, WpblGame, WpblStandingRow } from './types'
import { typePx } from '../ui/scale'
import { TYPE_SCALE } from '../ui/card'

// Washes behind a cell rather than colored text. The record is spelled out in the cell
// already, so the tint is pure reinforcement, which is what lets it be quiet, and what keeps the
// grid readable for anyone who can't separate the two hues.
//
// SCALED BY THE MARGIN, from the section's themed win and loss tokens. A fixed rgba at 15% drew
// 5–0 and 3–2 as the same pink-or-mint block, bright on the light page and muddy on the dark one;
// `color-mix` over `--wpbl-pos` / `--wpbl-neg` takes each theme's own tuned color, and a sweep
// reads stronger than a split. 30% at the most keeps primary ink above 4.5:1 in both themes.
function cellWash(wins: number, losses: number): string {
  const margin = Math.abs(wins - losses) / (wins + losses)
  const pct = Math.round(10 + 20 * margin)
  return `color-mix(in srgb, ${wins > losses ? WPBL_WIN : WPBL_LOSS} ${pct}%, transparent)`
}

/**
 * The four-by-four matchup grid: read a row across and you get how that team has fared
 * against each of the other three.
 *
 * This is the one artifact a four-team league can have and a thirty-team league cannot. Over
 * a 15-game season every team plays every other constantly, so a bare "4–3" hides the shape
 * of a record completely: a team can be unbeaten against two opponents and swept by the
 * third, and that is the thing worth knowing before the next meeting. Sixteen cells is the
 * entire league, and at four columns it fits a phone with no sideways scrolling.
 *
 * Rows are in standings order, matching the cards above, so the eye can carry a team from one
 * to the other. Built from the shared `headToHead` derivation over the `games` already in
 * memory, so no extra read.
 *
 * Deliberately no run differential in the cells. Across the two or three meetings a given
 * pair has had by midseason it is noise, and sixteen cells carrying two numbers each is more
 * ink than a phone can spend on a card whose whole job is to be scanned.
 */
export default function HeadToHead({ rows, games, onSelect, title = 'Head to head' }: {
  /** Teams in the order they should appear, rows and columns alike. Callers pass their own
   *  standings rows so the grid always matches the order of whatever it sits under. */
  rows: WpblStandingRow[]
  games: WpblGame[]
  onSelect: (t: WpblTeam) => void
  title?: string
}) {
  const grid = useMemo(() => headToHead(games), [games])
  const teams = rows.map(r => r.team)
  const teamLink = useWpblTeamLink()

  const head = {
    fontSize: { xs: TYPE_SCALE.caption, sm: TYPE_SCALE.meta }, fontWeight: 700,
    color: 'text.secondary', textAlign: 'center' as const, py: 0.5,
  }
  // One label for a team on both axes. The columns were abbreviations over rows of nicknames, so
  // a reader matched "LA" across the top to "Queens" down the side; now a wide screen spells both
  // out and a phone abbreviates both.
  const label = (t: WpblTeam, size: number) => (
    <>
      <TeamBadge team={t} size={size} />
      <Typography component="span" sx={{
        fontSize: 'inherit', fontWeight: 'inherit', color: 'inherit', letterSpacing: typePx(0.2),
        display: { xs: 'inline', sm: 'none' },
      }}>
        {t.abbr}
      </Typography>
      <Typography component="span" sx={{
        fontSize: 'inherit', fontWeight: 'inherit', color: 'inherit', minWidth: 0,
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        display: { xs: 'none', sm: 'inline' },
      }}>
        {t.name}
      </Typography>
    </>
  )

  return (
    <SectionCard
      title={title}
      // A definition, not a subtitle: "Row vs column" sat under the title as a caption on every
      // visit for the one reader in ten who needs it.
      titleAdornment={<InfoDot label="How to read the grid" text="Each row is that team's record against the team in each column. A cell opens the season series." />}
    >
      {/* FULL WIDTH. It was capped at 780px inside an 898px card to keep the cells near square,
          which left a 98px strip of nothing at the right of the card under a row of team cards
          that fill theirs. With the nicknames across the top the columns carry text of their own,
          so a wider cell is a column with a label, not empty wash, and the padding below keeps
          the rows from turning into a letterbox. */}
      <Box component="table" sx={{
        width: '100%', borderCollapse: 'separate', borderSpacing: '3px', tableLayout: 'fixed',
      }}>
        <Box component="thead">
          <Box component="tr">
            {/* Corner cell. Fixed so the four matchup columns split what's left evenly and
                every cell in the grid is the same width. */}
            <Box component="th" sx={{ width: { xs: 58, sm: 124, md: 150 } }} />
            {teams.map(t => (
              <Box component="th" scope="col" key={t.id} sx={head}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, minWidth: 0 }}>
                  {label(t, 16)}
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
        <Box component="tbody">
          {teams.map(rowTeam => (
            <Box component="tr" key={rowTeam.id}>
              <Box component="th" scope="row" sx={{ p: 0 }}>
                {/* The label is the second way into a team, and the second crawlable one: a
                    reader who has just spotted an 0–3 wants to go and look. */}
                <Box {...teamLink(rowTeam, () => onSelect(rowTeam))} sx={{
                  ...FOCUS_RING,
                  display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', minWidth: 0,
                  borderRadius: 1, py: 0.4, ...TAPPABLE,
                  fontSize: { xs: TYPE_SCALE.caption, sm: TYPE_SCALE.body }, fontWeight: { xs: 800, sm: 700 }, color: 'text.secondary',
                }}>
                  {label(rowTeam, 20)}
                </Box>
              </Box>
              {teams.map(colTeam => {
                // The diagonal: a team has no record against itself, and leaving it blank is
                // what makes the grid read as a matrix rather than as a table with a hole.
                if (colTeam.id === rowTeam.id) {
                  return (
                    <Box component="td" key={colTeam.id} sx={{ textAlign: 'center', color: 'text.disabled', fontSize: TYPE_SCALE.body, py: { xs: 0.75, md: 1.25 } }}>
                      —
                    </Box>
                  )
                }
                const c = grid.get(rowTeam.id, colTeam.id)
                const met = !!c && (c.wins + c.losses) > 0
                const ahead = met && c!.wins > c!.losses
                const behind = met && c!.wins < c!.losses
                return (
                  <Box
                    component="td"
                    key={colTeam.id}
                    sx={{
                      textAlign: 'center', p: 0, borderRadius: 1,
                      bgcolor: ahead || behind ? cellWash(c!.wins, c!.losses) : met ? 'action.hover' : 'transparent',
                    }}
                  >
                    {/* The cell is the way into the pair's season series page, which is what a
                        reader who has just spotted a 0-3 wants next. A real <a href>, so the six
                        series pages have a crawl path from the standings. The padding is the
                        anchor's rather than the cell's, so the whole cell is the target. */}
                    <Box
                      {...linkTo(wpblSeriesPath(rowTeam, colTeam, teams))}
                      aria-label={`${rowTeam.name} vs ${colTeam.name}: the season series`}
                      sx={{ ...UNSTYLED_LINK, display: 'block', py: { xs: 0.75, md: 1.25 }, borderRadius: 1, ...FOCUS_RING, ...TAPPABLE }}
                    >
                      <Typography sx={{
                        fontSize: TYPE_SCALE.body, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                        color: met ? 'text.primary' : 'text.disabled',
                      }}>
                        {/* An unplayed pairing is a dot, not "0–0": the two look identical at a
                            glance and mean opposite things (nobody has won vs they split). */}
                        {met ? `${c!.wins}–${c!.losses}` : '·'}
                      </Typography>
                    </Box>
                  </Box>
                )
              })}
            </Box>
          ))}
        </Box>
      </Box>
    </SectionCard>
  )
}
