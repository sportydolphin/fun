import { describe, it, expect } from 'vitest'
import { plateAppearanceLines, playTotals, type PlateAppearanceLine, type PlayTotals } from '../../league/inningLines'
import { archivedSeasons, archiveTable, leagueTable } from './archive'
import { withDirections } from '../derive/spray'
import { WPBL_LEAGUE } from '../league'
import { applyPlayCorrections, type WpblPlayCorrection } from '../playCorrections'
import { withDetails, type DetailRow } from '../playDetails'
import type { WpblBattingLine, WpblGame, WpblPlayer, WpblRunValuePlay } from '../types'

// What only the play log knows about a player's game (ground balls, pulled balls, pitches seen, bunts,
// pickoffs), summed per player per game for Find and the live notes. The same plate appearances are
// filed twice, under the batter and under the pitcher, so the two sides must add up to each other.

for (const season of archivedSeasons()) {
  describe(`play-log totals, ${season}`, () => {
    const games = archiveTable<WpblGame>('wpbl_games', [season])
    const log = applyPlayCorrections(
      archiveTable<WpblRunValuePlay>('wpbl_game_plays', [season]), archiveTable<WpblPlayCorrection>('wpbl_play_corrections', [season]))
    const plays = withDirections(withDetails(log, archiveTable<DetailRow>('wpbl_play_details', [season])), leagueTable<WpblPlayer>('wpbl_players'))
    const totals = playTotals(WPBL_LEAGUE, plays, games)
    const pas = plateAppearanceLines(WPBL_LEAGUE, plays, games)
    const sum = (k: keyof PlayTotals) => [...totals.values()].reduce((n, t) => n + (t[k] as number), 0)

    it('files every batted ball under its batter and its pitcher', () => {
      for (const [bat, arm] of [['gbs', 'gba'], ['lds', 'lda'], ['fbs', 'fba'], ['pus', 'pua'], ['ftips', 'ftipa']] as const) expect(sum(bat), bat).toBe(sum(arm))
      for (const k of ['gbs', 'lds', 'fbs', 'pus', 'pulls', 'ctrs', 'oppos'] as const) expect(sum(k), `no ${k} in a season`).toBeGreaterThan(50)
      const tally = (k: 'tally' | 'tallyA') => {
        const out: Record<string, number> = {}
        for (const t of totals.values()) for (const [f, n] of Object.entries(t[k])) out[f] = (out[f] ?? 0) + n
        return out
      }
      expect(tally('tally')).toEqual(tally('tallyA'))
    })

    it('adds up each player\'s own plate appearances, game by game', () => {
      const FIELDS: [keyof PlayTotals, keyof PlateAppearanceLine][] = [
        ['gbs', 'gb'], ['lds', 'ld'], ['fbs', 'fb'], ['pus', 'pu'], ['ftips', 'ftip'], ['pulls', 'pull'], ['ctrs', 'ctr'], ['oppos', 'oppo'],
        ['pitches', 'pitches'], ['bunts', 'bunt'], ['ifh', 'ifh'],
      ]
      const own = new Map<string, PlateAppearanceLine[]>()
      for (const l of pas) if (l.batter_id) own.set(`${l.game_id}|${l.batter_id}`, [...(own.get(`${l.game_id}|${l.batter_id}`) ?? []), l])
      for (const [key, t] of totals) {
        const ls = own.get(key) ?? []
        const got = FIELDS.map(([k]) => t[k]), want = FIELDS.map(([, f]) => ls.reduce((n, l) => n + ((l[f] as number | undefined) ?? 0), 0))
        expect(got, key).toEqual(want)
        expect(t.bunth, key).toBe(ls.filter(l => l.bunt && l.h).length)
        expect(t.phh, key).toBe(ls.filter(l => l.ph && l.h).length)
      }
    })

    it('credits no more hits of a kind than the box score has', () => {
      const box = new Map(archiveTable<WpblBattingLine>('wpbl_batting_lines', [season]).map(l => [`${l.game_id}|${l.player_id}`, l]))
      for (const [key, t] of totals) {
        const l = box.get(key)
        if (!l) continue
        const singles = l.h - l.doubles - l.triples - l.hr
        expect(t.bunth, key).toBeLessThanOrEqual(singles)
        expect(t.ifh, key).toBeLessThanOrEqual(singles)
        expect(t.phh, key).toBeLessThanOrEqual(l.h)
      }
    })

    it('gives each pickoff to a pitcher, and to the runner where the log names one', () => {
      const text = plays.filter(p => games.some(g => g.id === p.game_id)).map(p => p.narrative ?? '')
      const said = text.reduce((n, t) => n + (t.match(/picked off/gi)?.length ?? 0), 0)
      expect(said).toBeGreaterThan(0)
      expect(sum('pk')).toBe(said)
      expect(sum('pko')).toBe(said)
      expect(sum('sbh')).toBe(text.reduce((n, t) => n + (t.match(/stole home/gi)?.length ?? 0), 0))
    })
  })
}
