// The WPBL search hook's chunk, loaded once and remembered: started by main.tsx on a `?search=`
// landing, read by WpblApp's lazy WpblSearch. Its own module, small and free of the section, so
// main.tsx can ask for the chunk at once rather than through WpblApp.
//
// WHY AT ONCE. The first render waits up to 3s for the section (main.tsx), and on a `?search=`
// landing for this chunk too, since the box opens with words in it. Asked for through WpblApp, the
// two downloads ran one after the other, which on CI's runner outlasted the 3s: the box opened over
// a page with no section under it, so no preview pane, and at 1440 the pane arriving moved everything
// in it 200px (the layout sweep, Dec 2, 2026). Side by side they take as long as the section alone.

type SearchModule = typeof import('./useWpblSearch')

let loaded: SearchModule | null = null

export const loadWpblSearch = (): Promise<SearchModule> => import('./useWpblSearch').then(m => (loaded = m))

/** The module, once it has arrived; null before. */
export const loadedWpblSearch = (): SearchModule | null => loaded
