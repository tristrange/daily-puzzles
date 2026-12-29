/**
 * The Star Battle first-run walkthrough: a certified practice board and a
 * short sequence of logically forced deductions, verified against the same
 * public-clue deduction engine the live game uses for hints (`firstHint` in
 * `hints.ts`).
 *
 * The fixture is an 8×8 two-star board — the smallest size at which a
 * two-star fixture is satisfiable (a 6×6 board can hold at most nine
 * non-touching stars, but two per row needs twelve). The region layout is
 * the published `2026-09-26-star` board, already verified as having a unique
 * solution. It is not fetched, parsed or persisted — it lives entirely in
 * this module. Every mark shown is proven by `firstHint` from the public
 * clues alone (see `starBattleWalkthrough.test.ts`), never revealed from the
 * solution. The final position passes `isSolved`.
 *
 * Because an 8×8 board cannot keep 44px tap targets inside a 320px phone
 * panel, the component renders the practice board at a fixed cell size inside
 * a scrollable frame and scrolls the rehearsal target into view — the
 * deliberate focus/target handling the rules page describes, rather than
 * shrinking cells below the touch-target floor.
 *
 * Board layout (row-major cell indices; region id per cell, * = the unique
 * solution's star cells):
 *
 *   0:·0  1:*0  2:·0  3:*0  4:·0  5:·0  6:·0  7:·1
 *   8:·2  9:·0 10:·0 11:·0 12:·0 13:*1 14:·1 15:*1
 *  16:·2 17:*2 18:·2 19:*2 20:·1 21:·1 22:·1 23:·1
 *  24:·4 25:·4 26:·4 27:·2 28:·2 29:*3 30:·3 31:*3
 *  32:*4 33:·4 34:*4 35:·4 36:·4 37:·3 38:·3 39:·5
 *  40:·4 41:·4 42:·4 43:·5 44:*5 45:·5 46:*5 47:·5
 *  48:*6 49:·6 50:*6 51:·5 52:·7 53:·7 54:·7 55:·7
 *  56:·6 57:·6 58:·6 59:·7 60:*7 61:·7 62:*7 63:·7
 *
 * The deduction chain the engine produces from the empty board (39 hints)
 * groups into the steps below. Star Battle auto-mark crosses only the
 * touching cells of a placed star (a row, column or region can still take
 * more stars), so the practice board shows exactly what the live game's
 * auto-mark would draw.
 *
 * 1. Empty board — meet the regions, the quota markers and the rules.
 * 2. Regions reserve their lines — three regions together need six stars and
 *    can only use rows 4–6, reserving those rows; cells outside them in
 *    those rows are crossed (subset rule). Tap rehearsal.
 * 3. A star forced by arrangements — every valid placement of one region's
 *    two stars uses cell 31, so it must hold a star (arrangement rule). The
 *    star's touching cells are crossed (no-touch). Tap rehearsal.
 * 4. Groups constrain each other — joint-pair and intersection rules cross
 *    out more cells as regions and lines limit each other's options.
 * 5. Quotas cascade — arrangements, single-cell regions and fill rules place
 *    five more stars; each placement crosses its touching cells.
 * 6. Solved — the remaining ten stars cascade into place as quotas are met.
 */

import { Board } from './board'
import type { CellState } from './game'

export const STAR_BATTLE_WALKTHROUGH_BOARD = new Board(
  8,
  [
    0, 0, 0, 0, 0, 0, 0, 1,
    2, 0, 0, 0, 0, 1, 1, 1,
    2, 2, 2, 2, 1, 1, 1, 1,
    4, 4, 4, 2, 2, 3, 3, 3,
    4, 4, 4, 4, 4, 3, 3, 5,
    4, 4, 4, 5, 5, 5, 5, 5,
    6, 6, 6, 5, 7, 7, 7, 7,
    6, 6, 6, 7, 7, 7, 7, 7,
  ],
  [2, 2, 2, 2, 2, 2, 2, 2],
  'star-battle',
)

