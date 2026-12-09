// Sizes as runs in the store's own order: "6 5/8–7 1/8, 7 5/8–8 1/4" rather than thirteen cap
// sizes in a row. Shared by the shop watcher's Discord messages (scripts/watch-wpbl-restock.mjs)
// and the Bluesky thread (src/wpbl/derive/blueskyShop.ts), so the two never describe the same
// restock two different ways.
//
// Runs rather than a list because the list is a paragraph on a cap (Dec 7, 2026: three lines of
// fractions per cap in the shop channel), and the runs show the gaps, which is what a buyer is
// looking for.
//
// Plain JS with no imports: the watcher runs on two installed packages and no bundler.

/** Shopify's placeholder on a product with no options. Means nothing to a reader. */
export const isNamedSize = (title) => !!title && title !== 'Default Title'

/**
 * The sizes marked `on`, as runs over `sizes` in order. A run of one or two is listed, three or
 * more is a range. Null when none is on, or there are no named sizes at all.
 *
 * @param {{ title: string | null, on: boolean }[]} sizes
 * @returns {string | null}
 */
export function sizeRuns(sizes) {
  const named = sizes.filter(s => isNamedSize(s.title))
  const runs = []
  let run = []
  for (const s of named) {
    if (s.on) run.push(s.title)
    else if (run.length) { runs.push(run); run = [] }
  }
  if (run.length) runs.push(run)
  if (!runs.length) return null
  return runs.map(r => {
    if (r.length === 1) return r[0]
    if (r.length === 2) return `${r[0]}, ${r[1]}`
    return `${r[0]}–${r[r.length - 1]}`
  }).join(', ')
}
