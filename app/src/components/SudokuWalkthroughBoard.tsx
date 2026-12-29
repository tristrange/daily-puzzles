import { useEffect, useMemo, useRef, useState } from 'react'
import { isKillerSudokuBoard, type KillerSudokuBoard } from '../domain/killerSudoku'
import { sudokuCellName, sudokuDigits, type SudokuBoard } from '../domain/sudoku'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './SudokuWalkthrough.css'

/**
 * Shared board renderer for the Sudoku-family first-run walkthroughs (Sudoku
 * and Killer Sudoku). Both games play on the same 9×9 grid — digits, pencil
 * marks, 3×3 box borders — so one component renders both, parameterised by
 * the step data and whether cages are drawn.
 *
 * The board reuses the exact production visual primitives from
 * SudokuBoard/App.css — the same `.sudoku-board`, `.sudoku-row`,
 * `.sudoku-cell`, `.sudoku-value`, `.sudoku-notes`, `.killer-cage` and
 * `.killer-sum` classes, the same box borders and cage outlines — so the
 * teaching board is visually identical to the live game. It is deliberately
 * not the live `SudokuBoard`: no roving tabindex, no persistence, no timer,
 * no hints, no undo history. Practice cells carry `data-wt-cell` rather than
 * the live board's `data-cell`, so test and assistive selectors for the real
 * board never collide with the practice board.
 *
 * A 9×9 board cannot keep 44px cells inside a 320px phone panel, so the
 * practice board renders at a fixed cell size inside a scrollable frame and
 * scrolls the rehearsal target into view when its step appears — the same
 * deliberate focus/target handling the Star Battle walkthrough uses, rather
 * than shrinking cells below the touch-target floor.
 *
 * Rehearsals mirror the real entry flow: the learner selects the target cell,
 * then taps a digit on the keypad. A 'place' rehearsal enters the digit; a
 * 'note' rehearsal toggles its pencil mark with Notes on. All state is
 * in-memory; nothing here writes game progress, stats, hints or scores.
 *
 * Each step distinguishes `supportCells` (the cage-mates, peers or unit
 * providing the evidence for a deduction) from `highlightCells` (the cells
 * the deduction acts on). Support cells render with a dashed accent outline;
 * highlight cells render with a solid inset ring.
 */

