/**
 * The scorer's pitch letters in words and in color, for the play-by-play's pitch line and the replay.
 *
 * THREE INKS PER CALL, each held to 4.5:1 where it is drawn. One mid-tone for everything measured
 * 1.0 to 2.1:1 in the play-by-play's tooltip (MUI's gray behind red, blue and purple text) and 3.0 to
 * 3.9:1 as a pip on the page in one theme or the other. `light` is for a light card, `dark` for a dark
 * one, which includes that tooltip in both themes.
 */
export const PITCH_CALLS: Record<string, { label: string; light: string; dark: string }> = {
  B: { label: 'Ball',            light: '#166534', dark: '#4ade80' }, // green
  K: { label: 'Called strike',   light: '#b91c1c', dark: '#f87171' }, // red
  S: { label: 'Swinging strike', light: '#b91c1c', dark: '#f87171' }, // red
  T: { label: 'Foul tip',        light: '#b91c1c', dark: '#f87171' }, // red: a strike, like S
  F: { label: 'Foul',            light: '#92400e', dark: '#fbbf24' }, // amber
  H: { label: 'Hit by pitch',    light: '#7e22ce', dark: '#d8b4fe' }, // purple
  P: { label: 'In play',         light: '#1d4ed8', dark: '#93c5fd' }, // blue
}
