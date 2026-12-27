import { historyCommand } from '../lib/useMoveHistory'
/**
 * The playable Train Tracks board: a semantic ARIA grid a keyboard user can drive
 * end to end. The focused cell uses a roving tabindex (exactly one cell is in the
 * tab order), and the arrow keys move the focus. Enter/Space puts the picked
 * brush in the cell, `1`-`6` put a particular track straight in without touching
 * the picker, `x` marks a cell out, `?` says a track is certain but its direction
 * is not, Delete/Backspace clears it, and Ctrl/Command+Z undoes.
 *
 * ## Why a picker rather than a cycle
 *
 * The marks board cycles empty -> mark -> piece because it has three states. A
 * cell here has nine: the six tracks plus empty, a cross and a maybe. Cycling
 * through nine states to reach one is unusable on a board of twenty-odd pieces, so
 * the choice moves to `TrackPicker` and the click stays one gesture. The arms
 * still run off the cell's own edge, which is what makes reciprocity something the
 * player sees rather than infers.
 *
 * ## Pointer
 *
 * A click puts the picked brush in the cell. Right-click erases, which is the one
 * thing the picker cannot do for you mid-thought — you reach for it after the
 * mistake, not before it — and `contextmenu` is the event a two-finger click on a
 * trackpad raises, so this is the same gesture on a Mac as on a mouse.
 *
 * Pressing and dragging applies the brush to every cell the pointer crosses, so a
 * run of exclusions is one stroke rather than nine clicks. The stroke is one
 * gesture as far as undo is concerned: the board reports the start and the end of
 * it and the view snapshots on the first, so crossing out four cells in a row is
 * one Undo rather than four.
 *
 * ## Draw route mode
 *
 * When `drawMode` is on, a drag traces a route instead of painting the brush.
 * The board collects the cell path as the pointer moves — extending, retracting
 * on backtrack, and interpolating unambiguous fast jumps — and reports it live
 * via `onRoutePreview` so the stage can show the inferred pieces before release.
 * On release the path goes to `onRouteCommit` as one undoable move. A tap (no
 * drag) still applies the picked brush, so the picker and keyboard keep working
 * unchanged in both modes.
 *
 * The counts outside the grid are the clues and are part of the puzzle, so they
 * are drawn rather than left in the file: a row clue that a player has to count
 * cells to find is a clue they cannot use. Each clue also carries the current
 * occupied count as a data attribute, so the player can see at a glance whether
 * a line is under, met, or over — without the board judging correctness.
 *
 * ## Met-clue marking
 *
 * While a line holds exactly its clue, its clue becomes a button: activating it
 * (click, tap, Enter or Space) crosses out every still-empty cell of that line
 * as one undoable move, because no further cell of a met line can join the
 * track. Below or over the clue the clue stays an inert readout. The button
 * keeps the readout's exact footprint, so a line becoming met never shifts the
 * board, and a row clue inside the grid's row is wrapped in a `rowheader` so
 * the row still contains only headers and cells.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { TrackGrid } from '../domain/tracks'
import type { TrackHint } from '../domain/trackHints'
import { extendRoutePath } from '../domain/trackRoute'
import { TrackPiece } from './TrackPiece'
import { MarkLinesControl, type MarkLineOption } from './MarkLinesControl'
import {
  cellState,
  CROSS,
  crossEmptyInLine,
  MAYBE,
  TRACK_CELL_NAME,
  trackLineCells,
  trackLineClue,
  type TrackBrush,
  type TrackConflict,
  type TrackLineRef,
  type TracksGame,
} from '../domain/tracksGame'

export interface TracksBoardProps {
  grid: TrackGrid
  game: TracksGame
  hint?: TrackHint | null
  correctionCell?: number | null
  hintId?: string | undefined
  /** Id of the in-game help text, described alongside any hint panel. */
  instructionsId?: string | undefined
  onRequestHint: () => void
  /** What is wrong, if anything. A cell can break several rules at once. */
  conflicts: readonly TrackConflict[]
  locked?: boolean
  inspection?: { selected: number | null; onSelect: (cell: number) => void }
  /** What a click puts in a cell. Held here so a drag can carry it. */
  brush: TrackBrush
  /** One cell changed, and counts as one move in the history. */
  onBrush: (cell: number, brush: TrackBrush) => void
  onClear: (cell: number) => void
  onUndo: () => void
  onRedo: () => void
  /** A press landed: snapshot the state so the whole stroke is one undo step. */
  onGestureStart: () => void
  /** A cell entered mid-drag. Changes nothing in the history yet. */
  onPaint: (cell: number, brush: TrackBrush) => void
  /**
   * The stroke ended. A non-null `clickedCell` means it never left its cell, and
   * the view applies the click over the top of the paint from the pre-press
   * snapshot; null means the painted board is what happened.
   */
  onGestureEnd: (clickedCell: number | null, brush: TrackBrush) => void
  /** When true, a drag traces a route rather than painting the brush. */
  drawMode?: boolean
  /** Live path update during a route drag, for on-board preview. */
  onRoutePreview?: (path: readonly number[]) => void
  /** The route stroke ended; the path is one undoable move. */
  onRouteCommit?: (path: readonly number[]) => void
  /** The route stroke was cancelled (pointercancel); restore the snapshot. */
  onRouteCancel?: () => void
  /**
   * A met line's clue was activated: cross out the line's remaining empty
   * cells as one move. Absent in lessons, where clues stay inert readouts.
   */
  onCrossLine?: (line: TrackLineRef) => void
}

