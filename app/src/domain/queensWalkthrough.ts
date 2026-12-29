/**
 * The Queens first-run walkthrough: a compact certified practice board and a
 * short sequence of logically forced deductions, verified against the same
 * public-clue deduction engine the live game uses for hints (`firstHint` in
 * `hints.ts`).
 *
 * The fixture is a 5×5 board with five regions. It is not a daily or preview
 * board and is never parsed, persisted or fetched — it lives entirely in this
 * module. Every mark shown in the walkthrough is proven by `firstHint` from
 * the public clues alone (see `queensWalkthrough.test.ts`), never revealed
 * from the solution. The final position passes `isSolved`, and `solveMarks`
 * confirms the fixture has exactly one queen placement.
 *
 * Board layout (row-major cell indices; region id per cell, Q = the unique
 * solution's queen cells 0, 8, 11, 19, 22):
 *
 *   0:Q0  1:·0  2:·0  3:·1  4:·1
 *   5:·0  6:·0  7:·0  8:Q1  9:·1
 *  10:·0 11:Q2 12:·2 13:·1 14:·1
 *  15:·2 16:·2 17:·4 18:·3 19:Q3
 *  20:·2 21:·2 22:Q4 23:·3 24:·3
 *
 * The deduction chain the engine produces from the empty board (14 hints)
 * groups into the steps below. Crosses from a placed queen's row, column,
 * region and touching cells are shown as the auto-mark feature would draw
 * them; the tests verify each queen placement against `firstHint` and each
 * cross against either `firstHint` or `cellsEliminated`.
 *
 * 1. Empty board — meet the regions and the rules.
 * 2. A region pinned to one column — region 4 (cells 17, 22) lies entirely in
 *    column 3, so column 3's queen must be in region 4; the other column-3
 *    cells (2, 7, 12) are crossed out (intersection rule). Tap rehearsal.
 * 3. Regions reserve their rows and columns — regions 3 and 4 together need
 *    two queens and can only use rows 4–5, reserving those rows; region 2's
 *    cells in those rows (15, 16, 20, 21) are crossed (subset rule). Region 2
 *    is also pinned to column 2, crossing cells 1 and 6 (intersection).
 * 4. One cell left in a region — region 2 has only cell 11 left, so it must
 *    hold the queen (single-region). Tap rehearsal; the no-touch ring and
 *    line clears follow as auto-mark crosses.
 * 5. Cascading placements — each queen eliminates its row, column, region and
 *    touching cells, forcing the next (queens 0 and 22).
 * 6. Solved — the final two queens (19, 8) complete the board.
 */

import { Board } from './board'
import type { CellState } from './game'

export const QUEENS_WALKTHROUGH_BOARD = new Board(
  5,
  [
    0, 0, 0, 1, 1,
    0, 0, 0, 1, 1,
    0, 2, 2, 1, 1,
    2, 2, 4, 3, 3,
    2, 2, 4, 3, 3,
  ],
  [1, 1, 1, 1, 1],
  'queens',
)

