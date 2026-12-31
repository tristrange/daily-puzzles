import './StarBattlePreviewPage.css'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PuzzleStage } from '../components/PuzzleView'
import raw from '../data/star-battle-challenge-v1.json'
import { Board } from '../domain/board'
import { explainStarPlacement } from '../domain/starPreviewEvidence'

const boards = raw.map(({ id, size, regions, regionCapacity }) => ({
  id, board: new Board(size, regions, regionCapacity, 'star-battle'),
}))

export default function StarBattlePreviewPage() {
  const [params, setParams] = useSearchParams()
  const current = boards.find(entry => entry.id === params.get('board')) ?? boards[0]!
  const { id, board } = current
  useEffect(() => { window.scrollTo({ top: 0 }) }, [id])

  return <section className="puzzle-page star-preview">
    <Link to="/" className="back-link" aria-label="All puzzles"><span aria-hidden="true">←</span><span className="back-label">All puzzles</span></Link>
    <article className="puzzle">
      <div className="puzzle-heading">
        <h1>Star Battle</h1>
        <p className="puzzle-detail" aria-live="polite">Unranked preview · Challenge {boards.indexOf(current) + 1} of {boards.length} · 10×10</p>
        <p className="puzzle-detail">Two stars per row, column and region. No touching, even diagonally.</p>
      </div>
      <PuzzleStage key={id} puzzle={{ id, puzzleType: 'star-battle' }} board={board}
        timeZone="UTC" preview explainHint={explainStarPlacement} />
      <div className="puzzle-actions">
        <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#star-battle' }}
          target="_blank" rel="noopener" aria-label="Star Battle rules (opens in a new tab)">Rules <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="word-preview-picker">
        <label htmlFor="star-preview-board">Choose a board</label>
        <select id="star-preview-board" value={id} onChange={event => setParams({ board: event.target.value })}>
          {boards.map((entry, i) => <option key={entry.id} value={entry.id}>Challenge {i + 1}</option>)}
        </select>
      </div>
      <p className="word-note preview-note">Unfinished boards save separately on this device. Preview solves do not count toward stats, streaks or leaderboards.</p>
    </article>
  </section>
}
