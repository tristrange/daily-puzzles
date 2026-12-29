import {
  STAR_BATTLE_WALKTHROUGH_BOARD,
  STAR_BATTLE_WALKTHROUGH_STEPS,
  STAR_BATTLE_WALKTHROUGH_TOOLS,
} from '../domain/starBattleWalkthrough'
import { MarksWalkthrough } from './MarksWalkthrough'

/**
 * The interactive Star Battle first-run walkthrough. Steps through a
 * certified 8×8 two-star practice board from empty to solved, showing only
 * deductions the public-clue hint engine proves (see
 * domain/starBattleWalkthrough.ts and its tests).
 *
 * An 8×8 board cannot keep 44px tap targets inside a 320px phone panel, so
 * the board renders at a fixed cell size inside a scrollable frame and the
 * rehearsal target is scrolled into view when its step appears — deliberate
 * focus/target handling rather than shrinking cells below the touch-target
 * floor. The board rendering lives in the shared MarksWalkthrough component;
 * this wrapper supplies the Star Battle fixture, step data, quota markers
 * and tools reference.
 *
 * All state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type StarBattleWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

export function StarBattleWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: StarBattleWalkthroughProps) {
  return (
    <MarksWalkthrough
      board={STAR_BATTLE_WALKTHROUGH_BOARD}
      steps={STAR_BATTLE_WALKTHROUGH_STEPS}
      tools={STAR_BATTLE_WALKTHROUGH_TOOLS}
      className="star-battle-walkthrough"
      familyLabel="Star Battle"
      toolsNote="Only stars solve the puzzle. Crosses are optional working notes and are never required."
      showQuotas
      scrollable
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
    />
  )
}
