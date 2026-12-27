import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { TENTS_NAMES, grassEmptyInLine, tentsLineCells, tentsLineClue, type TentsBoard as Board, type TentsGame, type TentsLineRef, type TentsMark } from '../domain/tents'
import type { TentsHint } from '../domain/tentsHints'
import { historyCommand } from '../lib/useMoveHistory'
import { MarkLinesControl, type MarkLineOption } from './MarkLinesControl'
import { TentsSymbol } from './TentsSymbol'

const TAP_SLOP = 12

interface Props {
  board: Board; game: TentsGame; brush: TentsMark | 'highlight'; locked: boolean; conflicts: ReadonlySet<number>
  hint: TentsHint | null; correctionCell?: number | null; instructionsId: string
  onBegin: () => void; onApply: (cell: number, value: TentsMark) => void; onEnd: (cancel: boolean) => void
  onUndo: () => void; onRedo: () => void; onHint: () => void
  inspection?: { selected: number | null; onSelect: (cell: number) => void }
  selection?: { cells: readonly number[]; onSelect: (cell: number, mode: 'toggle' | 'add') => void }
  /**
   * A met line's clue was activated: grass over the line's remaining unknown
   * non-tree cells as one move. Absent in lessons, where clues stay inert.
   */
  onGrassLine?: (line: TentsLineRef) => void
}

