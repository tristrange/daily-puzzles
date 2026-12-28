import { useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { CROSS, MAYBE } from '../domain/tracksGame'
import { applyRouteStroke, extendRoutePath } from '../domain/trackRoute'
import {
  TRACKS_WALKTHROUGH_GRID,
  TRACKS_WALKTHROUGH_STEPS,
  TRACKS_WALKTHROUGH_TOOLS,
} from '../domain/tracksWalkthrough'
import { TrackPiece, UndecidedTrackPiece } from './TrackPiece'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './TracksWalkthrough.css'

/**
 * The interactive Train Tracks first-run walkthrough. Steps through a compact
 * certified practice board from empty to solved, showing only deductions the
 * public-clue hint engine proves (see domain/tracksWalkthrough.ts and its
 * tests).
 *
 * The board reuses the exact production visual primitives from
 * TracksBoard/App.css — the same `.tracks`, `.tracks-head`, `.tracks-line`,
 * `.tracks-count`, `.cell`, `.marker` classes, the same `TrackPiece` and
 * `UndecidedTrackPiece` glyphs, and the same clue status underlines — so the
 * teaching board is visually identical to the live game. It is deliberately
 * not the live `TracksBoard`: no picker, no persistence, no timer, no hints,
 * no undo history. Practice cells carry `data-wt-cell` rather than the live
 * board's `data-cell`, so test and assistive selectors for the real board
 * never collide with the practice board.
 *
 * Rehearsals use the real input logic: the drag rehearsal traces its path
 * through `extendRoutePath` and commits through `applyRouteStroke` — the same
 * functions the live board uses — clamped to the taught path so every
 * committed state is correct; the tap rehearsal is a real button whose
 * revealed mark is exactly what a pencil tap places (proven by the domain
 * tests). All state is in-memory; nothing here writes game progress, stats,
 * hints or scores.
 */

export type TracksWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: () => void
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean
}

const grid = TRACKS_WALKTHROUGH_GRID
const steps = TRACKS_WALKTHROUGH_STEPS

/** Occupied cells per line: pieces and ? count, crosses and empty do not. */
function lineCounts(pieces: readonly number[]) {
  const rows = new Array<number>(grid.height).fill(0)
  const cols = new Array<number>(grid.width).fill(0)
  pieces.forEach((value, cell) => {
    if (value === 0 || value === CROSS) return
    const { row, col } = grid.coords(cell)
    rows[row] = (rows[row] ?? 0) + 1
    cols[col] = (cols[col] ?? 0) + 1
  })
  return { rows, cols }
}

/** The same under/met/over status the live board's clue gutter shows. */
function countStatus(count: number, clue: number): string {
  return count > clue ? 'over' : count === clue && clue > 0 ? 'met' : 'under'
}

