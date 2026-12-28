/**
 * The Train Tracks first-run walkthrough: a compact certified practice board
 * and a short sequence of logically forced deductions, verified against the
 * same public-clue deduction engine the live game uses for hints
 * (`findTrackHint` in `trackHints.ts`).
 *
 * The fixture is a 5×5 board with two given edge ends. It is not a daily
 * board and shares no schema with published puzzles — it lives entirely in
 * this module. Every mark shown in the walkthrough is proven by
 * `findTrackHint` from the public clues alone (see
 * `tracksWalkthrough.test.ts`), never revealed from the solution. The final
 * position passes `isTracksSolved`, and `solveTracks` confirms the fixture
 * has exactly one solution.
 *
 * Board layout (row-major cell indices; the unique solution's piece per cell):
 *
 *   0:·  1:│  2:·  3:·  4:·     · = empty, │ = vertical (piece 2)
 *   5:·  6:│  7:·  8:·  9:·     ─ = horizontal (1), └ = north+east (3)
 *  10:· 11:└ 12:─ 13:┐ 14:·     ┐ = south+west (5)
 *  15:· 16:· 17:· 18:│ 19:·
 *  20:· 21:· 22:· 23:└ 24:─
 *
 * The route enters at the top of cell 1 (given vertical, north arm off the
 * grid) and leaves at the right of cell 24 (given horizontal, east arm off
 * the grid). Row clues 1,1,3,1,2; column clues 0,3,1,3,1.
 *
 * The deduction chain the engine produces from the empty board (29 hints)
 * groups into the steps below: lines already full or zero (crosses), a line
 * needing every remaining cell (? marks), cascading counts plus the given
 * connection forcing the cell below it, and finally the six forced pieces —
 * which the learner can lay with one real route drag (the rehearsal path
 * `[6, 11, 12, 13, 18, 23, 24]` fed through `applyRouteStroke` yields exactly
 * the forced pieces, endpoints included, because the stroke ends on a given).
 */

import { TrackGrid } from './tracks'
import { CROSS, MAYBE } from './tracksGame'

const GIVENS = Array<number>(25).fill(0)
GIVENS[1] = 2 // (0,1): vertical given, north end off the grid.
GIVENS[24] = 1 // (4,4): horizontal given, east end off the grid.

export const TRACKS_WALKTHROUGH_GRID = new TrackGrid(
  5,
  5,
  [1, 1, 3, 1, 2],
  [0, 3, 1, 3, 1],
  GIVENS,
)

/** One rehearsal: a single move the learner can perform on the practice board. */
export type TracksWalkthroughRehearsal =
  | {
      readonly kind: 'tap'
      /** The cell to tap; activating it paints `value` with the real `paintBrush`. */
      readonly cell: number
      readonly value: number
      /** Cells whose step value stays hidden (showing the previous step's value) until the rehearsal is done. */
      readonly hiddenCells: readonly number[]
      readonly prompt: string
      readonly success: string
    }
  | {
      readonly kind: 'drag'
      /** The route path to drag, oldest cell first; committed with the real `applyRouteStroke`. */
      readonly path: readonly number[]
      readonly hiddenCells: readonly number[]
      readonly prompt: string
      readonly success: string
    }

export type TracksWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All cell values visible from this step on (cumulative, row-major). */
  readonly pieces: readonly number[]
  /** Cells to draw attention to. */
  readonly highlightCells?: readonly number[]
  /** Optional rehearsal: one isolated move the learner performs. */
  readonly rehearse?: TracksWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const X = CROSS
const Q = MAYBE

/**
 * The walkthrough steps, mirroring the deduction chain `findTrackHint`
 * produces from the empty board:
 *
 * 1. Empty board — meet the two given ends and the counts.
 * 2. Lines already full or zero — ten crosses.
 * 3. A line needing every remaining cell — three ? marks (tap rehearsal).
 * 4. Cascading counts and the given connection — crosses and ? marks.
 * 5. The six forced pieces — laid by one real route drag (drag rehearsal).
 * 6. Solved — the completed board, shown whether or not the drag was done.
 */
