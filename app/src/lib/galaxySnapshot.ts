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

export const galaxyProgressPrefix = 'daily-puzzles.galaxies.v1.'
export const galaxyProgressKey = (board: GalaxyGrid) => galaxyProgressPrefix + board.id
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

export function validSavedWalls(board: GalaxyGrid, walls: unknown): walls is string[] {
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

export type GalaxySave = GalaxyProgress & {
  readonly version: 1
  readonly board: string
  readonly revision: string
  readonly savedAt: number
}

export function decodeGalaxyProgress(board: GalaxyGrid, raw: unknown): GalaxyAttempt | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const saved = raw as Record<string, unknown>
  if (saved['version'] !== 1 || saved['board'] !== galaxyFingerprint(board)
    || !count(saved['elapsedMs']) || !count(saved['hints'])
    || !validSavedWalls(board, saved['walls'])
    || checkGalaxies(board, new Set(saved['walls'])).startsWith('Solved!')) return null
  const walls = new Set(saved['walls'])
  const notes = sanitizeNotesAgainstWalls(walls, readSavedNotes(board, saved))
  return {
    walls,
    notes,
    elapsedMs: saved['elapsedMs'],
    ...attemptTime(saved['attemptElapsedMs'], saved['elapsedMs']),
    hints: saved['hints'],
  }
}

export function serializeGalaxyAttempt(attempt: GalaxyAttempt): GalaxyProgress {
  const notes = writeSavedNotes(attempt.notes)
  return {
    walls: [...attempt.walls].sort(),
    ...(notes ? { notes } : {}),
    elapsedMs: attempt.elapsedMs,
    ...(attempt.attemptElapsedMs !== undefined ? { attemptElapsedMs: attempt.attemptElapsedMs } : {}),
    hints: attempt.hints,
  }
}

export function encodeGalaxyProgress(board: GalaxyGrid, snapshot: GalaxySnapshot, time: PlayTime, hints: number): GalaxyProgress | null {
  if (!validPlayTime(time) || !count(hints)) return null
  const list = sortedWalls(board, snapshot.walls)
  if (list === null) return null
  // A wall always wins over a contradictory cross on the same edge.
  const notes = sortedNotes(board, sanitizeNotesAgainstWalls(snapshot.walls, snapshot.notes))
  if (notes === null) return null
  return {
    walls: list,
    ...(notes.cells.length > 0 || notes.edges.length > 0 ? { notes } : {}),
    elapsedMs: time.elapsedMs,
    ...attemptTime(time.attemptElapsedMs, time.elapsedMs),
    hints,
  }
}
