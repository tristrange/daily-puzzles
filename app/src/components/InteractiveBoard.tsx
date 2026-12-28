/**
 * The playable board: a semantic ARIA grid a keyboard user can drive end to
 * end. The focused cell uses a roving tabindex (exactly one cell is in the
 * tab order), and the arrow keys move the focus. Enter/Space place or take
 * back a piece, X toggles an X mark, Delete/Backspace clears the cell and H
 * asks for a hint; Ctrl/Command+Z undoes. A `locked` board still navigates by
 * keyboard but refuses to change any cell. The piece's name and glyph follow
 * the board's puzzle type (queen / star). Screen-reader users get a per-cell
 * label describing the position and contents; longer announcements (hint text,
 * conflict warnings) live in a visually hidden `aria-live` region owned by the
 * puzzle view.
 *
 * ## Pointer
 *
 * A left click cycles the cell — empty, then a mark, then a piece, then empty
 * again — so crossing out (by far the most common move) is one click and placing
 * a piece is two. Right-click still toggles a mark directly, for anyone who
 * would rather not cycle, and the keyboard keeps one key per state, because
 * cycling is a convenience for a mouse, not a rule the keyboard should pay for.
 *
 * Pressing and dragging paints marks across every cell the pointer crosses,
 * which is how a real player crosses out a row: the stroke starts wherever the
 * press landed, and starting on a cell that is *already* a mark erases instead,
 * so a misjudged stroke is undone by re-dragging along it. The whole stroke is
 * one gesture as far as undo is concerned, which is why the board reports the
 * gesture rather than the individual cells: the view snapshots the state on
 * `onGestureStart` and pushes a single history entry on `onGestureEnd`, and a
 * press that never left its cell is reported as a click so the view can apply
 * the full cycle over the top of the paint.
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
import type { Board } from '../domain/board'
import type { GameState } from '../domain/game'
import { cellState, markStarBattleGroup, regionAnchorCell, starsPerRow, type StarBattleGroupRef } from '../domain/game'
import { PUZZLE_PIECE, PUZZLE_TYPE_LABEL } from '../domain/games'
import { historyCommand } from '../lib/useMoveHistory'
import type { Hint } from '../domain/hints'
import { markInk, regionColours, regionEdgeInk } from '../lib/colours'
import { regionBoundaryEdges } from '../lib/regionEdges'

export interface CellActionProps {
  board: Board
  game: GameState
  hint: Pick<Hint, 'cell' | 'support'> | null
  hintId?: string | undefined
  conflictCells: ReadonlySet<number>
  locked?: boolean
  inspection?: { selected: number | null; onSelect: (cell: number) => void }
  /**
   * Live placed-piece quotas for Star Battle: dot counters along the row and
   * column edges and an `n/k` label in each region's anchor cell, all derived
   * from the placed pieces only — never marks, never the answer. Off by
   * default so Queens and the locked lesson boards keep their exact UI.
   */
  quotas?: boolean
  /**
   * A met Star Battle group was activated: mark its remaining empty cells as
   * one move. When provided, a row or column whose placed-star count exactly
   * meets its quota — and that still has empty cells left — renders its edge
   * counter as a button, the same direct-clue pattern Tracks and Tents use.
   * A region whose anchor cell is focused can be marked with the M key. Absent
   * for Queens and lesson boards, whose counters stay inert readouts.
   */
  onMarkGroup?: ((group: StarBattleGroupRef) => void) | undefined
  onToggleQueen: (cell: number) => void
  onToggleMark: (cell: number) => void
  onClear: (cell: number) => void
  onRequestHint: () => void
  onUndo: () => void
  onRedo: () => void
  /** A left press landed: snapshot the state so the stroke is one undo step. */
  onGestureStart: () => void
  /** A cell entered mid-drag; `target` is fixed for the whole stroke. */
  onPaintCell: (cell: number, target: 'mark' | 'empty') => void
  /** The stroke ended. A non-null `clickedCell` means it never became a drag. */
  onGestureEnd: (clickedCell: number | null) => void
}

interface Stroke {
  pointerId: number
  firstCell: number
  lastCell: number
  target: 'mark' | 'empty'
  dragged: boolean
}

