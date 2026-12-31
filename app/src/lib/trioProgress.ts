import { attemptTime, validPlayTime, type PlayTime } from './playTime'
/** Daily attempts and the original preview snapshots use separate storage. */
import { isTrioChallenge, isTrioSolved, isTrioValue, type TrioBoard, type TrioGame } from '../domain/trio'
import { forgetProgressKey, writeMergedProgress } from './progressMerge'

const key = (board: TrioBoard, daily: boolean) => `daily-puzzles.${daily ? 'trio' : 'trio-preview'}.v1.${board.id}`
const fingerprint = (board: TrioBoard) => JSON.stringify([board.givens, board.relations])

export function readTrioProgress(board: TrioBoard, daily = false): { game: TrioGame; elapsedMs: number; attemptElapsedMs?: number; hints?: number } | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(board, daily)) ?? 'null')
    if (!raw || typeof raw !== 'object') return null
    const saved = raw as Record<string, unknown>
    const cells = saved['cells'], notes = saved['notes'], elapsedMs = saved['elapsedMs'], hints = saved['hints']
    const keepHints = daily || isTrioChallenge(board)
    if (keepHints && (typeof hints !== 'number' || !Number.isSafeInteger(hints) || hints < 0)) return null
    if (saved['version'] !== 1 || saved['board'] !== fingerprint(board)
      || typeof elapsedMs !== 'number' || !Number.isSafeInteger(elapsedMs) || elapsedMs < 0
      || !Array.isArray(cells) || cells.length !== 81 || !cells.every(isTrioValue)
      || cells.some((v, i) => board.givens[i] !== 0 && v !== board.givens[i])
      || !Array.isArray(notes) || notes.length !== 81
      || !notes.every((v: unknown, i) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 7 && (cells[i] === 0 || v === 0))
      || isTrioSolved(board, cells)) return null
    return { game: { cells: [...cells], notes: [...notes] as number[] }, elapsedMs, ...attemptTime(saved['attemptElapsedMs'], elapsedMs), ...(keepHints ? { hints: hints as number } : {}) }
  } catch { return null }
}

export function storeTrioProgress(board: TrioBoard, game: TrioGame, time: PlayTime, daily = false, hints = 0): boolean {
  if (!validPlayTime(time) || !Number.isSafeInteger(hints) || hints < 0) return false
  if (isTrioSolved(board, game.cells)) {
    forgetProgressKey(key(board, daily))
    try { localStorage.removeItem(key(board, daily)) } catch { /* Storage may be unavailable. */ }
    return true
  }
  return writeMergedProgress(key(board, daily), { version: 1, board: fingerprint(board), ...game, ...time, ...(daily || isTrioChallenge(board) ? { hints } : {}) })
}

export function clearTrioProgress(board: TrioBoard, daily = false): void {
  forgetProgressKey(key(board, daily))
  try {
    localStorage.removeItem(key(board, daily))
  } catch {
    // Storage may be unavailable; gameplay and solve detection still work.
  }
}
