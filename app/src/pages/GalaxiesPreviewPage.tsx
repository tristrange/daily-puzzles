import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { GameplayToolbar, GameTools } from '../components/GameplayToolbar'
import { ToolPicker } from '../components/ToolPicker'
import {
  checkGalaxies,
  editableEdges,
  emptyGalaxyNotes,
  galaxyCompleteRegions,
  galaxySymmetryBounds,
  mirroredCell,
  reflectedEdge,
  sameGalaxySnapshot,
  type GalaxySnapshot,
} from '../domain/galaxies'
import { galaxyPractice } from '../domain/galaxyPracticeBoards'
import { findGalaxyLogicHint, type GalaxyLogicHint } from '../domain/galaxyLogicHints'
import { presentGalaxyLogicHint } from '../domain/galaxyHintPresentation'
import { REGION_COLOURS } from '../lib/colours'
import { GalaxyHintPanel, type GalaxyHintSelection } from '../components/GalaxyHintPanel'
import { useGalaxySymmetryPreview } from '../lib/useGalaxySymmetryPreview'
import '../components/Galaxy.css'
import './GalaxiesPreviewPage.css'

type Mode = 'walls' | 'ownership' | 'cross' | 'erase'

const MODES: readonly Mode[] = ['walls', 'ownership', 'cross', 'erase'] as const

const MODE_NAMES: Record<Mode, string> = {
  walls: 'Walls',
  ownership: 'Ownership',
  cross: 'Cross out',
  erase: 'Erase notes',
}

type MutableSnapshot = {
  walls: Set<string>
  notes: { cells: Map<number, number>; edges: Set<string> }
}

function mutableSnapshot(snapshot: GalaxySnapshot): MutableSnapshot {
  return {
    walls: new Set(snapshot.walls),
    notes: { cells: new Map(snapshot.notes.cells), edges: new Set(snapshot.notes.edges) },
  }
}

/**
 * Freeze a mutable draft into an immutable snapshot. Every collection is
 * copied so each draft is a fresh reference: React's useMemo on the walls
 * Set recomputes complete-region shading on every pointermove, and committed
 * snapshots can never be mutated through a shared reference.
 */
function freezeSnapshot(mutable: MutableSnapshot): GalaxySnapshot {
  return {
    walls: new Set(mutable.walls),
    notes: { cells: new Map(mutable.notes.cells), edges: new Set(mutable.notes.edges) },
  }
}

type Gesture = { pointer: number; draft: MutableSnapshot; add: boolean; seen: Set<string> }

const emptySnapshot = (): GalaxySnapshot => ({ walls: new Set(), notes: emptyGalaxyNotes() })

export default function GalaxiesPreviewPage() {
  const [index, setIndex] = useState(0)
  return <section className="galaxy-preview">
    <div className="galaxy-heading">
      <h1>Galaxies</h1>
      <label>Practice <select value={index} onChange={e => setIndex(Number(e.target.value))}>
        {galaxyPractice.map((b, i) => <option key={b.name} value={i}>{b.name}</option>)}
      </select></label>
    </div>
    <Practice key={index} board={galaxyPractice[index]!} />
    <details open><summary>How to play</summary>
      <p>Divide the grid into connected galaxies, each containing exactly one centre. Each galaxy must look identical after a half-turn around its centre. All cells touching a centre belong together.</p>
      <p>Tap or drag along edges to draw or erase. Hover over a circle, or reach it with Tab, to preview the tinted rectangle — the largest area with in-board half-turn counterparts around that circle; click or tap a circle to pin the rectangle until the circle is activated again or anything else is clicked. After an outside click dismissed the rectangle, clicking the still-selected circle re-pins it; activating the pinned circle again stops mirroring and note selection. The rectangle is a geometric guide, not a correctness signal. A subtle green shading marks a locally complete galaxy — one wholly contained circle, half-turn symmetry, no wall ending inside — derived only from your walls, not checked against the answer. Use Tab and Space or Enter to edit with a keyboard.</p>
      <p>The board mode picker adds optional working notes that never affect the puzzle. Ownership marks a cell as part of the selected circle's galaxy with a numbered dot matching the circle's badge, mirrored to its half-turn partner; Cross out marks an edge as a known non-wall with a neutral × (crosses are not mirrored, a cross never removes a wall, and drawing a wall clears a contradictory cross); Erase notes removes a note without touching walls.</p>
      <p>A red circle means a wall cuts through its certified galaxy. Hint derives a wall from the public circles, using your walls only to choose an action or expose a conflict, highlights the evidence, and offers expandable proof steps; it never reads the certified ownership array. A proven action counts one visit-local hint, while a stall or conflict counts none and offers no Apply button. The puzzle finishes automatically. Changing boards clears your work and its visit-local hint count. Time and daily results are inactive.</p>
    </details>
  </section>
}

