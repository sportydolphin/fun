// A regional national-team event's short name for a career table's Event column: "2025 Pan
// American", "2023 Asia Cup". Their keys are each host's own slugs (wbscamericas.org's 2022 event is
// a "world-cup-qualifier" but was the Pan American Championship), so World Cup's `eventLabel`, which
// reads the key's tail, gives nonsense here. The year leads, as `EventName` expects.

import type { InternationalEvent } from './international'

const STAGES: readonly [RegExp, string][] = [
  [/qualifying-series/, 'Qualifying Series'],
  [/pan-american|americas-world-cup-qualifier/, 'Pan American'],
  [/asian-cup-qualifier/, 'Asia Cup Qualifier'],
  [/asian-cup/, 'Asia Cup'],
  [/euro/, 'European Championship'],
]

export function regionalLabel(e: Pick<InternationalEvent, 'event_key' | 'event' | 'year'>): string {
  const key = e.event_key.toLowerCase()
  const stage = STAGES.find(([re]) => re.test(key))?.[1]
    // An event added to the hub after this list: the English half of a bilingual name, less its year.
    ?? (e.event.split(' - ').pop() ?? e.event).replace(/\b(19|20)\d\d\b/g, '').replace(/\s+/g, ' ').trim()
  return `${e.year} ${stage}`
}
