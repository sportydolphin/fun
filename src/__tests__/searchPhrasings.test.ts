// The phrasings the search reads beyond its first grammar: thresholds said aloud, single-game
// records, a ranking among one position or role, and the position filter both boards apply.

import { describe, expect, it } from 'vitest'
import { finderSuggestions, leaderSuggestions, positionRankSuggestions, recordSuggestions, scopedRankSuggestions, teamRankSuggestions, unrecordedSuggestions } from '../finderSearch'
import { matchesPositionFilter, parsePositionFilter } from '../league/positionFilter'
import { completeQuestion, NAMED_QUESTIONS } from '../league/finderParse'
import { mightBeFinderQuestion } from '../finderGate'

const findTitles = (t: string) => finderSuggestions('wpbl', t).map(f => f.title)

// A ROW SAYS THE QUESTION THE WAY IT IS SAID (Dec 5, 2026 audit): the number first, the event before
// the count it came on, a position as where, and how the ball was hit as part of the event. The board's
// own statement ("Home runs at least 3", "3-2 count and Strikeout") read alike until its last words.
describe('row titles', () => {
  it('leads a count with its number, and tells the grains apart at the end', () => {
    expect(findTitles('3 home runs')).toEqual(['3+ home runs in a game', '3+ home runs in a season', '3+ home runs allowed'])
    expect(findTitles('5 strikeouts no walks')[0]).toBe('5+ strikeouts and 0 walks allowed')
  })
  it('says the event, then when it happened', () => {
    expect(findTitles('strikeouts on 3-2')[0]).toBe('Strikeout, 3-2 count')
    expect(findTitles('hr with risp')[0]).toBe('Home run, runner in scoring position')
  })
  it('names a count of one as the stat, and a position as where', () => {
    expect(findTitles('hr and a triple')[0]).toBe('Home runs and triples')
    expect(findTitles('errors at shortstop')[0]).toBe('Errors at shortstop')
    expect(findTitles('2 errors by a catcher in an inning')[0]).toBe('2+ errors at catcher')
  })
  it('says how the ball was hit as part of what happened', () => {
    expect(findTitles('pulled fly balls')[0]).toBe('Pulled fly ball')
    expect(findTitles('opposite field home runs')[0]).toBe('Opposite field home run')
  })
})

describe('thresholds as people say them', () => {
  it('reads a batting average without its point', () => {
    expect(findTitles('300 hitters')).toEqual(['Batting average at least .300'])
    expect(findTitles('hitting 300')).toEqual(['Batting average at least .300'])
  })
  it('keeps both ends of a range', () => {
    expect(findTitles('era between 2 and 3')).toEqual(['ERA at least 2.00 and ERA at most 3.00'])
  })
  it('reads double digits as ten or more', () => {
    expect(findTitles('double digit hr')[0]).toBe('10+ home runs')
  })
})

describe('single-game records', () => {
  it('opens Bests at the card, and not the season leaders', () => {
    expect(recordSuggestions('mlb', 'most hr in a game')).toEqual([expect.objectContaining({ href: '/mlb/bests', scrollTo: 'best-hr' })])
    expect(leaderSuggestions('mlb', 'most hr in a game')).toEqual([])
    expect(recordSuggestions('wpbl', 'longest scoreless outing')[0]).toMatchObject({ scrollTo: 'best-scoreless' })
  })
  // A record no card keeps is Find's: at least one, ranked highest first, so the record is its first
  // row. Before Nov 10, 2026 "most walks in a game" offered nothing.
  it('answers a record no card keeps on Find, ranked', () => {
    expect(recordSuggestions('wpbl', 'most walks in a game')).toEqual([
      expect.objectContaining({ title: 'Most walks in a game', href: '/wpbl/stats?board=find&side=hitting&q=bb.gte.1' }),
      expect.objectContaining({ title: 'Most walks allowed in a game', href: '/wpbl/stats?board=find&side=pitching&q=bb.gte.1' }),
    ])
    expect(recordSuggestions('wpbl', 'most walks issued in a game')[0]).toMatchObject({ title: 'Most walks allowed in a game' })
    expect(recordSuggestions('mlb', 'most walks in a game')[0]).toMatchObject({ title: 'Most walks in a game' })
  })
  it('narrows a record by team, place and year, which a Bests card cannot', () => {
    expect(recordSuggestions('wpbl', 'most hits in a game vs boston')[0]).toMatchObject({
      title: 'Most hits in a game vs BOS', href: '/wpbl/stats?board=find&side=hitting&q=h.gte.1&opp=BOS',
    })
    expect(recordSuggestions('wpbl', 'most strikeouts in an inning 2026')[0]).toMatchObject({ href: expect.stringContaining('q=inning~so.gte.1') })
  })
  it('offers nothing for the low end', () => {
    expect(recordSuggestions('mlb', 'fewest hr in a game')).toEqual([])
  })
  it('leaves a season ranking alone', () => {
    expect(recordSuggestions('mlb', 'most hr')).toEqual([])
  })
})

