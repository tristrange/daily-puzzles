import {
  checkGalaxies,
  editableEdges,
  emptyGalaxyNotes,
  galaxyFingerprint,
  type GalaxyGrid,
  type GalaxyNotes,
  type GalaxySnapshot,
} from '../domain/galaxies'
import { attemptTime, validPlayTime, type PlayTime } from './playTime'
import { forgetProgressKey, writeMergedProgress, type ProgressMergeHook } from './progressMerge'

export type GalaxyProgress = {
  readonly walls: readonly string[]
  readonly notes?: { readonly cells: readonly (readonly [number, number])[]; readonly edges: readonly string[] }
  readonly elapsedMs: number
  readonly attemptElapsedMs?: number
  readonly hints: number
}

export type GalaxyAttempt = Omit<GalaxyProgress, 'walls' | 'notes'> & {
  readonly walls: Set<string>
  readonly notes: GalaxyNotes
}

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

/**
 * Validate saved cell-ownership notes. Returns the valid entries sorted by
 * cell index; malformed entries are dropped individually so one bad pair never
 * discards the rest. Cells must be in-board and centres must exist.
 */
function validSavedNoteCells(board: GalaxyGrid, cells: unknown): [number, number][] {
  if (!Array.isArray(cells)) return []
  const result: [number, number][] = []
  const seen = new Set<number>()
  for (const entry of cells) {
    if (!Array.isArray(entry) || entry.length !== 2) continue
    const [cell, centre] = entry as [unknown, unknown]
    if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell >= board.cellCount) continue
    if (typeof centre !== 'number' || !Number.isInteger(centre) || centre < 0 || centre >= board.centres.length) continue
    if (seen.has(cell)) continue
    seen.add(cell)
    result.push([cell, centre])
  }
  result.sort((a, b) => a[0] - b[0])
  return result
}

/**
 * Validate saved edge-cross notes. Returns the valid edge IDs sorted;
 * malformed or non-editable IDs are dropped individually.
 */
function validSavedNoteEdges(board: GalaxyGrid, edges: unknown): string[] {
  if (!Array.isArray(edges)) return []
  const allowed = editable(board)
  const result: string[] = []
  const seen = new Set<string>()
  for (const id of edges) {
    if (typeof id !== 'string' || !allowed.has(id) || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  result.sort()
  return result
}

/** Read and validate the optional notes field; absent or malformed notes read as empty. */
function readSavedNotes(board: GalaxyGrid, saved: Record<string, unknown>): GalaxyNotes {
  const raw = saved['notes']
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyGalaxyNotes()
  const notes = raw as Record<string, unknown>
  return {
    cells: new Map(validSavedNoteCells(board, notes['cells'])),
    edges: new Set(validSavedNoteEdges(board, notes['edges'])),
  }
}

/**
 * Drop edge crosses that contradict a drawn wall: a wall always wins over a
 * cross on the same edge. Applied on load (a hand-edited or older save may
 * carry both) and on write (defensive normalisation), so a contradictory
 * pair never reaches the board or storage.
 */
function sanitizeNotesAgainstWalls(walls: ReadonlySet<string>, notes: GalaxyNotes): GalaxyNotes {
  let edges: Set<string> | null = null
  for (const id of notes.edges) {
    if (walls.has(id)) {
      if (edges === null) edges = new Set(notes.edges)
      edges.delete(id)
    }
  }
  return edges === null ? notes : { cells: notes.cells, edges }
}

/** Serialise notes for storage; returns undefined when both collections are empty. */
function writeSavedNotes(notes: GalaxyNotes): { cells: [number, number][]; edges: string[] } | undefined {
  const cells = [...notes.cells.entries()].sort((a, b) => a[0] - b[0])
  const edges = [...notes.edges].sort()
  if (cells.length === 0 && edges.length === 0) return undefined
  return { cells, edges }
}

/** Validate notes for writing; returns null when any entry is invalid. */
function sortedNotes(board: GalaxyGrid, notes: GalaxyNotes): { cells: [number, number][]; edges: string[] } | null {
  const cells: [number, number][] = []
  for (const [cell, centre] of notes.cells) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= board.cellCount) return null
    if (!Number.isInteger(centre) || centre < 0 || centre >= board.centres.length) return null
    cells.push([cell, centre])
  }
  cells.sort((a, b) => a[0] - b[0])
  const allowed = editable(board)
  const edges: string[] = []
  for (const id of notes.edges) {
    if (typeof id !== 'string' || !allowed.has(id)) return null
    edges.push(id)
  }
  edges.sort()
  return { cells, edges }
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
    const notes = sanitizeNotesAgainstWalls(walls, readSavedNotes(board, saved))
    boardRevisions.set(walls, saved['revision'] ?? saved['savedAt'])
    return {
      walls,
      notes,
      elapsedMs: saved['elapsedMs'],
      ...attemptTime(saved['attemptElapsedMs'], saved['elapsedMs']),
      hints: saved['hints'],
    }
  } catch { return null }
}

export function readGalaxyProgress(board: GalaxyGrid): GalaxyProgress | null {
  const attempt = readGalaxyAttempt(board)
  if (!attempt) return null
  const notes = writeSavedNotes(attempt.notes)
  return {
    walls: [...attempt.walls].sort(),
    ...(notes ? { notes } : {}),
    elapsedMs: attempt.elapsedMs,
    ...(attempt.attemptElapsedMs !== undefined ? { attemptElapsedMs: attempt.attemptElapsedMs } : {}),
    hints: attempt.hints,
  }
}

export function storeGalaxyProgress(board: GalaxyGrid, snapshot: GalaxySnapshot, time: PlayTime, hints: number): boolean {
  if (!validPlayTime(time) || !count(hints)) return false
  const list = sortedWalls(board, snapshot.walls)
  if (list === null) return false
  // A wall always wins over a contradictory cross on the same edge.
  const notes = sortedNotes(board, sanitizeNotesAgainstWalls(snapshot.walls, snapshot.notes))
  if (notes === null) return false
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
    ...(notes.cells.length > 0 || notes.edges.length > 0 ? { notes } : {}),
    ...time,
    hints,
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
