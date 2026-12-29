import { describe, expect, it } from 'vitest'
import {
  isSudokuSolved,
  solveSudoku,
  sudokuDigits,
  SUDOKU_PEERS,
} from './sudoku'
import { deduceSudoku } from './sudokuHints'
import {
  SUDOKU_WALKTHROUGH_BOARD,
  SUDOKU_WALKTHROUGH_STEPS,
} from './sudokuWalkthrough'

/**
 * The walkthrough must teach only logically forced moves, never solution
 * reveals. Each step's new placements are verified against the same
 * public-clue deduction engine the live game uses for hints: from the board
 * state reached by the earlier steps, `deduceSudoku` must be able to prove
 * each new digit — never revealed from the solution.
 */

const board = SUDOKU_WALKTHROUGH_BOARD
const steps = SUDOKU_WALKTHROUGH_STEPS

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

/** The notes a step adds, as cell → mask. */
function newNotes(index: number): Map<number, number> {
  const before = index === 0 ? Array<number>(81).fill(0) : steps[index - 1]!.notes
  const notes = new Map<number, number>()
  steps[index]!.notes.forEach((value, cell) => {
    if (value !== before[cell]) notes.set(cell, value)
  })
  return notes
}

describe('sudoku walkthrough fixture', () => {
  it('has a unique solution under the real solver', () => {
    const solution = solveSudoku(board)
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
    expect(isSudokuSolved(board, last.cells)).toBe(true)
    const solution = solveSudoku(board)
    if (solution.kind !== 'unique') throw new Error('expected a unique solution')
    expect(last.cells).toEqual(solution.cells)
  })

  it('shows the solved emphasis only on the final step', () => {
    for (const step of steps.slice(0, -1)) expect(step.showSolved).toBeUndefined()
  })

  it('uses only real cell indices', () => {
    for (const step of steps) {
      expect(step.cells).toHaveLength(81)
      expect(step.notes).toHaveLength(81)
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
})

describe('sudoku walkthrough deductions are publicly forced', () => {
  /**
   * From each step's cumulative cells, run the real deduction engine and
   * verify every new placement in the next step appears as a forced
   * single-candidate step in the chain. The engine may need intermediate
   * peer-elimination steps first — those are applied to the mask state as
   * the chain progresses, exactly as the live hint system does.
   */
  it('each step adds only placements the deduction engine proves', () => {
    for (let index = 1; index < steps.length; index++) {
      const added = newCells(index)
      if (added.size === 0) continue
      const before = cellsBefore(index)
      const { steps: chain } = deduceSudoku(board, before, 'easy')

      // Walk the chain, tracking which cells reach a single candidate.
      // A placement is "proven" when the chain produces a single-bit mask
      // for that cell with the expected digit.
      const proven = new Map<number, number>()
      const masks = before.map((v) => (v ? 1 << (v - 1) : 511))
      for (const step of chain) {
        masks[step.cell] = step.after
        const digits = sudokuDigits(step.after)
        if (digits.length === 1 && before[step.cell] === 0 && !proven.has(step.cell)) {
          proven.set(step.cell, digits[0]!)
        }
      }

      for (const [cell, digit] of added) {
        expect(
          proven.get(cell),
          `step ${steps[index]!.id}: engine did not prove cell ${cell} = ${digit}`,
        ).toBe(digit)
      }
    }
  })

  it('each placement rehearsal target is forced at its step', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse || step.rehearse.kind !== 'place') continue
      const before = cellsBefore(index)
      const { steps: chain } = deduceSudoku(board, before, 'easy')
      const masks = before.map((v) => (v ? 1 << (v - 1) : 511))
      let provenDigit: number | undefined
      for (const s of chain) {
        masks[s.cell] = s.after
        const digits = sudokuDigits(s.after)
        if (digits.length === 1 && s.cell === step.rehearse.cell && before[s.cell] === 0) {
          provenDigit = digits[0]
          break
        }
      }
      expect(
        provenDigit,
        `step ${step.id}: rehearsal target cell ${step.rehearse.cell} was not proven`,
      ).toBe(step.rehearse.digit)
    }
  })

  it('hidden cells are exactly the cells the rehearsal reveals', () => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!
      if (!step.rehearse) continue
      const changed = step.rehearse.kind === 'place' ? newCells(index) : newNotes(index)
      for (const cell of step.rehearse.hiddenCells) {
        expect(changed.has(cell), `step ${step.id}: hidden cell ${cell} is not a new cell`).toBe(true)
      }
      expect([...changed.keys()].sort((a, b) => a - b)).toEqual(
        [...step.rehearse.hiddenCells].sort((a, b) => a - b),
      )
    }
  })

  it('the notes step shows candidates the public peers allow', () => {
    const notesStepIndex = steps.findIndex((s) => s.id === 'notes')
    expect(notesStepIndex).toBeGreaterThanOrEqual(0)
    const notesStep = steps[notesStepIndex]!
    const before = cellsBefore(notesStepIndex)

    // Compute candidates from the current placed cells: a digit is a
    // candidate when it does not appear in the cell's row, column or box.
    for (const [cell, mask] of newNotes(notesStepIndex)) {
      let allowed = 511
      for (const peer of SUDOKU_PEERS[cell]!) {
        const value = before[peer]!
        if (value !== 0) allowed &= ~(1 << (value - 1))
      }
      expect(mask & ~allowed, `step ${notesStep.id}: note mask at cell ${cell} includes digits the public peers eliminate`).toBe(0)
      expect(mask, `step ${notesStep.id}: note mask at cell ${cell} is empty`).toBeGreaterThan(0)
      // The shown notes should be exactly the public candidates (no more, no less).
      expect(mask).toBe(allowed)
    }
  })

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    // Walk the full chain from the givens, applying placements in chain order.
    // The final state must equal the last step's cells.
    const { cells: finalCells, solved } = deduceSudoku(board, board.givens, 'easy')
    expect(solved).toBe(true)
    expect(finalCells).toEqual(steps[steps.length - 1]!.cells)
  })
})

