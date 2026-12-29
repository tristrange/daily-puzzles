import {
  QUEENS_WALKTHROUGH_BOARD,
  QUEENS_WALKTHROUGH_STEPS,
  QUEENS_WALKTHROUGH_TOOLS,
} from '../domain/queensWalkthrough'
import { MarksWalkthrough } from './MarksWalkthrough'

/**
 * The interactive Queens first-run walkthrough. Steps through a compact
 * certified 5×5 practice board from empty to solved, showing only deductions
 * the public-clue hint engine proves (see domain/queensWalkthrough.ts and its
 * tests). The board rendering lives in the shared MarksWalkthrough component;
 * this wrapper supplies the Queens fixture, step data and tools reference.
 *
 * All state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type QueensWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

export function QueensWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: QueensWalkthroughProps) {
  return (
    <MarksWalkthrough
      board={QUEENS_WALKTHROUGH_BOARD}
      steps={QUEENS_WALKTHROUGH_STEPS}
      tools={QUEENS_WALKTHROUGH_TOOLS}
      className="queens-walkthrough"
      familyLabel="Queens"
      toolsNote="Only queens solve the puzzle. Crosses are optional working notes and are never required."
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
    />
  )
}
