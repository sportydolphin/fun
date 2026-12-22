import { NEWS_PAGE } from './paths'

/** Change the news page's query without a new history entry: Back leaves the page, it does not step
 *  back through every pick. */
export function replaceSearch(search: string) {
  window.history.replaceState(window.history.state, '', `${NEWS_PAGE}${search}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
