// THE ORDER OF THE SEARCH BOX'S GROUPS, as a list of slots and nothing else.
//
// The box (CommandPalette.tsx) built its list inline, a dozen groups with four of them moving on
// conditions, and the corpus test (searchCorpus.test.ts) copied the part it needed by hand: which
// readers go before which, where a player's own question sits, when a plate appearance's record
// jumps the "more" groups. The copy drifted from the box twice in a week (Dec 2026), and the test
// went on passing while the box led with a different row. Both now read the order here.
//
// Imports nothing, so a test reads it without the palette.

export type GroupSlot =
  | 'live' | 'slate' | 'pages' | 'rules' | 'glossary' | 'games' | 'matchups' | 'teams'
  | 'batter_vs_pitcher' | 'compare' | 'firsts' | 'more' | 'players' | 'records' | 'team_stats'
  | 'rankings' | 'own_question' | 'find' | 'other_section' | 'actions'

export interface GroupOrderFlags {
  /** A page named in full with no player or team by that name ("standings"): pages go first. */
  pagesFirst?: boolean
  /** The text asks what a word means ("what is ops"): the glossary goes up with the rules. */
  definitionAsked?: boolean
  /** The text reads as a plate appearance's record ("most fouls in a"): records jump the "more"
   *  groups, whose reader skips the words it does not know and so answers a shorter question. */
  plateAppearanceRecord?: boolean
  /** One word being finished that a player's name matches as typed: names go before the guesses. */
  nameFirst?: boolean
  /** The section's player rows answer every word typed ("who did the Hunters keep", "round 1 picks"):
   *  they go ahead of the readers that took one word of it, such as pickoffs for "picks". */
  playersLead?: boolean
}

/** The box's groups, top to bottom. An empty group is dropped by the caller, not here. */
export function groupOrder(f: GroupOrderFlags = {}): GroupSlot[] {
  const nameFirst = f.nameFirst && !f.playersLead
  return [
    'live',
    'slate',
    ...(f.pagesFirst ? ['pages' as const] : []),
    ...(f.playersLead ? ['players' as const] : []),
    'rules',
    ...(f.definitionAsked ? ['glossary' as const] : []),
    'games',
    'matchups',
    'teams',
    'batter_vs_pitcher',
    'compare',
    'firsts',
    ...(f.plateAppearanceRecord ? [] : ['more' as const]),
    ...(nameFirst ? ['players' as const] : []),
    'records',
    ...(f.plateAppearanceRecord ? ['more' as const] : []),
    'team_stats',
    'rankings',
    'own_question',
    'find',
    ...(f.definitionAsked ? [] : ['glossary' as const]),
    ...(nameFirst || f.playersLead ? [] : ['players' as const]),
    'other_section',
    ...(f.pagesFirst ? [] : ['pages' as const]),
    'actions',
  ]
}
