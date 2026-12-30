import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import GalaxyStage from '../components/GalaxyStage'
import catalog from '../data/galaxies-previews.json'
import { GalaxyGrid } from '../domain/galaxies'
import { openGalaxyPreview } from '../lib/galaxyPreview'

const boards = catalog.map(({ id, size, centres }) => new GalaxyGrid(id, size, centres))

function Playtest({ board }: { board: GalaxyGrid }) {
  const [failed, setFailed] = useState(false)
  const [preview] = useState(() => openGalaxyPreview(board, () => setFailed(true)))
  return <>
    {failed && <p role="alert">Preview progress couldn’t be saved. Check browser storage or another tab playing this board.</p>}
    <GalaxyStage board={board} preview={preview} />
  </>
}

export default function GalaxiesPlaytestPage() {
  const [params, setParams] = useSearchParams()
  const id = params.get('board') ?? boards[0]!.id
  const board = boards.find(entry => entry.id === id)
  return <section className="puzzle-page">
    <Link to="/" className="back-link" aria-label="All puzzles"><span aria-hidden="true">←</span><span className="back-label">All puzzles</span></Link>
    <article className="puzzle">
      <div className="puzzle-heading">
        <h1>Galaxies</h1>
        <p className="puzzle-detail">Experimental 9×9 · Unranked · Difficulty unrated</p>
        <div className="word-preview-picker" style={{ marginTop: '0.5rem' }}>
          <label htmlFor="galaxy-playtest">Preview</label>
          <select id="galaxy-playtest" value={board?.id ?? ''} onChange={event => setParams({ board: event.target.value })}>
            {!board && <option value="" disabled>Choose a board</option>}
            {boards.map((entry, index) => <option key={entry.id} value={entry.id}>Board {index + 1} · {entry.centres.length} circles</option>)}
          </select>
        </div>
      </div>
      {board ? <Playtest key={board.id} board={board} /> : <p role="alert">Unknown preview board. Choose one above.</p>}
      <p className="word-note preview-note">Unfinished boards save separately in this browser. Solves don’t affect daily stats, streaks or rankings.</p>
    </article>
  </section>
}