describe('a ranking among one position or role', () => {
  it('narrows the players board', () => {
    expect(positionRankSuggestions('wpbl', 'most hr by a shortstop')[0]).toMatchObject({
      title: 'Most home runs among shortstops', href: '/wpbl/stats?board=players&side=hitting&sort=hr&dir=desc&pos=SS',
    })
    expect(positionRankSuggestions('mlb', 'top relievers')[0]).toMatchObject({ href: '/mlb/stats?lb=pitching&pos=RP' })
  })
  it('needs a word saying it is a ranking, so a roster question stays one', () => {
    expect(positionRankSuggestions('wpbl', 'catchers')).toEqual([])
    expect(positionRankSuggestions('wpbl', 'SF catchers')).toEqual([])
  })
  it('never reads doubles or triples as a base', () => {
    expect(positionRankSuggestions('mlb', 'most 2b')).toEqual([])
  })
})

// Blank boxes on the way to a question the box answers whole (search scorecard, Dec 1, 2026).
describe('the named questions the box finishes', () => {
  it('each answers whole, so a finish to it is never a dead end', () => {
    for (const q of NAMED_QUESTIONS) {
      const rows = [...leaderSuggestions('wpbl', q), ...recordSuggestions('wpbl', q), ...teamRankSuggestions('wpbl', q),
        ...(mightBeFinderQuestion(q) ? finderSuggestions('wpbl', q) : [])]
      expect(rows.length, q).toBeGreaterThan(0)
    }
  })
  it('finishes them from their first letters', () => {
    expect(completeQuestion('imm')).toContain('immaculate innings')
    expect(completeQuestion('errorle')).toContain('errorless games')
    expect(completeQuestion('back-t')).toContain('back-to-back home runs')
    expect(completeQuestion('most con')).toContain('most consecutive hits')
    expect(completeQuestion('highes')).toContain('highest batting average')
    expect(completeQuestion('bigg')).toContain('biggest innings')
  })
  // The commonest dead keys left after #404 (Dec 1, 2026): the opening of a ranking before its stat.
  it('finishes the opening of a question to the rankings asked most with it', () => {
    expect(completeQuestion('who')[0]).toBe('who has the most home runs')
    expect(completeQuestion('who has t')[0]).toBe('who has the most home runs')
    expect(completeQuestion('who has the b')[0]).toBe('who has the best era')
    expect(completeQuestion('who leads the le')[0]).toBe('who leads the league in home runs')
    expect(completeQuestion('top')[0]).toBe('top home runs')
    for (const c of [...completeQuestion('who'), ...completeQuestion('top'), ...completeQuestion('who leads')]) {
      expect(leaderSuggestions('wpbl', c).length, c).toBeGreaterThan(0)
    }
  })
  it('finishes a month alone to its leaders', () => {
    expect(completeQuestion('august')).toEqual(['most home runs in august', 'most hits in august', 'most strikeouts in august'])
    expect(completeQuestion('sept')[0]).toBe('most home runs in september')
    for (const c of completeQuestion('july')) expect(scopedRankSuggestions('wpbl', c).length, c).toBeGreaterThan(0)
    expect(completeQuestion('ma')).not.toContain('most home runs in may')
  })
  it('finishes a ranking word and a space, and one letter after it', () => {
    expect(completeQuestion('most ')).toEqual(['most home runs', 'most hits', 'most strikeouts'])
    expect(completeQuestion('who has the most ')[0]).toBe('who has the most home runs')
    expect(completeQuestion('most s')).toContain('most strikeouts')
    expect(completeQuestion('lowest ')[0]).toBe('lowest era')
    expect(completeQuestion('longest')[0]).toBe('longest hitting streak')
    // Not "mos", which may be a name.
    expect(completeQuestion('mos')).toEqual([])
  })
})

