import { SectionCard, LeaderRow, leaderPlaces } from './ui'
import { InfoDot } from '../ui/InfoDot'
import {
  DISCIPLINE_RATES, disciplineMin, rankDiscipline, rateOf, tallyDiscipline,
  type DisciplineCounts, type DisciplineRate,
} from './derive/discipline'
import type { WpblPlayer } from './types'

// The Tracked board's plate-discipline cards (derive/discipline.ts): where pitches crossed the plate
// against each batter's own zone, and what the batter did with them. Only the rates nothing else on
// the site ranks: Whiff% and CSW% are the Pitch by pitch board's, from the play log.

/** A card draws only with this many players past its gate: a short season or an early April
 *  shows nothing rather than a list of two. */
const MIN_ROWS = 5

interface CardDef {
  rate: DisciplineRate
  title: string
  /** Best first: a low Chase% for a batter, a high one for a pitcher. */
  higherFirst: boolean
  /** "41 of 120 out of the zone". */
  sub: (c: DisciplineCounts) => string
}

const CARDS: Record<'hitting' | 'pitching', CardDef[]> = {
  hitting: [
    { rate: 'chase', title: 'Lowest Chase%', higherFirst: false, sub: c => `${c.chases} of ${c.outCalled} out of the zone` },
    { rate: 'zoneContact', title: 'Highest Z-Contact%', higherFirst: true, sub: c => `${c.zoneSwings - c.zoneWhiffs} of ${c.zoneSwings} swings in the zone` },
  ],
  pitching: [
    { rate: 'zone', title: 'Highest Zone%', higherFirst: true, sub: c => `${c.inZone} of ${c.located} in the zone` },
    { rate: 'chase', title: 'Highest Chase%', higherFirst: true, sub: c => `${c.chases} of ${c.outCalled} out of the zone` },
  ],
}

const pctText = (v: number) => String(Math.round(100 * v))

export default function DisciplineCards({ side, counts, players, trackedGames, accent, onOpen }: {
  side: 'hitting' | 'pitching'
  /** Per player id, the slice's pitches seen (hitting) or thrown (pitching). */
  counts: ReadonlyMap<string, DisciplineCounts>
  /** Labeled with the team each played for that season. */
  players: WpblPlayer[]
  /** The slice's tracked games, which the gates scale with. */
  trackedGames: number
  accent: string
  onOpen: (p: WpblPlayer) => void
}) {
  const byId = new Map(players.map(p => [p.id, p]))
  const league = tallyDiscipline([])
  for (const c of counts.values()) for (const k of Object.keys(league) as (keyof DisciplineCounts)[]) league[k] += c[k]
  return (
    <>
      {CARDS[side].map(card => {
        const def = DISCIPLINE_RATES[card.rate]
        const min = disciplineMin(side, card.rate, trackedGames)
        const rows = rankDiscipline(counts, id => byId.get(id), card.rate, min, card.higherFirst)
        if (rows.length < MIN_ROWS) return null
        const lg = rateOf(league, card.rate)
        const top = rows.slice(0, 8)
        return (
          <SectionCard key={card.rate} bare title={card.title} titleAdornment={<InfoDot text={[
            def.info,
            `${lg == null ? '' : `League: ${pctText(lg)}%. `}Minimum ${min} ${def.unit}.`,
          ]} />}>
            {top.map((r, i) => (
              <LeaderRow key={r.player.id} {...leaderPlaces(top.map(x => pctText(x.value)))[i]} player={r.player} name={r.player.name}
                teamId={r.player.team_id ?? null} value={pctText(r.value)} unit="%" sub={card.sub(r.counts)} accent={accent} onOpen={onOpen} />
            ))}
          </SectionCard>
        )
      })}
    </>
  )
}
