import { useMemo, useRef, useState } from 'react'
import { editNurikabeCell, createNurikabeGame, NURIKABE_NAMES } from '../domain/nurikabe'
import {
  NURIKABE_WALKTHROUGH_BOARD,
  NURIKABE_WALKTHROUGH_STEPS,
  NURIKABE_WALKTHROUGH_TOOLS,
} from '../domain/nurikabeWalkthrough'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './Nurikabe.css'
import './NurikabeWalkthrough.css'

/**
 * The interactive Nurikabe first-run walkthrough. Steps through a compact
 * certified 4×4 practice board from the initial clues to solved, showing only
 * deductions the public-clue deduction engine proves (see
 * domain/nurikabeWalkthrough.ts and its tests).
 *
 * The board reuses the exact production visual primitives from NurikabeBoard
 * and Nurikabe.css — the same `.nurikabe-board`, `.nurikabe-row`,
 * `.nurikabe-cell` classes, the same clue number styling, sea shading and
 * land dot — so the teaching board is visually identical to the live game. It
 * is deliberately not the live `NurikabeBoard`: no picker, no persistence, no
 * timer, no hints, no undo history, no island inspection. Practice cells
 * carry `data-wt-cell` rather than the live board's `data-cell`, so test and
 * assistive selectors for the real board never collide with the practice
 * board.
 *
 * A 4×4 board fits inside a 320px phone panel with cells well above the 44px
 * touch-target floor, so no scrollable frame is needed.
 *
 * Rehearsals are single taps (button activations, so keyboard works too)
 * whose revealed marks are exactly what `nextNurikabeDeduction` proves at
 * that point. All state is in-memory; nothing here writes game progress,
 * stats, hints or scores.
 */

export type NurikabeWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

const board = NURIKABE_WALKTHROUGH_BOARD
const steps = NURIKABE_WALKTHROUGH_STEPS
const size = board.size

export function NurikabeWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: NurikabeWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  /** Step indices whose rehearsal the learner has completed. */
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const step = steps[stepIndex]!
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)

  // The step's cumulative marks, with unrehearsed hidden cells showing the
  // previous step's values — the learner's own tap reveals them.
  const displayMarks = useMemo(() => {
    const previous = stepIndex === 0 ? createNurikabeGame(board) : steps[stepIndex - 1]!.marks
    if (!rehearse || rehearseDone) return step.marks
    const hidden = new Set(rehearse.hiddenCells)
    return step.marks.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
  }, [step, stepIndex, rehearse, rehearseDone])

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const support = useMemo(() => new Set(step.supportCells ?? []), [step.supportCells])

  const goTo = (index: number) => {
    setStepIndex(index)
    setConfirmed(false)
    setRehearsed((prev) => new Set([...prev].filter((i) => i <= index)))
  }

  const completeRehearsal = () => {
    if (!rehearse) return
    // Verify the rehearsal applies the real editNurikabeCell transition.
    const previous = stepIndex === 0 ? createNurikabeGame(board) : steps[stepIndex - 1]!.marks
    const after = editNurikabeCell(board, previous, rehearse.cell, rehearse.value)
    if (after[rehearse.cell] !== rehearse.value) return
    // Move focus before the rehearsal button unmounts, so keyboard navigation
    // and Escape remain inside the dialog.
    headingRef.current?.focus({ preventScroll: true })
    setRehearsed((prev) => new Set(prev).add(stepIndex))
    setConfirmed(true)
  }

  const renderCell = (cell: number) => {
    const clue = board.clues[cell] ?? 0
    const mark = displayMarks[cell] ?? 0
    const isTarget = rehearse !== undefined && !rehearseDone && cell === rehearse.cell
    const row = Math.floor(cell / size)
    const col = cell % size

    const classes = ['nurikabe-cell']
    if (support.has(cell)) classes.push('walkthrough-support')
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (isTarget) classes.push('walkthrough-rehearse')
    if (step.showSolved && mark === 1) classes.push('walkthrough-route')

    const content = clue > 0
      ? clue
      : mark === 2
        ? <span className="nurikabe-land-dot" aria-hidden="true" />
        : null

    const what = rehearse?.value === 1 ? 'sea' : 'land'

    // Accessible name matching the live board: row, column, clue or mark state.
    const cellLabel = clue > 0
      ? `Row ${row + 1}, column ${col + 1}, island ${clue}, fixed land`
      : `Row ${row + 1}, column ${col + 1}, ${NURIKABE_NAMES[mark]}`

    if (isTarget) {
      return (
        <button
          key={`cell-${cell}`}
          type="button"
          data-wt-cell={cell}
          data-mark={mark}
          data-clue={clue > 0 || undefined}
          className={classes.join(' ')}
          aria-label={`Mark ${what} at row ${row + 1}, column ${col + 1}`}
          onClick={completeRehearsal}
        >
          {content}
        </button>
      )
    }
    return (
      <span
        key={`cell-${cell}`}
        data-wt-cell={cell}
        data-mark={mark}
        data-clue={clue > 0 || undefined}
        className={classes.join(' ')}
        role="img"
        aria-label={cellLabel}
      >
        {content}
      </span>
    )
  }

  const seaCount = displayMarks.filter((m) => m === 1).length
  const landCount = displayMarks.filter((m) => m === 2).length

  return (
    <WalkthroughShell
      className="nurikabe-walkthrough"
      steps={steps}
      stepIndex={stepIndex}
      onGoTo={goTo}
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
      headingRef={headingRef}
      tools={
        <WalkthroughTools
          heading="Board tools"
          items={NURIKABE_WALKTHROUGH_TOOLS}
          note="Only the sea and island areas solve the puzzle. Land dots are optional working notes and are never required."
        />
      }
    >
      <div
        className={`nurikabe-board nurikabe-walkthrough-board walkthrough-board${step.showSolved ? ' walkthrough-solved' : ''}`}
        role="group"
        aria-label={`Practice Nurikabe board, step: ${step.title}. ${seaCount} sea cells, ${landCount} land cells marked.`}
      >
        {Array.from({ length: size }, (_, row) => (
          <div role="row" className="nurikabe-row" key={row}>
            {Array.from({ length: size }, (_, col) => renderCell(row * size + col))}
          </div>
        ))}
      </div>

      <p className="walkthrough-body">{step.body}</p>

      {rehearse && !rehearseDone && (
        <p className="walkthrough-rehearse-prompt" role="status">{rehearse.prompt}</p>
      )}
      {rehearse && rehearseDone && confirmed && (
        <p className="walkthrough-rehearse-success" role="status">{rehearse.success}</p>
      )}
    </WalkthroughShell>
  )
}
