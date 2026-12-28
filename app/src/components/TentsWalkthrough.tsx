import { useMemo, useRef, useState, type CSSProperties } from 'react'
import type { TentsMark } from '../domain/tents'
import {
  TENTS_WALKTHROUGH_BOARD,
  TENTS_WALKTHROUGH_STEPS,
  TENTS_WALKTHROUGH_TOOLS,
} from '../domain/tentsWalkthrough'
import { TentsSymbol } from './TentsSymbol'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './TentsWalkthrough.css'

/**
 * The interactive Tents first-run walkthrough. Steps through a compact
 * certified practice board from empty to solved, showing only deductions the
 * public-clue hint engine proves (see domain/tentsWalkthrough.ts and its
 * tests). No step asserts that a tent belongs to a particular nearby tree
 * unless the engine proved the pairing.
 *
 * The board reuses the exact production visual primitives from
 * TentsBoard/App.css — the same `.tents-board-shell`, `.tents-head`,
 * `.tents-row`, `.tents-board`, `.tents-clue`, `.tents-cell` classes, the same
 * `TentsSymbol` tree/tent/grass glyphs, and the same clue status colouring —
 * so the teaching board is visually identical to the live game. It is
 * deliberately not the live `TentsBoard`: no picker, no persistence, no
 * timer, no hints, no undo history. Practice cells carry `data-wt-cell`
 * rather than the live board's `data-cell`, so test and assistive selectors
 * for the real board never collide with the practice board.
 *
 * Rehearsals are single taps (button activations, so keyboard works too) whose
 * revealed marks are exactly what the hint engine proves at that point. All
 * state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type TentsWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: () => void
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean
}

const board = TENTS_WALKTHROUGH_BOARD
const steps = TENTS_WALKTHROUGH_STEPS
const size = board.size

/** The same met/error clue status the live board's gutter shows. */
function clueState(actual: number, clue: number): string | undefined {
  return actual > clue ? 'error' : actual === clue ? 'met' : undefined
}

export function TentsWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: TentsWalkthroughProps) {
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
    const previous: readonly TentsMark[] =
      stepIndex === 0 ? Array<TentsMark>(size * size).fill(0) : steps[stepIndex - 1]!.marks
    if (!rehearse || rehearseDone) return step.marks
    const hidden = new Set(rehearse.hiddenCells)
    return step.marks.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
  }, [step, stepIndex, rehearse, rehearseDone])

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])

  const lineTents = (cells: readonly number[]) => cells.filter((cell) => displayMarks[cell] === 1).length
  const rowCells = (row: number) => Array.from({ length: size }, (_, col) => row * size + col)
  const colCells = (col: number) => Array.from({ length: size }, (_, row) => row * size + col)

  const goTo = (index: number) => {
    setStepIndex(index)
    setConfirmed(false)
    // Keep a rehearsal only while its step is still ahead of or at the
    // current one; navigating back before it lets the learner do it again.
    setRehearsed((prev) => new Set([...prev].filter((i) => i <= index)))
  }

  const completeRehearsal = () => {
    // Move focus before the rehearsal button unmounts, so keyboard navigation
    // and Escape remain inside the dialog.
    headingRef.current?.focus({ preventScroll: true })
    setRehearsed((prev) => new Set(prev).add(stepIndex))
    setConfirmed(true)
  }

  const renderCell = (cell: number) => {
    const tree = board.trees.includes(cell)
    const mark = displayMarks[cell] ?? 0
    const isTarget = rehearse !== undefined && !rehearseDone && cell === rehearse.cell
    const classes = ['tents-cell']
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (isTarget) classes.push('walkthrough-rehearse')
    if (step.showSolved && mark === 1) classes.push('walkthrough-route')
    const symbol = tree ? <TentsSymbol kind="tree" /> : mark === 1 ? <TentsSymbol kind="tent" /> : mark === 2 ? <TentsSymbol kind="grass" /> : null
    const row = Math.floor(cell / size)
    const col = cell % size

    if (isTarget) {
      const what = rehearse.value === 1 ? 'a tent' : 'grass'
      return (
        <button
          key={`cell-${cell}`}
          type="button"
          data-wt-cell={cell}
          data-tree={tree || undefined}
          data-mark={mark}
          className={classes.join(' ')}
          aria-label={`Place ${what} at row ${row + 1}, column ${col + 1}`}
          onClick={completeRehearsal}
        >
          {symbol}
        </button>
      )
    }
    return (
      <span
        key={`cell-${cell}`}
        data-wt-cell={cell}
        data-tree={tree || undefined}
        data-mark={mark}
        className={classes.join(' ')}
        aria-hidden="true"
      >
        {symbol}
      </span>
    )
  }

  const renderClue = (key: string, clue: number, actual: number) => (
    <span key={key} className="tents-clue" aria-hidden="true" data-state={clueState(actual, clue)}>
      {clue}
    </span>
  )

  const tentCount = displayMarks.filter((mark) => mark === 1).length

  return (
    <WalkthroughShell
      className="tents-walkthrough"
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
          items={TENTS_WALKTHROUGH_TOOLS}
          note="Only tents solve the puzzle. Grass marks and highlights are working notes and are never required."
        />
      }
    >
      <div
        className="tents-board-shell tents-walkthrough-board"
        style={{ '--tents-size': size } as CSSProperties}
      >
        <div className="tents-head">
          <span aria-hidden="true" />
          {board.colClues.map((clue, col) => renderClue(`col-${col}`, clue, lineTents(colCells(col))))}
        </div>
        <div
          className={`tents-board walkthrough-board${step.showSolved ? ' walkthrough-solved' : ''}`}
          role="group"
          aria-label={`Practice Tents board, step: ${step.title}. ${tentCount} tents placed.`}
        >
          {board.rowClues.map((clue, row) => (
            <div key={row} className="tents-row">
              {renderClue(`row-${row}`, clue, lineTents(rowCells(row)))}
              {rowCells(row).map((cell) => renderCell(cell))}
            </div>
          ))}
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
