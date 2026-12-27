// How the build joins modules into files: whatever ALWAYS loads together is one file.
//
// WHY. Google gives up on a page that makes about 250 requests, and its live test and Request
// Indexing answer only "Something went wrong". Measured on Dec 26, 2026 with Google's own tool: a
// page making 246 was read, one making 253 was not, whatever the size of what it asked for. The
// bundler's own splitting makes a file for every distinct set of pages that share a module, 370 of
// them with 170 under 3 KB, so any WPBL page asked for about 212 scripts before a single row of
// data. Team, player and game pages went over the line with their data and pictures, and 8 of the
// sitemap's 400 pages were indexed. docs/LOADING.md, "Requests per page"; `npm run requests` counts.
//
// WHY THESE GROUPS. A WPBL page always loads everything WpblApp statically imports, and an MLB page
// everything MlbStats does, so joining those files costs a reader almost nothing. Joining by size instead
// (the bundler's `entriesAwareMergeThreshold`) got to fewer files by pulling code into the first
// load that the page never runs: 165 KB more of it, compressed, at the smallest useful setting.
//
// A module both a section and something outside it can reach gets the section's `-shared` file, and
// what WPBL's own lazy code takes from MLB's side (the stat-question parser and a few constants)
// gets `search`. Left in the section's file, one constant the search box reads from MLB brought all
// of MLB to every WPBL page (341 KB, Dec 26, 2026).
//
// NO CYCLES, which is what blanked the page when React and MUI were once split by hand. `vendor`
// and `app` are everything the entry reaches by static import, so nothing in them can import a
// later file; and React, MUI and emotion are all reached by the entry, so they stay in one file.
const norm = id => id.replace(/\\/g, '/')
const ROOTS = { entry: '/src/main.tsx', wpbl: '/src/wpbl/WpblApp.tsx', mlb: '/src/MlbStats.tsx' }

// Taken in this order. A group takes its modules' own imports with it, so a file must come after
// every file it may import: with `mlb` ahead of `mlb-shared`, it took the shared modules too.
const GROUPS = ['vendor', 'app', 'sections', 'search', 'wpbl-shared', 'mlb-shared', 'wpbl', 'mlb']

/** A function from a module's id to its file's name, or null to leave it to the bundler. */
export function classify(ids, getModuleInfo) {
  const root = {}
  for (const [name, end] of Object.entries(ROOTS)) {
    root[name] = ids.find(id => norm(id).endsWith(end))
    // Loud, because the quiet version is the 212 files coming back and nothing looking wrong.
    if (!root[name]) throw new Error(`[chunk-groups] ${end} is not in the build. Update ROOTS.`)
  }
  /** Everything `from` leads to, itself included. */
  const reach = (from, { dynamic = false, except = null } = {}) => {
    const seen = new Set()
    const stack = [from]
    while (stack.length) {
      const id = stack.pop()
      if (seen.has(id) || id === except) continue
      seen.add(id)
      const m = getModuleInfo(id)
      if (m) stack.push(...m.importedIds, ...(dynamic ? m.dynamicallyImportedIds : []))
    }
    return seen
  }
  const first = reach(root.entry)
  const wpbl = reach(root.wpbl), mlb = reach(root.mlb)
  const besidesWpbl = reach(root.entry, { dynamic: true, except: root.wpbl })
  const besidesMlb = reach(root.entry, { dynamic: true, except: root.mlb })
  const wpblLazy = reach(root.wpbl, { dynamic: true, except: root.mlb })
  const roots = new Set(Object.values(root))
  return id => {
    // The three keep files of their own: the entry has to, and the preload plugin and the budgets
    // look the sections up by theirs.
    if (roots.has(id)) return null
    if (first.has(id)) return norm(id).includes('/node_modules/') ? 'vendor' : 'app'
    if (wpbl.has(id) && mlb.has(id)) return 'sections'
    if (wpbl.has(id)) return besidesWpbl.has(id) ? 'wpbl-shared' : 'wpbl'
    if (mlb.has(id) && wpblLazy.has(id)) return 'search'
    if (mlb.has(id)) return besidesMlb.has(id) ? 'mlb-shared' : 'mlb'
    return null
  }
}

export function chunkGroups() {
  let ids = []
  let group = null
  return {
    name: 'chunk-groups',
    apply: 'build',
    buildStart() { ids = []; group = null },
    moduleParsed(m) { ids.push(m.id) },
    config: () => ({ build: { rolldownOptions: { output: { codeSplitting: { groups: GROUPS.map((name, i) => ({
      name: (id, ctx) => ((group ??= classify(ids, m => ctx.getModuleInfo(m)))(id) === name ? name : null),
      priority: GROUPS.length - i,
    })) } } } } }),
  }
}
