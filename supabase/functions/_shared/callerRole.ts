// Which project key a request came with, for the functions only our own jobs may run.
//
// Supabase verifies a bearer token's SIGNATURE before a handler runs, but the public anon key is a
// valid project JWT too, and it ships in the browser bundle. So a function that spends an outside
// allowance or writes on the service role has to read the role itself.
//
// Deliberately NOT a comparison against SUPABASE_SERVICE_ROLE_KEY. The cron jobs send the key
// stashed in Vault, and a rotated key leaves the two valid but no longer identical, which is a 401
// on a scheduled job whose credentials are correct. The claim survives rotation.

/** The `role` claim out of an Authorization header, or null. The signature is not checked here:
 *  Supabase already did (`verify_jwt`), so a function using this must never deploy with
 *  `--no-verify-jwt`. Anything malformed is null. */
export function callerRole(authHeader: string | null): string | null {
  const payload = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim().split('.')[1]
  if (!payload) return null
  try {
    const role = (JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: unknown } | null)?.role
    return typeof role === 'string' ? role : null
  } catch {
    return null
  }
}

/** True for our own jobs: the cron, the drift check's repair, a person with the service key. */
export const isServiceRole = (req: Request): boolean =>
  callerRole(req.headers.get('Authorization')) === 'service_role'
