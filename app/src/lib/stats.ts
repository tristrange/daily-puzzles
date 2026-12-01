import { attemptTime } from './playTime'
import { enclosureBestFields, parseEnclosureBest, validatedEnclosureBest, type EnclosureBest } from './enclosureResults'
import type { EnclosureGrid } from '../domain/enclosure'
export type { EnclosureBest } from './enclosureResults'
/**
 * Local solve history: what this browser has finished, and what that adds up to.
 *
 * This history stays on the device; optional publishing has separate storage.
 * A solve is recorded when it
 * happens and never revised, so a streak cannot be quietly rewritten by replaying
 * a day. The first solve of a puzzle is the one that counts — later attempts are
 * left out rather than allowed to overwrite it, because "when did you first get
 * this" is the question a streak is answering.
 *
 * The pure functions take the records as an argument and touch no globals, so the
 * arithmetic can be tested without a browser. The storage wrappers at the bottom
 * are the only part that knows about `localStorage`, and they are as forgiving as
 * the theme's: anything unrecognised is treated as no history at all.
 */

import { PUZZLE_TYPES, type PuzzleType } from '../domain/board'
import { isPuzzleId, parsePuzzleDate, previousPuzzleIds, puzzleDay, puzzleTypeOf } from '../domain/dates'
import { PUZZLE_TYPE_LABEL } from '../domain/games'

/** One finished puzzle. `hints` is how many hints were actually shown, not asked for. */
export type SolveRecord = {
  readonly id: string
  readonly puzzleType: PuzzleType
  readonly size: number
  readonly elapsedMs: number
  readonly attemptElapsedMs?: number
  readonly hints: number
  readonly solvedAt: number
  readonly enclosureFirst?: EnclosureBest
  readonly enclosureBest?: EnclosureBest
  readonly enclosureAlternatives?: readonly EnclosureBest[]
}

export type Stats = {
  readonly solved: number
  readonly currentStreak: number
  readonly bestStreak: number
  readonly fastestMs: number | null
  readonly averageMs: number | null
  readonly hints: number
  readonly byType: Readonly<Record<PuzzleType, number>>
}

/**
 * Where the history is kept between visits. Separate from the theme key so that
 * clearing one never takes the other with it.
 */
export const STATS_STORAGE_KEY = 'daily-puzzles:stats'

/** True for a family the app knows about, so a stored record from a retired one is ignored. */
function isPuzzleType(value: string): value is PuzzleType {
  return (PUZZLE_TYPES as readonly string[]).includes(value)
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * Ids that were repurposed after the fact, and what they used to name.
 *
 * 2026-09-26 shipped as a Star Battle board under the bare date id, long before
 * every day had a companion. That board moved to `-star` and the bare date now
 * holds a Queens puzzle, so a record written against the old id would be read as
 * a solve of the *new* puzzle — and because the first solve of a day wins, the
 * player's real Queens solve for that date could never be recorded.
 *
 * The puzzle's own family is what tells the two apart: a legacy record says
 * `star-battle`, a Queens solve of that date says `queens`. The migration has to
 * happen before the id-family check below, or the legacy record would be dropped
 * as a mismatch instead of moved.
 */
const REPURPOSED_IDS: readonly (readonly [string, string])[] = [['2026-09-26', '2026-09-26-star']]

/** The current id for a repurposed legacy record, or the id unchanged. */
function migratedId(id: string, puzzleType: PuzzleType): string {
  const moved = REPURPOSED_IDS.find(([was]) => was === id)
  return moved !== undefined && puzzleType === 'star-battle' ? moved[1] : id
}

/**
 * One record out of untrusted storage, or `null` if it is not one. Every field is
 * checked rather than cast, because this data is hand-editable and survives
 * across versions: a field that did not exist when the record was written has to
 * drop the record, not become `undefined` in the middle of a streak calculation.
 *
 * The bounds are only what makes a number a number. A puzzle is 1 or more cells
 * wide and a solve takes no less than no time at all; anything stricter would be
 * guessing at the generator's future output and could drop a real solve.
 */
function toRecord(value: unknown): SolveRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const entry = value as Record<string, unknown>
  const { id, puzzleType, size, elapsedMs, hints, solvedAt } = entry
  if (typeof id !== 'string' || !isPuzzleId(id)) return null
  if (typeof puzzleType !== 'string' || !isPuzzleType(puzzleType)) return null
  if (!isWholeNumber(size) || size === 0) return null
  if (!isWholeNumber(elapsedMs)) return null
  if (!isWholeNumber(hints)) return null
  if (!isWholeNumber(solvedAt)) return null
  const canonicalId = migratedId(id, puzzleType)
  if (puzzleTypeOf(canonicalId) !== puzzleType) return null
  const alternatives: unknown[] = Array.isArray(entry['enclosureAlternatives']) ? entry['enclosureAlternatives'] : []
  const best = puzzleType === 'enclosure' ? enclosureBestFields([entry['enclosureBest'], ...alternatives]) : {}
  const first = puzzleType === 'enclosure' ? parseEnclosureBest(entry['enclosureFirst']) : null
  return { id: canonicalId, puzzleType, size, elapsedMs, ...attemptTime(entry['attemptElapsedMs'], elapsedMs), hints, solvedAt, ...best, ...(first?.achievedAt === solvedAt ? { enclosureFirst: first } : {}) }
}

