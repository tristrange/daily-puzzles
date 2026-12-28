/**
 * The Tents first-run walkthrough: a compact certified practice board and a
 * short sequence of logically forced deductions, verified against the same
 * public-clue deduction engine the live game uses for hints (`findTentsHint`
 * in `tentsHints.ts`).
 *
 * The fixture is a 5×5 board with six trees. It is not a daily or preview
 * board and is never parsed, persisted or fetched — it lives entirely in this
 * module. (Published boards remain 8×8 or 10×10, enforced at parse time; see
 * `TentsBoard` in `tents.ts`.) Every mark shown in the walkthrough is proven
 * by `findTentsHint` from the public clues alone (see
 * `tentsWalkthrough.test.ts`), never revealed from the solution. The final
 * position passes `isTentsSolved`, and `solveTents` confirms the fixture has
 * exactly one tent placement.
 *
 * Board layout (row-major cell indices; T = tree, and the unique solution's
 * tent cells are 3, 5, 12, 15, 19, 22):
 *
 *   0:·  1:·  2:·  3:⛺  4:T
 *   5:⛺  6:T  7:·  8:·  9:·
 *  10:· 11:· 12:⛺ 13:T 14:·
 *  15:⛺ 16:T 17:· 18:· 19:⛺
 *  20:· 21:T 22:⛺ 23:· 24:T
 *
 * Row clues 1,1,1,2,1; column clues 2,0,2,1,1.
 *
 * The deduction chain the engine produces from the empty board (19 hints)
 * groups into the steps below: cells with no adjacent tree plus the zero
 * column (grass), a row needing its last cell (tent) with its no-touch
 * consequences, cascading counts, the one tree with a single possible tent
 * cell (a proven pairing), and the final line counts. No step asserts that a
 * tent belongs to a particular nearby tree unless the engine proved it — the
 * only explicit pairing claim (step 5) carries a `pairing` field the tests
 * re-verify from the board state.
 */

import type { TentsBoard, TentsMark } from './tents'

export const TENTS_WALKTHROUGH_BOARD: TentsBoard = {
  id: 'tents-walkthrough',
  size: 5,
  trees: [4, 6, 13, 16, 21, 24],
  rowClues: [1, 1, 1, 2, 1],
  colClues: [2, 0, 2, 1, 1],
}

