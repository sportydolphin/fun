import { Suspense, lazy } from 'react'
import { useNewsAccess } from './access'

const NewsAbout = lazy(() => import('./NewsAbout'))

/** NewsAbout for whoever may read the news, and neither its code nor its read for anyone else. */
export function NewsAboutSlot(props: { kind: 'player' | 'team'; id: string }) {
  return useNewsAccess().read ? <Suspense fallback={null}><NewsAbout {...props} /></Suspense> : null
}
