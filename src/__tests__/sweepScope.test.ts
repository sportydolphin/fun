import { describe, expect, it } from 'vitest'
import { readGraph, scopeOf } from '../../scripts/sweep-scope.mjs'

// Against the real tree, on files whose place in it is settled: a guess wrong in the narrowing
// direction leaves pages unswept, so each case is one a past pull request depended on.
const graph = readGraph()
const scope = (...files: string[]) => scopeOf(files, graph).scope

describe('sweep scope', () => {
  it('sweeps nothing for tests, docs, cron scripts and the changelog', () => {
    expect(scope('src/__tests__/houseRules.test.ts', 'src/wpbl/stats.test.ts', 'docs/CI.md')).toBe('none')
    expect(scope('scripts/news-watch.mjs', 'supabase/functions/wpbl-ingest/index.ts')).toBe('none')
    expect(scope('src/changelog.ts', 'src/version.ts', '.size-limit.js', 'functions/wpbl/index.ts')).toBe('none')
  })

  it('sweeps nothing for a page no sweep route opens', () => {
    expect(scope('src/AdminPage.tsx')).toBe('none')
  })

  it('sweeps one section for a page only that section routes to', () => {
    expect(scope('src/wpbl/RostersPage.tsx')).toBe('wpbl')
    expect(scope('src/wpbl/WpblApp.tsx', 'src/intl/WorldCupCareer.tsx')).toBe('wpbl')
    expect(scope('src/mlb/views/Standings.tsx')).toBe('mlb')
  })

  it('sweeps everything for the shell, both sections, or what it cannot place', () => {
    expect(scope('src/App.tsx')).toBe('all')
    expect(scope('src/wpbl/RostersPage.tsx', 'src/mlb/views/Standings.tsx')).toBe('all')
    expect(scope('package.json')).toBe('all')
    expect(scope('src/brand-new-folder/thing.tsx')).toBe('all')
  })

  it('sweeps everything when the sweep itself changes', () => {
    expect(scope('scripts/layout-sweep.mjs')).toBe('all')
    expect(scope('scripts/sweep-scope.mjs')).toBe('all')
    expect(scope('.github/workflows/ci.yml')).toBe('all')
  })

  // A section's module that the shell loads from outside a router can reach the other section's
  // pages: MLB's player search runs in WPBL's search box, and the portraits draw in its previews.
  it('reads a section folder as everyone\'s when the shell loads it outside a router', () => {
    expect(scope('src/mlb/api.ts')).toBe('all')
    expect(scope('src/wpbl/portraits/thumbs/alyssa-zettlemoyer.webp')).toBe('all')
  })
})