export function InteractiveBoard({
  board,
  game,
  hint,
  hintId,
  conflictCells,
  locked = false,
  inspection,
  quotas = false,
  onMarkGroup,
  onToggleQueen,
  onToggleMark,
  onClear,
  onRequestHint,
  onUndo,
  onRedo,
  onGestureStart,
  onPaintCell,
  onGestureEnd,
}: CellActionProps) {
  const [focusIndex, setFocusIndex] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)

  // Moving the roving index is not the same as moving focus, and only the second
  // one moves the focus ring and the screen reader's cursor. Without this, an
  // arrow key acted on the new cell while the board still *looked* focused on the
  // old one — Enter placing a queen the player cannot see where it went.
  //
  // Guarded on the grid already holding focus, so mounting does not steal the
  // page's focus from wherever the player actually is.
  useEffect(() => {
    const grid = gridRef.current
    if (grid === null || !grid.contains(document.activeElement)) return
    const cell = grid.querySelector<HTMLElement>(`[data-cell="${focusIndex}"]`)
    // The met region badge is a focusable child of this cell. Keep focus on
    // that action when its parent becomes the roving cell; arrow navigation
    // to a different cell still moves focus normally.
    if (cell && !cell.contains(document.activeElement)) cell.focus()
  }, [focusIndex])
  const [painting, setPainting] = useState(false)
  const stroke = useRef<Stroke | null>(null)
  const badgePress = useRef<{ pointerId: number; region: number } | null>(null)
  const piece = PUZZLE_PIECE[board.puzzleType]
  // Lowercased because the label names the puzzle mid-sentence in the board's
  // accessible name, and read from the registry so a new family is announced by its
  // own name rather than as a star battle.
  const puzzleName = PUZZLE_TYPE_LABEL[board.puzzleType].toLowerCase()
  const support = new Set(hint?.support ?? [])
  const colours = useMemo(() => regionColours(board), [board])
  // Boundary edges are fixed for a board, so they are derived once. The classes
  // they produce are always rendered; whether any line is drawn is decided by
  // the stylesheet alone (the root `data-region-outlines` attribute), so
  // toggling the customization never re-renders or re-lays-out a mounted board.
  const edges = useMemo(() => regionBoundaryEdges(board), [board])
  // One style object per region rather than per cell: 64 cells re-deriving the
  // same eight colours on every pointer move during a stroke is waste.
  const styles = useMemo(
    () =>
      Array.from({ length: board.regionCount }, (_, region) => {
        const background = colours[region] ?? '#e5e4e7'
        return {
          backgroundColor: background,
          // Only the cross-out varies by cell. The piece is one fixed colour with
          // an outline, so a cell no longer has to say anything about it.
          '--mark-ink': markInk(background),
          // The region outline draws in an ink measured against this fill, so the
          // line stays legible on every region colour in both themes.
          '--region-edge-ink': regionEdgeInk(background),
        } as CSSProperties
      }),
    [board, colours],
  )

  // The stroke ends wherever the pointer is released, including outside the
  // board, so the listener is on the window for as long as a stroke is live.
  // The handler is held in a ref because painting re-renders on every cell the
  // pointer crosses, and re-subscribing per cell would be pure churn.
  const end = useRef(onGestureEnd)
  useEffect(() => {
    end.current = onGestureEnd
  })
  useEffect(() => {
    if (!painting) return
    const finish = (event: WindowEventMap['pointerup']) => {
      const current = stroke.current
      if (current === null || event.pointerId !== current.pointerId) return
      stroke.current = null
      setPainting(false)
      end.current(current.dragged ? null : current.firstCell)
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    return () => {
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
    }
  }, [painting])

  const beginStroke = (event: PointerEvent<HTMLDivElement>, cell: number) => {
    if (event.button !== 0) return
    if (locked) {
      if (inspection) {
        setFocusIndex(cell)
        inspection.onSelect(cell)
        event.currentTarget.focus({ preventScroll: true })
      }
      return
    }
    stroke.current = {
      pointerId: event.pointerId,
      firstCell: cell,
      lastCell: cell,
      // Starting on a mark means "undo these crosses", so the stroke erases.
      target: cellState(game, cell) === 'mark' ? 'empty' : 'mark',
      dragged: false,
    }
    onGestureStart()
    onPaintCell(cell, stroke.current.target)
    setPainting(true)
  }

  const continueStroke = (event: PointerEvent<HTMLDivElement>) => {
    const current = stroke.current
    if (current === null || locked || event.pointerId !== current.pointerId) return
    // The pointer is captured by the first cell for touch, so the event target
    // is not the cell under the cursor; ask the document what is there.
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-cell]')
    if (under === null || under === undefined) return
    const cell = Number(under.getAttribute('data-cell'))
    if (!Number.isInteger(cell) || cell === current.lastCell) return
    current.lastCell = cell
    if (cell !== current.firstCell) current.dragged = true
    onPaintCell(cell, current.target)
  }

  const moveFocus = (cell: number) => {
    const next = Math.max(0, Math.min(board.cellCount - 1, cell))
    setFocusIndex(next)
    inspection?.onSelect(next)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { row, col } = board.coords(focusIndex)
    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault()
        if (row > 0) moveFocus(focusIndex - board.size)
        break
      case 'ArrowDown':
        event.preventDefault()
        if (row < board.size - 1) moveFocus(focusIndex + board.size)
        break
      case 'ArrowLeft':
        event.preventDefault()
        if (col > 0) moveFocus(focusIndex - 1)
        break
      case 'ArrowRight':
        event.preventDefault()
        if (col < board.size - 1) moveFocus(focusIndex + 1)
        break
      case 'Home':
        event.preventDefault()
        moveFocus(row * board.size)
        break
      case 'End':
        event.preventDefault()
        moveFocus(row * board.size + board.size - 1)
        break
      default:
        break
    }
    if (locked) {
      if (inspection && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        inspection.onSelect(focusIndex)
      }
      return
    }
    const command = historyCommand(event)
    if (command) {
      event.preventDefault()
      if (stroke.current === null) {
        if (command === 'undo') onUndo()
        else onRedo()
      }
      return
    }
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault()
        onToggleQueen(focusIndex)
        break
      case 'x':
      case 'X':
        event.preventDefault()
        onToggleMark(focusIndex)
        break
      case 'Delete':
      case 'Backspace':
        event.preventDefault()
        onClear(focusIndex)
        break
      case 'h':
      case 'H':
        event.preventDefault()
        onRequestHint()
        break
      case 'm':
      case 'M': {
        // Mark a met region's remaining empty cells from its anchor cell —
        // the keyboard equivalent of the row/column counter buttons. The
        // region badge sits inside a gridcell, so it cannot be a nested
        // button without intercepting cell clicks; the M key on the anchor
        // cell is the compact accessible equivalent.
        if (!onMarkGroup || stroke.current !== null) return
        const region = board.regionAt(focusIndex)
        if (regionAnchorCell(board, region) !== focusIndex) return
        const group: StarBattleGroupRef = { kind: 'region', index: region }
        if (markStarBattleGroup(game, group) === game) return
        event.preventDefault()
        onMarkGroup(group)
        break
      }
    }
  }

  // Live quota counts from the placed pieces alone. Marks never count, and
  // nothing here reads the solution: over-quota is simply more pieces than
  // the group's public capacity.
  const showQuotas = quotas && board.puzzleType === 'star-battle'

  /**
   * The cell each region's star count is drawn in.
   *
   * The first cell of a region in row-major order is its top-left cell, which is
   * where Star Battle puts the count and where it does not collide with the
   * marker in the middle. Legacy boards draw only regions needing more than
   * one: in Queens every region holds exactly one, so a digit on all of them
   * would be 64 redundant numbers saying nothing. Live quotas label every
   * region — including one-star boards, where 0/1 → 1/1 is the whole game.
   */
  const countAnchors = useMemo(() => {
    const anchors = new Map<number, number>()
    for (let region = 0; region < board.regionCount; region += 1) {
      const capacity = board.regionCapacity[region] ?? 0
      if (showQuotas ? capacity >= 1 : capacity > 1) {
        const anchor = regionAnchorCell(board, region)
        if (anchor !== null) anchors.set(region, anchor)
      }
    }
    return anchors
  }, [board, showQuotas])

  const quotaCounts = useMemo(() => {
    if (!showQuotas) return null
    const rows = Array<number>(board.size).fill(0)
    const cols = Array<number>(board.size).fill(0)
    const regions = Array<number>(board.regionCount).fill(0)
    for (const cell of game.queens) {
      const { row, col } = board.coords(cell)
      rows[row]! += 1
      cols[col]! += 1
      regions[board.regionAt(cell)]! += 1
    }
    return { rows, cols, regions }
  }, [showQuotas, board, game])

  /**
   * Which groups are actionable: exactly met on placed stars and still holding
   * at least one empty cell. Eligibility is decided by the domain transition
   * itself — the same function the stage runs — so the board can never offer
   * an action that does nothing. Below-quota groups still need their unknowns;
   * over-quota groups are already wrong; a group with no empty cells left has
   * nothing to mark. All three stay inert readouts.
   */
  const groupActionable = useMemo(() => {
    if (!showQuotas || !onMarkGroup || locked) return null
    const actionable = (group: StarBattleGroupRef) => markStarBattleGroup(game, group) !== game
    const rows = new Set<number>()
    const cols = new Set<number>()
    const regions = new Set<number>()
    for (let row = 0; row < board.size; row += 1) {
      if (actionable({ kind: 'row', index: row })) rows.add(row)
    }
    for (let col = 0; col < board.size; col += 1) {
      if (actionable({ kind: 'col', index: col })) cols.add(col)
    }
    for (let region = 0; region < board.regionCount; region += 1) {
      if (actionable({ kind: 'region', index: region })) regions.add(region)
    }
    return { rows, cols, regions }
  }, [showQuotas, onMarkGroup, locked, board, game])

  /**
   * Focus restoration after a counter action. When marking empties a group's
   * remaining cells the counter reverts from a button to a readout span and
   * the focused button leaves the DOM, dropping focus to the body. This flag
   * is set on activation; the effect below returns focus to the grid's roving
   * cell once the re-render settles.
   */
  const restoreFocusAfterMark = useRef(false)
  useEffect(() => {
    if (!restoreFocusAfterMark.current) return
    restoreFocusAfterMark.current = false
    const grid = gridRef.current
    if (grid === null || grid.contains(document.activeElement)) return
    grid.querySelector<HTMLElement>(`[data-cell="${focusIndex}"]`)?.focus({ preventScroll: true })
  })

  /** Activate a group's mark transition, flagging focus restoration. */
  const activateGroup = (group: StarBattleGroupRef) => {
    if (!onMarkGroup) return
    restoreFocusAfterMark.current = true
    onMarkGroup(group)
  }

  const countFor = (cell: number): number => {
    const region = board.regionAt(cell)
    return countAnchors.get(region) === cell ? (board.regionCapacity[region] ?? 0) : 0
  }

  const labelFor = (cell: number): string => {
    const { row, col } = board.coords(cell)
    const position = `Row ${row + 1}, column ${col + 1}`
    const contents =
      cellState(game, cell) === 'queen'
        ? piece.noun
        : cellState(game, cell) === 'mark'
          ? 'marked'
          : 'empty'
    const region = board.regionAt(cell)
    // Only stated where it is not already implied. A screen reader user landing
    // on a cell in a Star Battle region needs to know what that region owes.
    const capacity = board.regionCapacity[region] ?? 0
    const needs = capacity > 1 ? `, region holds ${capacity} ${piece.plural}` : ''
    // The anchor cell also carries the live placed count when quotas show.
    const placed = quotaCounts?.regions[region] ?? 0
    const isAnchor = showQuotas && quotaCounts && countAnchors.get(region) === cell
    const live = isAnchor
      ? `, ${placed} of ${capacity} placed${placed > capacity ? ', over quota' : placed === capacity ? ', quota met' : ''}`
      : ''
    // An actionable region anchor advertises its keyboard shortcut.
    const markHint = isAnchor && groupActionable?.regions.has(region)
      ? ', press M to mark remaining empty cells'
      : ''
    const conflict = conflictCells.has(cell) ? `, conflicting ${piece.noun}` : ''
    return `${position}, ${contents}${needs}${live}${markHint}${conflict}${hint?.cell === cell ? ', hint target' : support.has(cell) ? ', hint support' : ''}`
  }

  const classNameFor = (cell: number): string => {
    const classes = ['cell']
    if (conflictCells.has(cell)) classes.push('conflict')
    const edge = edges[cell]
    if (edge?.top) classes.push('region-edge-top')
    if (edge?.right) classes.push('region-edge-right')
    if (edge?.bottom) classes.push('region-edge-bottom')
    if (edge?.left) classes.push('region-edge-left')
    return classes.join(' ')
  }

  const renderCell = (cell: number, region: number) => (
    <div
      key={cell}
      role="gridcell"
      data-cell={cell}
      data-hint={hint?.cell === cell ? 'target' : support.has(cell) ? 'support' : undefined}
      data-selected={inspection?.selected === cell ? true : undefined}
      aria-selected={inspection ? inspection.selected === cell : undefined}
      aria-label={labelFor(cell)}
      className={classNameFor(cell)}
      style={styles[region]}
      tabIndex={cell === focusIndex ? 0 : -1}
      onPointerDown={(event) => beginStroke(event, cell)}
      onClick={(event) => { if (event.detail === 0 && inspection) inspection.onSelect(cell) }}
      onContextMenu={(event) => {
        event.preventDefault()
        if (!locked) onToggleMark(cell)
      }}
      onFocus={() => setFocusIndex(cell)}
    >
      {/* Legacy boards label only capacity > 1; live quotas label every
        region anchor, one-star boards included. When the region is exactly
        met with empty cells left, the badge itself becomes the action: a
        role="button" span (never a nested native button inside the gridcell)
        whose pointerdown, click and Enter/Space all stopPropagation, so the
        cell's stroke painting and click cycling never fire — a badge tap
        marks the region and nothing else. The cell's centre and bottom-right
        keep their normal editing and drag behaviour. The M key on the focused
        anchor cell remains as the keyboard equivalent. */}
      {(countFor(cell) > 1 || (showQuotas && countFor(cell) > 0)) && (() => {
        const capacity = countFor(cell)
        const placed = quotaCounts?.regions[region] ?? 0
        const state = !showQuotas || !quotaCounts ? undefined
          : placed > capacity ? 'over' : placed === capacity ? 'met' : 'open'
        const actionable = groupActionable?.regions.has(region) === true && countAnchors.get(region) === cell
        const badgeText = showQuotas && quotaCounts ? `${placed}/${capacity}` : String(capacity)
        if (!actionable) {
          return (
            <span className="capacity" aria-hidden="true" data-state={state}>
              {badgeText}
            </span>
          )
        }
        const badgeLabel = `Region ${region + 1}: ${placed} of ${capacity} stars placed, quota met, mark remaining empty cells`
        return (
          <span
            className="capacity"
            role="button"
            tabIndex={0}
            aria-label={badgeLabel}
            title={badgeLabel}
            data-state={state}
            data-actionable="true"
            onPointerDown={(event) => {
              // Mobile Chromium can target a nearby focusable element
              // while retaining the real pointer coordinates. If the
              // pointer is actually over the cell, let it start a stroke.
              badgePress.current = null
              if (event.button === 0 && document.elementFromPoint(event.clientX, event.clientY)?.closest('.capacity') === event.currentTarget) {
                badgePress.current = { pointerId: event.pointerId, region }
                event.stopPropagation()
              }
            }}
            onPointerUp={(event) => {
              // Touch browsers can retarget a synthesized click toward a
              // nearby focusable element even when the pointer landed in
              // the cell. Activate only a real pointer on the badge.
              const press = badgePress.current
              badgePress.current = null
              if (event.button !== 0 || stroke.current !== null || press?.pointerId !== event.pointerId || press.region !== region) return
              if (document.elementFromPoint(event.clientX, event.clientY)?.closest('.capacity') !== event.currentTarget) return
              event.stopPropagation()
              activateGroup({ kind: 'region', index: region })
            }}
            onPointerCancel={() => { badgePress.current = null }}
            onClick={(event) => {
              event.stopPropagation()
              if (event.detail === 0) activateGroup({ kind: 'region', index: region })
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              event.stopPropagation()
              activateGroup({ kind: 'region', index: region })
            }}
            onFocus={() => setFocusIndex(cell)}
          >
            {badgeText}
          </span>
        )
      })()}
      {cellState(game, cell) === 'queen' && (
        <span className="marker" aria-hidden="true">
          {piece.glyph}
        </span>
      )}
      {cellState(game, cell) === 'mark' && (
        <span className="marker mark" aria-hidden="true">
          ×
        </span>
      )}
    </div>
  )

  const grid = (
    <div
      ref={gridRef}
      className={painting ? 'board playable painting' : 'board playable'}
      role="grid"
      aria-describedby={hintId}
      aria-label={`${board.size} by ${board.size} ${puzzleName} puzzle with ${board.regionCount} regions`}
      style={{ gridTemplateColumns: `repeat(${board.size}, 1fr)` }}
      onKeyDown={onKeyDown}
      onPointerMove={continueStroke}
    >
      {Array.from({ length: board.size }, (_, row) => (
        <div key={row} role="row" style={{ display: 'contents', '--row': row } as CSSProperties}>
          {Array.from({ length: board.size }, (_, col) => {
            const cell = board.index(row, col)
            return renderCell(cell, board.regionAt(cell))
          })}
        </div>
      ))}
    </div>
  )

  if (!showQuotas || !quotaCounts) return grid

  // The frame keeps the board square and aligned: the strips repeat the
  // board's own track sizing (same gap, same 2px border-plus-padding inset),
  // so each counter sits exactly over its row or column. A counter whose
  // group is exactly met with empty cells left is a button that marks them —
  // the same direct-clue pattern Tracks and Tents use — and keeps the
  // readout's exact footprint so the board never moves.
  const perRow = starsPerRow(board)
  return (
    <div className="quota-frame" style={{ '--size': board.size } as CSSProperties}>
      <div className="quota-corner" aria-hidden="true" />
      <div className="quota-cols" role="group" aria-label="Column star counts">
        {quotaCounts.cols.map((count, col) => (
          <QuotaCounter key={col} count={count} quota={perRow} label={`Column ${col + 1}`}
            actionable={groupActionable?.cols.has(col) ?? false}
            onActivate={() => activateGroup({ kind: 'col', index: col })} />
        ))}
      </div>
      <div className="quota-rows" role="group" aria-label="Row star counts">
        {quotaCounts.rows.map((count, row) => (
          <QuotaCounter key={row} count={count} quota={perRow} label={`Row ${row + 1}`}
            actionable={groupActionable?.rows.has(row) ?? false}
            onActivate={() => activateGroup({ kind: 'row', index: row })} />
        ))}
      </div>
      {grid}
    </div>
  )
}

