/**
 * A height in inches as a player page prints it: `5' 6"`, the form MLB's StatsAPI sends and the
 * MLB band prints, so the two sections' bands read alike. A space after the feet mark, as StatsAPI
 * has it. Null for no height, or for a number no listed player could have.
 */
export function formatHeight(inches: number | null | undefined): string | null {
  if (inches == null || !Number.isFinite(inches) || inches < 48 || inches > 96) return null
  const whole = Math.round(inches)
  return `${Math.floor(whole / 12)}' ${whole % 12}"`
}