// "lob" and "most stranded runners" found nothing (search scorecard, Dec 1, 2026). Only the teams
// have the figure: the feed leaves each player's LOB empty.
describe('runners left on base', () => {
  it('ranks the teams, either end', () => {
    for (const t of ['lob', 'most stranded runners', 'runners left on base', 'stranded']) {
      expect(teamRankSuggestions('wpbl', t)[0], t).toMatchObject({
        title: 'Most runners left on base by a team', href: '/wpbl/stats?board=teams&side=hitting&sort=lob&dir=desc',
      })
    }
    expect(teamRankSuggestions('wpbl', 'fewest lob')[0]).toMatchObject({ title: 'Fewest runners left on base by a team' })
  })
  it('leaves the strand rate to the pitchers', () => {
    expect(teamRankSuggestions('wpbl', 'lob%')).toEqual([])
    expect(teamRankSuggestions('wpbl', 'strand rate')).toEqual([])
  })
})

// "highest fielding percentage" offered only the glossary (search scorecard, Dec 1, 2026).
describe('fielding percentage, ranked', () => {
  it('opens the fielding table on FPCT, either end', () => {
    expect(positionRankSuggestions('wpbl', 'highest fielding percentage')[0]).toMatchObject({
      title: 'Highest fielding percentage', href: '/wpbl/stats?board=players&side=fielding&sort=fpct&dir=desc',
    })
    expect(positionRankSuggestions('wpbl', 'worst fpct')[0]).toMatchObject({ title: 'Lowest fielding percentage' })
  })
  it('leaves a name or a section without the table alone', () => {
    expect(positionRankSuggestions('wpbl', 'whitmore fielding percentage')).toEqual([])
    expect(positionRankSuggestions('mlb', 'highest fielding percentage')).toEqual([])
  })
})

describe('the position filter', () => {
  it('drops what it does not know', () => {
    expect(parsePositionFilter('ss')).toBe('SS')
    expect(parsePositionFilter('XX')).toBeNull()
  })
  it('groups the outfield and the infield, and reads a split label', () => {
    expect(matchesPositionFilter('OF', 'CF')).toBe(true)
    expect(matchesPositionFilter('IF', 'SS/2B')).toBe(true)
    expect(matchesPositionFilter('2B', 'SS/2B')).toBe(true)
    expect(matchesPositionFilter('C', 'CF')).toBe(false)
  })
  it('tells a starter from a reliever by the season, half or more starts being a starter', () => {
    expect(matchesPositionFilter('SP', 'P', { g: 10, gs: 5 })).toBe(true)
    expect(matchesPositionFilter('RP', 'P', { g: 10, gs: 4 })).toBe(true)
    expect(matchesPositionFilter('RP', 'P', null)).toBe(false)
  })
})

