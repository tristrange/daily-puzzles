import { expect, it } from 'vitest'
import {
  KILLER_LAST_DIGIT_LESSONS,
  KILLER_SINGLE_FEASIBLE_LESSONS,
  KILLER_BEGINNER_LESSONS,
  beginnerAnswer,
  beginnerAcceptableAnswers,
  beginnerCage,
  beginnerShapeInvariant,
} from './killerBeginnerLessons'
import { killerCageFeasibility, killerConflicts, isKillerSolved, type KillerSudokuBoard } from './killerSudoku'
import { sudokuDigits } from './sudoku'

/** Independent peer computation — does not use the domain's SUDOKU_PEERS. */
function independentPeers(cell: number): number[] {
  const r = Math.floor(cell / 9), c = cell % 9
  const result = new Set<number>()
  for (let i = 0; i < 9; i++) { result.add(r * 9 + i); result.add(i * 9 + c) }
  const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3
  for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) result.add((br + dr) * 9 + (bc + dc))
  result.delete(cell)
  return [...result]
}

/** Candidates for a cell using only row/column/box constraints from givens. */
function peerCandidates(cell: number, givens: readonly number[]): number[] {
  const used = new Set<number>()
  for (const p of independentPeers(cell)) if (givens[p]) used.add(givens[p]!)
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !used.has(d))
}

function rowCells(cell: number): number[] {
  const start = Math.floor(cell / 9) * 9
  return Array.from({ length: 9 }, (_, col) => start + col)
}
function colCells(cell: number): number[] {
  return Array.from({ length: 9 }, (_, row) => row * 9 + cell % 9)
}
function boxCells(cell: number): number[] {
  const br = Math.floor(cell / 27) * 3, bc = Math.floor((cell % 9) / 3) * 3
  return Array.from({ length: 9 }, (_, i) => (br + Math.floor(i / 3)) * 9 + bc + i % 3)
}
/** Visible given digits in a row/column/box, in cell order, deduplicated. */
function visibleDigitsInUnit(cell: number, unit: 'row' | 'column' | 'box', givens: readonly number[]): number[] {
  const cells = unit === 'row' ? rowCells(cell) : unit === 'column' ? colCells(cell) : boxCells(cell)
  return [...new Set(cells.map(c => givens[c]!).filter(v => v !== 0))]
}
function visibleCellsInUnit(cell: number, unit: 'row' | 'column' | 'box', givens: readonly number[]): number[] {
  const cells = unit === 'row' ? rowCells(cell) : unit === 'column' ? colCells(cell) : boxCells(cell)
  return cells.filter(c => c !== cell && givens[c] !== 0)
}

/**
 * Independent complete-grid witness check: every row, column and box holds
 * 1..9 once, every given matches, and every cage's cell values are distinct
 * and sum to its published total. Does not call the domain's Killer helpers.
 */
function independentWitnessErrors(board: KillerSudokuBoard, witness: readonly number[]): string[] {
  const errors: string[] = []
  if (witness.length !== 81) return ['witness must have 81 cells']
  const units: [string, number[]][] = []
  for (let i = 0; i < 9; i++) {
    units.push([`row ${i + 1}`, Array.from({ length: 9 }, (_, c) => i * 9 + c)])
    units.push([`column ${i + 1}`, Array.from({ length: 9 }, (_, r) => r * 9 + i)])
    units.push([`box ${i + 1}`, boxCells(Math.floor(i / 3) * 27 + (i % 3) * 3)])
  }
  for (const [name, cells] of units) {
    const values = cells.map(c => witness[c]!)
    if ([...values].sort((a, b) => a - b).join(',') !== '1,2,3,4,5,6,7,8,9') errors.push(`${name} is not 1..9`)
  }
  for (let cell = 0; cell < 81; cell++) {
    if (board.givens[cell] !== 0 && witness[cell] !== board.givens[cell]) errors.push(`given mismatch at ${cell}`)
  }
  for (const cage of board.cages) {
    const values = cage.cells.map(c => witness[c]!)
    if (new Set(values).size !== values.length) errors.push(`repeated digit in cage sum ${cage.sum}`)
    if (values.reduce((a, b) => a + b, 0) !== cage.sum) errors.push(`wrong cage total for sum ${cage.sum}`)
  }
  return errors
}

/**
 * The known complete solution used to generate the fixture boards.
 * This is the witness that each board is a legal Killer Sudoku grid.
 */
