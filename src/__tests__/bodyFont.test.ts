import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// styles.css and MUI's CssBaseline both set `body`'s font at the same weight, so the sheet that lands
// last wins, and which one that is has changed with how the build loads them. Equal stacks make the
// order harmless; on Dec 22, 2026 they differed and half of Home drew in the system font.
const families = (stack: string) => stack.split(',').map(f => f.trim().replace(/["']/g, ''))

describe('the body font', () => {
  it('is the same stack in styles.css and in the theme', () => {
    const css = readFileSync('src/styles.css', 'utf8').match(/^body \{\s*font-family: ([^;]+);/m)?.[1]
    const theme = readFileSync('src/ThemeContext.tsx', 'utf8').match(/fontFamily: '([^']+)'/)?.[1]
    expect(css).toBeTruthy()
    expect(families(css!)).toEqual(families(theme!))
  })
})