/** One rehearsal: a single tap the learner can perform on the practice board. */
export type StarBattleWalkthroughRehearsal = {
  /** The cell to tap; activating it applies `value` with the real `cycleCell`. */
  readonly cell: number
  readonly value: CellState
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal is done. */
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
  /** Cells to draw attention to. */
  readonly highlightCells?: readonly number[]
  /** Optional rehearsal: one isolated tap the learner performs. */
  readonly rehearse?: StarBattleWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const E = 'empty' satisfies CellState
const Q = 'queen' satisfies CellState
const X = 'mark' satisfies CellState

/**
 * The walkthrough steps, mirroring the deduction chain `firstHint` produces
 * from the empty board (verified in starBattleWalkthrough.test.ts):
 *
 * 1. Empty board — meet the regions, quota markers and rules.
 * 2. Regions reserve their lines — three subset crosses (tap rehearsal).
 * 3. A star forced by arrangements — a star (tap rehearsal) and its
 *    no-touch crosses plus intersection crosses.
 * 4. Groups constrain each other — joint-pair and intersection crosses.
 * 5. Quotas cascade — five more stars and their no-touch crosses.
 * 6. Solved — the remaining stars cascade into place.
 */
export const STAR_BATTLE_WALKTHROUGH_STEPS: readonly StarBattleWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Fill each coloured region with exactly two stars. Every row and every column also holds exactly two — the dot counters along the edges fill as you place stars. Stars cannot touch, not even diagonally. Crosses are optional notes. Tap a cell to cycle empty → cross → star.',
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
    highlightCells: [1, 3],
  },
  {
    id: 'regions-reserve-lines',
    title: 'Regions reserve their lines',
    body: 'Three regions together still need six stars, and every cell they can still use lies in rows 4, 5 and 6 — which have room for exactly six more stars. Those rows are reserved for these regions, so cells outside them in those rows are crossed out. On a real board, a tap places a cross; a second tap promotes it to a star.',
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
    highlightCells: [27, 28, 51],
    rehearse: {
      cell: 51,
      value: X,
      hiddenCells: [27, 28, 51],
      prompt: 'Try it: tap the highlighted cell to place a cross — the same mark a first tap places on a real board.',
      success: 'That cross marks a cell ruled out because the rows are reserved for other regions. The other reserved-row cells outside those regions are crossed too.',
    },
  },
  {
    id: 'star-forced-by-arrangements',
    title: 'A star forced by arrangements',
    body: 'One region still needs two stars. Every valid way to place them within it — no two touching — uses the highlighted cell, so it must hold a star. Placing a star crosses out every touching cell: stars cannot touch, even diagonally. A region\u2019s remaining cells can also pin it to one row, crossing cells outside it there.',
    cells: [
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, E, E,
      E, E, E, E, E, E, X, X,
      E, E, E, X, X, E, X, Q,
      E, E, E, E, E, E, X, X,
      X, X, X, E, E, E, E, E,
      E, X, E, X, E, E, E, E,
      E, X, E, E, E, E, E, E,
    ],
    highlightCells: [31, 30, 38, 39, 22, 23],
    rehearse: {
      cell: 31,
      value: Q,
      hiddenCells: [22, 23, 30, 31, 38, 39, 40, 41, 42, 49, 57],
      prompt: 'Try it: tap the highlighted cell to place the forced star.',
      success: 'Every arrangement of that region\u2019s two stars uses this cell. The star\u2019s touching cells are crossed — no two stars may touch, even diagonally.',
    },
  },
  {
    id: 'groups-constrain-each-other',
    title: 'Groups constrain each other',
    body: 'Regions and lines limit each other\u2019s options. When two groups share cells, counting every valid way to place their stars together rules out cells none of those arrangements use. A region pinned to a single row or column crosses out cells outside it there. Each cross narrows what remains.',
    cells: [
      E, E, E, E, E, E, X, X,
      X, X, X, X, X, E, E, E,
      E, E, E, E, X, X, X, X,
      E, E, E, X, X, E, X, Q,
      E, E, E, E, X, E, X, X,
      X, X, X, E, E, E, E, E,
      E, X, E, X, E, E, E, E,
      E, X, E, X, E, E, E, E,
    ],
    highlightCells: [6, 7, 8, 9, 10, 11, 12, 20, 21, 36, 59],
  },
  {
    id: 'quotas-cascade',
    title: 'Quotas cascade',
    body: 'As crosses accumulate, regions run out of room. One region\u2019s every arrangement uses a cell — place a star. Another has a single cell left. A region with exactly as many cells left as stars still needed fills them all. Each new star crosses its touching cells and brings the next quota closer.',
    cells: [
      E, E, E, E, X, X, X, X,
      X, X, X, X, X, Q, X, Q,
      E, E, E, E, X, X, X, X,
      E, E, E, X, X, Q, X, Q,
      E, E, E, X, X, X, X, X,
      X, X, X, X, Q, X, Q, X,
      E, X, E, X, X, X, X, X,
      E, X, E, X, E, X, E, E,
    ],
    highlightCells: [13, 15, 29, 44, 46],
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'Two stars in every row, every column and every region — and no two touch, not even diagonally. The remaining stars cascaded into place as each quota was met. The crosses were working notes; only the stars solve the puzzle. On a real board, Hint explains a forced deduction and Check compares with the verified placement.',
    cells: [
      X, Q, X, Q, X, X, X, X,
      X, X, X, X, X, Q, X, Q,
      X, Q, X, Q, X, X, X, X,
      X, X, X, X, X, Q, X, Q,
      Q, X, Q, X, X, X, X, X,
      X, X, X, X, Q, X, Q, X,
      Q, X, Q, X, X, X, X, X,
      X, X, X, X, Q, X, Q, X,
    ],
    highlightCells: [1, 3, 13, 15, 17, 19, 29, 31, 32, 34, 44, 46, 48, 50, 60, 62],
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
