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
 * Every prose claim about peer digits, candidate sets and blocking evidence is
 * verified by independent tests that compute the exact visible board state at
 * each step — not merely that the engine eventually solves the board.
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
 * The teaching progression (step order matters: column 2 fills before row 2
 * completes, because R2C2/R2C4/R6C2 only become naked singles once column 2's
 * other digits — including R9C2=1 — are placed):
 *
 * 1. Meet the board — givens, rows, columns, boxes, how to select and enter.
 * 2. Naked single: R2C8 = 6 — row holds {3,5,7,9}, column holds {2,3,4,8},
 *    box holds {1,3,8}; the union eliminates every digit except 6.
 *    Keypad rehearsal: select the cell, tap 6.
 * 3. Row 2 partially fills — R2C7 = 2 (column holds {1,4,5}, box holds
 *    {1,3,6,8}) and R2C9 = 4 (column holds {2,3,6,8}, box holds {1,2,3,6,8}
 *    after R2C7=2 is placed in the same box).
 * 4. Column 2 cascades — R3C2 = 3 (peer union eliminates {1,2,4,5,6,7,8,9}),
 *    R8C2 = 7, R8C3 = 4 (row 8 is missing only 4), R9C2 = 1 (column 2 holds
 *    {2,3,4,6,7,9} including R8C2=7; the bottom-left box holds {2,3,4,5,7,8}
 *    including R8C2=7 and R8C3=4; row 9 holds {4,5,8}).
 * 5. Row 2 and column 2 complete — three naked singles: R2C2 = 8 (its only
 *    remaining candidate; column 2 already holds {1,2,3,4,6,7,9}),
 *    R2C4 = 1 (R2C2=8 in row 2 eliminates 8), R6C2 = 5 (R2C2=8 in column 2
 *    eliminates 8). No rehearsal — the placements are shown directly.
 * 6. Hidden single: R4C8 = 5 — row 4's other empty cells are each blocked by
 *    a placed 5: R4C1 by R9C1 (column 1), R4C3 by R2C3 (column 3), R4C4 by
 *    R5C4 (column 4), R4C6 by R5C4 (same box), R4C7 by R8C7 (column 7).
 *    Keypad rehearsal on R4C8; only R4C8 is hidden until the rehearsal
 *    completes, so the completed row 2 and column 2 stay visible.
 * 7. Notes: pencil marks track candidates. R1C1's visible candidates are
 *    {1,6,9}. Notes rehearsal.
 * 8. Cascade to solved — the remaining placements fall into place.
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
  /** Cells providing the evidence for the deduction (placed peers, blocking digits). */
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
// Step 2 — first naked single:
const R2C8 = 16
// Step 3 — row 2 partially fills:
const R2C7 = 15, R2C9 = 17
// Step 4 — column 2 cascades:
const R3C2 = 19, R8C2 = 64, R8C3 = 65, R9C2 = 73
// Step 5 — row 2 + column 2 complete (naked singles):
const R2C2 = 10, R2C4 = 12, R6C2 = 46
// Step 6 — hidden single:
const R4C8 = 34

// Steps 2–4 cumulative placements:
const THROUGH_STEP4: readonly (readonly [number, number])[] = [
  [R2C8, 6],
  [R2C7, 2], [R2C9, 4],
  [R3C2, 3], [R8C2, 7], [R8C3, 4], [R9C2, 1],
]

// Step 5 placements (row 2 + column 2 complete — naked singles):
const STEP5: readonly (readonly [number, number])[] = [
  [R2C2, 8], [R2C4, 1], [R6C2, 5],
]

// Step 6 placement (hidden single):
const STEP6: readonly (readonly [number, number])[] = [
  [R4C8, 5],
]

