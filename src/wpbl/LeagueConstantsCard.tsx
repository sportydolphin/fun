import { Box, Typography } from '@mui/material'
import { SectionCard } from './ui'
import { TYPE_SCALE } from '../ui/card'
import { InfoDot } from '../ui/InfoDot'
import { useEraBasis } from './EraBasisContext'
import { fmtPct, fmtRate } from './stats'
import { fmtRunValue } from './derive/runExpectancy'
import type { LeagueConstants } from './derive/leagueConstants'

// The season's constants, as FanGraphs' "Guts" page publishes its own (Dec 2026). Every wOBA, wRC+,
// FIP and WAR on the section is built from these, and until this card none of them was printed, so a
// reader checking a number had nothing to check it against.
//
// TILES, NOT A TABLE. Six groups of two to nine numbers each have nothing to line up across, and a
// table with that many short rows is a column of labels a phone has to scroll past. Each group is a
// row of label-over-value tiles that wraps to the width it has.
//
// NO BORDERS ON THE TILES. A tile is a label and a number; an outline around each would be twenty-
// odd boxes to hold to 3:1 (src/CLAUDE.md) for no reading gained.

const two = (v: number) => v.toFixed(2)
const POS_LABEL: Record<string, string> = {
  c: 'C', ss: 'SS', '2b': '2B', '3b': '3B', cf: 'CF', lf: 'LF', rf: 'RF', '1b': '1B', dh: 'DH',
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: TYPE_SCALE.meta, color: 'text.secondary', whiteSpace: 'nowrap' }}>{label}</Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.body, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  )
}

function Group({ label, info, children }: { label: string; info?: string | string[]; children: React.ReactNode }) {
  return (
    <Box sx={{ '& + &': { mt: 2, pt: 1.5, borderTop: '1px solid', borderColor: 'divider' } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        {/* Not SectionLabel, which sets every label in capitals: "wOBA" would read "WOBA". */}
        <Typography sx={{ fontSize: TYPE_SCALE.meta, fontWeight: 800 }}>{label}</Typography>
        {info && <InfoDot text={info} />}
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(4.5rem, 1fr))', columnGap: 1.5, rowGap: 1, mt: 0.75 }}>
        {children}
      </Box>
    </Box>
  )
}

export function LeagueConstantsCard({ c, games }: { c: LeagueConstants; games: number }) {
  const { basis, fmtEra } = useEraBasis()
  const w = c.woba
  return (
    <SectionCard title="Constants"
      titleAdornment={<InfoDot text={`The numbers this season's wOBA, wRC+, FIP and WAR are built from, measured on this league's own ${games} regular-season games.`} />}>
      <Group label="wOBA" info={[
        'Each weight is what the event is worth in runs above an out, times the wOBA scale, so that league wOBA equals league OBP.',
        ...(c.tripleMeasured ? [] : ['3B: halfway between 2B and HR until the season has 20 triples to measure.']),
      ]}>
        <Tile label="BB" value={two(w.bb)} />
        <Tile label="HBP" value={two(w.hbp)} />
        <Tile label="1B" value={two(w.single)} />
        <Tile label="2B" value={two(w.double)} />
        <Tile label="3B" value={two(w.triple)} />
        <Tile label="HR" value={two(w.hr)} />
        <Tile label="Scale" value={two(c.wobaScale)} />
        <Tile label="League" value={fmtRate(c.lgWoba)} />
      </Group>
      <Group label="Runs">
        <Tile label="R/G" value={two(c.runsPerGame)} />
        <Tile label="R/PA" value={c.runsPerPa.toFixed(3)} />
        <Tile label="R/Out" value={c.runsPerOut.toFixed(3)} />
        <Tile label="R/W" value={c.runsPerWin.toFixed(1)} />
      </Group>
      <Group label="FIP" info={`FIP = (HR × weight + (BB + HBP) × weight + K × weight) / IP + constant, per ${basis} innings. WAR uses the same with infield flies counted as strikeouts.`}>
        <Tile label="HR" value={(c.fip.hr * basis).toFixed(1)} />
        <Tile label="BB" value={(c.fip.bb * basis).toFixed(1)} />
        <Tile label="K" value={fmtRunValue(c.fip.k * basis, 1)} />
        <Tile label="Constant" value={fmtEra(c.fipConstant)} />
      </Group>
      {c.steal && (
        <Group label="Stealing" info="Runs a stolen base and a caught stealing are worth on average, and the success rate where they cancel out.">
          <Tile label="SB" value={fmtRunValue(c.steal.perSteal, 2)} />
          <Tile label="CS" value={fmtRunValue(c.steal.perCaught, 2)} />
          <Tile label="Break-even" value={fmtPct(c.steal.breakEven)} />
        </Group>
      )}
      <Group label="Replacement" info="The league's wins above replacement, and how they are shared between position players and pitchers.">
        <Tile label="WAR" value={c.replacementWar.toFixed(1)} />
        <Tile label="Position" value={fmtPct(c.positionShare)} />
        <Tile label="Pitching" value={fmtPct(1 - c.positionShare)} />
      </Group>
      <Group label="Positional runs" info="The positional adjustment over a full team season at each position, in runs. The DH's is over one lineup slot's plate appearances.">
        {c.positional.map(p => <Tile key={p.pos} label={POS_LABEL[p.pos]} value={fmtRunValue(p.runs)} />)}
      </Group>
    </SectionCard>
  )
}
