#!/usr/bin/env node
// WHICH PART OF THE SITE A PULL REQUEST CAN MOVE, for CI's `changes` job: `none`, `wpbl`, `mlb`
// or `all`. Reads changed paths, one per line, from a file named on the command line (or stdin),
// and prints `section=<scope>`.
//
// WHY. The layout sweep is 18 slices of every route, and 200 merged pull requests (Dec 4, 2026)
// showed a fifth of them reached only WPBL code and a twentieth only tests. Sweeping MLB's 24
// routes for a WPBL roster change, or anything at all for a test, bought nothing and held job slots
// another pull request's sweep was queued for. docs/CI.md, "What a pull request sweeps".
//
// HOW. The import graph of src/ and shared/, read with regexes rather than a compiler so the job
// needs no `npm ci`. Code `main.tsx` loads statically is on every page, so a change there sweeps
// everything. Past that, the app splits at dynamic imports (`import('./x')`): each one the shell
// makes is a root, and a root is WPBL's, MLB's, swept nowhere (admin, legal) or everyone's (a
// dialog any page can open). A file belongs to every root that can load it, through static and
// dynamic imports both.
//
// IT FAILS TOWARD SWEEPING. A path it cannot place (outside the graph, a root it does not know, a
// file only a comment names) is `all`; a regex that reads too many imports only widens the sweep.
// What it cannot see is an import with a computed path, which the app does not use: if one is
// added, list its targets here. The push to `main` after a merge sweeps everything regardless,
// so a miss here is caught there, one merge late.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Paths that cannot move a swept layout, so they never widen the scope. */
export function isInert(f) {
  // The sweep and what it replays are the check itself: changing them sweeps everything.
  if (/^scripts\/(layout-sweep|shot|sweep-scope)\.mjs$|^scripts\/fixtures\/|^\.github\/workflows\/ci\.yml$/.test(f)) return false
  return (
    /^(docs|supabase|\.github|\.githooks)\//.test(f) || /\.md$/.test(f) || /^scripts\//.test(f) ||
    // Tests run in `check`; no page imports them.
    /(^|\/)__tests__\//.test(f) || /\.test\.(tsx?|jsx?|mjs)$/.test(f) || /^src\/test\//.test(f) ||
    // Every feature bumps these. The changelog draws only in its own dialog, which the sweep never
    // opens, and the version is a short string in the footer, whose width a digit does not change.
    // Without this, 9 of 200 pull requests could have swept less; with it, 41.
    /^src\/changelog(\.ts|\/)/.test(f) || f === 'src/version.ts' ||
    // The bundle budget runs in `check`. Pages Functions and the redirect and route lists are
    // Cloudflare's, and the dev server the sweep reads never runs them.
    f === '.size-limit.js' || /^functions\//.test(f) || f === 'public/_redirects' || f === 'public/_routes.json' ||
    f === '.gitignore' || f === 'knip.jsonc'
  )
}

const CODE = /\.(tsx?|jsx?|mjs|cjs)$/
const EXTS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js']

/** The files a relative `import.meta.glob` pattern names, as repository-relative paths. */
function globFiles(root, from, pattern) {
  if (!pattern.startsWith('.')) return []
  const full = path.posix.normalize(path.posix.join(path.posix.dirname(from), pattern))
  const dir = full.slice(0, full.indexOf('*')).replace(/[^/]*$/, '').replace(/\/$/, '')
  const re = new RegExp(`^${full.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*/g, '[^/]*')}$`)
  const out = []
  const walk = d => {
    let entries
    try { entries = fs.readdirSync(path.join(root, d), { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = d ? `${d}/${e.name}` : e.name
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p) } else if (re.test(p)) out.push(p)
    }
  }
  walk(dir)
  return out
}

