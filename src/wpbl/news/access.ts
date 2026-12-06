import { useIsAdmin } from '../../lib/admin'
import { useHasRole, useIsTester } from '../../lib/roles'

// Who sees WPBL NOW while it is a tester preview. COSMETIC, like every role gate in the client
// (src/lib/roles.ts): it decides what to draw, and the RLS policies decide what can be read.
// Every hook runs unconditionally, then the answers are OR'd, so the hook order never changes.
export function useNewsAccess(): { read: boolean; write: boolean; owner: boolean } {
  const owner = useIsAdmin()
  const tester = useIsTester()
  const writer = useHasRole('writer')
  return { read: owner || tester || writer, write: owner || writer, owner }
}
