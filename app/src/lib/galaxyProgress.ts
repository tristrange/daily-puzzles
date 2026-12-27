import { checkGalaxies, editableEdges, galaxyFingerprint, type GalaxyGrid } from '../domain/galaxies'
import { attemptTime, validPlayTime, type PlayTime } from './playTime'
import { forgetProgressKey, writeMergedProgress, type ProgressMergeHook } from './progressMerge'

export type GalaxyProgress = {
  readonly walls: readonly string[]
  readonly elapsedMs: number
  readonly attemptElapsedMs?: number
  readonly hints: number
}

export type GalaxyAttempt = Omit<GalaxyProgress, 'walls'> & {
  readonly walls: Set<string>
}

// Associates this tab's wall state with the board revision it loaded or committed.
const boardRevisions = new WeakMap<Set<string>, unknown>()

// A clock update keeps the revision and savedAt of the board it advances.
const mergeGalaxyAttempt: ProgressMergeHook = (local, incoming, merged) => {
  if (typeof local['revision'] === 'string' && local['revision'] === incoming['revision']
    && typeof local['attemptElapsedMs'] === 'number' && typeof incoming['attemptElapsedMs'] === 'number') {
    return { ...merged, attemptElapsedMs: Math.max(local['attemptElapsedMs'], incoming['attemptElapsedMs']) }
  }
  return merged
}

const key = (board: GalaxyGrid) => `daily-puzzles.galaxies.v1.${board.id}`
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function editable(board: GalaxyGrid): Set<string> {
  return new Set(editableEdges(board).map(edge => edge.id))
}

function sortedWalls(board: GalaxyGrid, walls: Iterable<string>): string[] | null {
  const allowed = editable(board)
  const list = [...walls]
  if (!list.every(id => typeof id === 'string' && allowed.has(id))) return null
  list.sort()
  if (list.some((id, index) => index > 0 && list[index - 1] === id)) return null
  return list
}

function validSavedWalls(board: GalaxyGrid, walls: unknown): walls is string[] {
  if (!Array.isArray(walls)) return false
  const allowed = editable(board)
  for (let index = 0; index < walls.length; index++) {
    const wall: unknown = walls[index]
    if (typeof wall !== 'string' || !allowed.has(wall)) return false
    if (index > 0 && wall <= (walls[index - 1] as string)) return false
  }
  return true
}

export function readGalaxyAttempt(board: GalaxyGrid): GalaxyAttempt | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(board)) ?? 'null')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const saved = raw as Record<string, unknown>
    if (saved['version'] !== 1 || saved['board'] !== galaxyFingerprint(board)
      || !count(saved['elapsedMs']) || !count(saved['hints'])
      || !validSavedWalls(board, saved['walls'])
      || checkGalaxies(board, new Set(saved['walls'])).startsWith('Solved!')) return null
    const walls = new Set(saved['walls'])
    boardRevisions.set(walls, saved['revision'] ?? saved['savedAt'])
    return {
      walls,
      elapsedMs: saved['elapsedMs'],
      ...attemptTime(saved['attemptElapsedMs'], saved['elapsedMs']),
      hints: saved['hints'],
    }
  } catch { return null }
}

export function readGalaxyProgress(board: GalaxyGrid): GalaxyProgress | null {
  const attempt = readGalaxyAttempt(board)
  return attempt ? { ...attempt, walls: [...attempt.walls].sort() } : null
}

export function storeGalaxyProgress(board: GalaxyGrid, walls: Iterable<string>, time: PlayTime, hints: number): boolean {
  if (!validPlayTime(time) || !count(hints)) return false
  const list = sortedWalls(board, walls)
  if (list === null) return false
  if (checkGalaxies(board, new Set(list)).startsWith('Solved!')) {
    clearGalaxyProgress(board)
    return true
  }
  const revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
  const written = writeMergedProgress(key(board), {
    version: 1,
    revision,
    board: galaxyFingerprint(board),
    walls: list,
    ...time,
    hints,
  }, mergeGalaxyAttempt)
  if (written) boardRevisions.set(walls instanceof Set ? walls : new Set(list), revision)
  return written
}

/** Counter-only flushes preserve the stored walls and revision; real edits use storeGalaxyProgress. */
function mergeGalaxyClock(board: GalaxyGrid, walls: Set<string>, time: PlayTime, hints?: number): boolean {
  if (!validPlayTime(time) || (hints !== undefined && !count(hints))) return false
  try {
    const storageKey = key(board)
    const raw = localStorage.getItem(storageKey)
    if (raw === null) {
      // Start timing an untouched puzzle, but respect progress removed on solve.
      if (boardRevisions.has(walls) || walls.size) return true
      return storeGalaxyProgress(board, walls, time, hints ?? 0)
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return true
    const saved = parsed as Record<string, unknown>
    if (saved['version'] !== 1 || saved['board'] !== galaxyFingerprint(board)
      || !count(saved['elapsedMs']) || !count(saved['hints'])
      || !validSavedWalls(board, saved['walls'])) return true
    const sameRevision = boardRevisions.has(walls)
      && boardRevisions.get(walls) === (saved['revision'] ?? saved['savedAt'])
    // Even a tab opened before the first move must respect a later removal.
    if (!boardRevisions.has(walls)) boardRevisions.set(walls, null)
    const elapsedMs = Math.max(saved['elapsedMs'], time.elapsedMs)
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
export function storeGalaxyTime(board: GalaxyGrid, walls: Set<string>, time: PlayTime): boolean {
  return mergeGalaxyClock(board, walls, time)
}

/** Hint flushes count help without replacing a newer tab's walls or attempt. */
export function storeGalaxyHints(board: GalaxyGrid, walls: Set<string>, time: PlayTime, hints: number): boolean {
  return mergeGalaxyClock(board, walls, time, hints)
}

export function clearGalaxyProgress(board: GalaxyGrid): void {
  forgetProgressKey(key(board))
  try { localStorage.removeItem(key(board)) } catch { /* Storage may be unavailable. */ }
}
