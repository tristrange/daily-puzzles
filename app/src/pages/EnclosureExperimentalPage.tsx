import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EnclosureGrid } from '../domain/enclosure'
import previews from '../domain/enclosureExperimentalPreviews.json'
import solutions from '../domain/enclosureExperimentalSolutions.json'
import { EnclosureStage } from '../components/EnclosureStage'
import { parseEnclosureSolution } from '../lib/enclosureSolution'

type PreviewEntry = {
  size: number
  water: number[]
  horse: number
  wallBudget: number
  optimalScore: number
  category?: string
  categoryLabel?: string
  strategy?: string
  seed?: number
  greedyGap?: number | null
  greedyScore?: number | null
  recipeVersion?: number
  mechanics?: { version: number; tiles: [number, number][]; portal: number[] }
  influences?: { category: string; regret: number; reachableDelta: number; wallsChanged: boolean }[]
}

const entries = previews as PreviewEntry[]

const boards = entries.map(data =>
  new EnclosureGrid(data.size, data.water, data.horse, data.wallBudget, data.optimalScore, data.mechanics ?? null),
)

const STRATEGY_LABELS: Record<string, string> = {
  fragmented_grid: 'Fragmented Grid',
  scattered_bars: 'Scattered Bars',
  checkerboard: 'Checkerboard',
}

function mechanicSummary(meta: PreviewEntry | undefined): string {
  if (!meta?.mechanics) return ''
  const parts: string[] = []
  const bonuses = meta.mechanics.tiles.filter(([, d]) => d > 0)
  const penalties = meta.mechanics.tiles.filter(([, d]) => d < 0)
  if (bonuses.length > 0) parts.push(`${bonuses.length} bonus`)
  if (penalties.length > 0) parts.push(`${penalties.length} penalty`)
  if (meta.mechanics.portal.length > 0) parts.push('portal')
  return parts.join(' + ')
}

export function EnclosureExperimentalPage() {
  const [index, setIndex] = useState(0)
  const grid = boards[index] ?? boards[0]
  const meta = entries[index]
  const previewId = `2000-02-${String(index + 1).padStart(2, '0')}-enclosure`
  const solution = grid ? parseEnclosureSolution(solutions[index], previewId, grid) : null
  const strategyLabel = meta?.strategy ? STRATEGY_LABELS[meta.strategy] ?? meta.strategy : ''
  const categoryLabel = meta?.categoryLabel ?? ''
  const mechSummary = mechanicSummary(meta)
  return <article className="puzzle enclosure-puzzle enclosure-preview">
    <p className="eyebrow">Experimental Preview</p>
    <h1>Horse Enclosure v3</h1>
    <p className="enclosure-experimental-meta">
      {grid?.size}×{grid?.size}
      {categoryLabel ? ` · ${categoryLabel}` : ''}
      {strategyLabel ? ` · ${strategyLabel}` : ''}
      {mechSummary ? ` · ${mechSummary}` : ''}
      {meta?.greedyGap != null ? ` · Greedy gap: ${meta.greedyGap}` : ''}
    </p>
    {grid && <EnclosureStage key={index} grid={grid} previewId={previewId} {...(solution ? { previewSolution: solution } : {})} />}
    <div className="puzzle-actions">
      <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#enclosure' }}>Rules ↗</Link>
    </div>
    <p>Experimental boards for playtesting. Practice without changing daily stats.</p>
    <div className="enclosure-preview-toolbar">
    <label>Board <select value={index} onChange={event => setIndex(Number(event.target.value))}>
      {entries.map((m, board) => {
        const cat = m.categoryLabel ?? ''
        const mech = mechanicSummary(m)
        const label = [m.size + '×' + m.size, cat, mech].filter(Boolean).join(' · ')
        return <option key={board} value={board}>{label} (#{board + 1})</option>
      })}
    </select></label>
    </div>
  </article>
}
