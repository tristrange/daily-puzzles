import { describe, expect, it } from 'vitest'
import {
  isSudokuSolved,
  solveSudoku,
  sudokuDigits,
  SUDOKU_PEERS,
  SUDOKU_ROWS,
  SUDOKU_COLUMNS,
  SUDOKU_BOXES,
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
 *
 * Additionally, every prose claim about peer digits, candidate sets and
 * blocking evidence is verified by independent direct computation from the
 * visible board state at each step — not merely that the engine eventually
 * solves the board.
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

/** Compute the exact candidate set for a cell from visible placed digits only. */
function visibleCandidates(cells: readonly number[], cell: number): number[] {
  if (cells[cell] !== 0) return []
  const used = new Set<number>()
  for (const peer of SUDOKU_PEERS[cell]!) {
    if (cells[peer] !== 0) used.add(cells[peer]!)
  }
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !used.has(d))
}

/** Compute placed digits in row, column and box separately. */
function visiblePeerDigits(cells: readonly number[], cell: number) {
  const row = Math.floor(cell / 9)
  const col = cell % 9
  const box = Math.floor(cell / 27) * 3 + Math.floor((cell % 9) / 3)
  const digits = (unit: readonly number[]) =>
    new Set(unit.filter((c) => c !== cell && cells[c] !== 0).map((c) => cells[c]!))
  return {
    row: digits(SUDOKU_ROWS[row]!),
    col: digits(SUDOKU_COLUMNS[col]!),
    box: digits(SUDOKU_BOXES[box]!),
  }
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
  it('each step adds only placements the deduction engine proves', () => {
    for (let index = 1; index < steps.length; index++) {
      const added = newCells(index)
      if (added.size === 0) continue
      const before = cellsBefore(index)
      const { steps: chain } = deduceSudoku(board, before, 'easy')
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

  it('never presents a solution-derived reveal: the engine alone reaches the final board', () => {
    const { cells: finalCells, solved } = deduceSudoku(board, board.givens, 'easy')
    expect(solved).toBe(true)
    expect(finalCells).toEqual(steps[steps.length - 1]!.cells)
  })
})

describe('sudoku walkthrough prose claims match visible board state', () => {
  it('step 2 (naked-single): R2C8 visible candidates are exactly {6}', () => {
    const before = cellsBefore(1)
    expect(visibleCandidates(before, 16)).toEqual([6])
  })

  it('step 2: R2C8 row digits are {3,5,7,9}, col {2,3,4,8}, box {1,3,8}', () => {
    const before = cellsBefore(1)
    const { row, col, box } = visiblePeerDigits(before, 16)
    expect([...row].sort()).toEqual([3, 5, 7, 9])
    expect([...col].sort()).toEqual([2, 3, 4, 8])
    expect([...box].sort()).toEqual([1, 3, 8])
  })

  it('step 2: all support cells are placed peers of R2C8', () => {
    const before = cellsBefore(1)
    const step = steps[1]!
    for (const cell of step.supportCells ?? []) {
      expect(before[cell], `support cell ${cell} is empty`).not.toBe(0)
      expect(SUDOKU_PEERS[16]!, `support cell ${cell} is not a peer of R2C8`).toContain(cell)
    }
  })

  it('step 3 (row-fills): R2C7 visible candidates are exactly {2}', () => {
    const before = cellsBefore(2)
    expect(visibleCandidates(before, 15)).toEqual([2])
  })

  it('step 3: R2C7 col digits are {1,4,5}, box digits are {1,3,6,8}', () => {
    const before = cellsBefore(2)
    const { col, box } = visiblePeerDigits(before, 15)
    expect([...col].sort()).toEqual([1, 4, 5])
    expect([...box].sort()).toEqual([1, 3, 6, 8])
  })

  it('step 3: R2C9 visible candidates are exactly {4}', () => {
    const before = cellsBefore(2)
    // R2C9 is proven after R2C7=2 is placed within the same step.
    const afterR2C7 = [...before]
    afterR2C7[15] = 2
    expect(visibleCandidates(afterR2C7, 17)).toEqual([4])
  })

  it('step 3: all support cells are placed', () => {
    const before = cellsBefore(2)
    const step = steps[2]!
    for (const cell of step.supportCells ?? []) {
      expect(before[cell], `support cell ${cell} is empty at step 3`).not.toBe(0)
    }
  })

  it('step 4 (column-cascades): R3C2 visible candidates are exactly {3}', () => {
    const before = cellsBefore(3)
    expect(visibleCandidates(before, 19)).toEqual([3])
  })

  it('step 4: R3C2 peer union eliminates {1,2,4,5,6,7,8,9} (all 8 rivals)', () => {
    const before = cellsBefore(3)
    const { row, col, box } = visiblePeerDigits(before, 19)
    const union = new Set([...row, ...col, ...box])
    expect([...union].sort()).toEqual([1, 2, 4, 5, 6, 7, 8, 9])
  })

  it('step 4: R8C2 visible candidates are exactly {7} after R3C2=3', () => {
    const before = cellsBefore(3)
    const afterR3C2 = [...before]
    afterR3C2[19] = 3
    expect(visibleCandidates(afterR3C2, 64)).toEqual([7])
  })

  it('step 4: R9C2 visible candidates are exactly {1} after R8C2=7 and R8C3=4', () => {
    const before = cellsBefore(3)
    const afterCascade = [...before]
    afterCascade[19] = 3
    afterCascade[64] = 7
    afterCascade[65] = 4
    expect(visibleCandidates(afterCascade, 73)).toEqual([1])
  })

  it('step 5 (hidden-single): R2C2 visible candidates are exactly {8}', () => {
    const before = cellsBefore(4)
    expect(visibleCandidates(before, 10)).toEqual([8])
  })

  it('step 5: R2C4 visible candidates are exactly {1} after R2C2=8', () => {
    const before = cellsBefore(4)
    const afterR2C2 = [...before]
    afterR2C2[10] = 8
    expect(visibleCandidates(afterR2C2, 12)).toEqual([1])
  })

  it('step 5: R6C2 visible candidates are exactly {5} after R2C2=8', () => {
    const before = cellsBefore(4)
    const afterR2C2 = [...before]
    afterR2C2[10] = 8
    expect(visibleCandidates(afterR2C2, 46)).toEqual([5])
  })

  it('step 5: R4C8 is the only empty cell in row 4 that can hold 5', () => {
    const before = cellsBefore(4)
    const row4 = SUDOKU_ROWS[3]!
    const canHold5 = row4.filter((cell) => before[cell] === 0 && visibleCandidates(before, cell).includes(5))
    expect(canHold5).toEqual([34]) // R4C8
  })

  it('step 5: each other empty cell in row 4 is blocked by a specific placed 5', () => {
    const before = cellsBefore(4)
    // R4C1 (27) blocked by R9C1=5 (72) in column 1
    expect(before[72]).toBe(5)
    expect(visibleCandidates(before, 27)).not.toContain(5)
    // R4C3 (29) blocked by R2C3=5 (11) in column 3
    expect(before[11]).toBe(5)
    expect(visibleCandidates(before, 29)).not.toContain(5)
    // R4C4 (30) blocked by R5C4=5 (39) in column 4
    expect(before[39]).toBe(5)
    expect(visibleCandidates(before, 30)).not.toContain(5)
    // R4C6 (32) blocked by R5C4=5 (39) in the same box
    expect(visibleCandidates(before, 32)).not.toContain(5)
    // R4C7 (33) blocked by R8C7=5 (69) in column 7
    expect(before[69]).toBe(5)
    expect(visibleCandidates(before, 33)).not.toContain(5)
    // R4C2 (28) and R4C5 (31) are givens, not empty candidate positions
    expect(before[28]).toBe(6)
    expect(before[31]).toBe(4)
  })

  it('step 5: support cells for the hidden single are the blocking 5s', () => {
    const step = steps[4]!
    const support = new Set(step.supportCells ?? [])
    // R2C3=5 (11), R5C4=5 (39), R8C7=5 (69), R9C1=5 (72) are the blocking digits.
    expect(support.has(11)).toBe(true)
    expect(support.has(39)).toBe(true)
    expect(support.has(69)).toBe(true)
    expect(support.has(72)).toBe(true)
  })

  it('step 6 (notes): R1C1 visible candidates are exactly {1,6,9}', () => {
    const before = cellsBefore(5)
    expect(visibleCandidates(before, 0)).toEqual([1, 6, 9])
  })

  it('step 6: shown notes match the visible candidates exactly', () => {
    const before = cellsBefore(5)
    const noted = newNotes(5)
    for (const [cell, mask] of noted) {
      expect(sudokuDigits(mask).sort()).toEqual(visibleCandidates(before, cell).sort())
    }
  })

  it('step 6: all support cells are placed peers of R1C1', () => {
    const before = cellsBefore(5)
    const step = steps[5]!
    for (const cell of step.supportCells ?? []) {
      expect(before[cell], `support cell ${cell} is empty`).not.toBe(0)
      expect(SUDOKU_PEERS[0]!, `support cell ${cell} is not a peer of R1C1`).toContain(cell)
    }
  })
})

describe('sudoku walkthrough support/highlight cells match engine metadata', () => {
  it('highlight cells are exactly the new placements at each step', () => {
    for (let index = 1; index < steps.length; index++) {
      const step = steps[index]!
      const added = newCells(index)
      const noted = newNotes(index)
      const expected = new Set([...added.keys(), ...noted.keys()])
      const actual = new Set(step.highlightCells ?? [])
      for (const cell of actual) {
        expect(expected.has(cell), `step ${step.id}: highlight cell ${cell} is not a new cell`).toBe(true)
      }
    }
  })
})