/**
 * Stored history as records, oldest day first. A hand-edited or truncated file
 * loses its bad entries instead of the whole thing, and a puzzle id that appears
 * twice keeps its earliest solve, so a duplicated file cannot invent a longer
 * streak than the days actually played. A repurposed id is moved to its current
 * puzzle before that duplicate check, so the old and new copies cannot both count.
 */
export function parseStats(value: string | null | undefined): readonly SolveRecord[] {
  if (value === null || value === undefined) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const records: SolveRecord[] = []
  for (const entry of parsed) {
    const record = toRecord(entry)
    if (record !== null) records.push(record)
  }
  const earliest = new Map<string, SolveRecord>()
  for (const record of records) {
    const held = earliest.get(record.id)
    if (held === undefined) earliest.set(record.id, record)
    else if (record.puzzleType === 'enclosure' && held.puzzleType === 'enclosure') {
      const first = record.solvedAt < held.solvedAt ? record : held
      const knownFirst = record.solvedAt === held.solvedAt ? held.enclosureFirst ?? record.enclosureFirst : first.enclosureFirst
      const best = enclosureBestFields([held.enclosureBest, ...(held.enclosureAlternatives ?? []), record.enclosureBest, ...(record.enclosureAlternatives ?? [])])
      const { enclosureBest: _discard, enclosureAlternatives: _alternatives, ...completion } = first
      earliest.set(record.id, { ...completion, ...(knownFirst ? { enclosureFirst: knownFirst } : {}), ...best })
    } else if (record.solvedAt < held.solvedAt) earliest.set(record.id, record)
  }
  return [...earliest.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
}

/**
 * History with one solve added. The first solve of a day is kept: replaying a
 * puzzle leaves the record alone rather than restating when it was solved.
 *
 * The new list goes back through `parseStats` so that it is normalised exactly
 * like a list read from storage — sorted, and free of a duplicate id — rather
 * than carrying a second set of rules that could disagree with the first.
 */
export function addSolve(
  records: readonly SolveRecord[],
  record: SolveRecord,
): readonly SolveRecord[] {
  if (record.puzzleType !== 'enclosure' && records.some((held) => held.id === record.id)) return records
  return parseStats(JSON.stringify([...records, record]))
}

const DAY_MS = 86_400_000

function daysBetween(laterId: string, earlierId: string): number {
  return Math.round((parsePuzzleDate(laterId).getTime() - parsePuzzleDate(earlierId).getTime()) / DAY_MS)
}

/**
 * The calendar days a set of records covers, each counted once.
 *
 * A day now carries two puzzles, so a record's id is not its day: streak maths
 * has to collapse the `-star` companion onto the same day as its Queens
 * sibling, or a player who only plays Star Battle would be credited no streak
 * at all, and one who plays both would have their best streak reset by the
 * second solve of a day they had already counted.
 */
function solvedDays(records: readonly SolveRecord[]): Set<string> {
  return new Set(records.map((record) => puzzleDay(record.id)))
}

/**
 * Consecutive solved days ending today.
 *
 * A day you have not played yet does not break the streak, so this counts back
 * from yesterday when today is still unsolved. Otherwise the streak would read
 * zero every morning and the number would be useless.
 */
export function currentStreak(records: readonly SolveRecord[], todayId: string): number {
  if (records.length === 0) return 0
  const solved = solvedDays(records)
  const days = previousPuzzleIds(todayId, records.length + 1)
  let streak = 0
  for (const day of solved.has(days[0] as string) ? days : days.slice(1)) {
    if (!solved.has(day)) break
    streak += 1
  }
  return streak
}

/** The longest run of consecutive solved days ever recorded. */
export function bestStreak(records: readonly SolveRecord[]): number {
  const days = [...solvedDays(records)].sort()
  let best = 0
  let run = 0
  let previousDay: string | null = null
  for (const day of days) {
    run = previousDay !== null && daysBetween(day, previousDay) === 1 ? run + 1 : 1
    if (run > best) best = run
    previousDay = day
  }
  return best
}

/**
 * The `limit` most recently *completed* solves, newest completion first.
 *
 * Ordered by when the solve happened, not by which day it is: a player who
 * returns to an older archive puzzle completes it today, and sorting by puzzle
 * id would file that under its date — pushing it off a list of the latest
 * solves entirely, which is the one list a player looks at.
 */
export function mostRecentSolves(
  records: readonly SolveRecord[],
  limit: number,
): readonly SolveRecord[] {
  return [...records]
    .sort((a, b) => b.solvedAt - a.solvedAt || (a.id < b.id ? 1 : -1))
    .slice(0, Math.max(0, limit))
}

/** Everything the stats page shows, derived from the records. */
export function summarise(records: readonly SolveRecord[], todayId: string): Stats {
  const solved = records.length
  if (solved === 0) {
    return {
      solved: 0,
      currentStreak: 0,
      bestStreak: 0,
      fastestMs: null,
      averageMs: null,
      hints: 0,
      byType: emptyByType(),
    }
  }
  const elapsed = records.map((record) => record.elapsedMs)
  const total = elapsed.reduce((sum, ms) => sum + ms, 0)
  return {
    solved,
    currentStreak: currentStreak(records, todayId),
    bestStreak: bestStreak(records),
    fastestMs: Math.min(...elapsed),
    averageMs: Math.round(total / solved),
    hints: records.reduce((sum, record) => sum + record.hints, 0),
    byType: Object.fromEntries(
      PUZZLE_TYPES.map((type) => [
        type,
        records.filter((record) => record.puzzleType === type).length,
      ]),
    ) as Record<PuzzleType, number>,
  }
}

/**
 * The per-family solve counts as one sentence, or `null` when there is no split
 * to report.
 *
 * Built by walking `PUZZLE_TYPES` rather than naming families in the copy: the
 * stats page used to print "N Queens and M Star Battle" literally, so a third
 * family's solves would have been left out of the sentence with nothing saying
 * so, and a family with no solves was printed as a zero. The wording comes from
 * `PUZZLE_TYPE_LABEL`, so a rename has one home and lands here too.
 *
 * `null` below two families because a split of one is just the total again —
 * the same instinct as the old gate, which hid the line until a second family
 * had a solve, without its habit of reporting `0 Queens` to get there.
 *
 * The list is joined by `Intl.ListFormat` rather than by hand so that a third
 * family is punctuation and not a branch: `"A and B"`, `"A, B, and C"`, with
 * the locale pinned because this is copy, not a localisation.
 */
export function formatSolveCounts(byType: Readonly<Record<PuzzleType, number>>): string | null {
  const parts = PUZZLE_TYPES.flatMap((type) => {
    const count = byType[type] ?? 0
    return count > 0 ? [`${count} ${PUZZLE_TYPE_LABEL[type]}`] : []
  })
  if (parts.length < 2) return null
  return new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(parts)
}

/** One zero tally per registered family, so an empty history names them all. */
function emptyByType(): Record<PuzzleType, number> {
  return Object.fromEntries(PUZZLE_TYPES.map((type) => [type, 0])) as Record<PuzzleType, number>
}

/**
 * Two histories merged into one, keeping the earliest solve for each puzzle.
 * Both sides are normalised through the same parser as storage, so an imported
 * file cannot invent an unknown family or bypass the duplicate rule.
 */
export function mergeStats(
  records: readonly SolveRecord[],
  imported: readonly SolveRecord[],
): readonly SolveRecord[] {
  return parseStats(JSON.stringify([...records, ...imported]))
}

/**
 * The stored history. Private browsing and blocked storage throw on *access*, not
 * just on write, so this has to be defensive to be worth having — a player who
 * blocks storage should still get a playable game.
 *
 * Migration is part of parsing rather than writing, so a player who only ever
 * reads their stats still sees them under the right puzzle. The next solve
 * persists the corrected ids, since `storeSolve` writes back everything it read.
 */
export function readStoredStats(): readonly SolveRecord[] {
  try {
    return parseStats(localStorage.getItem(STATS_STORAGE_KEY))
  } catch {
    return []
  }
}

/**
 * Merge a JSON backup into this browser's history and persist the result.
 * Malformed entries are dropped; a malformed file leaves the stored history
 * untouched. Returns the merged list, how many valid, distinct backups it read,
 * and whether the merged list could be saved, so the page can distinguish an
 * empty file from a browser that refused storage.
 */
export function importStoredStats(value: string): {
  readonly records: readonly SolveRecord[]
  readonly imported: number
  readonly persisted: boolean
} {
  const imported = parseStats(value)
  const records = mergeStats(readStoredStats(), imported)
  let persisted = false
  if (imported.length > 0) {
    try {
      localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(records))
      persisted = true
    } catch {
      // The page still shows the merged history for this visit; storage denial
      // is already handled the same way for ordinary solves.
    }
  }
  return { records, imported: imported.length, persisted }
}

