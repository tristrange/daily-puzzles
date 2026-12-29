/**
 * First-run onboarding: which game families a player has already been
 * introduced to.
 *
 * The introduction shows once per *family* — not per puzzle, date, board size
 * or difficulty variant — so the record is keyed by `PuzzleType`. The stored
 * shape is versioned (`{ version, introduced }`) so a future version can add
 * fields without this one misreading it; anything unrecognised, including a
 * newer version, parses as "nothing introduced yet", which is the safe
 * answer because the only cost of re-showing is one dismissible panel.
 *
 * A family counts as already known without a stored flag when this browser
 * holds completion or progress evidence for it (solve history, a saved
 * unfinished attempt, a finished lesson). Browsing or prefetching a puzzle
 * page writes none of those, so merely loading a board never marks its family
 * as introduced; only dismissing the panel (or taking its lesson) does.
 */

import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { puzzleTypeOf } from '../domain/dates'
import { readStoredStats } from './stats'

export const ONBOARDING_STORAGE_KEY = 'daily-puzzles:onboarding'
export const ONBOARDING_VERSION = 1

export type OnboardingRecord = {
  readonly version: typeof ONBOARDING_VERSION
  /** Families the player has seen the introduction for, mapped to when (ms since epoch). */
  readonly introduced: Readonly<Partial<Record<PuzzleType, number>>>
}

export function emptyOnboardingRecord(): OnboardingRecord {
  return { version: ONBOARDING_VERSION, introduced: {} }
}

function isWholeTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Parse a stored record; anything malformed or from another version is empty. */
export function parseOnboardingRecord(raw: string | null | undefined): OnboardingRecord {
  if (raw == null || raw === '') return emptyOnboardingRecord()
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return emptyOnboardingRecord()
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return emptyOnboardingRecord()
  const saved = value as Record<string, unknown>
  if (saved['version'] !== ONBOARDING_VERSION) return emptyOnboardingRecord()
  const introducedRaw = saved['introduced']
  if (typeof introducedRaw !== 'object' || introducedRaw === null || Array.isArray(introducedRaw)) {
    return emptyOnboardingRecord()
  }
  const introduced: Partial<Record<PuzzleType, number>> = {}
  for (const [key, when] of Object.entries(introducedRaw as Record<string, unknown>)) {
    if ((PUZZLE_TYPES as readonly string[]).includes(key) && isWholeTimestamp(when)) {
      introduced[key as PuzzleType] = when
    }
  }
  return { version: ONBOARDING_VERSION, introduced }
}

/**
 * The stored record, or empty. Private browsing and blocked storage throw on
 * *access*, not just on write, so the read is defensive like the theme's.
 */
export function readOnboardingRecord(): OnboardingRecord {
  try {
    return parseOnboardingRecord(localStorage.getItem(ONBOARDING_STORAGE_KEY))
  } catch {
    return emptyOnboardingRecord()
  }
}

export function isIntroduced(record: OnboardingRecord, type: PuzzleType): boolean {
  return record.introduced[type] !== undefined
}

/**
 * Record that `type` has been introduced. Returns false when the write did
 * not land (storage full or blocked); the panel still closes for this visit,
 * it just may show again after a reload.
 */
export function markIntroduced(type: PuzzleType, when: number = Date.now()): boolean {
  const record = readOnboardingRecord()
  const next: OnboardingRecord = {
    version: ONBOARDING_VERSION,
    introduced: { ...record.introduced, [type]: when },
  }
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(next))
    return true
  } catch {
    return false
  }
}

/**
 * Daily-progress storage prefixes, one per family group. Preview attempts
 * live under their own prefixes and are deliberately not evidence: playing a
 * practice board is not playing the daily game.
 */
const PROGRESS_PREFIXES = [
  'daily-puzzles.marks-progress.',
  'daily-puzzles.track-progress.',
  'daily-puzzles.word-progress.',
  'daily-puzzles.sudoku.v1.',
  'daily-puzzles.tents.v1.',
  'daily-puzzles.trio.v1.',
  'daily-puzzles.galaxies.v1.',
  'daily-puzzles.nurikabe.v1.',
  'daily-puzzles.enclosure-progress.',
] as const

const LESSON_KEY = /^daily-puzzles:([a-z-]+)-lessons:v1$/

/**
 * The family a stored key belongs to, or null. Progress keys carry a puzzle
 * id after the prefix (with an optional `.vN` version tail); lesson keys name
 * the family in the key and count only when they list completed lessons.
 */
export function familyOfStoredKey(key: string): PuzzleType | null {
  for (const prefix of PROGRESS_PREFIXES) {
    if (!key.startsWith(prefix)) continue
    let id = key.slice(prefix.length)
    if (id.includes('preview')) return null
    id = id.replace(/\.v\d+$/, '')
    return puzzleTypeOf(id)
  }
  const lesson = LESSON_KEY.exec(key)
  if (lesson?.[1] && (PUZZLE_TYPES as readonly string[]).includes(lesson[1])) {
    return lesson[1] as PuzzleType
  }
  return null
}

/**
 * Whether a saved progress record shows the family was actually played:
 * recorded play time or shown hints. Merely opening a puzzle page writes a
 * zero-time, empty-board record (the clock saves on unmount), so a key alone
 * is not evidence — that is what keeps prefetching or a first glance from
 * suppressing the introduction.
 */
export function isPlayedProgressValue(raw: string | null): boolean {
  if (raw == null) return false
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
    const saved = value as Record<string, unknown>
    if (typeof saved['elapsedMs'] === 'number' && saved['elapsedMs'] > 0) return true
    if (typeof saved['hints'] === 'number' && saved['hints'] > 0) return true
    return false
  } catch {
    return false
  }
}

function isCompletedLessons(raw: string | null): boolean {
  try {
    const completed = JSON.parse(raw ?? 'null')
    return Array.isArray(completed) && completed.length > 0
  } catch {
    return false
  }
}

/**
 * Whether this browser already shows the family was played: a recorded solve,
 * a saved unfinished daily attempt, or a finished lesson. Never throws —
 * with storage unavailable there is simply no evidence.
 */
export function hasPlayedEvidence(type: PuzzleType, galaxyKeys?: Record<string, string>): boolean {
  try {
    if (readStoredStats().some((record) => record.puzzleType === type)) return true
    if (type === 'galaxies' && galaxyKeys && Object.entries(galaxyKeys).some(([key, raw]) =>
      key.startsWith('daily-puzzles.galaxies.v1.') && isPlayedProgressValue(raw))) return true
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key === null || (galaxyKeys && key.startsWith('daily-puzzles.galaxies.v1.'))) continue
      const family = familyOfStoredKey(key)
      if (family !== type) continue
      const value = localStorage.getItem(key)
      if (LESSON_KEY.test(key) ? isCompletedLessons(value) : isPlayedProgressValue(value)) return true
    }
    return false
  } catch {
    return false
  }
}

/**
 * Whether the first-run introduction should appear for a family: not yet
 * acknowledged, and no evidence this player has already played it.
 */
export function shouldShowOnboarding(type: PuzzleType, galaxyKeys?: Record<string, string>): boolean {
  return !isIntroduced(readOnboardingRecord(), type) && !hasPlayedEvidence(type, galaxyKeys)
}
