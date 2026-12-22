/**
 * Turns one feed narrative into the parts the play-by-play list renders.
 *
 * The feed sends a whole sentence per play, and everything is in it: the batter, what they
 * did, the ball-strike count with the raw pitch letters, and every runner's movement chained
 * on with semicolons and spelled out in full. Rendered verbatim that is four lines of prose
 * for one ground ball, and the thing you actually want, who did what, is buried mid-sentence
 * in the same weight as the fielding detail.
 *
 *   "Kylee Lahners reached on a fielder's choice, RBI (0-0); Denae Benites out at second
 *    ss to 2b; Elodie Ciamarro scored on an error by 2b, unearned."
 *
 * What comes out is the bookkeeping and the repetition. What does NOT come out is a fielder:
 * the position charged with an error, and the sequence that turned a double play, are the only
 * record anywhere of who was involved in either. See `tidy`.
 *
 * Splitting it gives the list a consistent shape to render: the batter and the outcome on
 * one line, the count beside the pitches where the other counts already are, and the runners
 * condensed onto a quieter second line.
 */

export interface ParsedPlay {
  /** The batter, when the sentence opens with the name the feed gave us. */
  who: string | null
  /** What they did, with the name and the count taken out: "reached on a fielder's choice, RBI". */
  what: string
  /** Ball-strike count as "0-0", or null when the feed didn't include one (runner-only plays). */
  count: string | null
  /** Runner movements, condensed and joined; null when the play had none. */
  detail: string | null
  /** Substitutions are roster bookkeeping, not something that happened in the at-bat, and read
   *  wrongly when given the same weight as a play. `blank` is a row the feed sent with no
   *  narrative in it: not a play, not a substitution, and nothing a surface should draw. */
  kind: 'play' | 'substitution' | 'blank'
}

// "(1-0 BKB)" or "(0-0)": the pitch letters are rendered as decoded pips beside the play,
// so only the count itself is kept. Any capital, as every other reader of the bracket takes: a list of
// letters missed RetroWPBL's T (a foul tip), and the bracket stayed in the sentence.
const COUNT_RE = /\s*\((\d)-(\d)(?:\s+[A-Z]+)?\)/

const POS = '1b|2b|3b|ss|lf|cf|rf|p|c|dh'

// A fielding sequence: "ss to 2b", "p to c", "lf to 3b to c". THE ONLY RECORD OF WHO MADE THE
// PLAY, in every clause it appears in, so it is never removed and only ever punctuated. A runner
// clause saying "out at second" has already said what happened, but not by whom, so it does not
// make the sequence redundant.
const FIELD_SEQ_RE = new RegExp(String.raw`\s+\b(?:${POS})(?:\s+to\s+(?:${POS}))+\b`, 'g')

// The other spellings of the same fact, where one fielder needed no help: "out at second 2b
// unassisted", and "lined into double play 2b", which is a lineout doubled off by the second
// baseman alone. Neither has a "to" for the sequence pattern to see, and unpunctuated both read
// as a typo rather than as a fact about who made the play.
const UNASSISTED_RE = new RegExp(String.raw`\b(out at (?:first|second|third|home)) ((?:${POS}) unassisted)`, 'g')
const LONE_FIELDER_RE = new RegExp(String.raw`\b((?:double|triple) play) ((?:${POS})\b)(?!\s+to\b)`, 'g')

// The feed names a fielder two ways in the same game: "grounded out to 2b" and "singled to
// second base". Two vocabularies in one list, and left alone the second collides with the
// base-name shortening below to produce "singled to 3rd base", which is not English and would be
// ours rather than the feed's. Mapped to the abbreviation the list already uses far more often.
//
// SAFE BECAUSE A BASE IS NEVER SPELLED THIS WAY HERE: across 2,836 plays the feed writes a
// runner's destination as "advanced to second", never "advanced to second base", so "second
// base" only ever means the person standing on it.
const FIELDER_WORDS: [RegExp, string][] = [
  [/\bto first base\b/g, 'to 1b'],
  [/\bto second base\b/g, 'to 2b'],
  [/\bto third base\b/g, 'to 3b'],
  [/\bto shortstop\b/g, 'to ss'],
  [/\bto pitcher\b/g, 'to p'],
  [/\bto catcher\b/g, 'to c'],
]

/**
 * A pickoff throw, and the one line in the feed that says the opposite of what it means.
 *
 * "Lexi Hastings Failed pickoff attempt" reads as Hastings having failed at something. The name
 * is the RUNNER: the pitcher threw over and did not get them. Checked on all 139 of them, the
 * name is never the batter and never the pitcher, and it is always a teammate of the batter.
 */
