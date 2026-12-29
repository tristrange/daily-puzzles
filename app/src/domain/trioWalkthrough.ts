/**
 * The Trio first-run walkthrough: a certified 9×9 practice board and a short
 * sequence of logically forced deductions, verified against the same
 * public-clue deduction engine the live game uses for hints (`deduceTrio` in
 * `trioHints.ts`).
 *
 * Trio boards are fixed at 9×9 (enforced by `TRIO_LINES` and the parse
 * checks in `trio.ts`), so the practice fixture uses the full size with a
 * sparse set of givens and link clues. It is not a daily or preview board
 * and is never parsed, persisted or fetched — it lives entirely in this
 * module. Every symbol shown in the walkthrough is proven by `deduceTrio`
 * from the public clues alone (see `trioWalkthrough.test.ts`), never revealed
 * from the solution. The final position passes `isTrioSolved`, and `solveTrio`
 * confirms the fixture has exactly one solution.
 *
 * Board layout (row-major cell indices; ☀ = sun/1, ☾ = moon/2, ★ = star/3,
 * · = empty non-given). Givens are marked with their symbol; the unique
 * solution fills every cell:
 *
 *   · ★ ·  · · ★  ★ ☾ ·      row 1: givens at 1,5,6,7
 *   · ★ ☾  ☾ · ★  ★ ☾ ·      row 2: givens at 10,11,12,14,15,16
 *   ☾ ☾ ·  · · ☾  · · ·      row 3: givens at 18,19,23
 *   ☀ ☀ ·  · · ☾  · ☾ ·      row 4: givens at 27,28,32,34
 *   ☀ ☾ ·  ☾ · ·  ☾ · ·      row 5: givens at 36,37,39,42
 *   · · ★  · · ·  · · ·      row 6: given at 47
 *   ☾ · ·  ☀ ☀ ·  · · ·      row 7: givens at 54,57,58
 *   · ☾ ·  · ★ ·  · · ·      row 8: givens at 64,67
 *   · · ·  · · ·  · · ·      row 9: no givens
 *
 * Link clues (= same, × different):
 *   - cells 20-29 (vertical, r3c3=r4c3): =
 *   - cells 20-21 (horizontal, r3c3×r3c4): ×
 *   - cells 21-30 (vertical, r3c4=r4c4): =
 *   - cells 2-3 (horizontal, r1c3×r1c4): ×
 *
 * The deduction chain `deduceTrio` produces from the givens (104 steps:
 * 54 placements, 50 candidate eliminations) groups into the six teaching
 * stages below. Each stage covers engine steps that share the same rule
 * family. `supportCells` are the evidence cells (the line or linked pair
 * providing the proof); `highlightCells` are the cells the deduction acts on.
 * Both are derived from actual engine metadata — the tests verify every
 * stage against the engine's proof.
 *
 * 1. Empty board (givens + link clues only) — meet the symbols, quotas,
 *    no-three rule and link clues.
 * 2. Engine steps 0–18 (row-count): rows that already hold three of a symbol
 *    eliminate it from their remaining cells (row 1 stars, row 3 moons,
 *    row 5 moons); a row needing three of a symbol with only three cells
 *    left forces them (row 2 suns at 9, 13, 17). Sun tap rehearsal.
 * 3. Engine steps 19–32 (column-count): the same quota logic down columns —
 *    column 1 already holds three suns, forcing moon at 0 and stars at
 *    45, 63, 72.
 * 4. Engine steps 33–38 (no-three): two adjacent identical symbols forbid
 *    a third in the line — forcing suns at 24 and 46.
 * 5. Engine steps 39–42 (same/different): the = clue between cells 20-29
 *    forces matching stars; the × clue between 20-21 forces a different
 *    symbol (sun at 21); the = clue between 21-30 forces a matching sun
 *    at 30. Star tap rehearsal on the = clue.
 * 6. Engine steps 43–103 (cascade): each placement enables further quota,
 *    no-three and relation deductions until the board solves.
 */

import type { TrioBoard, TrioRelation, TrioValue } from './trio'

/** The unique solution grid, row-major. 1 = sun, 2 = moon, 3 = star. */
const SOLUTION: readonly TrioValue[] = [
  2, 3, 1, 2, 1, 3, 3, 2, 1,
  1, 3, 2, 2, 1, 3, 3, 2, 1,
  2, 2, 3, 1, 3, 2, 1, 1, 3,
  1, 1, 3, 1, 2, 2, 3, 2, 3,
  1, 2, 1, 2, 3, 3, 2, 3, 1,
  3, 1, 3, 3, 2, 1, 2, 1, 2,
  2, 3, 2, 1, 1, 2, 1, 3, 3,
  3, 2, 1, 3, 3, 1, 2, 1, 2,
  3, 1, 2, 3, 2, 1, 1, 3, 2,
]

/** Cells holding a given symbol (corner-dot cells in the live game). */
const GIVEN_CELLS: readonly number[] = [
  1, 5, 6, 7, 10, 11, 12, 14, 15, 16, 18, 19, 23, 27, 28, 32, 34, 36, 37, 39, 42, 47, 54, 57, 58, 64, 67,
]

