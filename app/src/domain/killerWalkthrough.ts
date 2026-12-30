/**
 * The Killer Sudoku first-run walkthrough: a dedicated certified 9×9 practice
 * board with dashed cages, and a short sequence of logically forced cage
 * deductions, verified against the same public-clue hint engine the live game
 * uses (`findKillerSudokuHint` in `killerSudokuHints.ts`).
 *
 * The fixture shares its solution grid with the Sudoku walkthrough fixture but
 * has its own cage partition and givens — it is not a daily or preview board
 * and is never parsed, persisted or fetched. Every placement shown is proven
 * by `findKillerSudokuHint` from the public cage totals and givens alone (see
 * `killerWalkthrough.test.ts`), never revealed from the solution. The final
 * position passes `isKillerSolved`, and `solveKillerSudoku` confirms the
 * fixture has exactly one solution.
 *
 * Every prose claim about cage totals, candidate sets and blocking evidence is
 * verified by independent tests that compute the exact visible board state at
 * each step — not merely that the engine eventually solves the board.
 *
 * The hint chain the engine produces from the givens (78 placements) groups
 * into the seven steps below:
 *
 * 1. Meet the board — cages, totals, the no-repeat rule, how to enter digits.
 * 2. One-cell cages: R1C5 = 7, R1C9 = 5, R2C5 = 9 — a cage with one cell must
 *    hold its total. Keypad rehearsal on R1C5.
 * 3. Cage combinations: the two-cell cage totalling 17 can only be {8, 9} —
 *    the only pair of distinct digits that sums to 17. R1C6 = 8 because
 *    R2C5 = 9 sits in the same box, eliminating 9 as a candidate.
 *    Keypad rehearsal.
 * 4. Remaining sum: with 8 placed, the 17-cage's last cell must be 17 − 8 = 9.
 *    After R1C7 = 9 is placed (the rehearsal), row 1 holds {5,7,8,9}
 *    (R1C5 = 7, R1C6 = 8, R1C7 = 9, R1C9 = 5), so the only distinct
 *    pair summing to 10 with both digits still available in row 1 is {4, 6};
 *    R1C3 cannot be 4 because column 3 holds R8C3 = 4 (given), so R1C2 = 4
 *    and R1C3 = 6. A one-cell cage (R2C7 = 2) fills alongside.
 *    Keypad rehearsal on R1C7.
 * 5. No repeats in a cage: the two-cell cage totalling 3 (R1C4, R2C4) can only
 *    hold {1, 2} — the only pair of digits summing to 3. R2C4 cannot be 2
 *    because R2C7 = 2 is in the same row, so R2C4 = 1 and R1C4 = 2.
 *    A one-cell cage (R3C2 = 3) fills alongside. Keypad rehearsal on R1C4.
 * 6. Cage cascades — larger cages narrow as digits are placed; each placement
 *    eliminates candidates from its cage-mates, row, column and box.
 * 7. Cascade to solved — the remaining placements fall into place. Every row,
 *    column, box and cage is satisfied.
 *
 * Cage layout (row-major cell indices; each cage listed as sum: cells):
 *
 *   20: 0,9,18,27    10: 1,2         7: 4          17: 5,6        5: 8
 *   13: 10,11        3: 3,12         9: 13         23: 14,23,32,41
 *   2: 15            3: 19           5: 22         1: 24
 *   35: 7,16,17,25,26,34,35          7: 33         4: 36         8: 38
 *   35: 20,21,30,31,39,47,48         3: 40,49      1: 43         15: 44,53
 *   2: 45            26: 28,29,37,46,55,56         6: 50
 *   11: 42,51        13: 58,59       4: 60
 *   39: 52,61,62,69,70,71,79,80      32: 57,66,67,68,75,76,77
 *   40: 54,63,64,65,72,73,74         6: 78
 *
 * Givens: R3C8 = 7 (cell 25), R7C6 = 5 (cell 59), R8C3 = 4 (cell 65).
 */

import type { KillerSudokuBoard, KillerCage } from './killerSudoku'

