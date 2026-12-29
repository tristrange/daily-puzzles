import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { historyCommand } from '../lib/useMoveHistory'
import { spellPath, type WordGame } from '../domain/wordGame'

export interface WordPathsBoardProps {
  game: WordGame
  locked?: boolean
  instructionsId: string
  onSelect: (cell: number) => readonly number[]
  onRestoreTrace: (path: readonly number[]) => void
  onSubmit: () => void
  onUndo: () => void
  onRedo: () => void
  onRequestHint: () => void
  /** Cells in traversal order — used for order badges and the start label. */
  hintPath?: readonly number[]
  /**
   * Cell to highlight as the primary target (solid outline). When omitted,
   * hintPath[0] is the target (reveal-hint behavior). When provided, it may
   * be an interior cell of hintPath — badges still follow traversal order.
   */
  hintTarget?: number | undefined
  hintId?: string | undefined
}

export function WordPathsBoard({ game, locked = false, instructionsId, onSelect, onRestoreTrace, onSubmit, onUndo, onRedo, onRequestHint, hintPath = [], hintTarget, hintId }: WordPathsBoardProps) {
  const { grid } = game
  const board = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState(() => grid.letters.findIndex((letter) => letter !== null))
  const stroke = useRef<{
    id: number; first: number; x: number; y: number; lastX: number; lastY: number;
    dragged: boolean; before: readonly number[]; path: readonly number[]
  } | null>(null)

  useEffect(() => {
    if (board.current?.contains(document.activeElement)) {
      board.current.querySelector<HTMLElement>(`[data-cell="${focus}"]`)?.focus()
    }
  }, [focus])

  const cellAt = (x: number, y: number): number | null => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cell]')
    if (!element || !board.current?.contains(element)) return null
    const cell = Number(element.dataset['cell'])
    return Number.isInteger(cell) ? cell : null
  }
  const cancel = () => {
    const active = stroke.current
    if (!active) return
    stroke.current = null
    onRestoreTrace(active.before)
    if (board.current?.hasPointerCapture(active.id)) board.current.releasePointerCapture(active.id)
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || stroke.current !== null) { cancel(); return }
    if (locked || event.button !== 0 || event.ctrlKey) return
    const cell = cellAt(event.clientX, event.clientY)
    if (cell === null || grid.letters[cell] === null || game.words.some((path) => path.includes(cell))) return
    const before = game.trace
    const path = onSelect(cell)
    stroke.current = { id: event.pointerId, first: cell, x: event.clientX, y: event.clientY,
      lastX: event.clientX, lastY: event.clientY, dragged: false, before, path }
    event.currentTarget.setPointerCapture(event.pointerId)
    setFocus(cell)
    board.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true })
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = stroke.current
    if (!active || locked || event.pointerId !== active.id) return
    if (Math.hypot(event.clientX - active.x, event.clientY - active.y) >= 8) active.dragged = true
    active.lastX = event.clientX
    active.lastY = event.clientY
    const cell = cellAt(event.clientX, event.clientY)
    if (cell === null) return
    const path = onSelect(cell)
    if (path.at(-1) !== active.path.at(-1)) active.dragged = true
    active.path = path
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const active = stroke.current
    if (!active || event.pointerId !== active.id) return
    // A fast gesture may deliver few or no pointermove events before pointerup:
    // browsers coalesce moves to the display refresh rate, and React defers
    // continuous-priority handlers behind a discrete pointerup. Treat meaningful
    // movement from the gesture start as a drag even when no move was processed.
    if (Math.hypot(event.clientX - active.x, event.clientY - active.y) >= 8) active.dragged = true
    // Walk the grid from the last traced cell to the release cell, extending
    // the trace through each orthogonal step, so a dropped pointermove never
    // stalls the trace or causes the release to cancel it. A pixel-space
    // straight-line walk would cut corners on L-shaped paths and miss the
    // intermediate cell; stepping cell-by-cell through the grid cannot.
    if (active.dragged && !locked) {
      const releaseCell = cellAt(event.clientX, event.clientY)
      const startCell = active.path.at(-1)
      if (releaseCell !== null && startCell !== undefined && releaseCell !== startCell) {
        const dx = event.clientX - active.lastX
        const dy = event.clientY - active.lastY
        let current: number = startCell
        for (let guard = 0; guard < grid.cellCount && current !== releaseCell; guard++) {
          const cr = Math.floor(current / grid.width), cc = current % grid.width
          const rr = Math.floor(releaseCell / grid.width), rc = releaseCell % grid.width
          const vertical: number = cr !== rr ? current + (rr > cr ? grid.width : -grid.width) : -1
          const horizontal: number = cc !== rc ? current + (rc > cc ? 1 : -1) : -1
          // Try the axis matching the pointer's dominant direction first.
          const candidates: number[] = Math.abs(dy) >= Math.abs(dx)
            ? [vertical, horizontal]
            : [horizontal, vertical]
          let advanced = false
          for (const next of candidates) {
            if (next < 0 || next >= grid.cellCount) continue
            const path = onSelect(next)
            if (path.at(-1) === next) {
              active.path = path
              current = next
              advanced = true
              break
            }
          }
          if (!advanced) break
        }
      }
    }
    const cell = cellAt(event.clientX, event.clientY)
    if (cell === null || cell !== active.path.at(-1) || (!active.dragged && cell !== active.first)) {
      cancel(); return
    }
    stroke.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (active.dragged && !locked) onSubmit()
  }
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const command = historyCommand(event)
    if (command) {
      event.preventDefault(); cancel()
      if (!locked) { if (command === 'undo') onUndo(); else onRedo() }
      return
    }
    if (event.key.toLowerCase() === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      if (!locked && !stroke.current) onRequestHint()
      return
    }
    const row = Math.floor(focus / grid.width), col = focus % grid.width
    let next = focus
    switch (event.key) {
      case 'ArrowUp': if (row > 0) next -= grid.width; break
      case 'ArrowDown': if (row < grid.height - 1) next += grid.width; break
      case 'ArrowLeft': if (col > 0) next--; break
      case 'ArrowRight': if (col < grid.width - 1) next++; break
      case 'Home': next = row * grid.width; break
      case 'End': next = row * grid.width + grid.width - 1; break
      case 'Escape': cancel(); if (!locked) onRestoreTrace([]); break
      case 'Backspace': if (!locked) { cancel(); onRestoreTrace(game.trace.slice(0, -1)) } break
      case ' ': if (!locked && !stroke.current) onSelect(focus); break
      case 'Enter': if (!locked && !stroke.current) onSubmit(); break
      default: return
    }
    event.preventDefault()
    setFocus(next)
  }

  return (
    <div ref={board} className="board playable word-board" role="grid" aria-label="Word Paths board"
      aria-rowcount={grid.height} aria-colcount={grid.width} aria-describedby={[instructionsId, hintId].filter(Boolean).join(' ')}
      style={{ '--word-columns': grid.width } as CSSProperties}
      onPointerDown={down} onPointerMove={move} onPointerUp={up}
      onPointerCancel={(event) => { if (stroke.current?.id === event.pointerId) cancel() }}
      onLostPointerCapture={(event) => { if (stroke.current?.id === event.pointerId) cancel() }}
      onKeyDown={keyDown}>
      {Array.from({ length: grid.height }, (_, row) => (
        <div role="row" className="word-row" key={row}>
          {Array.from({ length: grid.width }, (_, col) => {
            const cell = row * grid.width + col
            const letter = grid.letters[cell]
            const accepted = game.words.find((path) => path.includes(cell))
            const selected = game.trace.indexOf(cell)
            const hinted = hintPath.indexOf(cell)
            // Target/support highlight is independent of traversal order.
            // When hintTarget is provided it may be an interior cell.
            const isHintTarget = hintTarget !== undefined
              ? cell === hintTarget
              : hinted === 0
            const isHintSupport = hinted >= 0 && !isHintTarget
            const unavailable = locked || letter === null || accepted !== undefined
            // Badges and the start label follow traversal order (hintPath),
            // not the target/support highlight.
            const label = `Row ${row + 1}, column ${col + 1}, ${letter ?? 'blocked'}${selected >= 0 ? `, selected letter ${selected + 1}` : ''}${accepted ? `, accepted ${accepted.length}-letter word ${spellPath(grid, accepted)}` : ''}${hinted >= 0 ? `, hint letter ${hinted + 1}${hinted === 0 ? ', start here' : ''}` : ''}`
            return (
              <button key={cell} type="button" role="gridcell" data-cell={cell} data-length={accepted?.length}
                data-hint={isHintTarget ? 'target' : isHintSupport ? 'support' : undefined}
                className={`word-cell${letter === null ? ' blocked' : ''}${selected >= 0 ? ' selected' : ''}${accepted ? ' accepted' : ''}`}
                tabIndex={focus === cell ? 0 : -1} aria-label={label} aria-selected={selected >= 0 || accepted !== undefined}
                aria-disabled={unavailable} onFocus={() => setFocus(cell)}
                onClick={(event) => { if (event.detail === 0 && !unavailable) onSelect(cell) }}>
                <span aria-hidden="true">{letter ?? ''}</span>
                {(selected >= 0 || accepted) && <small aria-hidden="true">{accepted?.length ?? selected + 1}</small>}
                {hinted >= 0 && <small className="word-hint-order" aria-hidden="true">{hinted + 1}</small>}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
