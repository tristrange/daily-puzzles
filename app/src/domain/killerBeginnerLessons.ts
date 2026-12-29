import raw from '../data/killer-beginner-lessons.json'
import { parseKillerPreviews, type KillerSudokuBoard } from './killerSudoku'
import { SUDOKU_PEERS, sudokuCellName } from './sudoku'

const boards = parseKillerPreviews(raw, true)

export type BeginnerTechnique = 'last-digit' | 'single-feasible'

export type KillerBeginnerLesson = {
  readonly id: string
  readonly board: KillerSudokuBoard
  readonly cageIndex: number
  readonly targetCell: number
  readonly technique: BeginnerTechnique
  readonly prompt: string
  readonly cue: string
  readonly explanation: string
  /** Cells highlighted as public evidence for the deduction. */
  readonly support: readonly number[]
}

const [b1, b2, b3, b4, b5, b6] = boards
if (!b1 || !b2 || !b3 || !b4 || !b5 || !b6) throw Error('Expected six beginner boards')

/** Group 1: the last empty cell in a cage is cage.sum minus the placed digits. */
export const KILLER_LAST_DIGIT_LESSONS: readonly KillerBeginnerLesson[] = [
  {
    id: 'cage-last-digit-1', board: b1, cageIndex: 0, targetCell: 37, technique: 'last-digit',
    prompt: 'The shaded cage has one empty cell. Subtract the placed digits from the cage total to find the missing digit.',
    cue: 'The cage total is 13. The placed digits are 3 and 4. What is left for the empty cell?',
    explanation: 'The cage totals 13 and already holds 3 + 4 = 7. The last cell must be 13 − 7 = 6. No row, column or box clue is needed — the cage sum alone determines it.',
    support: [28, 29],
  },
  {
    id: 'cage-last-digit-2', board: b2, cageIndex: 0, targetCell: 41, technique: 'last-digit',
    prompt: 'Find the shaded cage with exactly one empty cell, then subtract its placed digits from the cage total.',
    cue: 'Look for a cage where every cell but one already holds a digit.',
    explanation: 'The shaded cage totals 14 and holds 9 + 4 = 13. The empty cell must be 14 − 13 = 1. The cage sum gives the answer directly.',
    support: [40, 50],
  },
  {
    id: 'cage-last-digit-3', board: b3, cageIndex: 0, targetCell: 12, technique: 'last-digit',
    prompt: 'Find the shaded cage with one empty cell and compute the missing digit from the cage total.',
    cue: 'Add the digits already placed in the cage, then subtract from the cage total.',
    explanation: 'The cage totals 19 and holds 4 + 8 = 12. The empty cell must be 19 − 12 = 7. Subtraction from the cage total is all that is needed.',
    support: [3, 13],
  },
]

/** Group 2: a short cage where peer constraints leave only one feasible digit for a cell. */
export const KILLER_SINGLE_FEASIBLE_LESSONS: readonly KillerBeginnerLesson[] = [
  {
    id: 'single-feasible-1', board: b4, cageIndex: 0, targetCell: 24, technique: 'single-feasible',
    prompt: 'The shaded two-cell cage totals 12. Row and box clues narrow the top cell to two digits. Use the cage sum and the bottom cell’s row to find the only digit that fits.',
    cue: 'The top cell can only be 4 or 5 from its row and box. If it were 5, the bottom cell would need 7 — but row 4 already has a 7.',
    explanation: 'The top cell (row 3, column 7) sees 7, 8, 9, 1, 2, 3, 6 in its row and box, leaving only 4 or 5. The cage totals 12, so 5 would force 7 in the bottom cell. Row 4 already contains 7, so the bottom cell cannot be 7. Therefore the top cell must be 4 and the bottom cell 8.',
    support: [18, 19, 20, 21, 22, 23, 26, 32],
  },
  {
    id: 'single-feasible-2', board: b5, cageIndex: 0, targetCell: 18, technique: 'single-feasible',
    prompt: 'The shaded two-cell cage totals 9. Narrow the top cell with its row and box, then use the cage sum and the bottom cell’s box to find the only feasible digit.',
    cue: 'The top cell can only be 6 or 7. If it were 6, the bottom cell would need 3 — but its box already has a 3.',
    explanation: 'The top cell (row 3, column 1) sees 8, 9, 1, 2, 3, 4, 5 in its row, leaving 6 or 7. The cage totals 9, so 6 would force 3 in the bottom cell. The bottom cell’s box already contains 3, so 6 is impossible. The top cell must be 7 and the bottom cell 2.',
    support: [19, 20, 21, 22, 23, 24, 25, 28],
  },
  {
    id: 'single-feasible-3', board: b6, cageIndex: 0, targetCell: 26, technique: 'single-feasible',
    prompt: 'The shaded two-cell cage totals 7. Use row clues on both cells and the cage sum to find the only digit that fits the top cell.',
    cue: 'The top cell can only be 5 or 6. The bottom cell can only be 1 or 9. Which pair sums to 7?',
    explanation: 'The top cell (row 3, column 9) sees 7, 8, 9, 1, 2, 3, 4 in its row, leaving 5 or 6. The bottom cell (row 4, column 9) sees 2, 3, 4, 5, 6, 7, 8 in its row, leaving 1 or 9. The cage totals 7: 5 + 2 is impossible (2 is not available for the bottom cell), so the top cell must be 6 and the bottom cell 1.',
    support: [18, 19, 20, 21, 22, 23, 24, 27, 28, 29, 30, 31, 32, 33],
  },
]