/**
 * What `conflict` is called out loud.
 *
 * Each rule gets its own sentence because one sentence for all of them names the
 * wrong fault: a route that is fully connected and simply over a row clue is not
 * "not connected", and saying so names a fault the player does not have while
 * hiding the one they do.
 */
function reasonFor(grid: TrackGrid, conflict: TrackConflict): string {
  switch (conflict.rule) {
    case 'mismatched-end': {
      const other = conflict.other
      if (other === undefined) return ', does not meet its neighbour'
      const { row, col } = grid.coords(other)
      return `, does not meet row ${row + 1}, column ${col + 1}`
    }
    case 'unfinished-end':
      // Unreachable through this component — `TracksStage` filters these out, and
      // an end pointing at an empty cell is the normal state of an unfinished
      // board rather than something to mark. Kept so the switch is total, and said
      // plainly if it ever arrives.
      return ', still needs to reach its neighbour'
    case 'off-grid-end':
      return ', runs off the grid, and only the line\u2019s two ends may'
    case 'row-count':
      return `, row ${(conflict.other ?? 0) + 1} already holds its full count`
    case 'col-count':
      return `, column ${(conflict.other ?? 0) + 1} already holds its full count`
  }
}

export function TracksBoard({
  grid,
  game,
  hint = null,
  correctionCell,
  hintId,
  instructionsId,
  onRequestHint,
  conflicts,
  locked = false,
  inspection,
  brush,
  onBrush,
  onClear,
  onUndo,
  onRedo,
  onGestureStart,
  onPaint,
  onGestureEnd,
  drawMode = false,
  onRoutePreview,
  onRouteCommit,
  onRouteCancel,
  onCrossLine,
}: TracksBoardProps) {
  const [focusIndex, setFocusIndex] = useState(0)
  const boardRef = useRef<HTMLDivElement>(null)
  const [painting, setPainting] = useState(false)
  const stroke = useRef<{
    pointerId: number
    firstCell: number
    lastCell: number
    dragged: boolean
    /** Mode at stroke start; a mid-stroke toggle must not change behaviour. */
    drawMode: boolean
  } | null>(null)
  /** The cell path for the in-progress route stroke, oldest first. */
  const routePath = useRef<readonly number[]>([])

  // Moving the roving index is not the same as moving focus, and only the second
  // one moves the focus ring and the screen reader's cursor. Without this, an
  // arrow key acted on the new cell while the board still *looked* focused on the
  // old one — Enter placing a piece the player cannot see where it went.
  //
  // Guarded on the board already holding focus, so mounting does not steal the
  // page's focus from wherever the player actually is.
  useEffect(() => {
    const board = boardRef.current
    if (board === null || !board.contains(document.activeElement)) return
    board.querySelector<HTMLElement>(`[data-cell="${focusIndex}"]`)?.focus()
  }, [focusIndex])
  const puzzleName = PUZZLE_TYPE_LABEL['train-tracks'].toLowerCase()

  // The stroke ends wherever the pointer is released, including off the board, so
  // the listener is on the window for as long as one is live. The handler is held
  // in a ref because painting re-renders on every cell the pointer crosses, and
  // re-subscribing per cell would be pure churn.
  const end = useRef(onGestureEnd)
  const endRoute = useRef(onRouteCommit)
  const cancelRoute = useRef(onRouteCancel)
  useEffect(() => {
    end.current = onGestureEnd
    endRoute.current = onRouteCommit
    cancelRoute.current = onRouteCancel
  })
  useEffect(() => {
    if (!painting) return
    const finish = (event: WindowEventMap['pointerup']) => {
      const current = stroke.current
      if (current === null || event.pointerId !== current.pointerId) return
      stroke.current = null
      setPainting(false)
      if (current.drawMode) {
        if (current.dragged) {
          // The pointer moved during a route gesture. Commit whatever valid
          // path was traced — a short or fully-retracted path is a no-op that
          // restores the snapshot. Never fall back to brush/tap after a
          // rejected move (diagonal, self-crossing, incompatible given).
          const path = routePath.current
          routePath.current = []
          endRoute.current?.(path)
        } else {
          // A tap in draw mode (pointer never left the first cell): apply the
          // picked brush, same as brush mode.
          routePath.current = []
          end.current(current.firstCell, brush)
        }
        return
      }
      routePath.current = []
      // The first cell is already painted, so a press that never left it has
      // still happened: the view reapplies it from the snapshot as a click, and
      // one that did move has painted its run and needs committing as it stands.
      end.current(current.dragged ? null : current.firstCell, brush)
    }
    const cancel = (event: WindowEventMap['pointercancel']) => {
      const current = stroke.current
      if (current === null || event.pointerId !== current.pointerId) return
      stroke.current = null
      setPainting(false)
      routePath.current = []
      if (current.drawMode) {
        // A cancelled route stroke restores the pre-stroke snapshot: no history
        // entry, no persistence write, no tap-brush fallback.
        cancelRoute.current?.()
      } else {
        // Brush mode keeps its existing semantics: a cancelled drag commits
        // the cells painted so far as one move (endStroke with null), and a
        // cancelled tap applies the brush as a click. This matches the
        // pre-draw-mode behaviour where pointercancel shared the pointerup
        // handler.
        end.current(current.dragged ? null : current.firstCell, brush)
      }
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
    return () => {
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
    }
  }, [brush, painting])

  const beginStroke = (event: PointerEvent<HTMLDivElement>, cell: number) => {
    // `ctrlKey` because on macOS the browser reports a two-finger click as a
    // *primary* press with the modifier set, not as button 2. Without this the
    // board paints the brush and then the contextmenu handler erases it, and the
    // cell ends up as the erase left it — which looks like a broken right-click.
    if (event.button !== 0 || event.ctrlKey) return
    if (locked) {
      if (inspection) { setFocusIndex(cell); inspection.onSelect(cell); boardRef.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true }) }
      return
    }
    // A second pointer during an active stroke is ignored: the stroke ref is
    // already set and the pointerId check in continueStroke/finish rejects it.
    if (stroke.current !== null) return
    stroke.current = { pointerId: event.pointerId, firstCell: cell, lastCell: cell, dragged: false, drawMode }
    onGestureStart()
    if (drawMode) {
      routePath.current = [cell]
      onRoutePreview?.(routePath.current)
    } else {
      onPaint(cell, brush)
    }
    setPainting(true)
  }

  const continueStroke = (event: PointerEvent<HTMLDivElement>) => {
    const current = stroke.current
    if (current === null || locked || event.pointerId !== current.pointerId) return
    // Touch captures the pointer on the first cell, so the event target is not
    // the cell under the cursor; ask the document what is there.
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-cell]')
    if (under === null || under === undefined) return
    const cell = Number(under.getAttribute('data-cell'))
    if (!Number.isInteger(cell) || cell === current.lastCell) return
    if (current.drawMode) {
      const nextPath = extendRoutePath(game, routePath.current, cell)
      if (nextPath === routePath.current) {
        // Path rejected (ambiguous jump, self-crossing, or incompatible
        // given). Mark the gesture as moved so release cannot fall back to
        // brush/tap, but leave lastCell unchanged — the next move is still
        // relative to the last valid path cell.
        current.dragged = true
        return
      }
      routePath.current = nextPath
      current.dragged = true
      current.lastCell = cell
      onRoutePreview?.(routePath.current)
      return
    }
    current.dragged = true
    current.lastCell = cell
    onPaint(cell, brush)
  }

  /**
   * Undo/redo belong to the whole board — cells, the row clues inside the
   * grid, the column clue strip and the mark-lines control — so they are
   * handled once here on the root, and a clue-focused Ctrl/Command+Z undoes
   * immediately without painting or needing cell focus. Editing keys stay on
   * the grid handler below, restricted to cells; a locked board (lessons, a
   * solved puzzle) ignores history keys exactly as it always did.
   */
  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (locked) return
    const command = historyCommand(event)
    if (!command) return
    event.preventDefault()
    if (stroke.current !== null) return
    if (command === 'undo') onUndo()
    else onRedo()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A met clue button sits inside its row and keeps its own keyboard
    // behaviour; only keys aimed at a cell may drive the board.
    if ((event.target as HTMLElement).closest('[data-cell]') === null) return
    if (locked) {
      if (!inspection) return
      const { row, col } = grid.coords(focusIndex)
      const navigation: Record<string, number> = { ArrowUp: Math.max(0, row - 1) * grid.width + col,
        ArrowDown: Math.min(grid.height - 1, row + 1) * grid.width + col,
        ArrowLeft: row * grid.width + Math.max(0, col - 1), ArrowRight: row * grid.width + Math.min(grid.width - 1, col + 1),
        Home: row * grid.width, End: row * grid.width + grid.width - 1 }
      const destination = navigation[event.key]
      if (destination !== undefined) { event.preventDefault(); setFocusIndex(destination); inspection.onSelect(destination) }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inspection.onSelect(focusIndex) }
      return
    }
    const { row, col } = grid.coords(focusIndex)
    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault()
        if (row > 0) setFocusIndex(focusIndex - grid.width)
        break
      case 'ArrowDown':
        event.preventDefault()
        if (row < grid.height - 1) setFocusIndex(focusIndex + grid.width)
        break
      case 'ArrowLeft':
        event.preventDefault()
        if (col > 0) setFocusIndex(focusIndex - 1)
        break
      case 'ArrowRight':
        event.preventDefault()
        if (col < grid.width - 1) setFocusIndex(focusIndex + 1)
        break
      case 'Home':
        event.preventDefault()
        setFocusIndex(row * grid.width)
        break
      case 'End':
        event.preventDefault()
        setFocusIndex(row * grid.width + grid.width - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        onBrush(focusIndex, brush)
        break
      // One key per state, the way the marks board has one key per mark. Without
      // these, Enter with a fixed brush would put the same piece in every cell,
      // which is worse than the cycle it replaced: it cannot reach the other six.
      case 'h':
      case 'H':
        event.preventDefault()
        if (stroke.current === null) onRequestHint()
        break
      case 'x':
      case 'X':
        event.preventDefault()
        onBrush(focusIndex, CROSS)
        break
      case '?':
        event.preventDefault()
        onBrush(focusIndex, MAYBE)
        break
      case '1':
      case '2':
      case '3':
      case '4':
      case '5':
      case '6':
        event.preventDefault()
        onBrush(focusIndex, Number(event.key))
        break
      case 'Delete':
      case 'Backspace':
        event.preventDefault()
        onClear(focusIndex)
        break
    }
  }

  const pieceAt = (cell: number): number => game.pieces[cell] ?? 0

  /**
   * Occupied cells per row and column — pieces and ? count, crosses and empty
   * do not. This is the same rule `trackConflicts` uses for clue limits, so the
   * indicator beside each clue agrees with the conflict highlighting. It says
   * nothing about correctness: a line can be exactly met and still wrong.
   */
  const { rowCounts, colCounts } = useMemo(() => {
    const rows = new Array<number>(grid.height).fill(0)
    const cols = new Array<number>(grid.width).fill(0)
    for (let cell = 0; cell < grid.cellCount; cell += 1) {
      const value = game.pieces[cell] ?? 0
      if (value === 0 || value === CROSS) continue
      const { row, col } = grid.coords(cell)
      rows[row] = (rows[row] ?? 0) + 1
      cols[col] = (cols[col] ?? 0) + 1
    }
    return { rowCounts: rows, colCounts: cols }
  }, [game, grid])

  const conflictCells = useMemo(
    () => new Set(conflicts.map((conflict) => conflict.cell)),
    [conflicts],
  )

  // Each rule gets its own words. One word for all of them was worse than none: a
  // fully connected route that simply exceeds a row clue was announced as "not
  // connected", which names a fault the player does not have and hides the one
  // they do. A cell can break several, so the reasons are collected and joined.
  const faults = useMemo(() => {
    const text = new Map<number, string>()
    for (const conflict of conflicts) {
      const words = reasonFor(grid, conflict)
      text.set(conflict.cell, text.has(conflict.cell) ? `${text.get(conflict.cell)}, ${words}` : words)
    }
    return text
  }, [conflicts, grid])

  const support = new Set(hint?.steps.flatMap((step) => [...step.group]) ?? [])
  const target = hint?.cell ?? correctionCell
  const labelFor = (cell: number): string => {
    const { row, col } = grid.coords(cell)
    const what =
      grid.pieceAt(cell) !== 0
        ? `given ${TRACK_CELL_NAME[pieceAt(cell)] ?? 'track'}`
        : TRACK_CELL_NAME[pieceAt(cell)] ?? 'empty'
    const clue = `, row ${rowCounts[row] ?? 0} of ${grid.rowClues[row] ?? 0}, column ${colCounts[col] ?? 0} of ${grid.colClues[col] ?? 0}`
    return `Row ${row + 1}, column ${col + 1}, ${what}${clue}${faults.get(cell) ?? ''}${target === cell ? ', hint target' : support.has(cell) ? ', hint support' : ''}`
  }

  const classNameFor = (cell: number): string => {
    const classes = ['cell']
    // A given is a clue, and the player has to be able to see which pieces are
    // clues while playing. Nothing else says so: clicking one does nothing, which
    // without this reads as a broken board rather than a fixed cell.
    if (grid.pieceAt(cell) !== 0) classes.push('given')
    if (conflictCells.has(cell)) classes.push('conflict')
    return classes.join(' ')
  }

  const renderCell = (cell: number) => {
    const state = cellState(game, cell)
    return (
      <div
        key={cell}
        role="gridcell"
        data-cell={cell}
        data-hint={target === cell ? 'target' : support.has(cell) ? 'support' : undefined}
        data-selected={inspection?.selected === cell ? true : undefined}
        aria-selected={inspection ? inspection.selected === cell : undefined}
        aria-label={labelFor(cell)}
        className={classNameFor(cell)}
        tabIndex={cell === focusIndex ? 0 : -1}
        onPointerDown={(event) => beginStroke(event, cell)}
        onPointerMove={continueStroke}
        onClick={(event) => { if (inspection && event.detail === 0) inspection.onSelect(cell) }}
        onContextMenu={(event) => {
          event.preventDefault()
          if (locked) return
          onBrush(cell, 0)
        }}
        onFocus={() => setFocusIndex(cell)}
      >
        {state === 'piece' && (
          <span className="marker">
            <TrackPiece piece={pieceAt(cell)} />
          </span>
        )}
        {state === 'cross' && (
          <span className="marker mark" aria-hidden="true">
            &times;
          </span>
        )}
        {state === 'maybe' && (
          <span className="marker maybe" aria-hidden="true">
            ?
          </span>
        )}
      </div>
    )
  }

  /** Whether a line's occupied count is under, met, or over its clue. */
  const countStatus = (count: number, clue: number): string =>
    count > clue ? 'over' : count === clue && clue > 0 ? 'met' : 'under'

  /**
   * One line's clue in the gutter. While a line is exactly met the clue is a
   * button that crosses out the line's remaining empty cells — the count rule
   * is the same one the conflict highlighting uses, so the action fires exactly
   * when the underline says the line is met (a zero clue with nothing placed
   * counts as genuinely met). Below or over the clue, and in lessons or on a
   * locked board, the clue stays the inert readout it always was.
   *
   * A row clue lives inside the grid's row, where only headers and cells may
   * sit, so its button is wrapped in a rowheader; the column clues sit in
   * their own group above the grid, labelled only while one of them is a
   * button so an all-readout gutter stays silent. Either way the clue keeps
   * its exact footprint — the button is styled to occupy the same box as the
   * readout — so a line becoming met never moves the board.
   */
  const cluesActive = onCrossLine !== undefined && !locked
  /**
   * The lines the mark-lines chooser offers: exactly those whose crossing
   * would change something, so a chosen option is never a no-op. Eligibility
   * is decided by the transition itself — the same function the clue buttons
   * and the stage run — so the chooser can never drift from the gutter.
   */
  const markOptions = useMemo<MarkLineOption<TrackLineRef>[]>(() => {
    if (!cluesActive) return []
    const options: MarkLineOption<TrackLineRef>[] = []
    const consider = (line: TrackLineRef) => {
      if (crossEmptyInLine(game, line) === game) return
      const clue = trackLineClue(grid, line)
      if (clue === null) return
      const name = line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`
      const count = line.kind === 'row' ? rowCounts[line.index] ?? 0 : colCounts[line.index] ?? 0
      options.push({
        key: `${line.kind}:${line.index}`,
        value: line,
        text: `${name} · ${count}/${clue}`,
        label: `${name}, ${count} of ${clue} tracks, mark remaining empty cells as no track`,
      })
    }
    for (let row = 0; row < grid.height; row += 1) consider({ kind: 'row', index: row })
    for (let col = 0; col < grid.width; col += 1) consider({ kind: 'col', index: col })
    return options
  }, [cluesActive, game, grid, rowCounts, colCounts])
  const renderClue = (line: TrackLineRef, clue: number, count: number, inRow: boolean) => {
    const status = countStatus(count, clue)
    if (!cluesActive || count !== clue) {
      return (
        <span key={line.index} className="tracks-count" aria-hidden="true"
          data-count={count} data-status={status}>
          {clue}
        </span>
      )
    }
    const name = line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`
    const empty = trackLineCells(grid, line)
      .filter((cell) => (game.pieces[cell] ?? 0) === 0 && grid.pieceAt(cell) === 0).length
    const label = `${name}, ${count} of ${clue} tracks, ${empty > 0 ? 'mark remaining empty cells as no track' : 'no empty cells left to mark'}`
    // The button only renders when the count meets the clue, so it always reads
    // as met — including a zero clue with nothing placed, where the inert
    // readout stays plain. That keeps an actionable clue visibly distinct from
    // a readout on touch, where there is no hover to reveal it.
    const button = (
      <button key={line.index} type="button" className="tracks-count tracks-clue-action"
        data-count={count} data-status="met" aria-label={label} title={label}
        onClick={() => onCrossLine(line)}>
        {clue}
      </button>
    )
    return inRow ? <div key={line.index} role="rowheader">{button}</div> : button
  }

  // The column strip is a labelled group only while one of its clues is a
  // button; an all-readout gutter stays out of the accessibility tree, exactly
  // as it did before the action existed.
  const headActive = cluesActive && grid.colClues.some((clue, col) => (colCounts[col] ?? 0) === clue)

  return (
    <div
      className="tracks"
      onKeyDown={onRootKeyDown}
      style={
        {
          '--tracks-cols': grid.width,
          '--tracks-rows': grid.height,
          '--tracks-gutter': '1.7em',
        } as CSSProperties
      }
    >
      {/*
        The clues are a gutter beside the grid, not cells in it: a row's count
        belongs to the row, not to the cell it happens to sit beside. Two sibling
        CSS grids with the same column template line their columns up without the
        clue ever entering the grid's rows, which is what keeps `role="grid"`
        honest — a `role="row"` may contain gridcells and nothing else. A met
        clue becomes a button (wrapped in a rowheader when it sits inside a row)
        that crosses out the line's remaining empty cells; see `renderClue`.
      */}
      <div className="tracks-head" role={headActive ? 'group' : undefined} aria-label={headActive ? 'Column clues' : undefined}>
        <span className="tracks-count" aria-hidden="true" />
        {grid.colClues.map((clue, col) => renderClue({ kind: 'col', index: col }, clue, colCounts[col] ?? 0, false))}
      </div>
      <div
        ref={boardRef}
        className={
          painting
            ? 'board playable painting'
            : drawMode
              ? 'board playable draw-mode'
              : 'board playable'
        }
        role="grid"
        aria-describedby={[instructionsId, hintId].filter(Boolean).join(' ') || undefined}
        aria-label={`${grid.width} by ${grid.height} ${puzzleName} puzzle. Rows need ${grid.rowClues.join(', ')} cells; columns need ${grid.colClues.join(', ')}`}
        onKeyDown={onKeyDown}
      >
        {Array.from({ length: grid.height }, (_, row) => (
          <div key={row} role="row" className="tracks-line">
            {renderClue({ kind: 'row', index: row }, grid.rowClues[row] ?? 0, rowCounts[row] ?? 0, true)}
            {Array.from({ length: grid.width }, (_, col) => renderCell(grid.index(row, col)))}
          </div>
        ))}
      </div>
      {/* Below the grid, so opening the chooser never moves the board. Always
          rendered while the clues are actionable — a stable position that
          never pops in or out as lines become met. */}
      {cluesActive && onCrossLine && (
        <MarkLinesControl
          options={markOptions}
          onSelect={onCrossLine}
          groupLabel="Completed lines with empty cells left to mark"
        />
      )}
    </div>
  )
}