/**
 * One edge counter: exactly `quota` dot slots that fill as pieces land, plus
 * one over-marker slot that is always reserved — hidden unless the line is
 * over quota — so an overfull row or column can never widen the strip and
 * resize the board. Shape carries the state — hollow, filled, then a rotated
 * square — so met and over never depend on colour alone; the exact count
 * stays in the accessible label however many pieces are placed.
 *
 * When the group is exactly met and still has empty cells to mark, the
 * counter is a button that marks them as one move — the Tracks/Tents
 * met-clue pattern. The button shares every readout style through the
 * `.quota-counter` class, so the dots sit at the identical spot before and
 * after the group becomes actionable.
 */
function QuotaCounter({ count, quota, label, actionable = false, onActivate }: {
  count: number
  quota: number
  label: string
  actionable?: boolean
  onActivate?: () => void
}) {
  const state = count > quota ? 'over' : count === quota ? 'met' : 'open'
  const readoutLabel = `${label}: ${count} of ${quota} stars placed${state === 'met' ? ', quota met' : state === 'over' ? ', over quota' : ''}`
  const dots = (
    <>
      {Array.from({ length: quota }, (_, i) => (
        <span key={i} aria-hidden="true"
          className={i < count ? 'quota-dot filled' : 'quota-dot'} />
      ))}
      <span aria-hidden="true" className="quota-dot over-marker" />
    </>
  )
  if (actionable && onActivate) {
    const actionLabel = `${readoutLabel}, mark remaining empty cells`
    return (
      <button type="button" className="quota-counter quota-counter-action" data-state={state}
        aria-label={actionLabel} title={actionLabel}
        onClick={onActivate}>
        {dots}
      </button>
    )
  }
  return (
    <span className="quota-counter" data-state={state} role="img" aria-label={readoutLabel}>
      {dots}
    </span>
  )
}
