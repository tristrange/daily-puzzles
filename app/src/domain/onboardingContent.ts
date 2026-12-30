/**
 * The first-run introduction for each game family: one table keyed by
 * `PuzzleType`, so adding a family to `PUZZLE_TYPES` without writing its
 * introduction is a compile error rather than a silently missing panel.
 *
 * The text is deliberately a compressed version of the rules page — the full
 * prose stays at `/how-to-play#<family>`, linked from the panel — and each
 * family gets a small decorative board example where one helps. Examples are
 * data, not components: one entry per cell, row-major, `null` for an empty
 * cell. Every example is checked against the same domain validators the live
 * boards use (see `onboardingContent.test.ts`), and each one says whether it
 * shows a finished board or a work in progress, because a first-run player
 * copies what they see.
 */

import type { PuzzleType } from './board'

export type OnboardingCage = {
  readonly sum: number
  readonly cells: readonly number[]
}

/** Horse Enclosure: structured cell data so the example renders real terrain,
 *  walls, weighted tiles and portal endpoints with the live board's visual
 *  language instead of generic glyphs. */
export type OnboardingEnclosure = {
  readonly horse: number
  readonly water: readonly number[]
  readonly walls: readonly number[]
  /** Weighted tiles as [cell, delta] pairs (cherries positive, bees negative). */
  readonly tiles?: readonly (readonly [number, number])[]
  /** Portal endpoint cells (two entries: A and B). */
  readonly portal?: readonly number[]
  /** Cells the horse can reach under the shown walls; drives the reachable tint. */
  readonly reachable: readonly number[]
}

export type OnboardingExample = {
  readonly size: number
  /** One glyph per cell, row-major; `null` for an empty cell. */
  readonly cells: readonly (string | null)[]
  /** Region id per cell, for the coloured-region games. */
  readonly regions?: readonly number[]
  /** Row and column clue counts, drawn in the gutter beside the grid. */
  readonly rowClues?: readonly number[]
  readonly colClues?: readonly number[]
  /** Killer Sudoku cages, drawn as dashed outlines with their sum. */
  readonly cages?: readonly OnboardingCage[]
  /** Word Paths: one word of each of these lengths must be found. */
  readonly wordLengths?: readonly number[]
  /** Draw the 3×3 box borders on a 9×9 grid (the Sudoku family). */
  readonly boxes?: boolean
  /** Cells the example draws attention to (placed pieces, a traced path). */
  readonly highlight?: readonly number[]
  /** Horse Enclosure: structured terrain and mechanics for the decorative example. */
  readonly enclosure?: OnboardingEnclosure
  /** True when the board shown is a finished solution, not a partial position. */
  readonly complete: boolean
  readonly caption: string
}

export type OnboardingContent = {
  /** One sentence: the goal of the game. */
  readonly intro: string
  readonly rules: readonly string[]
  readonly controls: readonly string[]
  readonly example?: OnboardingExample
  /** Optional second example for families with variant rules (e.g. weighted
   *  Enclosure boards). Rendered below the primary example with its own label. */
  readonly extraExample?: OnboardingExample & { readonly label: string }
}

/**
 * Region layouts copied from published, engine-verified boards, so the marks
 * illustrations are partial positions of genuinely solvable puzzles:
 * `2026-10-05` (7×7 Queens) and `2026-09-26-star` (8×8 two-star Star Battle).
 * The Star Battle example cannot be smaller: a 4×4 two-star board needs eight
 * stars, and eight non-touching stars do not fit on a 4×4 grid, so such a
 * board is inherently unsatisfiable. Both examples below are checked to admit
 * a completion in `onboardingContent.test.ts`.
 */
const QUEENS_REGIONS = [
  0, 0, 2, 2, 1, 1, 1,
  2, 2, 2, 2, 1, 1, 1,
  2, 2, 2, 2, 2, 1, 1,
  4, 6, 3, 3, 2, 1, 1,
  4, 6, 6, 5, 5, 1, 1,
  4, 6, 6, 5, 5, 5, 1,
  6, 6, 6, 6, 5, 5, 5,
]

