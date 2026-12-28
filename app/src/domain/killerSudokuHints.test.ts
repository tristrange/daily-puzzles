import { expect, it } from 'vitest'
import raw from '../data/killer-sudoku-previews.json'
import certificate from '../../../docs/measurements/killer-sudoku-preview.json'
import { createSudokuGame, SUDOKU_ROWS, sudokuSingle } from './sudoku'
import { isKillerSolved, killerCombinations, killerConflicts, parseKillerPreviews } from './killerSudoku'
import { applyKillerSudokuHint, findKillerSudokuHint, solveKillerSudoku } from './killerSudokuHints'

const boards = parseKillerPreviews(raw)

it.each(boards)('$id verifies uniqueness and produces a sound cage hint', board => {
  const solution = certificate.samples.find(sample => sample.id === board.id)!.solution
  expect(solveKillerSudoku(board)).toEqual({ kind: 'unique', cells: solution })
  const game = createSudokuGame(board), result = findKillerSudokuHint(board, game)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') throw Error('Expected a hint')
  expect(result.hint.candidates & (1 << (solution[result.hint.cell]! - 1))).not.toBe(0)
  expect(result.hint.reasons[0]).toContain('cage')
  const next = applyKillerSudokuHint(board, game, result.hint)
  expect(next).not.toBe(game)
  expect(sudokuSingle(result.hint.candidates) ? next.cells[result.hint.cell] : next.notes[result.hint.cell]).toBe(sudokuSingle(result.hint.candidates) ? solution[result.hint.cell] : result.hint.candidates)
  expect(applyKillerSudokuHint(board, next, result.hint)).toBe(next)
})

it('never calls a budget-limited search a unique solution', () => {
  expect(solveKillerSudoku(boards[0]!, 0)).toEqual({ kind: 'incomplete' })
})

it('reports visible cage conflicts with named evidence, without using notes as proof', () => {
  const board = boards[0]!, solution = certificate.samples[0]!.solution, game = createSudokuGame(board)
  const cell = board.givens.indexOf(0)
  // Enter a digit that duplicates a given in the same row: a visible conflict.
  const row = Math.floor(cell / 9)
  const givenInRow = board.givens.findIndex((value, i) => value !== 0 && Math.floor(i / 9) === row && i !== cell)
  const dupValue = board.givens[givenInRow]!
  const cells = [...game.cells]; cells[cell] = dupValue
  const conflict = findKillerSudokuHint(board, { ...game, cells })
  expect(conflict.kind).toBe('contradiction')
  if (conflict.kind !== 'contradiction') throw Error('Expected contradiction')
  expect(conflict.reason).toContain(`Row ${row + 1}`)
  expect(conflict.support).toContain(cell)
  // Notes are not proof: note-only marks still yield a pure hint.
  const notes = game.notes.map((value, i) => game.cells[i] ? value : 1)
  const hint = findKillerSudokuHint(board, { ...game, notes })
  expect(hint.kind).toBe('hint')
  if (hint.kind === 'hint') expect(hint.hint.candidates & (1 << (solution[hint.hint.cell]! - 1))).not.toBe(0)
})


it('names the impossible cage sum for a derived contradiction (PR #295 analogous)', () => {
  // Regression: a locally compatible wrong entry can make a cage sum
  // impossible. The evidence must name the cage, the impossible total, and
  // the player entry responsible — not a generic "no valid combination".
  const board = boards[0]!, solution = certificate.samples[0]!.solution, game = createSudokuGame(board)
  // Cell 0 is in a 2-cell cage summing to 13 (cells 0 and 9). The solution
  // value at cell 0 is 6; entering 2 makes the cage need 11 from one cell.
  const cage = board.cages.find(c => c.cells.includes(0))!
  expect(cage.cells).toHaveLength(2)
  expect(solution[0]).not.toBe(2)
  const cells = [...game.cells]; cells[0] = 2
  // No visible conflict.
  expect(killerConflicts(board, cells).size).toBe(0)
  const result = findKillerSudokuHint(board, { ...game, cells })
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected contradiction')
  // The cage sum and the impossible remainder are named.
  expect(result.reason).toContain(`${cage.sum} cage`)
  expect(result.reason).toContain('11')
  // The player entry is identified.
  expect(result.reason).toContain('2')
  // Support includes the cage cells.
  expect(result.support).toContain(0)
  expect(result.support).toContain(9)
  // Actionable without Undo: names the implicated entry for review.
  expect(result.reason).toContain('review')
  expect(result.reason).not.toContain('Undo')
})

it('distinguishes multiple solutions and contradictory givens', () => {
  const board = { ...boards[0]!, givens: Array<number>(81).fill(0), cages: SUDOKU_ROWS.map(cells => ({ cells, sum: 45 })) }
  expect(solveKillerSudoku(board)).toEqual({ kind: 'multiple' })
  const givens = [...board.givens]; givens[0] = givens[1] = 1
  expect(solveKillerSudoku({ ...board, givens })).toEqual({ kind: 'none' })
})


it.each(boards)('$id can progress through explained hints without guessing', board => {
  const solution = certificate.samples.find(sample => sample.id === board.id)!.solution
  let game = createSudokuGame(board)
  for (let step = 0; step < 150 && !isKillerSolved(board, game.cells); step++) {
    const result = findKillerSudokuHint(board, game)
    expect(result.kind).toBe('hint')
    if (result.kind !== 'hint') break
    expect(result.hint.candidates & (1 << (solution[result.hint.cell]! - 1))).not.toBe(0)
    game = applyKillerSudokuHint(board, game, result.hint)
  }
  expect(isKillerSolved(board, game.cells)).toBe(true)
})


it('does not use crossed-out combinations as hint evidence', () => {
  const board = boards[0]!, game = createSudokuGame(board)
  const marked = { ...game, excludedCageCombinations: board.cages.map(killerCombinations) }
  const original = findKillerSudokuHint(board, game), withMarks = findKillerSudokuHint(board, marked)
  expect(original.kind).toBe('hint')
  expect(withMarks.kind).toBe('hint')
  if (original.kind === 'hint' && withMarks.kind === 'hint') {
    expect(withMarks.hint.cell).toBe(original.hint.cell)
    expect(withMarks.hint.candidates).toBe(original.hint.candidates)
    expect(applyKillerSudokuHint(board, marked, withMarks.hint).excludedCageCombinations).toEqual(marked.excludedCageCombinations)
  }
})
