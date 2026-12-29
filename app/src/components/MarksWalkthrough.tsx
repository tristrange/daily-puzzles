import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Board } from '../domain/board'
import type { CellState } from '../domain/game'
import { nextCellState, regionAnchorCell, starsPerRow, type GameState } from '../domain/game'
import { createGame, setCell } from '../domain/game'
import { PUZZLE_PIECE } from '../domain/games'
import { markInk, regionColours, regionEdgeInk } from '../lib/colours'
import { regionBoundaryEdges } from '../lib/regionEdges'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './MarksWalkthrough.css'

/**
 * Shared board renderer for the marks-family first-run walkthroughs (Queens
 * and Star Battle). Both games play on the same `Board` model — coloured
 * regions, row/column/region quotas, no-touch — so one component renders
 * both, parameterised by the step data, piece glyph and whether quota
 * markers show.
 *
 * The board reuses the exact production visual primitives from
 * InteractiveBoard/App.css — the same `.board`, `.cell`, `.marker`,
 * `.capacity` classes, the same `regionColours` swatches, the same
 * `regionBoundaryEdges` outlines and the same `markInk`/`regionEdgeInk`
 * contrast measuring — so the teaching board is visually identical to the
 * live game. It is deliberately not the live `InteractiveBoard`: no roving
 * tabindex, no persistence, no timer, no hints, no undo history. Practice
 * cells carry `data-wt-cell` rather than the live board's `data-cell`, so
 * test and assistive selectors for the real board never collide with the
 * practice board.
 *
 * Rehearsals apply the real tap cycle (empty → cross → piece → empty) via
 * `nextCellState` — the same transition the live board's `cycleCell` uses.
 * A piece rehearsal from an empty cell therefore takes two taps: the first
 * shows the intermediate cross, the second places the piece and reveals the
 * step's hidden cells (auto-marks and consequence crosses). A cross
 * rehearsal takes one tap. A piece rehearsal on an already-crossed cell
 * takes one tap (cross → piece). Keyboard activation (Enter/Space on the
 * focused button) follows the same cycle. All state is in-memory; nothing
 * here writes game progress, stats, hints or scores.
 *
 * Each step distinguishes `supportCells` (the regions, rows or columns
 * providing the evidence for a deduction) from `highlightCells` (the cells
 * the deduction acts on). Support cells render with a dashed accent outline;
 * highlight cells render with a solid inset ring.
 *
 * When `scrollable` is set (the 8×8 Star Battle fixture, which cannot keep
 * 44px cells inside a 320px panel), the board renders at a fixed cell size
 * inside a scrollable frame and the rehearsal target is scrolled into view
 * when its step appears — deliberate focus/target handling rather than
 * shrinking cells below the touch-target floor.
 */

export type MarksWalkthroughRehearsal = {
  readonly cell: number
  readonly value: CellState
  readonly hiddenCells: readonly number[]
  readonly prompt: string
  readonly success: string
}

export type MarksWalkthroughStep = {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly cells: readonly CellState[]
  readonly highlightCells?: readonly number[]
  readonly supportCells?: readonly number[]
  readonly rehearse?: MarksWalkthroughRehearsal
  readonly showSolved?: boolean
}

