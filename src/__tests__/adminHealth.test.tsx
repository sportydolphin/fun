import { describe, it, expect } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import {
  payrollStatus, ingestStatus, trackingStatus, validationStatus, heartbeatStatus,
  healthStatuses, HealthStrip, HealthGroup, WpblValidationChip, type OpsHealth,
} from '../AdminPanel'
import { HEARTBEAT_CHECKS } from '../../shared/adminHealth'

// The four pipelines report their state through these functions, and the state is the whole
// feature: /admin is the only place any of them is visible, and none of the four jobs fails
// loudly. A threshold that reads "Fresh" for a job that stopped two days ago is indistinguishable
// from a healthy site, which is why these are pure and tested rather than eyeballed in the UI.

const minsAgo  = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60_000).toISOString()

const ingest = (over: Partial<Parameters<typeof ingestStatus>[0]> = {}) => ({
  ran_at: minsAgo(1), ok: true, mode: 'active', games: 3, boxscores: 6, error_count: 0, ...over,
})
const tracking = (over: Partial<Parameters<typeof trackingStatus>[0]> = {}) => ({
  last_tracked_game_date: '2026-08-02', tracked_game_count: 2,
  last_final_game_date: '2026-08-19', last_checked_at: hoursAgo(2), last_advanced_at: null, ...over,
})
const validation = (over: Partial<Parameters<typeof validationStatus>[0]> = {}) => ({
  ran_at: hoursAgo(2), ok: true, new_findings: 0, total_findings: 57, ...over,
})

describe('ingestStatus', () => {
  it('is fresh while the two-minute cron is keeping up', () => {
    expect(ingestStatus(ingest())).toEqual({ tone: 'ok', label: 'Fresh' })
  })

  it('goes stale past six minutes, which is three missed runs', () => {
    expect(ingestStatus(ingest({ ran_at: minsAgo(7) }))).toEqual({ tone: 'warn', label: 'Stale' })
  })

  it('away from a game it allows the six-hour cadence, and goes stale past that', () => {
    expect(ingestStatus(ingest({ ran_at: hoursAgo(5.9) }), false)).toEqual({ tone: 'ok', label: 'Fresh' })
    expect(ingestStatus(ingest({ ran_at: hoursAgo(8) }), false)).toEqual({ tone: 'warn', label: 'Stale' })
  })

  it('stays strict when the schedule could not be read', () => {
    expect(ingestStatus(ingest({ ran_at: hoursAgo(2) }), undefined)).toEqual({ tone: 'warn', label: 'Stale' })
    expect(ingestStatus(ingest({ ran_at: hoursAgo(2) }), true)).toEqual({ tone: 'warn', label: 'Stale' })
  })

  it('reports per-game errors even on a run that succeeded overall', () => {
    expect(ingestStatus(ingest({ error_count: 2 }))).toEqual({ tone: 'warn', label: 'Errors' })
  })

  it('a failed run outranks everything else', () => {
    expect(ingestStatus(ingest({ ok: false, error_count: 2, ran_at: minsAgo(90) })))
      .toEqual({ tone: 'bad', label: 'Failed' })
  })
})

describe('validationStatus', () => {
  it('is clean with a recent run and nothing new', () => {
    expect(validationStatus(validation())).toEqual({ tone: 'ok', label: 'Clean' })
  })

  it('counts new findings rather than just saying something is wrong', () => {
    expect(validationStatus(validation({ new_findings: 3 }))).toEqual({ tone: 'warn', label: '3 new' })
  })

  it('a missing run outranks new findings: stale is the state that matters', () => {
    expect(validationStatus(validation({ ran_at: hoursAgo(30), new_findings: 3 })))
      .toEqual({ tone: 'warn', label: 'Stale' })
  })

  it('tolerates a cron that slips an hour', () => {
    expect(validationStatus(validation({ ran_at: hoursAgo(25) }))).toEqual({ tone: 'ok', label: 'Clean' })
  })

  it('a failed run outranks findings', () => {
    expect(validationStatus(validation({ ok: false, new_findings: 9 }))).toEqual({ tone: 'bad', label: 'Failed' })
  })

  // The chip is what the state is actually seen through, so one render proves the wiring.
  it('reaches the screen through WpblValidationChip', () => {
    render(<WpblValidationChip run={validation({ new_findings: 3 })} />)
    expect(screen.getByText('3 new')).toBeInTheDocument()
  })
})

describe('trackingStatus', () => {
  it('is deliberately neutral, not red, while the league is behind', () => {
    // Behind is the expected state for weeks. Red here would train the eye to ignore the row.
    expect(trackingStatus(tracking())).toEqual({ tone: 'idle', label: '17d behind' })
  })

  it('turns green when the league catches up, which is the thing being watched for', () => {
    expect(trackingStatus(tracking({ last_tracked_game_date: '2026-08-19' })))
      .toEqual({ tone: 'ok', label: 'Current' })
  })

  it('flags OUR watcher going missing, at a laxer 50h than the nightly validator', () => {
    expect(trackingStatus(tracking({ last_checked_at: hoursAgo(60) })))
      .toEqual({ tone: 'warn', label: 'Watcher stale' })
    expect(trackingStatus(tracking({ last_checked_at: hoursAgo(30) })).label).not.toBe('Watcher stale')
  })
})

describe('payrollStatus', () => {
  it('is fresh inside a day and a bit, stale after', () => {
    expect(payrollStatus(hoursAgo(4))).toEqual({ tone: 'ok', label: 'Fresh' })
    expect(payrollStatus(hoursAgo(48))).toEqual({ tone: 'warn', label: 'Stale' })
  })
})

