import { Link, useSearchParams } from 'react-router-dom'
import playtest from '../../../conformance/enclosure-cases/v5-playtest.json'
import { EnclosureGrid } from '../domain/enclosure'
import { EnclosureStage } from '../components/EnclosureStage'
import { parseEnclosureSolution } from '../lib/enclosureSolution'

// Read the frozen grid and its own witness together. V5 seeds are not portable.
const terrain = playtest.boards.map(({ key, name, size, water, horse, wallBudget, optimalScore, mechanics, solution }) => {
  const grid = new EnclosureGrid(size, water, horse, wallBudget, optimalScore, mechanics)
  return { key, name, grid, solution: parseEnclosureSolution(solution, solution.id, grid) }
})

export function EnclosureTerrainPlaytestPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('board')
  const board = requested === null ? terrain[0] : terrain.find(entry => entry.key === requested)
  if (!board) return <p>Unknown playtest board. <Link to={params.has('recipe') ? '?recipe=5' : '?'}>Open the first board</Link></p>
  if (!board.solution) return <p role="alert">This playtest board could not be verified.</p>
  const { key, grid, solution } = board

  return <article className="puzzle enclosure-puzzle enclosure-preview enclosure-playtest">
    <p className="eyebrow">Experimental · Unranked playtest</p>
    <h1>Horse Enclosure v5</h1>
    <div className="enclosure-preview-toolbar">
      <label>Board <select value={key} onChange={event => setParams(previous => { const next = new URLSearchParams(previous); next.set('board', event.target.value); return next })}>
        {terrain.map(entry => <option key={entry.key} value={entry.key}>
          {entry.name} · {entry.grid.size}×{entry.grid.size}
        </option>)}
      </select></label>
    </div>
    <p>Two cherries (+5), two bees (−5) and a portal across the water.</p>
    <EnclosureStage key={solution.id} grid={grid} previewId={solution.id} previewSolution={solution} playtest />
    <p>Progress stays on this device. Daily stats, streaks and ranks stay unchanged.</p>
    <div className="puzzle-actions">
      <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#enclosure' }}>Rules ↗</Link>
    </div>
  </article>
}