describe('play-log questions from the search bar', () => {
  // The palette asks the gate before it loads the parser, so a phrase the gate drops never reaches Find.
  it('lets through the questions with no count in them', async () => {
    const { mightBeFinderQuestion } = await import('../finderGate')
    for (const q of ['hits with runners on', 'comebacks', 'go-ahead innings', 'come from behind', 'two-out rallies', 'biggest innings', 'hits with risp', 'bases-loaded walks',
      'back-to-back home runs', 'consecutive strikeouts', 'strikeouts in a row']) {
      expect(mightBeFinderQuestion(q), q).toBe(true)
      expect(finderSuggestions('wpbl', q).length, q).toBeGreaterThan(0)
    }
  })
  it('opens a comeback on the team innings', () => {
    expect(finderSuggestions('wpbl', 'comebacks')[0].href).toBe('/wpbl/stats?board=find&side=hitting&q=inning~trail.gte.1~tooklead.eq.1')
  })
  it('reads the most in an inning as the inning grain, which lists the biggest first', () => {
    expect(finderSuggestions('wpbl', 'most strikeouts in an inning')[0]).toMatchObject({
      title: 'Most strikeouts in an inning by a pitcher', href: '/wpbl/stats?board=find&side=pitching&q=inning~so.gte.1',
    })
    expect(findTitles('biggest innings')).toEqual(['Most runs scored in an inning', 'Most runs allowed in an inning'])
    expect(findTitles('what was the most hits in a single inning?')[0]).toBe('Most hits in an inning')
  })
  it('reads runs of plays as the plate appearance that ends them', () => {
    expect(finderSuggestions('wpbl', 'back-to-back home runs')[0]).toMatchObject({
      title: 'Back-to-back home runs', href: '/wpbl/stats?board=find&side=hitting&q=pa~hrrow.gte.2',
    })
    expect(findTitles('3 straight home runs')[0]).toBe('Back-to-back-to-back home runs')
    expect(findTitles('five strikeouts in a row')).toEqual(['5+ strikeouts in a row'])
    for (const q of ['retired 10 straight', 'retired ten in a row', '10 straight batters retired']) {
      expect(finderSuggestions('wpbl', q)[0]?.href, q).toBe('/wpbl/stats?board=find&side=pitching&q=pa~retired.gte.10')
    }
    // Not in a row, so still a game.
    expect(finderSuggestions('wpbl', '3 home runs')[0].parsed.per).toBe('game')
  })
  it('leaves MLB alone, which has no innings to search', () => {
    expect(finderSuggestions('mlb', 'most runs in an inning').every(f => f.parsed.per !== 'inning')).toBe(true)
  })
})

// The Nov 20, 2026 probe: a stat with no column, typed bare, offered nothing where "most" found it.
describe('a bare stat the tables have no column for', () => {
  it('reads as the season record', () => {
    expect(recordSuggestions('wpbl', 'pickoffs')[0]).toMatchObject({ title: 'Most pickoffs' })
    expect(recordSuggestions('wpbl', 'double plays turned')[0]).toMatchObject({ title: 'Most double plays turned' })
    expect(recordSuggestions('wpbl', 'so')).toEqual([])
  })
})

// The Nov 20, 2026 probe: "triples in playoffs" (a logged miss on Nov 13) and "playoff hr leaders".
describe('the postseason, asked for', () => {
  it("opens the board's Playoffs slice", () => {
    expect(leaderSuggestions('wpbl', 'playoff hr leaders')[0]).toMatchObject({
      href: '/wpbl/stats?board=players&side=hitting&sort=hr&games=post', span: 'This season playoffs', ask: expect.objectContaining({ post: true }),
    })
    expect(leaderSuggestions('mlb', 'playoff hr leaders')).toEqual([])
    expect(findTitles('2 hits in the playoffs')[0]).toBeDefined()
    expect(finderSuggestions('wpbl', '2 hits in the playoffs')[0].href).toContain('games=post')
  })
  it('reads "batting 9th" as the lineup, never the 9th inning', () => {
    expect(finderSuggestions('wpbl', 'batting 9th')).toEqual([])
  })
})

