import { Box, Typography } from '@mui/material'
import { SectionCard, PlayerPortrait, TeamBadge, ExpandRow, FittedName, tappableIf } from './ui'
import { useWpblPlayerLink } from './LinkContext'
import { fmtRunValue } from './derive/runExpectancy'
import type { TakeSwingLine } from './derive/pitchValue'
import type { WpblPlayer } from './types'
import { typePx } from '../ui/scale'
import { InfoDot } from '../ui/InfoDot'
import { TYPE_SCALE } from '../ui/card'

// ─── Taking and swinging ──────────────────────────────────────────────────────
//
// THE CARD BETWEEN TWO BOARDS, ONE MULTIPLICATION APART. Pitch by pitch says how often a
// hitter offers, misses and takes; the leaderboard beside this says what a season was worth in
// runs. A hitter with the best eye in the league and nothing behind it therefore looks
// ordinary on one board and excellent on the other, and without this no surface puts the two
// in the same unit. Split in runs it is one line: Raine Padgham is +5.7 on the pitches taken
// and −9.3 on the ones swung at.
//
// THE TWO NUMBERS ADD UP TO THE ROW ON THE LEADERBOARD, which is the whole reason to trust
// them, and it survives only because `paDecomposition` reconciles exactly. Do not "improve"
// either column by pricing it off anything but the count table, and do not read the total off
// `runValueLeaders`: two numbers that disagree with the one under them is the failure this
// shape is most exposed to, and nothing would report it.
//
// SORTED BY TAKING, NOT BY THE TOTAL. The total is already the card next to this one, in rank
// order, so repeating it would spend a card on a second copy of a list. What is new here is
// the left column, and sorting by it puts the league's best eye at the top, where the contrast
// with the right column can be seen. The rows arrive already held to the discipline board's
// qualifier, which this sort needs and the leaderboard beside it does not: see the note on
// `mins` in RunValueView.

/** A column of run values, sized so the widest one it can hold does not wrap.
 *
 *  In `rem`, not px: this box exists to reserve room for a string, so it has to grow with the
 *  reader's text setting or "−10.1" comes out on two lines at Large. See CLAUDE.md on the
 *  three kinds of fixed size in this section. */
const VALUE_COL = '3.4rem'

function Row({ row, rank, accent, onOpen }: {
  row: TakeSwingLine; rank: number; accent: string; onOpen: (p: WpblPlayer) => void
}) {
  const playerLink = useWpblPlayerLink()
  const clickable = !!row.player
  // The roster's spelling over the play log's; see the note in RunValueView.
  const name = row.player?.name ?? row.name

  // THE ROW HAS TO ADD UP TO THE LEADERBOARD, so the swing column is printed as the REMAINDER
  // rather than as its own rounding. The two columns are exact and the figures beside them are
  // one decimal: Ashton Lansdell is +7.35 and +4.94, which print as +7.4 and +4.9 and come to
  // 12.3 under a leaderboard reading +12.2. Nothing is wrong with any of those three numbers,
  // but a reader who adds the row has no way to know that, so rounded independently the card
  // whose whole claim is that the split reconciles would be the card proving it does not.
  //
  // The cost is at most half a tenth of a run on one of the two columns, which changes no
  // ordering: the sort runs on `taking`, and that is the column printed straight. Same trade
  // the worked example on this board makes, for the same reason.
  const took = Math.round(row.taking * 10) / 10
  const swung = Math.round(row.total * 10) / 10 - took

  const num = (v: number) => (
    <Typography sx={{
      width: VALUE_COL, textAlign: 'right', flexShrink: 0,
      fontSize: TYPE_SCALE.body, fontWeight: 800, fontVariantNumeric: 'tabular-nums',
      // The sign is printed on every figure, so hue is a second copy of it rather than the
      // only carrier: this reads correctly in greyscale and to anyone who cannot separate the
      // two colors. Same rule as the count grid.
      color: v >= 0 ? accent : 'error.main',
    }}>{fmtRunValue(v, 1)}</Typography>
  )

  return (
    <Box
      {...(clickable ? playerLink(row.player!, onOpen) : {})}
      sx={{
        // Tighter on a phone: at Large text even "R. Padgham", the last stage, ran 11px past the
        // room the two value columns leave (Dec 8, 2026 audit).
        display: 'flex', alignItems: 'center', gap: { xs: 0.75, sm: 1.25 }, px: { xs: 0, sm: 0.5 }, py: 0.85,
        borderTop: rank === 1 ? 'none' : '1px solid', borderColor: 'divider',
        borderRadius: 1, cursor: clickable ? 'pointer' : 'default',
        WebkitTapHighlightColor: 'transparent',
        '@media (hover: hover)': { ...tappableIf(clickable) },
      }}
    >
      {/* Rank and portrait as LeaderRow draws them, so this list lines up with the leaderboards
          above and beside it rather than reading as a different kind of list. */}
      <Box sx={{ width: '1.125rem', textAlign: 'center', fontSize: TYPE_SCALE.body, fontWeight: 800, color: rank <= 3 ? accent : 'text.disabled', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{rank}</Box>
      <PlayerPortrait name={name} teamId={row.teamId} size={32} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, flex: 1 }}>
        {/* MEASURED, not budgeted by length: two value columns leave a phone about 120px for
            the name, and a character budget let "Ashton Lansdell" through to be cut off. */}
        <FittedName name={name} wrapperSx={{ minWidth: 0 }} sx={{ fontSize: TYPE_SCALE.body, fontWeight: 600 }} />
        {row.teamId && <TeamBadge team={{ id: row.teamId, abbr: row.teamId }} size={16} />}
      </Box>
      {num(took)}
      {num(swung)}
    </Box>
  )
}

