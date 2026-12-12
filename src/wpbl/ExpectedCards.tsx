import { useState } from 'react'
import { SectionCard, LeaderRow, leaderPlaces, PillGroup } from './ui'
import { InfoDot } from '../ui/InfoDot'
import { fmtRate } from './stats'
import { useUnits } from '../UnitsContext'
import { fmtSpeed, speedUnit } from '../lib/units'
import { xRates, type ExpectedStats, type PricedBall, type XLine } from './derive/expectedStats'
import type { WpblPlayer } from './types'

// The Tracked board's expected-stats cards (derive/expectedStats.ts): who hit the ball well, who
// got more or less than their contact earned, and the single balls furthest from their worth.

/** A rate gap as a box score would print it: "+.087", "−.042" (a minus sign, not a hyphen). */
const fmtGap = (v: number) => `${v >= 0 ? '+' : '−'}${fmtRate(Math.abs(v))}`

const DEFINITION = "Expected wOBA (xwOBA) prices each tracked ball in play by its exit velocity and launch angle, from what the league's balls hit like it came to. Walks, hit batters, strikeouts and balls the radar missed count as they happened."

interface Row { player: WpblPlayer | null; name: string; teamId: string | null; t: XLine; woba: number; xwoba: number }

function rowsOf(m: Map<string, XLine>, scale: number, min: number, byId: Map<string, WpblPlayer>): Row[] {
  const out: Row[] = []
  for (const [id, t] of m) {
    if (t.bip < min) continue
    const r = xRates(t, scale)
    if (r.woba == null || r.xwoba == null) continue
    const p = byId.get(id) ?? null
    out.push({ player: p, name: p?.name ?? '—', teamId: p?.team_id ?? null, t, woba: r.woba, xwoba: r.xwoba })
  }
  return out
}

export default function ExpectedCards({ side, stats, players, min, accent, outcomeOf, onOpen }: {
  side: 'hitting' | 'pitching'
  stats: ExpectedStats
  /** Labeled with the team each played for that season. */
  players: WpblPlayer[]
  /** The fewest tracked balls in play a player needs to rank. */
  min: number
  accent: string
  /** A priced ball's result as a box score names it ("Lineout"). */
  outcomeOf: (b: PricedBall) => string | null
  onOpen: (p: WpblPlayer) => void
}) {
  const { units } = useUnits()
  const [above, setAbove] = useState<'above' | 'below'>('above')
  const byId = new Map(players.map(p => [p.id, p]))
  const rows = rowsOf(side === 'hitting' ? stats.batting : stats.pitching, stats.scale, min, byId)
  const lg = xRates(stats.league, stats.scale)
  const league = `League: xwOBA ${fmtRate(lg.xwoba)}, wOBA ${fmtRate(lg.woba)}.`
  const against = side === 'pitching' ? ' against' : ''
  // Best first: the highest for a batter, the lowest for a pitcher.
  const byX = [...rows].sort((a, b) => (side === 'hitting' ? b.xwoba - a.xwoba : a.xwoba - b.xwoba)).slice(0, 8)
  const gaps = [...rows].sort((a, b) => (above === 'above' ? (b.woba - b.xwoba) - (a.woba - a.xwoba) : (a.woba - a.xwoba) - (b.woba - b.xwoba)))
    .filter(r => (above === 'above' ? r.woba > r.xwoba : r.woba < r.xwoba)).slice(0, 8)
  const player = (id: string | null) => (id ? byId.get(id) ?? null : null)
  const ballSub = (b: PricedBall) => [outcomeOf(b), `${fmtSpeed(b.exit, units)} ${speedUnit(units)}`, `${Math.round(b.launch)}°`].filter(Boolean).join(' · ')
  const outs = stats.balls.filter(b => b.result === 'out').sort((a, b) => b.xba - a.xba).slice(0, 8)
  const hits = stats.balls.filter(b => b.result !== 'out').sort((a, b) => a.xba - b.xba).slice(0, 8)
  const ballRows = (list: PricedBall[]) => list.map((b, i, top) => {
    const p = player(b.batter_id)
    return (
      <LeaderRow key={`${b.game_id}:${b.sequence}`} {...leaderPlaces(top.map(x => fmtRate(x.xba)))[i]} player={p} name={p?.name ?? '—'}
        teamId={p?.team_id ?? null} value={fmtRate(b.xba)} unit="xBA" sub={ballSub(b)} accent={accent} onOpen={onOpen} />
    )
  })

  if (rows.length === 0) return null
  return (
    <>
      <SectionCard bare title={`xwOBA${against}`} titleAdornment={<InfoDot text={[DEFINITION, `Minimum ${min} tracked balls in play. ${league}`]} />}>
        {byX.map((r, i, top) => (
          <LeaderRow key={r.player?.id ?? r.name} {...leaderPlaces(top.map(x => fmtRate(x.xwoba)))[i]} player={r.player} name={r.name} teamId={r.teamId}
            value={fmtRate(r.xwoba)} sub={`wOBA ${fmtRate(r.woba)} · ${r.t.bip} balls`} accent={accent} onOpen={onOpen} />
        ))}
      </SectionCard>

      <SectionCard bare title={`wOBA − xwOBA${against}`} titleAdornment={<InfoDot text={[
        side === 'hitting'
          ? 'How far actual wOBA ran ahead of or behind expected wOBA: the part of a line set by where the ball went rather than how it was hit.'
          : 'How far the wOBA a pitcher allowed ran ahead of or behind the expected wOBA of the contact allowed. Above is worse for the pitcher.',
        `Minimum ${min} tracked balls in play.`,
      ]} />}>
        <PillGroup mb={1} value={above} onChange={v => setAbove(v as 'above' | 'below')}
          options={[{ value: 'above', label: 'Above expected' }, { value: 'below', label: 'Below expected' }]} />
        {gaps.map((r, i, top) => (
          <LeaderRow key={r.player?.id ?? r.name} {...leaderPlaces(top.map(x => fmtGap(x.woba - x.xwoba)))[i]} player={r.player} name={r.name} teamId={r.teamId}
            value={fmtGap(r.woba - r.xwoba)} sub={`wOBA ${fmtRate(r.woba)} · xwOBA ${fmtRate(r.xwoba)}`} accent={accent} onOpen={onOpen} />
        ))}
      </SectionCard>

      {side === 'hitting' && outs.length > 0 && (
        <SectionCard bare title="Highest-xBA outs" titleAdornment={<InfoDot text={[
          'Tracked balls in play that were outs, by expected batting average (xBA): the share of balls hit like it that fell for hits.',
        ]} />}>
          {ballRows(outs)}
        </SectionCard>
      )}
      {side === 'hitting' && hits.length > 0 && (
        <SectionCard bare title="Lowest-xBA hits" titleAdornment={<InfoDot text={[
          'Tracked balls in play that fell for hits, by expected batting average (xBA): the share of balls hit like it that fell for hits.',
        ]} />}>
          {ballRows(hits)}
        </SectionCard>
      )}
    </>
  )
}
