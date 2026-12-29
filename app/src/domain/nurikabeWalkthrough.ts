/**
 * The Nurikabe first-run walkthrough: a compact certified 4×4 practice board
 * and a short sequence of logically forced deductions, verified against the
 * same public-clue deduction engine the live game uses for hints
 * (`nextNurikabeDeduction` in `nurikabeHints.ts`).
 *
 * The fixture is a 4×4 board with three numbered islands. It is not a daily
 * (7×7) or preview board and is never parsed, persisted or fetched — it lives
 * entirely in this module. Every mark shown in the walkthrough is proven by
 * `nextNurikabeDeduction` from the public clues alone (see
 * `nurikabeWalkthrough.test.ts`), never revealed from the solution. The final
 * position passes `isNurikabeSolved`, and `solveNurikabe` confirms the fixture
 * has exactly one solution.
 *
 * Board layout (row-major cell indices; numbers are island clues, · = unmarked):
 *
 *   0:·  1:·  2:·  3:·
 *   4:·  5:·  6:·  7:·
 *   8:·  9:2 10:· 11:2
 *  12:1 13:· 14:· 15:·
 *
 * The unique solution (≈ = sea, ■ = land):
 *
 *   ≈ ≈ ≈ ≈
 *   ≈ ■ ≈ ■
 *   ≈ ■ ≈ ■
 *   ■ ≈ ≈ ≈
 *
 * The deduction chain the engine produces from the initial board (13 steps)
 * groups into the stages below. Each stage covers steps that share the same
 * rule. `supportCells` are the evidence cells; `highlightCells` are the cells
 * the deduction acts on. Both are derived from actual engine metadata — the
 * tests verify every stage against the engine's proof.
 *
 * 1. Initial board — meet the clues, the sea and the island rules.
 * 2. Steps 0–1 (completed-island): the 1-island at cell 12 is complete at
 *    one cell, so its edge neighbours (8, 13) must be sea. Sea tap rehearsal.
 * 3. Step 2 (separate-islands): cell 10 touches both 2-islands — land there
 *    would merge them, so it must be sea.
 * 4. Step 3 (island-expansion): the 2-island at cell 9 needs one more land
 *    cell and has only one open way to grow — cell 5 must be land. Land tap
 *    rehearsal.
 * 5. Steps 4–6 (completed-island): the 2-island is now complete at two cells
 *    (5, 9), so its remaining edge neighbours (1, 4, 6) must be sea.
 * 6. Steps 7–9 (unreachable): no island can reach cells 0, 2, 3 within its
 *    required area — they must be sea.
 * 7. Step 10 (sea-square): three cells of a 2×2 square are sea, so the fourth
 *    (cell 7) must be land to prevent a solid sea square. Land tap rehearsal.
 * 8. Steps 11–12 (completed-island + unreachable): the last cells fall into
 *    place — cell 15 is sea (the 2-island at 11 is complete), cell 14 is
 *    sea (unreachable). Solved.
 */

import type { NurikabeBoard, NurikabeMark } from './nurikabe'

export const NURIKABE_WALKTHROUGH_BOARD: NurikabeBoard = {
  id: 'nurikabe-walkthrough',
  size: 4,
  clues: [
    0, 0, 0, 0,
    0, 0, 0, 0,
    0, 2, 0, 2,
    1, 0, 0, 0,
  ],
}

/**
 * One rehearsal: a tap the learner performs on the practice board. The
 * component applies the real `editNurikabeCell` transition, so the rehearsal
 * places exactly the mark the engine proves at that point.
 */