const EMPTY: OpsHealth = {
  payroll: null, ingest: null, validation: null, tracking: null,
  predictions: null, heartbeats: [], loading: false, reload: () => {},
}

describe('healthStatuses', () => {
  it('never reports a pipeline that has not run as ok', () => {
    // "Not yet run" and "ran and was fine" are different answers. Collapsing them is how a
    // job that never started would read green. The heartbeat jobs follow the same rule: no row
    // yet is idle, not ok.
    const rows = healthStatuses(EMPTY)
    expect(rows).toHaveLength(4 + HEARTBEAT_CHECKS.length)
    expect(rows.every(r => r.tone === 'idle')).toBe(true)
    expect(rows.slice(0, 4).map(r => r.key)).toEqual(['ingest', 'trackman', 'scoring', 'payrolls'])
    for (const c of HEARTBEAT_CHECKS) expect(rows.find(r => r.key === c.job)?.tone).toBe('idle')
  })

  it('carries each pipeline its own state', () => {
    const rows = healthStatuses({ ...EMPTY, ingest: ingest({ ok: false }), validation: validation() })
    expect(rows.find(r => r.key === 'ingest')).toMatchObject({ tone: 'bad', label: 'Failed' })
    expect(rows.find(r => r.key === 'scoring')).toMatchObject({ tone: 'ok', label: 'Clean' })
  })

  it('surfaces a failed heartbeat job in the strip', () => {
    const job = HEARTBEAT_CHECKS[0].job
    const rows = healthStatuses({ ...EMPTY, heartbeats: [{ job, ran_at: new Date().toISOString(), ok: false }] })
    expect(rows.find(r => r.key === job)).toMatchObject({ tone: 'bad', label: 'Failed' })
  })
})

describe('heartbeatStatus', () => {
  const check = { job: 'j', label: 'Job', maxAgeMs: 30 * 60 * 60_000 }
  const fresh = new Date().toISOString()
  it('is fresh on a recent successful beat', () => {
    expect(heartbeatStatus({ job: 'j', ran_at: fresh, ok: true }, check)).toEqual({ tone: 'ok', label: 'Fresh' })
  })
  it('is failed when the run reported failure', () => {
    expect(heartbeatStatus({ job: 'j', ran_at: fresh, ok: false }, check)).toMatchObject({ tone: 'bad', label: 'Failed' })
  })
  it('is stale past the job cadence', () => {
    const old = new Date(Date.now() - 40 * 60 * 60_000).toISOString()
    expect(heartbeatStatus({ job: 'j', ran_at: old, ok: true }, check)).toEqual({ tone: 'warn', label: 'Stale' })
  })
  it('never calls a failure-only job (null maxAgeMs) stale', () => {
    const old = new Date(Date.now() - 1000 * 60 * 60_000).toISOString()
    expect(heartbeatStatus({ job: 'j', ran_at: old, ok: true }, { ...check, maxAgeMs: null }))
      .toEqual({ tone: 'ok', label: 'Fresh' })
  })
})

describe('HealthStrip', () => {
  it('draws no status while the read is in flight, rather than a row of idle pills', () => {
    // Gray "Not yet run" on every page load would be a lie that resolves itself, and the eye would
    // learn to skip the strip before it ever said anything true. The box keeps its place.
    render(<HealthStrip health={{ ...EMPTY, loading: true }} onOpen={() => {}} />)
    expect(screen.getByText('Pipelines')).toBeInTheDocument()
    expect(screen.queryByText('All fine')).not.toBeInTheDocument()
    expect(screen.queryByText(/not run yet/)).not.toBeInTheDocument()
  })

  it('says all fine in one pill when nothing needs a look, and counts the rest', () => {
    render(<HealthStrip health={{ ...EMPTY, ingest: ingest() }} onOpen={() => {}} />)
    expect(screen.getByText('All fine')).toBeInTheDocument()
    expect(screen.getByText(/^1 fresh · \d+ not run yet/)).toBeInTheDocument()
  })

  it('names only the pipelines that need a look', () => {
    render(<HealthStrip health={{ ...EMPTY, ingest: ingest({ ok: false }) }} onOpen={() => {}} />)
    expect(screen.getByText('Ingest')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.queryByText('TrackMan')).not.toBeInTheDocument()
    expect(screen.queryByText('All fine')).not.toBeInTheDocument()
  })
})

describe('HealthGroup', () => {
  it('shows every pipeline even when its table is empty', () => {
    render(<HealthGroup health={EMPTY} />)
    for (const label of ['WPBL ingest', 'TrackMan publishing', 'Scoring check', 'MLB payrolls']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
  })

  it('leads with what failed, then what is stale, and keeps healthy jobs behind a count', () => {
    render(<HealthGroup health={{ ...EMPTY, ingest: ingest(), validation: validation({ new_findings: 2 }), tracking: null,
      heartbeats: [{ job: HEARTBEAT_CHECKS[0].job, ran_at: minsAgo(1), ok: false, detail: 'boom' }] }} />)
    const failed = screen.getByText(HEARTBEAT_CHECKS[0].label), stale = screen.getByText('Scoring check')
    expect(failed.compareDocumentPosition(stale) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('WPBL ingest')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 running normally' }))
    expect(screen.getByText('WPBL ingest')).toBeInTheDocument()
  })
})
