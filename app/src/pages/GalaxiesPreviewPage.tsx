import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { GameplayToolbar } from '../components/GameplayToolbar'
import { checkGalaxies, editableEdges, galaxyPractice, reflectedEdge, type GalaxyBoard } from '../domain/galaxies'
import './GalaxiesPreviewPage.css'

const cellSize = 88

type Gesture = { pointer: number; walls: Set<string>; add: boolean; seen: Set<string> }
type Mode = 'Draw' | 'Pan' | 'Overview'

export default function GalaxiesPreviewPage() {
  const [index, setIndex] = useState(0)
  return <section className="galaxy-preview" style={{ maxWidth: Math.max(360, galaxyPractice[index]!.size * cellSize + 6) }}>
    <div className="galaxy-heading">
      <h1>Galaxies</h1>
      <label>Practice <select value={index} onChange={e => setIndex(Number(e.target.value))}>
        {galaxyPractice.map((b, i) => <option key={b.name} value={i}>{b.name}</option>)}
      </select></label>
    </div>
    <Practice key={index} board={galaxyPractice[index]!} />
    <details open><summary>How to play</summary>
      <p>Divide the grid into connected galaxies, each containing exactly one centre. Each galaxy must look identical after a half-turn around its centre. All cells touching a centre belong together.</p>
      <p>Tap or drag along edges to draw or erase. Select a numbered centre to mirror edits on editable edges. Use Tab and Space or Enter to edit with a keyboard.</p>
      <p>Pan lets you scroll over the grid. In Overview, tap where you want to draw. Changing boards clears your work. Time and daily results are inactive.</p>
    </details>
  </section>
}

function Practice({ board }: { board: GalaxyBoard }) {
  const [history, setHistory] = useState<Set<string>[]>([new Set()])
  const [cursor, setCursor] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [assist, setAssist] = useState(true)
  const [mode, setMode] = useState<Mode>('Draw')
  const viewport = useRef<HTMLDivElement>(null)
  const position = useRef({ left: 0, top: 0 })
  const changeMode = (next: Mode) => {
    const view = viewport.current!
    if (mode !== 'Overview') position.current = { left: view.scrollLeft, top: view.scrollTop }
    setMode(next)
  }
  useLayoutEffect(() => {
    if (mode !== 'Overview') viewport.current?.scrollTo?.(position.current)
  }, [mode])
  const [message, setMessage] = useState('')
  const gesture = useRef<Gesture | null>(null)
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const edges = editableEdges(board)
  const walls = draft ?? history[cursor]!
  const commit = (next: Set<string>) => {
    setHistory(h => [...h.slice(0, cursor + 1), next])
    setCursor(cursor + 1)
    setMessage('')
  }
  const apply = (id: string, next: Set<string>, add: boolean) => {
    const edge = edges.find(e => e.id === id)!
    const mirror = assist && selected !== null ? reflectedEdge(edges, edge, board.centres[selected]!) : undefined
    for (const key of mirror ? [id, mirror.id] : [id]) {
      if (add) next.add(key)
      else next.delete(key)
    }
  }
  const cancel = () => { gesture.current = null; setDraft(null) }
  const reset = () => { setHistory([new Set()]); setCursor(0); cancel(); setMessage('') }
  const extend = (event: PointerEvent) => {
    const g = gesture.current
    if (!g || g.pointer !== event.pointerId) return
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-galaxy-edge]')
    const id = target?.dataset['galaxyEdge']
    if (id && !g.seen.has(id)) {
      g.seen.add(id)
      apply(id, g.walls, g.add)
      setDraft(new Set(g.walls))
    }
  }
  const editing = mode === 'Draw'
  return <>
    <GameplayToolbar time={{ elapsedMs: 0 }} undo={() => { setCursor(cursor - 1); setMessage('') }}
      redo={() => { setCursor(cursor + 1); setMessage('') }} undoDisabled={!!draft || cursor === 0}
      redoDisabled={!!draft || cursor === history.length - 1} reset={reset} resetDisabled={!!draft || cursor === 0}>
      <button className="tool-button" disabled={!!draft} onClick={() => setMessage(checkGalaxies(board, walls))}>Check</button>
    </GameplayToolbar>
    <div className="game-tools">
      {(['Draw', 'Pan', 'Overview'] as const).map(value =>
        <button key={value} className="tool-button" aria-pressed={mode === value} disabled={!!draft} onClick={() => changeMode(value)}>{value}</button>)}
    </div>
    <label className="galaxy-assist"><input type="checkbox" checked={assist} disabled={!!draft} onChange={e => setAssist(e.target.checked)} />
      Mirror edges {assist && (selected === null ? '· select a centre' : `· centre ${selected + 1}`)}
    </label>
    <div role="status">{message}</div>
    <div ref={viewport} className="galaxy-viewport" data-mode={mode}>
      <div className="galaxy-board" style={{ '--size': board.size, '--target': `${cellSize / 2}px` } as CSSProperties}
        onPointerMove={extend}
        onPointerUp={event => {
          if (!gesture.current || gesture.current.pointer !== event.pointerId) return
          extend(event)
          commit(gesture.current.walls)
          cancel()
        }}
        onLostPointerCapture={event => { if (gesture.current?.pointer === event.pointerId) cancel() }}
        onPointerCancel={event => { if (gesture.current?.pointer === event.pointerId) cancel() }}>
        {mode === 'Overview' && <button className="galaxy-zoom" aria-label="Zoom in to draw" onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect()
          const view = viewport.current!
          const side = board.size * cellSize
          if (event.detail) position.current = {
            left: (event.clientX - rect.left) / rect.width * side - view.clientWidth / 2,
            top: (event.clientY - rect.top) / rect.height * side - view.clientHeight / 2,
          }
          changeMode('Draw')
        }} />}
        <div inert={!editing}>
          {edges.map(edge => <button key={edge.id} data-galaxy-edge={edge.id}
            className={`galaxy-edge ${edge.vertical ? 'vertical' : 'horizontal'} ${walls.has(edge.id) ? 'drawn' : ''}`}
            style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
            aria-label={`Boundary between cells ${edge.a + 1} and ${edge.b + 1}`} aria-pressed={walls.has(edge.id)}
            onPointerDown={event => {
              if (event.button !== 0 || gesture.current) return
              event.preventDefault()
              event.currentTarget.setPointerCapture(event.pointerId)
              const next = new Set(walls), add = !walls.has(edge.id)
              apply(edge.id, next, add)
              gesture.current = { pointer: event.pointerId, walls: next, add, seen: new Set([edge.id]) }
              setDraft(new Set(next))
            }}
            onClick={event => {
              if (event.detail !== 0 || gesture.current) return
              const next = new Set(walls)
              apply(edge.id, next, !walls.has(edge.id))
              commit(next)
            }} />)}
          {board.centres.map(([x, y], i) => <button key={i} className="galaxy-centre"
            style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
            aria-label={`Select centre ${i + 1}`} aria-pressed={selected === i && assist}
            onClick={() => { if (!gesture.current) { setSelected(i); setAssist(true) } }}>{i + 1}</button>)}
        </div>
      </div>
    </div>
  </>
}
