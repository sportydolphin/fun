import { describe, it, expect } from 'vitest'
import { wpblPhotoCard } from '../ogCard'

const base = { id: 'x', full_url: 'https://img/x.webp', caption: null, credit: null }

describe('wpblPhotoCard', () => {
  it('uses the photo only when it survives a 1.91:1 crop', () => {
    const wide = wpblPhotoCard({ ...base, width: 1600, height: 1000 })
    expect(wide.image).toBe(base.full_url)
    expect(wide.imageSize).toEqual({ width: 1600, height: 1000 })
    // A portrait phone shot would be cropped to a band across the middle: the site cover stands.
    const tall = wpblPhotoCard({ ...base, width: 1000, height: 1500 })
    expect(tall.image).toBeNull()
    expect(tall.imageSize).toBeUndefined()
    expect(wpblPhotoCard({ ...base, width: null, height: null }).image).toBeNull()
  })

  it('names the caption and the credit when there are some', () => {
    const card = wpblPhotoCard({ ...base, width: 1, height: 1, caption: 'Opening day', credit: 'Sam Lee' })
    expect(card.ogTitle).toBe('Opening day')
    expect(card.description).toContain('by Sam Lee')
    expect(wpblPhotoCard({ ...base, width: 1, height: 1 }).ogTitle).toBe('WPBL photo')
  })
})
