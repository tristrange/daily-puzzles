import { attemptTime, validPlayTime, type PlayTime } from './playTime'
import { isNurikabeGame, isNurikabeSolved, type NurikabeBoard, type NurikabeGame } from '../domain/nurikabe'
import { forgetProgressKey, writeMergedProgress } from './progressMerge'

const key = (board: NurikabeBoard, daily: boolean) => `daily-puzzles.${daily ? 'nurikabe' : 'nurikabe-preview'}.v1.${board.id}`
const fingerprint = (board: NurikabeBoard) => JSON.stringify([board.size, board.clues])
const validTime = (time: unknown): time is number => typeof time === 'number' && Number.isSafeInteger(time) && time >= 0

export function readNurikabeProgress(board: NurikabeBoard, daily = false): ({ game: NurikabeGame; hints: number } & PlayTime) | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key(board, daily)) ?? 'null')
    if (!saved || typeof saved !== 'object' || !('version' in saved) || saved.version !== 1
      || !('board' in saved) || saved.board !== fingerprint(board) || !('elapsedMs' in saved) || !validTime(saved.elapsedMs)
      || !('game' in saved) || !isNurikabeGame(board, saved.game) || isNurikabeSolved(board, saved.game)
      || ('hints' in saved && !validTime(saved.hints))) return null
    return { game: [...saved.game], elapsedMs: saved.elapsedMs, hints: 'hints' in saved && validTime(saved.hints) ? saved.hints : 0,
      ...attemptTime('attemptElapsedMs' in saved ? saved.attemptElapsedMs : undefined, saved.elapsedMs) }
  } catch { return null }
}

export function storeNurikabeProgress(board: NurikabeBoard, game: NurikabeGame, time: PlayTime, hints: number, daily = false): boolean {
  if (!validPlayTime(time) || !validTime(hints) || !isNurikabeGame(board, game)) return false
  if (isNurikabeSolved(board, game)) {
    forgetProgressKey(key(board, daily))
    try { localStorage.removeItem(key(board, daily)) } catch { /* Storage may be unavailable. */ }
    return true
  }
  return writeMergedProgress(key(board, daily), { version: 1, board: fingerprint(board), game, ...time, hints })
}

export function clearNurikabeProgress(board: NurikabeBoard, daily = false): void {
  forgetProgressKey(key(board, daily))
  try {
    localStorage.removeItem(key(board, daily))
  } catch {
    // Storage may be unavailable; gameplay and solve detection still work.
  }
}