const PICKOFF_RE = /^(.+?) Failed pickoff attempt$/

// The extra-innings runner: "<batter> <runner> placed on second". See parsePlay, which is where
// it has to be handled, because the batter's name has to come off before the runner's is left.
const PLACED_RE = /^(.+?) placed on (first|second|third)$/
const PLACED_BASE: Record<string, string> = { first: '1st', second: '2nd', third: '3rd' }

/**
 * "Dropped foul ball, E3", the third line in this feed where the batter is not the one who did
 * it. The batter hit the foul; the first baseman dropped it and was charged with the error, and
 * the at-bat carried on. Printed under the batter's name it says the batter dropped it.
 *
 * The scorer's position NUMBER is spelled out as the abbreviation everything else here uses,
 * since E3 is notation the section never explains anywhere.
 */
const DROPPED_FOUL_RE = /^Dropped foul ball, E([1-9])$/
const SCORER_POSITIONS = ['p', 'c', '1b', '2b', '3b', 'ss', 'lf', 'cf', 'rf']

// Base names, shortened EVERYWHERE. Splitting these by line was the mistake first time round:
// a runner-only play printed "advanced to second" while the condensed line directly beneath
// it said "to 2nd" for the very same thing.
const BASE_NAMES: [RegExp, string][] = [
  [/\bto first\b/g, 'to 1st'],
  [/\bto second\b/g, 'to 2nd'],
  [/\bto third\b/g, 'to 3rd'],
  [/\bat first\b/g, 'at 1st'],
  [/\bat second\b/g, 'at 2nd'],
  [/\bat third\b/g, 'at 3rd'],
]

// A substitution, not a play. Three shapes, and all three have to be recognized:
//
//   "Raine Padgham to p for Paloma Benach"  a swap
//   "Jamie Mackay to lf"                    a defensive move with nobody leaving, 109 of them
//   "/  for Ayami Sato"                     the feed lost the incoming player's name, 29 times
//
// Missed, the last two print as PLAYS, in a play's weight, in the middle of an inning: a line
// reading "Jamie Mackay to lf" between two at-bats looks like something that player did at the
// plate, and "/ for Ayami Sato" looks like a rendering fault, which is roughly what it is.
const SUBSTITUTION_RE = new RegExp(String.raw`^(.+?) to (?:${POS}|ph|pr)(?: for .+)?$`, 'i')
// The feed's orphan: a swap whose incoming player came through empty.
const ORPHAN_SUB_RE = /^\/\s*for (.+)$/
// A pinch hitter or runner being announced, which the feed writes in its own words rather than
// as "X to ph for Y". Roster bookkeeping like the rest: the pinch hitter's actual at-bat is the
// next line down. Note the feed leaves the REPLACED player in `batter_name` on these, so the
// name the line opens with is never the batter and nothing is lifted out of it.
const PINCH_SUB_RE = /^(.+?) pinch (?:hit|ran) for (.+)$/i

/**
 * A name and nothing else, which is what separates "Jamie Mackay to lf" from "Molly Paddison
 * singled to 2b".
 *
 * Every word capitalized, allowing the lowercase particles real names on this roster carry
 * (Rosi del Castillo). A play always has a lowercase verb in it, so this one test does the
 * whole job, where matching the position alone would file every ground ball to second as a
 * defensive change the moment the feed omitted the count.
 */
const NAME_ONLY = /^(?:\p{Lu}[^\s]*|de|del|la|van|von|di|da)(?: (?:\p{Lu}[^\s]*|de|del|la|van|von|di|da))*$/u

/** The display text when this narrative is roster bookkeeping, else null. */
function substitutionText(clean: string): string | null {
  const orphan = clean.match(ORPHAN_SUB_RE)
  // Named for what it is rather than printed as the feed sent it: "/ for Ayami Sato" tells a
  // reader nothing except that something is broken.
  if (orphan) return `Substitution for ${orphan[1]}`
  if (PINCH_SUB_RE.test(clean)) return clean
  const m = clean.match(SUBSTITUTION_RE)
  return m && NAME_ONLY.test(m[1]) ? clean : null
}

const squash = (s: string) => s.replace(/\s{2,}/g, ' ').replace(/\s+([,.])/g, '$1').trim()

