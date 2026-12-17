import { supabase } from '../lib/supabase'
import type { ScoutLine, ScoutPerson } from './lines'

// The scouting hub's reads (docs/SCOUTING_HUB.md). Every one is a definer RPC that writes the
// access log before it answers, so there is no direct table read anywhere in this section: a
// read that skipped the RPC would be a read the owner never sees.

/** What the database says when the caller is not a member: an answer, never an error, because
 *  an error would roll back the log row that records the refusal. */
interface Denied { denied: true; email?: string | null }
const isDenied = (x: unknown): x is Denied => !!x && typeof x === 'object' && (x as Denied).denied === true

// Dev preview: on `npm run dev` with nobody signed in, ScoutingPage turns this on and every read
// below answers from devFixtures.ts (made-up players) instead of the RPCs, which would refuse.
// `import.meta.env.DEV` is false in a production build, so these branches and the fixtures'
// chunk are dropped there.
let preview = false
export function setScoutPreview(on: boolean) { if (import.meta.env.DEV) preview = on }
const dev = () => (import.meta.env.DEV && preview ? import('./devFixtures') : null)

export type Gate = { state: 'member'; name: string; email: string; canMatch: boolean } | { state: 'denied'; email: string | null }

export async function fetchScoutGate(): Promise<Gate> {
  const fx = await dev(); if (fx) return fx.gate()
  const { data, error } = await supabase.rpc('scout_whoami')
  if (error) throw error
  if (isDenied(data)) return { state: 'denied', email: data.email ?? null }
  const d = data as { name: string | null; email: string | null; can_match?: boolean }
  return { state: 'member', name: d.name ?? '', email: d.email ?? '', canMatch: d.can_match === true }
}

/** `notes` is each person's count of notes, by person id; absent before migration 20261217053505. */
export interface ProspectData { people: ScoutPerson[]; lines: ScoutLine[]; notes?: Record<string, number> }

export async function fetchProspects(includeRostered: boolean): Promise<ProspectData | null> {
  const fx = await dev(); if (fx) return fx.prospects(includeRostered)
  const { data, error } = await supabase.rpc('scout_prospects', { p_include_rostered: includeRostered })
  if (error) throw error
  if (isDenied(data)) return null
  return data as ProspectData
}

/** A member's note on a player, shared with every member. `written_on` is the name it was written
 *  under when that was a player since matched to this one (the note follows the match). */
export interface ScoutNote {
  id: number
  body: string
  author: string
  created_at: string
  can_delete: boolean
  written_on: string | null
}

export interface PlayerData { person: ScoutPerson | null; lines: ScoutLine[]; notes?: ScoutNote[] }

export async function fetchScoutPlayer(id: string): Promise<PlayerData | null> {
  const fx = await dev(); if (fx) return fx.player(id)
  const { data, error } = await supabase.rpc('scout_player', { p_id: id })
  if (error) throw error
  if (isDenied(data)) return null
  return data as PlayerData
}

/** Logged before the file is built; a refusal (membership taken back mid-session) stops it. */
export async function noteExport(what: string): Promise<boolean> {
  if (await dev()) return true
  const { data, error } = await supabase.rpc('scout_note_export', { p_what: what })
  if (error) throw error
  return data === true
}

/** A write's answer: the player's notes as they now stand, or an error to show. */
export type NotesResult = { notes: ScoutNote[] } | { error: string }

function notesResult(data: unknown): NotesResult {
  if (isDenied(data)) return { error: 'No access.' }
  const d = data as { ok?: boolean; error?: string; notes?: ScoutNote[] }
  return d.ok ? { notes: d.notes ?? [] } : { error: d.error ?? 'Could not save.' }
}

export async function addNote(personId: string, body: string): Promise<NotesResult> {
  const fx = await dev(); if (fx) return fx.addNote(personId, body)
  const { data, error } = await supabase.rpc('scout_note_add', { p_person_id: personId, p_body: body })
  if (error) throw error
  return notesResult(data)
}

export async function deleteNote(id: number, personId: string): Promise<NotesResult> {
  const fx = await dev(); if (fx) return fx.deleteNote(id, personId)
  const { data, error } = await supabase.rpc('scout_note_delete', { p_id: id, p_person_id: personId })
  if (error) throw error
  return notesResult(data)
}

// ── The matcher ─────────────────────────────────────────────────────────────────────────────
// Members the owner allows answer which Omyutech player, if any, is a player the hub already holds.
// The readers apply an answer at once (scout_all_lines); nothing is reloaded.

export interface MatchCandidate { omyu_id: string; omyu_name: string; birth_date: string; teams: string[]; same_day: boolean }

export interface MatchQuestion {
  source: string
  hub_id: string
  hub_name: string
  hub_birth: string | null
  candidates: MatchCandidate[]
  /** A candidate's id, "none", or null while open. */
  answer: string | null
  answered_by: string | null
  answered_at: string | null
}

export interface MatchData { questions: MatchQuestion[]; people: ScoutPerson[]; lines: ScoutLine[] }

export async function fetchMatches(): Promise<MatchData | null> {
  const fx = await dev(); if (fx) return fx.matches()
  const { data, error } = await supabase.rpc('scout_match_list')
  if (error) throw error
  if (isDenied(data)) return null
  return data as MatchData
}

/** An answer, "none", or null to reopen. Resolves to an error to show, or null when saved. */
export async function answerMatch(source: string, hubId: string, answer: string | null): Promise<string | null> {
  const fx = await dev(); if (fx) return fx.answerMatch(hubId, answer)
  const { data, error } = await supabase.rpc('scout_match_answer', { p_source: source, p_hub_id: hubId, p_answer: answer })
  if (error) throw error
  if (isDenied(data)) return 'No matcher access.'
  const d = data as { ok?: boolean; error?: string }
  return d.ok ? null : (d.error ?? 'Could not save.')
}

// ── The owner's side ────────────────────────────────────────────────────────────────────────

export interface ScoutMember {
  email: string
  name: string
  active: boolean
  can_match: boolean
  added_at: string
  has_account: boolean
  last_seen: string | null
  reads: number
}

export interface ScoutLogRow {
  id: number
  at: string
  email: string | null
  allowed: boolean
  view: string
  subject: string | null
  ip: string | null
  country: string | null
  user_agent: string | null
  first_seen: boolean
}

export async function fetchScoutAccess(days: number): Promise<{ members: ScoutMember[]; log: ScoutLogRow[] }> {
  const { data, error } = await supabase.rpc('admin_scout_access', { p_days: days })
  if (error) throw error
  return data as { members: ScoutMember[]; log: ScoutLogRow[] }
}

export async function saveScoutMember(email: string, name: string, active: boolean): Promise<void> {
  const { error } = await supabase.rpc('admin_scout_member_save', { p_email: email, p_name: name, p_active: active })
  if (error) throw error
}

export async function saveScoutMatcher(email: string, canMatch: boolean): Promise<void> {
  const { error } = await supabase.rpc('admin_scout_member_matcher', { p_email: email, p_can_match: canMatch })
  if (error) throw error
}
