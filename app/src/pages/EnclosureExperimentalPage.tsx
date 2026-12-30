import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EnclosureTerrainPlaytestPage } from './EnclosureTerrainPlaytestPage'
import { EnclosureGrid } from '../domain/enclosure'
import legacyPreviews from '../domain/enclosureExperimentalPreviews.json'
import legacySolutions from '../domain/enclosureExperimentalSolutions.json'
import previews from '../domain/enclosureV4Previews.json'
import solutions from '../domain/enclosureV4Solutions.json'
import { EnclosureStage } from '../components/EnclosureStage'
import { parseEnclosureSolution } from '../lib/enclosureSolution'

type PreviewEntry = {
  size: number
  water: number[]
  horse: number
  wallBudget: number
  optimalScore: number
  mechanics?: unknown
}

function makeBoards(entries: PreviewEntry[]) {
  return entries.map(data =>
    new EnclosureGrid(data.size, data.water, data.horse, data.wallBudget, data.optimalScore, data.mechanics ?? null),
  )
}

const current = makeBoards(previews)
const previous = makeBoards(legacyPreviews)

function mechanicSummary(meta: EnclosureGrid): string {
  if (!meta?.mechanics) return ''
  const parts: string[] = []
  const bonuses = meta.mechanics.tiles.filter(([, d]) => d > 0)
  const penalties = meta.mechanics.tiles.filter(([, d]) => d < 0)
  if (bonuses.length > 0) parts.push('Cherry')
  if (penalties.length > 0) parts.push('Bee')
  if (meta.mechanics.portal.length > 0) parts.push('Portal')
  return parts.join(' + ')
}

export function EnclosureExperimentalPage() {
  const [params] = useSearchParams()
  const legacy = params.get('recipe') === '3'
  const boards = legacy ? previous : current
  const [selection, setIndex] = useState(0)
  if (params.get('recipe') === '5') return <EnclosureTerrainPlaytestPage />
  const index = selection < boards.length ? selection : 0
  const grid = boards[index]

  const previewId = `2000-${legacy ? '02' : '03'}-${String(index + 1).padStart(2, '0')}-enclosure`
  const solution = grid ? parseEnclosureSolution((legacy ? legacySolutions : solutions)[index], previewId, grid) : null

  return <article className="puzzle enclosure-puzzle enclosure-preview">
    <p className="eyebrow">Experimental Preview</p>
    <h1>Horse Enclosure v{legacy ? 3 : 4}</h1>
    <div className="enclosure-preview-toolbar">
      <label>Board <select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {boards.map((m, board) => {
          const cat = legacy ? legacyPreviews[board]?.categoryLabel : undefined
          const mech = mechanicSummary(m)
          const label = [m.size + '×' + m.size, cat, mech].filter(Boolean).join(' · ')
          return <option key={board} value={board}>{label} (#{board + 1})</option>
        })}
      </select></label>
    </div>
    {grid && <EnclosureStage key={previewId} grid={grid} previewId={previewId} {...(solution ? { previewSolution: solution } : {})} />}
    <div className="puzzle-actions">
      <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#enclosure' }}>Rules ↗</Link>
    </div>
    <p>Experimental boards for playtesting. Practice without changing daily stats.</p>
  </article>
}