/**
 * Noise removal applied to EVERY clause, batter's and runners' alike. Doing it to only one of
 * them is what makes a play-by-play read inconsistently: the same error would print as "on an
 * error by 2b" on one line and "on an error" on the next.
 *
 * THE FIELDER ON AN ERROR STAYS, in all three spellings ("error by 3b", "throwing error by 1b",
 * "fielding error by ss"). It is tempting to strip it on the grounds that the fielder is in the
 * box score, but the box score carries a COUNT, six errors against a team, and never which of
 * them let this run in; the narrative is the only place that says.
 *
 * A POSITION AND NOT A NAME, deliberately. The feed says "3b", and turning that into a person
 * means asking who was at third in this game, which is a question with two answers the moment
 * anybody moves mid-game (`positions.ts` on the "lf/p" spelling). Naming the wrong fielder on
 * an error is worse than naming none.
 *
 * "UNEARNED" STAYS TOO. It is an accounting distinction rather than something that happened on
 * the field, which is true and is not a reason to throw it away: the league scores it, the play
 * log is the only surface that carries it, and it is what separates a pitcher's ERA from the runs
 * on the board. A reader who wants to know why a five-run inning left an earned run average alone
 * has nowhere else to look.
 */
function tidy(s: string): string {
  let out = s.replace(PICKOFF_RE, 'Failed pickoff attempt at $1')
  for (const [re, to] of FIELDER_WORDS) out = out.replace(re, to)
  return squash(out
    // A comma, so a fielding sequence reads as the aside it is rather than running on out of
    // the outcome: "grounded into double play, ss to 2b to 1b", "out at 2nd, ss to 2b".
    .replace(FIELD_SEQ_RE, m => `,${m}`)
    .replace(UNASSISTED_RE, '$1, $2')
    .replace(LONE_FIELDER_RE, '$1, $2'))
}

function shortenBases(s: string): string {
  let out = s
  for (const [re, to] of BASE_NAMES) out = out.replace(re, to)
  return out
}

/**
 * A runner clause gets the shared tidying plus the abbreviations that only suit the quieter
 * second line, where the same few phrases repeat play after play. `shorten` maps a full name
 * to the display form used elsewhere in the section, so a clause reads "Ciamarro scored"
 * rather than repeating in full a name already on the line above.
 */
function condense(clause: string, shorten: (name: string) => string): string {
  // "advanced to 2nd" → "to 2nd": in a list of runners the verb is the same every time and
  // carries nothing. It stays in the batter's line, which is read as a sentence.
  const s = plainPositions(shortenBases(tidy(clause))).replace(/\badvanced to\b/g, 'to')
  return squash(shorten(s))
}

// THE WORDING, read the way MLB's and ESPN's play-by-play read rather than the way a scorer
// writes. The feed's sentence is scoresheet shorthand ("flied out to cf, sacrifice fly, RBI",
// "homered to center field, unearned, 4 RBI"), and both of those sites print the same plays as
// plain sentences: the outcome, where the ball went, then who scored. Only the display changes;
// every count (RBI, earned runs, runs on the play) is read from the raw narrative elsewhere.

/** A fielder as the direction of a batted ball or a step in a sequence: "to shortstop",
 *  "third to second to first". ESPN's words, which never name a player who might have moved. */
const POS_WORD: Record<string, string> = {
  p: 'pitcher', c: 'catcher', '1b': 'first', '2b': 'second', '3b': 'third',
  ss: 'shortstop', lf: 'left', cf: 'center', rf: 'right', dh: 'designated hitter',
}
/** An outfielder in a throw: "right to second to third" reads as a direction, not a fielder. */
const SEQ_WORD: Record<string, string> = { lf: 'left fielder', cf: 'center fielder', rf: 'right fielder' }
/** A fielder as a person: the one charged with an error, or the one who made a play alone. */
const POS_ROLE: Record<string, string> = {
  p: 'pitcher', c: 'catcher', '1b': 'first baseman', '2b': 'second baseman', '3b': 'third baseman',
  ss: 'shortstop', lf: 'left fielder', cf: 'center fielder', rf: 'right fielder', dh: 'designated hitter',
}
const SEQ_RE = new RegExp(String.raw`\b(?:${POS})(?:\s+to\s+(?:${POS}))+\b`, 'g')
const BY_POS_RE = new RegExp(String.raw`\bby (${POS})\b`, 'g')
const UNASSISTED_POS_RE = new RegExp(String.raw`\b(${POS}) unassisted\b`, 'g')
const LONE_PLAY_RE = new RegExp(String.raw`\b(play), (${POS})\b(?!\s+to\b)`, 'g')
const TO_POS_RE = new RegExp(String.raw`\bto (${POS})\b`, 'g')

/**
 * The scorer's position abbreviations as words. RUNS AFTER `shortenBases`, which turns "to
 * second" into "to 2nd": run before it, "grounded out to second" would become "to 2nd" and read
 * as a base. The two vocabularies then stay apart, a base as "2nd" and a fielder as "second".
 */