export const KILLER_WALKTHROUGH_CAGES: readonly KillerCage[] = [
  { cells: [0, 9, 18, 27], sum: 20 },
  { cells: [1, 2], sum: 10 },
  { cells: [4], sum: 7 },
  { cells: [5, 6], sum: 17 },
  { cells: [8], sum: 5 },
  { cells: [10, 11], sum: 13 },
  { cells: [3, 12], sum: 3 },
  { cells: [13], sum: 9 },
  { cells: [14, 23, 32, 41], sum: 23 },
  { cells: [15], sum: 2 },
  { cells: [19], sum: 3 },
  { cells: [22], sum: 5 },
  { cells: [24], sum: 1 },
  { cells: [7, 16, 17, 25, 26, 34, 35], sum: 35 },
  { cells: [33], sum: 7 },
  { cells: [36], sum: 4 },
  { cells: [38], sum: 8 },
  { cells: [20, 21, 30, 31, 39, 47, 48], sum: 35 },
  { cells: [40, 49], sum: 3 },
  { cells: [43], sum: 1 },
  { cells: [44, 53], sum: 15 },
  { cells: [45], sum: 2 },
  { cells: [28, 29, 37, 46, 55, 56], sum: 26 },
  { cells: [50], sum: 6 },
  { cells: [42, 51], sum: 11 },
  { cells: [58, 59], sum: 13 },
  { cells: [60], sum: 4 },
  { cells: [52, 61, 62, 69, 70, 71, 79, 80], sum: 39 },
  { cells: [57, 66, 67, 68, 75, 76, 77], sum: 32 },
  { cells: [54, 63, 64, 65, 72, 73, 74], sum: 40 },
  { cells: [78], sum: 6 },
]

const KILLER_GIVENS = Array<number>(81).fill(0)
KILLER_GIVENS[25] = 7 // R3C8
KILLER_GIVENS[59] = 5 // R7C6
KILLER_GIVENS[65] = 4 // R8C3

export const KILLER_WALKTHROUGH_BOARD: KillerSudokuBoard = {
  id: 'killer-walkthrough-practice',
  level: 'easy',
  givens: KILLER_GIVENS,
  cages: KILLER_WALKTHROUGH_CAGES,
}

