import { attemptTime, validPlayTime, type PlayTime } from './playTime'
/**
 * Unfinished Queens and Star Battle attempts, isolated by full puzzle ID.
 *
 * The board and move state are local; a reload should not discard them. A
 * version and a board fingerprint mean a republished puzzle with the same date
 * cannot resume onto a different board. Hints and elapsed time travel with the
 * board because they are part of the result the attempt will eventually record.
 *
 * Undo history is deliberately not saved. It is a visit-local editing aid, and
 * replaying a whole stack after a reload would be a larger, easier-to-corrupt
 * snapshot for no playing benefit.
 */

import { puzzleTypeOf } from '../domain/dates'
import type { Board } from '../domain/board'
import { isSolved, type GameState } from '../domain/game'
import { forgetProgressKey, writeMergedProgress, type ProgressMergeHook } from './progressMerge'

export type MarksProgress = {
  readonly game: GameState
  readonly elapsedMs: number; readonly attemptElapsedMs?: number
  readonly hints: number
}

// Associates this tab's game object with the board revision it loaded or committed.
const boardRevisions = new WeakMap<GameState, unknown>()

// A clock update keeps the revision and savedAt of the board it advances.
const mergeMarksAttempt: ProgressMergeHook = (local, incoming, merged) => {
  if (typeof local['revision'] === 'string' && local['revision'] === incoming['revision']
    && typeof local['attemptElapsedMs'] === 'number' && typeof incoming['attemptElapsedMs'] === 'number') {
    return { ...merged, attemptElapsedMs: Math.max(local['attemptElapsedMs'], incoming['attemptElapsedMs']) }
  }
  return merged
}

export function marksPreviewType(id: string) {
  if (/^star-preview-v1-[123]$/.test(id)) return 'star-battle'
  if (/^queens-challenge-v1-[123]$/.test(id)) return 'queens'
  return null
}

function key(id: string): string {
  const preview = marksPreviewType(id)
  if (preview === 'queens') return `daily-puzzles.queens-challenge.v1.${id}`
  if (preview === 'star-battle') return `daily-puzzles.star-preview.v1.${id}`
  return `daily-puzzles.marks-progress.${id}`
}

function fingerprint(board: Board): string {
  return JSON.stringify([board.puzzleType, board.size, board.regions, board.regionCapacity])
}

function cells(value: unknown, cellCount: number): ReadonlySet<number> | null {
  if (!Array.isArray(value)) return null
  const found = new Set<number>()
  for (const cell of value) {
    if (typeof cell !== 'number' || !Number.isInteger(cell) || cell < 0 || cell >= cellCount
      || found.has(cell)) return null
    found.add(cell)
  }
  return found
}

export function readMarksProgress(id: string, board: Board): MarksProgress | null {
  const type = marksPreviewType(id) ?? puzzleTypeOf(id)
  if ((type !== 'queens' && type !== 'star-battle') || board.puzzleType !== type) return null
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(id)) ?? 'null')
    if (raw === null || typeof raw !== 'object') return null
    const saved = raw as Record<string, unknown>
    const hints = saved['hints'] === undefined ? 0 : saved['hints']
    if (typeof hints !== 'number' || !Number.isSafeInteger(hints) || hints < 0) return null
    if (saved['version'] !== 1 || saved['board'] !== fingerprint(board)) return null
    const elapsedMs = saved['elapsedMs']
    if (typeof elapsedMs !== 'number' || !Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return null
    const queens = cells(saved['queens'], board.cellCount)
    const marks = cells(saved['marks'], board.cellCount)
    if (queens === null || marks === null) return null
    for (const cell of queens) if (marks.has(cell)) return null
    const game: GameState = { board, queens, marks }
    if (isSolved(game)) {
      clearMarksProgress(id)
      return null
    }
    boardRevisions.set(game, saved['revision'] ?? saved['savedAt'])
    return { game, elapsedMs, ...attemptTime(saved['attemptElapsedMs'], elapsedMs), hints }
  } catch {
    return null
  }
}

export function storeMarksProgress(id: string, game: GameState, time: PlayTime, hints = 0): boolean {
  const type = marksPreviewType(id) ?? puzzleTypeOf(id)
  if ((type !== 'queens' && type !== 'star-battle') || game.board.puzzleType !== type
    || !validPlayTime(time)
    || !Number.isSafeInteger(hints) || hints < 0) return false
  if (isSolved(game)) {
    clearMarksProgress(id)
    return true
  }
  const revision = crypto.getRandomValues(new Uint32Array(4)).join('-')
  const written = writeMergedProgress(key(id), {
    version: 1,
    revision,
    board: fingerprint(game.board),
    queens: [...game.queens].sort((a, b) => a - b),
    marks: [...game.marks].sort((a, b) => a - b),
    ...time,
    hints,
  }, mergeMarksAttempt)
  if (written) boardRevisions.set(game, revision)
  return written
}

/** Clock flushes keep the last committed board, even while a drag is in progress. */
export function storeMarksTime(id: string, game: GameState, time: PlayTime): boolean {
  try {
    const storageKey = key(id)
    const raw = localStorage.getItem(storageKey)
    if (raw === null) {
      // Start timing an untouched puzzle, but respect progress removed on solve.
      if (boardRevisions.has(game) || game.queens.size || game.marks.size) return true
      return storeMarksProgress(id, game, time)
    }
    const saved = JSON.parse(raw)
    if (saved?.version !== 1 || saved.board !== fingerprint(game.board)) return true
    const sameRevision = boardRevisions.has(game) && boardRevisions.get(game) === (saved.revision ?? saved.savedAt)
    // Even a tab opened before the first move must respect a later removal.
    if (!boardRevisions.has(game)) boardRevisions.set(game, null)
    const elapsedMs = Math.max(saved.elapsedMs, time.elapsedMs)
    const updated = { ...saved, elapsedMs }
    if (sameRevision && time.attemptElapsedMs !== undefined && time.attemptElapsedMs > (saved.attemptElapsedMs ?? -1)) {
      updated.attemptElapsedMs = time.attemptElapsedMs
    }
    const next = JSON.stringify(updated)
    if (next !== raw) localStorage.setItem(storageKey, next)
    return true
  } catch {
    return false
  }
}

export function clearMarksProgress(id: string): void {
  forgetProgressKey(key(id))
  try {
    localStorage.removeItem(key(id))
  } catch {
    // Storage may be unavailable; gameplay and solve detection still work.
  }
}
