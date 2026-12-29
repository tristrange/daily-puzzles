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
 * family. `supportCells` are the evidence cells (the specific givens,
 * placements or linked pairs providing the proof); `highlightCells` are the
 * cells the deduction acts on (newly placed symbols). Both are derived from
 * actual engine metadata — the tests verify every stage against the engine's
 * proof, including that stated evidence matches the engine's own groups and
 * dependency chains at each step boundary.
 *
 * Stage-by-stage engine proof (step indices refer to the `deduceTrio` chain;
 * candidate masks: 7=all, 3=Sun+Moon, 5=Sun+Star, 6=Moon+Star, 1=Sun, 2=Moon,
 * 4=Star):
 *
 * 1. Givens + link clues only — meet the symbols, quotas, no-three rule and
 *    link clues.
 *
 * 2. Engine steps 0–18 (row-count). Row 1 already holds three stars (givens
 *    at 1, 5, 6), so star is eliminated from its other cells (steps 0–4).
 *    Row 3 already holds three moons (givens at 18, 19, 23), eliminating moon
 *    from its other cells (steps 8–13); row 5 likewise (givens at 37, 39, 42;
 *    steps 14–18). Row 2 needs three suns and only cells 9, 13, 17 can still
 *    hold one, so all three are forced to sun (steps 5–7). Sun tap rehearsal
 *    at cell 9.
 *
 * 3. Engine steps 19–32 (column-count). Column 1 already holds three suns
 *    (cell 9 placed in stage 2, givens at 27 and 36), so sun is eliminated
 *    from its other cells (steps 20–22). Cell 0 (r1c1) also cannot be star —
 *    row 1's three stars were established in stage 2 (step 0) — leaving moon
 *    as its only candidate (step 19: mask 3→2). With cell 0 now moon, column
 *    1 holds three moons (cell 0, givens at 18 and 54), so its remaining
 *    empty cells (45, 63, 72) cannot be moon either; with sun already
 *    eliminated they are forced to star (steps 23–25: mask 6→4). Steps 26–32
 *    apply the same quota logic to columns 2 and 8 (moon eliminations).
 *
 * 4. Engine steps 33–38 (no-three). Two consequences become forced
 *    placements. Cell 46 (r6c2): cell 45 (r6c1) was forced to star in stage 3
 *    (step 23) and cell 47 (r6c3) is a given star, so a star at 46 would make
 *    three consecutive stars across row 6 (group 45,46,47); cell 46 also
 *    cannot be moon — column 2 already holds three moons (givens at 19, 37,
 *    64; step 26) — leaving sun (step 35: mask 5→1). Cell 24 (r3c7): cells 6
 *    (r1c7) and 15 (r2c7) are given stars, so a star at 24 would make three
 *    consecutive stars down column 7 (group 6,15,24); cell 24 also cannot be
 *    moon — row 3's three moons were established in stage 2 (step 11) —
 *    leaving sun (step 38: mask 5→1).
 *
 * 5. Engine steps 39–42 (same/different). The = clue links cells 20 (r3c3)
 *    and 29 (r4c3). Cell 20 cannot be moon (row 3's quota, step 8) so its
 *    candidates are {sun, star}; cell 29 cannot be sun (the row-4 sun pair at
 *    givens 27, 28 forbids a third consecutive sun, step 33) so its candidates
 *    are {moon, star}. The = clue keeps only shared candidates: {star}. Both
 *    cells are forced to star (steps 39–40). The × clue beside cell 20 then
 *    forbids star at cell 21 (r3c4); cell 21 also cannot be moon (row 3's
 *    quota, step 9), leaving sun (step 41: mask 5→1). The second = clue,
 *    linking cells 21 and 30 (r4c4), forces cell 30 to match: sun (step 42).
 *    Star tap rehearsal at cell 20.
 *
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
  /** Cells providing the evidence for the deduction (the specific givens, placements or linked pairs). */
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
 * and highlightCells value is derived from the engine's actual proof metadata
 * — the tests verify that stated evidence matches the engine's own groups and
 * dependency chains at each step boundary.
 *
 * 1. Meet the board — givens, link clues and the four rules.
 * 2. Row quotas — rows that already hold three of a symbol eliminate it
 *    (row 1 stars at 1,5,6; row 3 moons at 18,19,23; row 5 moons at 37,39,42);
 *    a row with only three cells left for three needed symbols forces them
 *    (row 2 suns at 9, 13, 17). Sun tap rehearsal at cell 9.
 * 3. Column quotas — column 1's three suns (cell 9 placed, givens 27, 36)
 *    force moon at cell 0 (which also cannot be star, row 1's quota); the new
 *    moon completes column 1's moon quota (cells 0, 18, 54), forcing stars at
 *    45, 63, 72.
 * 4. No-three — cell 46 cannot be star (row 6 already has stars at 45, 47)
 *    nor moon (column 2's quota: givens 19, 37, 64), forcing sun; cell 24
 *    cannot be star (column 7 has stars at 6, 15) nor moon (row 3's quota:
 *    givens 18, 19, 23), forcing sun.
 * 5. Link clues — cell 20 cannot be moon (row 3 quota) and cell 29 cannot be
 *    sun (row 4 sun pair 27, 28); the = clue keeps only their shared candidate
 *    (star). The × clue then forces sun at 21 (cannot be moon by row 3 quota,
 *    cannot be star by ×), and the second = forces sun at 30. Star tap
 *    rehearsal at cell 20.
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
    body: 'Row 1 already holds three stars (the outlined ★ givens), so no other cell in row 1 can be a star. Row 3 already holds three moons (outlined ☾ givens), and row 5 too — same rule, so moon is eliminated from their remaining cells. But row 2 needs three suns and only three of its cells can still hold one, so those cells are forced: they must be suns. On a real board, pick Sun and tap to place it.',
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
    supportCells: [1, 5, 6, 18, 19, 23, 37, 39, 42],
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
    body: 'Column 1 already holds three suns — the sun just placed in row 2, plus the ☀ givens in rows 4 and 5 (outlined) — so no other cell in column 1 can be a sun. The top cell (row 1) also cannot be a star: row 1\u2019s three stars were established in the previous step. That leaves only moon for the top cell. Now column 1 holds three moons — the new one plus the ☾ givens in rows 3 and 7 (outlined) — so its remaining empty cells (rows 6, 8 and 9) can be neither sun nor moon. They must be stars.',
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
    supportCells: [9, 27, 36, 18, 54],
    highlightCells: [0, 45, 63, 72],
  },
  {
    id: 'no-three-rule',
    title: 'No three in a row',
    body: 'Two forced placements come from the no-three rule. In row 6, the cells either side of the highlighted cell already hold stars — one placed in the previous step, one a ★ given (outlined) — so a star here would make three consecutive stars. That cell also cannot be a moon: column 2 already holds three ☾ givens (outlined). Only sun remains. In column 7, two ★ givens stack above the other highlighted cell (outlined), forbidding a third star; row 3\u2019s three moons (from the row-quota step) forbid moon too. Only sun remains.',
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
    supportCells: [45, 47, 19, 37, 64, 6, 15, 18, 23],
    highlightCells: [24, 46],
  },
  {
    id: 'link-clues',
    title: 'Link clues: = and ×',
    body: 'The = between row 3 column 3 and row 4 column 3 means those cells must match. The upper cell cannot be a moon — row 3\u2019s three ☾ givens (outlined) forbid it — so its candidates are sun or star. The lower cell cannot be a sun — the ☀☀ pair in row 4 (outlined) forbids a third consecutive sun — so its candidates are moon or star. The only shared candidate is star, so both cells are forced to star. The × beside the upper cell then forbids star at its right neighbour; that neighbour also cannot be moon (row 3\u2019s quota), leaving sun. The second = below forces the cell under that sun to match it. On a real board, these clues are drawn between the cells.',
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
    supportCells: [18, 19, 23, 27, 28],
    highlightCells: [20, 21, 29, 30],
    rehearse: {
      cell: 20,
      value: T,
      hiddenCells: [20, 21, 29, 30],
      prompt: 'Try it: tap the highlighted cell to place a star — the = clue links it to the cell below, and star is the only symbol both cells can still hold.',
      success: 'The upper cell could not be moon (row 3\u2019s quota) and the lower could not be sun (row 4\u2019s sun pair). The = clue kept only their shared candidate: star. The × then forced a different symbol next door, and the second = forced a match below.',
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
