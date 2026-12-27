import { NEWS_PAGE } from './paths'

/** Change the address without a new history entry: Back leaves the page, it does not step back
 *  through every pick. */
export function replaceAddress(address: string) {
  window.history.replaceState(window.history.state, '', address)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export const replaceSearch = (search: string) => replaceAddress(`${NEWS_PAGE}${search}`)
