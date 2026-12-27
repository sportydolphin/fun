import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { isChunkLoadError, reloadForNewBuild, entryScriptIn, loadFullyOnNextNavigation, installStaleBuildRecovery, runningBuild, withLoadTimeout } from '../lib/staleBuild'
import { AppErrorBoundary } from '../AppErrorBoundary'

const track = vi.hoisted(() => vi.fn())
vi.mock('../lib/analytics', () => ({ track, dropUnconfirmedEvents: vi.fn(), EVENTS: { APP_ERROR: 'app_error', APP_UPDATED: 'app_updated' } }))

// A page left open across a deploy asks for lazy chunks the new build no longer has. Before this,
// the rejected import unmounted the whole app: a blank screen until the reader reloaded by hand.

const reload = vi.fn()
const assign = vi.fn()
beforeEach(() => {
  sessionStorage.clear()
  reload.mockReset()
  assign.mockReset()
  track.mockReset()
  vi.stubGlobal('location', { ...window.location, href: 'http://x.test/wpbl', reload, assign })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('isChunkLoadError', () => {
  it('knows each engine’s wording for a failed chunk', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js'))).toBe(true)
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
  })
  it('leaves every other error alone', () => {
    expect(isChunkLoadError(new TypeError('Cannot read properties of undefined'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
  })
})

describe('reloadForNewBuild', () => {
  // A chunk that fails for another reason (offline, a broken deploy) fails again after the
  // reload, and reloading on every failure would loop forever.
  it('reloads once, then refuses inside the window', () => {
    expect(reloadForNewBuild()).toBe(true)
    expect(reloadForNewBuild()).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

function Throws({ error }: { error: Error }): never { throw error }

describe('AppErrorBoundary', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('reloads for a stale chunk instead of going blank', () => {
    render(<AppErrorBoundary><Throws error={new TypeError('Failed to fetch dynamically imported module: /assets/x.js')} /></AppErrorBoundary>)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert').textContent).toContain('Loading the latest version')
  })

  it('offers a button when the reload has already been tried', () => {
    sessionStorage.setItem('sd_stale_build_reload_at', String(Date.now()))
    render(<AppErrorBoundary><Throws error={new TypeError('Failed to fetch dynamically imported module: /assets/x.js')} /></AppErrorBoundary>)
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByText('The site was just updated')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
  })

  it('never renders blank for any other crash', () => {
    render(<AppErrorBoundary><Throws error={new Error('boom')} /></AppErrorBoundary>)
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByText('Something went wrong')).toBeTruthy()
  })
})

// A crash in one board must cost that board, not the page: the toolbar and nav live outside the
// inline boundary, and moving to another path clears it.
describe('AppErrorBoundary, inline', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  function Page({ broken }: { broken: boolean }) {
    if (broken) throw new Error('boom')
    return <p>the other page</p>
  }

  it('keeps what is outside it, and clears when the key moves on', () => {
    const { rerender } = render(
      <div><nav>toolbar</nav><AppErrorBoundary inline resetKey="/wpbl/stats"><Page broken /></AppErrorBoundary></div>)
    expect(screen.getByText('toolbar')).toBeTruthy()
    expect(screen.getByText('Something went wrong')).toBeTruthy()
    rerender(<div><nav>toolbar</nav><AppErrorBoundary inline resetKey="/wpbl/schedule"><Page broken={false} /></AppErrorBoundary></div>)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('the other page')).toBeTruthy()
  })
})

// Seeing the deploy before the click: the page re-reads index.html when the tab comes back, and a
// changed entry script turns the next in-app navigation into a full load.
describe('seeing a new build coming', () => {
  it('reads the entry script out of an index.html', () => {
    expect(entryScriptIn('<head><script type="module" crossorigin src="/assets/index-8qwnzGSV.js"></script>')).toBe('/assets/index-8qwnzGSV.js')
    expect(entryScriptIn('<p>no script</p>')).toBeNull()
  })

  it('turns the next navigation into a page load, and says so after it lands', () => {
    const original = window.history.pushState
    try {
      loadFullyOnNextNavigation()
      window.history.pushState({}, '', '/wpbl/stats')
      expect(assign).toHaveBeenCalledWith('http://x.test/wpbl/stats')
      // After the load, the arrival is reported once.
      installStaleBuildRecovery()
      expect(track).toHaveBeenCalledWith('app_updated', { via: 'navigation' })
    } finally {
      window.history.pushState = original
    }
  })
})

describe('reporting an error screen', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('says which layer drew it and drops query strings from the message', () => {
    render(<AppErrorBoundary inline where="tab"><Throws error={new Error('bad /api/x?token=abc123 here')} /></AppErrorBoundary>)
    expect(track).toHaveBeenCalledWith('app_error', { kind: 'crash', where: 'tab', message: 'bad /api/x here', build: null })
  })

  // Every reader crash Oct 13 to 15, 2026: the preloadError listener canceled the chunk error and
  // started the reload, so Vite resolved the import with undefined and lazy() threw on `.default`.
  it('waits out a reload already under way instead of reporting what lazy() throws meanwhile', () => {
    installStaleBuildRecovery()
    const e = new Event('vite:preloadError', { cancelable: true })
    window.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    render(<AppErrorBoundary where="page"><Throws error={new TypeError("can't access property \"default\", e._result is undefined")} /></AppErrorBoundary>)
    expect(track).not.toHaveBeenCalledWith('app_error', expect.anything())
    expect(screen.getByRole('alert').textContent).toContain('Loading the latest version')
  })

  it('does not report a stale chunk it could reload', () => {
    render(<AppErrorBoundary><Throws error={new TypeError('Failed to fetch dynamically imported module: /assets/x.js')} /></AppErrorBoundary>)
    expect(track).not.toHaveBeenCalledWith('app_error', expect.anything())
  })
})

// A chunk caught by the phone suspending the app can hang with no error, and lazy() waits forever.
describe('withLoadTimeout', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('fails a load that never answers', async () => {
    const load = withLoadTimeout(() => new Promise(() => {}), 3000)
    const failed = expect(load).rejects.toThrow('Timed out')
    await vi.advanceTimersByTimeAsync(3000)
    await failed
  })

  // It must stay out of the automatic reload, or a slow connection times out and reloads forever.
  it('is not treated as a stale chunk', () => {
    expect(isChunkLoadError(new Error('Timed out loading a section'))).toBe(false)
  })

  it('does not count time the page is hidden', async () => {
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    let settled = false
    void withLoadTimeout(() => new Promise(() => {}), 1000).catch(() => { settled = true })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(settled).toBe(false)
    hidden.mockReturnValue('visible')
    await vi.advanceTimersByTimeAsync(1000)
    expect(settled).toBe(true)
    hidden.mockRestore()
  })

  it('passes through a load that answers', async () => {
    await expect(withLoadTimeout(() => Promise.resolve('chunk'))).resolves.toBe('chunk')
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('runningBuild', () => {
  // On every app_error, so a crash names the deploy that shipped it and a dev server's names none.
  afterEach(() => { vi.unstubAllEnvs(); document.querySelectorAll('script[data-test-entry]').forEach(n => n.remove()) })

  it('names the entry script a production page is running', () => {
    vi.stubEnv('PROD', true)
    const s = document.createElement('script')
    s.type = 'module'; s.src = '/assets/index-B3x9kQ1a.js'; s.dataset.testEntry = ''
    document.head.appendChild(s)
    expect(runningBuild()).toBe('index-B3x9kQ1a')
  })
  it('is null outside a production build', () => {
    vi.stubEnv('PROD', false)
    expect(runningBuild()).toBeNull()
  })
})
