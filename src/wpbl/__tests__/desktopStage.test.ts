import { describe, expect, it } from 'vitest'
import { FIELD_SHAPE, arrange, stageHeight, type Place, type Stage } from '../replay/desktopStage'

// Every box of the desktop replay on one screen, whatever the window: none past the stage, none over
// another, and the field and the video in their own shapes.

const boxes = (s: Stage) => (['score', 'field', 'atBat', 'picture', 'odds', 'notes'] as const).flatMap(k => (s[k] ? [[k, s[k]] as [string, Place]] : []))

describe('arrange', () => {
  const cases = [16, 20, 22.5].flatMap(rem => [980, 1220, 1380, 1830, 2400].flatMap(w => [470, 530, 650, 830, 1050].flatMap(h =>
    [true, false].flatMap(video => [true, false].map(notes => ({ rem, w, h, video, notes }))))))

  it('keeps every box inside the stage and off the others', () => {
    let fitted = 0
    for (const c of cases) {
      const s = arrange(c)
      if (!s) continue
      fitted++
      const all = boxes(s)
      for (const [name, p] of all) {
        expect(p.w > 0 && p.h > 0 && p.x >= 0 && p.y >= 0 && p.x + p.w <= c.w + 0.5 && p.y + p.h <= c.h + 0.5, `${name} ${JSON.stringify(c)}`).toBe(true)
        for (const [other, q] of all) {
          if (other === name) continue
          expect(p.x + p.w <= q.x + 0.5 || q.x + q.w <= p.x + 0.5 || p.y + p.h <= q.y + 0.5 || q.y + q.h <= p.y + 0.5, `${name} over ${other} ${JSON.stringify(c)}`).toBe(true)
        }
      }
      expect(s.fieldW / FIELD_SHAPE).toBeLessThanOrEqual(s.field.h - (s.words === 'under' ? s.wordsH : 0) + 1)
      if (s.picture) expect(s.picture.w / s.picture.h).toBeCloseTo(16 / 9, 1)
      expect(s.picture != null).toBe(c.video)
      expect(s.notes != null || !c.notes || !c.video).toBe(true)
    }
    expect(fitted).toBeGreaterThan(cases.length / 2)
  })

  it('leaves a small window to the page that scrolls', () => {
    expect(arrange({ w: 900, h: 700, rem: 20, video: false, notes: false })).toBeNull()
    expect(arrange({ w: 1400, h: 400, rem: 20, video: false, notes: false })).toBeNull()
  })
})

describe('stageHeight', () => {
  const at = (window: number, width = 1380, video = false) => stageHeight({ window, top: 164, header: 61, width, rem: 20, video })
  it('ends at the foot of the window', () => expect(at(900)).toBe(736))
  it('takes the room of the title in a short window', () => expect(at(640)).toBe(550))
  it('is never mostly grass', () => expect(at(1366, 976)).toBe(741))
})
