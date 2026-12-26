import { useRef, useState } from 'react'
import { GameplayToolbar } from '../components/GameplayToolbar'
import { checkGalaxies, galaxyEdges, galaxyPractice, reflectedEdge } from '../domain/galaxies'
import './GalaxiesPreviewPage.css'

export default function GalaxiesPreviewPage() {
  const [index, setIndex] = useState(0)
  const [history, setHistory] = useState<Set<string>[]>([new Set()])
  const [cursor, setCursor] = useState(0)
  const [selected, setSelected] = useState(0)
  const [assist, setAssist] = useState(true)
  const [message, setMessage] = useState('')
  const gesture = useRef<{ walls: Set<string>; add: boolean; seen: Set<string> } | null>(null)
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const board = galaxyPractice[index]!
  const edges = galaxyEdges(board.size)
  const walls = draft ?? history[cursor]!
  const commit = (next: Set<string>) => {
    setHistory(h => [...h.slice(0, cursor + 1), next]); setCursor(cursor + 1); setMessage('')
  }
  const apply = (id: string, next: Set<string>, add: boolean) => {
    const edge = edges.find(e => e.id === id)!
    const mirror = assist ? reflectedEdge(edges, edge, board.centres[selected]!) : undefined
    for (const key of new Set([id, ...(mirror ? [mirror.id] : [])])) { if (add) next.add(key); else next.delete(key) }
  }
  const reset = () => { setHistory([new Set()]); setCursor(0); setDraft(null); gesture.current = null; setMessage('') }
  return <section className="galaxy-preview">
    <h1>Galaxies · practice</h1>
    <label>Board <select value={index} onChange={e => { setIndex(Number(e.target.value)); setSelected(0); reset() }}>{galaxyPractice.map((b, i) => <option key={b.name} value={i}>{b.name}</option>)}</select></label>
    <GameplayToolbar time={{ elapsedMs: 0 }} undo={() => { setCursor(cursor - 1); setMessage('') }} redo={() => { setCursor(cursor + 1); setMessage('') }} undoDisabled={cursor === 0} redoDisabled={cursor === history.length - 1} reset={reset} resetDisabled={cursor === 0}>
      <button onClick={() => setMessage(checkGalaxies(board, walls))}>Check</button>
    </GameplayToolbar>
    <label><input type="checkbox" checked={assist} onChange={e => setAssist(e.target.checked)} /> Mirror edges around selected centre</label>
    <div className="galaxy-viewport"><div className="galaxy-board" style={{ width: board.size * 80, height: board.size * 80 }}
      onPointerMove={event => {
        const g = gesture.current
        if (!g) return
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-galaxy-edge]')
        const id = target?.dataset['galaxyEdge']
        if (id && !g.seen.has(id)) { g.seen.add(id); apply(id, g.walls, g.add); setDraft(new Set(g.walls)) }
      }}
      onPointerUp={() => { if (gesture.current) commit(gesture.current.walls); gesture.current = null; setDraft(null) }}
      onPointerCancel={() => { gesture.current = null; setDraft(null) }}>
      {Array.from({ length: board.size * board.size }, (_, i) => <span key={i} className="galaxy-cell" style={{ left: (i % board.size) * 80, top: Math.floor(i / board.size) * 80 }} />)}
      {edges.map(edge => <button key={edge.id} data-galaxy-edge={edge.id} className={`galaxy-edge ${edge.vertical ? 'vertical' : 'horizontal'} ${walls.has(edge.id) ? 'drawn' : ''}`}
        style={{ left: edge.x * 40, top: edge.y * 40 }} aria-label={`Boundary between cells ${edge.a + 1} and ${edge.b + 1}`} aria-pressed={walls.has(edge.id)}
        onPointerDown={event => {
          if (event.button !== 0 || gesture.current) return
          event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId)
          const next = new Set(walls), add = !walls.has(edge.id)
          apply(edge.id, next, add); gesture.current = { walls: next, add, seen: new Set([edge.id]) }; setDraft(new Set(next))
        }}
        onClick={event => { if (event.detail === 0) { const next = new Set(walls); apply(edge.id, next, !walls.has(edge.id)); commit(next) } }} />)}
      {board.centres.map(([x, y], i) => <button key={i} className={`galaxy-centre ${selected === i && assist ? 'selected' : ''}`} style={{ left: x * 40, top: y * 40 }} aria-label={`Select centre ${i + 1}`} aria-pressed={selected === i} onClick={() => setSelected(i)}>{i + 1}</button>)}
    </div>
    </div>
    <p role="status">{message}</p>
    <details open><summary>How to play</summary><p>Draw boundaries to divide the grid into connected galaxies, each containing exactly one centre. Each galaxy must look identical after a 180° rotation around its centre. Centres may sit in a cell, on an edge, or at a corner.</p><p>Tap or drag along edges to draw or erase. With assistance enabled, select a centre first. An edge’s counterpart is changed when it is inside the board. Use Tab and Space to edit edges with a keyboard.</p></details>
    <p>Interaction prototype: two original practice boards, no daily results or saved progress. Timer is not active yet.</p>
  </section>
}
