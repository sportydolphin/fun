// A QUESTION TYPED TWICE IS ONE QUESTION. Readers paste over what they typed or press a key that
// fills the box again, and the box searched the doubled text: "whitmorewhitmore", "alexia jorge alexia
// jorge" and "most double plays grounded into double p" each found nothing (readers' misses, Dec 2026).
// The repeat says nothing the first copy did not, so it is dropped before any reader sees the text.
//
// Three shapes, and only these: one word glued to itself (four letters or more, so "hrhr" is not
// read as anything), the whole text twice, and a tail of two or more words that starts the words
// again ("double p" after "double plays"), the last of them a prefix of its twin. One word repeated at
// the end is left alone: "home runs at home" means what it says.

const MIN_GLUED = 4

/** `text` with a repeat of itself dropped, or `text` unchanged. Spacing outside the repeat is kept. */
export function unrepeated(text: string): string {
  const trimmed = text.trim()
  const glued = /^(\S{4,})\1$/iu.exec(trimmed)
  if (glued && glued[1].length >= MIN_GLUED) return glued[1]
  const words = trimmed.split(/\s+/)
  const n = words.length
  if (n < 2) return text
  const lower = words.map(w => w.toLowerCase())
  // The whole text twice: "alexia jorge alexia jorge".
  if (n % 2 === 0 && lower.slice(0, n / 2).join(' ') === lower.slice(n / 2).join(' ')) return words.slice(0, n / 2).join(' ')
  // A tail that starts the words again, its last word still being typed: "... double plays ... double p".
  for (let k = Math.floor(n / 2); k >= 2; k--) {
    const tail = lower.slice(n - k)
    for (let i = 0; i + k <= n - k; i++) {
      const twin = lower.slice(i, i + k)
      const same = tail.every((w, j) => (j === k - 1 ? twin[j].startsWith(w) : twin[j] === w))
      if (same) return words.slice(0, n - k).join(' ')
    }
  }
  return text
}
