// The one module that imports Vega's runtime, loaded with `import()` from the admin Visuals tab
// only. Keeping both libraries behind this file puts them in a single chunk named after it
// (`vegaRuntime-*.js`), which `.size-limit.js` budgets on its own: they are about the size of
// everything a reader downloads, and no reader ever fetches them. Import it statically from
// anywhere a reader goes and the first load budget fails, as it should.
import { compile, type TopLevelSpec } from 'vega-lite'
import { parse, View } from 'vega'

/** The chart drawn to a canvas at the spec's own pixel size. No DOM, no tooltips: a picture. */
export async function renderChart(spec: TopLevelSpec): Promise<HTMLCanvasElement> {
  const view = new View(parse(compile(spec).spec), { renderer: 'none' })
  try {
    return await view.toCanvas(1) as unknown as HTMLCanvasElement
  } finally {
    view.finalize()
  }
}