const STAR_REGIONS = [
  0, 0, 0, 0, 0, 0, 0, 1,
  2, 0, 0, 0, 0, 1, 1, 1,
  2, 2, 2, 2, 1, 1, 1, 1,
  4, 4, 4, 2, 2, 3, 3, 3,
  4, 4, 4, 4, 4, 3, 3, 5,
  4, 4, 4, 5, 5, 5, 5, 5,
  6, 6, 6, 5, 7, 7, 7, 7,
  6, 6, 6, 7, 7, 7, 7, 7,
]

export const ONBOARDING_CONTENT: Record<PuzzleType, OnboardingContent> = {
  queens: {
    intro: 'Place one queen in every row, every column and every coloured region.',
    rules: [
      'Exactly one queen per row, per column and per coloured region.',
      'Queens cannot touch, including diagonally — distant diagonals are fine.',
      'Crosses are optional working notes and are not part of the solution.',
    ],
    controls: [
      'Tap or click a cell to cycle empty → cross → queen → empty; drag to paint crosses.',
      'Enter or Space places or removes a queen; X toggles a cross; Delete clears the cell.',
      'Undo (button or Ctrl/Cmd+Z) takes back the last move, including a whole drag.',
    ],
    // The queens first-run experience is the interactive QueensWalkthrough
    // component (rendered by OnboardingOverlay), not this static example —
    // see domain/queensWalkthrough.ts. The example data stays validated by
    // onboardingContent.test.ts.
    example: {
      size: 7,
      regions: QUEENS_REGIONS,
      // Two queens of the board's verified unique solution (cells 13 and 28),
      // plus a cross beside one of them — a partial position that admits a
      // completion, as onboardingContent.test.ts checks.
      cells: [
        null, null, null, null, null, null, null,
        null, null, null, null, null, null, '♛',
        null, null, null, null, null, null, '×',
        null, null, null, null, null, null, null,
        '♛', null, null, null, null, null, null,
        null, null, null, null, null, null, null,
        null, null, null, null, null, null, null,
      ],
      highlight: [13, 28],
      complete: false,
      caption: 'Two queens, two rows, two columns, two regions — and not touching.',
    },
  },
  'star-battle': {
    intro: 'Fill each coloured region with its printed number of stars, keeping rows and columns equal.',
    rules: [
      'Each coloured region holds exactly the number of stars printed in it.',
      'Every row and every column holds the same number of stars — two on daily boards.',
      'Stars cannot touch, including diagonally. Crosses are optional notes.',
    ],
    controls: [
      'Same controls as Queens with stars in place of queens: tap cycles empty → cross → star.',
      'Enter or Space toggles a star; X toggles a cross; drag paints crosses.',
    ],
    // The star-battle first-run experience is the interactive
    // StarBattleWalkthrough component (rendered by OnboardingOverlay), not
    // this static example — see domain/starBattleWalkthrough.ts. The example
    // data stays validated by onboardingContent.test.ts.
    example: {
      size: 8,
      regions: STAR_REGIONS,
      // Two stars of the board's verified unique solution (cells 1 and 62),
      // plus a cross beside one of them — a partial position that admits a
      // completion, as onboardingContent.test.ts checks.
      cells: [
        '×', '★', null, null, null, null, null, null,
        null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, '★', null,
      ],
      highlight: [1, 62],
      complete: false,
      caption: 'Two stars in every row, column and region, never touching — two are placed.',
    },
  },
  'train-tracks': {
    intro: 'Build one continuous track between the two fixed edge ends, meeting every row and column count.',
    rules: [
      'One continuous route between the two fixed ends; no closed loops.',
      'Every track arm must connect to a matching arm in the next cell.',
      'The numbers beside each row and column count track cells — meet them exactly.',
      'Given pieces cannot be changed. Sizes (Small/Medium/Large) are board sizes, not ratings.',
    ],
    controls: [
      'Pick the pencil to drag a route through cells, including bends. Drag back to retract; a tap with the pencil places ?.',
      'Pick a piece, note or eraser from the picker to tap into cells or drag to paint across cells.',
      'Keys 1–6 place track pieces; X places × (no track); ? marks undecided track.',
      'Check compares with the verified route; Hint explains a deduction.',
    ],
    // The train-tracks first-run experience is the interactive
    // TracksWalkthrough component (rendered by OnboardingOverlay), not this
    // static example — see domain/tracksWalkthrough.ts. The example data
    // stays validated by onboardingContent.test.ts.
    example: {
      size: 4,
      rowClues: [4, 1, 1, 3],
      colClues: [1, 2, 2, 4],
      // A complete route: top edge to bottom edge, every arm met, all counts
      // exact — verified with `isTracksSolved` in onboardingContent.test.ts.
      cells: ['└', '─', '─', '┐', null, null, null, '│', null, null, null, '│', null, '┌', '─', '┘'],
      highlight: [0, 1, 2, 3, 7, 11, 13, 14, 15],
      complete: true,
      caption: 'One route from the top edge to the bottom edge — every arm met, every row and column count exact.',
    },
  },
  'word-paths': {
    intro: 'Trace words through adjoining letters and use every letter exactly once.',
    rules: [
      'Move up, down, left or right between adjoining letters.',
      'Use every available letter exactly once, with one word of each shown length.',
      'Blocked cells and letters already in accepted words cannot be selected.',
    ],
    controls: [
      'Drag through letters and release to submit, or tap letters and press Submit.',
      'Space selects the focused letter, Enter submits, Backspace removes the last letter, Escape clears.',
      'Tap an accepted word to remove it; Undo reverses your last move.',
    ],
    // The word-paths first-run experience is the interactive
    // WordPathsWalkthrough component (rendered by OnboardingOverlay), not this
    // static example — see domain/wordPathsWalkthrough.ts. The example data
    // stays validated by onboardingContent.test.ts.
    example: {
      size: 4,
      wordLengths: [3, 5, 7],
      cells: ['C', 'A', 'T', 'S', 'O', 'P', 'E', 'N', 'L', 'I', 'O', 'N', 'E', 'W', 'D', '■'],
      highlight: [0, 1, 2],
      complete: false,
      caption: 'C → A → T spells CAT along adjoining letters; the blocked cell cannot be used, and every letter is used exactly once.',
    },
  },
  trio: {
    intro: 'Fill the board with sun, moon and star — three of each in every row and column.',
    rules: [
      'Each row and each column needs exactly three of each symbol.',
      'No three identical symbols in a row, horizontally or vertically; diagonals are free.',
      '= between cells requires matching symbols; × requires different ones.',
      'Corner-dot cells are givens and cannot be changed.',
    ],
    controls: [
      'Pick Sun, Moon, Star or Erase, then tap or drag; tapping the same symbol clears it.',
      'Keys 1–3 place the symbols; N toggles Notes for pencil marks.',
      'One drag is one Undo; Ctrl/Cmd+Z also undoes.',
    ],
    example: {
      // Trio boards are 9×9: three of each symbol per row and column. Row one
      // is filled in as a legal example — checked with `trioConflicts`.
      size: 9,
      cells: [
        '☀', '☾', '★', '☀', '☾', '★', '☀', '☾', '★',
        '☾', null, null, null, null, null, null, null, null,
        '★', null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
      ],
      highlight: [0, 1, 2, 3, 4, 5, 6, 7, 8],
      complete: false,
      caption: 'Row one holds three suns, three moons and three stars — every row and column does, with no three alike in a line.',
    },
  },
  tents: {
    intro: 'Pair every tree with one tent beside it, without tents touching and with the right counts.',
    rules: [
      'Every tree pairs with exactly one tent directly above, below, left or right of it.',
      'Tents cannot touch, including diagonally.',
      'The counts beside each row and column are exact; zero means none in that line.',
      'Grass cells cannot hold a tent; grass marks are optional.',
    ],
    controls: [
      'Pick Tent, Grass or Erase, then tap or drag; tapping the same mark clears it.',
      'Keys 1/T tent, 2/G grass; Enter or Space applies the selected tool.',
      'Hint explains a deduction; Check compares with the verified placement for free.',
    ],
    // The tents first-run experience is the interactive TentsWalkthrough
    // component (rendered by OnboardingOverlay), not this static example —
    // see domain/tentsWalkthrough.ts. The example data stays validated by
    // onboardingContent.test.ts.
    example: {
      size: 4,
      rowClues: [1, 1, 0, 1],
      colClues: [0, 1, 1, 1],
      // A partial position: two of the three trees already paired — checked
      // with `tentsConflicts` and `hasTentsMatching`.
      cells: ['🌳', '⛺', null, null, null, null, '🌳', '⛺', null, null, null, null, null, '🌳', null, null],
      highlight: [0, 1, 6, 7, 13],
      complete: false,
      caption: 'Each tent sits beside its own tree; no two tents touch, even diagonally.',
    },
  },
  sudoku: {
    intro: 'Fill the grid with digits 1–9, once in every row, column and 3×3 box.',
    rules: [
      'Every row, column and 3×3 box holds the digits 1–9 exactly once.',
      'Given numbers are fixed; notes are optional pencil marks, not filled cells.',
      'Daily Easy, Medium and Hard boards each have one verified solution.',
    ],
    controls: [
      'Select a cell, then tap a digit or press 1–9; N toggles Notes.',
      'Entering a digit clears that cell’s notes and removes it from peers’ notes.',
      'Arrows and Home/End move around; Ctrl/Cmd+Z undoes number and notes together.',
    ],
    // The sudoku first-run experience is the interactive SudokuWalkthrough
    // component (rendered by OnboardingOverlay), not this static example —
    // see domain/sudokuWalkthrough.ts. The example data stays validated by
    // onboardingContent.test.ts.
    example: {
      // A 9×9 grid with a few givens — Sudoku is not a 3×3 puzzle. Checked
      // with `sudokuConflicts`.
      size: 9,
      boxes: true,
      cells: [
        '4', null, '2', null, '9', null, '7', null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, '5', null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, '3',
      ],
      highlight: [0, 2, 4, 6, 40, 80],
      complete: false,
      caption: 'The highlighted givens are fixed; every row, column and 3×3 box holds 1–9 exactly once.',
    },
  },
  'killer-sudoku': {
    intro: 'Sudoku, plus cages whose digits add to their small total and never repeat inside a cage.',
    rules: [
      'The usual Sudoku rules: digits 1–9 once per row, column and 3×3 box.',
      'Digits in each dashed cage add up to its small total.',
      'A digit cannot repeat inside a cage, even across boxes.',
    ],
    controls: [
      'Same controls as Sudoku: tap a digit or press 1–9 in the selected cell; N for notes.',
      'Select a cell in a cage to open its inspector for the remaining sum and feasible digit sets; expand Full sets to cross some out.',
    ],
    // The killer-sudoku first-run experience is the interactive
    // KillerSudokuWalkthrough component (rendered by OnboardingOverlay), not
    // this static example — see domain/killerWalkthrough.ts. The example data
    // stays validated by onboardingContent.test.ts.
    example: {
      size: 9,
      boxes: true,
      cages: [
        { sum: 6, cells: [0, 1, 9] },
        { sum: 17, cells: [40, 41, 49, 50] },
        { sum: 8, cells: [72, 73, 74] },
      ],
      cells: [
        '1', '2', null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
        null, null, null, null, null, null, null, null, null,
      ],
      highlight: [0, 1, 9],
      complete: false,
      caption: 'The dashed cage totals 6: with givens 1 and 2 placed, its last cell must be 3 — and no digit repeats inside a cage.',
    },
  },
  galaxies: {
    intro: 'Divide the grid into galaxies, each with one circle.',
    rules: [
      'Connect cells along their edges. All cells touching a circle belong together.',
      'Each galaxy must look identical after a half-turn around its circle. Leave no stray walls.',
      'Every cell belongs to exactly one galaxy, and every galaxy contains exactly one circle.',
    ],
    controls: [
      'Tap or drag to draw or erase walls. Hover or keyboard-focus a circle to preview its guide; click or tap to pin it and mirror edits. Clicking elsewhere releases only the pin; click the selected circle to re-pin it, or activate the pinned circle again to stop mirroring.',
      'Use Tab and Space or Enter. A valid partition finishes automatically.',
      'Check compares your walls with the verified solution for free. Hint teaches a public-clue deduction with highlights and expandable proof; only a proven draw or erase costs one hint.',
    ],
    // The galaxies first-run experience is the interactive GalaxyWalkthrough
    // component (rendered by OnboardingOverlay), not a static example. The
    // walkthrough uses a certified 4×4 practice fixture verified against the
    // public-clue deduction engine — see domain/galaxyWalkthrough.ts.
    example: {
      // Placeholder kept for type compatibility; not rendered for galaxies.
      // The OnboardingOverlay renders GalaxyWalkthrough instead.
      size: 4,
      regions: [
        0, 1, 2, 2,
        0, 1, 2, 2,
        0, 1, 2, 2,
        0, 1, 2, 2,
      ],
      cells: [
        null, null, null, null,
        null, null, null, null,
        null, null, null, null,
        null, null, null, null,
      ],
      complete: false,
      caption: 'Interactive walkthrough — see GalaxyWalkthrough component.',
    },
  },
  nurikabe: {
    intro: 'Shade a connected sea around numbered islands, with no 2×2 sea.',
    rules: [
      'Shaded cells form one connected sea, joining up, down, left and right.',
      'Each unshaded island holds exactly one number, and its area equals that number.',
      'Islands cannot touch along an edge; diagonal contact is allowed.',
      'The sea cannot contain a solid 2×2 square. Numbered cells are fixed land.',
    ],
    controls: [
      'Pick Sea, Land or Erase, then tap or drag; tap the same mark again to clear it.',
      'Keys 1/S shade sea, 2/L mark land, 0/Delete erase; H asks for a hint.',
    ],
    example: {
      // A finished 4×4 board — unique under `solveNurikabe`, checked with
      // `isNurikabeSolved`: the ◈ sea is one connected area, each island's
      // size matches its clue, and there is no 2×2 sea.
      size: 4,
      cells: ['2', null, '◈', '◈', '◈', '◈', '◈', '4', '◈', null, null, null, '◈', '◈', '◈', '◈'],
      highlight: [0, 7],
      complete: true,
      caption: 'The sea (◈) is one connected area with no 2×2 block; each island’s size matches its number.',
    },
  },
  enclosure: {
    intro: 'Wall off the highest-scoring meadow that keeps the horse from escaping to an edge.',
    rules: [
      'The horse moves up, down, left and right; water and walls block it.',
      'An open route from the horse to any edge means it escapes and scores zero.',
      'Use up to the wall budget on grass cells; walls cannot go on water or the horse.',
      'Each reachable cell scores one, including the horse.',
    ],
    controls: [
      'Tap a grass cell (or use arrows plus Enter/Space) to place or remove a wall.',
      'Submit any valid enclosure to complete the puzzle, then keep improving your score.',
    ],
    // The enclosure first-run experience is the interactive
    // EnclosureWalkthrough component (rendered by OnboardingOverlay), not
    // these static examples — see domain/enclosureWalkthrough.ts. The walkthrough
    // stages the weighted mechanics (cherries, bees, portal) on its own
    // certified fixture, preserving this material's arithmetic. Both examples
    // stay validated by onboardingContent.test.ts.
    example: {
      size: 4,
      // Verified with `evaluate` in domain/enclosure.ts: the horse's reachable
      // meadow is cells 5, 6, 9, 10 — none on an edge, so nothing escapes.
      cells: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
      enclosure: {
        horse: 5,
        water: [],
        walls: [1, 2, 4, 7, 8, 11, 13, 14],
        reachable: [5, 6, 9, 10],
      },
      highlight: [5],
      complete: true,
      caption: 'Walls seal a four-cell meadow around the horse — no route to any edge.',
    },
    extraExample: {
      label: 'Special boards: cherries, bees and portals',
      size: 5,
      // Verified with `evaluate` in domain/enclosure.ts (see test): the horse
      // at 12 reaches cells 6, 7, 12, 17, 18 — none on an edge. The cherry (+5)
      // at 7 and bee (−3) at 17 are both reachable, so the score is
      // 5 (area) + 5 (cherry) − 3 (bee) = 7. Portal A (6) and B (18) connect
      // both ways; neither can be walled.
      cells: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
      enclosure: {
        horse: 12,
        water: [0, 1, 2, 3, 4, 5, 8, 9, 10, 13, 14, 15, 16, 19, 20, 21, 22, 23, 24],
        walls: [11],
        tiles: [[7, 5], [17, -3]],
        portal: [6, 18],
        reachable: [6, 7, 12, 17, 18],
      },
      highlight: [7, 17],
      complete: true,
      caption: 'Reachable cherries add their bonus, bees subtract theirs. Portals A ↔ B connect both ways and cannot be walled. Score: 5 area + 5 cherry − 3 bee = 7.',
    },
  },
}
