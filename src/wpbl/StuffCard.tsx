import { useState } from 'react'
import { SectionCard, LeaderRow, leaderPlaces, PillGroup } from './ui'
import { InfoDot } from '../ui/InfoDot'
import { pitchTypeLabel } from './trackingReadings'
import { pitchGroupOf, type PitchGroup, type StuffRow } from './derive/stuff'
import type { WpblPlayer } from './types'

// The Tracked board's stuff grade (derive/stuff.ts): each pitcher's expected whiff rate on one
// pitch type, from how the pitch moves. One type at a time, as the velocity table beside it.

const TYPES = ['Fastball', 'Slider', 'Curveball', 'ChangeUp', 'Splitter']
/** A type draws only with this many pitchers past the gate, as the discipline cards do. */
const MIN_ROWS = 5

// One decimal: the grades sit close together (most fastballs 13% to 15%), and whole percents tie half the card.
const pctText = (v: number) => (100 * v).toFixed(1)

export default function StuffCard({ rows, league, players, min, accent, onOpen }: {
  rows: StuffRow[]
  league: Record<PitchGroup, number>
  /** Labeled with the team each played for that season. */
  players: WpblPlayer[]
  /** The fewest pitches of a type to rank: the velocity table's own. */
  min: number
  accent: string
  onOpen: (p: WpblPlayer) => void
}) {
  const byId = new Map(players.map(p => [p.id, p]))
  const ranked = rows.filter(r => r.pitches >= min && byId.has(r.pitcherId))
  const types = TYPES.filter(t => ranked.filter(r => r.type === t).length >= MIN_ROWS)
  const [picked, setPicked] = useState<string | null>(null)
  const type = picked && types.includes(picked) ? picked : types[0]
  if (!type) return null
  const top = ranked.filter(r => r.type === type).slice(0, 10)
  const group = pitchGroupOf(type)
  return (
    <SectionCard bare title="Expected whiff rate by pitch type" titleAdornment={<InfoDot text={[
      "The share of swings the league missed on pitches with the same velocity, spin, break and extension, and off a fastball the same drop in speed from the pitcher's fastball. Location is not part of it. Underneath: the pitcher's actual share of swings missed, and how many pitches of the type were tracked.",
      `${group ? `League: ${pctText(league[group])}% on this pitch group. ` : ''}Minimum ${min} tracked pitches of the type.`,
    ]} />}>
      <PillGroup mb={1} value={type} onChange={setPicked}
        options={types.map(t => ({ value: t, label: pitchTypeLabel(t) }))} />
      {top.map((r, i) => {
        const p = byId.get(r.pitcherId)!
        return (
          <LeaderRow key={r.pitcherId} {...leaderPlaces(top.map(x => pctText(x.xWhiff)))[i]} player={p} name={p.name}
            teamId={p.team_id ?? null} value={pctText(r.xWhiff)} unit="%" accent={accent} onOpen={onOpen}
            sub={`${r.swings ? `Actual ${pctText(r.whiffs / r.swings)}% · ` : ''}${r.pitches} pitches`} />
        )
      })}
    </SectionCard>
  )
}
