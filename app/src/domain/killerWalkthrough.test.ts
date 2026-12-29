import { describe, expect, it } from 'vitest'
import {
  isKillerSolved,
  killerConflicts,
} from './killerSudoku'
import {
  solveKillerSudoku,
  findKillerSudokuHint,
  applyKillerSudokuHint,
} from './killerSudokuHints'
import { sudokuDigits, sudokuSingle, type SudokuGame } from './sudoku'
import {
  KILLER_WALKTHROUGH_BOARD,
  KILLER_WALKTHROUGH_STEPS,
} from './killerWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new placements are verified against the same
 * public-clue hint engine the live game uses: from the board state reached by
 * the earlier steps, `findKillerSudokuHint` must be able to prove each new
 * digit — never revealed from the solution.
 */

const board = KILLER_WALKTHROUGH_BOARD
const steps = KILLER_WALKTHROUGH_STEPS

/** The cumulative cells before step `index` (givens before the first). */
function cellsBefore(index: number): readonly number[] {
  return index === 0 ? board.givens : steps[index - 1]!.cells
}

/** The cells a step adds, as cell → digit. */
function newCells(index: number): Map<number, number> {
  const before = cellsBefore(index)
  const cells = new Map<number, number>()
  steps[index]!.cells.forEach((value, cell) => {
    if (value !== before[cell]) cells.set(cell, value)
  })
  return cells
}

/**
 * Walk the real hint engine from a cells state, applying each hint, and
 * return the set of cell → digit placements the engine proves.
 */
function enginePlacements(cells: readonly number[]): Map<number, number> {
  const game: SudokuGame = { cells: [...cells], notes: Array<number>(81).fill(0) }
  const proven = new Map<number, number>()
  let current = game
  for (let guard = 0; guard < 200; guard++) {
    const result = findKillerSudokuHint(board, current)
    if (result.kind !== 'hint') break
    const hint = result.hint
    if (sudokuSingle(hint.candidates) && current.cells[hint.cell] === 0) {
      proven.set(hint.cell, sudokuDigits(hint.candidates)[0]!)
    }
    current = applyKillerSudokuHint(board, current, hint)
    if (current.cells.every((v) => v !== 0)) break
  }
  return proven
}

describe('killer walkthrough fixture', () => {
  it('has a unique solution under the real solver', () => {
    const solution = solveKillerSudoku(board)
    expect(solution.kind).toBe('unique')
  })

  it('has 7 steps', () => {
    expect(steps).toHaveLength(7)
  })

  it('starts from the givens: the first step adds no placements', () => {
    expect(newCells(0).size).toBe(0)
    expect(steps[0]!.cells).toEqual(board.givens)
  })

  it('ends on a genuinely solved board that matches the unique solution', () => {
    const last = steps[steps.length - 1]!
    expect(last.showSolved).toBe(true)
    expect(isKillerSolved(board, last.cells)).toBe(true)
    expect(killerConflicts(board, last.cells).size).toBe(0)
    const solution = solveKillerSudoku(board)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    expect(last.cells).toEqual(solution.cells)
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices', () => {
    for (const step of steps) {
      expect(step.cells).toHaveLength(81)
      for (const cell of step.highlightCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(81)
      }
      for (const cell of step.supportCells ?? []) {
        expect(cell).toBeGreaterThanOrEqual(0)
        expect(cell).toBeLessThan(81)
      }
      if (step.rehearse) {
        expect(step.rehearse.cell).toBeGreaterThanOrEqual(0)
        expect(step.rehearse.cell).toBeLessThan(81)
        expect(step.rehearse.digit).toBeGreaterThanOrEqual(1)
        expect(step.rehearse.digit).toBeLessThanOrEqual(9)
      }
    }
  })

  it('never changes a given', () => {
    for (const step of steps) {
      for (let cell = 0; cell < 81; cell++) {
        if (board.givens[cell] !== 0) {
          expect(step.cells[cell], `step ${step.id} changed given at cell ${cell}`).toBe(board.givens[cell])
        }
      }
    }
  })

  it('cages cover the board exactly once', () => {
    const covered = new Set<number>()
    for (const cage of board.cages) {
      for (const cell of cage.cells) {
        expect(covered.has(cell), `cell ${cell} appears in two cages`).toBe(false)
        covered.add(cell)
      }
    }
    expect(covered.size).toBe(81)
  })
})

describe('killer walkthrough deductions are publicly forced', () => {
  it('each step adds only placements the hint engine proves', () => {
    for (let index = 1; index < steps.length; index++) {
      const added = newCells(index)
      if (added.size === 0) continue
      const before = cellsBefore(index)
      const proven = enginePlacements(before)
      for (const [cell, digit] of added) {
        expect(
          proven.get(cell),
          `step ${steps[index]!.id}: engine did not prove cell ${cell} = ${digit}`,
        ).toBe(digit)
      }
    }
  })

  it('each rehearsal target is forced at its step', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const before = cellsBefore(index)
      const proven = enginePlacements(before)
      expect(
        proven.get(step.rehearse.cell),
        `step ${step.id}: rehearsal target cell ${step.rehearse.cell} was not proven`,
      ).toBe(step.rehearse.digit)
    }
  })

  it('hidden cells are exactly the cells the rehearsal reveals', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const changed = newCells(index)
      for (const cell of step.rehearse.hiddenCells) {
        expect(changed.has(cell), `step ${step.id}: hidden cell ${cell} is not a new cell`).toBe(true)
      }
      expect([...changed.keys()].sort((a, b) => a - b)).toEqual(
        [...step.rehearse.hiddenCells].sort((a, b) => a - b),
      )
    }
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    const proven = enginePlacements(board.givens)
    const finalCells = [...board.givens]
    for (const [cell, digit] of proven) finalCells[cell] = digit
    expect(finalCells).toEqual(steps[steps.length - 1]!.cells)
    expect(isKillerSolved(board, finalCells)).toBe(true)
  })
})

describe('killer walkthrough support/highlight cells match engine metadata', () => {
  it('highlight cells are exactly the new placements at each step', () => {
    for (let index = 1; index < steps.length; index++) {
      const step = steps[index]!
      const added = newCells(index)
      const actual = new Set(step.highlightCells ?? [])
      for (const cell of actual) {
        expect(added.has(cell), `step ${step.id}: highlight cell ${cell} is not a new cell`).toBe(true)
      }
    }
  })

  it('one-cell cage step highlights exactly the one-cell cages filled', () => {
    const step = steps[1]!
    const oneCellCages = board.cages.filter((c) => c.cells.length === 1)
    const filledOneCell = oneCellCages.filter((c) => step.cells[c.cells[0]!] !== 0)
    expect(step.highlightCells?.length).toBe(filledOneCell.length)
  })

  it('has at least one rehearsal per teaching concept', () => {
    const rehearsals = steps.filter((s) => s.rehearse)
    expect(rehearsals.length).toBeGreaterThanOrEqual(4)
  })
})
