import { useMemo, useRef, useState } from 'react'
import { editTrio, TRIO_NAMES, type TrioValue } from '../domain/trio'
import {
  TRIO_WALKTHROUGH_BOARD,
  TRIO_WALKTHROUGH_STEPS,
  TRIO_WALKTHROUGH_TOOLS,
} from '../domain/trioWalkthrough'
import { TrioSymbol } from './TrioSymbol'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './TrioWalkthrough.css'

/**
 * The interactive Trio first-run walkthrough. Steps through a certified 9×9
 * practice board from the givens to solved, showing only deductions the
 * public-clue deduction engine proves (see domain/trioWalkthrough.ts and its
 * tests).
 *
 * The board reuses the exact production visual primitives from TrioBoard and
 * App.css — the same `.trio-board`, `.trio-row`, `.trio-cell-wrap`,
 * `.trio-cell`, `.trio-symbol`, `.trio-relation` and `.trio-notes` classes,
 * the same `TrioSymbol` glyphs and the same given corner-dot styling — so the
 * teaching board is visually identical to the live game. It is deliberately
 * not the live `TrioBoard`: no picker, no persistence, no timer, no hints, no
 * undo history. Practice cells carry `data-wt-cell` rather than the live
 * board's `data-cell`, so test and assistive selectors for the real board
 * never collide with the practice board.
 *
 * A 9×9 board cannot keep 44px tap targets inside a 320px phone panel, so
 * the board renders at a fixed cell size inside a scrollable frame and the
 * rehearsal target is scrolled into view when its step appears — deliberate
 * focus/target handling rather than shrinking cells below the touch-target
 * floor (the same approach the Star Battle walkthrough uses for its 8×8
 * fixture).
 *
 * Rehearsals are single taps (button activations, so keyboard works too)
 * whose revealed symbols are exactly what `deduceTrio` proves at that point.
 * All state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type TrioWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

const board = TRIO_WALKTHROUGH_BOARD
const steps = TRIO_WALKTHROUGH_STEPS
const SIZE = 9

export function TrioWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: TrioWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  /** Step indices whose rehearsal the learner has completed. */
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const step = steps[stepIndex]!
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)

  // The step's cumulative cells, with unrehearsed hidden cells showing the
  // previous step's values — the learner's own tap reveals them.
  const displayCells = useMemo(() => {
    const previous: readonly TrioValue[] =
      stepIndex === 0 ? board.givens : steps[stepIndex - 1]!.cells
    if (!rehearse || rehearseDone) return step.cells
    const hidden = new Set(rehearse.hiddenCells)
    return step.cells.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
  }, [step, stepIndex, rehearse, rehearseDone])

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const support = useMemo(() => new Set(step.supportCells ?? []), [step.supportCells])

  // Scroll the rehearsal target into view when its step appears.
  // Deliberate focus handling: the target is brought into view rather than
  // shrinking cells below the touch-target floor.
  const scrollToTarget = (cell: number) => {
    const frame = scrollRef.current
    if (!frame) return
    const target = frame.querySelector<HTMLElement>(`[data-wt-cell="${cell}"]`)
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }

  const goTo = (index: number) => {
    setStepIndex(index)
    setConfirmed(false)
    setRehearsed((prev) => new Set([...prev].filter((i) => i <= index)))
    const target = steps[index]?.rehearse
    if (target && !rehearsed.has(index)) {
      requestAnimationFrame(() => scrollToTarget(target.cell))
    }
  }

  const completeRehearsal = () => {
    if (!rehearse) return
    // Verify the rehearsal applies the real editTrio transition.
    const previous = stepIndex === 0 ? board.givens : steps[stepIndex - 1]!.cells
    const game = { cells: [...previous], notes: Array<number>(81).fill(0) }
    const after = editTrio(board, game, rehearse.cell, { value: rehearse.value })
    if (after.cells[rehearse.cell] !== rehearse.value) return
    // Move focus before the rehearsal button unmounts, so keyboard navigation
    // and Escape remain inside the dialog.
    headingRef.current?.focus({ preventScroll: true })
    setRehearsed((prev) => new Set(prev).add(stepIndex))
    setConfirmed(true)
  }

  const renderCell = (cell: number) => {
    const value = displayCells[cell] ?? 0
    const given = board.givens[cell] !== 0
    const isTarget = rehearse !== undefined && !rehearseDone && cell === rehearse.cell
    const row = Math.floor(cell / SIZE)
    const col = cell % SIZE

    // Relation markers on this cell (drawn between cells, like the live board).
    const relations = board.relations.filter((edge) => edge.first === cell)

    const classes = ['trio-cell']
    if (given) classes.push('given')
    if (support.has(cell)) classes.push('walkthrough-support')
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (isTarget) classes.push('walkthrough-rehearse')
    if (step.showSolved && value !== 0 && !given) classes.push('walkthrough-route')

    const content = value !== 0 ? <TrioSymbol value={value as 1 | 2 | 3} /> : null

    // Accessible name for the cell: row, column, symbol state, given status
    // and any link clues touching it — matching the live board's naming.
    const symbolName = value !== 0 ? TRIO_NAMES[value as 1 | 2 | 3] : 'empty'
    const relationNames = board.relations
      .filter((edge) => edge.first === cell || edge.second === cell)
      .map((edge) => {
        const other = edge.first === cell ? edge.second : edge.first
        const otherRow = Math.floor(other / SIZE) + 1
        const otherCol = (other % SIZE) + 1
        return `${edge.kind === 'same' ? 'same as' : 'different from'} row ${otherRow}, column ${otherCol}`
      })
    const cellLabel = `Row ${row + 1}, column ${col + 1}, ${symbolName}${given ? ', given' : ''}${relationNames.length ? `; ${relationNames.join('; ')}` : ''}`

    const cellButton = isTarget ? (
      <button
        key={`cell-${cell}`}
        type="button"
        data-wt-cell={cell}
        data-given={given || undefined}
        className={classes.join(' ')}
        aria-label={`Place a ${rehearse.value === 1 ? 'sun' : rehearse.value === 2 ? 'moon' : 'star'} at row ${row + 1}, column ${col + 1}`}
        onClick={completeRehearsal}
      >
        {content}
      </button>
    ) : (
      <span
        key={`cell-${cell}`}
        data-wt-cell={cell}
        data-given={given || undefined}
        className={classes.join(' ')}
        role="img"
        aria-label={cellLabel}
      >
        {content}
      </span>
    )

    return (
      <div role="presentation" className="trio-cell-wrap" key={`wrap-${cell}`}>
        {cellButton}
        {relations.map((edge) => (
          <span
            key={edge.second}
            aria-hidden="true"
            className={`trio-relation ${edge.second === cell + 1 ? 'trio-relation-right' : 'trio-relation-down'}`}
          >
            {edge.kind === 'same' ? '=' : '×'}
          </span>
        ))}
      </div>
    )
  }

  const placedCount = displayCells.filter((v) => v !== 0).length

  return (
    <WalkthroughShell
      className="trio-walkthrough"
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
          items={TRIO_WALKTHROUGH_TOOLS}
          note="Only placed symbols solve the puzzle. Notes are optional working marks and are never required."
        />
      }
    >
      <div
        ref={scrollRef}
        className="trio-walkthrough-scroll"
        tabIndex={0}
        role="region"
        aria-label="Scrollable practice Trio board"
      >
        <div className="trio-walkthrough-fixed">
          <div
            className={`trio-board walkthrough-board${step.showSolved ? ' walkthrough-solved' : ''}`}
            role="group"
            aria-label={`Practice Trio board, step: ${step.title}. ${placedCount} symbols placed.`}
          >
            {Array.from({ length: SIZE }, (_, row) => (
              <div role="row" className="trio-row" key={row}>
                {Array.from({ length: SIZE }, (_, col) => renderCell(row * SIZE + col))}
              </div>
            ))}
          </div>
        </div>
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