/**
 * Forget everything: the key is removed rather than written empty, so a player who
 * has cleared their history is not left with an artefact of having had one.
 *
 * Only the solve history goes. The theme is a separate key on purpose — clearing
 * your solves should not also reset a preference you made once, and a player who
 * wants that back has a control for it in the header.
 *
 * Returns the empty history, which is what the page renders afterwards, so the
 * caller does not have to know what clearing means for its state.
 */
export function clearStats(): readonly SolveRecord[] {
  try {
    localStorage.removeItem(STATS_STORAGE_KEY)
  } catch {
    // Nothing to do: a browser that refuses the removal has not kept a history
    // this page can see either, since reading it is guarded the same way.
  }
  return []
}

/** Record a solve, keeping the history sorted. A puzzle already solved is left alone. */
export function storeSolve(record: SolveRecord): readonly SolveRecord[] {
  return tryStoreSolve(record).records
}

export function tryStoreSolve(record: SolveRecord): {
  records: readonly SolveRecord[]
  firstSolve: SolveRecord | null
  persisted: boolean
} {
  let previous: readonly SolveRecord[]
  try {
    previous = parseStats(localStorage.getItem(STATS_STORAGE_KEY))
  } catch {
    return { records: addSolve([], record), firstSolve: null, persisted: false }
  }
  const firstSolve = record.puzzleType === 'enclosure' ? null : previous.find((held) => held.id === record.id) ?? null
  const records = addSolve(previous, record)
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(records))
    return { records, firstSolve, persisted: true }
  } catch {
    return { records, firstSolve, persisted: firstSolve !== null }
  }
}