/** One rehearsal: a single tap the learner can perform on the practice board. */
export type TentsWalkthroughRehearsal = {
  /** The cell to tap; activating it applies `value` with the real `editTent`. */
  readonly cell: number
  readonly value: 1 | 2
  /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal is done. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type TentsWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All cell marks visible from this step on (cumulative, row-major). */
  readonly marks: readonly TentsMark[]
  /** Cells to draw attention to. */
  readonly highlightCells?: readonly number[]
  /** Optional rehearsal: one isolated tap the learner performs. */
  readonly rehearse?: TentsWalkthroughRehearsal
  /**
   * A pairing the step explicitly claims, only where the engine proved it
   * (the tree had exactly one possible tent cell at that point). Tests
   * re-verify the claim from the board state; steps without it make no
   * pairing claim in their prose.
   */
  readonly pairing?: { readonly tent: number; readonly tree: number }
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const G = 2 satisfies TentsMark
const A = 1 satisfies TentsMark
const E = 0 satisfies TentsMark

/**
 * The walkthrough steps, mirroring the deduction chain `findTentsHint`
 * produces from the empty board:
 *
 * 1. Empty board — meet the trees and the counts.
 * 2. No adjacent tree, and the zero column — four grass marks.
 * 3. A row needing its last cell — a tent (tap rehearsal) and its
 *    no-touch grass ring.
 * 4. Cascading counts — a tent and three grass marks.
 * 5. The tree with one possible cell — a proven pairing (tap rehearsal).
 * 6. The last line counts — the completed board.
 */
export const TENTS_WALKTHROUGH_STEPS: readonly TentsWalkthroughStep[] = [
  {
    id: 'meet-the-trees',
    title: 'Meet the trees',
    body: 'Every tree needs exactly one tent directly above, below, left or right of it — and every tent needs its own tree. Tents cannot touch, not even diagonally. The numbers beside each row and column count the tents in that line; a 0 means none. Trees are fixed, and grass marks are optional notes.',
    marks: [
      E, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
    ],
    highlightCells: [4, 6, 13, 16, 21, 24],
  },
  {
    id: 'no-tree-no-tent',
    title: 'No tree nearby, no tent',
    body: 'A tent must sit directly beside a tree, so a cell with no adjacent tree can never hold one — mark it grass. Column 2\u2019s clue is 0: no tents in that column at all. Start marking grass here. On a real board, pick Grass to tap or drag across cells, or tap a satisfied clue to mark the remaining cells in its line.',
    marks: [
      G, G, G, E, E,
      E, E, E, E, E,
      G, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
    ],
    highlightCells: [0, 1, 2, 10],
  },
  {
    id: 'last-cell-in-row',
    title: 'A row that needs its last cell',
    body: 'Row 1 needs 1 tent, and only one cell in it can still hold a tent — so that cell must hold the tent. Tents cannot touch, even diagonally, so mark the empty cells around the new tent as grass. On a real board you would mark those grass cells yourself.',
    marks: [
      G, G, G, A, E,
      E, E, G, G, G,
      G, E, E, E, E,
      E, E, E, E, E,
      E, E, E, E, E,
    ],
    highlightCells: [3, 4, 7, 8, 9],
    rehearse: {
      cell: 3,
      value: A,
      hiddenCells: [3, 7, 8, 9],
      prompt: 'Try it: tap the highlighted cell to place its tent.',
      success: 'The tent sits beside a tree, and the empty cells touching it can now be marked as grass — tents cannot touch, even diagonally.',
    },
  },
  {
    id: 'cascading-counts',
    title: 'Counts cascade',
    body: 'Each tent changes the counts. Row 2 needs its one tent and has exactly one possible cell left, so that cell holds a tent. Column 4\u2019s count is already met by the tent in row 1, so its remaining cells are grass — and mark empty cells touching each new tent as grass too.',
    marks: [
      G, G, G, A, E,
      A, E, G, G, G,
      G, G, E, E, E,
      E, E, E, G, E,
      E, E, E, G, E,
    ],
    highlightCells: [5, 11, 18, 23],
  },
  {
    id: 'one-tree-one-cell',
    title: 'One tree, one possible cell',
    body: 'The tree in the bottom-right corner has only two neighbouring cells, and one is already grass — so its tent must go in the other. Every tree pairs with one tent beside it; here the pairing is proven, not guessed. Mark the remaining empty cells touching the new tent as grass.',
    marks: [
      G, G, G, A, E,
      A, E, G, G, G,
      G, G, E, E, G,
      E, E, E, G, A,
      E, E, E, G, E,
    ],
    highlightCells: [14, 19, 24],
    rehearse: {
      cell: 19,
      value: A,
      hiddenCells: [14, 19],
      prompt: 'Try it: tap the highlighted cell to place that tree\u2019s tent.',
      success: 'That tree had exactly one possible tent cell, so the placement is forced. Its empty neighbouring cells can be marked as grass.',
    },
    pairing: { tent: 19, tree: 24 },
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'Row 3 has only one possible cell left: column 3. That tent rules out column 3 in row 4, forcing row 4’s last tent into column 1. This in turn rules out column 1 in row 5, forcing its tent into column 3. Every tree now has its own tent, no tents touch, and every row and column count is met. On a real board, Hint explains a deduction and Check compares with the verified placement.',
    marks: [
      G, G, G, A, E,
      A, E, G, G, G,
      G, G, A, E, G,
      A, E, G, G, A,
      G, E, A, G, E,
    ],
    highlightCells: [3, 5, 12, 15, 19, 22],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const TENTS_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Tent', description: 'Pick Tent, then tap or drag to place tents. Keys 1 or T place a tent in the focused cell.' },
  { name: 'Grass', description: 'Optional note: no tent here. Keys 2 or G. Grass marks are never required to finish the board.' },
  { name: 'Erase', description: 'Clear a mark. Right-click erases while using a marking tool.' },
  { name: 'Met clue', description: 'When a row or column holds exactly its count, its clue becomes a button that grasses the line\u2019s remaining cells in one move.' },
  { name: 'Highlight', description: 'Select cells without changing their marks.' },
]
