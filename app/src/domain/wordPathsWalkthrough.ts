/**
 * The Word Paths first-run walkthrough: a compact certified practice board and
 * a short sequence of steps verified against the same public-clue teaching
 * engine the live game uses for explained hints (`findWordTeachHint` in
 * `wordTeachHints.ts`).
 *
 * The fixture is a synthetic 4×4 board with one blocked cell and three word
 * slots (4, 5 and 6 letters) using the version-3 acceptance vocabulary — the
 * same vocabulary current daily boards use. It is not a daily, preview or
 * archive board and shares no schema with published puzzles — it lives
 * entirely in this module, is never parsed, persisted or fetched, and
 * `wordPathsWalkthrough.test.ts` proves it matches no published board. Every
 * word the walkthrough teaches is proven forced by `findWordTeachHint` from
 * the public letters alone (never revealed from a solution), and the mistake
 * step's dead end is the engine's own certified output.
 *
 * Board layout (row-major cell indices; ■ = blocked cell 15):
 *
 *    0:H  1:E  2:S  3:T
 *    4:C  5:T  6:E  7:K
 *    8:U  9:B 10:A 11:C
 *   12:S 13:H 14:J 15:■
 *
 * The unique cover (certified by exhaustive enumeration in the test):
 * BUSH [9,8,12,13] (4), CHEST [4,0,1,2,3] (5), JACKET [14,10,11,7,6,5] (6).
 *
 * The deduction chain `findWordTeachHint` produces from the empty board:
 * 1. forced-cell BUSH — the H at row 4, column 2 (cell 13) appears in only
 *    one possible word path across all remaining lengths.
 * 2. forced-cell CHEST — with BUSH accepted, the T at row 1, column 4
 *    (cell 3) appears in only one remaining word path.
 * 3. forced-slot JACKET — only one 6-letter word can be traced through the
 *    uncovered letters.
 *
 * The mistake step shows BACK [9,10,11,7] — a real word in the acceptance
 * list that fills the 4-letter slot — accepted from the empty board. The
 * engine certifies the resulting dead end: the U at row 3, column 1 (cell 8)
 * can no longer be reached by any remaining word path, so the board cannot be
 * finished. The step quotes the engine's own reasons.
 *
 * Rehearsals apply the real selection rules: tracing goes through `traceCell`
 * and submission through `submitWord` (domain/wordGame.ts) — the same
 * synchronous functions the live board's pointer and keyboard handlers call —
 * so non-adjoining taps are ignored, re-tapped letters truncate the trace,
 * blocked and accepted cells cannot be selected, and only dictionary words of
 * a listed length are accepted. All state is in-memory; nothing here writes
 * game progress, stats, hints or scores.
 */

import { WordGrid } from './wordPaths'
import type { WordGame } from './wordGame'

export const WORD_PATHS_WALKTHROUGH_GRID = new WordGrid(
  4,
  4,
  [
    'H', 'E', 'S', 'T',
    'C', 'T', 'E', 'K',
    'U', 'B', 'A', 'C',
    'S', 'H', 'J', null,
  ],
  [4, 5, 6],
  3,
)

/** The certified solution paths, row-major cell indices in traversal order. */
export const WORD_PATHS_WALKTHROUGH_SOLUTION = {
  bush: [9, 8, 12, 13],
  chest: [4, 0, 1, 2, 3],
  jacket: [14, 10, 11, 7, 6, 5],
} as const

/** The certified mistake: a real 4-letter word that strands cell 8 (U). */
export const WORD_PATHS_WALKTHROUGH_MISTAKE = {
  path: [9, 10, 11, 7],
  word: 'BACK',
  strandedCell: 8,
} as const

/**
 * One rehearsal: the move the learner performs on the practice board.
 * - `trace`: tap (or drag) the path's cells in order; completes when the live
 *   trace equals the path. Nothing is submitted on this step.
 * - `submit`: trace the path (unless `startTrace` pre-fills it) and press
 *   Submit (or release a drag); completes when the word is accepted through
 *   the real `submitWord`.
 */
