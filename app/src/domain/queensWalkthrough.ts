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
 * groups into the seven steps below. Each step covers hints that share the
 * same rule, sources and homes — meaning they are instances of one concrete
 * deduction. `supportCells` are the union of the source groups' cells (the
 * evidence); `highlightCells` are the target cells plus any auto-mark
 * eliminations from a piece placement (the affected cells). Both are derived
 * from actual `firstHint` metadata, not hand-coded — the tests verify every
 * stage's support and highlight cells against the engine's proof.
 *
 * 1. Empty board — meet the regions and the rules.
 * 2. Hints 1–3 (intersection): region 4 (cells 17, 22, anchored at r4c3)
 *    still needs 1 queen and all its available cells lie in column 3, so
 *    column 3's queen belongs to this region. The column-3 cells OUTSIDE
 *    region 4 (2, 7, 12) are crossed. Cross tap rehearsal.
 * 3. Hints 4–6 (subset): regions 3 (anchored r4c4) and 4 (anchored r4c3)
 *    together still need 2 queens and all their available cells lie in rows
 *    4–5, which have room for exactly 2 more. Those rows are reserved, so
 *    the row-4/5 cells OUTSIDE both regions (15, 16, 20) are crossed.
 * 4. Hints 7–8 (intersection): region 2 (anchored r3c2) still needs 1 queen
 *    and all its available cells lie in column 2, so its column-2 cells
 *    OUTSIDE the region (1, 6) are crossed.
 * 5. Hint 9 (subset, same deduction as step 3): with the new crosses, one
 *    more row-4/5 cell outside regions 3–4 (21) is forced out.
 * 6. Hint 10 (single-region): region 2 has only cell 11 left, so it must
 *    hold the queen. Piece tap rehearsal (two taps from empty: cross, then
 *    queen); the no-touch ring and line clears follow as auto-mark crosses
 *    (5, 10, 13, 14, 17).
 * 7. Hints 11–14 (single-region cascade): each remaining region is reduced
 *    to one cell by the accumulating crosses, forcing queens 0, 22, 19, 8
 *    in sequence. Solved.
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

/**
 * One rehearsal: taps the learner performs on the practice board. The
 * component applies the real tap cycle (empty → cross → piece → empty) via
 * `nextCellState`, so a piece rehearsal from an empty cell takes two taps —
 * the first shows the intermediate cross, the second places the piece and
 * reveals the step's hidden cells. A cross rehearsal takes one tap.
 */