export const KILLER_BEGINNER_LESSONS: readonly KillerBeginnerLesson[] = [
  ...KILLER_LAST_DIGIT_LESSONS,
  ...KILLER_SINGLE_FEASIBLE_LESSONS,
]

/** The cage for a beginner lesson. */
export function beginnerCage(lesson: KillerBeginnerLesson) {
  const cage = lesson.board.cages[lesson.cageIndex]
  if (!cage) throw Error('Invalid beginner lesson cage')
  return cage
}

/**
 * The digit that belongs in the target cell, derived only from visible
 * information: the cage's published total, the placed digits, and the
 * shared row/column/box peer rule. The hidden solution is never consulted.
 */
export function beginnerAnswer(lesson: KillerBeginnerLesson): number {
  const cage = beginnerCage(lesson)
  const cells = lesson.board.givens
  if (lesson.technique === 'last-digit') {
    const placed = cage.cells.filter(cell => cell !== lesson.targetCell && cells[cell] !== 0)
    const placedSum = placed.reduce((sum, cell) => sum + cells[cell]!, 0)
    return cage.sum - placedSum
  }
  // single-feasible: enumerate digits that satisfy peer constraints and cage sum
  const feasible: number[] = []
  for (let digit = 1; digit <= 9; digit++) {
    // Check peer constraints for the target cell
    let peerOk = true
    for (const peer of SUDOKU_PEERS[lesson.targetCell]!) {
      if (cells[peer] === digit) { peerOk = false; break }
    }
    if (!peerOk) continue
    // Check cage no-repeat
    if (cage.cells.some(cell => cell !== lesson.targetCell && cells[cell] === digit)) continue
    // Check cage sum: the remaining cells must be able to sum to cage.sum - digit
    const otherCells = cage.cells.filter(cell => cell !== lesson.targetCell)
    const otherFilled = otherCells.filter(cell => cells[cell] !== 0)
    const otherEmpty = otherCells.filter(cell => cells[cell] === 0)
    const filledSum = otherFilled.reduce((sum, cell) => sum + cells[cell]!, 0)
    const needed = cage.sum - digit - filledSum
    if (otherEmpty.length === 0) {
      if (needed !== 0) continue
    } else if (otherEmpty.length === 1) {
      const emptyCell = otherEmpty[0]!
      // The other empty cell must be able to take the needed digit
      let emptyOk = needed >= 1 && needed <= 9
      if (emptyOk) {
        for (const peer of SUDOKU_PEERS[emptyCell]!) {
          if (cells[peer] === needed) { emptyOk = false; break }
        }
      }
      if (emptyOk && cage.cells.some(cell => cell !== lesson.targetCell && cell !== emptyCell && cells[cell] === needed)) emptyOk = false
      if (!emptyOk) continue
    } else {
      // More than one other empty cell: check if needed sum is achievable
      // For beginner lessons this case doesn't occur (cages are 2-3 cells)
      const minSum = otherEmpty.length * (otherEmpty.length + 1) / 2
      const maxSum = otherEmpty.length * (19 - otherEmpty.length) / 2
      if (needed < minSum || needed > maxSum) continue
    }
    feasible.push(digit)
  }
  if (feasible.length !== 1) throw Error(`Expected exactly one feasible digit, got ${feasible.length}`)
  return feasible[0]!
}

/**
 * All acceptable digits for the target cell. For these beginner exercises
 * there is exactly one, derived from public information alone.
 */
export function beginnerAcceptableAnswers(lesson: KillerBeginnerLesson): readonly number[] {
  return [beginnerAnswer(lesson)]
}

/** Public evidence cells for the clue: placed digits in the cage and relevant peers. */
export function beginnerClueSupport(lesson: KillerBeginnerLesson): readonly number[] {
  return lesson.support
}

/** A human-readable name for the target cell. */
export function beginnerTargetName(lesson: KillerBeginnerLesson): string {
  return sudokuCellName(lesson.targetCell)
}
