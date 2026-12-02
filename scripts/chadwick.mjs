/**
 * chadwick.mjs: read RetroWPBL's event files with Chadwick, the reference Retrosheet parser.
 *
 * WHY CHADWICK AND NOT OUR OWN. RetroWPBL writes standard Retrosheet event files, and Retrosheet's
 * grammar is large and full of cases a hand-written reader gets wrong without noticing: `G5+` is a
 * hard ground ball and not a second event, `1XH(96E2)` is a runner safe on an error and not out,
 * `54(1)` leaves the batter on first. A first reader written here got all three wrong on Dec 1,
 * 2026. Chadwick (chadwickbureau/chadwick, GPL) is what Retrosheet's own users parse with, and its
 * `cwevent` turns each play into the standard expanded fields: event type, runner destinations,
 * RBI, outs, the base runners before the play, the batted-ball type, the plate appearance's pitch
 * counts. Every job here reads those fields rather than the event text.
 *
 * WHERE IT RUNS. Only in the sync, which stores its output in wpbl_retro_events, so nothing else
 * needs Chadwick installed. CI builds the pinned release from source (see the retro sync workflow);
 * a laptop points CHADWICK_BIN at a folder holding `cwevent`.
 */

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { splitCsv } from './sync-wpbl-retro.mjs'
import { RAW, fetchText, listRepoDir, retroSeasons, eventFilesFor } from './check-wpbl-retro-stats.mjs'

const run = promisify(execFile)

/** The pinned release the workflow builds; keep the two in step. */
export const CHADWICK_VERSION = '0.11.0'

/** The cwevent executable: CHADWICK_BIN's, else whatever is on the PATH. */
export function cweventPath(env = process.env) {
  const dir = env.CHADWICK_BIN
  if (!dir) return 'cwevent'
  return path.join(dir, process.platform === 'win32' ? 'cwevent.exe' : 'cwevent')
}

/**
 * cwevent's CSV, with its field-name header row, into one object per event keyed by those names
 * (`GAME_ID`, `EVENT_CD`, `RUN1_DEST_ID`, ...). Chadwick's own names, so a reader can look any of
 * them up in its documentation.
 */
export function parseCwevent(csv) {
  const lines = csv.split(/\r?\n/).filter(Boolean)
  if (!lines.length) return []
  const header = splitCsv(lines[0])
  return lines.slice(1).map(line => {
    const cells = splitCsv(line)
    const row = {}
    header.forEach((h, i) => { row[h] = cells[i] ?? '' })
    return row
  })
}

/**
 * Every season's input for cwevent, by year: its event files, regular season and postseason, and
 * the `TEAM<year>` and `<team><year>.ROS` files cwevent needs beside them.
 *
 * A file missing from the CURRENT season is a transcription not started yet and is left out, the
 * rule `fetchSeasonFiles` follows; a missing file from an earlier season fails the run.
 */
export async function fetchChadwickInputs({ now = new Date(), get = fetchText, list = listRepoDir } = {}) {
  const current = now.getUTCFullYear()
  const [post, rosters] = await Promise.all([list('alldata/postseason'), list('alldata/rosters')])
  const out = {}
  for (const year of retroSeasons(now)) {
    const y = String(year)
    const want = [
      ...eventFilesFor(year).map(n => `events/${n}`),
      ...post.filter(n => n.startsWith(y) && /\.EVE$/i.test(n)).map(n => `postseason/${n}`),
      ...rosters.filter(n => n.endsWith(`${y}.ROS`)).map(n => `rosters/${n}`),
      `teams/TEAM${y}`,
    ]
    const files = {}
    await Promise.all(want.map(async (p) => {
      try { files[p.split('/')[1]] = await get(`${RAW}/${p}`) } catch (err) {
        if (year === current && err?.status === 404) return
        throw err
      }
    }))
    if (Object.keys(files).some(n => /\.EV[A-Z]$/i.test(n))) out[year] = files
  }
  return out
}

/**
 * Run cwevent over a season's files and return every event.
 *
 * `files` maps a file name to its text: the event files (`2026BSH.EVW`, `2026FIN.EVE`), plus the
 * season's `TEAM2026` and `*.ROS` rosters, which cwevent reads for team and player details and
 * refuses to run without. Written to a fresh temporary folder, parsed, and the folder removed.
 * Every standard field (-f 0-96) and every extended one (-x 0-66).
 */
export async function runCwevent(files, year, { bin = cweventPath() } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chadwick-'))
  try {
    // CRLF, as Retrosheet distributes its own files. GitHub serves RetroWPBL's with LF, and
    // cwevent 0.11.0's Windows build reads an LF file's first game and silently stops (80 events
    // of 646 on Dec 1, 2026). Every build reads CRLF.
    for (const [name, text] of Object.entries(files)) {
      await fs.writeFile(path.join(dir, name), text.replace(/\r?\n/g, '\r\n'))
    }
    const events = Object.keys(files).filter(n => /\.EV[A-Z]$/i.test(n)).sort()
    const out = []
    for (const ev of events) {
      const { stdout } = await run(bin, ['-Q', '-y', String(year), '-n', '-f', '0-96', '-x', '0-66', ev],
        { cwd: dir, maxBuffer: 64 * 1024 * 1024 })
      for (const row of parseCwevent(stdout)) out.push({ ...row, FILE: ev })
    }
    return out
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}
