// Frozen v1 writer for mixed-version browser regressions and jsdom fixtures only.
import { checkGalaxies, galaxyFingerprint, type GalaxyGrid, type GalaxySnapshot } from '../domain/galaxies'
import { validPlayTime, type PlayTime } from './playTime'
import { forgetProgressKey, writeMergedProgress, type ProgressMergeHook } from './progressMerge'
import {
  decodeGalaxyProgress, encodeGalaxyProgress, galaxyProgressKey as key, serializeGalaxyAttempt, validSavedWalls,
  type GalaxyAttempt, type GalaxyProgress,
} from './galaxySnapshot'

export type { GalaxyAttempt, GalaxyProgress } from './galaxySnapshot'

// Associates this tab's committed walls Set with the board revision it loaded
// or committed. Each commit creates a fresh Set (even for note-only edits), so
// the Set identity uniquely identifies the revision. Notes travel with the
// walls in the same snapshot object; the revision covers both.
const boardRevisions = new WeakMap<ReadonlySet<string>, unknown>()

// A clock update keeps the revision and savedAt of the board it advances.
const mergeGalaxyAttempt: ProgressMergeHook = (local, incoming, merged) => {
  if (typeof local['revision'] === 'string' && local['revision'] === incoming['revision']
    && typeof local['attemptElapsedMs'] === 'number' && typeof incoming['attemptElapsedMs'] === 'number') {
    return { ...merged, attemptElapsedMs: Math.max(local['attemptElapsedMs'], incoming['attemptElapsedMs']) }
  }
  return merged
}

const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function readGalaxyAttempt(board: GalaxyGrid): GalaxyAttempt | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(board)) ?? 'null')
    const attempt = decodeGalaxyProgress(board, saved)
    if (attempt) boardRevisions.set(attempt.walls, saved.revision ?? saved.savedAt)
    return attempt
  } catch { return null }
}

export function readGalaxyProgress(board: GalaxyGrid): GalaxyProgress | null {
  const attempt = readGalaxyAttempt(board)
  return attempt && serializeGalaxyAttempt(attempt)
}

export function storeGalaxyProgress(board: GalaxyGrid, snapshot: GalaxySnapshot, time: PlayTime, hints: number): boolean {
  const progress = encodeGalaxyProgress(board, snapshot, time, hints)
  if (!progress) return false
  if (checkGalaxies(board, snapshot.walls).startsWith('Solved!')) {
    clearGalaxyProgress(board)
    return true
  }
  const revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
  const written = writeMergedProgress(key(board), {
    version: 1,
    revision,
    board: galaxyFingerprint(board),
    ...progress,
  }, mergeGalaxyAttempt)
  if (written) boardRevisions.set(snapshot.walls, revision)
  return written
}

/** Counter-only flushes preserve the stored walls, notes and revision; real edits use storeGalaxyProgress. */
function mergeGalaxyClock(board: GalaxyGrid, snapshot: GalaxySnapshot, time: PlayTime, hints?: number): boolean {
  if (!validPlayTime(time) || (hints !== undefined && !count(hints))) return false
  try {
    const storageKey = key(board)
    const raw = localStorage.getItem(storageKey)
    if (raw === null) {
      // Start timing an untouched puzzle, but respect progress removed on solve.
      if (boardRevisions.has(snapshot.walls) || snapshot.walls.size || snapshot.notes.cells.size || snapshot.notes.edges.size) return true
      return storeGalaxyProgress(board, snapshot, time, hints ?? 0)
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return true
    const saved = parsed as Record<string, unknown>
    if (saved['version'] !== 1 || saved['board'] !== galaxyFingerprint(board)
      || !count(saved['elapsedMs']) || !count(saved['hints'])
      || !validSavedWalls(board, saved['walls'])) return true
    const sameRevision = boardRevisions.has(snapshot.walls)
      && boardRevisions.get(snapshot.walls) === (saved['revision'] ?? saved['savedAt'])
    // Even a tab opened before the first move must respect a later removal.
    if (!boardRevisions.has(snapshot.walls)) boardRevisions.set(snapshot.walls, null)
    const elapsedMs = Math.max(saved['elapsedMs'], time.elapsedMs)
    // Clock and hint flushes merge counters only: the stored walls, notes,
    // revision and savedAt always stay from the most recent committed snapshot.
    const updated: Record<string, unknown> = { ...saved, elapsedMs }
    const savedAttempt = saved['attemptElapsedMs']
    if (sameRevision && time.attemptElapsedMs !== undefined
      && time.attemptElapsedMs > (count(savedAttempt) ? savedAttempt : -1)) {
      updated['attemptElapsedMs'] = time.attemptElapsedMs
    }
    if (hints !== undefined) updated['hints'] = Math.max(saved['hints'], hints)
    const next = JSON.stringify(updated)
    if (next !== raw) localStorage.setItem(storageKey, next)
    return true
  } catch {
    return false
  }
}

/** Clock flushes keep the last committed board, even while a drag is in progress. */
export function storeGalaxyTime(board: GalaxyGrid, snapshot: GalaxySnapshot, time: PlayTime): boolean {
  return mergeGalaxyClock(board, snapshot, time)
}

/** Hint flushes count help without replacing a newer tab's walls, notes or attempt. */
export function storeGalaxyHints(board: GalaxyGrid, snapshot: GalaxySnapshot, time: PlayTime, hints: number): boolean {
  return mergeGalaxyClock(board, snapshot, time, hints)
}

export function clearGalaxyProgress(board: GalaxyGrid): void {
  forgetProgressKey(key(board))
  try { localStorage.removeItem(key(board)) } catch { /* Storage may be unavailable. */ }
}
