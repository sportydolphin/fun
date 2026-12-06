/**
 * THE CHIPS' QUESTIONS (`npm run search-score -- --chips`): a question typed, one of its chips changed
 * from the chip's own menu, and what the box then leads with. Each case passes when the chips came,
 * the choice was in the menu, the box answered the words the pick wrote, and those words typed fresh
 * lead with the same row: a chip that writes a question the box answers differently from the same
 * words typed is a chip that lies. `want`, where given, pins that row too (`kind | title | href`).
 *
 * `chip` is the chip's `data-chip` key (src/searchChips.ts: "stat", "stat-1", "season", "opp",
 * "venue", "hand", "inning", "grain", "side", "order", "add"); `pick` is the choice's label, or
 * "Remove". A failure is a gap in the chips or a wrong case: say which in a comment, never drop it.
 */
export const CHIP_CASES = [
  // The brief's own question, and each of its pieces changed.
  { q: 'whitmore hr 2026 vs lhp 7th inning or later', chip: 'inning', pick: '5th', want: /q=pa~hand\.l~inn\.eq\.5~hr\.gte\.1/ },
  { q: 'whitmore hr 2026 vs lhp 7th inning or later', chip: 'hand', pick: 'vs RHP', want: /hand\.r/ },
  { q: 'whitmore hr 2026 vs lhp 7th inning or later', chip: 'inning', pick: 'Remove', want: /q=pa~hand\.l~hr\.gte\.1/ },
  // And reached from its start, by adding the inning. Not from "home runs vs lhp", which leads with
  // the ranking against left-handers: a ranking against a team or an arm has no chips yet.
  // Its row is pinned by title: with one such home run in 2026, a Find row opens that play itself.
  { q: 'home run vs lhp plate appearances', chip: 'add', pick: '7th or later', want: /^finder \| 7th inning or later and Home run \|/ },
  // Rankings.
  { q: 'most hr', chip: 'stat', pick: 'Hits', want: /^leader \| Most hits \|/ },
  { q: 'lowest era 2026', chip: 'order', pick: 'Highest first', want: /sort=era&dir=desc/ },
  { q: 'most strikeouts by a pitcher', chip: 'stat', pick: 'Walks allowed', want: /side=pitching&sort=bb/ },
  // Find questions: a count swapped, a team added, a place dropped, the side turned.
  { q: '2 hr games', chip: 'stat-0', pick: 'Doubles', want: /q=2b\.gte\.2/ },
  { q: '3 hits at home', chip: 'add', pick: 'vs Hunters', want: /opp=BOS/ },
  { q: '3 hits at home', chip: 'venue', pick: 'Remove', want: /q=h\.gte\.3(?!.*venue)/ },
  { q: 'grand slams', chip: 'side', pick: 'Pitching', want: /side=pitching/ },
  { q: 'hits with risp', chip: 'stat-1', pick: 'Home runs', want: /hr\.gte\.1/ },
  // A split swapped for its sibling (Dec 2026).
  { q: 'hits ahead in the count', chip: 'stat-0', pick: 'Hitter behind', want: /behind\.eq\.1/ },
  { q: 'hr 2nd time through the order', chip: 'stat-0', pick: '3rd time through', want: /tto\.eq\.3/ },
  // A named player against another team.
  { q: 'sato vs hunters', chip: 'opp', pick: 'Queens', want: /opp=LA/ },
  // MLB's box: a ranking's year.
  { q: 'most hr', section: 'mlb', chip: 'season', pick: '2024', want: /season=2024/ },
]