export type QueensWalkthroughRehearsal = {
  /** The cell to tap. */
  readonly cell: number
  /** The cell state the rehearsal must reach. */
  readonly value: CellState
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal completes. */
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
  /** Cells the deduction acts on (crossed out or holding a piece). */
  readonly highlightCells?: readonly number[]
  /** Cells providing the evidence for the deduction (reserving regions, pinned lines). Rendered distinctly from highlightCells. */
  readonly supportCells?: readonly number[]
  /** Optional rehearsal: taps the learner performs. */
  readonly rehearse?: QueensWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const E = 'empty' satisfies CellState
const Q = 'queen' satisfies CellState
const X = 'mark' satisfies CellState

/**
 * The walkthrough steps, mirroring the deduction chain `firstHint` produces
 * from the empty board (verified in queensWalkthrough.test.ts). Every
 * supportCells and highlightCells value below is derived from the engine's
 * actual hint metadata — sources become support, targets plus auto-mark
 * eliminations become highlight.
 *
 * 1. Empty board — meet the regions and the rules.
 * 2. Hints 1–3, intersection: region 4 pinned to column 3 — three crosses
 *    outside the region (cross tap rehearsal).
 * 3. Hints 4–6, subset: regions 3+4 reserve rows 4–5 — three crosses
 *    outside both regions in those rows.
 * 4. Hints 7–8, intersection: region 2 pinned to column 2 — two crosses
 *    outside the region in that column.
 * 5. Hint 9, subset (same deduction as step 3): one more forced cross.
 * 6. Hint 10, single-region: region 2 has one cell left — a queen (two-tap
 *    piece rehearsal) and its auto-mark crosses.
 * 7. Hints 11–14, single-region cascade: the remaining four queens fall
 *    into place as each region runs out of room. Solved.
 */
export const QUEENS_WALKTHROUGH_STEPS: readonly QueensWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Place exactly one queen in every row, every column and every coloured region. Queens cannot touch, not even diagonally. Crosses are optional working notes — they mark cells you have ruled out. On a real board, tap a cell to cycle empty → cross → queen; drag to paint crosses.',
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
    body: 'The dashed-outlined region (bottom-right area) has only two cells, and both sit in column 3. Its queen must go somewhere in column 3 — so column 3\u2019s one queen belongs to this region, and no cell OUTSIDE the region can hold a queen in column 3. Cross out those outside cells (highlighted). On a real board, the first tap on an empty cell places a cross.',
    cells: [
      E, E, X, E, E,
      E, E, X, E, E,
      E, E, X, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
    ],
    supportCells: [17, 22],
    highlightCells: [2, 7, 12],
    rehearse: {
      cell: 2,
      value: X,
      hiddenCells: [2, 7, 12],
      prompt: 'Try it: tap the highlighted cell to place a cross — the same mark a first tap places on a real board.',
      success: 'That cross marks a cell OUTSIDE the region but inside column 3 — ruled out because the region\u2019s queen must use column 3. The other two outside cells are crossed too.',
    },
  },
  {
    id: 'regions-reserve-rows',
    title: 'Two regions reserve their rows',
    body: 'The two dashed-outlined regions (bottom-right) together still need 2 queens, and every cell they can still use lies in rows 4 and 5 — which have room for exactly 2 more queens. Those rows are reserved for them, so cells in rows 4–5 OUTSIDE both regions are crossed out (highlighted). Each cross narrows what remains.',
    cells: [
      E, E, X, E, E,
      E, E, X, E, E,
      E, E, X, E, E,
      X, X, E, E, E,
      X, E, E, E, E,
    ],
    supportCells: [17, 18, 19, 22, 23, 24],
    highlightCells: [15, 16, 20],
  },
  {
    id: 'another-region-pinned',
    title: 'Another region pinned to a column',
    body: 'A different dashed-outlined region (middle-left) still needs 1 queen, and all its remaining cells lie in column 2. Column 2\u2019s queen must belong to this region, so the column-2 cells OUTSIDE it are crossed out (highlighted).',
    cells: [
      E, X, X, E, E,
      E, X, X, E, E,
      E, E, X, E, E,
      X, X, E, E, E,
      X, E, E, E, E,
    ],
    supportCells: [11, 12, 15, 16, 20, 21],
    highlightCells: [1, 6],
  },
  {
    id: 'reservation-continues',
    title: 'The row reservation forces one more cross',
    body: 'The same two regions from before still need 2 queens in rows 4–5. With the new crosses from the column-2 deduction, one more cell in those rows outside both regions (highlighted) is now forced out. Same deduction, one more consequence.',
    cells: [
      E, X, X, E, E,
      E, X, X, E, E,
      E, E, X, E, E,
      X, X, E, E, E,
      X, X, E, E, E,
    ],
    supportCells: [17, 18, 19, 22, 23, 24],
    highlightCells: [21],
  },
  {
    id: 'one-cell-left',
    title: 'One cell left in a region',
    body: 'The crosses have left the middle-left region with a single possible cell — its queen must go there. On a real board, placing the queen takes two taps from empty: the first places a cross, the second promotes it to a queen. The queen then clears its row, column and region, and crosses out every touching cell (queens cannot touch, even diagonally). With auto-mark on, those crosses appear automatically.',
    cells: [
      E, X, X, E, E,
      X, X, X, E, E,
      X, Q, X, X, X,
      X, X, X, E, E,
      X, X, E, E, E,
    ],
    supportCells: [12, 15, 16, 20, 21],
    highlightCells: [5, 10, 11, 13, 14, 17],
    rehearse: {
      cell: 11,
      value: Q,
      hiddenCells: [5, 10, 11, 13, 14, 17],
      prompt: 'Try it: tap the highlighted cell to place a cross, then tap again to promote it to the region\u2019s forced queen — the same two-tap cycle a real board uses.',
      success: 'Two taps: cross, then queen — exactly the real board\u2019s cycle. The queen fills its row, column and region, and every touching cell is ruled out.',
    },
  },
  {
    id: 'cascade-to-solved',
    title: 'Cascade to solved',
    body: 'Each queen eliminates its row, column, region and touching cells. That leaves every remaining region with exactly one cell, forcing the last four queens in sequence — the top-left, bottom-middle, right and top-right regions each fall into place. One queen in every row, column and region, and no two touch. The crosses were working notes; only the queens solve the puzzle. On a real board, Hint explains a forced deduction and Check compares with the verified placement.',
    cells: [
      Q, X, X, X, X,
      X, X, X, Q, X,
      X, Q, X, X, X,
      X, X, X, X, Q,
      X, X, Q, X, X,
    ],
    highlightCells: [0, 3, 4, 8, 9, 18, 19, 22, 23, 24],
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