function plainPositions(s: string): string {
  return s
    .replace(SEQ_RE, m => m.split(/\s+to\s+/).map(p => SEQ_WORD[p] ?? POS_WORD[p]).join(' to '))
    .replace(BY_POS_RE, (_, p: string) => `by the ${POS_ROLE[p]}`)
    .replace(UNASSISTED_POS_RE, (_, p: string) => `${POS_ROLE[p]} unassisted`)
    .replace(LONE_PLAY_RE, (_, w: string, p: string) => `${w}, ${POS_ROLE[p]} unassisted`)
    .replace(/\binto (double|triple) play\b/g, 'into a $1 play')
    .replace(/\bdown the (lf|rf) line\b/g, (_, p: string) => `down the ${p === 'lf' ? 'left' : 'right'} field line`)
    .replace(/\bdown the (1b|3b) line\b/g, (_, p: string) => `down the ${p === '1b' ? 'first' : 'third'} base line`)
    .replace(TO_POS_RE, (_, p: string) => `to ${POS_WORD[p]}`)
    // "singled to left", as both sites print it: "field" says nothing "left" did not.
    .replace(/\bto (left|center|right) field\b/g, 'to $1')
}

export interface PlayContext {
  /** This play ended the game in the home team's last at-bat. The feed never says so, so the
   *  caller works it out from the score; see PlayByPlay's `walkOffSeq`. */
  walkOff?: boolean
  /** RetroWPBL's account, where it agrees with the feed's (derive/playFielding.ts): the fielders who
   *  put the batter out, in order, and how the ball left the bat. Without it nothing here changes: the
   *  Game Center's play-by-play of a final and the replay pass it, every other caller does not. */
  fielding?: { batterOut: readonly string[] | null; ball: 'G' | 'F' | 'L' | 'P' | null }
}

const BALL_WORDS = { G: 'ground ball', F: 'fly ball', L: 'line drive', P: 'popup' }
const HIT_RE = /^(?:singled|doubled|tripled|homered|hit a (?:ground-rule double|grand slam))\b/

/** "grounded out to ss" with 6-3 behind it is "grounded out ss to 1b", and a hit says what kind. */
function withFielding(main: string, bunt: boolean, f: NonNullable<PlayContext['fielding']>): string {
  const chain = f.batterOut
  if (chain && chain.length > 1 && /^(?:grounded out|bunted out|sacrificed|lined out|popped out|flied out) to /.test(main)
    && main.endsWith(` to ${chain[0]}`)) return main.replace(/ to \S+$/, ` ${chain.join(' to ')}`)
  return f.ball && !bunt && HIT_RE.test(main) ? `${main} on a ${BALL_WORDS[f.ball]}` : main
}

const HIT_NOUN: Record<string, string> = { singled: 'single', doubled: 'double', tripled: 'triple' }

/** The walk-off version of the batter's sentence, as MLB's headlines put it. */
function walkOffWords(main: string): { main: string; said: boolean } {
  const hit = main.match(/^(singled|doubled|tripled)\b(.*)$/)
  if (hit) return { main: `hit a walk-off ${HIT_NOUN[hit[1]]}${hit[2]}`, said: true }
  const rules: [RegExp, string][] = [
    [/^hit a grand slam\b/, 'hit a walk-off grand slam'],
    [/^homered\b/, 'hit a walk-off home run'],
    [/^hit a ground-rule double\b/, 'hit a walk-off ground-rule double'],
    [/^hit a sacrifice fly\b/, 'hit a walk-off sacrifice fly'],
    [/^walked$/, 'drew a walk-off walk'],
  ]
  for (const [re, to] of rules) if (re.test(main)) return { main: main.replace(re, to), said: true }
  return { main, said: false }
}

/**
 * The batter's own clause, rebuilt from the feed's comma-separated tags.
 *
 * "RBI" GOES because the runner line below already names everyone who scored, and neither MLB
 * nor ESPN prints it in a play. The box score keeps the count. "UNEARNED" leaves the sentence
 * for the same quieter line (see `runnerDetail`), where it is said once for the whole play.
 *
 * A GRAND SLAM is read off the runners: a home run with three "scored" clauses behind it.
 * `runs_scored` would say the same (see `runsOnPlay`), but this function only sees the prose.
 */
