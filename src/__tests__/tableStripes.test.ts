import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every striped table takes its stripe from src/ui/tableRows.ts (`rowStripe`, `STRIPE_SX`) and its
// bleed from `edgeRowsSx`, so a stripe always runs to the frame around it. A table striped by hand
// is how the Umpires tables came to stop a card's padding short of its border (Dec 8, 2026): each
// of the eight copies carried its own `i % 2` and decided for itself how far to reach.

const ROOT = join(process.cwd(), 'src')
const HOME = join('src', 'ui', 'tableRows.ts')

const sourceFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory()
    ? (e.name === '__tests__' ? [] : sourceFiles(join(dir, e.name)))
    : /\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [join(dir, e.name)] : [])

/** A row fill chosen by parity, or a CSS parity selector. A fill on one row (a header band, the
 *  player card's League row) is not a stripe and passes. */
const HAND_ROLLED = [
  /%\s*2\b[^;\n]{0,80}action\.(?:hover|selected)/,
  /:nth-(?:of-type|child)\(\s*(?:odd|even|2n(?:\s*\+\s*1)?)\s*\)/,
]

function handRolledStripes(text: string): number[] {
  return text.split(/\r?\n/).flatMap((line, i) => HAND_ROLLED.some(re => re.test(line)) ? [i + 1] : [])
}

describe('table stripes', () => {
  it('are drawn only through src/ui/tableRows.ts', () => {
    const found = sourceFiles(ROOT)
      .filter(f => relative(process.cwd(), f) !== HOME)
      .flatMap(f => handRolledStripes(readFileSync(f, 'utf8')).map(n => `${relative(process.cwd(), f)}:${n}`))
    expect(found).toEqual([])
  })

  it('catches the shapes the old copies took', () => {
    expect(handRolledStripes([
      `<Box component="tr" key={i} sx={i % 2 === 1 ? { bgcolor: 'action.hover' } : undefined}>`,
      `  ...(i % 2 === 1 ? { bgcolor: 'action.hover' } : {}),`,
      `'& tbody tr:nth-of-type(even)': { bgcolor: 'action.hover' },`,
    ].join('\n'))).toEqual([1, 2, 3])
  })

  it('passes the helper and unrelated parity', () => {
    expect(handRolledStripes([
      `<Box component="tr" key={i} sx={rowStripe(i)}>`,
      `const half = i % 2 === 1 ? 'bottom' : 'top'`,
      `'&:nth-of-type(2)': { borderTop: 0 },`,
      `'&:hover': { bgcolor: 'action.hover' },`,
      `<Box component="tr" sx={{ bgcolor: 'action.hover' }}>`,
    ].join('\n'))).toEqual([])
  })
})