/** One rehearsal: a single tap the learner can perform on the practice board. */
export type QueensWalkthroughRehearsal = {
  /** The cell to tap; activating it applies `value` with the real `cycleCell`. */
  readonly cell: number
  readonly value: CellState
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal is done. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type QueensWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All cell states visible from this step on (cumulative, row-major). */
  readonly cells: readonly CellState[]
  /** Cells to draw attention to. */
  readonly highlightCells?: readonly number[]
  /** Optional rehearsal: one isolated tap the learner performs. */
  readonly rehearse?: QueensWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const E = 'empty' satisfies CellState
const Q = 'queen' satisfies CellState
const X = 'mark' satisfies CellState

/**
 * The walkthrough steps, mirroring the deduction chain `firstHint` produces
 * from the empty board (verified in queensWalkthrough.test.ts):
 *
 * 1. Empty board — meet the regions and the rules.
 * 2. A region pinned to one column — three crosses (tap rehearsal).
 * 3. Regions reserve their rows and columns — six more crosses.
 * 4. One cell left in a region — a queen (tap rehearsal) and its auto-mark
 *    crosses (row, column, region and no-touch ring).
 * 5. Cascading placements — two more forced queens and their crosses.
 * 6. Solved — the final two queens complete the board.
 */
export const QUEENS_WALKTHROUGH_STEPS: readonly QueensWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Place exactly one queen in every row, every column and every coloured region. Queens cannot touch, not even diagonally. Crosses are optional working notes — they mark cells you have ruled out. Tap a cell to cycle empty → cross → queen; drag to paint crosses.',
    cells: [
      E, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
    ],
    highlightCells: [17, 22],
  },
  {
    id: 'region-pinned-to-column',
    title: 'A region pinned to one column',
    body: 'The highlighted region has only two cells, and both sit in column 3. Its queen must go in column 3 — so column 3\u2019s one queen belongs to this region, and no other region can use column 3. Cross out the other column-3 cells. On a real board, a tap places a cross; a second tap promotes it to a queen.',
    cells: [
      E, E, X, E, E,
      E, E, X, E, E,
      E, E, X, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
    ],
    highlightCells: [2, 7, 12, 17, 22],
    rehearse: {
      cell: 2,
      value: X,
      hiddenCells: [2, 7, 12],
      prompt: 'Try it: tap the highlighted cell to place a cross — the same mark a first tap places on a real board.',
      success: 'That cross marks a cell ruled out by the region\u2019s column constraint. The other two column-3 cells outside the region are crossed too.',
    },
  },
  {
    id: 'regions-reserve-lines',
    title: 'Regions reserve their rows and columns',
    body: 'Two regions can only place their queens in rows 4 and 5 — together they need two queens, exactly filling those rows. No other region can use them, so cross out their cells there. Another region is pinned to column 2, crossing its cells in that column too. Each cross narrows what remains.',
    cells: [
      E, X, X, E, E,
      E, X, X, E, E,
      E, E, X, E, E,
      X, X, E, E, E,
      X, X, E, E, E,
    ],
    highlightCells: [15, 16, 20, 21, 1, 6],
  },
  {
    id: 'one-cell-left',
    title: 'One cell left in a region',
    body: 'The crosses have left one region with a single possible cell — its queen must go there. Placing a queen clears its row, column and region, and crosses out every touching cell (queens cannot touch, even diagonally). On a real board with auto-mark on, those crosses appear automatically.',
    cells: [
      E, X, X, E, E,
      X, X, X, E, E,
      X, Q, X, X, X,
      X, X, X, E, E,
      X, X, E, E, E,
    ],
    highlightCells: [11, 5, 10, 13, 14, 17],
    rehearse: {
      cell: 11,
      value: Q,
      hiddenCells: [5, 10, 11, 13, 14, 17],
      prompt: 'Try it: tap the highlighted cell to place the region\u2019s forced queen.',
      success: 'The queen fills its row, column and region, and every touching cell is ruled out — no two queens may touch, even diagonally.',
    },
  },
  {
    id: 'cascading-placements',
    title: 'Cascading placements',
    body: 'Each queen eliminates its row, column, region and touching cells. That leaves the top-left region with one cell, then the bottom region — every remaining queen is forced by the same single-cell rule. Watch the crosses spread with each placement.',
    cells: [
      Q, X, X, X, X,
      X, X, X, E, E,
      X, Q, X, X, X,
      X, X, X, E, E,
      X, X, Q, X, X,
    ],
    highlightCells: [0, 22, 3, 4, 23, 24],
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'One queen in every row, every column and every region — and no two touch, not even diagonally. The last two regions each had a single cell left. The crosses were working notes; only the queens solve the puzzle. On a real board, Hint explains a forced deduction and Check compares with the verified placement.',
    cells: [
      Q, X, X, X, X,
      X, X, X, Q, X,
      X, Q, X, X, X,
      X, X, X, X, Q,
      X, X, Q, X, X,
    ],
    highlightCells: [0, 8, 11, 19, 22],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const QUEENS_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Tap to cycle', description: 'Tap a cell to cycle empty → cross → queen → empty. A first tap crosses, a second places the queen.' },
  { name: 'Drag to paint', description: 'Press and drag across cells to paint crosses. Start on a cross to erase instead.' },
  { name: 'Keyboard', description: 'Arrow keys move; Enter or Space toggles a queen; X toggles a cross; Delete clears the cell.' },
  { name: 'Auto-mark', description: 'Optional: placing a queen automatically crosses its row, column, region and touching cells.' },
  { name: 'Hint', description: 'Explains a forced deduction from the public rules, with the target and supporting cells highlighted.' },
]