/** Save a verified result while preserving results for other boards. */
export function storeEnclosureResult(record: SolveRecord, grid: EnclosureGrid): readonly SolveRecord[] {
  const records = readStoredStats()
  if (!validatedEnclosureBest(record, grid)) return records
  const merged = addSolve(records, record)
  try { localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(merged)) } catch { /* Storage may be unavailable. */ }
  return merged
}

/**
 * Web Locks name serializing solve recording across tabs of this origin.
 * The read-modify-write in `tryStoreSolve` can interleave with another tab's
 * write between the two `localStorage` calls, silently dropping one solve
 * record (and with it, streak data); holding this lock makes the pair atomic
 * across tabs. Browsers without Web Locks get the plain synchronous path.
 */
const STATS_LOCK = 'daily-puzzles:stats'

function crossTabLock(): LockManager | undefined {
  return typeof navigator !== 'undefined' ? navigator.locks : undefined
}

/**
 * Run `work` under the cross-tab lock, falling back to running it directly
 * when Web Locks is missing *or the lock cannot be acquired*. Restricted
 * contexts can expose `navigator.locks` while `request()` rejects with a
 * `SecurityError`; that rejection must not escape, or callers would see an
 * unhandled promise failure instead of the ordinary persisted/not-persisted
 * result. `work` is a pure storage round-trip, so running it again after a
 * failed acquisition is safe.
 */
function withStatsLock<T>(work: () => T): Promise<T> {
  const locks = crossTabLock()
  if (!locks) return Promise.resolve(work())
  return locks.request(STATS_LOCK, work).catch(() => work())
}

/**
 * `tryStoreSolve` under the cross-tab lock when the browser supports Web
 * Locks. The promise resolves once the write has happened, so the returned
 * records are safe to render from.
 */
export function storeSolveCoordinated(record: SolveRecord): Promise<{
  records: readonly SolveRecord[]
  firstSolve: SolveRecord | null
  persisted: boolean
}> {
  return withStatsLock(() => tryStoreSolve(record))
}

/** `storeEnclosureResult` under the cross-tab lock when supported. */
export function storeEnclosureResultCoordinated(
  record: SolveRecord,
  grid: EnclosureGrid,
): Promise<readonly SolveRecord[]> {
  return withStatsLock(() => storeEnclosureResult(record, grid))
}
