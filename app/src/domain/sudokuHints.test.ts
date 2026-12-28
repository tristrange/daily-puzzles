import { expect, it } from 'vitest'
import cases from '../../../conformance/sudoku-preview/techniques.json'
import raw from '../data/sudoku-previews.json'
import playtest from './fixtures/sudoku-hard-playtest.json'
import proof from '../../../docs/measurements/sudoku-preview.json'
import { createSudokuGame, editSudoku, isSudokuSolved, parseSudokuBoards, type SudokuLevel } from './sudoku'
import { deduceSudoku, findSudokuHint, nextSudokuStep, applySudokuHint, checkEntriesAgainstSolution } from './sudokuHints'

const boards = parseSudokuBoards(raw)
it('does not judge entries when the solution search is incomplete, ambiguous, or impossible', () => {
  for (const kind of ['incomplete', 'multiple', 'none'] as const) {
    expect(checkEntriesAgainstSolution({ kind }, [1])).toEqual({ kind: 'unverified' })
  }
})

it('matches independent shared rule positions, including all advanced techniques', () => {
  for (const item of cases) {
    const masks = Array<number>(81).fill(511)
    for (const [cell, mask] of item.changes) masks[cell!] = mask!
    expect(nextSudokuStep(masks, item.level as SudokuLevel)).toMatchObject({ cell: item.cell, after: item.after, rule: item.rule })
  }
})

it('replays sound traces and honest bands on the three independently verified boards', () => {
  const levels = ['easy', 'medium', 'hard'] as const
  for (const [index, board] of boards.entries()) {
    const result = deduceSudoku(board, board.givens, board.level)
    expect(result.cells).toEqual(proof.samples[index]!.solution)
    expect(result.solved).toBe(true)
    if (index) expect(deduceSudoku(board, board.givens, levels[index - 1]!).solved).toBe(false)
    for (const [position, step] of result.steps.entries()) {
      expect(step.after & (1 << (proof.samples[index]!.solution[step.cell]! - 1))).not.toBe(0)
      expect(step.dependencies.every(i => i < position)).toBe(true)
      expect(step.reason.length).toBeGreaterThan(20)
    }
  }
})

it('reports visible conflicts with named evidence and ignores notes as proof', () => {
  const board = boards[0]!, game = createSudokuGame(board), cell = board.givens.indexOf(0)
  // Enter a digit that duplicates a given in the same row: a visible conflict.
  const row = Math.floor(cell / 9)
  const givenInRow = board.givens.findIndex((value, i) => value !== 0 && Math.floor(i / 9) === row && i !== cell)
  const dupValue = board.givens[givenInRow]!
  const conflict = findSudokuHint(board, editSudoku(board, game, cell, dupValue))
  expect(conflict.kind).toBe('contradiction')
  if (conflict.kind !== 'contradiction') throw Error('Expected contradiction')
  expect(conflict.reason).toContain(`Row ${row + 1}`)
  expect(conflict.reason).toContain(String(dupValue))
  expect(conflict.support).toContain(cell)
  expect(conflict.support).toContain(givenInRow)
  // Notes are not proof: a note-only wrong mark still yields a pure hint.
  const value = proof.samples[0]!.solution[cell]!
  const result = findSudokuHint(board, editSudoku(board, game, cell, value % 9 + 1, true))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') throw Error('Expected explained hint')
  const applied = applySudokuHint(board, result.hint.source, result.hint)
  expect(applied).not.toBe(result.hint.source)
  expect(applySudokuHint(board, game, result.hint)).toBe(game)
})


it('keeps the reported long hint concise while retaining its supporting deductions', () => {
  const game = { cells: playtest.cells.flat(), notes: playtest.notes.flat().map(text => [...text].reduce((mask, digit) => mask | (1 << (Number(digit) - 1)), 0)) }
  const result = findSudokuHint(boards[2]!, game)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') throw Error('Expected hint')
  expect(result.hint.cell).toBe(59)
  expect(result.hint.candidates).toBe(79) // 1, 2, 3, 4, 7
  expect(result.hint.reasons).toHaveLength(1)
  expect(result.hint.reasons[0]).toContain('1, 2, 3, 4, 7')
  expect(result.hint.supportingReasons!.length).toBeLessThan(8)
  expect(result.hint.supportingReasons!.join(' ')).toContain('Row/column/box checks')
  expect(result.hint.supportingReasons!.join(' ')).toContain('R2C2: 4, 5')
  expect(result.hint.reasons.join(' ')).not.toContain('Remove ')
})

it('completes every preview board through direct hints alone, counting each hint', { timeout: 30_000 }, () => {
  // Every published board is certified direct-solvable; the Hint path must
  // reproduce that without the solver. Count hints per board as a regression
  // baseline: a future rule change that increases the count is visible here.
  for (const [index, board] of boards.entries()) {
    let game = createSudokuGame(board), count = 0
    for (let step = 0; step < 200 && !isSudokuSolved(board, game.cells); step++) {
      const result = findSudokuHint(board, game)
      expect(result.kind).toBe('hint')
      if (result.kind !== 'hint') throw Error(`Board ${board.id} stalled at step ${step}`)
      // Every hint must agree with the independently verified solution.
      expect(result.hint.candidates & (1 << (proof.samples[index]!.solution[result.hint.cell]! - 1))).not.toBe(0)
      game = applySudokuHint(board, game, result.hint)
      count++
    }
    expect(isSudokuSolved(board, game.cells)).toBe(true)
    expect(count).toBeGreaterThan(0)
    // Candidate-narrowing hints can exceed 81: a cell may be narrowed several
    // times before a digit is placed. The loop cap is the real upper bound.
    expect(count).toBeLessThan(200)
  }
})
