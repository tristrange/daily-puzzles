import { SUDOKU_PEERS, type SudokuBoard, type SudokuGame } from './sudoku'
import { isKillerSudokuBoard, killerCombinations, type KillerCage } from './killerSudoku'

/**
 * Candidate filling from public information only.
 *
 * Every elimination derives from the board's published givens and cage totals
 * plus the player's own placed digits — never the hidden solution. The basic
 * constraint is the shared row/column/box peer rule; Killer boards add the
 * cage rules the existing code already supports: no repeated digit in a cage
 * and the published combination lists (`killerCombinations`) filtered by the
 * digits already placed in the cage.
 *
 * Bounded limitation, deliberately: cage feasibility is evaluated per cage
 * against placed digits only. Constraints are not propagated between cages or
 * through empty cells (no hidden singles, no nested inference), so the filled
 * notes can be wider than a full solver's candidates. When a cage's placed
 * digits are already contradictory (a repeat, or no published combination
 * contains them), the cage contributes only the always-safe no-repeat rule
 * rather than eliminating everything — a contradiction never produces
 * "deductions".
 */

/** Digits still possible in `cell` from placed peers in its row, column and box. */
export function sudokuPeerMask(cells: readonly number[], cell: number): number {
  let mask = 511
  for (const peer of SUDOKU_PEERS[cell]!) {
    const value = cells[peer]!
    if (value) mask &= ~(1 << (value - 1))
  }
  return mask
}

/**
 * Digits still possible in the empty cells of `cage`, from the cage's own
 * placed digits and published total. Always excludes repeated digits; when
 * the placed digits are consistent, also excludes digits no feasible
 * combination can supply. A contradictory cage falls back to the no-repeat
 * rule alone.
 */
export function killerCageMask(cage: KillerCage, cells: readonly number[]): number {
  const placed = cage.cells.map(cell => cells[cell]!).filter(value => value !== 0)
  let mask = 511
  for (const value of placed) mask &= ~(1 << (value - 1))
  if (new Set(placed).size !== placed.length) return mask
  const placedMask = placed.reduce((bits, value) => bits | (1 << (value - 1)), 0)
  const feasible = killerCombinations(cage).filter(combination => (combination & placedMask) === placedMask)
  if (feasible.length === 0) return mask
  let remaining = 0
  for (const combination of feasible) remaining |= combination & ~placedMask
  return remaining
}

/**
 * Notes for every empty, editable, still-unnoted cell, as one immutable game
 * snapshot. Cells that hold a value, a given or any existing note are left
 * exactly as they are, and a cell with no public candidates stays unnoted
 * rather than gaining an empty note set. Returns the same game object when
 * nothing changes, so callers can treat the result as a no-op without
 * recording history or writing progress.
 */
export function fillSudokuCandidates(board: SudokuBoard, game: SudokuGame): SudokuGame {
  const killer = isKillerSudokuBoard(board) ? board : null
  const cageIndex = new Map<number, number>()
  const cageMasks: number[] = []
  killer?.cages.forEach((cage, index) => {
    cageMasks[index] = killerCageMask(cage, game.cells)
    for (const cell of cage.cells) cageIndex.set(cell, index)
  })
  const notes = [...game.notes]
  let changed = false
  for (let cell = 0; cell < 81; cell++) {
    if (board.givens[cell] !== 0 || game.cells[cell] !== 0 || game.notes[cell] !== 0) continue
    let mask = sudokuPeerMask(game.cells, cell)
    const index = cageIndex.get(cell)
    if (index !== undefined) mask &= cageMasks[index]!
    if (mask === 0) continue
    notes[cell] = mask
    changed = true
  }
  return changed ? { ...game, notes } : game
}
