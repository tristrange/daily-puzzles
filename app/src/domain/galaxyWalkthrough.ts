/**
 * The Galaxies first-run walkthrough: a small certified practice board and a
 * short sequence of logically forced wall placements, verified against the
 * same public-clue deduction engine the live game uses for hints.
 *
 * The fixture is a 4×4 board with three circles. It is not a daily board and
 * shares no schema with published puzzles — it lives entirely in this module.
 * Every wall shown in the walkthrough is proven by `findGalaxyLogicHint`
 * from the public circles alone (see `galaxyWalkthrough.test.ts`), never
 * revealed from the solution. The final partition passes `checkGalaxies`.
 *
 * Board layout (row-major cell indices, owner per cell in the unique solution):
 *
 *   0:0  1:1  2:2  3:2
 *   4:0  5:1  6:2  7:2
 *   8:0  9:1 10:2 11:2
 *  12:0 13:1 14:2 15:2
 *
 * Three vertical galaxies: circle 0 owns column 0, circle 1 owns column 1,
 * circle 2 owns columns 2–3. Circles sit at doubled coordinates (1,4),
 * (3,4) and (6,4) — the first two lie on horizontal grid edges, the third on an
 * internal grid intersection.
 */

import type { GalaxyBoard } from './galaxies'

export const GALAXY_WALKTHROUGH_BOARD: GalaxyBoard = {
  size: 4,
  centres: [[1, 4], [3, 4], [6, 4]],
}

/** The unique solution, derived from the public-clue deduction engine. */
export const GALAXY_WALKTHROUGH_SOLUTION: readonly number[] = [
  0, 1, 2, 2,
  0, 1, 2, 2,
  0, 1, 2, 2,
  0, 1, 2, 2,
]

/**
 * One step of the guided walkthrough. `walls` is cumulative: every wall
 * listed is visible from this step onward. Each step's newly added walls are
 * exactly the walls `findGalaxyLogicHint` proves forced at that point.
 */
export type GalaxyWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All walls visible at this step (cumulative from earlier steps). */
  readonly walls: readonly string[]
  /** Cells to draw attention to (e.g. cells touching a circle). */
  readonly highlightCells?: readonly number[]
  /** Edges to draw attention to (e.g. the wall about to be placed). */
  readonly highlightEdges?: readonly string[]
  /** Circle indices to draw attention to. */
  readonly highlightCentres?: readonly number[]
  /** Show the green completed-region shading (final step only). */
  readonly showComplete?: boolean
  /** Optional rehearsal: the learner taps this edge to place the wall. */
  readonly rehearse?: {
    readonly edge: string
    readonly prompt: string
    readonly success: string
  }
}

/**
 * The walkthrough steps. The wall groupings mirror the deduction chain the
 * public-clue engine produces:
 *
 * 1. Empty board — meet the circles.
 * 2. Footprint — cells touching a circle must stay with it.
 * 3. One circle per galaxy — walls between cells touching different circles.
 * 4. Half-turn symmetry — 180° rotation forces the next pair of walls.
 * 5. Off the board — a half-turn partner off the board rules a circle out.
 * 6. Solved — every galaxy connected, one circle, half-turn symmetric.
 */
export const GALAXY_WALKTHROUGH_STEPS: readonly GalaxyWalkthroughStep[] = [
  {
    id: 'meet-circles',
    title: 'Meet the circles',
    body: 'Each circle is the centre of its own galaxy. Draw walls along the grid lines to split the board into galaxies — one circle each. Tap or drag along grid lines to draw walls; start on a wall to erase it.',
    walls: [],
    highlightCentres: [0, 1, 2],
  },
  {
    id: 'footprint',
    title: 'Cells touching a circle stay together',
    body: 'The highlighted cells each touch a circle. They must belong to that circle\u2019s galaxy — no wall can separate them from it. These cells are your starting clues.',
    walls: [],
    highlightCells: [4, 5, 6, 7, 8, 9, 10, 11],
    highlightCentres: [0, 1, 2],
  },
  {
    id: 'one-circle-per-galaxy',
    title: 'One circle per galaxy',
    body: 'The highlighted squares touch different circles. Each galaxy holds just one circle, so draw a wall between them. The other three walls follow the same rule.',
    walls: ['4:5', '5:6', '8:9', '9:10'],
    highlightEdges: ['4:5', '5:6', '8:9', '9:10'],
    highlightCells: [5, 6],
    rehearse: {
      edge: '5:6',
      prompt: 'Try it: tap the line between the two highlighted cells to draw a wall.',
      success: 'That wall separates circle 2\u2019s cells from circle 3\u2019s cells. Each galaxy needs its own circle.',
    },
  },
  {
    id: 'half-turn-symmetry',
    title: 'Half-turn symmetry',
    body: 'Turn a galaxy 180° around its circle: every square needs a matching square inside the board. The top and bottom squares in column 2 fit only the middle circle. Both right-hand corners fit only the right circle, and their partners are in column 3. So extend the wall between these columns.',
    walls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14'],
    highlightEdges: ['1:2', '13:14'],
    highlightCells: [1, 2, 3, 13, 14, 15],
    highlightCentres: [1, 2],
  },
  {
    id: 'off-the-board',
    title: 'When the half-turn lands off the board',
    body: 'Look at the left-hand corners. Turning them around the right circle lands off the board; turning them around the middle circle lands in column 3, which already belongs to the right circle. Only the left circle can take them. Add the final two walls.',
    walls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14', '0:1', '12:13'],
    highlightEdges: ['0:1', '12:13'],
    highlightCells: [0, 1, 2, 12, 13, 14],
    highlightCentres: [0, 1],
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'Every square is in one connected galaxy with one circle, and a half-turn keeps each shape unchanged. The green shading marks completed shapes. On a real board, hover over a circle to check where its matching squares fit; tap or click it to mirror wall edits.',
    walls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14', '0:1', '12:13'],
    showComplete: true,
  },
]

/** The board-mode tools, shown as an optional reference in the walkthrough. */
export const GALAXY_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Walls', description: 'Draw and erase walls. This is how you solve the puzzle.' },
  { name: 'Ownership', description: 'Optional notes: mark which cells belong to which circle.' },
  { name: 'Cross out', description: 'Optional notes: mark an edge as a known non-wall.' },
  { name: 'Erase notes', description: 'Remove a note without touching walls.' },
]
