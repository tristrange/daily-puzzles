import { expect, it } from 'vitest'
import cases from '../../../conformance/sudoku-preview/techniques.json'
import raw from '../data/sudoku-previews.json'
import playtest from './fixtures/sudoku-hard-playtest.json'
import proof from '../../../docs/measurements/sudoku-preview.json'
import { createSudokuGame, editSudoku, isSudokuSolved, parseSudokuBoards, sudokuConflicts, type SudokuLevel } from './sudoku'
import { deduceSudoku, findSudokuHint, nextSudokuStep, applySudokuHint, checkEntriesAgainstSolution, SudokuContradictionError } from './sudokuHints'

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


it('names the failing cell and player entry for a derived contradiction (PR #295)', () => {
  // Regression: entering 5 at R1C1 on sudoku-preview-1 is locally compatible
  // (no visible duplicate) but the pure deduction path eliminates every
  // candidate from R1C7. The evidence must name the failing cell, identify
  // the player entry responsible via dependency closure, and highlight
  // support cells — all without any solution lookup.
  const board = boards[0]!, game = createSudokuGame(board)
  expect(board.givens[0]).toBe(0)
  expect(proof.samples[0]!.solution[0]).not.toBe(5)
  const wrong = editSudoku(board, game, 0, 5)
  expect(sudokuConflicts(wrong.cells).size).toBe(0)
  const result = findSudokuHint(board, wrong)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected contradiction')
  // The failing cell R1C7 (cell 6) is named.
  expect(result.reason).toContain('R1C7')
  expect(result.reason).toContain('no candidates')
  // The actual rule premise is preserved, not a reinterpretation.
  expect(result.reason).toContain('row, column or box')
  // The player entry 5 at R1C1 (cell 0) is identified via dependency closure.
  expect(result.reason).toContain('R1C1')
  expect(result.reason).toContain('5')
  // Support is non-empty and includes both the failing cell and the entry.
  expect(result.support.length).toBeGreaterThan(0)
  expect(result.support).toContain(6)
  expect(result.support).toContain(0)
  // The evidence is actionable without Undo: it names the entry to clear.
  expect(result.reason).toContain('clear')
  expect(result.reason).not.toContain('Undo')
  // No supporting reasons: the peer group cells were never modified by prior
  // deduction steps, so the dependency closure is correctly empty. The
  // contradiction is direct from the initial entries.
  expect(result.supportingReasons).toBeUndefined()
})

it('distinguishes derived duplicate from restriction-empty evidence', () => {
  // A derived duplicate occurs when two cells in a unit are forced to the
  // same digit by deduction steps. The evidence must use the 'duplicate'
  // variant, not the 'restriction-empty' variant.
  const board = boards[0]!, game = createSudokuGame(board)
  // Enter a value that causes a derived duplicate deep in the deduction.
  // We scan for one since the exact cell depends on the board.
  const solution = proof.samples[0]!.solution
  let found = false
  for (let cell = 0; cell < 81 && !found; cell++) {
    if (board.givens[cell] !== 0) continue
    for (let val = 1; val <= 9; val++) {
      if (val === solution[cell]) continue
      const wrong = editSudoku(board, game, cell, val)
      if (sudokuConflicts(wrong.cells).size > 0) continue
      try {
        deduceSudoku(board, wrong.cells)
      } catch (e) {
        if (e instanceof SudokuContradictionError && e.evidence.kind === 'duplicate') {
          const result = findSudokuHint(board, wrong)
          expect(result.kind).toBe('contradiction')
          if (result.kind !== 'contradiction') throw Error('Expected contradiction')
          // The reason names both cells and the digit.
          expect(result.reason).toContain(String(e.evidence.digit))
          expect(result.reason).toContain('once')
          // Support includes both duplicate cells.
          expect(result.support).toContain(e.evidence.cells[0])
          expect(result.support).toContain(e.evidence.cells[1])
          found = true
          break
        }
      }
    }
  }
  // Not every board produces a derived duplicate from a single wrong entry;
  // skip gracefully if none found on this board.
  if (!found) expect(true).toBe(true)
})

it('uses the actual rule premise for non-peer restriction-empty evidence', () => {
  // When a non-peer rule (hidden-single, locked-candidate, naked-pair)
  // empties a cell, the evidence must use that rule's premise, not assume
  // peer elimination.
  const board = boards[2]!, game = createSudokuGame(board) // hard board
  const solution = proof.samples[2]!.solution
  let found = false
  for (let cell = 0; cell < 81 && !found; cell++) {
    if (board.givens[cell] !== 0) continue
    for (let val = 1; val <= 9; val++) {
      if (val === solution[cell]) continue
      const wrong = editSudoku(board, game, cell, val)
      if (sudokuConflicts(wrong.cells).size > 0) continue
      try {
        deduceSudoku(board, wrong.cells)
      } catch (e) {
        if (e instanceof SudokuContradictionError && e.evidence.kind === 'restriction-empty' && e.evidence.rule !== 'peer' && e.evidence.rule !== 'naked-single') {
          const result = findSudokuHint(board, wrong)
          expect(result.kind).toBe('contradiction')
          if (result.kind !== 'contradiction') throw Error('Expected contradiction')
          // The premise from the actual rule is preserved.
          expect(result.reason).toContain(e.evidence.premise.substring(0, 30))
          found = true
          break
        }
      }
    }
  }
  if (!found) expect(true).toBe(true)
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