const SOLUTION = [
  1,2,3,4,5,6,7,8,9,
  4,5,6,7,8,9,1,2,3,
  7,8,9,1,2,3,4,5,6,
  2,3,4,5,6,7,8,9,1,
  5,6,7,8,9,1,2,3,4,
  8,9,1,2,3,4,5,6,7,
  3,4,5,6,7,8,9,1,2,
  6,7,8,9,1,2,3,4,5,
  9,1,2,3,4,5,6,7,8,
]

it('provides six distinct beginner exercises across two technique groups', () => {
  expect(KILLER_LAST_DIGIT_LESSONS).toHaveLength(3)
  expect(KILLER_SINGLE_FEASIBLE_LESSONS).toHaveLength(3)
  expect(KILLER_BEGINNER_LESSONS).toHaveLength(6)
  expect(new Set(KILLER_BEGINNER_LESSONS.map(l => l.id)).size).toBe(6)
  expect(new Set(KILLER_BEGINNER_LESSONS.map(l => l.technique))).toEqual(new Set(['last-digit', 'single-feasible']))
})

it.each(KILLER_BEGINNER_LESSONS)('$id: shape invariant holds for the technique', lesson => {
  expect(beginnerShapeInvariant(lesson)).toBe(true)
})

it.each(KILLER_BEGINNER_LESSONS)('$id: board has a complete legal witness (full 81-cell solution)', lesson => {
  const board = lesson.board
  // Independent complete-grid certificate: rows, columns, boxes, givens and cages.
  expect(independentWitnessErrors(board, SOLUTION)).toEqual([])
  // Cross-check with the production Killer solver.
  expect(killerConflicts(board, SOLUTION).size).toBe(0)
  expect(isKillerSolved(board, SOLUTION)).toBe(true)
  // The target cell deduction derived from public givens matches the witness.
  expect(beginnerAnswer(lesson)).toBe(SOLUTION[lesson.targetCell])
})

it.each(KILLER_LAST_DIGIT_LESSONS)('$id: last-digit deduction is pure cage-sum subtraction from visible givens', lesson => {
  const cage = beginnerCage(lesson)
  const givens = lesson.board.givens

  // The target cell must be empty and inside the cage
  expect(givens[lesson.targetCell]).toBe(0)
  expect(cage.cells).toContain(lesson.targetCell)

  // Exactly one cell in the cage is empty
  const empty = cage.cells.filter(cell => givens[cell] === 0)
  expect(empty).toEqual([lesson.targetCell])

  // The answer is cage.sum minus placed digits — pure arithmetic
  const placedSum = cage.cells
    .filter(cell => cell !== lesson.targetCell)
    .reduce((sum, cell) => sum + givens[cell]!, 0)
  const expected = cage.sum - placedSum
  expect(beginnerAnswer(lesson)).toBe(expected)
  expect(expected).toBeGreaterThanOrEqual(1)
  expect(expected).toBeLessThanOrEqual(9)

  // The answer must not conflict with the target cell's peers
  for (const peer of independentPeers(lesson.targetCell)) {
    expect(givens[peer]).not.toBe(expected)
  }

  // The answer must not repeat within the cage
  for (const cell of cage.cells) {
    if (cell !== lesson.targetCell) expect(givens[cell]).not.toBe(expected)
  }

  // The target cell must have MORE than one peer candidate (otherwise it's a naked single,
  // not a cage-sum deduction)
  const candidates = peerCandidates(lesson.targetCell, givens)
  expect(candidates.length).toBeGreaterThan(1)
  expect(candidates).toContain(expected)

  // Support cells must be placed digits inside the cage
  for (const cell of lesson.support) {
    expect(cage.cells).toContain(cell)
    expect(givens[cell]).not.toBe(0)
  }
})

