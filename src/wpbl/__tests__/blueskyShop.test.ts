import { describe, it, expect } from 'vitest'
import {
  buildShopThread, foldTitles, itemPrice, sizeSummary, shopRootText, shopOrder, splitShopItems, MAX_THREAD_ITEMS, SHOP_URL,
  type ShopItem, type ShopVariant,
} from '../derive/blueskyShop'
import { graphemes, POST_LIMIT } from '../derive/blueskyRecap'

const v = (id: number, title: string | null, available = true, priceCents: number | null = 4999): ShopVariant =>
  ({ id, title, available, priceCents })

let nextId = 1
const item = (title: string, variants: ShopVariant[] = [v(nextId * 100, 'Default Title')], image = true): ShopItem => {
  const id = nextId++
  return {
    id,
    title,
    url: `https://shop.womensprobaseballleague.com/products/item-${id}`,
    image: image ? { url: `https://cdn.shopify.com/${id}.jpg`, width: 1000, height: 1250 } : null,
    variants,
  }
}

// The Dec 8, 2026 drop, as the shop listed it.
const BOBBLEHEADS = [
  'Alli Schroder', 'Amanda Gianelloni', 'Ashton Lansdell', 'Ayami Sato', 'Denae Benites',
  'Hyeonah Kim', 'Kelsie Whitmore', 'Maybelle Blair',
].map(n => item(`${n} WPBL Inaugural Season Bobblehead`))
  .concat([
    item('Mo’ne Davis WPBL Inaugural Season Bobblehead – Signed Box', [v(9001, 'Default Title', true, 7000)]),
    item('Mo’ne Davis WPBL Inaugural Season Bobblehead – Unsigned'),
  ])

const CAP_SIZES = ['6 5/8', '6 3/4', '6 7/8', '7', '7 1/8', '7 1/4', '7 3/8', '7 1/2', '7 5/8', '7 3/4', '7 7/8', '8', '8 1/8', '8 1/4']
const cap = (missing: string[]) => CAP_SIZES.map((s, i) => v(i, s, !missing.includes(s)))

