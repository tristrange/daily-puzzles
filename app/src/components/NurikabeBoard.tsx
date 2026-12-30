import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { NURIKABE_NAMES, type NurikabeBoard as Board, type NurikabeGame, type NurikabeIslandState, type NurikabeMark } from '../domain/nurikabe'
import { historyCommand } from '../lib/useMoveHistory'
import type { NurikabeHint } from '../domain/nurikabeHints'

interface Props {
  board: Board; game: NurikabeGame; brush: NurikabeMark; locked: boolean; conflicts: ReadonlySet<number>; instructionsId: string
  onBegin: () => void; onApply: (cell: number, value: NurikabeMark) => void; onEnd: (cancel: boolean) => void
  onUndo: () => void; onRedo: () => void; onHint: () => void; hint: NurikabeHint | null
  inspection?: { selected: number | null; onSelect: (cell: number) => void }
  /** The inspected clue's marked-land island, derived from the player's marks. */
  island?: { clueCell: number; cells: ReadonlySet<number>; state: NurikabeIslandState; count: number; target: number } | null
  /** Tap or Enter on a fixed clue toggles its island inspection. */
  onInspectClue?: (cell: number) => void
}

export function NurikabeBoard({ board, game, brush, locked, conflicts, instructionsId, onBegin, onApply, onEnd, onUndo, onRedo, onHint, hint, inspection, island, onInspectClue }: Props) {
  const grid = useRef<HTMLDivElement>(null)
  // Keep the entire board a dedicated editing surface, including clue cells.
  // Some touch browsers can still deliver a cancelable native touchmove.
  // Prevent its default pan locally without intercepting taps or outside swipes.
  useEffect(() => {
    const element = grid.current
    if (!element) return
    const preventPan = (event: TouchEvent) => { if (event.cancelable) event.preventDefault() }
    element.addEventListener('touchmove', preventPan, { passive: false })
    return () => element.removeEventListener('touchmove', preventPan)
  }, [])
  const [focus, setFocus] = useState(0)
  const stroke = useRef<{ id: number; value: NurikabeMark; visited: Set<number> } | null>(null)
  const cellAt = (x: number, y: number) => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cell]')
    return element && grid.current?.contains(element) ? Number(element.dataset['cell']) : null
  }
  const finish = (cancel: boolean) => {
    const active = stroke.current
    if (!active) return
    stroke.current = null
    if (grid.current?.hasPointerCapture(active.id)) grid.current.releasePointerCapture(active.id)
    onEnd(cancel)
  }
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if ((stroke.current && event.pointerId !== stroke.current.id) || (event.pointerType === 'touch' && !event.isPrimary)) { finish(true); return }
    if (event.button !== 0 || event.ctrlKey) return
    const cell = cellAt(event.clientX, event.clientY)
    if (cell === null) return
    if (locked) {
      if (inspection) { setFocus(cell); inspection.onSelect(cell); grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true }) }
      return
    }
    setFocus(cell)
    if (board.clues[cell] !== 0) {
      // A fixed clue never starts a brush stroke. No preventDefault here: the
      // tap still produces a click, which toggles the island inspection in
      // onClick. The board itself prevents native panning, including over clues.
      grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true })
      return
    }
    event.preventDefault()
    grid.current?.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true })
    stroke.current = { id: event.pointerId, value: game[cell] === brush ? 0 : brush, visited: new Set([cell]) }
    onBegin(); onApply(cell, stroke.current.value)
    grid.current?.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const active = stroke.current
    if (!active || active.id !== event.pointerId || locked) return
    const cell = cellAt(event.clientX, event.clientY)
    if (cell === null || active.visited.has(cell)) return
    active.visited.add(cell); onApply(cell, active.value)
  }
  const one = (cell: number, value: NurikabeMark) => {
    if (locked || stroke.current || board.clues[cell] !== 0) return
    onBegin(); onApply(cell, game[cell] === value ? 0 : value); onEnd(false)
  }
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const size = board.size, row = Math.floor(focus / size), col = focus % size
    const navigation: Record<string, number> = { ArrowUp: Math.max(0, row - 1) * size + col,
      ArrowDown: Math.min(size - 1, row + 1) * size + col, ArrowLeft: row * size + Math.max(0, col - 1),
      ArrowRight: row * size + Math.min(size - 1, col + 1), Home: row * size, End: row * size + size - 1 }
    const destination = navigation[event.key]
    if (destination !== undefined) {
      event.preventDefault(); finish(true); setFocus(destination); inspection?.onSelect(destination)
      grid.current?.querySelector<HTMLElement>(`[data-cell="${destination}"]`)?.focus()
      return
    }
    if (locked) {
      if (['Enter', ' '].includes(event.key)) {
        if (inspection) { event.preventDefault(); inspection.onSelect(focus) }
        else if (onInspectClue && board.clues[focus] !== 0) { event.preventDefault(); onInspectClue(focus) }
      }
      return
    }
    const command = historyCommand(event)
    if (command) { event.preventDefault(); finish(true); if (command === 'undo') onUndo(); else onRedo(); return }
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const pressed = event.key.toLowerCase()
    if (pressed === 'h') { event.preventDefault(); if (!stroke.current) onHint(); return }
    if (['1', '2', '0', 's', 'l', 'delete', 'backspace', 'enter', ' '].includes(pressed)) {
      event.preventDefault(); finish(true)
      if (onInspectClue && board.clues[focus] !== 0 && (pressed === 'enter' || pressed === ' ')) onInspectClue(focus)
      else one(focus, ['1', 's'].includes(pressed) ? 1 : ['2', 'l'].includes(pressed) ? 2 : ['enter', ' '].includes(pressed) ? brush : 0)
    }
  }
  return <div ref={grid} className="nurikabe-board" role="grid" aria-label={`${board.size} by ${board.size} Nurikabe puzzle`} aria-describedby={instructionsId}
    onKeyDown={key} onPointerDown={start} onPointerMove={move}
    onPointerUp={event => { if (stroke.current?.id === event.pointerId) finish(false) }}
    onPointerCancel={event => { if (stroke.current?.id === event.pointerId) finish(true) }}
    onLostPointerCapture={event => { if (event.target === event.currentTarget && stroke.current?.id === event.pointerId) finish(true) }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) finish(true) }}>
    {Array.from({ length: board.size }, (_, row) => <div role="row" className="nurikabe-row" key={row}>
      {Array.from({ length: board.size }, (_, col) => {
        const cell = row * board.size + col, clue = board.clues[cell] ?? 0, mark = game[cell] ?? 0
        const support = hint?.support.includes(cell)
        const islandMember = island?.cells.has(cell) ?? false
        const islandState = islandMember && island ? `, ${island.count} of ${island.target} land cells marked${island.state === 'conflict' ? ', two clues connected' : island.state === 'over' ? ', over target' : island.state === 'complete' ? ', island complete' : island.state === 'at-size' ? ', at target size but not sealed' : island.state === 'sealed' ? ', sealed too small to reach the target' : ''}` : ''
        return <button className="nurikabe-cell" type="button" role="gridcell" key={cell} data-cell={cell} data-mark={mark}
          data-clue={clue > 0} data-conflict={conflicts.has(cell)} tabIndex={cell === focus ? 0 : -1}
          data-hint={hint?.cell === cell ? 'target' : support ? 'support' : undefined}
          data-island={islandMember ? island?.state : undefined}
          data-selected={inspection?.selected === cell ? true : undefined} aria-selected={inspection ? inspection.selected === cell : undefined}
          aria-readonly={clue > 0 || locked} aria-label={`Row ${row + 1}, column ${col + 1}, ${clue > 0 ? `Island ${clue}, fixed land` : NURIKABE_NAMES[mark]}${conflicts.has(cell) ? ', conflict' : ''}${islandMember ? ', selected island' : ''}${island && cell === island.clueCell ? islandState : ''}${hint?.cell === cell ? ', hint target' : support ? ', supports hint' : ''}`}
          onFocus={() => setFocus(cell)} onClick={event => {
            if (onInspectClue && clue > 0) { onInspectClue(cell); return }
            if (event.detail === 0) { if (inspection) inspection.onSelect(cell); else one(cell, brush) }
          }}
          onContextMenu={event => { event.preventDefault(); finish(true); one(cell, 0) }}>
          {clue > 0 ? clue : mark === 2 ? <span className="nurikabe-land-dot" aria-hidden="true" /> : null}
        </button>
      })}
    </div>)}
  </div>
}