it.each(KILLER_SINGLE_FEASIBLE_LESSONS)('$id: single-feasible deduction narrows to exactly one digit from public constraints', lesson => {
  const cage = beginnerCage(lesson)
  const givens = lesson.board.givens

  // The target cell must be empty and inside the cage
  expect(givens[lesson.targetCell]).toBe(0)
  expect(cage.cells).toContain(lesson.targetCell)

  // Shape invariant: exactly two cells, both empty
  expect(cage.cells.length).toBe(2)
  const empty = cage.cells.filter(cell => givens[cell] === 0)
  expect(empty.length).toBe(2)

  // The target cell must have multiple peer candidates (not a naked single)
  const candidates = peerCandidates(lesson.targetCell, givens)
  expect(candidates.length).toBeGreaterThanOrEqual(2)

  // Use the shared feasibility enumeration as an independent cross-check.
  // It considers peer constraints, cage no-repeat, and cage sum together.
  const feasibility = killerCageFeasibility(cage, givens)
  const targetMask = feasibility.cellMasks.get(lesson.targetCell)!
  const feasibleDigits = sudokuDigits(targetMask)
  expect(feasibleDigits).toHaveLength(1)
  expect(beginnerAnswer(lesson)).toBe(feasibleDigits[0])
  expect(beginnerAcceptableAnswers(lesson)).toEqual([feasibleDigits[0]])

  // The feasible digit must be among the peer candidates
  expect(candidates).toContain(feasibleDigits[0]!)

  // At least one peer candidate must be eliminated by the cage constraints
  // (otherwise the deduction is just a naked single, not cage-specific)
  const eliminated = candidates.filter(d => !feasibleDigits.includes(d))
  expect(eliminated.length).toBeGreaterThan(0)

  // The partner cell must also have exactly one feasible digit (the complement)
  const partner = cage.cells.find(c => c !== lesson.targetCell)!
  const partnerMask = feasibility.cellMasks.get(partner)!
  const partnerDigits = sudokuDigits(partnerMask)
  expect(partnerDigits).toHaveLength(1)
  expect(feasibleDigits[0]! + partnerDigits[0]!).toBe(cage.sum)
})

it('synthetic repeated-pair regression: needed===digit is rejected by feasibility enumeration', () => {
  // Construct a synthetic 2-cell cage where the target cell's peer candidates
  // include a digit D, and cage.sum - D === D (i.e., the partner would need
  // the same digit, violating cage no-repeat). The feasibility enumeration
  // must reject D because occupied bits prevent reusing the same digit.
  //
  // Cage: cells [0, 1], sum = 8. Target cell 0.
  // If cell 0 = 4, partner cell 1 would need 8 - 4 = 4. Same digit — invalid.
  // So 4 must NOT be in cell 0's feasible mask even if peers allow it.
  const syntheticCage = { sum: 8, cells: [0, 1] }
  // Empty board (no givens) — peers don't eliminate anything
  const emptyCells = Array(81).fill(0)
  const feasibility = killerCageFeasibility(syntheticCage, emptyCells)
  const targetDigits = sudokuDigits(feasibility.cellMasks.get(0)!)
  // 4 should NOT be feasible for cell 0 because partner would also need 4
  expect(targetDigits).not.toContain(4)
  // Valid pairs for sum=8 with distinct digits: {1,7},{2,6},{3,5}
  // So cell 0 can be 1,2,3,5,6,7 (not 4, not 8 since partner would be 0)
  expect(targetDigits.sort()).toEqual([1, 2, 3, 5, 6, 7])
})

it('synthetic shape invariant: single-feasible requires exactly two empty cells and last-digit exactly one', () => {
  for (const lesson of KILLER_SINGLE_FEASIBLE_LESSONS) {
    expect(beginnerShapeInvariant(lesson)).toBe(true)
    const cage = beginnerCage(lesson)
    expect(cage.cells.length).toBe(2)
  }
  for (const lesson of KILLER_LAST_DIGIT_LESSONS) {
    expect(beginnerShapeInvariant(lesson)).toBe(true)
    const cage = beginnerCage(lesson)
    const empty = cage.cells.filter(c => lesson.board.givens[c] === 0)
    expect(empty.length).toBe(1)
  }

  // A single-feasible lesson with a filled partner (only one empty cell) is rejected.
  const base = KILLER_SINGLE_FEASIBLE_LESSONS[0]!
  const partner = beginnerCage(base).cells.find(c => c !== base.targetCell)!
  const filledGivens = [...base.board.givens]
  filledGivens[partner] = SOLUTION[partner]!
  const filledLesson = { ...base, id: 'synthetic-filled', board: { ...base.board, givens: filledGivens } }
  expect(beginnerShapeInvariant(filledLesson)).toBe(false)
  expect(() => beginnerAnswer(filledLesson)).toThrow(/shape/)

  // A single-feasible lesson whose cage has three cells is rejected even if the
  // feasibility mask happened to narrow the target to one digit.
  const threeCellBoard = {
    ...base.board,
    cages: base.board.cages.map((cage, index) => index === 0 ? { sum: cage.sum, cells: [...cage.cells, 0] } : cage),
  }
  const threeCellLesson = { ...base, id: 'synthetic-three-cell', board: threeCellBoard }
  expect(beginnerShapeInvariant(threeCellLesson)).toBe(false)
  expect(() => beginnerAnswer(threeCellLesson)).toThrow(/shape/)

  // A last-digit lesson whose target cell is already filled is rejected.
  const last = KILLER_LAST_DIGIT_LESSONS[0]!
  const filledTarget = [...last.board.givens]
  filledTarget[last.targetCell] = SOLUTION[last.targetCell]!
  const filledLast = { ...last, id: 'synthetic-last-filled', board: { ...last.board, givens: filledTarget } }
  expect(beginnerShapeInvariant(filledLast)).toBe(false)
  expect(() => beginnerAnswer(filledLast)).toThrow(/shape/)
})

