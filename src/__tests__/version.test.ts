// THE TOOLBAR'S VERSION IS THE CHANGELOG'S NEWEST. Three releases (v1.295.0 to v1.297.0, Dec 1, 2026)
// added their changelog entries and left APP_VERSION at 1.294.0, so the footer named an old release
// and the What's new dot never lit for them. Nothing failed; this does.

import { describe, expect, it } from 'vitest'
import { APP_VERSION } from '../version'
import { CHANGELOG } from '../changelog'

describe('the site version', () => {
  it('is the newest changelog entry', () => {
    expect(APP_VERSION).toBe(CHANGELOG[0].version)
  })
})