export type SudokuWalkthroughRehearsal = {
  readonly cell: number
  readonly digit: number
  /** 'place' enters a digit; 'note' toggles a pencil mark. Defaults to 'place'. */
  readonly kind?: 'place' | 'note'
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type SudokuWalkthroughStep = {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly cells: readonly number[]
  readonly notes?: readonly number[]
  readonly highlightCells?: readonly number[]
  readonly supportCells?: readonly number[]
  readonly rehearse?: SudokuWalkthroughRehearsal
  readonly showSolved?: boolean
}

export type SudokuWalkthroughBoardProps = {
  readonly board: SudokuBoard | KillerSudokuBoard
  readonly steps: readonly SudokuWalkthroughStep[]
  readonly tools: readonly { readonly name: string; readonly description: string }[]
  /** Family root class, e.g. "sudoku-walkthrough"; the shell adds "walkthrough". */
  readonly className: string
  /** Family label for accessible names, e.g. "Sudoku" or "Killer Sudoku". */
  readonly familyLabel: string
  /** Board tools note shown under the tools list on the final step. */
  readonly toolsNote: string
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

const SIZE = 9

export function SudokuWalkthroughBoard({
  board,
  steps,
  tools,
  className,
  familyLabel,
  toolsNote,
  onDone,
  doneLabel = 'Start playing',
  showNavigation = true,
}: SudokuWalkthroughBoardProps) {
  const [stepIndex, setStepIndex] = useState(0)
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  /** The cell the learner has selected for the current rehearsal (null = none). */
  const [selectedCell, setSelectedCell] = useState<number | null>(null)
  /** Whether Notes mode is on for a notes rehearsal. */
  const [notesOn, setNotesOn] = useState(false)
  /** Pencil marks the learner has toggled during a notes rehearsal. */
  const [rehearsalNotes, setRehearsalNotes] = useState<ReadonlyMap<number, number>>(new Map())
  const headingRef = useRef<HTMLHeadingElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const step = steps[stepIndex]!
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)
  const killer = isKillerSudokuBoard(board) ? (board as KillerSudokuBoard) : null
  const cages = killer?.cages ?? null

  // The step's cumulative cells, with unrehearsed hidden cells showing the
  // previous step's values — the learner's own move reveals them.
  const displayCells = useMemo(() => {
    const previous: readonly number[] =
      stepIndex === 0 ? board.givens : steps[stepIndex - 1]!.cells
    if (!rehearse || rehearseDone) return step.cells
    const hidden = new Set(rehearse.hiddenCells)
    return step.cells.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
  }, [step, steps, stepIndex, rehearse, rehearseDone, board.givens])

  // The step's cumulative notes, plus any the learner toggled during a
  // notes rehearsal.
  const displayNotes = useMemo(() => {
    const base = step.notes ?? Array<number>(81).fill(0)
    const kind = rehearse?.kind ?? 'place'
    if (!rehearse || kind !== 'note' || rehearseDone) return base
    const result = [...base]
    for (const [cell, mask] of rehearsalNotes) result[cell] = mask
    // Hidden cells show the previous step's notes until the rehearsal completes.
    const previous: readonly number[] =
      stepIndex === 0 ? Array<number>(81).fill(0) : steps[stepIndex - 1]!.notes ?? Array<number>(81).fill(0)
    const hidden = new Set(rehearse.hiddenCells)
    return result.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
  }, [step, steps, stepIndex, rehearse, rehearseDone, rehearsalNotes])

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const support = useMemo(() => new Set(step.supportCells ?? []), [step.supportCells])

  // Scroll the rehearsal target into view when its step appears.
  useEffect(() => {
    if (!rehearse || rehearseDone) return
    const frame = scrollRef.current
    if (!frame) return
    const target = frame.querySelector<HTMLElement>(`[data-wt-cell="${rehearse.cell}"]`)
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [rehearse, rehearseDone, stepIndex])

  const goTo = (index: number) => {
    setStepIndex(index)
    setConfirmed(false)
    setSelectedCell(null)
    setNotesOn(false)
    setRehearsalNotes(new Map())
    setRehearsed((prev) => new Set([...prev].filter((i) => i <= index)))
  }

  const completeRehearsal = () => {
    headingRef.current?.focus({ preventScroll: true })
    setRehearsed((prev) => new Set(prev).add(stepIndex))
    setConfirmed(true)
  }

  /** Select the rehearsal target cell (the first step of the entry flow). */
  const handleCellTap = (cell: number) => {
    if (!rehearse || rehearseDone || cell !== rehearse.cell) return
    setSelectedCell(cell)
  }

  /** Tap a digit on the keypad: place it or toggle its note. */
  const handleDigitTap = (digit: number) => {
    if (!rehearse || rehearseDone || selectedCell !== rehearse.cell) return
    const kind = rehearse.kind ?? 'place'
    if (kind === 'note' && !notesOn) return
    if (digit !== rehearse.digit) return
    if (kind === 'note') {
      const bit = 1 << (digit - 1)
      const current = rehearsalNotes.get(rehearse.cell) ?? 0
      setRehearsalNotes(new Map(rehearsalNotes).set(rehearse.cell, current ^ bit))
    }
    completeRehearsal()
  }

  const renderCell = (cell: number) => {
    const row = Math.floor(cell / SIZE)
    const col = cell % SIZE
    const value = displayCells[cell] ?? 0
    const given = board.givens[cell] !== 0
    const notes = sudokuDigits(displayNotes[cell] ?? 0)
    const cage = cages?.find((entry) => entry.cells.includes(cell))
    const clue = cage && cell === Math.min(...cage.cells)
    const isTarget = rehearse !== undefined && !rehearseDone && cell === rehearse.cell
    const isSelected = selectedCell === cell

    const classes = ['sudoku-cell']
    if (given) classes.push('wt-given')
    if (support.has(cell)) classes.push('walkthrough-support')
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (isTarget) classes.push('walkthrough-rehearse')
    if (isSelected) classes.push('walkthrough-selected')
    if (step.showSolved && value !== 0 && !given) classes.push('walkthrough-route')

    const content = (
      <>
        {cage && (
          <span
            className="killer-cage"
            aria-hidden="true"
            data-top={row === 0 || !cage.cells.includes(cell - 9)}
            data-right={col === 8 || !cage.cells.includes(cell + 1)}
            data-bottom={row === 8 || !cage.cells.includes(cell + 9)}
            data-left={col === 0 || !cage.cells.includes(cell - 1)}
          />
        )}
        {clue && <span className="killer-sum" aria-hidden="true">{cage!.sum}</span>}
        {value !== 0 ? (
          <span className="sudoku-value">{value}</span>
        ) : notes.length > 0 ? (
          <span className="sudoku-notes" aria-hidden="true">
            {Array.from({ length: 3 }, (_, noteRow) => (
              <span className="sudoku-notes-row" key={noteRow}>
                {Array.from({ length: 3 }, (_, noteCol) => {
                  const digit = noteRow * 3 + noteCol + 1
                  return <span key={digit}>{notes.includes(digit) ? digit : ''}</span>
                })}
              </span>
            ))}
          </span>
        ) : null}
      </>
    )

    const boxRight = col === 2 || col === 5
    const boxBottom = row === 2 || row === 5
    const dataAttrs = {
      'data-box-right': boxRight || undefined,
      'data-box-bottom': boxBottom || undefined,
      // Match the production board's cage-clue marker so App.css repositions
      // the digit below the absolute cage total instead of overlapping it.
      'data-cage-clue': clue ? true : undefined,
    }

    // The aria-label describes the cell truthfully: coordinates, value or
    // notes, given status, and cage membership.
    const labelParts = [sudokuCellName(cell)]
    if (value !== 0) labelParts.push(String(value))
    else labelParts.push('Empty')
    if (given) labelParts.push('given')
    if (cage) labelParts.push(`cage total ${cage.sum}`)
    if (notes.length > 0) labelParts.push(`notes ${notes.join(', ')}`)
    const ariaLabel = labelParts.join(', ')

    if (isTarget) {
      return (
        <button
          key={`cell-${cell}`}
          type="button"
          data-wt-cell={cell}
          className={classes.join(' ')}
          {...dataAttrs}
          aria-label={`${ariaLabel}. ${selectedCell === cell ? 'Selected — tap a digit on the keypad.' : 'Tap to select.'}`}
          aria-pressed={isSelected}
          onClick={() => handleCellTap(cell)}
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
        {...dataAttrs}
        aria-hidden="true"
      >
        {content}
      </span>
    )
  }

  const filledCount = displayCells.filter((v) => v !== 0).length

  // The keypad: shown during a rehearsal so the learner can enter the digit.
  const showKeypad = rehearse !== undefined && !rehearseDone
  const rehearsalKind = rehearse?.kind ?? 'place'
  const keypadDisabled = selectedCell !== rehearse?.cell || (rehearsalKind === 'note' && !notesOn)

  return (
    <WalkthroughShell
      className={className}
      steps={steps}
      stepIndex={stepIndex}
      onGoTo={goTo}
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
      headingRef={headingRef}
      tools={<WalkthroughTools heading="Board tools" items={tools} note={toolsNote} />}
    >
      <div
        ref={scrollRef}
        className="sudoku-walkthrough-scroll"
        tabIndex={0}
        role="region"
        aria-label={`Scrollable practice ${familyLabel} board`}
      >
        <div className="sudoku-walkthrough-fixed">
          <div
            className={`sudoku-board walkthrough-board${step.showSolved ? ' walkthrough-solved' : ''}`}
            role="group"
            aria-label={`Practice ${familyLabel} board, step: ${step.title}. ${filledCount} of 81 cells filled.`}
          >
            {Array.from({ length: SIZE }, (_, row) => (
              <div key={row} className="sudoku-row" role="row">
                {Array.from({ length: SIZE }, (_, col) => renderCell(row * SIZE + col))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {showKeypad && (
        <div className="sudoku-walkthrough-keypad" role="group" aria-label="Practice keypad">
          {rehearsalKind === 'note' && (
            <button
              type="button"
              className="tool-button notes-toggle"
              aria-pressed={notesOn}
              onClick={() => setNotesOn(!notesOn)}
            >
              Notes
            </button>
          )}
          {Array.from({ length: 9 }, (_, i) => i + 1).map((digit) => (
            <button
              key={digit}
              type="button"
              className="tool-button"
              disabled={keypadDisabled}
              aria-label={`Enter ${digit}`}
              onClick={() => handleDigitTap(digit)}
            >
              {digit}
            </button>
          ))}
        </div>
      )}

      <p className="walkthrough-body">{step.body}</p>

      {rehearse && !rehearseDone && (
        <p className="walkthrough-rehearse-prompt" role="status">
          {selectedCell === rehearse.cell
            ? rehearsalKind === 'note' && !notesOn
              ? 'Turn on Notes, then tap the digit.'
              : `Cell selected. Tap ${rehearse.digit} on the keypad.`
            : rehearse.prompt}
        </p>
      )}
      {rehearse && rehearseDone && confirmed && (
        <p className="walkthrough-rehearse-success" role="status">{rehearse.success}</p>
      )}
    </WalkthroughShell>
  )
}