// The Dec 23, 2026 restock, as Discord listed it. `+` was in stock already, `*` came back.
const JERSEY_SIZES = ['YS', 'YM', 'YL', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL']
const sized = (sizes: string[], marks: string, price = 12999) =>
  sizes.map((s, i) => ({ ...v(i, s, marks[i] !== '-', price), back: marks[i] === '*' }))
const DEC_23 = [
  item('Los Angeles New Era 59FIFTY Black Fitted Cap', sized(CAP_SIZES, '+++*++++++++++', 4999)),
  item('Los Angeles New Era 9FORTY Roundel Logo Stone Cap', [{ ...v(1, 'Default Title', true, 3599), back: true }]),
  item('WPBL San Francisco Alternate Official Full-Button Jersey', sized(JERSEY_SIZES, '++++*-----')),
  item('WPBL Los Angeles Alternate Official Full-Button Jersey', sized(JERSEY_SIZES, '+-+-*-----')),
  item('WPBL San Francisco Away Official Full-Button Jersey', sized(JERSEY_SIZES, '-+--**----')),
  item('WPBL New York Away Official Full-Button Jersey', sized(JERSEY_SIZES, '+++-*-----')),
  item('WPBL Los Angeles Away Official Full-Button Jersey', sized(JERSEY_SIZES, '----*--+--')),
  item('New York Denae Benites #2 Official On-Field Full-Button Jersey', sized(JERSEY_SIZES, '++--*---++', 16000)),
  item('Los Angeles Premium Pullover Hoodie - Black', sized(['S', 'M', 'L'], '*--', 8999)),
]

describe('sizeSummary', () => {
  it('says nothing when every size is on sale, or there are no sizes', () => {
    expect(sizeSummary(cap([]))).toBeNull()
    expect(sizeSummary([v(1, 'Default Title')])).toBeNull()
  })

  it('reads runs in the store order and names the gaps', () => {
    // Boston's 59FIFTY on Dec 7, 2026: everything but 7 1/4, 7 3/8 and 7 1/2.
    expect(sizeSummary(cap(['7 1/4', '7 3/8', '7 1/2']))).toBe('6 5/8–7 1/8, 7 5/8–8 1/4')
  })

  it('lists a run of one or two rather than drawing a range', () => {
    const shirt = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL']
    const vs = shirt.map((s, i) => v(i, s, ['XS', 'L', 'XL', '4XL'].includes(s)))
    expect(sizeSummary(vs)).toBe('XS, L, XL, 4XL')
  })
})

describe('itemPrice', () => {
  it('reads the price of what can be bought', () => {
    expect(itemPrice(item('Tee', [v(1, 'S', false, 2500), v(2, 'M', true, 2999)]))).toBe('$29.99')
  })

  it('says "from" when the sizes on sale differ in price', () => {
    expect(itemPrice(item('Tee', [v(1, 'M', true, 2999), v(2, '3XL', true, 3299)]))).toBe('from $29.99')
  })
})

describe('foldTitles', () => {
  it('says the shared tail once and keeps each item’s own part', () => {
    const fold = foldTitles(BOBBLEHEADS)!
    expect(fold.heading).toBe('WPBL Inaugural Season Bobbleheads, $49.99:')
    expect(fold.labels[0]).toBe('Alli Schroder')
    expect(fold.labels.slice(-2)).toEqual(['Mo’ne Davis (Signed Box, $70.00)', 'Mo’ne Davis (Unsigned)'])
  })

  it('does not fold on a tail of two words', () => {
    expect(foldTitles([
      item('WPBL Boston Alternate Official Full-Button Jersey'),
      item('New York Jaida Lee #7 Official On-Field Full-Button Jersey'),
    ])).toBeNull()
  })

  it('does not fold away the whole of a title', () => {
    expect(foldTitles([item('Logo Trucker Cap'), item('Black Logo Trucker Cap')])).toBeNull()
  })
})

describe('shopRootText', () => {
  it('names all ten bobbleheads by folding, inside the limit', () => {
    const { text } = shopRootText('new', BOBBLEHEADS)
    expect(graphemes(text)).toBeLessThanOrEqual(POST_LIMIT)
    expect(text.startsWith('New in the WPBL shop ⚾\nWPBL Inaugural Season Bobbleheads, $49.99:\n')).toBe(true)
    for (const n of ['Alli Schroder', 'Maybelle Blair', 'Mo’ne Davis (Unsigned)']) expect(text).toContain(n)
    expect(text).not.toMatch(/\+\d+ more/)
    expect(text.endsWith('shop.womensprobaseballleague.com #wpbl')).toBe(true)
  })

  it('names all nine of the Dec 23 restock and their sizes, jerseys first', () => {
    const { text } = shopRootText('restock', shopOrder(DEC_23))
    expect(graphemes(text)).toBeLessThanOrEqual(POST_LIMIT)
    expect(text).toBe([
      'Back in the WPBL shop ⚾',
      'Jerseys: LA Alternate (M), SF Alternate (M), NY Denae Benites #2 (M), LA Away (M), NY Away (M), SF Away (M, L)',
      'Caps: LA 9FORTY Roundel Logo Stone, LA 59FIFTY Black (7)',
      'Hoodies: LA Black (S)',
      'shop.womensprobaseballleague.com #wpbl',
    ].join('\n'))
  })

  it('keeps whole titles, prices and sizes while they fit', () => {
    expect(shopRootText('restock', [DEC_23[2]]).text).toContain(
      '• WPBL San Francisco Alternate Official Full-Button Jersey, $129.99 (M)')
  })

  it('keeps whole titles for two items that would shorten to one name', () => {
    const items = ['WPBL Boston Hoodie - Black', 'Boston Premium Pullover Hoodie - Black',
      ...Array.from({ length: 4 }, (_, i) => `San Francisco New Era 9FORTY Primary Logo Style ${i} Cap`)].map(t => item(t))
    const { text } = shopRootText('restock', items)
    expect(text).toContain('Hoodies: WPBL Boston Hoodie - Black, Boston Premium Pullover Hoodie - Black')
  })

  it('refuses a batch it cannot name whole rather than leaving items out', () => {
    const wordy = Array.from({ length: 10 }, (_, i) => item(`Something with quite a long name of its own ${i}`))
    expect(() => shopRootText('new', wordy)).toThrow(/split/)
  })

  it('links the shop, or the item when there is only one, with byte offsets', () => {
    const one = item('Ayami Sato WPBL Inaugural Season Bobblehead')
    const { text, facets } = shopRootText('new', [one])
    const link = facets[0] as { index: { byteStart: number; byteEnd: number }; features: { uri: string }[] }
    expect(link.features[0].uri).toBe(one.url)
    const bytes = new TextEncoder().encode(text)
    // The ⚾ before it is four bytes and one character: a character index would land short.
    expect(new TextDecoder().decode(bytes.slice(link.index.byteStart, link.index.byteEnd))).toBe('shop.womensprobaseballleague.com')
    const many = shopRootText('new', BOBBLEHEADS).facets[0] as { features: { uri: string }[] }
    expect(many.features[0].uri).toBe(SHOP_URL)
  })
})

describe('splitShopItems', () => {
  it('keeps one thread when the root can name everything', () => {
    expect(splitShopItems('restock', DEC_23)).toHaveLength(1)
    expect(splitShopItems('new', BOBBLEHEADS)).toHaveLength(1)
  })

  it('loses nothing on a big batch: every item is named in a first post', () => {
    const many = Array.from({ length: 23 }, (_, i) => item(`Something with quite a long name of its own ${i}.`))
    const batches = splitShopItems('new', many)
    expect(batches.flat()).toHaveLength(23)
    batches.forEach((b, i) => {
      expect(b.length).toBeLessThanOrEqual(MAX_THREAD_ITEMS)
      const { text } = shopRootText('new', b, { n: i + 1, of: batches.length })
      expect(graphemes(text)).toBeLessThanOrEqual(POST_LIMIT)
      expect(text).toContain(`(${i + 1} of ${batches.length})`)
      for (const it of b) expect(text).toContain(it.title)
    })
  })
})

describe('buildShopThread', () => {
  it('puts up to four photos on the root, alt text the item’s name', () => {
    const t = buildShopThread('new', BOBBLEHEADS)
    expect(t.root.images).toHaveLength(4)
    expect(t.root.images[0].alt).toBe('Alli Schroder WPBL Inaugural Season Bobblehead')
  })

  it('gives each item a reply with its card, and sizes only when some are missing', () => {
    const boston = item('Boston New Era 59FIFTY Cream and Dark Green Fitted Cap', cap(['7 1/4', '7 3/8', '7 1/2']))
    const [reply] = buildShopThread('restock', [boston]).replies
    expect(reply.text).toBe('Boston New Era 59FIFTY Cream and Dark Green Fitted Cap, $49.99\nSizes: 6 5/8–7 1/8, 7 5/8–8 1/4')
    expect(reply.card).toMatchObject({ uri: boston.url, title: boston.title, image: boston.image })
  })

  it('says which sizes came back, apart from what never sold out', () => {
    const [reply] = buildShopThread('restock', [DEC_23[3]]).replies
    expect(reply.text).toBe('WPBL Los Angeles Alternate Official Full-Button Jersey, $129.99\nBack: M\nAlso in stock: YS, YL')
  })

  it('gives every item a reply, and the photos to the jerseys first', () => {
    const t = buildShopThread('restock', DEC_23)
    expect(t.replies).toHaveLength(9)
    expect(t.root.images.every(i => i.alt.endsWith('Jersey'))).toBe(true)
  })

  it('orders by title, so the photos and replies follow the list', () => {
    const t = buildShopThread('new', [item('San Francisco Cap'), item('Boston Cap')])
    expect(t.replies.map(r => r.card?.title)).toEqual(['Boston Cap', 'San Francisco Cap'])
  })
})
