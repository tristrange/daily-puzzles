/**
 * The Horse Enclosure first-run walkthrough: two compact certified practice
 * boards and a short sequence of steps verified against the same pure rules
 * engine the live game uses (`evaluate`, `escapeWitness`, `toggleWall` in
 * `enclosure.ts`).
 *
 * Both fixtures are synthetic, live entirely in this module, and are never
 * parsed, persisted or fetched. `enclosureWalkthrough.test.ts` proves they
 * match no published daily or preview board, and certifies every number the
 * steps quote by re-running the real engine (plus a brute-force optimum check
 * over every wall set within budget).
 *
 * Classic fixture (4×4, horse at cell 5, water at cells 7 and 8, wall budget
 * 6, optimal score 4):
 *
 *    0:·  1:·  2:·  3:·      · = grass
 *    4:·  5:H  6:·  7:≈      H = horse, ≈ = water
 *    8:≈  9:· 10:· 11:·
 *   12:· 13:· 14:· 15:·
 *
 * With no walls the horse steps straight up to the top edge (witness [5, 1]).
 * The taught plan walls [1, 2, 4, 11, 13, 14] — the water covers the other two
 * sides for free — enclosing the four interior cells [5, 6, 9, 10] for the
 * optimal score 4. Walling [1, 4, 6, 9] instead seals the horse in alone: also
 * a valid enclosure, scoring 1.
 *
 * Weighted fixture (5×5, horse at cell 12, land cells 6, 7, 11, 12, 18, 19,
 * wall budget 3, optimal score 9): cherry +5 at cell 7, bee −3 at cell 11,
 * portal A (cell 6) ↔ B (cell 18). With no walls the horse exits through the
 * portal — witness [12, 7, 6, 18, 19] with the portal hop 6→18 — reaching the
 * edge cell 19. Walling 19 encloses for 7 (5 area + 5 cherry − 3 bee); also
 * walling the bee's cell 11 covers the tile and cancels its penalty, reaching
 * the optimal 9 (4 area + 5 cherry). Portal endpoints can never be walled.
 *
 * The steps stage the mechanics deliberately: walls, budget, escape preview
 * and scoring on the classic board first; cherries, bees and the portal only
 * on the weighted board later. The optimization objective is taught as
 * "any valid enclosure can be submitted; higher scores rank first", with the
 * taught plan presented as one certified example — never as a mandatory
 * optimum. All state is in-memory; nothing here writes game progress, stats,
 * ranked attempts or scores.
 */

import { EnclosureGrid } from './enclosure'

export const ENCLOSURE_WALKTHROUGH_CLASSIC = new EnclosureGrid(4, [7, 8], 5, 6, 4)

/** Land cells on the weighted fixture; every other cell is water. */
const WEIGHTED_LAND = [6, 7, 11, 12, 18, 19]
const WEIGHTED_WATER = Array.from({ length: 25 }, (_, cell) => cell).filter((cell) => !WEIGHTED_LAND.includes(cell))

export const ENCLOSURE_WALKTHROUGH_WEIGHTED = new EnclosureGrid(5, WEIGHTED_WATER, 12, 3, 9, {
  version: 2,
  tiles: [[7, 5], [11, -3]],
  portal: [6, 18],
})

/** The certified wall plans the steps quote. */
export const ENCLOSURE_WALKTHROUGH_PLANS = {
  classicFirstWalls: [1, 2, 4],
  classicPlan: [1, 2, 4, 11, 13, 14],
  classicAlternative: [1, 4, 6, 9],
  classicEscape: [5, 1],
  weightedEscape: [12, 7, 6, 18, 19],
  weightedExitWall: [19],
  weightedPlan: [11, 19],
} as const

export type EnclosureWalkthroughBoard = 'classic' | 'weighted'

/** One rehearsal: the wall cells the learner toggles through the real `toggleWall`. */
export type EnclosureWalkthroughRehearsal = {
  readonly cells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type EnclosureWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** Which practice board this step uses. */
  readonly board: EnclosureWalkthroughBoard
  /** Snapshot walls visible from this step on. */
  readonly walls: readonly number[]
  /** One possible escape route, shown read-only (certified against `escapeWitness`). */
  readonly escapePath?: readonly number[]
  /** Cells the step draws attention to. */
  readonly highlightCells?: readonly number[]
  /** Cells providing evidence (water doing free blocking work, portal endpoints). */
  readonly supportCells?: readonly number[]
  /** Optional rehearsal: the walls the learner places. */
  readonly rehearse?: EnclosureWalkthroughRehearsal
  /** Mark the final step as a genuinely enclosed board. */
  readonly showEnclosed?: boolean
}

const PLANS = ENCLOSURE_WALKTHROUGH_PLANS

