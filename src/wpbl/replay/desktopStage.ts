// Where each box of the replay goes on a desktop, so that the whole of it and the player's bar are on
// screen at once. Before this (Dec 25, 2026) the page was twice the height of a laptop's window, and the
// bar covered the foot of the field at every size.
//
// WORKED OUT, NOT LEFT TO CSS: the field and the video each have a shape to keep, so the width one of them
// can use depends on the height left over by the others. Every box is placed by itself in one parent, so
// no change of size ever moves the video's frame, which would start the broadcast over.

export const FIELD_SHAPE = 480 / 424
export const GAP = 12
/** The bar's height, in rem: the same with the odds behind it and without. */
export const BAR = 3.6
/** Smaller than this, in rem, the boxes go one after another down the page. */
const MIN_W = 48, MIN_H = 23

export interface Place { x: number; y: number; w: number; h: number }
export interface Stage {
  score: Place
  /** The field's card, the width the field is drawn at in it, and what just happened under it or beside it. */
  field: Place
  fieldW: number
  words: 'under' | 'beside'
  /** Their height, under it. */
  wordsH: number
  atBat: Place
  picture: Place | null
  /** Null where the odds are drawn behind the bar. */
  odds: Place | null
  notes: Place | null
}

/** Heights in rem, which is 20px on a desktop: they hold type. */
const SCORE = 6, AT_BAT = 11.6, ODDS = 7.5
/** Beside the field, the width the words take. */
export const WORDS_W = 11
/** Narrower than this the at-bat's people go over the zone, given the height; without it they lose their
 *  portraits. Under `PITCH_TYPES` the pitches lose their types, and under `SHORT_SCORE` the line score has
 *  the teams' abbreviations. */
export const AT_BAT_W = 31.5, AT_BAT_STACK = 17, PITCH_TYPES = 34, SHORT_SCORE = 27
/** A card narrower than this has its play in smaller type. */
export const SMALL_WORDS = 28
/** A field narrower than this spaces its names as a phone does. */
export const SMALL_FIELD = 22

/** The room for the boxes, bar and all: what is left of the window under `top`, or the whole window under
 *  the site's header where that is too little, and never so tall that it is mostly empty grass. */
export const stageHeight = ({ window: vh, top, header, width, rem, video }: { window: number; top: number; header: number; width: number; rem: number; video: boolean }) =>
  Math.floor(Math.min(Math.max(vh - top, Math.min(vh - header - 8, (video ? 30.5 : 27.5) * rem)), 0.76 * width))

/** Null where they do not fit. `h` leaves out the bar. */
export function arrange({ w, h, rem, video, notes }: { w: number; h: number; rem: number; video: boolean; notes: boolean }): Stage | null {
  if (w < MIN_W * rem || h < MIN_H * rem) return null
  const score = SCORE * rem, atBat = AT_BAT * rem

  // Two lines of a play and two of its runners in a narrow card; with the notes, a scorer's quote too.
  const wordsIn = (width: number) => (notes ? 7 : width < SMALL_WORDS * rem ? 5.4 : 4.5) * rem

  if (!video) {
    const words = wordsIn(Math.min(0.54 * w, h * FIELD_SHAPE - 5 * rem))
    const fieldW = Math.floor(Math.min((h - words) * FIELD_SHAPE, 0.54 * w))
    const x = fieldW + GAP, side = w - x, y = score + GAP
    const left = h - y - GAP - (side < AT_BAT_W * rem ? AT_BAT_STACK * rem : atBat)
    // The at-bat takes what the box under it does not.
    const under = left < ODDS * rem ? 0 : Math.min(left, 18 * rem, Math.max(ODDS * rem, 0.45 * (h - y - GAP)))
    const last: Place | null = under ? { x, y: h - under, w: side, h: under } : null
    return {
      score: { x, y: 0, w: side, h: score },
      field: { x: 0, y: 0, w: fieldW, h }, fieldW, words: 'under', wordsH: words,
      atBat: { x, y, w: side, h: h - y - (under ? under + GAP : 0) },
      picture: null, odds: notes ? null : last, notes: notes ? last : null,
    }
  }

  const pictureW = Math.floor(Math.min((h - GAP - atBat) * 16 / 9, 0.62 * w)), pictureH = Math.floor(pictureW * 9 / 16)
  const x = pictureW + GAP, side = w - x
  const row = { y: pictureH + GAP, h: h - pictureH - GAP }
  // Under a wide video the at-bat shares its row; under a narrow one the notes have it to themselves.
  const shared = pictureW >= 47 * rem
  const wide = shared ? Math.floor(0.64 * (pictureW - GAP)) : pictureW
  const second: Place | null = shared ? { x: wide + GAP, ...row, w: pictureW - wide - GAP } : null
  const moved = notes && !shared
  const y = score + GAP, fieldH = h - y - (moved ? atBat + GAP : 0)
  // Notes under a narrow video leave a short window no room for a field worth drawing.
  if (moved && fieldH < 13 * rem) return null
  const words = wordsIn(side)
  const under = Math.min((fieldH - words) * FIELD_SHAPE, side), beside = Math.min(fieldH * FIELD_SHAPE, side - WORDS_W * rem)
  const aside = beside > 1.1 * under
  return {
    score: { x, y: 0, w: side, h: score },
    field: { x, y, w: side, h: fieldH }, fieldW: Math.floor(aside ? beside : under), words: aside ? 'beside' : 'under', wordsH: words,
    atBat: moved ? { x, y: h - atBat, w: side, h: atBat } : { x: 0, ...row, w: wide },
    picture: { x: 0, y: 0, w: pictureW, h: pictureH },
    odds: notes ? null : second, notes: notes ? second ?? { x: 0, ...row, w: pictureW } : null,
  }
}
