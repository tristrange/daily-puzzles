import { expect, it } from 'vitest'
import {
  KILLER_LAST_DIGIT_LESSONS,
  KILLER_SINGLE_FEASIBLE_LESSONS,
  KILLER_BEGINNER_LESSONS,
  beginnerAnswer,
  beginnerAcceptableAnswers,
  beginnerCage,
} from './killerBeginnerLessons'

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

it('provides six distinct beginner exercises across two technique groups', () => {
  expect(KILLER_LAST_DIGIT_LESSONS).toHaveLength(3)
  expect(KILLER_SINGLE_FEASIBLE_LESSONS).toHaveLength(3)
  expect(KILLER_BEGINNER_LESSONS).toHaveLength(6)
  expect(new Set(KILLER_BEGINNER_LESSONS.map(l => l.id)).size).toBe(6)
  expect(new Set(KILLER_BEGINNER_LESSONS.map(l => l.technique))).toEqual(new Set(['last-digit', 'single-feasible']))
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

  // The cage must be short (2-3 cells) — a beginner-friendly size
  expect(cage.cells.length).toBeGreaterThanOrEqual(2)
  expect(cage.cells.length).toBeLessThanOrEqual(3)

  // The target cell must have multiple peer candidates (not a naked single)
  const candidates = peerCandidates(lesson.targetCell, givens)
  expect(candidates.length).toBeGreaterThanOrEqual(2)

  // Independently enumerate which digits are feasible for the target cell,
  // considering: peer constraints, cage no-repeat, and cage sum achievability.
  const feasible: number[] = []
  for (let digit = 1; digit <= 9; digit++) {
    // Peer check
    if (independentPeers(lesson.targetCell).some(p => givens[p] === digit)) continue
    // Cage no-repeat check
    if (cage.cells.some(c => c !== lesson.targetCell && givens[c] === digit)) continue
    // Cage sum check: can the remaining cells achieve cage.sum - digit?
    const others = cage.cells.filter(c => c !== lesson.targetCell)
    const othersFilled = others.filter(c => givens[c] !== 0)
    const othersEmpty = others.filter(c => givens[c] === 0)
    const filledSum = othersFilled.reduce((s, c) => s + givens[c]!, 0)
    const needed = cage.sum - digit - filledSum
    if (othersEmpty.length === 0) {
      if (needed !== 0) continue
    } else if (othersEmpty.length === 1) {
      const ec = othersEmpty[0]!
      if (needed < 1 || needed > 9) continue
      if (independentPeers(ec).some(p => givens[p] === needed)) continue
      if (othersFilled.some(c => givens[c] === needed)) continue
      if (needed === digit) continue // no-repeat within cage
    } else {
      // Multiple empty cells: check sum bounds
      const min = othersEmpty.length * (othersEmpty.length + 1) / 2
      const max = othersEmpty.length * (19 - othersEmpty.length) / 2
      if (needed < min || needed > max) continue
    }
    feasible.push(digit)
  }

  // Exactly one digit must be feasible
  expect(feasible).toHaveLength(1)
  expect(beginnerAnswer(lesson)).toBe(feasible[0])
  expect(beginnerAcceptableAnswers(lesson)).toEqual([feasible[0]])

  // The feasible digit must be among the peer candidates
  expect(candidates).toContain(feasible[0]!)

  // At least one peer candidate must be eliminated by the cage constraints
  // (otherwise the deduction is just a naked single, not cage-specific)
  const eliminated = candidates.filter(d => !feasible.includes(d))
  expect(eliminated.length).toBeGreaterThan(0)
})

it.each(KILLER_BEGINNER_LESSONS)('$id: support cells are visible givens that serve as public evidence', lesson => {
  const givens = lesson.board.givens
  expect(lesson.support.length).toBeGreaterThan(0)
  for (const cell of lesson.support) {
    expect(givens[cell]).not.toBe(0)
    expect(cell).not.toBe(lesson.targetCell)
  }
})

it.each(KILLER_BEGINNER_LESSONS)('$id: prompt, cue and explanation are non-empty and name the technique', lesson => {
  expect(lesson.prompt.length).toBeGreaterThan(10)
  expect(lesson.cue.length).toBeGreaterThan(10)
  expect(lesson.explanation.length).toBeGreaterThan(10)
  // The explanation must reference the cage sum
  const cage = beginnerCage(lesson)
  expect(lesson.explanation).toContain(String(cage.sum))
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
