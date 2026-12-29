/**
 * The Sudoku first-run walkthrough: a dedicated certified 9×9 practice board
 * and a short sequence of logically forced deductions, verified against the
 * same public-clue deduction engine the live game uses for hints
 * (`deduceSudoku` in `sudokuHints.ts`).
 *
 * The fixture is a standard 9×9 board — production Sudoku only supports 9×9
 * (there is no mini variant), so the practice board uses the real size. It is
 * not a daily or preview board and is never parsed, persisted or fetched — it
 * lives entirely in this module. Every placement shown is proven by
 * `deduceSudoku` from the public givens alone (see `sudokuWalkthrough.test.ts`),
 * never revealed from the solution. The final position passes `isSudokuSolved`,
 * and `solveSudoku` confirms the fixture has exactly one solution.
 *
 * The deduction chain the engine produces from the givens (101 steps, of which
 * 45 are placements) groups into the seven steps below. The first ten
 * placements are naked singles — a cell whose row, column and box leave exactly
 * one digit — followed by hidden singles (a digit with only one possible
 * position in a unit), then a naked-single cascade to the finish.
 *
 * Board layout (row-major cell indices; givens shown, · = empty):
 *
 *   · 4 · 2 · · · 3 ·     Row 1
 *   7 · 5 · 9 3 · · ·     Row 2
 *   · · 2 · · 4 1 · 8     Row 3
 *   · 6 · · 4 · · · 2     Row 4
 *   4 9 · 5 · · · · 6     Row 5
 *   · · 7 3 · 6 · 4 ·     Row 6
 *   · 2 3 · · 5 4 · ·     Row 7
 *   8 · · 9 6 1 5 2 3     Row 8
 *   5 · · 4 · · · 8 ·     Row 9
 *
 * The teaching progression:
 *
 * 1. Meet the board — givens, rows, columns, boxes, how to select and enter.
 * 2. Naked single: R2C8 = 6 — the cell's row, column and box leave only one
 *    digit. Keypad rehearsal: select the cell, tap 6.
 * 3. Row 2 fills by elimination — R2C7 = 2, R2C9 = 4, R2C2 = 8, R2C4 = 1.
 * 4. Column 2 cascades — R3C2 = 3, R8C2 = 7, R8C3 = 4, R9C2 = 1, R6C2 = 5.
 * 5. Hidden single: R4C8 = 5 — row 4 needs a 5 and only one cell can hold it.
 *    Keypad rehearsal.
 * 6. Notes: pencil marks track candidates. Notes rehearsal on R1C1.
 * 7. Cascade to solved — the remaining placements fall into place.
 */

import type { SudokuBoard } from './sudoku'

export const SUDOKU_WALKTHROUGH_BOARD: SudokuBoard = {
  id: 'sudoku-walkthrough-practice',
  level: 'easy',
  givens: [
    0, 4, 0, 2, 0, 0, 0, 3, 0,
    7, 0, 5, 0, 9, 3, 0, 0, 0,
    0, 0, 2, 0, 0, 4, 1, 0, 8,
    0, 6, 0, 0, 4, 0, 0, 0, 2,
    4, 9, 0, 5, 0, 0, 0, 0, 6,
    0, 0, 7, 3, 0, 6, 0, 4, 0,
    0, 2, 3, 0, 0, 5, 4, 0, 0,
    8, 0, 0, 9, 6, 1, 5, 2, 3,
    5, 0, 0, 4, 0, 0, 0, 8, 0,
  ],
}