export type WordPathsWalkthroughRehearsal = {
  readonly kind: 'trace' | 'submit'
  /** The cells to trace, in traversal order. */
  readonly path: readonly number[]
  /** For `submit`: a selection already traced when the step opens. */
  readonly startTrace?: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type WordPathsWalkthroughStep = {
  readonly id: string
  readonly title: string
  /** Plain-language explanation shown below the board. */
  readonly body: string
  /** Accepted words visible from this step on (cumulative snapshots). */
  readonly words: readonly (readonly number[])[]
  /** The in-progress selection shown on this step before any rehearsal. */
  readonly trace?: readonly number[]
  /** Cells the step draws attention to (a path to trace, a mistake's word). */
  readonly highlightCells?: readonly number[]
  /** Cells providing the evidence for a deduction (the bottleneck letter). */
  readonly supportCells?: readonly number[]
  /** Cells no remaining word path can cover (a certified dead end). */
  readonly strandedCells?: readonly number[]
  /** The engine's certified dead-end reasons, quoted on a mistake step. */
  readonly mistakeReasons?: readonly string[]
  /** Optional rehearsal: the move the learner performs. */
  readonly rehearse?: WordPathsWalkthroughRehearsal
  /** Mark the final step as the genuinely completed board. */
  readonly showSolved?: boolean
}

const BUSH = WORD_PATHS_WALKTHROUGH_SOLUTION.bush
const CHEST = WORD_PATHS_WALKTHROUGH_SOLUTION.chest
const JACKET = WORD_PATHS_WALKTHROUGH_SOLUTION.jacket
const BACK = WORD_PATHS_WALKTHROUGH_MISTAKE.path

/**
 * The walkthrough steps, mirroring the deduction chain `findWordTeachHint`
 * produces from the empty board (verified in wordPathsWalkthrough.test.ts):
 *
 * 1. Empty board — meet the letters, the blocked cell and the length slots.
 * 2. A possible mistake — the what-if board with BACK accepted and the
 *    engine-certified dead end (the stranded U).
 * 3. Trace adjoining letters — tap/drag rehearsal tracing BUSH (not submitted).
 * 4. Submit the word — Submit rehearsal accepting BUSH; the forced-cell
 *    bottleneck on the H at row 4, column 2.
 * 5. Another bottleneck — trace+submit rehearsal for CHEST; the forced-cell
 *    on the T at row 1, column 4.
 * 6. One word left — trace+submit rehearsal for JACKET; the forced slot.
 * 7. Solved — the completed cover and the tools reference.
 */
export const WORD_PATHS_WALKTHROUGH_STEPS: readonly WordPathsWalkthroughStep[] = [
  {
    id: 'meet-the-board',
    title: 'Meet the board',
    body: 'Trace words through adjoining letters, moving up, down, left or right — never diagonally. Find one word of each listed length: 4, 5 and 6 letters on this practice board. Every letter must be used exactly once, the dark blocked cell cannot be used, and letters already in an accepted word cannot be selected again.',
    words: [],
    highlightCells: [15],
  },
  {
    id: 'a-possible-mistake',
    title: 'A possible mistake',
    body: 'BACK is a real word in this game’s English list and fits the 4-letter slot, so the board accepts it — this what-if board shows it accepted. But look at the U at row 3, column 1 (ringed): with BACK accepted, no remaining word path can cover that letter, and every letter must be used, so this position cannot be finished. The hint engine proves the dead end from the public letters alone, quoted below. On a real board, Undo or tapping the accepted word takes it back. Continue to trace the forced word.',
    words: [BACK],
    highlightCells: BACK,
    strandedCells: [WORD_PATHS_WALKTHROUGH_MISTAKE.strandedCell],
    mistakeReasons: [
      'The letter at row 3, column 1 (U) cannot be reached by any remaining word path.',
      'Your accepted “BACK” (4 letters) blocks every possibility. Remove a word or use Undo to try a different path.',
    ],
  },
  {
    id: 'trace-adjoining-letters',
    title: 'Trace adjoining letters',
    body: 'Tap letters in order to trace a word — each step must move to an orthogonally adjoining letter. Or press and drag through the letters. The small badges number your selection and the readout under the board spells it. A tap on a non-adjoining letter does nothing, and tapping a letter already in the trace jumps back to it, so a word never reuses a cell. Backspace removes the last letter; Escape clears the selection. Nothing is accepted until you submit.',
    words: [],
    trace: BUSH,
    highlightCells: BUSH,
    rehearse: {
      kind: 'trace',
      path: BUSH,
      prompt: 'Try it: tap B, U, S, H in order — row 3 column 2, row 3 column 1, row 4 column 1, row 4 column 2 — or press and drag through them.',
      success: 'B-U-S-H is traced in order — a selection in progress, not an accepted word yet. Next we submit it.',
    },
  },
  {
    id: 'submit-the-word',
    title: 'Submit the word',
    body: 'Submitting accepts the traced word into its length slot: the 4-letter slot fills with BUSH and those letters lock. BUSH is not a guess — the H at row 4, column 2 (dashed ring) appears in only one possible word path across all remaining lengths, and every letter must be covered, so BUSH is forced. On a real board, Hint explains exactly this kind of deduction from the public letters.',
    words: [BUSH],
    supportCells: [13],
    highlightCells: BUSH,
    rehearse: {
      kind: 'submit',
      path: BUSH,
      startTrace: BUSH,
      prompt: 'The trace from the last step is still there. Press Submit to accept BUSH into the 4-letter slot — the same button the real board uses.',
      success: 'BUSH accepted — the 4-letter slot is filled and its letters can no longer be selected.',
    },
  },
  {
    id: 'another-bottleneck',
    title: 'Another bottleneck',
    body: 'With BUSH accepted, the T at row 1, column 4 (dashed ring) can be covered by only one remaining word path: CHEST along the top row. Same bottleneck reasoning — every letter must be used, and only one path reaches this T. Trace it and submit it yourself.',
    words: [BUSH, CHEST],
    supportCells: [3],
    highlightCells: CHEST,
    rehearse: {
      kind: 'submit',
      path: CHEST,
      prompt: 'Try it: trace C, H, E, S, T — row 2 column 1, then along the top row to row 1 column 4 — and press Submit.',
      success: 'CHEST accepted — five more letters locked into the 5-letter slot.',
    },
  },
  {
    id: 'one-word-left',
    title: 'One word left',
    body: 'Only the 6-letter slot remains, and exactly one 6-letter word can be traced through the uncovered letters: JACKET, snaking from row 4 column 3 up through the middle of the board. A slot with a single possible word is forced too — no guessing needed.',
    words: [BUSH, CHEST, JACKET],
    highlightCells: JACKET,
    rehearse: {
      kind: 'submit',
      path: JACKET,
      prompt: 'Try it: trace J, A, C, K, E, T — row 4 column 3, row 3 column 3, row 3 column 4, row 2 column 4, row 2 column 3, row 2 column 2 — and press Submit.',
      success: 'JACKET accepted — every letter on the board is now used exactly once.',
    },
  },
  {
    id: 'solved',
    title: 'Solved!',
    body: 'BUSH (4), CHEST (5) and JACKET (6) use every letter exactly once, one word per listed length. On a real board, any set of accepted words that covers the board wins — you do not have to find these particular words. Hint explains a forced word or proves a dead end from the public letters; Undo and tapping an accepted word take moves back.',
    words: [BUSH, CHEST, JACKET],
    highlightCells: [...BUSH, ...CHEST, ...JACKET],
    showSolved: true,
  },
]

/** The board tools, shown as an optional reference on the final step. */
export const WORD_PATHS_WALKTHROUGH_TOOLS: readonly { name: string; description: string }[] = [
  { name: 'Tap to trace', description: 'Tap adjoining letters in order; badges number the selection and the readout spells it.' },
  { name: 'Drag to trace', description: 'Press and drag through adjoining letters; releasing submits the word.' },
  { name: 'Submit', description: 'Accepts the traced word into its length slot. Only words in the game’s English list are accepted.' },
  { name: 'Keyboard', description: 'Arrows move; Space selects the focused letter; Enter submits; Backspace removes the last letter; Escape clears.' },
  { name: 'Undo / remove', description: 'Undo reverses the last move; tapping an accepted word removes it without removing the others.' },
  { name: 'Hint', description: 'Explains a forced word from the public letters, or proves a dead end — never a guess.' },
]

/** Two paths are the same word when they visit the same cells in the same order. */
function samePath(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((cell, i) => cell === b[i])
}

/** The step's snapshot as a game state: its accepted words and selection. */
export function wordPathsWalkthroughSnapshot(grid: WordGrid, step: WordPathsWalkthroughStep): WordGame {
  return {
    grid,
    words: step.words.map((path) => [...path]),
    trace: [...(step.trace ?? [])],
  }
}

/**
 * The state a step opens with: the snapshot minus the rehearsal's targets, so
 * the learner performs the taught move themselves. A `trace` rehearsal starts
 * with an empty selection; a `submit` rehearsal starts without the rehearsal
 * word accepted, with `startTrace` pre-traced when the step continues an
 * earlier selection. Steps without a rehearsal open on their snapshot.
 */
export function wordPathsWalkthroughInitial(grid: WordGrid, step: WordPathsWalkthroughStep): WordGame {
  const base = wordPathsWalkthroughSnapshot(grid, step)
  const rehearse = step.rehearse
  if (!rehearse) return base
  if (rehearse.kind === 'trace') return { ...base, trace: [] }
  return {
    grid,
    words: base.words.filter((path) => !samePath(path, rehearse.path)),
    trace: [...(rehearse.startTrace ?? [])],
  }
}

/**
 * Whether the live game completes the step's rehearsal: the trace equals the
 * taught path (`trace`), or the taught word stands accepted (`submit`).
 * Steps without a rehearsal are always complete.
 */
export function wordPathsWalkthroughRehearsalComplete(step: WordPathsWalkthroughStep, game: WordGame): boolean {
  const rehearse = step.rehearse
  if (!rehearse) return true
  if (rehearse.kind === 'trace') return samePath(game.trace, rehearse.path)
  return game.words.some((path) => samePath(path, rehearse.path))
}
