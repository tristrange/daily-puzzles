import raw from '../data/killer-beginner-lessons.json'
import { killerCageFeasibility, parseKillerPreviews, type KillerSudokuBoard } from './killerSudoku'
import { sudokuCellName, sudokuDigits } from './sudoku'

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

/** Group 2: a two-cell cage where peer constraints leave only one feasible digit for a cell. */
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
    cue: 'Check which digits are missing from the top cell’s row. Then look at what the bottom cell’s box already contains.',
    explanation: 'The top cell (row 3, column 1) sees 8, 9, 1, 2, 3, 4, 5 in its row, leaving 6 or 7. The cage totals 9, so 6 would force 3 in the bottom cell. The bottom cell’s box already contains 3, so 6 is impossible. The top cell must be 7 and the bottom cell 2.',
    support: [19, 20, 21, 22, 23, 24, 25, 28],
  },
  {
    id: 'single-feasible-3', board: b6, cageIndex: 0, targetCell: 26, technique: 'single-feasible',
    prompt: 'The shaded two-cell cage totals 7. Use row clues on both cells and the cage sum to find the only digit that fits the top cell.',
    cue: 'Look at which digits are missing from each cell’s row. Then check which pairs can share the cage total.',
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
 * information via the shared cage feasibility enumeration: the cage's
 * published total, the placed digits, and the row/column/box peer rule.
 * The hidden solution is never consulted.
 *
 * For last-digit lessons the cage has exactly one empty cell, so the
 * feasibility enumeration yields exactly one combination and one digit.
 * For single-feasible lessons the cage has exactly two empty cells and
 * the target cell's feasible mask has exactly one bit set.
 */
export function beginnerAnswer(lesson: KillerBeginnerLesson): number {
  if (!beginnerShapeInvariant(lesson)) throw Error(`Invalid beginner lesson shape for ${lesson.id}`)
  const cage = beginnerCage(lesson)
  const feasibility = killerCageFeasibility(cage, lesson.board.givens)
  const mask = feasibility.cellMasks.get(lesson.targetCell)
  if (mask === undefined) throw Error('Target cell is not an open cell in the cage')
  const digits = sudokuDigits(mask)
  if (digits.length !== 1) {
    throw Error(`Expected exactly one feasible digit for target cell, got ${digits.length}: ${digits.join(', ')}`)
  }
  return digits[0]!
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

/**
 * Shape invariant: single-feasible lessons must use a two-cell cage with
 * both cells empty, so the deduction is exactly "one of two cells has only
 * one feasible digit". Last-digit lessons must have exactly one empty cell.
 */
export function beginnerShapeInvariant(lesson: KillerBeginnerLesson): boolean {
  const cage = beginnerCage(lesson)
  const givens = lesson.board.givens
  const empty = cage.cells.filter(cell => givens[cell] === 0)
  if (lesson.technique === 'last-digit') return empty.length === 1 && empty[0] === lesson.targetCell
  return cage.cells.length === 2 && empty.length === 2 && cage.cells.includes(lesson.targetCell)
}