/** One rehearsal: a move the learner performs on the practice board. */
export type KillerWalkthroughRehearsal = {
  /** The cell to select. */
  readonly cell: number
  /** The digit to enter (1–9). */
  readonly digit: number
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal completes. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type KillerWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All placed digits visible from this step on (cumulative, row-major; 0 = empty). */
  readonly cells: readonly number[]
  /** Cells the deduction acts on (newly placed digits). */
  readonly highlightCells?: readonly number[]
  /** Cells providing the evidence for the deduction (cage-mates, placed peers). */
  readonly supportCells?: readonly number[]
  /** Optional rehearsal: one isolated move the learner performs. */
  readonly rehearse?: KillerWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const G = KILLER_WALKTHROUGH_BOARD.givens

/** Build a cumulative cells array from the givens plus the listed placements. */
function cellsWith(placements: readonly (readonly [number, number])[]): number[] {
  const cells = [...G]
  for (const [cell, digit] of placements) cells[cell] = digit
  return cells
}

// Cell indices: R{r}C{c} = (r-1)*9 + (c-1)
// Step 2 — one-cell cages:
const R1C5 = 4, R1C9 = 8, R2C5 = 13
// Step 3 — cage combinations (17-cage):
const R1C6 = 5
// Step 4 — remaining sum:
const R1C7 = 6, R1C2 = 1, R1C3 = 2, R2C7 = 15
// Step 5 — no repeats (3-cage) + one-cell:
const R1C4 = 3, R2C4 = 12, R3C2 = 19

// Steps 2–5 cumulative placements:
const THROUGH_STEP5: readonly (readonly [number, number])[] = [
  [R1C5, 7], [R1C9, 5], [R2C5, 9],
  [R1C6, 8],
  [R1C7, 9], [R1C2, 4], [R1C3, 6], [R2C7, 2],
  [R1C4, 2], [R2C4, 1], [R3C2, 3],
]

// Step 6 — cage cascades (hint chain 11–40):
const CASCADE_A: readonly (readonly [number, number])[] = [
  [0, 1],   // R1C1 = 1
  [14, 3],  // R2C6 = 3
  [23, 4],  // R3C6 = 4
  [22, 5],  // R3C5 = 5
  [24, 1],  // R3C7 = 1
  [7, 3],   // R1C8 = 3
  [34, 5],  // R4C8 = 5
  [35, 2],  // R4C9 = 2
  [33, 7],  // R4C7 = 7
  [32, 9],  // R4C6 = 9
  [41, 7],  // R5C6 = 7
  [36, 4],  // R5C1 = 4
  [38, 8],  // R5C3 = 8
  [10, 8],  // R2C2 = 8
  [9, 7],   // R2C1 = 7
  [18, 9],  // R3C1 = 9
  [27, 3],  // R4C1 = 3
  [11, 5],  // R2C3 = 5
  [26, 8],  // R3C9 = 8
  [20, 2],  // R3C3 = 2
  [21, 6],  // R3C4 = 6
  [43, 1],  // R5C8 = 1
  [40, 2],  // R5C5 = 2
  [49, 1],  // R6C5 = 1
  [47, 7],  // R6C3 = 7
  [45, 2],  // R6C1 = 2
  [28, 6],  // R4C2 = 6
  [29, 1],  // R4C3 = 1
  [55, 2],  // R7C2 = 2
  [56, 3],  // R7C3 = 3
]

// Step 7 — final cascade (hint chain 41–77):
const CASCADE_B: readonly (readonly [number, number])[] = [
  [50, 6],  // R6C6 = 6
  [44, 6],  // R5C9 = 6
  [16, 6],  // R2C8 = 6
  [17, 4],  // R2C9 = 4
  [53, 9],  // R6C9 = 9
  [37, 9],  // R5C2 = 9
  [46, 5],  // R6C2 = 5
  [39, 5],  // R5C4 = 5
  [48, 3],  // R6C4 = 3
  [42, 3],  // R5C7 = 3
  [51, 8],  // R6C7 = 8
  [58, 8],  // R7C5 = 8
  [30, 8],  // R4C4 = 8
  [31, 4],  // R4C5 = 4
  [60, 4],  // R7C7 = 4
  [52, 4],  // R6C8 = 4
  [61, 9],  // R7C8 = 9
  [69, 5],  // R8C7 = 5
  [57, 7],  // R7C4 = 7
  [62, 1],  // R7C9 = 1
  [66, 9],  // R8C4 = 9
  [75, 4],  // R9C4 = 4
  [54, 6],  // R7C1 = 6
  [63, 8],  // R8C1 = 8
  [70, 2],  // R8C8 = 2
  [79, 8],  // R9C8 = 8
  [68, 1],  // R8C6 = 1
  [77, 2],  // R9C6 = 2
  [64, 7],  // R8C2 = 7
  [71, 3],  // R8C9 = 3
  [80, 7],  // R9C9 = 7
  [67, 6],  // R8C5 = 6
  [76, 3],  // R9C5 = 3
  [72, 5],  // R9C1 = 5
  [73, 1],  // R9C2 = 1
  [74, 9],  // R9C3 = 9
  [78, 6],  // R9C7 = 6
]

/**
 * The walkthrough steps. Every prose claim about cage totals, candidate sets
 * and blocking evidence is verified by independent tests in
 * killerWalkthrough.test.ts that compute the exact visible board state.
 */
export const KILLER_WALKTHROUGH_STEPS: readonly KillerWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Killer Sudoku combines the usual Sudoku rules with cages. Fill the grid with digits 1–9, once in every row, column and 3×3 box. Each dashed cage also has a small total: the digits inside it must add up to that total, and a digit cannot repeat inside a cage — even across rows, columns or boxes. The bold digits are givens. On a real board, select a cell and tap a digit on the keypad; select a cell in a cage and expand its inspector to see the remaining sum and feasible digit sets.',
    cells: [...G],
    highlightCells: [25, 59, 65],
  },
  {
    id: 'one-cell-cage',
    title: 'A cage with one cell',
    body: 'The simplest cage has a single cell. Its total is the digit that cell must hold — there is nothing else to add. The highlighted cages each contain one cell: the cage totalling 7 must be 7, the cage totalling 5 must be 5, and the cage totalling 9 must be 9. On a real board, select the cell and tap the digit on the keypad.',
    cells: cellsWith([[R1C5, 7], [R1C9, 5], [R2C5, 9]]),
    highlightCells: [R1C5, R1C9, R2C5],
    rehearse: {
      cell: R1C5,
      digit: 7,
      hiddenCells: [R1C5, R1C9, R2C5],
      prompt: 'Try it: select the highlighted single-cell cage and tap 7 on the keypad — its total is 7, so the cell must be 7.',
      success: 'A one-cell cage is the simplest Killer deduction: the cage total is the digit. The same logic fills every single-cell cage on the board.',
    },
  },
  {
    id: 'cage-combinations',
    title: 'Two cells, one combination',
    body: 'A cage with two cells totalling 17 can only hold 8 and 9 — no other pair of distinct digits adds to 17. These are the cage\u2019s combinations, and the inspector\u2019s Full sets lists every possible set for the selected cage. The highlighted cage (row 1, columns 6–7) must hold {8, 9}. R1C6 cannot be 9: R2C5 = 9 sits in the same box. So R1C6 = 8, leaving 9 for R1C7. On a real board, select a cell in the highlighted cage and expand its inspector to see the possible sets.',
    cells: cellsWith([[R1C5, 7], [R1C9, 5], [R2C5, 9], [R1C6, 8]]),
    // R2C5=9 (13) blocks R1C6 from being 9 (same box). R1C5=7 (4) and R1C9=5 (8)
    // are row-mates that eliminate 7 and 5 from R1C6.
    supportCells: [4, 8, 13],
    highlightCells: [R1C6],
    rehearse: {
      cell: R1C6,
      digit: 8,
      hiddenCells: [R1C6],
      prompt: 'Try it: select the highlighted cell in the 17-cage and tap 8. The cage can only hold {8, 9}, and this cell\u2019s box already has a 9.',
      success: 'Cage combinations narrow what a cage can hold. Two cells totalling 17 can only be 8 + 9 — and the Sudoku rules decide which cell takes which digit.',
    },
  },
  {
    id: 'remaining-sum',
    title: 'The remaining sum',
    body: 'With 8 placed in the 17-cage, its last cell must be 17 − 8 = 9. This is the remaining-sum deduction: subtract the placed digits from the cage total, and the last empty cell takes the difference. Try placing 9 at R1C7 using the keypad. After you place it, row 1 holds 7, 8, 9 and 5 (R1C5, R1C6, R1C7, R1C9), which resolves the 10-cage (R1C2, R1C3): the only distinct pair summing to 10 with both digits still available in row 1 is {4, 6}. R1C3 cannot be 4 — R8C3 = 4 is in its column — so R1C2 = 4 and R1C3 = 6. A one-cell cage totalling 2 also fills (R2C7 = 2).',
    cells: cellsWith([
      [R1C5, 7], [R1C9, 5], [R2C5, 9],
      [R1C6, 8],
      [R1C7, 9], [R1C2, 4], [R1C3, 6], [R2C7, 2],
    ]),
    // R1C6=8 (5) is the placed digit for the 17-cage remaining sum.
    // R8C3=4 (65, given) blocks R1C3 from being 4 in the 10-cage (same column).
    // R1C5=7 (4) and R1C9=5 (8) are row-1 digits that, with R1C6=8 and the
    // R1C7=9 placed earlier in this step, eliminate {5,7,8,9} from row 1.
    supportCells: [4, 5, 8, 65],
    highlightCells: [R1C7, R1C2, R1C3, R2C7],
    rehearse: {
      cell: R1C7,
      digit: 9,
      hiddenCells: [R1C7, R1C2, R1C3, R2C7],
      prompt: 'Try it: select the last empty cell of the 17-cage and tap 9 — the cage total is 17 and 8 is already placed, so 17 − 8 = 9.',
      success: 'The remaining sum fills the last cell of a cage: total minus placed digits. After placing 9, row 1 holds {5,7,8,9}, which resolves the 10-cage as {4,6} — each placement gives more evidence for the next.',
    },
  },
  {
    id: 'no-repeats',
    title: 'No repeats in a cage',
    body: 'A digit cannot repeat inside a cage, even when the cells are in different rows, columns or boxes. The highlighted two-cell cage (R1C4, R2C4) totals 3. The only pair of digits summing to 3 is {1, 2}. R2C4 cannot be 2 — R2C7 = 2 is in the same row — so R2C4 = 1 and R1C4 = 3 − 1 = 2. (For larger totals the no-repeat rule bites directly: a two-cell cage totalling 4 could be {1, 3} or {2, 2}, but {2, 2} repeats a digit and is forbidden.) A one-cell cage totalling 3 fills alongside (R3C2 = 3).',
    cells: cellsWith(THROUGH_STEP5),
    // R2C7=2 (15) blocks R2C4 from being 2 (same row), forcing R2C4=1 and
    // R1C4=2 by the remaining sum. R1C4's row-mates (cells 1,2,4,5,6,8) hold
    // {4,5,6,7,8,9}, leaving {1,2,3} as its visible candidates; the cage
    // total of 3 narrows that to {1,2}.
    supportCells: [15],
    highlightCells: [R1C4, R2C4, R3C2],
    rehearse: {
      cell: R1C4,
      digit: 2,
      hiddenCells: [R1C4, R2C4, R3C2],
      prompt: 'Try it: select the highlighted cell in the 3-cage and tap 2. The cage can only hold {1, 2}, and R2C4 cannot be 2 because R2C7 = 2 is in the same row.',
      success: 'The no-repeat rule and the cage total work together: a two-cell cage totalling 3 can only be {1, 2}, and the Sudoku rules decide which cell takes which digit. Here R2C7 = 2 in the same row forces R2C4 = 1, leaving 2 for R1C4.',
    },
  },
  {
    id: 'cage-cascades',
    title: 'Cages cascade',
    body: 'Every placement narrows its cage, row, column and box. Larger cages lose combinations as digits are placed, and remaining sums fill their last cells. One-cell cages scattered across the board fill immediately. The highlighted cells show this cascade in action — each digit was forced by the cage totals, the no-repeat rule and the digits already placed. On a real board, the cage inspector shows a selected cage\u2019s feasible combinations, and Full sets lets you cross out sets you have ruled out.',
    cells: cellsWith([...THROUGH_STEP5, ...CASCADE_A]),
    highlightCells: CASCADE_A.map(([cell]) => cell),
  },
  {
    id: 'cascade-to-solved',
    title: 'Cascade to solved',
    body: 'The same deductions keep firing: one-cell cages fill, remaining sums close out cages, and combinations narrow as digits are placed. Every row, column and box holds 1–9 exactly once, and every cage totals its sum with no repeated digit. On a real board, Hint explains a cage deduction with the target and supporting cells highlighted, and Check compares your entries with the verified unique solution. The Learn page has exercises on cage combinations and the 45 rule for deeper techniques.',
    cells: cellsWith([...THROUGH_STEP5, ...CASCADE_A, ...CASCADE_B]),
    highlightCells: CASCADE_B.map(([cell]) => cell),
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const KILLER_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Select and enter', description: 'Tap a cell to select it, then tap a digit on the keypad or press 1–9. Entering a digit clears it from the notes of cells sharing a row, column, box or cage.' },
  { name: 'Notes', description: 'Toggle Notes (button or N), then tap digits to add or remove pencil marks. Cage totals also eliminate candidates from cage-mates.' },
  { name: 'Cage inspector', description: 'Select a cell in one cage to see its remaining sum, empty cells and feasible combinations — read-only, never spent as a hint. Expand Full sets to see every set for the original cage total and cross out ruled-out sets. Those marks save with the puzzle and never affect hints or automatic candidates.' },
  { name: 'Hint', description: 'Explains a cage or Sudoku deduction from the public clues, with the target and supporting cells highlighted.' },
  { name: 'Check', description: 'Reports whether your entered numbers are correct so far, without checking notes or counting as a hint.' },
]