// Dec 1, 2026: "insi" to "inside the par" were ten blank boxes in a row.
describe('what the league never records, on the way', () => {
  it('answers from four letters of the whole question, and not from three or a different word', () => {
    for (const typed of ['insi', 'inside the p', 'inside the park home run'])
      expect(unrecordedSuggestions('wpbl', typed).map(r => r.title), typed).toEqual(['Inside-the-park home runs'])
    for (const typed of ['ins', 'insider', 'inside out']) expect(unrecordedSuggestions('wpbl', typed), typed).toEqual([])
  })
  // Dec 6, 2026 probe: "injuries" opened MLB's Roster moves, and a team's coach or a player's salary
  // missed or answered the player's stat line.
  it('says so for injuries, coaches and salaries', () => {
    expect(unrecordedSuggestions('wpbl', 'injuries').map(r => r.title)).toEqual(['Injuries'])
    expect(unrecordedSuggestions('wpbl', 'hunters coach').map(r => r.title)).toEqual(['Coaches and managers'])
    expect(unrecordedSuggestions('wpbl', 'whitmore salary').map(r => r.title)).toEqual(['Salaries and contracts'])
    expect(unrecordedSuggestions('mlb', 'injuries')).toEqual([])
  })
})

// Dec 1, 2026: the Stats and Find audit asked every column and field the way the glossary or a reader
// names it. These ranked nothing, the wrong stat or the wrong grain.
describe('the Stats and Find audit', () => {
  const lead = (t: string) => leaderSuggestions('wpbl', t)[0]?.title
  const find = (t: string) => finderSuggestions('wpbl', t)[0]?.title
  it('ranks each column by the glossary name and the hyphenated spelling', () => {
    expect(lead('highest on-base plus slugging')).toBe('Highest OPS')
    expect(lead('most extra-base hits')).toBe('Most extra-base hits')
    expect(lead('most at-bats')).toBe('Most at-bats')
    expect(lead('most double plays grounded into')).toBe('Most grounded into DP')
  })
  it('titles a batter\'s GDP as the count it ranks, not the WAR runs of the same key', () => {
    expect(lead('most gdp')).toBe('Most grounded into DP')
    expect(lead('most double play runs')).toBe('Most double play runs')
  })
  it('ranks complete games over a season rather than reading "games" as one game', () => {
    expect(recordSuggestions('wpbl', 'most complete games')[0]?.title).toBe('Most complete games')
  })
  it('reads two strikes as the count, and a half that batted around', () => {
    expect(find('hr with 2 strikes')).toBe('Home run, 2 strikes in the count')
    expect(find('two strike hits')).toBe('Hit, 2 strikes in the count')
    expect(find('5 strikes')).toBe('5+ strikes thrown')
    expect(find('batted around')).toBe('9+ plate appearances')
    expect(find('10 batters in an inning')).toBe('10+ plate appearances')
    expect(find('10 batters faced in an inning')).toBe('10+ batters faced')
  })
  it('reads catcher interference as the stat, not a catcher', () => {
    expect(recordSuggestions('wpbl', "catcher's interference")[0]?.title).toBe('Most catcher’s interference')
    expect(recordSuggestions('wpbl', 'catcher interference')[0]?.title).toBe('Most catcher’s interference')
  })
})

// RetroWPBL's fields (Dec 2, 2026): how the ball left the bat, foul tips and throws to a base.
describe('RetroWPBL fields', () => {
  const rec = (t: string) => recordSuggestions('wpbl', t)[0]
  it('ranks a season of each kind of batted ball, a batter’s or against a pitcher', () => {
    expect(rec('most ground balls')?.href).toContain('side=hitting&q=season~gbs.gte.1')
    expect(rec('most grounders')?.title).toBe('Most ground balls')
    expect(rec('most line drives')?.href).toContain('q=season~lds.gte.1')
    expect(rec('pitchers with the most fly balls')?.href).toContain('side=pitching&q=season~fbs.gte.1')
    expect(rec('most foul tips')?.href).toContain('q=season~ftips.gte.1')
    expect(rec('most pickoff attempts')?.title).toBe('Most pickoff throws')
  })
  it('reads a kind of batted ball said of an event as one plate appearance', () => {
    expect(finderSuggestions('wpbl', 'line drive home runs')[0]?.href).toContain('q=pa~ld.eq.1~hr.gte.1')
    expect(finderSuggestions('wpbl', 'ground ball singles')[0]?.title).toBe('Ground ball single')
  })
  it('reads which way a ball went, with its kind or an event', () => {
    expect(finderSuggestions('wpbl', 'pulled fly balls')[0]?.href).toContain('q=pa~pull.eq.1~fb.eq.1')
    expect(finderSuggestions('wpbl', 'opposite field home runs')[0]?.href).toContain('q=pa~oppo.eq.1~hr.gte.1')
    expect(finderSuggestions('wpbl', 'up the middle hits')[0]?.title).toBe('Hit up the middle')
    expect(rec('most balls pulled')?.href).toContain('q=season~pulls.gte.1')
  })
})