export type MarksWalkthroughProps = {
  readonly board: Board
  readonly steps: readonly MarksWalkthroughStep[]
  readonly tools: readonly { readonly name: string; readonly description: string }[]
  /** Family root class, e.g. "queens-walkthrough"; the shell adds "walkthrough". */
  readonly className: string
  /** Family label for accessible names, e.g. "Queens" or "Star Battle". */
  readonly familyLabel: string
  /** Board tools note shown under the tools list on the final step. */
  readonly toolsNote: string
  /** Show live-style quota markers (Star Battle only). */
  readonly showQuotas?: boolean
  /** Render at a fixed cell size inside a scrollable frame (large boards). */
  readonly scrollable?: boolean
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

/**
 * The cell state the rehearsal target showed before this step (from the
 * previous step's cumulative cells), which determines how many taps the real
 * cycle needs to reach the rehearsal's target value.
 */
function previousCellState(
  steps: readonly MarksWalkthroughStep[],
  stepIndex: number,
  cell: number,
): CellState {
  if (stepIndex === 0) return 'empty'
  return steps[stepIndex - 1]!.cells[cell] ?? 'empty'
}

export function MarksWalkthrough({
  board,
  steps,
  tools,
  className,
  familyLabel,
  toolsNote,
  showQuotas = false,
  scrollable = false,
  onDone,
  doneLabel = 'Start playing',
  showNavigation = true,
}: MarksWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  /** Taps applied to the rehearsal target in the current step (0 = not started). */
  const [rehearsalTaps, setRehearsalTaps] = useState(0)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const step = steps[stepIndex]!
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)
  const piece = PUZZLE_PIECE[board.puzzleType]
  const size = board.size

  // The cell state the rehearsal target started this step in.
  const rehearsalStartState: CellState = rehearse
    ? previousCellState(steps, stepIndex, rehearse.cell)
    : 'empty'

  // Build a minimal GameState for the target cell so the real `nextCellState`
  // transition determines what each tap does — the same cycle the live board
  // uses, not a simplified approximation.
  const targetGameState = useMemo((): GameState => {
    let game = createGame(board)
    if (rehearsalStartState !== 'empty') {
      game = setCell(game, rehearse?.cell ?? 0, rehearsalStartState)
    }
    // Apply intermediate taps.
    for (let i = 0; i < rehearsalTaps; i++) {
      const cell = rehearse?.cell ?? 0
      const next = nextCellState(game, cell)
      game = setCell(game, cell, next)
    }
    return game
  }, [board, rehearse, rehearsalStartState, rehearsalTaps])

  const targetCurrentState: CellState = rehearse
    ? rehearsalTaps === 0
      ? rehearsalStartState
      : targetGameState.queens.has(rehearse.cell)
        ? 'queen'
        : targetGameState.marks.has(rehearse.cell)
          ? 'mark'
          : 'empty'
    : 'empty'

  // Whether the rehearsal is complete: the target has reached the step's value.
  const rehearsalComplete = rehearse !== undefined && targetCurrentState === rehearse.value

  // The step's cumulative cells, with unrehearsed hidden cells showing the
  // previous step's values — the learner's own taps reveal them. During an
  // incomplete piece rehearsal, the target shows its intermediate cycle state
  // (e.g. cross after the first tap) while hidden cells stay hidden.
  const displayCells = useMemo(() => {
    const previous: readonly CellState[] =
      stepIndex === 0 ? Array<CellState>(size * size).fill('empty') : steps[stepIndex - 1]!.cells
    if (!rehearse || rehearseDone) return step.cells
    const hidden = new Set(rehearse.hiddenCells)
    const result = step.cells.map((value, cell) => (hidden.has(cell) ? previous[cell]! : value))
    // During an incomplete rehearsal, the target shows its current cycle state.
    if (!rehearsalComplete && rehearsalTaps > 0) {
      return result.map((value, cell) => (cell === rehearse.cell ? targetCurrentState : value))
    }
    return result
  }, [step, steps, stepIndex, rehearse, rehearseDone, rehearsalComplete, rehearsalTaps, targetCurrentState, size])

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const support = useMemo(() => new Set(step.supportCells ?? []), [step.supportCells])

  // Production visual primitives: same swatches, inks and edge geometry the
  // live InteractiveBoard uses.
  const colours = useMemo(() => regionColours(board), [board])
  const edges = useMemo(() => regionBoundaryEdges(board), [board])
  const styles = useMemo(
    () =>
      Array.from({ length: board.regionCount }, (_, region) => {
        const background = colours[region] ?? '#e5e4e7'
        return {
          backgroundColor: background,
          '--mark-ink': markInk(background),
          '--region-edge-ink': regionEdgeInk(background),
        } as CSSProperties
      }),
    [board, colours],
  )

  // Quota counts from the displayed cells (placed pieces only, never marks).
  const quotaCounts = useMemo(() => {
    if (!showQuotas) return null
    const rows = Array<number>(size).fill(0)
    const cols = Array<number>(size).fill(0)
    const regions = Array<number>(board.regionCount).fill(0)
    displayCells.forEach((state, cell) => {
      if (state !== 'queen') return
      const { row, col } = board.coords(cell)
      rows[row]! += 1
      cols[col]! += 1
      regions[board.regionAt(cell)]! += 1
    })
    return { rows, cols, regions }
  }, [showQuotas, board, displayCells, size])

  const perRow = starsPerRow(board)

  // Scroll the rehearsal target into view when its step appears (scrollable
  // boards only). Deliberate focus handling: the target is brought into view
  // rather than shrinking cells below the touch-target floor.
  useEffect(() => {
    if (!scrollable || !rehearse || rehearseDone) return
    const frame = scrollRef.current
    if (!frame) return
    const target = frame.querySelector<HTMLElement>(`[data-wt-cell="${rehearse.cell}"]`)
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [scrollable, rehearse, rehearseDone, stepIndex])

  const goTo = (index: number) => {
    setStepIndex(index)
    setConfirmed(false)
    setRehearsalTaps(0)
    setRehearsed((prev) => new Set([...prev].filter((i) => i <= index)))
  }

  /**
   * One tap on the rehearsal target, applying the real `nextCellState`
   * cycle. When the target reaches the step's value, the rehearsal completes:
   * focus moves to the heading before the button unmounts, and the step's
   * hidden cells are revealed.
   */
  const handleRehearsalTap = () => {
    if (!rehearse) return
    const next = rehearsalTaps + 1
    setRehearsalTaps(next)
    // Check whether this tap completes the rehearsal by computing the state
    // after this tap.
    let game = createGame(board)
    if (rehearsalStartState !== 'empty') {
      game = setCell(game, rehearse.cell, rehearsalStartState)
    }
    for (let i = 0; i < next; i++) {
      const cellNext = nextCellState(game, rehearse.cell)
      game = setCell(game, rehearse.cell, cellNext)
    }
    const afterState: CellState = game.queens.has(rehearse.cell)
      ? 'queen'
      : game.marks.has(rehearse.cell)
        ? 'mark'
        : 'empty'
    if (afterState === rehearse.value) {
      headingRef.current?.focus({ preventScroll: true })
      setRehearsed((prev) => new Set(prev).add(stepIndex))
      setConfirmed(true)
    }
  }

  const cellStateAt = (cell: number): CellState => displayCells[cell] ?? 'empty'

  const classNameFor = (cell: number): string => {
    const classes = ['cell']
    const edge = edges[cell]
    if (edge?.top) classes.push('region-edge-top')
    if (edge?.right) classes.push('region-edge-right')
    if (edge?.bottom) classes.push('region-edge-bottom')
    if (edge?.left) classes.push('region-edge-left')
    if (support.has(cell)) classes.push('walkthrough-support')
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    return classes.join(' ')
  }

  const renderCell = (cell: number) => {
    const region = board.regionAt(cell)
    const state = cellStateAt(cell)
    const isTarget = rehearse !== undefined && !rehearseDone && cell === rehearse.cell
    const classes = classNameFor(cell)
    const classList = isTarget ? `${classes} walkthrough-rehearse` : classes
    const solvedClass = step.showSolved && state === 'queen' ? ' walkthrough-route' : ''

    const content = (
      <>
        {showQuotas && quotaCounts && regionAnchorCell(board, region) === cell && (
          <span
            className="capacity"
            aria-hidden="true"
            data-state={
              quotaCounts.regions[region]! > (board.regionCapacity[region] ?? 0)
                ? 'over'
                : quotaCounts.regions[region]! === (board.regionCapacity[region] ?? 0)
                  ? 'met'
                  : 'open'
            }
          >
            {quotaCounts.regions[region]}/{board.regionCapacity[region]}
          </span>
        )}
        {state === 'queen' && (
          <span className="marker" aria-hidden="true">{piece.glyph}</span>
        )}
        {state === 'mark' && (
          <span className="marker mark" aria-hidden="true">×</span>
        )}
      </>
    )

    if (isTarget) {
      // The aria-label describes the next tap's effect, matching the real cycle.
      const nextState = nextCellState(targetGameState, cell)
      const actionLabel =
        nextState === 'queen'
          ? `place a ${piece.noun}`
          : nextState === 'mark'
            ? 'place a cross'
            : 'clear the cell'
      const tapHint = rehearsalTaps === 0 && rehearse.value === 'queen' && rehearsalStartState === 'empty'
        ? ' (first of two taps)'
        : ''
      return (
        <button
          key={`cell-${cell}`}
          type="button"
          data-wt-cell={cell}
          className={`${classList}${solvedClass}`}
          style={styles[region]}
          aria-label={`${actionLabel} at row ${Math.floor(cell / size) + 1}, column ${(cell % size) + 1}${tapHint}`}
          onClick={handleRehearsalTap}
        >
          {content}
        </button>
      )
    }
    return (
      <span
        key={`cell-${cell}`}
        data-wt-cell={cell}
        className={`${classList}${solvedClass}`}
        style={styles[region]}
        aria-hidden="true"
      >
        {content}
      </span>
    )
  }

  const placedCount = displayCells.filter((state) => state === 'queen').length

  const boardGrid = (
    <div
      className={`board walkthrough-board${step.showSolved ? ' walkthrough-solved' : ''}`}
      role="group"
      aria-label={`Practice ${familyLabel} board, step: ${step.title}. ${placedCount} ${placedCount === 1 ? piece.noun : piece.plural} placed.`}
      style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}
    >
      {Array.from({ length: size }, (_, row) => (
        <div key={row} role="row" style={{ display: 'contents' }}>
          {Array.from({ length: size }, (_, col) => renderCell(board.index(row, col)))}
        </div>
      ))}
    </div>
  )

  // Quota frame: dot counters along the top and left edges (Star Battle only),
  // mirroring the live board's quota-frame layout.
  const boardWithQuotas = showQuotas && quotaCounts ? (
    <div className="quota-frame" style={{ '--size': size } as CSSProperties}>
      <div className="quota-corner" aria-hidden="true" />
      <div className="quota-cols" role="group" aria-label="Column star counts">
        {quotaCounts.cols.map((count, col) => (
          <QuotaDotCounter key={col} count={count} quota={perRow} label={`Column ${col + 1}`} />
        ))}
      </div>
      <div className="quota-rows" role="group" aria-label="Row star counts">
        {quotaCounts.rows.map((count, row) => (
          <QuotaDotCounter key={row} count={count} quota={perRow} label={`Row ${row + 1}`} />
        ))}
      </div>
      {boardGrid}
    </div>
  ) : (
    boardGrid
  )

  // The prompt changes after the first tap of a two-tap piece rehearsal.
  const promptText = rehearse && !rehearseDone && rehearsalTaps > 0 && !rehearsalComplete
    ? `Cross placed. Tap again to place the ${piece.noun} — the real board cycles empty → cross → ${piece.noun}.`
    : rehearse?.prompt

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
      tools={
        <WalkthroughTools heading="Board tools" items={tools} note={toolsNote} />
      }
    >
      {scrollable ? (
        <div ref={scrollRef} className="marks-walkthrough-scroll" tabIndex={0}
          role="region" aria-label={`Scrollable practice ${familyLabel} board`}>
          <div className="marks-walkthrough-fixed">
            {boardWithQuotas}
          </div>
        </div>
      ) : (
        <div className="marks-walkthrough-board">{boardWithQuotas}</div>
      )}

      <p className="walkthrough-body">{step.body}</p>

      {rehearse && !rehearseDone && promptText && (
        <p className="walkthrough-rehearse-prompt" role="status">{promptText}</p>
      )}
      {rehearse && rehearseDone && confirmed && (
        <p className="walkthrough-rehearse-success" role="status">{rehearse.success}</p>
      )}
    </WalkthroughShell>
  )
}

/**
 * One edge quota counter: exactly `quota` dot slots that fill as pieces land,
 * plus one over-marker slot reserved for over-quota lines. Read-only in the
 * walkthrough (no mark-group action); shape carries the state so met and over
 * never depend on colour alone.
 */
function QuotaDotCounter({ count, quota, label }: {
  readonly count: number
  readonly quota: number
  readonly label: string
}) {
  const state = count > quota ? 'over' : count === quota ? 'met' : 'open'
  const readoutLabel = `${label}: ${count} of ${quota} stars placed${state === 'met' ? ', quota met' : state === 'over' ? ', over quota' : ''}`
  return (
    <span className="quota-counter" data-state={state} role="img" aria-label={readoutLabel}>
      {Array.from({ length: quota }, (_, i) => (
        <span key={i} aria-hidden="true"
          className={i < count ? 'quota-dot filled' : 'quota-dot'} />
      ))}
      <span aria-hidden="true" className="quota-dot over-marker" />
    </span>
  )
}