it.each(KILLER_BEGINNER_LESSONS)('$id: support cells are visible givens that serve as public evidence', lesson => {
  const givens = lesson.board.givens
  expect(lesson.support.length).toBeGreaterThan(0)
  for (const cell of lesson.support) {
    expect(givens[cell]).not.toBe(0)
    expect(cell).not.toBe(lesson.targetCell)
  }
})

it.each(KILLER_BEGINNER_LESSONS)('$id: prompt, cue and explanation are non-empty and name the cage sum', lesson => {
  expect(lesson.prompt.length).toBeGreaterThan(10)
  expect(lesson.cue.length).toBeGreaterThan(10)
  expect(lesson.explanation.length).toBeGreaterThan(10)
  const cage = beginnerCage(lesson)
  expect(lesson.explanation).toContain(String(cage.sum))
})

it.each(KILLER_LAST_DIGIT_LESSONS)('$id: every narrated subtraction assertion matches the public givens', lesson => {
  const givens = lesson.board.givens
  const cage = beginnerCage(lesson)
  const target = lesson.targetCell
  const placedCells = cage.cells.filter(c => c !== target)
  expect(placedCells.every(c => givens[c] !== 0)).toBe(true)
  const placed = placedCells.map(c => givens[c]!)
  const placedSum = placed.reduce((a, b) => a + b, 0)
  const answer = cage.sum - placedSum

  expect(lesson.explanation).toContain(`holds ${placed.join(' + ')} = ${placedSum}`)
  expect(lesson.explanation).toContain(`${cage.sum} − ${placedSum} = ${answer}`)
  expect(lesson.explanation).toContain(String(cage.sum))
  expect(beginnerAnswer(lesson)).toBe(answer)
  // Support is exactly the placed cells whose digits the narration subtracts.
  expect([...lesson.support].sort((a, b) => a - b)).toEqual([...placedCells].sort((a, b) => a - b))
})

const SINGLE_FEASIBLE_NARRATION: Record<string, {
  targetScope: 'row' | 'row and box'
  targetSeen: number[]
  candidates: [number, number]
  rejected: number
  partnerUnit: 'row' | 'box'
  partnerSeen?: number[]
  answer: number
  complement: number
  support: 'targetRow+partnerBlocker' | 'targetRow+partnerRow'
}> = {
  'single-feasible-1': {
    targetScope: 'row and box', targetSeen: [7, 8, 9, 1, 2, 3, 6], candidates: [4, 5],
    rejected: 5, partnerUnit: 'row', answer: 4, complement: 8, support: 'targetRow+partnerBlocker',
  },
  'single-feasible-2': {
    targetScope: 'row', targetSeen: [8, 9, 1, 2, 3, 4, 5], candidates: [6, 7],
    rejected: 6, partnerUnit: 'box', answer: 7, complement: 2, support: 'targetRow+partnerBlocker',
  },
  'single-feasible-3': {
    targetScope: 'row', targetSeen: [7, 8, 9, 1, 2, 3, 4], candidates: [5, 6],
    rejected: 5, partnerUnit: 'row', partnerSeen: [2, 3, 4, 5, 6, 7, 8], answer: 6, complement: 1,
    support: 'targetRow+partnerRow',
  },
}

function narratedSeen(cell: number, scope: 'row' | 'row and box', givens: readonly number[]): number[] {
  if (scope === 'row') return visibleDigitsInUnit(cell, 'row', givens)
  return [...new Set([...visibleDigitsInUnit(cell, 'row', givens), ...visibleDigitsInUnit(cell, 'box', givens)])]
}

