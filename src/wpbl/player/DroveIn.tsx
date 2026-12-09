import { Box, Skeleton } from '@mui/material'
import { SectionHead } from '../cardParts'
import { BLOCK_GAP, bleedSx, thSx, tdSx } from '../../ui/playerCard'
import { NameText } from '../../ui/NameText'
import { rowStripe } from '../../ui/tableRows'
import type { RbiPair } from '../derive/rbiPairs'

/** Rows per list, loaded or not, so the block is the same height before and after the play log
 *  lands (the loading rule in src/CLAUDE.md). Five is the matchup table's preview. */
export const RBI_ROWS = 5

export interface RbiPairsOf {
  droveIn: { name: string; n: number }[]
  drivenInBy: { name: string; n: number }[]
}

/** One player's side of the season's pairs: whom their RBI brought home, and whose RBI brought them
 *  home. A runner the roster cannot name keeps the play log's name. */
export function rbiPairsOf(pairs: RbiPair[], playerId: string, nameOf: (id: string) => string | undefined): RbiPairsOf {
  return {
    droveIn: pairs.filter(p => p.batterId === playerId)
      .map(p => ({ name: (p.runnerId && nameOf(p.runnerId)) || p.runnerName, n: p.n })),
    drivenInBy: pairs.filter(p => p.runnerId === playerId)
      .map(p => ({ name: nameOf(p.batterId) ?? '—', n: p.n }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
  }
}

/**
 * Who a hitter drove in, and who drove them in, under the Splits table. `pairs` is null until the
 * season's play log lands; the block is drawn at its loaded size until then. Not drawn at all for a
 * player with no runs and no RBI, which the box-score totals know before the log does.
 */
export function DroveInTable({ pairs }: { pairs: RbiPairsOf | null }) {
  const loading = pairs == null
  if (!loading && pairs.droveIn.length === 0 && pairs.drivenInBy.length === 0) return null
  const rows = Array.from({ length: RBI_ROWS }, (_, i) => i)
  const cell = (list: { name: string; n: number }[] | undefined, i: number, part: 'name' | 'n') => {
    if (loading) return <Skeleton variant="text" sx={{ display: 'inline-block', width: part === 'name' ? '7em' : '1.2em' }} />
    const e = list?.[i]
    // A no-break space, so a short list's empty rows keep a text row's height.
    if (!e) return ' '
    // The cell's type, not Typography's body1: bare, the names drew at 1rem and regular weight
    // beside every other table's 0.8rem bold, and their rows ran 6px taller.
    return part === 'name' ? <NameText name={e.name} component="span" sx={{ font: 'inherit' }} /> : e.n
  }
  return (
    <Box sx={{ mt: BLOCK_GAP }}>
      <SectionHead title="RBI" />
      <Box sx={{ ...bleedSx(0.85) }}>
        <Box component="table" sx={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
          <Box component="colgroup">
            <Box component="col" />
            <Box component="col" sx={{ width: '3rem' }} />
            <Box component="col" />
            <Box component="col" sx={{ width: '3rem' }} />
          </Box>
          <Box component="thead">
            <Box component="tr">
              <Box component="th" sx={{ ...thSx, textAlign: 'left' }}>Drove in</Box>
              <Box component="th" sx={thSx}>RBI</Box>
              <Box component="th" sx={{ ...thSx, textAlign: 'left', pl: 1.5 }}>Driven in by</Box>
              <Box component="th" sx={thSx}>RBI</Box>
            </Box>
          </Box>
          <Box component="tbody">
            {rows.map(i => (
              <Box component="tr" key={i} sx={rowStripe(i)}>
                <Box component="td" sx={{ ...tdSx, textAlign: 'left', fontWeight: 700, overflow: 'hidden' }}>{cell(pairs?.droveIn, i, 'name')}</Box>
                <Box component="td" sx={tdSx}>{cell(pairs?.droveIn, i, 'n')}</Box>
                <Box component="td" sx={{ ...tdSx, textAlign: 'left', fontWeight: 700, pl: 1.5, overflow: 'hidden' }}>{cell(pairs?.drivenInBy, i, 'name')}</Box>
                <Box component="td" sx={tdSx}>{cell(pairs?.drivenInBy, i, 'n')}</Box>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>
    </Box>
  )
}