/** Link clues between orthogonally adjacent cells. */
const RELATIONS: readonly TrioRelation[] = [
  { first: 20, second: 29, kind: 'same' },
  { first: 20, second: 21, kind: 'different' },
  { first: 21, second: 30, kind: 'same' },
  { first: 2, second: 3, kind: 'different' },
]

const GIVENS: TrioValue[] = Array<TrioValue>(81).fill(0)
for (const cell of GIVEN_CELLS) GIVENS[cell] = SOLUTION[cell]!

export const TRIO_WALKTHROUGH_BOARD: TrioBoard = {
  id: 'trio-walkthrough',
  givens: GIVENS,
  relations: RELATIONS,
}

/**
 * One rehearsal: a tap the learner performs on the practice board. The
 * component applies the real `editTrio` transition, so the rehearsal places
 * exactly the symbol the engine proves at that point.
 */
export type TrioWalkthroughRehearsal = {
  /** The cell to tap. */
  readonly cell: number
  /** The symbol the rehearsal must place (1 = sun, 2 = moon, 3 = star). */
  readonly value: TrioValue
  /** Cells whose step value stays hidden until the rehearsal completes. */
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type TrioWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** All cell values visible from this step on (cumulative, row-major). 0 = empty. */
  readonly cells: readonly TrioValue[]
  /** Cells the deduction acts on (newly placed symbols). */
  readonly highlightCells?: readonly number[]
  /** Cells providing the evidence for the deduction (the line or linked pair). */
  readonly supportCells?: readonly number[]
  /** Optional rehearsal: a tap the learner performs. */
  readonly rehearse?: TrioWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const E = 0 satisfies TrioValue
const S = 1 satisfies TrioValue
const M = 2 satisfies TrioValue
const T = 3 satisfies TrioValue

/**
 * The walkthrough steps, mirroring the deduction chain `deduceTrio` produces
 * from the givens (verified in trioWalkthrough.test.ts). Every supportCells
 * and highlightCells value is derived from the engine's actual proof metadata.
 *
 * 1. Meet the board — givens, link clues and the four rules.
 * 2. Row quotas — rows that already hold three of a symbol eliminate it;
 *    a row with only three cells left for three needed symbols forces them
 *    (sun tap rehearsal at cell 9).
 * 3. Column quotas — the same logic down columns (column 1 forces moon at
 *    cell 0 and stars at 45, 63, 72).
 * 4. No-three — two adjacent identical symbols forbid a third (suns forced
 *    at cells 24 and 46).
 * 5. Link clues — = forces matching symbols (stars at 20, 29), × forces
 *    different (sun at 21), = again (sun at 30). Star tap rehearsal at 20.
 * 6. Cascade to solved — the remaining deductions fall into place.
 */
export const TRIO_WALKTHROUGH_STEPS: readonly TrioWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Fill the grid with suns, moons and stars — exactly three of each in every row and every column. No three identical symbols may sit consecutively, horizontally or vertically. An = between cells requires matching symbols; a × requires different ones. Corner-dot cells are givens and cannot be changed. On a real board, pick a symbol then tap or drag to place it; tapping the same symbol clears it.',
    cells: [
      E, T, E, E, E, T, T, M, E,
      E, T, M, M, E, T, T, M, E,
      M, M, E, E, E, M, E, E, E,
      S, S, E, E, E, M, E, M, E,
      S, M, E, M, E, E, M, E, E,
      E, E, T, E, E, E, E, E, E,
      M, E, E, S, S, E, E, E, E,
      E, M, E, E, T, E, E, E, E,
      E, E, E, E, E, E, E, E, E,
    ],
    highlightCells: [1, 5, 6, 7, 20, 21, 29, 30],
  },
  {
    id: 'row-quotas',
    title: 'Rows that are already full — or nearly',
    body: 'Row 1 already holds three stars (the ★ givens), so no other cell in row 1 can be a star. Row 3 already holds three moons, and row 5 too — same rule. But row 2 needs three suns and only three of its cells can still hold one, so those cells are forced: they must be suns. On a real board, pick Sun and tap to place it.',
    cells: [
      E, T, E, E, E, T, T, M, E,
      S, T, M, M, S, T, T, M, S,
      M, M, E, E, E, M, E, E, E,
      S, S, E, E, E, M, E, M, E,
      S, M, E, M, E, E, M, E, E,
      E, E, T, E, E, E, E, E, E,
      M, E, E, S, S, E, E, E, E,
      E, M, E, E, T, E, E, E, E,
      E, E, E, E, E, E, E, E, E,
    ],
    supportCells: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    highlightCells: [9, 13, 17],
    rehearse: {
      cell: 9,
      value: S,
      hiddenCells: [9, 13, 17],
      prompt: 'Try it: tap the highlighted cell to place a sun — row 2 needs three suns and this is one of only three cells that can hold one.',
      success: 'Row 2 needed three suns and had exactly three cells left for them, so all three are forced. The other two fill in too.',
    },
  },
  {
    id: 'column-quotas',
    title: 'The same logic down a column',
    body: 'Column 1 already holds three suns (the ☀ givens in rows 4 and 5, plus the sun just placed in row 2). No other cell in column 1 can be a sun. With suns eliminated, column 1 needs three moons and three stars from its remaining cells — and the deductions cascade: the top cell must be a moon, and the three bottom cells must be stars.',
    cells: [
      M, T, E, E, E, T, T, M, E,
      S, T, M, M, S, T, T, M, S,
      M, M, E, E, E, M, E, E, E,
      S, S, E, E, E, M, E, M, E,
      S, M, E, M, E, E, M, E, E,
      T, E, T, E, E, E, E, E, E,
      M, E, E, S, S, E, E, E, E,
      T, M, E, E, T, E, E, E, E,
      T, E, E, E, E, E, E, E, E,
    ],
    supportCells: [0, 9, 18, 27, 36, 45, 54, 63, 72],
    highlightCells: [0, 45, 63, 72],
  },
  {
    id: 'no-three-rule',
    title: 'No three in a row',
    body: 'Two suns sit side by side in row 4 (the ☀☀ givens), so the cell after them cannot be a sun — three in a row is forbidden. The same rule applies vertically: two stars stacked in column 2 means the cell below them cannot be a star. These eliminations force new placements: a sun at row 3 column 7 and a sun at row 6 column 2.',
    cells: [
      M, T, E, E, E, T, T, M, E,
      S, T, M, M, S, T, T, M, S,
      M, M, E, E, E, M, S, E, E,
      S, S, E, E, E, M, E, M, E,
      S, M, E, M, E, E, M, E, E,
      T, S, T, E, E, E, E, E, E,
      M, E, E, S, S, E, E, E, E,
      T, M, E, E, T, E, E, E, E,
      T, E, E, E, E, E, E, E, E,
    ],
    supportCells: [27, 28, 29, 45, 46, 47],
    highlightCells: [24, 46],
  },
  {
    id: 'link-clues',
    title: 'Link clues: = and ×',
    body: 'The = between row 3 column 3 and row 4 column 3 means those cells must match. With the no-three and quota deductions so far, both are forced to be stars. The × beside row 3 column 3 means its right neighbour must differ — forced to a sun. And the = below that sun forces row 4 column 4 to match it. On a real board, these clues are drawn between the cells.',
    cells: [
      M, T, E, E, E, T, T, M, E,
      S, T, M, M, S, T, T, M, S,
      M, M, T, S, E, M, S, E, E,
      S, S, T, S, E, M, E, M, E,
      S, M, E, M, E, E, M, E, E,
      T, S, T, E, E, E, E, E, E,
      M, E, E, S, S, E, E, E, E,
      T, M, E, E, T, E, E, E, E,
      T, E, E, E, E, E, E, E, E,
    ],
    supportCells: [20, 21, 29, 30],
    highlightCells: [20, 21, 29, 30],
    rehearse: {
      cell: 20,
      value: T,
      hiddenCells: [20, 21, 29, 30],
      prompt: 'Try it: tap the highlighted cell to place a star — the = clue links it to the cell below, and both are forced to match.',
      success: 'The = clue forced both linked cells to the same symbol. The × clue next to it forced a different symbol, and the second = forced another match.',
    },
  },
  {
    id: 'cascade-to-solved',
    title: 'Cascade to solved',
    body: 'Each new symbol eliminates candidates in its row and column, triggers no-three rules and propagates through link clues. Those eliminations force more symbols, which force more eliminations — the whole board cascades to a finish. Three of each symbol in every row and column, no three identical in a line, every = and × satisfied. On a real board, Hint explains a forced deduction and Check compares with the verified solution.',
    cells: [
      M, T, S, M, S, T, T, M, S,
      S, T, M, M, S, T, T, M, S,
      M, M, T, S, T, M, S, S, T,
      S, S, T, S, M, M, T, M, T,
      S, M, S, M, T, T, M, T, S,
      T, S, T, T, M, S, M, S, M,
      M, T, M, S, S, M, S, T, T,
      T, M, S, T, T, S, M, S, M,
      T, S, M, T, M, S, S, T, M,
    ],
    highlightCells: [2, 3, 4, 8, 22, 25, 26, 31, 33, 35, 38, 40, 41, 43, 44, 48, 49, 50, 51, 52, 53, 55, 56, 59, 60, 61, 62, 65, 66, 68, 69, 70, 71, 73, 74, 75, 76, 77, 78, 79, 80],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const TRIO_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Symbol picker', description: 'Pick Sun, Moon, Star or Erase, then tap or drag across cells. Tapping the same symbol clears it.' },
  { name: 'Notes', description: 'Toggle Notes (N) to pencil-mark possible symbols in empty cells. Notes are working marks and never count as placements.' },
  { name: 'Keyboard', description: 'Keys 1–3 place sun, moon and star; N toggles Notes; Delete or 0 erases. Arrow keys move; Enter or Space uses the picker.' },
  { name: 'Link clues', description: 'An = between cells requires the same symbol; a × requires different symbols. They are drawn on the board between the linked cells.' },
  { name: 'Hint', description: 'Explains a forced deduction from the public rules, with the target and supporting cells highlighted.' },
]
