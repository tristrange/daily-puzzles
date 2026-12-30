import { Link, useSearchParams } from 'react-router-dom'
import raw from '../data/tents-previews.json'
import { parseTentsBoard } from '../domain/tents'
import { TentsStage } from '../components/TentsStage'

type PreviewEntry = { readonly id: string; readonly source?: unknown }
const entries = raw as readonly PreviewEntry[]
const boards = raw.map(parseTentsBoard)
const qualified = entries
  .map((entry, index) => ({ id: entry.id, index, rank: 0 }))
  .filter(entry => entries[entry.index]?.['source'] !== undefined)
  .map((entry, i) => ({ ...entry, rank: i + 1 }))
const qualifiedById = new Map(qualified.map(entry => [entry.id, entry]))
const indexFor = (requested: string | null): number => {
  if (requested !== null) {
    const byId = boards.findIndex(entry => entry.id === requested)
    if (byId >= 0) return byId
    const numeric = Number(requested)
    if (Number.isInteger(numeric) && numeric >= 1 && numeric <= boards.length) return numeric - 1
  }
  return 0
}

export function TentsPreviewPage() {
  const [params, setParams] = useSearchParams()
  const index = indexFor(params.get('board'))
  const board = boards[index]!
  const qualifiedEntry = qualifiedById.get(board.id)
  const value = qualifiedEntry ? board.id : index + 1
  return <section className="puzzle-page tents-preview">
    <Link to="/" className="back-link" aria-label="All puzzles"><span aria-hidden="true">←</span><span className="back-label">All puzzles</span></Link>
    <article className="puzzle">
      <div className="puzzle-heading">
        <h1>Tents</h1>
        <p className="puzzle-detail" aria-live="polite">{qualifiedEntry
          ? <>Unranked qualified preview {qualifiedEntry.rank} of {qualified.length} · Board {index + 1} of {boards.length} · {board.size}×{board.size}</>
          : <>Preview · Board {index + 1} of {boards.length} · {board.size}×{board.size}</>}</p>
      </div>
      <TentsStage key={board.id} board={board} />
      <div className="puzzle-actions">
        <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#tents' }} target="_blank" rel="noopener" aria-label="Tents rules (opens in a new tab)">Rules <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="word-preview-picker">
        <label htmlFor="tents-preview-board">Choose a board</label>
        <select id="tents-preview-board" value={value} onChange={event => { setParams({ board: event.target.value }); window.scrollTo({ top: 0 }) }}>
          {boards.map((entry, i) => !qualifiedById.has(entry.id) && <option key={entry.id} value={i + 1}>Board {i + 1} of {boards.length} · {entry.size}×{entry.size}</option>)}
          <optgroup label="Qualified · Unranked">
            {boards.map((entry, i) => {
              const item = qualifiedById.get(entry.id)
              return item && <option key={entry.id} value={entry.id}>Qualified preview {item.rank} of {qualified.length} · Board {i + 1} of {boards.length} · {entry.size}×{entry.size}</option>
            })}
          </optgroup>
        </select>
      </div>
      {qualifiedEntry && <p className="word-note">Selected from the held-out Tents logic qualification study. Qualification describes solver deductions, not human difficulty.</p>}
      <p className="word-note preview-note">Preview solves do not count toward daily stats or streaks. Your progress is saved separately.</p>
    </article>
  </section>
}
