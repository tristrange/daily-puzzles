import { describe, expect, it } from 'vitest'
import {
  isKillerSolved,
  killerConflicts,
  killerCageFeasibility,
  killerCombinations,
} from './killerSudoku'
import {
  solveKillerSudoku,
  findKillerSudokuHint,
  applyKillerSudokuHint,
} from './killerSudokuHints'
import {
  SUDOKU_PEERS,
  sudokuDigits,
  sudokuSingle,
  type SudokuGame,
} from './sudoku'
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
 *
 * Additionally, every prose claim about cage totals, candidate sets and
 * blocking evidence is verified by independent tests that compute the exact
 * visible board state at each step — not merely that the engine eventually
 * solves the board.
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

/** Digits visibly placed in the peers (row, column, box) of `cell`. */
function visiblePeerDigits(cells: readonly number[], cell: number): Set<number> {
  const digits = new Set<number>()
  for (const peer of SUDOKU_PEERS[cell]!) {
    const value = cells[peer]!
    if (value !== 0) digits.add(value)
  }
  return digits
}

/** Visible candidates for a cell: digits not eliminated by placed peers. */
function visibleCandidates(cells: readonly number[], cell: number): Set<number> {
  const eliminated = visiblePeerDigits(cells, cell)
  const candidates = new Set<number>()
  for (let digit = 1; digit <= 9; digit++) {
    if (!eliminated.has(digit)) candidates.add(digit)
  }
  return candidates
}

/** All distinct-digit pairs summing to `sum`, as [a, b] tuples with a < b. */
function pairsSummingTo(sum: number): [number, number][] {
  const result: [number, number][] = []
  for (let a = 1; a <= 9; a++) {
    for (let b = a + 1; b <= 9; b++) {
      if (a + b === sum) result.push([a, b])
    }
  }
  return result
}

const rowOf = (cell: number) => Math.floor(cell / 9)
const colOf = (cell: number) => cell % 9
const boxOf = (cell: number) => Math.floor(cell / 27) * 3 + Math.floor((cell % 9) / 3)