// What the pitches were, counted (Dec 2026): "most swinging strikes" named the best SwStr% until then.
describe('pitch outcome counts', () => {
  const rec = (t: string) => recordSuggestions('wpbl', t)[0]
  it('ranks a season of each, the strikes a pitcher’s first', () => {
    expect(rec('most swinging strikes')?.href).toContain('side=pitching&q=season~swstr.gte.1')
    expect(rec('most whiffs')?.href).toContain('side=pitching&q=season~swstr.gte.1')
    expect(rec('most called strikes')?.href).toContain('side=pitching&q=season~cstr.gte.1')
    expect(rec('most swinging strikes by a batter')?.href).toContain('side=hitting&q=season~swstr.gte.1')
    expect(rec('hitters with the most called strikes')?.href).toContain('side=hitting&q=season~cstr.gte.1')
    expect(rec('most swings')?.href).toContain('side=hitting&q=season~swings.gte.1')
    expect(rec('most fouls')?.href).toContain('side=hitting&q=season~fouls.gte.1')
    expect(rec('most fouls allowed')?.href).toContain('side=pitching&q=season~fouls.gte.1')
    expect(rec('most swings against')?.href).toContain('side=pitching&q=season~swings.gte.1')
  })
  it('asks the smaller grains', () => {
    expect(rec('most swinging strikes in a game')?.href).toContain('side=pitching&q=swstr.gte.1')
    expect(finderSuggestions('wpbl', '5 swinging strikes in an inning')[0]?.href).toContain('q=inning~swstr.gte.5')
    expect(finderSuggestions('wpbl', '8 fouls in an at bat')[0]?.href).toContain('q=pa~fouls.gte.8')
  })
  it('reads how a strikeout ended and the counts an at-bat reached', () => {
    expect(rec('most strikeouts looking')?.href).toContain('side=pitching&q=season~klook.gte.1')
    expect(rec('most backwards ks')?.href).toContain('q=season~klook.gte.1')
    expect(rec('most strikeouts swinging by a batter')?.href).toContain('side=hitting&q=season~kswing.gte.1')
    expect(rec('most full counts')?.href).toContain('side=hitting&q=season~fullc.gte.1')
    expect(rec('most 3-0 counts')?.href).toContain('q=season~c30.gte.1')
    expect(rec('most 0-2 counts')?.href).toContain('side=pitching&q=season~c02.gte.1')
    expect(rec('swung 3-0')?.href).toContain('q=season~sw30.gte.1')
    expect(rec('most two strike fouls')?.href).toContain('q=season~foul2.gte.1')
    expect(rec('most first pitch swings')?.href).toContain('q=season~fps.gte.1')
    expect(rec('most first-pitch strikes')?.href).toContain('side=pitching&q=season~fpk.gte.1')
    expect(rec('most strikeouts looking by a team in a game')?.href).toContain('q=club~klook.gte.1')
    expect(finderSuggestions('wpbl', '3 strikeouts looking in a game')[0]?.href).toContain('side=pitching&q=klook.gte.3')
    // A count said as a situation is still one: the at-bats that ended there.
    expect(finderSuggestions('wpbl', 'home runs on a full count')[0]?.href).toContain('q=pa~balls.eq.3~scount.eq.2~hr.gte.1')
    expect(finderSuggestions('wpbl', 'home runs on 3-0')[0]?.href).toContain('q=pa~balls.eq.3~scount.eq.0~hr.gte.1')
  })
  it('asks a team’s game', () => {
    expect(rec('most swinging strikes by a team in a game')?.href).toContain('side=pitching&q=club~swstr.gte.1')
    expect(rec('most fouls by a team in a game')?.href).toContain('side=hitting&q=club~fouls.gte.1')
  })
})