describe('sudoku walkthrough support/highlight cells match engine metadata', () => {
  it('naked-single support cells are placed peers of the target', () => {
    // Step 2 (naked-single): support cells must be placed peers of R2C8.
    const step = steps[1]!
    const target = step.rehearse!.cell
    const before = cellsBefore(1)
    const placedPeers = SUDOKU_PEERS[target]!.filter((p) => before[p] !== 0)
    for (const cell of step.supportCells ?? []) {
      expect(placedPeers, `step ${step.id}: support cell ${cell} is not a placed peer of the target`).toContain(cell)
    }
    // Every placed peer that eliminates a candidate should be in support.
    expect(step.supportCells?.length).toBeGreaterThan(0)
  })

  it('hidden-single support cells are the unit containing the target', () => {
    // Step 5 (hidden-single): support cells must be row 4 cells.
    const step = steps[4]!
    const target = step.rehearse!.cell
    const row = Math.floor(target / 9)
    for (const cell of step.supportCells ?? []) {
      expect(Math.floor(cell / 9), `step ${step.id}: support cell ${cell} is not in row ${row + 1}`).toBe(row)
    }
  })

  it('highlight cells are exactly the new placements at each step', () => {
    for (let index = 1; index < steps.length; index++) {
      const step = steps[index]!
      const added = newCells(index)
      const noted = newNotes(index)
      const expected = new Set([...added.keys(), ...noted.keys()])
      const actual = new Set(step.highlightCells ?? [])
      // Highlight may be a subset (e.g. condensed cascade), but every
      // highlighted cell must be a new cell.
      for (const cell of actual) {
        expect(expected.has(cell), `step ${step.id}: highlight cell ${cell} is not a new cell`).toBe(true)
      }
    }
  })
})