/** Rows a phone shows before it offers the rest, matching the leaderboard beside it. */
const LIST_CAP = 5

export default function TakeSwingBoard({ rows, side, accent, isNarrow, expanded, onToggle, onOpenPlayer }: {
  rows: TakeSwingLine[]
  side: 'hitting' | 'pitching'
  accent: string
  isNarrow: boolean
  expanded: boolean
  onToggle: () => void
  onOpenPlayer: (p: WpblPlayer) => void
}) {
  if (rows.length === 0) return null
  const top = rows.slice(0, 10)
  const shown = isNarrow && !expanded ? top.slice(0, LIST_CAP) : top
  const pitching = side === 'pitching'

  return (
    <Box sx={{ minWidth: 0 }}>
      <SectionCard title="Taking and swinging"
        titleAdornment={<InfoDot text={[
          'Every pitch is worth what it did to the count: a ball that turns 1-1 into 2-1 is worth the 2-1 value minus the 1-1 value, from Run value by count. The last pitch is worth however the plate appearance ended, minus the count it was thrown in.',
          pitching
            ? 'Took adds up every pitch the batter did not swing at, hit by pitch included, and Swung adds up the rest. The signs are flipped for a pitcher, so bigger is better in both, and the two add up to the season total on Best run value.'
            : 'Took adds up every pitch the hitter did not swing at, hit by pitch included, and Swung adds up the rest. The two add up to the season total on Best run value.',
          'Sorted by Took. Only players with enough pitches to qualify are listed.',
        ]} />}>
        {/* The column heads are the only thing telling these two numbers apart, so they are on
            the row rather than behind the info dot. */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.75, sm: 1.25 }, px: { xs: 0, sm: 0.5 }, pb: 0.4 }}>
          <Box sx={{ flex: 1, minWidth: 0 }} />
          {['TOOK', 'SWUNG'].map(h => (
            <Typography key={h} sx={{
              width: VALUE_COL, textAlign: 'right', flexShrink: 0,
              fontSize: TYPE_SCALE.caption, fontWeight: 800, letterSpacing: typePx(0.6), color: 'text.disabled',
            }}>{h}</Typography>
          ))}
        </Box>

        {shown.map((r, i) => (
          <Row key={r.player?.id ?? r.name} row={r} rank={i + 1} accent={accent} onOpen={onOpenPlayer} />
        ))}

        {isNarrow && top.length > LIST_CAP && (
          <ExpandRow flush expanded={expanded} moreLabel={`Show all ${top.length}`} onToggle={onToggle} />
        )}

      </SectionCard>
    </Box>
  )
}
