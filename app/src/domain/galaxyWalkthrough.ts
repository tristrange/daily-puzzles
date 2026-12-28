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
 * (3,4) and (6,4) — on the left edge, an internal vertical edge, and an
 * internal grid intersection respectively.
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
    body: 'Each circle is the centre of its own galaxy. Draw walls along the grid lines to split the board into galaxies — one circle each. Tap or drag on a line between two cells to place a wall.',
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
    body: 'Every galaxy holds exactly one circle. Cells touching different circles can never share a galaxy, so walls go between them. These four walls are forced.',
    walls: ['4:5', '5:6', '8:9', '9:10'],
    highlightEdges: ['4:5', '5:6', '8:9', '9:10'],
    rehearse: {
      edge: '5:6',
      prompt: 'Try it: tap the line between the two highlighted cells to draw a wall.',
      success: 'That wall separates circle 2\u2019s cells from circle 3\u2019s cells. Each galaxy needs its own circle.',
    },
  },
  {
    id: 'half-turn-symmetry',
    title: 'Half-turn symmetry',
    body: 'Each galaxy must look identical after a 180° turn around its circle. Cell 2\u2019s half-turn partner around the right circle is cell 15, so they belong together — forcing walls above and below.',
    walls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14'],
    highlightEdges: ['1:2', '13:14'],
    highlightCells: [2, 15],
    highlightCentres: [2],
  },
  {
    id: 'off-the-board',
    title: 'When the half-turn lands off the board',
    body: 'Cell 1\u2019s half-turn partner around the left circle would land off the board, so that circle cannot take it. Only the middle circle remains — forcing the last two walls.',
    walls: ['4:5', '5:6', '8:9', '9:10', '1:2', '13:14', '0:1', '12:13'],
    highlightEdges: ['0:1', '12:13'],
    highlightCells: [0, 1, 12, 13],
    highlightCentres: [0, 1],
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'Every galaxy is connected, holds exactly one circle, and matches itself after a half-turn. The green shading marks each completed galaxy. This is what a finished Galaxies board looks like — now try the real puzzle!',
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