/**
 * The walkthrough steps (verified in enclosureWalkthrough.test.ts):
 *
 * 1. Meet the board — horse, water, wall budget and the goal.
 * 2. Escape route — no walls: the witness [5, 1] reaches the top edge.
 * 3. Place walls — rehearsal placing [1, 2, 4]; the reachable tint shrinks
 *    live but the horse still escapes.
 * 4. Enclosed — rehearsal completing the plan; score 4.
 * 5. The score objective — any valid enclosure submits; the alternative
 *    scores 1; the taught plan reaches the optimal 4 as one example.
 * 6. Weighted boards — cherries, bees and the portal, staged only here.
 * 7. Portal escape — the witness [12, 7, 6, 18, 19] exits through the portal.
 * 8. Wall the exit — rehearsal walling 19; enclosed, score 7.
 * 9. Cover the bee — rehearsal walling 11; the wall cancels the penalty,
 *    score 9 (the optimal).
 * 10. Solved — the finished plan shown whether or not the rehearsal was
 *     done, with the tools reference.
 */
export const ENCLOSURE_WALKTHROUGH_STEPS: readonly EnclosureWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    board: 'classic',
    walls: [],
    body: 'Guide the horse (the dark figure) without letting it reach any edge of the board. It moves up, down, left and right; water and walls block it. Tap grass cells to place walls — you have a budget of 6 on this practice board, and walls cannot go on water, the horse or portal endpoints. An enclosed meadow scores one point per reachable cell, horse included; an escaping horse scores zero.',
    highlightCells: [5],
    supportCells: [7, 8],
  },
  {
    id: 'escape-route',
    title: 'The horse escapes without walls',
    board: 'classic',
    walls: [],
    escapePath: PLANS.classicEscape,
    body: 'With no walls the horse walks straight up to the top edge — the numbered route shows one possible escape. Any open route from the horse to any edge cell means it escapes and scores zero, however much grass it can reach. On a real board, Show path reveals one possible escape route like this while the horse is escaping; wall edits recompute it.',
    highlightCells: PLANS.classicEscape,
  },
  {
    id: 'place-walls',
    title: 'Place walls to shrink the meadow',
    board: 'classic',
    walls: PLANS.classicFirstWalls,
    body: 'Walls block the horse like water does. The tinted cells are the meadow the horse can still reach — watch it shrink as walls go up. Three walls are not enough yet: the horse still slips around them to the right edge, so the board still reads Escaping. Keep going.',
    highlightCells: PLANS.classicFirstWalls,
    rehearse: {
      cells: PLANS.classicFirstWalls,
      prompt: 'Try it: tap the three ringed grass cells — row 1 column 2, row 1 column 3 and row 2 column 1 — to place walls, the same tap the real board uses.',
      success: 'Three walls placed. The reachable meadow shrank from 14 cells to 9 — but the horse still escapes around them, so the score stays zero.',
    },
  },
  {
    id: 'enclosed',
    title: 'Complete the enclosure',
    board: 'classic',
    walls: PLANS.classicPlan,
    body: 'The water at row 2 column 4 and row 3 column 1 already blocks two sides for free — walls only need to close the rest of the ring. Finish it and the horse is enclosed: no route to any edge. The meadow scores one point per reachable cell — four cells here, horse included. That is a valid result from the starting position, and any valid enclosure can be submitted.',
    supportCells: [7, 8],
    highlightCells: [11, 13, 14],
    rehearse: {
      cells: [11, 13, 14],
      prompt: 'Try it: tap the three remaining ringed cells — row 3 column 4, row 4 column 2 and row 4 column 3 — to close the ring.',
      success: 'Enclosed! Score 4: the horse reaches exactly the four interior cells and no edge. Six walls, within the budget of 6.',
    },
  },
  {
    id: 'score-objective',
    title: 'The objective: enclose, then score higher',
    board: 'classic',
    walls: PLANS.classicPlan,
    body: 'Any valid enclosure can be submitted — walling row 1 column 2, row 2 column 1, row 2 column 3 and row 3 column 2 instead seals the horse in alone, which also validates but scores only 1. Higher scores rank first: on a real daily board your first submitted score and time become your ranked result, and later improvements are personal best. The plan shown reaches this practice board’s optimal score of 4 — one certified example, not the only way to enclose.',
    highlightCells: PLANS.classicPlan,
  },
  {
    id: 'weighted-boards',
    title: 'Special boards: cherries, bees and portals',
    board: 'weighted',
    walls: [],
    body: 'Some boards add scored tiles and portals. A reachable cherry adds its bonus (+5 here) and a reachable bee subtracts its penalty (−3 here), on top of the one point per cell; a wall placed on a tile covers it and cancels its effect. Portal endpoints A and B connect in both directions — the horse can step from one to the other — and neither endpoint can ever hold a wall, so check for escapes at both ends.',
    highlightCells: [7, 11],
    supportCells: [6, 18],
  },
  {
    id: 'portal-escape',
    title: 'The portal opens an escape route',
    board: 'weighted',
    walls: [],
    escapePath: PLANS.weightedEscape,
    body: 'With no walls the horse exits through the portal: it walks to A (cell 6), crosses to B (cell 18) — the ringed badges mark the portal crossing — and steps onto the edge cell 19. Because neither portal endpoint can be walled, the escape must be blocked somewhere else. One possible route is shown; wall edits recompute it on a real board.',
    highlightCells: PLANS.weightedEscape,
    supportCells: [6, 18],
  },
  {
    id: 'wall-the-exit',
    title: 'Wall the exit',
    board: 'weighted',
    walls: PLANS.weightedExitWall,
    body: 'Walling the edge cell 19 closes the only route out: the horse is enclosed, reaching five cells. The score adds up the way the real board’s breakdown shows: 5 area + 5 cherry − 3 bee = 7, because the bee at row 3 column 2 is still reachable. This is already a valid enclosure that could be submitted.',
    highlightCells: [19],
    rehearse: {
      cells: PLANS.weightedExitWall,
      prompt: 'Try it: tap the ringed edge cell — row 4 column 5 — to wall the exit.',
      success: 'Enclosed! Score 7 = 5 area + 5 cherry − 3 bee. The breakdown under the board shows the same arithmetic the real board shows.',
    },
  },
  {
    id: 'cover-the-bee',
    title: 'Cover the bee to score higher',
    board: 'weighted',
    walls: PLANS.weightedPlan,
    body: 'A wall placed on a tile covers it and cancels its effect. Walling the bee’s cell removes the −3 penalty entirely: 4 area + 5 cherry = 9, this board’s optimal score. Other layouts still validate with lower scores — any valid enclosure can be submitted, and higher scores rank first. The plan shown is one certified example, not a mandatory optimum.',
    highlightCells: [11],
    supportCells: [7],
    rehearse: {
      cells: [11],
      prompt: 'Try it: tap the ringed bee cell — row 3 column 2 — to cover the tile with a wall.',
      success: 'Enclosed! Score 9 = 4 area + 5 cherry, with the bee covered by its wall. That reaches this practice board’s optimal score.',
    },
  },
  {
    id: 'solved',
    title: 'Enclosed — and scoring higher',
    board: 'weighted',
    walls: PLANS.weightedPlan,
    body: 'Enclosed with the bee covered: 4 area + 5 cherry = 9, this practice board’s optimal score. On a real board, any valid enclosure can be submitted and higher scores rank first — your first submitted score and time become your ranked result, and later improvements are personal best. After submitting, Show optimal solution displays a read-only verified best layout; several layouts may reach the optimal score.',
    highlightCells: PLANS.weightedPlan,
    showEnclosed: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const ENCLOSURE_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Tap to wall', description: 'Tap a grass cell to place or remove a wall. Water, the horse and portal endpoints cannot be walled.' },
  { name: 'Keyboard', description: 'Tab to a cell, then Enter or Space toggles its wall. On the real board, arrow keys move between cells.' },
  { name: 'Wall budget', description: 'Place up to the budget shown; remove a wall to place another.' },
  { name: 'Score', description: 'An enclosed meadow scores one per reachable cell; cherries add, bees subtract, and a wall on a tile cancels it.' },
  { name: 'Submit', description: 'Any valid enclosure can be submitted; higher scores rank first. Show path reveals one possible escape route while escaping.' },
  { name: 'Undo / Reset', description: 'Undo reverses the last wall; Reset clears the board.' },
]

/** The practice grid a step uses. */
export function enclosureWalkthroughGrid(step: EnclosureWalkthroughStep): EnclosureGrid {
  return step.board === 'weighted' ? ENCLOSURE_WALKTHROUGH_WEIGHTED : ENCLOSURE_WALKTHROUGH_CLASSIC
}

/**
 * The walls a step opens with: the snapshot minus the rehearsal's cells, so
 * the learner places the taught walls themselves. Steps without a rehearsal
 * open on their snapshot.
 */
export function enclosureWalkthroughInitial(step: EnclosureWalkthroughStep): readonly number[] {
  if (!step.rehearse) return [...step.walls]
  return step.walls.filter((cell) => !step.rehearse!.cells.includes(cell))
}

/**
 * Whether the live walls complete the step's rehearsal: every taught cell is
 * walled. Steps without a rehearsal are always complete.
 */
export function enclosureWalkthroughRehearsalComplete(step: EnclosureWalkthroughStep, walls: readonly number[]): boolean {
  if (!step.rehearse) return true
  return step.rehearse.cells.every((cell) => walls.includes(cell))
}
