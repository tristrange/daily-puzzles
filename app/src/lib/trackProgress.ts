import { attemptTime, validPlayTime, type PlayTime } from './playTime'
/** Unfinished Train Tracks boards, isolated by full puzzle ID. */
import { puzzleTypeOf } from '../domain/dates'
import type { TrackGrid } from '../domain/tracks'
import { isTracksSolved, MAYBE, type TracksGame } from '../domain/tracksGame'
import { forgetProgressKey, writeMergedProgress } from './progressMerge'

export type TrackProgress = { readonly game: TracksGame; readonly elapsedMs: number; readonly attemptElapsedMs?: number; readonly hints: number }

const isPreview = (id: string) => /^tracks-preview-v1-[123]$/.test(id)
const validId = (id: string) => isPreview(id) || puzzleTypeOf(id) === 'train-tracks'

function key(id: string): string {
  if (isPreview(id)) return `daily-puzzles.tracks-preview.v1.${id}`
  return `daily-puzzles.track-progress.${id}`
}

function fingerprint(grid: TrackGrid): string {
  return JSON.stringify([grid.width, grid.height, grid.rowClues, grid.colClues, grid.givens])
}

export function readTrackProgress(id: string, grid: TrackGrid): TrackProgress | null {
  if (!validId(id)) return null
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(id)) ?? 'null')
    if (value === null || typeof value !== 'object') return null
    const snapshot = value as Record<string, unknown>
    const { pieces, elapsedMs } = snapshot
    const hints = snapshot['hints'] === undefined ? 0 : snapshot['hints']
    if (typeof hints !== 'number' || !Number.isSafeInteger(hints) || hints < 0) return null
    if (snapshot['version'] !== 1 || snapshot['board'] !== fingerprint(grid)) return null
    if (typeof elapsedMs !== 'number' || !Number.isSafeInteger(elapsedMs) || elapsedMs < 0) return null
    if (!Array.isArray(pieces) || pieces.length !== grid.cellCount) return null
    if (!pieces.every((piece: unknown) =>
      typeof piece === 'number' && Number.isInteger(piece) && piece >= 0 && piece <= MAYBE,
    )) return null
    if (grid.givens.some((given, cell) => given !== 0 && pieces[cell] !== given)) return null
    const game: TracksGame = { grid, pieces: pieces as number[] }
    if (isTracksSolved(game)) {
      clearTrackProgress(id)
      return null
    }
    return { game, elapsedMs, ...attemptTime(snapshot['attemptElapsedMs'], elapsedMs), hints }
  } catch {
    return null
  }
}

export function storeTrackProgress(id: string, game: TracksGame, time: PlayTime, hints = 0): boolean {
  if (!validId(id) || !validPlayTime(time)
    || !Number.isSafeInteger(hints) || hints < 0) return false
  if (isTracksSolved(game)) {
    clearTrackProgress(id)
    return true
  }
  return writeMergedProgress(key(id), {
    version: 1, board: fingerprint(game.grid), pieces: game.pieces, ...time, hints,
  })
}

export function clearTrackProgress(id: string): void {
  forgetProgressKey(key(id))
  try {
    localStorage.removeItem(key(id))
  } catch {
    // Storage may be unavailable; gameplay and solve detection still work.
  }
}