/** One rehearsal: a move the learner performs on the practice board. */
export type SudokuWalkthroughRehearsal = {
  /** The cell to select. */
  readonly cell: number
  /** The digit to enter (1–9). */
  readonly digit: number
  /** 'place' enters a digit; 'note' toggles a pencil mark (Notes mode). */
  readonly kind: 'place' | 'note'
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal completes. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type SudokuWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All placed digits visible from this step on (cumulative, row-major; 0 = empty). */
  readonly cells: readonly number[]
  /** Pencil-mark bitmasks visible from this step on (cumulative, row-major). */
  readonly notes: readonly number[]
  /** Cells the deduction acts on (newly placed digits or noted cells). */
  readonly highlightCells?: readonly number[]
  /** Cells providing the evidence for the deduction (placed peers, the unit). */
  readonly supportCells?: readonly number[]
  /** Optional rehearsal: one isolated move the learner performs. */
  readonly rehearse?: SudokuWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const G = SUDOKU_WALKTHROUGH_BOARD.givens
const Z = Array<number>(81).fill(0)

/** Build a cumulative cells array from the givens plus the listed placements. */
function cellsWith(placements: readonly (readonly [number, number])[]): number[] {
  const cells = [...G]
  for (const [cell, digit] of placements) cells[cell] = digit
  return cells
}

/** Build a notes array with the given cell→mask entries. */
function notesWith(entries: readonly (readonly [number, number])[]): number[] {
  const notes = [...Z]
  for (const [cell, mask] of entries) notes[cell] = mask
  return notes
}

// Cell indices: R{r}C{c} = (r-1)*9 + (c-1)
// Step 2–5 placements (the taught deductions):
const R2C8 = 16, R2C7 = 15, R2C9 = 17, R2C2 = 10, R2C4 = 12
const R3C2 = 19, R8C2 = 64, R8C3 = 65, R9C2 = 73, R6C2 = 46
const R4C8 = 34

// Steps 1–5 cumulative placements, reused by later steps:
const THROUGH_STEP5: readonly (readonly [number, number])[] = [
  [R2C8, 6], [R2C7, 2], [R2C9, 4], [R2C2, 8], [R2C4, 1],
  [R3C2, 3], [R8C2, 7], [R8C3, 4], [R9C2, 1], [R6C2, 5],
  [R4C8, 5],
]

// Remaining placements for the final cascade (chain order from deduceSudoku):
const CASCADE: readonly (readonly [number, number])[] = [
  [22, 5],  // R3C5 = 5 (hidden-single)
  [8, 5],   // R1C9 = 5 (hidden-single)
  [42, 3],  // R5C7 = 3 (hidden-single)
  [27, 3],  // R4C1 = 3 (hidden-single)
  [29, 1],  // R4C3 = 1 (hidden-single)
  [38, 8],  // R5C3 = 8 (naked-single)
  [45, 2],  // R6C1 = 2 (naked-single)
  [0, 1],   // R1C1 = 1 (hidden-single)
  [2, 6],   // R1C3 = 6 (hidden-single)
  [18, 9],  // R3C1 = 9 (naked-single)
  [25, 7],  // R3C8 = 7 (naked-single)
  [6, 9],   // R1C7 = 9 (naked-single)
  [21, 6],  // R3C4 = 6 (naked-single)
  [43, 1],  // R5C8 = 1 (naked-single)
  [51, 8],  // R6C7 = 8 (naked-single)
  [33, 7],  // R4C7 = 7 (naked-single)
  [30, 8],  // R4C4 = 8 (naked-single)
  [32, 9],  // R4C6 = 9 (naked-single)
  [49, 1],  // R6C5 = 1 (naked-single)
  [53, 9],  // R6C9 = 9 (naked-single)
  [54, 6],  // R7C1 = 6 (naked-single)
  [57, 7],  // R7C4 = 7 (naked-single)
  [58, 8],  // R7C5 = 8 (naked-single)
  [4, 7],   // R1C5 = 7 (naked-single)
  [5, 8],   // R1C6 = 8 (naked-single)
  [40, 2],  // R5C5 = 2 (naked-single)
  [41, 7],  // R5C6 = 7 (naked-single)
  [61, 9],  // R7C8 = 9 (naked-single)
  [62, 1],  // R7C9 = 1 (naked-single)
  [74, 9],  // R9C3 = 9 (naked-single)
  [76, 3],  // R9C5 = 3 (naked-single)
  [77, 2],  // R9C6 = 2 (naked-single)
  [78, 6],  // R9C7 = 6 (naked-single)
  [80, 7],  // R9C9 = 7 (naked-single)
]

/**
 * The walkthrough steps, mirroring the deduction chain `deduceSudoku` produces
 * from the givens (verified in sudokuWalkthrough.test.ts). Every placement is
 * proven by the engine from the cumulative state of the previous step.
 */
export const SUDOKU_WALKTHROUGH_STEPS: readonly SudokuWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Fill the 9×9 grid with digits 1–9, once in every row, every column and every 3×3 box. The bold digits are givens — they are fixed and cannot be changed. On a real board, tap a cell to select it, then tap a digit on the keypad (or press 1–9) to enter it. Arrows move around the board; N toggles Notes for pencil marks.',
    cells: [...G],
    notes: [...Z],
    highlightCells: [1, 9, 20, 40, 80],
  },
  {
    id: 'naked-single',
    title: 'One digit fits: naked single',
    body: 'Look at the highlighted cell (row 2, column 8). Its row already holds 7, 5, 9 and 3. Its column holds 3, 4, 2 and 8. Its box holds 5, 9, 3, 1 and 8. Cross out every digit that appears in the row, column or box — only 6 is left, so this cell must be 6. This is a naked single: one cell, one remaining candidate. On a real board, select the cell and tap the digit on the keypad.',
    cells: cellsWith([[R2C8, 6]]),
    notes: [...Z],
    supportCells: [7, 9, 11, 13, 14, 24, 26, 52, 70, 79],
    highlightCells: [R2C8],
    rehearse: {
      cell: R2C8,
      digit: 6,
      kind: 'place',
      hiddenCells: [R2C8],
      prompt: 'Try it: tap the highlighted cell to select it, then tap 6 on the keypad — the same entry a real board uses.',
      success: 'That is a naked single: every other digit already appears in this cell\u2019s row, column or box, so 6 is the only possibility. Entering a digit also clears it from the notes of cells that share a row, column or box.',
    },
  },
  {
    id: 'row-fills',
    title: 'A row fills by elimination',
    body: 'Each new placement gives more evidence. Row 2 now holds 7, 5, 9, 3 and 6 — four cells left. R2C7 sees 1, 4, 7 in its column and 5, 9, 3, 1, 8, 6 in its box, leaving only 2. R2C9 then has only 4. With those placed, R2C2 sees eight different digits across its row, column and box — only 8 remains — and R2C4 takes the last digit, 1. Row 2 is complete: 7, 8, 5, 1, 9, 3, 2, 6, 4.',
    cells: cellsWith([[R2C8, 6], [R2C7, 2], [R2C9, 4], [R2C2, 8], [R2C4, 1]]),
    notes: [...Z],
    supportCells: [9, 11, 13, 14, 16, 24, 26, 33, 42, 51, 60, 69, 78],
    highlightCells: [R2C7, R2C9, R2C2, R2C4],
  },
  {
    id: 'column-cascades',
    title: 'A column cascades',
    body: 'Column 2 now has several digits placed, and each empty cell in it runs out of candidates one by one. R3C2 sees 4, 8, 5, 2, 1, 7 across its row, column and box — only 3 fits. R8C2 then has only 7, R8C3 only 4, R9C2 only 1, and R6C2 only 5. Column 2 is complete: 4, 8, 3, 6, 9, 5, 2, 7, 1. The same naked-single rule keeps firing as the board fills.',
    cells: cellsWith([
      [R2C8, 6], [R2C7, 2], [R2C9, 4], [R2C2, 8], [R2C4, 1],
      [R3C2, 3], [R8C2, 7], [R8C3, 4], [R9C2, 1], [R6C2, 5],
    ]),
    notes: [...Z],
    supportCells: [1, 10, 11, 28, 37, 55, 56, 57, 58, 59, 60, 61, 62, 63, 72],
    highlightCells: [R3C2, R8C2, R8C3, R9C2, R6C2],
  },
  {
    id: 'hidden-single',
    title: 'One position for a digit: hidden single',
    body: 'Sometimes a cell has several candidates, but a digit has only one home. Row 4 needs a 5 — check every empty cell in the row. R4C1 sees a 5 in its column. R4C2 sees a 5 in its box. R4C3 sees a 5 in its column. R4C4 sees a 5 in its box. R4C5 sees a 5 in its column. R4C6 sees a 5 in its box. R4C7 sees a 5 in its column. Only R4C8 can hold the 5 — a hidden single. The digit is hidden among the row\u2019s other candidates, but it has nowhere else to go.',
    cells: cellsWith(THROUGH_STEP5),
    notes: [...Z],
    supportCells: [27, 28, 29, 30, 31, 32, 33, 35],
    highlightCells: [R4C8],
    rehearse: {
      cell: R4C8,
      digit: 5,
      kind: 'place',
      hiddenCells: [R4C8],
      prompt: 'Try it: select the highlighted cell and tap 5 on the keypad.',
      success: 'That is a hidden single: the cell had several candidates, but the 5 had only one possible position in row 4. Hidden singles complement naked singles — one looks at the cell, the other looks at the digit.',
    },
  },
  {
    id: 'notes',
    title: 'Notes: pencil marks track candidates',
    body: 'When a cell has several candidates, pencil marks (notes) track them. Turn on Notes (the Notes button or N), select a cell, then tap digits to toggle their pencil marks. The highlighted cell (row 1, column 1) can only be 1, 6 or 9 — its row, column and box rule out everything else. Notes are optional working marks; they never count as filled cells and never prove a deduction on their own. On a real board, double-tapping a cell with exactly one note places that digit.',
    cells: cellsWith(THROUGH_STEP5),
    notes: notesWith([[0, (1 << 0) | (1 << 5) | (1 << 8)]]), // R1C1: candidates {1, 6, 9}
    supportCells: [1, 3, 9, 10, 11, 18, 19, 20],
    highlightCells: [0],
    rehearse: {
      cell: 0,
      digit: 1,
      kind: 'note',
      hiddenCells: [0],
      prompt: 'Try it: with Notes on, tap the highlighted cell, then tap 1 to toggle its pencil mark — the same note entry a real board uses.',
      success: 'That pencil mark records 1 as a candidate for this cell. Notes are your working memory — they narrow as you place digits, and entering a digit clears it from the notes of every cell sharing a row, column or box.',
    },
  },
  {
    id: 'cascade-to-solved',
    title: 'Cascade to solved',
    body: 'Every placement eliminates candidates from its row, column and box, which creates new naked singles and hidden singles. The remaining cells fall into place one after another — hidden singles for the 5s and 3s, then a chain of naked singles that fills the board. Every row, column and box holds 1–9 exactly once. On a real board, Hint explains a forced deduction with the target and supporting cells highlighted, and Check compares your entries with the verified unique solution. The Learn page has short exercises on locked candidates, naked pairs and X-wing for when singles are not enough.',
    cells: cellsWith([...THROUGH_STEP5, ...CASCADE]),
    notes: [...Z],
    highlightCells: CASCADE.map(([cell]) => cell),
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const SUDOKU_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Select and enter', description: 'Tap a cell to select it, then tap a digit on the keypad or press 1–9. Entering a digit clears it from the notes of cells sharing a row, column or box.' },
  { name: 'Notes', description: 'Toggle Notes (button or N), then tap digits to add or remove pencil marks in the selected cell. Double-tap a cell with one note to place that digit.' },
  { name: 'Keyboard', description: 'Arrows and Home/End move; 1–9 enter digits; N toggles Notes; Delete erases; Ctrl/Cmd+Z undoes.' },
  { name: 'Fill candidates', description: 'Writes the public row, column and box candidates into empty unnoted cells as one undoable move.' },
  { name: 'Hint', description: 'Explains a forced deduction from the public clues, with the target and supporting cells highlighted. Notes never prove hints.' },
  { name: 'Check', description: 'Reports whether your entered numbers are correct so far, without checking notes or counting as a hint.' },
]