export function TentsBoard({ board, game, brush, locked, conflicts, hint, correctionCell, instructionsId, onBegin, onApply, onEnd, onUndo, onRedo, onHint, inspection, selection, onGrassLine }: Props) {
  const grid = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState(0)
  const target = hint?.cell ?? correctionCell
  const stroke = useRef<({ id: number; visited: Set<number>; x: number; y: number } & (
    | { kind: 'mark'; value: TentsMark }
    | { kind: 'highlight'; start: number; restoreStart: boolean }
  )) | null>(null)
  useEffect(() => {
    if (grid.current?.contains(document.activeElement)) grid.current.querySelector<HTMLElement>(`[data-cell="${focus}"]`)?.focus({ preventScroll: true })
  }, [focus])
  const cellAt = (x: number, y: number) => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cell]')
    return element && grid.current?.contains(element) ? Number(element.dataset['cell']) : null
  }
  const finish = (cancel: boolean) => {
    const active = stroke.current
    if (!active) return
    stroke.current = null
    if (grid.current?.hasPointerCapture(active.id)) grid.current.releasePointerCapture(active.id)
    if (active.kind === 'mark') onEnd(cancel)
  }
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (stroke.current && event.pointerId !== stroke.current.id) { finish(true); return }
    if (event.button !== 0 || event.ctrlKey) return
    const cell = cellAt(event.clientX, event.clientY)
    if (cell === null) return
    if (locked) {
      if (inspection) { setFocus(cell); inspection.onSelect(cell); grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true }) }
      return
    }
    if (selection && (brush === 'highlight' || event.shiftKey)) {
      if (event.shiftKey && selection.cells.length === 0 && grid.current?.contains(document.activeElement)) selection.onSelect(focus, 'add')
      setFocus(cell)
      grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true })
      const wasSelected = selection.cells.includes(cell)
      selection.onSelect(cell, event.shiftKey ? 'add' : 'toggle')
      // A drag that starts on a highlighted cell must add the cells it crosses,
      // not leave the starting cell toggled off. Restore it on the first move.
      stroke.current = { id: event.pointerId, kind: 'highlight', visited: new Set([cell]), start: cell, restoreStart: !event.shiftKey && wasSelected, x: event.clientX, y: event.clientY }
      grid.current?.setPointerCapture(event.pointerId)
      return
    }
    if (brush === 'highlight' || board.trees.includes(cell)) return
    setFocus(cell)
    grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true })
    stroke.current = { id: event.pointerId, kind: 'mark', value: game[cell] === brush ? 0 : brush, visited: new Set([cell]), x: event.clientX, y: event.clientY }
    onBegin(); onApply(cell, stroke.current.value)
    grid.current?.setPointerCapture(event.pointerId)
  }
  const visit = (active: NonNullable<typeof stroke.current>, x: number, y: number) => {
    const cell = cellAt(x, y)
    if (cell === null || active.visited.has(cell)) return
    active.visited.add(cell)
    if (active.kind === 'highlight') {
      if (active.restoreStart) {
        selection?.onSelect(active.start, 'add')
        active.restoreStart = false
      }
      selection?.onSelect(cell, 'add')
    } else onApply(cell, active.value)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = stroke.current
    if (!active || active.id !== event.pointerId || locked) return
    visit(active, event.clientX, event.clientY)
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const active = stroke.current
    if (!active || active.id !== event.pointerId) return
    // Process the release cell only when the pointer actually moved: fast
    // gestures coalesce pointermove events, so the final cell under the pointer
    // may never have received a move. A stationary tap must not hit-test again
    // because selecting/deselecting the start cell can shift the board layout
    // (the "Clear highlights" button appears/disappears above the grid), moving
    // a different cell under the unchanged pointer coordinates.
    if (!locked && Math.hypot(event.clientX - active.x, event.clientY - active.y) > TAP_SLOP) {
      visit(active, event.clientX, event.clientY)
    }
    finish(false)
  }
  const one = (cell: number, value: TentsMark) => {
    if (locked || stroke.current) return
    onBegin(); onApply(cell, game[cell] === value ? 0 : value); onEnd(false)
  }
  /**
   * Undo/redo belong to the whole board — cells, the row clues inside the
   * grid, the column clue strip and the mark-lines control — so they are
   * handled once here on the shell, and a clue-focused Ctrl/Command+Z undoes
   * immediately without painting or needing cell focus. Editing keys stay on
   * the grid handler below, restricted to cells; a locked board (lessons, a
   * solved puzzle) ignores history keys exactly as it always did.
   */
  const rootKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (locked) return
    const command = historyCommand(event)
    if (!command) return
    event.preventDefault()
    finish(true)
    if (command === 'undo') onUndo()
    else onRedo()
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    // A met clue button sits inside its row and keeps its own keyboard
    // behaviour; only keys aimed at a cell may drive the board.
    if ((event.target as HTMLElement).closest('[data-cell]') === null) return
    const size = board.size, row = Math.floor(focus / size), col = focus % size
    const navigation: Record<string, number> = { ArrowUp: Math.max(0, row - 1) * size + col,
      ArrowDown: Math.min(size - 1, row + 1) * size + col, ArrowLeft: row * size + Math.max(0, col - 1),
      ArrowRight: row * size + Math.min(size - 1, col + 1), Home: row * size, End: row * size + size - 1 }
    if (navigation[event.key] !== undefined) {
      event.preventDefault(); setFocus(navigation[event.key]!); inspection?.onSelect(navigation[event.key]!)
      if (selection && !locked && event.shiftKey) {
        if (selection.cells.length === 0) selection.onSelect(focus, 'add')
        selection.onSelect(navigation[event.key]!, 'add')
      }
      return
    }
    if (locked) { if (inspection && ['Enter', ' '].includes(event.key)) { event.preventDefault(); inspection.onSelect(focus) } return }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key.toLowerCase() === 'h') { event.preventDefault(); onHint(); return }
    if (brush === 'highlight' && ['Enter', ' '].includes(event.key)) {
      event.preventDefault(); selection?.onSelect(focus, event.shiftKey ? 'add' : 'toggle'); return
    }
    if (['1', '2', '0', 't', 'T', 'g', 'G', 'Delete', 'Backspace', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      one(focus, ['1', 't', 'T'].includes(event.key) ? 1 : ['2', 'g', 'G'].includes(event.key) ? 2 : ['Enter', ' '].includes(event.key) && brush !== 'highlight' ? brush : 0)
    }
  }
  const count = (cells: number[]) => cells.filter(cell => game[cell] === 1).length
  const colCounts = board.colClues.map((_, col) => count(tentsLineCells(board, { kind: 'col', index: col })))
  /**
   * One line's clue in the gutter. While the line holds exactly its clue of
   * tents the clue is a button that grasses over the line's remaining unknown
   * non-tree cells — below or over the clue, on a locked board, and in lessons
   * it stays the inert readout it always was. A zero clue with no tents placed
   * is genuinely met. The button keeps the readout's exact footprint, so a line
   * becoming met never moves the board; a row clue inside the grid's row is
   * wrapped in a rowheader so the row still holds only headers and cells, and
   * the click never reaches the board's painting gestures. The column strip is
   * a labelled group only while one of its clues is a button, so an all-readout
   * gutter stays out of the accessibility tree as it did before.
   */
  const cluesActive = onGrassLine !== undefined && !locked
  const headActive = cluesActive && colCounts.some((actual, col) => actual === board.colClues[col])
  /**
   * The lines the mark-lines chooser offers: exactly those whose grassing
   * would change something, so a chosen option is never a no-op. Eligibility
   * is decided by the transition itself — the same function the clue buttons
   * and the stage run — so the chooser can never drift from the gutter.
   */
  const markOptions: MarkLineOption<TentsLineRef>[] = []
  if (cluesActive) {
    const consider = (line: TentsLineRef) => {
      if (grassEmptyInLine(board, game, line) === game) return
      const clue = tentsLineClue(board, line)
      if (clue === null) return
      const name = line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`
      const actual = count(tentsLineCells(board, line))
      markOptions.push({
        key: `${line.kind}:${line.index}`,
        value: line,
        text: `${name} · ${actual}/${clue}`,
        label: `${name}, ${actual} of ${clue} tents, mark remaining unknown cells as grass`,
      })
    }
    for (let row = 0; row < board.size; row += 1) consider({ kind: 'row', index: row })
    for (let col = 0; col < board.size; col += 1) consider({ kind: 'col', index: col })
  }
  const renderClue = (line: TentsLineRef, clue: number, actual: number, inRow: boolean) => {
    const state = actual > clue ? 'error' : actual === clue ? 'met' : undefined
    if (!cluesActive || actual !== clue) {
      return inRow
        ? <span key={line.index} className="tents-clue" role="presentation" aria-hidden="true" data-state={state}>{clue}</span>
        : <span key={line.index} className="tents-clue" aria-hidden="true" data-state={state}>{clue}</span>
    }
    const name = line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`
    const unknown = tentsLineCells(board, line).filter(cell => game[cell] === 0 && !board.trees.includes(cell)).length
    const label = `${name}, ${actual} of ${clue} tents, ${unknown > 0 ? 'mark remaining unknown cells as grass' : 'no unknown cells left to mark as grass'}`
    const button = (
      <button key={line.index} type="button" className="tents-clue tents-clue-action"
        data-state={state} aria-label={label} title={label}
        onClick={() => onGrassLine(line)}>
        {clue}
      </button>
    )
    return inRow ? <div key={line.index} role="rowheader">{button}</div> : button
  }
  return <div className="tents-board-shell" style={{ '--tents-size': board.size } as CSSProperties} onKeyDown={rootKey}>
    <div className="tents-head" role={headActive ? 'group' : undefined} aria-label={headActive ? 'Column clues' : undefined}><span aria-hidden="true" />{board.colClues.map((clue, col) =>
      renderClue({ kind: 'col', index: col }, clue, colCounts[col]!, false)
    )}</div>
    <div ref={grid} className="tents-board" role="grid" aria-label={`${board.size} by ${board.size} Tents puzzle`} aria-describedby={instructionsId} aria-multiselectable={selection ? true : undefined} data-highlighting={brush === 'highlight' || undefined}
      onKeyDown={key} onPointerDown={start} onPointerMove={move} onPointerUp={end}
      onPointerCancel={event => { if (stroke.current?.id === event.pointerId) finish(true) }}
      onLostPointerCapture={event => { if (event.target === event.currentTarget && stroke.current?.id === event.pointerId) finish(true) }}>
      {board.rowClues.map((clue, row) => {
        const cells = tentsLineCells(board, { kind: 'row', index: row }), actual = count(cells)
        return <div className="tents-row" role="row" key={row}>
          {renderClue({ kind: 'row', index: row }, clue, actual, true)}
          {cells.map(cell => {
            const tree = board.trees.includes(cell), mark = game[cell]!, support = hint?.support.includes(cell)
            return <button className="tents-cell" role="gridcell" type="button" key={cell} data-cell={cell}
              data-tree={tree} data-mark={mark} data-conflict={conflicts.has(cell)}
              data-hint={target === cell ? 'target' : support ? 'support' : undefined}
              data-selected={inspection?.selected === cell || selection?.cells.includes(cell) ? true : undefined} aria-selected={inspection ? inspection.selected === cell : selection ? selection.cells.includes(cell) : undefined}
              tabIndex={cell === focus ? 0 : -1} aria-readonly={tree || locked} onFocus={() => setFocus(cell)}
              aria-label={`Row ${row + 1}, column ${cell % board.size + 1}, ${tree ? 'Tree, fixed' : TENTS_NAMES[mark]}, row needs ${clue}, column needs ${board.colClues[cell % board.size]}${conflicts.has(cell) ? ', conflict' : ''}${target === cell ? ', hint target' : support ? ', supports hint' : ''}`}
              onClick={event => { if (event.detail === 0) { if (inspection) inspection.onSelect(cell); else if (selection && (brush === 'highlight' || event.shiftKey)) selection.onSelect(cell, event.shiftKey ? 'add' : 'toggle'); else if (brush !== 'highlight') one(cell, brush) } }} onContextMenu={event => { event.preventDefault(); if (brush !== 'highlight' && !event.shiftKey) one(cell, 0) }}>
              {(tree || mark !== 0) && <TentsSymbol kind={tree ? 'tree' : mark === 1 ? 'tent' : 'grass'} />}
            </button>
          })}
        </div>
      })}
    </div>
    {/* Below the grid, so opening the chooser never moves the board. Always
        rendered while the clues are actionable — a stable position that never
        pops in or out as lines become met. */}
    {cluesActive && onGrassLine && <MarkLinesControl options={markOptions} onSelect={onGrassLine} groupLabel="Completed lines with unknown cells left to grass" />}
  </div>
}