it.each(KILLER_SINGLE_FEASIBLE_LESSONS)('$id: every narrated peer, sum and elimination assertion matches the public givens', lesson => {
  const narration = SINGLE_FEASIBLE_NARRATION[lesson.id]
  expect(narration).toBeDefined()
  const { targetScope, targetSeen, candidates, rejected, partnerUnit, partnerSeen, answer, complement, support } = narration!
  const givens = lesson.board.givens
  const cage = beginnerCage(lesson)
  const target = lesson.targetCell
  const partner = cage.cells.find(c => c !== target)
  expect(partner).toBeDefined()
  expect(cage.cells).toHaveLength(2)
  expect(givens[target]).toBe(0)
  expect(givens[partner!]).toBe(0)

  // The narrated "sees ..." list matches the real visible givens.
  const seen = narratedSeen(target, targetScope, givens)
  expect(seen).toEqual(targetSeen)
  expect(lesson.explanation).toContain(`sees ${targetSeen.join(', ')} in its ${targetScope}`)
  if (partnerSeen) {
    expect(visibleDigitsInUnit(partner!, 'row', givens)).toEqual(partnerSeen)
    expect(lesson.explanation.toLowerCase()).toContain(`sees ${partnerSeen.join(', ')} in its row`)
  }

  // The narrated candidate pair comes from the public peer rule, and the
  // explanation states the cage total really published on the board.
  expect(peerCandidates(target, givens)).toEqual(candidates)
  expect(lesson.explanation).toContain(`${candidates[0]} or ${candidates[1]}`)
  expect(lesson.explanation).toContain(`The cage totals ${cage.sum}`)

  // The rejected candidate's complement (cage.sum - rejected) is really
  // blocked by a placed digit in the partner's narrated row or box.
  const needed = cage.sum - rejected
  if (partnerSeen) {
    expect(lesson.explanation).toContain(`${rejected} + ${needed} is impossible`)
    expect(peerCandidates(partner!, givens)).not.toContain(needed)
    expect(visibleDigitsInUnit(partner!, 'row', givens)).toContain(needed)
  } else {
    expect(lesson.explanation).toContain(`${rejected} would force ${needed} in the bottom cell`)
    expect(visibleDigitsInUnit(partner!, partnerUnit, givens)).toContain(needed)
  }

  // The accepted target/complement pair is the only feasible assignment.
  expect(lesson.explanation.toLowerCase()).toContain(`top cell must be ${answer} and the bottom cell ${complement}`)
  expect(beginnerAnswer(lesson)).toBe(answer)
  expect(lesson.explanation).toContain(`row ${Math.floor(target / 9) + 1}, column ${target % 9 + 1}`)
  const feasibility = killerCageFeasibility(cage, givens)
  expect(sudokuDigits(feasibility.cellMasks.get(target)!)).toEqual([answer])
  expect(sudokuDigits(feasibility.cellMasks.get(partner!)!)).toEqual([complement])

  // Support highlights are exactly the public evidence cells the narration uses.
  const expectedSupport = support === 'targetRow+partnerBlocker'
    ? [...new Set([
        ...visibleCellsInUnit(target, 'row', givens),
        ...(partnerUnit === 'row' ? rowCells(partner!) : boxCells(partner!)).filter(c => c !== partner && givens[c] === needed),
      ])]
    : [...new Set([...visibleCellsInUnit(target, 'row', givens), ...visibleCellsInUnit(partner!, 'row', givens)])]
  expect([...lesson.support].sort((a, b) => a - b)).toEqual(expectedSupport.sort((a, b) => a - b))
  for (const cell of lesson.support) expect(lesson.explanation).toContain(String(givens[cell]!))
})

it('practice cues are evidence-only and do not give away candidate pairs or answers', () => {
  const practice = [...KILLER_LAST_DIGIT_LESSONS.slice(1), ...KILLER_SINGLE_FEASIBLE_LESSONS.slice(1)]
  expect(practice).toHaveLength(4)
  for (const lesson of practice) {
    expect(lesson.cue).not.toMatch(/\d/)
    expect(lesson.cue.toLowerCase()).not.toContain('only')
    expect(lesson.cue.toLowerCase()).not.toContain('must')
    expect(lesson.cue.toLowerCase()).not.toContain('would')
    // Full reasoning remains available after the answer is checked or revealed.
    expect(lesson.explanation.length).toBeGreaterThan(lesson.cue.length)
  }
})

it('last-digit and single-feasible techniques are distinct from combination crossing', () => {
  // Combination crossing (KILLER_LESSONS) eliminates entire digit-set combinations.
  // Last-digit uses pure subtraction. Single-feasible narrows one cell to one digit.
  // Verify that for single-feasible lessons, the target cell has multiple peer
  // candidates but only one survives cage constraints — this is per-cell reasoning,
  // not combination-list crossing.
  for (const lesson of KILLER_SINGLE_FEASIBLE_LESSONS) {
    const givens = lesson.board.givens
    const candidates = peerCandidates(lesson.targetCell, givens)
    // Multiple candidates exist at the cell level
    expect(candidates.length).toBeGreaterThanOrEqual(2)
    // But only one is feasible when cage sum is considered
    expect(beginnerAcceptableAnswers(lesson)).toHaveLength(1)
  }
})
