import './QueensPreviewPage.css'
import { Link, useSearchParams } from 'react-router-dom'
import { PuzzleStage } from '../components/PuzzleView'
import raw from '../data/queens-challenge-v1.json'
import { Board } from '../domain/board'
import { challengeHint, explainTriple } from '../domain/queensChallenge'
import { checkedQueensHint } from '../domain/queensPressure'

const boards = raw.map(({ id, size, regions }) => ({
  id, board: new Board(size, regions, Array<number>(size).fill(1), 'queens'),
}))

export default function QueensChallengePage() {
  const [params, setParams] = useSearchParams()
  const { id, board } = boards.find(entry => entry.id === params.get('board')) ?? boards[0]!

  return <article className="puzzle queens-preview queens-challenge queens-practice">
    <div className="puzzle-heading">
      <h1>Queens</h1>
      <label>Challenge <select className="tool-button" value={id}
        onChange={event => setParams({ board: event.target.value })}>
        {boards.map((entry, i) => <option key={entry.id} value={entry.id}>
          {i + 1} · {entry.board.size}×{entry.board.size}
        </option>)}
      </select></label>
      <p>Unranked preview · Unfinished boards save on this device.</p>
    </div>
    <PuzzleStage key={id} puzzle={{ id, puzzleType: 'queens' }} board={board} timeZone="UTC" preview
      getPublicHint={challengeHint} getHint={checkedQueensHint} explainHint={explainTriple} />
    <div className="puzzle-actions">
      <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#queens' }}
        target="_blank" rel="noopener" aria-label="Queens rules (opens in a new tab)">Rules <span aria-hidden="true">↗</span></Link>
    </div>
    <p className="word-note preview-note">One queen per row, column and region. No touching, even diagonally.
      These challenges can require comparing three groups at once. Solves stay out of daily stats, streaks and leaderboards.</p>
  </article>
}