/** The import graph: file -> { stat, dyn } of repository-relative paths. */
export function readGraph(root = ROOT) {
  const files = []
  const walk = d => {
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`
      if (e.isDirectory()) walk(p)
      else if (CODE.test(e.name)) files.push(p)
    }
  }
  for (const d of ['src', 'shared']) if (fs.existsSync(path.join(root, d))) walk(d)
  const exists = p => { try { return fs.statSync(path.join(root, p)).isFile() } catch { return false } }
  const resolve = (from, spec) => {
    if (!spec.startsWith('.')) return null
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec))
    // A `.js` specifier names the `.ts` file beside it (the Deno-shared modules write them so).
    const bases = /\.js$/.test(base) ? [base, base.replace(/\.js$/, '')] : [base]
    for (const b of bases) for (const x of EXTS) if (exists(b + x)) return b + x
    return null
  }
  const graph = new Map()
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8')
    const stat = new Set(), dyn = new Set()
    const add = (set, spec) => { const r = resolve(f, spec); if (r) set.add(r) }
    // `import type` and `export type` vanish at build time; anything else that names a module loads it.
    for (const m of text.matchAll(/^\s*(?:import|export)\s+(?!type\s)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/gm)) add(stat, m[1])
    for (const m of text.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) add(stat, m[1])
    for (const m of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) add(dyn, m[1])
    // Vite's globs (the portraits, the archive manifests), read as static whether eager or not:
    // reading one as loaded everywhere it is named can only widen the sweep.
    for (const m of text.matchAll(/import\.meta\.glob(?:<[^>]*>)?\(\s*['"]([^'"]+)['"]/g)) for (const p of globFiles(root, f, m[1])) stat.add(p)
    graph.set(f, { stat, dyn })
  }
  return graph
}

// Where the shell picks a page by its address. A root imported from anywhere else can load on any
// page whatever its folder: otherSection.ts fetches MLB's player search from a WPBL page, seo.ts
// either section's glossary, and the search box WPBL's search on MLB's pages. MLB's views are in
// the list because App.tsx warms the one an address opens through it; a warm only fetches the
// chunk, and no module in either section imports a stylesheet that could reach the other's pages
// (the one section stylesheet, PhotoCropper's, is the crop widget's own classes).
const ROUTERS = new Set(['src/App.tsx', 'src/sectionLoad.ts', 'src/mlb/views/lazyViews.ts'])

/** Which section loads a root the shell imports dynamically; `null` for one nobody has placed. */
export function rootSection(f, importers = [...ROUTERS]) {
  if (!importers.every(i => ROUTERS.has(i))) return null
  // Dev tools load on whatever page is open (the phone frame's touch bridge, for one).
  if (/\/dev\//.test(f)) return null
  if (/^src\/(wpbl|intl)\//.test(f)) return 'wpbl'
  if (/^src\/mlb\//.test(f) || f === 'src/MlbStats.tsx') return 'mlb'
  // Pages no sweep route opens.
  if (f === 'src/AdminPage.tsx' || f === 'src/LegalPages.tsx') return 'none'
  return null
}

const ENTRY = 'src/main.tsx'

/** For each file a dynamic root can load: the set of sections that load it. */
export function sectionsOf(graph) {
  const closure = (start, dynamic) => {
    const seen = new Set([start]), queue = [start]
    while (queue.length) {
      const n = graph.get(queue.pop())
      if (!n) continue
      for (const m of dynamic ? [...n.stat, ...n.dyn] : n.stat) if (!seen.has(m)) { seen.add(m); queue.push(m) }
    }
    return seen
  }
  const shell = closure(ENTRY, false)
  const roots = new Map()
  for (const f of shell) {
    for (const d of graph.get(f)?.dyn ?? []) {
      if (shell.has(d)) continue
      if (!roots.has(d)) roots.set(d, [])
      roots.get(d).push(f)
    }
  }
  const sections = new Map()
  for (const [r, importers] of roots) {
    const s = rootSection(r, importers) ?? 'all'
    for (const f of closure(r, true)) {
      if (shell.has(f)) continue
      if (!sections.has(f)) sections.set(f, new Set())
      sections.get(f).add(s)
    }
  }
  return { shell, roots, sections }
}

/** The scope a list of changed paths needs: 'none', 'wpbl', 'mlb' or 'all', and why. */
export function scopeOf(changed, graph = readGraph()) {
  const { shell, sections } = sectionsOf(graph)
  const need = new Set(), why = []
  for (const f of changed) {
    if (isInert(f)) continue
    let s
    if (shell.has(f)) s = ['all']
    else if (sections.has(f)) s = [...sections.get(f)]
    // Deleted: whatever imported it changed too, or the build fails. Its folder is the fallback.
    else if (!fs.existsSync(path.join(ROOT, f)) && /^src\/(wpbl|mlb)\//.test(f)) s = [f.split('/')[1]]
    else s = ['all']
    for (const x of s) if (x !== 'none') need.add(x)
    why.push(`${f}: ${s.join(', ')}`)
  }
  const scope = need.has('all') || (need.has('wpbl') && need.has('mlb')) ? 'all' : need.has('wpbl') ? 'wpbl' : need.has('mlb') ? 'mlb' : 'none'
  return { scope, why }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2]
  const text = arg ? fs.readFileSync(arg, 'utf8') : fs.readFileSync(0, 'utf8')
  const changed = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  // An empty list (an API hiccup, or a pull request with no diff) sweeps rather than guesses.
  const { scope, why } = changed.length ? scopeOf(changed) : { scope: 'all', why: ['no changed files listed'] }
  for (const w of why) console.log(`  ${w}`)
  console.log(`section=${scope}`)
}
