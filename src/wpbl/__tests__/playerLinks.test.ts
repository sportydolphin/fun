import { describe, it, expect } from 'vitest'
import { cleanPlayerLink, playerLinkList } from '../playerLinks'
import { checkLeagueRecords, planPlayerLinks, type LeaguePlayerRecord, type LinkPerson, type PlayerLinkRow } from '../derive/playerLinkSync'

describe('cleanPlayerLink', () => {
  it.each([
    ['instagram', 'https://instagram.com/chloe___atkinson', 'https://www.instagram.com/chloe___atkinson/'],
    ['instagram', 'first.last', 'https://www.instagram.com/first.last/'],
    ['instagram', 'https://instagram.com/Rosi del Castillo', null],
    ['instagram', 'https://instagram.com/p/abc123', null],
    ['x', 'https://x.com/@zoehicks10', 'https://x.com/zoehicks10'],
    ['x', 'https://x.com/@Diana Ibarra Facebook', null],
    ['x', 'https://x.com/@-', null],
    ['x', 'https://example.com/zoehicks10', null],
    ['tiktok', 'https://tiktok.com/@Meghouk4', 'https://www.tiktok.com/@Meghouk4'],
    ['youtube', 'KaeleiKajitani', 'https://www.youtube.com/@KaeleiKajitani'],
    ['youtube', '@CeliBaseball', 'https://www.youtube.com/@CeliBaseball'],
    ['youtube', 'https://youtube.com/channel/UCQKuBum1QrYM1Y5N7rn3B_A?si=x', 'https://www.youtube.com/channel/UCQKuBum1QrYM1Y5N7rn3B_A'],
    ['youtube', 'https://www.youtube.com/watch?v=Gr0ymIwXG6A', null],
    ['youtube', 'https://youtube.com/shorts/3Hj_dWVSD88?si=x', null],
    ['league', 'https://www.womensprobaseballleague.com/players/mia-valcke/', 'https://www.womensprobaseballleague.com/players/mia-valcke/'],
    ['bullpen', 'https://aws.baseball-reference.com/bullpen/Diana_Ibarra', 'https://www.baseball-reference.com/bullpen/Diana_Ibarra'],
    ['wikipedia', 'https://en.m.wikipedia.org/wiki/Kelsie_Whitmore', 'https://en.wikipedia.org/wiki/Kelsie_Whitmore'],
    ['wikipedia', 'Kelsie Whitmore', null],
    ['wikipedia', 'javascript:alert(1)', null],
  ] as const)('%s %s', (network, raw, want) => {
    expect(cleanPlayerLink(network, raw)).toBe(want)
  })
})

it('draws links in one order and never a non-https address', () => {
  expect(playerLinkList({ bullpen: 'https://b', instagram: 'https://i', x: 'javascript:1' }).map(l => l.network)).toEqual(['instagram', 'bullpen'])
  expect(playerLinkList(null)).toEqual([])
})

const acf = (over = {}) => ({ instagram_account: '', twitter_account: '', tiktok_account: '', youtube_account: '', stats_player_id: '', ...over })
const rec = (name: string, over = {}): LeaguePlayerRecord =>
  ({ link: 'https://www.womensprobaseballleague.com/players/a-b/', title: { rendered: name }, acf: acf(over) })
const ada: LinkPerson = { id: 'p1', name: "Áda O'Neil", feedIds: ['f1'] }
const IG = 'https://www.instagram.com/ada/'
const row = (over: Partial<PlayerLinkRow> = {}): PlayerLinkRow =>
  ({ player_id: 'p1', network: 'instagram', url: IG, manual: false, proposed_url: IG, reviewed_url: IG, problem: null, ...over })
const ig = (rows: PlayerLinkRow[]) => rows.find(r => r.network === 'instagram')

describe('planPlayerLinks', () => {
  it('proposes and never publishes, by feed id or by exact name', () => {
    for (const r of [rec('Someone Else', { stats_player_id: 'f1', instagram_account: 'ada' }), rec('Ada O&#8217;Neil', { instagram_account: 'ada' })])
      expect(ig(planPlayerLinks([r], [ada], {}, []).rows)).toMatchObject({ player_id: 'p1', url: null, proposed_url: IG, reviewed_url: null })
  })
  it('matches nobody on a shared name', () => {
    const plan = planPlayerLinks([rec("Ada O'Neil", { instagram_account: 'ada' })], [ada, { ...ada, id: 'p2', feedIds: [] }], {}, [])
    expect(plan).toEqual({ rows: [], unmatched: ["Ada O'Neil"] })
  })
  it('keeps the approved handle live while a changed one waits', () => {
    expect(ig(planPlayerLinks([rec(ada.name, { instagram_account: 'ada2' })], [ada], {}, [row()]).rows))
      .toMatchObject({ url: IG, reviewed_url: IG, proposed_url: 'https://www.instagram.com/ada2/' })
  })
  it('takes down a handle the league removed, but not when the whole record is gone', () => {
    expect(ig(planPlayerLinks([rec(ada.name)], [ada], {}, [row()]).rows)).toMatchObject({ url: null, proposed_url: null, reviewed_url: null })
    expect(planPlayerLinks([], [ada], {}, [row()]).rows).toEqual([])
  })
  it('never moves an owner entry', () => {
    const own = row({ manual: true, url: null })
    expect(ig(planPlayerLinks([rec(ada.name, { instagram_account: 'new' })], [ada], {}, [own]).rows)).toMatchObject({ manual: true, url: null })
    expect(ig(planPlayerLinks([rec(ada.name)], [ada], {}, [row({ manual: true })]).rows)).toMatchObject({ manual: true, url: IG })
  })
  it('carries an approval to the same player under a new id', () => {
    expect(ig(planPlayerLinks([rec(ada.name, { instagram_account: 'ada' })], [{ ...ada, id: 'p9' }], {}, [row()]).rows))
      .toMatchObject({ player_id: 'p9', url: IG, reviewed_url: IG })
  })
  it('writes nothing on a second run', () => {
    const args = [[rec(ada.name, { instagram_account: 'ada', twitter_account: 'Ada O Neil' })], [ada], { [ada.name]: 'https://www.baseball-reference.com/bullpen/Ada' }] as const
    const first = planPlayerLinks(...args, []).rows
    expect(first).toHaveLength(4)
    expect(planPlayerLinks(...args, first).rows).toEqual([])
  })
})

describe('checkLeagueRecords', () => {
  const many = (over = {}) => Array.from({ length: 100 }, (_, i) => rec(`P ${i}`, over))
  it('passes the usual shape', () => { expect(() => checkLeagueRecords(many({ instagram_account: 'a' }), [])).not.toThrow() })
  it('throws on a short list, a missing field, a changed type or vanished accounts', () => {
    expect(() => checkLeagueRecords([rec('A')], [])).toThrow(/returned 1/)
    expect(() => checkLeagueRecords(many({ tiktok_account: undefined }), [])).toThrow(/tiktok_account/)
    expect(() => checkLeagueRecords(many({ instagram_account: { url: 'x' } }), [])).toThrow(/instagram_account/)
    expect(() => checkLeagueRecords(many(), [row()])).toThrow(/down from 1/)
  })
})
