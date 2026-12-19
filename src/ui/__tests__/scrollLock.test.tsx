import { renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useScrollLock } from '../scrollLock'

const root = document.documentElement
const body = document.body

afterEach(() => {
  body.style.overflow = ''
  body.style.paddingRight = ''
})

// A player picked from search opens inside the search dialog's close fade, while MUI's own lock
// still holds `overflow: hidden` inline on <body>. The sheet's lock used to save that as the page's
// own value and put it back when the sheet closed, and the page never scrolled again (Dec 18, 2026).
it('leaves nothing behind when a MUI lock lets go while it is held', () => {
  body.style.overflow = 'hidden' // MUI's dialog, fading out
  const sheet = renderHook(() => useScrollLock())
  expect(root.hasAttribute('data-scroll-locked')).toBe(true)
  body.style.overflow = '' // MUI's fade ends and it puts the page back
  sheet.unmount()
  expect(root.hasAttribute('data-scroll-locked')).toBe(false)
  expect(body.style.overflow).toBe('')
  expect(root.style.overflow).toBe('')
})

it('stays locked until the last of two stacked overlays closes', () => {
  const game = renderHook(() => useScrollLock())
  const player = renderHook(() => useScrollLock())
  game.unmount()
  expect(root.hasAttribute('data-scroll-locked')).toBe(true)
  player.unmount()
  expect(root.hasAttribute('data-scroll-locked')).toBe(false)
})
