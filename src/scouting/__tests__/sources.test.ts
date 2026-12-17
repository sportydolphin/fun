import { describe, expect, it } from 'vitest'
import { SCOUT_SOURCES } from '../sources'
import { SOURCE_LABELS } from '../lines'
import { WBSC_EVENTS } from '../wbscEvents'
import { JAPAN_CUPS } from '../omyutech'

describe('the Sources view', () => {
  it('covers every source the hub can show, each once', () => {
    const keys = SCOUT_SOURCES.flatMap(s => s.keys)
    expect([...keys].sort()).toEqual(Object.keys(SOURCE_LABELS).sort())
  })

  it('lists every event the WBSC loader reads, under its own source', () => {
    for (const ev of WBSC_EVENTS) {
      const entry = SCOUT_SOURCES.find(s => s.keys.includes(ev.source))!
      expect(entry.events.map(e => e.url), ev.key).toContain(`https://${ev.host}/en/events/${ev.key}/schedule-and-results`)
    }
  })

  it('lists every Japanese cup the loader reads', () => {
    const japan = SCOUT_SOURCES.find(s => s.keys.includes('japan'))!
    for (const cup of JAPAN_CUPS) expect(japan.events.some(e => e.url.endsWith(`cupId=${cup.cupId}`)), cup.cupId).toBe(true)
  })

  it('says, for every source, what its terms say and on what footing the hub uses it', () => {
    for (const s of SCOUT_SOURCES) {
      expect(s.terms.says.length, s.name).toBeGreaterThan(20)
      expect(s.permission.length, s.name).toBeGreaterThan(5)
      expect(s.contact.length, s.name).toBeGreaterThan(5)
    }
  })
})
