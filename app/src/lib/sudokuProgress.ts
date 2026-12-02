import { attemptTime, validPlayTime, type PlayTime } from './playTime'
/** Preview and daily attempts have separate storage namespaces. */
import { puzzleTypeOf } from '../domain/dates'
import { sudokuVariantOf, killerVariantOf } from '../domain/sudokuLevels'
import { isSudokuSolved, sudokuDigit, type SudokuBoard, type SudokuGame } from '../domain/sudoku'
import { isKillerSolved, isKillerSudokuBoard, killerCombinations } from '../domain/killerSudoku'
import { forgetProgressKey, writeMergedProgress } from './progressMerge'
const key = (board: SudokuBoard, daily: boolean) => `daily-puzzles.${daily ? 'sudoku' : 'sudoku-preview'}.v1.${board.id}`
const fingerprint = (board: SudokuBoard) => JSON.stringify(isKillerSudokuBoard(board) ? [board.level, board.givens, board.cages] : [board.level, board.givens])
const solved = (board: SudokuBoard, cells: readonly number[]) => isKillerSudokuBoard(board) ? isKillerSolved(board, cells) : isSudokuSolved(board, cells)
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function readSudokuProgress(board: SudokuBoard, daily = false): { game: SudokuGame; elapsedMs: number; attemptElapsedMs?: number; hints: number } | null {
  if (daily && ((puzzleTypeOf(board.id) !== 'sudoku' && puzzleTypeOf(board.id) !== 'killer-sudoku') || (killerVariantOf(board.id) ?? sudokuVariantOf(board.id))?.name !== board.level)) return null
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(board, daily)) ?? 'null')
    if (!raw || typeof raw !== 'object') return null
    const data = raw as Record<string, unknown>, cells = data['cells'], notes = data['notes']
    if (data['version'] !== 1 || data['board'] !== fingerprint(board) || !count(data['elapsedMs']) || !count(data['hints'])
      || !Array.isArray(cells) || cells.length !== 81 || !cells.every(sudokuDigit)
      || cells.some((value, cell) => board.givens[cell] !== 0 && board.givens[cell] !== value)
      || !Array.isArray(notes) || notes.length !== 81 || !notes.every((value: unknown, cell) => count(value) && value <= 511 && (cells[cell] === 0 || value === 0))
      || solved(board, cells)) return null
    const rawExcluded = data['excludedCageCombinations']
    const excluded = isKillerSudokuBoard(board) && Array.isArray(rawExcluded) && rawExcluded.length === board.cages.length
      && rawExcluded.every((entries: unknown, index) => Array.isArray(entries) && new Set(entries).size === entries.length
        && entries.every(entry => Number.isInteger(entry) && killerCombinations(board.cages[index]!).includes(entry)))
      ? rawExcluded.map((entries: number[]) => [...entries]) : undefined
    return { game: { cells: [...cells], notes: [...notes] as number[], ...(excluded ? { excludedCageCombinations: excluded } : {}) }, elapsedMs: data['elapsedMs'], ...attemptTime(data['attemptElapsedMs'], data['elapsedMs']), hints: data['hints'] }
  } catch { return null }
}

export function storeSudokuProgress(board: SudokuBoard, game: SudokuGame, time: PlayTime, hints: number, daily = false): boolean {
  if (daily && ((puzzleTypeOf(board.id) !== 'sudoku' && puzzleTypeOf(board.id) !== 'killer-sudoku') || (killerVariantOf(board.id) ?? sudokuVariantOf(board.id))?.name !== board.level)) return false
  if (!validPlayTime(time) || !count(hints)) return false
  if (solved(board, game.cells)) {
    forgetProgressKey(key(board, daily))
    try { localStorage.removeItem(key(board, daily)) } catch { /* Storage may be unavailable. */ }
    return true
  }
  return writeMergedProgress(key(board, daily), { version: 1, board: fingerprint(board), ...game, ...time, hints })
}

export function clearSudokuProgress(board: SudokuBoard, daily = false): void {
  forgetProgressKey(key(board, daily))
  try {
    localStorage.removeItem(key(board, daily))
  } catch {
    // Storage may be unavailable; gameplay and solve detection still work.
  }
}