export function TracksWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: TracksWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  /** Step indices whose rehearsal the learner has completed. */
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  /** The in-progress drag path (null when no drag is active). */
  const [dragPath, setDragPath] = useState<readonly number[] | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)

  const step = steps[stepIndex]!
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)

  // The step's cumulative pieces, with unrehearsed hidden cells showing the
  // previous step's values — the learner's own move reveals them.
  const displayPieces = useMemo(() => {
    const previous = stepIndex === 0 ? grid.givens : steps[stepIndex - 1]!.pieces
    if (!rehearse || rehearseDone) return step.pieces
    const hidden = new Set(rehearse.hiddenCells)
    return step.pieces.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
  }, [step, stepIndex, rehearse, rehearseDone])

  // Live drag preview: the real stroke logic infers the pieces.
  const shownPieces = useMemo(() => {
    if (!dragPath || dragPath.length < 2 || rehearse?.kind !== 'drag') return displayPieces
    return applyRouteStroke({ grid, pieces: displayPieces }, dragPath).pieces
  }, [dragPath, displayPieces, rehearse])

  const { rows: rowCounts, cols: colCounts } = useMemo(() => lineCounts(shownPieces), [shownPieces])
  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])

  const goTo = (index: number) => {
    setStepIndex(index)
    setConfirmed(false)
    setDragPath(null)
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

  const drag = rehearse?.kind === 'drag' && !rehearseDone ? rehearse : null

  const onCellPointerDown = (event: ReactPointerEvent<HTMLSpanElement>, cell: number) => {
    if (!drag || event.button !== 0 || event.ctrlKey) return
    if (cell !== drag.path[0]) return
    event.preventDefault()
    boardRef.current?.setPointerCapture(event.pointerId)
    setDragPath([cell])
  }

  const onBoardPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || !dragPath) return
    // Touch captures the pointer on the first cell, so ask the document what
    // is under it — the same technique the live board uses.
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-wt-cell]')
    if (!under || !boardRef.current?.contains(under)) return
    const cell = Number(under.getAttribute('data-wt-cell'))
    if (!Number.isInteger(cell)) return
    const next = extendRoutePath({ grid, pieces: displayPieces }, dragPath, cell)
    // Clamp to the taught path: only prefixes of it are accepted, so every
    // committed state is a correct one.
    if (next.length <= drag.path.length && next.every((c, i) => c === drag.path[i])) {
      setDragPath(next)
    }
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || !dragPath) return
    if (boardRef.current?.hasPointerCapture(event.pointerId)) {
      boardRef.current.releasePointerCapture(event.pointerId)
    }
    if (dragPath.length === drag.path.length) completeRehearsal()
    setDragPath(null)
  }

  const cancelDrag = () => setDragPath(null)

  const renderCell = (cell: number) => {
    const value = shownPieces[cell] ?? 0
    const given = grid.pieceAt(cell) !== 0
    const isTapTarget = rehearse?.kind === 'tap' && !rehearseDone && cell === rehearse.cell
    const classes = ['cell']
    if (given) classes.push('given')
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (drag && drag.path.includes(cell)) classes.push('walkthrough-drag-cell')
    if (step.showSolved && value >= 1 && value <= 6) classes.push('walkthrough-route')
    const content =
      value === CROSS ? (
        <span className="marker mark" aria-hidden="true">&times;</span>
      ) : value === MAYBE ? (
        <span className="marker maybe" aria-hidden="true"><UndecidedTrackPiece /></span>
      ) : value >= 1 && value <= 6 ? (
        <span className="marker"><TrackPiece piece={value} /></span>
      ) : null

    if (isTapTarget) {
      const { row, col } = grid.coords(cell)
      return (
        <button
          key={`cell-${cell}`}
          type="button"
          data-wt-cell={cell}
          className={`${classes.join(' ')} walkthrough-rehearse`}
          aria-label={`Place an undecided track mark at row ${row + 1}, column ${col + 1}`}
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
        className={classes.join(' ')}
        aria-hidden="true"
        onPointerDown={(event) => onCellPointerDown(event, cell)}
      >
        {content}
      </span>
    )
  }

  const renderClue = (key: string, clue: number, count: number) => (
    <span key={key} className="tracks-count" aria-hidden="true" data-count={count} data-status={countStatus(count, clue)}>
      {clue}
    </span>
  )

  const trackCells = shownPieces.filter((v) => v !== 0 && v !== CROSS).length
  const crossCells = shownPieces.filter((v) => v === CROSS).length

  return (
    <WalkthroughShell
      className="tracks-walkthrough"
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
          items={TRACKS_WALKTHROUGH_TOOLS}
          note="Only shaped track solves the puzzle. × marks are optional notes; ? marks count towards the totals but must be given a direction before the route can finish."
        />
      }
    >
      <div
        className="tracks tracks-walkthrough-board"
        style={
          {
            '--tracks-cols': grid.width,
            '--tracks-rows': grid.height,
            '--tracks-gutter': '1.7em',
          } as CSSProperties
        }
      >
        <div className="tracks-head">
          <span className="tracks-count" aria-hidden="true" />
          {grid.colClues.map((clue, col) => renderClue(`col-${col}`, clue, colCounts[col] ?? 0))}
        </div>
        <div
          ref={boardRef}
          className={`board walkthrough-board${drag ? ' walkthrough-drag-active' : ''}${step.showSolved ? ' walkthrough-solved' : ''}`}
          role="group"
          aria-label={`Practice Train Tracks board, step: ${step.title}. ${trackCells} track cells, ${crossCells} crossed out.`}
          onPointerMove={onBoardPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={cancelDrag}
        >
          {Array.from({ length: grid.height }, (_, row) => (
            <div key={row} className="tracks-line">
              {renderClue(`row-${row}`, grid.rowClues[row] ?? 0, rowCounts[row] ?? 0)}
              {Array.from({ length: grid.width }, (_, col) => renderCell(grid.index(row, col)))}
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