// Steps 2–6 cumulative placements:
const THROUGH_STEP6: readonly (readonly [number, number])[] = [...THROUGH_STEP4, ...STEP5, ...STEP6]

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
 * The walkthrough steps. Every prose claim about peer digits, candidate sets
 * and blocking evidence is verified by independent tests in
 * sudokuWalkthrough.test.ts that compute the exact visible board state.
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
    body: 'Look at the highlighted cell (row 2, column 8). Its row already holds 7, 5, 9 and 3. Its column holds 3, 4, 2 and 8. Its box holds 3, 1 and 8. Cross out every digit that appears in the row, column or box — the union is {1,2,3,4,5,7,8,9}, so only 6 is left. This is a naked single: one cell, one remaining candidate. On a real board, select the cell and tap the digit on the keypad.',
    cells: cellsWith([[R2C8, 6]]),
    notes: [...Z],
    // Placed peers of R2C8: row (9,11,13,14), column (7,52,70,79), box (7,24,26).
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
    body: 'Each new placement gives more evidence. R2C7 (row 2, column 7): its column holds 1, 4 and 5; its box holds 3, 1, 6 and 8; its row holds 7, 5, 9, 3 and 6. The union eliminates everything except 2. R2C9 (row 2, column 9): its column holds 8, 2, 6 and 3; its box now holds 1, 2, 3, 6 and 8 — the 2 arrives when R2C7 is placed in the same box; its row now also holds 2. Only 4 remains. Two more naked singles, each proven by the digits already placed around it.',
    cells: cellsWith([[R2C8, 6], [R2C7, 2], [R2C9, 4]]),
    notes: [...Z],
    // Placed peers of R2C7 (9,11,13,14,16 row; 24,60,69 col; 7,16,24,26 box) and
    // R2C9 (9,11,13,14,16 row; 26,35,44,71 col; 7,15,16,24,26 box), deduped.
    // R2C7 (15) is placed within this step and sits in R2C9's box; it is
    // included because the prose names it as box evidence for R2C9.
    supportCells: [7, 9, 11, 13, 14, 15, 16, 24, 26, 35, 44, 60, 69, 71],
    highlightCells: [R2C7, R2C9],
  },
  {
    id: 'column-cascades',
    title: 'A column cascades',
    body: 'Column 2 now fills cell by cell. R3C2 (row 3, column 2): its row holds 2, 4, 1 and 8; its column holds 4, 6, 9 and 2; its box holds 4, 7, 5 and 2. The union eliminates {1,2,4,5,6,7,8,9} — only 3 remains. R8C2 (row 8, column 2): its row holds 8, 9, 6, 1, 5, 2 and 3; its column now also holds 3; its box holds 2, 3, 8 and 5. Only 7 remains. R8C3 (row 8, column 3) is next: row 8 now holds 8, 7, 9, 6, 1, 5, 2 and 3 — only 4 is missing from the row. Then R9C2 (row 9, column 2): column 2 holds 2, 3, 4, 6, 7 and 9 (including the 7 just placed at R8C2); the bottom-left box holds 2, 3, 4, 5, 7 and 8 (including the 7 at R8C2 and the 4 at R8C3, which shares the box but not the column); row 9 holds 4, 5 and 8. The union eliminates everything except 1. Each placement eliminates its digit from the rest of the column, cascading down.',
    cells: cellsWith(THROUGH_STEP4),
    notes: [...Z],
    // Key placed peers for the column-2 cascade: R3C2's row/box peers and the
    // column-2 digits that eliminate rivals for R8C2, R8C3 and R9C2.
    supportCells: [1, 9, 11, 20, 23, 24, 26, 28, 37, 55, 56, 63, 72],
    highlightCells: [R3C2, R8C2, R8C3, R9C2],
  },
  {
    id: 'row-column-complete',
    title: 'Row and column complete',
    body: 'Three naked singles finish row 2 and column 2. R2C2 (row 2, column 2) has only one candidate left: 8. Its column already holds 1, 2, 3, 4, 6, 7 and 9 — including the 1 placed at R9C2 in the previous step — and its row and box eliminate the rest. Placing 8 at R2C2 eliminates 8 from row 2, so R2C4 (row 2, column 4) has only 1. The same 8 eliminates 8 from column 2, so R6C2 (row 6, column 2) has only 5. Each cell had exactly one candidate remaining — naked singles, proven by the digits already placed around them.',
    cells: cellsWith([...THROUGH_STEP4, ...STEP5]),
    notes: [...Z],
    // R9C2=1 (73) is the column-2 digit that leaves R2C2 with only 8.
    // R2C2=8 (10) is placed within this step and eliminates 8 from R2C4's row
    // and R6C2's column; it is included as the evidence the prose names.
    supportCells: [73, 10],
    highlightCells: [R2C2, R2C4, R6C2],
  },
  {
    id: 'hidden-single',
    title: 'One position for a digit: hidden single',
    body: 'Row 2 and column 2 are complete. Now look at row 4 for the digit 5. R4C1 cannot hold 5 — R9C1 = 5 is in its column. R4C3 cannot — R2C3 = 5 is in its column. R4C4 cannot — R5C4 = 5 is in its column. R4C6 cannot — R5C4 = 5 is in its box. R4C7 cannot — R8C7 = 5 is in its column. Only R4C8 can hold the 5: a hidden single. The cell had several candidates ({1,5,7,9}), but the digit had only one home in the row. This is the complement of a naked single: a naked single looks at the cell and finds one candidate; a hidden single looks at the digit and finds one position.',
    cells: cellsWith(THROUGH_STEP6),
    notes: [...Z],
    // Blocking 5s for the hidden single: R2C3 (col 3), R5C4 (col 4 + box),
    // R8C7 (col 7), R9C1 (col 1).
    supportCells: [11, 39, 69, 72],
    highlightCells: [R4C8],
    rehearse: {
      cell: R4C8,
      digit: 5,
      kind: 'place',
      hiddenCells: [R4C8],
      prompt: 'Try it: select the highlighted cell in row 4 and tap 5 on the keypad. Every other empty cell in row 4 is blocked by a placed 5.',
      success: 'That is a hidden single: the cell had several candidates, but the 5 had only one possible position in row 4 — every other empty cell sees a placed 5 in its column or box. Hidden singles complement naked singles: one looks at the cell, the other looks at the digit.',
    },
  },
  {
    id: 'notes',
    title: 'Notes: pencil marks track candidates',
    body: 'When a cell has several candidates, pencil marks (notes) track them. Turn on Notes (the Notes button or N), select a cell, then tap digits to toggle their pencil marks. The highlighted cell (row 1, column 1) can only be 1, 6 or 9 — its row holds 4, 2 and 3; its column holds 7, 4, 8 and 5; its box holds 4, 7, 8, 5, 3 and 2. The union eliminates {2,3,4,5,7,8}, leaving {1,6,9}. Notes are optional working marks; they never count as filled cells and never prove a deduction on their own. On a real board, double-tapping a cell with exactly one note places that digit.',
    cells: cellsWith(THROUGH_STEP6),
    notes: notesWith([[0, (1 << 0) | (1 << 5) | (1 << 8)]]), // R1C1: candidates {1, 6, 9}
    // Placed peers of R1C1: row (1,3,7), column (9,36,63,72), box (1,9,10,11,19,20).
    supportCells: [1, 3, 7, 9, 10, 11, 19, 20, 36, 63, 72],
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
    cells: cellsWith([...THROUGH_STEP6, ...CASCADE]),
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