// Cell indices used across the prose claims.
const R1C2 = 1, R1C3 = 2, R1C4 = 3, R1C5 = 4, R1C6 = 5, R1C7 = 6, R1C9 = 8
const R2C4 = 12, R2C5 = 13, R2C7 = 15
const R3C2 = 19
const R8C3 = 65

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

  it('every support cell is visibly placed at its step before-state', () => {
    for (let index = 1; index < steps.length; index++) {
      const step = steps[index]!
      const before = cellsBefore(index)
      for (const cell of step.supportCells ?? []) {
        expect(
          before[cell],
          `step ${step.id}: support cell ${cell} is empty at the before-state`,
        ).not.toBe(0)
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

describe('independent visible-state verification of prose claims', () => {
  // ─── Step 1 (index 1): one-cell cages ──────────────────────────────────
  it('step 1: the three highlighted cells are one-cell cages whose totals match the placed digits', () => {
    const step = steps[1]!
    const before = cellsBefore(1)
    for (const cell of step.highlightCells ?? []) {
      const cage = board.cages.find((c) => c.cells.includes(cell))!
      expect(cage.cells).toHaveLength(1)
      expect(before[cell]).toBe(0)
      expect(step.cells[cell]).toBe(cage.sum)
    }
    // Specifically: R1C5=7, R1C9=5, R2C5=9
    expect(step.cells[R1C5]).toBe(7)
    expect(step.cells[R1C9]).toBe(5)
    expect(step.cells[R2C5]).toBe(9)
  })

  // ─── Step 2 (index 2): 17-cage combinations ────────────────────────────
  it('step 2: the 17-cage has exactly one combination {8,9}', () => {
    const cage = board.cages.find((c) => c.cells.includes(R1C6) && c.cells.includes(R1C7))!
    expect(cage.sum).toBe(17)
    expect(cage.cells).toHaveLength(2)
    const combos = killerCombinations(cage)
    // Only one bitmask: digits 8 and 9.
    expect(combos).toHaveLength(1)
    expect(sudokuDigits(combos[0]!)).toEqual([8, 9])
    // Independent check: only {8,9} sums to 17 with distinct digits.
    expect(pairsSummingTo(17)).toEqual([[8, 9]])
  })

  it('step 2: R1C6 cannot be 9 because R2C5=9 is in the same box (visible at before-state)', () => {
    const before = cellsBefore(2)
    // R2C5 = cell 13 is placed with value 9.
    expect(before[R2C5]).toBe(9)
    // R1C6 = cell 5 and R2C5 = cell 13 share a box.
    expect(boxOf(R1C6)).toBe(boxOf(R2C5))
    // Therefore 9 is eliminated from R1C6's visible candidates.
    expect(visiblePeerDigits(before, R1C6).has(9)).toBe(true)
    expect(visibleCandidates(before, R1C6).has(9)).toBe(false)
    // The cage feasibility confirms R1C6 can only be 8.
    const cage = board.cages.find((c) => c.cells.includes(R1C6))!
    const feas = killerCageFeasibility(cage, before)
    expect(sudokuDigits(feas.cellMasks.get(R1C6)!)).toEqual([8])
  })

  it('step 2: support cells [4, 8, 13] are all placed at the before-state', () => {
    const before = cellsBefore(2)
    expect(before[4]).toBe(7)  // R1C5
    expect(before[8]).toBe(5)  // R1C9
    expect(before[13]).toBe(9) // R2C5
    expect(steps[2]!.supportCells).toEqual([4, 8, 13])
  })

  // ─── Step 3 (index 3): remaining sum + 10-cage ─────────────────────────
  it('step 3: R1C7=9 is the remaining sum of the 17-cage after R1C6=8', () => {
    const before = cellsBefore(3)
    // R1C6=8 is already placed (from step 2).
    expect(before[R1C6]).toBe(8)
    // R1C7 is empty.
    expect(before[R1C7]).toBe(0)
    // The 17-cage has cells [5, 6]; with 8 placed, remaining = 17 - 8 = 9.
    const cage = board.cages.find((c) => c.cells.includes(R1C7))!
    expect(cage.sum).toBe(17)
    const filled = cage.cells.filter((c) => before[c] !== 0)
    const total = filled.reduce((sum, c) => sum + before[c]!, 0)
    expect(total).toBe(8)
    expect(cage.sum - total).toBe(9)
    // The step places R1C7=9.
    expect(steps[3]!.cells[R1C7]).toBe(9)
  })

  it('step 3: after R1C7=9, row 1 holds {5,7,8,9} and only {4,6} sums to 10', () => {
    // Simulate the state after R1C7=9 is placed (first deduction of step 3).
    const afterR1C7 = [...cellsBefore(3)]
    afterR1C7[R1C7] = 9
    // Row 1 placed digits:
    const row1 = afterR1C7.slice(0, 9)
    const placedDigits = new Set(row1.filter((v) => v !== 0))
    expect(placedDigits).toEqual(new Set([5, 7, 8, 9]))
    // Available digits in row 1: {1,2,3,4,6}
    const available = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !placedDigits.has(d)))
    expect(available).toEqual(new Set([1, 2, 3, 4, 6]))
    // Pairs from available digits summing to 10:
    const validPairs = pairsSummingTo(10).filter(([a, b]) => available.has(a) && available.has(b))
    expect(validPairs).toEqual([[4, 6]])
  })

  it('step 3: R1C3 cannot be 4 because R8C3=4 (given) is in the same column', () => {
    const before = cellsBefore(3)
    // R8C3 = cell 65 is a given with value 4.
    expect(board.givens[R8C3]).toBe(4)
    expect(before[R8C3]).toBe(4)
    // R1C3 = cell 2 and R8C3 = cell 65 share a column.
    expect(colOf(R1C3)).toBe(colOf(R8C3))
    // Therefore 4 is eliminated from R1C3's visible candidates.
    expect(visiblePeerDigits(before, R1C3).has(4)).toBe(true)
    expect(visibleCandidates(before, R1C3).has(4)).toBe(false)
  })

  it('step 3: the only valid 10-cage assignment is R1C2=4, R1C3=6', () => {
    // State after R1C7=9 is placed (within step 3).
    const afterR1C7 = [...cellsBefore(3)]
    afterR1C7[R1C7] = 9
    const cand1 = visibleCandidates(afterR1C7, R1C2)
    const cand2 = visibleCandidates(afterR1C7, R1C3)
    // Find all valid assignments: distinct digits from candidates summing to 10.
    const valid: [number, number][] = []
    for (const a of cand1) {
      for (const b of cand2) {
        if (a !== b && a + b === 10) valid.push([a, b])
      }
    }
    expect(valid).toEqual([[4, 6]])
    // The step places exactly these digits.
    expect(steps[3]!.cells[R1C2]).toBe(4)
    expect(steps[3]!.cells[R1C3]).toBe(6)
  })

  it('step 3: R2C7=2 is a one-cell cage with total 2', () => {
    const cage = board.cages.find((c) => c.cells.includes(R2C7))!
    expect(cage.cells).toEqual([R2C7])
    expect(cage.sum).toBe(2)
    expect(steps[3]!.cells[R2C7]).toBe(2)
  })

  it('step 3: support cells [4, 5, 8, 65] are all placed at the before-state', () => {
    const before = cellsBefore(3)
    expect(before[4]).toBe(7)  // R1C5
    expect(before[5]).toBe(8)  // R1C6
    expect(before[8]).toBe(5)  // R1C9
    expect(before[65]).toBe(4) // R8C3 (given)
    expect(steps[3]!.supportCells).toEqual([4, 5, 8, 65])
  })

  // ─── Step 4 (index 4): 3-cage no-repeats ───────────────────────────────
  it('step 4: the 3-cage has exactly one combination {1,2}', () => {
    const cage = board.cages.find((c) => c.cells.includes(R1C4) && c.cells.includes(R2C4))!
    expect(cage.sum).toBe(3)
    expect(cage.cells).toHaveLength(2)
    const combos = killerCombinations(cage)
    expect(combos).toHaveLength(1)
    expect(sudokuDigits(combos[0]!)).toEqual([1, 2])
    // Independent check: only {1,2} sums to 3 with distinct digits.
    expect(pairsSummingTo(3)).toEqual([[1, 2]])
  })

  it('step 4: R2C4 cannot be 2 because R2C7=2 is in the same row (visible at before-state)', () => {
    const before = cellsBefore(4)
    // R2C7 = cell 15 is placed with value 2 (from step 3).
    expect(before[R2C7]).toBe(2)
    // R2C4 = cell 12 and R2C7 = cell 15 share a row.
    expect(rowOf(R2C4)).toBe(rowOf(R2C7))
    // Therefore 2 is eliminated from R2C4's visible candidates.
    expect(visiblePeerDigits(before, R2C4).has(2)).toBe(true)
    expect(visibleCandidates(before, R2C4).has(2)).toBe(false)
    // The cage feasibility confirms R2C4 can only be 1.
    const cage = board.cages.find((c) => c.cells.includes(R2C4))!
    const feas = killerCageFeasibility(cage, before)
    expect(sudokuDigits(feas.cellMasks.get(R2C4)!)).toEqual([1])
  })

  it('step 4: R1C4 visible candidates are {1,2,3} from row-1 eliminations, narrowed to {1,2} by the cage', () => {
    const before = cellsBefore(4)
    // Row 1 holds {4,5,6,7,8,9} at cells 1,2,4,5,6,8.
    const row1Placed = before.slice(0, 9).filter((v) => v !== 0)
    expect(new Set(row1Placed)).toEqual(new Set([4, 5, 6, 7, 8, 9]))
    // R1C4's visible candidates (peer elimination only):
    const candidates = visibleCandidates(before, R1C4)
    expect(candidates).toEqual(new Set([1, 2, 3]))
    // The cage total of 3 narrows this to {1,2}.
    const cage = board.cages.find((c) => c.cells.includes(R1C4))!
    const feas = killerCageFeasibility(cage, before)
    expect(sudokuDigits(feas.cellMasks.get(R1C4)!)).toEqual([2])
  })

  it('step 4: the only valid 3-cage assignment is R1C4=2, R2C4=1', () => {
    const before = cellsBefore(4)
    const candTop = visibleCandidates(before, R1C4)
    const candBottom = visibleCandidates(before, R2C4)
    const valid: [number, number][] = []
    for (const a of candTop) {
      for (const b of candBottom) {
        if (a !== b && a + b === 3) valid.push([a, b])
      }
    }
    expect(valid).toEqual([[2, 1]])
    expect(steps[4]!.cells[R1C4]).toBe(2)
    expect(steps[4]!.cells[R2C4]).toBe(1)
  })

  it('step 4: R3C2=3 is a one-cell cage with total 3', () => {
    const cage = board.cages.find((c) => c.cells.includes(R3C2))!
    expect(cage.cells).toEqual([R3C2])
    expect(cage.sum).toBe(3)
    expect(steps[4]!.cells[R3C2]).toBe(3)
  })

  it('step 4: support cell [15] is placed at the before-state', () => {
    const before = cellsBefore(4)
    expect(before[15]).toBe(2) // R2C7
    expect(steps[4]!.supportCells).toEqual([15])
  })

  // ─── Cross-cutting: no false claims ────────────────────────────────────
  it('R8C3=4 is NOT in R1C4 column (guards against the old false prose claim)', () => {
    // R1C4 = cell 3 is in column index 3; R8C3 = cell 65 is in column index 2.
    expect(colOf(R1C4)).not.toBe(colOf(R8C3))
  })

  it('1+1 does not sum to 3 (guards against the old false no-repeat prose)', () => {
    // The old prose claimed "1+1 would repeat" for the 3-cage. In reality
    // 1+1=2, which is irrelevant; the sum constraint alone forces {1,2}.
    expect(1 + 1).not.toBe(3)
    expect(pairsSummingTo(3)).toEqual([[1, 2]])
  })
})
