import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

// Safari before 16.4 cannot read a lookbehind (`(?<!`, `(?<=`), and a file holding one fails as it
// loads, taking down every page that imports it: one reader met the error screen 13 times on /wpbl and
// /mlb that way (Dec 11, 2026), over patterns only the search box uses. The question parser
// is written in them and stays so. What this holds is that ONLY search loads it: every file the app
// fetches on its own is walked with everything it imports, and one that reaches a lookbehind must be
// one of the search box's or the Find board's.

const SEARCH_ONLY = new Set([
  // The box, and what it reads a question with.
  'src/CommandPalette.tsx', 'src/finderSearch.ts', 'src/searchReaders.ts', 'src/searchMissReads.ts',
  'src/league/finderParse.ts', 'src/wpbl/finderLink.ts', 'src/wpbl/searchAnalytics.ts',
  'src/wpbl/searchBigPlays.ts', 'src/wpbl/searchLineup.ts', 'src/wpbl/searchMoreAnswers.ts',
  'src/wpbl/draftQuestion.ts', 'src/wpbl/searchPitchRates.ts', 'src/wpbl/searchRoster.ts', 'src/wpbl/searchTracking.ts',
  // Pages that are a question: each fails alone, on its own error screen.
  'src/wpbl/AskPage.tsx', 'src/wpbl/FindView.tsx', 'src/mlb/views/FindView.tsx',
])

const LOOKBEHIND = /\(\?<[!=]/
const STATIC = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm
const DYNAMIC = /import\(\s*['"](\.[^'"]+)['"]\s*\)/g
const code = (s: string) => s.split(/\r?\n/).filter(l => !/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(l)).join('\n')
const posix = (p: string) => relative('.', p).replaceAll('\\', '/')

function resolve(from: string, spec: string): string | null {
  const base = join(dirname(from), spec)
  for (const p of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(p) && statSync(p).isFile() && /\.tsx?$/.test(p)) return posix(p)
  }
  return null
}

const files = new Map<string, { bad: boolean; statics: string[]; dynamics: string[] }>()
function read(file: string) {
  let f = files.get(file)
  if (!f) {
    const src = code(readFileSync(file, 'utf8'))
    const all = (re: RegExp) => [...src.matchAll(re)].map(m => resolve(file, m[1])).filter((x): x is string => x != null)
    files.set(file, f = { bad: LOOKBEHIND.test(src), statics: all(STATIC), dynamics: all(DYNAMIC) })
  }
  return f
}
/** Everything loaded with `entry`, and the first path in it to a lookbehind. */
function closure(entry: string) {
  const from = new Map<string, string | null>([[entry, null]])
  let bad: string | null = null
  for (const file of from.keys()) {
    const f = read(file)
    if (f.bad) bad ??= file
    for (const d of f.statics) if (!from.has(d)) from.set(d, file)
  }
  const path: string[] = []
  for (let at = bad; at; at = from.get(at) ?? null) path.unshift(at)
  return { loaded: [...from.keys()], path }
}

describe('pages an older Safari can open', () => {
  it('reaches no lookbehind outside search', () => {
    const entries = new Set(['src/main.tsx'])
    const failing: Record<string, string> = {}
    for (const e of entries) {
      const { loaded, path } = closure(e)
      if (path.length && !SEARCH_ONLY.has(e)) failing[e] = path.join(' > ')
      for (const f of loaded) for (const d of read(f).dynamics) entries.add(d)
    }
    expect(entries.size).toBeGreaterThan(50)
    expect(failing).toEqual({})
  })
})
