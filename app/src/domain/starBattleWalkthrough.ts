/**
 * The Star Battle first-run walkthrough: a dedicated certified practice board
 * and a short sequence of logically forced deductions, verified against the
 * same public-clue deduction engine the live game uses for hints (`firstHint`
 * in `hints.ts`).
 *
 * The fixture is an 8×8 two-star board — the smallest size at which a
 * two-star fixture is satisfiable (a 6×6 board can hold at most nine
 * non-touching stars, but two per row needs twelve). It is a dedicated
 * walkthrough board, distinct from every published archive board: the region
 * partition was verified non-equivalent to all archive 8×8 two-star boards
 * under region-label relabeling, rotations and reflections (88 symmetry keys
 * checked; see `starBattleWalkthrough.test.ts`).
 *
 * Note on solution cells: an 8×8 two-star Star Battle board has exactly two
 * valid star placements (horizontal mirrors of each other), and both appear
 * as solutions of published archive boards. Solution-cell distinctness from
 * every archive is therefore mathematically impossible at this size. What the
 * fixture guarantees instead is region-partition non-equivalence — the
 * regions are different, so every deduction starts from different evidence
 * and the 31-hint proof chain is entirely unlike any archive board's path.
 * The fixture is never fetched, parsed or persisted — it lives entirely in
 * this module. Every mark shown is proven by `firstHint` from the public
 * clues alone, never revealed from the solution. The final position passes
 * `isSolved`.
 *
 * The proof chain (31 hints) uses only beginner-accessible rules — subset,
 * arrangement, intersection, single-region, single-column and fill — with no
 * joint-pair or triple-joint deductions. Each teaching stage covers hints
 * that share the same rule, sources and homes (one concrete deduction), or
 * clearly enumerates each distinct sub-deduction with its own coordinates,
 * sources and quotas. `supportCells` are the union of the source groups'
 * cells (the evidence); `highlightCells` are the target cells plus any
 * auto-mark eliminations from a star placement (the affected cells). Both
 * are derived from actual `firstHint` metadata — the tests verify every
 * stage's support and highlight cells against the engine's proof. Only the
 * final stage condenses the remaining cascade.
 *
 * Because an 8×8 board cannot keep 44px tap targets inside a 320px phone
 * panel, the component renders the practice board at a fixed cell size inside
 * a scrollable frame and scrolls the rehearsal target into view — the
 * deliberate focus/target handling the rules page describes, rather than
 * shrinking cells below the touch-target floor.
 *
 * Board layout (row-major cell indices; region id per cell, * = the unique
 * solution's star cells 4, 6, 8, 10, 20, 22, 24, 26, 37, 39, 41, 43, 53, 55,
 * 57, 59):
 *
 *   0:·1  1:·0  2:·0  3:·0  4:*0  5:·0  6:*0  7:·0
 *   8:*1  9:·1 10:*1 11:·0 12:·0 13:·0 14:·0 15:·2
 *  16:·1 17:·1 18:·1 19:·1 20:*2 21:·2 22:*2 23:·2
 *  24:*3 25:·3 26:*3 27:·2 28:·2 29:·4 30:·4 31:·4
 *  32:·3 33:·3 34:·5 35:·4 36:·4 37:*4 38:·4 39:*4
 *  40:·5 41:*5 42:·5 43:*5 44:·5 45:·4 46:·4 47:·4
 *  48:·7 49:·7 50:·7 51:·5 52:·7 53:*6 54:·6 55:*6
 *  56:·7 57:*7 58:·7 59:*7 60:·7 61:·6 62:·6 63:·6
 *
 * The deduction chain the engine produces from the empty board (31 hints)
 * groups into the seven steps below. Star Battle auto-mark crosses only the
 * touching cells of a placed star (a row, column or region can still take
 * more stars), so the practice board shows exactly what the live game's
 * auto-mark would draw.
 *
 * 1. Empty board — meet the regions, the quota markers and the rules.
 * 2. Hint 1 (subset): regions 6 (anchored r7c6) and 7 (anchored r7c1)
 *    together still need 4 stars and all their available cells lie in rows
 *    7–8, which have room for exactly 4 more. Those rows are reserved, so
 *    the row-7/8 cell outside both regions (51, r7c4) is crossed. Cross tap
 *    rehearsal.
 * 3. Hints 2–3 (subset): regions 3 (anchored r4c1), 4 (anchored r4c6) and
 *    5 (anchored r5c3) together still need 6 stars and all their available
 *    cells lie in rows 4–6, which have room for exactly 6 more. Those rows
 *    are reserved, so the row-4 cells outside all three regions (27, 28) are
 *    crossed. This is a separate deduction from step 2 — different regions,
 *    different rows.
 * 4. Hint 4 (arrangement): region 3 (anchored r4c1) still needs 2 stars, and
 *    every valid way to place them within it uses cell 26 (r4c3), so it must
 *    hold a star. The star's touching cells are crossed (no-touch). Piece
 *    tap rehearsal (two taps from empty: cross, then star).
 * 5. Hints 5–8 (two distinct deductions):
 *    a. Hints 5–7 (intersection): region 5 (anchored r5c3) still needs 2
 *       stars and all its available cells lie in row 6, so the row-6 cells
 *       outside it (45, 46, 47) are crossed.
 *    b. Hint 8 (arrangement): region 1 (anchored r1c1) still needs 2 stars,
 *       and no valid arrangement uses cell 9 (r2c2), so it is crossed.
 * 6. Hints 9–15 (subset): regions 1 (anchored r1c1) and 3 (anchored r4c1)
 *    together still need 3 stars and all their available cells lie in
 *    columns 1 and 3, which have room for exactly 3 more. Those columns are
 *    reserved, so the column-1/3 cells outside both regions (2, 40, 42, 48,
 *    50, 56, 58) are crossed.
 * 7. Hints 16–31 (cascade): single-cell columns and regions, fill rules and
 *    arrangement deductions place the remaining 15 stars in sequence; each
 *    placement crosses its touching cells. Solved.
 */

