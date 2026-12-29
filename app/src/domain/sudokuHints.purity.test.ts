/**
 * Proof that the Hint path never invokes the exact solver or solution lookup.
 *
 * The audit (docs/audit-public-only-hints.md, Issue 2) found that
 * `findSudokuHint`/`findKillerSudokuHint` gated every pure deduction behind
 * `solveSudoku`/`solveKillerSudoku`. These tests mock the solver and the
 * solution-comparison gateway to throw if called, then exercise the Hint
 * functions across compatible entries, visible conflicts, and boards where
 * the exact solver would fail or exhaust its budget. If any code path
 * reaches for the answer key, the mock throws and the test fails.
 */
import { beforeEach, expect, it, vi } from 'vitest'

const { solveSudokuMock, checkEntriesMock } = vi.hoisted(() => ({
  solveSudokuMock: vi.fn(() => { throw new Error('solveSudoku must not be called from Hint') }),
  checkEntriesMock: vi.fn(() => { throw new Error('checkEntriesAgainstSolution must not be called from Hint') }),
}))

vi.mock('./sudoku', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./sudoku')>()
  return { ...mod, solveSudoku: solveSudokuMock }
})

// solveKillerSudoku is local to the same module as findKillerSudokuHint.
// Trap its combination builder instead of mocking an unused export binding.
vi.mock('./killerSudoku', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./killerSudoku')>()
  return { ...mod, killerCombinations: () => { throw new Error('Exact Killer search reached from Hint') } }
})

vi.mock('./sudokuHints', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./sudokuHints')>()
  return { ...mod, checkEntriesAgainstSolution: checkEntriesMock }
})

import raw from '../data/sudoku-previews.json'
import killerRaw from '../data/killer-sudoku-previews.json'
import { createSudokuGame, editSudoku, parseSudokuBoards, SUDOKU_ROWS } from './sudoku'
import { parseKillerPreviews } from './killerSudoku'
import { applySudokuHint, findSudokuHint } from './sudokuHints'
import { applyKillerSudokuHint, findKillerSudokuHint } from './killerSudokuHints'

const boards = parseSudokuBoards(raw)
const killerBoards = parseKillerPreviews(killerRaw)

beforeEach(() => {
  solveSudokuMock.mockClear()
  checkEntriesMock.mockClear()
})

it('findSudokuHint never calls solveSudoku, on fresh boards or with entries', () => {
  for (const board of boards) {
    const game = createSudokuGame(board)
    findSudokuHint(board, game)
    const cell = board.givens.indexOf(0)
    findSudokuHint(board, editSudoku(board, game, cell, 5))
    findSudokuHint(board, editSudoku(board, game, cell, 9))
  }
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('findSudokuHint never calls the solver at visible conflicts', () => {
  const board = boards[0]!, game = createSudokuGame(board)
  const cell = board.givens.indexOf(0)
  const row = Math.floor(cell / 9)
  const givenInRow = board.givens.findIndex((v, i) => v !== 0 && Math.floor(i / 9) === row && i !== cell)
  const result = findSudokuHint(board, editSudoku(board, game, cell, board.givens[givenInRow]!))
  expect(result.kind).toBe('contradiction')
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('findSudokuHint never calls the solver when the board has no unique solution', () => {
  // An empty board has many solutions; the old code returned 'unverified'
  // because the solver could not certify uniqueness. The new code never
  // consults the solver: it returns a pure hint, an honest stall, or a
  // named contradiction — never an answer-key-dependent result.
  const board = { ...boards[0]!, id: 'empty-board', givens: Array<number>(81).fill(0) }
  const game = createSudokuGame(board)
  const result = findSudokuHint(board, game)
  expect(['hint', 'none', 'contradiction']).toContain(result.kind)
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('findKillerSudokuHint never calls the solver or solution check, on fresh boards or with entries', () => {
  for (const board of killerBoards) {
    const game = createSudokuGame(board)
    findKillerSudokuHint(board, game)
    const cell = board.givens.indexOf(0)
    findKillerSudokuHint(board, editSudoku(board, game, cell, 5))
  }
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('findKillerSudokuHint never calls the solver at visible cage conflicts', () => {
  const board = killerBoards[0]!, game = createSudokuGame(board)
  const cage = board.cages.find(c => c.cells.length >= 2)!
  const cells = [...game.cells]
  for (const cell of cage.cells) cells[cell] = 9
  const result = findKillerSudokuHint(board, { ...game, cells })
  expect(result.kind).toBe('contradiction')
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('findKillerSudokuHint never calls the solver when cages admit multiple solutions', () => {
  // Rows as cages summing to 45: massively underconstrained. The old code
  // returned 'unverified'. Listing all nine digits would prove nothing.
  const board = {
    ...killerBoards[0]!,
    id: 'ambiguous-killer',
    givens: Array<number>(81).fill(0),
    cages: SUDOKU_ROWS.map(cells => ({ cells, sum: 45 })),
  }
  const game = createSudokuGame(board)
  const result = findKillerSudokuHint(board, game)
  expect(result).toEqual({ kind: 'none' })
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('derives an outie from public sums even when the solver and Check are blocked', () => {
  const board = { ...killerBoards[2]!, givens: Array<number>(81).fill(0) }
  const game = createSudokuGame(board)
  const result = findKillerSudokuHint(board, game)
  expect(result).toMatchObject({ kind: 'hint', hint: { rule: 'rule-of-45', cell: 5, candidates: 1 } })
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})

it('neither Hint function calls the solver across a full hint walk of every preview board', () => {
  for (const board of boards) {
    let game = createSudokuGame(board)
    for (let step = 0; step < 200; step++) {
      const result = findSudokuHint(board, game)
      if (result.kind !== 'hint') break
      game = applySudokuHint(board, game, result.hint)
      if (game.cells.every((v, i) => v === board.givens[i] || v !== 0)) break
    }
  }
  for (const board of killerBoards) {
    let game = createSudokuGame(board)
    for (let step = 0; step < 200; step++) {
      const result = findKillerSudokuHint(board, game)
      if (result.kind !== 'hint') break
      game = applyKillerSudokuHint(board, game, result.hint)
    }
  }
  expect(solveSudokuMock).not.toHaveBeenCalled()
  expect(checkEntriesMock).not.toHaveBeenCalled()
})