// Every Stats column ranks by a word a reader types (Stats audit, Dec 1, 2026). A column added to the
// tables without one fails here: add its words to the aliases in league/finderParse.ts.
describe('every Stats column is searchable', () => {
  const ASKED: [side: string, sort: string, typed: string][] = [
    ['hitting', 'avg', 'highest batting average'], ['hitting', 'obp', 'highest obp'], ['hitting', 'slg', 'highest slugging'],
    ['hitting', 'ops', 'highest ops'], ['hitting', 'iso', 'highest isolated power'], ['hitting', 'babip', 'highest babip'],
    ['hitting', 'hr', 'most home runs'], ['hitting', 'rbi', 'most rbi'], ['hitting', 'r', 'most runs'], ['hitting', 'h', 'most hits'],
    ['hitting', 'sb', 'most stolen bases'], ['hitting', 'cs', 'most caught stealing'], ['hitting', 'sbPct', 'best stolen base percentage'],
    ['hitting', '2b', 'most doubles'], ['hitting', '3b', 'most triples'], ['hitting', 'xbh', 'most extra-base hits'],
    ['hitting', 'tb', 'most total bases'], ['hitting', 'bb', 'most walks'], ['hitting', 'so', 'most strikeouts by a batter'],
    ['hitting', 'bbPct', 'highest walk rate'], ['hitting', 'kPct', 'lowest strikeout rate by a batter'],
    ['hitting', 'ibb', 'most intentional walks'], ['hitting', 'hbp', 'most hit by pitch'], ['hitting', 'gdp', 'most gidp'],
    ['hitting', 'sf', 'most sacrifice flies'], ['hitting', 'sh', 'most sacrifice bunts'], ['hitting', 'pa', 'most plate appearances'],
    ['hitting', 'ab', 'most at-bats'], ['hitting', 'g', 'most games played'], ['hitting', 'opsPlus', 'highest ops+'],
    ['hitting', 'woba', 'highest woba'], ['hitting', 'wrcPlus', 'highest wrc+'],
    ['pitching', 'era', 'lowest era'], ['pitching', 'whip', 'lowest whip'], ['pitching', 'w', 'most wins'], ['pitching', 'l', 'most losses'],
    ['pitching', 'sv', 'most saves'], ['pitching', 'so', 'most strikeouts'], ['pitching', 'ip', 'most innings pitched'],
    ['pitching', 'h', 'most hits allowed'], ['pitching', 'r', 'most runs allowed'], ['pitching', 'er', 'most earned runs'],
    ['pitching', 'bb', 'most walks allowed'], ['pitching', 'hr', 'most home runs allowed'], ['pitching', 'hbp', 'most hit batters'],
    ['pitching', 'wp', 'most wild pitches'], ['pitching', 'bk', 'most balks'], ['pitching', 'kbb', 'highest k/bb'],
    ['pitching', 'kPct', 'highest strikeout rate'], ['pitching', 'bbPct', 'lowest bb% by a pitcher'], ['pitching', 'kbbPct', 'highest k-bb%'],
    ['pitching', 'strikePct', 'highest strike percentage'], ['pitching', 'babip', 'lowest babip allowed'], ['pitching', 'lobPct', 'highest lob%'],
    ['pitching', 'bf', 'most batters faced'], ['pitching', 'p', 'most pitches thrown'], ['pitching', 'gs', 'most starts'],
    ['pitching', 'g', 'most appearances'], ['pitching', 'k9', 'highest k/7'], ['pitching', 'hr9', 'lowest hr/7'],
    ['pitching', 'eraPlus', 'highest era+'], ['pitching', 'fip', 'lowest fip'],
    ['hitting', 'gbPct', 'highest ground ball rate'], ['hitting', 'ldPct', 'highest line drive rate'],
    ['hitting', 'fbPct', 'highest fly ball rate'], ['hitting', 'puPct', 'highest pop up rate'],
    ['pitching', 'gbPct', 'pitchers with the highest gb%'], ['pitching', 'ldPct', 'lowest line drive rate allowed'],
    ['pitching', 'fbPct', 'pitchers with the highest fly ball rate'], ['pitching', 'puPct', 'pitchers with the highest pu%'],
    ['overall', 'war', 'most war'], ['overall', 'batWar', 'most position player war'], ['overall', 'pitWar', 'most pitching war'],
    ['overall', 'bat', 'most batting runs'], ['overall', 'bsr', 'best baserunning'], ['overall', 'fld', 'most fielding runs'],
    ['overall', 'pos', 'most positional adjustment'], ['overall', 'pit', 'most pitching runs'], ['overall', 'wpa', 'most wpa'],
    ['overall', 'pli', 'highest pli'], ['overall', 'ir', 'most inherited runners'], ['overall', 'irsPct', 'lowest inherited runners scored'],
    ['overall', 'gmli', 'highest gmli'], ['overall', 'rng', 'best range'], ['overall', 'err', 'most error runs'],
    ['overall', 'dp', 'most double play runs'], ['overall', 'ofArm', 'best outfield arms'], ['overall', 'cArm', 'best throwing catchers'],
    ['overall', 'cBlk', 'best blocking catcher'], ['overall', 'lgAdj', 'league adjustment'], ['overall', 'rep', 'replacement runs'],
  ]
  it.each(ASKED)('%s %s: "%s"', (side, sort, typed) => {
    const href = leaderSuggestions('wpbl', typed)[0]?.href ?? ''
    expect(new URLSearchParams(href.split('?')[1]).get('sort'), href).toBe(sort)
    expect(new URLSearchParams(href.split('?')[1]).get('side'), href).toBe(side)
  })
})

