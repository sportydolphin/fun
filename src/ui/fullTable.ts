import { useSyncExternalStore } from 'react'

// A PHONE READS A RANKED LIST, and this is the escape hatch for the reader who wants the grid anyway:
// one preference for every board that draws both, the Stats table and Find's answers alike, so a
// reader who picked the grid on one does not find a list on the next. Remembered, because it is how
// someone reads rather than a state of the page. Off by default.
//
// The key predates Find's list (Dec 8, 2026) and keeps its name, so a choice made then still holds.
const KEY = 'wpbl_stats_full_table'
const listeners = new Set<() => void>()
// This page's choice, so the switch still works where storage throws (a private window).
let chosen: boolean | null = null

export function readFullTable(): boolean {
  if (chosen != null) return chosen
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setFullTable(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); chosen = null } catch { chosen = on }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** The reader's choice of the grid over the list, shared by every board that offers both. */
export function useFullTable(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, readFullTable, () => false), setFullTable]
}