export const TRACKS_WALKTHROUGH_STEPS: readonly TracksWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Two given pieces mark the ends of the route: one leaves the top edge, one leaves the right edge. Build one continuous track between them — every arm must meet a matching arm, with no closed loops. The numbers beside each row and column count the cells that line occupies; meet every count exactly. Given pieces cannot be changed.',
    pieces: [
      0, 2, 0, 0, 0,
      0, 0, 0, 0, 0,
      0, 0, 0, 0, 0,
      0, 0, 0, 0, 0,
      0, 0, 0, 0, 1,
    ],
    highlightCells: [1, 24],
  },
  {
    id: 'lines-already-decided',
    title: 'Lines that are already decided',
    body: 'Row 1 already holds its one track cell — the given end at the top. Column 1\u2019s clue is 0: no track enters that column at all. Column 5\u2019s count is met by the given end at the bottom right. A full or zero line has no room for more track. Start crossing out its empty cells. On a real board, tapping a satisfied clue marks the rest of that line in one move.',
    pieces: [
      X, 2, X, X, X,
      X, 0, 0, 0, X,
      X, 0, 0, 0, X,
      X, 0, 0, 0, 0,
      X, 0, 0, 0, 1,
    ],
    highlightCells: [1, 5, 10, 15, 20, 24],
  },
  {
    id: 'every-remaining-cell',
    title: 'A line that needs every remaining cell',
    body: 'Row 3 needs 3 track cells, and only three cells in it can still hold track — so all three must be used. A ? marks a cell the track must pass through whose direction is not decided yet. On a real board, a tap with the pencil places exactly this mark; it counts towards the row and column totals but needs a direction before the route can finish.',
    pieces: [
      X, 2, X, X, X,
      X, 0, 0, 0, X,
      X, Q, Q, Q, X,
      X, 0, 0, 0, 0,
      X, 0, 0, 0, 1,
    ],
    highlightCells: [11, 12, 13],
    rehearse: {
      kind: 'tap',
      cell: 12,
      value: Q,
      hiddenCells: [12],
      prompt: 'Try it: tap the middle highlighted cell to place a ? — the same mark a pencil tap places on a real board.',
      success: 'That ? commits the cell to the route without choosing a direction — exactly what a pencil tap does on a real board.',
    },
  },
  {
    id: 'cascading-counts',
    title: 'Counts cascade and connections force track',
    body: 'Finish crossing out column 5. Each new mark changes the counts. The ? in row 3 fills column 3\u2019s count, so the rest of that column is crossed out. The given end at the top has an arm pointing down: the cell below must meet it, so that cell holds track (?). That fills row 2 and column 2, so cross out their remaining empty cells. Rows 4 and 5 each need exactly their last remaining cells.',
    pieces: [
      X, 2, X, X, X,
      X, Q, X, X, X,
      X, Q, Q, Q, X,
      X, X, X, Q, X,
      X, X, X, Q, 1,
    ],
    highlightCells: [1, 6, 18, 23],
  },
  {
    id: 'draw-the-route',
    title: 'Draw the route',
    body: 'Every ? now has exactly one shape that meets its neighbours. On a real board you would drag with the pencil: the app infers each piece from the direction you drag — straights and bends alike — and one drag is one undo. Try it here: drag from the ? below the top end, through each highlighted cell, to the given end at the bottom right. Or choose Next to see the finished route.',
    pieces: [
      X, 2, X, X, X,
      X, 2, X, X, X,
      X, 3, 1, 5, X,
      X, X, X, 2, X,
      X, X, X, 3, 1,
    ],
    highlightCells: [6, 11, 12, 13, 18, 23, 24],
    rehearse: {
      kind: 'drag',
      path: [6, 11, 12, 13, 18, 23, 24],
      hiddenCells: [6, 11, 12, 13, 18, 23],
      prompt: 'Try it: press on the first highlighted cell and drag through every highlighted cell to the last one.',
      success: 'The drag laid the whole remaining route — every piece inferred from your drag direction, ending on the given end. On a real board, drag back over a route to retract it.',
    },
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'One continuous route between the two given ends, every arm met, every row and column count exact. The × marks were working notes; the ? marks are now real pieces. On a real board, Hint explains a deduction from the counts and connections, and Check compares your board with the verified route.',
    pieces: [
      X, 2, X, X, X,
      X, 2, X, X, X,
      X, 3, 1, 5, X,
      X, X, X, 2, X,
      X, X, X, 3, 1,
    ],
    highlightCells: [1, 6, 11, 12, 13, 18, 23, 24],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const TRACKS_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Track pieces', description: 'Pick a straight or turn from the picker, then tap or drag to place it. Keys 1–6 place pieces directly.' },
  { name: 'Pencil drag', description: 'Drag through adjacent cells to lay track directly; each piece is inferred from your direction. Drag back to retract.' },
  { name: 'Pencil tap (?)', description: 'A tap with the pencil places an undecided mark: track here, direction not chosen yet.' },
  { name: 'Cross (×)', description: 'Optional note: no track here. Crosses never count towards the totals.' },
  { name: 'Met clue', description: 'Tap a row or column clue when its count is met to cross out all remaining empty cells in that line.' },
  { name: 'Eraser', description: 'Clear a cell. Right-click erases with any tool selected.' },
]
