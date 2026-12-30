import {
  KILLER_WALKTHROUGH_BOARD,
  KILLER_WALKTHROUGH_STEPS,
  KILLER_WALKTHROUGH_TOOLS,
} from '../domain/killerWalkthrough'
import { SudokuWalkthroughBoard } from './SudokuWalkthroughBoard'

/**
 * The interactive Killer Sudoku first-run walkthrough. Steps through a
 * certified 9×9 practice board with dashed cages from givens to solved,
 * showing only deductions the public-clue hint engine proves (see
 * domain/killerWalkthrough.ts and its tests). The board rendering lives in
 * the shared SudokuWalkthroughBoard component; this wrapper supplies the
 * Killer fixture, cage data, step data and tools reference.
 *
 * All state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type KillerSudokuWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

export function KillerSudokuWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: KillerSudokuWalkthroughProps) {
  return (
    <SudokuWalkthroughBoard
      board={KILLER_WALKTHROUGH_BOARD}
      steps={KILLER_WALKTHROUGH_STEPS}
      tools={KILLER_WALKTHROUGH_TOOLS}
      className="killer-sudoku-walkthrough"
      familyLabel="Killer Sudoku"
      toolsNote="Only placed digits solve the puzzle. The cage inspector, combinations and notes are optional working aids and are never required."
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
    />
  )
}
