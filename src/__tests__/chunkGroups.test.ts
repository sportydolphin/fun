import { describe, it, expect } from 'vitest'
import { classify } from '../../scripts/chunk-groups.mjs'

// The build's grouping, on a small made-up site. What it must hold to: a file is joined only with
// what always loads with it, and no file imports one that is built after it.
const graph: Record<string, { s?: string[]; d?: string[] }> = {
  '/src/main.tsx': { s: ['/node_modules/react/index.js', '/src/shell.ts'], d: ['/src/wpbl/WpblApp.tsx', '/src/MlbStats.tsx', '/src/Search.tsx'] },
  '/node_modules/react/index.js': {},
  '/src/shell.ts': { s: ['/node_modules/react/index.js'] },
  '/src/wpbl/WpblApp.tsx': { s: ['/src/shell.ts', '/src/both.ts', '/src/wpbl/own.ts', '/src/wpbl/table.ts'], d: ['/src/wpbl/Lazy.tsx'] },
  '/src/MlbStats.tsx': { s: ['/src/shell.ts', '/src/both.ts', '/src/mlb/own.ts', '/src/mlb/names.ts', '/src/mlb/card.ts'] },
  '/src/both.ts': {},
  '/src/wpbl/own.ts': { s: ['/src/wpbl/table.ts'] },
  '/src/wpbl/table.ts': {},
  '/src/wpbl/Lazy.tsx': { s: ['/src/mlb/names.ts'] },
  '/src/mlb/own.ts': { s: ['/src/mlb/names.ts', '/src/mlb/card.ts'] },
  '/src/mlb/names.ts': {},
  '/src/mlb/card.ts': {},
  '/src/Search.tsx': { s: ['/src/mlb/card.ts', '/src/wpbl/table.ts'] },
}
const info = (id: string) => (graph[id] ? { importedIds: graph[id].s ?? [], dynamicallyImportedIds: graph[id].d ?? [] } : null)

describe('chunk groups', () => {
  it('joins what always loads together, and keeps what one section does not need out of it', () => {
    const of = classify(Object.keys(graph), info)
    expect(Object.fromEntries(Object.keys(graph).map(id => [id, of(id)]))).toEqual({
      '/src/main.tsx': null,
      '/src/wpbl/WpblApp.tsx': null,
      '/src/MlbStats.tsx': null,
      '/node_modules/react/index.js': 'vendor',
      '/src/shell.ts': 'app',
      '/src/both.ts': 'sections',
      '/src/wpbl/own.ts': 'wpbl',
      '/src/wpbl/table.ts': 'wpbl-shared',
      '/src/mlb/own.ts': 'mlb',
      '/src/mlb/names.ts': 'search',
      '/src/mlb/card.ts': 'mlb-shared',
      '/src/wpbl/Lazy.tsx': null,
      '/src/Search.tsx': null,
    })
  })

  it('works on Windows paths', () => {
    const win = (id: string) => `C:${id.replace(/\//g, '\\')}`
    const back = (id: string) => id.slice(2).replace(/\\/g, '/')
    const of = classify(Object.keys(graph).map(win), (id: string) => {
      const m = info(back(id))
      return m && { importedIds: m.importedIds.map(win), dynamicallyImportedIds: m.dynamicallyImportedIds.map(win) }
    })
    expect(of(win('/node_modules/react/index.js'))).toBe('vendor')
  })

  it('stops the build when a section has moved', () => {
    expect(() => classify(Object.keys(graph).filter(id => !id.endsWith('WpblApp.tsx')), info)).toThrow(/WpblApp/)
  })
})
