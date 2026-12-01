// One game as a search row, worded the same in both sections: "SF 6 at NY 4", "Final · Sep 9, 2026".
// Here rather than in either section because each builds its own rows from its own schedule, and
// neither imports the other.

import type { CompareRow } from '../mlb/state/SearchBridgeContext'

export interface GameRowInput {
  away: string
  home: string
  awayScore: number | null
  homeScore: number | null
  state: 'final' | 'live' | 'scheduled'
  /** 'YYYY-MM-DD', the day the schedule lists it on. */
  date: string
  href: string
  /** Where a live game is, "Bottom 6", when the section knows. */
  inning?: string | null
  /** First pitch in the reader's own clock, "7:05 PM", when the schedule has it. */
  time?: string | null
  /** 'YYYY-MM-DD' today in the reader's zone; a parameter so a test can pin it. */
  today?: string
}

/** "Sep 9, 2026", read as a calendar day so no zone can move it to the 8th. */
export function shortDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Today as the schedules spell a day, in the reader's zone. */
function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function gameRow(g: GameRowInput): CompareRow {
  const scored = g.state !== 'scheduled' && g.awayScore != null && g.homeScore != null
  // A game still to come today is asked about for its first pitch: "Today · 7:05 PM".
  const today = g.date === (g.today ?? localToday())
  return {
    title: scored ? `${g.away} ${g.awayScore} at ${g.home} ${g.homeScore}` : `${g.away} at ${g.home}`,
    // A live game says where it is rather than what day it is: the day is today.
    subtitle: g.state === 'live'
      ? (g.inning ? `Live · ${g.inning}` : 'Live')
      : g.state === 'final'
        ? `Final · ${today ? 'Today' : shortDay(g.date)}`
        : [today ? 'Today' : `Scheduled · ${shortDay(g.date)}`, g.time].filter(Boolean).join(' · '),
    href: g.href,
    ...(g.state === 'live' ? { live: true } : {}),
  }
}
