import { useLayoutEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TracksStage } from '../components/TracksStage'
import raw from '../data/tracks-previews.json'
import { TrackGrid } from '../domain/tracks'

const boards = raw.map(({ id, width, height, rowClues, colClues, givens }) => ({
  id, grid: new TrackGrid(width, height, rowClues, colClues, givens),
}))

export default function TracksPreviewPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('board')
  const index = Math.max(0, boards.findIndex(({ id }, i) => requested === id || requested === String(i + 1)))
  const { id, grid } = boards[index]!
  useLayoutEffect(() => { window.scrollTo({ top: 0 }) }, [id])
  return <section className="puzzle-page tracks-preview">
    <Link to="/" className="back-link" aria-label="All puzzles"><span aria-hidden="true">←</span> <span className="back-label">All puzzles</span></Link>
    <article className="puzzle">
      <div className="puzzle-heading">
        <h1>Train Tracks</h1>
        <p className="puzzle-detail" aria-live="polite">Unranked challenge {index + 1} of {boards.length} · {grid.width}×{grid.height}</p>
      </div>
      <TracksStage key={id} previewId={id} grid={grid} />
      <div className="puzzle-actions">
        <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#train-tracks' }} target="_blank" rel="noopener" aria-label="Train Tracks rules (opens in a new tab)">Rules <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="word-preview-picker">
        <label htmlFor="tracks-preview-board">Choose a board</label>
        <select id="tracks-preview-board" value={id} onChange={event => setParams({ board: event.target.value })}>
          {boards.map((board, i) => <option key={board.id} value={board.id}>Challenge {i + 1} of {boards.length}</option>)}
        </select>
      </div>
      <p className="word-note preview-note">Progress is saved separately on this device. Challenges don’t affect daily stats, streaks or rankings.</p>
    </article>
  </section>
}
