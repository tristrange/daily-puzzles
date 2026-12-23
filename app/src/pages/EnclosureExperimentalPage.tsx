import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EnclosureGrid } from '../domain/enclosure'
import previews from '../domain/enclosureExperimentalPreviews.json'
import solutions from '../domain/enclosureExperimentalSolutions.json'
import { EnclosureStage } from '../components/EnclosureStage'
import { parseEnclosureSolution } from '../lib/enclosureSolution'

const boards = previews.map(data => new EnclosureGrid(data.size, data.water, data.horse, data.wallBudget, data.optimalScore))

const STRATEGY_LABELS: Record<string, string> = {
  reference_1: 'Reference 1 (15×15)',
  reference_2: 'Reference 2 (15×15)',
  reference_3: 'Reference 3 (12×12)',
  reference_4: 'Reference 4 (16×16)',
  light_mutation: 'Light Mutation',
  medium_mutation: 'Medium Mutation',
  heavy_mutation: 'Heavy Mutation',
  budget_tight: 'Budget Tight',
  budget_loose: 'Budget Loose',
}

export function EnclosureExperimentalPage() {
  const [index, setIndex] = useState(0)
  const grid = boards[index] ?? boards[0]
  const meta = previews[index]
  const previewId = `2000-02-${String(index + 1).padStart(2, '0')}-enclosure`
  const solution = grid ? parseEnclosureSolution(solutions[index], previewId, grid) : null
  const strategyLabel = meta && 'strategy' in meta ? STRATEGY_LABELS[meta.strategy as string] ?? meta.strategy : ''
  return <article className="puzzle enclosure-puzzle enclosure-preview">
    <p className="eyebrow">Experimental Preview</p>
    <h1>Horse Enclosure v2</h1>
    <p className="enclosure-experimental-meta">
      {grid?.size}×{grid?.size}
      {strategyLabel ? ` · ${strategyLabel}` : ''}
      {meta && 'greedyGap' in meta ? ` · Greedy gap: ${meta.greedyGap}` : ''}
    </p>
    {grid && <EnclosureStage key={index} grid={grid} previewId={previewId} {...(solution ? { previewSolution: solution } : {})} />}
    <div className="puzzle-actions">
      <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#enclosure' }}>Rules ↗</Link>
    </div>
    <p>Experimental boards for playtesting. Practice without changing daily stats.</p>
    <div className="enclosure-preview-toolbar">
    <label>Board <select value={index} onChange={event => setIndex(Number(event.target.value))}>
      {boards.map((_, board) => {
        const m = previews[board]
        const label = m && 'strategy' in m ? STRATEGY_LABELS[m.strategy as string] ?? m.strategy : ''
        return <option key={board} value={board}>{m?.size}×{m?.size} {label} (#{board + 1})</option>
      })}
    </select></label>
    </div>
  </article>
}
