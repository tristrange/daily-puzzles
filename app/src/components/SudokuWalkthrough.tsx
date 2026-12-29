import {
  SUDOKU_WALKTHROUGH_BOARD,
  SUDOKU_WALKTHROUGH_STEPS,
  SUDOKU_WALKTHROUGH_TOOLS,
} from '../domain/sudokuWalkthrough'
import { SudokuWalkthroughBoard } from './SudokuWalkthroughBoard'

/**
 * The interactive Sudoku first-run walkthrough. Steps through a certified 9×9
 * practice board from givens to solved, showing only deductions the
 * public-clue deduction engine proves (see domain/sudokuWalkthrough.ts and
 * its tests). The board rendering lives in the shared SudokuWalkthroughBoard
 * component; this wrapper supplies the Sudoku fixture, step data and tools
 * reference.
 *
 * All state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type SudokuWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

export function SudokuWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: SudokuWalkthroughProps) {
  return (
    <SudokuWalkthroughBoard
      board={SUDOKU_WALKTHROUGH_BOARD}
      steps={SUDOKU_WALKTHROUGH_STEPS}
      tools={SUDOKU_WALKTHROUGH_TOOLS}
      className="sudoku-walkthrough"
      familyLabel="Sudoku"
      toolsNote="Only placed digits solve the puzzle. Notes are optional working marks and are never required."
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
    />
  )
}
