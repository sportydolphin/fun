import { classifyPa } from './derive/matchups'
import type { WpblGamePlay } from './types'

// A batted ball's result as a box score names it ("Flyout", "Home run"), from its play's event.
// The radar's own hit_type ("FlyBall") says how the ball flew, not what came of it: a fly ball is
// an out, a double or a home run, and the board's readers asked which.

const LABELS: Record<string, string> = {
  single: 'Single', double: 'Double', triple: 'Triple', home_run: 'Home run',
  groundout: 'Groundout', flyout: 'Flyout', popup: 'Pop out', lineout: 'Lineout', foul_out: 'Foul out',
  fielders_choice: "Fielder's choice", sacrifice: 'Sac fly',
}

// The feed's catch-all `out` is mostly double plays and putouts at first, which its narrative names.
const outOf = (narrative: string | null | undefined): string =>
  /\binto (a )?(double|triple) play\b/i.test(narrative ?? '') ? (/triple/i.test(narrative ?? '') ? 'Triple play' : 'Double play')
    : /\bout at first\b/i.test(narrative ?? '') ? 'Groundout' : 'Out'

/** The play's result, or null when it is not a plate appearance this can name. */
export function ballOutcome(play: Pick<WpblGamePlay, 'event_type' | 'narrative'>): string | null {
  const et = play.event_type ?? ''
  if (LABELS[et]) return LABELS[et]
  if (et === 'out') return classifyPa(play) ? outOf(play.narrative) : null
  // The feed files a reached-on-error and an infield fly as `unknown`; classifyPa knows both.
  if (et === 'unknown' && classifyPa(play)) return /\berror\b/i.test(play.narrative ?? '') ? 'Reached on error'
    : /\binfield fly\b/i.test(play.narrative ?? '') ? 'Infield fly' : outOf(play.narrative)
  return null
}