export type NurikabeWalkthroughRehearsal = {
  /** The cell to tap. */
  readonly cell: number
  /** The mark the rehearsal must place (1 = sea, 2 = land). */
  readonly value: 1 | 2
  /** Cells whose step value stays hidden until the rehearsal completes. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type NurikabeWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All cell marks visible from this step on (cumulative, row-major). 0 = unmarked, 1 = sea, 2 = land. */
  readonly marks: readonly NurikabeMark[]
  /** Cells the deduction acts on (newly marked sea or land). */
  readonly highlightCells?: readonly number[]
  /** Cells providing the evidence for the deduction. */
  readonly supportCells?: readonly number[]
  /** Optional rehearsal: a tap the learner performs. */
  readonly rehearse?: NurikabeWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const E = 0 satisfies NurikabeMark
const W = 1 satisfies NurikabeMark
const L = 2 satisfies NurikabeMark

/**
 * The walkthrough steps, mirroring the deduction chain
 * `nextNurikabeDeduction` produces from the initial board (verified in
 * nurikabeWalkthrough.test.ts). Every supportCells and highlightCells value
 * is derived from the engine's actual proof metadata.
 *
 * 1. Meet the board — clues, sea and island rules.
 * 2. Completed island — the 1-island's neighbours must be sea (sea tap
 *    rehearsal at cell 8).
 * 3. Separate islands — a cell touching two islands must be sea.
 * 4. Island expansion — the 2-island's only growth cell must be land (land
 *    tap rehearsal at cell 5).
 * 5. Completed island cascade — the finished 2-island's neighbours are sea.
 * 6. Unreachable — cells no island can reach must be sea.
 * 7. Sea square — the fourth cell of a 2×2 sea square must be land (land tap
 *    rehearsal at cell 7).
 * 8. Cascade to solved — the last cells fall into place.
 */
export const NURIKABE_WALKTHROUGH_STEPS: readonly NurikabeWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Shade cells to form one connected sea around numbered islands. Each island holds exactly one number, and its area equals that number. Islands cannot touch along an edge — diagonal contact is fine. The sea cannot contain a solid 2×2 square. Numbered cells are fixed land. Land dots are optional working notes — only the sea shading and the final island areas matter. On a real board, pick Sea or Land, then tap or drag to mark cells.',
    marks: [
      E, E, E, E,
      E, E, E, E,
      E, L, E, L,
      L, E, E, E,
    ],
    highlightCells: [9, 11, 12],
  },
  {
    id: 'completed-island',
    title: 'A completed island seals its edges',
    body: 'The island numbered 1 (bottom-left) is complete at exactly one cell — its area matches its clue. Every cell orthogonally adjacent to a finished island must be sea, because land there would enlarge the island past its number. Mark the cells above and right of the 1 as sea. On a real board, pick Sea and tap to shade.',
    marks: [
      E, E, E, E,
      E, E, E, E,
      W, L, E, L,
      L, W, E, E,
    ],
    supportCells: [12],
    highlightCells: [8, 13],
    rehearse: {
      cell: 8,
      value: W,
      hiddenCells: [8, 13],
      prompt: 'Try it: tap the highlighted cell to shade it as sea — the 1-island is complete, so its neighbours must be water.',
      success: 'The 1-island already has its full area of one cell. Any land touching it would enlarge it past its number, so both neighbours are sea.',
    },
  },
  {
    id: 'separate-islands',
    title: 'Islands cannot touch',
    body: 'The cell between the two 2-islands touches both of them. If it were land, it would join the two islands into one — but each island must hold exactly one number. So this cell must be sea, keeping the islands separate.',
    marks: [
      E, E, E, E,
      E, E, E, E,
      W, L, W, L,
      L, W, E, E,
    ],
    supportCells: [9, 11],
    highlightCells: [10],
  },
  {
    id: 'island-expansion',
    title: 'An island that must grow',
    body: 'The 2-island (row 3, column 2) needs one more land cell to reach its area of two. Its other neighbours are already sea or blocked, leaving exactly one cell where it can grow. That cell must be land. On a real board, pick Land and tap to mark it — land dots are optional notes that track your thinking.',
    marks: [
      E, E, E, E,
      E, L, E, E,
      W, L, W, L,
      L, W, E, E,
    ],
    supportCells: [8, 9, 10, 13],
    highlightCells: [5],
    rehearse: {
      cell: 5,
      value: L,
      hiddenCells: [5],
      prompt: 'Try it: tap the highlighted cell to mark it as land — the 2-island has only one way to reach its full area.',
      success: 'The 2-island needed exactly one more cell and had only one open neighbour, so that cell is forced to be land.',
    },
  },
  {
    id: 'completed-island-cascade',
    title: 'The finished island seals its edges',
    body: 'The 2-island now has both its cells (the clue and the land just marked). It is complete, so every remaining cell touching it must be sea — three more cells around it are shaded.',
    marks: [
      E, W, E, E,
      W, L, W, E,
      W, L, W, L,
      L, W, E, E,
    ],
    supportCells: [5, 9],
    highlightCells: [1, 4, 6],
  },
  {
    id: 'unreachable-cells',
    title: 'Cells no island can reach',
    body: 'The top row cells are cut off from every numbered island: reaching them would require more area than any island has left, or crossing sea that is already placed. Cells no island can reach must be sea — the top row is shaded.',
    marks: [
      W, W, W, W,
      W, L, W, E,
      W, L, W, L,
      L, W, E, E,
    ],
    supportCells: [9, 11, 12],
    highlightCells: [0, 2, 3],
  },
  {
    id: 'sea-square',
    title: 'No 2×2 sea square',
    body: 'Three cells of a 2×2 square are already sea (top-right area). If the fourth were also sea, they would form a solid 2×2 sea square — which Nurikabe forbids. So that cell must be land. On a real board, this is one of the most common forced moves.',
    marks: [
      W, W, W, W,
      W, L, W, L,
      W, L, W, L,
      L, W, E, E,
    ],
    supportCells: [2, 3, 6],
    highlightCells: [7],
    rehearse: {
      cell: 7,
      value: L,
      hiddenCells: [7],
      prompt: 'Try it: tap the highlighted cell to mark it as land — three sea cells around it would otherwise form a forbidden 2×2 square.',
      success: 'The other three cells in this 2×2 square are sea. Marking this one as land prevents the forbidden solid sea square.',
    },
  },
  {
    id: 'cascade-to-solved',
    title: 'Cascade to solved',
    body: 'The land just placed completes the second 2-island, so its remaining neighbour must be sea. The last unmarked cell can no longer be reached by any island, so it is sea too. One connected sea, every island at its numbered area, no touching islands, no 2×2 sea. On a real board, Hint explains a deduction and Check compares with the verified solution.',
    marks: [
      W, W, W, W,
      W, L, W, L,
      W, L, W, L,
      L, W, W, W,
    ],
    highlightCells: [14, 15],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const NURIKABE_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Sea', description: 'Pick Sea (1 or S), then tap or drag to shade cells. The sea must form one connected area.' },
  { name: 'Land', description: 'Pick Land (2 or L) to dot cells you think belong to an island. Land dots are optional working notes.' },
  { name: 'Erase', description: 'Clear a mark (0, Delete or Backspace). Right-click erases with any tool.' },
  { name: 'Keyboard', description: 'Arrow keys move; 1/S shades sea, 2/L marks land, 0/Delete erases; Enter or Space uses the picker; H asks for a hint.' },
  { name: 'Island inspection', description: 'Tap a numbered clue to inspect its island: the count tracks your marked land against the clue target.' },
  { name: 'Hint', description: 'Explains a forced deduction from the public rules, with the target and supporting cells highlighted.' },
]