function Practice({ board }: { board: typeof galaxyPractice[number] }) {
  const [history, setHistory] = useState<GalaxySnapshot[]>([emptySnapshot()])
  const [cursor, setCursor] = useState(0)
  // Same shared preview interaction as the daily stage: hover/focus previews
  // the symmetry guide, circle activation pins it, and any pointer click
  // outside the circles releases the pin while the functional selection
  // (mirroring, ownership) survives.
  const {
    selected, guideCentre, toggleCentre, clearPin, clearSelection, dismissPinOnClick,
    hoverCentre, unhoverCentre, focusCentre, blurCentre,
  } = useGalaxySymmetryPreview()
  const [hint, setHint] = useState<GalaxyLogicHint | null>(null)
  const [hintSelection, setHintSelection] = useState<GalaxyHintSelection | null>(null)
  const [shownHints, setShownHints] = useState(0)
  const [mode, setMode] = useState<Mode>('walls')
  const [message, setMessage] = useState('')
  const gesture = useRef<Gesture | null>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const [hintSequence, setHintSequence] = useState(0)
  const hintId = useId()
  const [draft, setDraft] = useState<GalaxySnapshot | null>(null)
  const edges = editableEdges(board)
  const publicBoard = useMemo(() => ({ size: board.size, centres: board.centres }), [board])
  const clearHint = () => { setHint(null); setHintSelection(null) }
  const snapshot = draft ?? history[cursor]!
  const walls = snapshot.walls
  const notes = snapshot.notes
  const committed = history[cursor]!
  const commit = (next: GalaxySnapshot) => {
    if (sameGalaxySnapshot(next, committed)) return
    setHistory(h => [...h.slice(0, cursor + 1), next])
    setCursor(cursor + 1)
    clearHint()
    setMessage('')
  }
  const applyWall = (id: string, draft: MutableSnapshot, add: boolean) => {
    const edge = edges.find(e => e.id === id)!
    const mirror = selected !== null ? reflectedEdge(edges, edge, board.centres[selected]!) : undefined
    for (const key of mirror && mirror.id !== id ? [id, mirror.id] : [id]) {
      if (add) {
        draft.walls.add(key)
        draft.notes.edges.delete(key)
      } else {
        draft.walls.delete(key)
      }
    }
  }
  const toggleCross = (id: string) => {
    if (committed.walls.has(id)) {
      setMessage('Erase the wall first — a cross never removes a wall.')
      return
    }
    const next = mutableSnapshot(committed)
    if (next.notes.edges.has(id)) next.notes.edges.delete(id)
    else next.notes.edges.add(id)
    commit(freezeSnapshot(next))
  }
  const toggleOwnership = (cell: number) => {
    if (selected === null) {
      setMessage('Select a circle first, then tap cells to mark them as part of its galaxy.')
      return
    }
    const next = mutableSnapshot(committed)
    const partner = mirroredCell(board.size, cell, board.centres[selected]!)
    if (next.notes.cells.get(cell) === selected) {
      next.notes.cells.delete(cell)
      if (partner !== undefined && partner !== cell && next.notes.cells.get(partner) === selected) {
        next.notes.cells.delete(partner)
      }
    } else {
      next.notes.cells.set(cell, selected)
      if (partner !== undefined && partner !== cell) next.notes.cells.set(partner, selected)
    }
    commit(freezeSnapshot(next))
  }
  const eraseNote = (target: { cell: number } | { edge: string }) => {
    const next = mutableSnapshot(committed)
    if ('cell' in target) {
      if (!next.notes.cells.has(target.cell)) return
      next.notes.cells.delete(target.cell)
    } else {
      if (!next.notes.edges.has(target.edge)) return
      next.notes.edges.delete(target.edge)
    }
    commit(freezeSnapshot(next))
  }
  const cancel = () => { gesture.current = null; setDraft(null) }
  const reset = () => { setHistory([emptySnapshot()]); setCursor(0); cancel(); clearHint(); setMessage('') }
  const extend = (event: PointerEvent) => {
    const g = gesture.current
    if (!g || g.pointer !== event.pointerId) return
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-galaxy-edge]')
    const id = target?.dataset['galaxyEdge']
    if (target && id && !g.seen.has(id)) {
      // Ignore the ambiguous ends of perpendicular edges when crossing a grid vertex.
      const rect = target.getBoundingClientRect()
      const offset = target.classList.contains('vertical')
        ? event.clientY - rect.top : event.clientX - rect.left
      if (Math.abs(offset - rect.width / 2) > rect.width * .32) return
      g.seen.add(id)
      applyWall(id, g.draft, g.add)
      setDraft(freezeSnapshot(g.draft))
    }
  }
  const complete = galaxyCompleteRegions(board, walls)
  const incorrect = edges.filter(e => committed.walls.has(e.id) && board.solution[e.a] === board.solution[e.b])
  const errors = new Set(incorrect.map(e => board.solution[e.a]))
  const missing = edges.find(e => !committed.walls.has(e.id) && board.solution[e.a] !== board.solution[e.b])
  const solved = !missing && !incorrect.length && checkGalaxies(board, committed.walls).startsWith('Solved!')
  const hasContent = committed.walls.size > 0 || committed.notes.cells.size > 0 || committed.notes.edges.size > 0
  const hintPresentation = useMemo(() => hint ? presentGalaxyLogicHint(publicBoard, hint) : null, [publicBoard, hint])
  const hintTarget = hintPresentation?.action && hint && (hint.kind === 'draw' || hint.kind === 'erase') ? hint.edge : null
  const highlightedCells = hintSelection?.cells ?? hintPresentation?.cells ?? []
  const highlightedCentres = hintSelection?.centres ?? hintPresentation?.centres ?? []
  const hintTargetCells = new Set(hintPresentation?.targetCells ?? [])
  const hintSupportCells = new Set(highlightedCells)
  const hintCentres = new Set(highlightedCentres)
  const conflictWalls = new Set(hintPresentation?.conflictWalls ?? [])
  const requestHint = () => {
    if (draft !== null || solved) return
    clearSelection()
    setMessage('')
    clearHint()
    try {
      const next = findGalaxyLogicHint(publicBoard, committed.walls)
      setHintSequence(value => value + 1)
      setHint(next)
      if ((next.kind === 'draw' || next.kind === 'erase') && next.proof.length > 0) setShownHints(value => value + 1)
    } catch {
      setMessage('Could not derive a hint from the public clues. No hint was counted.')
    }
  }
  const acceptHint = () => {
    if (!hint || (hint.kind !== 'draw' && hint.kind !== 'erase') || hint.proof.length === 0 || draft !== null || solved) return
    const next = mutableSnapshot(committed)
    if (hint.kind === 'draw') {
      next.walls.add(hint.edge)
      next.notes.edges.delete(hint.edge)
    } else next.walls.delete(hint.edge)
    const snapshot = freezeSnapshot(next)
    const nowSolved = checkGalaxies(board, snapshot.walls).startsWith('Solved!')
    commit(snapshot)
    if (!nowSolved) {
      setMessage('Hint applied. Undo restores the previous board.')
      hintButton.current?.focus({ preventScroll: true })
    }
  }
  const dismissHint = () => { clearHint(); hintButton.current?.focus({ preventScroll: true }) }
  const showHintTarget = () => {
    const scope: ParentNode = hintButton.current?.closest('.galaxy-preview') ?? document
    const target = scope.querySelector<HTMLElement>(
      '[data-galaxy-edge][data-hint="target"], [data-galaxy-edge][data-hint="conflict"]',
    ) ?? scope.querySelector<HTMLElement>(
      '[data-galaxy-cell][data-hint="target-cell"], [data-galaxy-cell][data-hint="support"]',
    )
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }
  // Ownership mode offers every cell as a target; erase mode only offers
  // cells that actually carry a note, so each rendered control is distinct
  // and actionable. Erase-mode hit geometry (CSS clip-path) keeps cell note
  // centres and edge cross midpoints independently reachable.
  const cellTargetList = mode === 'ownership'
    ? Array.from({ length: board.size * board.size }, (_, i) => i)
    : mode === 'erase' ? [...notes.cells.keys()] : []
  const centresWithNotes = new Set(notes.cells.values())
  const status = solved ? 'Solved! Every galaxy is connected and rotationally symmetric.'
    : message ? message
    : hintPresentation ? 'Hint open. Review the lesson panel.'
    : errors.size ? 'A wall cuts through a galaxy marked in red.'
    : mode === 'cross' ? 'Tap an edge to mark it as a known non-wall. Crosses are not mirrored and never affect the puzzle.'
    : mode === 'erase' ? 'Tap a cell or edge to erase its note. Walls are not affected.'
    : mode === 'ownership' ? (selected !== null
      ? 'Tap cells to mark them as part of the selected circle’s galaxy. Tap again to unmark.'
      : 'Select a circle, then tap cells to mark ownership. Notes never affect the puzzle.')
    : selected !== null ? 'Mirroring around the filled circle.'
    : 'Tap a circle to mirror your edges around it.'
  // display:contents adds no layout box; it only gives the fragment a single
  // DOM ancestor for the container-level pin dismissal click handler.
  return <div style={{ display: 'contents' }} onClick={dismissPinOnClick}>
    <GameplayToolbar time={{ elapsedMs: 0 }} hints={shownHints} undo={() => { setCursor(cursor - 1); clearHint(); setMessage('') }}
      redo={() => { setCursor(cursor + 1); clearHint(); setMessage('') }} undoDisabled={!!draft || cursor === 0}
      redoDisabled={!!draft || cursor === history.length - 1} reset={reset} resetDisabled={!!draft || !hasContent}>
      <button ref={hintButton} type="button" className="tool-button" disabled={!!draft || solved} onClick={requestHint}
        aria-expanded={hint !== null} aria-controls={hint !== null ? hintId : undefined}>Hint</button>
    </GameplayToolbar>
    <GameTools>
      <ToolPicker className="galaxy-mode-picker" label="Board mode"
        tools={MODES} selected={mode} disabled={solved || !!draft} onPick={value => { setMode(value); setMessage('') }}
        name={value => MODE_NAMES[value]}>
        {value => <span>{MODE_NAMES[value]}</span>}
      </ToolPicker>
    </GameTools>
    <div className="galaxy-viewport">
      <div className="galaxy-board" data-mode={mode} style={{ '--size': board.size } as CSSProperties}
        onPointerMove={extend}
        onPointerUp={event => {
          if (!gesture.current || gesture.current.pointer !== event.pointerId) return
          extend(event)
          commit(freezeSnapshot(gesture.current.draft))
          cancel()
        }}
        onLostPointerCapture={event => { if (gesture.current?.pointer === event.pointerId) cancel() }}
        onPointerCancel={event => { if (gesture.current?.pointer === event.pointerId) cancel() }}>
        {guideCentre !== null && !solved && (() => {
          const [x0, y0, x1, y1] = galaxySymmetryBounds(board.size, board.centres[guideCentre]!)
          return <div className="galaxy-symmetry-guide" aria-hidden="true" style={{
            left: `calc(${x0} * var(--half))`,
            top: `calc(${y0} * var(--half))`,
            width: `calc(${x1 - x0} * var(--half))`,
            height: `calc(${y1 - y0} * var(--half))`,
          }} />
        })()}
        {complete.map((cells, region) => cells.map(cell => (
          <div key={`${region}:${cell}`} className="galaxy-complete" data-cell={cell} aria-hidden="true" style={{
            left: `calc(${cell % board.size} * var(--cell))`,
            top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
            width: 'var(--cell)',
            height: 'var(--cell)',
          }} />
        )))}
        {hintPresentation && [...new Set([...hintTargetCells, ...hintSupportCells])].map(cell => (
          <div key={`hint-cell-${cell}`} className="galaxy-hint-cell" data-galaxy-hint-cell={cell} data-cell={cell}
            data-hint={hintSupportCells.has(cell) ? 'support' : 'target-cell'} aria-hidden="true" style={{
              left: `calc(${cell % board.size} * var(--cell))`,
              top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
              width: 'var(--cell)',
              height: 'var(--cell)',
            }} />
        ))}
        {[...notes.cells.entries()].map(([cell, centre]) => (
          <div key={`note-${cell}`} className="galaxy-cell-note" data-cell={cell}
            data-centre-number={centre + 1} aria-hidden="true" style={{
              left: `calc(${cell % board.size} * var(--cell))`,
              top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
              width: 'var(--cell)',
              height: 'var(--cell)',
              '--note-colour': REGION_COLOURS[centre % REGION_COLOURS.length],
            } as CSSProperties} />
        ))}
        {[...notes.edges].map(id => {
          const edge = edges.find(item => item.id === id)
          if (!edge) return null
          return <div key={`x-${id}`} className={`galaxy-edge-cross ${edge.vertical ? 'vertical' : 'horizontal'}`}
            data-edge={id} aria-hidden="true"
            style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }} />
        })}
        <div inert={solved}>
          {cellTargetList.map(cell => (
            <button key={`cell-${cell}`} type="button" data-galaxy-cell={cell}
              data-hint={hintSupportCells.has(cell) ? 'support' : hintTargetCells.has(cell) ? 'target-cell' : undefined}
              className="galaxy-cell"
              style={{
                left: `calc(${cell % board.size} * var(--cell))`,
                top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
                width: 'var(--cell)',
                height: 'var(--cell)',
              }}
              aria-label={`Cell ${cell + 1}${notes.cells.has(cell) ? `, marked for circle ${(notes.cells.get(cell) ?? 0) + 1}` : ''}`}
              aria-pressed={notes.cells.has(cell)}
              onClick={() => {
                if (gesture.current) return
                clearPin()
                clearHint()
                if (mode === 'ownership') toggleOwnership(cell)
                else eraseNote({ cell })
              }} />
          ))}
          {edges.map(edge => <button key={edge.id} type="button" data-galaxy-edge={edge.id}
            data-hint={hintTarget === edge.id ? 'target' : conflictWalls.has(edge.id) ? 'conflict' : undefined}
            className={`galaxy-edge ${edge.vertical ? 'vertical' : 'horizontal'} ${walls.has(edge.id) ? 'drawn' : ''} ${notes.edges.has(edge.id) ? 'crossed' : ''} ${hintTarget === edge.id ? 'hinted' : ''}${conflictWalls.has(edge.id) ? ' conflict-hint' : ''}`}
            style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
            aria-label={`Boundary between cells ${edge.a + 1} and ${edge.b + 1}${notes.edges.has(edge.id) ? ', marked as non-wall' : ''}`}
            aria-pressed={mode === 'cross' ? notes.edges.has(edge.id) : walls.has(edge.id)}
            onPointerDown={event => {
              if (mode !== 'walls') return
              if (event.button !== 0 || gesture.current) return
              clearPin()
              clearHint()
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
              const next = mutableSnapshot(history[cursor]!)
              const add = !next.walls.has(edge.id)
              applyWall(edge.id, next, add)
              gesture.current = { pointer: event.pointerId, draft: next, add, seen: new Set([edge.id]) }
              setDraft(freezeSnapshot(next))
            }}
            onClick={event => {
              if (gesture.current) return
              clearPin()
              clearHint()
              if (mode === 'walls') {
                if (event.detail !== 0) return
                const next = mutableSnapshot(history[cursor]!)
                applyWall(edge.id, next, !next.walls.has(edge.id))
                commit(freezeSnapshot(next))
              } else if (mode === 'cross') {
                setMessage('')
                toggleCross(edge.id)
              } else if (mode === 'erase') {
                setMessage('')
                eraseNote({ edge: edge.id })
              }
            }} />)}
          {board.centres.map(([x, y], i) => {
            const showNumber = mode === 'ownership' || centresWithNotes.has(i) || hintCentres.has(i)
            return <button key={i} type="button"
              className={`galaxy-centre${showNumber ? ' numbered' : ''}${hintCentres.has(i) ? ' hint-centre' : ''}`}
              data-centre-number={i + 1}
              data-hint={hintCentres.has(i) ? 'support' : undefined}
              style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
              aria-label={`Select centre ${i + 1}${errors.has(i) ? ', wall inside galaxy' : ''}${hintCentres.has(i) ? ', circle in hint proof' : ''}`}
              aria-pressed={selected === i} aria-invalid={errors.has(i)}
              onPointerEnter={event => { if (!gesture.current) hoverCentre(i, event.pointerType) }}
              onPointerLeave={() => unhoverCentre(i)}
              onFocus={event => focusCentre(i, event.currentTarget)} onBlur={() => blurCentre(i)}
              onClick={() => {
                if (gesture.current) return
                toggleCentre(i)
                clearHint()
                setMessage('')
              }} />
          })}
        </div>
      </div>
    </div>
    <div role="status" className={`galaxy-preview-status${solved ? ' galaxy-solved' : ''}`}>{status}</div>
    {hint && hintPresentation && <GalaxyHintPanel key={hintSequence} id={hintId} board={publicBoard} hint={hint}
      onApply={hintPresentation.action ? acceptHint : undefined} onDismiss={dismissHint} onShowTarget={showHintTarget}
      onHighlight={setHintSelection} activeKey={hintSelection?.key ?? null} counted={hintPresentation.action !== null} />}
  </div>
}