import { Board } from './board'
import type { CellState } from './game'

export const STAR_BATTLE_WALKTHROUGH_BOARD = new Board(
  8,
  [
    1, 0, 0, 0, 0, 0, 0, 0,
    1, 1, 1, 0, 0, 0, 0, 2,
    1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 2, 2, 4, 4, 4,
    3, 3, 5, 4, 4, 4, 4, 4,
    5, 5, 5, 5, 5, 4, 4, 4,
    7, 7, 7, 5, 7, 6, 6, 6,
    7, 7, 7, 7, 7, 6, 6, 6,
  ],
  [2, 2, 2, 2, 2, 2, 2, 2],
  'star-battle',
)

/**
 * One rehearsal: taps the learner performs on the practice board. The
 * component applies the real tap cycle (empty → cross → piece → empty) via
 * `nextCellState`, so a piece rehearsal from an empty cell takes two taps —
 * the first shows the intermediate cross, the second places the piece and
 * reveals the step's hidden cells. A cross rehearsal takes one tap.
 */
export type StarBattleWalkthroughRehearsal = {
  /** The cell to tap. */
  readonly cell: number
  /** The cell state the rehearsal must reach. */
  readonly value: CellState
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal completes. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type StarBattleWalkthroughStep = {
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
  readonly rehearse?: StarBattleWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const E = 'empty' satisfies CellState
const Q = 'queen' satisfies CellState
const X = 'mark' satisfies CellState

/**
 * The walkthrough steps, mirroring the deduction chain `firstHint` produces
 * from the empty board (verified in starBattleWalkthrough.test.ts). Every
 * supportCells and highlightCells value below is derived from the engine's
 * actual hint metadata — sources become support, targets plus auto-mark
 * eliminations become highlight.
 *
 * 1. Empty board — meet the regions, quota markers and rules.
 * 2. Hint 1, subset: regions 6+7 reserve rows 7–8 — one cross outside both
 *    regions (cross tap rehearsal).
 * 3. Hints 2–3, subset: regions 3+4+5 reserve rows 4–6 — two crosses outside
 *    all three regions in those rows. A separate deduction from step 2.
 * 4. Hint 4, arrangement: region 3's every arrangement uses cell 26 — a star
 *    (two-tap piece rehearsal) and its no-touch crosses.
 * 5. Hints 5–8, two deductions: region 5 pinned to row 6 (intersection,
 *    three crosses) and region 1's arrangements never use cell 9
 *    (arrangement, one cross).
 * 6. Hints 9–15, subset: regions 1+3 reserve columns 1 and 3 — seven crosses
 *    outside both regions in those columns.
 * 7. Hints 16–31, cascade: single-cell columns and regions, fill rules and
 *    arrangements place the remaining stars. Solved.
 */
export const STAR_BATTLE_WALKTHROUGH_STEPS: readonly StarBattleWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Fill each coloured region with exactly two stars. Every row and every column also holds exactly two — the dot counters along the edges fill as you place stars. Stars cannot touch, not even diagonally. Crosses are optional notes. On a real board, tap a cell to cycle empty → cross → star.',
    cells: [
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
    ],
    highlightCells: [4, 6],
  },
  {
    id: 'regions-reserve-rows',
    title: 'Two regions reserve their rows',
    body: 'The two dashed-outlined regions (bottom rows) together still need 4 stars, and every cell they can still use lies in rows 7 and 8 — which have room for exactly 4 more stars. Those rows are reserved for these regions, so the cell in row 7 OUTSIDE both regions is crossed out (highlighted). On a real board, the first tap on an empty cell places a cross.',
    cells: [
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, X, E, E, E, E,
      E, E, E, E, E, E, E, E,
    ],
    supportCells: [48, 49, 50, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63],
    highlightCells: [51],
    rehearse: {
      cell: 51,
      value: X,
      hiddenCells: [51],
      prompt: 'Try it: tap the highlighted cell to place a cross — the same mark a first tap places on a real board.',
      success: 'That cross marks a cell OUTSIDE the reserving regions but inside their reserved rows — ruled out because those rows are needed for the outlined regions\u2019 stars.',
    },
  },
  {
    id: 'three-regions-reserve-rows',
    title: 'Three regions reserve their rows',
    body: 'A different set of three dashed-outlined regions (middle rows) together still need 6 stars, and every cell they can still use lies in rows 4, 5 and 6 — which have room for exactly 6 more. Those rows are reserved for them, so the cells in row 4 OUTSIDE all three regions are crossed out (highlighted). This is a separate deduction from the previous step: different regions, different rows.',
    cells: [
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, X, X, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, X, E, E, E, E,
      E, E, E, E, E, E, E, E,
    ],
    supportCells: [24, 25, 26, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 51],
    highlightCells: [27, 28],
  },
  {
    id: 'star-forced-by-arrangements',
    title: 'A star forced by arrangements',
    body: 'The dashed-outlined region (middle-left) still needs 2 stars. Every valid way to place them within it — no two touching — uses the highlighted cell, so it must hold a star. On a real board, placing the star takes two taps from empty: the first places a cross, the second promotes it to a star. The star then crosses out every touching cell (stars cannot touch, even diagonally).',
    cells: [
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, X, X, X, E, E, E, E,
      E, X, Q, X, X, E, E, E,
      E, X, X, X, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, X, E, E, E, E,
      E, E, E, E, E, E, E, E,
    ],
    supportCells: [24, 25, 32, 33],
    highlightCells: [17, 18, 19, 25, 26, 33, 34, 35],
    rehearse: {
      cell: 26,
      value: Q,
      hiddenCells: [17, 18, 19, 25, 26, 33, 34, 35],
      prompt: 'Try it: tap the highlighted cell to place a cross, then tap again to promote it to the forced star — the same two-tap cycle a real board uses.',
      success: 'Two taps: cross, then star — exactly the real board\u2019s cycle. Every arrangement of that region\u2019s two stars uses this cell, and the star\u2019s touching cells are crossed.',
    },
  },
  {
    id: 'row-and-arrangement-constraints',
    title: 'Row and arrangement constraints',
    body: 'Two more deductions. First: the dashed-outlined region in the middle still needs 2 stars, and all its remaining cells lie in row 6 — so the row-6 cells OUTSIDE it are crossed (three highlighted cells on the right). Second: the top-left region\u2019s arrangements never use one of its cells, so that cell is crossed too (highlighted, row 2). Each cross narrows what remains.',
    cells: [
      E, E, E, E, E, E, E, E,
      E, X, E, E, E, E, E, E,
      E, X, X, X, E, E, E, E,
      E, X, Q, X, X, E, E, E,
      E, X, X, X, E, E, E, E,
      E, E, E, E, E, X, X, X,
      E, E, E, X, E, E, E, E,
      E, E, E, E, E, E, E, E,
    ],
    supportCells: [0, 8, 10, 16, 17, 18, 19, 34, 40, 41, 42, 43, 44, 51],
    highlightCells: [9, 45, 46, 47],
  },
  {
    id: 'regions-reserve-columns',
    title: 'Two regions reserve their columns',
    body: 'The top-left and middle-left dashed-outlined regions together still need 3 stars, and every cell they can still use lies in columns 1 and 3 — which have room for exactly 3 more stars. Those columns are reserved for them, so the cells in columns 1 and 3 OUTSIDE both regions are crossed out (highlighted). Seven crosses from one deduction.',
    cells: [
      E, E, X, E, E, E, E, E,
      E, X, E, E, E, E, E, E,
      E, X, X, X, E, E, E, E,
      E, X, Q, X, X, E, E, E,
      E, X, X, X, E, E, E, E,
      X, E, X, E, E, X, X, X,
      X, E, X, X, E, E, E, E,
      X, E, X, E, E, E, E, E,
    ],
    supportCells: [0, 8, 9, 10, 16, 17, 18, 19, 24, 25, 26, 32, 33],
    highlightCells: [2, 40, 42, 48, 50, 56, 58],
  },
  {
    id: 'cascade-to-solved',
    title: 'Cascade to solved',
    body: 'As crosses accumulate, columns and regions run out of room. Column 3 has one cell left — place a star. A region has exactly as many cells left as stars needed — fill them all. Each new star crosses its touching cells and brings the next quota closer. The remaining stars cascade into place the same way: two stars in every row, every column and every region, and no two touch. The crosses were working notes; only the stars solve the puzzle. On a real board, Hint explains a forced deduction and Check compares with the verified placement.',
    cells: [
      X, X, X, X, Q, X, Q, X,
      Q, X, Q, X, X, X, X, X,
      X, X, X, X, Q, X, Q, X,
      Q, X, Q, X, X, X, X, X,
      X, X, X, X, X, Q, X, Q,
      X, Q, X, Q, X, X, X, X,
      X, X, X, X, X, Q, X, Q,
      X, Q, X, Q, X, X, X, X,
    ],
    highlightCells: [0, 1, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 20, 21, 22, 23, 24, 29, 30, 31, 32, 36, 37, 38, 39, 41, 43, 44, 49, 52, 53, 54, 55, 57, 59, 60, 61, 62, 63],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const STAR_BATTLE_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Tap to cycle', description: 'Tap a cell to cycle empty → cross → star → empty. A first tap crosses, a second places the star.' },
  { name: 'Drag to paint', description: 'Press and drag across cells to paint crosses. Start on a cross to erase instead.' },
  { name: 'Quota counters', description: 'Dot counters along the edges fill as stars land. When a row or column meets its quota, tap the counter to cross out its remaining cells.' },
  { name: 'Region badges', description: 'Each region\u2019s anchor cell shows placed/needed (e.g. 1/2). When the quota is met, tap the badge or press M to cross out the region\u2019s remaining cells.' },
  { name: 'Keyboard', description: 'Arrow keys move; Enter or Space toggles a star; X toggles a cross; Delete clears the cell.' },
  { name: 'Hint', description: 'Explains a forced deduction from the public rules, with the target and supporting cells highlighted.' },
]
