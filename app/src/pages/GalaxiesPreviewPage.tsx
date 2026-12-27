import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { GameplayToolbar } from '../components/GameplayToolbar'
import { checkGalaxies, editableEdges, galaxyCompleteRegions, galaxySymmetryBounds, reflectedEdge } from '../domain/galaxies'
import { galaxyPractice } from '../domain/galaxyPracticeBoards'
import '../components/Galaxy.css'
import './GalaxiesPreviewPage.css'

const explanation = 'The circle is the center of its rotational symmetry. In other words, if you rotate the region around the circle by 180°, you should get the same shape, position and orientation.'

type Gesture = { pointer: number; walls: Set<string>; add: boolean; seen: Set<string> }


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
      <p>Tap or drag along edges to draw or erase. Tap a circle to mirror edits around it. Tap it again to stop mirroring. The tinted rectangle shows the largest area with in-board half-turn counterparts around the selected circle — a geometric guide, not a correctness signal. A subtle green shading marks a locally complete galaxy — one wholly contained circle, half-turn symmetry, no wall ending inside — derived only from your walls, not checked against the answer. Use Tab and Space or Enter to edit with a keyboard.</p>
      <p>A red circle means a wall cuts through its galaxy. Hint highlights one wall to add or remove. The puzzle finishes automatically. Changing boards clears your work. Time and daily results are inactive.</p>
    </details>
  </section>
}

function Practice({ board }: { board: typeof galaxyPractice[number] }) {
  const [history, setHistory] = useState<Set<string>[]>([new Set()])
  const [cursor, setCursor] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [showRule, setShowRule] = useState(false)
  const [hint, setHint] = useState('')
  const gesture = useRef<Gesture | null>(null)
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const edges = editableEdges(board)
  const walls = draft ?? history[cursor]!
  const commit = (next: Set<string>) => {
    setHistory(h => [...h.slice(0, cursor + 1), next])
    setCursor(cursor + 1)
    setHint('')
  }
  const apply = (id: string, next: Set<string>, add: boolean) => {
    const edge = edges.find(e => e.id === id)!
    const mirror = selected !== null ? reflectedEdge(edges, edge, board.centres[selected]!) : undefined
    for (const key of mirror ? [id, mirror.id] : [id]) {
      if (add) next.add(key)
      else next.delete(key)
    }
  }
  const cancel = () => { gesture.current = null; setDraft(null) }
  const reset = () => { setHistory([new Set()]); setCursor(0); cancel(); setHint('') }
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
      apply(id, g.walls, g.add)
      setDraft(new Set(g.walls))
    }
  }
  const committed = history[cursor]!
  const complete = galaxyCompleteRegions(board, walls)
  const incorrect = edges.filter(e => committed.has(e.id) && board.solution[e.a] === board.solution[e.b])
  const errors = new Set(incorrect.map(e => board.solution[e.a]))
  const missing = edges.find(e => !committed.has(e.id) && board.solution[e.a] !== board.solution[e.b])
  const solved = !missing && !incorrect.length && checkGalaxies(board, committed).startsWith('Solved!')
  const status = solved ? 'Solved! Every galaxy is connected and rotationally symmetric.'
    : hint ? incorrect.length ? 'Erase the highlighted wall. Both cells belong to the same galaxy.'
      : 'Draw the highlighted wall. These cells belong to different galaxies.'
    : errors.size ? 'A wall cuts through a galaxy marked in red.'
    : selected !== null ? 'Mirroring around the filled circle. Tap it again to stop.'
    : 'Tap a circle to mirror your edges around it.'
  return <>
    <GameplayToolbar time={{ elapsedMs: 0 }} undo={() => { setCursor(cursor - 1); setHint('') }}
      redo={() => { setCursor(cursor + 1); setHint('') }} undoDisabled={!!draft || cursor === 0}
      redoDisabled={!!draft || cursor === history.length - 1} reset={reset} resetDisabled={!!draft || cursor === 0}>
      <button className="tool-button" disabled={!!draft || solved} onClick={() => {
        setShowRule(false)
        setSelected(null)
        setHint(incorrect[0]?.id ?? missing?.id ?? '')
      }}>Hint</button>
    </GameplayToolbar>
    <div className="galaxy-viewport">
      <div className="galaxy-board" style={{ '--size': board.size } as CSSProperties}
        onPointerMove={extend}
        onPointerUp={event => {
          if (!gesture.current || gesture.current.pointer !== event.pointerId) return
          extend(event)
          commit(gesture.current.walls)
          cancel()
        }}
        onLostPointerCapture={event => { if (gesture.current?.pointer === event.pointerId) cancel() }}
        onPointerCancel={event => { if (gesture.current?.pointer === event.pointerId) cancel() }}>
        {selected !== null && !solved && (() => {
          const [x0, y0, x1, y1] = galaxySymmetryBounds(board.size, board.centres[selected]!)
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
        <div inert={solved}>
          {edges.map(edge => <button key={edge.id} data-galaxy-edge={edge.id}
            className={`galaxy-edge ${edge.vertical ? 'vertical' : 'horizontal'} ${walls.has(edge.id) ? 'drawn' : ''} ${hint === edge.id ? 'hinted' : ''}`}
            style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
            aria-label={`Boundary between cells ${edge.a + 1} and ${edge.b + 1}`} aria-pressed={walls.has(edge.id)}
            onPointerDown={event => {
              if (event.button !== 0 || gesture.current) return
              setShowRule(false)
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
              const next = new Set(walls), add = !walls.has(edge.id)
              apply(edge.id, next, add)
              gesture.current = { pointer: event.pointerId, walls: next, add, seen: new Set([edge.id]) }
              setDraft(new Set(next))
            }}
            onClick={event => {
              if (event.detail !== 0 || gesture.current) return
              setShowRule(false)
              const next = new Set(walls)
              apply(edge.id, next, !walls.has(edge.id))
              commit(next)
            }} />)}
          {board.centres.map(([x, y], i) => <button key={i} className="galaxy-centre"
            style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
            aria-label={`Select centre ${i + 1}${errors.has(i) ? ', wall inside galaxy' : ''}`}
            aria-pressed={selected === i} aria-invalid={errors.has(i)} aria-describedby="galaxy-rule"
            onPointerEnter={event => { if (!gesture.current && event.pointerType === 'mouse') setShowRule(true) }}
            onPointerLeave={() => setShowRule(false)}
            onFocus={() => setShowRule(true)} onBlur={() => setShowRule(false)}
            onClick={() => {
              if (gesture.current) return
              setSelected(selected === i ? null : i)
              setShowRule(true)
              setHint('')
            }} />)}
        </div>
      </div>
    </div>
    <div role="status" className={solved ? 'galaxy-solved' : ''}>{status}</div>
    <p id="galaxy-rule" hidden={!showRule || solved}>{explanation}</p>
  </>
}