// The count's splits and the order finish as they are typed (Dec 2026): "2nd time" read as the 2nd
// inning, and "avg ahea" as nothing, until the phrase was whole.
describe('count splits and the order, finished', () => {
  it('finishes each from its first letters', () => {
    expect(completeQuestion('avg ahea')).toEqual(['avg ahead in the count'])
    expect(completeQuestion('ops behi')).toEqual(['ops behind in the count'])
    expect(completeQuestion('ops 2nd time')).toEqual(['ops 2nd time through the order'])
    expect(completeQuestion('hr after a w')).toEqual(['hr after a walk'])
    expect(completeQuestion('slg after 1')).toEqual(['slg after 1-0'])
  })
})

// A FLOOR IS ITS OWN STAT (owner's phone, Dec 8, 2026): "highest avg 5+ pa" read as an average of .005
// or better, and Find sorted by plate appearances with no average column.
describe('a playing-time floor beside a ranking', () => {
  const scoped = (t: string) => scopedRankSuggestions('wpbl', t).map(r => [r.title, r.href])
  it('ranks the stat, with the floor as a condition after it', () => {
    expect(scoped('Highest avg 5+ pa')).toEqual([['Highest batting average, 5+ PA', '/wpbl/stats?board=find&side=hitting&q=season~avg.gte.1~pa.gte.5']])
    expect(scoped('highest avg min 5 pa')[0][1]).toBe('/wpbl/stats?board=find&side=hitting&q=season~avg.gte.1~pa.gte.5')
    expect(scoped('lowest era 20+ ip')).toEqual([['Lowest ERA, 20+ IP', '/wpbl/stats?board=find&side=pitching&q=season~era.gte.0~ip.gte.60']])
    expect(scoped('most hr 10+ g')[0][0]).toBe('Most home runs, 10+ G')
    expect(scoped('highest ops vs lhp 10+ pa')[0][0]).toBe('Highest OPS vs LHP, 10+ PA')
  })
  it('never reads the floor as the ranked stat, or offers the floor alone', () => {
    expect(findTitles('highest avg 5+ pa')).toEqual([])
    expect(findTitles('5+ pa')).toEqual(['5+ plate appearances'])
  })
})