function batterSentence(raw: string, runnersScored: number, ctx: PlayContext): { text: string; unearned: boolean; homer: boolean } {
  const [first, ...tags] = raw.split(/,\s*/)
  let main = first.trim()
  let unearned = false, sacFly = false, sac = false, bunt = false, groundRule = false
  const kept: string[] = []
  for (const t of tags.map(x => x.trim())) {
    if (/^(?:\d+ )?RBI$/.test(t)) continue
    if (t === 'unearned') unearned = true
    else if (t === 'sacrifice fly') sacFly = true
    else if (t === 'SAC') sac = true
    else if (/^bunt(?: unassisted)?$/.test(t)) bunt = true
    else if (t === 'ground-rule') groundRule = true
    else kept.push(t)
  }

  for (const [re, to] of FIELDER_WORDS) main = main.replace(re, to)
  main = main
    .replace(/^popped up to\b/, 'popped out to')
    .replace(/^infield fly to (\S+)$/, 'popped out to $1 on an infield fly')
    // "flied out to cf to left center": the fielder, then where they caught it. The second is
    // the one a reader can picture, and the first is implied by it.
    .replace(new RegExp(String.raw`^(flied out|lined out|popped out) to (?:${POS}) to (.+)$`), '$1 to $2')
    // Implied by the direction: a grounder to first that first fielded alone.
    .replace(new RegExp(String.raw`^(grounded out to (?:${POS})) unassisted$`), '$1')
    .replace(/^was intentionally walked$/, 'intentionally walked')
    // "out at first 1b to p": only ever a ball on the ground fielded and thrown to the cover.
    .replace(new RegExp(String.raw`^out at first (?=(?:${POS}) to )`), 'grounded out ')

  const dir = main.match(/ to (\S+(?: center)?)$/)?.[1] ?? null
  if (sacFly) main = `hit a sacrifice fly${dir ? ` to ${dir}` : ''}`
  else if (sac && /^grounded out to /.test(main)) main = `sacrificed to ${dir}`
  else if (sac) main += bunt ? ' on a sacrifice bunt' : ' on a sacrifice'
  else if (bunt) {
    if (/^singled to /.test(main)) main = `bunted for a single to ${dir}`
    else if (/^reached on a fielder's choice/.test(main)) main = main.replace(/^reached on/, 'bunted into')
    else if (/^grounded out\b/.test(main)) main = main.replace(/^grounded out/, 'bunted out')
    else kept.push('bunt')
  }
  if (groundRule) main = main.replace(/^doubled\b/, 'hit a ground-rule double')
  if (!bunt) main = main.replace(/^reached on a fielder's choice to /, "grounded into a fielder's choice to ")

  const homer = /^homered\b/.test(main)
  if (homer && runnersScored >= 3) main = main.replace(/^homered\b/, 'hit a grand slam')
  if (ctx.fielding) main = withFielding(main, bunt, ctx.fielding)
  let tail = ''
  if (ctx.walkOff) {
    const w = walkOffWords(main)
    main = w.main
    if (!w.said) tail = ' to win the game'
  }
  const text = ([main, ...kept].join(', ') + tail).replace(/\breached first on /g, 'reached on ')
  return { text, unearned, homer }
}

const NAME_LEAD = /^((?:\p{Lu}\S*)(?: (?:de|del|la|van|von|di|da|\p{Lu}\S*))*) (.+)$/u

const listOf = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/**
 * The runners' line: who scored, grouped as ESPN groups them ("Leguizamon, Whitmore and
 * Gutierrez scored"), then everyone else's movement in the feed's order.
 *
 * "UNEARNED" IS KEPT AND SAID ONCE. It is the league's scoring and the only place on the site
 * that shows which runs did not count against the pitcher, so it is not dropped, but tagged on
 * every runner it read like a stutter: four "unearned" on one grand slam. When every run on the
 * play was unearned the line ends "all 4 runs unearned"; when only some were, the tag rides
 * those runners. A batter's own unearned run (a home run after an error extended the inning)
 * has no runner clause to ride, so it is named in that closing note.
 */
function runnerDetail(
  clauses: string[], shorten: (s: string) => string,
  batter: { name: string | null; unearned: boolean; homer: boolean },
): string | null {
  const rows = clauses
    .map(c => condense(c, shorten))
    // A clause with no verb in it says nothing about anybody. The feed produced exactly one,
    // "Samaria Benitez Samaria Benitez", on a two-RBI double where it lost the second
    // runner's verb, and it renders as a name printed twice, which reads as a fault. Every
    // real clause has a lowercase verb, so a run of capitalized words is the whole test.
    .filter(c => c && !NAME_ONLY.test(c))
    .map(c => {
      const unearned = /, unearned$/.test(c)
      const text = c.replace(/, unearned$/, '')
      const m = text.match(NAME_LEAD)
      return { text, unearned, name: m?.[1] ?? null, plain: m?.[2] === 'scored', scored: /\bscored\b/.test(text) }
    })
  const batterRun = batter.homer || batter.unearned ? 1 : 0
  const total = rows.filter(r => r.scored).length + batterRun
  const unearnedRuns = rows.filter(r => r.scored && r.unearned).length + (batter.unearned ? 1 : 0)
  // One run, on a runner: the inline tag is already as short as a note would be.
  const allUnearned = total > 1 && unearnedRuns === total
  const tag = (u: boolean) => (u && !allUnearned ? ', unearned' : '')

  const out: string[] = []
  const groups = new Map<boolean, { at: number; names: string[] }>()
  for (const r of rows) {
    if (r.plain && r.name) {
      const key = r.unearned && !allUnearned
      const g = groups.get(key)
      if (g) g.names.push(r.name)
      else { groups.set(key, { at: out.length, names: [r.name] }); out.push('') }
    } else out.push(r.text + tag(r.unearned))
  }
  for (const [key, g] of groups) out[g.at] = `${listOf(g.names)} scored${tag(key)}`

  if (allUnearned) out.push(total === 2 ? 'both runs unearned' : `all ${total} runs unearned`)
  else if (batter.unearned && batter.name) out.push(total === 1 ? 'unearned run' : `${shorten(batter.name)}'s run unearned`)
  return out.length ? out.join(' · ') : null
}

/**
 * How many runs a play actually put on the board.
 *
 * `runs_scored` from the feed counts the RUNNERS who crossed, never the batter. A solo home
 * run therefore reads 0, a two-run homer reads 1, and a grand slam reads 3. That is a
 * consistent rule and not corruption: measured over 1,352 plays, `runs_scored` equals the
 * number of "X scored" clauses in the narrative on every single row.
 *
 * It is also a trap that catches every reader of this data: a play-by-play badge that shows
 * nothing on a solo home run, a validator that reports half the league's team-games as having
 * lost runs, and a "first RBI" dated to the wrong game. Each of those came from reading the raw
 * field in code whose own comments stated the rule correctly. Knowing the rule is not enough; it
 * has to be callable.
 *
 * Nothing else needs adjusting. Wild pitches, errors and fielder's choices all carry their
 * runs correctly, because in those cases the run belongs to a runner and the feed counts it.
 */
export function runsOnPlay(p: { event_type: string | null; runs_scored: number | null }): number {
  return (p.runs_scored ?? 0) + (p.event_type === 'home_run' ? 1 : 0)
}

/** The three bases as a surface draws them, in the shape `BaseDiamond` takes. */
export interface BasesOn { first: boolean; second: boolean; third: boolean }

/** The whole situation a play left behind: who is on, and how many are away. */
export interface PlayState { bases: BasesOn; outs: number }

/** The columns this reads. A play's own base-out row, plus its narrative, which is the only
 *  thing that says whether the row is an account of anything at all. */
type PlayStateRow = {
  narrative: string
  outs: number
  first_base: string | null
  second_base: string | null
  third_base: string | null
}

// The ingest writes `s(p.first_base)`, so an empty base is an EMPTY STRING and not null: a
// `!= null` test reads every empty base as occupied. Same rule as `baseCode` in
// derive/runExpectancy.ts, which reads the same three columns for the other direction.
const onBase = (v: string | null) => (v ?? '').trim().length > 0

/**
 * The base-out state as this play LEFT it, read off the next play in the same half-inning.
 *
 * THE FEED ONLY EVER SAYS WHERE A PLAY STARTED. The three base columns are the runners standing
 * there when the batter stepped in, and `outs` is the count before the pitch: that is why a
 * leadoff row is always empty with 0 out, and why the runner from a single appears on the row
 * after it. Run expectancy already leans on the other half of that fact ("the state a play
 * ended in is the state the NEXT row reports", fetchWpblAllRunValuePlays), and this is the same
 * read with the same guarantee: it is the feed's own account of the next moment, not a
 * simulation of what the narrative implies. Nothing here re-runs the play, so a clause the feed
 * lost cannot put a runner on a base nobody stood on.
 *
 * ONE FUNCTION FOR BOTH HALVES OF THE SITUATION, because they are one fact and they fail
 * together. Read separately, the outs could come from somewhere that still has an answer at a
 * half-inning boundary while the bases have none, and the row would then draw "3 out" beside a
 * blank diamond, which is a situation nobody was ever in.
 *
 * **Callers pass ONE half-inning.** `plays[i + 1]` is only the next moment of the same half if
 * the array does not cross into the next one; handed a whole game, the last play of an inning
 * would borrow the leadoff state of the following one and draw an empty diamond that looks like
 * a fact.
 *
 * NULL IS THE LAST PLAY OF A HALF-INNING, AND IT MUST NOT BE DRAWN AS EMPTY. Three outs with
 * the bases loaded leaves the side stranded, not the bases cleared, and an empty diamond on that
 * row says the opposite of what happened. The half is over and there is no next moment inside it
 * to report, so the honest answer is to say nothing. Nor can the outs be filled in as 3: a
 * walk-off ends a half-inning on a run rather than on an out, and so does a game called early.
 * The same null covers the live game's newest row, where the next moment has not been played.
 *
 * A row the feed sent with no narrative is null for a third reason: those are the ruined rows of
 * Aug 20, 2026, which carry `outs` frozen at 0 and no bases either (docs/PLAY_VALIDATION.md §9).
 * Reading one as "nobody on, nobody out" would invent a cleared inning out of a gap in the
 * account.
 */
export function stateAfter(plays: readonly PlayStateRow[], i: number): PlayState | null {
  const next = plays[i + 1]
  if (!next || !(next.narrative ?? '').trim()) return null
  return {
    bases: { first: onBase(next.first_base), second: onBase(next.second_base), third: onBase(next.third_base) },
    outs: next.outs,
  }
}

/** The columns the pitching-change rule reads. */
type PlayPitcher = { pitcher_name: string | null; narrative: string }

/**
 * Is this narrative the league announcing a pitching change?
 *
 * BOTH FORMS THE FEED USES, and the second one is easy to miss: "Liz Gilder to p for Niki
 * Eckert" names who left, and "Tháima Maximiliana to p" does not. 39 of the season's 125 are the
 * bare kind, so a rule written against "to p for" alone reads a third of the league's pitching
 * changes as never having been announced.
 *
 * Only `p` counts, against the 109 defensive moves that share the shape and mean something else
 * ("Jamie Mackay to lf"). Every other position is a fielder moving, which is a separate fact that
 * keeps its own line even when the same row also changed the pitcher.
 */
export function isPitchingChangeNarrative(narrative: string): boolean {
  const clean = (narrative ?? '').trim().replace(/\.$/, '')
  const m = clean.match(/^(.+?) to p(?: for (.+))?$/i)
  return !!m && NAME_ONLY.test(m[1])
}

/** A pitching change we worked out ourselves, rather than one the league wrote a sentence for. */
export interface PitchingChange {
  /** Where the new pitcher's first row sits in this half-inning. */
  index: number
  from: string
  to: string
  /**
   * The league's own announcement of this change: the index of the substitution row immediately
   * before, whose prose the derived line stands in for.
   *
   * NULL IS A FALLBACK THE SEASON NEVER NEEDED, and it is kept deliberately. All 125 of the
   * season's mid-half changes were announced, so a pitcher who simply appears without one is a
   * shape the feed has not produced; if it ever does, the surface can still say who is throwing
   * rather than changing pitcher in silence.
   */
  announcedAt: number | null
}

/**
 * Every mid-half pitching change, worked out from `pitcher_name` instead of from the prose.
 *
 * THE FEED IS RELIABLE ABOUT WHO COMES IN AND UNRELIABLE ABOUT WHO GOES OUT. Measured across
 * every mid-half change of the 2026 season, and the split is the whole argument for this
 * function:
 *
 *   125  mid-half pitching changes
 *    39  announced as a bare "Tháima Maximiliana to p", which never says who was relieved
 *    86  announced as "X to p for Y"
 *    10  of those 86 name the WRONG departing pitcher
 *     0  name the wrong incoming pitcher
 *
 * So the prose is missing or wrong about the outgoing pitcher 49 times in 125, and right about
 * the incoming one every time. `pitcher_name` is right about both, because the name it prints is
 * the name the rows before it were actually pitched by: a derived line cannot be wrong about who
 * left without the plays themselves being wrong about who was throwing.
 *
 * ONE OF THE TEN, for a concrete case: the league wrote San Francisco's sixth-inning change in the
 * Sep 11, 2026 semifinal as "Liz Gilder to p for Jill Albayati" when Albayati had been relieved
 * three innings earlier; the same row's `pitcher_name` said Niki Eckert, which is who it was, and
 * so did the box score. Nothing that reads only the sentence can catch that, and a play-by-play
 * that names pitchers only through the sentence repeats every one of the ten.
 *
 * MID-HALF ONLY, on purpose. A change between innings cannot be seen in one half's rows, and the
 * half-inning heading names the pitcher each half opens with, so a between-innings change reads
 * as the heading changing.
 *
 * **Callers pass ONE half-inning**, for the same reason `stateAfter` does: consecutive rows are
 * only the same pitching side inside one half.
 */
export function pitchingChanges(plays: readonly PlayPitcher[]): PitchingChange[] {
  const out: PitchingChange[] = []
  for (let i = 1; i < plays.length; i++) {
    const from = (plays[i - 1].pitcher_name ?? '').trim()
    const to = (plays[i].pitcher_name ?? '').trim()
    // A blank on either side is a gap in the account rather than a change: the ruined rows of
    // Aug 20 carry no pitcher at all, and reading one as a change would invent two of them.
    if (!from || !to || from === to) continue
    out.push({
      index: i,
      from,
      to,
      announcedAt: isPitchingChangeNarrative(plays[i - 1].narrative) ? i - 1 : null,
    })
  }
  return out
}

export function parsePlay(
  narrative: string,
  batterName: string | null,
  shorten: (text: string) => string = t => t,
  ctx: PlayContext = {},
): ParsedPlay {
  const clean = (narrative ?? '').trim().replace(/\.$/, '')
  // The feed sends 16 plays with no narrative at all, half of them with no batter either. They
  // rendered as an empty bordered row in the middle of an inning, which reads as a play the
  // page failed to load. There is nothing to say about them, so they say nothing.
  if (!clean) return { who: null, what: '', count: null, detail: null, kind: 'blank' }

  const sub = substitutionText(clean)
  if (sub) return { who: null, what: shorten(sub), count: null, detail: null, kind: 'substitution' }

  const [head, ...rest] = clean.split(';')

  let what = head.trim()
  let count: string | null = null
  const m = what.match(COUNT_RE)
  if (m) {
    count = `${m[1]}-${m[2]}`
    what = what.replace(COUNT_RE, '')
  }

  // Only treat the opening words as the batter when they are the name the feed attached to
  // this play. Runner-only plays ("Samaria Benitez advanced to second on a wild pitch") carry
  // no batter, and guessing a name off the prose would mislabel them.
  let who: string | null = null
  if (batterName && what.toLowerCase().startsWith(batterName.toLowerCase())) {
    who = batterName
    what = what.slice(batterName.length).trim()
  }

  const runnersScored = rest.filter(c => /\bscored\b/.test(c)).length
  let batter = { unearned: false, homer: false }
  if (who) {
    const b = batterSentence(what, runnersScored, ctx)
    what = b.text
    batter = { unearned: b.unearned, homer: b.homer }
  }
  what = plainPositions(shortenBases(tidy(what)))

  // THE EXTRA-INNINGS RUNNER, and the second line in this feed that names two people and says
  // neither did anything to the other. From the 8th on, the league writes "Kate Blunt Hyeonah
  // Kim placed on second": the batter due up, then the runner the rule puts on second to start
  // the inning. Two names in a row, so lifting the batter out and printing it in bold would read
  // "Kate Blunt · Hyeonah Kim placed on second", which is either gibberish or Blunt doing the
  // placing. The batter did nothing here and is not this play's subject.
  const placed = what.match(PLACED_RE)
  if (placed) {
    who = null
    what = `${placed[1]} placed on ${PLACED_BASE[placed[2]]} to start the inning`
  }

  const foul = what.match(DROPPED_FOUL_RE)
  if (foul) {
    who = null
    what = `Foul ball dropped by the ${POS_ROLE[SCORER_POSITIONS[Number(foul[1]) - 1]]}`
  }

  const detail = runnerDetail(rest, shorten, { name: who, ...batter })

  return { who, what, count, detail, kind: 'play' }
}

/**
 * Whether the LAST pitch of this at-bat was a called third strike.
 *
 * THE SCOREKEEPER'S BACKWARDS K MEANS THIS AND ONLY THIS. It is a strikeout looking, not a
 * called strike: the glyph is a strikeout, and the mirroring is what says the batter did not
 * swing at it. Mirroring EVERY 'K' in a pitch sequence would mark 1,480 pitches across 1,198
 * plays against the 96 that are actually called third strikes, so a single on 0-2 would draw
 * "F ꓘ" and tell a reader who knows the notation that the batter had struck out looking.
 *
 * The feed's own letters cannot say it alone: 'K' is its code for any called strike. The
 * narrative can, and the two have to agree, so this wants both. A strikeout-looking narrative
 * whose sequence ends in something else (2 of the season's 98) renders a plain K, which is the
 * safe direction: an unmarked strikeout is a missing flourish, a marked single is a lie.
 */
export function endsInCalledThirdStrike(narrative: string, seq: string | null | undefined): boolean {
  return /struck out looking/i.test(narrative ?? '') && (seq ?? '').endsWith('K')
}
