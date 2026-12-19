// The site changelog, newest first. Split out of ./version.ts so it stays out of the entry
// chunk. See the note there. Loaded on demand when the "What's New" dialog opens.
// Only the newest releases live here; older ones are archived under ./changelog/ by minor-version
// range and appended below, so a new entry is a small edit at the top of a small file. When this
// list passes 1.449.x, move 1.400 to 1.449 into its own archive file the same way.
//
// ONLY THE NEWEST ARCHIVE COMES WITH THE DIALOG. The dialog opens on five days, and this file
// alone cannot fill them, so 1.350 to 1.399 rides along; the older archives (about 230 KB and up
// of prose, most of the dialog's chunk) load when a reader asks for earlier updates. Until
// Oct 15, 2026 every archive was a static import here, and the dialog's chunk was 80 KB gzipped.
import type { ChangelogEntry } from './version'
import { ENTRIES as v1_350 } from './changelog/v1.350-1.399'

/** Every release older than CHANGELOG holds, newest first. */
export async function loadOlderChangelog(): Promise<ChangelogEntry[]> {
  const [v1_300, v1_250, v1_200, v1_150, v1_100, v1_050, v1_000] = await Promise.all([
    import('./changelog/v1.300-1.349'),
    import('./changelog/v1.250-1.299'),
    import('./changelog/v1.200-1.249'),
    import('./changelog/v1.150-1.199'),
    import('./changelog/v1.100-1.149'),
    import('./changelog/v1.050-1.099'),
    import('./changelog/v1.000-1.049'),
  ])
  return [...v1_300.ENTRIES, ...v1_250.ENTRIES, ...v1_200.ENTRIES, ...v1_150.ENTRIES, ...v1_100.ENTRIES, ...v1_050.ENTRIES, ...v1_000.ENTRIES]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.401.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'WPBL: Strike zone chart on player pages',
        full:  "A hitter's player page has a Strike zone chart: Hard-hit%, exit velocity or Swing% across the plate, against the league for batters on the same side or against the hitter's own average. Each spot is pulled toward the league where the hitter saw few pitches, and faded there. Shown for hitters with 26 balls in play or 150 pitches from one side.",
      },
    ],
  },
  {
    version: '1.400.0',
    date:    '2026-12-19',
    changes: [
      {
        short: 'Search: games by date',
        full:  'Type a date, such as "aug 30", "8/30" or "games on August 30th", and search lists that day\'s games. On a day with no games it names the game days before and after. A player\'s name with a date, such as "Whitmore aug 30", shows that player\'s line from the game.',
      },
    ],
  },
  ...v1_350,
]
